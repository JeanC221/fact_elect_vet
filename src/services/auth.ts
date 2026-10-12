import { authErrorToSpanish } from "@/mappers/auth";
import { describeStoredHash, needsRehash, verifyPassword } from "@/services/passwordHash";
import {
  hmacBase64Url,
  signSessionToken,
  verifySignedToken,
  type SessionPayload,
} from "@/services/jwt";

// Re-export the token layer so "@/services/auth" consumers (proxy,
// settings pages) keep importing from here without changing import paths.
// NOTE: `verifySessionToken` is NOT re-exported from `jwt.ts` any more — this
// module defines its own below, which adds the A-3 credential check. Every
// consumer imports from here, so both defense layers picked it up without a
// single call-site change.
export { signSessionToken } from "@/services/jwt";
export type { SessionPayload } from "@/services/jwt";

/**
 * Employee/admin credential and role layer. Authenticates against two
 * independent env credential sets:
 *   - Receptionist: EMPLOYEE_EMAIL + EMPLOYEE_PASSWORD_HASH -> admin=false
 *   - Administrator: ADMIN_EMAIL  + ADMIN_PASSWORD_HASH      -> admin=true
 * The environment stores only a SALTED SCRYPT hash of each password, never the
 * plaintext — so anyone with read access to the Vercel project's environment
 * variables (dashboard, `vercel env pull`, a misconfigured Preview scope) sees a
 * hash that is expensive to attack, not the real operational password used by
 * clinic staff. Generate one with the command in `.env.example`.
 *
 * D1 (2026-09-17): CLOSED. The hashes were previously unsalted, single-round
 * SHA-256. A-2 (2026-09-14) had already corrected an earlier revision of this
 * comment that called that hash irreversible — a false claim which had itself
 * been used as an argument for deferring D1. It was fast to brute-force and had
 * no per-install salt, so a leaked hash fell to a dictionary or rainbow table.
 * `passwordHash.ts` now owns the format; the parameters travel inside each
 * stored hash, so raising the work factor later needs no code migration.
 *
 * The old format is REFUSED, not accepted as a fallback: `authenticate` reports
 * a legacy hash as `missing_credentials` (a deployment fault) rather than
 * `invalid_credentials`. D1 shipped together with A-3 precisely so the owner
 * regenerates both hashes and redeploys ONCE instead of twice.
 *
 * Security (per 01_PROJECT_REQUIREMENTS section 2):
 *   - Credentials sourced exclusively from environment variables.
 *   - Constant-time comparison of the derived key (`passwordHash.ts`).
 *   - Exactly one scrypt derivation per attempt, matched email or not, so
 *     response time does not reveal which addresses exist.
 *   - The authoritative admin flag is embedded in the JWT (enforced by
 *     proxy.ts) and returned here for the client-readable role cookie.
 */

/** Custom error class wrapping auth failures with a stable code. */
export class AuthError extends Error {
  code: string;
  constructor(code: string, message = "") {
    super(message || authErrorToSpanish(code));
    this.name = "AuthError";
    this.code = code;
  }
}

/** Result of a successful authentication: the session token + authoritative role. */
export interface AuthResult {
  token: string;
  admin: boolean;
}

/** The two credential sets this system has. There is no user table by design. */
export type CredentialRole = "admin" | "employee";

/** Which env var holds each role's password hash. */
const ENV_HASH_BY_ROLE: Record<CredentialRole, string> = {
  admin: "ADMIN_PASSWORD_HASH",
  employee: "EMPLOYEE_PASSWORD_HASH",
};

/**
 * Memoized fingerprints, keyed by the exact material they were derived from
 * (secret + role + hash), NOT by role. Within a deployment the env vars cannot
 * change — Vercel applies a variable change only to NEW deployments, never to
 * an existing one — so in production this cache holds at most two entries and
 * always hits. Keying by material rather than by role means a test (or a local
 * process) that reassigns `process.env` can never read a stale answer.
 */
const fingerprintCache = new Map<string, string>();

/**
 * A-3: the fingerprint of the credential a session was issued under.
 *
 * `HMAC-SHA256(JWT_SECRET, "<role>:" + <PASSWORD_HASH>)`, base64url. Emitted as
 * the `cv` claim at sign time and re-derived at verify time; a mismatch means
 * the password behind that role was rotated, so the token dies at the
 * redeployment that activates the new password instead of outliving it by up
 * to a full TTL. Full rationale in `docs/DISENO_A3_REVOCACION.md` §3.
 *
 * Keyed under JWT_SECRET rather than a bare digest: a JWT payload is
 * base64url, not encrypted, so a plain `sha256(PASSWORD_HASH)` would publish an
 * offline-crackable artifact inside the cookie — the A-2 weakness again, and
 * one that would outlive the session's own expiry. An attacker who holds
 * JWT_SECRET can already forge tokens outright, so keying it this way gives
 * away nothing new.
 *
 * The role prefix matters: a small clinic may well set the same password on
 * both accounts, and without it the two fingerprints would be identical.
 *
 * Returns `null` when the role's hash is absent, or when JWT_SECRET is missing
 * or too short — the caller treats that as a verification failure (fail-closed,
 * §5.1 of the design). It is not a silent skip.
 */
export async function credentialFingerprint(role: CredentialRole): Promise<string | null> {
  const hash = process.env[ENV_HASH_BY_ROLE[role]];
  const secret = process.env.JWT_SECRET;
  if (!hash || !secret) return null;
  const message = `${role}:${hash}`;
  // JSON-encoded so no pair of (secret, role, hash) values can collide with a
  // different pair by concatenation. Deliberately NOT a raw control-character
  // separator: a literal NUL byte in a source file makes the file read as
  // binary to grep and friends.
  const cacheKey = JSON.stringify([secret, role, hash]);
  const cached = fingerprintCache.get(cacheKey);
  if (cached) return cached;
  let fingerprint: string;
  try {
    fingerprint = await hmacBase64Url(message);
  } catch {
    // The only failure `hmacBase64Url` raises is a missing/short JWT_SECRET,
    // which already fails every other auth path loudly. Nothing is masked here.
    return null;
  }
  fingerprintCache.set(cacheKey, fingerprint);
  return fingerprint;
}

/**
 * A-3: THE session check. Signature + expiry + credential revocation.
 *
 * This is what `proxy.ts`, `routeGuard.ts`, the login page and the profile page
 * call — they all import `verifySessionToken` from this module, which is why
 * adding the credential check here reached both defense layers at once without
 * touching a single call site.
 *
 * Order is structural, not incidental: `verifySignedToken` must return a
 * verified payload BEFORE `admin` can be read, because `admin` is what selects
 * which role's credential the token is checked against. Reading it from an
 * unverified payload would let a forged token choose its own check.
 *
 * Fail-closed (design §5.1): if the role's fingerprint cannot be derived — the
 * PASSWORD_HASH is missing from the environment — the session is rejected. That
 * state already blocks every login, so refusing live sessions surfaces a broken
 * deployment instead of masking it for whoever happened to be inside already.
 */
export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  const payload = await verifySignedToken(token);
  if (!payload) return null;
  const expected = await credentialFingerprint(payload.admin ? "admin" : "employee");
  if (expected === null) return null;
  // A token minted before A-3 has no `cv` and fails here. One forced re-login
  // at deploy, deliberately: a grace period for a missing claim is a bypass
  // with a deadline on it.
  if (payload.cv !== expected) return null;
  return payload;
}

/** Case-insensitive, trimmed email comparison. */
function emailMatches(expected: string | undefined, input: string): boolean {
  return !!expected && expected.trim().toLowerCase() === input.trim().toLowerCase();
}

/**
 * Authenticate against the admin OR receptionist credential set. Returns the
 * signed JWT (carrying the authoritative admin flag) plus that flag.
 */
export async function authenticate(email: string, password: string): Promise<AuthResult> {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
    throw new AuthError("missing_credentials", "JWT_SECRET no configurado.");
  }
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminHash = process.env.ADMIN_PASSWORD_HASH;
  const employeeEmail = process.env.EMPLOYEE_EMAIL;
  const employeeHash = process.env.EMPLOYEE_PASSWORD_HASH;
  const hasAdmin = !!adminEmail && !!adminHash;
  const hasEmployee = !!employeeEmail && !!employeeHash;
  if (!hasAdmin && !hasEmployee) {
    throw new AuthError("missing_credentials");
  }

  // D1: a stored credential that CANNOT possibly verify is a DEPLOYMENT fault,
  // not a wrong password, and it is reported as one.
  //
  // This block earned its keep the hard way. A hash mangled by dotenv-expand
  // used to fall through to `invalid_credentials`, so the operator saw "el
  // correo o la contraseña son incorrectos" and went looking for a typo in a
  // password that was exactly right — in local AND in production, for two
  // different paste accidents. The diagnosis now names the likely cause in the
  // server log.
  //
  // Both configured hashes are checked up front so a half-broken environment
  // surfaces on the first login by EITHER account, not only when the broken
  // role happens to try. The user-facing message stays the generic
  // "missing_credentials" one: it tells staff to contact the administrator
  // without describing the deployment to an anonymous visitor.
  for (const [name, stored] of [
    ["ADMIN_PASSWORD_HASH", adminHash],
    ["EMPLOYEE_PASSWORD_HASH", employeeHash],
  ] as const) {
    if (!stored) continue;
    const diagnosis = describeStoredHash(stored);
    if (diagnosis.kind !== "ok") {
      console.error(
        `${name} no es una credencial utilizable (${diagnosis.kind}): ${diagnosis.reason}. ` +
          `Nadie podrá iniciar sesión hasta que se corrija y se vuelva a desplegar. ` +
          `Genere el valor con: npx tsx scripts/gen-password-hash.ts`,
      );
      throw new AuthError("missing_credentials");
    }
  }

  // T8 (8.2): an env credential cannot be re-derived at runtime, so a hash
  // below SCRYPT_PARAMS stays below it until the operator regenerates it. Say
  // so on every login instead of letting the upgrade silently never happen.
  // Both together, because the decoy below derives at the ADMIN hash's cost:
  // with one variable at 2^14 and the other at 2^17, response time tells an
  // unknown email from the account whose cost differs.
  const belowPolicy = ([
    ["ADMIN_PASSWORD_HASH", adminHash],
    ["EMPLOYEE_PASSWORD_HASH", employeeHash],
  ] as const).filter(([, stored]) => !!stored && needsRehash(stored));
  if (belowPolicy.length > 0) {
    console.warn(
      `${belowPolicy.map(([name]) => name).join(" y ")} con parámetros scrypt anteriores a los vigentes. ` +
        `Siguen verificando, pero regenere LAS DOS credenciales a la vez con scripts/gen-password-hash.ts ` +
        `y redespliegue: con costes distintos, el tiempo de respuesta revela qué correo existe.`,
    );
  }

  // Exactly ONE scrypt derivation runs, whether or not the email matched.
  // Deriving only on a match would make an unknown address answer in ~0ms and a
  // known one in ~40ms (2^14) or ~440ms (2^17) — an account-enumeration oracle that the pre-D1 code,
  // which always hashed once, did not have. `decoy` exists solely to keep the
  // work constant; its result is discarded.
  const matched = hasAdmin && emailMatches(adminEmail, email)
    ? { email: adminEmail!, hash: adminHash!, admin: true, role: "admin" as const }
    : hasEmployee && emailMatches(employeeEmail, email)
      ? { email: employeeEmail!, hash: employeeHash!, admin: false, role: "employee" as const }
      : null;
  const decoy = (adminHash ?? employeeHash)!;
  const passwordOk = await verifyPassword(password, matched?.hash ?? decoy);

  if (!matched || !passwordOk) {
    throw new AuthError("invalid_credentials");
  }

  // A-3: stamp the token with the credential it was issued under, so rotating
  // that PASSWORD_HASH invalidates it instead of letting it outlive the
  // rotation by up to a full TTL.
  const cv = await credentialFingerprint(matched.role);
  if (cv === null) throw new AuthError("missing_credentials");
  return {
    token: await signSessionToken({ email: matched.email, admin: matched.admin, cv }),
    admin: matched.admin,
  };
}
