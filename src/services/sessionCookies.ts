/**
 * Session & role cookie descriptors (no crypto, no side effects beyond env read).
 *
 * Security model (per docs/proyecto/PROJECT_REQUIREMENTS.md §2):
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
 * Revocation (T8, 8.6/8.20): every token belongs to a person of `staff_users`
 * and carries `sv = HMAC(JWT_SECRET, id + password_hash + session_epoch)`
 * (`sessionToken.ts`). A password change or reset, «cerrar sesiones», a
 * deactivation or a role change stops the token in the DAL (`auth.ts`
 * `verifySession`) within the 60 s row cache; rotating JWT_SECRET is the
 * immediate global cut. The env-var credentials and the `cv` claim this
 * comment described until 2026-11-04 are gone (8.20).
 *
 * What the TTL still buys: it bounds the window for a STOLEN COOKIE, which no
 * revocation notices unless someone acts. Keep it short.
 */
import type { SessionRole } from "@/services/jwt";
export const SESSION_COOKIE_NAME = "vet_session";
export const ROLE_COOKIE_NAME = "vet_role";
/** Nombre de la persona, solo para mostrarlo en la barra (legible por el navegador, como `vet_role`). */
export const NAME_COOKIE_NAME = "vet_name";
const NAME_MAX_CHARS = 60;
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
export function createRoleCookie(role: SessionRole) {
  return {
    name: ROLE_COOKIE_NAME,
    value: role === "admin" ? "admin" : role === "mapper" ? "mapper" : "user",
    httpOnly: false,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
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

/** Client-readable name cookie (UI display only — never an authorization input). */
export function createNameCookie(displayName: string) {
  return {
    name: NAME_COOKIE_NAME,
    // Sin codificar: `cookies().set` de Next ya aplica encodeURIComponent; hacerlo aquí lo dejaría doble.
    value: displayName.trim().slice(0, NAME_MAX_CHARS),
    httpOnly: false,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}

/** Cookie descriptor that expires the name cookie immediately on logout. */
export function clearNameCookie() {
  return { ...createNameCookie(""), value: "", maxAge: 0 };
}
