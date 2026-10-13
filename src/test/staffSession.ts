import { signStaffSessionToken } from "@/services/sessionToken";

/**
 * T8 (8.6) — shared fixture for PERSON sessions (`sub` = `staff_users.id`):
 * a `staff_users` row as pg returns it, and a token signed for it. Imports
 * nothing from vitest (same convention as `sessionRequest.ts`). Callers mock
 * `@/services/db` so `findStaffUserById` reads `staffRow()`.
 */

export const STAFF_ID = "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4";
export const STAFF_HASH = "scrypt.131072.8.1.c2FsdHNhbHRzYWx0c2FsdA.ZGVyaXZlZGtleWRlcml2ZWRrZXlkZXJpdmVka2V5";
export const STAFF_NEW_HASH = "scrypt.131072.8.1.bmV3c2FsdG5ld3NhbHQ.bmV3a2V5bmV3a2V5bmV3a2V5bmV3a2V5bmV3a2V5";
const T0 = new Date("2026-10-12T15:00:00.000Z");

/** One `staff_users` row in pg's shape (snake_case, `Date` timestamps). */
export function staffRow(extra: Record<string, unknown> = {}) {
  return {
    id: STAFF_ID,
    email: "ana@clinica.co",
    display_name: "Ana Pérez",
    role: "employee",
    password_hash: STAFF_HASH,
    active: true,
    must_change_password: false,
    session_epoch: 0,
    created_at: T0,
    updated_at: T0,
    password_changed_at: null,
    last_login_at: T0,
    ...extra,
  };
}

/** The pool's answer for `findStaffUserById`. */
export function staffRowResult(extra: Record<string, unknown> = {}) {
  return { rows: [staffRow(extra)], rowCount: 1 };
}

/** A token issued for `staffRow(extra)` as it is NOW (as the login of 8.7 will sign it). */
export function staffSessionToken(extra: Record<string, unknown> = {}): Promise<string> {
  const row = staffRow(extra);
  return signStaffSessionToken({
    id: row.id as string,
    role: row.role as "admin" | "employee",
    email: row.email as string,
    passwordHash: row.password_hash as string,
    sessionEpoch: row.session_epoch as number,
    mustChangePassword: row.must_change_password as boolean,
  });
}
