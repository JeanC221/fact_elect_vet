-- P4/A2 (docs/PLAN_A2_FACTURA_CREDITO.md; decisión B de Jean, 2026-11-16) — «Recibo hecho»:
-- quién y cuándo marcó que el recibo de caja de abono de una factura a crédito ya se
-- hizo en Siigo Nube. Solo apaga el aviso del Historial; no toca Siigo ni la DIAN.
-- Correr a mano en el SQL Editor de Supabase (proyecto fact-elect-vet) ANTES de
-- mergear: el listado de GET /api/invoice-history nombra estas columnas y, sin
-- ellas, responde 503 (la emisión y las anulaciones no las leen).
--
-- Aditiva e idempotente (IF NOT EXISTS). El código anterior ignora las columnas.
-- Reversión: ALTER TABLE ... DROP COLUMN (solo después de revertir el código).
-- src/test/creditReceiptSchema.test.ts vigila la forma.

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS receipt_confirmed_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS receipt_confirmed_by uuid NULL REFERENCES public.staff_users (id);

COMMIT;

-- Verificación (debe devolver 2 filas):
-- SELECT column_name, data_type FROM information_schema.columns
--  WHERE table_schema = 'public' AND table_name = 'invoices'
--    AND column_name IN ('receipt_confirmed_at', 'receipt_confirmed_by');
