-- F.1 (§19.2-A de docs/AUDIT_REPORT.md) — fecha de corte de facturación.
-- Correr a mano en el SQL Editor de Supabase (proyecto fact-elect-vet).
-- Debe estar aplicada ANTES de desplegar el código de F.1 (GET/PUT
-- /api/settings/billing-start): sin la fila, la ruta responde 503 y, desde
-- F.3, «Emitir» en Producción queda rechazado (falla cerrada).
--
-- Qué hace (una sola transacción):
--   1. Tabla nueva app_settings con UNA sola fila (id = 1, CHECK). No se
--      mezcla con credentials_config: otro ciclo de vida (§19.2-A).
--      billing_start_at = instante desde el que la app factura; lo finalizado
--      en Provet ANTES queda fuera de la cola («Anterior al inicio de la app»).
--      NULL = sin fecha de corte guardada.
--   2. Siembra la fila id = 1 con billing_start_at NULL. La app solo hace
--      UPDATE (nunca INSERT): así el «valor anterior» que va a la auditoría
--      sale de la fila bloqueada (SELECT … FOR UPDATE) y es exacto aun con dos
--      admins guardando a la vez.
--   3. RLS sin políticas + REVOKE a anon/authenticated, como el resto de las
--      tablas de public (SQL_T3_auditoria.sql, SQL_T5_cola.sql).
--
-- Idempotente: CREATE … IF NOT EXISTS, INSERT … ON CONFLICT DO NOTHING (una
-- segunda ejecución NO borra una fecha ya fijada), y ENABLE RLS / REVOKE
-- repetidos no cambian nada. Si la tabla ya existiera con otra definición, NO
-- se corrige: V1 lo muestra y hay que avisar antes de seguir.
-- No guarda datos personales: updated_by es el id de staff_users.
-- Tabla nueva y pequeña: no bloquea ninguna tabla existente; se puede correr
-- en horario de atención.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.app_settings (
  id               int         PRIMARY KEY CHECK (id = 1),
  billing_start_at timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       uuid        REFERENCES public.staff_users (id) ON DELETE SET NULL
);

INSERT INTO public.app_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_settings FROM anon, authenticated;

COMMIT;

-- ---------------------------------------------------------------------------
-- Verificación (solo lectura, sin datos personales). Esperado entre paréntesis.
-- ---------------------------------------------------------------------------

-- V1: 4 columnas — id (integer, NO), billing_start_at (timestamp with time
-- zone, YES), updated_at (timestamp with time zone, NO, now()),
-- updated_by (uuid, YES).
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'app_settings'
ORDER BY ordinal_position;

-- V2: restricciones (1 PK, 1 CHECK id = 1, 1 FK a staff_users ON DELETE SET NULL).
SELECT conname, contype, pg_get_constraintdef(oid) AS definicion
FROM pg_constraint
WHERE conrelid = 'public.app_settings'::regclass
ORDER BY contype, conname;

-- V3: una sola fila, id = 1 (billing_start_at NULL la primera vez).
SELECT id, billing_start_at, updated_at, updated_by IS NOT NULL AS tiene_autor
FROM public.app_settings;

-- V4: RLS activa (t) y sin privilegios para anon/authenticated (0 filas).
SELECT relrowsecurity FROM pg_class WHERE oid = 'public.app_settings'::regclass;
SELECT grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND table_name = 'app_settings'
  AND grantee IN ('anon', 'authenticated');
