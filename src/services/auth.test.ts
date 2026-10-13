import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AuthError,
  authenticate,
  credentialFingerprint,
  verifySession,
} from "@/services/auth";
import { signSessionToken, verifySignedToken } from "@/services/jwt";
import { LEGACY_SUBJECTS } from "@/services/sessionToken";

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

  it("throws missing_credentials when both credential sets are unset", async () => {
    delete process.env.EMPLOYEE_EMAIL;
    delete process.env.EMPLOYEE_PASSWORD_HASH;
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD_HASH;
    await expect(authenticate("a@b.com", "password123")).rejects.toMatchObject({
      code: "missing_credentials",
    });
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