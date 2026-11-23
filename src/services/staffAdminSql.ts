/**
 * U1 — the SQL of staff administration (moved from `scripts/usuarios.ts`,
 * T8 8.4). The statements that find a user come in two forms: by `email` (the
 * script) and by `id` (the web panel). The column is one of two literals,
 * never input.
 */

export type StaffTargetColumn = "email" | "id";

/** An emission attempt may hold locked rows: wait little and retry by hand. */
export const TX_SETUP_SQL = ["SET LOCAL lock_timeout = '5s'", "SET LOCAL statement_timeout = '15s'"] as const;

export const INSERT_STAFF_USER_SQL = `INSERT INTO staff_users (email, display_name, role, password_hash)
VALUES ($1, $2, $3, $4)
RETURNING id`;

/** The web panel: the admin typed the password, so it is definitive (literal `false`, never input). */
export const INSERT_STAFF_USER_CHOSEN_SQL = `INSERT INTO staff_users (email, display_name, role, password_hash, must_change_password)
VALUES ($1, $2, $3, $4, false)
RETURNING id`;

/** `mustChange = false` only for a password the admin chose (a literal, never input). The new hash already invalidates the `sv` (§13.2-C); the epoch, in case 8.6 stops including the hash. */
export const resetStaffPasswordSql = (by: StaffTargetColumn, mustChange = true) => `UPDATE staff_users
SET password_hash = $2, must_change_password = ${mustChange}, session_epoch = session_epoch + 1
WHERE ${by} = $1
RETURNING id, active`;

/** Every active admin, in fixed order: two simultaneous deactivations serialise here, without deadlock. */
export const LOCK_ACTIVE_ADMINS_SQL = `SELECT id FROM staff_users
WHERE role = 'admin' AND active
ORDER BY id
FOR UPDATE`;

export const lockStaffUserSql = (by: StaffTargetColumn) => `SELECT id, role, active FROM staff_users
WHERE ${by} = $1
FOR UPDATE`;

export const DEACTIVATE_STAFF_USER_SQL = `UPDATE staff_users SET active = false, session_epoch = session_epoch + 1
WHERE id = $1`;

/** Refused by the database (23503) while any invoice, claim, dismissal or receipt names the person: the history stays. */
export const DELETE_STAFF_USER_SQL = `DELETE FROM staff_users
WHERE id = $1`;

export const REACTIVATE_STAFF_USER_SQL = `UPDATE staff_users SET active = true
WHERE id = $1`;

export const revokeStaffSessionsSql = (by: StaffTargetColumn) => `UPDATE staff_users SET session_epoch = session_epoch + 1
WHERE ${by} = $1
RETURNING id`;

/** Explicit column list: `password_hash` never leaves the database. */
export const LIST_STAFF_USERS_SQL = `SELECT id, email, display_name, role, active, must_change_password, last_login_at
FROM staff_users
ORDER BY active DESC, role, email`;

/** The script: no session, `actor_user_id` NULL. */
export const INSERT_STAFF_AUDIT_SQL = `INSERT INTO audit_events (event, outcome, actor_role, related_id, detail)
VALUES ($1, 'ok', 'system', $2, $3)`;

/** The web panel: the admin of the session (`requireAdmin`) in `actor_user_id`. */
export const INSERT_STAFF_AUDIT_BY_ADMIN_SQL = `INSERT INTO audit_events (event, outcome, actor_role, related_id, detail, actor_user_id)
VALUES ($1, 'ok', 'admin', $2, $3, $4)`;

// The script's by-email statements, under their historical names.
export const RESET_STAFF_PASSWORD_SQL = resetStaffPasswordSql("email");
export const LOCK_STAFF_USER_SQL = lockStaffUserSql("email");
export const REVOKE_STAFF_SESSIONS_SQL = revokeStaffSessionsSql("email");
