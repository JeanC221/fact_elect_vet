import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

/**
 * U2 — `PATCH /api/settings/users/[id]` (reset, deactivate, reactivate,
 * revoke). Service mocked (guards pinned by `staffAdmin.test.ts` and the
 * `.pg`); this pins the HTTP contract and that this instance's session cache
 * forgets the person after every change.
 */
const svc = vi.hoisted(() => ({ reset: vi.fn(), setActive: vi.fn(), revoke: vi.fn(), del: vi.fn() }));
vi.mock("@/services/staffAdmin", () => ({
  resetStaffPassword: svc.reset, setStaffActive: svc.setActive, revokeStaffSessions: svc.revoke,
}));
vi.mock("@/services/staffAdminDelete", () => ({ deleteStaffUser: svc.del }));
const prof = vi.hoisted(() => ({ unlock: vi.fn(), rename: vi.fn() }));
vi.mock("@/services/staffAdminProfile", () => ({ unlockStaffLogin: prof.unlock, renameStaffUser: prof.rename }));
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
const CHOSEN = "mi clave elegida 2026";
const ADMIN_ACTOR = { kind: "admin", userId: FIXTURE_STAFF_IDS.admin };
let adminCookie: string;
let employeeCookie: string;
beforeAll(() => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
});
beforeEach(async () => {
  adminCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
  for (const f of [...Object.values(svc), ...Object.values(prof)]) f.mockReset();
  prof.unlock.mockResolvedValue({ ok: true, id: ID, cleared: true });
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
const serviceCalls = () =>
  svc.reset.mock.calls.length + svc.setActive.mock.calls.length + svc.revoke.mock.calls.length + svc.del.mock.calls.length + prof.rename.mock.calls.length + prof.unlock.mock.calls.length;

describe("PATCH /api/settings/users/[id] — access", () => {
  it.each(["reset", "deactivate", "reactivate", "revoke", "unlock", "rename", "setPassword", "delete"])("%s: no session ⇒ 401, employee ⇒ 403, nothing called", async (action) => {
    const body = action === "rename" ? { action, displayName: "Ana" } : action === "setPassword" ? { action, password: CHOSEN } : { action };
    const anon = anonymousRequest(`/api/settings/users/${ID}`, { method: "PATCH", body });
    expect((await PATCH(anon, ctx(ID))).status).toBe(401);
    expect((await patch(employeeCookie, body)).status).toBe(403);
    expect(serviceCalls()).toBe(0);
  });

  it.each([
    ["a non-uuid id", { action: "reset" }, "nope"],
    ["an unknown action", { action: "purge" }, ID],
    ["an extra key", { action: "reset", role: "admin" }, ID],
    ["invalid JSON", "{", ID],
    ["setPassword without a password", { action: "setPassword" }, ID],
    ["setPassword with 9 characters", { action: "setPassword", password: "corta1234" }, ID],
    ["rename without a name", { action: "rename" }, ID],
    ["rename with an empty name", { action: "rename", displayName: "  " }, ID],
    ["rename with a 81-char name", { action: "rename", displayName: "a".repeat(81) }, ID],
    ["rename with an invisible char", { action: "rename", displayName: "Ana‮" }, ID],
    ["unlock with a name", { action: "unlock", displayName: "Ana" }, ID],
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
    expect(await res.json()).toEqual({ id: ID, active: true, temporaryPassword: PASSWORD, lockoutCleared: true });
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

describe("PATCH /api/settings/users/[id] — UP2: unlock, rename, reset clears the lockout", () => {
  it("unlock: 200 with the admin as actor; idempotent (cleared false) is still 200", async () => {
    const res = await patch(adminCookie, { action: "unlock" });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ id: ID, cleared: true });
    expect(prof.unlock.mock.calls[0].slice(1)).toEqual([ADMIN_ACTOR, { id: ID }]);
    prof.unlock.mockResolvedValue({ ok: true, id: ID, cleared: false });
    expect(await (await patch(adminCookie, { action: "unlock" })).json()).toEqual({ id: ID, cleared: false });
  });

  it("unlock / rename on an unknown id ⇒ 404 in Spanish", async () => {
    prof.unlock.mockResolvedValue({ ok: false, reason: "not_found" });
    prof.rename.mockResolvedValue({ ok: false, reason: "not_found" });
    for (const body of [{ action: "unlock" }, { action: "rename", displayName: "Ana" }]) {
      const res = await patch(adminCookie, body);
      expect(res.status).toBe(404);
      expect((await res.json()).error.message).toMatch(/no existe/);
    }
  });

  it("rename: passes the validated name, 200, cache forgotten only when it changed; the name is not logged", async () => {
    prof.rename.mockResolvedValueOnce({ ok: true, id: ID, changed: true }).mockResolvedValueOnce({ ok: true, id: ID, changed: false });
    const res = await patch(adminCookie, { action: "rename", displayName: "  Ana Pérez " });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: ID, changed: true, displayName: "Ana Pérez" });
    expect(prof.rename.mock.calls[0].slice(1)).toEqual([ADMIN_ACTOR, { id: ID }, "Ana Pérez"]);
    expect(cache.invalidated).toEqual([ID]);
    expect(await (await patch(adminCookie, { action: "rename", displayName: "Ana Pérez" })).json()).toEqual({ id: ID, changed: false, displayName: "Ana Pérez" });
  });

  it("rename: the service refusing the name (invalid_name) ⇒ 400, never a 500", async () => {
    prof.rename.mockResolvedValue({ ok: false, reason: "invalid_name" });
    const res = await patch(adminCookie, { action: "rename", displayName: "Ana" });
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toMatch(/nombre/i);
  });

  it("reset also clears the email lockout (the actor is the admin)", async () => {
    svc.reset.mockResolvedValue({ ok: true, id: ID, active: true, password: PASSWORD });
    await patch(adminCookie, { action: "reset" });
    expect(prof.unlock.mock.calls[0].slice(1)).toEqual([ADMIN_ACTOR, { id: ID }]);
  });

  it.each([
    ["throws", () => prof.unlock.mockRejectedValue(Object.assign(new Error(`boom ${PASSWORD}`), { code: "55P03" }))],
    ["answers not_found", () => prof.unlock.mockResolvedValue({ ok: false, reason: "not_found" })],
  ])("reset: clearing the lockout %s ⇒ still 200 with the password, lockoutCleared false, code logged", async (_l, arrange) => {
    svc.reset.mockResolvedValue({ ok: true, id: ID, active: true, password: PASSWORD });
    arrange();
    const res = await patch(adminCookie, { action: "reset" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: ID, active: true, temporaryPassword: PASSWORD, lockoutCleared: false });
    expect(cache.invalidated).toEqual([ID]);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(PASSWORD);
  });

  it("a failing reset never tries to clear the lockout", async () => {
    svc.reset.mockResolvedValue({ ok: false, reason: "not_found" });
    await patch(adminCookie, { action: "reset" });
    expect(prof.unlock).not.toHaveBeenCalled();
  });

  it("rename / unlock database failure ⇒ 503 in Spanish, no name in the log", async () => {
    prof.rename.mockRejectedValue(new Error("x Ana Secreta"));
    const res = await patch(adminCookie, { action: "rename", displayName: "Ana Secreta" });
    expect(res.status).toBe(503);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("Ana Secreta");
  });
});

describe("PATCH /api/settings/users/[id] — setPassword", () => {
  it("passes the chosen password to the service, never echoes it, forgets the cache", async () => {
    svc.reset.mockResolvedValue({ ok: true, id: ID, active: true, password: CHOSEN });
    const res = await patch(adminCookie, { action: "setPassword", password: `  ${CHOSEN} ` });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(text).not.toContain(CHOSEN);
    expect(JSON.parse(text)).toEqual({ id: ID, active: true, lockoutCleared: true });
    const [, actor, target, deps, opts] = svc.reset.mock.calls[0];
    expect(actor).toEqual(ADMIN_ACTOR);
    expect(target).toEqual({ id: ID });
    expect(deps.newPassword()).toBe(CHOSEN);
    expect(opts).toEqual({ mustChange: false });
    expect(cache.invalidated).toEqual([ID]);
  });
  it("unknown id ⇒ 404; a database failure ⇒ 503 and the log never carries the password", async () => {
    svc.reset.mockResolvedValueOnce({ ok: false, reason: "not_found" });
    expect((await patch(adminCookie, { action: "setPassword", password: CHOSEN })).status).toBe(404);
    svc.reset.mockRejectedValueOnce(new Error(`x ${CHOSEN}`));
    const res = await patch(adminCookie, { action: "setPassword", password: CHOSEN });
    expect(res.status).toBe(503);
    expect(JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls)).not.toContain(CHOSEN);
  });
});

describe("PATCH /api/settings/users/[id] — eliminar una cuenta", () => {
  it("done ⇒ 200 y esta instancia olvida a la persona; el servicio recibe al administrador y el id", async () => {
    svc.del.mockResolvedValue("done");
    const res = await patch(adminCookie, { action: "delete" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: ID, deleted: true });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(svc.del.mock.calls[0].slice(1)).toEqual([ADMIN_ACTOR, { id: ID }]);
    expect(cache.invalidated).toEqual([ID]);
  });

  it.each([
    ["not_found", 404, /no existe/],
    ["self", 409, /propia cuenta/],
    ["admin", 409, /administración no se eliminan/],
    ["has_history", 409, /Desactívela/],
  ])("%s ⇒ %i en español, con su motivo", async (verdict, status, message) => {
    svc.del.mockResolvedValue(verdict);
    const res = await patch(adminCookie, { action: "delete" });
    expect(res.status).toBe(status);
    const json = await res.json();
    expect(json.error.code).toBe(verdict);
    expect(json.error.message).toMatch(message);
  });

  it("la base falla ⇒ 503 en español y la caché olvida a la persona (el COMMIT pudo entrar)", async () => {
    svc.del.mockRejectedValue(new Error("boom"));
    const res = await patch(adminCookie, { action: "delete" });
    expect(res.status).toBe(503);
    expect(cache.invalidated).toEqual([ID]);
  });
});
