import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";
import { ensureSupabaseRoles, queueDismissalsScript } from "@/test/pgRouteHarness";

/**
 * Plan V · V3.1 — the REAL `docs/sql/SQL_V_descartes.sql` on a real Postgres
 * (`TEST_PG_URL=postgres://… npx vitest run queueDismissalsDdl.pg`); skipped
 * otherwise. Runs in a throwaway schema with its own `staff_users`.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tv31_queue_dismissals";
const pool = url ? new Pool({ connectionString: url, max: 4, options: `-c search_path=${SCHEMA}` }) : undefined;
const ANDREA = "00000000-0000-4000-8000-00000000000a";
const JEAN = "00000000-0000-4000-8000-00000000000b";
const KEY = "11260000123";

async function rejects(sql: string, params: unknown[], code: string): Promise<void> {
  await expect(pool!.query(sql, params)).rejects.toMatchObject({ code });
}

describe.skipIf(!url)("SQL_V_descartes.sql on Postgres (V3.1)", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    await pool!.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await pool!.query(`CREATE TABLE ${SCHEMA}.staff_users (id uuid PRIMARY KEY, display_name text NOT NULL)`);
    await pool!.query(`INSERT INTO ${SCHEMA}.staff_users VALUES ($1, 'Andrea'), ($2, 'Jean')`, [ANDREA, JEAN]);
    await ensureSupabaseRoles(pool!);
    await pool!.query(queueDismissalsScript(SCHEMA));
  });
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it("is idempotent: a second run changes nothing and keeps the rows", async () => {
    await pool!.query(`INSERT INTO queue_dismissals (document_key, dismissed_by) VALUES ($1, $2)`, ["11260000999", ANDREA]);
    await pool!.query(queueDismissalsScript(SCHEMA));
    const { rows } = await pool!.query(`SELECT count(*)::int AS n FROM queue_dismissals`);
    expect(rows[0].n).toBe(1);
    await pool!.query(`DELETE FROM queue_dismissals`);
  });

  it("accepts a dismissal with its author and the server's time", async () => {
    const { rows } = await pool!.query(
      `INSERT INTO queue_dismissals (document_key, dismissed_by) VALUES ($1, $2) RETURNING dismissed_at, restored_at, restored_by`,
      [KEY, ANDREA],
    );
    expect(rows[0].dismissed_at).toBeInstanceOf(Date);
    expect(rows[0].restored_at).toBeNull();
    expect(rows[0].restored_by).toBeNull();
  });

  it("keeps one row per invoice: a second dismissal of the same key is a unique violation", async () => {
    await rejects(`INSERT INTO queue_dismissals (document_key, dismissed_by) VALUES ($1, $2)`, [KEY, JEAN], "23505");
  });

  it("restores and dismisses again on the same row", async () => {
    await pool!.query(`UPDATE queue_dismissals SET restored_at = now(), restored_by = $2 WHERE document_key = $1`, [KEY, JEAN]);
    await pool!.query(
      `UPDATE queue_dismissals SET dismissed_by = $2, dismissed_at = now(), restored_at = NULL, restored_by = NULL WHERE document_key = $1`,
      [KEY, ANDREA],
    );
    const { rows } = await pool!.query(`SELECT dismissed_by, restored_at FROM queue_dismissals WHERE document_key = $1`, [KEY]);
    expect(rows[0]).toEqual({ dismissed_by: ANDREA, restored_at: null });
  });

  it.each(["1126000012", "112600001234", "borrador-9", "consulta-9", "12345", "1126000012a", ""])(
    "rejects a non-emittable key %j (check violation)",
    async (key) => {
      await rejects(`INSERT INTO queue_dismissals (document_key, dismissed_by) VALUES ($1, $2)`, [key, ANDREA], "23514");
    },
  );

  it("requires the author and a real staff user", async () => {
    await rejects(`INSERT INTO queue_dismissals (document_key) VALUES ($1)`, ["11260000124"], "23502");
    await rejects(
      `INSERT INTO queue_dismissals (document_key, dismissed_by) VALUES ($1, $2)`,
      ["11260000124", "00000000-0000-4000-8000-0000000000ff"],
      "23503",
    );
  });

  it("restored_at and restored_by go together, and a restore never precedes the dismissal", async () => {
    await rejects(`UPDATE queue_dismissals SET restored_at = now() WHERE document_key = $1`, [KEY], "23514");
    await rejects(`UPDATE queue_dismissals SET restored_by = $2 WHERE document_key = $1`, [KEY, JEAN], "23514");
    await rejects(
      `UPDATE queue_dismissals SET restored_at = dismissed_at - interval '1 second', restored_by = $2 WHERE document_key = $1`,
      [KEY, JEAN],
      "23514",
    );
  });

  it("does not let a staff user with a dismissal be deleted (who dismissed is never lost)", async () => {
    await rejects(`DELETE FROM staff_users WHERE id = $1`, [ANDREA], "23503");
  });

  it("has RLS on, no policies, and no privileges for anon/authenticated", async () => {
    const { rows } = await pool!.query(
      `SELECT c.relrowsecurity,
              (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname = $1 AND p.tablename = 'queue_dismissals') AS policies,
              has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS anon,
              has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS authenticated
       FROM pg_class c WHERE c.oid = $2::regclass`,
      [SCHEMA, `${SCHEMA}.queue_dismissals`],
    );
    expect(rows[0]).toEqual({ relrowsecurity: true, policies: 0, anon: false, authenticated: false });
  });
});
