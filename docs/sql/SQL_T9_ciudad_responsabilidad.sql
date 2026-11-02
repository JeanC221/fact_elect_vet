-- T9 (§11 de docs/AUDIT_REPORT.md) — catalog_mapping: valores por defecto de
-- ciudad y responsabilidad fiscal del cliente, microtarea 9.9. Correr a mano en
-- el SQL Editor de Supabase (proyecto fact-elect-vet). Debe estar aplicado ANTES
-- de desplegar el código de src/app/api/catalog-mapping/route.ts: su SELECT
-- nombra estas columnas y, sin ellas, GET /api/catalog-mapping responde 503.
--
-- Solo agrega dos columnas NULL a public.catalog_mapping. No reescribe filas, no
-- borra nada. NULL = sin configurar (la 9.10 bloquea la emisión con mensaje en
-- vez de inventar una ciudad). Los valores válidos los valida el esquema Zod
-- (listas cerradas de src/mappers/customerFiscalCatalog.ts), no la base.
--
-- Idempotente (IF NOT EXISTS). Reversión: ALTER TABLE ... DROP COLUMN (solo
-- después de revertir el código).

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.catalog_mapping
  ADD COLUMN IF NOT EXISTS default_city text NULL,
  ADD COLUMN IF NOT EXISTS default_fiscal_responsibility text NULL;

-- V-consulta (solo lectura): ambas columnas existen.
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'catalog_mapping'
  AND column_name IN ('default_city', 'default_fiscal_responsibility')
ORDER BY column_name;

COMMIT;
