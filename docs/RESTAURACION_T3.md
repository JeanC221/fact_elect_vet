# Restauración del respaldo nocturno (T3, microtarea 3.15)

Fuente de verdad de las flags: `.github/workflows/backup.yml` (paso «Restore into a throwaway postgres:17»).
Si el workflow cambia, este documento cambia en el mismo commit.

**Qué hay en un artefacto** (`backup-AAAA-MM-DD`, retención 35 d; el del día 1 de cada mes, 400 d):

| Archivo | Contenido |
|---|---|
| `db-AAAA-MM-DD.dump.age` | `pg_dump --schema=public --format=custom --no-owner --no-privileges`, cifrado con `age` |
| `db-AAAA-MM-DD.dump.age.sha256` | checksum del `.age` |
| `counts.txt` | `tabla<TAB>filas` leído en el origen en la misma ejecución |

**Requisitos locales:** Docker, `age`, `psql`/`pg_restore` 17 (o usar los del contenedor), y `clave-respaldo.txt`
(clave privada `age`, la que Jean guardó fuera de GitHub/Vercel/repo). **Sin esa clave no hay restauración posible.**

---

## 1. Simulacro (no toca producción)

Hacerlo con un artefacto real, desde una carpeta vacía. Reemplazar `AAAA-MM-DD`.

1. **Descargar** el artefacto: GitHub → Actions → *Nightly backup* → ejecución → *Artifacts* → `backup-AAAA-MM-DD`.
   Descomprimir el `.zip`.
2. **Checksum:**
   ```bash
   sha256sum -c db-AAAA-MM-DD.dump.age.sha256     # debe decir: OK
   ```
3. **Descifrar:**
   ```bash
   age -d -i clave-respaldo.txt -o db.dump db-AAAA-MM-DD.dump.age
   ```
4. **Levantar un Postgres 17 desechable:**
   ```bash
   docker run --rm -d --name restore-test -e POSTGRES_PASSWORD=test -p 55432:5432 postgres:17
   until docker exec restore-test pg_isready -U postgres; do sleep 1; done
   URL=postgresql://postgres:test@localhost:55432/restored
   psql "postgresql://postgres:test@localhost:55432/postgres" -v ON_ERROR_STOP=1 -c 'CREATE DATABASE restored'
   ```
5. **Restaurar** (mismas flags que el workflow). `--schema=public` hace que el volcado emita `CREATE SCHEMA public`,
   por eso se parte sin ese esquema:
   ```bash
   psql "$URL" -v ON_ERROR_STOP=1 -c 'DROP SCHEMA public CASCADE'
   pg_restore --dbname="$URL" --no-owner --no-privileges --exit-on-error db.dump
   ```
6. **Verificar:**
   ```bash
   # conteos por tabla, mismo formato que counts.txt
   : > restored-counts.txt
   while IFS="$(printf '\t')" read -r t _; do
     n="$(psql "$URL" -At -c "SELECT count(*) FROM public.\"$t\"")"
     printf '%s\t%s\n' "$t" "$n" >> restored-counts.txt
   done < counts.txt
   diff -u counts.txt restored-counts.txt && echo "CONTEOS IGUALES"

   # tablas sin RLS: no debe salir ninguna
   psql "$URL" -At -c "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                       WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity"
   ```
   Aceptación: `CONTEOS IGUALES` y 0 tablas sin RLS (todas las tablas de `public` con `relrowsecurity = true`; son 7 desde T5, el recuento no se fija).
7. **Limpiar** (el volcado en claro no debe quedar en disco):
   ```bash
   docker rm -f restore-test
   shred -u db.dump 2>/dev/null || rm -f db.dump
   rm -f restored-counts.txt
   ```

> Nota: los conteos de `counts.txt` son los de la noche del respaldo, no los de hoy. Comparar siempre contra el
> `counts.txt` **del mismo artefacto**.

---

## 2. Desastre real (el proyecto Supabase se perdió)

> Este procedimiento **no se ha ejecutado nunca**; solo el simulacro de §1 se prueba. Las partes marcadas
> ⚠️ son decisiones a confirmar con la doc de Supabase del día en que ocurra.

1. **Elegir el artefacto** más reciente que pase §1 (pasos 1–3 y 6). Si el último está corrupto, el anterior.
2. **Proyecto nuevo** en Supabase, región **`us-east-2`**. Anotar la contraseña de `postgres`.
3. **Cadena de sesión del pooler** (Connect → *Session pooler*, puerto `5432`; copiar el host exacto, no
   adivinar `aws-0`/`aws-1`): usuario `postgres.<ref-nuevo>`. Es IPv4 y admite `pg_restore`.
4. **Restaurar como `postgres`** con TLS verificado (CA del dashboard del proyecto nuevo):
   ```bash
   export PGSSLMODE=verify-full PGSSLROOTCERT=./supabase-ca.pem
   NEW='postgresql://postgres.<ref-nuevo>:<contraseña>@<host-pooler>:5432/postgres'
   ```
   ⚠️ El proyecto nuevo **ya trae** el esquema `public` (con permisos para `anon`/`authenticated`/`service_role`).
   No hacer `DROP SCHEMA public CASCADE` ahí: borraría esos permisos. Quitar solo el `CREATE SCHEMA` de la lista:
   ```bash
   pg_restore -l db.dump | grep -v ' SCHEMA - public' > lista.txt
   pg_restore --dbname="$NEW" --no-owner --no-privileges --exit-on-error -L lista.txt db.dump
   ```
   Si falla por objetos ya existentes, no usar `--clean` a ciegas: leer el error y decidir.
5. **Verificar** con los pasos de §1.6 apuntando a `$NEW` (conteos vs `counts.txt`, RLS en todas las tablas de `public` (7 desde T5)).
6. **Re-correr los dos SQL de T3** en el SQL Editor del proyecto nuevo (no vienen en el volcado porque
   `--no-privileges` y los roles no son parte de `public`):
   - `docs/sql/SQL_T3_auditoria.sql` (idempotente; confirmar V1–V5)
   - `docs/sql/SQL_T3_rol_respaldo.sql` (recrea `backup_reader`; **definir su contraseña nueva**)
7. **Actualizar secretos:**
   | Dónde | Variable | Valor nuevo |
   |---|---|---|
   | Vercel (Production) | `DATABASE_URL` | pooler de transacción (`:6543`) del proyecto nuevo |
   | Vercel (Production) | `SUPABASE_DB_CA_CERT` | CA del proyecto nuevo (puede coincidir con el anterior; comprobar) |
   | GitHub (Secrets) | `BACKUP_DATABASE_URL` | pooler de **sesión** con `backup_reader.<ref-nuevo>` |
   | GitHub (Secrets) | `SUPABASE_DB_CA_CERT` | igual que en Vercel |
   Redesplegar en Vercel.
8. **Comprobar:** login, una consulta de historial, y lanzar `workflow_dispatch` de *Nightly backup*: debe terminar en
   verde con conteos = los restaurados.
9. Revisar **`DATABASE_URL`/credenciales viejas**: rotar o dar de baja las del proyecto perdido.

---

## 3. Notificaciones de fallo (acción de Jean, tras el merge a `main`)

Los `schedule` y `workflow_dispatch` solo existen desde `main`. GitHub envía el correo de fallo al usuario que
creó el workflow, que editó por última vez la línea `cron` o que **lo rehabilitó** por última vez.

1. Actions → *Nightly backup* → `⋯` → **Disable workflow**, y luego **Enable workflow** (con la cuenta de Jean).
2. Settings (de la cuenta) → Notifications → *Actions*: ejecuciones **fallidas** activadas por correo.
3. Settings (repo) → Actions → General → *Artifact and log retention*: **400 días** (si no, GitHub recorta a 90 el
   respaldo del día 1).
4. Actions → *Nightly backup* → **Run workflow** con `simulate_failure: true` → debe fallar y **llegar el correo**.
5. Registrar en `docs/AUDIT_REPORT.md` (microtarea 3.15): fecha, artefacto usado en el simulacro, conteos
   coincidentes y que llegó el correo.
