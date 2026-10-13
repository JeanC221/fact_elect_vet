import { authErrorToSpanish } from "@/mappers/auth";
import { describeStoredHash, needsRehash, verifyPassword } from "@/services/passwordHash";
import type { SessionPayload, SessionRole } from "@/services/jwt";
import {
  isLegacySession,
  isLegacySharedLoginEnabled,
  signLegacySessionToken,
  staffSessionVersion,
  verifySessionOptimistic,
} from "@/services/sessionToken";
import { findStaffUserById } from "@/services/staffUserStore";

// "@/services/auth" stays the import path of the session API for routes and
// pages. The proxy imports `@/services/sessionToken` directly instead: this
// module reaches Postgres (`staff_users`) and the proxy must not.
export type { SessionPayload } from "@/services/jwt";
export {
  credentialFingerprint,
  isLegacySharedLoginEnabled,
  sessionUserId,
  signStaffSessionToken,
  verifySessionOptimistic,
} from "@/services/sessionToken";
export { StaffUserStoreError } from "@/services/staffUserStore";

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
 *   - The authoritative role is embedded in the JWT (enforced by proxy.ts and
 *     re-checked by `verifySession`) and returned here for the client-readable
 *     role cookie.
 *
 * T8 (8.6): these env pairs are now the SHARED login (`sub` = `legacy:*`),
 * accepted only while `LEGACY_SHARED_LOGIN` is on (§13.2-G); per-person login
 * against `staff_users` arrives in 8.7.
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

/** The two roles; also the two shared env credential sets (until 8.20). */
export type CredentialRole = SessionRole;

/**
 * T8 (8.6, §13.2-C) — THE session check (the DAL): what `routeGuard.ts`,
 * `withAudit.ts` and the server pages call before trusting a session.
 *
 *   - `verifySessionOptimistic` first (signature, expiry, v2 shape; for a
 *     legacy token also the shared-login switch and the A-3 fingerprint, which
 *     need no I/O — a legacy token is fully checked there).
 *   - A person's token is then checked against their `staff_users` row (cached
 *     60 s per instance, `findStaffUserById`): it must exist, be `active`,
 *     still have the token's `role`, the token's `sv` (hash + epoch) and the
 *     token's `mcp`. Deactivation, a password change, «cerrar sesiones» or a
 *     role change therefore take effect in ≤ 60 s; rotating JWT_SECRET is
 *     still the immediate global cut.
 *
 * `null` = no valid session (401). A database failure is NOT `null`: the
 * `StaffUserStoreError` propagates so the caller answers 503
 * `session_store_unavailable` — neither logging the clinic out nor letting an
 * unchecked token through (§13.1, design rule).
 */
export async function verifySession(token: string): Promise<SessionPayload | null> {
  const payload = await verifySessionOptimistic(token);
  if (!payload) return null;
  if (isLegacySession(payload)) return payload;
  const user = await findStaffUserById(payload.sub);
  if (!user || !user.active) return null;
  if (user.role !== payload.role) return null;
  if (user.mustChangePassword !== payload.mcp) return null;
  if ((await staffSessionVersion(user)) !== payload.sv) return null;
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

  // §13.2-G phase 4: with the shared login off, the env pair no longer opens a
  // session — after the derivation, so the answer takes the same time.
  if (!matched || !passwordOk || !isLegacySharedLoginEnabled()) {
    throw new AuthError("invalid_credentials");
  }

  // A-3: the legacy token's `sv` is the fingerprint of the credential it was
  // issued under, so rotating that PASSWORD_HASH invalidates it instead of
  // letting it outlive the rotation by up to a full TTL.
  const token = await signLegacySessionToken(matched.role, matched.email);
  if (token === null) throw new AuthError("missing_credentials");
  return { token, admin: matched.admin };
}
