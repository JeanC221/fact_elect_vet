import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { staffUserRowSchema } from "@/schemas/staffUser";

/**
 * Task 8.3 — the `staff_users` store against a fake pool. The SQL itself was
 * run against Postgres 16 with `docs/sql/SQL_T8_identidad.sql` (§13.3, 8.3); here
 * the contract: 60 s cache with a fake clock, invalidation, typed errors
 * (never `null` on a database failure), corrupt row = no user + log.
 */

const { poolQuery } = vi.hoisted(() => ({ poolQuery: vi.fn() }));

vi.mock("@/services/db", () => ({
  getPool: () => ({ query: poolQuery }),
}));

import {
  findStaffUserById,
  findStaffUserByEmail,
  lookupStaffUserByEmail,
  recordStaffLogin,
  updateStaffPasswordHash,
  bumpStaffSessionEpoch,
  invalidateStaffUser,
  clearStaffUserCache,
  StaffUserStoreError,
  STAFF_USER_CACHE_TTL_MS,
  STAFF_USER_QUERY_TIMEOUT_MS,
  FIND_STAFF_USER_BY_ID_SQL,
  FIND_STAFF_USER_BY_EMAIL_SQL,
  RECORD_STAFF_LOGIN_SQL,
  REHASH_STAFF_PASSWORD_SQL,
  CHANGE_STAFF_PASSWORD_SQL,
  BUMP_STAFF_SESSION_EPOCH_SQL,
} from "./staffUserStore";

const ID = "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4";
const HASH = "scrypt.131072.8.1.c2FsdHNhbHRzYWx0c2FsdA.ZGVyaXZlZGtleWRlcml2ZWRrZXlkZXJpdmVka2V5";
const NEW_HASH = "scrypt.131072.8.1.bmV3c2FsdG5ld3NhbHQ.bmV3a2V5bmV3a2V5bmV3a2V5bmV3a2V5bmV3a2V5";
const T0 = new Date("2026-10-12T15:00:00.000Z");

const row = (extra: Record<string, unknown> = {}) => ({
  id: ID,
  email: "ana@clinica.co",
  display_name: "Ana Pérez",
  role: "employee",
  password_hash: HASH,
  active: true,
  must_change_password: false,
  session_epoch: 0,
  created_at: T0,
  updated_at: T0,
  password_changed_at: null,
  last_login_at: T0,
  ...extra,
});
const found = (extra: Record<string, unknown> = {}) => ({ rows: [row(extra)], rowCount: 1 });
const NONE = { rows: [], rowCount: 0 };

/** What the store sent: `[sql, params]` per call. */
const calls = () =>
  poolQuery.mock.calls.map(([config]) => [(config as { text: string }).text, (config as { values: unknown[] }).values]);

let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  poolQuery.mockReset();
  clearStaffUserCache();
  errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  errorLog.mockRestore();
});

describe("staffUserRowSchema", () => {
  it("maps a valid row to camelCase", () => {
    expect(staffUserRowSchema.parse(row())).toEqual({
      id: ID,
      email: "ana@clinica.co",
      displayName: "Ana Pérez",
      role: "employee",
      passwordHash: HASH,
      active: true,
      mustChangePassword: false,
      sessionEpoch: 0,
      createdAt: T0,
      updatedAt: T0,
      passwordChangedAt: null,
      lastLoginAt: T0,
    });
  });

  it.each([
    ["role outside CredentialRole", { role: "root" }],
    ["email with uppercase", { email: "Ana@clinica.co" }],
    ["email with whitespace", { email: "ana@clinica.co\n" }],
    ["email without @", { email: "ana.clinica.co" }],
    ["display_name padded", { display_name: " Ana" }],
    ["display_name empty", { display_name: "" }],
    ["hash not scrypt", { password_hash: "bcrypt$2b$..." }],
    ["hash with N = 0", { password_hash: "scrypt.0.8.1.c2FsdA.a2V5" }],
    ["negative epoch", { session_epoch: -1 }],
    ["epoch as string", { session_epoch: "0" }],
    ["active as string", { active: "t" }],
    ["timestamp as string", { created_at: T0.toISOString() }],
    ["invalid date", { updated_at: new Date("x") }],
    ["display_name over 80 code points", { display_name: "a".repeat(81) }],
    ["display_name with a leading ASCII space", { display_name: " Ana" }],
    ["id not a uuid", { id: "legacy:admin" }],
    ["missing column", { must_change_password: undefined }],
  ])("rejects %s", (_name, extra) => {
    expect(staffUserRowSchema.safeParse(row(extra)).success).toBe(false);
  });

  it.each([
    // char_length counts code points: 45 of them, 85 UTF-16 units.
    ["45 code points incl. 40 emoji", { display_name: `Ana ${"😀".repeat(40)}` }],
    ["80 code points exactly", { display_name: "a".repeat(80) }],
    // btrim() strips ASCII spaces only: the table accepts these.
    ["a trailing NBSP", { display_name: "Ana Pérez\u00a0" }],
    ["a trailing tab", { display_name: "Ana Pérez\t" }],
  ])("accepts what the table's CHECK accepts: %s", (_name, extra) => {
    expect(staffUserRowSchema.safeParse(row(extra)).success).toBe(true);
  });
});

describe("findStaffUserById — cache", () => {
  it("one query, bounded, then served from the cache until 60 s; re-read after", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    poolQuery.mockResolvedValueOnce(found()).mockResolvedValueOnce(found({ active: false }));

    expect(await findStaffUserById(ID)).toMatchObject({ id: ID, active: true });
    expect(poolQuery).toHaveBeenCalledTimes(1);
    expect(poolQuery.mock.calls[0][0]).toEqual({
      text: FIND_STAFF_USER_BY_ID_SQL, values: [ID], query_timeout: STAFF_USER_QUERY_TIMEOUT_MS,
    });

    vi.setSystemTime(T0.getTime() + STAFF_USER_CACHE_TTL_MS - 1);
    expect(await findStaffUserById(ID)).toMatchObject({ active: true });
    expect(poolQuery).toHaveBeenCalledTimes(1);

    vi.setSystemTime(T0.getTime() + STAFF_USER_CACHE_TTL_MS);
    expect(await findStaffUserById(ID)).toMatchObject({ active: false });
    expect(poolQuery).toHaveBeenCalledTimes(2);
  });

  it("the 60 s count from when the read STARTED: a slow read is never served past them", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    poolQuery
      .mockImplementationOnce(async () => {
        vi.setSystemTime(T0.getTime() + 15_000); // 10 s waiting for a connection + 5 s of query
        return found();
      })
      .mockImplementationOnce(async () => {
        vi.setSystemTime(Date.now() + STAFF_USER_CACHE_TTL_MS); // slower than the TTL: not stored
        return found();
      })
      .mockResolvedValue(found({ active: false }));
    await findStaffUserById(ID);
    vi.setSystemTime(T0.getTime() + STAFF_USER_CACHE_TTL_MS - 1);
    await findStaffUserById(ID);
    expect(poolQuery).toHaveBeenCalledTimes(1);
    vi.setSystemTime(T0.getTime() + STAFF_USER_CACHE_TTL_MS); // 45 s after it resolved
    await findStaffUserById(ID);
    expect(poolQuery).toHaveBeenCalledTimes(2);
    expect(await findStaffUserById(ID)).toMatchObject({ active: false });
    expect(poolQuery).toHaveBeenCalledTimes(3);
  });

  it("returns frozen objects: no caller can change the cached row", async () => {
    poolQuery.mockResolvedValueOnce(found());
    const user = await findStaffUserById(ID);
    expect(Object.isFrozen(user)).toBe(true);
    expect(() => {
      (user as { role: string }).role = "admin";
    }).toThrow(TypeError);
    expect(await findStaffUserById(ID)).toMatchObject({ role: "employee" });
  });

  it("caches «not found» too, for the same 60 s", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    poolQuery.mockResolvedValueOnce(NONE).mockResolvedValueOnce(found());
    expect(await findStaffUserById(ID)).toBeNull();
    expect(await findStaffUserById(ID)).toBeNull();
    expect(poolQuery).toHaveBeenCalledTimes(1);
    vi.setSystemTime(T0.getTime() + STAFF_USER_CACHE_TTL_MS);
    expect(await findStaffUserById(ID)).toMatchObject({ id: ID });
  });

  it("the id is case-insensitive for the cache and sent lowercase", async () => {
    poolQuery.mockResolvedValueOnce(found());
    await findStaffUserById(ID.toUpperCase());
    await findStaffUserById(ID);
    expect(calls()).toEqual([[FIND_STAFF_USER_BY_ID_SQL, [ID]]]);
  });

  it("invalidateStaffUser forces the next read", async () => {
    poolQuery.mockResolvedValueOnce(found()).mockResolvedValueOnce(found({ session_epoch: 1 }));
    await findStaffUserById(ID);
    invalidateStaffUser(ID);
    expect(await findStaffUserById(ID)).toMatchObject({ sessionEpoch: 1 });
    expect(poolQuery).toHaveBeenCalledTimes(2);
  });

  it("concurrent misses share one query", async () => {
    poolQuery.mockResolvedValueOnce(found());
    const [a, b, c] = await Promise.all([findStaffUserById(ID), findStaffUserById(ID), findStaffUserById(ID)]);
    expect(a).toEqual(b);
    expect(b).toEqual(c);
    expect(poolQuery).toHaveBeenCalledTimes(1);
  });

  it("a read that started before an invalidation never fills the cache, and is not joined", async () => {
    let resolveStale!: (v: unknown) => void;
    poolQuery
      .mockImplementationOnce(() => new Promise((r) => { resolveStale = r; }))
      .mockResolvedValueOnce(found({ session_epoch: 1 }))
      .mockResolvedValueOnce(found({ session_epoch: 2 }));
    const stale = findStaffUserById(ID);
    invalidateStaffUser(ID);
    const fresh = findStaffUserById(ID); // does not join the stale read
    resolveStale(found({ session_epoch: 0 }));
    expect(await stale).toMatchObject({ sessionEpoch: 0 });
    expect(await fresh).toMatchObject({ sessionEpoch: 1 });
    expect(await findStaffUserById(ID)).toMatchObject({ sessionEpoch: 1 }); // cached by the fresh read
    expect(poolQuery).toHaveBeenCalledTimes(2);
  });

  it("not a uuid (e.g. a legacy `sub`) ⇒ null without a query", async () => {
    for (const id of ["legacy:admin", "", "x".repeat(36), 42 as unknown as string]) {
      expect(await findStaffUserById(id)).toBeNull();
    }
    expect(poolQuery).not.toHaveBeenCalled();
  });
});

describe("database failures are typed errors, never null", () => {
  it("query error ⇒ StaffUserStoreError(query_failed), with the cause, and not cached", async () => {
    const cause = new Error("connection refused");
    poolQuery.mockRejectedValueOnce(cause).mockResolvedValueOnce(found());
    const err = await findStaffUserById(ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StaffUserStoreError);
    expect(err).toMatchObject({ name: "StaffUserStoreError", code: "query_failed", cause });
    expect(await findStaffUserById(ID)).toMatchObject({ id: ID });
    expect(poolQuery).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["pg query bound", new Error("Query read timeout")],
    ["pg-pool waiting for a client", new Error("timeout exceeded when trying to connect")],
    ["pg-pool opening a connection", new Error("Connection terminated due to connection timeout")],
    ["server statement_timeout", Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" })],
  ])("%s ⇒ code timeout", async (_name, err) => {
    poolQuery.mockRejectedValueOnce(err);
    await expect(findStaffUserById(ID)).rejects.toMatchObject({ code: "timeout" });
  });

  it("other errors that merely mention a timeout stay query_failed (e.g. lock_timeout 55P03)", async () => {
    poolQuery.mockRejectedValueOnce(Object.assign(new Error("canceling statement due to lock timeout"), { code: "55P03" }));
    await expect(findStaffUserById(ID)).rejects.toMatchObject({ code: "query_failed" });
  });

  it("findStaffUserByEmail and every write throw the same typed error", async () => {
    poolQuery.mockRejectedValue(new Error("boom"));
    await expect(findStaffUserByEmail("ana@clinica.co")).rejects.toBeInstanceOf(StaffUserStoreError);
    await expect(recordStaffLogin(ID)).rejects.toBeInstanceOf(StaffUserStoreError);
    await expect(updateStaffPasswordHash(ID, NEW_HASH, { kind: "change", expectedHash: HASH, expectedEpoch: 0 })).rejects.toBeInstanceOf(StaffUserStoreError);
    await expect(bumpStaffSessionEpoch(ID)).rejects.toBeInstanceOf(StaffUserStoreError);
  });
});

describe("corrupt row", () => {
  it("⇒ null + one log line with the id and field names, never email or hash; cached like «not found»", async () => {
    poolQuery.mockResolvedValueOnce(found({ role: "root", email: "Ana@clinica.co" }));
    expect(await findStaffUserById(ID)).toBeNull();
    expect(await findStaffUserById(ID)).toBeNull();
    expect(poolQuery).toHaveBeenCalledTimes(1);
    expect(errorLog).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(errorLog.mock.calls[0]);
    expect(logged).toContain(ID);
    expect(logged).toContain("role");
    expect(logged).toContain("email");
    expect(logged.toLowerCase()).not.toContain("ana@clinica.co");
    expect(logged).not.toContain(HASH);
  });

  it("a corrupt id is not logged verbatim", async () => {
    poolQuery.mockResolvedValueOnce(found({ id: "ana@clinica.co" }));
    expect(await findStaffUserByEmail("ana@clinica.co")).toBeNull();
    expect(JSON.stringify(errorLog.mock.calls[0])).not.toContain("ana@clinica.co");
  });
});

describe("lookupStaffUserByEmail (8.7)", () => {
  it("tells a found person, no row and an unusable row apart", async () => {
    poolQuery.mockResolvedValueOnce(found()).mockResolvedValueOnce(NONE).mockResolvedValueOnce(found({ role: "owner" }));
    expect(await lookupStaffUserByEmail("ana@clinica.co")).toMatchObject({ kind: "found", user: { id: ID } });
    expect(await lookupStaffUserByEmail("nadie@clinica.co")).toEqual({ kind: "absent" });
    expect(await lookupStaffUserByEmail("ana@clinica.co")).toEqual({ kind: "unusable" });
    expect(errorLog).toHaveBeenCalledTimes(1);
  });

  it("an email the table cannot hold is absent without a query", async () => {
    expect(await lookupStaffUserByEmail("   ")).toEqual({ kind: "absent" });
    expect(await lookupStaffUserByEmail(`${"a".repeat(250)}@x.co`)).toEqual({ kind: "absent" });
    expect(poolQuery).not.toHaveBeenCalled();
  });
});

describe("findStaffUserByEmail", () => {
  it("normalizes like the table (trim + lowercase); neither served from nor stored in the cache", async () => {
    poolQuery
      .mockResolvedValueOnce(found())
      .mockResolvedValueOnce(found({ session_epoch: 3 }))
      .mockResolvedValueOnce(found({ session_epoch: 4 }))
      .mockResolvedValueOnce(found({ session_epoch: 5 }));
    expect(await findStaffUserById(ID)).toMatchObject({ sessionEpoch: 0 });
    expect(await findStaffUserByEmail("  Ana@Clinica.CO \n")).toMatchObject({ id: ID, email: "ana@clinica.co", sessionEpoch: 3 });
    expect(await findStaffUserByEmail("ana@clinica.co")).toMatchObject({ sessionEpoch: 4 });
    expect(calls().slice(1)).toEqual([
      [FIND_STAFF_USER_BY_EMAIL_SQL, ["ana@clinica.co"]],
      [FIND_STAFF_USER_BY_EMAIL_SQL, ["ana@clinica.co"]],
    ]);
    expect(await findStaffUserById(ID)).toMatchObject({ sessionEpoch: 0 }); // still the id read
    invalidateStaffUser(ID);
    expect(await findStaffUserById(ID)).toMatchObject({ sessionEpoch: 5 });
  });

  it("a login read that finishes after a write cannot put the old row back", async () => {
    let resolveLogin!: (v: unknown) => void;
    poolQuery
      .mockImplementationOnce(() => new Promise((r) => { resolveLogin = r; }))
      .mockResolvedValueOnce({ rows: [{ session_epoch: 1 }], rowCount: 1 })
      .mockResolvedValueOnce(found({ session_epoch: 1 }));
    const login = findStaffUserByEmail("ana@clinica.co");
    await bumpStaffSessionEpoch(ID);
    resolveLogin(found({ session_epoch: 0 }));
    expect(await login).toMatchObject({ sessionEpoch: 0 });
    expect(await findStaffUserById(ID)).toMatchObject({ sessionEpoch: 1 });
  });

  it("unknown ⇒ null; empty or over 254 ⇒ null without a query", async () => {
    poolQuery.mockResolvedValueOnce(NONE);
    expect(await findStaffUserByEmail("nadie@clinica.co")).toBeNull();
    expect(await findStaffUserByEmail("   ")).toBeNull();
    expect(await findStaffUserByEmail(`${"a".repeat(250)}@x.co`)).toBeNull();
    expect(poolQuery).toHaveBeenCalledTimes(1);
    // 254 code points (> 254 UTF-16 units) still reaches the table, as its CHECK would allow it.
    poolQuery.mockResolvedValueOnce(NONE);
    await findStaffUserByEmail(`${"ñ".repeat(4)}${"😀".repeat(245)}@x.co`);
    expect(poolQuery).toHaveBeenCalledTimes(2);
  });

  it("returns inactive users as they are (the caller decides)", async () => {
    poolQuery.mockResolvedValueOnce(found({ active: false }));
    expect(await findStaffUserByEmail("ana@clinica.co")).toMatchObject({ active: false });
  });
});

describe("writes", () => {
  it("recordStaffLogin stamps last_login_at; false when no row", async () => {
    poolQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 }).mockResolvedValueOnce(NONE);
    expect(await recordStaffLogin(ID)).toBe(true);
    expect(await recordStaffLogin(ID)).toBe(false);
    expect(calls()[0]).toEqual([RECORD_STAFF_LOGIN_SQL, [ID]]);
  });

  it("rehash is conditional on the hash the login verified", async () => {
    poolQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 }).mockResolvedValueOnce(NONE);
    expect(await updateStaffPasswordHash(ID, NEW_HASH, { kind: "rehash", expectedHash: HASH })).toBe(true);
    expect(await updateStaffPasswordHash(ID, NEW_HASH, { kind: "rehash", expectedHash: HASH })).toBe(false);
    expect(calls()[0]).toEqual([REHASH_STAFF_PASSWORD_SQL, [ID, NEW_HASH, HASH]]);
    expect(REHASH_STAFF_PASSWORD_SQL).not.toMatch(/must_change_password|password_changed_at/);
  });

  it("change stamps password_changed_at and clears must_change_password", async () => {
    poolQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });
    expect(await updateStaffPasswordHash(ID, NEW_HASH, { kind: "change", expectedHash: HASH, expectedEpoch: 0 })).toBe(true);
    expect(calls()[0]).toEqual([CHANGE_STAFF_PASSWORD_SQL, [ID, NEW_HASH, HASH, 0]]);
    // 8.8: a reset or a deactivation in between wins.
    expect(CHANGE_STAFF_PASSWORD_SQL).toMatch(/WHERE id = \$1 AND password_hash = \$3 AND active AND session_epoch = \$4$/);
    expect(CHANGE_STAFF_PASSWORD_SQL).toMatch(/password_changed_at = now\(\)/);
    expect(CHANGE_STAFF_PASSWORD_SQL).toMatch(/must_change_password = false/);
  });

  it("bumpStaffSessionEpoch returns the new epoch; null when no row; non-integer ⇒ typed error", async () => {
    poolQuery
      .mockResolvedValueOnce({ rows: [{ session_epoch: 4 }], rowCount: 1 })
      .mockResolvedValueOnce(NONE)
      .mockResolvedValueOnce({ rows: [{ session_epoch: "4" }], rowCount: 1 });
    expect(await bumpStaffSessionEpoch(ID)).toBe(4);
    expect(await bumpStaffSessionEpoch(ID)).toBeNull();
    await expect(bumpStaffSessionEpoch(ID)).rejects.toMatchObject({ code: "query_failed" });
    expect(calls()[0]).toEqual([BUMP_STAFF_SESSION_EPOCH_SQL, [ID]]);
  });

  it.each([
    ["recordStaffLogin", () => recordStaffLogin(ID)],
    ["updateStaffPasswordHash", () => updateStaffPasswordHash(ID, NEW_HASH, { kind: "change", expectedHash: HASH, expectedEpoch: 0 })],
    ["bumpStaffSessionEpoch", () => bumpStaffSessionEpoch(ID)],
  ])("%s invalidates the cached row, even when it fails", async (_name, writeFn) => {
    poolQuery
      .mockResolvedValueOnce(found())
      .mockResolvedValueOnce({ rows: [{ session_epoch: 1 }], rowCount: 1 })
      .mockResolvedValueOnce(found({ session_epoch: 1 }))
      .mockRejectedValueOnce(new Error("Query read timeout"))
      .mockResolvedValueOnce(found({ session_epoch: 2 }));
    await findStaffUserById(ID);
    await writeFn();
    expect(await findStaffUserById(ID)).toMatchObject({ sessionEpoch: 1 });
    await expect(writeFn()).rejects.toMatchObject({ code: "timeout" });
    expect(await findStaffUserById(ID)).toMatchObject({ sessionEpoch: 2 });
    expect(poolQuery).toHaveBeenCalledTimes(5);
  });

  it("caller bugs are RangeError, before any query: bad id, malformed hash", async () => {
    await expect(recordStaffLogin("legacy:admin")).rejects.toBeInstanceOf(RangeError);
    await expect(bumpStaffSessionEpoch("")).rejects.toBeInstanceOf(RangeError);
    for (const bad of ["", "texto plano", "scrypt.0.8.1.c2FsdA.a2V5", `scrypt.1.1.1.${"a".repeat(600)}.b`]) {
      await expect(updateStaffPasswordHash(ID, bad, { kind: "change", expectedHash: HASH, expectedEpoch: 0 })).rejects.toBeInstanceOf(RangeError);
    }
    expect(poolQuery).not.toHaveBeenCalled();
  });
});
