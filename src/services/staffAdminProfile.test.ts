import { beforeAll, describe, expect, it, vi } from "vitest";
import { hmacBase64Url } from "@/services/jwt";
import { readEmailLockouts, renameStaffUser, unlockStaffLogin } from "@/services/staffAdminProfile";
import { clearEmailLockout } from "@/services/loginRateLimitClear";
import { INSERT_STAFF_AUDIT_BY_ADMIN_SQL } from "@/services/staffAdminSql";
import type { DbClient } from "@/services/staffAdmin";
import type { StaffActor } from "@/mappers/staffAdminRules";

/**
 * UP1 (`docs/PLAN_USUARIOS_PULIDO.md`) — «Quitar bloqueo» and «Editar nombre»
 * against a scripted fake database. The real locks and the login's IP→email
 * order are pinned by `staffAdminProfile.pg.test.ts`.
 */
const ADMIN = "0a0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
const EMP = "9e0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
const EMAIL = "ana@clinica.co";
const actor: StaffActor = { kind: "admin", userId: ADMIN };

beforeAll(() => {
  vi.stubEnv("JWT_SECRET", "test-secret-of-at-least-16-chars");
});

type Responder = (sql: string, params?: unknown[]) => { rows: Record<string, unknown>[]; rowCount?: number } | Error;
function fakeDb(responder: Responder) {
  const queries: { sql: string; params?: unknown[] }[] = [];
  let connects = 0;
  const client: DbClient = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL)/.test(sql)) return { rows: [], rowCount: null };
      const r = responder(sql, params);
      if (r instanceof Error) throw r;
      return { rows: r.rows, rowCount: r.rowCount ?? r.rows.length };
    },
    release: () => undefined,
  };
  const db = { connect: async () => { connects++; return client; } };
  return { db, queries, sqls: () => queries.map((q) => q.sql), connects: () => connects };
}

const emailHash = (email: string) => hmacBase64Url(`rl:email:${email}`);

describe("clearEmailLockout", () => {
  it("deletes only the email row, by the login's own key (normalized email)", async () => {
    const f = fakeDb(() => ({ rows: [], rowCount: 1 }));
    const client = await f.db.connect();
    expect(await clearEmailLockout(client, "  Ana@Clinica.CO ")).toBe(true);
    const [del] = f.queries;
    expect(del.sql).toMatch(/^DELETE FROM login_rate_limits/);
    expect(del.sql).toMatch(/kind = 'email'/);
    expect(del.params).toEqual([await emailHash(EMAIL)]);
    expect(f.sqls().join("\n")).not.toMatch(/'ip'/);
  });

  it("no row ⇒ false, not an error", async () => {
    const f = fakeDb(() => ({ rows: [], rowCount: 0 }));
    expect(await clearEmailLockout(await f.db.connect(), EMAIL)).toBe(false);
  });
});

describe("unlockStaffLogin", () => {
  const withUser = (deleted: number): Responder => (sql) => {
    if (/^SELECT id, email FROM staff_users/.test(sql)) return { rows: [{ id: EMP, email: EMAIL }] };
    if (/^DELETE FROM login_rate_limits/.test(sql)) return { rows: [], rowCount: deleted };
    return { rows: [] };
  };

  it("finds the email by id, deletes its row and audits staff.lockout_cleared with the session's admin", async () => {
    const f = fakeDb(withUser(1));
    expect(await unlockStaffLogin(f.db, actor, { id: EMP })).toEqual({ ok: true, id: EMP, cleared: true });
    const sqls = f.sqls();
    expect(sqls[0]).toBe("BEGIN");
    expect(sqls.at(-1)).toBe("COMMIT");
    const find = f.queries.find((q) => /^SELECT id, email FROM staff_users/.test(q.sql))!;
    expect(find.sql).toMatch(/WHERE id = \$1/);
    expect(find.params).toEqual([EMP]);
    const deletes = f.queries.filter((q) => /^DELETE/.test(q.sql));
    expect(deletes).toHaveLength(1);
    expect(deletes[0].params).toEqual([await emailHash(EMAIL)]);
    const audit = f.queries.find((q) => q.sql === INSERT_STAFF_AUDIT_BY_ADMIN_SQL)!;
    expect(audit.params).toEqual(["staff.lockout_cleared", EMP, null, ADMIN]);
    expect(JSON.stringify(audit.params)).not.toMatch(/ana|clinica/i);
  });

  it("no row to delete ⇒ idempotent success, still audited", async () => {
    const f = fakeDb(withUser(0));
    expect(await unlockStaffLogin(f.db, actor, { id: EMP })).toEqual({ ok: true, id: EMP, cleared: false });
    expect(f.queries.filter((q) => q.sql === INSERT_STAFF_AUDIT_BY_ADMIN_SQL)).toHaveLength(1);
  });

  it("unknown id ⇒ not_found: nothing deleted, nothing audited", async () => {
    const f = fakeDb(() => ({ rows: [] }));
    expect(await unlockStaffLogin(f.db, actor, { id: EMP })).toEqual({ ok: false, reason: "not_found" });
    expect(f.sqls().some((s) => /^(DELETE|INSERT)/.test(s))).toBe(false);
  });

  it("a row without an email fails loudly and rolls back", async () => {
    const f = fakeDb((sql) => (/^SELECT id, email/.test(sql) ? { rows: [{ id: EMP, email: null }] } : { rows: [] }));
    await expect(unlockStaffLogin(f.db, actor, { id: EMP })).rejects.toThrow();
    expect(f.sqls()).toContain("ROLLBACK");
    expect(f.sqls().some((s) => /^DELETE/.test(s))).toBe(false);
  });
});

describe("renameStaffUser", () => {
  const withName = (current: string): Responder => (sql) => {
    if (/^SELECT id, display_name FROM staff_users/.test(sql)) return { rows: [{ id: EMP, display_name: current }] };
    return { rows: [] };
  };

  it.each([
    ["empty", ""],
    ["blank", "   "],
    ["81 code points", "a".repeat(81)],
    ["bidi override", "Ana‮Z"],
    ["control char", "Ana\u0000"],
    ["zero width", "An​a"],
  ])("invalid name (%s) ⇒ invalid_name, the database is not touched", async (_label, name) => {
    const f = fakeDb(withName("Ana"));
    expect(await renameStaffUser(f.db, actor, { id: EMP }, name)).toEqual({ ok: false, reason: "invalid_name" });
    expect(f.connects()).toBe(0);
  });

  it("changes only display_name (trimmed), under a row lock, and audits without the name", async () => {
    const f = fakeDb(withName("Ana"));
    expect(await renameStaffUser(f.db, actor, { id: EMP }, "  Ana María  ")).toEqual({ ok: true, id: EMP, changed: true });
    const lock = f.queries.find((q) => /^SELECT id, display_name/.test(q.sql))!;
    expect(lock.sql).toMatch(/FOR UPDATE/);
    const update = f.queries.find((q) => /^UPDATE/.test(q.sql))!;
    expect(update.sql).toMatch(/^UPDATE staff_users SET display_name = \$2\nWHERE id = \$1$/);
    expect(update.params).toEqual([EMP, "Ana María"]);
    const audit = f.queries.find((q) => q.sql === INSERT_STAFF_AUDIT_BY_ADMIN_SQL)!;
    expect(audit.params).toEqual(["staff.name_changed", EMP, null, ADMIN]);
    expect(JSON.stringify(audit.params)).not.toMatch(/Ana/);
  });

  it("80 code points (emoji count as one) is accepted", async () => {
    const f = fakeDb(withName("Ana"));
    expect((await renameStaffUser(f.db, actor, { id: EMP }, "🐾".repeat(80))).ok).toBe(true);
  });

  it("same name ⇒ changed: false, no UPDATE, no audit", async () => {
    const f = fakeDb(withName("Ana María"));
    expect(await renameStaffUser(f.db, actor, { id: EMP }, "Ana María ")).toEqual({ ok: true, id: EMP, changed: false });
    expect(f.sqls().some((s) => /^(UPDATE|INSERT)/.test(s))).toBe(false);
  });

  it("unknown id ⇒ not_found", async () => {
    const f = fakeDb(() => ({ rows: [] }));
    expect(await renameStaffUser(f.db, actor, { id: EMP }, "Ana")).toEqual({ ok: false, reason: "not_found" });
    expect(f.sqls().some((s) => /^(UPDATE|INSERT)/.test(s))).toBe(false);
  });
});

describe("readEmailLockouts", () => {
  const NOW = 1_800_000_000_000;

  it("lockedUntil only while it is in the future; every asked email has an entry", async () => {
    const locked = await emailHash("ana@clinica.co");
    const expired = await emailHash("luis@clinica.co");
    const f = fakeDb((sql) =>
      /^SELECT email_hash, locked_until FROM login_rate_limits/.test(sql)
        ? { rows: [{ email_hash: locked, locked_until: String(NOW + 60_000) }, { email_hash: expired, locked_until: String(NOW - 1) }] }
        : { rows: [] },
    );
    const out = await readEmailLockouts(f.db, ["ana@clinica.co", "luis@clinica.co", "eva@clinica.co"], NOW);
    expect([...out.entries()]).toEqual([
      ["ana@clinica.co", NOW + 60_000],
      ["luis@clinica.co", null],
      ["eva@clinica.co", null],
    ]);
    const read = f.queries.find((q) => /^SELECT email_hash/.test(q.sql))!;
    expect(read.sql).toMatch(/kind = 'email'/);
  });

  it("no emails ⇒ no query", async () => {
    const f = fakeDb(() => ({ rows: [] }));
    expect((await readEmailLockouts(f.db, [], NOW)).size).toBe(0);
    expect(f.connects()).toBe(0);
  });

  it("an unreadable locked_until fails loudly (never «not locked»)", async () => {
    const hash = await emailHash(EMAIL);
    const f = fakeDb(() => ({ rows: [{ email_hash: hash, locked_until: "soon" }] }));
    await expect(readEmailLockouts(f.db, [EMAIL], NOW)).rejects.toThrow();
  });
});
