import { describe, expect, it, vi } from "vitest";
import {
  createStaffUser,
  listStaffUsers,
  resetStaffPassword,
  revokeStaffSessions,
  setStaffActive,
  type DbClient,
} from "@/services/staffAdmin";
import {
  INSERT_STAFF_AUDIT_BY_ADMIN_SQL,
  INSERT_STAFF_AUDIT_SQL,
  LOCK_ACTIVE_ADMINS_SQL,
  LOCK_STAFF_USER_SQL,
} from "@/services/staffAdminSql";
import { SYSTEM_ACTOR, type StaffActor } from "@/mappers/staffAdminRules";

/**
 * U1 — the service against a scripted fake database. The script's behaviour
 * is pinned by `usuariosScript.test.ts` (not edited); this file pins what the
 * web panel adds: targets by id, the admin actor in the audit row, the
 * self-deactivation guard and a parsed listing without hashes.
 */
const ADMIN = "0a0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
const OTHER = "1b0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
const EMP = "9e0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
const PASSWORD = "Abcd-Efgh-Jkmn-Pqrs-Tuvw";
const HASH = "scrypt.131072.8.1.c2FsdA.ZGVyaXZlZA";
const actor: StaffActor = { kind: "admin", userId: ADMIN };

type Responder = (sql: string, params?: unknown[]) => Record<string, unknown>[] | Error;
function fakeDb(responder: Responder) {
  const queries: { sql: string; params?: unknown[] }[] = [];
  const client: DbClient = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL)/.test(sql)) return { rows: [], rowCount: null };
      const r = responder(sql, params);
      if (r instanceof Error) throw r;
      return { rows: r, rowCount: r.length };
    },
    release: () => undefined,
  };
  return { db: { connect: async () => client }, queries, sqls: () => queries.map((q) => q.sql) };
}
const deps = { hash: vi.fn(async () => HASH), newPassword: () => PASSWORD };

describe("targets by id (web) use WHERE id", () => {
  it("reset, revoke and deactivate address the row by id", async () => {
    const f = fakeDb((sql) => (/RETURNING id/.test(sql) ? [{ id: EMP, active: true }] : []));
    await resetStaffPassword(f.db, actor, { id: EMP }, deps);
    await revokeStaffSessions(f.db, actor, { id: EMP });
    const writes = f.queries.filter((q) => /^UPDATE/.test(q.sql));
    expect(writes).toHaveLength(2);
    for (const w of writes) {
      expect(w.sql).toMatch(/WHERE id = \$1/);
      expect(w.params?.[0]).toBe(EMP);
    }
  });
});

describe("must_change_password", () => {
  const written = async (opts?: { mustChange?: boolean }) => {
    const f = fakeDb((sql) => (/RETURNING id/.test(sql) ? [{ id: EMP, active: true }] : []));
    await resetStaffPassword(f.db, actor, { id: EMP }, deps, opts);
    return f.queries.find((q) => /^UPDATE/.test(q.sql))!.sql;
  };
  it("a temporary password forces the change (default); a password the admin chose does not", async () => {
    expect(await written()).toMatch(/must_change_password = true/);
    expect(await written({ mustChange: false })).toMatch(/must_change_password = false, session_epoch = session_epoch \+ 1/);
  });
});

describe("audit row with the session's admin", () => {
  it("create: actor_role admin + actor_user_id; the password returned once, never the hash", async () => {
    const f = fakeDb((sql) => (/^INSERT INTO staff_users/.test(sql) ? [{ id: EMP }] : []));
    const result = await createStaffUser(f.db, actor, { email: "ana@x.co", displayName: "Ana", role: "employee" }, deps);
    expect(result).toEqual({ ok: true, id: EMP, password: PASSWORD });
    const audit = f.queries.find((q) => q.sql === INSERT_STAFF_AUDIT_BY_ADMIN_SQL)!;
    expect(audit.params).toEqual(["staff.user_created", EMP, JSON.stringify({ role: "employee" }), ADMIN]);
    expect(INSERT_STAFF_AUDIT_BY_ADMIN_SQL).toMatch(/'ok', 'admin'/);
    expect(f.sqls()).not.toContain(INSERT_STAFF_AUDIT_SQL);
    expect(JSON.stringify(result)).not.toContain("scrypt.");
  });

  it("create: refuses input that is not normalized or has invisible characters, before hashing or connecting", async () => {
    const f = fakeDb(() => [{ id: EMP }]);
    for (const input of [
      { email: "Ana@X.co", displayName: "Ana" },
      { email: "ana@x.co", displayName: "Ana\u202Enimda" },
      { email: "ana@x.co", displayName: " Ana " },
    ]) {
      await expect(createStaffUser(f.db, actor, { ...input, role: "employee" }, deps)).rejects.toThrow(/inválido/);
    }
    expect(f.queries).toEqual([]);
  });

  it("system actor keeps the script's audit statement", async () => {
    const f = fakeDb((sql) => (/RETURNING id/.test(sql) ? [{ id: EMP }] : []));
    await revokeStaffSessions(f.db, SYSTEM_ACTOR, { email: "ana@x.co" });
    expect(f.sqls()).toContain(INSERT_STAFF_AUDIT_SQL);
  });

  it("create: duplicate email ⇒ reason, rolled back", async () => {
    const dup = Object.assign(new Error("dup"), { code: "23505" });
    const f = fakeDb((sql) => (/^INSERT INTO staff_users/.test(sql) ? dup : []));
    const result = await createStaffUser(f.db, actor, { email: "a@x.co", displayName: "A", role: "admin" }, deps);
    expect(result).toEqual({ ok: false, reason: "duplicate_email" });
    expect(f.sqls().at(-1)).toBe("ROLLBACK");
  });
});

describe("setStaffActive", () => {
  const run = async (target: Record<string, unknown> | null, admins: string[], active = false, who = actor) => {
    const f = fakeDb((sql) => {
      if (sql === LOCK_ACTIVE_ADMINS_SQL) return admins.map((id) => ({ id }));
      if (/^SELECT id, role, active/.test(sql)) return target ? [target] : [];
      return [];
    });
    return { result: await setStaffActive(f.db, who, { id: String(target?.id ?? EMP) }, active), f };
  };

  it("an admin deactivating themselves ⇒ self, nothing written", async () => {
    const { result, f } = await run({ id: ADMIN, role: "admin", active: true }, [ADMIN, OTHER]);
    expect(result).toBe("self");
    expect(f.sqls().filter((s) => /^(UPDATE|INSERT)/.test(s))).toEqual([]);
    expect(f.sqls().at(-1)).toBe("COMMIT");
  });

  it("the last active admin ⇒ last_admin, nothing written", async () => {
    const { result, f } = await run({ id: OTHER, role: "admin", active: true }, [OTHER]);
    expect(result).toBe("last_admin");
    expect(f.sqls().filter((s) => /^(UPDATE|INSERT)/.test(s))).toEqual([]);
  });

  it("locks the active admins before the target (by id), then deactivates and audits with the actor", async () => {
    const { result, f } = await run({ id: EMP, role: "employee", active: true }, [ADMIN]);
    expect(result).toBe("done");
    const sqls = f.sqls();
    const target = sqls.findIndex((s) => /^SELECT id, role, active/.test(s));
    expect(sqls.indexOf(LOCK_ACTIVE_ADMINS_SQL)).toBeLessThan(target);
    expect(sqls[target]).toMatch(/WHERE id = \$1/);
    expect(sqls[target]).not.toBe(LOCK_STAFF_USER_SQL); // that one is by email
    expect(f.queries.find((q) => q.sql === INSERT_STAFF_AUDIT_BY_ADMIN_SQL)!.params).toEqual(["staff.user_deactivated", EMP, null, ADMIN]);
  });

  it("reactivate: no admin lock, no guard", async () => {
    const { result, f } = await run({ id: EMP, role: "employee", active: false }, [], true);
    expect(result).toBe("done");
    expect(f.sqls()).not.toContain(LOCK_ACTIVE_ADMINS_SQL);
  });
});

describe("listStaffUsers", () => {
  const row = {
    id: EMP, email: "ana@x.co", display_name: "Ana", role: "employee", active: true,
    must_change_password: true, last_login_at: null,
  };

  it("parses the rows and never carries a hash, even if the database sent one", async () => {
    const f = fakeDb(() => [{ ...row, password_hash: HASH }]);
    const users = await listStaffUsers(f.db);
    expect(users).toEqual([
      { id: EMP, email: "ana@x.co", displayName: "Ana", role: "employee", active: true, mustChangePassword: true, lastLoginAt: null },
    ]);
    expect(JSON.stringify(users)).not.toContain("scrypt.");
  });

  it("a missing field throws (no silent default)", async () => {
    const { active: _drop, ...missing } = row;
    const f = fakeDb(() => [missing]);
    await expect(listStaffUsers(f.db)).rejects.toThrow();
  });
});
