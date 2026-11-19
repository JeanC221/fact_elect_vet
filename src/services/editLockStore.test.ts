import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { resolve } from "node:path";
import { SRC, allApiRoutes, reachableFrom } from "@/test/importGraph";

/**
 * Task 5.6 — the soft edit lock store. The SQL itself (two workstations,
 * takeover, expired lock, foreign DELETE, a 10-way race, the 1-hour prune,
 * a row lock held elsewhere → timeout) was run against a real Postgres 16 with
 * the 5.1 DDL (`docs/AUDIT_REPORT.md` §9.3, 5.6); here a fake pool pins the
 * contract: bounded transaction, parameters, typed errors, no holder id out.
 */

const { queryMock, clientLog, poolQuery, connectMock } = vi.hoisted(() => {
  /** Parameterised statements only (the lock SQL). */
  const queryMock = vi.fn();
  const clientLog = { sql: [] as string[], released: [] as unknown[] };
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      clientLog.sql.push(sql.split("\n")[0]);
      if (params) return queryMock(sql, params);
      return { rows: [] };
    },
    release: (broken?: unknown) => clientLog.released.push(broken),
  };
  const connectMock = vi.fn(async () => client);
  /** Must stay unused: a bare `pool.query` has no server-side bound. */
  const poolQuery = vi.fn();
  return { queryMock, clientLog, poolQuery, connectMock };
});

vi.mock("@/services/db", () => ({
  getPool: () => ({ query: poolQuery, connect: connectMock }),
}));

import {
  acquireEditLock,
  releaseEditLock,
  EditLockError,
  ACQUIRE_EDIT_LOCK_SQL,
  LOCK_EDIT_LOCK_ROW_SQL,
  READ_EDIT_LOCK_HOLDER_SQL,
  RELEASE_EDIT_LOCK_SQL,
  EDIT_LOCK_TTL_SECONDS,
  EDIT_LOCK_HEARTBEAT_SECONDS,
  EDIT_LOCK_TIMEOUT_MS,
} from "./editLockStore";

const A = "a".repeat(32);
const SINCE = new Date("2026-10-06T15:00:00.000Z");
const UNTIL = new Date("2026-10-06T15:01:30.000Z");
const input = (extra: Partial<Parameters<typeof acquireEditLock>[0]> = {}) => ({
  consultationId: "c1",
  deviceId: A,
  role: "employee" as const,
  takeover: false,
  ...extra,
});

beforeEach(() => {
  queryMock.mockReset();
  poolQuery.mockReset();
  connectMock.mockClear();
  clientLog.sql = [];
  clientLog.released = [];
});
afterEach(() => vi.useRealTimers());

/** The row the first statement locks: `mine`/`live` as Postgres computes them. */
const current = (extra: Record<string, unknown> = {}) => ({
  mine: false, live: true, editing_role: "admin", editing_since: SINCE, editing_until: UNTIL, ...extra,
});
const NO_ROW = { rows: [] };
const ACQUIRED = { rows: [{ editing_since: SINCE, editing_until: UNTIL }] };

describe("acquireEditLock", () => {
  it("held: locks the row, then one upsert; TTL and takeover as parameters; timeout re-armed per statement", async () => {
    queryMock.mockResolvedValueOnce(NO_ROW).mockResolvedValueOnce(ACQUIRED);
    await expect(acquireEditLock(input({ takeover: true }))).resolves.toEqual({
      held: true, since: SINCE, until: UNTIL, tookOver: false,
    });
    expect(queryMock).toHaveBeenCalledTimes(2);
    expect(queryMock).toHaveBeenNthCalledWith(1, LOCK_EDIT_LOCK_ROW_SQL, ["c1", A, null]);
    expect(queryMock).toHaveBeenNthCalledWith(2, ACQUIRE_EDIT_LOCK_SQL, ["c1", A, "employee", EDIT_LOCK_TTL_SECONDS, true, null]);
    expect(clientLog.sql[0]).toBe("BEGIN");
    expect(clientLog.sql.filter((q) => q.startsWith("SET LOCAL statement_timeout = "))).toHaveLength(2);
    expect(clientLog.sql.at(-1)).toBe("COMMIT");
    expect(clientLog.released).toEqual([undefined]);
    expect(poolQuery).not.toHaveBeenCalled();
  });

  it("T8: a person's id goes in $6; the shared login writes NULL", async () => {
    const ID = "11111111-1111-4111-8111-111111111111";
    queryMock.mockResolvedValueOnce(NO_ROW).mockResolvedValueOnce(ACQUIRED);
    await acquireEditLock(input({ userId: ID }));
    expect(queryMock).toHaveBeenNthCalledWith(2, ACQUIRE_EDIT_LOCK_SQL, ["c1", A, "employee", EDIT_LOCK_TTL_SECONDS, false, ID]);
    expect(ACQUIRE_EDIT_LOCK_SQL).toContain("editing_user_id = EXCLUDED.editing_user_id");
  });

  it("T8: a refused acquisition names the holder by display_name, never by id", async () => {
    queryMock.mockResolvedValueOnce({ rows: [current({ editing_name: "Ana Pérez" })] }).mockResolvedValueOnce(NO_ROW);
    const result = await acquireEditLock(input());
    expect(result).toEqual({ held: false, holder: { role: "admin", name: "Ana Pérez", since: SINCE, until: UNTIL, sameUser: false } });
  });

  it("each statement gets only what is left of the bound, never 0 (which would disable it)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    queryMock.mockImplementationOnce(async () => {
      vi.setSystemTime(Date.now() + 4_000);
      return NO_ROW;
    }).mockResolvedValueOnce(ACQUIRED);
    await acquireEditLock(input());
    const bounds = clientLog.sql.filter((q) => q.startsWith("SET LOCAL")).map((q) => Number(q.split("= ")[1]));
    expect(bounds[0]).toBeLessThanOrEqual(EDIT_LOCK_TIMEOUT_MS);
    expect(bounds[1]).toBeLessThanOrEqual(EDIT_LOCK_TIMEOUT_MS - 4_000);
    expect(bounds[1]).toBeGreaterThan(0);
  });

  it("refused: the locked row is the holder — role and times, never its id; no extra read", async () => {
    queryMock.mockResolvedValueOnce({ rows: [current({ editing_since: SINCE.toISOString() })] }).mockResolvedValueOnce(NO_ROW);
    const result = await acquireEditLock(input());
    expect(result).toEqual({ held: false, holder: { role: "admin", name: null, since: SINCE, until: UNTIL, sameUser: false } });
    expect(JSON.stringify(result)).not.toContain("editing_by");
    expect(queryMock).toHaveBeenCalledTimes(2);
  });

  it("refused by a concurrent first insert (no row seen): reads the holder the upsert left locked", async () => {
    queryMock
      .mockResolvedValueOnce(NO_ROW)
      .mockResolvedValueOnce(NO_ROW)
      .mockResolvedValueOnce({ rows: [{ editing_role: "employee", editing_since: SINCE, editing_until: UNTIL }] });
    expect(await acquireEditLock(input())).toEqual({ held: false, holder: { role: "employee", name: null, since: SINCE, until: UNTIL, sameUser: false } });
    expect(queryMock).toHaveBeenNthCalledWith(3, READ_EDIT_LOCK_HOLDER_SQL, ["c1", null]);
  });

  it.each([
    ["a live foreign lock", current(), true],
    ["our own live lock", current({ mine: true }), false],
    ["an expired foreign lock", current({ live: false }), false],
    ["no row", undefined, false],
    ["`live` not strictly true", current({ live: "t" }), false],
  ])("tookOver from the locked row: %s → %s", async (_name, row, expected) => {
    queryMock.mockResolvedValueOnce({ rows: row ? [row] : [] }).mockResolvedValueOnce(ACQUIRED);
    expect(await acquireEditLock(input({ takeover: true }))).toMatchObject({ held: true, tookOver: expected });
  });

  it("a refusal without a live holder is invalid_row, never a silent «held»", async () => {
    queryMock.mockResolvedValueOnce(NO_ROW).mockResolvedValueOnce(NO_ROW).mockResolvedValueOnce(NO_ROW);
    await expect(acquireEditLock(input())).rejects.toMatchObject({ name: "EditLockError", code: "invalid_row" });
    expect(clientLog.sql.at(-1)).toBe("ROLLBACK");
  });

  it("a holder role outside the CHECK, or an unreadable time, is invalid_row", async () => {
    queryMock.mockResolvedValueOnce({ rows: [current({ editing_role: "root" })] }).mockResolvedValueOnce(NO_ROW);
    await expect(acquireEditLock(input())).rejects.toMatchObject({ code: "invalid_row" });
    queryMock.mockResolvedValueOnce(NO_ROW).mockResolvedValueOnce({ rows: [{ editing_since: "nope", editing_until: UNTIL }] });
    await expect(acquireEditLock(input())).rejects.toMatchObject({ code: "invalid_row" });
  });

  it.each([
    ["empty consultation", input({ consultationId: "" })],
    ["uppercase device", input({ deviceId: "A".repeat(32) })],
    ["31-hex device", input({ deviceId: "a".repeat(31) })],
    ["unknown role", input({ role: "root" as never })],
  ])("caller bug (%s) → RangeError without touching the database", async (_name, bad) => {
    await expect(acquireEditLock(bad)).rejects.toThrow(RangeError);
    expect(connectMock).not.toHaveBeenCalled();
  });
});

describe("releaseEditLock", () => {
  it("deletes only this workstation's row", async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [] });
    await expect(releaseEditLock("c1", A)).resolves.toEqual({ released: true });
    expect(queryMock).toHaveBeenCalledWith(RELEASE_EDIT_LOCK_SQL, ["c1", A]);
    expect(RELEASE_EDIT_LOCK_SQL).toMatch(/editing_by = \$2/);
    queryMock.mockResolvedValueOnce({ rowCount: 0, rows: [] });
    await expect(releaseEditLock("c1", A)).resolves.toEqual({ released: false });
  });

  it("malformed device → RangeError, no database", async () => {
    await expect(releaseEditLock("c1", "nope")).rejects.toThrow(RangeError);
    expect(connectMock).not.toHaveBeenCalled();
  });
});

describe("failures are typed", () => {
  it("a database error → query_failed, rolled back and returned to the pool", async () => {
    queryMock.mockRejectedValueOnce(new Error("relation does not exist"));
    const err = await acquireEditLock(input()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EditLockError);
    expect(err).toMatchObject({ code: "query_failed" });
    expect(clientLog.sql.at(-1)).toBe("ROLLBACK");
    expect(clientLog.released).toEqual([undefined]);
  });

  it("our statement_timeout (57014) → timeout", async () => {
    queryMock.mockRejectedValueOnce(Object.assign(new Error("canceling statement"), { code: "57014" }));
    await expect(releaseEditLock("c1", A)).rejects.toMatchObject({ code: "timeout" });
  });

  it("a pool that never connects → timeout at the bound; the late connection goes back unused", async () => {
    vi.useFakeTimers();
    let deliver!: (c: unknown) => void;
    const lateClient = { query: vi.fn(), release: vi.fn() };
    connectMock.mockImplementationOnce(() => new Promise((r) => { deliver = r as (c: unknown) => void; }));
    const pending = acquireEditLock(input()).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(EDIT_LOCK_TIMEOUT_MS);
    expect(await pending).toMatchObject({ code: "timeout" });
    deliver(lateClient);
    await vi.runAllTimersAsync();
    expect(lateClient.query).not.toHaveBeenCalled();
    expect(lateClient.release).toHaveBeenCalledTimes(1);
  });
});

describe("SQL shape (§9.2-E)", () => {
  it("one upsert that only overwrites our own, an expired or a taken-over lock", () => {
    expect(ACQUIRE_EDIT_LOCK_SQL).toMatch(/ON CONFLICT \(consultation_id\) DO UPDATE/);
    expect(ACQUIRE_EDIT_LOCK_SQL).toMatch(/WHERE l\.editing_by = EXCLUDED\.editing_by OR l\.editing_until <= now\(\) OR \$5/);
    expect(ACQUIRE_EDIT_LOCK_SQL).toMatch(/make_interval\(secs => \$4\)/);
  });

  it("the prune never touches the row being upserted and never waits on another acquisition's row", () => {
    expect(ACQUIRE_EDIT_LOCK_SQL).toMatch(/interval '1 hour' AND consultation_id <> \$1\s+FOR UPDATE SKIP LOCKED/);
  });

  it("the first statement locks the current row", () => {
    expect(LOCK_EDIT_LOCK_ROW_SQL).toMatch(/WHERE l\.consultation_id = \$1\s+FOR UPDATE OF l$/);
  });

  it("never touches invoice_claims or invoices", () => {
    for (const sql of [LOCK_EDIT_LOCK_ROW_SQL, ACQUIRE_EDIT_LOCK_SQL, READ_EDIT_LOCK_HOLDER_SQL, RELEASE_EDIT_LOCK_SQL]) {
      expect(sql).not.toMatch(/invoice/);
    }
  });

  it("TTL 90 s, heartbeat 30 s: three missed beats expire it (Jean's answer 3)", () => {
    expect(EDIT_LOCK_TTL_SECONDS).toBe(90);
    expect(EDIT_LOCK_HEARTBEAT_SECONDS * 3).toBe(EDIT_LOCK_TTL_SECONDS);
  });
});

/**
 * §9.2-E — the soft lock never gates emission: no route other than its own
 * endpoint reaches the store, directly or transitively (pattern of 2.15).
 */
describe("editLockStore — only the editing route uses it", () => {
  const STORE = resolve(SRC, "services/editLockStore.ts");
  const EDIT_ROUTE = "app/api/consultations/[id]/editing/route.ts";
  const FISCAL_ROUTES = [
    "app/api/invoices/route.ts",
    "app/api/credit-notes/route.ts",
    "app/api/partial-credit-notes/route.ts",
  ];
  const OTHER_ROUTES = allApiRoutes().filter((r) => r !== EDIT_ROUTE);

  it("every fiscal route is among the routes checked", () => {
    expect(OTHER_ROUTES).toEqual(expect.arrayContaining(FISCAL_ROUTES));
  });

  it.each(OTHER_ROUTES)("%s does not import editLockStore, even transitively", (route) => {
    const reached = reachableFrom(resolve(SRC, route));
    expect(reached.size).toBeGreaterThan(1);
    expect(reached.has(STORE)).toBe(false);
  });

  it("the editing route does import it (the walker can see it)", () => {
    expect(reachableFrom(resolve(SRC, EDIT_ROUTE)).has(STORE)).toBe(true);
  });
});

describe("PC6 — holder.sameUser (compared in SQL; the holder's id never leaves)", () => {
  const ID = "11111111-1111-4111-8111-111111111111";

  it("the caller's person is $3 of the locking read and $2 of the holder read; same_user maps to sameUser", async () => {
    queryMock.mockResolvedValueOnce({ rows: [current({ same_user: true })] }).mockResolvedValueOnce(NO_ROW);
    const result = await acquireEditLock(input({ userId: ID }));
    expect(queryMock).toHaveBeenNthCalledWith(1, LOCK_EDIT_LOCK_ROW_SQL, ["c1", A, ID]);
    expect(result).toMatchObject({ held: false, holder: { sameUser: true } });
    expect(LOCK_EDIT_LOCK_ROW_SQL).toMatch(/COALESCE\(l\.editing_user_id = \$3::uuid, false\) AS same_user/);
    expect(READ_EDIT_LOCK_HOLDER_SQL).toMatch(/COALESCE\(l\.editing_user_id = \$2::uuid, false\) AS same_user/);
  });

  it("a concurrent first insert: the holder read carries the person too", async () => {
    queryMock.mockResolvedValueOnce(NO_ROW).mockResolvedValueOnce(NO_ROW)
      .mockResolvedValueOnce({ rows: [{ editing_role: "employee", editing_since: SINCE, editing_until: UNTIL, same_user: true }] });
    const result = await acquireEditLock(input({ userId: ID }));
    expect(queryMock).toHaveBeenNthCalledWith(3, READ_EDIT_LOCK_HOLDER_SQL, ["c1", ID]);
    expect(result).toMatchObject({ held: false, holder: { sameUser: true } });
  });

  it("no person (shared login) or a non-literal-true answer ⇒ false", async () => {
    queryMock.mockResolvedValueOnce({ rows: [current({ same_user: null })] }).mockResolvedValueOnce(NO_ROW);
    expect(await acquireEditLock(input({ userId: null }))).toMatchObject({ held: false, holder: { sameUser: false } });
    expect(queryMock).toHaveBeenNthCalledWith(1, LOCK_EDIT_LOCK_ROW_SQL, ["c1", A, null]);
  });
});
