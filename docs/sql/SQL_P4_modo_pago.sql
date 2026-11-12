-- P4/A2 (docs/PLAN_A2_FACTURA_CREDITO.md §2.2) — forma de pago de la factura:
-- `contado` (forma de pago de Provet, como hoy) o `credito` (vence el día de la
-- factura; el abono se registra después en Siigo Nube). Correr a mano en el SQL
-- Editor de Supabase (proyecto fact-elect-vet) ANTES de mergear T2: el SELECT de
-- src/app/api/catalog-mapping/route.ts nombra estas columnas y, sin ellas,
-- GET /api/catalog-mapping responde 503.
--
-- Aditiva e idempotente (IF NOT EXISTS, DROP/ADD CONSTRAINT). El código anterior
-- ignora las columnas nuevas, así que correrla antes del despliegue es inocuo.
-- Reversión: ALTER TABLE ... DROP COLUMN (solo después de revertir el código).
--
-- src/test/paymentModeSchema.test.ts falla si las listas de los CHECK dejan de
-- coincidir con el esquema Zod (`invoicePaymentMode` de catalogMapping.ts).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. catalog_mapping: modo de la clínica. Default 'contado' = el comportamiento
--    de hoy. El id de la forma de crédito sale del catálogo sincronizado de Siigo
--    (/v1/payment-types?document_type=FV); NULL = sin configurar.
ALTER TABLE public.catalog_mapping
  ADD COLUMN IF NOT EXISTS invoice_payment_mode text NOT NULL DEFAULT 'contado',
  ADD COLUMN IF NOT EXISTS credit_payment_type_id integer NULL;

ALTER TABLE public.catalog_mapping
  DROP CONSTRAINT IF EXISTS catalog_mapping_invoice_payment_mode_check,
  ADD CONSTRAINT catalog_mapping_invoice_payment_mode_check
    CHECK (invoice_payment_mode IN ('contado', 'credito')),
  DROP CONSTRAINT IF EXISTS catalog_mapping_credit_payment_type_id_check,
  ADD CONSTRAINT catalog_mapping_credit_payment_type_id_check
    CHECK (credit_payment_type_id IS NULL OR credit_payment_type_id > 0);

-- 2. invoices: modo con el que se emitió cada factura. SIN DEFAULT a propósito
--    (§4 del plan): NULL = "no se sabe", y la NC de una factura en NULL se
--    bloquea (T4). Un default 'contado' convertiría un escritor con bug en un
--    contado falso. Las NC (credit_note, partial_credit_note) quedan en NULL.
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS payment_mode text NULL;

ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_payment_mode_check,
  ADD CONSTRAINT invoices_payment_mode_check
    CHECK (payment_mode IS NULL OR payment_mode IN ('contado', 'credito'));

-- 3. Relleno. Cierto por construcción: antes de A2 no existía el modo crédito.
--    Se corre DOS veces: con esta migración y otra vez después de desplegar T3
--    (cubre las facturas escritas entre ambas). En la segunda corrida, cambiar a
--    mano el instante por el del despliegue de T3. Válido SOLO mientras el modo
--    guardado en catalog_mapping sea 'contado' (T7 aún sin desplegar).
--    Las filas con document_kind NULL (anteriores a T11 y sin evidencia para
--    clasificarlas) no se tocan: quedan en NULL y su NC se bloqueará como
--    "modo desconocido". La V-consulta de abajo las cuenta.
--    2.ª corrida: 2026-11-12, instante 2026-11-12 11:33:00-05 (deploy de T3
--    READY 16:32:24Z): 0 filas actualizadas, 0 facturas sin modo.
UPDATE public.invoices
SET payment_mode = 'contado'
WHERE payment_mode IS NULL
  AND document_kind = 'invoice'
  AND created_at < timestamptz '2026-11-12 23:59:59-05';

-- V-consulta (solo lectura): columnas nuevas.
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND ((table_name = 'catalog_mapping' AND column_name IN ('invoice_payment_mode', 'credit_payment_type_id'))
    OR (table_name = 'invoices' AND column_name = 'payment_mode'))
ORDER BY table_name, column_name;

-- V-consulta (solo lectura): filas sin modo, por tipo de documento. Antes de
-- mergear T4, la fila document_kind = 'invoice' debe dar 0.
SELECT document_kind, count(*) AS sin_modo
FROM public.invoices
WHERE payment_mode IS NULL
GROUP BY document_kind
ORDER BY document_kind NULLS FIRST;

COMMIT;
