-- T8 (§13 de docs/AUDIT_REPORT.md) — identidad individual: tabla staff_users y
-- columnas de actor. Microtarea 8.1, fase 0 de §13.2-G.
-- Correr a mano en el SQL Editor de Supabase (proyecto fact-elect-vet).
-- Debe estar aplicada ANTES de desplegar 8.3+ (cualquier código que lea
-- staff_users o escriba una columna de actor). Se puede aplicar ya: el código
-- desplegado hoy no la nota (ver «Compatibilidad»).
--
-- Qué hace (una sola transacción):
--   1. Tabla nueva staff_users: una fila por persona del personal, con hash
--      scrypt (src/services/passwordHash.ts), rol, estado y el epoch de sesión
--      que entra en el `sv` del token v2 (§13.2-C). SIN DATOS: ningún usuario
--      se crea aquí; se crean con scripts/usuarios.ts (8.4) y la contraseña
--      temporal solo aparece en la terminal de Jean.
--   2. Columnas de actor, todas uuid NULL (NULL = «anterior a T8 o hecho por el
--      sistema»):
--        invoices.emitted_by, invoices.annulled_by          → staff_users(id)
--        invoice_claims.attempt_by                          → staff_users(id)
--        credit_note_claims.attempt_by                      → staff_users(id)
--        consultation_edit_locks.editing_user_id            → staff_users(id) ON DELETE SET NULL
--        audit_events.actor_user_id                         (sin FK: solo inserción)
--   3. login_rate_limits: columna kind ('email' | 'ip', las 2 filas actuales
--      quedan 'email') y updated_at + índice, para el límite por IP y la purga
--      de 8.5. Trigger touch_updated_at (también en staff_users): updated_at
--      lo pone la BD en cada UPDATE.
--   4. RLS sin políticas + REVOKE a anon/authenticated en staff_users, como el
--      resto de public (SQL_T3_auditoria.sql). backup_reader la recibe por los
--      DEFAULT PRIVILEGES de SQL_T3_rol_respaldo.sql; backup.yml falla si una
--      tabla restaurada no tiene RLS (§13.1-E), por eso nace con ella.
--
-- Compatibilidad (por qué se puede correr antes del despliegue):
--   - Toda columna nueva admite NULL o tiene DEFAULT: los INSERT actuales, que
--     usan lista explícita de columnas, siguen valiendo tal cual.
--   - login_rate_limits CONSERVA su PK (email_hash). §13.2-A pedía PK
--     (kind, key_hash); se descarta porque el código desplegado hace
--     `ON CONFLICT (email_hash)` (loginRateLimitStore.ts): sin un índice único
--     sobre email_hash esa escritura falla, el almacén la traga (fail-open) y
--     el límite de intentos quedaría APAGADO en silencio entre esta fase y el
--     despliegue de 8.5. No hace falta: la clave de 8.5 es
--     HMAC(JWT_SECRET, "rl:<kind>:" + valor), así que el tipo ya va dentro del
--     hash y dos tipos nunca comparten clave. La columna conserva su nombre
--     (renombrarla rompe el mismo ON CONFLICT); en 8.5 «key_hash» = email_hash.
--   - staff_users no tiene DELETE previsto: un usuario se desactiva. Las FK sin
--     ON DELETE (NO ACTION) impiden borrar a quien emitió, anuló o intentó un
--     documento; el bloqueo de edición, efímero, pasa a NULL.
--
-- Idempotente: CREATE … IF NOT EXISTS, ADD COLUMN IF NOT EXISTS (si la columna
-- existe, se salta entera, FK y CHECK incluidos), CREATE OR REPLACE FUNCTION,
-- DROP/CREATE TRIGGER, ENABLE RLS y REVOKE repetidos no cambian nada; una
-- segunda ejecución solo da «NOTICE … already exists, skipping» (y «trigger …
-- does not exist» la primera vez) y los mismos V1–V7. Si algo ya existiera con OTRA definición, NO
-- se corrige: V1–V5 lo muestran y hay que avisar antes de seguir.
-- No borra filas ni guarda datos personales.
--
-- Vía MCP de Supabase: el script entero en una llamada agota los 60 s sin
-- aplicar nada (2026-10-12, como en T3); aplicarlo por pasos idempotentes y
-- crear cada trigger en su propia llamada (§13.3, 8.1).
--
-- CUÁNDO CORRERLO: fuera del horario de atención (ninguna emisión en curso).
-- ADD COLUMN pide un bloqueo exclusivo breve sobre invoice_claims,
-- credit_note_claims, invoices, consultation_edit_locks, audit_events y
-- login_rate_limits (en ese orden, el de las transacciones de emisión), y la
-- FK valida invoices (decenas de filas). lock_timeout acota la espera a 5 s:
-- si una emisión tiene la tabla, falla sin cambiar nada (todo va en una
-- transacción) y basta con repetirlo.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- role: CredentialRole (src/services/auth.ts); las recepcionistas son
--       'employee'. Mismos valores que consultation_edit_locks.editing_role.
-- email: siempre normalizado por la app (trim + minúsculas); el CHECK lo exige
--        para que UNIQUE no admita «Ana@…» y «ana@…» como personas distintas,
--        y rechaza cualquier espacio (tabulador, salto de línea): una fila con
--        «ana@x.co\n» nunca la encontraría el login.
-- password_hash: formato de hashPassword(), scrypt.N.r.p.salt.dk en base64url
--        (los parámetros viajan en el hash; 8.2 los sube sin migración). N, r
--        y p ≥ 1: un 0 nunca verifica y dejaría a la persona fuera sin aviso.
-- session_epoch: +1 = cerrar todas las sesiones de esa persona (§13.2-C).
CREATE TABLE IF NOT EXISTS public.staff_users (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  email                text        NOT NULL UNIQUE
                       CHECK (email = lower(email)
                              AND char_length(email) BETWEEN 3 AND 254
                              AND email ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
  display_name         text        NOT NULL
                       CHECK (display_name = btrim(display_name)
                              AND char_length(display_name) BETWEEN 1 AND 80),
  role                 text        NOT NULL CHECK (role IN ('admin', 'employee')),
  password_hash        text        NOT NULL
                       CHECK (char_length(password_hash) <= 512
                              AND password_hash ~ '^scrypt\.[1-9][0-9]*\.[1-9][0-9]*\.[1-9][0-9]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'),
  active               boolean     NOT NULL DEFAULT true,
  must_change_password boolean     NOT NULL DEFAULT true,
  session_epoch        integer     NOT NULL DEFAULT 0 CHECK (session_epoch >= 0),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  password_changed_at  timestamptz,
  last_login_at        timestamptz
);

-- Sin políticas = nadie fuera de los roles con BYPASSRLS (postgres, la app;
-- backup_reader, el respaldo) lee ni escribe. La Data API está apagada; esto
-- es defensa en profundidad (T3). Va antes de las FK: la tabla nunca existe
-- sin RLS dentro de la transacción.
ALTER TABLE public.staff_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.staff_users FROM anon, authenticated;

-- Orden de bloqueo = el de la app: las transacciones de historial
-- (invoiceHistoryStore.ts) tocan primero el claim y después invoices. Al
-- revés, una emisión en curso y esta migración podrían interbloquearse y
-- Postgres podría abortar la EMISIÓN, no la migración.
-- Quién inició el intento vigente del claim (se sobrescribe al reintentar).
ALTER TABLE public.invoice_claims
  ADD COLUMN IF NOT EXISTS attempt_by uuid REFERENCES public.staff_users (id);

ALTER TABLE public.credit_note_claims
  ADD COLUMN IF NOT EXISTS attempt_by uuid REFERENCES public.staff_users (id);

-- Actor de los documentos fiscales (§13.2-F). Lo escribe el servidor desde la
-- sesión verificada, en la misma transacción que la fila de historial.
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS emitted_by  uuid REFERENCES public.staff_users (id),
  ADD COLUMN IF NOT EXISTS annulled_by uuid REFERENCES public.staff_users (id);

-- editing_by (puesto) se queda: una persona con dos equipos sigue viendo el
-- aviso (§9.2-C, §13.2-H).
ALTER TABLE public.consultation_edit_locks
  ADD COLUMN IF NOT EXISTS editing_user_id uuid
    REFERENCES public.staff_users (id) ON DELETE SET NULL;

-- Sin FK a propósito: audit_events es de solo inserción (su trigger rechaza
-- todo UPDATE, así que un ON DELETE SET NULL fallaría), y una escritura de
-- auditoría no debe poder fallar por una referencia (§7.2-A: auditar nunca
-- cambia la respuesta). ADD COLUMN sin DEFAULT no reescribe filas ni dispara
-- triggers de fila.
ALTER TABLE public.audit_events
  ADD COLUMN IF NOT EXISTS actor_user_id uuid;
CREATE INDEX IF NOT EXISTS audit_events_actor_user_idx
  ON public.audit_events (actor_user_id) WHERE actor_user_id IS NOT NULL;

-- Límite por email y por IP (§13.2-D). DEFAULT now() se evalúa una vez: las
-- filas existentes quedan con la hora de esta migración.
ALTER TABLE public.login_rate_limits
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'email'
    CHECK (kind IN ('email', 'ip')),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS login_rate_limits_updated_at_idx
  ON public.login_rate_limits (updated_at);

-- updated_at lo mantiene la BD, no cada llamador: el upsert desplegado hoy
-- (ON CONFLICT … DO UPDATE SET attempts, locked_until) no lo toca, y la purga
-- de 8.5 (updated_at < now() − 1 h) borraría filas con intentos recientes.
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS login_rate_limits_touch_updated_at ON public.login_rate_limits;
CREATE TRIGGER login_rate_limits_touch_updated_at
  BEFORE UPDATE ON public.login_rate_limits
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS staff_users_touch_updated_at ON public.staff_users;
CREATE TRIGGER staff_users_touch_updated_at
  BEFORE UPDATE ON public.staff_users
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

COMMIT;

-- ---------------------------------------------------------------------------
-- Verificación (solo lectura, sin datos personales). Esperado entre paréntesis.
-- ---------------------------------------------------------------------------

-- V1: 12 columnas de staff_users — id (uuid, NO, gen_random_uuid()), email,
-- display_name, role, password_hash (text, NO), active (boolean, NO, true),
-- must_change_password (boolean, NO, true), session_epoch (integer, NO, 0),
-- created_at y updated_at (timestamptz, NO, now()), password_changed_at y
-- last_login_at (timestamptz, YES).
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'staff_users'
ORDER BY ordinal_position;

-- V2: restricciones de staff_users (1 PK, 1 UNIQUE de email, 5 CHECK: email,
-- display_name, role con 'admin' y 'employee', password_hash, session_epoch).
SELECT conname, contype, pg_get_constraintdef(oid) AS definicion
FROM pg_constraint
WHERE conrelid = 'public.staff_users'::regclass
ORDER BY contype, conname;

-- V3: RLS activado (true), 0 políticas, anon y authenticated sin privilegios
-- (false, false) y backup_reader con SELECT (true; si es false, re-correr el
-- GRANT de SQL_T3_rol_respaldo.sql: la tabla no la creó postgres).
SELECT c.relrowsecurity,
       (SELECT count(*) FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = 'staff_users')               AS policies,
       has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')          AS anon,
       has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE') AS authenticated,
       has_table_privilege('backup_reader', c.oid, 'SELECT')                         AS backup_reader
FROM pg_class c
WHERE c.oid = 'public.staff_users'::regclass;

-- V4: 6 columnas de actor, todas uuid y nullable (YES): audit_events.actor_user_id,
-- consultation_edit_locks.editing_user_id, credit_note_claims.attempt_by,
-- invoice_claims.attempt_by, invoices.annulled_by, invoices.emitted_by.
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name, column_name) IN (
    ('invoices', 'emitted_by'), ('invoices', 'annulled_by'),
    ('invoice_claims', 'attempt_by'), ('credit_note_claims', 'attempt_by'),
    ('consultation_edit_locks', 'editing_user_id'), ('audit_events', 'actor_user_id'))
ORDER BY table_name, column_name;

-- V5: 5 FK hacia staff_users (confdeltype 'a' = NO ACTION en las 4 fiscales,
-- 'n' = SET NULL en consultation_edit_locks). audit_events no aparece.
SELECT conrelid::regclass AS tabla, conname, confdeltype, pg_get_constraintdef(oid) AS definicion
FROM pg_constraint
WHERE contype = 'f' AND confrelid = 'public.staff_users'::regclass
ORDER BY 1, 2;

-- V6: login_rate_limits — PK sigue siendo (email_hash); kind y updated_at
-- presentes (NO); filas por tipo (hoy: 'email' = 2, sin filas 'ip').
SELECT pg_get_constraintdef(oid) AS pk
FROM pg_constraint
WHERE conrelid = 'public.login_rate_limits'::regclass AND contype = 'p';
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'login_rate_limits'
ORDER BY ordinal_position;
SELECT kind, count(*) AS filas FROM public.login_rate_limits GROUP BY kind ORDER BY kind;

-- V7: staff_users vacía (0) hasta 8.18; índices nuevos presentes (2 filas);
-- triggers touch_updated_at en login_rate_limits y staff_users (2 filas).
SELECT count(*) AS usuarios FROM public.staff_users;
SELECT indexname FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN ('audit_events_actor_user_idx', 'login_rate_limits_updated_at_idx')
ORDER BY indexname;
SELECT tgrelid::regclass AS tabla, tgname
FROM pg_trigger
WHERE tgname IN ('login_rate_limits_touch_updated_at', 'staff_users_touch_updated_at')
ORDER BY tgname;

-- ---------------------------------------------------------------------------
-- Reversión (NO se corre al instalar). Solo si T8 se abandona ANTES de crear
-- usuarios: borra las columnas de actor (con lo que tengan) y la tabla. El
-- código anterior a 8.3 no la necesita; el de 8.3+ deja de funcionar sin ella.
-- ---------------------------------------------------------------------------
-- BEGIN;
-- SET LOCAL lock_timeout = '5s';
-- DROP TRIGGER IF EXISTS login_rate_limits_touch_updated_at ON public.login_rate_limits;
-- DROP INDEX IF EXISTS public.login_rate_limits_updated_at_idx;
-- ALTER TABLE public.login_rate_limits  DROP COLUMN IF EXISTS updated_at, DROP COLUMN IF EXISTS kind;
-- DROP INDEX IF EXISTS public.audit_events_actor_user_idx;
-- ALTER TABLE public.audit_events            DROP COLUMN IF EXISTS actor_user_id;
-- ALTER TABLE public.consultation_edit_locks DROP COLUMN IF EXISTS editing_user_id;
-- ALTER TABLE public.credit_note_claims      DROP COLUMN IF EXISTS attempt_by;
-- ALTER TABLE public.invoice_claims          DROP COLUMN IF EXISTS attempt_by;
-- ALTER TABLE public.invoices                DROP COLUMN IF EXISTS annulled_by, DROP COLUMN IF EXISTS emitted_by;
-- DROP TABLE IF EXISTS public.staff_users;
-- DROP FUNCTION IF EXISTS public.touch_updated_at();
-- COMMIT;
