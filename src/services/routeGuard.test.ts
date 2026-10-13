import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";

const { poolQuery } = vi.hoisted(() => ({ poolQuery: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query: poolQuery }) }));

import { NextRequest } from "next/server";
import { requireSession, requireAdmin } from "./routeGuard";
import { clearStaffUserCache } from "@/services/staffUserStore";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";
import { STAFF_ID, STAFF_NEW_HASH, staffRowResult, staffSessionToken } from "@/test/staffSession";
import {
  TEST_JWT_SECRET,
  EMPLOYEE_SESSION,
  ADMIN_SESSION,
  anonymousRequest,
  sessionRequest,
  tamperedSessionRequest,
} from "@/test/sessionRequest";

/**
 * Handler-level session guard — defense in depth behind `proxy.ts`.
 *
 * The threat this closes: the boundary file is the ONLY authorization layer, so
 * a middleware bypass (CVE-2025-29927 was exactly one HTTP header) reaches
 * `POST /api/invoices` unauthenticated and stamps a DIAN document. These tests
 * therefore exercise the guard with no proxy in the picture at all.
 *
 * Every denial here must be JSON, never a redirect: these guards only ever run
 * inside `/api/` route handlers, which is the `isApiRoute` branch of
 * `proxy.ts`. A 307 to `/login` from an API route would be parsed as a
 * successful response body by `fetch` callers.
 */

beforeAll(() => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
});

describe("requireSession", () => {
  it("admits an employee — the receptionist role must reach ordinary endpoints", async () => {
    const guard = await requireSession(await sessionRequest("/api/products", EMPLOYEE_SESSION));
    expect(guard.ok).toBe(true);
    if (guard.ok) expect(guard.payload).toMatchObject({ email: EMPLOYEE_SESSION.email, admin: false });
  });

  it("admits an admin", async () => {
    const guard = await requireSession(await sessionRequest("/api/products", ADMIN_SESSION));
    expect(guard.ok).toBe(true);
    if (guard.ok) expect(guard.payload.admin).toBe(true);
  });

  it("refuses a request with no cookie with a 401 JSON body, not a redirect", async () => {
    const guard = await requireSession(anonymousRequest("/api/products"));
    expect(guard.ok).toBe(false);
    if (guard.ok) return;
    expect(guard.response.status).toBe(401);
    expect(guard.response.headers.get("location")).toBeNull();
    await expect(guard.response.json()).resolves.toEqual({
      error: { code: "unauthorized", message: "Sesión requerida." },
    });
  });

  it("refuses a tampered cookie exactly like an absent one — no oracle for the attacker", async () => {
    const guard = await requireSession(tamperedSessionRequest("/api/products"));
    expect(guard.ok).toBe(false);
    if (guard.ok) return;
    expect(guard.response.status).toBe(401);
    await expect(guard.response.json()).resolves.toEqual({
      error: { code: "unauthorized", message: "Sesión requerida." },
    });
  });
});

describe("requireAdmin", () => {
  it("admits an admin", async () => {
    const guard = await requireAdmin(await sessionRequest("/api/invoice-claims", ADMIN_SESSION, { method: "DELETE" }));
    expect(guard.ok).toBe(true);
  });

  it("refuses an employee with 403 forbidden — releasing a claim would allow a second DIAN stamp", async () => {
    const guard = await requireAdmin(await sessionRequest("/api/invoice-claims", EMPLOYEE_SESSION, { method: "DELETE" }));
    expect(guard.ok).toBe(false);
    if (guard.ok) return;
    expect(guard.response.status).toBe(403);
    await expect(guard.response.json()).resolves.toEqual({
      error: { code: "forbidden", message: "Se requiere rol de administrador." },
    });
  });

  it("refuses an anonymous caller with 401, not 403 — the session gate runs first", async () => {
    const guard = await requireAdmin(anonymousRequest("/api/invoice-claims", { method: "DELETE" }));
    expect(guard.ok).toBe(false);
    if (guard.ok) return;
    expect(guard.response.status).toBe(401);
  });
});

describe("routeGuard — the guard is independent of the request, not of the cookie", () => {
  /**
   * The method-aware exception for `/api/emission-mode` lives in
   * `proxy.ts` (ADMIN_ONLY_RULES) and stays there. The handler guard must
   * NOT re-derive policy from the path or verb, or the two layers drift. It
   * decides purely from the cookie plus the requirement the handler names.
   */
  it("does not infer the requirement from the path or the method", async () => {
    const put = await requireSession(
      await sessionRequest("/api/emission-mode", EMPLOYEE_SESSION, { method: "PUT" }),
    );
    expect(put.ok).toBe(true);
  });

  it("reads the cookie through NextRequest.cookies, surviving a multi-cookie header", async () => {
    const req = await sessionRequest("/api/products", ADMIN_SESSION);
    req.cookies.set("vet_role", "admin");
    const guard = await requireSession(req);
    expect(guard.ok).toBe(true);
  });

  it("rejects a session signed with a different secret", async () => {
    const req = await sessionRequest("/api/products", ADMIN_SESSION);
    process.env.JWT_SECRET = "a-completely-different-secret-value";
    const guard = await requireSession(req);
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    expect(guard.ok).toBe(false);
    if (!guard.ok) expect(guard.response.status).toBe(401);
  });
});

/**
 * A-3 at the handler layer. The point of D0 is that a proxy bypass
 * (CVE-2025-29927 was one HTTP header) must still hit a guard before
 * `POST /api/invoices` stamps a DIAN document. Credential revocation has to
 * hold on that path too, not only at the boundary — otherwise a rotated
 * password still buys a bypassed request a valid session.
 */
describe("A-3: credential revocation holds with no proxy in the picture", () => {
  it("refuses an employee session whose password was rotated after issue", async () => {
    const req = await sessionRequest("/api/products", EMPLOYEE_SESSION);
    expect((await requireSession(req)).ok).toBe(true);

    process.env.EMPLOYEE_PASSWORD_HASH = "rotated-by-the-owner-in-vercel";
    const guard = await requireSession(req);
    delete process.env.EMPLOYEE_PASSWORD_HASH;

    expect(guard.ok).toBe(false);
    if (!guard.ok) expect(guard.response.status).toBe(401);
  });

  it("refuses an admin session whose password was rotated after issue", async () => {
    const req = await sessionRequest("/api/invoice-claims", ADMIN_SESSION);
    process.env.ADMIN_PASSWORD_HASH = "rotated-by-the-owner-in-vercel";
    const guard = await requireAdmin(req);
    delete process.env.ADMIN_PASSWORD_HASH;
    expect(guard.ok).toBe(false);
  });

  it("fails closed when the credential is missing from the environment entirely", async () => {
    const req = await sessionRequest("/api/products", EMPLOYEE_SESSION);
    delete process.env.EMPLOYEE_PASSWORD_HASH;
    const guard = await requireSession(req);
    expect(guard.ok).toBe(false);
    if (!guard.ok) expect(guard.response.status).toBe(401);
  });
});

/**
 * T8 (8.6, §13.2-C) — person sessions: the guard is where the `staff_users`
 * row is checked (the proxy does no I/O). Acceptance: deactivated ⇒ 401, role
 * changed ⇒ no admin, database down ⇒ 503 `session_store_unavailable`.
 */
describe("T8: person sessions are checked against staff_users", () => {
  beforeEach(() => {
    poolQuery.mockReset();
    clearStaffUserCache();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.LEGACY_SHARED_LOGIN;
  });

  async function personRequest(path: string, row: Record<string, unknown> = {}): Promise<NextRequest> {
    const headers = new Headers({ cookie: `${SESSION_COOKIE_NAME}=${await staffSessionToken(row)}` });
    return new NextRequest(new URL(`https://app.local${path}`), { headers });
  }

  it("admits an active person and hands the route their id as sub", async () => {
    poolQuery.mockResolvedValue(staffRowResult());
    const guard = await requireSession(await personRequest("/api/products"));
    expect(guard.ok).toBe(true);
    if (guard.ok) expect(guard.payload).toMatchObject({ sub: STAFF_ID, role: "employee", admin: false });
  });

  it("admits an admin person on an admin route", async () => {
    poolQuery.mockResolvedValue(staffRowResult({ role: "admin" }));
    expect((await requireAdmin(await personRequest("/api/invoice-claims", { role: "admin" }))).ok).toBe(true);
  });

  it("refuses a deactivated person with 401", async () => {
    poolQuery.mockResolvedValue(staffRowResult({ active: false }));
    const guard = await requireSession(await personRequest("/api/products"));
    expect(guard.ok).toBe(false);
    if (!guard.ok) expect(guard.response.status).toBe(401);
  });

  it("a demoted admin's old token does NOT reach an admin route", async () => {
    poolQuery.mockResolvedValue(staffRowResult({ role: "employee" }));
    const guard = await requireAdmin(await personRequest("/api/invoice-claims", { role: "admin" }));
    expect(guard.ok).toBe(false);
    if (!guard.ok) expect(guard.response.status).toBe(401);
  });

  it("answers 503 session_store_unavailable when staff_users cannot be read — never 401, never a pass", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    poolQuery.mockRejectedValue(new Error("connect ECONNREFUSED"));
    const guard = await requireSession(await personRequest("/api/invoices"));
    expect(guard.ok).toBe(false);
    if (guard.ok) return;
    expect(guard.response.status).toBe(503);
    await expect(guard.response.json()).resolves.toEqual({
      error: {
        code: "session_store_unavailable",
        message: "No se pudo verificar la sesión. Intente de nuevo en un momento.",
      },
    });
  });

  it("8.8: a person who must change the password gets 403 password_change_required, even with no proxy", async () => {
    for (const role of ["employee", "admin"]) {
      clearStaffUserCache();
      poolQuery.mockResolvedValue(staffRowResult({ role, must_change_password: true }));
      for (const guardFn of [requireSession, requireAdmin]) {
        const guard = await guardFn(await personRequest("/api/invoices", { role, must_change_password: true }));
        expect(guard.ok).toBe(false);
        if (guard.ok) return;
        expect(guard.response.status).toBe(403);
        await expect(guard.response.json()).resolves.toMatchObject({ error: { code: "password_change_required" } });
      }
    }
  });

  it("8.8: once changed, the old mcp token is 401 (its row no longer matches), the new one passes", async () => {
    poolQuery.mockResolvedValue(staffRowResult({ password_hash: STAFF_NEW_HASH }));
    const old = await requireSession(await personRequest("/api/products", { must_change_password: true }));
    expect(old.ok).toBe(false);
    if (!old.ok) expect(old.response.status).toBe(401);
    expect((await requireSession(await personRequest("/api/products", { password_hash: STAFF_NEW_HASH }))).ok).toBe(true);
  });

  it("a shared (legacy) session keeps working while staff_users is down", async () => {
    poolQuery.mockRejectedValue(new Error("connect ECONNREFUSED"));
    expect((await requireSession(await sessionRequest("/api/products", EMPLOYEE_SESSION))).ok).toBe(true);
    expect(poolQuery).not.toHaveBeenCalled();
  });

  it("a shared (legacy) session is refused with LEGACY_SHARED_LOGIN=off", async () => {
    const req = await sessionRequest("/api/products", ADMIN_SESSION);
    process.env.LEGACY_SHARED_LOGIN = "off";
    const guard = await requireSession(req);
    expect(guard.ok).toBe(false);
    if (!guard.ok) expect(guard.response.status).toBe(401);
  });
});
