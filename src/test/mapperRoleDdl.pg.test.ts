import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Rol «mapper» — el `docs/sql/SQL_M_rol_mapeo.sql` REAL sobre un Postgres real
 * (`TEST_PG_URL=postgres://… npx vitest run mapperRoleDdl.pg`); se salta sin él. Parte de las dos tablas con sus
 * CHECK originales sin nombre (como los dejaron SQL_T8_identidad.sql y SQL_T3_auditoria.sql) y comprueba que la
 * migración los encuentra por su definición, los amplía y es idempotente.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tm_mapper_role";
const pool = url ? new Pool({ connectionString: url, max: 2, options: `-c search_path=${SCHEMA}` }) : undefined;

function migration(): string {
  const sql = readFileSync(path.resolve(process.cwd(), "docs/sql/SQL_M_rol_mapeo.sql"), "utf8");
  const begin = sql.search(/^BEGIN;\r?$/m);
  const commit = sql.search(/^COMMIT;\r?$/m);
  if (begin < 0 || commit < begin) throw new Error("SQL_M_rol_mapeo.sql sin BEGIN;/COMMIT; propios");
  return sql.slice(begin, commit + "COMMIT;".length).replaceAll("public.", `${SCHEMA}.`);
}

const insertUser = (role: string) =>
  pool!.query(`INSERT INTO staff_users (email, role) VALUES ($1, $2)`, [`${role}-${Math.random()}@x.co`, role]);
const insertAudit = (role: string) =>
  pool!.query(`INSERT INTO audit_events (event, actor_role) VALUES ('auth.login', $1)`, [role]);

describe.skipIf(!url)("SQL_M_rol_mapeo.sql on Postgres", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    await pool!.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await pool!.query(`CREATE TABLE ${SCHEMA}.staff_users (id serial PRIMARY KEY, email text NOT NULL, role text NOT NULL CHECK (role IN ('admin', 'employee')))`);
    await pool!.query(`CREATE TABLE ${SCHEMA}.audit_events (id serial PRIMARY KEY, event text NOT NULL,
      actor_role text NOT NULL
                  CHECK (actor_role IN ('admin', 'employee', 'anonymous', 'system')))`);
    await insertUser("admin");
    await insertUser("employee");
    await insertAudit("system");
  });
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it("antes: ninguna de las dos tablas admite 'mapper'", async () => {
    await expect(insertUser("mapper")).rejects.toMatchObject({ code: "23514" });
    await expect(insertAudit("mapper")).rejects.toMatchObject({ code: "23514" });
  });

  it("después: las dos lo admiten, y un rol desconocido sigue rechazado", async () => {
    await pool!.query(migration());
    await insertUser("mapper");
    await insertAudit("mapper");
    await expect(insertUser("superadmin")).rejects.toMatchObject({ code: "23514" });
    await expect(insertAudit("superadmin")).rejects.toMatchObject({ code: "23514" });
  });

  it("conserva las filas que ya había y deja un solo CHECK de rol por tabla", async () => {
    const users = await pool!.query(`SELECT role FROM staff_users ORDER BY id`);
    expect(users.rows.map((r) => r.role)).toEqual(["admin", "employee", "mapper"]);
    const checks = await pool!.query(
      `SELECT conrelid::regclass::text AS tbl, conname FROM pg_constraint
       WHERE contype = 'c' AND connamespace = $1::regnamespace ORDER BY 1`,
      [SCHEMA],
    );
    expect(checks.rows).toEqual([
      { tbl: "audit_events", conname: "audit_events_actor_role_check" },
      { tbl: "staff_users", conname: "staff_users_role_check" },
    ]);
  });

  it("es idempotente: correrla otra vez no falla ni cambia nada", async () => {
    await pool!.query(migration());
    await insertUser("mapper");
    const { rows } = await pool!.query(`SELECT count(*)::int AS n FROM staff_users`);
    expect(rows[0].n).toBe(4);
  });
});
