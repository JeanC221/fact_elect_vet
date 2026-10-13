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
 * derived, and the optimistic check the proxy runs on every request. Kept
 * apart from `auth.ts` on purpose: `auth.ts` reads `staff_users` (pg), and the
 * proxy must never import a database client (Next.js auth guide: the proxy
 * only does optimistic checks from the cookie).
 *
 * T8 (8.20): every session belongs to a person of `staff_users`. The shared
 * env login (`legacy:*` tokens, its on/off switch, the A-3 credential
 * fingerprint) is gone; a `legacy:*` token still in a browser fails the uuid
 * check below.
 */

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

/** The `staff_users.id` behind a verified session (8.10/8.12 write it as the actor). */
export function sessionUserId(payload: Pick<SessionPayload, "sub">): string {
  return payload.sub;
}

/**
 * The proxy's check (§13.2-C): signature + expiry + v2 shape, and `sub` must
 * be a lowercase uuid. Whether that person is still active, still has that
 * role and still has that `sv` is NOT known here — that is `verifySession`
 * (DAL), which every route and server page calls. The proxy is the first line,
 * never the only one.
 */
export async function verifySessionOptimistic(token: string): Promise<SessionPayload | null> {
  const payload = await verifySignedToken(token);
  if (!payload) return null;
  // Signed lowercase (`signStaffSessionToken`); anything else was not issued here.
  return STAFF_ID_PATTERN.test(payload.sub) && payload.sub === payload.sub.toLowerCase() ? payload : null;
}
