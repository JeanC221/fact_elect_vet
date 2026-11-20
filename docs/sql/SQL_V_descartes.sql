-- Plan V · V3.1 (docs/PLAN_VENTAS_MOSTRADOR.md §3 P3, D-4) — descartes de la
-- cola: «Ya está en Siigo» quita una factura de «Listas»; «Volver a la lista» la
-- devuelve. Correr a mano en el SQL Editor de Supabase (proyecto fact-elect-vet)
-- ANTES de mergear V3.2: el cruce de la cola (queueStateStore.ts) y
-- /api/queue-dismissals nombran esta tabla y, sin ella, responden 503.
--
-- Qué hace (una sola transacción):
--   1. Tabla nueva queue_dismissals: UNA fila por factura de Provet
--      (document_key = invoice_number de 11 dígitos, D-1; el mismo patrón que
--      documentKeySchema en src/mappers/documentKey.ts: un id de consulta,
--      «consulta-<id>» o «borrador-<id>» no entran). Descartada = restored_at
--      IS NULL. Restaurar llena restored_*; volver a descartar reescribe
--      dismissed_* y vacía restored_* en la misma fila. El historial completo
--      (quién, cuándo, cada vez) vive en audit_events (V3.2), no aquí.
--   2. RLS sin políticas + REVOKE a anon/authenticated, como el resto de las
--      tablas de public (SQL_T3_auditoria.sql, SQL_T5_cola.sql).
--
-- Nada se escribe en Provet ni en Siigo (D-4): es un estado local de la cola.
-- No guarda datos personales: dismissed_by/restored_by son ids de staff_users.
-- FK sin ON DELETE (NO ACTION), como invoice_claims.attempt_by (T8): no se
-- puede borrar a quien descartó o restauró; un usuario se desactiva.
--
-- Aditiva e idempotente (CREATE … IF NOT EXISTS; ENABLE RLS y REVOKE
-- repetidos no cambian nada). No toca tablas existentes ni borra filas. Si la
-- tabla ya existiera con otra definición, NO se corrige: V1/V2 lo muestran.
-- El código anterior no la nombra, así que correrla antes del despliegue es
-- inocuo. Reversión: DROP TABLE public.queue_dismissals (solo después de
-- revertir el código de V3.2).

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.queue_dismissals (
  document_key  text        PRIMARY KEY CHECK (document_key ~ '^[0-9]{11}$'),
  dismissed_by  uuid        NOT NULL REFERENCES public.staff_users (id),
  dismissed_at  timestamptz NOT NULL DEFAULT now(),
  restored_at   timestamptz,
  restored_by   uuid        REFERENCES public.staff_users (id),
  CONSTRAINT queue_dismissals_restored_pair CHECK ((restored_at IS NULL) = (restored_by IS NULL)),
  CONSTRAINT queue_dismissals_restored_after CHECK (restored_at IS NULL OR restored_at >= dismissed_at)
);

-- Sin políticas = nadie fuera de los roles con BYPASSRLS lee ni escribe. La
-- Data API está apagada; esto es defensa en profundidad (T3).
ALTER TABLE public.queue_dismissals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.queue_dismissals FROM anon, authenticated;

COMMIT;

-- ---------------------------------------------------------------------------
-- Verificación (solo lectura, sin datos personales). Esperado entre paréntesis.
-- ---------------------------------------------------------------------------

-- V1: 5 columnas — document_key (text, NO), dismissed_by (uuid, NO),
-- dismissed_at (timestamptz, NO, now()), restored_at (timestamptz, YES),
-- restored_by (uuid, YES).
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'queue_dismissals'
ORDER BY ordinal_position;

-- V2: restricciones (1 PK, 2 FK a staff_users sin ON DELETE, 3 CHECK: el
-- patrón de 11 dígitos, restored_pair y restored_after).
SELECT conname, contype, pg_get_constraintdef(oid) AS definicion
FROM pg_constraint
WHERE conrelid = 'public.queue_dismissals'::regclass
ORDER BY contype, conname;

-- V3: RLS activado (true), 0 políticas, anon sin privilegios (false),
-- backup_reader con SELECT (true; si es false, re-correr el GRANT de
-- SQL_T3_rol_respaldo.sql: la tabla no la creó postgres) y 0 filas.
SELECT c.relrowsecurity,
       (SELECT count(*) FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = 'queue_dismissals') AS policies,
       has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS anon,
       has_table_privilege('backup_reader', c.oid, 'SELECT')               AS backup_reader,
       (SELECT count(*) FROM public.queue_dismissals)                        AS filas
FROM pg_class c
WHERE c.oid = 'public.queue_dismissals'::regclass;
