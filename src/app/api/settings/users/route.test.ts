import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

/**
 * U2 — `GET/POST /api/settings/users`. The service is mocked (its SQL and
 * guards are pinned by `staffAdmin.test.ts` / `staffAdmin.pg.test.ts`); this
 * pins the HTTP contract: admin only, strict input, the temporary password
 * once and `no-store`, never a hash, the session's admin as the actor.
 */
const svc = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), lockouts: vi.fn() }));
vi.mock("@/services/staffAdmin", () => ({ listStaffUsers: svc.list, createStaffUser: svc.create }));
vi.mock("@/services/staffAdminProfile", () => ({ readEmailLockouts: svc.lockouts }));
vi.mock("@/services/db", () => ({ getPool: () => ({ connect: vi.fn() }) }));
const logs = vi.hoisted(() => ({ lines: [] as unknown[][] }));

const { GET, POST } = await import("./route");
const { ADMIN_SESSION, EMPLOYEE_SESSION, FIXTURE_STAFF_IDS, TEST_JWT_SECRET, anonymousRequest, issueSessionCookie, requestWithCookie } =
  await import("@/test/sessionRequest");

const URL = "http://localhost/api/settings/users";
const PASSWORD = "Abcd-Efgh-Jkmn-Pqrs-Tuvw";
const NEW_ID = "1b0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
let adminCookie: string;
let employeeCookie: string;
beforeAll(() => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
});
beforeEach(async () => {
  adminCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
  svc.list.mockReset();
  svc.create.mockReset();
  svc.lockouts.mockReset();
  svc.lockouts.mockResolvedValue(new Map());
  logs.lines = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void logs.lines.push(args));
});

const post = (cookie: string, body: unknown) =>
  requestWithCookie(URL, cookie, { method: "POST", headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
const VALID = { email: " Nueva@Clinica.co", displayName: "Nueva Persona", role: "employee", password: PASSWORD };

describe("GET /api/settings/users", () => {
  it("no session ⇒ 401; employee ⇒ 403; the service is never reached", async () => {
    expect((await GET(anonymousRequest("/api/settings/users"))).status).toBe(401);
    expect((await GET(requestWithCookie(URL, employeeCookie))).status).toBe(403);
    expect(svc.list).not.toHaveBeenCalled();
  });

  it("admin ⇒ the parsed listing, no-store, never a hash", async () => {
    svc.list.mockResolvedValue([
      { id: NEW_ID, email: "a@b.co", displayName: "A", role: "admin", active: true, mustChangePassword: false, lastLoginAt: new Date("2026-11-19T12:00:00Z") },
    ]);
    const res = await GET(requestWithCookie(URL, adminCookie));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(text).not.toMatch(/hash|scrypt|password_/i);
    expect(JSON.parse(text).users[0]).toMatchObject({ id: NEW_ID, lastLoginAt: "2026-11-19T12:00:00.000Z", lockedUntil: null });
  });

  it("UP2: lockedUntil is the ISO time only for the locked email; the lockout is read for every email", async () => {
    const row = (id: string, email: string) => ({ id, email, displayName: "X", role: "employee", active: true, mustChangePassword: false, lastLoginAt: null });
    svc.list.mockResolvedValue([row(NEW_ID, "a@b.co"), row("2b0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d", "c@d.co")]);
    svc.lockouts.mockResolvedValue(new Map([["a@b.co", Date.parse("2026-11-19T14:32:00Z")], ["c@d.co", null]]));
    const res = await GET(requestWithCookie(URL, adminCookie));
    const users = (await res.json()).users;
    expect(users.map((u: { lockedUntil: string | null }) => u.lockedUntil)).toEqual(["2026-11-19T14:32:00.000Z", null]);
    expect(svc.lockouts.mock.calls[0][1]).toEqual(["a@b.co", "c@d.co"]);
  });

  it("UP2: failing to read the lockouts ⇒ 503, not a listing that hides them", async () => {
    svc.list.mockResolvedValue([{ id: NEW_ID, email: "a@b.co", displayName: "A", role: "admin", active: true, mustChangePassword: false, lastLoginAt: null }]);
    svc.lockouts.mockRejectedValue(new Error("boom"));
    expect((await GET(requestWithCookie(URL, adminCookie))).status).toBe(503);
  });

  it("a database failure ⇒ 503 in Spanish, no-store", async () => {
    svc.list.mockRejectedValue(new Error("boom"));
    const res = await GET(requestWithCookie(URL, adminCookie));
    expect(res.status).toBe(503);
    expect((await res.json()).error.message).toMatch(/No se pudo leer/);
  });
});

describe("POST /api/settings/users", () => {
  it("no session ⇒ 401; employee ⇒ 403; nothing created", async () => {
    expect((await POST(anonymousRequest("/api/settings/users", { method: "POST", body: VALID }))).status).toBe(401);
    expect((await POST(post(employeeCookie, VALID))).status).toBe(403);
    expect(svc.create).not.toHaveBeenCalled();
  });

  it("creates with the session's admin as the actor; the typed password is definitive and never echoed", async () => {
    svc.create.mockResolvedValue({ ok: true, id: NEW_ID, password: PASSWORD });
    const res = await POST(post(adminCookie, VALID));
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ user: { id: NEW_ID, email: "nueva@clinica.co", displayName: "Nueva Persona", role: "employee" } });
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain("temporaryPassword");
    const [, actor, input, deps, opts] = svc.create.mock.calls[0];
    expect(actor).toEqual({ kind: "admin", userId: FIXTURE_STAFF_IDS.admin });
    expect(input).toEqual({ email: "nueva@clinica.co", displayName: "Nueva Persona", role: "employee" });
    expect(typeof deps.hash).toBe("function");
    expect(deps.newPassword()).toBe(PASSWORD);
    expect(opts).toEqual({ mustChange: false });
  });

  it.each([
    ["invalid JSON", "{"],
    ["bad email", { ...VALID, email: "x" }],
    ["extra key", { ...VALID, active: false }],
    ["missing password", { email: "nueva@clinica.co", displayName: "Nueva Persona", role: "employee" }],
    ["short password", { ...VALID, password: "corta1234" }],
  ])("%s ⇒ 400 in Spanish, nothing created", async (_l, body) => {
    const res = await POST(post(adminCookie, body));
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toMatch(/correo|nombre|rol|contraseña/i);
    expect(svc.create).not.toHaveBeenCalled();
  });

  it("duplicate email ⇒ 409 in Spanish", async () => {
    svc.create.mockResolvedValue({ ok: false, reason: "duplicate_email" });
    const res = await POST(post(adminCookie, VALID));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatchObject({ code: "duplicate_email", message: expect.stringMatching(/Ya existe/) });
  });

  it("a database failure ⇒ 503; the log never carries the password or the email", async () => {
    svc.create.mockRejectedValue(Object.assign(new Error(`fallo ${PASSWORD}`), { code: "08006" }));
    const res = await POST(post(adminCookie, VALID));
    expect(res.status).toBe(503);
    const logged = JSON.stringify(logs.lines);
    expect(logged).not.toContain(PASSWORD);
    expect(logged).not.toContain("nueva@clinica.co");
  });
});
