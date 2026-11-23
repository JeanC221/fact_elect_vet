import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireAdmin } from "@/services/routeGuard";
import { sessionUserId } from "@/services/auth";
import { getPool } from "@/services/db";
import { hashPassword } from "@/services/passwordHash";
import { createStaffUser, listStaffUsers } from "@/services/staffAdmin";
import { readEmailLockouts } from "@/services/staffAdminProfile";
import { createStaffUserBodySchema } from "@/schemas/staffUserAdmin";

export const dynamic = "force-dynamic";

/**
 * U2 (`docs/PLAN_USUARIOS_PANEL.md`) — staff accounts. Admin only: the prefix
 * is in `ADMIN_ONLY_RULES` (`proxy.ts`) and every handler calls `requireAdmin`.
 * The `staff.*` audit row is written by the service in the same transaction,
 * with the session's admin as `actor_user_id` (H-4): no `withAudit` here, it
 * would write a second event after the response and outside that transaction.
 * The password is the one the admin typed in the POST body: it is definitive
 * (`mustChange: false`), never echoed back, logged nor audited. Every answer is
 * `no-store` (the listing names people).
 */

const NO_STORE = { "Cache-Control": "no-store" } as const;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
const errorResponse = (status: number, code: string, message: string) => json({ error: { code, message } }, status);

/** Only the SQLSTATE: the error message may echo parameters. */
const errCode = (err: unknown) => {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : "unknown";
};

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;
  try {
    const db = getPool();
    const users = await listStaffUsers(db);
    // UP2: «Bloqueada hasta…» per email. A failed read is a 503, not a list that hides the lockout.
    const locked = await readEmailLockouts(db, users.map((u) => u.email));
    return json({ users: users.map((u) => ({ ...u, lockedUntil: locked.get(u.email) ? new Date(locked.get(u.email) as number).toISOString() : null })) });
  } catch (err) {
    console.error("[settings-users] listado fallido", { code: errCode(err) });
    return errorResponse(503, "storage_unavailable", "No se pudo leer la lista de usuarios. Reintente.");
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = undefined;
  }
  const parsed = createStaffUserBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(400, "invalid_payload", "Datos inválidos: revise el correo, el nombre (1 a 80 caracteres), el rol y la contraseña (mínimo 10 caracteres).");
  }

  const actor = { kind: "admin", userId: sessionUserId(guard.payload) } as const;
  try {
    const { password, ...input } = parsed.data;
    const result = await createStaffUser(getPool(), actor, input, { hash: hashPassword, newPassword: () => password }, { mustChange: false });
    if (!result.ok) {
      return errorResponse(409, "duplicate_email", "Ya existe una cuenta con ese correo. Si está desactivada, reactívela.");
    }
    return json({ user: { id: result.id, ...input } }, 201);
  } catch (err) {
    console.error("[settings-users] creación fallida", { code: errCode(err) });
    return errorResponse(503, "storage_unavailable", "No se pudo crear la cuenta. Recargue la lista antes de reintentar.");
  }
}
