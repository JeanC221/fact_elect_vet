import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** `staff_users` behind the store (T8, 8.7): rows by email/id; writes recorded. */
const { db } = vi.hoisted(() => ({
  db: {
    rows: [] as Record<string, unknown>[],
    fail: null as Error | null,
    failWrites: null as Error | null,
    rehashApplies: true,
    calls: [] as Array<{ text: string; values: unknown[] }>,
  },
}));
vi.mock("@/services/db", () => ({
  getPool: () => ({
    query: async ({ text, values }: { text: string; values: unknown[] }) => {
      db.calls.push({ text, values });
      if (db.fail) throw db.fail;
      if (text.startsWith("SELECT")) {
        const column = /WHERE email = \$1/.test(text) ? "email" : "id";
        const rows = db.rows.filter((r) => r[column] === values[0]);
        return { rows, rowCount: rows.length };
      }
      if (db.failWrites) throw db.failWrites;
      const row = db.rows.find((r) => r.id === values[0]);
      if (!row) return { rows: [], rowCount: 0 };
      if (/SET password_hash = \$2\s+WHERE id = \$1 AND password_hash = \$3/.test(text)) {
        if (!db.rehashApplies || row.password_hash !== values[2]) return { rows: [], rowCount: 0 };
        row.password_hash = values[1];
      }
      return { rows: [], rowCount: 1 };
    },
  }),
}));

import {
  AuthError,
  authenticate,
  credentialFingerprint,
  recordLogin,
  verifySession,
} from "@/services/auth";
import { signSessionToken, verifySignedToken } from "@/services/jwt";
import { LEGACY_SUBJECTS } from "@/services/sessionToken";
import { hashPassword, needsRehash, verifyPassword } from "@/services/passwordHash";
import { clearStaffUserCache, REHASH_STAFF_PASSWORD_SQL, RECORD_STAFF_LOGIN_SQL } from "@/services/staffUserStore";
import { STAFF_ID, staffRow } from "@/test/staffSession";

beforeEach(() => {
  db.rows = [];
  db.fail = null;
  db.failWrites = null;
  db.rehashApplies = true;
  db.calls = [];
  clearStaffUserCache();
});

/**
 * Multi-role authentication: a SEPARATE admin account (ADMIN_EMAIL +
 * ADMIN_PASSWORD_HASH) and receptionist account (EMPLOYEE_EMAIL +
 * EMPLOYEE_PASSWORD_HASH). Only a hash of each password lives in the
 * environment — never the plaintext.
 *
 * D1 (2026-09-17): those hashes are now salted scrypt, not the unsalted
 * single-round SHA-256 that A-2 documented as crackable offline. The vectors
 * below are real hashes of the two test passwords, frozen so the suite exercises
 * the same stored format production will hold:
 *   "Adm1n#2026" -> ADMIN_SCRYPT_HASH
 *   "S3gura#123" -> EMPLOYEE_SCRYPT_HASH
 * Their pre-D1 SHA-256 equivalents are kept as LEGACY_* to prove the old format
 * is refused rather than quietly honoured.
 */
const ADMIN_SCRYPT_HASH =
  "scrypt.16384.8.1.3J0Eb9fjvJjCDl-_y17rLw.UCgIE4eGYZoZ_Flx255wVFWOZLBp1-6k_uEOkST86Po";
const EMPLOYEE_SCRYPT_HASH =
  "scrypt.16384.8.1.QVdYV9aeRD4EfcHDavXZPQ.eMzVfxSepX5ikAfXznPYQ_rsQUdeu-nYKyIsXxIeUr8";
const LEGACY_ADMIN_SHA256 = "iL6Yk8-LKL5_uoAvc09ZYGMWJ_zi_1Hyzr74hhObOLc";

describe("authenticate (multi-role: admin + receptionist)", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret-key-0123456789";
    process.env.EMPLOYEE_EMAIL = "recepcion@vet.com";
    process.env.EMPLOYEE_PASSWORD_HASH = EMPLOYEE_SCRYPT_HASH;
    process.env.ADMIN_EMAIL = "admin@vet.com";
    process.env.ADMIN_PASSWORD_HASH = ADMIN_SCRYPT_HASH;
  });
  afterEach(() => {
    delete process.env.JWT_SECRET;
    delete process.env.EMPLOYEE_EMAIL;
    delete process.env.EMPLOYEE_PASSWORD_HASH;
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD_HASH;
  });

  it("logs in the administrator with admin=true", async () => {
    const { token, admin } = await authenticate("admin@vet.com", "Adm1n#2026");
    expect(admin).toBe(true);
    const payload = await verifySession(token);
    expect(payload?.admin).toBe(true);
    expect(payload?.email).toBe("admin@vet.com");
  });

  it("logs in the receptionist with admin=false", async () => {
    const { token, admin } = await authenticate("recepcion@vet.com", "S3gura#123");
    expect(admin).toBe(false);
    const payload = await verifySession(token);
    expect(payload?.admin).toBe(false);
    expect(payload?.email).toBe("recepcion@vet.com");
  });

  it("accepts the admin email regardless of case + surrounding whitespace", async () => {
    const { admin } = await authenticate("  Admin@VET.com ", "Adm1n#2026");
    expect(admin).toBe(true);
  });

  it("rejects the administrator account with the wrong password", async () => {
    await expect(authenticate("admin@vet.com", "wrongpass")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
  });

  it("rejects the receptionist account with the wrong password", async () => {
    await expect(authenticate("recepcion@vet.com", "wrongpass")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
  });

  it("does not let the receptionist password unlock the admin account", async () => {
    await expect(authenticate("admin@vet.com", "S3gura#123")).rejects.toBeInstanceOf(AuthError);
  });

  it("falls back to invalid_credentials when only the receptionist set is configured", async () => {
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD_HASH;
    await expect(authenticate("admin@vet.com", "Adm1n#2026")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
  });

  it("answers invalid_credentials (not a deployment fault) when no shared set is configured", async () => {
    // T8 (8.7): with people in `staff_users`, no env pair is the normal state
    // after phase 5, not a misconfiguration.
    delete process.env.EMPLOYEE_EMAIL;
    delete process.env.EMPLOYEE_PASSWORD_HASH;
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD_HASH;
    await expect(authenticate("a@b.com", "password123")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
  });

  it("returns no user id for a shared login (T8, 8.7)", async () => {
    expect((await authenticate("admin@vet.com", "Adm1n#2026")).userId).toBeNull();
  });

  it("throws missing_credentials when JWT_SECRET is unset", async () => {
    delete process.env.JWT_SECRET;
    await expect(authenticate("admin@vet.com", "Adm1n#2026")).rejects.toMatchObject({
      code: "missing_credentials",
    });
  });

  // ---- D1: the stored hash format ----

  it("REFUSES a pre-D1 SHA-256 hash loudly, as a configuration fault", async () => {
    // Not `invalid_credentials`: the password is right, the DEPLOYMENT is
    // wrong. Reporting a wrong password here would send the owner hunting for a
    // typo instead of regenerating the hash, and would leave the weak format
    // working by accident if a fallback ever crept in.
    process.env.ADMIN_PASSWORD_HASH = LEGACY_ADMIN_SHA256;
    await expect(authenticate("admin@vet.com", "Adm1n#2026")).rejects.toMatchObject({
      code: "missing_credentials",
    });
  });

  it("refuses a legacy hash on the OTHER role too, before anyone tries to log in with it", async () => {
    // A half-migrated environment is caught on the first login attempt by
    // EITHER account, not only by the account whose hash was forgotten.
    process.env.EMPLOYEE_PASSWORD_HASH = LEGACY_ADMIN_SHA256;
    await expect(authenticate("admin@vet.com", "Adm1n#2026")).rejects.toMatchObject({
      code: "missing_credentials",
    });
  });

  it("rejects an unknown email with invalid_credentials", async () => {
    // Timing note, not asserted here because a timing assertion would be flaky:
    // `authenticate` performs exactly one scrypt derivation whether or not the
    // email matched, so an unknown address cannot be distinguished from a known
    // one by response time. See the comment in `authenticate`.
    await expect(authenticate("desconocido@vet.com", "Adm1n#2026")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
  });
});

/**
 * A-3 — credential fingerprint (`cv` claim).
 *
 * The fingerprint is HMAC-SHA256(JWT_SECRET, "<role>:" + <PASSWORD_HASH>),
 * base64url. It is what binds a session token to the credential it was issued
 * under, so rotating a PASSWORD_HASH in Vercel kills the tokens signed under
 * the old one — see `docs/DISENO_A3_REVOCACION.md` §3.
 *
 * Keyed with JWT_SECRET, NOT a bare sha256: the JWT payload is base64url, not
 * encrypted, so a bare digest of the password hash would publish an
 * offline-crackable artifact in the cookie that outlives the session's expiry.
 */
describe("credentialFingerprint (A-3)", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret-key-0123456789";
    process.env.EMPLOYEE_PASSWORD_HASH = EMPLOYEE_SCRYPT_HASH;
    process.env.ADMIN_PASSWORD_HASH = ADMIN_SCRYPT_HASH;
  });
  afterEach(() => {
    delete process.env.JWT_SECRET;
    delete process.env.EMPLOYEE_PASSWORD_HASH;
    delete process.env.ADMIN_PASSWORD_HASH;
  });

  it("is stable across calls for the same role and hash", async () => {
    const a = await credentialFingerprint("admin");
    const b = await credentialFingerprint("admin");
    expect(a).toBeTruthy();
    expect(a).toBe(b);
  });

  it("changes when that role's password hash is rotated", async () => {
    const before = await credentialFingerprint("admin");
    process.env.ADMIN_PASSWORD_HASH = "a-completely-different-password-hash-value";
    const after = await credentialFingerprint("admin");
    expect(after).not.toBe(before);
  });

  it("does not change when the OTHER role's hash is rotated", async () => {
    const before = await credentialFingerprint("employee");
    process.env.ADMIN_PASSWORD_HASH = "a-completely-different-password-hash-value";
    const after = await credentialFingerprint("employee");
    expect(after).toBe(before);
  });

  it("differs between roles even when both share the same password hash", async () => {
    // Plausible in a small clinic: the owner sets the same password for both
    // accounts. Without the role prefix in the HMAC message the two
    // fingerprints would be identical.
    process.env.ADMIN_PASSWORD_HASH = "identical-hash-for-both-accounts";
    process.env.EMPLOYEE_PASSWORD_HASH = "identical-hash-for-both-accounts";
    expect(await credentialFingerprint("admin")).not.toBe(
      await credentialFingerprint("employee"),
    );
  });

  it("is keyed by JWT_SECRET, so rotating the secret changes it", async () => {
    const before = await credentialFingerprint("admin");
    process.env.JWT_SECRET = "an-entirely-different-jwt-secret-value";
    const after = await credentialFingerprint("admin");
    expect(after).not.toBe(before);
  });

  it("never returns the raw password hash, nor embeds it", async () => {
    const hash = process.env.ADMIN_PASSWORD_HASH!;
    const fingerprint = await credentialFingerprint("admin");
    expect(fingerprint).not.toBe(hash);
    expect(fingerprint).not.toContain(hash);
  });

  it("returns null when that role's password hash is absent (fail-closed input)", async () => {
    delete process.env.ADMIN_PASSWORD_HASH;
    expect(await credentialFingerprint("admin")).toBeNull();
  });
});

/**
 * A-3 — `verifySession`, the real session check.
 *
 * This is what `proxy.ts`, `routeGuard.ts` and the pages call. It layers the
 * credential-revocation rule on top of `verifySignedToken` (signature + exp),
 * which on its own would happily accept a token issued under a password that
 * has since been rotated.
 */
describe("verifySession — credential revocation (A-3)", () => {
  const ADMIN_HASH = ADMIN_SCRYPT_HASH;
  const EMPLOYEE_HASH = EMPLOYEE_SCRYPT_HASH;

  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret-key-0123456789";
    process.env.EMPLOYEE_EMAIL = "recepcion@vet.com";
    process.env.EMPLOYEE_PASSWORD_HASH = EMPLOYEE_HASH;
    process.env.ADMIN_EMAIL = "admin@vet.com";
    process.env.ADMIN_PASSWORD_HASH = ADMIN_HASH;
  });
  afterEach(() => {
    delete process.env.JWT_SECRET;
    delete process.env.EMPLOYEE_EMAIL;
    delete process.env.EMPLOYEE_PASSWORD_HASH;
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD_HASH;
  });

  it("accepts a freshly issued admin session", async () => {
    const { token } = await authenticate("admin@vet.com", "Adm1n#2026");
    const payload = await verifySession(token);
    expect(payload?.email).toBe("admin@vet.com");
    expect(payload?.admin).toBe(true);
  });

  it("accepts a freshly issued receptionist session", async () => {
    const { token } = await authenticate("recepcion@vet.com", "S3gura#123");
    expect((await verifySession(token))?.admin).toBe(false);
  });

  it("KILLS a live admin session once ADMIN_PASSWORD_HASH is rotated", async () => {
    // The whole point of A-3. Today this token would survive the rotation for
    // the rest of its 8h TTL, with the new password already live.
    const { token } = await authenticate("admin@vet.com", "Adm1n#2026");
    expect(await verifySession(token)).not.toBeNull();
    process.env.ADMIN_PASSWORD_HASH = "a-freshly-rotated-admin-password-hash";
    expect(await verifySession(token)).toBeNull();
  });

  it("KILLS a live receptionist session once EMPLOYEE_PASSWORD_HASH is rotated", async () => {
    const { token } = await authenticate("recepcion@vet.com", "S3gura#123");
    process.env.EMPLOYEE_PASSWORD_HASH = "a-freshly-rotated-employee-password-hash";
    expect(await verifySession(token)).toBeNull();
  });

  it("does NOT log the admin out when only the receptionist password is rotated", async () => {
    // Per-role granularity, free. A single global epoch row would have logged
    // the owner out alongside her staff.
    const { token } = await authenticate("admin@vet.com", "Adm1n#2026");
    process.env.EMPLOYEE_PASSWORD_HASH = "a-freshly-rotated-employee-password-hash";
    expect(await verifySession(token)).not.toBeNull();
  });

  it("does NOT log the receptionist out when only the admin password is rotated", async () => {
    const { token } = await authenticate("recepcion@vet.com", "S3gura#123");
    process.env.ADMIN_PASSWORD_HASH = "a-freshly-rotated-admin-password-hash";
    expect(await verifySession(token)).not.toBeNull();
  });

  it("rejects a legacy token whose sv is not the current credential fingerprint", async () => {
    // Sessions live at the moment this ships. One forced re-login, by design:
    // grandfathering a missing claim is a bypass with a deadline on it.
    const legacy = await signSessionToken({
      sub: LEGACY_SUBJECTS.admin,
      role: "admin",
      sv: "-",
      mcp: false,
      email: "admin@vet.com",
    });
    expect(await verifySignedToken(legacy)).not.toBeNull(); // signature is fine
    expect(await verifySession(legacy)).toBeNull(); // but the session is not
  });

  it("fails CLOSED when the role's password hash is missing from the environment", async () => {
    // Decision §5.1. A deploy that loses the variable cannot let live sessions
    // keep verifying against a credential that no longer exists — and nobody
    // could log in in that state anyway, so this surfaces the breakage instead
    // of masking it for whoever was already inside.
    const { token } = await authenticate("admin@vet.com", "Adm1n#2026");
    delete process.env.ADMIN_PASSWORD_HASH;
    expect(await verifySession(token)).toBeNull();
  });

  it("rejects a token whose cv was forged to match the OTHER role's credential", async () => {
    // An attacker who somehow learns the employee fingerprint cannot replay it
    // as an admin token: the role that selects the expected fingerprint comes
    // from the signed payload, and re-signing requires JWT_SECRET.
    const employeeCv = await credentialFingerprint("employee");
    const forged = await signSessionToken({
      sub: LEGACY_SUBJECTS.admin,
      role: "admin",
      sv: employeeCv!,
      mcp: false,
      email: "admin@vet.com",
    });
    expect(await verifySession(forged)).toBeNull();
  });

  it("still rejects a tampered token", async () => {
    const { token } = await authenticate("admin@vet.com", "Adm1n#2026");
    expect(await verifySession(`${token.slice(0, -3)}AAA`)).toBeNull();
  });
});
/**
 * T8 (8.7, §13.2-D.4-5) — a person of `staff_users` logs in with their own
 * credentials; the shared env pairs only cover emails that are not in the
 * table, and only while `LEGACY_SHARED_LOGIN` is on.
 */
describe("authenticate — staff_users (T8, 8.7)", () => {
  const PASSWORD = "una frase larga de prueba";
  let currentHash: string;

  beforeAll(async () => {
    currentHash = await hashPassword(PASSWORD); // SCRYPT_PARAMS: no rehash due
  });

  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret-key-0123456789";
    process.env.EMPLOYEE_EMAIL = "recepcion@vet.com";
    process.env.EMPLOYEE_PASSWORD_HASH = EMPLOYEE_SCRYPT_HASH;
    process.env.ADMIN_EMAIL = "admin@vet.com";
    process.env.ADMIN_PASSWORD_HASH = ADMIN_SCRYPT_HASH;
  });
  afterEach(() => {
    delete process.env.JWT_SECRET;
    delete process.env.EMPLOYEE_EMAIL;
    delete process.env.EMPLOYEE_PASSWORD_HASH;
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD_HASH;
    delete process.env.LEGACY_SHARED_LOGIN;
    vi.restoreAllMocks();
  });

  function person(extra: Record<string, unknown> = {}) {
    const row = staffRow({ password_hash: currentHash, ...extra });
    db.rows.push(row);
    return row;
  }
  const writes = (sql: string) => db.calls.filter((c) => c.text === sql);

  it("logs a person in: their id, their role, a session that verifies (last_login_at is the caller's, after answering)", async () => {
    person();
    const result = await authenticate("  Ana@Clinica.CO ", PASSWORD);
    expect(result.userId).toBe(STAFF_ID);
    expect(result.admin).toBe(false);
    const payload = await verifySession(result.token);
    expect(payload).toMatchObject({ sub: STAFF_ID, role: "employee", mcp: false, email: "ana@clinica.co" });
    expect(db.calls.filter((c) => !c.text.startsWith("SELECT"))).toHaveLength(0);
  });

  it("recordLogin stamps last_login_at and never throws", async () => {
    person();
    await recordLogin(STAFF_ID);
    expect(writes(RECORD_STAFF_LOGIN_SQL)).toEqual([{ text: RECORD_STAFF_LOGIN_SQL, values: [STAFF_ID] }]);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    db.failWrites = new Error("Query read timeout");
    await expect(recordLogin(STAFF_ID)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith("[auth] no se pudo registrar last_login_at", "timeout");
  });

  it("an admin row ⇒ admin=true", async () => {
    person({ role: "admin" });
    const result = await authenticate("ana@clinica.co", PASSWORD);
    expect(result.admin).toBe(true);
    expect((await verifySession(result.token))?.admin).toBe(true);
  });

  it("must_change_password travels in the token (8.8 enforces it)", async () => {
    person({ must_change_password: true });
    const { token } = await authenticate("ana@clinica.co", PASSWORD);
    expect((await verifySession(token))?.mcp).toBe(true);
  });

  it("wrong password ⇒ invalid_credentials, nothing written", async () => {
    person();
    await expect(authenticate("ana@clinica.co", "otra frase cualquiera")).rejects.toMatchObject({ code: "invalid_credentials" });
    expect(db.calls.filter((c) => !c.text.startsWith("SELECT"))).toHaveLength(0);
  });

  it("a deactivated person with the RIGHT password gets the same answer as a wrong one", async () => {
    person({ active: false });
    const error = await authenticate("ana@clinica.co", PASSWORD).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AuthError);
    expect(error).toMatchObject({ code: "invalid_credentials", message: new AuthError("invalid_credentials").message });
    expect(db.calls.filter((c) => !c.text.startsWith("SELECT"))).toHaveLength(0);
  });

  it("the table wins over a shared env pair with the same email", async () => {
    person({ email: "admin@vet.com", role: "employee" });
    await expect(authenticate("admin@vet.com", "Adm1n#2026")).rejects.toMatchObject({ code: "invalid_credentials" });
    const result = await authenticate("admin@vet.com", PASSWORD);
    expect(result).toMatchObject({ userId: STAFF_ID, admin: false });
  });

  it("deactivation wins too: a deactivated row does not fall back to the env pair", async () => {
    person({ email: "admin@vet.com", active: false });
    await expect(authenticate("admin@vet.com", "Adm1n#2026")).rejects.toMatchObject({ code: "invalid_credentials" });
  });

  it("LEGACY_SHARED_LOGIN=off: the env pairs stop logging in, people still do", async () => {
    process.env.LEGACY_SHARED_LOGIN = "off";
    person();
    await expect(authenticate("admin@vet.com", "Adm1n#2026")).rejects.toMatchObject({ code: "invalid_credentials" });
    await expect(authenticate("recepcion@vet.com", "S3gura#123")).rejects.toMatchObject({ code: "invalid_credentials" });
    expect((await authenticate("ana@clinica.co", PASSWORD)).userId).toBe(STAFF_ID);
  });

  it("LEGACY_SHARED_LOGIN=off ignores a broken env hash (no deployment fault for nobody)", async () => {
    process.env.LEGACY_SHARED_LOGIN = "off";
    process.env.ADMIN_PASSWORD_HASH = LEGACY_ADMIN_SHA256;
    await expect(authenticate("admin@vet.com", "Adm1n#2026")).rejects.toMatchObject({ code: "invalid_credentials" });
  });

  it("a broken env hash blocks EVERY login while the shared login is on (no per-email oracle), none once off", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    process.env.EMPLOYEE_PASSWORD_HASH = LEGACY_ADMIN_SHA256;
    person();
    for (const email of ["ana@clinica.co", "nadie@clinica.co", "recepcion@vet.com", "admin@vet.com"]) {
      await expect(authenticate(email, PASSWORD)).rejects.toMatchObject({ code: "missing_credentials" });
    }
    expect(db.calls).toHaveLength(0); // decided before reading staff_users
    process.env.LEGACY_SHARED_LOGIN = "off";
    expect((await authenticate("ana@clinica.co", PASSWORD)).userId).toBe(STAFF_ID);
  });

  it("a row that fails the schema is NOT «no such person»: no fallback to the shared pair", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    person({ email: "admin@vet.com", display_name: "Ana " });
    await expect(authenticate("admin@vet.com", "Adm1n#2026")).rejects.toMatchObject({ code: "invalid_credentials" });
  });

  it("staff_users unreadable ⇒ store_unavailable, for a person AND for a shared email", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    db.fail = new Error("connect ECONNREFUSED");
    await expect(authenticate("ana@clinica.co", PASSWORD)).rejects.toMatchObject({ code: "store_unavailable" });
    await expect(authenticate("admin@vet.com", "Adm1n#2026")).rejects.toMatchObject({ code: "store_unavailable" });
    expect(new AuthError("store_unavailable").message).toMatch(/No se pudo verificar el acceso/);
  });

  describe("rehash (§13.2-B)", () => {
    // ADMIN_SCRYPT_HASH is "Adm1n#2026" at the pre-8.2 cost (N = 2^14).
    it("re-derives a weaker hash at SCRYPT_PARAMS and binds the session to the NEW hash", async () => {
      const row = person({ password_hash: ADMIN_SCRYPT_HASH });
      const { token } = await authenticate("ana@clinica.co", "Adm1n#2026");
      const [call] = writes(REHASH_STAFF_PASSWORD_SQL);
      expect(call.values[0]).toBe(STAFF_ID);
      expect(call.values[2]).toBe(ADMIN_SCRYPT_HASH);
      const upgraded = call.values[1] as string;
      expect(needsRehash(upgraded)).toBe(false);
      expect(await verifyPassword("Adm1n#2026", upgraded)).toBe(true);
      expect(row.password_hash).toBe(upgraded);
      expect(await verifySession(token)).not.toBeNull();
    }, 20_000);

    it("someone changed the hash meanwhile ⇒ the session stays bound to the verified one (and dies with it)", async () => {
      db.rehashApplies = false;
      person({ password_hash: ADMIN_SCRYPT_HASH });
      const { token } = await authenticate("ana@clinica.co", "Adm1n#2026");
      expect(await verifySession(token)).not.toBeNull(); // the row still holds the verified hash
      db.rows[0].password_hash = currentHash; // the concurrent reset
      clearStaffUserCache();
      expect(await verifySession(token)).toBeNull();
    }, 20_000);

    it("a failed rehash never turns a correct login into a failure", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      db.failWrites = new Error("Query read timeout");
      person({ password_hash: ADMIN_SCRYPT_HASH });
      const { token, userId } = await authenticate("ana@clinica.co", "Adm1n#2026");
      expect(userId).toBe(STAFF_ID);
      db.failWrites = null;
      expect(await verifySession(token)).not.toBeNull();
      expect(console.error).toHaveBeenCalledWith("[auth] no se pudo actualizar el hash de la contraseña", "timeout");
    }, 20_000);
  });
});
