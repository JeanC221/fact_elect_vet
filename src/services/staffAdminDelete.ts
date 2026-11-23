import { audit, targetOf, transaction, type Db, type StaffTarget } from "@/services/staffAdmin";
import { DELETE_STAFF_USER_SQL, lockStaffUserSql } from "@/services/staffAdminSql";
import { deletionVerdict, type StaffActor } from "@/mappers/staffAdminRules";

export type DeleteStaffUserResult = "done" | "not_found" | "self" | "admin" | "has_history";

/**
 * Delete a non-administration account (`deletionVerdict`). The audit event goes in the same transaction, before the
 * DELETE: if the database refuses it (23503: the person has emitted, dismissed or confirmed something), everything
 * rolls back, the event included, and the answer is `has_history` — never a silent partial delete. Any other error
 * propagates. Their audit rows keep the event and lose the person's id (`ON DELETE SET NULL`).
 */
export async function deleteStaffUser(db: Db, actor: StaffActor, target: StaffTarget): Promise<DeleteStaffUserResult> {
  const [by, value] = targetOf(target);
  try {
    return await transaction(db, async (c) => {
      const res = await c.query(lockStaffUserSql(by), [value]);
      const user = res.rows[0] as { id: string; role: unknown } | undefined;
      const verdict = deletionVerdict(user ? { id: String(user.id), role: user.role } : null, actor);
      if (verdict !== "delete") return verdict;
      await audit(c, actor, "staff.user_deleted", String(user!.id));
      await c.query(DELETE_STAFF_USER_SQL, [user!.id]);
      return "done";
    });
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === "23503") return "has_history";
    throw err;
  }
}
