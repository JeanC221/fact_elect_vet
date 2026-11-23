import { apiRequest } from "@/services/apiClient";
import { parseUsersResponse, type StaffUserRow } from "@/mappers/staffUsersView";
import type { StaffRole } from "@/mappers/staffAdminRules";
import type { StaffUserAction } from "@/schemas/staffUserAdmin";

/**
 * U3 — the browser's only door to `/api/settings/users` (U2). Components never call the API:
 * they get a typed result with a Spanish message. The server's own `error.message` is shown
 * as is (it is already Spanish and carries the guards' wording); the temporary password only
 * travels back inside the result of `create`/`reset` and is never logged.
 */

const BASE = "/api/settings/users";

export type ClientFailure = { kind: "session" } | { kind: "forbidden" } | { kind: "error"; status: number | null; message: string };
export type ClientResult<T> = { ok: true; data: T } | { ok: false; failure: ClientFailure };

const fail = (failure: ClientFailure): { ok: false; failure: ClientFailure } => ({ ok: false, failure });
const unexpected = (what: string) =>
  fail({ kind: "error", status: null, message: `El servidor devolvió una respuesta inesperada al ${what}. No se muestra nada a medias: recargue la lista.` });

function serverMessage(data: unknown): string | null {
  const message = (data as { error?: { message?: unknown } } | null)?.error?.message;
  return typeof message === "string" && message.trim() !== "" ? message : null;
}

function failureOf(status: number, data: unknown): ClientFailure {
  if (status === 401) return { kind: "session" };
  if (status === 403) return { kind: "forbidden" };
  return { kind: "error", status, message: serverMessage(data) ?? "No se pudo completar la operación. Reintente en un momento; si sigue igual, avise a soporte." };
}

const NETWORK = fail({ kind: "error", status: null, message: "Error de conexión con el servidor. Revise la red y reintente." });

function readPassword(data: unknown): string | null {
  const p = (data as { temporaryPassword?: unknown } | null)?.temporaryPassword;
  return typeof p === "string" && p !== "" ? p : null;
}

export async function listStaffUsersRequest(): Promise<ClientResult<StaffUserRow[]>> {
  try {
    const res = await apiRequest(BASE, { cache: "no-store" });
    if (!res.ok) return fail(failureOf(res.status, res.data));
    const rows = parseUsersResponse(res.data);
    return rows === null ? unexpected("leer la lista") : { ok: true, data: rows };
  } catch {
    return NETWORK;
  }
}

export async function createStaffUserRequest(body: { email: string; displayName: string; role: StaffRole }): Promise<ClientResult<{ id: string; temporaryPassword: string }>> {
  try {
    const res = await apiRequest(BASE, { method: "POST", body });
    if (!res.ok) return fail(failureOf(res.status, res.data));
    const password = readPassword(res.data);
    const id = (res.data as { user?: { id?: unknown } } | null)?.user?.id;
    return password === null || typeof id !== "string" ? unexpected("crear la cuenta") : { ok: true, data: { id, temporaryPassword: password } };
  } catch {
    return NETWORK;
  }
}

/** `reset` ⇒ `temporaryPassword` set; the other actions ⇒ `null`. */
export async function staffUserActionRequest(id: string, action: StaffUserAction): Promise<ClientResult<{ temporaryPassword: string | null }>> {
  try {
    const res = await apiRequest(`${BASE}/${id}`, { method: "PATCH", body: { action } });
    if (!res.ok) return fail(failureOf(res.status, res.data));
    const password = readPassword(res.data);
    if (action === "reset" && password === null) return unexpected("restablecer la contraseña");
    return { ok: true, data: { temporaryPassword: action === "reset" ? password : null } };
  } catch {
    return NETWORK;
  }
}

/** The admin's chosen password: sent once, never echoed back, never logged. */
export async function setStaffPasswordRequest(id: string, password: string): Promise<ClientResult<null>> {
  try {
    const res = await apiRequest(`${BASE}/${id}`, { method: "PATCH", body: { action: "setPassword", password } });
    return res.ok ? { ok: true, data: null } : fail(failureOf(res.status, res.data));
  } catch {
    return NETWORK;
  }
}

/** `rename` only changes `display_name`; the answer carries the name as saved (UP2). */
export async function renameStaffUserRequest(id: string, displayName: string): Promise<ClientResult<{ displayName: string }>> {
  try {
    const res = await apiRequest(`${BASE}/${id}`, { method: "PATCH", body: { action: "rename", displayName } });
    if (!res.ok) return fail(failureOf(res.status, res.data));
    const saved = (res.data as { displayName?: unknown } | null)?.displayName;
    return typeof saved === "string" && saved !== "" ? { ok: true, data: { displayName: saved } } : unexpected("cambiar el nombre");
  } catch {
    return NETWORK;
  }
}
