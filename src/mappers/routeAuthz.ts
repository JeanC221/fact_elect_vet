/**
 * Pure authorization decision layer — no I/O, no `next/server`, no crypto.
 *
 * Single source of truth for "may this session reach this route", consumed by
 * two callers that must never disagree:
 *   - `proxy.ts` — the first line. Runs on the Node.js runtime since A-4
 *     (was `middleware.ts` on Edge; `proxy` cannot be configured for Edge).
 *   - `services/routeGuard.ts` — defense in depth inside every route handler,
 *     because a middleware bypass otherwise reaches `POST /api/invoices`
 *     unauthenticated (see docs/proyecto/PROJECT_REQUIREMENTS.md §2).
 *
 * Ordering rule: an ABSENT session is 401 even on an admin-only route. 403
 * there would confirm to an anonymous caller that the route exists and is
 * admin-only, and it would diverge from `middleware.ts`, which checks the
 * session strictly before the role. Two layers denying differently is a policy
 * fork, not defense in depth.
 */

/**
 * What a route demands:
 *   - `session`: a valid session of reception or administration (never the `mapper` role).
 *   - `admin`: a valid session carrying `admin`.
 *   - `mapping`: administration or the `mapper` role; the routes that WRITE the item mapping.
 *   - `anyRole`: any of the three roles; the read-only routes the mapper shares with reception.
 */
export type AccessRequirement = "session" | "admin" | "mapping" | "anyRole";

/** The role a session carries (`staff_users.role`), as `jwt.ts` types it. */
export type RouteRole = "admin" | "employee" | "mapper";

/** A refusal: the HTTP status plus the stable code/message pair the UI maps. */
export interface AccessDenial {
  readonly status: 401 | 403 | 503;
  readonly code: "unauthorized" | "forbidden" | "password_change_required" | "session_store_unavailable";
  readonly message: string;
}

/**
 * The two refusals this system can produce, pinned here so the middleware and
 * the handler guards cannot answer the same rejection with different Spanish.
 * These literals were inlined in `middleware.ts` until D0.1 lifted them out.
 */
export const ACCESS_DENIED = {
  unauthorized: {
    status: 401,
    code: "unauthorized",
    message: "Sesión requerida.",
  },
  forbidden: {
    status: 403,
    code: "forbidden",
    message: "Se requiere rol de administrador.",
  },
  /** The `mapper` role on any route outside its list: its own text, same code the UI already maps. */
  mapperOnly: {
    status: 403,
    code: "forbidden",
    message: "Su cuenta solo permite mapear productos.",
  },
} as const satisfies Record<string, AccessDenial>;

/**
 * T8 (8.6, §13.2-C): the session could not be checked against `staff_users`
 * (database down or slow). Neither 401 — it would log the whole clinic out —
 * nor a pass. Only the handler guards produce it; the proxy does no I/O.
 */
export const SESSION_STORE_UNAVAILABLE = {
  status: 503,
  code: "session_store_unavailable",
  message: "No se pudo verificar la sesión. Intente de nuevo en un momento.",
} as const satisfies AccessDenial;

/**
 * T8 (8.8, §13.2-C/E): the session is valid but its person must choose a new
 * password first (`mcp`). Every API answers this until they do — in the proxy
 * AND in the handler guards, so a proxy bypass does not lift it. Pages are
 * redirected to `PASSWORD_CHANGE_PATH` instead.
 */
export const PASSWORD_CHANGE_REQUIRED = {
  status: 403,
  code: "password_change_required",
  message: "Debe cambiar su contraseña antes de continuar.",
} as const satisfies AccessDenial;

/**
 * The one page (and server-action target) an `mcp` session may reach, besides
 * the logout action it posts from there. Exact path, never a prefix.
 */
export const PASSWORD_CHANGE_PATH = "/settings/password";

/** Discriminated result: narrow on `ok` before using either branch. */
export type AccessDecision = { ok: true } | ({ ok: false } & AccessDenial);

/** The only parts of a session payload this decision depends on. */
export interface RoleBearingPayload {
  readonly admin: boolean;
  /** The token's role. Anything that is not exactly one of the three is refused everywhere (fail closed). */
  readonly role: RouteRole;
  /** Must change password (8.8). */
  readonly mcp: boolean;
}

/**
 * Decide whether `payload` satisfies `requirement`.
 * `payload` is null when there is no cookie, or when the JWT failed signature
 * or expiry verification — both are indistinguishable to the caller by design.
 */
export function resolveRouteAccess(
  payload: RoleBearingPayload | null,
  requirement: AccessRequirement,
): AccessDecision {
  if (!payload) return { ok: false, ...ACCESS_DENIED.unauthorized };
  // Before the role: an admin who must change the password reaches nothing either.
  if (payload.mcp !== false) return { ok: false, ...PASSWORD_CHANGE_REQUIRED };
  if (payload.admin === true) return { ok: true };
  if (requirement === "admin") return { ok: false, ...ACCESS_DENIED.forbidden };
  if (payload.role === "mapper") {
    return requirement === "mapping" || requirement === "anyRole" ? { ok: true } : { ok: false, ...ACCESS_DENIED.mapperOnly };
  }
  // Reception reaches `session` and `anyRole` routes; an unknown role is never read as reception.
  if ((requirement === "session" || requirement === "anyRole") && payload.role === "employee") return { ok: true };
  return { ok: false, ...ACCESS_DENIED.forbidden };
}

/**
 * Wire shape for a denial: `{ error: { code, message } }`, matching the error
 * envelope required by .claude/CLAUDE.md §Domain laws and already emitted by `middleware.ts`.
 * The numeric status is deliberately excluded — it belongs in the HTTP
 * response, not duplicated in the body where a client could trust the wrong one.
 */
export function denialBody(denial: AccessDenial): {
  error: { code: string; message: string };
} {
  return { error: { code: denial.code, message: denial.message } };
}
