-- T3 (§7 de docs/AUDIT_REPORT.md) — rol backup_reader para el pg_dump nocturno.
-- Correr a mano en el SQL Editor de Supabase (proyecto fact-elect-vet) en la
-- microtarea 3.8. Idempotente. NO crea la contraseña (ver PASO 2).
--
-- Por qué BYPASSRLS: todas las tablas de public tienen RLS sin políticas
-- (medido 2026-10-04: 6 tablas, 0 políticas). pg_dump corre con
-- row_security = off y, si el rol no puede saltarse RLS, FALLA en vez de
-- volcar (es el comportamiento correcto: nunca un respaldo vacío en silencio).
-- Un rol sin BYPASSRLS no puede respaldar estas tablas.
--
-- Por qué es seguro igual: solo tiene SELECT. No es dueño de nada, no puede
-- escribir, crear, ni conceder. default_transaction_read_only es una segunda
-- barrera (una sesión podría desactivarla con SET, por eso NO es la única).
-- postgres puede crearlo: tiene CREATEROLE y BYPASSRLS (medido 2026-10-04).

-- PASO 1 — rol y permisos ----------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'backup_reader') THEN
    CREATE ROLE backup_reader WITH LOGIN BYPASSRLS NOINHERIT;
  END IF;
END
$$;

-- No repetir NOSUPERUSER/NOREPLICATION en un ALTER: en PG >= 16 solo un superusuario
-- puede tocar esos atributos (42501), aunque sea para quitarlos. CREATE ROLE ya los
-- deja en NO*; V1 lo verifica. (Medido 2026-10-04 en el SQL Editor / MCP.)
ALTER ROLE backup_reader SET default_transaction_read_only = on;
ALTER ROLE backup_reader SET statement_timeout = '120s';
ALTER ROLE backup_reader VALID UNTIL 'infinity';

GRANT USAGE ON SCHEMA public TO backup_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO backup_reader;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO backup_reader;

-- Tablas futuras creadas por postgres (p. ej. la de T8) entran solas al respaldo.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT ON TABLES TO backup_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT ON SEQUENCES TO backup_reader;

-- PASO 2 — contraseña (aparte, a mano) ---------------------------------------
-- Generarla fuera de Supabase (p. ej. `openssl rand -base64 32 | tr -d '/+=' `),
-- correr SOLO esta línea con el valor real, y BORRAR la consulta del historial
-- de snippets del SQL Editor después. La misma contraseña va dentro del
-- secreto BACKUP_DATABASE_URL de GitHub (§7.2-B) y en ningún otro sitio.
--
--   ALTER ROLE backup_reader WITH PASSWORD '<contraseña-generada>';

-- ---------------------------------------------------------------------------
-- Verificación (solo lectura). Resultado esperado entre paréntesis.
-- ---------------------------------------------------------------------------

-- V1: atributos (login true, bypassrls true, super/createrole/createdb false).
SELECT rolname, rolcanlogin, rolbypassrls, rolsuper, rolcreaterole, rolcreatedb, rolvaliduntil
FROM pg_roles WHERE rolname = 'backup_reader';

-- V2: por cada tabla de public: SELECT true; INSERT/UPDATE/DELETE/TRUNCATE false.
SELECT c.relname,
       has_table_privilege('backup_reader', c.oid, 'SELECT')   AS can_select,
       has_table_privilege('backup_reader', c.oid, 'INSERT')   AS can_insert,
       has_table_privilege('backup_reader', c.oid, 'UPDATE')   AS can_update,
       has_table_privilege('backup_reader', c.oid, 'DELETE')   AS can_delete,
       has_table_privilege('backup_reader', c.oid, 'TRUNCATE') AS can_truncate
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relname;

-- V3: sin CREATE en el esquema (false).
SELECT has_schema_privilege('backup_reader', 'public', 'CREATE') AS can_create_in_public;

-- V4: configuración por rol (default_transaction_read_only=on, statement_timeout=120s).
SELECT unnest(setconfig) AS setting
FROM pg_db_role_setting s
JOIN pg_roles r ON r.oid = s.setrole
WHERE r.rolname = 'backup_reader';
