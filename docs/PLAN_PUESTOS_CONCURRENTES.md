# Plan PC — Puestos concurrentes: varios PCs emitiendo y una cuenta en varios PCs

- **Fecha:** 2026-11-19. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** plan **aprobado por Jean** (2026-11-19; defaults de §4: PC9 no se hace). Ejecución: `/subtarea PC<n>`. Prefijo `PC` = *Puestos Concurrentes*; no confundir con las `M.*` de `AUDIT_REPORT.md` §16.
- **Origen:** auditoría de lectura del 2026-11-19 sobre emisión simultánea desde 2–3 PCs y una cuenta usada en 3 PCs. Sin ejecutar nada contra Siigo, Provet ni Postgres: los tests `*.pg.test.ts` existentes no se corrieron en esa auditoría.
- Etiquetas: **[CÓDIGO]** leído en el repo · **No lo sé**.

## 0. Hallazgos

Verificado y **sin tarea**: un solo `INSERT … ON CONFLICT` elige al ganador del claim entre PCs y lambdas; las escrituras posteriores al POST van protegidas por `attempt_started_at` (µs); el reconciliador no decide antes de 15 min (piso 10) y una emisión dura ≤ 300 s; anulación total y NC parcial comparten mutex; modo sandbox/producción, pagos e ítems se revalidan en servidor; `catalog_mapping` (`version`) y la fecha de corte (`FOR UPDATE`) tienen control de concurrencia.

| # | Hallazgo | Fuente |
| :--- | :--- | :--- |
| H-1 | **El servidor no compara `document.id` ni `seller` de la factura con `catalog_mapping`.** `readCatalogMapping` solo lee pagos, ítems, modo de pago y el interruptor de directo. Un PC con el mapeo de hasta 60 s de antigüedad (sondeo `CATALOG_POLL_MS`) puede timbrar con otro comprobante o vendedor. En **Producción** el respaldo local del navegador ya está cerrado (`catalog_unconfirmed`); la ventana abierta es la del sondeo. La NC sí lo fija en servidor | [CÓDIGO] `invoices/route.ts:101`; `emissionModeState.ts:111-116`; `credit-notes/route.ts:62`; `AUDIT_REPORT.md` D16 («no se comparan»), nunca cerrado |
| H-2 | **`PUT /api/emission-mode` es «el último gana».** Sin versión, sin `FOR UPDATE` y con `updated_at` tomado del reloj del cliente. Es el único interruptor de `stamp.send`. Una pestaña vieja de un admin revierte el modo sin aviso | [CÓDIGO] `emission-mode/route.ts:114-120`; contraste: `catalog-mapping` (versión) y `billingStartStore.ts:97` |
| H-3a | Cuenta compartida: el límite de login es **por email** (5 fallos/15 min), así que un error de tipeo en un PC bloquea la cuenta en los 3 | [CÓDIGO] `loginRateLimit.ts` (`RATE_LIMIT_POLICIES.email`) |
| H-3b | A la misma persona en otro PC se le dice «**<su nombre>** tiene abierta esta consulta» / «está emitiendo» | [CÓDIGO] `EditLockNotice.tsx:21`; `queueState.ts:153` |
| H-3c | La auditoría registra a la persona, no el PC (`emitted_by`, `attempt_by`, `actor_user_id`; sin columna de puesto). Con una cuenta compartida no se puede saber qué PC emitió | [CÓDIGO] `auditEvent.ts:127-139` |
| H-4 | **Nunca se midió el número de instancias calientes.** Tokens, `queueReadCache`, índice de Siigo y `queueCutoffFacts` son por instancia. Siigo: 100 req/min por empresa en producción y **10/min en sandbox**, compartidos por todos los PCs. Tres PCs emitiendo en sandbox pueden dar 429 | [CÓDIGO] `AUDIT_REPORT.md:1424`; `API_SIIGO_REFERENCIA_COMPLETA.md:105` |
| H-5 | Obsoleto: `AUDIT_REPORT.md §9.2-F` dice que dos pestañas del mismo navegador son un solo puesto; desde M.7 son dos (`getTabId`) | [CÓDIGO] `deviceIdStorage.ts:21` |

No requieren tarea: el sondeo liviano devuelve `null` en una instancia sin hechos recientes (se ve a los 20 s y no a los 5 s; solo UX, el claim protege) y el bloqueo de edición es solo consultivo por diseño.

## 1. Tareas

Gates de `.claude/CLAUDE.md` en todas. «Δ ≤ 0» = el archivo, si ya pasa de 150 líneas, no crece (la lógica nueva va a un archivo nuevo < 150). `src/app/**` está fuera del límite de líneas. Los `.pg` necesitan Postgres real.

| # | Qué | Archivos | Modelo | `/code-review high` | Criterio de aceptación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **PC0** | Registrar el plan y el prefijo `PC` en la skill | este archivo, `docs/README.md`, `docs/PROJECT_STATE.md`, `.claude/skills/subtarea/SKILL.md` | Haiku | No | ✅ (este commit) |
| **PC1** | **H-1, mapper puro.** `checkPayloadDocumentSeller(payload, saved)`: ok si `payload.document.id === saved.documentTypeId` y `payload.seller === saved.sellerId`; si difiere ⇒ `emission_setting_mismatch` con mensaje en español («El comprobante o el vendedor de Ajustes cambió. Recargue la página y vuelva a emitir. No se envió nada a Siigo y la consulta no quedó bloqueada.»); si el guardado es `null` o ilegible ⇒ `missing_emission_setting` (falla en voz alta, nunca «sin comparar») | `src/mappers/payloadSettingsGuard.ts` (nuevo, < 150) + test | **Opus** | **Sí** (§2) | RED→GREEN: coincide ⇒ ok; difiere comprobante; difiere vendedor; ambos; guardado `null` en cada uno; tipos distintos (string vs number) no coinciden en silencio. Sin tocar el payload |
| **PC2** | **H-1, ruta.** `readCatalogMapping` lee también `document_type_id` y `seller_id` (**la misma consulta**) y `emitInvoice` llama a PC1 **después** de leer el mapeo y **antes** del claim y de autenticar en Siigo. Vale para `origin: "drawer"` y `"direct"`. Fila ausente o columnas no numéricas ⇒ 503 `missing_emission_setting`, igual que el resto de lecturas de ese mapeo. Evento de auditoría: el código nuevo en la tabla de rechazos de `invoice.emit` | `src/app/api/invoices/route.ts` (src/app), `src/mappers/auditEvent.ts` (**Δ ≤ 0**) + `route.test.ts` + `route.concurrency.pg.test.ts` | **Opus** | **Sí** (§2) | Tests: coincide ⇒ el flujo de hoy sin cambios (golden de contado intacto); difiere ⇒ 409, **0 claim, 0 autenticación de Siigo, 0 POST**, auditado `blocked`; directo igual; una sola consulta a `catalog_mapping`; mapeo ilegible ⇒ 503. Depende de PC1 |
| **PC3** | **H-1, cliente.** Traducir los dos códigos nuevos (`emission_setting_mismatch`, `missing_emission_setting`) a su mensaje en español con la acción rápida «Recargar». Nunca «retener» la consulta: no hay claim. Texto de ayuda nuevo como `porRevisar`; pasa a `aprobado` solo con el «sí» de Jean en esa sesión | `src/services/errorTranslator.ts` (657, **Δ ≤ 0**: la tabla nueva en archivo nuevo), `src/content/ayuda.ts`, `docs/ayuda/TEXTOS.md` + tests | Sonnet | No | `translateSiigoError` devuelve mensaje, severidad `warning` y `retryable: true` para ambos; `holdsEmission` es `false`; `pendientesDeRevision()` lista el texto nuevo. Depende de PC2 |
| **PC4** | **H-2, servidor.** `PUT /api/emission-mode` exige `expectedMode` (`"sandbox" \| "production" \| null` = sin fila). En una transacción: `INSERT … ON CONFLICT DO NOTHING`, `SELECT … FOR UPDATE`, comparar; si difiere ⇒ 409 `emission_mode_conflict` con el modo actual en el mensaje. `updated_at` pasa a la hora del servidor (`date_trunc('milliseconds', now())`); el `updatedAt` del cuerpo se acepta y se ignora. **Sin DDL.** Auditoría: `config.emission_mode` guarda `from` y `to` | `src/app/api/emission-mode/route.ts` (src/app), `src/services/emissionModeStore.ts` (47), `src/mappers/credentials.ts` (116), `src/mappers/auditEvent.ts` (**Δ ≤ 0**) + `route.test.ts` + `route.pg.test.ts` nuevo | **Opus** | **Sí** (§2) | RED→GREEN: sin `expectedMode` ⇒ 400; coincide ⇒ 200; difiere ⇒ 409 y la fila intacta; dos PUT simultáneos con el mismo `expectedMode` ⇒ uno 200 y otro 409 (`.pg`, Postgres real); la fila ausente + `null` ⇒ crea; el GET y `readCredentialsConfig` sin cambios |
| **PC5** | **H-2, cliente.** El formulario de credenciales envía `expectedMode` = el modo **leído del servidor** al abrir (nunca la copia de `localStorage`); un 409 muestra el mensaje, recarga el modo del servidor y no cambia nada local. Texto del 409 sin mockup (reusa la barra de error) | `src/components/CredentialsForm.tsx` (240, **Δ ≤ 0**), `src/app/settings/credentials/page.tsx` (src/app), `src/hooks/emissionOptionsStorage.ts` (223, **Δ ≤ 0**) + tests | Sonnet | No | Con el servidor en `sandbox` y la copia local en `production`, el cuerpo lleva `sandbox`; 409 ⇒ mensaje en español y el modo mostrado pasa al del servidor; guardar sin leer antes el servidor está deshabilitado. Depende de PC4 |
| **PC6** | **H-3b, servidor.** Un campo `sameUser` (booleano) en el bloqueo de edición y en `attemptName` de la cola: `l.editing_user_id = $sessionUser` / `c.attempt_by = $sessionUser`, calculado en el mismo SELECT. Nunca se manda un id | `src/services/queueStateStore.ts` (265, **Δ ≤ 0**), `src/services/editLockStore.ts` (277, **Δ ≤ 0**), `src/services/queueStateCross.ts` (123), `src/mappers/queueState.ts` (286, **Δ ≤ 0**), `src/mappers/queueStateWire.ts`, rutas `consultations`, `queue-state` y `consultations/[id]/editing` + tests y `.pg` | Sonnet | **Sí** (toca el cruce de la cola; el claim no cambia) | Sesión sin persona (`sessionUserId` nulo) ⇒ `false`; misma persona ⇒ `true`; otra ⇒ `false`; el estado fiscal de la fila **no** depende del campo; el esquema del cliente lo tolera ausente |
| **PC7** | **H-3b, textos.** Si `sameUser`: «**Usted** la tiene abierta en otro puesto desde HH:MM» / «Usted la está emitiendo desde otro puesto». Si no, igual que hoy. Textos de ayuda `porRevisar` hasta el «sí» de Jean | `src/components/EditLockNotice.tsx` (66), `src/components/QueueStateBadge.tsx`, `src/content/ayuda.ts` + tests de render | Sonnet | No | Render de cada estado con `sameUser` verdadero, falso y ausente; ningún texto aprobado queda contradiciendo la pantalla. Depende de PC6 |
| **PC8** | **H-3c, puesto en la auditoría.** El navegador manda `X-Puesto` = los 8 primeros caracteres de `getDeviceId()` (el id persistente del navegador: identifica el PC, no a la persona) en emisión, NC parcial, anulación y bloqueo. `withAudit` lo copia a `detail.puesto` en los eventos fiscales. Valida `^[0-9a-f]{8}$`; si falta o no cumple, el evento se escribe igual sin él (la auditoría no bloquea nada). **Sin DDL** (`detail` es `jsonb`) | `src/services/apiClient.ts` (82), `src/services/withAudit.ts` (132, **Δ ≤ 0**), `src/mappers/auditEvent.ts` (**Δ ≤ 0**: archivo auxiliar nuevo para el campo), `src/hooks/deviceIdStorage.ts` + tests | Sonnet | Sí (toca `withAudit`, que envuelve las rutas fiscales) | Con cabecera válida ⇒ `detail.puesto`; sin ella o inválida ⇒ el evento igual se escribe y la respuesta de la ruta **no cambia byte a byte**; no se guarda IP ni nada personal (T3) |
| **PC9** | **H-3a, solo con P-PC1 «sí».** Política de login por cuenta compartida | `loginRateLimit.ts` | **Opus** | Sí | Diseño aparte: no se ejecuta sin respuesta de Jean (§4) |
| **PC10** | **H-4, medición.** Añadir un id de instancia (6 hex por proceso) a los logs `provet_queue_poll` y a la lectura del índice de Siigo, para contar instancias distintas por minuto | `src/services/provetMetrics.ts` (91), `src/services/siigoInvoiceIndex.ts` (**Δ ≤ 0**) + tests | Sonnet | No | El log trae `instance`; dos módulos recargados dan ids distintos; ningún dato de cliente en el log. Lo que se **lee** del log lo hace Jean (§3) |
| **PC11** | **H-5 y cierre.** Corregir la fila obsoleta de `AUDIT_REPORT.md §9.2-F`; avisar en `README.md` que en **sandbox** Siigo da 10 req/min (3 PCs a la vez pueden dar 429) | `docs/AUDIT_REPORT.md`, `README.md`, `docs/PROJECT_STATE.md` | Haiku | No | Solo documentación; las citas de línea siguen válidas |

**Orden:** `PC1 → PC2 → PC3` · `PC4 → PC5` · `PC6 → PC7` · `PC8` · `PC10` · `PC11` al final · `PC9` solo con P-PC1 «sí». Las cadenas son independientes entre sí. **Antes de la primera emisión en producción desde varios PCs:** PC1–PC5 (H-1 y H-2). PC6–PC8 son de operación; PC10 va antes de la primera semana de uso real.

## 2. Evidence gate (PC1, PC2, PC4)

| Pregunta | PC1/PC2 (comprobante y vendedor) | PC4 (modo de emisión) |
| :--- | :--- | :--- |
| 1. ¿Documentado? | Sí: precedente en el repo (la NC lee el comprobante del servidor, `credit-notes/route.ts:62`) y el hallazgo D16 del propio `AUDIT_REPORT.md`. No hay mecanismo del vendedor (Siigo) que lo cubra: el comprobante y el vendedor son datos de la clínica | Sí: el patrón de `writeBillingStart` (valor esperado + `FOR UPDATE`) |
| 2. ¿Endpoint o campo nativo? | No: `catalog_mapping` es de la app | No |
| 3. ¿Posible en los datos de la clínica? | Sí: un admin edita Ajustes › Mapeo y otro PC sigue con el mapeo anterior hasta ≤ 60 s. En Producción el respaldo local ya está bloqueado, solo queda esa ventana. **No lo sé:** con qué frecuencia cambia el comprobante en la práctica | Sí: dos pestañas de admin o un admin con una pestaña vieja |
| 4. Radio de daño si dispara mal | Bajo: 409 **antes** del claim y del POST; sin bloqueo; basta recargar. Peor caso: «Facturar directo» se niega en todos los PCs hasta recargar. Un mapeo guardado ilegible bloquea la emisión (503), como ya pasa con pagos e ítems | Bajo: solo impide guardar el modo; nunca bloquea una emisión. El peor caso es un admin que debe recargar para cambiarlo |

## 3. Pendientes manuales (sin tarea de código)

| Cuándo | Quién | Qué |
| :--- | :--- | :--- |
| **Antes de usar 2–3 PCs en producción** | 👤 Jean | **Una cuenta por persona** (`scripts/usuarios.ts crear`, T8). Es lo que da sentido a la auditoría y a los avisos de «otro puesto». No lleva código |
| Siempre | 👤 todos | Si un PC bloquea la cuenta por contraseña, el bloqueo es por **email** y afecta a todos los PCs con esa cuenta (15 min). Con una cuenta por persona afecta solo a esa persona |
| Tras PC10 desplegado | 👤 Jean | Leer el log `provet_queue_poll` **antes de 1 h** (retención de Hobby), en horario de uso con 3 PCs, y anotar cuántos `instance` distintos aparecen por minuto. Cierra la medición pendiente de `AUDIT_REPORT.md:1424` |
| Pruebas en sandbox | 👤 quien pruebe | Siigo da **10 req/min** en sandbox. No emitir desde 3 PCs a la vez ahí |

## 4. Preguntas abiertas (con default)

| # | Pregunta | Default |
| :--- | :--- | :--- |
| P-PC1 | ¿Se cambia el límite de login por cuenta compartida (PC9)? | **No.** 5 fallos/15 min por email es defensa de fuerza bruta y la solución correcta es una cuenta por persona (§3). PC9 no se hace <br>**Respuesta de Jean (2026-11-19): No.** Cada cuenta es individual (una por persona); PC9 no aplica |
| P-PC2 | ¿La cabecera `X-Puesto` (8 caracteres del id aleatorio del navegador) puede guardarse en la auditoría (PC8)? | Sí: no es IP ni dato personal; sin ella la auditoría no distingue PCs |
| P-PC3 | ¿Cuántas corridas de medición (PC10) se esperan antes de decidir si hace falta un coordinador compartido? | Una semana de uso real; solo si se ven 429 de Siigo o más de 3 instancias por minuto |

## 5. Modelos

| Modelo | Tareas | Por qué |
| :--- | :--- | :--- |
| **Opus** + `/code-review high` | PC1, PC2, PC4 (PC9 si se activa) | Guard en la ruta de emisión; interruptor de `stamp.send`; autorización |
| **Sonnet** (PC6 y PC8 con `/code-review high`) | PC3, PC5, PC6, PC7, PC8, PC10 | Cliente, textos, cruce de la cola y auditoría; el claim no cambia |
| **Haiku** | PC0, PC11 | Documentación |

## Estado de ejecución

| # | Modelo | `/code-review high` | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| PC0 | Haiku | No | ✅ | 2026-11-19 | este commit |
| PC1 | Opus | Sí | ✅ | 2026-11-19 | este commit |
| PC2 | Opus | Sí | ✅ (`.pg` corrido en Postgres 16) | 2026-11-19 | este commit |
| PC3 | Sonnet | No | ✅ (texto aprobado por Jean) | 2026-11-19 | este commit |
| PC4 | Opus | Sí | ✅ (`.pg` corrido en Postgres 16) | 2026-11-19 | este commit |
| PC5 | Sonnet | No | ✅ | 2026-11-19 | este commit |
| PC6 | Sonnet | Sí | ✅ (`.pg` corrido en Postgres 16) | 2026-11-19 | este commit |
| PC7 | Sonnet | No | ✅ (texto de ayuda `porRevisar`: falta el «sí» de Jean) | 2026-11-19 | este commit |
| PC8 | Sonnet | Sí | ✅ | 2026-11-19 | este commit |
| PC9 | Opus | Sí | ⛔ No aplica: P-PC1 = No, cuentas individuales (Jean) | 2026-11-19 | este commit |
| PC10 | Sonnet | No | ✅ (la lectura del log queda a Jean, §3) | 2026-11-19 | este commit |
| PC11 | Haiku | No | ✅ | 2026-11-19 | este commit |
