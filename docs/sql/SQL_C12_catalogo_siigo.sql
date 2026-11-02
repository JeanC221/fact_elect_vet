-- C-12 — último catálogo de Siigo sincronizado, guardado en el servidor.
-- Correr a mano en el SQL Editor de Supabase (proyecto fact-elect-vet).
-- Debe estar aplicada ANTES de desplegar el código que lee/escribe
-- /api/catalogs: sin la tabla, GET /api/catalogs responde 503 (cada PC cae a su
-- copia local con aviso) y POST /api/catalogs/sync responde 503 (no guarda).
--
-- Qué hace (una sola transacción):
--   1. Tabla nueva siigo_catalog con UNA sola fila (id = 1, CHECK). Guarda el
--      último «Sincronizar catálogos» de un admin: productos, formas de pago,
--      tipos de comprobante y vendedores, SOLO los campos que la app usa
--      (ver src/mappers/siigoCatalogSnapshot.ts). Sin correos ni cédulas de
--      vendedores. `version` sube en 1 con cada sincronización y es el ETag de
--      GET /api/catalogs: los PCs no bajan el catálogo si no cambió.
--   2. Siembra la fila id = 1 con version 0 y listas vacías (= «nunca
--      sincronizado»). La app solo hace UPDATE (nunca INSERT).
--   3. RLS sin políticas + REVOKE a anon/authenticated, como el resto de las
--      tablas de public (SQL_F_fecha_corte.sql, SQL_T5_cola.sql).
--
-- Idempotente: CREATE … IF NOT EXISTS, INSERT … ON CONFLICT DO NOTHING (una
-- segunda ejecución NO borra un catálogo ya sincronizado). Tabla nueva: no
-- bloquea ninguna tabla existente; se puede correr en horario de atención.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.siigo_catalog (
  id             int         PRIMARY KEY CHECK (id = 1),
  version        int         NOT NULL DEFAULT 0 CHECK (version >= 0),
  products       jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(products) = 'array'),
  payment_types  jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(payment_types) = 'array'),
  document_types jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(document_types) = 'array'),
  sellers        jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(sellers) = 'array'),
  synced_at      timestamptz,
  synced_by      uuid        REFERENCES public.staff_users (id) ON DELETE SET NULL
);

INSERT INTO public.siigo_catalog (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.siigo_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.siigo_catalog FROM anon, authenticated;

COMMIT;

-- ---------------------------------------------------------------------------
-- Verificación (solo lectura, sin datos personales). Esperado entre paréntesis.
-- ---------------------------------------------------------------------------

-- V1: 9 columnas — id, version (integer, NO, 0), products / payment_types /
-- document_types / sellers (jsonb, NO, '[]'), synced_at (timestamptz, YES),
-- synced_by (uuid, YES).
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'siigo_catalog'
ORDER BY ordinal_position;

-- V2: restricciones (1 PK, 1 FK a staff_users ON DELETE SET NULL, CHECK id = 1,
-- CHECK version >= 0 y 4 CHECK jsonb_typeof = 'array').
SELECT conname, contype, pg_get_constraintdef(oid) AS definicion
FROM pg_constraint
WHERE conrelid = 'public.siigo_catalog'::regclass
ORDER BY contype, conname;

-- V3: una sola fila, id = 1 (la primera vez: version 0, synced_at NULL, listas vacías).
SELECT id, version, synced_at, synced_by IS NOT NULL AS tiene_autor,
       jsonb_array_length(products) AS productos,
       jsonb_array_length(payment_types) AS formas_de_pago,
       jsonb_array_length(document_types) AS comprobantes,
       jsonb_array_length(sellers) AS vendedores
FROM public.siigo_catalog;

-- V4: RLS activa (t) y sin privilegios para anon/authenticated (0 filas).
SELECT relrowsecurity FROM pg_class WHERE oid = 'public.siigo_catalog'::regclass;
SELECT grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND table_name = 'siigo_catalog'
  AND grantee IN ('anon', 'authenticated');

-- V5 (después del primer «Sincronizar catálogos» en producción): tamaño real
-- del snapshot en bytes (texto JSON) y almacenado (comprimido por TOAST).
SELECT version,
       octet_length(products::text)       AS bytes_productos,
       octet_length(payment_types::text) + octet_length(document_types::text) + octet_length(sellers::text) AS bytes_resto,
       pg_column_size(products)           AS bytes_productos_en_disco
FROM public.siigo_catalog;
