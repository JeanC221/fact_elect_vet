import { apiRequest } from "@/services/apiClient";
import { parseUsersResponse, type StaffUserRow } from "@/mappers/staffUsersView";
import type { StaffRole } from "@/mappers/staffAdminRules";
import type { StaffUserAction } from "@/schemas/staffUserAdmin";

/**
 * U3 — the browser's only door to `/api/settings/users` (U2). Components never call the API:
 * they get a typed result with a Spanish message. The server's own `error.message` is shown
 * as is (it is already Spanish and carries the guards' wording). The passwords the admin types
 * travel out only (`create`, `setPassword`): the server never sends one back, and it is never logged.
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

/** The body carries the password the admin typed: definitive, sent once, never echoed back. */
export async function createStaffUserRequest(body: { email: string; displayName: string; role: StaffRole; password: string }): Promise<ClientResult<{ id: string }>> {
  try {
    const res = await apiRequest(BASE, { method: "POST", body });
    if (!res.ok) return fail(failureOf(res.status, res.data));
    const id = (res.data as { user?: { id?: unknown } } | null)?.user?.id;
    return typeof id !== "string" ? unexpected("crear la cuenta") : { ok: true, data: { id } };
  } catch {
    return NETWORK;
  }
}

/** The actions with no payload and no answer to show (`deactivate`, `reactivate`, `revoke`, `unlock`, `delete`). */
export async function staffUserActionRequest(id: string, action: StaffUserAction): Promise<ClientResult<null>> {
  try {
    const res = await apiRequest(`${BASE}/${id}`, { method: "PATCH", body: { action } });
    return res.ok ? { ok: true, data: null } : fail(failureOf(res.status, res.data));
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
