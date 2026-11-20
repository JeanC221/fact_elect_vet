import { beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.fn();
vi.mock("@/services/apiClient", () => ({ apiRequest: (...a: unknown[]) => apiRequest(...a) }));

import { createStaffUserRequest, listStaffUsersRequest, renameStaffUserRequest, setStaffPasswordRequest, staffUserActionRequest } from "@/services/staffAdminClient";

const ID = "22222222-2222-4222-8222-222222222222";
const reply = (status: number, data: unknown) => ({ ok: status >= 200 && status < 300, status, data });

beforeEach(() => {
  apiRequest.mockReset();
});

describe("listStaffUsersRequest", () => {
  it("pide la lista sin caché y devuelve las filas", async () => {
    apiRequest.mockResolvedValue(reply(200, { users: [{ id: ID, email: "a@b.co", displayName: "Ana", role: "employee", active: true, mustChangePassword: false, lastLoginAt: null, lockedUntil: null }] }));
    const r = await listStaffUsersRequest();
    expect(apiRequest).toHaveBeenCalledWith("/api/settings/users", { cache: "no-store" });
    expect(r.ok && r.data).toHaveLength(1);
  });
  it("200 con cuerpo inesperado ⇒ error en voz alta, no lista vacía", async () => {
    apiRequest.mockResolvedValue(reply(200, { users: "x" }));
    const r = await listStaffUsersRequest();
    expect(r).toMatchObject({ ok: false, failure: { kind: "error" } });
  });
  it("401 ⇒ sesión vencida; 403 ⇒ solo administración", async () => {
    apiRequest.mockResolvedValueOnce(reply(401, null));
    expect(await listStaffUsersRequest()).toEqual({ ok: false, failure: { kind: "session" } });
    apiRequest.mockResolvedValueOnce(reply(403, null));
    expect(await listStaffUsersRequest()).toEqual({ ok: false, failure: { kind: "forbidden" } });
  });
  it("503 usa el mensaje en español del servidor", async () => {
    apiRequest.mockResolvedValue(reply(503, { error: { code: "storage_unavailable", message: "No se pudo leer la lista de usuarios. Reintente." } }));
    expect(await listStaffUsersRequest()).toEqual({ ok: false, failure: { kind: "error", status: 503, message: "No se pudo leer la lista de usuarios. Reintente." } });
  });
  it("error de red ⇒ mensaje en español", async () => {
    apiRequest.mockRejectedValue(new TypeError("Failed to fetch"));
    const r = await listStaffUsersRequest();
    expect(r.ok).toBe(false);
    expect(!r.ok && r.failure.kind === "error" && r.failure.message).toMatch(/conexión/i);
  });
});

describe("createStaffUserRequest", () => {
  const body = { email: "sandra@clinica.co", displayName: "Sandra López", role: "employee" as const };
  it("POST con el cuerpo y devuelve la contraseña temporal", async () => {
    apiRequest.mockResolvedValue(reply(201, { user: { id: ID, ...body }, temporaryPassword: "Hq7K-mP2x" }));
    const r = await createStaffUserRequest(body);
    expect(apiRequest).toHaveBeenCalledWith("/api/settings/users", { method: "POST", body });
    expect(r).toEqual({ ok: true, data: { id: ID, temporaryPassword: "Hq7K-mP2x" } });
  });
  it("201 sin contraseña ⇒ error (nunca una cuenta «creada» que nadie puede usar)", async () => {
    apiRequest.mockResolvedValue(reply(201, { user: { id: ID } }));
    expect(await createStaffUserRequest(body)).toMatchObject({ ok: false, failure: { kind: "error" } });
  });
  it("409 de correo repetido trae el mensaje del servidor", async () => {
    apiRequest.mockResolvedValue(reply(409, { error: { code: "duplicate_email", message: "Ya existe una cuenta con ese correo. Si está desactivada, reactívela." } }));
    expect(await createStaffUserRequest(body)).toMatchObject({ ok: false, failure: { status: 409, message: expect.stringContaining("Ya existe") } });
  });
});

describe("staffUserActionRequest", () => {
  it("PATCH /[id] con la acción", async () => {
    apiRequest.mockResolvedValue(reply(200, { id: ID, active: false }));
    const r = await staffUserActionRequest(ID, "deactivate");
    expect(apiRequest).toHaveBeenCalledWith(`/api/settings/users/${ID}`, { method: "PATCH", body: { action: "deactivate" } });
    expect(r).toEqual({ ok: true, data: { temporaryPassword: null } });
  });
  it("reset devuelve la contraseña; sin ella ⇒ error", async () => {
    apiRequest.mockResolvedValueOnce(reply(200, { id: ID, active: true, temporaryPassword: "Zt8B-Wn4R" }));
    expect(await staffUserActionRequest(ID, "reset")).toEqual({ ok: true, data: { temporaryPassword: "Zt8B-Wn4R" } });
    apiRequest.mockResolvedValueOnce(reply(200, { id: ID, active: true }));
    expect(await staffUserActionRequest(ID, "reset")).toMatchObject({ ok: false });
  });
  it("409 de la guarda del último administrador llega en español y sin código", async () => {
    apiRequest.mockResolvedValue(reply(409, { error: { code: "last_admin", message: "No se puede desactivar al único administrador activo: la clínica quedaría sin quien gestione las cuentas. Cree o reactive otro administrador primero." } }));
    const r = await staffUserActionRequest(ID, "deactivate");
    expect(!r.ok && r.failure.kind === "error" && r.failure.message).toContain("único administrador");
  });
  it("un cuerpo de error ilegible no deja el mensaje vacío ni muestra el estado crudo", async () => {
    apiRequest.mockResolvedValue(reply(500, null));
    const r = await staffUserActionRequest(ID, "revoke");
    const msg = !r.ok && r.failure.kind === "error" ? r.failure.message : "";
    expect(msg.length).toBeGreaterThan(10);
    expect(msg).not.toMatch(/\b500\b/);
  });
});

describe("unlock y rename (UP4)", () => {
  it("unlock manda PATCH {action:'unlock'} y no trae contraseña", async () => {
    apiRequest.mockResolvedValue(reply(200, { id: ID, cleared: true }));
    expect(await staffUserActionRequest(ID, "unlock")).toEqual({ ok: true, data: { temporaryPassword: null } });
    expect(apiRequest).toHaveBeenCalledWith(`/api/settings/users/${ID}`, { method: "PATCH", body: { action: "unlock" } });
  });
  it("rename manda displayName y devuelve el nombre guardado", async () => {
    apiRequest.mockResolvedValue(reply(200, { id: ID, changed: true, displayName: "Ana María Pérez" }));
    expect(await renameStaffUserRequest(ID, "Ana María Pérez")).toEqual({ ok: true, data: { displayName: "Ana María Pérez" } });
    expect(apiRequest).toHaveBeenCalledWith(`/api/settings/users/${ID}`, { method: "PATCH", body: { action: "rename", displayName: "Ana María Pérez" } });
  });
  it("rename 400 trae el mensaje del servidor; 200 sin nombre ⇒ error", async () => {
    apiRequest.mockResolvedValueOnce(reply(400, { error: { code: "invalid_payload", message: "Nombre inválido." } }));
    expect(await renameStaffUserRequest(ID, "")).toMatchObject({ ok: false, failure: { status: 400, message: "Nombre inválido." } });
    apiRequest.mockResolvedValueOnce(reply(200, { id: ID }));
    expect(await renameStaffUserRequest(ID, "Ana")).toMatchObject({ ok: false, failure: { kind: "error" } });
  });
});

describe("setStaffPasswordRequest", () => {
  it("envía la acción con la clave elegida y no devuelve nada de ella", async () => {
    apiRequest.mockResolvedValue(reply(200, { id: ID, active: true, lockoutCleared: true }));
    expect(await setStaffPasswordRequest(ID, "mi clave elegida")).toEqual({ ok: true, data: null });
    expect(apiRequest).toHaveBeenCalledWith(`/api/settings/users/${ID}`, { method: "PATCH", body: { action: "setPassword", password: "mi clave elegida" } });
  });
  it("401 ⇒ sesión, 403 ⇒ prohibido, 400 ⇒ el mensaje del servidor, red caída ⇒ error de conexión", async () => {
    apiRequest.mockResolvedValueOnce(reply(401, null)).mockResolvedValueOnce(reply(403, null)).mockResolvedValueOnce(reply(400, { error: { message: "Clave inválida" } }));
    expect(await setStaffPasswordRequest(ID, "x")).toEqual({ ok: false, failure: { kind: "session" } });
    expect(await setStaffPasswordRequest(ID, "x")).toEqual({ ok: false, failure: { kind: "forbidden" } });
    expect(await setStaffPasswordRequest(ID, "x")).toEqual({ ok: false, failure: { kind: "error", status: 400, message: "Clave inválida" } });
    apiRequest.mockRejectedValueOnce(new Error("net"));
    expect(await setStaffPasswordRequest(ID, "x")).toMatchObject({ ok: false, failure: { kind: "error", status: null } });
  });
});
