import { readFileSync } from "node:fs";
import path from "node:path";
import type { Pool } from "pg";

/**
 * M.10 — shared harness of the real-Postgres route suites
 * (`*.concurrency.pg.test.ts`). `createEmissionSchema`: the tables the
 * emission routes (`/api/invoices`, `/api/credit-notes`,
 * `/api/partial-credit-notes`, the two admin unblocks) read or write. One
 * definition, so the suites cannot drift from each other.
 *
 * Columns and CHECKs as production has them (SQL_T3_auditoria.sql,
 * SQL_T6_reconciliacion.sql, SQL_T8_identidad.sql, SQL_T11_estado_dian.sql,
 * SQL_C19_credit_note_claims.sql, SQL_P4_modo_pago.sql, SQL_P4_recibo_abono.sql, SQL_D_emision_directa.sql); only what those handlers touch. F.3 —
 * `app_settings` from the REAL `docs/sql/SQL_F_fecha_corte.sql` (row seeded, no
 * cutoff): `POST /api/invoices` reads it before the claim. Like
 * `sessionRequest.ts`, it imports nothing from `vitest` and is not collected
 * as a test (`include: ["src/**\/*.test.ts"]`).
 *
 * Drops and recreates `schema`; the pool's `search_path` must point at it.
 * `staff` are the people behind the test sessions (`attempt_by`, `emitted_by`,
 * `annulled_by` reference them).
 */
export async function createEmissionSchema(pool: Pool, schema: string, staff: ReadonlyArray<{ id: string; name: string }>): Promise<void> {
  if (!/^[a-z0-9_]+$/.test(schema)) throw new Error(`esquema de prueba inválido: ${schema}`);
  await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE; CREATE SCHEMA ${schema}`);
  await pool.query(`
    CREATE TABLE ${schema}.staff_users (id uuid PRIMARY KEY, display_name text NOT NULL);
    CREATE TABLE ${schema}.credentials_config (id int PRIMARY KEY, mode text NOT NULL, configured jsonb NOT NULL, updated_at timestamptz NOT NULL);
    CREATE TABLE ${schema}.catalog_mapping (id int PRIMARY KEY, payments jsonb, items jsonb, credit_note_document_type_id int);
    CREATE TABLE ${schema}.invoice_claims (
      consultation_id text PRIMARY KEY,
      status text NOT NULL CHECK (status IN ('pending', 'emitted', 'unknown', 'annulling', 'annulled')),
      idempotency_key text, invoice_id text,
      claimed_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, last_error text,
      attempt_started_at timestamptz NOT NULL DEFAULT now(), reconcile_checked_at timestamptz,
      reconcile_absent_count smallint NOT NULL DEFAULT 0, reconcile_first_absent_at timestamptz,
      attempt_by uuid REFERENCES ${schema}.staff_users (id));
    CREATE TABLE ${schema}.credit_note_claims (
      provet_credit_note_id text PRIMARY KEY, original_consultation_id text NOT NULL,
      siigo_invoice_id text NOT NULL, status text NOT NULL DEFAULT 'pending', siigo_credit_note_id text,
      dian_reason smallint NOT NULL, idempotency_key text NOT NULL,
      amount_cents bigint NOT NULL CHECK (amount_cents > 0),
      claimed_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, last_error text,
      attempt_by uuid REFERENCES ${schema}.staff_users (id));
    CREATE INDEX ON ${schema}.credit_note_claims (siigo_invoice_id);
    CREATE TABLE ${schema}.invoices (
      invoice_id text PRIMARY KEY, invoice_number text, cufe text NOT NULL DEFAULT '',
      status text NOT NULL CHECK (status IN ('Accepted', 'Draft', 'Rejected', 'Annulled')),
      consultation_id text NOT NULL, payment_method text NOT NULL DEFAULT '', observations text,
      emitted_at timestamptz NOT NULL, patient_name text, form_snapshot jsonb,
      created_at timestamptz NOT NULL DEFAULT now(), stamp_requested boolean,
      document_kind text CHECK (document_kind IN ('invoice', 'credit_note', 'partial_credit_note')),
      target_invoice_id text, dian_status_raw text CHECK (char_length(dian_status_raw) <= 50), dian_checked_at timestamptz,
      dian_errors text CHECK (char_length(dian_errors) <= 2000), dian_status_changed_at timestamptz,
      dian_check_count smallint NOT NULL DEFAULT 0 CHECK (dian_check_count >= 0),
      emitted_by uuid REFERENCES ${schema}.staff_users (id), annulled_by uuid REFERENCES ${schema}.staff_users (id));
    CREATE TABLE ${schema}.audit_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, occurred_at timestamptz NOT NULL DEFAULT now(),
      event text NOT NULL CHECK (length(event) <= 64 AND event ~ '^[a-z_]+(\\.[a-z_]+)+$'),
      outcome text NOT NULL CHECK (outcome IN ('ok', 'failed', 'uncertain', 'blocked')),
      actor_role text NOT NULL CHECK (actor_role IN ('admin', 'employee', 'anonymous', 'system')),
      http_status smallint, code text CHECK (length(code) <= 64),
      consultation_id text CHECK (length(consultation_id) <= 100), document_id text CHECK (length(document_id) <= 100),
      related_id text CHECK (length(related_id) <= 100), amount_cents bigint,
      detail jsonb CHECK (detail IS NULL OR (jsonb_typeof(detail) = 'object' AND pg_column_size(detail) <= 2048)),
      vercel_id text CHECK (length(vercel_id) <= 200), actor_user_id uuid);`);
  await ensureSupabaseRoles(pool);
  await pool.query(billingStartScript(schema));
  await pool.query(paymentModeScript(schema));
  await pool.query(transactionOf("docs/sql/SQL_P4_recibo_abono.sql", schema));
  await pool.query(directEmissionScript(schema));
  await pool.query(queueDismissalsScript(schema)); // Plan V · V3.3 — `POST /api/invoices` reads it before and after the claim
  // Plan D · D3b — the ONE departure from production: the switch defaults to on here, so the suites
  // written before it (E.4) keep testing the Vercel variable alone. The D3b cases set it explicitly
  // and check the script's own default (false) on a bare table.
  await pool.query(`ALTER TABLE ${schema}.catalog_mapping ALTER COLUMN direct_emission_enabled SET DEFAULT true`);
  for (const person of staff) {
    await pool.query(`INSERT INTO ${schema}.staff_users (id, display_name) VALUES ($1, $2)`, [person.id, person.name]);
  }
}

/**
 * The transaction of `docs/sql/SQL_F_fecha_corte.sql` (F.1), moved from `public`
 * to `schema`. One copy for every `.pg` suite that needs `app_settings`; throws
 * if the script loses its `BEGIN;`/`COMMIT;` lines instead of running nothing.
 */
export function billingStartScript(schema: string): string {
  return transactionOf("docs/sql/SQL_F_fecha_corte.sql", schema);
}

/**
 * P4/A2 T2 — the transaction of `docs/sql/SQL_P4_modo_pago.sql` (`catalog_mapping`
 * payment mode, `invoices.payment_mode` and its backfill), moved to `schema`.
 * Applied by `createEmissionSchema`, so every `.pg` suite runs on the columns
 * production has.
 */
export function paymentModeScript(schema: string): string {
  return transactionOf("docs/sql/SQL_P4_modo_pago.sql", schema);
}

/** Plan D · D3b — the transaction of `docs/sql/SQL_D_emision_directa.sql` (`catalog_mapping.direct_emission_enabled`), moved to `schema`. */
export function directEmissionScript(schema: string): string {
  return transactionOf("docs/sql/SQL_D_emision_directa.sql", schema);
}

/** C-12 — the transaction of `docs/sql/SQL_C12_catalogo_siigo.sql` (`siigo_catalog`), moved to `schema`. Needs `staff_users` there. */
export function siigoCatalogScript(schema: string): string {
  return transactionOf("docs/sql/SQL_C12_catalogo_siigo.sql", schema);
}

/** Plan V · V3.1 — the transaction of `docs/sql/SQL_V_descartes.sql` (`queue_dismissals`), moved to `schema`. Needs `staff_users` there. */
export function queueDismissalsScript(schema: string): string {
  return transactionOf("docs/sql/SQL_V_descartes.sql", schema);
}

function transactionOf(file: string, schema: string): string {
  const sql = readFileSync(path.resolve(process.cwd(), file), "utf8");
  const begin = sql.search(/^BEGIN;\r?$/m);
  const commit = sql.search(/^COMMIT;\r?$/m);
  if (begin < 0 || commit < begin) throw new Error(`${file} sin BEGIN;/COMMIT; propios`);
  return sql.slice(begin, commit + "COMMIT;".length).replaceAll("public.", `${schema}.`);
}

/**
 * Supabase's API roles (`anon`, `authenticated`), so a script's REVOKE runs
 * as in production. Roles are cluster-wide and the `.pg` suites run in
 * parallel: a role another worker created between the check and the CREATE
 * is not an error.
 */
export async function ensureSupabaseRoles(pool: Pool): Promise<void> {
  for (const role of ["anon", "authenticated"]) {
    await pool.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END $$`);
  }
}

/** Open `size` connections up front so a race is not serialised by connection setup. */
export async function warmPool(pool: Pool, size: number): Promise<void> {
  const clients = await Promise.all(Array.from({ length: size }, () => pool.connect()));
  clients.forEach((c) => c.release());
}

/**
 * Deterministic 0–1 generator (mulberry32) for the "random latency" cases: a
 * failing interleaving replays with the same seed instead of vanishing.
 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Audit events are written detached (`schedule`: no request scope in tests).
 * Waits up to 2 s for the latest row of `event` whose `column` is `value`
 * (and, if given, whose outcome is `outcome`: several requests of one
 * consultation finish in any order).
 */
export async function waitForAuditRow(
  pool: Pool,
  event: string,
  column: "consultation_id" | "related_id",
  value: string,
  outcome?: string,
): Promise<{ outcome: string; code: string | null; http_status: number | null } | null> {
  for (let i = 0; i < 50; i++) {
    const r = await pool.query<{ outcome: string; code: string | null; http_status: number | null }>(
      `SELECT outcome, code, http_status FROM audit_events
       WHERE event = $1 AND ${column} = $2 AND ($3::text IS NULL OR outcome = $3) ORDER BY id DESC LIMIT 1`,
      [event, value, outcome ?? null],
    );
    if (r.rows[0]) return r.rows[0];
    await new Promise((res) => setTimeout(res, 40));
  }
  return null;
}

/**
 * Wait until a request held in the fake Siigo is in flight (`inFlight()` reached
 * `count`). If the request settles first — it stopped before Siigo — fail with
 * its real answer instead of polling until the test timeout.
 */
export async function untilInFlight(inFlight: () => number, request: Promise<Response>, count = 1): Promise<void> {
  let settled = false;
  request.then(
    () => { settled = true; },
    () => { settled = true; },
  );
  while (inFlight() < count) {
    if (settled) {
      const res = await request;
      throw new Error(`la petición terminó antes de llegar a Siigo: ${res.status} ${await res.clone().text()}`);
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}
