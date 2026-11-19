import { z } from "zod";
import { audit, targetOf, transaction, type Db, type StaffTarget } from "@/services/staffAdmin";
import { RENAME_STAFF_USER_SQL, lockStaffNameSql, staffEmailSql } from "@/services/staffAdminProfileSql";
import { clearEmailLockout, readEmailLockoutRows } from "@/services/loginRateLimitClear";
import { parseDisplayName, type StaffActor } from "@/mappers/staffAdminRules";

/**
 * UP1 (`docs/PLAN_USUARIOS_PULIDO.md`) — «Quitar bloqueo» and «Editar nombre».
 * Same contract as `staffAdmin.ts`: one transaction per change (with
 * `TX_SETUP_SQL`'s `lock_timeout`), its `staff.*` audit row inside it, never
 * the email or the name in the audit.
 */

const emailRowSchema = z.object({ id: z.string().min(1), email: z.string().min(3) });
const nameRowSchema = z.object({ id: z.string().min(1), display_name: z.string() });

export type UnlockStaffLoginResult = { ok: true; id: string; cleared: boolean } | { ok: false; reason: "not_found" };

/**
 * Deletes the email's row of the login freno (never the IP's) and audits
 * `staff.lockout_cleared`. Nothing to delete is still a success, and still
 * audited: the admin asked, the person can try again either way.
 */
export async function unlockStaffLogin(db: Db, actor: StaffActor, target: StaffTarget): Promise<UnlockStaffLoginResult> {
  const [by, value] = targetOf(target);
  const done = await transaction(db, async (c) => {
    const res = await c.query(staffEmailSql(by), [value]);
    if (res.rows.length === 0) return null;
    const user = emailRowSchema.parse({ id: String(res.rows[0].id), email: res.rows[0].email });
    const cleared = await clearEmailLockout(c, user.email);
    await audit(c, actor, "staff.lockout_cleared", user.id);
    return { id: user.id, cleared };
  });
  return done === null ? { ok: false, reason: "not_found" } : { ok: true, ...done };
}

export type RenameStaffUserResult =
  | { ok: true; id: string; changed: boolean }
  | { ok: false; reason: "not_found" | "invalid_name" };

/**
 * Changes only `display_name`, validated by `parseDisplayName` (an invalid
 * name never reaches the database). The same name ⇒ `changed: false`, no
 * write, no audit. `staff.name_changed` carries neither the old nor the new name.
 */
export async function renameStaffUser(db: Db, actor: StaffActor, target: StaffTarget, displayName: string): Promise<RenameStaffUserResult> {
  const name = parseDisplayName(displayName);
  if (name === null) return { ok: false, reason: "invalid_name" };
  const [by, value] = targetOf(target);
  const done = await transaction(db, async (c) => {
    const res = await c.query(lockStaffNameSql(by), [value]);
    if (res.rows.length === 0) return null;
    const user = nameRowSchema.parse({ id: String(res.rows[0].id), display_name: res.rows[0].display_name });
    if (user.display_name === name) return { id: user.id, changed: false };
    await c.query(RENAME_STAFF_USER_SQL, [user.id, name]);
    await audit(c, actor, "staff.name_changed", user.id);
    return { id: user.id, changed: true };
  });
  return done === null ? { ok: false, reason: "not_found" } : { ok: true, ...done };
}

/** For the listing's «Bloqueada hasta…» (P-UP2): `lockedUntil` per email, `null` = not locked now. */
export async function readEmailLockouts(db: Db, emails: readonly string[], now: number = Date.now()): Promise<Map<string, number | null>> {
  if (emails.length === 0) return new Map();
  return transaction(db, (c) => readEmailLockoutRows(c, emails, now));
}
