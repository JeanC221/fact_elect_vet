import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { createStaffUser, setStaffActive } from "@/services/staffAdmin";
import { deleteStaffUser } from "@/services/staffAdminDelete";
import { SYSTEM_ACTOR, type StaffActor } from "@/mappers/staffAdminRules";

/**
 * U1 — the deactivation guards against a real Postgres
 * (`TEST_PG_URL=postgres://… npx vitest run staffAdmin.pg`); skipped otherwise.
 * Throwaway schema with the `staff_users` of `SQL_T8_identidad.sql` and the
 * `audit_events` columns the service writes.
 *
 * The race that matters: two admins deactivated at the same time (two
 * browsers, or the panel and the script) must never leave 0 active admins.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tu1_staff_admin";
const pool = url ? new Pool({ connectionString: url, max: 12, idleTimeoutMillis: 0, options: `-c search_path=${SCHEMA}` }) : undefined;
const HASH = "scrypt.131072.8.1.c2FsdA.ZGVyaXZlZA";
const deps = { hash: async () => HASH, newPassword: () => "Abcd-Efgh-Jkmn-Pqrs-Tuvw" };

async function seed(role: "admin" | "employee" | "mapper", n: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const r = await createStaffUser(pool!, SYSTEM_ACTOR, { email: `${role}${i}@x.co`, displayName: `${role} ${i}`, role }, deps);
    if (!r.ok) throw new Error("seed");
    ids.push(r.id);
  }
  return ids;
}
const activeAdmins = async () =>
  Number((await pool!.query("SELECT count(*) AS n FROM staff_users WHERE role = 'admin' AND active")).rows[0].n);
const audits = async (event: string) =>
  (await pool!.query("SELECT actor_role, actor_user_id, related_id FROM audit_events WHERE event = $1", [event])).rows;

describe.skipIf(!url)("staff admin guards (Postgres)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    await pool!.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await pool!.query(`CREATE TABLE staff_users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text NOT NULL UNIQUE CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
      display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
      role text NOT NULL CHECK (role IN ('admin', 'employee', 'mapper')),
      password_hash text NOT NULL,
      active boolean NOT NULL DEFAULT true,
      must_change_password boolean NOT NULL DEFAULT true,
      session_epoch integer NOT NULL DEFAULT 0 CHECK (session_epoch >= 0),
      last_login_at timestamptz)`);
    await pool!.query(`CREATE TABLE audit_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      event text NOT NULL, outcome text NOT NULL,
      actor_role text NOT NULL CHECK (actor_role IN ('admin', 'employee', 'anonymous', 'system')),
      related_id text, detail jsonb, actor_user_id uuid REFERENCES staff_users (id) ON DELETE SET NULL)`);
    // As in SQL_T8_identidad.sql: `emitted_by` is a plain FK (NO ACTION), so a person who emitted cannot be deleted.
    await pool!.query(`CREATE TABLE claim_stub (id serial PRIMARY KEY, emitted_by uuid REFERENCES staff_users (id))`);
    // Warm the connections so the racers really start together.
    await Promise.all(Array.from({ length: 12 }, () => pool!.query("SELECT 1")));
  });
  beforeEach(async () => {
    await pool!.query("TRUNCATE staff_users, audit_events, claim_stub");
  });
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it("two admins deactivated concurrently: exactly one goes, one active admin remains (×25)", async () => {
    for (let round = 0; round < 25; round++) {
      await pool!.query("TRUNCATE staff_users, audit_events, claim_stub");
      const [a, b] = await seed("admin", 2);
      const results = await Promise.all([
        setStaffActive(pool!, SYSTEM_ACTOR, { id: a }, false),
        setStaffActive(pool!, { kind: "admin", userId: a }, { id: b }, false),
      ]);
      expect([...results].sort(), `round ${round}`).toEqual(["done", "last_admin"]);
      expect(await activeAdmins()).toBe(1);
      expect(await audits("staff.user_deactivated")).toHaveLength(1);
    }
  });

  it("three admins, three concurrent deactivations (panel and script mixed): two go, one stays", async () => {
    const ids = await seed("admin", 3);
    const actors: StaffActor[] = [SYSTEM_ACTOR, { kind: "admin", userId: ids[2] }, { kind: "admin", userId: ids[0] }];
    const results = await Promise.all(ids.map((id, i) => setStaffActive(pool!, actors[i], { id }, false)));
    expect(results.filter((r) => r === "done")).toHaveLength(2);
    expect(results.filter((r) => r === "last_admin")).toHaveLength(1);
    expect(await activeAdmins()).toBe(1);
  });

  it("an admin cannot deactivate themselves; the last admin cannot be deactivated; employees can", async () => {
    const [a, b] = await seed("admin", 2);
    const [e] = await seed("employee", 1);
    expect(await setStaffActive(pool!, { kind: "admin", userId: a }, { id: a }, false)).toBe("self");
    expect(await setStaffActive(pool!, { kind: "admin", userId: a }, { id: e }, false)).toBe("done");
    expect(await setStaffActive(pool!, { kind: "admin", userId: a }, { id: b }, false)).toBe("done");
    expect(await setStaffActive(pool!, SYSTEM_ACTOR, { id: a }, false)).toBe("last_admin");
    expect(await activeAdmins()).toBe(1);

    const rows = await audits("staff.user_deactivated");
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r).toMatchObject({ actor_role: "admin", actor_user_id: a });
    const epoch = await pool!.query("SELECT session_epoch FROM staff_users WHERE id = $1", [e]);
    expect(epoch.rows[0].session_epoch).toBe(1);
  });

  it("a deactivation racing a reactivation never ends with 0 admins", async () => {
    const [a, b] = await seed("admin", 2);
    await setStaffActive(pool!, SYSTEM_ACTOR, { id: b }, false);
    const results = await Promise.all([
      setStaffActive(pool!, SYSTEM_ACTOR, { id: a }, false),
      setStaffActive(pool!, SYSTEM_ACTOR, { id: b }, true),
    ]);
    expect(results[1]).toBe("done");
    expect(await activeAdmins()).toBeGreaterThanOrEqual(1);
  });

  describe("deleteStaffUser", () => {
    const exists = async (id: string) => (await pool!.query("SELECT 1 FROM staff_users WHERE id = $1", [id])).rowCount === 1;

    it("una cuenta sin historial se elimina y queda el evento; sus entradas viejas pierden el id pero no el evento", async () => {
      const [boss] = await seed("admin", 1);
      const [rec] = await seed("employee", 1);
      await pool!.query("INSERT INTO audit_events (event, outcome, actor_role, actor_user_id) VALUES ('auth.login', 'ok', 'employee', $1)", [rec]);
      expect(await deleteStaffUser(pool!, { kind: "admin", userId: boss }, { id: rec })).toBe("done");
      expect(await exists(rec)).toBe(false);
      expect(await audits("staff.user_deleted")).toEqual([{ actor_role: "admin", actor_user_id: boss, related_id: rec }]);
      const login = await pool!.query("SELECT actor_user_id FROM audit_events WHERE event = 'auth.login'");
      expect(login.rows).toEqual([{ actor_user_id: null }]);
    });

    it("recepción con catálogo también se elimina", async () => {
      const [boss] = await seed("admin", 1);
      const [m] = await seed("mapper", 1);
      expect(await deleteStaffUser(pool!, { kind: "admin", userId: boss }, { id: m })).toBe("done");
      expect(await exists(m)).toBe(false);
    });

    it("quien ya emitió no se elimina: has_history, la cuenta sigue y no queda evento de eliminación", async () => {
      const [boss] = await seed("admin", 1);
      const [rec] = await seed("employee", 1);
      await pool!.query("INSERT INTO claim_stub (emitted_by) VALUES ($1)", [rec]);
      expect(await deleteStaffUser(pool!, { kind: "admin", userId: boss }, { id: rec })).toBe("has_history");
      expect(await exists(rec)).toBe(true);
      expect(await audits("staff.user_deleted")).toEqual([]);
    });

    it("una cuenta de administración no se elimina, ni la propia", async () => {
      const [a, b] = await seed("admin", 2);
      expect(await deleteStaffUser(pool!, { kind: "admin", userId: a }, { id: b })).toBe("admin");
      expect(await deleteStaffUser(pool!, { kind: "admin", userId: a }, { id: a })).toBe("admin");
      expect(await exists(a)).toBe(true);
      expect(await exists(b)).toBe(true);
    });

    it("un id que no existe ⇒ not_found; dos eliminaciones a la vez de la misma cuenta ⇒ una sola gana", async () => {
      const [boss] = await seed("admin", 1);
      const [rec] = await seed("employee", 1);
      expect(await deleteStaffUser(pool!, { kind: "admin", userId: boss }, { id: "00000000-0000-4000-8000-0000000000ff" })).toBe("not_found");
      const results = await Promise.all([
        deleteStaffUser(pool!, { kind: "admin", userId: boss }, { id: rec }),
        deleteStaffUser(pool!, { kind: "admin", userId: boss }, { id: rec }),
      ]);
      expect([...results].sort()).toEqual(["done", "not_found"]);
      expect(await audits("staff.user_deleted")).toHaveLength(1);
    });
  });
});
