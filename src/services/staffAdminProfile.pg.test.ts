import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { createStaffUser } from "@/services/staffAdmin";
import { readEmailLockouts, renameStaffUser, unlockStaffLogin } from "@/services/staffAdminProfile";
import { LOCK_RATE_LIMIT_ROW_SQL, rateLimitKey, reserveLoginAttempt } from "@/services/loginRateLimitStore";
import { SYSTEM_ACTOR, type StaffActor } from "@/mappers/staffAdminRules";

/**
 * UP1 — «Quitar bloqueo» and «Editar nombre» against a real Postgres
 * (`TEST_PG_URL=postgres://… npx vitest run staffAdminProfile.pg`); skipped
 * otherwise. The login is the real one: `reserveLoginAttempt` runs on this
 * pool (it is installed as the app's `getPool()` singleton).
 *
 * What matters: the login locks IP then email (§13.2-D.3); the unlock holds
 * only the email row. A login holding it makes the unlock wait at most the
 * `lock_timeout` of `TX_SETUP_SQL` (never hang), no deadlock, and the IP row —
 * the whole clinic's — is never touched.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tup1_staff_profile";
const pool = url ? new Pool({ connectionString: url, max: 16, idleTimeoutMillis: 0, options: `-c search_path=${SCHEMA}` }) : undefined;
const HASH = "scrypt.131072.8.1.c2FsdA.ZGVyaXZlZA";
const deps = { hash: async () => HASH, newPassword: () => "Abcd-Efgh-Jkmn-Pqrs-Tuvw" };
const EMAIL = "ana@clinica.co";
const IP = "190.0.2.10";

let adminId = "";
let empId = "";
let admin: StaffActor = SYSTEM_ACTOR;

const rowOf = async (kind: "email" | "ip", value: string) => {
  const { hash } = await rateLimitKey(kind, value);
  return (await pool!.query("SELECT kind, attempts, locked_until FROM login_rate_limits WHERE email_hash = $1", [hash])).rows[0];
};
const audits = async (event: string) =>
  (await pool!.query("SELECT actor_role, actor_user_id, related_id, detail FROM audit_events WHERE event = $1 ORDER BY id", [event])).rows;
async function lockOut(email: string, ip: string) {
  for (let i = 0; i < 5; i++) expect((await reserveLoginAttempt(email, ip)).allowed).toBe(true);
  expect((await reserveLoginAttempt(email, ip)).allowed).toBe(false);
}
/** A login's transaction stopped halfway: IP then email locked, exactly as `reserveLoginAttempt` does. */
async function holdLoginLocks(email: string, ip: string) {
  const client = await pool!.connect();
  await client.query("BEGIN");
  for (const key of [await rateLimitKey("ip", ip), await rateLimitKey("email", email)]) {
    await client.query(LOCK_RATE_LIMIT_ROW_SQL, [key.hash, key.kind]);
  }
  return { commit: async () => { await client.query("COMMIT"); client.release(); } };
}

describe.skipIf(!url)("UP1 unlock and rename (Postgres)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    vi.stubEnv("JWT_SECRET", "test-secret-of-at-least-16-chars");
    globalThis.__pgPool = pool;
    await pool!.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await pool!.query(`CREATE TABLE staff_users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text NOT NULL UNIQUE CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
      display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
      role text NOT NULL CHECK (role IN ('admin', 'employee')),
      password_hash text NOT NULL,
      active boolean NOT NULL DEFAULT true,
      must_change_password boolean NOT NULL DEFAULT true,
      session_epoch integer NOT NULL DEFAULT 0 CHECK (session_epoch >= 0),
      last_login_at timestamptz)`);
    await pool!.query(`CREATE TABLE audit_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      event text NOT NULL, outcome text NOT NULL,
      actor_role text NOT NULL CHECK (actor_role IN ('admin', 'employee', 'anonymous', 'system')),
      related_id text, detail jsonb, actor_user_id uuid)`);
    // The production columns the store relies on (`SQL_T8_identidad.sql` §3 and the original table).
    await pool!.query(`CREATE TABLE login_rate_limits (
      email_hash text PRIMARY KEY,
      attempts jsonb NOT NULL DEFAULT '[]'::jsonb,
      locked_until bigint,
      kind text NOT NULL DEFAULT 'email' CHECK (kind IN ('email', 'ip')),
      updated_at timestamptz NOT NULL DEFAULT now())`);
    await Promise.all(Array.from({ length: 16 }, () => pool!.query("SELECT 1")));
  });
  beforeEach(async () => {
    await pool!.query("TRUNCATE staff_users, audit_events, login_rate_limits");
    const a = await createStaffUser(pool!, SYSTEM_ACTOR, { email: "admin@clinica.co", displayName: "Admin", role: "admin" }, deps);
    const e = await createStaffUser(pool!, SYSTEM_ACTOR, { email: EMAIL, displayName: "Ana", role: "employee" }, deps);
    if (!a.ok || !e.ok) throw new Error("seed");
    adminId = a.id;
    empId = e.id;
    admin = { kind: "admin", userId: adminId };
  });
  afterAll(async () => {
    globalThis.__pgPool = undefined;
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it("a locked-out account can log in right after «Quitar bloqueo»; the IP row keeps its attempts", async () => {
    await lockOut(EMAIL, IP);
    expect((await readEmailLockouts(pool!, [EMAIL])).get(EMAIL)).toBeGreaterThan(Date.now());
    const ipBefore = await rowOf("ip", IP);

    expect(await unlockStaffLogin(pool!, admin, { id: empId })).toEqual({ ok: true, id: empId, cleared: true });
    expect(await rowOf("email", EMAIL)).toBeUndefined();
    expect(await rowOf("ip", IP)).toEqual(ipBefore);
    expect((await readEmailLockouts(pool!, [EMAIL])).get(EMAIL)).toBeNull();
    expect((await reserveLoginAttempt(EMAIL, IP)).allowed).toBe(true);
    expect(await audits("staff.lockout_cleared")).toEqual([
      { actor_role: "admin", actor_user_id: adminId, related_id: empId, detail: null },
    ]);
  });

  it("a login holding IP→email: the unlock waits for it, then deletes; no deadlock, IP row intact", async () => {
    await lockOut(EMAIL, IP);
    const held = await holdLoginLocks(EMAIL, IP);
    const unlock = unlockStaffLogin(pool!, admin, { id: empId });
    await new Promise((r) => setTimeout(r, 300));
    await held.commit();
    expect(await unlock).toEqual({ ok: true, id: empId, cleared: true });
    expect(await rowOf("ip", IP)).toBeDefined();
  });

  it("a login that never lets go: the unlock fails by lock_timeout (≈5 s), not hung, and changes nothing", async () => {
    await lockOut(EMAIL, IP);
    const held = await holdLoginLocks(EMAIL, IP);
    const started = Date.now();
    try {
      await expect(unlockStaffLogin(pool!, admin, { id: empId })).rejects.toMatchObject({ code: "55P03" });
      expect(Date.now() - started).toBeLessThan(8_000);
    } finally {
      await held.commit();
    }
    expect((await rowOf("email", EMAIL)).locked_until).not.toBeNull();
    expect(await audits("staff.lockout_cleared")).toEqual([]);
  });

  it("unlocks racing real logins from the same IP: every call settles, no deadlock (×10)", async () => {
    // The login never throws (it fails open/closed and logs): a deadlock there shows only in the log.
    const log = vi.spyOn(console, "error");
    for (let round = 0; round < 10; round++) {
      const results = await Promise.allSettled([
        ...Array.from({ length: 6 }, () => reserveLoginAttempt(EMAIL, IP)),
        unlockStaffLogin(pool!, admin, { id: empId }),
        ...Array.from({ length: 3 }, () => reserveLoginAttempt("otro@clinica.co", IP)),
        unlockStaffLogin(pool!, admin, { id: empId }),
      ]);
      expect(results.filter((r) => r.status === "rejected")).toEqual([]);
    }
    expect(log.mock.calls.filter(([msg]) => String(msg).startsWith("[loginRateLimit]"))).toEqual([]);
    log.mockRestore();
    expect(await rowOf("ip", IP)).toBeDefined();
  });

  it("two «Quitar bloqueo» in a row, and two at once, never fail; each is audited", async () => {
    await lockOut(EMAIL, IP);
    expect(await unlockStaffLogin(pool!, admin, { id: empId })).toMatchObject({ ok: true, cleared: true });
    expect(await unlockStaffLogin(pool!, admin, { id: empId })).toMatchObject({ ok: true, cleared: false });
    await lockOut(EMAIL, IP);
    const both = await Promise.all([unlockStaffLogin(pool!, admin, { id: empId }), unlockStaffLogin(pool!, admin, { id: empId })]);
    expect(both.map((r) => r.ok)).toEqual([true, true]);
    expect(both.filter((r) => r.ok && r.cleared)).toHaveLength(1);
    expect(await audits("staff.lockout_cleared")).toHaveLength(4);
  });

  it("unknown id ⇒ not_found, nothing deleted or audited", async () => {
    await lockOut(EMAIL, IP);
    expect(await unlockStaffLogin(pool!, admin, { id: "00000000-0000-4000-8000-000000000000" })).toEqual({ ok: false, reason: "not_found" });
    expect(await rowOf("email", EMAIL)).toBeDefined();
    expect(await audits("staff.lockout_cleared")).toEqual([]);
  });

  it("rename changes only display_name and audits without the name", async () => {
    const before = (await pool!.query("SELECT * FROM staff_users WHERE id = $1", [empId])).rows[0];
    expect(await renameStaffUser(pool!, admin, { id: empId }, " Ana María ")).toEqual({ ok: true, id: empId, changed: true });
    const after = (await pool!.query("SELECT * FROM staff_users WHERE id = $1", [empId])).rows[0];
    expect(after).toEqual({ ...before, display_name: "Ana María" });
    const rows = await audits("staff.name_changed");
    expect(rows).toEqual([{ actor_role: "admin", actor_user_id: adminId, related_id: empId, detail: null }]);
    expect(await renameStaffUser(pool!, admin, { id: empId }, "Ana María")).toMatchObject({ changed: false });
    expect(await audits("staff.name_changed")).toHaveLength(1);
  });
});
