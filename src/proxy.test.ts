import { describe, it, expect, beforeAll } from "vitest";
import { resolve } from "node:path";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";
import { signSessionToken } from "@/services/jwt";
import { SRC, reachableFrom } from "@/test/importGraph";
import { staffSessionToken } from "@/test/staffSession";
import {
  TEST_JWT_SECRET,
  MAPPER_SESSION,
  anonymousRequest,
  sessionRequest,
  type FixtureSession,
} from "@/test/sessionRequest";

/**
 * Route-guard regression suite.
 *
 * The guard that matters most here is the method-aware exception for
 * `/api/emission-mode`. `GET` on that route is what `useEmissionOptions`
 * calls on every dashboard load to learn whether the account emits in
 * `sandbox` or `production`. While the whole prefix was admin-only, an
 * employee session got 403 on every load, `fetchServerMode` returned null,
 * `setMode` was never called and the client silently fell back to the
 * `sandbox` default — which sets `stamp.send: false`, i.e. an invoice that
 * is never stamped at the DIAN and therefore has no legal validity.
 *
 * `PUT` on the same route is what flips the account into production
 * stamping and stays admin-only. The exception is deliberately per-method
 * and per-route: it must NOT generalise to "GET is free".
 */

const EMPLOYEE = { email: "recepcion@clinica.co", admin: false };
const ADMIN = { email: "admin@clinica.co", admin: true };
const MAPPER = MAPPER_SESSION;

beforeAll(() => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
});

/**
 * Sessions come from the shared fixture `@/test/sessionRequest` (no duplication,
 * `.claude/CLAUDE.md` §Code): person tokens of its two fixture people.
 */
async function request(
  path: string,
  method: string,
  session: FixtureSession | null,
): Promise<Response> {
  const req = session
    ? await sessionRequest(path, session, { method })
    : anonymousRequest(path, { method });
  return proxy(req);
}

describe("proxy — /api/settings/billing-start (F.1): any session reads, only an admin writes", () => {
  it("lets an employee GET and refuses their PUT", async () => {
    expect((await request("/api/settings/billing-start", "GET", EMPLOYEE)).status).toBe(200);
    for (const method of ["PUT", "POST", "DELETE", "PATCH"]) {
      expect((await request("/api/settings/billing-start", method, EMPLOYEE)).status, method).toBe(403);
    }
  });

  it("lets an admin through on GET and PUT; no cookie is 401", async () => {
    expect((await request("/api/settings/billing-start", "GET", ADMIN)).status).toBe(200);
    expect((await request("/api/settings/billing-start", "PUT", ADMIN)).status).toBe(200);
    expect((await request("/api/settings/billing-start", "GET", null)).status).toBe(401);
  });
});

describe("proxy — U2: /api/settings/users is admin-only on every method", () => {
  const ID = "1b0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
  it("refuses an employee (403) and an anonymous caller (401) on the list and on one person", async () => {
    for (const [path, method] of [["/api/settings/users", "GET"], ["/api/settings/users", "POST"], [`/api/settings/users/${ID}`, "PATCH"]]) {
      expect((await request(path, method, EMPLOYEE)).status, `${method} ${path}`).toBe(403);
      expect((await request(path, method, null)).status, `${method} ${path}`).toBe(401);
    }
  });

  it("lets an admin through", async () => {
    expect((await request("/api/settings/users", "GET", ADMIN)).status).toBe(200);
    expect((await request(`/api/settings/users/${ID}`, "PATCH", ADMIN)).status).toBe(200);
  });
});

describe("proxy — GET /api/emission-mode is readable by any authenticated employee", () => {
  it("lets an employee GET the emission mode, so the client can confirm it instead of defaulting to sandbox", async () => {
    const res = await request("/api/emission-mode", "GET", EMPLOYEE);
    expect(res.status).toBe(200);
  });

  it("still refuses an employee PUT, which is what flips the account into DIAN production stamping", async () => {
    const res = await request("/api/emission-mode", "PUT", EMPLOYEE);
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "forbidden" } });
  });

  it("refuses an employee on any method other than GET — the exception is a whitelist, not a blacklist", async () => {
    for (const method of ["POST", "DELETE", "PATCH"]) {
      const res = await request("/api/emission-mode", method, EMPLOYEE);
      expect(res.status, `${method} must stay admin-only`).toBe(403);
    }
  });

  it("lets an admin through on both GET and PUT", async () => {
    expect((await request("/api/emission-mode", "GET", ADMIN)).status).toBe(200);
    expect((await request("/api/emission-mode", "PUT", ADMIN)).status).toBe(200);
  });

  it("still requires a session: no cookie is 401, not an anonymous read of the emission mode", async () => {
    const res = await request("/api/emission-mode", "GET", null);
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "unauthorized" } });
  });
});

describe("proxy — the method exception does not leak to the other admin-only routes", () => {
  it("keeps /api/invoice-claims admin-only on every method, GET included", async () => {
    for (const method of ["GET", "DELETE"]) {
      const res = await request("/api/invoice-claims", method, EMPLOYEE);
      expect(res.status, `invoice-claims ${method} must stay admin-only`).toBe(403);
    }
    expect((await request("/api/invoice-claims", "GET", ADMIN)).status).toBe(200);
  });

  it("keeps /api/queue-dismissals admin-only on POST and DELETE — «Ya está en Siigo» and «Volver a la lista» are an administration decision", async () => {
    for (const method of ["POST", "DELETE"]) {
      expect((await request("/api/queue-dismissals", method, EMPLOYEE)).status, `queue-dismissals ${method} must stay admin-only`).toBe(403);
      expect((await request("/api/queue-dismissals", method, ADMIN)).status).toBe(200);
    }
  });

  it("keeps /api/credit-note-claims (C-19) admin-only on GET and DELETE — releasing a credit-note claim can re-open a second DIAN document", async () => {
    expect((await request("/api/credit-note-claims", "GET", EMPLOYEE)).status).toBe(403);
    expect((await request("/api/credit-note-claims", "DELETE", EMPLOYEE)).status).toBe(403);
    expect((await request("/api/credit-note-claims", "GET", ADMIN)).status).toBe(200);
  });

  it("C-19 staff routes stay session-level: employees must see and emit pending credit notes", async () => {
    expect((await request("/api/credit-note-queue", "GET", EMPLOYEE)).status).toBe(200);
    expect((await request("/api/partial-credit-notes", "POST", EMPLOYEE)).status).toBe(200);
  });

  it("keeps /api/annulment-detector (H-14) admin-only on GET — same edge defense-in-depth as invoice-claims", async () => {
    const employeeRes = await request("/api/annulment-detector", "GET", EMPLOYEE);
    expect(employeeRes.status).toBe(403);
    expect((await request("/api/annulment-detector", "GET", ADMIN)).status).toBe(200);
  });

  it("keeps /api/credit-notes session-level — full annulment is open to every staff role (Jean, 2026-10-03; 12.3 dropped)", async () => {
    expect((await request("/api/credit-notes", "POST", EMPLOYEE)).status).toBe(200);
  });

  it("keeps /api/stale-pending (2.18) admin-only on GET", async () => {
    expect((await request("/api/stale-pending", "GET", EMPLOYEE)).status).toBe(403);
    expect((await request("/api/stale-pending", "GET", ADMIN)).status).toBe(200);
  });

  it("keeps /api/invoice-history/repair (4.7) admin-only on GET and POST, without touching the history GET", async () => {
    expect((await request("/api/invoice-history/repair", "GET", EMPLOYEE)).status).toBe(403);
    expect((await request("/api/invoice-history/repair", "POST", EMPLOYEE)).status).toBe(403);
    expect((await request("/api/invoice-history/repair", "POST", ADMIN)).status).toBe(200);
    expect((await request("/api/invoice-history", "GET", EMPLOYEE)).status).toBe(200);
    // 13.11 — the single-entry read is session-only like the list.
    expect((await request("/api/invoice-history/0f3a9c2e-1b4d-4e8f-9a7b-6c5d4e3f2a1b", "GET", EMPLOYEE)).status).toBe(200);
    // Prefixes match whole segments: an id that starts with "repair" is not the repair route.
    expect((await request("/api/invoice-history/repair-77", "GET", EMPLOYEE)).status).toBe(200);
    expect((await request("/api/invoice-history/repair/", "POST", EMPLOYEE)).status).toBe(403);
  });

  it("keeps /api/audit-events (3.10) admin-only on every method, query string included", async () => {
    for (const method of ["GET", "POST", "DELETE"]) {
      expect((await request("/api/audit-events", method, EMPLOYEE)).status, method).toBe(403);
    }
    expect((await request("/api/audit-events?event=claim&limit=10", "GET", EMPLOYEE)).status).toBe(403);
    expect((await request("/api/audit-events", "GET", null)).status).toBe(401);
    expect((await request("/api/audit-events", "GET", ADMIN)).status).toBe(200);
  });

  it("keeps /settings/mapping, /settings/credentials, /settings/users and /settings/tools (AJ4) admin-only on GET, redirecting the employee to the dashboard", async () => {
    for (const path of ["/settings/mapping", "/settings/credentials", "/settings/users", "/settings/tools"]) {
      const res = await request(path, "GET", EMPLOYEE);
      expect(res.status, `${path} must redirect an employee`).toBe(307);
      expect(res.headers.get("location")).toBe("https://app.local/");
    }
  });
});

/**
 * Task 6.8 (§8.2-E) — the only cookie-less way in: `POST /api/claims/reconcile`
 * with a Bearer header. The proxy does NOT check the secret (the handler does,
 * `verifyCronSecret`); it only decides whether to skip the cookie check, so the
 * exception must be exact on path and method and need the header.
 */
describe("proxy — 6.8: machine exception for POST /api/claims/reconcile", () => {
  const RECONCILE = "/api/claims/reconcile";
  const machine = (path: string, method: string, authorization?: string) =>
    proxy(new NextRequest(new URL(`https://app.local${path}`), {
      method,
      headers: authorization === undefined ? {} : { authorization },
    }));

  it("lets a Bearer POST through without a cookie (any token: the handler verifies it)", async () => {
    expect((await machine(RECONCILE, "POST", "Bearer anything-the-handler-checks")).status).toBe(200);
    expect((await machine(RECONCILE, "POST", "bearer lower-case-scheme")).status).toBe(200);
  });

  it("without a Bearer header the normal rule applies: no cookie → 401, employee → 403, admin → 200", async () => {
    expect((await machine(RECONCILE, "POST")).status).toBe(401);
    expect((await machine(RECONCILE, "POST", "Basic dXNlcjpwYXNz")).status).toBe(401);
    expect((await machine(RECONCILE, "POST", "Bearer ")).status).toBe(401);
    expect((await request(RECONCILE, "POST", EMPLOYEE)).status).toBe(403);
    expect((await request(RECONCILE, "POST", ADMIN)).status).toBe(200);
  });

  it("the exception is exact: a Bearer on another method, another route or a sub-path is 401", async () => {
    for (const method of ["GET", "PUT", "DELETE", "PATCH"]) {
      expect((await machine(RECONCILE, method, "Bearer t")).status, method).toBe(401);
    }
    for (const path of [
      "/api/invoice-claims",
      "/api/invoices",
      "/api/claims",
      "/api/claims/reconcile/x",
      "/api/claims/reconcilex",
      "/api/Claims/reconcile",
      "/api/audit-events",
    ]) {
      expect((await machine(path, "POST", "Bearer t")).status, path).toBe(401);
    }
    const page = await machine("/", "GET", "Bearer t");
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toBe("https://app.local/login");
  });
});

describe("proxy — C-12: syncing the Siigo catalog is admin-only, reading it is not", () => {
  it("refuses an employee POST to /api/catalogs/sync", async () => {
    const res = await request("/api/catalogs/sync", "POST", EMPLOYEE);
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "forbidden" } });
  });

  it("lets an admin POST it, and an employee GET /api/catalogs", async () => {
    expect((await request("/api/catalogs/sync", "POST", ADMIN)).status).toBe(200);
    expect((await request("/api/catalogs", "GET", EMPLOYEE)).status).toBe(200);
  });
});

describe("proxy — A-1: catalog-mapping PUT and credentials/health are admin-only", () => {
  it("lets an employee GET the catalog mapping, but refuses PUT — an employee must not change the DIAN document type or seller by API", async () => {
    expect((await request("/api/catalog-mapping", "GET", EMPLOYEE)).status).toBe(200);
    const res = await request("/api/catalog-mapping", "PUT", EMPLOYEE);
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "forbidden" } });
  });

  it("lets an admin PUT the catalog mapping", async () => {
    expect((await request("/api/catalog-mapping", "PUT", ADMIN)).status).toBe(200);
  });

  it("refuses an employee POST to credentials/health on every method — no session-only exception here, unlike emission-mode's GET", async () => {
    const res = await request("/api/credentials/health", "POST", EMPLOYEE);
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "forbidden" } });
  });

  it("lets an admin POST to credentials/health", async () => {
    expect((await request("/api/credentials/health", "POST", ADMIN)).status).toBe(200);
  });
});

describe("proxy — A-4 file-convention contract", () => {
  /**
   * Next 16 resolves the boundary as `(isProxy ? mod.proxy : mod.middleware)
   * || mod.default` (build/templates/middleware.js). A rename that left the
   * export named `middleware` would therefore throw at BUILD time, not here —
   * but a rename that silently reintroduced a `default` export would take
   * precedence in a way no other test covers, so pin the named export.
   */
  it("exports the boundary under the name `proxy`, which is what Next 16 loads", async () => {
    const mod = await import("./proxy");
    expect(typeof mod.proxy).toBe("function");
    expect("middleware" in mod).toBe(false);
  });

  /**
   * The matcher is the blast radius of the whole guard: widen it and static
   * assets start paying a Node function invocation; narrow it and a protected
   * route silently stops being guarded. A-4 must not change it, and the three
   * gates cannot tell — a wrong-but-valid matcher compiles and passes.
   */
  it("keeps the matcher byte-identical across the middleware→proxy migration", async () => {
    const { config } = await import("./proxy");
    expect(config.matcher).toEqual([
      "/((?!login|_next/static|_next/image|favicon.ico|icon.png|apple-icon.png).*)",
    ]);
  });
});

describe("proxy — unchanged baseline behaviour", () => {
  it("lets an employee reach the dashboard and the non-admin API routes", async () => {
    expect((await request("/", "GET", EMPLOYEE)).status).toBe(200);
    expect((await request("/api/invoices", "POST", EMPLOYEE)).status).toBe(200);
  });

  it("redirects an unauthenticated page request to /login instead of answering 401", async () => {
    const res = await request("/", "GET", null);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.local/login");
  });
});

/**
 * 8.20 at the boundary: a `legacy:*` token issued by the removed shared login
 * is still correctly signed for up to a TTL; the proxy must refuse it.
 */
describe("proxy — 8.20: a shared-login token is refused", () => {
  it("API 401, page to /login, even correctly signed", async () => {
    const token = await signSessionToken({ sub: "legacy:admin", role: "admin", sv: "fingerprint", mcp: false, email: "admin@vet.com" });
    const headers = new Headers({ cookie: `${SESSION_COOKIE_NAME}=${token}` });
    expect((await proxy(new NextRequest(new URL("https://app.local/api/products"), { headers }))).status).toBe(401);
    const res = await proxy(new NextRequest(new URL("https://app.local/"), { headers }));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.local/login");
  });
});

/**
 * T8 (8.6, §13.2-C) — the proxy is the OPTIMISTIC check: signature, expiry and
 * the token's role, no I/O (Next.js auth guide). A person's row is checked by
 * `verifySession` in the route guards and server pages, so a database outage
 * never turns the proxy into a 401 for the whole clinic.
 */
describe("proxy — T8: optimistic, no database", () => {
  async function personRequest(path: string, method: string, row: Record<string, unknown> = {}) {
    const headers = new Headers({ cookie: `${SESSION_COOKIE_NAME}=${await staffSessionToken(row)}` });
    return new NextRequest(new URL(`https://app.local${path}`), { method, headers });
  }

  it("does not import the database client or the staff_users store, even transitively", () => {
    const reached = reachableFrom(resolve(SRC, "proxy.ts"));
    expect(reached.size).toBeGreaterThan(1);
    for (const mod of ["services/db.ts", "services/staffUserStore.ts", "services/auth.ts"]) {
      expect(reached.has(resolve(SRC, mod))).toBe(false);
    }
  });

  it("lets a person's token through with no database at all (the guard checks the row)", async () => {
    expect((await proxy(await personRequest("/api/products", "GET"))).status).toBe(200);
  });

  it("routes on the token's role: a person employee gets 403 on an admin route", async () => {
    expect((await proxy(await personRequest("/api/invoice-claims", "GET"))).status).toBe(403);
    expect((await proxy(await personRequest("/api/invoice-claims", "GET", { role: "admin" }))).status).toBe(200);
  });
});

/**
 * T8 (8.8, §13.2-C/E) — a person who must change the password (`mcp`): every
 * page goes to `/settings/password` and every API answers 403
 * `password_change_required`, admin routes and admins included. Only the
 * change page itself (and the server actions that post to it: the change and
 * the logout) is let through.
 */
describe("proxy — T8 (8.8): forced password change", () => {
  async function mcpRequest(path: string, method = "GET", row: Record<string, unknown> = {}) {
    const token = await staffSessionToken({ must_change_password: true, ...row });
    const headers = new Headers({ cookie: `${SESSION_COOKIE_NAME}=${token}` });
    return new NextRequest(new URL(`https://app.local${path}`), { method, headers });
  }

  it.each(["/", "/settings", "/settings/profile", "/settings/credentials", "/settings/password/x", "/settings/passwords"])(
    "redirects the page %s to /settings/password",
    async (path) => {
      for (const role of ["employee", "admin"]) {
        const res = await proxy(await mcpRequest(path, "GET", { role }));
        expect(res.status).toBe(307);
        expect(res.headers.get("location")).toBe("https://app.local/settings/password");
      }
    },
  );

  it.each([
    ["/api/products", "GET"],
    ["/api/invoices", "POST"],
    ["/api/invoice-claims", "GET"],
    ["/api/emission-mode", "PUT"],
    ["/api/settings/password", "POST"],
  ])("answers %s %s with 403 password_change_required", async (path, method) => {
    for (const role of ["employee", "admin"]) {
      const res = await proxy(await mcpRequest(path, method, { role }));
      expect(res.status).toBe(403);
      await expect(res.json()).resolves.toEqual({
        error: { code: "password_change_required", message: "Debe cambiar su contraseña antes de continuar." },
      });
    }
  });

  it("lets the change page through, GET and the server actions' POST", async () => {
    for (const method of ["GET", "POST"]) {
      expect((await proxy(await mcpRequest("/settings/password", method))).status).toBe(200);
    }
  });

  it("a session without mcp is not redirected, and may open the change page too", async () => {
    const plain = async (path: string) => {
      const headers = new Headers({ cookie: `${SESSION_COOKIE_NAME}=${await staffSessionToken()}` });
      return proxy(new NextRequest(new URL(`https://app.local${path}`), { headers }));
    };
    expect((await plain("/")).status).toBe(200);
    expect((await plain("/api/products")).status).toBe(200);
    expect((await plain("/settings/password")).status).toBe(200);
  });

  it("no session at all on the change page ⇒ /login, as everywhere", async () => {
    const res = await proxy(anonymousRequest("/settings/password"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.local/login");
  });
});

describe("proxy — rol «mapper»: recepción + mapear ítems, nada más de administración", () => {
  it("entra a lo de recepción: cola, emitir, historial, notas, catálogos, ajustes y perfil", async () => {
    for (const [method, path] of [
      ["GET", "/"], ["GET", "/settings"], ["GET", "/settings/profile"], ["GET", "/ayuda"],
      ["POST", "/api/invoices"], ["GET", "/api/consultations"], ["GET", "/api/queue-state"], ["GET", "/api/invoice-history"],
      ["POST", "/api/credit-notes"], ["GET", "/api/catalogs"], ["GET", "/api/provet-catalog"], ["GET", "/api/catalog-mapping"], ["GET", "/api/emission-mode"],
    ] as const) {
      expect((await request(path, method, MAPPER)).status, `${method} ${path}`).toBe(200);
    }
  });

  it("además entra a la página de Catálogo y guarda el mapeo (el servidor lo reduce a ítems)", async () => {
    expect((await request("/settings/mapping", "GET", MAPPER)).status).toBe(200);
    expect((await request("/api/catalog-mapping", "PUT", MAPPER)).status).toBe(200);
  });

  it.each([
    ["PUT", "/api/emission-mode"], ["POST", "/api/catalogs/sync"], ["POST", "/api/queue-dismissals"], ["DELETE", "/api/queue-dismissals"],
    ["GET", "/api/invoice-claims"], ["GET", "/api/settings/users"], ["GET", "/api/audit-events"], ["POST", "/api/credentials/health"],
    ["PUT", "/api/settings/billing-start"], ["POST", "/api/catalog-mapping"], ["DELETE", "/api/catalog-mapping"],
  ])("API %s %s ⇒ 403, igual que recepción", async (method, path) => {
    const res = await request(path, method, MAPPER);
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("forbidden");
  });

  it.each(["/settings/credentials", "/settings/users", "/settings/tools"])("la página %s lo manda a la cola, como a recepción", async (path) => {
    const res = await request(path, "GET", MAPPER);
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/");
  });

  it("recepción sigue sin Catálogo: la página lo redirige y no guarda el mapeo", async () => {
    expect((await request("/settings/mapping", "GET", EMPLOYEE)).status).toBe(307);
    expect((await request("/api/catalog-mapping", "GET", EMPLOYEE)).status).toBe(200);
    expect((await request("/api/catalog-mapping", "PUT", EMPLOYEE)).status).toBe(403);
  });
});
