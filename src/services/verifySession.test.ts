import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { poolQuery } = vi.hoisted(() => ({ poolQuery: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query: poolQuery }) }));

import { StaffUserStoreError, verifySession } from "@/services/auth";
import { signLegacySessionToken } from "@/services/sessionToken";
import { bumpStaffSessionEpoch, clearStaffUserCache, STAFF_USER_CACHE_TTL_MS } from "@/services/staffUserStore";
import { STAFF_ID, STAFF_NEW_HASH, staffRowResult, staffSessionToken } from "@/test/staffSession";

/**
 * T8 (8.6, §13.2-C) — `verifySession`, the DAL: a person's token against their
 * `staff_users` row, through the REAL store (60 s cache) over a fake pool, with
 * a fake clock. Acceptance of 8.6: deactivated ⇒ refused in ≤ 60 s; password
 * changed ⇒ old token refused; role changed ⇒ the old token gets no admin;
 * database failure ⇒ an error (503 upstream), never `null` and never a pass.
 */

const T0 = new Date("2026-10-13T12:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  poolQuery.mockReset();
  clearStaffUserCache();
  process.env.JWT_SECRET = "test-secret-key-0123456789";
  process.env.ADMIN_PASSWORD_HASH = "admin-hash";
  process.env.EMPLOYEE_PASSWORD_HASH = "employee-hash";
  delete process.env.LEGACY_SHARED_LOGIN;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const key of ["JWT_SECRET", "ADMIN_PASSWORD_HASH", "EMPLOYEE_PASSWORD_HASH", "LEGACY_SHARED_LOGIN"]) {
    delete process.env[key];
  }
});

const advance = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));

describe("verifySession — person sessions", () => {
  it("accepts the token of an active person whose row still matches it", async () => {
    poolQuery.mockResolvedValue(staffRowResult());
    const payload = await verifySession(await staffSessionToken());
    expect(payload).toMatchObject({ sub: STAFF_ID, role: "employee", admin: false });
    expect(poolQuery).toHaveBeenCalledTimes(1);
  });

  it("reads the row once per instance and minute, not once per request", async () => {
    poolQuery.mockResolvedValue(staffRowResult());
    const token = await staffSessionToken();
    for (let i = 0; i < 5; i++) expect(await verifySession(token)).not.toBeNull();
    expect(poolQuery).toHaveBeenCalledTimes(1);
  });

  it("a DEACTIVATED person is refused within 60 s (the cache), and right after it", async () => {
    poolQuery.mockResolvedValue(staffRowResult());
    const token = await staffSessionToken();
    expect(await verifySession(token)).not.toBeNull();

    poolQuery.mockResolvedValue(staffRowResult({ active: false, session_epoch: 1 }));
    advance(STAFF_USER_CACHE_TTL_MS - 1);
    expect(await verifySession(token)).not.toBeNull(); // still the cached row: the documented ≤ 60 s
    advance(1);
    expect(await verifySession(token)).toBeNull();
  });

  it("a deactivated row is refused even if its epoch was not bumped", async () => {
    poolQuery.mockResolvedValue(staffRowResult({ active: false }));
    expect(await verifySession(await staffSessionToken())).toBeNull();
  });

  it("a CHANGED password kills the old token", async () => {
    const token = await staffSessionToken();
    poolQuery.mockResolvedValue(staffRowResult({ password_hash: STAFF_NEW_HASH }));
    expect(await verifySession(token)).toBeNull();
    // …and a token issued for the new hash verifies.
    expect(await verifySession(await staffSessionToken({ password_hash: STAFF_NEW_HASH }))).not.toBeNull();
  });

  it("«cerrar sesiones» (epoch + 1) kills it at once in the instance that wrote it", async () => {
    poolQuery.mockResolvedValueOnce(staffRowResult());
    const token = await staffSessionToken();
    expect(await verifySession(token)).not.toBeNull();
    poolQuery.mockResolvedValueOnce({ rows: [{ session_epoch: 1 }], rowCount: 1 });
    expect(await bumpStaffSessionEpoch(STAFF_ID)).toBe(1);
    poolQuery.mockResolvedValue(staffRowResult({ session_epoch: 1 }));
    expect(await verifySession(token)).toBeNull(); // the write invalidated the cached row
  });

  it("a ROLE change refuses the old token: a demoted admin keeps no admin", async () => {
    const adminToken = await staffSessionToken({ role: "admin" });
    poolQuery.mockResolvedValue(staffRowResult({ role: "employee" }));
    expect(await verifySession(adminToken)).toBeNull();
  });

  it("a promoted employee's old token is refused too (re-login picks up the new role)", async () => {
    const employeeToken = await staffSessionToken();
    poolQuery.mockResolvedValue(staffRowResult({ role: "admin" }));
    expect(await verifySession(employeeToken)).toBeNull();
  });

  it("refuses a token whose mcp disagrees with the row", async () => {
    poolQuery.mockResolvedValue(staffRowResult({ must_change_password: true }));
    expect(await verifySession(await staffSessionToken())).toBeNull();
  });

  it("refuses a token for a person who does not exist (or whose row is corrupt)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    poolQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    expect(await verifySession(await staffSessionToken())).toBeNull();
    clearStaffUserCache();
    poolQuery.mockResolvedValue(staffRowResult({ role: "owner" }));
    expect(await verifySession(await staffSessionToken())).toBeNull();
  });

  it("8.16: a token issued AFTER the cached row (change on another instance) gets one fresh read and verifies", async () => {
    // This instance cached the row before the password change…
    poolQuery.mockResolvedValue(staffRowResult({ must_change_password: true }));
    expect(await verifySession(await staffSessionToken({ must_change_password: true }))).not.toBeNull();
    // …another instance changed it and issued this token.
    advance(10_000);
    poolQuery.mockResolvedValue(staffRowResult({ password_hash: STAFF_NEW_HASH }));
    const fresh = await staffSessionToken({ password_hash: STAFF_NEW_HASH });
    expect(await verifySession(fresh)).not.toBeNull();
    expect(poolQuery).toHaveBeenCalledTimes(2);
    // The re-read replaced the cached row: next request is a hit.
    expect(await verifySession(fresh)).not.toBeNull();
    expect(poolQuery).toHaveBeenCalledTimes(2);
  });

  it("8.16: a recent token the fresh row still refuses ⇒ null after exactly one re-read", async () => {
    poolQuery.mockResolvedValue(staffRowResult({ session_epoch: 1 }));
    expect(await verifySession(await staffSessionToken())).toBeNull();
    expect(poolQuery).toHaveBeenCalledTimes(2);
  });

  it("8.16: a token older than the cache TTL is refused from the cached row, without a re-read", async () => {
    const old = await staffSessionToken();
    advance(STAFF_USER_CACHE_TTL_MS + 1_000);
    poolQuery.mockResolvedValue(staffRowResult({ session_epoch: 1 }));
    expect(await verifySession(old)).toBeNull();
    expect(await verifySession(old)).toBeNull();
    expect(poolQuery).toHaveBeenCalledTimes(1);
  });

  it("a DATABASE FAILURE throws StaffUserStoreError — not null (401), not a pass", async () => {
    poolQuery.mockRejectedValue(new Error("connect ECONNREFUSED"));
    await expect(verifySession(await staffSessionToken())).rejects.toBeInstanceOf(StaffUserStoreError);
  });

  it("a timeout is the same typed error", async () => {
    poolQuery.mockRejectedValue(new Error("Query read timeout"));
    await expect(verifySession(await staffSessionToken())).rejects.toMatchObject({ code: "timeout" });
  });

  it("a failure is not cached: the next request reads again", async () => {
    poolQuery.mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    const token = await staffSessionToken();
    await expect(verifySession(token)).rejects.toBeInstanceOf(StaffUserStoreError);
    poolQuery.mockResolvedValueOnce(staffRowResult());
    expect(await verifySession(token)).not.toBeNull();
  });
});

describe("verifySession — shared (legacy) sessions", () => {
  it("are checked without reading staff_users (the database may be down)", async () => {
    poolQuery.mockRejectedValue(new Error("must not be called"));
    const payload = await verifySession((await signLegacySessionToken("admin", "admin@vet.com"))!);
    expect(payload).toMatchObject({ sub: "legacy:admin", admin: true });
    expect(poolQuery).not.toHaveBeenCalled();
  });

  it("are refused with LEGACY_SHARED_LOGIN=off", async () => {
    const token = (await signLegacySessionToken("employee", "r@vet.com"))!;
    process.env.LEGACY_SHARED_LOGIN = "off";
    expect(await verifySession(token)).toBeNull();
  });

  it("garbage never reaches the database", async () => {
    expect(await verifySession("not.a.jwt")).toBeNull();
    expect(poolQuery).not.toHaveBeenCalled();
  });
});
