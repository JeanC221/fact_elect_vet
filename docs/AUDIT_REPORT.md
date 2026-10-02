# AUDIT_REPORT — Roadmap pre-producción (13 tareas)

> **Qué es este archivo.** El plan de ejecución de la auditoría pre-producción
> del 2026-10-02: análisis inicial, 13 tareas principales en 4 bloques y su
> desglose en microtareas atómicas. Es el **checklist vivo** de este roadmap.
>
> **Qué NO es.** No sustituye a `PROJECT_STATE.md → ## Current State — Backlog
> Consolidado`, que sigue siendo la fuente de verdad del estado verificado
> (`.clinerules §1`). Cada tarea de aquí cita el ID del backlog que cierra
> (`C-*`, `H-*`, `P-*`, `T-*`) cuando existe; al cerrar una tarea se registra
> también allí, con el mismo formato `### Resolved` de siempre.

---

## 0. Protocolo de sesión (leer primero — cada microtarea es una sesión nueva)

Cada microtarea se ejecuta en una sesión aislada (`/clear` entre una y otra).
Este archivo es lo único que la sesión siguiente sabe del plan, así que:

1. **Leer:** este archivo completo → `.clinerules` → `PROTOCOLO_HALLAZGOS.md`
   **solo si** la microtarea añade un guard o rama defensiva (§1B) → los
   archivos que la microtarea declara. `PROJECT_STATE.md` se consulta por
   sección (grep del ID), no entero.
2. **Alcance:** solo la microtarea indicada. Máximo 1–3 archivos de código
   (los tests del mismo módulo no cuentan) + este archivo. Lo que aparezca fuera
   de alcance se anota en §5 *Hallazgos durante la ejecución*, no se arregla.
3. **Gates obligatorios** (`2_AGENT_WORKFLOW_RULES.md §1.3`), los tres en verde
   antes del commit:
   ```bash
   npx tsc --noEmit
   npx vitest run
   env -u NODE_ENV npx next build
   ```
4. **Cerrar:** marcar `[x]` en la microtarea, anotar el hash del commit y el
   recuento de tests, commit semántico (`feat|fix|refactor|test|docs|chore(scope):`)
   y `git push -u origin <rama activa>`. Rama activa de este roadmap:
   **`claude/great-ride-8ekqyr`**. Nada se mergea a `main` sin PR revisado.
5. **Nunca** en una microtarea: cambiar contratos con Siigo/Provet sin la
   evidencia que pide `.clinerules §1B`, tocar `invoice_claims` fuera de una
   transacción, o "arreglar de paso".
6. **Modelo:** cada microtarea declara el modelo con el que se ejecuta
   (línea `Modelo:`). Si la sesión corre con un modelo distinto, se detiene y
   lo avisa antes de tocar código. Criterio para asignarlo al desglosar
   tareas futuras:

   | Modelo | Cuándo | Salvaguarda obligatoria |
   |---|---|---|
   | **Opus** | Toca estados de `invoice_claims`/`credit_note_claims`, Idempotency-Key, reconciliación, montos o impuestos del documento DIAN, autorización, o esquema de BD | `/code-review high` sobre el diff antes del push |
   | **Sonnet** | Código nuevo aislado, timeouts, configuración, UI, refactors con tests que cubren el comportamiento | Ninguna extra más allá de los gates |
   | **Haiku** | Cambios de 1–3 líneas sin lógica (constantes, `vercel.json`, docs) | Ninguna extra |

   En caso de duda entre dos, se elige el superior.

**Baseline medido (2026-10-02, `bf0a129`):** `tsc` 0 errores · **66 archivos /
1.139 tests** en verde · `next build` exit 0.

---

## 1. Análisis inicial

### 1.1 Stack real (no el supuesto)

| Capa | Supuesto | Real |
|---|---|---|
| Base de datos | Supabase (Auth + DB + Realtime) | **Postgres de Supabase vía `pg` directo** (`src/services/db.ts`, pooler transaccional :6543, `max: 5`). Sin Supabase Auth, sin Realtime, sin PostgREST |
| Autenticación | Empleados individuales | **2 credenciales compartidas** en env (`ADMIN_*`, `EMPLOYEE_*`), JWT HMAC 8 h, scrypt |
| Sincronización | Tiempo real | **Sondeo cada 20 s**, solo con la pestaña visible (`useConsultationQueue.ts:194`) |
| Notificación sonora | Existe | **No existe** (0 referencias a `Audio`/`AudioContext`/`Notification` en `src/`) |
| Hosting | Vercel Free | Vercel Hobby, región `cle1` (`vercel.json`), **sin `maxDuration`** en ninguna ruta |

### 1.2 Veredicto de infraestructura Free (criterio: 2–3 recepcionistas)

Se optimiza el código para que la app funcione dentro de Hobby + Supabase Free.
Dos puntos **no son técnicos** y no los resuelve ningún commit:

| Punto | Naturaleza | Decisión |
|---|---|---|
| Vercel Hobby prohíbe uso comercial (ToS) | **Legal/contractual** | Decisión de la dueña (`PROJECT_STATE.md` T-3). El roadmap no lo trata como resuelto |
| Supabase Free sin backups ni PITR | Riesgo de pérdida de `invoice_claims` | Mitigado en Tarea 3 con backup propio gratuito |

Límites Free que el código debe respetar (fuente: docs de Vercel/Supabase,
consultadas el 2026-10-02 — **reconfirmar antes de cerrar cada tarea que dependa
de ellos**):

| Límite | Valor | Tarea que lo absorbe |
|---|---|---|
| Duración máxima de función (Hobby, Fluid) | **300 s** | T1 |
| CPU activa (Hobby) | **4 CPU-h/mes** | T2 |
| Retención de logs (Hobby) | **~1 h** | T3 |
| Cron Jobs (Hobby) | Diario como máximo | T3, T6 (se usa GitHub Actions) |
| Pausa por inactividad (Supabase Free) | **7 días** de baja actividad | T3 |
| Backups (Supabase Free) | **Ninguno** | T3 |
| Rate limit Siigo producción | 100 req/min por empresa; bloqueo si >80 % errores en 7 días | T1, T10 |

### 1.3 Hallazgos que motivan el roadmap

| # | Hallazgo | Evidencia | Sev. | Tarea |
|---|---|---|---|---|
| F1 | Ninguna ruta fija `maxDuration`; el peor caso de emisión (auth 120 s + POST 120 s + reconciliación + POST 120 s + reconciliación) supera 300 s | `siigoApi.ts:106` (`SIIGO_POST_TIMEOUT_MS = 120_000`), `invoices/route.ts` | 🔴 | T1 |
| F2 | `fetch` sin timeout en Provet (API y auth), reconciliación Siigo y catálogos Siigo; `Retry-After` de Provet obedecido sin tope | `provetApi.ts:101`, `provetAuth.ts:71`, `invoiceReconciliation.ts:139,183`, `creditNoteReconciliation.ts:61,95`, `siigoCatalogs.ts:25` | 🔴 | T1 |
| F3 | `/client/`, `/patient/`, `/invoice/`, `/phonenumber/`, `/consultationitem/` se descargan **enteros** (hasta 50 × 1.000) en cada sondeo de cada pestaña; la emisión descarga todas las facturas de Provet | `provetApi.ts:187-197`, `consultations/route.ts`, `invoices/route.ts` (`fetchInvoices`) | 🔴 | T2 |
| F4 | El historial (`invoices`) lo escribe el **navegador**, fire-and-forget, tras la respuesta de Siigo | `page.tsx:165-180` | 🔴 | T4 |
| F5 | `PUT /api/invoice-history` permite a cualquier sesión reescribir `cufe`/`status` de cualquier factura | `invoice-history/route.ts` | 🟠 | T4 |
| F6 | La cola se filtra contra el historial local, no contra `invoice_claims`; sin aviso de "en edición" | `page.tsx` (`pendingRows`) | 🟠 | T5 |
| F7 | Claims `pending` huérfanos (función muerta) solo se liberan a mano | `invoiceClaims.ts` (`releaseClaimAsAdmin`) | 🟠 | T6 |
| F8 | Credenciales compartidas: sin auditoría por persona; 5 fallos bloquean a todas las recepcionistas | `loginRateLimit.ts:1-3` | 🟠 | T8 |
| F9 | Cliente: sin `address.city`/`fiscal_responsibilities`; faltan PPT/PEP/TI y consumidor final; DV de NIT sin calcular | `customerNormalizer.ts`, `schemas/provet.ts:4-20` | 🔴 | T9 |
| F10 | `POST /auth` de Siigo sin `Partner-Id`; dos env de URL base (`SIIGO_API_BASE_URL`/`SIIGO_BASE_URL`); `mail.send: true` también en sandbox | `siigoAuth.ts`, `provetToSiigo.ts` | 🟠 | T10 |
| F11 | El estado DIAN se guarda una vez y nunca se refresca; rechazos invisibles | sin consumidor de `/stamp/errors` | 🟠 | T11 |
| F12 | Anulación completa: `payload.invoice` no se vincula al `invoice_id` del claim; ítems armados en el cliente; estado `Accepted` fijo | `credit-notes/route.ts`, `invoiceClaims.ts:194-245`, `page.tsx` (`handleAnnulConfirm`) | 🔴 | T12 |
| F13 | Mocks en el bundle de producción como fallback; historial sin paginar; README con instrucciones obsoletas; PDF/XML de NC por `/v1/invoices/` | `useConsultationQueue.ts`, `invoice-history/route.ts`, `README.md`, `siigoApi.ts:183` | 🟡 | T13 |

---

## 2. Roadmap — 13 tareas en 4 bloques

**Orden de ejecución = numeración**, salvo una excepción recomendada: **T12 es
de seguridad y puede adelantarse** tras T1 si se va a operar en producción
antes de terminar el bloque C.

### Bloque A — Arquitectura y límites Free

| T | Tarea | Objetivo / criterio de cierre | Backlog |
|---|---|---|---|
| **1** | **Presupuesto de ejecución serverless** | Toda llamada externa con timeout; un *deadline* por petición que decide si cabe un reintento; `maxDuration` explícito; pool de Postgres apto para Fluid. Ninguna ruta puede superar 300 s ni dejar un claim en estado ambiguo por timeout de plataforma | P-3, N11 |
| 2 | Carga de Provet acotada | Ninguna colección sin ventana o sin filtro por IDs en la cola ni en la emisión; deduplicación de peticiones concurrentes (single-flight) en el servidor. Criterio: nº de llamadas a Provet por sondeo independiente del tamaño histórico de la clínica | H-1, H-15 |
| 3 | Operación sobre Free | Registro de auditoría persistente en Postgres (sustituye logs de 1 h); `pg_dump` nocturno vía GitHub Actions a almacenamiento privado; keep-alive que evita la pausa de Supabase | T-4 (mitigación) |

### Bloque B — Flujo de recepción y concurrencia

| T | Tarea | Objetivo / criterio de cierre | Backlog |
|---|---|---|---|
| 4 | Historial escrito en el servidor | Fila `invoices` insertada en la **misma transacción** que `markClaimEmitted`/`markClaimAnnulled`; `PUT` restringido a admin y sin mutar `cufe`/`status` | — |
| 5 | Cola autoritativa + bloqueo blando | `/api/consultations` cruza con `invoice_claims` y devuelve estado por fila (`PENDIENTE`/`EN_EDICIÓN`/`EN_PROCESO`/`FACTURADO`/`ERROR`); `editing_by`/`editing_until` con expiración; el claim sigue siendo el único lock real | — |
| 6 | Reconciliación automática de claims huérfanos | Endpoint idempotente que reconcilia `pending` > N min por marca de emisión (→ `emitted` o liberación probada); disparo por GitHub Actions + al cargar la cola | — |
| 7 | Notificación sonora fiable | `AudioContext` desbloqueado por gesto; sondeo reducido en segundo plano; diff de IDs; `BroadcastChannel` para que suene una sola pestaña; fallback `Notification` | — |
| 8 | Identidad individual | Usuarios por persona (tabla + scrypt), rol, `emitted_by`/`annulled_by` en BD; rate limit por email **e** IP | A-3 (extensión) |

### Bloque C — Mapeo de APIs y DIAN

| T | Tarea | Objetivo / criterio de cierre | Backlog |
|---|---|---|---|
| 9 | Cliente DIAN completo | Tipos PPT(48)/PEP(47)/TI(12)/NIT extranjero; consumidor final; DV de NIT calculado y validado (mód. 11); `address.city` + `fiscal_responsibilities` desde `GET /v1/cities` y `/v1/fiscal-responsibilities`; nombres con dos apellidos. **Requiere §1B por cada guard** | — |
| 10 | Contrato Siigo: endpoints, IVA, pagos, retenciones, errores | `Partner-Id` en `/auth`; URL base única; backoff de 429 en servidor; `mail.send` ligado a `stamp.send`; ítem sin mapear bloqueado antes de Siigo; verificación de redondeo; decisión documentada sobre pago mixto, retenciones y medio de pago de Provet | H-17, Partner-Id |
| 11 | Seguimiento del estado DIAN | Refresco de `stamp` (`GET /v1/invoices/{id}`), lectura de `/stamp/errors`, estado `RECHAZADO_DIAN` en historial y UI | P-1 |

### Bloque D — Módulos extra y reprocesos

| T | Tarea | Objetivo / criterio de cierre | Backlog |
|---|---|---|---|
| 12 | Nota crédito completa segura | `acquireAnnulmentClaim` exige `invoice_id = payload.invoice`; ítems reconstruidos en servidor desde la factura de Siigo; anulación solo admin; estado real de la respuesta | C-10 (endurecimiento) |
| 13 | Descargas, historial y limpieza | PDF/XML de NC por su endpoint; historial paginado; mocks fuera del bundle de producción; README reescrito; validación Zod de filas de BD; CSP en modo enforce | P-5, CSP fase 2 |

---

## 3. Tarea 1 — Presupuesto de ejecución serverless (desglose)

### 3.1 Diagnóstico

Peor caso actual de `POST /api/invoices` (todo en el mismo lambda):

| Paso | Timeout hoy |
|---|---|
| `getProvetAccessToken` | **ninguno** |
| `fetchInvoicesForConsultation` + `fetchInvoices` (+ `fetchInvoiceRowsForInvoices`) | **ninguno**, + hasta 4 esperas `Retry-After` sin tope |
| `getSiigoAccessToken` | 120 s |
| `submitInvoice` #1 | 120 s |
| `sleep` + `reconcileInvoice` (≤ 5 páginas + detalle) | 2 s + **ninguno** |
| `submitInvoice` #2 | 120 s |
| `sleep` + `reconcileInvoice` | 2 s + **ninguno** |
| **Total acotado** | **> 364 s** frente a 300 s de Hobby |

Si la plataforma mata la función, el claim queda `pending` (seguro: bloquea
duplicados) pero la recepcionista ve un 504 genérico y la consulta queda
bloqueada hasta intervención manual (F7, Tarea 6). El objetivo de T1 es que
**la propia función decida a tiempo** y deje el claim en `unknown` con un
mensaje honesto, en vez de que la mate la plataforma.

### 3.2 Diseño

- Presupuesto por petición: `maxDuration = 300`, margen de seguridad 20 s
  para escrituras en BD y serialización → **deadline útil 280 s**.
- Cada `fetch` externo recibe `timeout = min(timeout propio, restante)`.
- El segundo `submitInvoice` solo se intenta si el restante ≥ timeout de POST +
  reconciliación estimada; si no, se marca `unknown` (dirección segura, ya
  existente) y se informa "no se reintentó por tiempo".
- No cambia la semántica de claims, marcas ni Idempotency-Key.

### 3.3 Microtareas

- [x] **1.1 — Helper de fetch con timeout y deadline**
  - Modelo: **Sonnet** — código nuevo y aislado, sin consumidores.
  - Archivos: `src/services/httpTimeout.ts` (nuevo) + `src/services/httpTimeout.test.ts`.
  - Contenido: `createDeadline(budgetMs)` → `{ remainingMs(), expired() }` y
    `fetchWithTimeout(url, init, timeoutMs)` basado en `AbortSignal.timeout`
    que distingue timeout (`TimeoutError`/`AbortError`) de fallo de red.
    Sin consumidores todavía.
  - Aceptación: tests de timeout, deadline agotado y propagación de `signal`
    externo; gates en verde.
  - Commit: `feat(http): add fetch timeout and request deadline helper`

- [x] **1.2 — Timeouts en Provet**
  - Modelo: **Sonnet** — cambio acotado, cubierto por tests.
  - Archivos: `src/services/provetApi.ts`, `src/services/provetAuth.ts` (+ sus tests).
  - Cambio: `fetchWithTimeout` en `fetchProvetPage` y en el token; tope a la
    espera de `Retry-After` (p. ej. 10 s; si Provet pide más → `requests_limit`
    inmediato en vez de dormir). Valores como constantes con comentario de origen.
  - Aceptación: test de página colgada → `ProvetApiError("request_timeout")`;
    test de `Retry-After: 120` → no duerme 120 s.
  - Commit: `fix(provet): bound request time and Retry-After waits`

- [x] **1.3 — Timeouts en reconciliación y catálogos Siigo**
  - Modelo: **Sonnet** — revisar en el diff que un timeout de reconciliación se trate como *no resuelto*, nunca como *no existe*.
  - Archivos: `src/services/invoiceReconciliation.ts`,
    `src/services/creditNoteReconciliation.ts`, `src/services/siigoCatalogs.ts` (+ tests).
  - Cambio: los 5 `fetch` sin `signal` pasan a `fetchWithTimeout`. Un timeout
    de reconciliación debe seguir siendo "no resuelto" (nunca "no existe"):
    verificar que el llamador lo trata como ambiguo, sin liberar el claim.
  - Aceptación: test por archivo de timeout → error que **no** libera claim.
  - Commit: `fix(siigo): add timeouts to reconciliation and catalog requests`

- [x] **1.4 — `maxDuration` explícito en las rutas que emiten**
  - Modelo: **Haiku** — tres líneas de configuración.
  - Archivos: `src/app/api/invoices/route.ts`, `src/app/api/credit-notes/route.ts`,
    `src/app/api/partial-credit-notes/route.ts`.
  - Cambio: `export const maxDuration = 300;` + constante compartida del
    presupuesto (280 s) exportada desde `httpTimeout.ts`.
  - Aceptación: `next build` en verde; test que importa el módulo y verifica el valor.
  - Commit: `chore(api): pin maxDuration on emission routes`

- [x] **1.5 — Reintento de emisión condicionado al presupuesto**
  - Modelo: **Opus** — toca claims, Idempotency-Key y reconciliación de la emisión. `/code-review high` antes del push.
  - Archivos: `src/app/api/invoices/route.ts`, `src/services/siigoApi.ts` (+ tests).
  - Cambio: `submitInvoice`/`postToSiigo` aceptan `timeoutMs` opcional
    (por defecto 120 s, sin cambio para otros llamadores); la ruta crea el
    deadline al entrar y solo hace el segundo POST si cabe; si no, `unknown` +
    código `emission_time_budget_exhausted` con mensaje en español.
  - Aceptación: tests con reloj falso: (a) cabe → reintenta; (b) no cabe →
    claim `unknown`, no hay segundo POST; (c) 4xx sigue liberando.
  - Commit: `fix(invoices): gate Siigo retry on remaining request budget`

- [x] **1.6 — Mismo presupuesto en notas crédito**
  - Modelo: **Opus** — toca los estados de anulación compartidos con notas crédito parciales (C-19). `/code-review high` antes del push.
  - Archivos: `src/app/api/credit-notes/route.ts`,
    `src/app/api/partial-credit-notes/route.ts` (+ tests).
  - Cambio: deadline por petición pasado a `submitCreditNote` y a la reconciliación.
  - Aceptación: test de presupuesto agotado → claim queda `annulling`/`unknown`, nunca liberado.
  - Commit: `fix(credit-notes): apply request deadline to submission and reconciliation`

- [x] **1.7 — Pool de Postgres apto para Fluid compute**
  - Modelo: **Sonnet** — verificar antes la firma vigente de `attachDatabasePool` en la doc de `@vercel/functions`.
  - Archivos: `src/services/db.ts`, `package.json` (+ `package-lock.json`).
  - Cambio: `idleTimeoutMillis`, `connectionTimeoutMillis` explícitos y
    `attachDatabasePool(pool)` de `@vercel/functions` (verificar firma en la
    doc vigente antes de usarla). Medir en preview que no hay fugas de conexión.
  - Aceptación: gates en verde; test de `createPool` con opciones esperadas.
  - Commit: `perf(db): configure pg pool for fluid compute lifecycle`

- [x] **1.8 — Región de funciones alineada con la base de datos**
  - Modelo: **Haiku** — una línea en `vercel.json` (bloqueada por el dato de región).
  - Archivos: `vercel.json`.
  - **Bloqueada por un dato externo:** confirmar la región real del proyecto
    Supabase en el dashboard (`PROJECT_STATE.md` dice `us-east-2`, no medido
    aquí). Si es `us-east-2` → `cle1`. Anotar la latencia medida antes/después.
  - Commit: `chore(vercel): colocate functions with Supabase region`

- [ ] **1.9 — Cierre de T1**
  - Modelo: **Sonnet** — solo docs, pero recalcula el peor caso de §3.1.
  - Archivos: este archivo + `PROJECT_STATE.md` (`### Resolved` de P-3/N11).
  - Recalcular la tabla de §3.1 con los valores nuevos (peor caso ≤ 280 s).
  - Commit: `docs: close task 1 (serverless execution budget)`

---

## 4. Registro de ejecución

| Microtarea | Commit | Tests | Fecha | Nota |
|---|---|---|---|---|
| plan | (este commit) | 1.139 | 2026-10-02 | Roadmap + desglose T1 |
| 1.1 | (este commit) | 1.145 | 2026-10-02 | `httpTimeout.ts`: `createDeadline`, `fetchWithTimeout`, `HttpTimeoutError` |
| 1.2 | (este commit) | 1.148 | 2026-10-02 | Timeouts 30 s (página) / 15 s (token); `Retry-After` > 10 s → `requests_limit` sin dormir |
| 1.3 | (este commit) | 1.155 | 2026-10-02 | 5 `fetch` → `fetchWithTimeout` (30 s c/u); timeout → `SiigoApiError("request_timeout")` sin `status`: rutas lo tratan como ambiguo (factura → `unknown`, NC → `annulling`), nunca libera |
| 1.4 | (este commit) | 1.158 | 2026-10-02 | `maxDuration = 300` en las 3 rutas de emisión; `REQUEST_BUDGET_MS = 280_000` en `httpTimeout.ts`; test `src/app/api/maxDuration.test.ts` |
| 1.5 | (este commit) | 1.167 | 2026-10-02 | `submitInvoice(…, timeoutMs)` vía `fetchWithTimeout` (por defecto 120 s; timeout al leer el body de un 2xx → `request_timeout` sin status). Ruta: deadline al entrar; POST #1 = min(120 s, restante − reserva de reconciliación 2 s + 60 s); si < 30 s → 503 `emission_not_started_time_budget` **sin claim**; POST #2 solo si restante ≥ 120 s + reserva, si no → `unknown` + 504 `emission_time_budget_exhausted`. Ambos códigos en `errorTranslator`. `/code-review high`: 7 hallazgos, 6 aplicados; #5 (liberar en vez de `unknown` cuando la reconciliación dio `null`) descartado por spec |
| 1.6 | (este commit) | 1.192 | 2026-10-02 | `submitCreditNote(…, timeoutMs)` (por defecto 120 s). `reconcileCreditNote`/`findCreditNoteByInvoice`/`fetchCreditNoteDetail` aceptan `deadline` opcional: cada GET = min(30 s, restante); sin tiempo o cortado por el deadline → `ReconciliationBudgetExhaustedError` (subclase de `request_timeout` sin status); `res.json()` con `TimeoutError` → `request_timeout` sin status. Anular: deadline al entrar; si min(120 s, restante − 62 s) < 30 s → 503 `credit_note_not_started_time_budget` **sin claim**; POST recalculado tras el claim (el lock no come la reserva); reconciliación sin tiempo → claim `annulling` + 504 `annulment_time_budget_exhausted`. Parcial: POST = min(120 s, restante) (sin reserva: no reconcilia), mismo rechazo previo al claim; POST cortado por el deadline → `unknown` + 504 `credit_note_time_budget_exhausted`. 4xx sigue liberando. 3 códigos en `errorTranslator`. Mensaje de timeout de `postToSiigo` neutro ("El documento…"). `/code-review high`: 10 hallazgos, 4 aplicados (#2–#4 recalcular tras claim + log del error original, #10 mensaje); #1 descartado por spec; #5–#9 → §5 |
| 1.7 | (este commit) | 1.195 | 2026-10-02 | `attachDatabasePool(pool)` de `@vercel/functions@3.9.11` (firma `attachDatabasePool(dbPool): void`, *Experimental*; doc: github.com/vercel/vercel `packages/functions/docs/index/functions/attachDatabasePool.md`, vía Context7). `idleTimeoutMillis` 5 s (default pg-pool 10 s) y `connectionTimeoutMillis` 10 s (default pg-pool 0 = sin límite): valores elegidos por el proyecto, no recomendados por el vendor. `createPool` exportado + `db.test.ts` (3 tests). **Pendiente: medición de fugas de conexión en preview** (no medible aquí). Lock: `npm install` reescribía campos `libc` ajenos (deriva de versión de npm); se conservaron solo las 4 entradas nuevas de `@vercel/functions` |
| 1.8 | (este commit) | 1.195 | 2026-10-02 | `vercel.json` `regions`: `["iad1"]` → `["cle1"]` (Cleveland, mismo metro que AWS `us-east-2`; región Supabase confirmada por el usuario en el dashboard). Docs Vercel: vercel.com/docs/functions/configuring-functions/region. `vercelSecurityHeaders.test.ts` fijaba `iad1`: actualizado. **Latencia antes/después: pendiente de medir en preview** (no medible aquí; comparar `Server-Timing`/duración de una ruta con consulta a BD en `iad1` vs `cle1`). |

## 5. Hallazgos durante la ejecución

_(Fuera de alcance de la microtarea en curso. Se anotan aquí, no se arreglan.)_

- **(1.5) `reconcileInvoice` no recibe el deadline.** Tras el POST #2 la
  reconciliación usa sus 30 s por petición (peor caso 5 páginas + detalle ≈ 180 s)
  y puede rebasar los 300 s: la plataforma mata la función y el claim queda
  `pending` (bloqueante, seguro) con un 504 no-JSON. La reserva de 60 s cubre
  lista + detalle, no el peor caso. Arreglo: `timeoutMs`/deadline opcional en
  `findInvoiceByMarker`/`fetchInvoiceDetail`. Encaja con 1.6 (mismo patrón en NC).
- **(1.5) `fetchWithTimeout` deja la señal armada durante la lectura del body.**
  `res.json()` en `invoiceReconciliation.ts:167,219`,
  `creditNoteReconciliation.ts:89,131`, `provetApi.ts:149`, `provetAuth.ts:104,114`
  y `siigoCatalogs.ts:53` puede lanzar un `DOMException TimeoutError` crudo, no
  mapeado a `SiigoApiError`/`ProvetApiError`. Dirección segura (no libera
  claims), pero el usuario ve un 500 en inglés. Corregido solo en `postToSiigo`.
- **(1.6) Un POST de NC recortado a ≥ 30 s + reconciliación `null` libera el claim.**
  Semántica previa (antes con 120 s fijos), no cambiada por spec. Con el recorte
  la ventana en la que Siigo aún procesa al consultar es mayor: un `null` tras
  timeout podría ser "todavía no aparece", y Anular de nuevo usa otra
  Idempotency-Key → posible NC duplicada. Revisar en T6/C-19 (p. ej. no liberar
  tras timeout del POST, solo tras 5xx con cuerpo).
- **(1.6) Presupuesto calculado a mano en 3 rutas.** `RECONCILE_ESTIMATE_MS`,
  `MIN_POST_TIMEOUT_MS`, `reconcileReserveMs`, `reconcileDelayMs` duplicados en
  `invoices`, `credit-notes` y `partial-credit-notes`. Mejor: `postToSiigo` que
  reciba un `Deadline` y lance un error tipado de presupuesto, + constantes junto
  a `REQUEST_BUDGET_MS`. Incluye mover el cálculo del POST de facturas a después
  del claim (hoy `invoices/route.ts` lo calcula antes de `acquireInvoiceClaim`).
- **(1.6) `readJson` de `creditNoteReconciliation.ts` duplica el mapeo de
  `postToSiigo`.** El hallazgo (1.5) del body sigue abierto para
  `invoiceReconciliation.ts`, `provetApi.ts`, `provetAuth.ts`, `siigoCatalogs.ts`;
  ya cerrado en `creditNoteReconciliation.ts`. Un helper compartido cubriría todos.
