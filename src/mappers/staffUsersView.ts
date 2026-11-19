import { z } from "zod";
import type { StaffRole } from "@/mappers/staffAdminRules";
import type { StaffUserAction } from "@/schemas/staffUserAdmin";

/**
 * U3 (`docs/PLAN_USUARIOS_PANEL.md`) — what the staff accounts screen shows. Pure: it reads
 * `GET /api/settings/users` and words rows and buttons. The guards («last active admin»,
 * «yourself») are decided by the server; this only reflects the self case the mockup shows
 * (U-01) and never decides anything the server will not check again.
 */

const rowSchema = z.object({
  id: z.string().min(1),
  email: z.string().min(1),
  displayName: z.string().min(1),
  role: z.enum(["admin", "employee"]),
  active: z.boolean(),
  mustChangePassword: z.boolean(),
  lastLoginAt: z.string().nullable(),
});
export type StaffUserRow = z.output<typeof rowSchema>;

/** Extra keys are dropped (a hash would never reach the screen); a missing one ⇒ `null`, never a half list. */
export function parseUsersResponse(body: unknown): StaffUserRow[] | null {
  const parsed = z.object({ users: z.array(rowSchema) }).safeParse(body);
  return parsed.success ? parsed.data.users : null;
}

export const roleLabel = (role: StaffRole): string => (role === "admin" ? "Administración" : "Recepción");

export function rosterSummary(rows: readonly StaffUserRow[]): string {
  if (rows.length === 0) return "Sin usuarios";
  const admins = rows.filter((r) => r.role === "admin").length;
  return `${admins} administración · ${rows.length - admins} recepción`;
}

export function actionErrorTitle(action: StaffUserAction, name: string): string {
  switch (action) {
    case "deactivate": return `No se puede desactivar a ${name}`;
    case "reset": return `No se pudo restablecer la contraseña de ${name}`;
    case "reactivate": return `No se pudo reactivar a ${name}`;
    case "revoke": return `No se pudieron cerrar las sesiones de ${name}`;
  }
}

const TZ = "America/Bogota";
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Calendar day in Bogotá as a UTC day number (a raw `toISOString()` would shift the date at night). */
const bogotaDay = (d: Date): number => Date.parse(dayFmt.format(d)) / 86_400_000;

/** «hoy 08:02» · «ayer 17:40» · «hace 3 días» · «hace 2 meses» · «Nunca»; unreadable ⇒ «—». */
export function formatLastLogin(iso: string | null, now: Date): string {
  if (iso === null) return "Nunca";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "—";
  const days = Math.max(0, bogotaDay(now) - bogotaDay(at));
  if (days === 0) return `hoy ${timeFmt.format(at)}`;
  if (days === 1) return `ayer ${timeFmt.format(at)}`;
  if (days < 30) return `hace ${days} días`;
  if (days < 365) {
    const months = Math.floor(days / 30);
    return `hace ${months} ${months === 1 ? "mes" : "meses"}`;
  }
  const years = Math.floor(days / 365);
  return `hace ${years} ${years === 1 ? "año" : "años"}`;
}

export interface RowAction {
  id: StaffUserAction;
  label: string;
  /** Present ⇒ the button is shown off, with this as its title. */
  disabledReason?: string;
}

export function rowActions(user: StaffUserRow, selfId: string): RowAction[] {
  if (!user.active) return [{ id: "reactivate", label: "Reactivar" }];
  const self = user.id === selfId;
  return [
    ...(self ? [] : [{ id: "reset" as const, label: "Restablecer contraseña" }]),
    self
      ? { id: "deactivate" as const, label: "Desactivar", disabledReason: "No puede desactivar su propia cuenta" }
      : { id: "deactivate" as const, label: "Desactivar" },
    { id: "revoke", label: "Cerrar sesiones" },
  ];
}
