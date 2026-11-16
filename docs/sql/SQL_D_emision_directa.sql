-- Plan D · D3b (docs/PLAN_FACTURAR_DIRECTO.md §2.2) — interruptor de Ajustes
-- «Facturar directo desde la cola». Correr a mano en el SQL Editor de Supabase
-- (proyecto fact-elect-vet) ANTES de mergear D3b: el SELECT de
-- src/app/api/catalog-mapping/route.ts y el de POST /api/invoices nombran esta
-- columna y, sin ella, GET /api/catalog-mapping responde 503 y la emisión 503.
--
-- Encendido efectivo = DIRECT_EMISSION_ENABLED=true (Vercel) Y esta columna en
-- true. Default false: correr la migración no enciende nada. Solo la cambia un
-- admin desde Ajustes → Mapeo (PUT /api/catalog-mapping, auditado).
--
-- Aditiva e idempotente (IF NOT EXISTS). El código anterior ignora la columna,
-- así que correrla antes del despliegue es inocuo.
-- Reversión: ALTER TABLE ... DROP COLUMN (solo después de revertir el código).

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.catalog_mapping
  ADD COLUMN IF NOT EXISTS direct_emission_enabled boolean NOT NULL DEFAULT false;

-- V-consulta (solo lectura): la columna y su valor guardado (debe dar false).
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'catalog_mapping' AND column_name = 'direct_emission_enabled';

SELECT id, direct_emission_enabled FROM public.catalog_mapping;

COMMIT;
