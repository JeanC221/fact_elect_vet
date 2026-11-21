-- Notas crédito «Ya la hice en Siigo» — marca local de la cola de notas crédito.
-- Correr a mano en el SQL Editor de Supabase (proyecto fact-elect-vet) ANTES de
-- mergear el cambio: GET /api/credit-note-queue y /api/credit-note-outside-marks
-- nombran esta tabla y, sin ella, responden 503.
--
-- Qué hace (una sola transacción):
--   1. Tabla nueva credit_note_outside_marks: UNA fila por devolución de Provet
--      (provet_credit_note_id = id numérico de la nota crédito en Provet, el mismo
--      de credit_note_claims.provet_credit_note_id) que una persona declaró hecha
--      a mano en Siigo Nube. siigo_number es opcional (texto libre, ≤ 40).
--   2. RLS sin políticas + REVOKE a anon/authenticated, como queue_dismissals.
--
-- Nada se escribe en Provet ni en Siigo: es una nota local de la cola. La marca
-- solo saca de la lista filas en estado outside_app (la app nunca puede emitirlas);
-- sobre cualquier otro estado se ignora. Deshacer BORRA la fila; quién y cuándo,
-- cada vez, quedan en audit_events (credit_note.mark_outside / unmark_outside).
-- FK sin ON DELETE, como queue_dismissals: a quien marcó no se le borra, se desactiva.
--
-- Aditiva e idempotente (CREATE … IF NOT EXISTS). No toca tablas existentes. El
-- código anterior no la nombra: correrla antes del despliegue es inocuo.
-- Reversión: DROP TABLE public.credit_note_outside_marks (solo después de revertir el código).

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.credit_note_outside_marks (
  provet_credit_note_id text        PRIMARY KEY CHECK (provet_credit_note_id ~ '^[1-9][0-9]*$'),
  marked_by             uuid        NOT NULL REFERENCES public.staff_users (id),
  marked_at             timestamptz NOT NULL DEFAULT now(),
  siigo_number          text        CHECK (siigo_number IS NULL OR (length(siigo_number) BETWEEN 1 AND 40))
);

ALTER TABLE public.credit_note_outside_marks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.credit_note_outside_marks FROM anon, authenticated;

COMMIT;

-- ---------------------------------------------------------------------------
-- Verificación (solo lectura, sin datos personales). Esperado entre paréntesis.
-- ---------------------------------------------------------------------------

-- V1: 4 columnas — provet_credit_note_id (text, NO), marked_by (uuid, NO),
-- marked_at (timestamptz, NO, now()), siigo_number (text, YES).
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'credit_note_outside_marks'
ORDER BY ordinal_position;

-- V2: restricciones (1 PK, 1 FK a staff_users sin ON DELETE, 2 CHECK).
SELECT conname, contype, pg_get_constraintdef(oid) AS definicion
FROM pg_constraint
WHERE conrelid = 'public.credit_note_outside_marks'::regclass
ORDER BY contype, conname;

-- V3: RLS activado (true), 0 políticas, anon sin privilegios (false),
-- backup_reader con SELECT (true; si es false, re-correr el GRANT de
-- SQL_T3_rol_respaldo.sql: la tabla no la creó postgres) y 0 filas.
SELECT c.relrowsecurity,
       (SELECT count(*) FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = 'credit_note_outside_marks') AS policies,
       has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS anon,
       has_table_privilege('backup_reader', c.oid, 'SELECT')               AS backup_reader,
       (SELECT count(*) FROM public.credit_note_outside_marks)               AS filas
FROM pg_class c
WHERE c.oid = 'public.credit_note_outside_marks'::regclass;
