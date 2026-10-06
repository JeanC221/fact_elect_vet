-- T11 (§10 de docs/AUDIT_REPORT.md) — invoices: columnas del seguimiento del
-- estado DIAN. Correr a mano en el SQL Editor de Supabase (proyecto
-- fact-elect-vet), microtarea 11.2. Debe estar aplicado ANTES de desplegar
-- cualquier código que lea o escriba estas columnas (11.6+).
--
-- Solo toca public.invoices. NO cambia invoice_claims, credit_note_claims (solo
-- se LEEN para el backfill) ni el CHECK de invoices.status: 'Rejected' ya es un
-- valor válido (§10.1-A, medido).
--
-- Columnas (§10.2-A):
--   stamp_requested         qué pidió la app (stamp.send). NULL = desconocido:
--                           SIN backfill (no hay evidencia de qué se pidió), así
--                           que las filas viejas nunca son candidatas al
--                           refresco (§10.1-B caso 1, pregunta 8 de §10.5).
--   document_kind           'invoice' | 'credit_note' | 'partial_credit_note'.
--                           NULL = legado sin evidencia.
--   target_invoice_id       NC: la factura que anula / acredita.
--   dian_status_raw         último stamp.status crudo o 'absent' (≤ 50).
--   dian_checked_at         última consulta (y lease del refresco, 11.7).
--   dian_check_count        consultas hechas (calendario de §10.1-E).
--   dian_status_changed_at  última transición escrita por el refresco.
--   dian_errors             texto de /stamp/errors, saneado (≤ 2.000). Puede
--                           llevar datos del cliente: vive solo aquí.
--
-- Backfill SOLO de document_kind / target_invoice_id, y solo donde hay
-- evidencia (§10.2-A). Cada UPDATE exige document_kind IS NULL: una segunda
-- ejecución no pisa nada, ni lo que la app escriba desde 11.6.
--
-- Idempotente: dos ejecuciones dejan el mismo resultado. No borra filas ni
-- columnas. Las V-consultas del final son de solo lectura y sin datos
-- personales (solo conteos y metadatos).
--
-- lock_timeout: ALTER TABLE toma un bloqueo exclusivo (milisegundos sobre una
-- tabla de pocas filas). Si una emisión en curso lo retiene, el script falla a
-- los 5 s sin cambiar nada en vez de dejar en cola las demás peticiones; basta
-- con repetirlo.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- Sin DEFAULT salvo el contador: un DEFAULT en stamp_requested o document_kind
-- inventaría un dato para las filas existentes.
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS stamp_requested        boolean,
  ADD COLUMN IF NOT EXISTS document_kind          text,
  ADD COLUMN IF NOT EXISTS target_invoice_id      text,
  ADD COLUMN IF NOT EXISTS dian_status_raw        text,
  ADD COLUMN IF NOT EXISTS dian_checked_at        timestamptz,
  ADD COLUMN IF NOT EXISTS dian_check_count       smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dian_status_changed_at timestamptz,
  ADD COLUMN IF NOT EXISTS dian_errors            text;

-- CHECK con nombre, reemplazables (DROP IF EXISTS + ADD): idempotentes.
-- src/test/invoicesDianSchema.test.ts falla si la lista de document_kind cambia
-- sin cambiar el test.
ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_document_kind_check,
  ADD CONSTRAINT invoices_document_kind_check
    CHECK (document_kind IN ('invoice', 'credit_note', 'partial_credit_note')),
  DROP CONSTRAINT IF EXISTS invoices_dian_status_raw_check,
  ADD CONSTRAINT invoices_dian_status_raw_check
    CHECK (char_length(dian_status_raw) <= 50),
  DROP CONSTRAINT IF EXISTS invoices_dian_errors_check,
  ADD CONSTRAINT invoices_dian_errors_check
    CHECK (char_length(dian_errors) <= 2000),
  DROP CONSTRAINT IF EXISTS invoices_dian_check_count_check,
  ADD CONSTRAINT invoices_dian_check_count_check
    CHECK (dian_check_count >= 0);

-- Orden: primero la evidencia de los claims (backfills 1 y 2), después el texto
-- de observations (3 y 4). observations de una factura viene del formulario /
-- de Siigo (stamp.observations): si por azar empezara como la marca de una NC,
-- el claim ya la habrá clasificado y el guard IS NULL la protege.

-- Backfill 1 — NC parcial: el id es el siigo_credit_note_id de un claim de NC
-- parcial; ese claim guarda la factura acreditada (siigo_invoice_id, NOT NULL).
UPDATE public.invoices i
SET document_kind = 'partial_credit_note',
    target_invoice_id = n.siigo_invoice_id
FROM public.credit_note_claims n
WHERE n.siigo_credit_note_id = i.invoice_id
  AND i.document_kind IS NULL;

-- Backfill 2 — factura: el id es el invoice_id de un claim 'emitted' o
-- 'annulling' (la anulación en curso o no aceptada conserva el id de la
-- factura original, invoiceClaims.ts). NO 'annulled' (markClaimAnnulled lo
-- reescribe con el id de la NC) ni 'pending'/'unknown' (aún sin documento
-- probado, o el de una NC ambigua).
UPDATE public.invoices i
SET document_kind = 'invoice'
FROM public.invoice_claims c
WHERE c.status IN ('emitted', 'annulling')
  AND c.invoice_id = i.invoice_id
  AND i.document_kind IS NULL;

-- Backfill 3 — NC total: la única marca es el texto que escribe
-- buildAnnulmentHistory (src/mappers/invoiceHistory.ts):
-- «Nota crédito que anula <id de la factura>». Comparación exacta del prefijo
-- (no LIKE: «_» y «%» serían comodines) y un id sin espacios.
UPDATE public.invoices
SET document_kind = 'credit_note',
    target_invoice_id = substr(observations, char_length('Nota crédito que anula ') + 1)
WHERE left(observations, char_length('Nota crédito que anula ')) = 'Nota crédito que anula '
  AND substr(observations, char_length('Nota crédito que anula ') + 1) ~ '^[^[:space:]]+$'
  AND document_kind IS NULL;

-- Backfill 4 — factura ya anulada: su claim 'annulled' apunta a la NC, no a
-- ella. Se exige el enlace en los DOS sentidos, ambos escritos por
-- buildAnnulmentHistory: la NC dice «que anula <factura>» (backfill 3) y la
-- factura dice «Anulada vía nota crédito <NC>».
UPDATE public.invoices i
SET document_kind = 'invoice'
FROM public.invoices nc
WHERE nc.document_kind = 'credit_note'
  AND nc.target_invoice_id = i.invoice_id
  AND i.observations = 'Anulada vía nota crédito ' || nc.invoice_id
  AND i.document_kind IS NULL;

-- Candidatos del refresco (§10.2-E): envío pedido y estado no final, los menos
-- consultados primero. Parcial: Accepted/Annulled y stamp_requested NULL/false
-- (casi todas las filas) no entran.
CREATE INDEX IF NOT EXISTS invoices_dian_refresh_idx
  ON public.invoices (dian_checked_at NULLS FIRST)
  WHERE stamp_requested AND status IN ('Draft', 'Rejected');

COMMIT;

-- ---------------------------------------------------------------------------
-- Verificación (solo lectura, sin datos personales). Esperado entre paréntesis.
-- ---------------------------------------------------------------------------

-- V1: 19 columnas — las 11 de antes + stamp_requested (boolean, YES),
-- document_kind (text, YES), target_invoice_id (text, YES), dian_status_raw
-- (text, YES), dian_checked_at (timestamptz, YES), dian_check_count (smallint,
-- NO, 0), dian_status_changed_at (timestamptz, YES), dian_errors (text, YES).
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'invoices'
ORDER BY ordinal_position;

-- V2: los CHECK de invoices — el de status sin cambios (4 valores) + los 4
-- nuevos: invoices_document_kind_check (3 valores), invoices_dian_status_raw_check,
-- invoices_dian_errors_check, invoices_dian_check_count_check.
SELECT conname, pg_get_constraintdef(oid) AS definicion
FROM pg_constraint
WHERE conrelid = 'public.invoices'::regclass AND contype = 'c'
ORDER BY conname;

-- V3: invoices_dian_refresh_idx (1 fila; definición con «dian_checked_at NULLS
-- FIRST» y «WHERE (stamp_requested AND (status = ANY (…'Draft'…'Rejected'…)))»).
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'invoices'
ORDER BY indexname;

-- V4: recuento por tipo, estado y envío pedido. Con lo medido el 2026-10-06
-- (§10.1-B: 6 filas Draft de sandbox, 4 con claim 'emitted', 2 sin claim):
-- invoice/Draft/NULL = 4, NULL/Draft/NULL = 2; con_destino = 0; nada consultado
-- aún (con_chequeo = 0). stamp_requested siempre NULL hasta que se despliegue 11.6.
SELECT document_kind,
       status,
       stamp_requested,
       count(*)                                                 AS filas,
       count(*) FILTER (WHERE target_invoice_id IS NOT NULL)    AS con_destino,
       count(*) FILTER (WHERE dian_checked_at IS NOT NULL)      AS con_chequeo
FROM public.invoices
GROUP BY document_kind, status, stamp_requested
ORDER BY document_kind NULLS LAST, status, stamp_requested NULLS LAST;
