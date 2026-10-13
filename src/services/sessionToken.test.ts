import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { poolQuery } = vi.hoisted(() => ({ poolQuery: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query: poolQuery }) }));

import {
  LEGACY_SUBJECTS,
  credentialFingerprint,
  isLegacySharedLoginEnabled,
  sessionUserId,
  signLegacySessionToken,
  staffSessionVersion,
  verifySessionOptimistic,
} from "@/services/sessionToken";
import { signSessionToken, verifySignedToken } from "@/services/jwt";
import { STAFF_HASH, STAFF_ID, STAFF_NEW_HASH, staffSessionToken } from "@/test/staffSession";

/**
 * T8 (8.6, §13.2-C) — the checks that need no I/O: the proxy's optimistic
 * verification, the shared-login switch and how `sv` is derived. The pool is
 * mocked only to prove nothing here ever touches it.
 */

const ENV_KEYS = ["JWT_SECRET", "ADMIN_PASSWORD_HASH", "EMPLOYEE_PASSWORD_HASH", "LEGACY_SHARED_LOGIN"] as const;

beforeEach(() => {
  poolQuery.mockReset();
  poolQuery.mockRejectedValue(new Error("the optimistic check must not query"));
  process.env.JWT_SECRET = "test-secret-key-0123456789";
  process.env.ADMIN_PASSWORD_HASH = "admin-hash";
  process.env.EMPLOYEE_PASSWORD_HASH = "employee-hash";
  delete process.env.LEGACY_SHARED_LOGIN;
});
afterEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
  expect(poolQuery).not.toHaveBeenCalled();
});

describe("isLegacySharedLoginEnabled", () => {
  it("is on when the variable is absent (phase 1 default: nobody locked out)", () => {
    expect(isLegacySharedLoginEnabled()).toBe(true);
  });

  it.each(["off", "OFF", " Off "])("is off for %j", (value) => {
    process.env.LEGACY_SHARED_LOGIN = value;
    expect(isLegacySharedLoginEnabled()).toBe(false);
  });

  it.each(["on", "", "0", "false", "of"])("stays on for anything but off (%j)", (value) => {
    process.env.LEGACY_SHARED_LOGIN = value;
    expect(isLegacySharedLoginEnabled()).toBe(true);
  });
});

describe("verifySessionOptimistic — shared (legacy) tokens", () => {
  it("accepts a fresh legacy token for each role, with sub legacy:<role>", async () => {
    for (const role of ["admin", "employee"] as const) {
      const payload = await verifySessionOptimistic((await signLegacySessionToken(role, `${role}@vet.com`))!);
      expect(payload).toMatchObject({ sub: LEGACY_SUBJECTS[role], role, admin: role === "admin", mcp: false });
    }
  });

  it("keeps A-3: its sv is the credential fingerprint, and rotating the hash kills it", async () => {
    const token = (await signLegacySessionToken("employee", "r@vet.com"))!;
    expect((await verifySignedToken(token))?.sv).toBe(await credentialFingerprint("employee"));
    process.env.EMPLOYEE_PASSWORD_HASH = "rotated";
    expect(await verifySessionOptimistic(token)).toBeNull();
  });

  it("fails closed when the role's hash is gone", async () => {
    const token = (await signLegacySessionToken("admin", "a@vet.com"))!;
    delete process.env.ADMIN_PASSWORD_HASH;
    expect(await verifySessionOptimistic(token)).toBeNull();
  });

  it("is REJECTED once LEGACY_SHARED_LOGIN=off (phase 4)", async () => {
    const token = (await signLegacySessionToken("admin", "a@vet.com"))!;
    process.env.LEGACY_SHARED_LOGIN = "off";
    expect(await verifySessionOptimistic(token)).toBeNull();
  });

  it("rejects legacy:employee carrying role admin, even with the admin fingerprint", async () => {
    const forged = await signSessionToken({
      sub: LEGACY_SUBJECTS.employee,
      role: "admin",
      sv: (await credentialFingerprint("admin"))!,
      mcp: false,
      email: "x@vet.com",
    });
    expect(await verifySessionOptimistic(forged)).toBeNull();
  });

  it("signLegacySessionToken returns null without that role's hash", async () => {
    delete process.env.EMPLOYEE_PASSWORD_HASH;
    expect(await signLegacySessionToken("employee", "r@vet.com")).toBeNull();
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

  it("still works with the shared login off", async () => {
    process.env.LEGACY_SHARED_LOGIN = "off";
    expect(await verifySessionOptimistic(await staffSessionToken())).not.toBeNull();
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
  it("is the staff id for a person and null for a shared session", () => {
    expect(sessionUserId({ sub: STAFF_ID })).toBe(STAFF_ID);
    expect(sessionUserId({ sub: LEGACY_SUBJECTS.admin })).toBeNull();
    expect(sessionUserId({ sub: LEGACY_SUBJECTS.employee })).toBeNull();
  });
});
