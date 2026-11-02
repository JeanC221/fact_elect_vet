-- T6 (§8 de docs/AUDIT_REPORT.md) — invoice_claims: CHECK con 'annulling' y
-- columnas de la reconciliación de claims huérfanos.
-- Correr a mano en el SQL Editor de Supabase (proyecto fact-elect-vet).
--
-- DOS PARTES, cada una en su propia transacción y ejecutable sola:
--   Parte 1 — URGENTE e independiente de T6 (§8.1-B): el CHECK medido en
--             producción no admite 'annulling', así que TODA anulación completa
--             falla (ROLLBACK antes de Siigo). Correrla de inmediato, aunque T6
--             se aplace. Seleccionar desde «PARTE 1» hasta su V1 y ejecutar.
--   Parte 2 — columnas + índice de T6 (§8.2-A). Debe estar aplicada ANTES de
--             desplegar cualquier código que lea o escriba esas columnas (6.5+).
--             Hasta 6.5 la app no las nombra: un INSERT toma DEFAULT now()
--             (correcto), pero dos UPDATE las dejan VIEJAS: la re-adquisición
--             de un claim 'annulled' (ON CONFLICT … DO UPDATE) y emitted →
--             'annulling'. Por eso: correr la parte 2 junto con la parte 1 (hoy
--             no hay anulaciones) y desplegar 6.5 sin anulaciones en medio;
--             §H (6.1) fija la regla que 6.7 aplica a esas filas.
--             Aborta (sin cambiar nada) si encuentra un 'annulling' sin inicio
--             conocido: su único dato, claimed_at, es la hora de la EMISIÓN.
--
-- Idempotente: las dos partes se pueden correr varias veces con el mismo
-- resultado. En particular, el backfill de attempt_started_at solo rellena
-- valores NULL (que solo existen en la primera ejecución): una segunda
-- ejecución NO pisa el inicio de un intento que la app ya haya escrito.
-- No toca ninguna otra tabla, no borra filas, no lee datos personales.
--
-- lock_timeout: ALTER TABLE toma un bloqueo exclusivo (milisegundos sobre una
-- tabla de pocas filas). Si una emisión en curso lo retiene, la parte falla a
-- los 5 s en vez de dejar en cola a las demás peticiones; basta con repetirla.

-- ===========================================================================
-- PARTE 1 — CHECK de estado con los 5 valores de InvoiceClaimStatus
-- (src/services/invoiceClaims.ts). src/test/invoiceClaimsSchema.test.ts falla
-- si esta lista y el tipo dejan de coincidir.
-- ===========================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.invoice_claims
  DROP CONSTRAINT IF EXISTS invoice_claims_status_check,
  ADD CONSTRAINT invoice_claims_status_check
    CHECK (status IN ('pending', 'emitted', 'unknown', 'annulling', 'annulled'));

COMMIT;

-- V1 (solo lectura): exactamente 1 fila, invoice_claims_status_check, cuya
-- definición contiene los 5 estados (Postgres la muestra como
-- «status = ANY (ARRAY['pending'::text, …, 'annulled'::text])»).
SELECT conname, pg_get_constraintdef(oid) AS definicion
FROM pg_constraint
WHERE conrelid = 'public.invoice_claims'::regclass AND contype = 'c'
ORDER BY conname;

-- ===========================================================================
-- PARTE 2 — columnas e índice de la reconciliación (§8.2-A.2, §8.2-B)
--   attempt_started_at        inicio del intento en curso (emisión o
--                             anulación). claimed_at no sirve: acquireAnnulmentClaim
--                             no lo toca, y una anulación de una factura de hace
--                             meses parecería «vieja» (§8.1, «Por qué hace falta DDL»).
--   reconcile_checked_at      último escaneo; también el lease de 5 min (§8.2-B).
--   reconcile_absent_count    escaneos completos seguidos sin la marca (P6).
--   reconcile_first_absent_at primer escaneo «ausente» de esa racha (P6).
-- ===========================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Sin DEFAULT al crearla: con DEFAULT now() las filas existentes recibirían la
-- hora de este script en vez de la de su intento.
ALTER TABLE public.invoice_claims
  ADD COLUMN IF NOT EXISTS attempt_started_at        timestamptz,
  ADD COLUMN IF NOT EXISTS reconcile_checked_at      timestamptz,
  ADD COLUMN IF NOT EXISTS reconcile_absent_count    smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reconcile_first_absent_at timestamptz;

-- Un 'annulling' sin inicio conocido solo existe si se corrió la parte 1, se
-- empezó una anulación y luego la parte 2. Rellenarlo con claimed_at (la
-- emisión) anclaría la búsqueda de su NC a la fecha equivocada y podría
-- «probar» ausente una NC que existe. Se aborta: Jean resuelve ese claim a
-- mano (panel de Emisiones Bloqueadas) y vuelve a correr la parte 2.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.invoice_claims
    WHERE status = 'annulling' AND attempt_started_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Hay claims annulling sin attempt_started_at; resolverlos antes de la parte 2 (ver encabezado).';
  END IF;
END
$$;

-- Backfill: el único inicio conocido de las filas viejas es claimed_at
-- (NOT NULL). Solo los NULL: en una segunda ejecución no hay ninguno.
UPDATE public.invoice_claims
SET attempt_started_at = claimed_at
WHERE attempt_started_at IS NULL;

ALTER TABLE public.invoice_claims
  ALTER COLUMN attempt_started_at SET DEFAULT now(),
  ALTER COLUMN attempt_started_at SET NOT NULL;

-- Filtro de candidatos de la pasada (§8.2-C.1): estado no terminal + intento
-- más viejo que N. El orden (reconcile_checked_at NULLS FIRST, límite 10) y la
-- exclusión de 'annulling' con last_error se resuelven sobre ese puñado de
-- filas. Parcial: los emitted/annulled (casi todas las filas) no entran.
CREATE INDEX IF NOT EXISTS invoice_claims_reconcile_idx
  ON public.invoice_claims (attempt_started_at)
  WHERE status IN ('pending', 'unknown', 'annulling');

COMMIT;

-- ---------------------------------------------------------------------------
-- Verificación (solo lectura, sin datos personales). Esperado entre paréntesis.
-- ---------------------------------------------------------------------------

-- V2: 11 columnas — las 7 de antes + attempt_started_at (timestamptz, NO,
-- now()), reconcile_checked_at (YES), reconcile_absent_count (smallint, NO, 0),
-- reconcile_first_absent_at (YES).
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'invoice_claims'
ORDER BY ordinal_position;

-- V3: el índice parcial (1 fila; definición con «WHERE status = ANY (…)»
-- sobre 'pending', 'unknown', 'annulling').
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'invoice_claims'
ORDER BY indexname;

-- V4: conteos por estado; en las filas anteriores a este script
-- attempt_started_at = claimed_at (difiere = 0) y nada reconciliado aún
-- (con_chequeo = 0, ausentes = 0) hasta que se despliegue 6.5+. Antes de 6.5,
-- difiere > 0 en 'pending'/'unknown' = claim 'annulled' re-adquirido con el
-- inicio viejo; cualquier fila 'annulling' antes de 6.5 tiene el inicio de la
-- EMISIÓN. Ambos casos: anotarlos en el registro de 6.2 (§H 6.1).
SELECT status,
       count(*)                                                  AS filas,
       count(*) FILTER (WHERE attempt_started_at <> claimed_at)  AS difiere,
       count(*) FILTER (WHERE reconcile_checked_at IS NOT NULL)  AS con_chequeo,
       count(*) FILTER (WHERE reconcile_absent_count > 0)        AS ausentes
FROM public.invoice_claims
GROUP BY status
ORDER BY status;
