import { authErrorToSpanish } from "@/mappers/auth";
import {
  decoyPasswordHash,
  describeStoredHash,
  hashPassword,
  needsRehash,
  verifyPassword,
} from "@/services/passwordHash";
import type { SessionPayload, SessionRole } from "@/services/jwt";
import {
  isLegacySession,
  isLegacySharedLoginEnabled,
  signLegacySessionToken,
  signStaffSessionToken,
  staffSessionVersion,
  verifySessionOptimistic,
} from "@/services/sessionToken";
import {
  STAFF_USER_CACHE_TTL_MS,
  StaffUserStoreError,
  findStaffUserById,
  invalidateStaffUser,
  lookupStaffUserByEmail,
  recordStaffLogin,
  updateStaffPasswordHash,
  type StaffEmailLookup,
  type StaffUser,
} from "@/services/staffUserStore";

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
 * Employee/admin credential and role layer.
 *
 * T8 (8.7): a person of `staff_users` logs in with their own email and
 * password (`authenticate`). While `LEGACY_SHARED_LOGIN` is on (§13.2-G), an
 * email that is NOT in the table may still use the two shared env sets:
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
 *   - Constant-time comparison of the derived key (`passwordHash.ts`).
 *   - Exactly one scrypt derivation per attempt, matched email or not, so
 *     response time does not reveal which addresses exist.
 *   - The authoritative role is embedded in the JWT (enforced by proxy.ts and
 *     re-checked by `verifySession`) and returned here for the client-readable
 *     role cookie.
 *
 * T8 (8.6): the env pairs are the SHARED login (`sub` = `legacy:*`), accepted
 * only while `LEGACY_SHARED_LOGIN` is on; a person's token carries their id.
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
  /** `staff_users.id` of the person; `null` for a shared env login (`legacy:*`). */
  userId: string | null;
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
  if (await matchesStaffRow(payload)) return payload;
  // 8.16: a token issued less than a TTL ago may carry a change (password,
  // reset, rehash) made on ANOTHER instance after this one cached the row; the
  // stale row would refuse a valid session for up to 60 s. Such a token gets
  // one fresh read before it is refused. An older token cannot postdate any
  // cached row (a row is cached ≤ TTL from when its read started), so a
  // revoked old token never reaches the database here.
  if (!mayPostdateCachedRow(payload)) return null;
  invalidateStaffUser(payload.sub);
  return (await matchesStaffRow(payload)) ? payload : null;
}

/** The person's row (60 s cache) still issues this token. */
async function matchesStaffRow(payload: SessionPayload): Promise<boolean> {
  const user = await findStaffUserById(payload.sub);
  if (!user || !user.active) return false;
  if (user.role !== payload.role) return false;
  if (user.mustChangePassword !== payload.mcp) return false;
  return (await staffSessionVersion(user)) === payload.sv;
}

/** `iat` is in whole seconds (floored): the token was signed before `(iat + 1) s`. */
function mayPostdateCachedRow(payload: SessionPayload): boolean {
  return (payload.iat + 1) * 1000 > Date.now() - STAFF_USER_CACHE_TTL_MS;
}

/** Case-insensitive, trimmed email comparison. */
function emailMatches(expected: string | undefined, input: string): boolean {
  return !!expected && expected.trim().toLowerCase() === input.trim().toLowerCase();
}

/**
 * §13.2-D.4 — what an attempt with no usable credential derives against: an
 * unknown email, a deactivated person, an unusable row, a shared env email
 * with the shared login off. `decoyPasswordHash()`: current `SCRYPT_PARAMS`
 * (the cost of every `staff_users` hash the script writes), built without
 * deriving, once per instance.
 */
let decoyHash: string | null = null;
function decoy(): string {
  decoyHash ??= decoyPasswordHash();
  return decoyHash;
}

/** The credential an attempt is checked against. `decoy` = it cannot succeed. */
type Candidate =
  | { kind: "staff"; user: StaffUser }
  | { kind: "legacy"; role: CredentialRole; email: string; hash: string }
  | { kind: "decoy" };

/** One shared env pair (§13.2-G phases 1–4). */
interface SharedPair {
  role: CredentialRole;
  email: string;
  hash: string;
}

/**
 * The shared env pairs a login may use: none with the shared login off.
 * Throws `missing_credentials` when a configured env hash cannot possibly
 * verify — for EVERY attempt, before `staff_users` is read, so the answer does
 * not depend on the email (a check only for the shared emails would answer
 * them instantly and with another message: an enumeration oracle). While the
 * shared login is on, a broken env hash therefore blocks every login until it
 * is fixed or `LEGACY_SHARED_LOGIN=off`.
 */
let belowPolicyWarned = false;
function sharedPairs(): SharedPair[] {
  if (!isLegacySharedLoginEnabled()) return [];
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminHash = process.env.ADMIN_PASSWORD_HASH;
  const employeeEmail = process.env.EMPLOYEE_EMAIL;
  const employeeHash = process.env.EMPLOYEE_PASSWORD_HASH;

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
  // surfaces on the first login by anyone, not only when the broken role
  // happens to try. The user-facing message stays the generic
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
          `Nadie podrá iniciar sesión hasta que se corrija y se vuelva a desplegar ` +
          `(o hasta poner LEGACY_SHARED_LOGIN=off). Genere el valor con: npx tsx scripts/gen-password-hash.ts`,
      );
      throw new AuthError("missing_credentials");
    }
  }

  // T8 (8.2): an env credential cannot be re-derived at runtime, so a hash
  // below SCRYPT_PARAMS stays below it until the operator regenerates it. Say
  // so (once per instance) instead of letting the upgrade silently never happen.
  // The decoy derives at SCRYPT_PARAMS: a cheaper env hash answers faster than
  // an unknown email, so response time tells the shared addresses apart.
  const belowPolicy = ([
    ["ADMIN_PASSWORD_HASH", adminHash],
    ["EMPLOYEE_PASSWORD_HASH", employeeHash],
  ] as const).filter(([, stored]) => !!stored && needsRehash(stored));
  // Once per instance (8.16): the env does not change without a redeploy, and
  // anonymous attempts must not be able to flood the log with it.
  if (belowPolicy.length > 0 && !belowPolicyWarned) {
    belowPolicyWarned = true;
    console.warn(
      `${belowPolicy.map(([name]) => name).join(" y ")} con parámetros scrypt anteriores a los vigentes. ` +
        `Siguen verificando, pero regenere las credenciales con scripts/gen-password-hash.ts y redespliegue: ` +
        `con un coste distinto al vigente, el tiempo de respuesta revela qué correo existe.`,
    );
  }

  const pairs: SharedPair[] = [];
  if (adminEmail && adminHash) pairs.push({ role: "admin", email: adminEmail, hash: adminHash });
  if (employeeEmail && employeeHash) pairs.push({ role: "employee", email: employeeEmail, hash: employeeHash });
  return pairs;
}

/**
 * T8 (8.7, §13.2-D.4-5) — the login. Order of precedence for the email:
 *
 *   1. A `staff_users` row (read fresh, never from the cache). Active ⇒ its
 *      hash; deactivated or unusable (fails the row schema) ⇒ the decoy, even
 *      if a shared env pair has the same email: the row wins.
 *   2. No row and `LEGACY_SHARED_LOGIN` on ⇒ the shared env pair, as before.
 *   3. Otherwise ⇒ the decoy.
 *
 * Exactly ONE `verifyPassword` (one scrypt derivation) per attempt in every
 * branch, and the same `invalid_credentials` for an unknown email, a
 * deactivated person and a wrong password: neither the answer nor the work
 * reveals whether the account exists or is active. (Deriving only on a match
 * would make an unknown address answer in ~0 ms and a known one in ~440 ms.)
 *
 * A failed read of `staff_users` ⇒ `store_unavailable` BEFORE any derivation:
 * whether the email belongs to a person is unknown, so neither path is tried
 * (and with the table down, every page needs the database anyway).
 *
 * On success of a person, a hash below `SCRYPT_PARAMS` is re-derived and
 * stored first (§13.2-B; best effort, never turning a correct login into a
 * failure) and the token's `sv` is bound to the hash the table holds
 * afterwards. `last_login_at` is NOT stamped here: the caller schedules
 * `recordLogin` after answering.
 */
export async function authenticate(email: string, password: string): Promise<AuthResult> {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
    throw new AuthError("missing_credentials", "JWT_SECRET no configurado.");
  }
  const pairs = sharedPairs();

  let found: StaffEmailLookup;
  try {
    found = await lookupStaffUserByEmail(email);
  } catch (err) {
    if (err instanceof StaffUserStoreError) {
      console.error("[auth] no se pudo leer staff_users al iniciar sesión", err.code);
      throw new AuthError("store_unavailable");
    }
    throw err;
  }

  let candidate: Candidate = { kind: "decoy" };
  if (found.kind === "found") {
    if (found.user.active) candidate = { kind: "staff", user: found.user };
  } else if (found.kind === "absent") {
    const pair = pairs.find((p) => emailMatches(p.email, email));
    if (pair) candidate = { kind: "legacy", ...pair };
  }
  const stored = candidate.kind === "staff" ? candidate.user.passwordHash : candidate.kind === "legacy" ? candidate.hash : decoy();
  const passwordOk = await verifyPassword(password, stored);
  if (!passwordOk || candidate.kind === "decoy") {
    throw new AuthError("invalid_credentials");
  }

  if (candidate.kind === "legacy") {
    // A-3: the legacy token's `sv` is the fingerprint of the credential it was
    // issued under, so rotating that PASSWORD_HASH invalidates it instead of
    // letting it outlive the rotation by up to a full TTL.
    const token = await signLegacySessionToken(candidate.role, candidate.email);
    if (token === null) throw new AuthError("missing_credentials");
    return { token, admin: candidate.role === "admin", userId: null };
  }

  const person = candidate.user;
  const passwordHash = await rehashIfNeeded(person, password);
  const token = await signStaffSessionToken({ ...person, passwordHash });
  return { token, admin: person.role === "admin", userId: person.id.toLowerCase() };
}

/**
 * A person's row as the password change reads it: fresh, and the session must
 * still match it EXACTLY as `verifySession` would without its cache — active,
 * same role, same `mcp`, same `sv` (hash + epoch). Otherwise a session already
 * revoked by «cerrar sesiones», a reset or a deactivation, still accepted from
 * the 60 s cache, could mint a fresh token bound to the new epoch.
 */
async function freshSessionUser(session: SessionPayload): Promise<StaffUser> {
  // Never the cached row: the change must verify against the hash the table
  // holds NOW (a reset in the last 60 s would otherwise be overwritten).
  invalidateStaffUser(session.sub);
  const user = await findStaffUserById(session.sub);
  if (!user || !user.active || user.role !== session.role || user.mustChangePassword !== session.mcp) {
    throw new AuthError("session_changed");
  }
  if ((await staffSessionVersion(user)) !== session.sv) throw new AuthError("session_changed");
  return user;
}

/** A password change always concerns a person: `userId` is never `null`. */
export type PasswordChangeResult = AuthResult & { userId: string };

/**
 * T8 (8.8, §13.2-E) — a person replaces their password (`/settings/password`).
 * `session` is a payload `verifySession` accepted; `currentPassword` and
 * `newPassword` passed `passwordChangeSchema` (trimmed, 15–128, different).
 *
 *   - Shared login (`legacy:*`) ⇒ `shared_login`: that password lives in Vercel.
 *   - Fresh row (not the 60 s cache); gone, deactivated, another role, or a
 *     session it no longer issues (`sv`/`mcp` differ) ⇒ `session_changed`. New password = the email ⇒ `password_equals_email`,
 *     before any derivation.
 *   - ONE derivation to check `currentPassword` (wrong ⇒
 *     `invalid_current_password`; the caller's rate-limit reservation counts
 *     it), then one to hash the new one.
 *   - The update is conditional on that hash, on `active` and on the epoch: a
 *     reset, a deactivation or «cerrar sesiones» in between wins ⇒
 *     `session_changed`.
 *
 * The token returned is bound to the new hash with `mcp = false`: this session
 * goes on, and every other session of the person stops verifying (their `sv`
 * carried the old hash) — at once on this instance (the write invalidates the
 * cached row), in ≤ 60 s on the others (§13.2-C). A database failure ⇒
 * `store_unavailable`; if it was the WRITE that timed out it may still have
 * committed, and then this session dies too and the person logs in with the new
 * password.
 */
export async function changeStaffPassword(
  session: SessionPayload,
  currentPassword: string,
  newPassword: string,
): Promise<PasswordChangeResult> {
  if (isLegacySession(session)) throw new AuthError("shared_login");
  try {
    const user = await freshSessionUser(session);
    if (newPassword.trim().toLowerCase() === user.email) throw new AuthError("password_equals_email");
    if (!(await verifyPassword(currentPassword, user.passwordHash))) throw new AuthError("invalid_current_password");
    const newHash = await hashPassword(newPassword);
    const applied = await updateStaffPasswordHash(user.id, newHash, {
      kind: "change",
      expectedHash: user.passwordHash,
      expectedEpoch: user.sessionEpoch,
    });
    if (!applied) throw new AuthError("session_changed");
    const token = await signStaffSessionToken({ ...user, passwordHash: newHash, mustChangePassword: false });
    return { token, admin: user.role === "admin", userId: user.id.toLowerCase() };
  } catch (err) {
    if (err instanceof StaffUserStoreError) {
      console.error("[auth] no se pudo leer o escribir staff_users al cambiar la contraseña", err.code);
      throw new AuthError("store_unavailable");
    }
    throw err;
  }
}

/**
 * §13.2-D.5: stamps `last_login_at` (8.18 checks it per person). Never
 * throws — the login already answered; a failure is one log line.
 */
export async function recordLogin(userId: string): Promise<void> {
  try {
    await recordStaffLogin(userId);
  } catch (err) {
    console.error("[auth] no se pudo registrar last_login_at", errorCode(err));
  }
}

function errorCode(err: unknown): string {
  return err instanceof StaffUserStoreError ? err.code : "error";
}
/**
 * §13.2-B: re-derive a hash below `SCRYPT_PARAMS` with the password that just
 * verified. Returns the hash the row holds afterwards, as far as this request
 * knows: the new one if the conditional update applied; otherwise the one that
 * verified — if someone changed it meanwhile (reset), the token signed with it
 * stops verifying, which is what that change asked for. A write that timed out
 * may still commit; then this token is cut at the next check (≤ 60 s) and the
 * person logs in again (8.3, note b).
 */
async function rehashIfNeeded(user: StaffUser, password: string): Promise<string> {
  if (!needsRehash(user.passwordHash)) return user.passwordHash;
  try {
    const upgraded = await hashPassword(password);
    const applied = await updateStaffPasswordHash(user.id, upgraded, { kind: "rehash", expectedHash: user.passwordHash });
    return applied ? upgraded : user.passwordHash;
  } catch (err) {
    console.error("[auth] no se pudo actualizar el hash de la contraseña", errorCode(err));
    return user.passwordHash;
  }
}
