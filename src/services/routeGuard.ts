import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { StaffUserStoreError, verifySession } from "@/services/auth";
import type { SessionPayload } from "@/services/auth";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";
import {
  resolveRouteAccess,
  denialBody,
  SESSION_STORE_UNAVAILABLE,
  type AccessRequirement,
} from "@/mappers/routeAuthz";

/**
 * Per-handler session guard — defense in depth behind `proxy.ts`.
 *
 * Why this exists: until D0, the route guard file was the ONLY layer verifying
 * a session. Next.js CVE-2025-29927 showed that such a check can be
 * skipped with a single HTTP header, and Vercel's own mitigation guidance is
 * to enforce authorization in the underlying route as well. In this system the
 * underlying route is `POST /api/invoices`, which stamps a legally binding DIAN
 * document — so a bypass is not a data leak, it is a fraudulent invoice.
 *
 * Policy is NOT re-derived here. `ADMIN_ONLY_RULES` in `proxy.ts` remains
 * the routing policy (including the method-aware exception for
 * `GET /api/emission-mode`); each handler simply names the requirement it
 * already had, and both layers share one decision function so they cannot
 * drift apart.
 *
 * The cookie is read via `req.cookies.get(...)`, the same accessor
 * `proxy.ts` uses, rather than parsing the `Cookie` header by hand:
 * quoting and multi-cookie headers are already solved there.
 *
 * T8 (8.6): this is where the DAL check runs (`verifySession`: the person's
 * `staff_users` row, cached 60 s). The proxy only checks the token itself, so
 * a deactivated person or a stale role is refused HERE. If that row cannot be
 * read, the answer is 503 `session_store_unavailable`, never 401 or a pass.
 */

/** Discriminated guard outcome: narrow on `ok` before using either branch. */
export type GuardResult =
  | { ok: true; payload: SessionPayload }
  | { ok: false; response: NextResponse };

/**
 * Verify the session cookie and check it against `requirement`.
 * Always answers JSON on failure — these guards only run inside `/api/`
 * handlers, where a redirect would be silently consumed as a response body.
 */
async function guard(req: NextRequest, requirement: AccessRequirement): Promise<GuardResult> {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  let payload: SessionPayload | null;
  try {
    payload = token ? await verifySession(token) : null;
  } catch (err) {
    if (!(err instanceof StaffUserStoreError)) throw err;
    console.error("[route-guard] no se pudo verificar la sesión contra staff_users", { code: err.code });
    return {
      ok: false,
      response: NextResponse.json(denialBody(SESSION_STORE_UNAVAILABLE), { status: SESSION_STORE_UNAVAILABLE.status }),
    };
  }
  const decision = resolveRouteAccess(payload, requirement);
  if (decision.ok) {
    // `decision.ok` implies a non-null payload: resolveRouteAccess returns the
    // unauthorized denial for every null payload, whatever the requirement.
    return { ok: true, payload: payload as SessionPayload };
  }
  return {
    ok: false,
    response: NextResponse.json(denialBody(decision), { status: decision.status }),
  };
}

/** Require an authenticated session of reception or administration (never the `mapper` role). */
export function requireSession(req: NextRequest): Promise<GuardResult> {
  return guard(req, "session");
}

/** Require any of the three roles: the read-only routes the mapper shares with reception. */
export function requireAnyRole(req: NextRequest): Promise<GuardResult> {
  return guard(req, "anyRole");
}

/** Require administration or the `mapper` role: the routes that write the item mapping. Reception does not pass. */
export function requireMapping(req: NextRequest): Promise<GuardResult> {
  return guard(req, "mapping");
}

/** Require an authenticated session whose role is admin (re-checked against the row). */
export function requireAdmin(req: NextRequest): Promise<GuardResult> {
  return guard(req, "admin");
}
