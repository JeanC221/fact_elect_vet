# Corte a producción — checklist (Fase C)

Provet Cloud (producción, tenant 5904) → Siigo Nube (producción) → DIAN.
Escrito el 2026-10-14 contra el código de la rama `claude/great-ride-8ekqyr`, no de memoria. **Revisado el 2026-10-20**
contra el código posterior a la fase M, T14–T16 y la cola «solo Finalized» (ver §0-bis; las filas afectadas ya están
corregidas). Cada paso dice
**quién** lo hace (👤 Jean / 🤖 Claude), **qué** se hace y **cómo se comprueba**. Se ejecutan en orden. Un paso
sin comprobación en verde bloquea el siguiente.

> **Fase F (2026-10-21): C-10b, C-11 y C-15 dependen de F.1–F.8 en `main` y desplegadas.** Una factura hecha a mano en
> Siigo Nube antes de que la app existiera (hallazgo de la consulta #16471, `AUDIT_REPORT.md` §19) se duplicaría ante la
> DIAN con el primer «Emitir» en Producción. Sin la fecha de corte (C-10b) la app rechaza toda emisión en Producción
> (409 `billing_start_missing`).

**Reglas que no cambian durante el corte**
- **Siigo de producción: toda escritura (factura, nota crédito, correo) solo con un «sí» explícito de Jean para esa
  emisión concreta.** Las lecturas (`/auth`, GET) no necesitan permiso por emisión.
- Nunca se borra nada en Siigo. Un error se corrige con nota crédito (T12) o desde Siigo Nube.
- Nunca se pegan secretos en el chat ni en el repo. Las credenciales de producción van a Vercel; si se usan en local
  para medir, se borran de `.env.local` al terminar (C-19).
- `merge` a `main` = despliegue a producción, solo con el «mergea» de Jean.

---

## 0. Lo que el código hace y conviene saber antes de empezar

| Hecho | Dónde | Consecuencia para el corte |
|---|---|---|
| El interruptor **Sandbox/Producción** de la app **solo** decide `stamp.send`. A qué cuenta de Siigo se llama lo deciden las variables `SIIGO_*` de Vercel | `mappers/credentials.ts:95` (`stampSendFor`), `services/siigoConfig.ts`, `services/siigoAuth.ts:78-85` | Son **dos** cambios independientes (C-09 y C-11). Con credenciales de producción y modo Sandbox, una factura **se crea en Siigo de producción sin timbrar** y consume consecutivo. Por eso hay congelamiento entre C-09 y C-11 |
| El servidor fuerza `stamp.send` = modo guardado en BD (`credentials_config.mode`) | `api/invoices/route.ts:426-439` (`emission_mode_mismatch`) | Una pestaña abierta con el modo viejo recibe 400 «Recargue la página»: no hay riesgo de timbrar en el modo equivocado |
| Las **notas crédito** van siempre con `stamp.send: true`, en cualquier modo | `creditNoteFromSiigo.ts:179`, `partialCreditNote.ts:305` | No dependen de C-11 |
| `SIIGO_API_BASE_URL` por defecto es `https://api.siigo.com` (producción). Si `SIIGO_BASE_URL` existe y difiere, la app no envía nada (`siigo_base_url_conflict`) | `services/siigoConfig.ts` | Dejar **solo** `SIIGO_API_BASE_URL` |
| Ids de Siigo dependientes de la cuenta (tipo FV, tipo NC, vendedor, formas de pago, productos e impuestos) viven en la fila `catalog_mapping` (id=1). No hay centro de costo ni bodega: la app no los envía | `api/catalog-mapping/route.ts`, `mappers/catalogMapping.ts:406-442` | Se rehacen en C-10 (Sincronizar → elegir → Guardar). Sincronizar borra los ids que no existen en el catálogo nuevo |
| **Corregido (C-12, 2026-10-21):** el catálogo de Siigo (productos, formas de pago, comprobantes, vendedores) ya no vive solo en el navegador de quien pulsó «Sincronizar»: `POST /api/catalogs/sync` (solo admin) lo guarda en Postgres (`siigo_catalog`, una fila con `version`) y cada PC lo lee de `GET /api/catalogs` al abrir y cada 60 s. `localStorage` quedó como respaldo: si el servidor no responde se usa esa copia **con aviso**, y sin ninguna copia la emisión queda bloqueada | `api/catalogs/route.ts`, `api/catalogs/sync/route.ts`, `services/siigoCatalogStore.ts`, `hooks/useEmissionOptions.ts`, `mappers/siigoCatalogSnapshot.ts` | **Antes de desplegar:** correr `docs/sql/SQL_C12_catalogo_siigo.sql` (V1–V4). C-12 ya no pide sincronizar en cada PC |
| Token de Siigo en memoria por instancia, clave = partner + hash(usuario:llave) | `siigoAuth.ts:36, 96-105` | Cambiar credenciales + redesplegar basta; no hay caché en BD que limpiar |
| No existe columna de «ambiente» en las tablas; la única señal es `invoices.stamp_requested` | `api/invoices/route.ts:613` | La limpieza (C-08) se apoya en «no hay ningún documento con CUFE» |
| **Corregido en esta rama (2026-10-14):** `/settings/credentials` mostraba «Credenciales validadas — modo Producción» aunque el `PUT` fallara; la barra de navegación y Mapeo decían «Sandbox» fijo | `settings/credentials/page.tsx`, `components/EmissionModeTag.tsx`, `mappers/emissionModeState.ts` (`modeSaveOutcome`, `emissionModeTag`) El aviso verde ahora solo sale con un 2xx del servidor, y la etiqueta del encabezado refleja el modo que responde el servidor. **Textos actuales (T15):** **«Producción · facturas reales»** / «Pruebas · no van a la DIAN» / «Modo sin confirmar» (`emissionModeState.ts:165-168`) |

## 0-bis. Cambios verificados en el código el 2026-10-20

| Tema | Antes (checklist 10-14) | Ahora (código) | Dónde |
|---|---|---|---|
| Nombre de Mapeo | «Ajustes → Mapeo» | Enlace **«Catálogo»** (misma ruta `/settings/mapping`, solo admin); botón **«Sincronizar catálogos»** en la tabla de ítems | `NavBar.tsx:22`, `settings/page.tsx:103`, `CatalogMapping.tsx:86` |
| Modo de emisión | Interruptor Sandbox/Producción | Tarjetas **«Pruebas» / «Producción»** → diálogo «¿Pasar a Producción?» → **«Pasar a Producción»**; botón **«Guardar modo de emisión»**; aviso verde «Modo Producción guardado en el servidor» | `CredentialsForm.tsx:29-35,192,208-224`, `emissionModeState.ts:146` |
| Probar credenciales | «Probar conexion» con Siigo + Provet | **«Probar conexión con Siigo»**; los campos de Provet se quitaron del formulario (cbd356b). Provet solo se prueba en el semáforo **«Conexiones»** de Ajustes, con el OAuth2 de la cola (20c2fa3) | `CredentialsForm.tsx:199`, `HealthCheckStatus.tsx:118` |
| Panel de claims | «Ajustes → panel de claims» | **«Emisiones bloqueadas»** en Ajustes (admin, solo ≥ 640 px). Desbloquear `pending`/`unknown`/`annulling` sin motivo exige **`absentProven`** del reconciliador (dos búsquedas en Siigo con ≥ 10 min entre ellas); `unknown` ambiguo («facturas con la misma marca») es manual. El reconciliador solo mira claims con ≥ 15 min (por defecto; piso 10) | `InvoiceClaimsPanel.tsx:281`, `invoiceClaimsAdmin.ts:203-216`, `claimReconciliation.ts:23-28` |
| Reconciliación | «horaria» | Cron **`23 * * * *`** (cada hora a :23) + *Run workflow*. Consecuencia: un claim atascado tarda **≥ 1 h** en poder desbloquearse | `.github/workflows/reconcile-claims.yml` |
| Cola | Todas las consultas | Solo consultas cuya factura de Provet está **Finalized** (`status = "3"`) | `provetInvoiceStatus.ts:10-13`, `provetToQueue.ts` |
| Caché en el navegador | Solo catálogo/pagos en `localStorage` | Además `fact_vet.verifiedInvoicedConsultations.v1` (localStorage) **oculta consultas «facturadas» cuando el servidor no responde**: con ids de sandbox que choquen con 5904 ocultaría consultas reales. Y la cola cacheada en `sessionStorage` (por pestaña) | `consultationQueueCache.ts:171-177` |
| R-M6 | — | 4 claims `emitted` de sandbox (al 2026-10-14) con `consultation_id` que pueden chocar con ids reales de 5904: una consulta real saldría como facturada. Se cierra con C-08c | AUDIT §16.5 |
| Notas crédito en `invoices` | — | Una NC se guarda en `invoices` con `stamp_requested` = true siempre. Si hubo NC de prueba después del 10-14, **1c no sale vacía** y PARTE 2 aborta: es esperado, se revisa fila por fila, no se edita el SQL a ciegas | `invoiceHistoryStore.ts:101`, `creditNoteFromSiigo.ts` |
| Tablas | 7 tablas | Sin tablas nuevas en fase M (las columnas de cerca/ausencia están en `invoice_claims`); `SQL_C_corte.sql` sigue cubriendo todo | grep de `INSERT/UPDATE/DELETE` en `src/` |
| No verificado | — | La regla «6 min» para desbloquear citada en AUDIT R-M1: no la encontré en el código; lo que sí hay es `absentProven` + edad mínima del reconciliador | — |

---

## 1. Requisitos previos (go / no-go) — sin ellos no hay corte

| # | Quién | Qué | Cómo se comprueba |
|---|---|---|---|
| **C-01** | 👤 Jean (dueña) | **Vercel Pro** activo en el equipo del proyecto `fact-elect-vet` (Hobby prohíbe uso comercial, T-3). Vercel → Settings → Billing → Upgrade | El dashboard muestra «Pro». Hoy el conector de Vercel de Claude da 403 en ese equipo: lo confirma Jean con captura |
| **C-02** | 👤 Jean | **Fluid compute** activado (Settings → Functions). En Pro con Fluid, `maxDuration` por defecto es 300 s y el máximo 800 s; el código ya fija 300/80/60 por ruta (P-3) | Captura del ajuste. Sin Fluid, los 300 s de emisión y reconciliación no están garantizados |
| **C-03** | 👤 Jean | Credenciales de **producción de Siigo**: usuario API + access key de la cuenta de la clínica (T-1) | C-09/C-10: `/auth` responde 200 |
| **C-04** | 👤 Jean (dueña / contadora) | **Resolución DIAN de facturación electrónica activa** en Siigo, y comprobante **FV electrónico** y **NC electrónica** creados en Siigo Nube (T-2) | En C-10 aparecen en el desplegable de tipos de documento. Anotar el nombre y el consecutivo esperado |
| **C-05** | 👤 Jean (Provet) | **Tenant de producción de Provet (5904) habilitado** para la integración (a 2026-10-07 soporte dijo «aún no»), con los permisos `settings-items`, `settings-department`, `settings-department-finance` y credenciales OAuth + API key | C-09: semáforo Provet en verde y la cola carga consultas reales |
| **C-05b** | 👤 Jean (credenciales Provet de producción en `.env.local`) | Verificación **solo GET** pedida por Peter: `npx tsx --env-file=.env.local scripts/verificar-permisos-provet.ts` y `npx tsx --env-file=.env.local scripts/verificar-lock-date.ts` con `PROVET_BASE_URL` del tenant 5904. Después, C-19 (borrar credenciales de `.env.local`) | Los 7 catálogos, `settings/department` y `financial_period_lock_date` responden **200** (como en sandbox, `docs/apis/EVIDENCIA_APIS.md §2.11-bis`). Salida pegada aquí y reenviada a Peter. Cualquier 403 = reclamarlo antes de C-09 |
| **C-06** | 🤖 Claude → 👤 Jean | Esta rama **mergeada a `main`** (corrige el aviso falso del modo y la etiqueta «Sandbox» fija) y desplegada | Barra de navegación muestra «Sandbox · no timbra» (no «Sandbox» a secas) |
| **C-07** | 👤 Jean | Variables de **Preview** en Vercel: ¿`DATABASE_URL` de Preview apunta a la misma base que Production? | Si **sí**: un preview con credenciales de Siigo sandbox escribiría filas de sandbox en la base de producción, y con el modo en Producción pediría timbrar. Opción recomendada: en Preview **borrar** `SIIGO_USERNAME`/`SIIGO_ACCESS_KEY` (la emisión falla con `missing_credentials`, no escribe nada) o apuntar Preview a otra base |

---

## 2. Día del corte

Ventana sugerida: fuera de horario de atención. **Desde C-09 hasta terminar C-12 nadie emite** (aviso a recepción).

| # | Quién | Qué | Cómo se comprueba |
|---|---|---|---|
| **C-08a** | 👤 Jean | Respaldo manual: GitHub → Actions → *Nightly backup* → *Run workflow* (`simulate_failure` = false) | Ejecución en verde y artefacto `backup-AAAA-MM-DD` descargable. Sin esto **no** se sigue |
| **C-08b** | 👤 Jean | GitHub → Actions → *Reconcile claims* → **Disable workflow** durante la ventana (evita que la reconciliación horaria compare claims de sandbox contra la cuenta de producción) | El workflow aparece como deshabilitado |
| **C-08c** | 👤 Jean + 🤖 Claude | Limpieza de datos de prueba con `docs/sql/SQL_C_corte.sql`: **PARTE 1** (solo lectura) → pegar resultado aquí → Jean confirma que todo es de prueba → **PARTE 2** (termina en `ROLLBACK`) → si los conteos cuadran, `COMMIT` Los conteos 6/4/0 de PARTE 2 son del 10-14: **copiarlos de 1b del día**. 1c sale **vacía** (ningún CUFE/Accepted; ver §0-bis si hay NC de prueba). Tras el `COMMIT`: `invoices`, `invoice_claims`, `credit_note_claims` = 0. `audit_events` no se toca |
| **C-09** | 👤 Jean | **Variables de entorno de Production** en Vercel (tabla §3) y **Redeploy** del último despliegue de producción (Deployments → ⋯ → Redeploy). Las variables solo se aplican a despliegues nuevos | 1) Inicio de sesión normal. 2) Ajustes → **Conexiones**: **Siigo** y **Provet** en verde (`GET /api/health` hace un `/auth` real contra `SIIGO_API_BASE_URL`). 3) La cola carga consultas del tenant 5904 |
| **C-10** | 👤 Jean (admin) | Ajustes → **Catálogo**: **Sincronizar catálogos** → elegir tipo **FV electrónico**, tipo **NC**, **vendedor**, **formas de pago** (Efectivo, Tarjeta, Transferencia… según Provet), **producto por cada ítem** de Provet y el **código de respaldo** → revisar ciudad por defecto (Barranquilla 08/08001) y responsabilidad fiscal (`R-99-PN`) → **Guardar** | «Guardado» en verde. SQL de solo lectura: `SELECT document_type_id, credit_note_document_type_id, seller_id, jsonb_array_length(items), payments, version, updated_at FROM catalog_mapping WHERE id=1;` → ids distintos de los de sandbox (FV sandbox `26562`, vendedor `10929`; pagos de prueba `10948`, `5636`, `8466`, `11100` deben coincidir **por id** con lo que muestra el desplegable, no solo por nombre) |
| **C-10b** | 👤 Jean (admin) | **Fijar la fecha de corte** (Fase F). **Antes de C-11.** Requisitos: `docs/sql/SQL_F_fecha_corte.sql` corrido en Supabase (V1–V4 en verde) y F.1–F.8 desplegadas. Ajustes → tarjeta **«Inicio de la app»** → **Fijar fecha de inicio** → elegir día **y hora** de Colombia (**«Usar la hora actual»** si el corte es ahora) → **Guardar** → en «¿Fijar el inicio de la app?» confirmar. Debe ser **el momento en que recepción deja de facturar a mano** lo que la app sí soporta (ver §7): todo lo que Provet finalizó antes de esa hora queda en «Anterior al inicio de la app», sin botón «Facturar». Después solo se puede mover hacia adelante, o 1 día hacia atrás | 1) La tarjeta muestra la fecha en hora de Colombia. 2) La cola muestra el filtro **«Anterior al inicio de la app (N)»** y esas filas no tienen «Facturar». 3) SQL: `SELECT billing_start_at, updated_at, updated_by FROM app_settings WHERE id=1;` → fecha no nula, y un `config.billing_start` nuevo en `audit_events` con antes/después. 4) Prueba negativa (sin facturar): en modo Producción con la fecha **vacía** la app respondería 409 `billing_start_missing`; con la fecha guardada ese error desaparece |
| **C-11** | 👤 Jean (admin) | **Requiere C-10b hecho** (sin fecha de corte guardada, Producción rechaza toda emisión). Ajustes → **Credenciales**: escribir las credenciales de Siigo (no se guardan) → **Probar conexión con Siigo** (debe salir OK) → tarjeta **Producción** → **Guardar modo de emisión** → **Pasar a Producción** | 1) Aviso verde **«Modo Producción guardado en el servidor»** (si sale rojo, no cambió nada). 2) Barra de navegación: **«Producción · facturas reales»**. 4) SQL: `SELECT mode, updated_at FROM credentials_config WHERE id=1;` → `production`, y un `config.emission_mode` nuevo en `audit_events` |
| **C-12** | 👤 Jean | **Ya no hay que sincronizar en cada PC.** Requisito: `docs/sql/SQL_C12_catalogo_siigo.sql` corrido en Supabase **antes** del despliegue y el **Sincronizar catálogos** de C-10 hecho por el admin (eso guarda el catálogo en el servidor). En cada PC que emite: entrar con el usuario de recepción, recargar con **Ctrl+F5** (si había una pestaña vieja abierta) y abrir una consulta. Solo en los PCs que se usaron con **Sandbox**: antes, cerrar todas las pestañas y borrar datos del sitio (Chrome → candado → Configuración del sitio → Borrar datos; borra también `verifiedInvoicedConsultations`, §0-bis) para que su copia local vieja no sirva de respaldo | 1) En el cajón de emisión no aparece `product_not_in_catalog`. 2) El banner no muestra «Se usa la copia del catálogo de Siigo guardada en este equipo» (si sale, el servidor no entregó el catálogo: revisar V3 y Ajustes → Conexiones; en **Producción** ese caso ya **bloquea** la emisión, no solo avisa) ni «falta el catálogo de Siigo». 3) SQL: `SELECT version, synced_at, jsonb_array_length(products) FROM siigo_catalog;` → `version` ≥ 1 y los productos de **producción** (no los 130 de sandbox). 4) Un cambio hecho por el admin (otra «Sincronizar» o «Guardar» del Catálogo) aparece en recepción en ≤ 1 min sin tocar nada. Anotar qué PCs se hicieron |
| **C-13** | 👤 Jean | Reactivar *Reconcile claims* (Enable workflow) y lanzarlo a mano (*Run workflow*) | Ejecución en verde = `CRON_SECRET` correcto en producción (401/503 en rojo indicarían secreto distinto o ausente) |

---

## 3. Variables de entorno de Production (C-09)

| Variable | Acción | Valor / nota |
|---|---|---|
| `SIIGO_USERNAME` | **cambiar** | Usuario API de producción |
| `SIIGO_ACCESS_KEY` | **cambiar** | Access key de producción (Sensitive) |
| `SIIGO_PARTNER_ID` | verificar | `factElectVet` (T10; ya no `SandboxPartner123`). Alfanumérico 3–100 o la app no envía nada |
| `SIIGO_API_BASE_URL` | **fijar** | `https://api.siigo.com` (puede ir sin Sensitive) |
| `SIIGO_BASE_URL` | **borrar** | Alias legado; si difiere del anterior la app se niega a emitir |
| `SIIGO_SANDBOX_MODE` | verificar ausente | Borrada por Jean el 2026-10-14; la app no la lee |
| `PROVET_BASE_URL` | **cambiar** | URL del tenant 5904 que dé Provet, formato `https://<host>/5904/api/0.1` |
| `PROVET_TOKEN_URL`, `PROVET_CLIENT_ID`, `PROVET_CLIENT_SECRET` | **cambiar** | OAuth2 de producción |
| `PROVET_API_KEY` | **borrar** (si existe) | Ya no se lee (2026-10-20): el semáforo de Provet usa el mismo OAuth2 que la cola |
| `JWT_SECRET`, `DATABASE_URL`, `SUPABASE_DB_CA_CERT`, `CRON_SECRET` | **no tocar** | Cambiar `JWT_SECRET` cierra todas las sesiones; `CRON_SECRET` debe seguir igual al secreto de GitHub |
| `RECONCILE_AUTO_RELEASE` | dejar sin definir (apagada) | Se activa tras ≥ 1 semana de cron en verde (decisión de Jean, T6) |
| `LEGACY_SHARED_LOGIN`, `ADMIN_PASSWORD_HASH`, `ADMIN_EMAIL`, `EMPLOYEE_*` | verificar ausentes | Borradas el 2026-10-13; el código ya no las lee |

Preview: ver C-07. No se copian credenciales de producción a Preview.

---

## 4. Primera emisión real controlada

| # | Quién | Qué | Cómo se comprueba |
|---|---|---|---|
| **C-14** | 👤 Jean | Elegir **una** consulta real de **bajo valor**, **finalizada después de la fecha de corte (C-10b)**, de un **tercero nuevo en Siigo** (cierra la ciudad de T9) con correo que Jean pueda revisar, una sola forma de pago, sin descuentos | Consulta, valor, cliente y forma de pago anotados en el registro |
| **C-15** | 👤 Jean | **«Sí, emitir»** explícito en el chat y emisión desde la cola. **Requiere C-10b y F.1–F.8 en `main`.** La consulta elegida en C-14 debe haberse finalizado **después** de la fecha de corte y **no** estar ya en Siigo Nube: si la cola la marca «Ya facturada en Siigo» o el cajón abre «Puede que ya esté facturada en Siigo Nube», **no se emite**; se elige otra | Respuesta de la app: número `FV-…`; la fila aparece en el historial |
| **C-16** | 👤 Jean + 🤖 Claude | Revisión del documento | (a) **CUFE** no vacío en el historial; (b) estado DIAN **Aceptada** (el refresco corre solo; si no, «Consultar DIAN» como admin); (c) **total igual al de Provet** (±1 centavo por línea aceptado, decisión 10.17) → cierra redondeo de T10; (d) en Siigo Nube el tercero quedó con ciudad **Barranquilla 08001** y responsabilidad correcta → cierra T9; (e) **correo** recibido por el cliente; (f) descarga **PDF** y **XML** desde el historial |
| **C-17** | 👤 Jean (con credenciales de producción en `.env.local`) | Medición de solo lectura: `npx tsx --env-file=.env.local scripts/medir-t11.ts --invoice=<id Siigo>` (forma cruda de `stamp`; ≤ 13 GET) y, opcional, `scripts/medir-t12.ts` (forma de `GET /v1/invoices/{id}` con marca `FEV:`) | Salida pegada aquí; Claude la registra en `docs/apis/EVIDENCIA_APIS.md` §1.3 / §1.14 / §1.16 → **cierra T11 P-1** (forma con CUFE). Si la forma difiere de la esperada, se abre ajuste de 11.4/11.5 **antes** de seguir facturando |
| **C-18** | 👤 Jean | Día normal de facturación, vigilando el historial | Sin documentos en «Sin respuesta DIAN» ni `Rechazada` |
| **C-19** | 👤 Jean | **Borrar las credenciales de producción de `.env.local`** tras C-17 o cualquier medición local | `grep -c SIIGO_ACCESS_KEY .env.local` → vacío o valor de sandbox |

**Qué NO cierra la primera emisión (dicho sin maquillaje):**
- **429 / `Retry-After` de T10:** no se puede provocar sin abusar del API. Sigue «sin observar»; la app ya espera dentro
  del plazo (10.8). Se registra el primer 429 que aparezca en los logs de Vercel. Riesgo abierto conocido: la NC
  **parcial** reintenta un 429 con clave nueva sin reconciliar (§H 10.24). Hasta medirlo: **no reintentar a mano una NC
  parcial que falló con 429; revisar primero en Siigo Nube si se creó.**
- **`/stamp/errors` de T11:** necesita un documento rechazado; no se fuerza un rechazo.
- **P-2** (201 crudo de nota crédito): solo si se llega a emitir una NC.

---

## 5. Plan de reversa

Principio: **no se borra nada en Siigo** y **no se re-emite a ciegas**. El claim de la consulta bloquea la doble
emisión; se respeta.

| Situación | Qué pasó | Qué hacer |
|---|---|---|
| Error **antes** de crear el documento (400/409 de Siigo: `document_settings`, id inválido, mapeo) | No existe documento; no se consumió consecutivo | Corregir C-10/C-04 y reintentar la misma consulta. Si el claim quedó `pending`/`unknown`, revisar en Siigo Nube por la marca `FEV:` en observaciones; liberar en Ajustes → **Emisiones bloqueadas** solo cuando el reconciliador pruebe la ausencia (≥ 1 h, §0-bis) |
| **Tiempo agotado / respuesta ambigua** | Puede existir el documento | **No re-emitir.** Esperar la reconciliación (busca por `FEV:<clave>`) o revisar en Siigo Nube. El claim `unknown` se libera solo con ausencia probada |
| Documento creado y **Rechazado** por la DIAN | Factura en Siigo, sin validez | **No emitirla otra vez desde la app.** Corregir y reenviar desde Siigo Nube (mensaje de la app, T11). El claim queda bloqueado hasta que el admin decida |
| Documento **Aceptado** pero con datos o valor errados | Factura DIAN válida | Anular con **nota crédito total** desde el historial (T12: solo si el original está `Accepted`; obsequios/descuentos no se anulan desde la app → Siigo Nube). Luego emitir la correcta |
| Falla general (Siigo/Provet caídos, credenciales mal) | — | 1) Avisar a recepción: facturar en Siigo Nube manualmente. 2) Si hay que volver a sandbox: **primero** modo Sandbox en Credenciales, **después** restaurar variables de sandbox en Vercel y Redeploy (al revés, una emisión intermedia iría a sandbox pidiendo timbrar). 3) Las filas de prueba borradas en C-08c están en el respaldo de C-08a si hicieran falta |
| Se perdió o corrompió la base | — | `docs/RESTAURACION_T3.md` (simulacro verificado el 2026-10-14) |

No verificado: si *Instant Rollback* de Vercel restaura también las variables de entorno del despliegue anterior. Para
volver atrás se usa el camino explícito del punto anterior (variables + Redeploy), no el rollback.

---

## 7. Regla de proceso para recepción (texto para aprobar — Jean + dueña)

> Texto de `AUDIT_REPORT.md` §19.2-C ajustado al estado real del código. **Aprobado por Jean el 2026-11-17** (con el
> punto 1 y el punto 2 actualizados por el modo «crédito» de A2). Falta la lectura de la dueña antes de entregarlo a
> recepción.

**Desde la fecha de corte:**

1. **Lo que la app factura solo se factura en la app.** Hoy eso es: **venta con una sola forma de pago y sin anticipo
   (recibo de caja)**, en uno de dos modos que fija administración en Ajustes → Mapeo: **contado** (la factura sale
   pagada) o **crédito con vencimiento el mismo día** (A2: la app emite la factura y la dueña hace después en Siigo
   Nube el recibo de abono, y pulsa «Recibo hecho»; guía en `docs/ayuda/GUIA_CREDITO.md`). Nadie la hace además a mano
   en Siigo Nube. El modo «crédito» no se activa sin la lista de `docs/PLAN_A2_FACTURA_CREDITO.md` §12 y la contadora.
2. **Lo que la app no soporta sigue a mano en Siigo Nube:** cuentas con anticipo o abono (hospitalización, RC),
   pago dividido en varias formas de pago, y venta a crédito con plazo de días. En modo crédito, **Anular** y **Emitir
   nota crédito** salen apagados en la app: se hacen en Siigo Nube con la contadora. La app **no detecta** anticipos:
   recepción **pregunta** antes de facturar (`DISENO_PAGOS.md` §5.2).
3. **Qué se ve en la cola:**
   - **«Anterior al inicio de la app»**: se finalizó antes del corte. No tiene botón; se factura en Siigo Nube.
   - **«Ya facturada en Siigo · FV-…»** (gris, sin «Facturar»): ya existe en Siigo Nube. **No se emite.** Aparece sola
     en ≤ 5 minutos tras facturar a mano.
   - **«Posible factura en Siigo»** (ámbar): hay una FV que podría ser de esta venta. Revisar en Siigo Nube **antes**
     de emitir.
   - **«No se pudo leer Siigo»**: la app no está marcando facturas hechas a mano. Antes de emitir, la app vuelve a
     comprobarlo; si no puede, **no emite** (503) y se reintenta.
4. **Si al emitir sale «Puede que ya esté facturada en Siigo Nube»:** abrir Siigo Nube, buscar al cliente y el día.
   Solo si esta consulta **no** está en esas FV se marca la casilla y se pulsa «Emitir de todos modos». Si dudan:
   **No emitir** y avisar al administrador.
5. **Si se facturó a mano y la fila no pasa a «Ya facturada en Siigo»** (el total o el documento del cliente son
   distintos en Siigo: descuento aplicado allá, NIT mal escrito, otro tercero): **no se emite desde la app.** Se avisa al
   administrador.
6. **Facturas a «consumidor final»** (documento genérico): la comprobación en vivo al emitir **no** las cubre; solo las
   marca la cola, como «Posible…». Antes de emitir una, revisar Siigo Nube.

**Límites conocidos (no se ocultan):** una FV hecha a mano con total o cliente distintos puede no casarse (R-F2, 🔴: no
hay cierre técnico, solo esta regla); un cliente con más de 300 FV da 503 en cada emisión hasta medir el filtro
combinado; la marca de la cola tiene hasta 5 min de retraso (la búsqueda al emitir es en vivo).
Cuando exista P2.7, una fila con RC abierto mostrará «Tiene anticipos» y el punto 1 se amplía.

---

## 6. Registro del corte

Una fila por paso, con fecha y evidencia (captura, salida SQL, número de documento). Sin secretos.

| Paso | Fecha | Quién | Resultado / evidencia |
|---|---|---|---|
| Revisión del checklist contra el código actual | 2026-10-20 | 🤖 Claude | §0-bis. Corregidos: nombres de UI (Catálogo, tarjetas de modo, «Probar conexión con Siigo», Conexiones, Emisiones bloqueadas), regla de desbloqueo, cron :23, caché `verifiedInvoicedConsultations`, NC en 1c, conteos de PARTE 2 |
| Checklist escrito y verificado contra el código | 2026-10-14 | 🤖 Claude | Este archivo + `docs/sql/SQL_C_corte.sql`. Corregidos en la rama: aviso falso de guardado del modo y etiqueta «Sandbox» fija (tests en `emissionModeState.test.ts`) |
| C-01 | 2026-10-14 | 👤 Jean | **Pendiente.** Sigue en Hobby. Decisión: no bloquea la preparación (C-02…C-13, sin facturas reales), **sí bloquea C-15** (primera factura DIAN real) |
| C-02 | 2026-10-14 | 👤 Jean | ✅ Fluid compute activado (según Jean; sin captura) |
| C-03 | 2026-10-14 | 👤 Jean | ✅ Jean tiene credenciales de producción de Siigo y de Provet (no compartidas en el chat). Se validan en C-09 |
| C-04 | 2026-10-14 | 👤 Jean | ✅ según Jean: la clínica ya factura electrónicamente con esa resolución en Siigo. Se confirma al ver FV/NC electrónicos en el desplegable de C-10 |
| C-05 | 2026-10-08 | Provet (Peter) | ✅ Tenant 5904 habilitado con la misma plantilla de solo lectura del sandbox; credenciales enviadas a a.herazo.ceo@… Provet pide repetir las verificaciones del sandbox en producción → **C-05b**. `partial_refund` no se pide (la app solo lee de Provet) |
| C-06 | 2026-10-14 | 🤖 Claude | ✅ «mergea» de Jean → PR #51 mergeado a `main` (despliegue automático a producción) |
| C-07 | 2026-10-14 | 👤 Jean | ⚠️ Preview **comparte** la base de Production. Acción pendiente **antes de C-11**: borrar `SIIGO_USERNAME` y `SIIGO_ACCESS_KEY` del entorno Preview en Vercel |
| Bloqueo 🔴 cola (AUDIT §2) | 2026-10-14 | 🤖 Claude | Arreglo en la rama (lotes paralelos de `/invoicerow/` + mensaje de presupuesto). Simulación 38,2 s → 18,1 s a 1 s/página. **Pendiente:** «mergea» de Jean, desplegar y confirmar en Vercel → Logs la línea JSON de la cola (`totalMs` < 60.000, sin 429) con Provet 5904 |
| Bloqueo 🔴 cola, 2.ª parte | 2026-10-14 | 👤 Jean + 🤖 Claude | Tras #52 la cola da **502 `requests_limit`** (429 en `/invoicerow/`). Arreglo: caché de filas por factura (`invoiceRowCache.ts`). Pendiente: «mergea», desplegar y confirmar que la cola carga y que la línea JSON del log no trae 429 |
| C-05b | | | |
| C-07 | 2026-10-20 | 👤 Jean | ✅ `SIIGO_USERNAME`, `SIIGO_ACCESS_KEY`, `SIIGO_PARTNER_ID`, `SIIGO_API_BASE_URL` solo en Production (captura). Borradas por no leerse en el código: `SIIGO_CLIENT_ID`, `SIIGO_CLIENT_SECRET`, `NEXT_PUBLIC_ENVIRONMENT_MODE`. `NODE_ENV` se deja: cookies `vet_session`/`vet_role` con Secure ⇒ vale `production`. `BLOB_*` se dejan (integración; solo `scripts/migrate-blob-to-postgres.ts`) hasta después del corte. Preview sigue compartiendo `DATABASE_URL`: no usar Preview durante el corte |
| C-08a | 2026-10-20 | 👤 Jean | ✅ *Nightly backup* manual en verde, artefacto `backup-2026-10-20` (43,9 KB), restore check fuente = restaurado, RLS en 9 tablas. Conteos: invoices 6, invoice_claims 4, credit_note_claims 0, audit_events 831 |
| C-08b | 2026-10-20 | 👤 Jean | ✅ *Reconcile claims* «disabled manually» (captura) |
| C-08c | 2026-10-20 | 👤 Jean + 🤖 Claude | ✅ PARTE 1: modo `sandbox` (desde 2026-09-01); 1c vacía; 6 facturas Draft sin CUFE, `stamp_requested` NULL, `10000004850`–`10000004919`, 1–5 sep (consultas 34, 12, 33, 38, 18, 19; 38 y 19 sin claim); 4 claims `emitted`. Jean: «eran del sandbox de Provet». Ensayo ROLLBACK ⇒ 1b sigue 6/4/0/0 (el editor de Supabase respeta BEGIN/ROLLBACK). COMMIT ⇒ 1b = 0/0/0/0. Cierra R-M6 |
| C-09 | 2026-10-20 | 👤 Jean | Variables Siigo + Provet de producción y Redeploy hechos **antes** de C-08 (orden alterado; sin emisiones: recepción aún no tiene la app, modo Pruebas). Verificación de Conexiones: pendiente |
| C-10 | 2026-10-20 | 👤 Jean + 🤖 Claude | En curso: ~59 ítems mapeados a mano contra 2.361 productos de Siigo. Botón **«Sugerir coincidencias»** en la rama: sugiere solo lo inequívoco (código propio de Provet = código de Siigo con un único producto; si no, nombre normalizado igual a un único producto), como cambios sin guardar con etiqueta «Sugerido · por código/nombre»; duplicados (p. ej. ketamina) quedan para revisar. Sugerir dio 1.690 de ~2.154; quedan **464 sin producto**. Botón **«Descargar sin mapear (CSV)»** en la rama (UTF-8 BOM, «;»): id, código, nombre, tipo Provet (`type_code`), archivado, oculto, mejor coincidencia Siigo + parecido %; resumen por tipo y archivados/ocultos en pantalla; cero llamadas nuevas. Uso reciente (90 d) NO hecho: `item__in` en `/invoicerow/` sin verificar. Pendiente: «mergea», deploy, descargar, filtrar en Excel, llevar a la contadora |
| Hallazgo F (duplicado por factura manual) | 2026-10-20 | 👤 Jean + 🤖 Claude | 🔴 Con la app en Pruebas, la consulta **#16471** ($90.000) sale «Por facturar», pero **FV-3-19861** ya existe en Siigo Nube (hecha a mano, aceptada por la DIAN, pagada). La app solo conoce sus propias emisiones (`invoice_claims`); en Producción «Emitir» crearía una **segunda FV real**. Plan: `docs/AUDIT_REPORT.md` §19 (fecha de corte + lectura de Siigo). **Bloquea C-11 y C-15** hasta F.1–F.8 en `main`. Siguiente paso: 👤 F.0 `npx tsx --env-file=.env.local scripts/medir-corte-app.ts --consulta=16471 --fv=FV-3-19861` (solo GET) y pegar la salida; luego C-19 |
| F.0 (medición fase F) | 2026-10-20 | 👤 Jean + 🤖 Claude | ✅ 18 peticiones, 0 × 429 (`docs/apis/EVIDENCIA_APIS.md` §1.19, §2.15). Fecha de finalización = `invoice_date`; `/v1/invoices` filtra por cliente y por fecha; la regla habría casado #16471 (documento, total y día iguales). #16471 se facturó a mano **12 min** después de finalizarse: hoy se factura a mano casi todo el mismo día. C-11 sigue bloqueada hasta F.1–F.8 (`AUDIT_REPORT.md` §19.6) |
| F.1 (fecha de corte: tabla + ruta) | 2026-10-20 | 🤖 Claude | ✅ Código en la rama `claude/great-ride-8ekqyr` (`AUDIT_REPORT.md` §19.7). 👤 **Antes de desplegarlo:** correr `docs/sql/SQL_F_fecha_corte.sql` en Supabase y comprobar V1–V4 (4 columnas, 1 fila `id = 1` con `billing_start_at` NULL, RLS `t`). Sin la tabla, la ruta responde 503. La UI llega en F.4; C-11 sigue bloqueada hasta F.1–F.8 |
| F.2 (regla de corte en la cola) | 2026-10-20 | 🤖 Claude | ✅ Código en la rama (`AUDIT_REPORT.md` §19.8). Regla pura + estado `FUERA_DE_CORTE`; **todavía sin efecto**: el cableado en las rutas es F.2b. C-11 sigue bloqueada hasta F.1–F.8 |
| F.2b (corte cableado en la cola) | 2026-10-20 | 🤖 Claude | ✅ Código en la rama (`AUDIT_REPORT.md` §19.9). Con fecha de corte guardada, lo finalizado antes sale «Anterior al inicio de la app» en la cola y el sondeo ligero no lo reactiva. 👤 Requiere `docs/sql/SQL_F_fecha_corte.sql` aplicado (sin él la cola queda «Sin verificar»). El servidor todavía no rechaza la emisión: eso es F.3. C-11 sigue bloqueada hasta F.1–F.8 |
| F.3 (corte en el servidor) | 2026-10-20 | 🤖 Claude | ✅ Código en la rama (`AUDIT_REPORT.md` §19.10). `POST /api/invoices` rechaza antes del claim: **Producción sin fecha de corte** → 409 `billing_start_missing`; venta finalizada antes del corte (o sin fecha legible) → 409 `before_billing_start`. Una consulta que la app ya emitió responde «ya fue facturada» aunque el corte se mueva. 👤 Requiere `docs/sql/SQL_F_fecha_corte.sql` aplicado: sin la fila, **toda** emisión responde 503 (también en Pruebas). C-11 sigue bloqueada hasta F.1–F.8 |
| C-12 (catálogo de Siigo en el servidor) | 2026-10-21 | 🤖 Claude | ✅ Código en la rama. 👤 **Antes de desplegarlo:** correr `docs/sql/SQL_C12_catalogo_siigo.sql` y comprobar V1–V4 (1 fila `id = 1`, `version` 0, RLS `t`). Sin la tabla: `GET /api/catalogs` y `POST /api/catalogs/sync` responden 503 (cada PC cae a su copia local con aviso; el sync no guarda). `POST /api/catalogs/sync` pasa a **solo admin**. Tamaño: ver V5 tras el primer sync de producción |
| F.8 (búsqueda en vivo en Siigo al emitir) | 2026-10-21 | 🤖 Claude | ✅ Código en la rama (`AUDIT_REPORT.md` §19.17). Antes del claim, `POST /api/invoices` busca en Siigo las FV de ese cliente (mismo total, ±1 día); si hay alguna sin confirmar → 409 y el cajón abre «Puede que ya esté facturada en Siigo Nube». Siigo no responde → 503, no emite. Límite conocido: FV a consumidor final solo las marca la cola (≤ 5 min) |
| F.4–F.7 (UI de corte, regla y marca de Siigo) | 2026-10-21 | 🤖 Claude | ✅ Código en la rama (`AUDIT_REPORT.md` §19.12–§19.15): tarjeta «Inicio de la app» en Ajustes, filtro «Anterior al inicio de la app», marcas «Ya facturada en Siigo» / «Posible factura en Siigo» y aviso «No se pudo leer Siigo». 👤 Pendiente de verificación manual en navegador con `app_settings` creada |
| F.9 (docs y checklist) | 2026-10-21 | 🤖 Claude | ✅ C-10b añadido; C-11/C-14/C-15 dependen de F.1–F.8; §7 texto de recepción (**👤 Jean aprueba el texto**). `AUDIT_REPORT.md` §19.18 |
| C-10b | | | |
| C-11 | | | |
| C-12 | | | |
| C-13 | | | |
| C-14 | | | |
| C-15 | | | |
| C-16 | | | |
| C-17 | | | |
| C-18 | | | |
| C-19 | | | |

## Plan O — pendientes manuales tras el primer uso (2026-11-17)

Código de O1–O4 listo en la rama (ver `docs/PLAN_OPERACION_PRODUCCION.md`, «Estado de ejecución»). Lo que falta es de 👤 Jean y no tiene tarea de código:

| # | Quién | Qué | Cómo se comprueba |
| :--- | :--- | :--- | :--- |
| O-m1 | 👤 Jean | Llaves de Siigo en **Vercel Producción**: `SIIGO_USERNAME`, `SIIGO_ACCESS_KEY`, `SIIGO_PARTNER_ID=factElectVet`, `SIIGO_API_BASE_URL=https://api.siigo.com`; borrar `SIIGO_BASE_URL` si existe; **Redeploy**. El formulario de Credenciales no las guarda (H-5) | Ajustes → Conexiones en verde (no el formulario) |
| O-m2 | 👤 Jean + contadora | Código de respaldo (producto genérico de Siigo) en Ajustes → Mapeo (H-6, P-O2). Sin urgencia | Una finalizada sin líneas ya no pide «producto de respaldo» |
| O-m3 | 👤 Jean | `DIRECT_EMISSION_ENABLED=true` y encender «Facturar directo» según la lista de `docs/PLAN_FACTURAR_DIRECTO.md` §12 | Botón «Facturar» directo en la cola |
| O-m4 | 👤 Jean → contadora | P-O1: ¿hace falta un documento fiscal por un control gratis ($ 0)? Si «no»: O5 y O6 **no se hacen**. P-O3 ya resuelta: filtro «Sin cobro» (opción A) | Respuesta anotada en el plan |

