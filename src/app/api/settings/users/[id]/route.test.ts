import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

/**
 * U2 — `PATCH /api/settings/users/[id]` (reset, deactivate, reactivate,
 * revoke). Service mocked (guards pinned by `staffAdmin.test.ts` and the
 * `.pg`); this pins the HTTP contract and that this instance's session cache
 * forgets the person after every change.
 */
const svc = vi.hoisted(() => ({ reset: vi.fn(), setActive: vi.fn(), revoke: vi.fn() }));
vi.mock("@/services/staffAdmin", () => ({
  resetStaffPassword: svc.reset, setStaffActive: svc.setActive, revokeStaffSessions: svc.revoke,
}));
vi.mock("@/services/db", () => ({ getPool: () => ({ connect: vi.fn() }) }));
const cache = vi.hoisted(() => ({ invalidated: [] as string[] }));
vi.mock("@/services/staffUserStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/staffUserStore")>();
  const { fixtureStaffUser } = await import("@/test/sessionRequest");
  return {
    ...actual,
    findStaffUserById: async (id: string) => fixtureStaffUser(id) ?? actual.findStaffUserById(id),
    invalidateStaffUser: (id: string) => void cache.invalidated.push(id),
  };
});

const { PATCH } = await import("./route");
const { ADMIN_SESSION, EMPLOYEE_SESSION, FIXTURE_STAFF_IDS, TEST_JWT_SECRET, anonymousRequest, issueSessionCookie, requestWithCookie } =
  await import("@/test/sessionRequest");

const ID = "1b0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
const PASSWORD = "Abcd-Efgh-Jkmn-Pqrs-Tuvw";
const ADMIN_ACTOR = { kind: "admin", userId: FIXTURE_STAFF_IDS.admin };
let adminCookie: string;
let employeeCookie: string;
beforeAll(() => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
});
beforeEach(async () => {
  adminCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
  for (const f of Object.values(svc)) f.mockReset();
  cache.invalidated = [];
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

const url = (id: string) => `http://localhost/api/settings/users/${id}`;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const patch = (cookie: string, body: unknown, id = ID) =>
  PATCH(
    requestWithCookie(url(id), cookie, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }),
    ctx(id),
  );
const serviceCalls = () => svc.reset.mock.calls.length + svc.setActive.mock.calls.length + svc.revoke.mock.calls.length;

describe("PATCH /api/settings/users/[id] — access", () => {
  it.each(["reset", "deactivate", "reactivate", "revoke"])("%s: no session ⇒ 401, employee ⇒ 403, nothing called", async (action) => {
    const anon = anonymousRequest(`/api/settings/users/${ID}`, { method: "PATCH", body: { action } });
    expect((await PATCH(anon, ctx(ID))).status).toBe(401);
    expect((await patch(employeeCookie, { action })).status).toBe(403);
    expect(serviceCalls()).toBe(0);
  });

  it.each([
    ["a non-uuid id", { action: "reset" }, "nope"],
    ["an unknown action", { action: "delete" }, ID],
    ["an extra key", { action: "reset", role: "admin" }, ID],
    ["invalid JSON", "{", ID],
  ])("%s ⇒ 400 in Spanish, nothing called", async (_l, body, id) => {
    const res = await patch(adminCookie, body, id);
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toMatch(/inválid/);
    expect(serviceCalls()).toBe(0);
  });
});

describe("PATCH /api/settings/users/[id] — actions", () => {
  it("reset: the password comes once, no-store; the actor is the session's admin; cache forgotten", async () => {
    svc.reset.mockResolvedValue({ ok: true, id: ID, active: true, password: PASSWORD });
    const res = await patch(adminCookie, { action: "reset" }, ID.toUpperCase());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ id: ID, active: true, temporaryPassword: PASSWORD });
    const [, actor, target] = svc.reset.mock.calls[0];
    expect(actor).toEqual(ADMIN_ACTOR);
    expect(target).toEqual({ id: ID });
    expect(cache.invalidated).toEqual([ID]);
  });

  it.each([
    ["deactivate", false, { id: ID, active: false }],
    ["reactivate", true, { id: ID, active: true }],
  ] as const)("%s: done ⇒ 200, cache forgotten", async (action, active, body) => {
    svc.setActive.mockResolvedValue("done");
    const res = await patch(adminCookie, { action });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(body);
    expect(svc.setActive.mock.calls[0].slice(1)).toEqual([ADMIN_ACTOR, { id: ID }, active]);
    expect(cache.invalidated).toEqual([ID]);
  });

  it.each([
    ["deactivate", "self", 409, /su propia cuenta/],
    ["deactivate", "last_admin", 409, /único administrador/],
    ["deactivate", "already", 409, /ya está desactivada/],
    ["reactivate", "already", 409, /ya está activa/],
    ["deactivate", "not_found", 404, /no existe/],
  ] as const)("%s ⇒ %s: %i in Spanish, cache untouched", async (action, verdict, status, message) => {
    svc.setActive.mockResolvedValue(verdict);
    const res = await patch(adminCookie, { action });
    expect(res.status).toBe(status);
    const body = await res.json();
    expect(body.error.code).toBe(verdict);
    expect(body.error.message).toMatch(message);
    expect(cache.invalidated).toEqual([]);
  });

  it("revoke: done ⇒ 200; not found ⇒ 404", async () => {
    svc.revoke.mockResolvedValueOnce({ ok: true, id: ID }).mockResolvedValueOnce({ ok: false, reason: "not_found" });
    expect((await patch(adminCookie, { action: "revoke" })).status).toBe(200);
    expect(cache.invalidated).toEqual([ID]);
    expect((await patch(adminCookie, { action: "revoke" })).status).toBe(404);
  });

  it("reset of an unknown id ⇒ 404, no password in the body", async () => {
    svc.reset.mockResolvedValue({ ok: false, reason: "not_found" });
    const res = await patch(adminCookie, { action: "reset" });
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("temporaryPassword");
  });

  it("a database failure ⇒ 503 in Spanish, the log without the password", async () => {
    svc.reset.mockRejectedValue(new Error(`x ${PASSWORD}`));
    const res = await patch(adminCookie, { action: "reset" });
    expect(res.status).toBe(503);
    expect((await res.json()).error.message).toMatch(/Recargue/);
    // The COMMIT may have landed: the cache forgets the person anyway.
    expect(cache.invalidated).toEqual([ID]);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(PASSWORD);
  });
});
