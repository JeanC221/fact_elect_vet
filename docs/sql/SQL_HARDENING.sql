-- HARDENING (2026-11-20) — ya APLICADO a mano en Supabase (proyecto fact-elect-vet).
-- Este archivo documenta lo que se corrió; es idempotente y se puede volver a correr.
-- No cambia el comportamiento de la app: entra por DATABASE_URL con un rol que se
-- salta RLS, y el respaldo usa backup_reader (sus SELECT no se tocan).
--
-- 1. anon y authenticated tenían todos los privilegios (incluido TRUNCATE) en las 6
--    tablas creadas antes de T3: eran los permisos por defecto de Supabase. RLS sin
--    políticas ya los bloqueaba por la API REST; esto quita además el permiso.
REVOKE ALL ON TABLE
  public.invoices,
  public.invoice_claims,
  public.credit_note_claims,
  public.catalog_mapping,
  public.credentials_config,
  public.login_rate_limits
FROM anon, authenticated;

-- 2. Las tablas futuras que cree `postgres` no heredan esos privilegios.
--    (Las que cree supabase_admin sí; la app no usa ese rol.)
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;

-- 3. Índice duplicado: idx_invoices_consultation y invoices_consultation_id_idx eran
--    idénticos (btree (consultation_id)). Se conserva el segundo, que es el de
--    docs/sql/SQL_T5_cola.sql.
DROP INDEX IF EXISTS public.idx_invoices_consultation;

-- Verificación: ambas deben devolver 0 filas / solo los índices esperados.
--   SELECT grantee, table_name, privilege_type
--   FROM information_schema.role_table_grants
--   WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated');
--
--   SELECT indexname FROM pg_indexes
--   WHERE schemaname = 'public' AND tablename = 'invoices';
--   -- invoices_consultation_id_idx, invoices_dian_refresh_idx, invoices_pkey
--
-- Reversión (no debería hacer falta):
--   GRANT ALL ON TABLE public.<tabla> TO anon, authenticated;
--   CREATE INDEX idx_invoices_consultation ON public.invoices (consultation_id);
