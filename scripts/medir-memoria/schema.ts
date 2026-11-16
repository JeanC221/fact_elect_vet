// Esquema local para medir-memoria: tablas del harness .pg + los SQL reales de docs/sql/ (solo Postgres local, nunca producción).
import { Pool } from "pg";
import { readFileSync } from "node:fs";
import { createEmissionSchema } from "../../src/test/pgRouteHarness";
const pool = new Pool({ connectionString: process.env.U });
(async () => {
  await pool.query("CREATE ROLE anon NOLOGIN").catch(() => {});
  await pool.query("CREATE ROLE authenticated NOLOGIN").catch(() => {});
  await createEmissionSchema(pool, "public", []);
  await pool.query("DROP TABLE public.staff_users CASCADE");
  await pool.query("CREATE TABLE IF NOT EXISTS login_rate_limits (email_hash text primary key, failures int not null default 0, locked_until bigint)");
  for (const f of ["SQL_T3_rol_respaldo", "SQL_T3_auditoria", "SQL_T5_cola", "SQL_T8_identidad", "SQL_T6_reconciliacion", "SQL_T11_estado_dian", "SQL_T9_ciudad_responsabilidad", "SQL_C12_catalogo_siigo", "SQL_C19_credit_note_claims", "SQL_P4_modo_pago", "SQL_P4_recibo_abono", "SQL_D_emision_directa"]) {
    try { await pool.query(readFileSync(new URL(`../../docs/sql/${f}.sql`, `file://${__filename}`), "utf8")); console.log("ok", f); }
    catch (e) { console.log("ERR", f, (e as Error).message); await pool.query("ROLLBACK").catch(() => {}); }
  }
  await pool.query("ALTER TABLE catalog_mapping ALTER COLUMN direct_emission_enabled SET DEFAULT false"); // D3b: undo the .pg harness's default, as in production
  await pool.query("ALTER TABLE login_rate_limits ADD COLUMN IF NOT EXISTS attempts jsonb NOT NULL DEFAULT '[]'::jsonb");
  await pool.end();
})();
