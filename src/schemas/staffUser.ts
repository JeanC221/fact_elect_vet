import { z } from "zod";
import type { SessionRole as CredentialRole } from "@/services/jwt";

/**
 * Task 8.3 — one `staff_users` row as `pg` returns it (`docs/sql/SQL_T8_identidad.sql`).
 * Mirrors the table's CHECKs: a row that fails here is treated as a user that
 * does not exist (`staffUserStore.ts`), never half-trusted.
 */

/** `Record<…>` makes tsc fail when a role is added to `CredentialRole` and not here. */
const ROLES: Record<CredentialRole, true> = { admin: true, employee: true, mapper: true };
const ROLE_VALUES = Object.keys(ROLES) as [CredentialRole, ...CredentialRole[]];

/**
 * A `staff_users.id` in any case (`uuid` input is case-insensitive in
 * Postgres). Tokens carry it lowercase (`signStaffSessionToken`), and the proxy
 * additionally requires that; the store lowercases before querying.
 */
export const STAFF_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Same shape as the table's CHECK: lowercase, no whitespace, exactly one `@`. */
export const STAFF_EMAIL_PATTERN = /^[^@\s]+@[^@\s]+$/;
export const STAFF_EMAIL_MAX_LENGTH = 254;

/** Canonical form the table stores (trim + lowercase). */
export function normalizeStaffEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Hash format of `hashPassword()`, as the table's CHECK. */
export const PASSWORD_HASH_PATTERN = /^scrypt\.[1-9][0-9]*\.[1-9][0-9]*\.[1-9][0-9]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/** `pg` returns timestamptz as `Date` (`z.date()` already rejects an Invalid Date). */
const timestamp = z.date();

/** Postgres `char_length` counts code points; JS `.length` counts UTF-16 units (an emoji is 2). */
export function charLength(value: string): number {
  return [...value].length;
}

export const staffUserRowSchema = z
  .object({
    id: z.string().uuid(),
    email: z
      .string()
      .refine((e) => charLength(e) >= 3 && charLength(e) <= STAFF_EMAIL_MAX_LENGTH, "longitud de email")
      .refine((e) => STAFF_EMAIL_PATTERN.test(e), "formato de email")
      .refine((e) => e === e.toLowerCase(), "email sin normalizar"),
    display_name: z
      .string()
      .refine((n) => charLength(n) >= 1 && charLength(n) <= 80, "longitud del nombre")
      // `btrim(x)` without a second argument strips only ASCII spaces, not tabs or NBSP.
      .refine((n) => !n.startsWith(" ") && !n.endsWith(" "), "nombre con espacios en los extremos"),
    role: z.enum(ROLE_VALUES),
    password_hash: z.string().max(512).regex(PASSWORD_HASH_PATTERN),
    active: z.boolean(),
    must_change_password: z.boolean(),
    session_epoch: z.number().int().nonnegative(),
    created_at: timestamp,
    updated_at: timestamp,
    password_changed_at: timestamp.nullable(),
    last_login_at: timestamp.nullable(),
  })
  .transform((row) => ({
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    passwordHash: row.password_hash,
    active: row.active,
    mustChangePassword: row.must_change_password,
    sessionEpoch: row.session_epoch,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    passwordChangedAt: row.password_changed_at,
    lastLoginAt: row.last_login_at,
  }));

export type StaffUser = z.output<typeof staffUserRowSchema>;
