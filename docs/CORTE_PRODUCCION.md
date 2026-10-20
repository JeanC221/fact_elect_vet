# Corte a producción — checklist (Fase C)

Provet Cloud (producción, tenant 5904) → Siigo Nube (producción) → DIAN.
Escrito el 2026-10-14 contra el código de la rama `claude/great-ride-8ekqyr`, no de memoria. Cada paso dice
**quién** lo hace (👤 Jean / 🤖 Claude), **qué** se hace y **cómo se comprueba**. Se ejecutan en orden. Un paso
sin comprobación en verde bloquea el siguiente.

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
| El catálogo de productos y formas de pago con que **cada PC** arma las líneas está en `localStorage` del navegador, sin TTL; solo lo refresca «Sincronizar» en `/settings/mapping` (solo admin) | `hooks/emissionOptionsStorage.ts:19-25` | Cada PC que emite necesita limpieza + sincronización (C-12) |
| Token de Siigo en memoria por instancia, clave = partner + hash(usuario:llave) | `siigoAuth.ts:36, 96-105` | Cambiar credenciales + redesplegar basta; no hay caché en BD que limpiar |
| No existe columna de «ambiente» en las tablas; la única señal es `invoices.stamp_requested` | `api/invoices/route.ts:613` | La limpieza (C-08) se apoya en «no hay ningún documento con CUFE» |
| **Corregido en esta rama (2026-10-14):** `/settings/credentials` mostraba «Credenciales validadas — modo Producción» aunque el `PUT` fallara; la barra de navegación y Mapeo decían «Sandbox» fijo | `settings/credentials/page.tsx`, `components/EmissionModeTag.tsx`, `mappers/emissionModeState.ts` (`modeSaveOutcome`, `emissionModeTag`) | El aviso verde ahora solo sale con un 2xx del servidor, y la etiqueta del encabezado refleja el modo que responde el servidor: **«Producción · timbra DIAN»** / «Sandbox · no timbra» / «Modo sin confirmar» |

---

## 1. Requisitos previos (go / no-go) — sin ellos no hay corte

| # | Quién | Qué | Cómo se comprueba |
|---|---|---|---|
| **C-01** | 👤 Jean (dueña) | **Vercel Pro** activo en el equipo del proyecto `fact-elect-vet` (Hobby prohíbe uso comercial, T-3). Vercel → Settings → Billing → Upgrade | El dashboard muestra «Pro». Hoy el conector de Vercel de Claude da 403 en ese equipo: lo confirma Jean con captura |
| **C-02** | 👤 Jean | **Fluid compute** activado (Settings → Functions). En Pro con Fluid, `maxDuration` por defecto es 300 s y el máximo 800 s; el código ya fija 300/80/60 por ruta (P-3) | Captura del ajuste. Sin Fluid, los 300 s de emisión y reconciliación no están garantizados |
| **C-03** | 👤 Jean | Credenciales de **producción de Siigo**: usuario API + access key de la cuenta de la clínica (T-1) | C-09/C-10: `/auth` responde 200 |
| **C-04** | 👤 Jean (dueña / contadora) | **Resolución DIAN de facturación electrónica activa** en Siigo, y comprobante **FV electrónico** y **NC electrónica** creados en Siigo Nube (T-2) | En C-10 aparecen en el desplegable de tipos de documento. Anotar el nombre y el consecutivo esperado |
| **C-05** | 👤 Jean (Provet) | **Tenant de producción de Provet (5904) habilitado** para la integración (a 2026-10-07 soporte dijo «aún no»), con los permisos `settings-items`, `settings-department`, `settings-department-finance` y credenciales OAuth + API key | C-09: semáforo Provet en verde y la cola carga consultas reales |
| **C-05b** | 👤 Jean (credenciales Provet de producción en `.env.local`) | Verificación **solo GET** pedida por Peter: `npx tsx --env-file=.env.local scripts/verificar-permisos-provet.ts` y `npx tsx --env-file=.env.local scripts/verificar-lock-date.ts` con `PROVET_BASE_URL` del tenant 5904. Después, C-19 (borrar credenciales de `.env.local`) | Los 7 catálogos, `settings/department` y `financial_period_lock_date` responden **200** (como en sandbox, `EVIDENCIA_APIS.md §2.11-bis`). Salida pegada aquí y reenviada a Peter. Cualquier 403 = reclamarlo antes de C-09 |
| **C-06** | 🤖 Claude → 👤 Jean | Esta rama **mergeada a `main`** (corrige el aviso falso del modo y la etiqueta «Sandbox» fija) y desplegada | Barra de navegación muestra «Sandbox · no timbra» (no «Sandbox» a secas) |
| **C-07** | 👤 Jean | Variables de **Preview** en Vercel: ¿`DATABASE_URL` de Preview apunta a la misma base que Production? | Si **sí**: un preview con credenciales de Siigo sandbox escribiría filas de sandbox en la base de producción, y con el modo en Producción pediría timbrar. Opción recomendada: en Preview **borrar** `SIIGO_USERNAME`/`SIIGO_ACCESS_KEY` (la emisión falla con `missing_credentials`, no escribe nada) o apuntar Preview a otra base |

---

## 2. Día del corte

Ventana sugerida: fuera de horario de atención. **Desde C-09 hasta terminar C-12 nadie emite** (aviso a recepción).

| # | Quién | Qué | Cómo se comprueba |
|---|---|---|---|
| **C-08a** | 👤 Jean | Respaldo manual: GitHub → Actions → *Nightly backup* → *Run workflow* (`simulate_failure` = false) | Ejecución en verde y artefacto `backup-AAAA-MM-DD` descargable. Sin esto **no** se sigue |
| **C-08b** | 👤 Jean | GitHub → Actions → *Reconcile claims* → **Disable workflow** durante la ventana (evita que la reconciliación horaria compare claims de sandbox contra la cuenta de producción) | El workflow aparece como deshabilitado |
| **C-08c** | 👤 Jean + 🤖 Claude | Limpieza de datos de prueba con `docs/SQL_C_corte.sql`: **PARTE 1** (solo lectura) → pegar resultado aquí → Jean confirma que todo es de prueba → **PARTE 2** (termina en `ROLLBACK`) → si los conteos cuadran, `COMMIT` | 1c sale **vacía** (ningún CUFE/Accepted). Tras el `COMMIT`: `invoices`, `invoice_claims`, `credit_note_claims` = 0. `audit_events` no se toca |
| **C-09** | 👤 Jean | **Variables de entorno de Production** en Vercel (tabla §3) y **Redeploy** del último despliegue de producción (Deployments → ⋯ → Redeploy). Las variables solo se aplican a despliegues nuevos | 1) Inicio de sesión normal. 2) Ajustes → semáforo de salud: **Siigo** y **Provet** en verde (`GET /api/health` hace un `/auth` real contra `SIIGO_API_BASE_URL`). 3) La cola carga consultas del tenant 5904 |
| **C-10** | 👤 Jean (admin) | Ajustes → **Mapeo**: **Sincronizar** → elegir tipo **FV electrónico**, tipo **NC**, **vendedor**, **formas de pago** (Efectivo, Tarjeta, Transferencia… según Provet), **producto por cada ítem** de Provet y el **código de respaldo** → revisar ciudad por defecto (Barranquilla 08/08001) y responsabilidad fiscal (`R-99-PN`) → **Guardar** | «Guardado» en verde. SQL de solo lectura: `SELECT document_type_id, credit_note_document_type_id, seller_id, jsonb_array_length(items), payments, version, updated_at FROM catalog_mapping WHERE id=1;` → ids distintos de los de sandbox (FV sandbox `26562`, vendedor `10929`; pagos de prueba `10948`, `5636`, `8466`, `11100` deben coincidir **por id** con lo que muestra el desplegable, no solo por nombre) |
| **C-11** | 👤 Jean (admin) | Ajustes → **Credenciales**: escribir las credenciales (solo se valida formato; no se guardan) → **Probar conexion** (debe salir OK) → interruptor **Producción** → Guardar | 1) Aviso verde **«Modo Producción guardado en el servidor»** (si sale rojo, no cambió nada). 2) Insignia `stamp.send = true`. 3) Barra de navegación: **«Producción · timbra DIAN»**. 4) SQL: `SELECT mode, updated_at FROM credentials_config WHERE id=1;` → `production`, y un `config.emission_mode` nuevo en `audit_events` |
| **C-12** | 👤 Jean | **En cada PC que emite:** borrar datos del sitio (Chrome → candado → Configuración del sitio → Borrar datos) → entrar como **admin** → Mapeo → **Sincronizar** (no hace falta Guardar) → cerrar sesión → entrar con el usuario de recepción | En el cajón de emisión no aparece `product_not_in_catalog` y el banner de modo no muestra advertencia. Anotar qué PCs se hicieron |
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
| **C-14** | 👤 Jean | Elegir **una** consulta real de **bajo valor**, de un **tercero nuevo en Siigo** (cierra la ciudad de T9) con correo que Jean pueda revisar, una sola forma de pago, sin descuentos | Consulta, valor, cliente y forma de pago anotados en el registro |
| **C-15** | 👤 Jean | **«Sí, emitir»** explícito en el chat y emisión desde la cola | Respuesta de la app: número `FV-…`; la fila aparece en el historial |
| **C-16** | 👤 Jean + 🤖 Claude | Revisión del documento | (a) **CUFE** no vacío en el historial; (b) estado DIAN **Aceptada** (el refresco corre solo; si no, «Consultar DIAN» como admin); (c) **total igual al de Provet** (±1 centavo por línea aceptado, decisión 10.17) → cierra redondeo de T10; (d) en Siigo Nube el tercero quedó con ciudad **Barranquilla 08001** y responsabilidad correcta → cierra T9; (e) **correo** recibido por el cliente; (f) descarga **PDF** y **XML** desde el historial |
| **C-17** | 👤 Jean (con credenciales de producción en `.env.local`) | Medición de solo lectura: `npx tsx --env-file=.env.local scripts/medir-t11.ts --invoice=<id Siigo>` (forma cruda de `stamp`; ≤ 13 GET) y, opcional, `scripts/medir-t12.ts` (forma de `GET /v1/invoices/{id}` con marca `FEV:`) | Salida pegada aquí; Claude la registra en `EVIDENCIA_APIS.md` §1.3 / §1.14 / §1.16 → **cierra T11 P-1** (forma con CUFE). Si la forma difiere de la esperada, se abre ajuste de 11.4/11.5 **antes** de seguir facturando |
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
| Error **antes** de crear el documento (400/409 de Siigo: `document_settings`, id inválido, mapeo) | No existe documento; no se consumió consecutivo | Corregir C-10/C-04 y reintentar la misma consulta. Si el claim quedó `pending`/`unknown`, revisar en Siigo Nube por la marca `FEV:` en observaciones antes de liberar (Ajustes → panel de claims, admin) |
| **Tiempo agotado / respuesta ambigua** | Puede existir el documento | **No re-emitir.** Esperar la reconciliación (busca por `FEV:<clave>`) o revisar en Siigo Nube. El claim `unknown` se libera solo con ausencia probada |
| Documento creado y **Rechazado** por la DIAN | Factura en Siigo, sin validez | **No emitirla otra vez desde la app.** Corregir y reenviar desde Siigo Nube (mensaje de la app, T11). El claim queda bloqueado hasta que el admin decida |
| Documento **Aceptado** pero con datos o valor errados | Factura DIAN válida | Anular con **nota crédito total** desde el historial (T12: solo si el original está `Accepted`; obsequios/descuentos no se anulan desde la app → Siigo Nube). Luego emitir la correcta |
| Falla general (Siigo/Provet caídos, credenciales mal) | — | 1) Avisar a recepción: facturar en Siigo Nube manualmente. 2) Si hay que volver a sandbox: **primero** modo Sandbox en Credenciales, **después** restaurar variables de sandbox en Vercel y Redeploy (al revés, una emisión intermedia iría a sandbox pidiendo timbrar). 3) Las filas de prueba borradas en C-08c están en el respaldo de C-08a si hicieran falta |
| Se perdió o corrompió la base | — | `docs/RESTAURACION_T3.md` (simulacro verificado el 2026-10-14) |

No verificado: si *Instant Rollback* de Vercel restaura también las variables de entorno del despliegue anterior. Para
volver atrás se usa el camino explícito del punto anterior (variables + Redeploy), no el rollback.

---

## 6. Registro del corte

Una fila por paso, con fecha y evidencia (captura, salida SQL, número de documento). Sin secretos.

| Paso | Fecha | Quién | Resultado / evidencia |
|---|---|---|---|
| Checklist escrito y verificado contra el código | 2026-10-14 | 🤖 Claude | Este archivo + `docs/SQL_C_corte.sql`. Corregidos en la rama: aviso falso de guardado del modo y etiqueta «Sandbox» fija (tests en `emissionModeState.test.ts`) |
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
| C-08a | | | |
| C-08b | | | |
| C-08c | | | |
| C-09 | | | |
| C-10 | | | |
| C-11 | | | |
| C-12 | | | |
| C-13 | | | |
| C-14 | | | |
| C-15 | | | |
| C-16 | | | |
| C-17 | | | |
| C-18 | | | |
| C-19 | | | |
