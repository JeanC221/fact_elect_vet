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
  role: z.enum(["admin", "employee", "mapper"]),
  active: z.boolean(),
  mustChangePassword: z.boolean(),
  lastLoginAt: z.string().nullable(),
  /** UP2: the email's login lockout end (ISO) or `null`. Required: «absent» is never read as «not locked». */
  lockedUntil: z.string().nullable(),
});
export type StaffUserRow = z.output<typeof rowSchema>;

/** Extra keys are dropped (a hash would never reach the screen); a missing one ⇒ `null`, never a half list. */
export function parseUsersResponse(body: unknown): StaffUserRow[] | null {
  const parsed = z.object({ users: z.array(rowSchema) }).safeParse(body);
  return parsed.success ? parsed.data.users : null;
}

export const roleLabel = (role: StaffRole): string => (role === "admin" ? "Administración" : role === "mapper" ? "Recepción con catálogo" : "Recepción");

/** `activeOnly` (the «Ocultar desactivadas» filter is on) ⇒ the counts say «activas». */
export function rosterSummary(rows: readonly StaffUserRow[], activeOnly = false): string {
  if (rows.length === 0) return "Sin usuarios";
  const admins = rows.filter((r) => r.role === "admin").length;
  return `${admins} administración · ${rows.length - admins} recepción${activeOnly ? " activas" : ""}`;
}

/** U-08: screen-only filter; the server still returns the whole team. */
export const visibleUsers = (rows: readonly StaffUserRow[], hideInactive: boolean): StaffUserRow[] =>
  hideInactive ? rows.filter((r) => r.active) : [...rows];
export const hiddenCount = (rows: readonly StaffUserRow[]): number => rows.filter((r) => !r.active).length;

/** Locked only while the end is in the future; an expired or unreadable value is not a lockout. */
export function isLocked(user: StaffUserRow, now: Date): boolean {
  if (user.lockedUntil === null) return false;
  const end = Date.parse(user.lockedUntil);
  return !Number.isNaN(end) && end > now.getTime();
}

/** «14:32» in Bogotá. */
export const formatLockedUntil = (iso: string): string => timeFmt.format(new Date(iso));

export const renameErrorTitle = (name: string): string => `No se pudo cambiar el nombre de ${name}`;

export function actionErrorTitle(action: StaffUserAction | "rename" | "setPassword", name: string): string {
  if (action === "rename") return renameErrorTitle(name);
  if (action === "setPassword") return `No se pudo cambiar la contraseña de ${name}`;
  switch (action) {
    case "deactivate": return `No se puede desactivar a ${name}`;
    case "reset": return `No se pudo restablecer la contraseña de ${name}`;
    case "reactivate": return `No se pudo reactivar a ${name}`;
    case "revoke": return `No se pudieron cerrar las sesiones de ${name}`;
    case "unlock": return `No se pudo quitar el bloqueo de ${name}`;
    case "delete": return `No se pudo eliminar la cuenta de ${name}`;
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
  id: StaffUserAction | "rename" | "setPassword";
  label: string;
  /** Present ⇒ the button is shown off, with this as its title. */
  disabledReason?: string;
}

/** U-06/U-07: «Quitar bloqueo» only on a locked row (first); «Editar nombre» only on an active account. */
export function rowActions(user: StaffUserRow, selfId: string, now: Date = new Date()): RowAction[] {
  const self = user.id === selfId;
  // Administration accounts are never deleted (deactivate them); nobody deletes their own.
  const del: RowAction[] = self || user.role === "admin" ? [] : [{ id: "delete", label: "Eliminar" }];
  if (!user.active) return [{ id: "reactivate", label: "Reactivar" }, ...del];
  return [
    ...(isLocked(user, now) ? [{ id: "unlock" as const, label: "Quitar bloqueo" }] : []),
    ...(self ? [] : [{ id: "setPassword" as const, label: "Escribir contraseña…" }, { id: "reset" as const, label: "Restablecer contraseña" }]),
    self
      ? { id: "deactivate" as const, label: "Desactivar", disabledReason: "No puede desactivar su propia cuenta" }
      : { id: "deactivate" as const, label: "Desactivar" },
    { id: "revoke", label: self ? "Cerrar mis sesiones" : "Cerrar sesiones" },
    { id: "rename", label: "Editar nombre" },
    ...del,
  ];
}
