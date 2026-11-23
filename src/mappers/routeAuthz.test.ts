import { describe, it, expect } from "vitest";
import { resolveRouteAccess, denialBody, ACCESS_DENIED } from "./routeAuthz";
import { mapperMayReach } from "./mapperRoutes";

/**
 * Pure authorization decision layer.
 *
 * This mapper is the single source of truth for "may this session reach this
 * route", shared by `middleware.ts` (first line) and `services/routeGuard.ts`
 * (defense in depth inside every handler). Keeping it pure means the decision
 * can be exhaustively tested without a Request, a cookie jar or a JWT.
 *
 * The ordering rule below is the one that matters: an ABSENT session is 401
 * even on an admin-only route. Answering 403 there would tell an anonymous
 * caller that the route exists and is admin-only, and it would diverge from
 * `middleware.ts`, which checks the session (lines 64-67) strictly before the
 * role (lines 68-72). Both layers must deny identically or the handler guard
 * becomes a second, subtly different policy.
 */

const EMPLOYEE = { admin: false, mcp: false, role: "employee" } as const;
const ADMIN = { admin: true, mcp: false, role: "admin" } as const;
const MAPPER = { admin: false, mcp: false, role: "mapper" } as const;

describe("resolveRouteAccess — session gate runs before the role gate", () => {
  it("denies an absent session with 401, not 403, even on an admin-only route", () => {
    const decision = resolveRouteAccess(null, "admin");
    expect(decision).toEqual({
      ok: false,
      status: 401,
      code: "unauthorized",
      message: "Sesión requerida.",
    });
  });

  it("denies an absent session with 401 on a session-only route", () => {
    expect(resolveRouteAccess(null, "session")).toMatchObject({ ok: false, status: 401 });
  });
});

describe("resolveRouteAccess — role gate", () => {
  it("lets an employee through a session-only route", () => {
    expect(resolveRouteAccess(EMPLOYEE, "session")).toEqual({ ok: true });
  });

  it("refuses an employee on an admin-only route with 403 forbidden", () => {
    expect(resolveRouteAccess(EMPLOYEE, "admin")).toEqual({
      ok: false,
      status: 403,
      code: "forbidden",
      message: "Se requiere rol de administrador.",
    });
  });

  it("lets an admin through both requirements", () => {
    expect(resolveRouteAccess(ADMIN, "session")).toEqual({ ok: true });
    expect(resolveRouteAccess(ADMIN, "admin")).toEqual({ ok: true });
  });

  it("treats a falsy admin flag as employee, never as admin", () => {
    expect(resolveRouteAccess({ admin: false, mcp: false, role: "employee" }, "admin")).toMatchObject({ ok: false, status: 403 });
  });
});

describe("denialBody — wire shape is identical to the one middleware.ts already emits", () => {
  it("wraps the denial as { error: { code, message } } and nothing else", () => {
    expect(denialBody(ACCESS_DENIED.unauthorized)).toEqual({
      error: { code: "unauthorized", message: "Sesión requerida." },
    });
    expect(denialBody(ACCESS_DENIED.forbidden)).toEqual({
      error: { code: "forbidden", message: "Se requiere rol de administrador." },
    });
  });

  it("never leaks the numeric status into the body — status belongs in the HTTP response", () => {
    expect(denialBody(ACCESS_DENIED.forbidden)).not.toHaveProperty("status");
    expect(denialBody(ACCESS_DENIED.forbidden).error).not.toHaveProperty("status");
  });
});

/**
 * Drift guard. `middleware.ts` used to inline these two literals; D0.1 moved
 * them here so the middleware and the handler guards cannot answer the same
 * refusal with different Spanish. If someone edits a message, this fails and
 * forces them to notice that two layers depend on it.
 */
describe("ACCESS_DENIED — the exact literals the UI error banners already match on", () => {
  it("pins the unauthorized denial", () => {
    expect(ACCESS_DENIED.unauthorized).toEqual({
      status: 401,
      code: "unauthorized",
      message: "Sesión requerida.",
    });
  });

  it("pins the forbidden denial", () => {
    expect(ACCESS_DENIED.forbidden).toEqual({
      status: 403,
      code: "forbidden",
      message: "Se requiere rol de administrador.",
    });
  });
});

describe("resolveRouteAccess — T8 (8.8): a pending password change", () => {
  it("refuses every requirement with 403 password_change_required, admin included", () => {
    for (const requirement of ["session", "admin", "mapping", "anyRole"] as const) {
      for (const role of ["employee", "admin", "mapper"] as const) {
        expect(resolveRouteAccess({ admin: role === "admin", mcp: true, role }, requirement)).toEqual({
          ok: false,
          status: 403,
          code: "password_change_required",
          message: "Debe cambiar su contraseña antes de continuar.",
        });
      }
    }
  });

  it("an absent session is still 401 first", () => {
    expect(resolveRouteAccess(null, "session")).toMatchObject({ status: 401, code: "unauthorized" });
  });
});

describe("resolveRouteAccess — rol «mapper» (solo mapea ítems)", () => {
  it("falla cerrado: no pasa ninguna ruta de sesión ni de administración, con su propio mensaje", () => {
    for (const requirement of ["session", "admin"] as const) {
      expect(resolveRouteAccess(MAPPER, requirement)).toMatchObject({ ok: false, status: 403, code: "forbidden" });
    }
    expect(resolveRouteAccess(MAPPER, "session")).toEqual({
      ok: false,
      status: 403,
      code: "forbidden",
      message: "Su cuenta solo permite mapear productos.",
    });
  });

  it("pasa la ruta de mapeo, igual que administración; el empleado no", () => {
    expect(resolveRouteAccess(MAPPER, "mapping")).toEqual({ ok: true });
    expect(resolveRouteAccess(ADMIN, "mapping")).toEqual({ ok: true });
    expect(resolveRouteAccess(EMPLOYEE, "mapping")).toMatchObject({ ok: false, status: 403 });
  });

  it("anyRole: pasan los tres roles (las lecturas que el mapper comparte con recepción)", () => {
    for (const who of [ADMIN, EMPLOYEE, MAPPER]) expect(resolveRouteAccess(who, "anyRole")).toEqual({ ok: true });
  });

  it("sin sesión sigue siendo 401 en la ruta de mapeo", () => {
    expect(resolveRouteAccess(null, "mapping")).toMatchObject({ ok: false, status: 401 });
  });

  it("un token con un rol desconocido no pasa ninguna ruta (nunca se lee como empleado)", () => {
    const odd = { admin: false, mcp: false, role: "otro" } as unknown as typeof EMPLOYEE;
    for (const requirement of ["session", "admin", "mapping", "anyRole"] as const) {
      expect(resolveRouteAccess(odd, requirement)).toMatchObject({ ok: false, status: 403 });
    }
  });
});

describe("mapperMayReach — la lista cerrada de lo que alcanza el mapper", () => {
  it.each([
    ["GET", "/settings/mapping"], ["POST", "/settings/mapping"],
    ["GET", "/settings/password"], ["POST", "/settings/password"], ["GET", "/settings/profile"], ["GET", "/ayuda"],
    ["GET", "/api/catalog-mapping"], ["PUT", "/api/catalog-mapping"],
    ["GET", "/api/provet-catalog"], ["GET", "/api/catalogs"], ["GET", "/api/emission-mode"],
  ])("%s %s ⇒ sí", (method, path) => {
    expect(mapperMayReach(path, method)).toBe(true);
  });

  it.each([
    ["GET", "/"], ["GET", "/settings"], ["GET", "/settings/credentials"], ["GET", "/settings/users"], ["GET", "/settings/tools"],
    ["POST", "/api/invoices"], ["GET", "/api/consultations"], ["GET", "/api/queue-state"], ["POST", "/api/queue-dismissals"],
    ["POST", "/api/credit-notes"], ["GET", "/api/invoice-history"], ["GET", "/api/siigo-customer"], ["GET", "/api/health"],
    ["DELETE", "/api/catalog-mapping"], ["POST", "/api/catalog-mapping"], ["PUT", "/api/emission-mode"],
    ["POST", "/api/catalogs/sync"], ["GET", "/api/catalogs/sync"], ["GET", "/api/catalog-mapping/otra"], ["GET", "/settings/mapping-otra"],
    ["GET", "/api/settings/users"], ["GET", "/api/audit-events"],
  ])("%s %s ⇒ no", (method, path) => {
    expect(mapperMayReach(path, method)).toBe(false);
  });
});
