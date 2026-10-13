import {
  hmacBase64Url,
  signSessionToken,
  verifySignedToken,
  type SessionPayload,
  type SessionRole,
} from "@/services/jwt";
import { STAFF_ID_PATTERN } from "@/schemas/staffUser";

/**
 * T8 (8.6, §13.2-C) — session rules that need NO I/O: how `sub` and `sv` are
 * derived, the shared-login switch, and the optimistic check the proxy runs on
 * every request. Kept apart from `auth.ts` on purpose: `auth.ts` reads
 * `staff_users` (pg), and the proxy must never import a database client (Next.js
 * auth guide: the proxy only does optimistic checks from the cookie).
 */

/** Which env var holds each role's password hash (shared login, A-3). */
const ENV_HASH_BY_ROLE: Record<SessionRole, string> = {
  admin: "ADMIN_PASSWORD_HASH",
  employee: "EMPLOYEE_PASSWORD_HASH",
};

/** `sub` of a token issued by the shared env credentials (§13.2-C). */
export const LEGACY_SUBJECTS: Readonly<Record<SessionRole, string>> = Object.freeze({
  admin: "legacy:admin",
  employee: "legacy:employee",
});

/**
 * §13.2-G: the shared env credentials keep working (login AND live sessions)
 * until Jean sets `LEGACY_SHARED_LOGIN=off` in phase 4. On by default, so
 * deploying 8.6 leaves nobody locked out; only the literal `off` (any case,
 * surrounding spaces ignored) turns it off. Read on every call: Vercel applies
 * an env change only to a new deployment, and tests reassign it.
 */
export function isLegacySharedLoginEnabled(): boolean {
  return (process.env.LEGACY_SHARED_LOGIN ?? "").trim().toLowerCase() !== "off";
}

/**
 * Memoized fingerprints, keyed by the exact material they were derived from
 * (secret + role + hash), NOT by role. Within a deployment the env vars cannot
 * change, so in production this holds at most two entries and always hits;
 * keying by material means a test that reassigns `process.env` never reads a
 * stale answer.
 */
const fingerprintCache = new Map<string, string>();

/**
 * A-3: the fingerprint of the shared credential a legacy session was issued
 * under — `HMAC-SHA256(JWT_SECRET, "<role>:" + <PASSWORD_HASH>)`, base64url. It
 * is the `sv` of a `legacy:*` token, so rotating that role's hash kills the
 * role's sessions at the redeployment that activates it. Full rationale in
 * `docs/DISENO_A3_REVOCACION.md` §3.
 *
 * Keyed under JWT_SECRET, not a bare digest: the payload is base64url, not
 * encrypted, and a plain `sha256(PASSWORD_HASH)` would publish an
 * offline-crackable artifact inside the cookie. The role prefix keeps the two
 * fingerprints apart when both accounts share a password; the `user:` prefix
 * of `staffSessionVersion` keeps a person's `sv` apart from both.
 *
 * `null` when the role's hash or JWT_SECRET is missing — the caller treats it
 * as a verification failure (fail-closed, A-3 §5.1).
 */
export async function credentialFingerprint(role: SessionRole): Promise<string | null> {
  const hash = process.env[ENV_HASH_BY_ROLE[role]];
  const secret = process.env.JWT_SECRET;
  if (!hash || !secret) return null;
  // JSON-encoded so no (secret, role, hash) triple collides with another by
  // concatenation, without a raw control-character separator in the source.
  const cacheKey = JSON.stringify([secret, role, hash]);
  const cached = fingerprintCache.get(cacheKey);
  if (cached) return cached;
  let fingerprint: string;
  try {
    fingerprint = await hmacBase64Url(`${role}:${hash}`);
  } catch {
    // Only a missing/short JWT_SECRET, which fails every auth path loudly anyway.
    return null;
  }
  fingerprintCache.set(cacheKey, fingerprint);
  return fingerprint;
}

/** The fields of a `staff_users` row a session is bound to. */
export interface StaffSessionSource {
  id: string;
  role: SessionRole;
  email: string;
  passwordHash: string;
  sessionEpoch: number;
  mustChangePassword: boolean;
}

/**
 * §13.2-C: `sv = HMAC(JWT_SECRET, "user:" + id + ":" + password_hash + ":" +
 * session_epoch)`. A new hash (reset, change, silent rehash) or a bumped epoch
 * («cerrar sesiones», deactivation) changes it, so every older token of that
 * person stops verifying in the DAL. Unambiguous as a plain concatenation: the
 * id is a 36-char uuid and a scrypt hash has no `:` (`scrypt.N.r.p.salt.dk`).
 */
export function staffSessionVersion(user: Pick<StaffSessionSource, "id" | "passwordHash" | "sessionEpoch">): Promise<string> {
  return hmacBase64Url(`user:${user.id.toLowerCase()}:${user.passwordHash}:${user.sessionEpoch}`);
}

/** A session token for a person of `staff_users` (8.7 issues it at login, 8.8 after a change). */
export async function signStaffSessionToken(user: StaffSessionSource): Promise<string> {
  return signSessionToken({
    sub: user.id.toLowerCase(),
    role: user.role,
    sv: await staffSessionVersion(user),
    mcp: user.mustChangePassword,
    email: user.email,
  });
}

/**
 * A session token for a shared env credential. `null` when that credential's
 * fingerprint cannot be derived (the caller reports a deployment fault).
 */
export async function signLegacySessionToken(role: SessionRole, email: string): Promise<string | null> {
  const sv = await credentialFingerprint(role);
  if (sv === null) return null;
  return signSessionToken({ sub: LEGACY_SUBJECTS[role], role, sv, mcp: false, email });
}

/** True for a token issued by the shared env credentials (whatever its validity). */
export function isLegacySession(payload: Pick<SessionPayload, "sub">): boolean {
  return payload.sub === LEGACY_SUBJECTS.admin || payload.sub === LEGACY_SUBJECTS.employee;
}

/**
 * The `staff_users.id` behind a verified session, or `null` for a shared
 * legacy session (8.10/8.12 write it as the actor; `legacy:*` ⇒ `NULL`).
 */
export function sessionUserId(payload: Pick<SessionPayload, "sub">): string | null {
  return isLegacySession(payload) ? null : payload.sub;
}

/**
 * The proxy's check (§13.2-C): signature + expiry + v2 shape, and, with no I/O:
 *   - legacy token: the shared login must be on, `sub` must match `role`, and
 *     `sv` must equal the CURRENT A-3 fingerprint of that role (rotation and a
 *     missing hash both reject, as before 8.6);
 *   - person token: `sub` must be a lowercase uuid. Whether that person is
 *     still active, still has that role and still has that `sv` is NOT known
 *     here — that is `verifySession` (DAL), which every route and server page
 *     calls. The proxy is the first line, never the only one.
 */
export async function verifySessionOptimistic(token: string): Promise<SessionPayload | null> {
  const payload = await verifySignedToken(token);
  if (!payload) return null;
  if (isLegacySession(payload)) {
    if (!isLegacySharedLoginEnabled()) return null;
    if (payload.sub !== LEGACY_SUBJECTS[payload.role]) return null;
    const expected = await credentialFingerprint(payload.role);
    if (expected === null || payload.sv !== expected) return null;
    return payload;
  }
  // Signed lowercase (`signStaffSessionToken`); anything else was not issued here.
  return STAFF_ID_PATTERN.test(payload.sub) && payload.sub === payload.sub.toLowerCase() ? payload : null;
}
