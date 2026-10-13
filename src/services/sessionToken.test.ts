import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { poolQuery } = vi.hoisted(() => ({ poolQuery: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query: poolQuery }) }));

import { sessionUserId, staffSessionVersion, verifySessionOptimistic } from "@/services/sessionToken";
import { signSessionToken } from "@/services/jwt";
import { STAFF_HASH, STAFF_ID, STAFF_NEW_HASH, staffSessionToken } from "@/test/staffSession";

/**
 * T8 (8.6, §13.2-C) — the checks that need no I/O: the proxy's optimistic
 * verification and how `sv` is derived. The pool is mocked only to prove
 * nothing here ever touches it.
 */

const ENV_KEYS = ["JWT_SECRET", "ADMIN_PASSWORD_HASH", "EMPLOYEE_PASSWORD_HASH", "LEGACY_SHARED_LOGIN"] as const;

beforeEach(() => {
  poolQuery.mockReset();
  poolQuery.mockRejectedValue(new Error("the optimistic check must not query"));
  process.env.JWT_SECRET = "test-secret-key-0123456789";
});
afterEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
  expect(poolQuery).not.toHaveBeenCalled();
});

describe("verifySessionOptimistic — shared-login tokens (8.20: removed)", () => {
  // A `legacy:*` token issued before 8.20 is still correctly SIGNED for up to a
  // TTL. Removing the shared login must kill it whatever the environment still
  // holds — including the old variables left behind, or the switch absent
  // (which used to mean «on»).
  it.each(["admin", "employee"] as const)("rejects a correctly signed legacy:%s token", async (role) => {
    Object.assign(process.env, { ADMIN_PASSWORD_HASH: "admin-hash", EMPLOYEE_PASSWORD_HASH: "employee-hash" });
    const token = await signSessionToken({ sub: `legacy:${role}`, role, sv: "fingerprint", mcp: false, email: `${role}@vet.com` });
    expect(await verifySessionOptimistic(token)).toBeNull();
    process.env.LEGACY_SHARED_LOGIN = "on";
    expect(await verifySessionOptimistic(token)).toBeNull();
  });
});

describe("verifySessionOptimistic — person tokens", () => {
  it("accepts a signed person token WITHOUT reading staff_users (that is the DAL's job)", async () => {
    const payload = await verifySessionOptimistic(await staffSessionToken());
    expect(payload).toMatchObject({ sub: STAFF_ID, role: "employee", admin: false, email: "ana@clinica.co" });
  });

  it("carries mcp for the proxy (8.8)", async () => {
    expect((await verifySessionOptimistic(await staffSessionToken({ must_change_password: true })))?.mcp).toBe(true);
  });

  it.each(["legacy:owner", "not-a-uuid", STAFF_ID.toUpperCase(), `${STAFF_ID} `])("rejects sub %j", async (sub) => {
    const token = await signSessionToken({ sub, role: "admin", sv: "x", mcp: false, email: "x@vet.com" });
    expect(await verifySessionOptimistic(token)).toBeNull();
  });

  it("rejects garbage and tampered tokens", async () => {
    const token = await staffSessionToken();
    expect(await verifySessionOptimistic("not.a.jwt")).toBeNull();
    expect(await verifySessionOptimistic(`${token.slice(0, -3)}AAA`)).toBeNull();
  });
});

describe("staffSessionVersion (sv of a person)", () => {
  const base = { id: STAFF_ID, passwordHash: STAFF_HASH, sessionEpoch: 0 };

  it("is stable for the same id, hash and epoch", async () => {
    expect(await staffSessionVersion(base)).toBe(await staffSessionVersion({ ...base }));
  });

  it("changes with the password hash, the epoch, the id and JWT_SECRET", async () => {
    const sv = await staffSessionVersion(base);
    expect(await staffSessionVersion({ ...base, passwordHash: STAFF_NEW_HASH })).not.toBe(sv);
    expect(await staffSessionVersion({ ...base, sessionEpoch: 1 })).not.toBe(sv);
    expect(await staffSessionVersion({ ...base, id: "1b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4" })).not.toBe(sv);
    process.env.JWT_SECRET = "another-secret-key-0123456789";
    expect(await staffSessionVersion(base)).not.toBe(sv);
  });

  it("ignores the case of the id (Postgres prints it lowercase)", async () => {
    expect(await staffSessionVersion({ ...base, id: STAFF_ID.toUpperCase() })).toBe(await staffSessionVersion(base));
  });

  it("never embeds the hash", async () => {
    expect(await staffSessionVersion(base)).not.toContain(STAFF_HASH.split(".")[4]);
  });
});

describe("sessionUserId", () => {
  it("is the staff id of the person", () => {
    expect(sessionUserId({ sub: STAFF_ID })).toBe(STAFF_ID);
  });
});
