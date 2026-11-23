import { sanitizeAuditEvent } from "@/mappers/auditEvent";
import {
  STAFF_EMAIL_MAX_LENGTH,
  STAFF_EMAIL_PATTERN,
  charLength,
  normalizeStaffEmail,
} from "@/schemas/staffUser";

/**
 * U1 — the pure rules of staff administration, shared by `scripts/usuarios.ts`
 * and the web panel (`docs/PLAN_USUARIOS_PANEL.md`). The guards live here and
 * nowhere else: «never leave the table without an active admin» and «an admin
 * cannot deactivate themselves».
 */

export type StaffRole = "admin" | "employee" | "mapper";

/** Who made the change: the script (no session) or the admin of the web session. */
export type StaffActor = { kind: "system" } | { kind: "admin"; userId: string };
export const SYSTEM_ACTOR: StaffActor = { kind: "system" };

export type StaffAuditEventName =
  | "staff.user_created"
  | "staff.password_reset"
  | "staff.user_deactivated"
  | "staff.user_reactivated"
  | "staff.sessions_revoked"
  | "staff.user_deleted"
  | "staff.lockout_cleared"
  | "staff.name_changed";

/**
 * Characters that are not seen or that reorder the text: control (ESC, DEL…),
 * format (U+202E, zero width), line/paragraph separators, private and
 * unassigned. Email and name are printed in terminals and in the UI (§13.2-F):
 * with them a name could look like another or move the terminal cursor.
 */
export const INVISIBLE = /[\p{C}\p{Zl}\p{Zp}]/u;

/** The table's CHECK and `staffUserRowSchema`'s rules, plus visible characters only. */
export function parseEmail(raw: string): string | null {
  const email = normalizeStaffEmail(raw);
  const length = charLength(email);
  if (length < 3 || length > STAFF_EMAIL_MAX_LENGTH || INVISIBLE.test(email)) return null;
  return STAFF_EMAIL_PATTERN.test(email) ? email : null;
}

/**
 * 1–80 code points after `trim()` (which also strips tabs and NBSP, more than
 * the table's `btrim` demands), visible characters only.
 */
export function parseDisplayName(raw: string): string | null {
  const name = raw.trim();
  const length = charLength(name);
  return length >= 1 && length <= 80 && !INVISIBLE.test(name) ? name : null;
}

export type DeactivationVerdict = "not_found" | "already" | "self" | "last_admin" | "deactivate";

/**
 * May `target` be deactivated? `activeAdminIds` must come from the same
 * transaction, locked before the target (`LOCK_ACTIVE_ADMINS_SQL`): that lock
 * is what makes two simultaneous deactivations see each other.
 */
export function deactivationVerdict(
  target: { id: string; role: unknown; active: unknown } | null,
  activeAdminIds: readonly string[],
  actor: StaffActor,
): DeactivationVerdict {
  if (target === null) return "not_found";
  if (target.active !== true) return "already";
  const targetId = target.id.toLowerCase();
  if (actor.kind === "admin" && actor.userId.toLowerCase() === targetId) return "self";
  if (target.role !== "admin") return "deactivate";
  const others = activeAdminIds.filter((id) => id.toLowerCase() !== targetId);
  return others.length === 0 ? "last_admin" : "deactivate";
}

export type DeletionVerdict = "not_found" | "self" | "admin" | "delete";

/**
 * May `target` be deleted? Administration accounts never are (deactivate them: the roster keeps them and the
 * «último administrador» guard still holds); the actor never deletes their own account. An unreadable role is
 * treated as administration: fail closed. A person with invoices, dismissals or receipts under their name is refused
 * by the database itself (foreign keys), not here.
 */
export function deletionVerdict(target: { id: string; role: unknown } | null, actor: StaffActor): DeletionVerdict {
  if (target === null) return "not_found";
  if (target.role !== "employee" && target.role !== "mapper") return "admin";
  if (actor.kind === "admin" && actor.userId.toLowerCase() === target.id.toLowerCase()) return "self";
  return "delete";
}

/**
 * Parameters of the audit INSERT: the affected user's id and, on creation,
 * their role; with an admin actor, a 4th one with that admin's id. Goes
 * through `sanitizeAuditEvent` (allow-list of `auditEvent.ts`, §7.2-A1) like
 * every audit write; if it refuses, this throws and the whole transaction
 * rolls back. Never email or name.
 */
export function staffAuditRow(event: StaffAuditEventName, userId: string, actor: StaffActor, role?: StaffRole): unknown[] {
  const actorUserId = actor.kind === "admin" ? actor.userId : null;
  const clean = sanitizeAuditEvent({
    event, outcome: "ok", actor_role: actor.kind === "admin" ? "admin" : "system", related_id: userId,
    detail: event === "staff.user_created" && role ? { role } : null,
    actor_user_id: actorUserId,
  });
  if (clean === null || clean.related_id !== userId || (actorUserId !== null && clean.actor_user_id === null)) {
    throw new Error(`Evento de auditoría inválido: ${event}.`);
  }
  const params = [clean.event, clean.related_id, clean.detail === null ? null : JSON.stringify(clean.detail)];
  return clean.actor_user_id === null ? params : [...params, clean.actor_user_id];
}

/** The script's 3 parameters (`actor_role = 'system'`). */
export function staffAuditParams(event: StaffAuditEventName, userId: string, role?: StaffRole): unknown[] {
  return staffAuditRow(event, userId, SYSTEM_ACTOR, role);
}
