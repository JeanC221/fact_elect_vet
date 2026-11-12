-- P4 — Modo de pago de la factura (contado | crédito con abono posterior).
-- Correr a mano en Supabase (SQL editor), una sola vez. Idempotente.
-- Defaults seguros: sin esta migración o con filas antiguas, la emisión sigue en `contado`.

ALTER TABLE public.catalog_mapping
  ADD COLUMN IF NOT EXISTS invoice_payment_mode text NOT NULL DEFAULT 'contado',
  ADD COLUMN IF NOT EXISTS credit_payment_type_id integer NULL;

ALTER TABLE public.catalog_mapping DROP CONSTRAINT IF EXISTS catalog_mapping_invoice_payment_mode_check;
ALTER TABLE public.catalog_mapping
  ADD CONSTRAINT catalog_mapping_invoice_payment_mode_check CHECK (invoice_payment_mode IN ('contado', 'credito'));

ALTER TABLE public.catalog_mapping DROP CONSTRAINT IF EXISTS catalog_mapping_credit_payment_type_id_check;
ALTER TABLE public.catalog_mapping
  ADD CONSTRAINT catalog_mapping_credit_payment_type_id_check CHECK (credit_payment_type_id IS NULL OR credit_payment_type_id > 0);
