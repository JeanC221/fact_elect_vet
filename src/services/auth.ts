import { authErrorToSpanish } from "@/mappers/auth";
import { decoyPasswordHash, hashPassword, needsRehash, verifyPassword } from "@/services/passwordHash";
import type { SessionPayload, SessionRole } from "@/services/jwt";
import { signStaffSessionToken, staffSessionVersion, verifySessionOptimistic } from "@/services/sessionToken";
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
export { sessionUserId, signStaffSessionToken, verifySessionOptimistic } from "@/services/sessionToken";
export { StaffUserStoreError } from "@/services/staffUserStore";

/**
 * Employee/admin credential and role layer.
 *
 * T8 (8.7): a person of `staff_users` logs in with their own email and
 * password (`authenticate`). T8 (8.20): that is the ONLY login — the two
 * shared per-role credentials kept in Vercel env vars, and their switch, are
 * gone. Each row stores a SALTED SCRYPT hash (`passwordHash.ts`
 * owns the format; the parameters travel inside each stored hash, so raising
 * the work factor needs no code migration).
 *
 * Security (per docs/proyecto/PROJECT_REQUIREMENTS.md section 2):
 *   - Constant-time comparison of the derived key (`passwordHash.ts`).
 *   - Exactly one scrypt derivation per attempt, matched email or not, so
 *     response time does not reveal which addresses exist.
 *   - The authoritative role is embedded in the JWT (enforced by proxy.ts and
 *     re-checked against the row by `verifySession`) and returned here for the
 *     client-readable role cookie.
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
  /** The person's role: the role cookie and the audit events name it (`admin` alone cannot tell the mapper from reception). */
  role: SessionRole;
  /** `staff_users.id` of the person. */
  userId: string;
  /** `staff_users.display_name`: the bar shows who holds this session. */
  displayName: string;
}

/** The two roles (`staff_users.role`). */
export type CredentialRole = SessionRole;

/**
 * T8 (8.6, §13.2-C) — THE session check (the DAL): what `routeGuard.ts`,
 * `withAudit.ts` and the server pages call before trusting a session.
 *
 *   - `verifySessionOptimistic` first (signature, expiry, v2 shape, uuid
 *     `sub`; no I/O).
 *   - The token is then checked against the person's `staff_users` row (cached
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

/**
 * §13.2-D.4 — what an attempt with no usable credential derives against: an
 * unknown email, a deactivated person, an unusable row. `decoyPasswordHash()`:
 * current `SCRYPT_PARAMS` (the cost of every `staff_users` hash the script
 * writes), built without deriving, once per instance.
 */
let decoyHash: string | null = null;
function decoy(): string {
  decoyHash ??= decoyPasswordHash();
  return decoyHash;
}

/**
 * T8 (8.7, §13.2-D.4-5) — the login. The email's `staff_users` row is read
 * fresh (never from the cache): active ⇒ its hash; absent, deactivated or
 * unusable (fails the row schema) ⇒ the decoy.
 *
 * Exactly ONE `verifyPassword` (one scrypt derivation) per attempt in every
 * branch, and the same `invalid_credentials` for an unknown email, a
 * deactivated person and a wrong password: neither the answer nor the work
 * reveals whether the account exists or is active. (Deriving only on a match
 * would make an unknown address answer in ~0 ms and a known one in ~440 ms.)
 *
 * A failed read of `staff_users` ⇒ `store_unavailable` BEFORE any derivation
 * (with the table down, every page needs the database anyway).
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

  const person = found.kind === "found" && found.user.active ? found.user : null;
  const passwordOk = await verifyPassword(password, person ? person.passwordHash : decoy());
  if (!passwordOk || !person) {
    throw new AuthError("invalid_credentials");
  }

  const passwordHash = await rehashIfNeeded(person, password);
  const token = await signStaffSessionToken({ ...person, passwordHash });
  return { token, admin: person.role === "admin", role: person.role, userId: person.id.toLowerCase(), displayName: person.displayName };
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


/**
 * T8 (8.8, §13.2-E) — a person replaces their password (`/settings/password`).
 * `session` is a payload `verifySession` accepted; `currentPassword` and
 * `newPassword` passed `passwordChangeSchema` (trimmed, 10–128, different).
 *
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
): Promise<AuthResult> {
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
    return { token, admin: user.role === "admin", role: user.role, userId: user.id.toLowerCase(), displayName: user.displayName };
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
