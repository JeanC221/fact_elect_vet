import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { verifySessionOptimistic } from "@/services/sessionToken";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";
import { ACCESS_DENIED, PASSWORD_CHANGE_PATH, PASSWORD_CHANGE_REQUIRED, denialBody } from "@/mappers/routeAuthz";
import { mapperMayReach } from "@/mappers/mapperRoutes";
import { bearerToken } from "@/services/cronAuth";

/**
 * Route guard: protects the dashboard ("/") and all non-login routes.
 * Unauthenticated / expired / tampered session requests redirect to "/login".
 * Admin-only routes additionally require the `admin` flag in the verified JWT
 * payload.
 *
 * A-4 (2026-09-15): this was `src/middleware.ts` on the Edge runtime until
 * Next 16 deprecated that convention. `proxy` ALWAYS runs on the Node.js
 * runtime and its runtime is NOT configurable — `export const runtime` in a
 * proxy file is a hard build error in 16.3.4 ("Route segment config is not
 * allowed in Proxy file... Proxy always runs on Node.js runtime"). So the
 * whole authorization boundary now runs in Node, not at the CDN edge.
 * Verified in the build output: the matcher moved from
 * `middleware-manifest.json` (edge-wrapper entrypoint) to
 * `functions-config-manifest.json` with `"runtime": "nodejs"`, byte-identical
 * regexp. The auth path needed no porting: `jwt.ts` is pure Web Crypto
 * (`crypto.subtle`, `TextEncoder`, `btoa`/`atob`), all of which are global in
 * Node 18+, and the tests below have always run under `environment: "node"`.
 *
 * "/api/emission-mode" is included here (not just its UI page
 * "/settings/credentials"): PUT is the endpoint that actually flips the
 * account into DIAN production stamping, so it must be server-enforced, not
 * just hidden by the UI.
 *
 * Its GET, however, is the opposite case and is exempted by method. Every
 * dashboard load calls it from `useEmissionOptions.fetchServerMode` to learn
 * whether the account emits in sandbox or production. While the whole prefix
 * was admin-only, an employee session got 403 on every load, that fetch
 * returned null, `setMode` was never called, and the client fell back to its
 * "sandbox" default — and `stampSendFor("sandbox")` is false, so a
 * receptionist emitted invoices that are never stamped at the DIAN and
 * therefore have no legal validity. The response body carries no secrets:
 * `credentialsConfigSchema` is `{ mode, configured: Record<string, boolean>,
 * updatedAt }`, and `credentials_config` has no secret column to leak.
 *
 * The exemption is expressed as a per-route whitelist of methods, not a
 * blanket "GET is free" rule: anything outside `sessionOnlyMethods` still
 * requires admin, so an unforeseen verb fails closed. "/settings/credentials",
 * "/settings/mapping" and "/api/invoice-claims" are served over GET and stay
 * admin-only on every method.
 *
 * "/api/invoice-claims": releasing an emission claim removes the only
 * server-side guard against stamping a second DIAN document for the same
 * consultation, so it must never be reachable by the employee role.
 *
 * A-1: "/api/catalog-mapping" PUT and "/api/credentials/health" POST used to
 * require only a session, so an employee could change the DIAN document
 * type/seller/catalog mapping, or probe Siigo credentials, directly by API —
 * same class of gap as D0, and it survived chat 6a. GET on catalog-mapping
 * stays session-only (read-only, no fiscal consequence, and the dashboard
 * reads it); credentials/health has no GET at all, so its whole prefix is
 * admin-only.
 *
 * The two refusal bodies are no longer inlined here: D0.1 lifted them into
 * `@/mappers/routeAuthz` so this middleware and the per-handler guards in
 * `@/services/routeGuard` cannot answer the same rejection with different
 * Spanish. The routing policy below (ADMIN_ONLY_RULES) stays here and is NOT
 * re-derived by the handler guards.
 */
/** Task 6.8 — one literal for the admin rule and the machine exception below. */
const RECONCILE_ROUTE = "/api/claims/reconcile";

interface AdminOnlyRule {
  prefix: string;
  /** Methods that need only a valid session. Every other method requires admin. */
  sessionOnlyMethods?: readonly string[];
}

const ADMIN_ONLY_RULES: readonly AdminOnlyRule[] = [
  { prefix: "/settings/credentials" },
  { prefix: "/settings/mapping" },
  // U3 — the staff accounts screen; its API (`/api/settings/users`, below) is admin-only too.
  { prefix: "/settings/users" },
  // AJ4 — the six admin panels moved here from /settings; each API behind them is admin-only too.
  { prefix: "/settings/tools" },
  { prefix: "/api/emission-mode", sessionOnlyMethods: ["GET"] },
  // F.1 — the billing cutoff: reception reads it (F.4), only an admin sets it.
  { prefix: "/api/settings/billing-start", sessionOnlyMethods: ["GET"] },
  // U2 — staff accounts: listing, creating, resetting, (de)activating. Every method.
  { prefix: "/api/settings/users" },
  { prefix: "/api/invoice-claims" },
  // «Ya está en Siigo» / «Volver a la lista»: decide si una venta se puede emitir otra vez; todos los métodos.
  { prefix: "/api/queue-dismissals" },
  { prefix: "/api/catalog-mapping", sessionOnlyMethods: ["GET"] },
  { prefix: "/api/credentials/health" },
  // C-12 — syncing replaces the Siigo catalog every PC works with. Only `/sync`:
  // `GET /api/catalogs` stays session-only (reception reads it to build the lines).
  { prefix: "/api/catalogs/sync" },
  { prefix: "/api/annulment-detector" },
  // Task 2.18 — on-demand ~30-day Provet read; same rationale as above.
  { prefix: "/api/stale-pending" },
  // C-19 — same reasoning as /api/invoice-claims: releasing a credit-note
  // claim can re-open a second DIAN document.
  { prefix: "/api/credit-note-claims" },
  // Task 4.7 — rebuilds history rows from Siigo. Only `/repair`: the GET of
  // `/api/invoice-history` stays session-only (the dashboard reads it).
  { prefix: "/api/invoice-history/repair" },
  // Task 3.10 — the audit trail names consultations, documents and who
  // released which claim; reading it is admin-only on every method.
  { prefix: "/api/audit-events" },
  // Task 6.8 — the reconciliation pass moves claims (and may release them);
  // with a session it is the admin panel's "Reconciliar ahora" button.
  { prefix: RECONCILE_ROUTE },
];

/**
 * Task 6.8 (§8.2-E) — the one route a machine reaches without a cookie: the
 * hourly workflow's `POST` carrying `Authorization: Bearer <CRON_SECRET>`.
 * Exact path AND method, and only when the Bearer header is present; the
 * secret itself is verified by the handler (`verifyCronSecret`), which on that
 * header accepts nothing else. Without a Bearer header the request falls
 * through to the normal rule above (admin session). Any other path or method
 * with a Bearer header is treated like any request without a valid cookie.
 */
const MACHINE_ROUTE = { pathname: RECONCILE_ROUTE, method: "POST" } as const;

function isMachineRequest(req: NextRequest): boolean {
  return (
    req.nextUrl.pathname === MACHINE_ROUTE.pathname &&
    req.method === MACHINE_ROUTE.method &&
    bearerToken(req.headers) !== null
  );
}

/**
 * True when this path+method pair is reserved to the admin role. A prefix
 * matches whole segments only (13.11): `/api/invoice-history/repair` must not
 * swallow the session-only `/api/invoice-history/{invoiceId}` of an id that
 * merely starts with "repair".
 */
function requiresAdmin(pathname: string, method: string): boolean {
  return ADMIN_ONLY_RULES.some(
    (rule) =>
      (pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)) &&
      !(rule.sessionOnlyMethods?.includes(method) ?? false),
  );
}

export async function proxy(req: NextRequest): Promise<NextResponse> {
  if (isMachineRequest(req)) return NextResponse.next();
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  // T8 (8.6): optimistic, no I/O (Next.js auth guide). The person's row is
  // checked by `verifySession` in every route guard and server page.
  const valid = token ? await verifySessionOptimistic(token) : null;
  const isApiRoute = req.nextUrl.pathname.startsWith("/api/");
  if (!valid) {
    if (isApiRoute) return NextResponse.json(denialBody(ACCESS_DENIED.unauthorized), { status: ACCESS_DENIED.unauthorized.status });
    return NextResponse.redirect(new URL("/login", req.url));
  }
  // T8 (8.8, §13.2-C): a person who must change the password reaches only
  // the change page (its server actions — the change and the logout — post to
  // that same path). Before the admin rule: an `mcp` admin is sent there too.
  // The handler guards refuse the APIs again (`resolveRouteAccess`). NOTE:
  // Next dispatches a server action by its `Next-Action` id, not by path, so
  // any action can be posted here — as any action can already be posted to
  // any page a role reaches. A server action that does privileged work must
  // check the session (and `mcp`) itself; today none does (all mutations are
  // route handlers behind `routeGuard`).
  if (valid.mcp && req.nextUrl.pathname !== PASSWORD_CHANGE_PATH) {
    if (isApiRoute) return NextResponse.json(denialBody(PASSWORD_CHANGE_REQUIRED), { status: PASSWORD_CHANGE_REQUIRED.status });
    return NextResponse.redirect(new URL(PASSWORD_CHANGE_PATH, req.url));
  }
  // Rol «mapper»: una lista cerrada (`mapperMayReach`), no la regla de administración: lo que no está en la
  // lista se niega, sea página (al catálogo) o API (403). Antes de `needsAdmin`, que no lo conoce.
  if (valid.role === "mapper") {
    if (mapperMayReach(req.nextUrl.pathname, req.method)) return NextResponse.next();
    if (isApiRoute) return NextResponse.json(denialBody(ACCESS_DENIED.mapperOnly), { status: ACCESS_DENIED.mapperOnly.status });
    return NextResponse.redirect(new URL("/settings/mapping", req.url));
  }
  const needsAdmin = requiresAdmin(req.nextUrl.pathname, req.method);
  if (needsAdmin && !valid.admin) {
    if (isApiRoute) return NextResponse.json(denialBody(ACCESS_DENIED.forbidden), { status: ACCESS_DENIED.forbidden.status });
    return NextResponse.redirect(new URL("/", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|_next/static|_next/image|favicon.ico|icon.png|apple-icon.png).*)"],
};