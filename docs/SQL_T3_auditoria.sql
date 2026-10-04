-- T3 (§7 de docs/AUDIT_REPORT.md) — tabla audit_events.
-- Correr a mano en el SQL Editor de Supabase (proyecto fact-elect-vet)
-- ANTES de desplegar 3.3: desde ese despliegue las rutas fiscales intentan
-- insertar aquí. Si la tabla no existe, la escritura falla, se loguea y la
-- respuesta NO cambia (requisito de §7.2-A), pero no queda rastro.
--
-- Idempotente: se puede correr varias veces. No toca ninguna otra tabla.
-- Qué NO guarda (por diseño): documentos de identidad, nombres, correos,
-- teléfonos, claves, tokens ni cuerpos de Siigo/Provet. Solo ids, códigos,
-- estados y montos (ver §7.2-A2).

CREATE TABLE IF NOT EXISTS audit_events (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at     timestamptz NOT NULL DEFAULT now(),
  event           text NOT NULL
                  CHECK (length(event) <= 64 AND event ~ '^[a-z_]+(\.[a-z_]+)+$'),
  outcome         text NOT NULL
                  CHECK (outcome IN ('ok', 'failed', 'uncertain', 'blocked')),
  actor_role      text NOT NULL
                  CHECK (actor_role IN ('admin', 'employee', 'anonymous', 'system')),
  http_status     smallint,
  code            text CHECK (length(code) <= 64),
  consultation_id text CHECK (length(consultation_id) <= 100),
  document_id     text CHECK (length(document_id) <= 100),
  related_id      text CHECK (length(related_id) <= 100),
  amount_cents    bigint,
  detail          jsonb CHECK (
                    detail IS NULL
                    OR (jsonb_typeof(detail) = 'object' AND pg_column_size(detail) <= 2048)
                  ),
  vercel_id       text CHECK (length(vercel_id) <= 200)
);

-- Tabla de solo inserción: BRIN por tiempo (minúsculo en tablas append-only)
-- y btree parciales para las dos búsquedas habituales.
CREATE INDEX IF NOT EXISTS audit_events_occurred_at_brin
  ON audit_events USING brin (occurred_at);
CREATE INDEX IF NOT EXISTS audit_events_consultation_idx
  ON audit_events (consultation_id) WHERE consultation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS audit_events_document_idx
  ON audit_events (document_id) WHERE document_id IS NOT NULL;

-- RLS como el resto del proyecto. Sin políticas = nadie fuera de los roles
-- con BYPASSRLS (postgres, que usa la app; backup_reader, que usa el respaldo)
-- lee ni escribe. La Data API está apagada; esto es defensa en profundidad.
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE audit_events FROM anon, authenticated;
REVOKE ALL ON SEQUENCE audit_events_id_seq FROM anon, authenticated;

-- Solo inserción: UPDATE y TRUNCATE siempre fallan; DELETE solo dentro de una
-- purga explícita (SET LOCAL app.audit_purge = 'on', ver abajo).
CREATE OR REPLACE FUNCTION public.audit_events_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.audit_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_events es de solo inserción (% bloqueado).', TG_OP;
END
$$;

DROP TRIGGER IF EXISTS audit_events_no_update_delete ON audit_events;
CREATE TRIGGER audit_events_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION public.audit_events_append_only();

DROP TRIGGER IF EXISTS audit_events_no_truncate ON audit_events;
CREATE TRIGGER audit_events_no_truncate
  BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.audit_events_append_only();

-- ---------------------------------------------------------------------------
-- Verificación (solo lectura). Resultado esperado entre paréntesis.
-- ---------------------------------------------------------------------------

-- V1: 13 columnas.
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'audit_events'
ORDER BY ordinal_position;

-- V2: RLS activado (true) y 0 políticas.
SELECT c.relrowsecurity,
       (SELECT count(*) FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = 'audit_events') AS policies
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'audit_events';

-- V3: los 2 triggers.
SELECT tgname FROM pg_trigger
WHERE tgrelid = 'public.audit_events'::regclass AND NOT tgisinternal
ORDER BY tgname;

-- V4: anon/authenticated sin acceso (todo false).
SELECT r.rolname,
       has_table_privilege(r.rolname, 'public.audit_events', 'SELECT') AS can_select,
       has_table_privilege(r.rolname, 'public.audit_events', 'INSERT') AS can_insert
FROM pg_roles r WHERE r.rolname IN ('anon', 'authenticated');

-- V5: tamaño actual (para el seguimiento de los 500 MB).
SELECT pg_size_pretty(pg_total_relation_size('public.audit_events')) AS audit_size,
       pg_size_pretty(pg_database_size(current_database())) AS db_size;

-- ---------------------------------------------------------------------------
-- Purga manual (NO se corre al instalar; solo si Jean decide una retención,
-- §7.6). Ejemplo: borrar lo anterior a 24 meses.
-- ---------------------------------------------------------------------------
-- BEGIN;
-- SET LOCAL app.audit_purge = 'on';
-- DELETE FROM audit_events WHERE occurred_at < now() - interval '24 months';
-- COMMIT;

-- ---------------------------------------------------------------------------
-- Consultas (task 3.10, §7.2-A9-c). Solo lectura; para el SQL Editor.
-- Horas en America/Bogota. Cambiar los valores entre comillas antes de correr.
-- La misma lectura desde la app: GET /api/audit-events (admin).
-- ---------------------------------------------------------------------------

-- Q1: últimos 7 días, lo más reciente primero.
SELECT id,
       occurred_at AT TIME ZONE 'America/Bogota' AS hora_bogota,
       event, outcome, actor_role, http_status, code,
       consultation_id, document_id, related_id, amount_cents, detail
FROM audit_events
WHERE occurred_at >= now() - interval '7 days'
ORDER BY id DESC
LIMIT 500;

-- Q2: todo lo ocurrido con una consulta de Provet (emisión, notas crédito,
-- liberaciones), en orden cronológico. Usa audit_events_consultation_idx.
SELECT id,
       occurred_at AT TIME ZONE 'America/Bogota' AS hora_bogota,
       event, outcome, actor_role, http_status, code,
       document_id, related_id, amount_cents, detail
FROM audit_events
WHERE consultation_id = 'ID-DE-LA-CONSULTA'
ORDER BY id;

-- Q3: liberaciones admin de claims (factura y nota crédito), con el estado
-- que tenía el claim antes de liberarlo. Últimos 90 días.
SELECT id,
       occurred_at AT TIME ZONE 'America/Bogota' AS hora_bogota,
       event, outcome, code,
       detail ->> 'previousStatus' AS estado_previo,
       consultation_id, document_id, related_id
FROM audit_events
WHERE event IN ('claim.admin_release', 'credit_note_claim.admin_release')
  AND occurred_at >= now() - interval '90 days'
ORDER BY id DESC;

-- Q4: rechazos por semana (lunes, hora Bogotá), por tipo de documento.
--   rechazos_siigo: Siigo respondió 4xx a la creación (outcome 'failed':
--                   probado que no se creó nada).
--   rechazos_dian:  Siigo creó el documento y la DIAN lo rechazó (code 'Rejected').
--   inciertos:      timeout/5xx; el documento PUEDE existir (revisar el claim).
SELECT date_trunc('week', occurred_at AT TIME ZONE 'America/Bogota')::date AS semana,
       event,
       count(*) FILTER (WHERE outcome = 'failed')     AS rechazos_siigo,
       count(*) FILTER (WHERE code = 'Rejected')      AS rechazos_dian,
       count(*) FILTER (WHERE outcome = 'uncertain')  AS inciertos,
       count(*)                                       AS total
FROM audit_events
WHERE event IN ('invoice.emit', 'annulment.emit', 'partial_credit_note.emit')
  AND occurred_at >= now() - interval '12 weeks'
GROUP BY 1, 2
ORDER BY 1 DESC, 2;
