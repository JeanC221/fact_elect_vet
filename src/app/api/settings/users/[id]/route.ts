import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireAdmin } from "@/services/routeGuard";
import { sessionUserId } from "@/services/auth";
import { getPool } from "@/services/db";
import { hashPassword } from "@/services/passwordHash";
import { generateTemporaryPassword } from "@/services/temporaryPassword";
import { invalidateStaffUser } from "@/services/staffUserStore";
import { resetStaffPassword, revokeStaffSessions, setStaffActive, type SetStaffActiveResult } from "@/services/staffAdmin";
import { deleteStaffUser, type DeleteStaffUserResult } from "@/services/staffAdminDelete";
import type { StaffActor } from "@/mappers/staffAdminRules";
import { renameStaffUser, unlockStaffLogin } from "@/services/staffAdminProfile";
import { staffUserActionBodySchema, staffUserIdSchema, type StaffUserActionBody } from "@/schemas/staffUserAdmin";

export const dynamic = "force-dynamic";

/**
 * U2 — one staff account: `reset` (new temporary password, returned once),
 * `setPassword` (the admin types the new password; stored hashed, never echoed),
 * `deactivate`, `reactivate`, `revoke` (close every session), `delete` (a non-administration account with no history; the
 * database refuses it with 23503 otherwise), and (UP2)
 * `unlock` (clear the email's login lockout, never the IP's) and `rename`
 * (only `display_name`). `reset` also clears the lockout, best-effort: the new
 * password already exists and is shown once, a failure there never loses it
 * (`lockoutCleared: false`, only the SQLSTATE is logged). Admin only
 * (`ADMIN_ONLY_RULES` + `requireAdmin`). The guards («last active admin»,
 * «yourself») are decided by the service (`deactivationVerdict`), never here:
 * this only turns its verdict into a status and a Spanish message. After a
 * change, this instance forgets the person's cached row now; other instances
 * within ≤ 60 s (H-5). Audit: see `../route.ts`.
 */

const NO_STORE = { "Cache-Control": "no-store" } as const;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
const errorResponse = (status: number, code: string, message: string) => json({ error: { code, message } }, status);

/** Only the SQLSTATE: the error message may echo parameters (a password, a name). */
const errCode = (err: unknown) => {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : "unknown";
};

const NOT_FOUND = () => errorResponse(404, "not_found", "Esa cuenta no existe. Recargue la lista.");

const VERDICT: Record<Exclude<SetStaffActiveResult, "done">, (active: boolean) => [number, string]> = {
  not_found: () => [404, "Esa cuenta no existe. Recargue la lista."],
  already: (active) => [409, active ? "La cuenta ya está activa." : "La cuenta ya está desactivada."],
  self: () => [409, "No puede desactivar su propia cuenta. Pídale a otro administrador que lo haga."],
  last_admin: () => [409, "No se puede desactivar al único administrador activo: la clínica quedaría sin quien gestione las cuentas. Cree o reactive otro administrador primero."],
};

const DELETE_VERDICT: Record<Exclude<DeleteStaffUserResult, "done">, [number, string]> = {
  not_found: [404, "Esa cuenta no existe. Recargue la lista."],
  self: [409, "No puede eliminar su propia cuenta."],
  admin: [409, "Las cuentas de administración no se eliminan: desactívela si ya no debe entrar."],
  has_history: [409, "Esa persona ya emitió, descartó o confirmó algo a su nombre y esa historia se conserva. Desactívela: no podrá entrar y queda el historial."],
};

async function clearLockoutBestEffort(db: ReturnType<typeof getPool>, actor: StaffActor, id: string): Promise<boolean> {
  try {
    const r = await unlockStaffLogin(db, actor, { id });
    return r.ok;
  } catch (err) {
    console.error("[settings-users] bloqueo no limpiado tras restablecer", { code: errCode(err) });
    return false;
  }
}

async function run(body: StaffUserActionBody, actor: StaffActor, id: string): Promise<NextResponse> {
  const db = getPool();
  const action = body.action;
  if (action === "unlock") {
    const r = await unlockStaffLogin(db, actor, { id });
    return r.ok ? json({ id: r.id, cleared: r.cleared }) : NOT_FOUND();
  }
  if (body.action === "rename") {
    const r = await renameStaffUser(db, actor, { id }, body.displayName);
    if (!r.ok) {
      return r.reason === "not_found" ? NOT_FOUND() : errorResponse(400, "invalid_payload", "Nombre inválido: use de 1 a 80 caracteres visibles. No se cambió nada.");
    }
    if (r.changed) invalidateStaffUser(r.id);
    return json({ id: r.id, changed: r.changed, displayName: body.displayName });
  }
  if (body.action === "setPassword") {
    // The admin's own choice: same service and audit row, but definitive (no forced change). Never echoed back.
    const chosen = body.password;
    const r = await resetStaffPassword(db, actor, { id }, { hash: hashPassword, newPassword: () => chosen }, { mustChange: false });
    if (!r.ok) return NOT_FOUND();
    invalidateStaffUser(r.id);
    return json({ id: r.id, active: r.active, lockoutCleared: await clearLockoutBestEffort(db, actor, r.id) });
  }
  if (action === "reset") {
    const r = await resetStaffPassword(db, actor, { id }, { hash: hashPassword, newPassword: () => generateTemporaryPassword() });
    if (!r.ok) return NOT_FOUND();
    invalidateStaffUser(r.id);
    return json({ id: r.id, active: r.active, temporaryPassword: r.password, lockoutCleared: await clearLockoutBestEffort(db, actor, r.id) });
  }
  if (action === "delete") {
    const verdict = await deleteStaffUser(db, actor, { id });
    if (verdict !== "done") {
      const [status, message] = DELETE_VERDICT[verdict];
      return errorResponse(status, verdict, message);
    }
    invalidateStaffUser(id);
    return json({ id, deleted: true });
  }
  if (action === "revoke") {
    const r = await revokeStaffSessions(db, actor, { id });
    if (!r.ok) return NOT_FOUND();
    invalidateStaffUser(r.id);
    return json({ id: r.id });
  }
  const active = action === "reactivate";
  const verdict = await setStaffActive(db, actor, { id }, active);
  if (verdict !== "done") {
    const [status, message] = VERDICT[verdict](active);
    return errorResponse(status, verdict, message);
  }
  invalidateStaffUser(id);
  return json({ id, active });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;

  const id = staffUserIdSchema.safeParse((await props.params).id);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = undefined;
  }
  const parsed = staffUserActionBodySchema.safeParse(body);
  if (!id.success || !parsed.success) {
    return errorResponse(400, "invalid_payload", "Solicitud inválida: cuenta o acción desconocida. No se cambió nada.");
  }

  const actor: StaffActor = { kind: "admin", userId: sessionUserId(guard.payload) };
  try {
    return await run(parsed.data, actor, id.data);
  } catch (err) {
    // The COMMIT may have landed: forgetting a row that did not change is harmless.
    invalidateStaffUser(id.data);
    console.error("[settings-users] cambio fallido", { action: parsed.data.action, code: errCode(err) });
    return errorResponse(503, "storage_unavailable", "No se pudo guardar el cambio. Recargue la lista para ver si quedó y reintente.");
  }
}
