import type { StaffTargetColumn } from "@/services/staffAdminSql";

/**
 * UP1 — the SQL of «Quitar bloqueo» and «Editar nombre». The column is one of
 * two literals (`id` for the panel, `email` for the script), never input.
 */

/** No lock: the email never changes (D-UP2), and the unlock holds only the freno's row. */
export const staffEmailSql = (by: StaffTargetColumn) => `SELECT id, email FROM staff_users
WHERE ${by} = $1`;

/** Locked: two renames of the same person serialise, and «unchanged» is read under the lock. */
export const lockStaffNameSql = (by: StaffTargetColumn) => `SELECT id, display_name FROM staff_users
WHERE ${by} = $1
FOR UPDATE`;

/** Only `display_name` (H-7: documents point at `staff_users.id`, never at the name). */
export const RENAME_STAFF_USER_SQL = `UPDATE staff_users SET display_name = $2
WHERE id = $1`;
