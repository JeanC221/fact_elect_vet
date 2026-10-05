-- T5 (§9 de docs/AUDIT_REPORT.md) — cola autoritativa + bloqueo blando.
-- Correr a mano en el SQL Editor de Supabase (proyecto fact-elect-vet).
-- Debe estar aplicada ANTES de desplegar cualquier código que lea o escriba
-- consultation_edit_locks o que cruce invoices por consulta (5.4+).
--
-- Qué hace (una sola transacción):
--   1. Tabla nueva consultation_edit_locks: un bloqueo BLANDO por consulta que
--      solo avisa «abierta en otro puesto». NO es un lock fiscal: ninguna ruta
--      de emisión ni de anulación la lee. El único lock real sigue siendo el
--      claim de invoice_claims, que este script NO toca (tabla aparte a
--      propósito, §9.2-A: una fila «en edición» en invoice_claims haría fallar
--      acquireInvoiceClaim con 409).
--   2. Índice de invoices(consultation_id): la cola cruza el historial por
--      consulta en cada sondeo (§9.2-D) y hoy esa columna no tiene índice.
--   3. RLS sin políticas + REVOKE a anon/authenticated, como el resto de las
--      tablas de public (SQL_T3_auditoria.sql, SQL_T3_rol_respaldo.sql): solo
--      postgres (la app) y backup_reader (el respaldo, que la recibe por los
--      DEFAULT PRIVILEGES de T3) la leen.
--
-- Idempotente: CREATE … IF NOT EXISTS, y ENABLE RLS / REVOKE repetidos no
-- cambian nada; una segunda ejecución da los mismos V1–V4 (solo «NOTICE …
-- already exists, skipping»). Si la tabla ya existiera con otra definición,
-- NO se corrige: V1 lo muestra y hay que avisar antes de seguir.
-- No borra filas, no altera tablas existentes, no guarda datos personales: el
-- id de puesto es aleatorio y el rol sale de la sesión, nunca del cliente.
--
-- CUÁNDO CORRERLO: fuera del horario de atención (ninguna emisión en curso).
-- CREATE INDEX (no CONCURRENTLY: no admite transacción) pide un bloqueo que
-- detiene las ESCRITURAS de invoices hasta el COMMIT, y mientras espera su
-- turno las escrituras nuevas ya hacen cola detrás de él. lock_timeout acota
-- esa espera a 5 s (luego falla sin cambiar nada; basta con repetirlo), pero
-- una emisión que intente guardar su historial en esos segundos queda
-- retenida. Con la clínica cerrada no hay nadie que esperar.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- editing_by:   id de puesto, mismo patrón que X-Device-Id
--               (src/mappers/deviceId.ts, DEVICE_ID_PATTERN).
-- editing_role: CredentialRole (src/services/auth.ts), puesto por el servidor
--               desde el JWT. src/test/editLocksSchema.test.ts falla si estas
--               dos listas y el código dejan de coincidir.
-- Sin FK a invoice_claims: al abrir el drawer todavía no existe claim.
CREATE TABLE IF NOT EXISTS public.consultation_edit_locks (
  consultation_id text        PRIMARY KEY,
  editing_by      text        NOT NULL CHECK (editing_by ~ '^[0-9a-f]{32}$'),
  editing_role    text        NOT NULL CHECK (editing_role IN ('admin', 'employee')),
  editing_since   timestamptz NOT NULL DEFAULT now(),
  editing_until   timestamptz NOT NULL,
  CHECK (editing_until > editing_since)
);

CREATE INDEX IF NOT EXISTS invoices_consultation_id_idx
  ON public.invoices (consultation_id);

-- Sin políticas = nadie fuera de los roles con BYPASSRLS lee ni escribe. La
-- Data API está apagada; esto es defensa en profundidad (T3).
ALTER TABLE public.consultation_edit_locks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.consultation_edit_locks FROM anon, authenticated;

COMMIT;

-- ---------------------------------------------------------------------------
-- Verificación (solo lectura, sin datos personales). Esperado entre paréntesis.
-- ---------------------------------------------------------------------------

-- V1: 5 columnas de consultation_edit_locks — consultation_id, editing_by,
-- editing_role (text, NO), editing_since (timestamptz, NO, now()),
-- editing_until (timestamptz, NO).
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'consultation_edit_locks'
ORDER BY ordinal_position;

-- V1b: restricciones (1 PK + 3 CHECK: editing_by con el patrón de 32 hex,
-- editing_role con 'admin' y 'employee', editing_until > editing_since).
SELECT conname, contype, pg_get_constraintdef(oid) AS definicion
FROM pg_constraint
WHERE conrelid = 'public.consultation_edit_locks'::regclass
ORDER BY contype, conname;

-- V1c: RLS activado (true), 0 políticas, anon sin privilegios (false) y
-- backup_reader con SELECT (true; si es false, re-correr el GRANT de
-- SQL_T3_rol_respaldo.sql: la tabla no la creó postgres).
SELECT c.relrowsecurity,
       (SELECT count(*) FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = 'consultation_edit_locks') AS policies,
       has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')      AS anon,
       has_table_privilege('backup_reader', c.oid, 'SELECT')                   AS backup_reader
FROM pg_class c
WHERE c.oid = 'public.consultation_edit_locks'::regclass;

-- V2: índice de invoices (debe aparecer invoices_consultation_id_idx sobre
-- (consultation_id), además de la PK/UNIQUE de invoice_id que confirmó 4.2).
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'invoices'
ORDER BY indexname;

-- V3 (medición, decide la fila 4 de §9.2-B — caso B9): consultas con filas en
-- invoices y SIN claim que las respalde. Esperado: las 2 conocidas de antes del
-- corte (SQL_T4_verificacion.sql consulta 4). Si «ultima» cae dentro de los
-- últimos 5 días (ventana de la cola), anotarla en §H (5.2).
SELECT i.consultation_id,
       count(*)                     AS filas,
       array_agg(DISTINCT i.status) AS estados,
       max(i.created_at)            AS ultima
FROM public.invoices i
WHERE NOT EXISTS (
  SELECT 1 FROM public.invoice_claims c WHERE c.consultation_id = i.consultation_id
)
GROUP BY i.consultation_id
ORDER BY ultima DESC;

-- V4: línea base de la cola — claims por estado (los 5 de T6) y bloqueos
-- (0 hasta desplegar 5.6).
SELECT 'invoice_claims' AS tabla, status AS estado, count(*) AS filas
FROM public.invoice_claims
GROUP BY status
UNION ALL
SELECT 'consultation_edit_locks', NULL, count(*)
FROM public.consultation_edit_locks
ORDER BY tabla, estado;
