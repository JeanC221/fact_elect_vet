-- Rol «mapper» (Mapeo) — una persona que solo mapea ítems del catálogo y no toca nada más.
-- Correr a mano en el SQL Editor de Supabase (proyecto fact-elect-vet) ANTES de desplegar el código del rol:
-- sin este script, crear un usuario «Mapeo» falla en la base (CHECK de staff_users.role) y cada evento de
-- auditoría de esa persona se pierde (CHECK de audit_events.actor_role).
--
-- Qué hace (una sola transacción):
--   1. staff_users.role admite también 'mapper' (antes: 'admin', 'employee').
--   2. audit_events.actor_role admite también 'mapper' (antes: 'admin', 'employee', 'anonymous', 'system').
--   Los CHECK se buscan por su definición, no por su nombre: el nombre que Postgres les puso (<tabla>_<columna>_check)
--   no está escrito en ningún otro script. Se reemplazan por otros con nombre propio.
--
-- NO toca consultation_edit_locks.editing_role: el rol «mapper» no ve la cola y nunca toma un bloqueo de edición.
-- Aditiva e idempotente: ampliar un CHECK no invalida ninguna fila existente; correrla dos veces deja lo mismo.
-- Reversión: volver a poner los CHECK de SQL_T8_identidad.sql / SQL_T3_auditoria.sql, SOLO si ninguna fila usa 'mapper'.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
  c record;
BEGIN
  -- Los CHECK de rol de las dos tablas (los únicos que nombran estos literales), sean cuales sean sus nombres.
  FOR c IN
    SELECT conrelid::regclass AS tbl, conname
    FROM pg_constraint
    WHERE contype = 'c'
      AND conrelid IN ('public.staff_users'::regclass, 'public.audit_events'::regclass)
      AND ((conrelid = 'public.staff_users'::regclass AND pg_get_constraintdef(oid) LIKE '%''employee''%')
        OR (conrelid = 'public.audit_events'::regclass AND pg_get_constraintdef(oid) LIKE '%''anonymous''%'))
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
  END LOOP;
END
$$;

ALTER TABLE public.staff_users
  ADD CONSTRAINT staff_users_role_check CHECK (role IN ('admin', 'employee', 'mapper'));
ALTER TABLE public.audit_events
  ADD CONSTRAINT audit_events_actor_role_check CHECK (actor_role IN ('admin', 'employee', 'mapper', 'anonymous', 'system'));

COMMIT;

-- ---------------------------------------------------------------------------
-- Verificación (solo lectura). Esperado entre paréntesis.
-- ---------------------------------------------------------------------------

-- V1: exactamente un CHECK de rol por tabla, con 'mapper' (2 filas).
SELECT conrelid::regclass AS tabla, conname, pg_get_constraintdef(oid) AS definicion
FROM pg_constraint
WHERE contype = 'c'
  AND conname IN ('staff_users_role_check', 'audit_events_actor_role_check');

-- V2: ninguna fila quedó fuera de lo permitido (0).
SELECT count(*) AS roles_fuera
FROM public.staff_users WHERE role NOT IN ('admin', 'employee', 'mapper');
