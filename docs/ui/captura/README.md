# Capturas de la UI (T14)

Script Playwright que captura cada pantalla y estado de la app con **datos ficticios**: Postgres 16 local con TLS, `next start`
y las APIs de Provet y Siigo **interceptadas** en el navegador (nunca toca producción ni sandbox). Lo usan las microtareas de
T14 (§15 de `docs/AUDIT_REPORT.md`) para las capturas «antes» (`docs/ui/antes/`) y «después» (`docs/ui/despues/<id>/`).

> **2026-11-02:** las capturas «antes» de T14/T16 (`docs/ui/antes/`, 665 archivos) se retiraron del árbol. Siguen en
> git: `git checkout 968b12e -- docs/ui/antes`. Mientras no estén, la pestaña «Antes» de los mockups 01–10 muestra
> «No hay captura para…» (`page.js` ya maneja la imagen ausente). El script sigue escribiendo en `docs/ui/antes/` por defecto.

## Preparar el entorno (una vez por contenedor)

```bash
S=/var/tmp/pgui          # fuera del repo
mkdir -p $S && cd $S
# CA y certificado del servidor (verify-full exige SAN localhost)
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=LocalCA" -keyout ca.key -out ca.crt
openssl req -newkey rsa:2048 -nodes -subj "/CN=localhost" -keyout server.key -out server.csr
printf "subjectAltName=DNS:localhost,IP:127.0.0.1" > ext.cnf
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 30 -extfile ext.cnf -out server.crt
chown -R postgres $S && chmod 700 $S && chmod 600 $S/server.key
su postgres -c "/usr/lib/postgresql/16/bin/initdb -D $S/data -A trust"
su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D $S/data -o \"-p 5544 -k /tmp -c ssl=on -c ssl_cert_file=$S/server.crt -c ssl_key_file=$S/server.key\" -l $S/log start"
U="postgresql://postgres@localhost:5544/postgres?sslmode=verify-full&sslrootcert=$S/ca.crt"
cd /home/user/fact_elect_vet
psql "$U" -q <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE TABLE invoices (id serial primary key, consultation_id text);
CREATE TABLE invoice_claims (consultation_id text primary key);
CREATE TABLE credit_note_claims (id serial primary key);
CREATE TABLE login_rate_limits (email_hash text primary key, failures int not null default 0, locked_until bigint);
SQL
for f in SQL_T3_auditoria SQL_T5_cola SQL_T8_identidad; do psql "$U" -q -f docs/sql/$f.sql; done
psql "$U" -q -c "ALTER TABLE login_rate_limits ADD COLUMN IF NOT EXISTS attempts jsonb NOT NULL DEFAULT '[]'::jsonb"
# Usuarios ficticios (contraseña "Prueba-UI-2026!", la que usa lib.cjs)
printf 'import { hashPassword } from "/home/user/fact_elect_vet/src/services/passwordHash";\nhashPassword("Prueba-UI-2026!").then((h) => console.log(h));\n' > $S/hash.ts
H=$(npx tsx --tsconfig tsconfig.json $S/hash.ts | tail -1)
psql "$U" -q <<SQL
INSERT INTO staff_users (id,email,display_name,role,password_hash,must_change_password) VALUES
('11111111-1111-4111-8111-111111111111','admin.prueba@ejemplo.co','Laura Prueba','admin','$H',false),
('22222222-2222-4222-8222-222222222222','recepcion.prueba@ejemplo.co','Camila Ficticia','employee','$H',false),
('33333333-3333-4333-8333-333333333333','nueva.prueba@ejemplo.co','Sofía Temporal','employee','$H',true)
ON CONFLICT DO NOTHING;
SQL
```

Si el contenedor se reinicia: solo el `pg_ctl ... start` de arriba (los datos siguen en `/var/tmp/pgui/data` mientras viva el
contenedor). El grupo `login` cambia la contraseña de `nueva.prueba`: antes de repetirlo, `UPDATE staff_users SET
must_change_password=true, password_hash='<H>' WHERE email='nueva.prueba@ejemplo.co'` y `DELETE FROM login_rate_limits`.

## Levantar la app y capturar

```bash
export DATABASE_URL="postgresql://postgres@localhost:5544/postgres"
export SUPABASE_DB_CA_CERT="$(cat /var/tmp/pgui/ca.crt)"
export JWT_SECRET="ui-local-$(openssl rand -hex 24)"   # local, desechable; nunca uno real
export PROVET_BASE_URL="http://127.0.0.1:9/" SIIGO_API_BASE_URL="http://127.0.0.1:9"
env -u NODE_ENV npx next build && (npx next start -p 3100 > /var/tmp/next.log 2>&1 &)
cd docs/ui/captura
node capture.cjs                         # todo (≈ 160 capturas → docs/ui/antes/)
node capture.cjs cola drawer             # solo esos grupos
OUT_DIR=../despues/14.8 node capture.cjs drawer   # «después» de una microtarea
```

Grupos: `login cola drawer historial notas ajustes credenciales mapeo perfil otros movil` (`movil` solo con `VIEW_W` < 640: cola e historial en tarjetas). Cada captura queda descrita en
`manifest.json` (pantalla, estado, cómo se forzó); `docs/ui/antes/INDICE.md` se generó de ahí. Chromium: `lib.cjs` busca el más nuevo en `/opt/pw-browsers/chromium-*` (o `CHROMIUM_PATH`) y Playwright en `node_modules` o en `/opt/node-tools`.

Cuando una microtarea cambia un texto o un rol que el script espera (`waitText`, `getByRole`), se actualiza el selector en
`capture.cjs` en la misma microtarea.
