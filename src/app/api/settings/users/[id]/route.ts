import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireAdmin } from "@/services/routeGuard";
import { sessionUserId } from "@/services/auth";
import { getPool } from "@/services/db";
import { hashPassword } from "@/services/passwordHash";
import { generateTemporaryPassword } from "@/services/temporaryPassword";
import { invalidateStaffUser } from "@/services/staffUserStore";
import { resetStaffPassword, revokeStaffSessions, setStaffActive, type SetStaffActiveResult } from "@/services/staffAdmin";
import type { StaffActor } from "@/mappers/staffAdminRules";
import { staffUserActionBodySchema, staffUserIdSchema, type StaffUserAction } from "@/schemas/staffUserAdmin";

export const dynamic = "force-dynamic";

/**
 * U2 — one staff account: `reset` (new temporary password, returned once),
 * `deactivate`, `reactivate`, `revoke` (close every session). Admin only
 * (`ADMIN_ONLY_RULES` + `requireAdmin`). The guards («last active admin»,
 * «yourself») are decided by the service (`deactivationVerdict`), never here:
 * this only turns its verdict into a status and a Spanish message. After a
 * change, this instance forgets the person's cached row now; other instances
 * within ≤ 60 s (H-5). Audit: see `../route.ts`.
 */

const NO_STORE = { "Cache-Control": "no-store" } as const;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
const errorResponse = (status: number, code: string, message: string) => json({ error: { code, message } }, status);

const NOT_FOUND = () => errorResponse(404, "not_found", "Esa cuenta no existe. Recargue la lista.");

const VERDICT: Record<Exclude<SetStaffActiveResult, "done">, (active: boolean) => [number, string]> = {
  not_found: () => [404, "Esa cuenta no existe. Recargue la lista."],
  already: (active) => [409, active ? "La cuenta ya está activa." : "La cuenta ya está desactivada."],
  self: () => [409, "No puede desactivar su propia cuenta. Pídale a otro administrador que lo haga."],
  last_admin: () => [409, "No se puede desactivar al único administrador activo: la clínica quedaría sin quien gestione las cuentas. Cree o reactive otro administrador primero."],
};

async function run(action: StaffUserAction, actor: StaffActor, id: string): Promise<NextResponse> {
  const db = getPool();
  if (action === "reset") {
    const r = await resetStaffPassword(db, actor, { id }, { hash: hashPassword, newPassword: () => generateTemporaryPassword() });
    if (!r.ok) return NOT_FOUND();
    invalidateStaffUser(r.id);
    return json({ id: r.id, active: r.active, temporaryPassword: r.password });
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
    return await run(parsed.data.action, actor, id.data);
  } catch (err) {
    // The COMMIT may have landed: forgetting a row that did not change is harmless.
    invalidateStaffUser(id.data);
    const code = (err as { code?: unknown } | null)?.code;
    console.error("[settings-users] cambio fallido", {
      action: parsed.data.action,
      code: typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : "unknown",
    });
    return errorResponse(503, "storage_unavailable", "No se pudo guardar el cambio. Recargue la lista para ver si quedó y reintente.");
  }
}
