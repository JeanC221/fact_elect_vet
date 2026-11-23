import { z } from "zod";
import {
  DEACTIVATE_STAFF_USER_SQL, INSERT_STAFF_AUDIT_BY_ADMIN_SQL, INSERT_STAFF_AUDIT_SQL, INSERT_STAFF_USER_CHOSEN_SQL, INSERT_STAFF_USER_SQL,
  LIST_STAFF_USERS_SQL, LOCK_ACTIVE_ADMINS_SQL, REACTIVATE_STAFF_USER_SQL, TX_SETUP_SQL,
  lockStaffUserSql, resetStaffPasswordSql, revokeStaffSessionsSql, type StaffTargetColumn,
} from "@/services/staffAdminSql";
import {
  deactivationVerdict, parseDisplayName, parseEmail, staffAuditRow, type StaffActor, type StaffAuditEventName, type StaffRole,
} from "@/mappers/staffAdminRules";

/**
 * U1 — staff administration (`docs/PLAN_USUARIOS_PANEL.md`), extracted from
 * `scripts/usuarios.ts`: one transaction per change, with its `staff.*` audit
 * row. Used by the script (actor `system`, users by email) and the web panel
 * (actor = the session's admin, users by id). Prints nothing: the password is
 * returned once and the caller decides where it goes.
 */

interface QueryResultLike { rows: Record<string, unknown>[]; rowCount: number | null }
export interface DbClient {
  query(sql: string, params?: unknown[]): Promise<QueryResultLike>;
  release(destroy?: boolean): void;
}
export interface Db { connect(): Promise<DbClient> }
export interface PasswordDeps { hash(password: string): Promise<string>; newPassword(): string }
export type StaffTarget = { email: string } | { id: string };

export async function transaction<T>(db: Db, fn: (client: DbClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    for (const sql of TX_SETUP_SQL) await client.query(sql);
    const result = await fn(client);
    await client.query("COMMIT");
    client.release();
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release(true);
    throw err;
  }
}

export const targetOf = (t: StaffTarget): [StaffTargetColumn, string] => ("id" in t ? ["id", t.id] : ["email", t.email]);

export async function audit(c: DbClient, actor: StaffActor, event: StaffAuditEventName, userId: string, role?: StaffRole) {
  const sql = actor.kind === "admin" ? INSERT_STAFF_AUDIT_BY_ADMIN_SQL : INSERT_STAFF_AUDIT_SQL;
  await c.query(sql, staffAuditRow(event, userId, actor, role));
}

export type CreateStaffUserResult = { ok: true; id: string; password: string } | { ok: false; reason: "duplicate_email" };

/** `input` must be normalized (re-checked: the CHECK misses invisible characters). `mustChange: false` ⇒ the admin's typed password, definitive. */
export async function createStaffUser(
  db: Db, actor: StaffActor, input: { email: string; displayName: string; role: StaffRole }, deps: PasswordDeps, opts: { mustChange?: boolean } = {},
): Promise<CreateStaffUserResult> {
  if (parseEmail(input.email) !== input.email || parseDisplayName(input.displayName) !== input.displayName) {
    throw new Error("Correo o nombre inválido: valide con parseEmail/parseDisplayName antes de crear.");
  }
  const password = deps.newPassword();
  const hash = await deps.hash(password);
  try {
    const id = await transaction(db, async (c) => {
      const res = await c.query(opts.mustChange === false ? INSERT_STAFF_USER_CHOSEN_SQL : INSERT_STAFF_USER_SQL, [input.email, input.displayName, input.role, hash]);
      const newId = String(res.rows[0].id);
      await audit(c, actor, "staff.user_created", newId, input.role);
      return newId;
    });
    return { ok: true, id, password };
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === "23505") return { ok: false, reason: "duplicate_email" };
    throw err;
  }
}

export type ResetStaffPasswordResult = { ok: true; id: string; active: boolean; password: string } | { ok: false; reason: "not_found" };

/** `mustChange: false` ⇒ the person keeps the password the admin chose; the default (temporary, random) forces a change. */
export async function resetStaffPassword(
  db: Db, actor: StaffActor, target: StaffTarget, deps: PasswordDeps, opts: { mustChange?: boolean } = {},
): Promise<ResetStaffPasswordResult> {
  const [by, value] = targetOf(target);
  const password = deps.newPassword();
  const hash = await deps.hash(password);
  const row = await transaction(db, async (c) => {
    const res = await c.query(resetStaffPasswordSql(by, opts.mustChange ?? true), [value, hash]);
    if (res.rows.length === 0) return null;
    const user = { id: String(res.rows[0].id), active: res.rows[0].active === true };
    await audit(c, actor, "staff.password_reset", user.id);
    return user;
  });
  return row === null ? { ok: false, reason: "not_found" } : { ok: true, ...row, password };
}

export type SetStaffActiveResult = "done" | "already" | "not_found" | "last_admin" | "self";

/** Deactivate (`active = false`, epoch + 1) under the guards of `deactivationVerdict`, or reactivate. */
export async function setStaffActive(db: Db, actor: StaffActor, target: StaffTarget, active: boolean): Promise<SetStaffActiveResult> {
  const [by, value] = targetOf(target);
  return transaction(db, async (c) => {
    // Admins first, target second: the same lock order as the script, always.
    const admins = active ? null : await c.query(LOCK_ACTIVE_ADMINS_SQL);
    const res = await c.query(lockStaffUserSql(by), [value]);
    const user = res.rows[0] as { id: string; role: unknown; active: unknown } | undefined;
    if (active) {
      if (user === undefined) return "not_found";
      if (user.active === true) return "already";
      await c.query(REACTIVATE_STAFF_USER_SQL, [user.id]);
      await audit(c, actor, "staff.user_reactivated", String(user.id));
      return "done";
    }
    const ids = admins!.rows.map((r) => String(r.id));
    const verdict = deactivationVerdict(user ? { ...user, id: String(user.id) } : null, ids, actor);
    if (verdict !== "deactivate") return verdict;
    await c.query(DEACTIVATE_STAFF_USER_SQL, [user!.id]);
    await audit(c, actor, "staff.user_deactivated", String(user!.id));
    return "done";
  });
}

/** `session_epoch + 1`: every open session of that person ends (≤ 60 s, per-instance cache). */
export async function revokeStaffSessions(db: Db, actor: StaffActor, target: StaffTarget): Promise<{ ok: true; id: string } | { ok: false; reason: "not_found" }> {
  const [by, value] = targetOf(target);
  const id = await transaction(db, async (c) => {
    const res = await c.query(revokeStaffSessionsSql(by), [value]);
    if (res.rows.length === 0) return null;
    const userId = String(res.rows[0].id);
    await audit(c, actor, "staff.sessions_revoked", userId);
    return userId;
  });
  return id === null ? { ok: false, reason: "not_found" } : { ok: true, id };
}

/** The raw rows of `LIST_STAFF_USERS_SQL` (the script formats them for the terminal). */
export async function listStaffUserRows(db: Db): Promise<Record<string, unknown>[]> {
  return transaction(db, async (c) => (await c.query(LIST_STAFF_USERS_SQL)).rows);
}

const listedUserSchema = z
  .object({
    id: z.string().uuid(), email: z.string().min(3), display_name: z.string().min(1), role: z.enum(["admin", "employee", "mapper"]),
    active: z.boolean(), must_change_password: z.boolean(), last_login_at: z.date().nullable(),
  })
  .transform((r) => ({
    id: r.id, email: r.email, displayName: r.display_name, role: r.role, active: r.active,
    mustChangePassword: r.must_change_password, lastLoginAt: r.last_login_at,
  }));
export type ListedStaffUser = z.output<typeof listedUserSchema>;

/** Parsed listing: a missing column throws; extra ones (a hash, by mistake) are dropped. */
export async function listStaffUsers(db: Db): Promise<ListedStaffUser[]> {
  return z.array(listedUserSchema).parse(await listStaffUserRows(db));
}
