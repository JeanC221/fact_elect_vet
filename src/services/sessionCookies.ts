/**
 * Session & role cookie descriptors (no crypto, no side effects beyond env read).
 *
 * Security model (per 01_PROJECT_REQUIREMENTS §2):
 *   - Session cookie (`vet_session`): HttpOnly + SameSite=Strict + Secure(prod) +
 *     Path=/ + MaxAge=8h. Carries the JWT; never readable by client JS.
 *   - Role cookie (`vet_role`): NON-HttpOnly (client-readable) for UI display
 *     only. Value "admin" | "user". The authoritative `admin` flag lives inside
 *     the HttpOnly JWT and is enforced by `proxy.ts`; tampering this cookie
 *     only shows/hides nav links that the proxy would still block.
 *
 * A-3 (2026-09-14, mitigation): TTL cut from 24h to 8h. That mitigation stands
 * and is still why this constant is 8h rather than 24h.
 *
 * A-3 (2026-09-17, CLOSED): revocation itself is now real, and it did NOT need
 * the session epoch this comment used to anticipate. There is no in-app
 * password-change flow — staff credentials are Vercel env vars — and Vercel
 * applies an env var change only to NEW deployments. So the credential is
 * present at the boundary for free, and `auth.ts` binds each token to it via
 * the `cv` claim: rotating a PASSWORD_HASH kills that role's live sessions at
 * the redeployment that activates the new password, instead of letting them
 * outlive it by a full TTL. No Postgres round trip, no `ALTER TABLE`, and
 * per-role rather than global. See `docs/DISENO_A3_REVOCACION.md`.
 *
 * What the TTL still buys, now that revocation exists: it bounds the window for
 * a STOLEN COOKIE, which no credential rotation is aware of unless someone
 * notices and rotates. Keep it short.
 */
export const SESSION_COOKIE_NAME = "vet_session";
export const ROLE_COOKIE_NAME = "vet_role";
export const SESSION_TTL_SECONDS = 60 * 60 * 8; // 8h — see A-3 note above

/** Cookie descriptor for a freshly issued session token (secure flags applied). */
export function createSessionCookie(token: string) {
  return {
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}

/** Cookie descriptor that expires the session cookie immediately on logout. */
export function clearSessionCookie() {
  return {
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  };
}

/** Client-readable role cookie descriptor (UI display only — non-HttpOnly). */
export function createRoleCookie(isAdmin: boolean) {
  return {
    name: ROLE_COOKIE_NAME,
    value: isAdmin ? "admin" : "user",
    httpOnly: false,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}

/**
 * Reads the role cookie from a `document.cookie` string (UI display only).
 * Anything other than an exact `vet_role=admin` pair is not admin, so a
 * missing or tampered cookie hides admin UI; the proxy enforces the real guard.
 */
export function isAdminRoleCookie(cookieHeader: string): boolean {
  return cookieHeader.split("; ").some((c) => c === `${ROLE_COOKIE_NAME}=admin`);
}

/** Cookie descriptor that expires the role cookie immediately on logout. */
export function clearRoleCookie() {
  return {
    name: ROLE_COOKIE_NAME,
    value: "",
    httpOnly: false,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  };
}
