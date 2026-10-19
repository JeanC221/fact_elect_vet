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
   de alcance se anota en §H *Hallazgos durante la ejecución*, no se arregla.
   Las secciones de registro y hallazgos usan letra fija (**§R**, **§H**), no
   número: cada tarea nueva añade su sección (§3 = T1, §4 = T2, …) sin
   desplazar esas referencias. Hasta el desglose de T2 se llamaban §4 y §5.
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
| F10 | `POST /auth` de Siigo sin `Partner-Id`; dos env de URL base (`SIIGO_API_BASE_URL`/`SIIGO_BASE_URL`); `mail.send: true` también en sandbox | `siigoAuth.ts`, `provetToSiigo.ts` | 🟠 | T10 ✓ (§12.6) |
| F11 | El estado DIAN se guarda una vez y nunca se refresca; rechazos invisibles | sin consumidor de `/stamp/errors` | 🟠 | T11 |
| F12 | Anulación completa: `payload.invoice` no se vincula al `invoice_id` del claim; ítems armados en el cliente; estado `Accepted` fijo | `credit-notes/route.ts`, `invoiceClaims.ts:194-245`, `page.tsx` (`handleAnnulConfirm`) | 🔴 | T12 |
| F13 | Mocks en el bundle de producción como fallback; historial sin paginar; README con instrucciones obsoletas; PDF/XML de NC por `/v1/invoices/` | `useConsultationQueue.ts`, `invoice-history/route.ts`, `README.md`, `siigoApi.ts:183` | 🟡 | T13 |

---

## 2. Roadmap — 13 tareas en 4 bloques

**Orden de ejecución = numeración**, salvo dos excepciones: **T12 es
de seguridad y puede adelantarse** tras T1 si se va a operar en producción
antes de terminar el bloque C (se adelantó: cerrada en §5.4); y **T4 se ejecuta
ANTES que T3** (decisión de Jean, 2026-10-03; desglose en §6). Orden vigente:
T1 ✓ → T2 ✓ → T12 ✓ → T4 ✓ → T3 ✓ (§7; simulacro 3.15b hecho 2026-10-14) → T6 ✓ → T5 ✓ → T11 ✓ (§10.6, abierta P-1) → T9 ✓ (§11.6, abierta `{Co, 08, 08001}` sin observar en Siigo) → T10 ✓ (§12.6, abiertos: NC parcial sin guard, `Partner-Id`/URL en Vercel 👤) → T8 ✓ (§13.6, abiertos: un solo `admin`, scrypt 2^17 sin medir en Vercel) → T13 ✓ (§14.8; 13.16 hecha por Jean 2026-10-14, sin el tamaño anotado; 13.17 opcional, no se hará) → **T7**
(orden revisado el 2026-10-06 a propuesta de Claude, **aprobado por Jean**; sustituye al del 2026-10-05, cuyo autor no
consta en el informe: `… → T8 → T10 → T9 → T7 → T13`. Criterio: primero lo que evita documentos rechazados por la DIAN
o mal emitidos, luego identidad, luego limpieza y UX. **Juicio, no medición:** no se leyó el código de T9/T10; si la
planificación de T10 muestra que un rechazo viene de `Partner-Id` o del redondeo, T9 y T10 pueden invertirse.
Cada una pasa primero por una sesión de planificación con Opus, como T4/T3; **T9 desglosada en §11, T10 en §12, T8 en §13, T13 en §14**; T7 no).
**Pendientes sueltos previos a T9 (👤 Jean):** P-1 (`scripts/medir-t11.ts`, §10.6) y 3.14/3.15 (respaldo, §7).

**Decisión de hosting aplazada (Jean, 2026-10-12): se revisa al terminar T7, antes de salir a producción.** Opciones a
evaluar entonces: (1) **Vercel Pro**, $20/mes, sin trabajo; cierra T-3 (Hobby prohíbe el uso comercial). (2) **Cloudflare
Workers de pago**, $5/mes: el plan gratis no alcanza para Next.js (10 ms de CPU por petición); requiere migrar —no
reescribir— vía OpenNext (`@vercel/blob`, `@vercel/functions`, `pg` vía Hyperdrive, cron, cabeceras) y una prueba previa
(tamaño del paquete, `pg` + Supabase por Hyperdrive). (3) **Contenedor o servidor siempre encendido** con
`next start` (sin reescribir): encaja mejor con la carga de la app (pocos usuarios, POST a Siigo de hasta 120 s,
reconciliación y cron en el mismo proceso, un solo contador del cupo de 100/min de Siigo, pool de Postgres normal, logs
propios); precio y proveedor sin evaluar. **Reescribir desde cero: descartado** (la lógica de Siigo/Provet/DIAN
y sus tests valen en cualquier hosting). Datos a re-verificar entonces: soporte de Next.js 16 en OpenNext, uso comercial
en planes de Cloudflare, límites vigentes.

**Decisión de hosting tomada (2026-10-14, Claude con el código; pendiente de pago por la clínica):** opción (1),
**Vercel Pro**. La (2) no es «migrar y ya»: el login con scrypt 2^17 usa 128 MiB por derivación y Workers da 128 MB por
isolate (bloqueo duro); además `pg` con CA propia ⇒ Hyperdrive, `attachDatabasePool`, `x-real-ip` → `cf-connecting-ip`,
`after()` de 40 s vs `waitUntil` de 30 s, presupuestos atados a `maxDuration`, y Cloudflare recomienda ya vinext sobre
OpenNext. Ahorro ~$15/mes frente a reauditar auth, claims y emisión. **El proyecto está hoy en Hobby** (confirmado por
Jean): pasar a Pro **antes** de facturar en serio. No se separan front/lógica/base en más proveedores.

**Siguientes fases (2026-10-14), prompts listos en `docs/PROMPTS_SIGUIENTES.md`:**
- **C — Corte a producción** (esta semana; **Opus**: DIAN, dinero, credenciales). No existe aún un checklist de corte: la
  sesión lo escribe primero y luego guía a Jean paso a paso. Cierra con la primera emisión real los pendientes de T9
  (ciudad), T10 (redondeo, 429) y T11 (P-1).
  **Avance (2026-10-14):** el `PROVET_BASE_URL` de sandbox (`awstest.provetcloud.com/5904`) da 404 incluso sin token
  (tenant inexistente). Con `https://provetcloud.com/5904/api/0.1` y las credenciales locales de Jean,
  `scripts/verificar-permisos-provet.ts` (solo GET) da **200 en los 9 endpoints** (`/consultation/` count=15759: tenant real
  de la clínica). Provet a producción en Vercel: 👤 Jean. **Regla hasta el corte de Siigo: nadie emite** (una emisión
  sandbox sobre una consulta real la dejaría marcada como facturada). `partial_refund`: no aplica (resuelto el 2026-10-07;
  exige escritura de facturas y la app no lo necesita, EVIDENCIA §2.11).
  **🔴 Bloqueo hallado (2026-10-14), primera microtarea de C (Opus):** con Provet de producción la cola agota
  `QUEUE_BUDGET_MS` (60 s): pantalla «La API de Provet (/invoicerow/) no respondió en 0.125 s», «0 consultas», estado de
  facturación sin verificar, NC sin cargar. Datos (`medir-t2.ts`, EVIDENCIA §2.11): ~125 consultas en 5 d, ~12,5 filas por
  factura ⇒ `/invoicerow/?invoice__in=` de ~150 facturas ≈ 1.900 filas ≈ **38 páginas de 50 en serie** después de
  consultas → (clientes ∥ pacientes ∥ facturas+208 NC ∥ teléfonos), cada página 0,6–1,5 s; T2 se midió con el sandbox
  (39 consultas). Primero confirmar con la línea JSON de `summarizePoll` en los logs de Vercel (llamadas y ms por
  endpoint); luego elegir arreglo (p. ej. filas bajo demanda al abrir/emitir y total desde la cabecera de `/invoice/`,
  lotes de `invoice__in` en paralelo, `page_size` mayor con su peso, caché por factura) sin romper `findFullReversal`,
  el gate de NC (T12) ni la regla anti-subfacturación de `firstPage`.
  **Hallazgo (2026-10-14, pantalla de Jean):** con Provet de producción la cola de NC muestra «NC Provet #18 · Consulta #12 ·
  Reversión total · VENCIDA 543 días hábiles». Una NC previa a la app solo se lista si hay `invoice_claims` para su consulta ⇒
  casi seguro un claim de PRUEBA de sandbox con id de consulta 12, que en producción es otra consulta. **Los ids de
  consulta de sandbox chocan con los de producción:** la limpieza de claims/Draft de prueba del día del corte es
  obligatoria y debe hacerse ANTES de que recepción use la cola (verificar con SQL de solo lectura primero).

**C-UX — Ajustes de uso de la cola con datos de producción (2026-10-14, plan de Claude; ejecución Sonnet).** No es T14
(rediseño); solo lo que la carga real hizo inusable. Contexto verificado en el código: `layout.tsx` fija
`h-screen overflow-hidden` en `body` (spec 03 §2.1: sin scroll de página), y en `page.tsx` el panel de NC
(`CreditNoteQueuePanel`) va ENCIMA de la cola dentro del mismo contenedor ⇒ con datos reales la tabla y su paginación
quedan por debajo del borde y no se alcanzan. La cola ya pagina (`Pagination`, 15/25/50). Desde el PR #55 la cola
marca `provetStatus: "pending"` («Sin finalizar en Provet») las consultas cuya factura no está Finalizada (~42 de 180).
Reglas: cero cambios en mappers fiscales, servicios o rutas API; tests verdes; capturas antes/después con Playwright
(1366×768 y 1920×1080); merge solo con «mergea».

- [x] **C-UX.1 — Pestaña «Notas crédito»** — Modelo: **Sonnet**
  - Archivos: `src/app/page.tsx` (+ test si existe de pestañas).
  - Cambio: pestañas `Cola de consultas | Historial de facturas | Notas crédito`; `CreditNoteQueuePanel` pasa a su
    pestaña. La carga de la cola de NC sigue igual (se pide al entrar al Dashboard) para alimentar un **contador** en la
    pestaña: número de NC pendientes, en rojo si hay alguna vencida. Nada se oculta sin aviso.
  - Aceptación: con NC vencidas el contador es rojo y visible desde la pestaña de la cola; gates.
  - **Hecho (2026-10-14, rama `claude/great-ride-8ekqyr`, sin mergear):** solo `page.tsx` (presentación). Tercera pestaña
    «Notas crédito» con `CreditNoteQueuePanel` (scroll interno, mensaje «No hay notas crédito pendientes.» si la lista
    cargó vacía). La carga sigue igual (al entrar, tras emitir, «Actualizar»). Contador en la pestaña: nº pendiente; **rojo**
    si hay alguna vencida o si la lista no se pudo leer («!»). Verificado con Playwright (8 NC, 3 vencidas, datos sintéticos):
    desde la cola el contador marca «8» con fondo rojo; la cola vuelve a ocupar toda la altura; sin scroll de ventana en
    1366×768 y 1920×1080 (`docs/evidencia/c-ux-1/`). Gates: `tsc` 0 errores, `vitest` 4051 ✔, `next build` ✔. Sin test nuevo:
    no hay jsdom ni test de pestañas en el repo y no se tocó lógica (la de NC sigue en mappers ya cubiertos).
- [x] **C-UX.2 — La cola cabe en la pantalla** — Modelo: **Sonnet**
  - Archivos: `src/app/page.tsx`, `src/components/ConsultationQueue.tsx` (solo clases de layout).
  - Cambio: el contenido bajo la barra superior ocupa la altura restante (`flex-1 min-h-0`), la tabla hace scroll
    interno y la **paginación queda siempre visible** abajo (spec 03 §2.1/§2.2). Igual para el Historial.
  - Aceptación: capturas en 1366×768 y 1920×1080 con 50 filas: se ven cabecera, filas con scroll interno y paginación;
    la ventana del navegador no hace scroll.
  - **Hecho (2026-10-14, rama `claude/great-ride-8ekqyr`, sin mergear):** solo clases de layout. `page.tsx`: contenedor
    `min-h-0 flex-1`, pestañas `shrink-0`, panel de NC envuelto en `max-h-[30vh] overflow-y-auto shrink-0` (con muchas NC ya no
    desplaza la cola; C-UX.1 lo moverá a su pestaña). `ConsultationQueue`/`InvoiceHistory`: `h-[calc(100vh-120px)]` →
    `min-h-0 flex-1`. Medido con Playwright (50 filas, datos sintéticos, APIs interceptadas; `docs/evidencia/c-ux-2/`):
    scroll de ventana 634 px → 0 y paginación en y=1350 (fuera de pantalla) → y=716–759 en 1366×768; 1662 → 1028–1071 en
    1920×1080. Gates: `tsc` 0 errores, `vitest` 4051 ✔, `next build` ✔.
- [x] **C-UX.3 — Filtro «Por facturar» por defecto** — Modelo: **Sonnet** (Opus si toca `provetToQueue.ts`: no debería)
  - Archivos: `src/components/ConsultationQueue.tsx` (+ `ConsultationQueue.test.ts`).
  - Cambio: control segmentado sobre la tabla: **«Por facturar (N)»** (por defecto: `provetStatus === "closed"`) ·
    **«En curso en Provet (M)»** (`pending`) · «Todas». Los conteos siempre visibles, para que nada desaparezca sin
    aviso. La búsqueda y la paginación aplican sobre el filtro activo y la página vuelve a 1 al cambiarlo.
  - Aceptación: test del filtrado y conteos; captura; gates.
  - **Hecho (2026-10-14, rama `claude/great-ride-8ekqyr`):** solo `ConsultationQueue.tsx` (estado local de UI; `provetToQueue.ts`
    sin tocar). Segmentos «Por facturar (N)» (por defecto, `closed`) · «En curso en Provet (M)» (`pending`) · «Todas (T)»; los
    conteos salen de TODAS las filas (no de la búsqueda), así que ninguno desaparece. Búsqueda y paginación aplican sobre el
    filtro activo; al cambiarlo la página vuelve a 1. Cabecera «N consultas» y total de la paginación = filtro + búsqueda.
    Vacío con mensaje propio por filtro. Helpers puros `filterByQueueFilter`/`countByQueueFilter` + 4 tests (conteos, filtrado,
    marcado por defecto, «0 por facturar» con 1 en curso). Playwright (50 filas: 37 closed / 13 pending, APIs interceptadas;
    `docs/evidencia/c-ux-3/`): antes 50 filas mezcladas; después 37 por defecto, «En curso» muestra 13. Gates: `tsc` 0
    errores, `vitest` 4055 ✔, `next build` ✔.

Orden: C-UX.2 → C-UX.1 → C-UX.3 (independientes; ese orden da primero lo que hoy bloquea). Merge al final de las tres,
o una a una si Jean lo prefiere.
  **Arreglo aplicado (2026-10-14, Claude, rama `claude/great-ride-8ekqyr`, sin desplegar):**
  - **Logs de Vercel:** no consultables desde la sesión (conector de Vercel → **403** en runtime logs, igual que en C-01).
    El diagnóstico queda por modelo + simulación, no por la línea `summarizePoll` real: confirmarlo tras desplegar (👤 Jean:
    Vercel → Logs → buscar `"/invoicerow/"` y anotar `calls` y `totalMs`).
  - **Cambio:** `/invoicerow/` se lee en **lotes de 20 facturas, 4 en paralelo** (`INVOICE_ROW_PLAN`, `provetApi.ts`);
    el resto de `fetchByIds` sigue **en serie** (test). Mismo techo fail-loud (4.000 ids, ahora contado en ids), un lote
    que falla tumba la lectura entera y frena los demás, filas concatenadas en orden de lote (igual que la lectura
    serie). `findFullReversal`, gate de NC y `firstPage` sin tocar.
  - **Mensaje engañoso corregido:** un timeout recortado por el presupuesto ahora es `request_budget_exhausted` (antes
    «no respondió en 0.125 s»; el que se une a un vuelo ajeno no veía su `deadline` vencido y mostraba ese texto).
  - **Simulación** (`scratchpad`, no en el repo; 125 consultas, 12 filas/factura, 208 NC, **1 s por página**):
    antes **38,2 s** (filas 30,1 s), después **18,1 s** (filas 10,0 s); llamadas 42 → 44 (+1 página parcial por lote).
    A 1,5 s/página el código anterior llega a ~57 s ⇒ coherente con el agotamiento observado.
  - **Riesgo que NO resuelve (🟠):** el **peso** no baja. `/invoicerow/` (límite **100/min**) cuesta ~40 por lectura
    completa; con `QUEUE_CACHE_TTL_MS` = 30 s son ~80/min por instancia, y dos instancias calientes pasarían de 100 ⇒ 429
    (reintento ≤ 10 s, luego `requests_limit`). Antes no se veía porque la lectura serie no cabía 2 veces por minuto.
    Siguiente paso si aparece 429 en logs: filas bajo demanda (cajón/emisión) o TTL mayor solo para filas; decisión de
    Jean (cambia lo que la lista muestra: `totalMismatch`/`fullyReversed` en la fila).
  - **Confirmado en producción (2026-10-14, tras el merge de #52):** la cola responde **502 `requests_limit`**
    («Provet /invoicerow/ falló (HTTP 429)»). El riesgo 🟠 de arriba era el bloqueo real: sin el techo de tiempo, cada
    sondeo relee las ~40 páginas y agota los 100/min de `/invoicerow/`.
  - **Segundo arreglo (rama, pendiente de «mergea»):** `invoiceRowCache.ts`, caché por instancia de las filas **por
    factura**, solo para la cola (guarda de importaciones en `queueReadCache.test.ts`). Se relee una factura solo si es
    nueva, si cambió su cabecera (`modified`, `status`, `total`, `total_vat`, `total_with_vat`) o si su entrada tiene
    ≥ **10 min**; los lotes que terminan se guardan aunque otro lote falle (bajo 429 el siguiente sondeo pide solo lo que
    falta). Régimen: ~40 llamadas a `/invoicerow/` en el primer sondeo de cada instancia, luego solo facturas nuevas o
    cambiadas + una relectura por factura cada 10 min (~4/min). **Por qué es seguro para la DIAN:** la emisión no lee
    esta caché; `POST /api/invoices` relee de Provet las filas de la factura en cada petición y rechaza un payload cuyas
    líneas difieran (10.25). **No medido:** que toda edición de filas cambie `modified` de la factura; una que deje la
    cabecera idéntica se ve vieja ≤ 10 min en la cola (y la emisión la rechaza).
  - **Tras #53 sigue el 429 — causa principal encontrada (2026-10-14):** `GET /api/credit-note-queue` (en cada carga del
    Dashboard) leía las filas de **todas** las NC con `original_consultation` (~208) y de sus facturas originales: ~400
    facturas ≈ 100 llamadas serie a `/invoicerow/`, sin caché ni presupuesto; ella sola agota los 100/min. **Arreglo
    (rama):** `creditNoteConsultationToAnalyse` (mapper) aplica ANTES de leer Provet las exclusiones que no necesitan
    filas (NC `resolved`, factura `annulled`, NC previa a la app y fuera de ventana); `buildCreditNoteQueue` usa el mismo
    predicado. Se conservan TODAS las NC de una consulta que sigue en análisis (`findFullReversal` las suma). Test de ruta:
    con 5.000 facturas históricas, `/invoicerow/` solo pide `50,60`.
  - **⚠️ Dato de prueba que choca con producción:** el panel muestra «NC Provet #18 · Consulta #12 · Reversión total →
    Anular» contra la factura `81e0f6c3…`, que es una emisión **sandbox**; la consulta 12 y la NC 18 de producción
    coinciden por id con esa fila. **No pulsar Anular.** Se resuelve con la limpieza C-08c.
  - **Otro tramo serie que crece:** `fetchCreditNotes` (sin ventana, 208 NC = 5 páginas) corre en paralelo con
    `consultation__in` y hoy no domina; crece ~linealmente con las NC de la clínica.
  **Avance C (2026-10-14):** checklist escrito y verificado contra el código en `docs/CORTE_PRODUCCION.md` (pasos
  C-01…C-19, quién y cómo se comprueba, reversa, registro) + `docs/SQL_C_corte.sql` (limpieza: lectura primero,
  borrado con aserción de conteos y `ROLLBACK` por defecto). Corregidos dos defectos que afectaban a la comprobación
  del corte: `/settings/credentials` decía «modo Producción» aunque el `PUT` fallara, y la barra de navegación y Mapeo
  decían «Sandbox» fijo (ahora `EmissionModeTag` muestra el modo que responde el servidor). Sin pasos de Jean aún;
  el registro paso a paso vive en §6 de `CORTE_PRODUCCION.md`.
- **T14 — Rediseño visual «igual pero mejor»** (semana siguiente; planificación **Opus**, ejecución **Sonnet** por
  pantalla). Sin cambios funcionales. Lo funcional se da por terminado salvo T7 y 8.23.
- **M — Varios PCs a la vez** (**desglose en §16**, planificado 2026-10-14 con Opus). Pedido de Jean: con 4–5 PCs abiertos,
  ninguna factura ni NC se emite dos veces y la UI explica qué pasa. Auditoría con prueba de concurrencia real en Postgres:
  el claim aguanta (25 PCs simultáneos ⇒ 1 ganador; anulación ∥ NC parcial nunca ambas), pero **el desbloqueo de admin de
  un intento en vuelo permite un duplicado** porque las escrituras posteriores a Siigo no están cercadas por intento
  (🔴, M.2a/M.2b/M.3, Opus). El resto es UI (Sonnet): estado en vivo con nombre, «resultado desconocido, no reintente»,
  pestañas. Se ejecuta antes del primer día con varios PCs; M.1–M.3 primero. **Hasta M.3: no usar «Desbloquear» sobre un
  claim de menos de 10 min.** Preguntas a Jean en §16.6.

| Orden | T | Por qué en ese lugar |
|---|---|---|
| ✓ | 6, 5, 11 | Cerradas con excepciones (§8.6, §9.6, §10.6) |
| 1 | **9** | Cliente DIAN completo (PPT/PEP, NIT con DV, ciudad y responsabilidades): único hallazgo 🔴 pendiente (F9). **Desglose en §11** |
| 2 | **10** | Contrato Siigo (Partner-Id, URL única, 429, `mail.send`, redondeo); parte depende de la medición de T12. **Desglose en §12** |
| 3 | **8** | Identidad individual: `emitted_by`/`annulled_by` y rate limit por persona (seguridad y auditoría, no corrección fiscal). **Desglose en §13** |
| 4 | **13** | Descargas, historial paginado, mocks fuera del bundle, limpieza y CSP enforce. **Desglose en §14** |
| 5 | **7** | Notificación sonora (UX, sin riesgo fiscal) |

### Bloque A — Arquitectura y límites Free

| T | Tarea | Objetivo / criterio de cierre | Backlog |
|---|---|---|---|
| **1** | **Presupuesto de ejecución serverless** | Toda llamada externa con timeout; un *deadline* por petición que decide si cabe un reintento; `maxDuration` explícito; pool de Postgres apto para Fluid. Ninguna ruta puede superar 300 s ni dejar un claim en estado ambiguo por timeout de plataforma | P-3, N11 |
| 2 | Carga de Provet acotada | Ninguna colección sin ventana o sin filtro por IDs en la cola ni en la emisión; deduplicación de peticiones concurrentes (single-flight) en el servidor. Criterio: nº de llamadas a Provet por sondeo independiente del tamaño histórico de la clínica | H-1, H-15 |
| 3 | Operación sobre Free (**desglose en §7**) | Registro de auditoría persistente en Postgres (sustituye logs de 1 h); `pg_dump` nocturno vía GitHub Actions a almacenamiento privado; keep-alive que evita la pausa de Supabase | T-4 (mitigación) |

### Bloque B — Flujo de recepción y concurrencia

| T | Tarea | Objetivo / criterio de cierre | Backlog |
|---|---|---|---|
| 4 | Historial escrito en el servidor (**desglose en §6**, se ejecuta antes que T3) | Fila `invoices` insertada en la **misma transacción** que `markClaimEmitted`/`markClaimAnnulled` (y `markCreditNoteResolved` de la NC parcial); `PUT` restringido a admin y sin mutar `cufe`/`status` | — |
| 5 | Cola autoritativa + bloqueo blando (**desglose en §9**) | `/api/consultations` cruza con `invoice_claims` y devuelve estado por fila (`PENDIENTE`/`EN_EDICIÓN`/`EN_PROCESO`/`FACTURADO`/`ERROR`); `editing_by`/`editing_until` con expiración; el claim sigue siendo el único lock real | — |
| 6 | Reconciliación automática de claims huérfanos (**desglose en §8**) | Endpoint idempotente que reconcilia `pending` > N min por marca de emisión (→ `emitted` o liberación probada); disparo por GitHub Actions + al cargar la cola | — |
| 7 | Notificación sonora fiable | `AudioContext` desbloqueado por gesto; sondeo reducido en segundo plano; diff de IDs; `BroadcastChannel` para que suene una sola pestaña; fallback `Notification` | — |
| 8 | Identidad individual (**desglose en §13**) | Usuarios por persona (tabla + scrypt), rol, `emitted_by`/`annulled_by` en BD; rate limit por email **e** IP | A-3 (extensión) |

### Bloque C — Mapeo de APIs y DIAN

| T | Tarea | Objetivo / criterio de cierre | Backlog |
|---|---|---|---|
| 9 | Cliente DIAN completo (**desglose en §11**) | Tipos PPT(48)/PEP(47)/TI(12)/NIT extranjero; consumidor final; DV de NIT calculado y validado (mód. 11); `address.city` + `fiscal_responsibilities` desde `GET /v1/cities` y `/v1/fiscal-responsibilities`; nombres con dos apellidos. **Requiere §1B por cada guard** | — |
| 10 | Contrato Siigo: endpoints, IVA, pagos, retenciones, errores (**desglose en §12**) | `Partner-Id` en `/auth`; URL base única; backoff de 429 en servidor; `mail.send` ligado a `stamp.send`; ítem sin mapear bloqueado antes de Siigo; verificación de redondeo; decisión documentada sobre pago mixto, retenciones y medio de pago de Provet | H-17, Partner-Id |
| 11 | Seguimiento del estado DIAN (**desglose en §10**) | Refresco de `stamp` (`GET /v1/invoices/{id}`), lectura de `/stamp/errors`, estado `RECHAZADO_DIAN` en historial y UI | P-1 |

### Bloque D — Módulos extra y reprocesos

| T | Tarea | Objetivo / criterio de cierre | Backlog |
|---|---|---|---|
| 12 | Nota crédito completa segura (**desglose en §5**) | `acquireAnnulmentClaim` exige `invoice_id = payload.invoice`; ítems reconstruidos en servidor desde la factura de Siigo; ~~anulación solo admin~~ (revertida, riesgo aceptado); estado real de la respuesta | C-10 (endurecimiento) — **cerrada con excepción, §5.4** |
| 13 | Descargas, historial y limpieza (**desglose en §14**) | PDF/XML de NC por su endpoint; historial paginado; mocks fuera del bundle de producción; README reescrito; validación Zod de filas de BD; CSP en modo enforce | P-5, CSP fase 2 |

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

#### 3.1.1 Recalculo tras 1.1–1.10 (verificado contra el código, 2026-10-02)

La tabla de arriba es el estado **inicial** (histórico). Valores finales leídos
del código, no de este informe: `maxDuration = 300` en las 3 rutas de emisión,
`REQUEST_BUDGET_MS = 280_000` (`httpTimeout.ts`), región `cle1` (`vercel.json`).
El deadline se crea en la primera línea de `POST` (`invoices/route.ts`), antes
de `requireSession`. *1.9 calculó esta sección con `reconcileInvoice` sin
deadline (≈ 400 s); 1.10 la recalcula; 2.5 la recalcula con el tramo previo
bajo el deadline.*

Peor caso de `POST /api/invoices` (mismo lambda). «Deadline» = el paso recibe
`min(tope propio, restante)` o se rechaza si no cabe.

| Paso | Tope por petición | Tope del paso (peor caso teórico) | ¿Acotado por el deadline? |
|---|---|---|---|
| `getProvetAccessToken` (si no hay token en caché) | `min(15 s, restante)` (`provetAuth.ts`, 2.3) | termina como tarde en el deadline | **Sí (2.5)** |
| `fetchInvoicesForConsultation` | `min(30 s, restante)` por intento (`provetApi.ts`, 2.3); `Retry-After`/backoff ≥ restante no se duerme | termina como tarde en el deadline, con cualquier nº de páginas | **Sí (2.5)** |
| `fetchCreditNotesForConsultation` (NC sin ventana, 2.8; sustituyó a `fetchInvoices`) | ídem | ídem | **Sí (2.5, verificado en 2.13)** |
| `fetchInvoiceRowsForInvoices` (solo si hay NC relacionada) | ídem | ídem | **Sí (2.5)** |
| `getSiigoAccessToken` (si no hay token en caché) | `min(120 s, restante)` (`fetchWithTimeout`, 2.4) | termina como tarde en el deadline | **Sí (2.5)** |
| Tramo previo sin tiempo | — | `request_budget_exhausted`, o `request_timeout` con el deadline vencido (timeout recortado) → 503 `emission_not_started_time_budget`, **sin claim y sin POST** | **Sí (2.5)** |
| Compuerta previa al claim | — | si `min(120 s, restante − 62 s) < 30 s` → 503 `emission_not_started_time_budget`, **sin claim** ⇒ solo se pasa con tramo previo **P ≤ 188 s** | Sí |
| `acquireInvoiceClaim` (BD) | sin `statement_timeout` (pool: 10 s para obtener conexión) | **C** (ms en la práctica) | No — y el timeout del POST #1 se calcula **antes** del claim |
| `submitInvoice` #1 | `min(120 s, restante − 62 s)` fijado en la compuerta | ≤ 120 s | Sí |
| `sleep` + `reconcileInvoice` | 2 s + `min(30 s, restante)` por GET | termina como tarde en el deadline; sin tiempo → `ReconciliationBudgetExhaustedError` → claim `unknown` + 504 `emission_time_budget_exhausted` | **Sí (1.10)** |
| `submitInvoice` #2 | 120 s, solo si restante ≥ 120 s + 62 s | ≤ 120 s (termina con ≥ 62 s libres) | Sí |
| `sleep` + `reconcileInvoice` | ídem | termina como tarde en el deadline | **Sí (1.10)** |
| `markClaimEmitted`/`markClaimUnknown` (BD) | sin `statement_timeout` | **D** (ms en la práctica) | No — lo cubre el margen de 20 s |

**Resultado — sin maquillar:**

- **Camino con claim (P ≤ 188 s): ≤ 300 s, con supuestos explícitos.** Todo lo
  que hay tras la compuerta termina en `t0 + 280 s + máx(0, C − 60 s) + D`.
  Con C ≤ 60 s y D ≤ 20 s (BD sana; hoy ms) queda **≤ 300 s**. Ninguna rama
  con claim tomado depende ya de un tope fijo de Siigo: la reconciliación se
  corta en el deadline y deja el claim en `unknown`, nunca liberado.
- **Peor caso global (2.5): ≤ 300 s, mismos supuestos.** Toda petición del
  tramo previo usa `min(tope, restante)` y ningún `Retry-After` que no quepa
  se duerme (2.3, 2.4), así que el tramo previo acaba como tarde en
  `t0 + 280 s`, con cualquier nº de páginas. Dos salidas: P ≤ 188 s → camino
  con claim (≤ 300 s, punto anterior); P > 188 s → 503 JSON sin claim ni POST
  (compuerta, o el propio tramo previo sin tiempo) a más tardar en
  `t0 + 280 s` + serialización, dentro del margen de 20 s. Ya no hay 504
  no-JSON por tramo previo. Sin acotar quedan solo `req.json()`, la
  verificación local de la sesión y CPU (ms).
  *(1.10 decía: «NO queda ≤ 300 s», 515 s teóricos con 1 página por colección.)*
- Cifras sin medir: 30 s/120 s/62 s/10 s son valores de diseño, no latencias
  medidas de Siigo/Provet. Con 1 página por colección, tokens en caché y sin
  429, el tramo previo típico es ≪ 188 s.
- Notas crédito (`credit-notes`, `partial-credit-notes`): igual que facturas
  desde 1.6; desde 2.5 su tramo previo (Provet en la parcial,
  `getSiigoAccessToken` en ambas) también consume el deadline → 503
  `credit_note_not_started_time_budget` sin claim.

*2.13 releyó esta tabla contra `invoices/route.ts:316-364`: el tramo previo es
`getProvetAccessToken(deadline)` → `fetchInvoicesForConsultation(…, deadline)` →
`fetchCreditNotesForConsultation(…, deadline)` → (solo con NC)
`fetchInvoiceRowsForInvoices(…, deadline)` → `getSiigoAccessToken(deadline)`; las
cinco llevan `min(tope, restante)`. `fetchInvoices` ya no existe (borrada en 2.13).
El peor caso global sigue siendo **≤ 300 s** con los mismos supuestos (BD sana).*

Condición de T1 «Ninguna ruta puede superar 300 s»: **cumplida** (2.5) en las 3
rutas de emisión, con los supuestos de BD sana (C ≤ 60 s, D ≤ 20 s). Las cifras
siguen siendo de diseño; medir en preview sigue abierto (§H 1.7/1.8).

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

- [x] **1.9 — Cierre de T1**
  - Modelo: **Sonnet** — solo docs, pero recalcula el peor caso de §3.1.
  - Archivos: este archivo + `PROJECT_STATE.md` (`### Resolved` de P-3/N11).
  - Recalcular la tabla de §3.1 con los valores nuevos (peor caso ≤ 280 s).
  - **Resultado:** §3.1.1. El peor caso teórico es ≈ 400 s, **no ≤ 280 s**: la
    reconciliación de facturas no recibe el deadline. T1 queda cerrada
    **con excepción** hasta 1.10.
  - Commit: `docs: close task 1 (serverless execution budget)`

- [x] **1.10 — Deadline en la reconciliación de facturas (excepción de T1)**
  - Modelo: **Opus** — toca la reconciliación de `invoice_claims` (un timeout debe seguir siendo «no resuelto», nunca «no existe»). `/code-review high` antes del push.
  - Archivos: `src/services/invoiceReconciliation.ts`, `src/app/api/invoices/route.ts` (+ tests).
  - Cambio: `reconcileInvoice`/`findInvoiceByMarker`/`fetchInvoiceDetail` aceptan
    `deadline` opcional (patrón de 1.6 en `creditNoteReconciliation.ts`: cada GET =
    min(30 s, restante); sin tiempo → `ReconciliationBudgetExhaustedError`
    sin status; `res.json()` con `TimeoutError` → `request_timeout`). La ruta
    pasa el deadline; reconciliación sin tiempo → claim `unknown` + 504
    `emission_time_budget_exhausted` (código ya existente). Ver §H (1.5).
  - Aceptación: test de presupuesto agotado durante la reconciliación → claim
    `unknown`, nunca liberado; recalcular §3.1.1 (peor caso ≤ 300 s con las fases
    previas; ver también el hallazgo 1.9 sobre Provet/auth de Siigo).
  - Commit: `fix(invoices): apply request deadline to invoice reconciliation`
  - **Resultado:** §3.1.1 recalculada. Camino con claim ≤ 300 s (supuestos: BD
    sana); peor caso global **no**: el tramo previo (Provet/auth Siigo) sigue
    sin deadline → §H (1.9).

---

## 4. Tarea 2 — Carga de Provet acotada (desglose)

### 4.1 Diagnóstico (medido en el código, 2026-10-02, `141e59d`)

Fuentes: el código actual (no este informe); límites por endpoint de
`API_PROVET_CLOUD_REFERENCIA_COMPLETA.md` (tabla de operaciones, extraída del
OpenAPI); peso `ceil(page_size / default)` de `EVIDENCIA_APIS.md §2.4/§2.10`.
Todas las listas piden `page_size=1000` (`provetApi.ts:93`) y siguen `next`
hasta `MAX_PAGES = 50` (`provetApi.ts:52`): **≤ 50 páginas y ≤ 50.000
registros por colección**, 20 de peso por página.

#### 4.1.1 `GET /api/consultations` (cola: cada sondeo de cada dispositivo)

| Colección | Filtro hoy | Páginas por sondeo | Límite GET | ¿Se usa? |
|---|---|---|---|---|
| `/consultation/` | `modified__gte` (ventana, 30 d por defecto) | ceil(N_ventana / 1000) | 100/min | Sí |
| `/client/` | **ninguno** | ceil(N_clientes / 1000), ≤ 50 | 125/min | Sí (join por id) |
| `/patient/` | **ninguno** | ceil(N_pacientes / 1000), ≤ 50 | 300/min | Sí (join por id) |
| `/invoice/` | **ninguno** | ceil(N_facturas / 1000), ≤ 50 | **60/min** | Sí |
| `/phonenumber/` | **ninguno** | ceil(N_teléfonos / 1000), ≤ 50 | 900/min | Sí (join por cliente) |
| `/consultationitem/` | **ninguno** | ceil(N_ítems / 1000), ≤ 50 | 100/min | **No** — `void consultationItems` (`provetToQueue.ts:76`) |
| `/invoicerow/` | `invoice__in` = ids de **todas** las facturas | ceil(N_filas / 1000) | 100/min | Sí |

Medido en el código:

- **6 de 7 colecciones crecen con la historia de la clínica.** Solo
  `/consultation/` tiene ventana.
- **`/consultationitem/` se descarga entero en cada sondeo y se descarta.**
- **El techo de H-1 se compara contra el total histórico, no contra la
  ventana.** `consultations/route.ts:69` pasa a `fetchInvoiceRowsForInvoices`
  los ids de `/invoice/` **entero**. `MAX_INVOICE_BATCH_IDS = 800`
  (`provetApi.ts:258`) se justificó con «una clínica real nunca tiene 800
  facturas dentro de una ventana». En cuanto la clínica acumule **> 800
  facturas en toda su historia (NC incluidas)**, todos los sondeos fallan con
  `invoice_batch_too_large` (502). Falla de forma visible y sin datos
  corruptos, pero la cola queda inutilizable de forma permanente.
- **Peso por sondeo.** El peso se cobra sobre el `page_size` **pedido**, no
  sobre las filas devueltas: una llamada filtrada que trae 5 filas pesa 20. El
  default de 50 está **medido** en `/invoice/`, `/invoicerow/` y
  `/consultationitem/`; **no está medido** en `/consultation/`, `/client/`,
  `/patient/` y `/phonenumber/` (el tenant demo tenía menos registros que una
  página, §2.10; H-15 lo da entero por no medido, lo que solo vale para estos
  cuatro). Cuenta: 1 página por colección, sondeo de 20 s (3/min) y una sola
  petición por dispositivo (`consultationQueueCache.ts`):

  | Endpoint | Límite/min | 1 dispositivo | 2 | 3 |
  |---|---|---|---|---|
  | `/invoice/` | 60 | **60 (100 %)** | 120 | 180 |
  | `/consultation/`, `/consultationitem/`, `/invoicerow/` | 100 | 60 | **120** | **180** |
  | `/client/` | 125 | 60 | 120 | **180** |
  | `/patient/` | 300 | 60 | 120 | 180 |
  | `/phonenumber/` | 900 | 60 | 120 | 180 |

  Con 2 dispositivos, 4 endpoints pasan de su límite aunque la historia no
  crezca. **Sale del peso documentado, no de 429 capturados** (H-15 sigue sin
  cabeceras). Encaja con la degradación de 3,8 s a 44 s: cada 429 provoca
  hasta 4 esperas de ≤ 10 s por página.
- **La emisión comparte `/invoice/` con la cola** (§4.1.2). Si un dispositivo
  sondeando ya usa el 100 % del límite, una emisión concurrente puede recibir
  429 → `requests_limit` → se rechaza sin claim. Es seguro, pero bloquea la
  facturación. Es una hipótesis del mismo cálculo.
- **No hay single-flight en el servidor.** `useConsultationQueue.ts:95` y
  `consultationQueueCache.ts` deduplican por pestaña y dispositivo. En el
  servidor, N sondeos concurrentes en la misma instancia Fluid lanzan N
  abanicos de 7 colecciones. Tampoco hay `maxDuration` ni deadline en esta
  ruta. `getProvetAccessToken`/`getSiigoAccessToken` tampoco deduplican: con
  la caché vacía, N peticiones concurrentes hacen N POST de token.

#### 4.1.2 `POST /api/invoices` (emisión: tramo previo al claim)

| Paso | Filtro hoy | Páginas | Nota |
|---|---|---|---|
| `getProvetAccessToken` | — | 1 POST (15 s) sin token en caché | sin single-flight |
| `fetchInvoicesForConsultation` (`route.ts:279`) | `consultation__is` (DOCUMENTADO, **no OBSERVADO**) | 1 si filtra; si Provet lo ignora, **lo mismo que `/invoice/` entero** | el cliente vuelve a filtrar (`resolveConsultationInvoiceTotal`) |
| `fetchInvoices` (`route.ts:298`) | **ninguno** | ceil(N_facturas / 1000), ≤ 50 | solo para `hasRealCreditNote` + `findFullReversal`, que necesitan la ordinaria y las NC con `original_consultation = id` |
| `fetchInvoiceRowsForInvoices` (`route.ts:312`) | `invoice__in` (ids relacionados) | 1 | solo si hay NC |
| `getSiigoAccessToken` (`route.ts:368`) | — | 1 POST (120 s) sin token en caché | `AbortController` propio (`siigoAuth.ts:117`) |

Peso en `/invoice/` por emisión: 20 + 20 · ceil(N / 1000). Con **N > 2.000
facturas**, una sola emisión agota los 60/min.

Mismo patrón fuera de las dos rutas pedidas (medido):
`partial-credit-notes/route.ts:94` (re-derivación de la NC parcial antes del
claim) y `credit-note-queue/route.ts:46` también descargan `/invoice/`
entero. Entran en 2.9 porque el criterio de T2 cubre «la emisión».

#### 4.1.3 Tiempo: §H (1.9) «fases previas sin deadline»

Hoy, por página: 5 × 30 s + 4 × 10 s = 190 s. El tramo previo no tiene techo
práctico (≤ 50 páginas por colección, §3.1.1). Después de 2.3–2.5, cada
petición a Provet y el auth de Siigo usan `min(tope propio, restante)`, y no se
duerme un `Retry-After` que no quepa. El tramo previo acaba como muy tarde en
t0 + 280 s, y la compuerta de 1.5 responde 503
`emission_not_started_time_budget` sin claim. → **peor caso global ≤ 280 s +
escrituras en BD + serialización ≤ 300 s** (mismos supuestos de BD sana que
§3.1.1).

**Decisión: `getSiigoAccessToken` entra en T2 (2.4), no en T10.** Sin él el
objetivo no se alcanza: aunque Provet consuma todo el deadline, el auth
arranca con 120 s fijos → t0 + 280 + 120 = **400 s**. T10 toca después el mismo
archivo (`Partner-Id` en `/auth`) sin conflicto de orden. Siguen en T10:
`Partner-Id`, la URL base única y el backoff de 429.

### 4.2 Diseño

- **La cola se acota con ventana + IDs.** `/consultation/` con ventana es la
  única lista abierta. Todo lo demás se pide con ids derivados de ella:
  - facturas por `consultation__in` (declarado en `/invoice/`, §2.9) + las NC
    del conjunto;
  - filas por `invoice__in` de **esas** facturas;
  - clientes, pacientes y teléfonos por id, si Provet lo permite (lo mide 2.1).

  Nunca `modified__gte` en hijos (trampa #1 de `API_PROVET_CLOUD_REFERENCIA_COMPLETA.md`).
- **La emisión deja de bajar `/invoice/` entero.** C-18/C-19 necesitan la
  ordinaria y las NC que apuntan a la consulta. Candidatos, por orden de
  preferencia y según lo que 2.1 mida como declarado **y** funcional. **2.1
  midió (2026-10-02): (a) y (b) no filtran; queda (c).**
  - ~~(a) filtro por `original_consultation`~~ — descartado: no declarado, el
    servidor lo ignora;
  - ~~(b) filtro por `credit_note_original_invoice`~~ — descartado: ídem;
  - **(c) `credit_note__is=true` sin ventana** (funciona: 8 de 52) + filtro en
    el cliente por `original_consultation` (solo NC: crece con las NC, no con
    las facturas).

  El filtro en cliente se mantiene siempre (patrón de
  `fetchInvoicesForConsultation`): si el servidor ignora el filtro, se pagan
  bytes, nunca un falso negativo de C-18.
- **Criterio verificable.**
  - El nº de peticiones a Provet por sondeo depende solo de las consultas en
    ventana. Test de ruta con un tenant falso de N = 50 y N = 5.000 registros
    históricos fuera de ventana: mismo nº de llamadas.
  - Peso ≤ 25 % del límite de cada endpoint con 3 dispositivos (requiere 2.12).
- **Deadline en todo el tramo previo** (2.3–2.5). Es un parámetro opcional: sin
  él, comportamiento actual (catálogos, health). Código nuevo
  `request_budget_exhausted`, que las rutas traducen a los 503 que ya existen.
- **Single-flight en el servidor.**
  - **Sí:** `getProvetAccessToken` y `getSiigoAccessToken` (N misses
    concurrentes → 1 POST), y el abanico completo de `/api/consultations` por
    clave de ventana.
  - **No:** en la emisión (`invoices`, NC). El chequeo de C-18 debe leer Provet
    después de recibir la petición, no reutilizar un vuelo que empezó antes.
  - **Alcance real:** solo peticiones concurrentes en la misma instancia
    (Fluid); entre instancias no deduplica.
  - Un vuelo rechazado se descarta: no se cachean errores.
  - Sin TTL en T2: servir datos de hace N s es otra decisión, y T5 cruzará la
    cola con `invoice_claims`, que no debe cachearse.
- **No cambia:** la semántica de claims, la Idempotency-Key ni el techo de
  800. El techo vuelve a significar lo que dice su comentario cuando recibe ids
  de la ventana (2.10).

### 4.3 Microtareas

**Dependencias.** 2.8–2.12 estaban **bloqueadas por el resultado de 2.1**. Lo
ejecutó Jean el 2026-10-02 (este contenedor no llega a Provet ni a
`developers.provetcloud.com`: el proxy devuelve 403 al CONNECT). Con
`medicion-t2.txt` y `EVIDENCIA_APIS.md §2.14` **ya no están bloqueadas**: cada
una recoge abajo lo que la medición decidió. 2.2–2.7 nunca dependieron de 2.1.

- [x] **2.1 — Script de medición de carga de Provet**
  - Modelo: **Sonnet** — script nuevo, solo lectura, sin consumidores en `src/`.
  - Archivos: `scripts/medir-t2.ts` (nuevo). Convención de `medir-h1.ts`: sin
    alias `@/`, solo GET, informe por stdout.
  - Qué mide contra el tenant real (lo ejecuta Jean y guarda la salida en
    `medicion-t2.txt`):
    1. **Totales por colección:** `count` de la respuesta paginada con
       `page_size=1` para `/consultation/` (ventana y total), `/client/`,
       `/patient/`, `/invoice/`, `/invoice/?credit_note__is=true`,
       `/phonenumber/`, `/consultationitem/` e `/invoicerow/`. Da las páginas
       y el peso por sondeo de hoy, y cuánto falta para el techo de 800 de H-1.
    2. **Filtros declarados** en el OpenAPI
       (`developers.provetcloud.com/restapi/0.1/openapi-schema-01.json`):
       - `/client/` y `/patient/`: `id__in`;
       - `/phonenumber/`: `client__in` e `id__in`;
       - `/invoice/`: `consultation__in`, `original_consultation__is/__in` y
         `credit_note_original_invoice__is/__in`.
    3. **Filtros que funcionan:** para cada filtro declarado, comparar la
       respuesta filtrada con 2–3 ids reales frente a la respuesta sin filtro,
       y comprobar que toda fila devuelta cumple el filtro («declarado ≠
       funcional», caso `consultationitem?consultation=`). Incluye
       `consultation__is`, hoy DOCUMENTADO pero no OBSERVADO.
    4. **`page_size` por defecto y cabeceras.** El `page_size` por defecto de
       cada endpoint (llamada sin el parámetro; válido solo si
       `count` > filas devueltas). Las cabeceras de rate limit antes y después
       de una llamada con `page_size=1000` y de otra con `page_size=50` (H-15).
       Si Provet no expone cabeceras, el informe lo dice.
  - Aceptación:
    - `tsc` cubre el script (`scripts/` está en el `include` de `tsconfig.json`).
    - La cabecera del script calcula su propio consumo de rate limit: peso 1
      por llamada, salvo la única llamada con `page_size=1000`.
    - Gates en verde.
    - **El resultado de la medición no entra en la aceptación.** Lo registra en
      `EVIDENCIA_APIS.md` (§2.4/§2.10, clase A) la sesión que lo reciba.
  - Commit: `chore(scripts): add Provet load measurement for task 2`
  - **Resultado:** `scripts/medir-t2.ts`. Ejecución (Jean, con `.env.local`):
    `npx tsx --env-file=.env.local scripts/medir-t2.ts > medicion-t2.txt`.
    Presupuesto propio (cabecera del script): peor caso 36 GET / peso 55; máximo
    20 % del límite en `/invoice/` (12/60) y 9 % en `/patient/` (27/300, donde va
    la única llamada `page_size=1000`). Limitador propio al 50 % del límite.
  - **Medición ejecutada (Jean, 2026-10-02, 35 GET / peso 54 / 0 × 429)** →
    `medicion-t2.txt` y `EVIDENCIA_APIS.md §2.14`. Lo que decide:
    - **Funcionan:** `/client/?id__in`, `/patient/?id__in`,
      `/phonenumber/?client__in`, `/invoice/?consultation__in`,
      `/invoice/?consultation__is` (ya OBSERVADO) y `/invoice/?credit_note__is=true`.
    - **No filtran (Provet los acepta e ignora):** `/phonenumber/?id__in`,
      `/invoice/?original_consultation__is|in` y
      `?credit_note_original_invoice__is|in`. Ninguno está declarado en el OpenAPI.
    - **Candidatos (a) y (b) de §4.2 descartados;** queda solo (c).
    - **Provet no expone cabeceras de rate limit:** el peso sigue siendo
      DOCUMENTADO; H-15 solo se cierra capturando un 429.
    - **`page_size` por defecto = 50** medido en `/invoice/`, `/invoicerow/` y
      `/consultationitem/`; **no concluyente** en las otras cuatro (tenant demo
      demasiado pequeño).
    - El tenant es el demo US: la ventana de 30 d devuelve 0 de 39 consultas.
      Los totales no dimensionan la clínica.

- [x] **2.2 — La cola deja de descargar `/consultationitem/`**
  - Modelo: **Sonnet** — borra una llamada cuyo resultado se descarta; los tests de la ruta cubren la salida.
  - Archivos: `src/app/api/consultations/route.ts`,
    `src/mappers/provetToQueue.ts` y `src/services/provetApi.ts` (borrar
    `fetchConsultationItems` si se queda sin consumidores) (+ tests).
  - Cambio:
    - quitar `fetchConsultationItems` del `Promise.all`;
    - quitar el parámetro `consultationItems` de `buildQueueFromProvet` y
      actualizar su comentario (el detalle de dosis «para un cambio futuro» se
      pedirá por id cuando ese cambio exista);
    - no tocar `provetConsultationItemRawSchema` si otro módulo lo importa.
  - Aceptación: el test de la ruta no ve ninguna petición a
    `/consultationitem/`, y las filas de la cola son idénticas con el mismo
    fixture.
  - Commit: `perf(queue): stop fetching unused consultation items`

- [x] **2.3 — Deadline en las lecturas de Provet** (§H 1.9, mitad Provet)
  - Modelo: **Sonnet** — timeouts; no toca claims.
  - Archivos: `src/services/provetApi.ts`, `src/services/provetAuth.ts` (+ tests).
  - Cambio:
    - `fetchProvetPage`/`firstPage`, todos los `fetch*` exportados y
      `getProvetAccessToken` aceptan `deadline?: Deadline` como último
      parámetro, opcional. Sin él, comportamiento actual.
    - Cada petición usa `min(PROVET_REQUEST_TIMEOUT_MS | PROVET_TOKEN_TIMEOUT_MS, restante)`.
    - Restante 0 antes de pedir → `ProvetApiError`/`ProvetAuthError("request_budget_exhausted")`, sin `fetch`.
    - Un `Retry-After` (o backoff) ≥ restante no se duerme → mismo error.
    - Cierra §H (1.5) en estos dos archivos:
      - `res.json()` de `provetApi.ts:149` con `TimeoutError` → `request_timeout`.
      - En `provetAuth.ts:104,114` el `res.json()` ya está dentro de un
        `try/catch`, así que no es un error crudo, como dice §H, sino uno mal
        etiquetado como `auth_failed` → pasa a `request_timeout`.
  - Aceptación, tests con reloj falso:
    - (a) restante 5 s → el timeout pasado es de 5 s;
    - (b) deadline agotado → 0 `fetch` y `request_budget_exhausted`;
    - (c) `Retry-After: 8` con 3 s restantes → no duerme y lanza el error;
    - (d) sin deadline → los tests actuales pasan sin cambios;
    - (e) cuerpo que expira al leerse → `request_timeout`.
  - Commit: `fix(provet): bound reads and Retry-After waits by the request deadline`

- [x] **2.4 — Deadline en el auth de Siigo** (§H 1.9, mitad Siigo; decisión en §4.1.3)
  - Modelo: **Sonnet** — timeout en una llamada previa al claim; el token no toca Idempotency-Key ni claims.
  - Archivos: `src/services/siigoAuth.ts` (+ test).
  - Cambio:
    - `getSiigoAccessToken(credentials?, deadline?)`.
    - `setTimeout`+`AbortController` (`siigoAuth.ts:117`) → `fetchWithTimeout`
      con `min(SIIGO_POST_TIMEOUT_MS, restante)`.
    - Restante 0 → `SiigoAuthError("request_budget_exhausted")`, sin `fetch`.
    - `res.json()` con `TimeoutError` → `request_timeout`.
    - Los demás llamadores (catálogos, health, PDF) no cambian.
    - Cierra la parte de `siigoAuth.ts` del hallazgo §H (1.9) sobre
      `setTimeout`+`AbortController`.
  - Aceptación: tests: restante 10 s → timeout de 10 s; agotado → 0 `fetch`;
    sin deadline → 120 s, como hoy.
  - Commit: `fix(siigo): bound auth request by the request deadline`
  - **Resultado:** `getSiigoAccessToken(credentials?, deadline?)`; `fetchWithTimeout` con `min(120 s, restante)`; restante 0 → `request_budget_exhausted` sin `fetch`; `res.json()` con `TimeoutError` → `request_timeout` (también en el cuerpo de error). Ningún llamador pasa aún el deadline (2.5).

- [x] **2.5 — El tramo previo de las rutas de emisión consume el deadline** (cierra §H 1.9)
  - Modelo: **Opus** — cambia lo que ocurre antes de `acquireInvoiceClaim`/`acquireAnnulmentClaim` en las 3 rutas de emisión: un error mal clasificado dejaría un claim tomado o liberaría uno. `/code-review high` antes del push.
  - Archivos: `src/app/api/invoices/route.ts`, `src/app/api/credit-notes/route.ts`,
    `src/app/api/partial-credit-notes/route.ts` (+ tests).
  - Cambio:
    - Pasar el `deadline` que ya se crea a `getProvetAccessToken`,
      `fetchInvoicesForConsultation`, `fetchInvoices`,
      `fetchInvoiceRowsForInvoices` y `getSiigoAccessToken`.
    - `request_budget_exhausted` (de Provet o del auth de Siigo) → 503 con el
      código que ya existe (`emission_not_started_time_budget` /
      `credit_note_not_started_time_budget`), **sin claim y sin POST**.
    - Un `request_timeout` de Provet sigue siendo 502, como hoy.
  - Aceptación:
    - Test con reloj falso: el tramo de Provet agota el presupuesto → 503, 0
      claims y 0 llamadas a Siigo.
    - Recalcular §3.1.1: el peor caso global queda **≤ 300 s** con los
      supuestos de BD sana.
    - Marcar §H (1.9) «Fases previas» como CERRADO.
  - Commit: `fix(api): apply request deadline to pre-claim Provet and Siigo auth`
  - **Resultado:** las 3 rutas pasan el `deadline` a `getProvetAccessToken`, `fetchInvoicesForConsultation`, `fetchInvoices`, `fetchInvoiceRowsForInvoices` y `getSiigoAccessToken(undefined, deadline)`. Sin tiempo antes del claim → 503 `emission_not_started_time_budget` / `credit_note_not_started_time_budget`, sin claim y sin POST. **Desviación deliberada de la spec (review):** un `request_timeout` con el deadline ya vencido es un timeout **recortado** por el deadline (`min(tope, restante)` dispara justo en `t0 + 280 s`), no de Provet/Siigo → también 503 (mismo criterio que 1.6 en `partial-credit-notes`). Un `request_timeout` con tiempo restante sigue 502, como pide la spec. Guarda `!claimHeld` defensiva. Test con el `fetchInvoices` real y un transporte falso que respeta el timeout recortado: 503, 0 claims, 0 llamadas a Siigo. §3.1.1 recalculada: peor caso global ≤ 300 s.

- [x] **2.6 — Single-flight en el servidor para tokens**
  - Modelo: **Sonnet** — helper nuevo y aislado + dos consumidores con tests.
  - Archivos: `src/services/singleFlight.ts` (nuevo), `src/services/provetAuth.ts`,
    `src/services/siigoAuth.ts` (+ tests).
  - Cambio:
    - `singleFlight<K, T>()` → `run(key, fn)`: comparte la promesa en curso por
      clave y la borra al resolver **o** al rechazar (nunca cachea errores).
    - Tokens: N misses concurrentes → 1 POST. La clave es la misma de la caché
      (en Siigo, `cacheKeyFor`).
    - Quien se une a un vuelo ajeno no espera más que su propio restante:
      carrera contra su timer → `request_budget_exhausted`, sin cancelar el
      vuelo.
  - Aceptación, tests:
    - 5 llamadas concurrentes → 1 `fetch`;
    - si el vuelo se rechaza, la siguiente llamada reintenta;
    - quien se une con un deadline corto recibe su propio error y el vuelo
      sigue para los demás.
  - Commit: `perf(auth): dedupe concurrent token requests`
  - **Resultado:** `singleFlight<K,T>().run(key, fn, join?)` en `src/services/singleFlight.ts` (borra la entrada al resolver o rechazar; no cachea errores). `getProvetAccessToken` (clave fija) y `getSiigoAccessToken` (clave `cacheKeyFor`) lo usan tras el miss de caché: N misses → 1 POST. Quien se une con `deadline` corre una carrera contra su restante → `request_budget_exhausted` propio, sin cancelar el vuelo. El deadline del líder sigue acotando el POST compartido.

- [x] **2.7 — La cola: presupuesto y single-flight**
  - Modelo: **Sonnet** — configuración + reuso del helper de 2.6; la ruta es de solo lectura.
  - Archivos: `src/app/api/consultations/route.ts`, `src/services/httpTimeout.ts`
    (constante), `src/services/errorTranslator.ts` (un código) (+ tests,
    incluido `src/app/api/maxDuration.test.ts`).
  - Cambio:
    - `export const maxDuration` = presupuesto de la cola + 20 s (mismo patrón
      que 1.4).
    - `QUEUE_BUDGET_MS` en `httpTimeout.ts`, con comentario de origen. Es un
      valor de diseño; propuesta: 60 s, porque un sondeo de 20 s que tarda más
      de 3 ciclos ya no le sirve a la recepcionista. Confirmarlo contra la
      latencia medida en H-15.
    - Deadline en todas las lecturas; si se agota → 503 JSON
      `queue_time_budget_exhausted`, con su texto en `errorTranslator`.
    - Abanico de Provet bajo `singleFlight`, con la ventana
      (`syncWindowDays()`) como clave: los sondeos concurrentes de la misma
      instancia comparten un abanico. `requireSession` sigue siendo por
      petición.
  - Aceptación:
    - 3 GET concurrentes → 1 abanico (contando `fetch` por colección);
    - presupuesto agotado → 503 JSON, no el 504 de la plataforma;
    - `maxDuration.test.ts` cubre la ruta.
  - Commit: `perf(queue): bound and dedupe concurrent Provet polls`
  - **Resultado:** `QUEUE_BUDGET_MS = 60_000` en `httpTimeout.ts`; `maxDuration = 80` en la ruta. Deadline en token y las 6 lecturas; agotado → 503 `queue_time_budget_exhausted` (texto en `errorTranslator`). El abanico (incl. `invoicerow` y `buildQueueFromProvet`) corre bajo `singleFlight` con clave `syncWindowDays()`; el deadline del líder acota el vuelo compartido y quien se une usa el suyo. `requireSession` y el token siguen por petición. Los 60 s siguen sin confirmarse contra H-15.

- [x] **2.8 — Emisión sin `/invoice/` entero (C-18/C-19)**
  - Modelo: **Opus** — toca el chequeo no evadible de C-18 (`hasRealCreditNote`) y el de C-19 (`findFullReversal`): un falso negativo emite la factura bruta con una NC real. `/code-review high`. **§1B obligatorio** (las preguntas 1–4, por escrito).
  - Desbloqueada por 2.1: el único filtro de NC que funciona es `credit_note__is=true` (candidato (c)); `original_consultation` y `credit_note_original_invoice` no filtran (`EVIDENCIA_APIS.md §2.14`).
  - Archivos: `src/services/provetApi.ts` (fetcher nuevo
    `fetchCreditNotesForConsultation(consultationId, ordinaryInvoiceIds, token, deadline?)`),
    `src/app/api/invoices/route.ts` (+ tests).
  - Cambio:
    - `allProvetInvoices` = `consultationInvoices` ∪ las NC del fetcher (el
      candidato (c) de §4.2: `credit_note__is=true` sin ventana).
    - El fetcher filtra **también en el cliente** por
      `credit_note === true && original_consultation === id`.
    - La ruta deja de llamar a `fetchInvoices`.
  - Aceptación:
    - Los tests de C-18/C-19 pasan sin cambiar sus expectativas.
    - Test nuevo: si el servidor ignora el filtro y lo devuelve todo, el
      resultado es el mismo.
    - Test de ruta: 0 llamadas a `/invoice/` sin filtro; el peso en
      `/invoice/` por emisión no depende de N.
  - Commit: `perf(invoices): fetch only the consultation's invoices and credit notes`
  - **Resultado:**
    - `fetchCreditNotesForConsultation(consultationId, token, deadline?)`:
      `/invoice/?credit_note__is=true`, **sin ventana**, todas las páginas;
      filtro en cliente = `hasRealCreditNote(id, [fila])` (el mismo predicado
      que el chequeo de C-18, llamado, no copiado).
    - **Desvío de la firma del plan:** sin `ordinaryInvoiceIds`. El único uso
      posible era casar NC por `credit_note_original_invoice`, que no está en
      el esquema y cambiaría la unión de C-18 (hoy un salto por
      `original_consultation`, «no fallback», `schemas/provetApi.ts`). Eso no
      es una optimización: no entra aquí.
    - Ruta: `allProvetInvoices = unionById(consultationInvoices, NC)`,
      deduplicado por `extractId(url) ?? id`. Si Provet ignorase
      `consultation__is`, la NC llegaría por las dos lecturas y
      `findFullReversal` la sumaría dos veces (test: −40.000 × 2 bloquearía
      una factura de 80.000 legítima). `fetchInvoices` ya no se llama.
    - Peso en `/invoice/` por emisión: 20 + 20 · ceil(N_NC / 1000), antes
      20 + 20 · ceil(N / 1000). **No depende de N**, pero con < 1000 facturas
      el peso es el mismo de hoy (40): el ahorro real llega con 2.12
      (`page_size`).
    - **§1B (por escrito):**
      1. *¿Documentado?* `credit_note__is` está declarado en el OpenAPI y
         OBSERVADO como funcional (§2.14). Devolvió **8**, y el tenant tiene 8
         NC (las 6 con consulta + #13 y #14, medidas en C-1): filtra **y**
         está completo, no solo estrecha. El vínculo `original_consultation`
         está medido desde C-1.
      2. *¿Nativo?* No hay filtro por `original_consultation` ni por
         `credit_note_original_invoice` (aceptados e ignorados, §2.14). Se usa
         el nativo que funciona; el filtro en cliente reutiliza el predicado
         del chequeo, no inventa otro.
      3. *¿Forma posible en la clínica?* No hay guard nuevo: C-18/C-19 no
         cambian de rama ni de umbral. El dedupe responde a un comportamiento
         del servidor (ignorar filtros), clase A, no a datos del demo.
      4. *Radio si falla:* si `credit_note__is` deja de filtrar → más bytes,
         mismo resultado (test). Si devolviera **de menos** → falso negativo
         de C-18 (bruta sin confirmación); es el riesgo aceptado del candidato
         (c) de §4.2, acotado por la medición 8/8. Provet caído o sin tiempo →
         `ProvetApiError` → 502/503 antes del claim, nunca «no hay NC».
    - Tests: 5 del fetcher (URL sin ventana ni otros filtros, unión exacta,
      servidor que ignora el filtro → mismo conjunto, página 2, fallo
      propaga) + 4 de ruta con los fetchers reales tras `fetchWithTimeout` y
      un tenant falso: 0 `/invoice/` sin filtro; N = 50 frente a N = 5.000 →
      mismas llamadas, mismo peso, mismo veredicto; servidor que ignora todo
      → mismo veredicto; NC parcial vista dos veces → se cuenta una. Mutación
      comprobada: sin el dedupe, el último test falla.
    - `/code-review high`: 8 hallazgos, 2 aplicados (#5 predicado copiado →
      llamada a `hasRealCreditNote`; #8 env var del test en `try/finally`);
      #1 descartado por spec (§1B, punto 4); #2 → 2.12; #3, #4, #6, #7 → §H.

- [x] **2.9 — NC parcial y cola de NC sin `/invoice/` entero**
  - Modelo: **Opus** — `partial-credit-notes` re-deriva la NC antes del claim (C-19): un fallo de lookup no puede convertirse en un «no existe» que libere o emita. `/code-review high`.
  - Desbloqueada por 2.1; depende de 2.8 (reusa su fetcher).
  - Archivos: `src/app/api/partial-credit-notes/route.ts`,
    `src/app/api/credit-note-queue/route.ts`, `src/services/provetApi.ts` (+ tests).
  - Cambio:
    - NC parcial: la NC por id (`GET /invoice/{id}/`, 1 llamada) + la
      ordinaria por `consultation__is`.
    - Cola de NC: `fetchCreditNotesInProvet` (ya existe: `credit_note__is=true`
      con ventana, H-14) + las ordinarias por `consultation__in`.
    - Justificar en §1B que la ventana por `modified` de la NC no esconde una
      NC que la cola debe mostrar. Si la esconde, quitar la ventana.
  - Aceptación, en las dos rutas:
    - 0 llamadas a `/invoice/` sin filtro;
    - NC inexistente → 404, como hoy;
    - Provet caído → 502, como hoy, nunca 404.
  - Commit: `perf(credit-notes): stop downloading the full invoice list`
  - **Resultado:**
    - `provetApi.ts`:
      - `fetchCreditNotes(token, deadline?)` (nuevo, exportado):
        `credit_note__is=true` **sin ventana**, todas las páginas, filtro en
        cliente `credit_note === true`. `fetchCreditNotesForConsultation` (2.8)
        pasa a ser este fetcher + `hasRealCreditNote` por fila.
      - `fetchInvoicesForConsultation` filtra **en cliente** por `consultation`
        (cierra §H 2.8): si Provet ignora `consultation__is` devuelve el mismo
        conjunto, y nunca una NC (`consultation: null`, C-1) → disjunto de los
        fetchers de NC.
      - `fetchInvoicesForConsultations(ids, token, deadline?)` (nuevo, para 2.10):
        `consultation__in` (OBSERVADO, 3 de 52), dedupe + blancos fuera, lista
        vacía → `[]` sin llamar, > 800 ids → `consultation_batch_too_large`
        (fail-loud, sin truncar), filtro en cliente por `consultation`.
    - NC parcial: `fetchCreditNotes` + `find` por id → si no está, 404
      `credit_note_not_found`; la ordinaria por `fetchInvoicesForConsultation`.
      Deadline en las dos lecturas.
    - Cola de NC: `fetchCreditNotes` (sin ventana) + las ordinarias por
      `fetchInvoicesForConsultations` con los `original_consultation` de esas NC;
      filas por `invoice__in` de ese conjunto (los mismos ids que antes).
    - **Desvío del plan (NC parcial):** no se usa `GET /invoice/{id}/`. Está
      DOCUMENTADO (`API_PROVET_CLOUD_REFERENCIA_COMPLETA.md`, 250/min) pero
      nunca OBSERVADO en este proyecto, y no se puede medir desde aquí (proxy
      403). Con el detalle, un 404 de Provet tendría que distinguirse de un 404
      por otra causa (p. ej. `PROVET_BASE_URL` mal) para cumplir «Provet caído →
      502, nunca 404». Con la lista, el 404 solo sale de una lista **completa**
      de NC que no contiene el id; cualquier fallo lanza → 502/503. Coste: crece
      con N_NC, no con N. El detalle queda como opción cuando se mida (§H).
    - **Peso (honesto):** `/invoice/` por petición = 2 llamadas en las dos rutas
      (antes 1 con `fetchInvoices`). Con < 1000 facturas eso es **40, no 20**,
      hasta 2.12 (`page_size`); a cambio, **no depende de N**. Mismo patrón que
      2.8.
    - **§1B (por escrito):**
      1. *¿Documentado?* `credit_note__is` y `consultation__in`: declarados y
         OBSERVADOS (§2.14: 8 de 52 y 3 de 52). `consultation__is`: declarado,
         no observado; el filtro en cliente cubre que se ignore.
      2. *¿Nativo?* No hay filtro de servidor por `original_consultation`
         (§2.14). Se usan los nativos que funcionan; el filtro en cliente es el
         mismo predicado que ya aplicaban las rutas.
      3. *¿La ventana por `modified` de la NC esconde una NC que la cola debe
         mostrar?* **Sí → se quitó.** `buildCreditNoteQueue` mantiene una NC de
         una consulta que la app facturó **por antigua que sea**; con
         `modified__gte`, una NC pendiente sin tocar durante más de
         `PROVET_SYNC_WINDOW_DAYS` (30 por defecto) desaparecería sin aviso:
         justo el caso `overdue` que la alerta existe para mostrar. Por eso la
         cola usa `fetchCreditNotes` (sin ventana) y no `fetchCreditNotesInProvet`
         (H-14, con ventana; sigue solo en el detector de anulaciones). El
         filtro de historia previa a la app sigue en el mapper, por la fecha de
         la NC. Test: NC de 2020 con claim `emitted` → sigue en la cola, `overdue`.
      4. *Radio si falla:* filtro ignorado → más bytes, mismo resultado
         (tests). Provet caído o sin tiempo → `ProvetApiError` → 502/503 (cola:
         502), nunca 404 ni lista vacía. Un 404 de la NC parcial no emite ni
         libera nada (rechazo antes del claim). Si `credit_note__is` devolviera
         **de menos**: NC parcial → 404 (rechazo seguro); cola → NC ausente
         (riesgo aceptado del candidato (c), acotado por la medición 8/8).
    - Tests: 9 de `provetApi` (`fetchCreditNotes` ×3, `fetchInvoicesForConsultations`
      ×5, filtro en cliente de `fetchInvoicesForConsultation`); NC parcial: 5
      con los fetchers reales tras `fetch` y un tenant falso (0 `/invoice/` sin
      filtro; N = 50 frente a 5.000 → mismas llamadas, mismo claim; servidor que
      ignora todo → mismo claim; NC inexistente → 404; Provet 503 → 502); cola:
      reescrita sobre el mismo tenant falso (5 de antes + 4 nuevos: URLs sin
      ventana, NC antigua sigue visible, N = 50 frente a 5.000, filtros
      ignorados → mismos ítems).
    - `/code-review high`: 7 hallazgos, 1 aplicado (#6 código de error propio
      `consultation_batch_too_large`); #1/#2 (peso 40 con < 1000 facturas) →
      2.12, documentado arriba; #3 (lotes crecen con todas las NC) → §H,
      preexistente en el lote de filas; #4 (cola sin deadline) → §H; #5
      (`unionById` ya redundante, comentario obsoleto en `invoices/route.ts`,
      fuera de los archivos de 2.9) → §H; #7 (`fetchCreditNotes` ≈
      `fetchCreditNotesInProvet`) → §H, con el helper de 2.11.

- [x] **2.10 — Cola: facturas y filas acotadas a la ventana** (corrige el techo de 800 de H-1)
  - Modelo: **Opus** — decide qué filas de factura llegan a los ítems y al total de la cola (montos del documento DIAN): un join incompleto subfactura en silencio. `/code-review high`.
  - Desbloqueada por 2.1 (`consultation__in` filtra de verdad: 3 de 52); depende del fetcher de NC de 2.8.
  - Archivos: `src/app/api/consultations/route.ts`, `src/services/provetApi.ts` (+ tests).
  - Cambio:
    - `/invoice/` → `consultation__in=<ids de la ventana>` + las NC con
      `original_consultation` en la ventana (fetcher de 2.8, en lote).
    - `invoice__in` con **esos** ids.
    - Lote único con el mismo techo fail-loud de H-1 (sin truncar).
    - El filtro en cliente se mantiene.
  - Aceptación:
    - Tenant falso con N = 50 frente a N = 5.000 facturas fuera de ventana →
      mismo nº de llamadas y mismas filas.
    - Más de 800 facturas históricas ya no rompen la cola.
    - Con el fixture actual, las filas son idénticas.
  - Commit: `perf(queue): scope invoices and invoice rows to the sync window`
  - **Resultado:**
    - `fetchQueueInvoices(consultationIds, token, deadline?)` (nuevo, `provetApi.ts`):
      `fetchInvoicesForConsultations` (ids de la ventana) ∥ `fetchCreditNotes`
      (sin ventana, 2.9) narrowed en cliente a las NC con
      `original_consultation` en la ventana, vía `hasRealCreditNote` (llamado,
      no copiado). Ventana vacía → `[]` sin llamar.
    - **Unión disjunta por construcción:** una NC cuyo `consultation` ya está
      en la ventana se deja al primer conjunto. `findFullReversal` exige una
      sola ordinaria y **suma** NC parciales: un registro duplicado cambiaría
      el veredicto (test con NC `consultation = 9`).
    - Ruta: `/invoice/` encadenado a `/consultation/` (necesita sus ids),
      concurrente con cliente/paciente/teléfono; `invoice__in` con los ids de
      **esa** unión. `fetchInvoices` ya no tiene llamadores de producción (§H).
    - **Equivalencia con el join entero:** el mapper solo lee, por consulta C,
      (a) facturas con `consultation` = C y (b) NC con `original_consultation`
      = C, y sus filas. Las dos entran. No cubierto: una **ordinaria** con
      `original_consultation` (medido: nunca, C-1 52/52; el mapper ya depende
      de ese invariante).
    - Techo: `consultation__in` y `invoice__in` cuentan la **ventana**, no la
      historia. > 800 consultas en ventana → `consultation_batch_too_large`
      (502, sin truncar), como pide el diseño (§H: riesgo nuevo).
    - **Peso (honesto):** `/invoice/` = 2 llamadas por sondeo (antes 1 con
      < 1000 facturas): **40, no 20**, hasta 2.12 (`page_size`). Con 1
      dispositivo, 120/min de peso frente a 60/min de límite (antes 60). A
      cambio no depende de N. Mismo patrón que 2.8/2.9.
    - **§1B (por escrito):**
      1. *¿Documentado?* `consultation__in` y `credit_note__is`: declarados y
         OBSERVADOS (§2.14: 3 de 52 y 8 de 52). `invoice__in`: OBSERVADO (§2.9).
      2. *¿Nativo?* No hay filtro de servidor por `original_consultation`
         (§2.14). Se usan los nativos que funcionan; el filtro en cliente es el
         predicado del chequeo de C-18.
      3. *¿Forma posible en la clínica?* Sin guard nuevo; los montos salen del
         mismo mapper y de las mismas filas. El dedupe por disjunción responde
         a un registro posible por esquema, no a datos del demo.
      4. *Radio si falla:* filtro ignorado → más bytes, mismas filas (test).
         Provet caído o sin tiempo → 502/503, nunca cola vacía. Si
         `credit_note__is` devolviera **de menos** → `hasCreditNote`/`fullyReversed`
         falsos en la cola. La emisión usa la misma lectura (2.8): es el mismo
         riesgo aceptado del candidato (c), acotado por la medición 8/8, no
         uno nuevo.
    - Tests: 6 de `fetchQueueInvoices` (ventana vacía sin llamadas; URLs sin
      ventana ni lectura entera; unión exacta con un registro una sola vez;
      filtros ignorados → mismo conjunto; > 800 → fail-loud; fallo de
      cualquiera de las dos lecturas propaga) + 1 de cableado en
      `route.test.ts` + 8 de ruta con fetchers y mapper reales tras `fetch`
      (`route.tenant.test.ts`): 0 `/invoice/` entero; `invoice__in` = solo
      ventana; N = 50 frente a 5.000 → mismas llamadas por endpoint y mismas
      filas; > 800 facturas históricas → 200; **filas idénticas al join
      entero** (`buildQueueFromProvet` con todas las facturas y filas, NC
      parcial y total incluidas); filtros ignorados → mismas filas; ventana
      vacía → 0 `/invoice/` y 0 `/invoicerow/`; > 800 consultas → 502.
      Mutaciones comprobadas: sin disjunción, sin NC, ruta con `fetchInvoices`
      → fallan.
    - `/code-review high`: 9 hallazgos, 2 aplicados (#3 comentario de coste por
      dispositivo en la ruta; #6 `hasRealCreditNote` llamado, no copiado);
      #2 (peso 40) → 2.12, documentado arriba; #1, #4, #5, #7 → §H; #8
      (normalización de ids repetida, idempotente) → helper de 2.11; #9 (las
      lecturas de `/invoice/` encadenadas salen aunque `Promise.all` ya haya
      fallado) descartado: mismo comportamiento que el resto del abanico.

- [x] **2.11 — Cola: clientes, pacientes y teléfonos por id**
  - Modelo: **Sonnet** — sin montos; un cliente ausente ya se ve en pantalla («Cliente desconocido»), no se pierde en silencio. Si 2.1 no encuentra un filtro que funcione, la microtarea se limita a documentarlo; no se inventa un sustituto (§1B, pregunta 2).
  - Desbloqueada por 2.1: `/client/?id__in`, `/patient/?id__in` y `/phonenumber/?client__in` funcionan; `/phonenumber/?id__in` **no** (no usarlo).
  - Archivos: `src/app/api/consultations/route.ts`, `src/services/provetApi.ts` (+ tests).
  - Cambio:
    - Con los ids de `client`/`patient` de las consultas de la ventana →
      `id__in` (o el filtro que mida 2.1).
    - Teléfonos por `client__in`.
    - Sin `modified__gte` en estos hijos (trampa #1).
    - Un helper común `fetchByIds(path, filterName, ids, …)` reusa el dedupe y
      el techo de `fetchInvoiceRowsForInvoices`, sin duplicarlos.
  - Aceptación: N = 50 frente a N = 5.000 clientes → mismo nº de llamadas; con
    el fixture actual, la cola es idéntica.
  - Commit: `perf(queue): fetch clients, patients and phones by id`
  - **Resultado:**
    - `fetchByIds(path, filterName, ids, schema, errorCode, token, deadline?, keep?)`
      (privado, `provetApi.ts`): trim + descarte de vacíos/`null` + dedupe;
      conjunto vacío → `[]` sin llamar; > `MAX_INVOICE_BATCH_IDS` (800) → error
      con código propio, sin truncar; sin `modified__gte`. **Reusado** por
      `fetchInvoiceRowsForInvoices` y `fetchInvoicesForConsultations`
      (refactor sin cambio de códigos ni mensajes) → cierra el hallazgo
      «dedupe + techo copiados» de 2.9 y la «normalización repetida» de 2.10.
    - Nuevos: `fetchClientsByIds` (`id__in`), `fetchPatientsByIds` (`id__in`),
      `fetchPhoneNumbersByClients` (`client__in`, filtro en cliente por
      `client`). `/phonenumber/?id__in` no se usa (2.1).
    - Ruta: ids de `client` y de **todos** los `patients` de las consultas de
      la ventana (`extractId`), encadenados a `/consultation/`, concurrentes
      con `fetchQueueInvoices`. Ventana vacía → 0 llamadas a hijos.
    - Un cliente/paciente ausente sale como «Cliente/Paciente desconocido» en
      pantalla (no se pierde en silencio); filtro ignorado → más bytes, mismas
      filas (el mapper busca por id).
    - Techos nuevos: `client_batch_too_large`, `patient_batch_too_large`,
      `phone_batch_too_large` (800 ids únicos; con ≤ 800 consultas en ventana
      nunca se alcanzan).
    - **Peso:** mismo nº de llamadas por endpoint (1 página con < 1000
      registros); ahora independiente de N.
    - Tests: 11 en `provetApi.test.ts` (3 × URL/dedupe/sin ventana, vacío,
      techo; teléfono ajeno descartado), 1 de cableado en `route.test.ts`, 4 de
      ruta con fetchers y mapper reales (`route.tenant.test.ts`): ids exactos
      sin `modified__gte`; N = 50 frente a 5.000 ajenos → mismas llamadas y
      mismas filas (con teléfono); filtros ignorados → mismas filas; ventana
      vacía → 0 llamadas. El test «filas idénticas al join entero» ahora
      compara contra clientes/pacientes/teléfonos enteros (300 ajenos).

- [x] **2.12 — `page_size` por endpoint (H-15)**
  - Modelo: **Sonnet** — constantes con origen medido; los tests de paginación lo cubren.
  - Desbloqueada por 2.1, **con un hueco**: el default 50 está medido en `/invoice/`, `/invoicerow/` y `/consultationitem/`; en `/consultation/`, `/client/`, `/patient/` y `/phonenumber/` no es concluyente (tenant demo pequeño). Para esas cuatro se usa el 50 documentado y se anota como no medido; el peso real solo se cierra capturando un 429 (Provet no expone cabeceras).
  - Archivos: `src/services/provetApi.ts` (+ test).
  - Cambio:
    - `DEFAULT_PAGE_SIZE = 1000` → en las llamadas filtradas, el default medido
      de cada endpoint (peso 1).
    - El techo pasa a contarse en registros, no en páginas: hoy son 50.000
      registros (`MAX_PAGES` × 1000); con `page_size` 50, 50 páginas serían
      solo 2.500.
    - Recalcular la tabla de peso de §4.1.1.
  - Aceptación: tests de paginación y de techo; con 3 dispositivos, el peso
    queda ≤ 25 % del límite de cada endpoint.
  - Commit: `perf(provet): request default page sizes to cut rate-limit weight`
  - **Resultado:**
    - `provetApi.ts`: `ENDPOINT_PAGE_SIZE` (7 endpoints, todos 50; MEDIDO en
      `/invoice/`, `/invoicerow/`, `/consultationitem/`; NO MEDIDO en
      `/consultation/`, `/client/`, `/patient/`, `/phonenumber/`, anotado en el
      código). `DEFAULT_PAGE_SIZE = 1000` eliminada; los llamadores ya no pasan
      tamaño. `CATALOG_PAGE_SIZE = 100` (H-16) no se toca: es otro diseño, peso 2.
    - Techo en registros: `MAX_RECORDS = 50_000` → `ceil(50.000 / page_size)` =
      1.000 páginas con 50 (antes 50 × 1000). Tests: 1.000 páginas pasan; la 1.001
      lanza `too_many_pages`.
    - **Peso recalculado** (1 por llamada; sondeo 20 s = 3/min/dispositivo; por
      sondeo, 1 página por colección): `/invoice/` = 2 llamadas
      (`consultation__in` + `credit_note__is`) → 6/min por dispositivo; el resto 3/min.

      | Endpoint | Límite/min | 1 disp. | 3 disp. | % con 3 |
      |---|---|---|---|---|
      | `/invoice/` | 60 | 6 | **18** | **30 %** |
      | `/consultation/`, `/invoicerow/` | 100 | 3 | 9 | 9 % |
      | `/client/` | 125 | 3 | 9 | 7 % |
      | `/patient/` | 300 | 3 | 9 | 3 % |
      | `/phonenumber/` | 900 | 3 | 9 | 1 % |

      **El criterio «≤ 25 % con 3 dispositivos» NO se cumple en `/invoice/`
      (30 %)** y no se cumple con una sola página: el suelo son 2 llamadas por
      sondeo. Antes, con peso 20 por página, eran 60–180 de 60 (§4.1.1).
      Cerrarlo es decisión de 2.13/§H (single-flight de la cola, o espaciar el
      sondeo), no de esta microtarea.
    - **Consecuencia no trivial:** las NC se leen sin ventana
      (`credit_note__is`), así que las llamadas de `/invoice/` ahora crecen con
      `ceil(N_NC / 50)` (antes `/ 1000`). Los 4 tests «N = 50 vs N = 5.000» (2.8,
      2.9 ×2, 2.10) tenían 500/50 NC históricas; se bajó a 1 de cada 200 (≤ 25 NC,
      una página) para que sigan midiendo lo que decían: independencia del
      **nº de facturas ordinarias**. La dependencia de N_NC es real y queda en §H.

- [x] **2.13 — Cierre de T2**
  - Modelo: **Sonnet** — solo docs, pero recalcula el peor caso y el peso.
  - Archivos: este archivo + `PROJECT_STATE.md` (`### Resolved` de H-1, por el
    techo de 800 sobre la ventana, y de H-15) + `EVIDENCIA_APIS.md` si nadie
    registró antes el resultado de 2.1.
  - Verificar contra el código:
    1. ninguna colección sin ventana o sin ids en la cola ni en la emisión
       (`grep` de `fetchInvoices(`, `fetchClients(`…);
    2. el criterio del nº de llamadas (tests de 2.10/2.11);
    3. el peor caso global de §3.1.1 ≤ 300 s;
    4. el peso por endpoint.

    H-15 solo se cierra si, tras el cambio, hay medición de cabeceras/429; si
    no, queda abierto con la causa ya acotada.
  - Commit: `docs: close task 2 (bounded Provet load)`
  - **Resultado (2026-10-03):**
    1. **`grep` de colecciones sin ventana/ids:** `fetchClients`, `fetchPatients`,
       `fetchInvoices` y `fetchPhoneNumbers` no tenían llamadores de producción
       (solo exportadas y en tests): **borradas** de `provetApi.ts` (destino fijado en
       §H por 2.10/2.11). Sus tests genéricos pasaron a `fetchConsultations`; el de
       `page_size` cubre ahora `fetchClientsByIds`/`fetchPatientsByIds`/
       `fetchPhoneNumbersByClients`/`fetchQueueInvoices`; el bucle «never windows»
       se eliminó (lo cubren los de 2.11 y `route.tenant.test.ts`, que miran
       `id__in`/`client__in` sin `modified__gte`); las 2 aserciones
       `expect(fetchInvoices).not.toHaveBeenCalled()` de `invoices/route.test.ts`
       carecían de objeto. Tests **1.323 → 1.318** (−5). Queda `fetchConsultations`
       (ventana) como única lista abierta de la cola y `fetchCreditNotes*` (NC sin
       ventana, solo crece con las NC) en emisión/NC. `fetchCatalogItems`
       (catálogo, H-16) y `fetchCreditNotesInProvet` (H-14, ventana) fuera de T2.
    2. **Criterio del nº de llamadas: cumplido** para lo que prometía (independiente
       del histórico): `route.tenant.test.ts` (N = 50 frente a 5.000 de facturas,
       clientes, pacientes y teléfonos fuera de ventana → mismas llamadas y filas) y
       `provetApi.test.ts` (2.10/2.11). **Matiz que 2.12 no dijo:** con
       `page_size = 50` el nº de llamadas **sí crece con la ventana**
       (`ceil(N_ventana / 50)` por colección, más `ceil(N_NC / 50)` en `/invoice/`);
       la tabla de peso de 2.12 («1 página por colección») vale solo con ≤ 50
       consultas en ventana y ≤ 50 NC.
    3. **Peor caso global de §3.1.1: ≤ 300 s**, releído contra el código (ver la
       nota de 2.13 en §3.1.1). Sin cambios.
    4. **Peso por endpoint (recalculado, 3 dispositivos, sondeo 20 s = 3/min/disp.,
       peso 1 por llamada, sin single-flight entre instancias):**

       | Endpoint (límite/min) | N_ventana ≤ 50, N_NC ≤ 50 | N_ventana = 300 |
       |---|---|---|
       | `/invoice/` (60) | 2 llamadas → 18 → **30 %** | 6 + 1 = 7 → 63 → **105 %** |
       | `/consultation/` (100) | 1 → 9 → 9 % | 6 → 54 → **54 %** |
       | `/client/` (125) | 1 → 9 → 7 % | ≤ 6 → ≤ 54 → ≤ 43 % |
       | `/invoicerow/` (100) | 1 → 9 → 9 % | ≈ 6 → ≈ 54 → ≈ 54 % |
       | `/patient/` (300) | 1 → 9 → 3 % | ≤ 6 → ≤ 54 → ≤ 18 % |
       | `/phonenumber/` (900) | 1 → 9 → 1 % | ≤ 6 → ≤ 54 → ≤ 6 % |

       **El criterio «≤ 25 % con 3 dispositivos» NO se cumple** en `/invoice/`
       (30 % en el mejor caso; el suelo son 2 llamadas por sondeo: 9 · 2 = 18 > 15),
       ni en `/consultation/`/`/invoicerow/`/`/client/` con una ventana de cientos
       de consultas. Sin cifras reales de N_ventana (la medición de 2.1 es de un
       tenant demo) no se puede decir en qué zona está la clínica. T2 queda **cerrada
       con excepción** (como T1): lo cerrado es la independencia del histórico, los
       deadlines y el single-flight (2.3–2.7); lo abierto es el peso, §H.
    - **H-1:** cerrado en `PROJECT_STATE.md` también por el techo de 800 sobre la
      **ventana** (2.10), con el riesgo residual de §H (2.10) abierto.
    - **H-15:** **sigue abierto**, causa acotada: `page_size=1000` (peso 20) ya no
      se pide; **no hay cabeceras de rate limit y 0 × 429 en la medición de 2.1**, así
      que el peso sigue siendo DOCUMENTADO y la degradación 3,8 s → 44 s sigue sin
      atribuirse a un 429 capturado. Se cierra solo con una medición posterior.
    - `EVIDENCIA_APIS.md`: no se toca; 2.1 ya está en §2.14 (y las notas de §2.4/§2.10).

### 4.4 Extensión de T2 — peso real de la cola (2.14–2.18)

Abierta tras el cierre con excepción de 2.13. **Premisas de Jean (2026-10-03):**
hasta ~50 consultas/día y 2–5 dispositivos simultáneos, **ambas pueden subir**; la
clínica factura casi de inmediato (el plazo máximo lo confirma el contador, sin
confirmar: ver §H «ventana»). Cuentas (peso 1, sin caché → con caché TTL 30 s):

| Ventana | N_ventana | Llamadas a `/invoice/` por sondeo | 5 disp. sin caché | 5 disp. con caché | % de 60/min |
|---|---|---|---|---|---|
| 30 d (hoy) | 1.500 | ≈ 31 | 465/min | 62/min | 775 % → 103 % |
| 14 d | 700 | ≈ 15 | 225/min | 30/min | 375 % → 50 % |
| 7 d | 350 | ≈ 8 | 120/min | 16/min | 200 % → 27 % |
| **5 d (2.16)** | 250 | ≈ 6 | 90/min | 12/min | 150 % → **20 %** |

Con 30 d la cola **ya falla hoy** (1.500 > techo de 800 → `consultation_batch_too_large`).
Orden de ejecución = numeración. **Fuera de T2.14–2.18, a propósito:** sincronización
incremental (`modified__gte` = último sondeo): no se sabe si `consultation.modified`
cambia al facturar o al llegar una NC; sin esa medición un cambio quedaría invisible
(riesgo fiscal). **Corrección a lo dicho en la conversación:** la cola de NC
(`/api/credit-note-queue`) **ya no se sondea** (`page.tsx`: al montar, tras cada
emisión y a demanda), así que no necesita tarea; sus lotes siguen en §H (2.9).

- [x] **2.14 — Medición en servidor: 429 y latencia por endpoint (H-15)**
  - Modelo: **Sonnet** — logging aislado, sin lógica de negocio.
  - Archivos: `src/services/provetApi.ts` (en `fetchProvetPage`), un contador
    pequeño nuevo (`src/services/provetMetrics.ts`) + tests.
  - Cambio: por endpoint, contar llamadas, 429 y `Retry-After`, y la duración de
    cada llamada; un `console.info` JSON por sondeo de la cola
    (`/api/consultations`) con totales por endpoint, nº de páginas y duración total,
    más `meta.provetConsultations`. Sin cabeceras ni datos de pacientes/clientes en
    el log. No cambia ningún comportamiento ni respuesta.
  - Aceptación: test de que un 429 incrementa su contador y que el log no contiene
    ids ni nombres; gates en verde.
  - Qué cierra: nada por sí solo. Da a Jean los datos (N_ventana real, 429 reales)
    que cierran H-15 y fijan la ventana de 2.16. **Cerrar H-15 exige leer ese log
    en preview/producción, no esta microtarea.**
  - Commit: `chore(provet): log per-endpoint calls, 429s and latency`
  - **Resultado:** `provetMetrics.ts` (contador por sondeo con `AsyncLocalStorage`, claves = path del endpoint, nunca URL) + `recordProvetCall` en `fetchProvetPage` (cada intento HTTP, reintentos 429 incluidos). `measuredFetchQueue` en `/api/consultations` emite un `console.info` JSON `provet_queue_poll` por abanico (solo el líder del single-flight; quien se une no suma línea): `provetConsultations`, `totalMs`, `pages`, `rateLimited` y por endpoint `calls/pages/rateLimited/retryAfterSeconds/totalMs/maxMs`. Sin cambio de respuesta ni de errores. 4 tests nuevos; suite 1322 verde, `tsc` limpio. **H-15 sigue abierto:** falta leer el log en preview/producción.

- [x] **2.15 — Caché compartida con TTL de la cola (solo la parte de Provet)**
  - Modelo: **Opus** — frontera entre la cola y `invoice_claims`; salvaguarda:
    `/code-review high` antes del push.
  - Archivos: `src/services/singleFlight.ts` (o un `ttlFlight.ts` nuevo),
    `src/app/api/consultations/route.ts` + tests.
  - Cambio:
    - Resultado de `fetchQueue` cacheado por clave de ventana, TTL **30 s**
      (constante exportada; sin env var). Errores **nunca** se cachean.
    - **Solo `QueuePayload` (Provet).** Cuando T5 cruce la cola con
      `invoice_claims`, el cruce se hace por petición, **fuera** de la caché
      (dejar un comentario con la regla en la ruta).
    - `POST /api/invoices`, `credit-notes`, `partial-credit-notes` y
      `annulment-detector` **no** usan esta caché (releen Provet; C-18/C-19).
    - La sesión (`requireSession`) y el token siguen por petición; un hit no
      toca Provet ni pide token.
    - Alcance real: por instancia (Fluid); documentarlo.
  - Aceptación:
    - 5 peticiones secuenciales dentro de 30 s → 1 abanico a Provet; a los 31 s,
      otro.
    - Una petición fallida no deja entrada; la siguiente reintenta.
    - Cambiar la ventana (`PROVET_SYNC_WINDOW_DAYS`) no sirve datos de otra.
    - Ninguna ruta de emisión importa la caché (test de `grep`/importaciones).
    - Peso recalculado con TTL: `/invoice/` ≤ 12 llamadas/min con 30 s,
      independiente del nº de dispositivos.
  - Commit: `perf(queue): share the Provet queue read across devices with a short TTL`
  - **Resultado:** `ttlFlight.ts` (single-flight + caché por clave del último valor **resuelto**; TTL contado desde el **inicio** del abanico, así un hit nunca sirve datos de más de 30 s; errores y lecturas más lentas que el TTL no se guardan; `clear()` con generación para que un vuelo en curso no reescriba). `queueReadCache.ts`: `QUEUE_CACHE_TTL_MS = 30_000` exportada, sin env var; clave = `syncWindowDays()`; payload congelado en profundidad (`freezeDeep`) porque todos los hits comparten el mismo objeto. La ruta pide el token **dentro** del líder: un hit no toca Provet ni su endpoint de token; `requireSession` sigue por petición. Regla T5 en comentario de la ruta: el cruce con `invoice_claims` va **después** de `queueReadCache.run`, construyendo filas nuevas. Test de grafo de importaciones: **solo** `consultations/route.ts` alcanza la caché (recorre todas las `route.ts` de `src/app/api`, transitivamente). 18 tests nuevos; suite 1357 verde, `tsc` limpio. `/code-review high` hecho: aplicados congelado, generación en `clear()`, no guardar entradas expiradas y test invertido; rechazado «la caché se apaga si el abanico tarda > 30 s» (single-flight impide solapes: sigue ≤ 2 abanicos/min).
    - **Alcance real:** por instancia (Fluid). Peso = 2 abanicos/min **× nº de instancias calientes**, independiente del nº de dispositivos. Con la ventana actual de 30 d (≈ 31 llamadas a `/invoice/` por abanico) una instancia = 62/min = **103 %** de 60/min → sigue sin cumplir hasta 2.16; con 5 d (≈ 6) = **12/min = 20 %** por instancia. El nº real de instancias se lee en el log de 2.14 (líneas `provet_queue_poll` por minuto).
    - **Riesgos aceptados:** (a) tras una emisión, **otros** dispositivos pueden ver la fila pendiente hasta TTL + su intervalo de sondeo (≤ 50 s; antes ≤ 20 s); la pestaña que emite la oculta sola y un segundo intento lo frenan `invoice_claims` y la relectura de Provet de `POST /api/invoices` (C-18/C-19). (b) Un hit no pide token: una credencial de Provet rota se nota hasta 30 s después.

- [x] **2.16 — Ventana por defecto de 5 días**
  - Modelo: **Sonnet** — constante y documentación.
  - **Fundamento (Jean, 2026-10-03):** la norma es expedir la factura **en el
    momento de la venta o de la prestación del servicio** (Decreto 1625 de 2016,
    art. 1.6.1.4.1 num. 5; hallado en búsqueda, DIAN `normograma`, sin plazo de
    gracia ni «cierre del día»). Una consulta sin facturar tras 1 día ya es
    irregular. 5 días cubren un fin de semana con festivo (viernes → martes) con
    margen operativo; lo más viejo es, por definición, una alerta y va a 2.18.
    **Pendiente de confirmar con el contador** (hospitalización facturada al alta u
    otro caso especial): si exige más, la ventana es ese plazo.
  - Archivos: `src/services/provetApi.ts` (`syncWindowDays`), `.env.example` y la
    variable de Vercel (la actualiza Jean), + tests que fijan el 30 por defecto.
  - Cambio: default 30 → 5 (`PROVET_SYNC_WINDOW_DAYS` sigue mandando). La UI
    muestra «últimos N días» con `meta.syncWindowDays` (texto, no lógica).
  - Aceptación: tests actualizados; con 50 consultas/día N_ventana ≈ 250 < 800 y
    `/invoice/` ≈ 6 llamadas/sondeo → con caché de 2.15 ≈ 12/min = **20 %** de 60/min
    con 5 dispositivos. Anotar el peso real con el log de 2.14.
  - Riesgo declarado: consultas sin facturar con más de 5 d salen de la cola →
    las cubre 2.18; **no se cierra T2 sin 2.18**.
  - Commit: `perf(queue): default sync window to 5 days`
  - **Resultado:** `DEFAULT_SYNC_WINDOW_DAYS = 5` exportada en `provetApi.ts`; `syncWindowDays()` la usa cuando `PROVET_SYNC_WINDOW_DAYS` falta o no es un número > 0 (el override sigue mandando). `.env.example` y `README.md` actualizados (5, antes 30; advierte que una consulta con más días que la ventana sale de la cola). 6 tests nuevos (default, override, 5 valores inutilizables, `modified__gte` = ahora − 5 d con reloj falso); los demás tests ya fijaban `"30"` explícito y no cambian. UI: `meta.syncWindowDays` → hook (`syncWindowDays`) → `ConsultationQueue` muestra «N consultas · últimos 5 días» (solo texto; null hasta el primer fetch vivo). Suite 1365 verde, `tsc` limpio, `next build` exit 0.
  - **Efectos laterales (la función se comparte):** `syncWindowDays()` también la leen `/api/credit-note-queue` (solo el filtro de historia previa a la app: una NC sin factura nuestra y con fecha anterior a la ventana se omite; **las NC de facturas emitidas por la app siguen visibles**) y `/api/annulment-detector`, que **sí** pierde alcance: pide NC con `modified__gte` de la ventana, así que una anulación hecha en Provet hace **más de 5 días** y sin reconciliar ya no aparece (§H).
  - **Pendiente de Jean:** fijar `PROVET_SYNC_WINDOW_DAYS` en Vercel (si ya está en 30 allí, el default nuevo no se aplica) y confirmar el plazo con el contador. Anotar el peso real con el log de 2.14 (`provet_queue_poll`) tras desplegar.

- [x] **2.17 — Lotes de ids en lugar de fallar por encima de 800**
  - Modelo: **Sonnet** — refactor con tests que cubren el comportamiento.
  - Archivos: `src/services/provetApi.ts` (`fetchByIds`) + tests.
  - Cambio: por encima de 200 ids únicos, lotes **en serie** de ≤ 200 con el mismo
    deadline, concatenando; el techo duro pasa a un nº de lotes (p. ej. 20 = 4.000
    ids) con el mismo error fail-loud, sin truncar. 200 se justifica con la
    medición de `medir-h1.ts` (1–1.000 ids, URL ≤ 4.926 caracteres) con margen.
    Un lote que falla falla toda la lectura (nunca datos parciales).
  - Aceptación: 1.500 ids → 8 lotes en serie, mismas filas que un lote único;
    4.001 ids → error; deadline agotado entre lotes → `request_budget_exhausted`;
    gates en verde. Actualiza el peso: las llamadas por endpoint = lotes × páginas.
  - Commit: `perf(provet): batch id filters instead of failing above 800`

- [x] **2.18 — Vista de pendientes antiguos (bajo demanda)**
  - Modelo: **Opus** — decide qué consultas «faltan por facturar»; un falso
    negativo oculta una consulta sin documento DIAN. Salvaguarda:
    `/code-review high`.
  - Archivos: nueva ruta `GET /api/stale-pending` (admin-only, patrón de
    `annulment-detector`), un mapper puro nuevo, componente de panel + tests.
  - Cambio:
    - Rango acotado `[ventana, ventana + 30 d]` por `modified__gte`/`__lte` en
      `/consultation/` (nunca historia entera; el techo lo fija esta tarea),
      facturas por `consultation__in` (lotes de 2.17) y cruce con
      `invoice_claims` en el servidor.
    - Una consulta es «pendiente antigua» si no tiene factura ordinaria en Provet
      **ni** claim `emitted`/`pending`/`unknown`; las `unknown` se muestran aparte.
    - **Sin sondeo:** carga a demanda con botón; sin caché de 2.15.
    - Solo lectura: no emite ni libera nada.
  - Aceptación: test con consulta de hace 10 d sin factura → aparece; con factura
    o claim → no; con claim `unknown` → en su sección; rango vacío → 0 llamadas a
    hijos; gates en verde.
  - Qué cierra: el riesgo de 2.16 (consultas que salen de la ventana).
  - Commit: `feat(queue): on-demand view of stale unbilled consultations`
  - **Hecho (2026-10-03).** `GET /api/stale-pending` (admin, `requireAdmin` + `ADMIN_ONLY_RULES`), `src/mappers/stalePending.ts` (clasificación pura), `src/mappers/stalePendingAdmin.ts` (parseo/redacción), `StalePendingPanel.tsx` en Ajustes (botón «Buscar», sin carga al montar ni sondeo, sin `queueReadCache`). Rango `[windowStart − 30 d, windowStart]`; `windowStart()` es ahora la **única** fuente del borde de la cola (`modified__gte`) y del `to` del rango → sin hueco entre ambas lecturas.
  - **Desvío 1 — regla de «pendiente antigua» (Jean debe validarlo).** El texto pedía excluir las consultas **con factura ordinaria en Provet**. Eso es un falso negativo: la app **nunca escribe en Provet**, y la factura de Provet es justo de lo que la cola emite; excluirla ocultaría el caso principal (facturada en Provet, nunca timbrada en la DIAN). Regla aplicada: solo el claim `emitted` oculta; `annulled` o sin claim → «Sin documento DIAN»; cualquier otro estado → sección aparte. La factura de Provet se **muestra** por fila (número, total, «varias facturas», «con nota crédito»).
  - **Desvío 2 — `pending`/`annulling` no ocultan.** El texto los trataba como «no pendiente». En una consulta con > 5 d de antigüedad son claims huérfanos (lambda muerta a mitad de vuelo, `invoiceClaims.ts`): van a la sección «Emisión sin confirmar» junto con `unknown` y cualquier estado no reconocido. Del `/code-review high`.
  - **Desvío 3 — sin `modified__lte`.** No está declarado ni medido en `/consultation/`, y con `ordering=-modified` una fila editada a mitad de lectura **sale** del conjunto y desplaza las páginas siguientes hacia arriba → salta una fila en el borde (falso negativo silencioso). Solo `modified__gte` (OBSERVADO): una fila editada sube a la página 1 ya leída → repetición, deduplicada. El límite superior y el dedupe se aplican en `staleConsultationsInRange` **antes** de pedir facturas, NC o claims. Coste: las páginas de la ventana de la cola (~5 con 50/día).
  - **Peso por carga (bajo demanda, 50 consultas/día):** `/consultation/` ≈ 35 páginas (35 d), `/invoice/` ≈ 8 lotes × páginas (`consultation__in`, 1.500 ids) + `credit_note__is` (crece con las NC). Presupuesto 280 s, `maxDuration` 300.
  - `/code-review high`: 10 hallazgos, 9 aplicados (#1 claims huérfanos, #2 salto de página, #4 filtrar antes de hijos, #5 NC de Provet, #6 varias facturas, #7 `??` como la cola, #8 orden cronológico, #9 `windowStart` única, #10 mensaje 401); #3 → §H.


### 4.5 Cierre de T2 (2026-10-03, tras 2.18)

**T2 queda cerrada con excepción.** Lo que se cerró y lo que sigue abierto se
comprobó contra el código de `ab0e37f`. El peso es **cálculo**, no una medición.

| Criterio (§2, fila T2) | Estado | Evidencia |
|---|---|---|
| Ninguna colección sin ventana o sin filtro por ids en cola y emisión | ✅ | 2.2, 2.8–2.11; la única lista abierta es `/consultation/` con ventana (y las NC con `credit_note__is`, que crecen con las NC, no con el histórico) |
| Nº de llamadas por sondeo independiente del histórico | ✅ | `route.tenant.test.ts` (N = 50 frente a 5.000). Crece con la **ventana**: `ceil(N_ventana / 50)` por colección |
| Single-flight en servidor | ✅ | 2.6/2.7 y, entre dispositivos de una misma instancia, la caché con TTL de 2.15 |
| Peor caso global ≤ 300 s | ✅ | §3.1.1, sin cambios desde 2.13 |
| Techo de lote sin 502 permanente | ✅ | 2.17: lotes de 200, techo de 4.000 ids, fallo ruidoso sin truncar |
| Consultas fuera de la ventana visibles | ✅ | 2.18 (vista bajo demanda; desvío pendiente de validar por Jean) |
| **Peso ≤ 25 % del límite por endpoint** | ⚠️ **Parcial, sin medir** | Tabla de abajo |

**Peso recalculado.** Premisas: 50 consultas/día, ventana de 5 d (N_ventana ≈ 250),
caché de 30 s (2.15) → **2 abanicos por minuto por instancia caliente**,
independientemente del nº de dispositivos. Cada llamada pesa 1 (`page_size` = 50).
Filas por factura ≈ 4,3 (223 filas / 52 facturas en el tenant, §2.9).

| Endpoint (límite/min) | Llamadas por abanico | Por minuto y por instancia | % |
|---|---|---|---|
| `/invoice/` (60) | `consultation__in` 2 lotes ≈ 5 páginas + NC ≥ 1 ≈ **6** | 12 | **20 %** ✅ |
| `/consultation/` (100) | ceil(250/50) = 5 | 10 | 10 % ✅ |
| `/invoicerow/` (100) | `invoice__in` ≈ 250 ids → ≈ 1.075 filas ≈ **22 páginas** | **44** | **44 %** ❌ |
| `/client/` (125) | ≤ 5 | ≤ 10 | ≤ 8 % ✅ |
| `/patient/` (300) | ≤ 5 | ≤ 10 | ≤ 4 % ✅ |
| `/phonenumber/` (900) | ≈ 6 | ≈ 12 | ≈ 2 % ✅ |

- **Cosa nueva:** `/invoicerow/` **no se había contado** en las tablas de 2.13–2.16
  (que daban 1 página). Con la ventana de 5 d es el endpoint más cargado: **44 %,
  por encima del 25 %**. Arreglos posibles (sin decidir, §H): pedir solo las filas
  de las consultas sin documento DIAN (la cola sigue mostrando las ya facturadas),
  o alargar el TTL.
- **Multiplicador sin medir:** todo se multiplica por el **nº de instancias
  calientes** (Fluid). Ese número se lee en el log de 2.14 (`provet_queue_poll`
  por minuto).
- **Sigue abierto, depende de Jean:** (1) fijar `PROVET_SYNC_WINDOW_DAYS` en Vercel
  (si allí sigue en 30, la ventana de 5 d no se aplica y `/invoice/` vuelve al 103 %);
  (2) leer `provet_queue_poll` tras desplegar, **antes de 1 h** (retención de
  Hobby); (3) que el contador confirme el plazo; (4) validar el desvío de 2.18.
- **H-15:** sigue abierto. 0 × 429 capturados; se cierra solo con el log de 2.14.
- **Siguiente tarea:** T12, adelantada según §2 («T12 es de seguridad y puede
  adelantarse»). T3 sigue sin desglosar.


---

## 5. Tarea 12 — Nota crédito completa segura (desglose)

Adelantada según §2. **Alcance:** solo la anulación **total** (`POST /api/credit-notes`,
C-10). La NC parcial (C-19, `/api/partial-credit-notes`) ya re-deriva su contenido
desde Provet en el servidor y queda **fuera**.

### 5.1 Diagnóstico (medido en el código, 2026-10-03, `ab0e37f`)

| # | Defecto | Evidencia | Consecuencia |
|---|---|---|---|
| D1 | **El claim no se vincula a la factura del payload.** `acquireAnnulmentClaim(consultationId)` pasa `emitted → annulling` filtrando solo por consulta; `payload.invoice` (el GUID de Siigo contra el que va la NC) **no se compara** con `invoice_claims.invoice_id` | `invoiceClaims.ts:194,226`; `credit-notes/route.ts:127,135,144` | Un cliente con sesión puede bloquear la consulta A y emitir una NC **contra la factura de B**. B queda anulada en la DIAN sin que su claim cambie (sigue `emitted`); A queda `annulled` y facturable de nuevo con su factura viva. **Doble error fiscal timbrado** |
| D2 | **Ítems y pagos los arma el navegador.** `page.tsx` reconstruye la factura original con `buildInvoicePayloadFromQuickEdit` a partir de la fila **actual** de la cola o del `formSnapshot` local, con `enforceTotalMatch: false`; el servidor solo valida la forma (`siigoCreditNoteSchema`) | `page.tsx:333,335`; `credit-notes/route.ts:29` | Si Provet cambió desde la emisión, o el `formSnapshot` falta o no cuadra, la NC **no espeja** la factura timbrada: se acredita de más o de menos. El servidor no puede detectarlo. Además, cualquier sesión puede enviar ítems e importes arbitrarios |
| D3 | **`stamp`/`mail` y `documentTypeId` los decide el cliente.** El mapper pone `stamp.send: true`, pero el servidor acepta el valor que llegue (default `false`) y el tipo de comprobante lo lee el navegador | `creditNote.ts:218-219`; `page.tsx:335` | Una NC sin timbrar (`stamp.send: false`) deja la factura viva en la DIAN y el claim `annulled` → re-facturación = **doble declaración**. El parcial ya lo fuerza en el servidor (`partial-credit-notes/route.ts`, `stamp: { send: true }`) |
| D4 (**aceptado**, ver 12.3) | **La anulación la hace cualquier sesión.** `requireSession`, sin regla en `ADMIN_ONLY_RULES`; el botón Anular se muestra a todos | `credit-notes/route.ts:100`; `proxy.ts` (sin `/api/credit-notes`); `InvoiceHistory.tsx:160` | Con credenciales compartidas, cualquier recepcionista anula un documento DIAN sin rastro de quién |
| D5 | **Estado fijo `Accepted`.** La fila de historial de la NC se escribe con `status: "Accepted"` aunque Siigo responda `Draft`/`Rejected` (`siigoCreditNoteResponseSchema` cae a `Draft` sin `stamp`) | `page.tsx:351` | El historial dice «aceptada» con una NC no timbrada; nadie revisa el rechazo |

**Hechos que el diseño usa (verificados en el código):**
- `invoice_claims.invoice_id` guarda el **id de Siigo** de la factura (`markClaimEmitted(consultationId, response.id)`, `invoices/route.ts:444,466,473`): es el mismo espacio de valores que `payload.invoice`. Una comparación de texto basta.
- `fetchInvoiceDetail` (`invoiceReconciliation.ts:270`) ya lee `GET /v1/invoices/{id}` con deadline, pero su esquema (`siigoInvoiceResponseSchema`) **solo parsea id/number/name/stamp**. La forma de `items`/`payments` en la respuesta es **[SDK], no OBSERVADA** (`API_SIIGO_REFERENCIA_COMPLETA.md:208`; `EVIDENCIA_APIS.md §1.8` sigue sin la forma real de un 201) → **D2 exige medirla antes** (`.clinerules §1B`).
- El tipo de comprobante de NC se guarda en el servidor (`/api/catalog-mapping`, `creditNoteDocumentTypeId`): el servidor puede leerlo sin pasar por el cliente.

### 5.2 Diseño

1. **La fuente de verdad de la NC es la factura timbrada en Siigo**, no Provet ni el navegador: `GET /v1/invoices/{invoice_id del claim}` → ítems, impuestos y pagos espejados con el mismo campo de precio (regla de `toCreditNotePayload`). Es el documento que la DIAN tiene; espejarlo anula exactamente lo declarado.
2. **El cliente solo dice qué y por qué:** `{ consultationId, invoiceId, reason }`. El servidor comprueba `invoiceId === claim.invoice_id`, lee la factura, arma el payload, fuerza `stamp.send: true` y `reason: 2` y lee el `documentTypeId` de su propio almacén.
3. **El claim se vincula en la misma sentencia atómica:** `UPDATE … WHERE consultation_id = $1 AND status = 'emitted' AND invoice_id = $2`. Si no coincide, 409 **antes** de llamar a Siigo.
4. **Orden en la ruta:** auth → lectura de la factura y armado (sin claim: un fallo aquí no deja nada bloqueado) → compuerta de tiempo → claim vinculado → POST → reconciliación (sin cambios: ya usa `payload.invoice`, que ahora es por construcción el del claim).

### 5.3 Microtareas

Orden de ejecución = numeración. **12.4 depende de 12.1** (sin la forma medida no
se puede parsear la factura) y de 12.2.

- [x] **12.1 — Medición: forma real de `GET /v1/invoices/{id}` en Siigo** (script listo; **medición pendiente de Jean**)
  - Modelo: **Sonnet** — script de solo lectura, sin `src/`.
  - Archivos: `scripts/medir-t12.ts` (patrón de `medir-t2.ts`).
  - Cambio: con credenciales de **sandbox**, 1 `GET /v1/invoices?…` + ≤ 3
    `GET /v1/invoices/{id}` de facturas emitidas por la app (al menos una con IVA y una
    con `taxed_price` si existe). Imprime **solo la estructura** (claves, tipos,
    presencia) de `items[]` (`code`, `description`, `quantity`, `price`/`taxed_price`,
    `taxes[].id`, descuentos), `payments[]` (`id`, `value`), `total` y `stamp`, y si
    Σ(ítems) = Σ(pagos) = `total`. Sin nombres, documentos ni importes de clientes en
    la salida. ≤ 4 llamadas (Siigo: 100/min).
  - **Lo ejecuta Jean** (desde aquí no hay salida a Siigo). Resultado →
    `EVIDENCIA_APIS.md` (nueva §1.x, clase OBSERVADO) y la nota de esta microtarea.
  - Aceptación: script con `tsc` limpio; probado contra un Siigo simulado en local;
    salida de Jean registrada.
  - Commit: `chore(scripts): measure the Siigo invoice detail shape for credit notes`
  - **Resultado (script):** `scripts/medir-t12.ts`, solo lectura y sin importar nada de `src/` (convención de `medir-t2.ts`). 1 `POST /auth` + 1 `GET /v1/invoices?created_start=<90 d>&page_size=100` + ≤ 3 `GET /v1/invoices/{id}` = **≤ 5 peticiones** (50 % del límite de sandbox, 10/min). Elige facturas con la marca `FEV:` en `observations` (las de la app); si el listado trae `items`, prefiere variedad (con/sin impuestos); si ninguna lleva marca, lo avisa y mide las primeras. Por factura imprime **solo estructura**: ruta · tipos · presencia k/n de todo el documento; valores únicamente de catálogo/enumerados (`document.id`, `prefix`, `currency.code`, ids de impuesto y de medio de pago, `taxes[].type/percentage`, `stamp.status`); y el cuadre: `items[].total` frente a la fórmula de Siigo (`round2(cantidad×precio−descuento)` + IVA), si `price` de la respuesta es **neto** (`taxes[].base_value` = base), si `taxes[].value` sale de `base×%`, forma de `discount` (número u objeto), si la respuesta trae `taxed_price`, y Σ(ítems) − Σ(pagos) − `total` **en centavos** (0 = cuadra). Sin nombres, documentos, descripciones, códigos ni importes. Probado contra un Siigo simulado en local (2 facturas: con IVA y descuento + `stamp`, y sin impuestos ni `stamp` con un pago descuadrado 1 centavo → el informe marca el descuadre y la ausencia de `stamp`) y contra falta de variables de entorno. `tsc` limpio.
  - **Pendiente de Jean:** `npx tsx --env-file=.env.local scripts/medir-t12.ts | Out-File -Encoding utf8 medicion-t12.txt` con credenciales de **sandbox** (revisar la salida antes de pegarla), registrada luego en `EVIDENCIA_APIS.md` (§1.x, clase OBSERVADO).
  - **Actualización 2026-10-03:** el script se corrió y Siigo respondió **401** en `/auth` (credenciales del sandbox compartido rotadas o reiniciadas); Jean pidió credenciales nuevas, idealmente una empresa de pruebas propia. La colección de Postman de Siigo no trae respuestas guardadas. **12.4 ya no espera esta medición** (decisión en 12.4, a prueba de fallos); la medición pasa a ser condición para producción.

- [x] **12.2 — Vincular el claim de anulación a la factura (D1)**
  - Modelo: **Opus** — estados de `invoice_claims`. Salvaguarda: `/code-review high`.
  - Archivos: `src/services/invoiceClaims.ts` (`acquireAnnulmentClaim`),
    `src/app/api/credit-notes/route.ts` + tests.
  - Cambio: `acquireAnnulmentClaim(consultationId, siigoInvoiceId)`; el `UPDATE` añade
    `AND invoice_id = $2` en la misma sentencia (sin leer y luego decidir). Si no
    coincide, `AnnulmentInvoiceMismatchError` (subclase de `AnnulmentNotAllowedError`)
    → 409 `annulment_invoice_mismatch`, **sin POST**. La ruta pasa `payload.invoice`.
    Código nuevo en `errorTranslator`.
  - Aceptación: claim de A + `payload.invoice` de B → 409 y 0 llamadas a Siigo, claim
    de A sigue `emitted`; coincidencia → igual que hoy; los tests de C-10/C-19
    (`AnnulmentBlockedByCreditNoteError`) siguen verdes; gates en verde.
  - Commit: `fix(credit-notes): bind the annulment claim to the invoice being credited`
  - **Resultado:** `acquireAnnulmentClaim(consultationId, siigoInvoiceId)`; el `UPDATE`
    lleva `AND invoice_id = $2` (guard atómico; `NULL` nunca coincide → falla cerrado).
    Además, tras el `FOR UPDATE` y **antes** de la consulta de NC parciales, un claim
    `emitted` con otra factura lanza `AnnulmentInvoiceMismatchError` (la consulta de
    parciales es sobre la factura del claim y daría un motivo falso). La ruta pasa
    `payload.invoice` y responde 409 `annulment_invoice_mismatch` sin POST ni
    reconciliación; claim intacto (ROLLBACK). Código en `errorTranslator`.
    `scripts/verificar-lock-nc.ts`: llamada ajustada a la firma nueva (1 línea, la
    exige `tsc`). Mutación: quitar el guard del `UPDATE` rompe 3 tests.
    **Compuerta §1B:** (1) no es comportamiento de proveedor sino invariante propio:
    `invoice_id` = `response.id` de Siigo (`markClaimEmitted`), mismo espacio que
    `payload.invoice`; (2) sin campo nativo; (3) solo dispara con un cliente que
    manda una factura ajena o con un historial local desfasado; (4) radio: bloquea
    **solo la anulación** (no la emisión), con 409 y nada enviado; la salida es
    anular desde la factura correcta o en Siigo Nube.
    `/code-review high`: 8 hallazgos, 4 aplicados (#1 orden frente a parciales,
    #3 mismo texto en error y traductor, #4 comentario obsoleto «byte-for-byte», #5
    chequeo explícito tras el lock); #2 → §H; #6 (claim `emitted` sin `invoice_id`
    → mensaje de «factura equivocada») descartado: no es una forma que produzca el
    código (`markClaimEmitted` siempre fija el id) y falla cerrado; #7 (claim
    sintetizado con `claimed_at` = ahora) descartado: mismo patrón que
    `AnnulmentBlockedByCreditNoteError`, cambiar el `SELECT … FOR UPDATE` toca C-19;
    #8 (el payload sigue siendo del cliente) = D2, es 12.4.

- [x] ~~**12.3 — Anulación solo admin (D4)**~~ — **DESCARTADA (Jean, 2026-10-03):**
  anular es tarea de recepción; cualquier persona que maneje la app debe poder
  hacerlo. Se ejecutó (`5f3d3e5`) y se revirtió. D4 queda como **riesgo aceptado**:
  con credenciales compartidas no hay rastro de quién anuló. Lo que sí acota el daño
  de una anulación errónea o maliciosa son 12.2 (claim vinculado a la factura) y 12.4
  (la NC se arma en el servidor desde la factura timbrada). `proxy.test.ts` fija que
  `POST /api/credit-notes` sigue siendo de sesión.
  - Modelo: **Opus** — autorización. Salvaguarda: `/code-review high`.
  - **Premisa a confirmar por Jean antes de ejecutar:** con 2 credenciales
    compartidas, si la dueña no está nadie puede anular. Lo pide la fila de T12 en §2;
    confirmar que se acepta esa consecuencia.
  - Archivos: `src/proxy.ts` (`ADMIN_ONLY_RULES`: `/api/credit-notes`, todos los
    métodos), `src/app/api/credit-notes/route.ts` (`requireAdmin`),
    `src/components/InvoiceHistory.tsx` / `page.tsx` (sin `onAnnul` para empleados)
    + tests.
  - Cambio: defensa en profundidad como `/api/annulment-detector`. **No** toca
    `/api/partial-credit-notes` ni `/api/credit-note-queue` (siguen de sesión, C-19).
  - Aceptación: empleado → 403 en el proxy y en la ruta; admin → 200; el botón no se
    muestra a un empleado; `proxy.test.ts` cubre el caso; gates en verde.
  - Commit: `fix(credit-notes): restrict full annulment to admins`

- [x] **12.4 — La NC se arma en el servidor desde la factura de Siigo (D2, D3)** (forma DOCUMENTADA; medición 12.1 pendiente = requisito de producción)
  - Modelo: **Opus** — montos e impuestos del documento DIAN. Salvaguarda:
    `/code-review high`. **Desbloqueada con condiciones (decisión de Jean,
    2026-10-03): forma DOCUMENTADA + a prueba de fallos.** Ver «Decisión» abajo.
  - Archivos: `src/services/invoiceReconciliation.ts` (esquema de detalle con
    `items`/`payments` según 12.1, o una función hermana), un mapper puro nuevo
    (`src/mappers/creditNoteFromSiigo.ts`), `src/app/api/credit-notes/route.ts`
    + tests. El cliente pasa a 12.5.
  - Cambio:
    - Petición: `{ consultationId, invoiceId, reason: AnnulmentReason }`. El campo
      `payload` deja de aceptarse (400): es justo la puerta de D2.
    - Antes del claim: `GET /v1/invoices/{invoiceId}` con el deadline;
      `documentTypeId` desde el almacén del servidor (sin configurar →
      `MissingCreditNoteSettingError` → 409); mapper puro que espeja ítems (mismo
      campo de precio, `taxes` incluidos) y pagos, `reason: 2`, `stamp.send: true`
      forzado.
    - Guard fail-loud (§1B): Σ(ítems) ≠ Σ(pagos) o ≠ `total` de la factura (en
      céntimos) → 409 `credit_note_source_mismatch`, sin claim ni POST. Nunca se
      «arregla» un descuadre.
    - Lectura fallida → 502/503 sin claim (patrón 2.5).
  - Aceptación: NC = espejo exacto de la factura de Siigo de prueba (ítems, IVA,
    pagos); un cliente que manda `payload` → 400; `stamp.send` siempre `true`;
    descuadre → 409 sin POST; detalle con timeout → 503 sin claim; gates en verde.
  - Commit: `fix(credit-notes): build the full credit note server-side from the stamped invoice`
  - **Decisión (2026-10-03, Jean): se hace SIN esperar la medición 12.1.** Contexto: las
    credenciales del sandbox de Siigo dejaron de funcionar (POST /auth → 401; Jean
    escribió a `soporteapi@siigo.com`) y la colección de Postman que Siigo envía **no
    trae respuestas guardadas** (solo peticiones), así que la forma de
    `GET /v1/invoices/{id}` queda en lo DOCUMENTADO (`API_SIIGO_REFERENCIA_COMPLETA.md`
    §3.1, respuesta 201). Condiciones, todas obligatorias:
    1. **Esquema Zod estricto sobre los campos que se usan** (`items[].code`,
       `quantity`, `price`, `discount`, `taxes[].id/percentage/value/base_value`,
       `total`; `payments[].id/value`; `total`), el resto `passthrough`. Si la
       respuesta no parsea → 409 `credit_note_source_unverified`, **sin claim ni
       POST**. Nunca se rellena un campo ausente con un valor por defecto.
    2. **Invariantes comprobadas por ítem** antes de espejar: `taxes[].base_value` =
       `round2(cantidad × price − descuento)` y `taxes[].value` = `round2(base × % / 100)`;
       si alguna falla → mismo 409. (Esto confirma que `price` de la respuesta es
       neto, que es lo que la NC espeja.)
    3. El guard de Σ de arriba se mantiene al céntimo.
    4. **No se despliega a producción con DIAN real hasta correr `medir-t12.ts`
       contra Siigo** y registrar el resultado en `EVIDENCIA_APIS.md`; si la forma
       real difiere de la documentada, se ajusta el esquema (o falla cerrado, como
       arriba) antes de usarlo. Mientras tanto fallar cerrado es el comportamiento
       seguro: la NC se emite a mano en Siigo Nube.
    5. Test con un fixture que replica la forma documentada **y** con variantes que
       rompen cada condición (campo ausente, tipo distinto, base ≠ cálculo, Σ ≠ total).
  - **Resultado:** petición `{ consultationId, invoiceId, reason }` con `.strict()`
    (un `payload` → 400 sin leer, reclamar ni enviar nada). Orden en la ruta:
    sesión → tipo de comprobante de NC desde `catalog_mapping` (sin configurar →
    409 `missing_credit_note_document_type`; ilegible o no es id válido → 503
    `credit_note_settings_unavailable`; Siigo no se toca) → token → `fetchInvoiceSource`
    (`invoiceReconciliation.ts`, función hermana de `fetchInvoiceDetail`, mismo
    transporte: min(30 s, restante)) → `creditNoteFromSiigoInvoice`
    (`src/mappers/creditNoteFromSiigo.ts`, puro) → compuerta de tiempo → claim
    vinculado a `invoiceId` (12.2) → POST → reconciliación (sin cambios).
    - **Condición 1:** Zod estricto sobre `id`, `items[].code/description/quantity/price/discount{percentage,value}/taxes[].id/percentage/value/base_value/total`,
      `payments[].id/value`, `total`; resto `passthrough`; nada ausente se rellena.
      Además `id` devuelto ≠ `invoiceId` → rechazo. → 409 `credit_note_source_unverified`.
    - **Condición 2:** por ítem, en céntimos: `base_value` = round2(cant × precio − desc.),
      `value` = round2(base × % / 100), `total` = base + Σ impuestos. Un `price` bruto
      (semántica `taxed_price`) rompe la base → 409.
    - **Condición 3:** Σ(`items[].total`) = Σ(`payments`) = `total` al céntimo → si no,
      409 `credit_note_source_mismatch`.
    - **Espejo:** mismas líneas con el `price` **neto** + ids de impuesto, mismos pagos;
      `reason: 2`, `stamp.send: true`, `mail.send: true`, `documentTypeId` del servidor,
      motivo del personal en `observations`. Validado contra
      `siigoMirroredCreditNoteSchema` (mismo objeto que `siigoCreditNoteSchema` **sin**
      su refine Σ(precio × cant) = Σ(pagos), que no puede ver el IVA de una línea neta) y
      enviado con `submitMirroredCreditNote`; el contrato de payloads de cliente (NC
      parcial) no cambia. Lo que no cabe en el contrato de NC (precio con > 6 decimales,
      descripción > 200) → 409, nunca se redondea ni se trunca.
    - **Lectura fallida (sin claim):** corte por el deadline → 503
      `credit_note_not_started_time_budget`; timeout propio de 30 s → 503
      `credit_note_source_unavailable`; HTTP/red → 502 `credit_note_source_unavailable`
      (nunca se reenvía el 401/404 de Siigo; un 4xx dice «verifique en Siigo Nube», no
      «reintente»); cuerpo no JSON → 502 reintentable.
    - **Compuerta §1B:** (1) documentado: forma §3.1 «Respuesta 201», regla de cuadre §3.1,
      contrato de NC §4.1; implementa el mecanismo documentado (NC con `invoice` GUID que
      espeja la factura), no una defensa inventada. (2) Campo nativo: `GET /v1/invoices/{id}`
      es la fuente; no hay endpoint de «anular» que lo evite. (3) La forma real **no está
      medida** (12.1 → 401); por eso todo falla cerrado. Descuento ≠ 0 y línea de obsequio
      (`price` 0) → 409: la app nunca emite descuentos (`provetToSiigo.ts`, `discount: 0`)
      y la respuesta documentada no trae `tax_base`/`taxpayer`. (4) Radio: solo la
      **anulación total**, siempre antes del claim, sin nada enviado; la salida es la NC
      manual en Siigo Nube. La emisión de facturas no se toca.
    - `/code-review high`: 9 hallazgos, 6 aplicados (#2 el refine relajado era una
      escotilla global en el contrato compartido → esquema y `submit` propios del espejo;
      #3 un 4xx de la lectura ya no invita a reintentar; #4 cuerpo no JSON → 502
      reintentable, no «factura no verificable»; #5 `credit_note_document_type_id` validado
      como en `catalogMappingSchema`; #7 descripción sin sanear/truncar en el mapper; #8
      precondición del tipo de comprobante solo en la ruta). #1 (el cliente sigue mandando
      `payload` → 400) = **12.5**, por diseño; #6 (Siigo recalcula el IVA con el % actual
      del id) descartado: los pagos se copian y Siigo valida Σ pagos = Σ ítems
      (`invalid_total_payments`), así que un % cambiado se rechaza (4xx → claim liberado),
      no acredita otro IVA en silencio; #9 (BD y token en paralelo) descartado: el orden
      en serie evita tocar Siigo sin configuración y el coste es una consulta de BD.
    - **⚠️ 12.4 y 12.5 se despliegan juntas.** Hasta 12.5, el botón Anular de `page.tsx`
      recibe 400 (manda `payload`).
    - Gates: 79 archivos / 1.476 tests, `tsc` 0, build exit 0. Mutación: quitar
      `.strict()`, el chequeo de base, el de Σ o forzar `stamp.send: false` rompe tests.

- [x] **12.5 — Cliente: petición mínima y estado real (D2 cliente, D5)**
  - Modelo: **Sonnet** — UI; el contrato de seguridad lo fija 12.4.
  - Archivos: `src/app/page.tsx` (`handleAnnulConfirm`) + el mapper que construya la
    fila de historial, con su test.
  - Cambio: envía `{ consultationId, invoiceId, reason }`; desaparecen
    `buildInvoicePayloadFromQuickEdit`/`toCreditNotePayload`/`formSnapshot` del camino
    de anulación. La fila de la NC toma `status`/`cufe` de la respuesta
    (`siigoCreditNoteResponseSchema`) y la factura original pasa a `Annulled` **solo
    si** la NC no volvió `Rejected`. **Nota:** T4 llevará el historial al servidor;
    esto es el mínimo hasta entonces.
  - Aceptación: respuesta `Draft` → la fila dice `Draft`, no `Accepted`; test del
    mapper; gates en verde. `toCreditNotePayload` sin llamadores → borrarlo aquí o
    anotarlo en §H.
  - Commit: `fix(credit-notes): send only the annulment intent and keep Siigo's real status`

- [x] **12.6 — Cierre de T12**
  - Modelo: **Sonnet** — documentación.
  - Cambio: comprobar D1–D5 contra el código, §R, `PROJECT_STATE.md` (C-10:
    endurecimiento) y abrir en §H lo que quede (p. ej. `mail.send` ligado a
    `stamp.send` → T10).
  - Commit: `docs: close task 12 (safe full credit note)`
  - **Resultado (2026-10-03, solo docs):** T12 cerrada **con excepción** (ver §5.4).

### 5.4 Cierre de T12 (2026-10-03, tras 12.5)

D1–D5 comprobados contra el código (no contra este informe):

| # | Estado | Dónde está en el código |
|---|---|---|
| D1 claim no vinculado a la factura | ✅ cerrado (12.2) | `acquireAnnulmentClaim(consultationId, siigoInvoiceId)` con `AND invoice_id = $2` + chequeo tras el lock → `AnnulmentInvoiceMismatchError` → 409 `annulment_invoice_mismatch` antes de tocar Siigo (`invoiceClaims.ts`, `credit-notes/route.ts`) |
| D2 ítems/pagos armados en el navegador | ✅ cerrado (12.4 + 12.5) | petición `{ consultationId, invoiceId, reason }` con `.strict()`; la NC sale de `GET /v1/invoices/{id}` vía `creditNoteFromSiigoInvoice`; el cliente ya no construye ítems |
| D3 `stamp`/`documentTypeId` los decide el cliente | ✅ cerrado (12.4) | `stamp: { send: true }`, `reason: 2` y `documentTypeId` de `catalog_mapping` fijados en el servidor (`creditNoteFromSiigo.ts`, `credit-notes/route.ts`) |
| D4 anulación por cualquier sesión | ⚠️ **riesgo aceptado** (12.3 revertida) | decisión de Jean: la anulación es para todo el personal; `requireSession` sin regla de rol |
| D5 estado fijo `Accepted` | ✅ cerrado (12.5) | `buildAnnulmentHistory`: la fila toma `status`/`cufe` de la respuesta; el original pasa a `Annulled` solo si la NC no es `Rejected` |

**Excepciones (T12 no está «cerrada limpia»):**
- **Forma de `GET /v1/invoices/{id}` sin medir.** 12.1 devolvió 401 (credenciales del
  sandbox caídas); el espejo usa la forma documentada y falla cerrado. **Requisito de
  producción con DIAN real:** correr `scripts/medir-t12.ts` y registrar el resultado
  en `EVIDENCIA_APIS.md`. Sin eso, la NC se emite a mano en Siigo Nube.
- **D4 abierto por decisión.** Sin identidad individual no hay rastro de quién anula.
- Obsequios y descuentos ≠ 0 no se anulan desde la app (409) — §H.

Verificado: 79 archivos / 1.480 tests, 0 fallos.

---

## 6. Tarea 4 — Historial escrito en el servidor (desglose)

Se ejecuta **antes que T3** (§2). **Alcance:** las tres rutas que crean un documento
DIAN (factura, NC total, NC parcial) escriben su fila de `invoices` en la misma
transacción que cierra su claim; el navegador deja de escribir; `PUT
/api/invoice-history` pasa a admin y no puede tocar `cufe`/`status`; un camino
admin idempotente reconstruye la fila cuando el documento existe y la fila no.
**Fuera:** reconciliar claims `pending`/`unknown` (T6), cola autoritativa (T5),
paginación del historial (T13), las 2 filas sin claim (limpieza del corte).

### 6.1 Diagnóstico (medido en el código, 2026-10-03, `ac5926f`)

**Quién escribe `invoices` hoy.** Solo `PUT /api/invoice-history`
(`invoice-history/route.ts:65-120`, `INSERT … ON CONFLICT (invoice_id) DO UPDATE`
de **todas** las columnas, `requireSession`, sin regla en `ADMIN_ONLY_RULES` de
`proxy.ts:72`). Su único llamador es `updateHistory` (`page.tsx:165-178`): estado
React + `localStorage` y luego `apiRequest(PUT)` **sin `await`**, con
`.catch(() => {})`. El servidor nunca escribe la fila.

| # | Defecto | Evidencia | Consecuencia |
|---|---|---|---|
| D1 | **Fila escrita por el navegador, fire-and-forget, después de Siigo** | `page.tsx:398` (factura), `:296` (NC total), `:349` (NC parcial) → `updateHistory` → PUT sin esperar | Pestaña cerrada / red caída / sesión vencida entre la respuesta y el PUT → documento timbrado **sin fila**: sin PDF/XML ni Anular (botones salen de `history`, `InvoiceHistory.tsx:157-161`), sin NC parcial (`buildPartialPayloadFromQueueItem` lanza `OriginalInvoiceNotInHistoryError`, `creditNoteQueueView.ts:112-113`), y la consulta **reaparece en la cola** (`pendingRows` filtra por `history`, `page.tsx:226-233`; el claim sí bloquea la reemisión con 409) |
| D2 | **`PUT` de cualquier sesión reescribe cualquier fila** | `invoice-history/route.ts:66` (`requireSession`), `:89-98` (`DO UPDATE SET cufe, status, consultation_id, …`) | Cualquier sesión cambia `cufe`/`status`/`consultation_id` o inventa filas. `status` decide si se ofrece Anular y el detector H-14 (`annulment-detector/route.ts:48`) lee `status` |
| D3 | **Fallo de BD tras Siigo OK = error al usuario por una factura que existe** | `invoices/route.ts:444,466,473`: `markClaimEmitted` sin `try`; si lanza, el `catch` (`:510-517`) lo trata como ambiguo → `markClaimUnknown` + **500 `default`** | La recepcionista ve «error» con la factura timbrada. Claim `unknown` = **liberable por admin** (`releaseClaimAsAdmin`, `invoiceClaims.ts:396-406`, solo protege `emitted`) → una liberación de buena fe abre la **doble factura**. NC total: el camino feliz ya lo envuelve (`credit-notes/route.ts:263-270`), el de reconciliación no (`:252`). NC parcial: envuelto (`partial-credit-notes/route.ts:179-185`) |
| D4 | **Una fila inválida tumba todo el historial** | `GET`: `z.array(invoiceHistoryEntrySchema).safeParse` → 503 + `[]` si **una** fila falla (`invoice-history/route.ts:57-58`); el `PUT` no relee con schema | Una fila escrita por el servidor que no cumpla el schema (p. ej. `patientName: ""`, `formSnapshot` incompleto) deja a todo el personal sin historial. **Restricción de diseño**, no defecto actual: el cliente hoy valida antes del PUT (`page.tsx:174`) |
| D5 | **Comentario obsoleto en el guard fiscal** | `invoiceClaims.ts:8-9`: «written … via POST /api/invoice-history» | Es PUT, y tras T4 lo escribe el servidor |

**Qué escribe hoy el cliente y de dónde saldría cada campo en el servidor:**

| Campo (`InvoiceHistoryEntry`) | Factura (`toInvoiceHistoryEntry`, `page.tsx:397`) | NC total (`buildAnnulmentHistory`, `:290`) | NC parcial (literal, `:338-348`) | Fuente en el servidor |
|---|---|---|---|---|
| `invoiceId` | `response.id` | `response.id` | `data.id` | **Respuesta de Siigo** (ya en la ruta) |
| `invoiceNumber` | `number ?? name` | — (no se escribe) | — | Respuesta de Siigo (factura); NC: igual que hoy, vacío |
| `cufe` / `status` | `response.cufe`/`status` (`siigoInvoiceResponseSchema`) | `response.cufe ?? ""` / `mapSiigoInvoiceStatus` | ídem | **Respuesta de Siigo** + `mapSiigoInvoiceStatus`. Nunca del cliente |
| `consultationId` | `selectedId` | `annulTarget.consultationId` | `cnTarget.consultationId` | Factura: `consultationId` validado + claim. NC total: `consultationId` del claim vinculado (12.2). NC parcial: `analysis.consultationId` (re-derivado de Provet, `partial-credit-notes/route.ts:167`) |
| `observations` | `response.observations` | `Nota crédito que anula {id}` | `Nota crédito parcial (NC Provet #…) sobre {id}` | Mismos textos, armados en el servidor |
| `emittedAt` | `new Date()` del navegador | ídem | ídem | `new Date()` del servidor |
| `paymentMethod` | `values.paymentMethod` (etiqueta de Provet elegida a mano) | `target.paymentMethod` (de la fila original) | `original.paymentMethod` | Factura: **del cliente, validado** contra `payload.payments[0].id` (§6.2-B). NC: **copiado de la fila original en BD** |
| `patientName` | `selectedDetail.patientName` | `target.patientName` | `original.patientName` | Factura: **del cliente** (solo visualización, §6.2-B). NC: copiado de la fila original |
| `formSnapshot` | `values` (form del Quick-Edit) | `target.formSnapshot` | `original.formSnapshot` | Factura: **del cliente**, con `paidAmount` e `identificationNumber` **forzados desde el payload validado** (§6.2-B). NC: copiado de la fila original |
| original → `Annulled` | — | solo si la NC no es `Rejected` | — | Misma regla, en la transacción de la anulación |

**Lectores de `invoices` (verificado):**
- `GET /api/invoice-history` → `page.tsx` (historial, filtro de cola, NC parcial, Anular, descargas).
- `GET /api/annulment-detector` (`route.ts:48`): `consultation_id, invoice_id, status`. Gana con T4: el `Annulled` se escribe junto al claim.
- **Corrección a la premisa:** `GET /api/credit-note-queue` **no** lee `invoices`: lee `invoice_claims` (`route.ts:40`) y `credit_note_claims`. Quien depende de `invoices` es el **cliente** al armar la NC parcial (`creditNoteQueueView.ts:112-114`: `paymentMethod` de la fila original → `resolvePaymentTypeId`). Por eso `paymentMethod` **no es solo visualización**: decide el medio de pago de la NC parcial.

**Hechos que el diseño usa:**
- El pooler es transaccional (`db.ts`, :6543); `BEGIN … COMMIT` en un `client` ya se usa (`acquireAnnulmentClaim`, `acquireCreditNoteClaim`). `markClaimEmitted`/`markClaimAnnulled`/`markCreditNoteResolved` usan `getPool().query` y hay que darles un `client` opcional.
- `ON CONFLICT (invoice_id)` del PUT actual implica una restricción única en `invoice_id`; no está en el repo (DDL «del Project»). **Se verifica, no se supone:** `docs/SQL_T4_verificacion.sql` (consulta 1).
- `markClaimAnnulled` reescribe `invoice_claims.invoice_id` con el **id de la NC** (`invoiceClaims.ts:346-354`): tras anular, el id de la factura original solo queda en `invoices` y en `response.invoice.id` de la NC (`siigoCreditNoteRawResponseSchema.invoice`, `creditNote.ts:181`).
- `siigoCreditNoteResponseSchema` **sobrescribe** `observations` con `stamp.observations` (`creditNote.ts:191-196`): la marca `NC Provet #…` de la NC parcial no sobrevive al parseo; quien la necesite lee el cuerpo crudo.

### 6.2 Diseño

**A. Siigo OK + fallo de BD — nunca se reporta fallo de un documento que existe.**

1. Tras la respuesta de Siigo, **una** transacción: transición del claim + `INSERT` de la
   fila (+ `UPDATE` del original en la NC total). Si confirma → `200` con la respuesta de
   Siigo + `history: { persisted: true, entry }`.
2. Si la transacción falla (ROLLBACK): **fallback** = solo la transición del claim, fuera
   de transacción (`markClaimEmitted` / `markClaimAnnulled` / `markCreditNoteResolved`).
   Así el claim queda en el estado que **protege** (`emitted` no es liberable por admin;
   `annulled` y `resolved` reflejan la verdad) y el documento aparece en la lista de
   huérfanos (C). Si también falla (BD caída), el claim se queda donde estaba
   (`pending`/`annulling`): bloquea, igual que hoy; se loguea.
3. En los tres casos la respuesta es **2xx con el documento** y
   `history: { persisted: false }`. **Nunca** `markClaimUnknown` por un fallo de BD
   posterior a un Siigo OK (hoy pasa: D3). Mensaje en pantalla: «Factura {número}
   emitida (CUFE …). No se pudo registrar en el historial: NO la vuelva a emitir; un
   administrador debe usar *Reparar historial* en Ajustes».
4. **Qué ve el personal mientras tanto:** en la pestaña que emitió, la fila local
   (optimista) hasta el siguiente refresco de 20 s; luego desaparece del historial y la
   consulta vuelve a la cola de todas las pestañas (F6, se arregla en T5). Si alguien
   intenta emitirla: **409 del claim** («ya fue facturada (factura X)…», o «en curso» si
   quedó `pending`). Nunca se llega a Siigo.

**B. Qué viene del cliente y cómo se valida.** Regla: lo que existe en el payload ya
validado por el servidor **se deriva de él**; lo que solo existe en el navegador es
**declarativo** (visualización) y pasa por Zod; nada del cliente decide un claim.

| Dato | Origen | Validación | Si no cuadra |
|---|---|---|---|
| `cufe`, `status`, `invoiceId`, `invoiceNumber` | Siigo | — | — |
| `consultationId` | Petición, ya ligado al claim | existente | — |
| `formSnapshot` | Cliente, campo nuevo **opcional** `history.formSnapshot` | `quickEditFormSchema` **antes del claim** | Malformado → 400 sin claim (cliente actual no puede producirlo: ya valida en el drawer). Ausente (cliente viejo) → `null` |
| `formSnapshot.paidAmount` | **Derivado:** Σ `payload.payments[].value` | — | Se sobrescribe siempre (es el «Total» del historial, `buildInvoiceHistory`) |
| `formSnapshot.identificationNumber` | **Derivado:** `payload.customer.identification` | — | Se sobrescribe siempre |
| `formSnapshot.name/email/phone/identificationType` | Cliente | Zod | Declarativos: no alimentan nada fiscal. Riesgo aceptado (§6.4) |
| `patientName` | Cliente, `history.patientName` opcional | `z.string().trim().min(1).max(200)` | Vacío o ausente → `null` (nunca `""`: D4) |
| `paymentMethod` | Cliente (`formSnapshot.paymentMethod`) | `catalog_mapping.payments`: `resolvePaymentTypeId(etiqueta) === payload.payments[0].id` | Si no cuadra o no está mapeada → la **primera** etiqueta cuyo id = `payments[0].id`; si ninguna → `""` + log. **No bloquea** la emisión. Lectura de `catalog_mapping` antes del claim; fallo de BD → 503 sin claim (sin BD tampoco hay claim) |

Antes de insertar, el servidor valida la fila completa con `invoiceHistoryEntrySchema`;
si un campo **opcional de visualización** la invalida, se descarta ese campo (`null`) y se
loguea; nunca se omite la fila (D4).

**Compuerta §1B** (solo el 400 del snapshot está en la ruta de emisión; lo demás no
bloquea): (1) no es comportamiento de proveedor: es el contrato propio
`quickEditFormSchema`; (2) sin campo nativo; (3) el cliente actual siempre lo cumple, el
viejo no lo envía (opcional); (4) radio: 400 **antes del claim**, nada enviado; solo
dispara con un cliente modificado.

**C. Reparación (admin, idempotente).** Solo para «documento confirmado, falta fila»:
- **Huérfanos** = claim `emitted` sin fila con su `invoice_id` · claim `annulled` sin fila
  de la NC (`invoice_id` = id de la NC) · `credit_note_claims` `resolved` sin fila con su
  `siigo_credit_note_id`. Son exactamente las consultas 3a–3c de
  `docs/SQL_T4_verificacion.sql`; detectan también huecos **históricos** del
  fire-and-forget.
- `POST /api/invoice-history/repair { documentId }`: el servidor deduce el tipo desde
  **sus** tablas (nunca del cliente), lee el documento en Siigo
  (`fetchInvoiceDetail` / `fetchCreditNoteDetail`), comprueba que es el del claim
  (id; en NC total, `invoice.id` de la respuesta = factura original; en parcial,
  `invoice.id` = `siigo_invoice_id` del claim) y escribe con las mismas funciones de A.
  `paymentMethod` de una factura reparada: id de pago de `fetchInvoiceSource`
  (`payments[0].id`, forma DOCUMENTADA §3.1, Zod mínimo) → etiqueta por
  `catalog_mapping`; `formSnapshot`/`patientName` = `null` (no se pueden reconstruir;
  el historial cae a la fila viva de la cola). Fila de NC: campos copiados del original.
- `pending`/`unknown` **no** se reparan aquí: no hay documento confirmado. Es T6
  (reconciliación por marca); hasta entonces, el panel de Emisiones Bloqueadas.

**D. Transacción — qué va dentro y qué no.**

| Ruta | Dentro de la transacción (un `client`, `BEGIN … COMMIT`) | Fuera |
|---|---|---|
| Factura | `markClaimEmitted(…, client)` + `INSERT invoices … ON CONFLICT (invoice_id) DO NOTHING` | Auth, lecturas Provet, `catalog_mapping`, claim (`acquireInvoiceClaim`), **POST a Siigo**, reconciliación |
| NC total | `SELECT` fila original `FOR UPDATE` + `markClaimAnnulled(…, client)` + `INSERT` fila NC (`DO NOTHING`) + `UPDATE invoices SET status='Annulled', observations=… WHERE invoice_id=$orig AND status <> 'Annulled'` **solo si** la NC no es `Rejected` | Lectura de la factura, claim, POST, reconciliación |
| NC parcial | `SELECT` fila original + `markCreditNoteResolved(…, client)` + `INSERT` fila NC (`DO NOTHING`) | Lecturas Provet, claim, POST |

**La llamada a Siigo nunca va dentro:** una transacción abierta durante un POST de
hasta 120 s retiene una de las 5 conexiones del pool (`max: 5`) y un lock de fila. Si la
transición del claim no afecta filas (p. ej. un admin ya cambió el claim), **la fila se
inserta igual**: describe un documento que existe; se loguea la discrepancia.

**E. Compatibilidad.**
- **Filas existentes:** no se migran ni se reescriben. `DO NOTHING` no las toca.
- **Las 2 filas sin claim:** fuera de T4 (limpieza del corte, SQL preparado según
  `PROJECT_STATE.md` «Decidido NO hacer»). La consulta 4 del SQL las lista; la reparación
  no las ve (parte de claims, no de filas).
- **Cliente viejo en caché** (no envía `history`, sigue haciendo PUT): hasta 4.6 su PUT
  sigue aceptado y hace `DO UPDATE` con sus valores sobre la fila del servidor (mismos
  `cufe`/`status`; `paidAmount` puede diferir) — inocuo y temporal. Desde 4.6 el proxy le
  responde 403 y su `.catch` lo ignora: la fila ya la escribió el servidor. Nada se rompe.
- **Estado optimista del cliente:** usa `history.entry` de la respuesta (lo que el
  servidor guardó) en vez de construir la fila; con `persisted: false` mantiene una fila
  local con el aviso de A.3. `updateHistory` queda local (estado + `localStorage`), sin
  red. El refresco de 20 s sigue siendo la verdad.

**F. `PUT /api/invoice-history`.** Admin (proxy + `requireAdmin`). Cuerpo
`{ invoiceId, patch: { patientName?, observations? } }` con `.strict()`: **solo
`UPDATE`**, nunca `INSERT` (fila inexistente → 404); `cufe`, `status`,
`consultation_id`, `invoice_number`, `emitted_at`, `payment_method` (decide la NC
parcial) y `form_snapshot` **no** son editables. El `GET` sigue siendo de sesión.

**G. Idempotencia.**
- Dos reintentos del mismo POST / dos pestañas: el **claim** elige un ganador antes de
  Siigo (sin cambios); el perdedor recibe 409 y no escribe nada.
- `INSERT … ON CONFLICT (invoice_id) DO NOTHING`: una segunda escritura del mismo
  documento (reconciliación, reparación repetida, carrera reparación↔ruta) no duplica ni
  pisa `cufe`/`status`.
- `UPDATE` del original con `AND status <> 'Annulled'`; transiciones de claim con su
  guard actual (`markClaimAnnulled`: `status = 'annulling'`; `markCreditNoteResolved`:
  `status = 'pending'`).
- Reparación: si la fila ya existe → 200 `already_present`, sin llamar a Siigo.

### 6.3 Microtareas

Orden = numeración. Cada commit deja los 3 gates en verde y la app funcionando: el
servidor empieza a escribir (4.3–4.4) **antes** de que el cliente deje de hacerlo (4.5), y
el PUT se cierra (4.6) cuando ya no lo usa nadie. **Antes de 4.2, Jean corre
`docs/SQL_T4_verificacion.sql`** (solo lectura); si la consulta 1 sale vacía, se para.
**No hay DDL en T4.**

- [x] **4.1 — Constructores puros de filas (servidor y cliente comparten)**
  - Modelo: **Sonnet** — mappers puros con tests; no toca claims ni BD.
  - Archivos: `src/mappers/invoiceHistory.ts`, `src/app/page.tsx` + `invoiceHistory.test.ts`.
  - Cambio: (a) `historySnapshotSchema` = `{ formSnapshot?: quickEditFormSchema, patientName?: string(1..200) }`
    (campo `history` de la petición de emisión); (b) `buildEmissionEntry(response, consultationId, emittedAt, payload, snapshot, paymentMethod)`
    que fuerza `paidAmount` = Σ pagos e `identificationNumber` = `customer.identification` y pone `null` en lo vacío;
    (c) `buildAnnulmentHistory` pasa a recibir `{ consultationId, invoiceId }` + `original` (fila de BD) en vez de
    `InvoiceHistoryRow` del cliente; (d) `buildPartialCreditNoteEntry` extraído del literal de `page.tsx:338-348`
    (mismo texto); (e) `sanitizeEntryForStore(entry)`: valida con `invoiceHistoryEntrySchema` y descarta campos
    opcionales inválidos (D4). `page.tsx` usa (c) y (d): comportamiento idéntico.
  - Aceptación: tests de cada constructor (pagos múltiples → Σ; `patientName: ""` → ausente; snapshot inválido →
    descartado, fila válida; NC `Rejected` → original intacto); historial del cliente sin cambios visibles; gates.
  - Commit: `refactor(history): pure history-row builders shared by server and client`
  - Depende de: —.
  - **Resultado:** `historySnapshotSchema`, `buildEmissionEntry` (Σ pagos en centavos; `identificationNumber` del payload; `patientName` vacío → ausente), `buildAnnulmentHistory({consultationId, invoiceId}, original, …)` (campos de visualización copiados de la fila original, no de la fila de tabla), `buildPartialCreditNoteEntry` (mismo texto que `page.tsx`) y `sanitizeEntryForStore` (descarta `invoiceNumber`/`observations`/`patientName`/`formSnapshot` inválidos; `null` solo si falla un campo obligatorio). `page.tsx` usa (c) y (d). `buildEmissionEntry` y `sanitizeEntryForStore` aún sin llamadores (4.2/4.3). Cambio menor: NC total sin fila original en el historial local → `paymentMethod: ""` (antes copiaba «Pendiente» de la fila de tabla). Gates: tsc y 1488 tests en verde.

- [x] **4.2 — Escritura transaccional (claim + fila) con fallback**
  - Modelo: **Opus** — estados de `invoice_claims`/`credit_note_claims` en transacción. Salvaguarda: `/code-review high`.
  - Archivos: `src/services/invoiceClaims.ts`, `src/services/creditNoteClaims.ts`, `src/services/invoiceHistoryStore.ts` (nuevo) + tests.
  - Cambio: `markClaimEmitted`/`markClaimAnnulled`/`markCreditNoteResolved` aceptan un `client` opcional (sin él,
    igual que hoy). `invoiceHistoryStore.ts`: `insertHistoryRow(client, entry)` (`DO NOTHING`, pasa por
    `sanitizeEntryForStore`), `recordInvoiceEmission`, `recordAnnulment` (lee original `FOR UPDATE`, regla
    `Rejected`), `recordPartialCreditNote`; cada una = transacción → si falla, ROLLBACK + fallback de solo claim
    (§6.2-A.2) → devuelve `{ persisted, entry }`; **nunca lanza** tras un Siigo OK (solo loguea). D5: corregir el
    comentario de `invoiceClaims.ts:8-9`. Sin llamadores aún.
  - Aceptación: orden `BEGIN → UPDATE claim → INSERT → COMMIT` verificado con `client` simulado; fallo del INSERT →
    ROLLBACK + `markClaimEmitted` sin `client` + `persisted: false`; fallo de ambos → `persisted: false`, sin
    excepción; claim sin filas afectadas → fila insertada igual; mutación: quitar el ROLLBACK o el fallback rompe
    tests; gates.
  - Commit: `feat(history): write the history row and the claim transition in one transaction`
  - Depende de: 4.1 y de la verificación SQL de Jean.
  - **Resultado:** `invoiceHistoryStore.ts` con `insertHistoryRow` (`ON CONFLICT (invoice_id) DO NOTHING`; en conflicto devuelve la fila de BD saneada), `recordInvoiceEmission`, `recordAnnulment` y `recordPartialCreditNote` sobre un esqueleto común `writeInTransaction` (BEGIN → cuerpo → COMMIT; fallo → ROLLBACK, cliente destruido si el ROLLBACK falla, y fallback de solo claim en el pool). Nunca lanzan; devuelven `{ persisted, entry }` (+ `annulledOriginal` en la anulación). `markClaimEmitted`/`markClaimAnnulled`/`markCreditNoteResolved` aceptan `client?: Queryable` (nuevo tipo en `db.ts`) y devuelven si actualizaron una fila (sin filas → la fila del historial se escribe igual y se loguea, §6.2-D). `INVOICE_COLUMNS`/`InvoiceRow`/`rowToEntry` se mueven de `invoice-history/route.ts` al store (la ruta los importa). D5: comentario de `invoiceClaims.ts:8-9` corregido. **Desvío de §6.2-D:** en la NC total el claim se actualiza **antes** del `SELECT … FOR UPDATE` del original (mismo orden de locks claim → `invoices` en los tres escritores; evita ciclos). Sin llamadores aún. Mutación: quitar el ROLLBACK o el fallback rompe 5 tests cada uno. `/code-review high`: 9 hallazgos, 5 aplicados (#2 `annulledOriginal` saneado, #3 log si la fila existente es inválida, #4 docstring, #5 log genérico de la transacción, #9 tests), #1/#6/#7/#8 → §H. **La verificación SQL de Jean (`docs/SQL_T4_verificacion.sql`, consulta 1) no consta en este informe:** 4.2 no tiene llamadores, pero **4.3 no se despliega sin ella**. Gates: 80 archivos / 1.513 tests, `tsc` 0, build exit 0.

- [x] **4.3 — La emisión de factura escribe su fila (D1, D3)**
  - Modelo: **Opus** — claims, idempotencia y respuesta tras Siigo. Salvaguarda: `/code-review high`.
  - Archivos: `src/app/api/invoices/route.ts` + `route.test.ts`.
  - Cambio: petición con `history?: historySnapshotSchema` (antes del claim; malformado → 400). Lectura de
    `catalog_mapping.payments` antes del claim para resolver `paymentMethod` (§6.2-B; fallo → 503 sin claim). Los
    tres `markClaimEmitted` (`:444`, `:466`, `:473`) → `recordInvoiceEmission`. Respuesta = respuesta de Siigo +
    `history`. Un fallo de BD tras Siigo OK ya no cae en el `catch` (no más `markClaimUnknown` + 500).
  - Aceptación: Siigo OK → fila con `cufe`/`status` de Siigo y `paidAmount` = Σ pagos aunque el cliente mande otro;
    INSERT falla → 200 + `persisted: false` + claim `emitted`; BD caída del todo → 200 + `persisted: false` + claim
    `pending` (nunca `unknown`); petición sin `history` (cliente viejo) → fila con snapshot `null`; `history`
    malformado → 400 y 0 claims/0 Siigo; tests de reconciliación existentes verdes; gates.
  - Commit: `feat(invoices): persist the history row server-side with the emission claim`
  - Depende de: 4.2.
  - **Resultado:** petición con `history?` (`historySnapshotSchema`; `formSnapshot` malformado → 400 `invalid_payload` antes de Provet, claim y Siigo). `catalog_mapping.payments` se lee antes del claim (fallo de consulta → 503 `database_unavailable`, sin claim ni Siigo; sin fila o valor inválido → `[]`, no bloquea). Los tres `markClaimEmitted` (camino feliz, reconciliado tras el primer POST, reconciliado tras el reintento) → `recordInvoiceEmission`; respuesta = Siigo + `history: { persisted, entry }`. Un fallo de BD tras Siigo OK ya no llega al `catch` (nunca `markClaimUnknown` + 500). **Desvíos:** (1) `historyPaymentMethod` (§6.2-B) vive en `src/mappers/catalogMapping.ts` (+ tests), fuera de los archivos listados, para que la reparación (4.7) lo reutilice con `declared` ausente; el *fallback* solo devuelve una etiqueta que `resolvePaymentTypeId` resuelva al mismo id (con etiquetas duplicadas, la «primera con ese id» podía resolver a otro pago); (2) con `persisted: false` la respuesta también trae `entry` (superset de §6.2-A.3: el cliente de 4.5 la usa como fila local); (3) `patientName` vacío, > 200 o no-string se descarta (`.catch(undefined)`) en vez de dar 400 (compuerta §1B: solo el snapshot bloquea); (4) `formSnapshot.netConfirmed` se sobrescribe con el `netConfirmed` de la petición (como `paidAmount`/`identificationNumber`). Mock de BD de `route.test.ts` ampliado: tabla `invoices`, `catalog_mapping`, transacción con ROLLBACK real. Mutación: escribir solo el claim sin fila rompe 8 tests. `/code-review high`: 9 hallazgos, 6 aplicados (#1 etiqueta duplicada, #2 `patientName`, #5 `netConfirmed`, #7 `catalogMappingSchema.shape.payments`, #8 un solo cierre, #9 sin campo `cause`), #3/#4/#6 → §H. **Sigue sin constar la verificación SQL de Jean (consulta 1): 4.3 no se despliega sin ella.** Gates: 80 archivos / 1.530 tests, `tsc` 0, build exit 0.

- [x] **4.4 — Las dos NC escriben su fila**
  - Modelo: **Opus** — claims de anulación y de NC parcial. Salvaguarda: `/code-review high`.
  - Archivos: `src/app/api/credit-notes/route.ts`, `src/app/api/partial-credit-notes/route.ts` + tests.
  - Cambio: total: `markClaimAnnulled` de `:252` y `:264` → `recordAnnulment` (el de `:252` hoy no está envuelto:
    D3). Parcial: `markCreditNoteResolved` de `:180` → `recordPartialCreditNote` con `analysis.consultationId` y
    `payload.invoice`. Respuestas + `history`.
  - Aceptación: NC `Accepted` → fila NC + original `Annulled` en la misma transacción; NC `Rejected` → fila NC,
    original intacto (el claim sigue la regla actual, ver §6.4); original sin fila → fila NC con campos vacíos, sin
    error; fallo de BD → 200 + `persisted: false`; parcial: fila con `paymentMethod` del original en BD; gates.
  - Commit: `feat(credit-notes): persist credit-note history rows server-side`
  - Depende de: 4.2 (independiente de 4.3).
  - **Resultado:** NC total: los dos `markClaimAnnulled` (camino feliz y reconciliado) → `recordAnnulment` vía un único cierre `annulled(response)`; respuesta = Siigo + `history: { persisted, entry, annulledOriginal }`. El reconciliado ya no lanza ante un fallo de BD (cierra D3 en la NC total: antes caía al `catch` con el claim `annulling` y 500). NC parcial: `markCreditNoteResolved` → `recordPartialCreditNote({ provetCreditNoteId, consultationId: analysis.consultationId, siigoInvoiceId: payload.invoice, response })`; respuesta = Siigo + `provetCreditNoteId` + `history`. Regla del claim sin cambios (`Rejected` sigue anulando el claim → 4.9/4.10). Tests: tabla `invoices` en memoria con ROLLBACK real en ambos `route.test.ts` (la parcial no tenía mock de BD: el store intentaba conectar de verdad); `Accepted` → fila NC + original `Annulled` en una transacción (orden `BEGIN → claim → original FOR UPDATE → INSERT → UPDATE → COMMIT`); `Rejected` → fila NC, original intacto; sin fila original → campos vacíos; INSERT falla → ROLLBACK + claim por el *fallback* + 200 `persisted: false`; fila ya presente → `DO NOTHING`; parcial con `paymentMethod` de la fila original en BD y `consultationId` de Provet (no de la fila). Mutación: volver a solo-claim rompe 15 tests. `/code-review high`: 10 hallazgos, 2 aplicados (#9 comentario huérfano en el test, #10 test que no distinguía la fuente de `consultationId`), #6/#7 descartados por spec (NC sin `invoiceNumber`, §6.1; `observations` del original reescritas, §6.2-D), #1/#2/#3/#4/#5/#8 → §H. Gates: 80 archivos / 1.539 tests, `tsc` 0, build exit 0.

- [x] **4.5 — El cliente deja de escribir el historial**
  - Modelo: **Sonnet** — UI; el contrato lo fijan 4.3/4.4.
  - Archivos: `src/app/page.tsx`, `src/mappers/invoiceHistory.ts` (parser de `history` de la respuesta) + test.
  - Cambio: `handleSubmit` envía `history: { formSnapshot: values, patientName }`; las tres acciones usan
    `history.entry` de la respuesta; `persisted: false` → fila local + aviso de §6.2-A.3 (toast/`ErrorBanner` que no
    se autodescarte). `updateHistory` sin `PUT` (solo estado + `localStorage`).
  - Aceptación: 0 llamadas a `PUT /api/invoice-history` desde `page.tsx` (grep); parser: respuesta sin `history`
    (servidor viejo) → construye la fila como hoy; test del aviso; gates.
  - Commit: `feat(history): stop writing the invoice history from the browser`
  - Depende de: 4.3 y 4.4 (desplegados juntos o antes).
  - **Resultado:** `invoiceHistory.ts`: `parseHistoryResult(response)` (lee `history` de la respuesta: `persisted`, `entry`, `annulledOriginal`; un `entry` inválido se descarta pero `persisted` sobrevive; ausente/malformado → `null` = servidor viejo) y `historyNotPersistedMessage` (texto de §6.2-A.3). `page.tsx`: `handleSubmit` envía `history: { formSnapshot: values, patientName }`; las tres acciones usan `history.entry` (y `annulledOriginal` en la anulación) y, sin `history`, construyen la fila como hoy; `updateHistory` ya no hace `PUT` (solo estado + `localStorage`, y sustituye por `invoiceId` en vez de duplicar si el sondeo ya la trajo). `persisted: false` → `ErrorBanner` `warning` propio (`historyWarning`) que no se autodescarta, con «NO la vuelva a emitir… Reparar historial». Grep: 0 `PUT` a `/api/invoice-history` en `src/` salvo el handler (4.6). Tests: 7 nuevos de `parseHistoryResult`/aviso. Gates: 80 archivos / 1.545 tests, `tsc` 0, build exit 0.

- [x] **4.6 — Borrar `PUT /api/invoice-history` (D2)**
  - **Decisión de Jean (2026-10-03, §6.5 pregunta 2): se borra**, no se restringe. Sustituye al diseño de §6.2-F.
  - Modelo: **Sonnet** — quita superficie de escritura (no añade lógica ni roles); la cubren el test de 405 y el
    grep de llamadores. Salvaguarda: grep de `invoice-history` con método `PUT` en todo `src/` = 0 antes del commit.
  - Archivos: `src/app/api/invoice-history/route.ts` (se elimina el handler `PUT` y lo que solo él usa) +
    `route.test.ts`.
  - Cambio: sin export `PUT`, Next.js responde **405** a cualquier rol. `GET` queda igual (sesión). No se toca
    `proxy.ts`.
  - Aceptación: `PUT` de empleado y de admin → 405 y 0 escrituras en BD; `GET` de empleado → 200; ningún llamador
    de `PUT` en `src/` (grep); gates.
  - Commit: `fix(history): remove the history write endpoint`
  - Depende de: 4.5 (el cliente ya no llama al `PUT`).
  - **Resultado:** `route.ts`: eliminados el handler `PUT` y `putBodySchema`; solo queda `GET`. `route.test.ts`: los 9 tests de `PUT` se sustituyen por uno que comprueba que `PUT` no se exporta (Next.js → 405 a cualquier rol) y 0 acceso a BD. Grep: 0 llamadores `PUT` a `/api/invoice-history` en `src/`. Comentario de `invoiceClaims.ts` actualizado. Gates: 80 archivos / 1.537 tests, `tsc` 0.

- [x] **4.7 — Reparación de huérfanos (servidor)**
  - Modelo: **Opus** — reconciliación con Siigo + claims + autorización. Salvaguarda: `/code-review high`.
  - Archivos: `src/services/invoiceHistoryRepair.ts` (nuevo), `src/app/api/invoice-history/repair/route.ts`
    (nuevo), `src/proxy.ts` + tests.
  - Cambio: `GET` = huérfanos (3a–3c del SQL); `POST { documentId }` según §6.2-C, reusando 4.2. Regla de proxy
    `{ prefix: "/api/invoice-history/repair" }` (todo admin; `/api/invoice-history` no tiene regla de admin, así que solo afecta a `/repair`) +
    `requireAdmin`. Deadline (`createDeadline`) en las lecturas de Siigo. Marca de la NC parcial: leer el cuerpo
    crudo (§6.1, `observations` se pisa en el parseo) o validar solo por `invoice.id`.
  - Aceptación: huérfano → 1 lectura de Siigo + fila; segunda llamada → `already_present`, 0 lecturas; documento
    cuyo `invoice.id` no es el del claim → 409 sin escribir; claim `pending`/`unknown` → 409 «no reparable, T6»;
    empleado → 403; gates.
  - Commit: `feat(history): admin repair for stamped documents missing their history row`
  - Depende de: 4.2 y 4.4.
  - **Resultado:** `invoiceHistoryRepair.ts`: `listHistoryOrphans` (3a–3c en una sola consulta `UNION ALL`) y `repairHistoryOrphan(documentId, { getSiigo, deadline })`. Orden: fila ya presente → `already_present` sin token ni Siigo; tipo deducido de `invoice_claims.invoice_id` / `credit_note_claims.siigo_credit_note_id` (nunca del cliente): `emitted` → factura, `annulled` → NC total, `resolved` → NC parcial; `pending`/`unknown`/`annulling` (o dos claims) → `not_repairable`; ninguno → `not_found`. **1 lectura de Siigo:** factura → `fetchInvoiceSource` (un solo GET da `stamp` y `payments[0].id`; `paymentMethod` por `historyPaymentMethod(undefined, …)`, pago ilegible → `""` + log, §6.4); NC → `fetchCreditNoteDetail`, validada **solo por `invoice.id`** (la marca `NC Provet #…` no sobrevive al parseo, §6.1). Verificación: id devuelto = `documentId`; parcial: `invoice.id` = `siigo_invoice_id` del claim; total: `invoice.id` obligatorio, y se rechaza si la fila del original es de otra consulta **o** si otro claim (de factura o de NC parcial) de otra consulta nombra esa factura. Escritura: transacción que **re-bloquea el claim** (`FOR UPDATE`, orden claim → `invoices`) y comprueba que no cambió (`claim_changed` si sí), constructores de 4.1 + `insertHistoryRow` (`DO NOTHING`; conflicto → `already_present`), y en la NC total el original → `Annulled` con la regla de `Rejected` (mismo `UPDATE` que `recordAnnulment`). Sin transición de claim (ya es final). `emittedAt` = `resolved_at` del claim. Ruta `GET`/`POST` admin (`requireAdmin` + regla de proxy `/api/invoice-history/repair`; el `GET /api/invoice-history` sigue de sesión, test en `proxy.test.ts`); `POST` `.strict()`; deadline de 60 s (token + 1 GET), `maxDuration = 80`. Respuestas: 200 `repaired`/`already_present`; 404 `history_repair_not_found`; 409 `history_repair_not_repairable` (nombra el estado y T6) / `_mismatch` / `_claim_changed`; Siigo timeout → 504, otro error de Siigo → 502; resto → 500 `default`; `GET` con BD caída → 503, nunca lista vacía. **Desvío:** la reparación reutiliza `insertHistoryRow` y los constructores, no `record*` (esas hacen la transición del claim, que aquí ya está hecha y daría logs de «claim sin cambios»). Códigos nuevos **no** añadidos a `errorTranslator` (fuera de los archivos; el panel 4.8 los mostrará con el `message` del servidor). Mutación: quitar el re-bloqueo rompe 3 tests; quitar la verificación de `invoice.id` parcial, la del id de factura, el `already_present` previo o la regla del proxy rompe 1 cada una. `/code-review high`: 9 hallazgos, 4 aplicados (#2 verificar `invoice.id` de la NC total contra los claims de otras consultas, #3 el *catch-all* ya no dice «la BD no respondió», #4 token cortado por el deadline → 504, #8 las dos búsquedas de claim en paralelo), #5 descartado (toda transición a `emitted`/`annulled`/`resolved` pone `resolved_at`), #9 = 4.8, #1/#6/#7 → §H. Gates: 82 archivos / 1.589 tests, `tsc` 0, build exit 0.

- [x] **4.8 — Reparación (UI)**
  - Modelo: **Sonnet** — UI.
  - Archivos: `src/components/HistoryRepairPanel.tsx` (nuevo, ≤ 150 líneas), `src/app/settings/page.tsx` + test del mapper de vista si lo hay.
  - Cambio: panel admin junto a `InvoiceClaimsPanel` (`settings/page.tsx:60`): lista de huérfanos bajo demanda,
    botón «Reparar historial» por fila, resultado por fila. Estilo de `03_UI_UX_DESIGN_SPEC.md`.
  - Aceptación: solo admin; lista vacía dice «sin huérfanos», error dice error (nunca lista vacía falsa); gates.
  - Commit: `feat(settings): history repair panel`
  - Depende de: 4.7.
  - **Resultado:** `HistoryRepairPanel.tsx` (134 líneas) bajo `InvoiceClaimsPanel` en `settings/page.tsx`, solo con `isAdmin` (el servidor ya exige admin: `requireAdmin` + proxy). Bajo demanda (botón «Buscar», sin carga al montar ni sondeo, como `StalePendingPanel`); por fila: documento Siigo, tipo (factura / NC total / NC parcial con id Provet), consulta y antigüedad, botón «Reparar historial» y resultado en la propia fila (`ok` deshabilita el botón; `409`/error lo deja para reintentar). Sin confirmación: la reparación es idempotente (4.7). Lógica en `src/mappers/historyRepairAdmin.ts` (nuevo, fuera de los archivos listados: mismo reparto que `stalePendingAdmin.ts`, testeable sin jsdom): `parseHistoryOrphansResponse` (cuerpo inesperado → `null`, nunca `[]`), `describeOrphan`, `historyOrphansErrorMessage` (503 → «la base de datos no respondió», nunca «sin huérfanos») e `interpretRepairResponse` (usa el `message` del servidor, §4.7). Lista vacía → «Sin huérfanos…»; error → `role="alert"`. Mutación: devolver `[]` ante un cuerpo inválido rompe 1 test. Gates: 83 archivos / 1.595 tests, `tsc` 0, build exit 0.

- [x] **4.9 — NC completa `Rejected` no anula el claim**
  - **Decisión de Jean (2026-10-03, §6.5 pregunta 3): microtarea propia, antes de producción.**
  - Modelo: **Opus** — semántica de `invoice_claims` y riesgo de doble declaración ante la DIAN. Salvaguarda:
    `/code-review high`. **§1B obligatorio** (preguntas 1–4 por escrito).
  - Defecto: `credit-notes/route.ts` llama a `markClaimAnnulled` sin mirar el estado del `stamp` de la respuesta
    (§6.4). Una NC rechazada por la DIAN deja la consulta **re-facturable** con la factura original **viva**.
  - Archivos: `src/app/api/credit-notes/route.ts`, `src/services/invoiceClaims.ts` + tests.
  - Requisitos (el diseño concreto lo decide la sesión, sin relajarlos):
    - `stamp.status === "Rejected"` → el claim **no** pasa a `annulled`; la consulta **no** queda re-facturable.
    - El estado del claim debe decir la verdad (la factura sigue vigente) y dejar rastro visible para el admin
      (`last_error` con el id de la NC rechazada y «corríjala y reenvíela en Siigo Nube»).
    - Un reintento desde la app **no** puede crear a ciegas una segunda NC mientras la rechazada exista: o se
      bloquea con un 409 explicado, o se documenta por qué es seguro.
    - Estado ausente (sandbox: `stamp` no llega) o desconocido: decidir por escrito con §1B; en duda, la dirección
      que no deja la consulta re-facturable.
    - El historial ya respeta `Rejected` desde 12.5: no se toca.
  - Aceptación: NC `Rejected` → claim no `annulled`, 409 en una nueva emisión de esa consulta, admin ve el
    motivo; NC `Accepted` → igual que hoy; tests de C-10/C-19 y de 12.2 siguen verdes; gates.
  - Commit: `fix(credit-notes): keep the claim when the DIAN rejects the credit note`
  - Depende de: — (independiente de 4.1–4.8; puede ir antes).
  - **Compuerta §1B (por escrito):**
    1. **¿Documentado?** Sí. `API_SIIGO_REFERENCIA_COMPLETA.md` §3.1 «Estados de factura electrónica» [DOC]: solo
       `Accepted` = recibido por la DIAN; `Draft` = no enviado (sin CUFE); `Rejected` = «debe corregirse y reenviarse
       desde Siigo Nube». §4.1: una NC no enviada a la DIAN deja la factura **vigente**. Se implementa la regla
       documentada: solo `Accepted` anula.
    2. **¿Campo nativo?** `stamp.status` de la respuesta de `POST /v1/credit-notes` (ya parseado por
       `siigoCreditNoteResponseSchema`; `stamp` ausente → `"Draft"`). No hay endpoint de reintento en la API: la
       corrección se hace en Siigo Nube (doc).
    3. **¿Puede darse en datos de la clínica?** `Rejected`: sí, es el ciclo documentado. `stamp` ausente/`Draft` con
       `stamp.send: true`: **nunca observado** (§4.1 [OBS]: no se ha emitido una NC real); la ausencia solo se midió
       con `send: false` (facturas, sandbox). Decisión con la regla de la microtarea («en duda, la dirección que no deja
       la consulta re-facturable»): ausente, `Draft` o desconocido = **no anula**.
    4. **Radio si dispara mal:** no está en la ruta de emisión ni bloquea el POST: actúa **después** de que Siigo
       devolvió la NC (respuesta 200 igual). Si producción devolviera siempre algo distinto de `Accepted`, **cada**
       anulación quedaría `annulling` y re-facturar exigiría que un admin libere el bloqueo tras verificar en Siigo
       Nube (fricción operativa, sin error fiscal). El error contrario (re-facturar con la factura viva) es doble
       declaración ante la DIAN. **A medir con la primera NC real** (→ §H).
  - **Resultado:** `closeAnnulmentClaim` (nuevo, `invoiceClaims.ts`) decide al cerrar: `creditNoteVoidsInvoice`
    (solo `"Accepted"`) → `markClaimAnnulled` (igual que hoy); si no → `markAnnulmentUnconfirmed` (nuevo): el claim
    **sigue `annulling`** con su `invoice_id` = factura original (vigente) y `last_error` = «La DIAN rechazó la nota
    crédito X: la factura Y sigue vigente. Corríjala y reenvíela en Siigo Nube. No la anule otra vez desde la app.
    Cuando la DIAN la acepte, un administrador libera este bloqueo…» (`Draft`/ausente: «Siigo no confirmó que la DIAN
    aceptara…»). Guard `AND status = 'annulling'`, ≤ 500 caracteres. Sin estado nuevo: el DDL de `invoice_claims`
    no está en el repo y un `CHECK` sobre `status` rompería en producción. Efectos: re-emisión → 409
    `consultation_already_claimed` (`acquireInvoiceClaim` solo toma `annulled`) y 2.ª anulación → 409
    `annulment_not_allowed` (`acquireAnnulmentClaim` solo mueve `emitted`), ambos con el `last_error` como mensaje
    (`claimConflictMessage`/`annulmentConflictMessage`: `annulling` + `last_error` = NC no aceptada; sin él, texto de
    siempre); el admin lo ve en Emisiones Bloqueadas (`listOpenClaims`, «Último error»). Mismo cierre en la
    transacción y en el *fallback* de `recordAnnulment` (**desvío:** `invoiceHistoryStore.ts`, fuera de los archivos
    listados, porque es quien llama a `markClaimAnnulled` desde 4.4; 3 archivos de código). Historial sin tocar
    (regla de 12.5). `route.ts`: solo el comentario. Tests: tabla de `creditNoteVoidsInvoice`; `Accepted` →
    `annulled`; `Rejected`/`Draft`/ausente → `annulling` + motivo; no-op fuera de `annulling`; ciclo completo
    (rechazo → 409 de emisión y de anulación con el motivo → visible en `listOpenClaims`); `recordAnnulment` en
    transacción y en *fallback*; ruta: `Rejected` sin `SET status = 'annulled'`, 200 con el documento, 2.ª anulación →
    409 con el motivo y sin POST. Mutación: anular siempre rompe 13 tests. `/code-review high`: 8 hallazgos, 2
    aplicados (#6 `Draft` por `stamp` ausente se leía como «nunca enviada» → texto «Draft o sin estado de la DIAN»;
    #7 `??` vs truthiness entre los dos mensajes 409), 1 descartado (#8 log duplicado en el *fallback*: son dos
    intentos reales), #1/#2/#3/#4/#5 → §H. Gates: 83 archivos / 1.622 tests, `tsc` 0, build exit 0.

- [x] **4.10 — NC parcial `Rejected` no cuenta como resuelta**
  - **Añadida al aplicar la decisión anterior:** el mismo defecto existe en la NC parcial, verificado en el código:
    `partial-credit-notes/route.ts:180` llama a `markCreditNoteResolved` sin mirar el `stamp`. Consecuencia: la NC
    rechazada cuenta para el tope acumulado de la factura y sale de la cola de NC pendientes como si se hubiera
    declarado. Antes de producción, igual que 4.9.
  - Modelo: **Opus** — estados de `credit_note_claims` (C-19) y tope acumulado. Salvaguarda: `/code-review high`.
    **§1B obligatorio.**
  - Archivos: `src/app/api/partial-credit-notes/route.ts`, `src/services/creditNoteClaims.ts` + tests.
  - Requisitos: `Rejected` → no `resolved`; no suma al tope; la NC vuelve a verse en la cola con el motivo; un
    reintento no crea una segunda NC a ciegas (mismo criterio que 4.9).
  - Aceptación: NC parcial `Rejected` → claim no `resolved`, el tope no la cuenta, visible en la cola con el motivo;
    `Accepted` → igual que hoy; tests de C-19 verdes; gates.
  - Commit: `fix(credit-notes): do not count a DIAN-rejected partial credit note as resolved`
  - Depende de: 4.9 (mismo criterio).
  - **Compuerta §1B (por escrito):**
    1. **¿Documentado?** Sí, la misma fuente que 4.9: `API_SIIGO_REFERENCIA_COMPLETA.md` §3.1 [DOC] — solo `Accepted`
       = recibido por la DIAN; `Rejected` = «debe corregirse y reenviarse desde Siigo Nube»; `Draft` = no enviado.
       Se implementa la regla documentada: solo `Accepted` es crédito declarado (`resolved`).
    2. **¿Campo nativo?** `stamp.status` de `POST /v1/credit-notes`, ya parseado por `siigoCreditNoteResponseSchema`
       (`stamp` ausente → `"Draft"`). Sin endpoint de reintento en la API. La regla se **reutiliza** de 4.9
       (`creditNoteVoidsInvoice`, `dianStatusLabel`), no se copia.
    3. **¿Puede darse en datos de la clínica?** `Rejected`: sí (ciclo documentado). `Draft`/sin `stamp` con
       `send: true`: **nunca observado** (§4.1 [OBS], ninguna NC real emitida). Decisión: **no** se trata como
       `Rejected` (no hay prueba de que la DIAN no la tenga) sino como `unknown` con el id del documento: cuenta para
       el tope y bloquea — en duda, la dirección que no puede acreditar de más.
    4. **Radio si dispara mal:** actúa **después** de que Siigo devolvió la NC (sigue siendo 200; no bloquea el POST).
       Si producción devolviera siempre `Draft`, **cada** NC parcial quedaría `unknown` en la cola sin salida (fricción
       visible, sin error fiscal; → §H). El error contrario —contar como `resolved` una NC rechazada— sobre-declara un
       crédito que la DIAN no tiene y oculta la NC pendiente.
  - **Resultado:** estado nuevo **`rejected`** en `credit_note_claims` (sin DDL: `status` es `text` sin `CHECK` en
    `docs/SQL_C19_credit_note_claims.sql`, a diferencia de `invoice_claims` en 4.9, cuyo DDL no está en el repo).
    `closeCreditNoteClaim` (nuevo, `creditNoteClaims.ts`) cierra desde `pending` según `creditNoteDianOutcome`:
    `Accepted` → `markCreditNoteResolved` (igual que hoy); `Rejected` → `rejected`; otro/ausente → `unknown`; los tres
    fijan `siigo_credit_note_id` y los dos últimos guardan `last_error` (≤ 500): «La DIAN rechazó la nota crédito X
    sobre la factura Y: no acredita nada. Corríjala y reenvíela en Siigo Nube. No la emita otra vez desde la app…».
    Efectos: (a) **tope:** `ACTIVE_SQL` sigue siendo `pending/resolved/unknown` → `rejected` no suma; (b) **cola:**
    estado `rejected` («Rechazada por la DIAN», no accionable) con el motivo; (c) **reintento:** `acquireCreditNoteClaim`
    solo retoma `annulled` → 409 `credit_note_already_claimed` con el motivo (`creditNoteClaimConflictMessage`); (d)
    **admin:** listado en Emisiones Bloqueadas («NC rechazada por la DIAN», liberable con aviso de reenvío).
    `recordPartialCreditNote` usa `closeCreditNoteClaim` en la transacción y en el *fallback*; ruta: solo comentario.
    Historial sin tocar (regla de 12.5: la fila lleva el `status` devuelto). **Desvíos** (fuera de los 2 archivos
    listados, necesarios para los requisitos): `invoiceHistoryStore.ts` (quien cierra el claim desde 4.4, como en 4.9);
    `creditNoteQueue.ts` + `creditNoteQueueView.ts` (estado `rejected`: sin él la cola lo mostraría `ready`, y el
    `z.enum` del cliente invalidaría la respuesta entera); `invoiceClaimsAdmin.ts` (sin `rejected` en el `z.enum`, el
    panel admin entero daría error); `credit-note-queue/route.ts` e `InvoiceClaimsPanel.tsx` (pasan
    `siigoCreditNoteId`); `invoiceClaims.ts` (exporta `dianStatusLabel`, compartido con 4.9). Tests: tabla de
    `creditNoteDianOutcome`; `Accepted` → `resolved`; `Rejected` → `rejected` + motivo; `Draft`/ausente/otro →
    `unknown` + motivo; no-op fuera de `pending`; tope con `rejected` previo (no cuenta) y con `Draft` previo (cuenta);
    reintento → 409 con el motivo; transacción y *fallback* de `recordPartialCreditNote`; ruta pasa el `status`;
    cola/vista/panel con `rejected`. Mutación: resolver siempre rompe 9 tests; meter `rejected` en `ACTIVE_SQL` rompe 2.
    `/code-review high`: 10 hallazgos, 5 aplicados (#4/#5 `unknown` con documento en Siigo **no liberable** —
    `releaseCreditNoteClaimAsAdmin` lo rechaza, el panel lo muestra sin botón y la cola dice «no se desbloquea»—,
    #7 su 409 muestra el motivo y no «resultado incierto», #9 regla y etiqueta de estado compartidas con 4.9, #10 *fake*
    de `invoiceHistoryStore.test.ts`), #1/#2/#3/#6/#8 → §H. Gates: 83 archivos / 1.654 tests, `tsc` 0, build exit 0.

- [x] **4.11 — Cierre de T4**
  - Modelo: **Sonnet** — documentación.
  - Cambio: comprobar D1–D5 contra el código con una tabla estilo §5.4 (`# | Estado | Dónde está en el código`),
    §R, `PROJECT_STATE.md` (`### Resolved`), §H con lo que quede, y pedir a Jean que vuelva a correr las
    consultas 3a–3c tras desplegar (deben salir vacías o repararse).
  - Commit: `docs: close task 4 (server-written invoice history)`
  - Depende de: 4.1–4.10.

### 6.3b Cierre de T4 (2026-10-04, tras 4.10)

D1–D5 de §6.1 comprobados contra el código (no contra este informe):

| # | Estado | Dónde está en el código |
|---|---|---|
| D1 fila escrita por el navegador, fire-and-forget | ✅ cerrado (4.3, 4.4, 4.5) | las 3 rutas llaman a `recordInvoiceEmission` / `recordAnnulment` / `recordPartialCreditNote` (`invoiceHistoryStore.ts`; `invoices/route.ts:483`, `credit-notes/route.ts:223`, `partial-credit-notes/route.ts:187`): claim + fila en una transacción (`writeInTransaction`, `BEGIN … COMMIT`). `page.tsx` ya no llama a la red: `updateHistory` solo refleja en estado + `localStorage` la fila que devolvió el servidor |
| D2 `PUT` de cualquier sesión reescribe cualquier fila | ✅ cerrado (4.6, variante «borrar») | `invoice-history/route.ts` solo exporta `GET` → Next responde 405 a todo rol; `route.test.ts:108-111` lo fija (`"PUT" in route === false`). No queda escritor del navegador |
| D3 fallo de BD tras Siigo OK = error por un documento que existe | ✅ cerrado (4.3, 4.4) | `recordInvoiceEmission`/`recordAnnulment`/`recordPartialCreditNote` nunca lanzan: ROLLBACK + *fallback* de solo claim → 200 con el documento y `history.persisted: false`. `markClaimUnknown` (`invoices/route.ts:593`) solo se alcanza por errores de Siigo, no de BD posterior. `page.tsx:184` muestra el aviso «NO la vuelva a emitir» |
| D4 una fila inválida tumba todo el historial | ⚠️ **mitigado en la escritura, no en la lectura** | el servidor valida con `invoiceHistoryEntrySchema` antes de insertar, descarta campos opcionales inválidos (`null`) y rechaza la fila si falla un campo requerido (`InvalidHistoryEntryError`, `invoiceHistoryStore.ts:94`). El `GET` conserva el `safeParse` de todo el arreglo → 503 + `[]` (`invoice-history/route.ts:23-24`): una fila mala **ya existente** (p. ej. de antes de T4) sigue tumbando el historial. → §H |
| D5 comentario obsoleto en el guard fiscal | ✅ cerrado (4.6) | `invoiceClaims.ts:6-9`: «by the emission route itself, via `invoiceHistoryStore.ts`; the browser PUT was removed in 4.6» |

**Además de D1–D5:** reparación admin idempotente de huérfanos 3a–3c (`GET`/`POST /api/invoice-history/repair`,
admin en `proxy.ts`; panel «Reparar historial» en Ajustes, 4.7–4.8); una NC total o parcial **no aceptada** por la DIAN
ya no cierra el claim como resuelto (4.9, 4.10).

**Excepciones (T4 no está «cerrada limpia»):**
- **D4 abierto en lectura** (arriba).
- ~~**Verificación SQL de Jean pendiente.**~~ **Registrada (Jean, 2026-10-04), proyecto `fact-elect-vet`:**
  consulta 1 → `invoices_pkey`, `PRIMARY KEY (invoice_id)` (el `ON CONFLICT (invoice_id) DO NOTHING` de 4.2 tiene su
  restricción única: **no bloquea el despliegue**); consulta 2 → 11 columnas, las 10 que escribe el servidor más
  `created_at` con `now()` (`payment_method` es `NOT NULL DEFAULT ''`, coherente con la reparación sin medio de pago,
  §6.4). Línea base antes de desplegar: **3a, 3b y 3c vacías**; la 4 lista las 2 filas `Draft` de septiembre sin claim
  (limpieza del corte). `credit_note_claims` existe con RLS (verificado el 2026-10-03). `PROVET_SYNC_WINDOW_DAYS`
  fijada en **5** en Vercel.
- **NC no aceptada:** sin camino de salida automático (T6/T11) y con decisiones abiertas de Jean (§H, 4.9/4.10).
- **Decididos no hacer:** `invoice_history_drafts` (§6.4).

**Pendiente de Jean tras desplegar:** volver a correr las consultas **3a, 3b y 3c** de `docs/SQL_T4_verificacion.sql`
en el SQL Editor de Supabase. Deben salir **vacías**; si traen filas son documentos timbrados sin fila de historial
(huecos del *fire-and-forget* anterior o `persisted: false`) y se reparan desde Ajustes → «Reparar historial».
La 4 sigue listando las 2 filas sin claim (limpieza del corte, fuera de T4).

Verificado: 83 archivos / 1.654 tests, `tsc` 0, build exit 0.

---

### 6.4 Riesgos y abiertos

- **Datos declarativos del snapshot** (nombre, email, teléfono tal como se teclearon): siguen viniendo del cliente.
  Solo afectan la vista «ojo» del historial; el documento DIAN tiene los suyos. Aceptado; con T8 (identidad
  individual) se podría registrar quién los envió.
- **Factura reparada sin `formSnapshot`/`patientName`:** el historial cae a la fila viva de la cola y, fuera de la
  ventana, muestra «Cliente desconocido». Evitarlo exige guardar el snapshot antes del POST (tabla o columna
  nueva → DDL). **Decidido (Jean, 2026-10-03): no se hace.** Riesgo aceptado: caso raro y sin pérdida fiscal.
- **NC `Rejected` marca el claim `annulled`** (`credit-notes/route.ts:264` llama a `markClaimAnnulled` sin mirar el
  estado; el historial ya respeta `Rejected` desde 12.5, el claim no). Consecuencia: la consulta queda re-facturable
  con la factura **viva** en la DIAN → posible doble declaración. Preexistente, fuera del alcance de T4 (cambia la
  semántica de claims). 4.4 **no** lo cambia. **Decidido (Jean, 2026-10-03): microtarea propia antes de producción → 4.9**; el mismo defecto en la NC parcial → 4.10.
- **Factura `Rejected` deja el claim `emitted`** (no re-emitible, no anulable desde la app). Preexistente → T11.
- **Claims `pending`/`unknown`/`annulling` liberables por admin** aunque el documento pueda existir
  (`releaseClaimAsAdmin`). T4 reduce el caso (ya no se marca `unknown` por un fallo de BD), no lo elimina → T6.
- **Lectura de `catalog_mapping` antes del claim** = 1 consulta de BD más por emisión. Lector duplicado con
  `catalog-mapping/route.ts` y `credit-notes/route.ts` → §H (refactor).
- **Hasta 4.6, el PUT sigue abierto** (D2 vigente entre 4.3 y 4.6). Desplegar 4.3–4.6 juntas reduce la ventana. 4.6 lo **borra** (decisión de Jean).
- La forma de `GET /v1/invoices/{id}` sigue **sin medir** (12.1 → 401): la reparación de facturas lee
  `payments[0].id` con la forma DOCUMENTADA y, si no parsea, deja `paymentMethod: ""` (la fila se escribe igual;
  la NC parcial de esa factura fallará con `UnmappedPaymentMethodError`, visible).

### 6.5 Preguntas para Jean

1. **¿Snapshot recuperable en la reparación?** Hoy, si la BD falla justo entre la respuesta de Siigo y el COMMIT,
   la fila reparada pierde cliente/paciente de la vista. Opción: tabla `invoice_history_drafts`
   (`consultation_id` PK, `idempotency_key`, `payment_method`, `patient_name`, `form_snapshot`) escrita **antes**
   del claim, usada por la reparación solo si `idempotency_key` coincide con el del claim. Coste: 1 escritura de BD
   más por emisión + DDL + ~1 microtarea Opus. **Recomendación: no** (caso raro, no pierde nada fiscal). Sin
   respuesta, se ejecuta sin ella.
2. **¿El `PUT` admin debe seguir existiendo?** Tras 4.5 no tiene llamadores. La alternativa a 4.6 es borrarlo
   (`405`). Sin respuesta, 4.6 lo deja admin con solo `patientName`/`observations`, que es lo que pide §2.
3. **NC `Rejected` → claim `annulled`** (§6.4): ¿se abre ya como microtarea propia (Opus) antes de producción, o se
   deja para T11?

**Respuestas de Jean (2026-10-03):**
1. **No** a `invoice_history_drafts`. La reparación funciona sin snapshot (riesgo aceptado en §6.4).
2. **Borrar el `PUT`** → 4.6 reescrita (405, sin llamadores).
3. **Microtarea propia antes de producción** → 4.9 (NC completa). Al aplicarla se verificó el mismo defecto en la NC
   parcial → 4.10. El cierre pasa a 4.11.

---

## 7. Tarea 3 — Operación sobre Free (desglose)

Se ejecuta **después de T4** (§2). **Alcance:** (a) registro de auditoría persistente en Postgres
(`audit_events`) que sustituye a los logs de ~1 h de Vercel Hobby para los eventos fiscales y
administrativos; (b) respaldo nocturno con `pg_dump` desde GitHub Actions, cifrado con `age`, con
restauración comprobada cada noche y un simulacro manual de Jean; (c) que Supabase Free no pause el
proyecto. **Fuera:** identidad individual (T8: `actor_role` es el rol, no la persona); reconciliación
automática de claims (T6); limpieza de las filas `Draft` de sandbox y claims de prueba (**limpieza del
día del corte**, no aquí); plan de pago de Supabase/Vercel (decisión de la dueña, T-3/T-4 del backlog).

**Decisiones ya tomadas por Jean (no se relitigan):** repo privado, y aun así el respaldo va cifrado;
solo planes gratuitos (Supabase Free, Vercel Hobby); proyecto `fact-elect-vet` (`us-east-2`) sin
backups ni PITR, pausa por baja actividad de 7 días, 500 MB; logs de Vercel ~1 h; anulación abierta a
todo el personal sin identidad individual hasta T8.

### 7.1 Diagnóstico (medido en el código y en la BD, 2026-10-04, `f588ad7`)

**Qué se loguea hoy.** Solo `console.*` → logs de Vercel (~1 h en Hobby, §1.2). 36 llamadas en código
de producción (`grep console\.(info|error|warn|log)` en `src/`, sin tests):

| Tipo | Dónde | Qué dice | Utilidad tras 1 h |
|---|---|---|---|
| `console.info` por sondeo | `consultations/route.ts:133` (`provet_queue_poll`, JSON de `provetMetrics.ts:83`) | llamadas/429/latencia por endpoint de Provet | ninguna: es medición de T2, no evento fiscal |
| `console.info` por POST a Siigo | `siigoApi.ts:117` | «payload validated…» sin id ni consulta | ninguna (ruido) |
| `console.error` de claims | `invoices/route.ts:199,596`, `credit-notes/route.ts:265,331`, `partial-credit-notes/route.ts:209,223`, `invoiceClaims.ts:438`, `creditNoteClaims.ts:291` | emisión/anulación sin verificar, fallo al actualizar el claim, NC no aceptada por la DIAN | **se pierde**: es justo el rastro de los casos ambiguos |
| `console.error` de historial | `invoiceHistoryStore.ts:134,172,187,189,196`, `invoices/route.ts:106,463,569`, `invoiceHistoryRepair.ts:182,219`, `invoice-history/repair/route.ts:46,132` | transacción fallida, *fallback*, fila sin medio de pago | se pierde |
| Validación Zod / configuración | `invoices/route.ts:646`, `credit-notes/route.ts:168,200,288,379`, `emission-mode/route.ts:79`, `catalogs/sync/route.ts:57,81`, `auth.ts:209` | detalle del rechazo | se pierde |
| Cliente | `page.tsx:416`, `ConsultationQueue.tsx:209`, `error.tsx:15`, `global-error.tsx:14` | consola del navegador | nunca llega al servidor |

**Qué queda en Postgres hoy** (es **estado**, no historial: cada escritura pisa la anterior):
`invoice_claims` (último estado + `last_error`), `credit_note_claims`, `invoices` (fila por documento,
T4), `login_rate_limits` (intentos de la ventana actual por hash de email), `catalog_mapping`
(`version`, `updated_at`), `credentials_config` (`mode`, `updated_at` **del cliente**).

| # | Evento fiscal/administrativo | Rastro tras 1 h | Evidencia |
|---|---|---|---|
| D1 | Emisión/anulación/NC parcial **exitosa** | ✅ estado final (claim + fila de `invoices`), sin hora del intento, sin rol, sin si hubo reconciliación ni `persisted: false` | `invoiceHistoryStore.ts` (T4) |
| D2 | Siigo rechaza la factura (4xx) | ❌ **el claim se BORRA** y solo queda el `console.error`; no se puede contar cuántos rechazos hubo (Siigo bloquea con > 80 % de errores en 7 días, §1.2) | `invoices/route.ts:591` → `releaseInvoiceClaim` (`invoiceClaims.ts:348`, `DELETE`) |
| D3 | Siigo rechaza la NC total (4xx) | ❌ el claim vuelve a `emitted` con `last_error = NULL`: borra su propio rastro | `credit-notes/route.ts:273,325` → `releaseAnnulmentClaim` (`invoiceClaims.ts:306`) |
| D4 | Siigo rechaza la NC parcial (4xx) | ❌ claim borrado | `partial-credit-notes/route.ts:207` → `releaseCreditNoteClaim` (`DELETE`) |
| D5 | **Admin libera un claim** (la acción que puede abrir una doble factura) | ❌ **ningún rastro**: `DELETE` sin `console.*`; se pierde también el `last_error` que motivó la liberación | `invoice-claims/route.ts:43-80` → `releaseClaimAsAdmin` (`invoiceClaims.ts:482`); `credit-note-claims/route.ts:29` → `releaseCreditNoteClaimAsAdmin` (`creditNoteClaims.ts:348`) |
| D6 | Reparación de historial por admin | ⚠️ la fila queda; no consta que fue reparada ni cuándo | `invoice-history/repair/route.ts:92` |
| D7 | Cambio de mapeo de catálogo / modo de emisión | ⚠️ solo el valor nuevo; `version+1` en el mapeo; en modo de emisión `updated_at` lo manda el cliente (`emission-mode/route.ts:105-111`) | `catalog-mapping/route.ts:108`, `emission-mode/route.ts:94` |
| D8 | Login fallido / bloqueo | ❌ `login_rate_limits` guarda solo la ventana actual y **un login correcto la borra** (`recordSuccess`) | `login/page.tsx:26-46` |
| D9 | «Cambios de credenciales» | n/a en la app: las credenciales de Siigo/Provet y los hashes de acceso son **variables de entorno de Vercel**; la app solo cambia `credentials_config.mode` (= D7) y prueba credenciales (`credentials/health`, no escribe). El rastro de un cambio de variables es de Vercel, no de esta tarea | `settings/credentials/page.tsx:41-99` |
| D10 | **Sin respaldo** | ❌ Free no tiene backups ni PITR; además el **DDL de 5 de las 6 tablas no está en el repo** (solo `credit_note_claims`, `docs/SQL_C19_…`): perder la BD es perder también el esquema | `grep CREATE TABLE` en el repo |

**Tamaño de las tablas** (2026-10-04, consultas de solo conteo y `pg_*_size` vía MCP de Supabase;
**no se leyó contenido**). Postgres **17.6**. RLS activo en las 6, **0 políticas**, dueño `postgres`
(`postgres`: `rolbypassrls = true`, `rolcreaterole = true`, no superusuario). `pg_cron` no instalado.

| Tabla | Filas | Tamaño total |
|---|---|---|
| `catalog_mapping` | 1 | 72 kB |
| `invoices` | 6 (las filas `Draft` de sandbox) | 48 kB |
| `invoice_claims` | 4 | 32 kB |
| `credit_note_claims` | 0 | 32 kB |
| `credentials_config` | 1 | 32 kB |
| `login_rate_limits` | 2 | 32 kB |
| **Base completa** (`pg_database_size`, incluye esquemas internos de Supabase) | — | **10,7 MiB** de 500 MB |

Las tablas de `public` suman ~250 kB (páginas mínimas de tabla + índice). El respaldo de `public` es,
hoy, de decenas de kB.

### 7.2 Diseño

**A. Registro de auditoría (`audit_events`).**

1. **Eventos** (`event` = `dominio.accion`; `outcome` ∈ `ok` · `failed` (probado que no se creó nada,
   p. ej. 4xx de Siigo) · `uncertain` (timeout/5xx: claim `unknown`/`annulling`) · `blocked` (409/400/503
   antes de Siigo)):

   | Evento | Origen | `consultation_id` | `document_id` | `related_id` | `code` | `amount_cents` | `detail` (lista cerrada) |
   |---|---|---|---|---|---|---|---|
   | `invoice.emit` | `POST /api/invoices` | ✓ | id Siigo (si hay) | — | `stamp.status` o `error.code` | Σ pagos del payload validado | `number`, `persisted`, `reconciled` |
   | `annulment.emit` | `POST /api/credit-notes` | ✓ | id de la NC | factura original | `stamp.status` o `error.code` | — | `persisted`, `annulledOriginal` (bool) |
   | `partial_credit_note.emit` | `POST /api/partial-credit-notes` | ✓ | id de la NC | `provetCreditNoteId` | `stamp.status` o `error.code` | importe de la NC | `persisted` |
   | `claim.admin_release` | `DELETE /api/invoice-claims` | ✓ | `invoice_id` previo | — | `released`/`refused_emitted`/`not_found` | — | `previousStatus` |
   | `credit_note_claim.admin_release` | `DELETE /api/credit-note-claims` | ✓ (original) | `siigo_credit_note_id` previo | `provetCreditNoteId` | ídem | — | `previousStatus` |
   | `history.repair` | `POST /api/invoice-history/repair` | — | `documentId` | — | `repaired`/`already_present`/`error.code` | — | `kind` |
   | `config.catalog_mapping` | `PUT /api/catalog-mapping` | — | — | — | `ok`/`version_conflict`/`invalid_payload` | — | `versionFrom`, `versionTo` |
   | `config.emission_mode` | `PUT /api/emission-mode` | — | — | — | `ok`/`invalid_payload` | — | `mode` (`sandbox`/`production`) |
   | `auth.login` | `loginAction` (`login/page.tsx`) | — | — | — | — | — | `role` |
   | `auth.login_failed` | ídem | — | — | — | `invalid_credentials`/`locked_out` | — | `count` (agregado, ver A.5) |

2. **Qué NO se guarda, nunca:** número de documento del cliente, nombres, correos (ni su hash),
   teléfonos, direcciones, `formSnapshot`, cuerpos de Siigo/Provet, `message` de error (puede repetir
   datos del payload), contraseñas, tokens, cookies, IP. Solo ids de documentos/consultas, códigos,
   estados, montos y el rol. `detail` admite **solo** las claves de la tabla por evento (lista blanca
   en Zod, `.strict()`); cualquier otra se descarta antes del `INSERT`. Tope 2 kB (`CHECK` en BD).
3. **Esquema:** `docs/SQL_T3_auditoria.sql` (idempotente, RLS activado sin políticas, `REVOKE` a
   `anon`/`authenticated`, BRIN por `occurred_at`, btree parciales por `consultation_id` y
   `document_id`, `CHECK` de longitudes/enum). **Solo inserción:** trigger que rechaza `UPDATE` y
   `TRUNCATE`, y `DELETE` salvo dentro de una purga explícita (`SET LOCAL app.audit_purge = 'on'`). El
   rol de la app (`postgres`, dueño) podría desactivarlo: protege de un bug, no de un atacante con la
   contraseña de la BD (eso es T8/secretos).
4. **Retención y 500 MB:** estimación ~0,5 kB/fila con índices (a medir en 3.1 con V5) × 50–150
   eventos/día ≈ **9–27 MB/año** sobre 10,7 MiB usados → >15 años dentro del límite. **No se automatiza
   la purga** (sin `pg_cron`; cero piezas nuevas): consulta de tamaño (V5) y purga manual documentadas en
   el SQL. La retención la decide Jean (§7.6).
5. **Inundación desde el login (anónimo):** un atacante puede fallar logins sin límite con correos
   distintos. Por eso `auth.login_failed` **se agrega**: como máximo 1 fila por minuto por instancia,
   con `detail.count`. Peor caso ≈ 1.440 filas/día/instancia ≈ 0,7 MB/día. Los eventos con sesión no se
   agregan (volumen acotado por el trabajo real).
6. **Coste por petición:** 1 `INSERT` de una fila (sin lecturas), **después** de enviar la respuesta
   (`after()` de `next/server`, Next 16.3.4; doc vía Context7: corre tras la respuesta, también si el
   handler lanza, dentro del `maxDuration` de la ruta). Latencia para el usuario: 0. Coste: 1 conexión
   del pool (`max: 5`) unos ms. Timeout propio de 3 s (`query_timeout` de `pg` o `Promise.race`; la
   sesión que lo implemente verifica cuál admite `pg@8.23`).
7. **Nunca hace fallar ni cambia una emisión:** el escritor **no lanza** (todo en `try/catch`; fallo →
   `console.error` con el nombre del evento, sin datos); se programa con `after()` y, si `after` no está
   disponible (fuera de una petición, tests), con una promesa suelta con `.catch`. La respuesta que
   devuelve el handler es **el mismo objeto**, sin tocar. Riesgo aceptado: si una emisión agota el
   `maxDuration` (300 s), el `after()` puede no correr → se pierde ese evento (queda el `console.error`
   de la ruta).
8. **Dónde se llama (sin tocar la transacción del claim):** envoltorio `withAudit(describe, handler)`
   en `src/services/withAudit.ts`. Lee una copia del cuerpo de la petición (`req.clone()`), ejecuta el
   handler **sin cambios**, lee una copia de la respuesta (`res.clone().json()`), y una función pura
   `describe(petición, status, cuerpo)` (en `src/mappers/auditEvent.ts`, con tests de tabla) construye
   el evento desde la lista blanca. El rol sale de la cookie de sesión (`verifySessionToken`) dentro del
   `after`. **Nada se escribe dentro de `writeInTransaction`** ni de ninguna transacción: un `INSERT` de
   auditoría que falle nunca puede hacer ROLLBACK de un claim. Las rutas solo cambian
   `export async function POST` → `export const POST = withAudit(describeX, handler)` (los archivos de
   ruta de Next no admiten exports arbitrarios: los `describe` viven en el mapper). Excepción: el login
   es una Server Action (`login/page.tsx`); ahí se llama `after(() => writeAuditEvent(…))` directo.
   La liberación por admin necesita el estado **previo**: `releaseClaimAsAdmin` /
   `releaseCreditNoteClaimAsAdmin` pasan a `DELETE … RETURNING status, invoice_id|siigo_credit_note_id`
   y la ruta lo incluye en su respuesta (`previousStatus`), de donde lo toma `describe`.
9. **Cómo se lee:** (a) `GET /api/audit-events` admin (proxy + `requireAdmin`), filtros `since`,
   `event` (prefijo), `consultationId`, cursor por `id`, `limit ≤ 200`; (b) panel «Auditoría» en Ajustes
   (tabla densa, bajo demanda, hora en `America/Bogota`); (c) consultas SQL documentadas para el SQL
   Editor (en `docs/SQL_T3_auditoria.sql`, sección de consultas, añadida en 3.10).

**B. Respaldo nocturno (GitHub Actions + `pg_dump` + `age`).**

1. **Conexión — verificado en la documentación vigente de Supabase (MCP `search_docs`, 2026-10-04):**

   | Opción | Host:puerto | IP en plan Free | ¿Sirve desde Actions? |
   |---|---|---|---|
   | Directa | `db.<ref>.supabase.co:5432` | **solo IPv6** (IPv4 es add-on de pago) | ❌ Supabase lista **GitHub Actions** entre las plataformas solo-IPv4 (guía «Dedicated IPv4 Address») |
   | Pooler sesión (Supavisor) | `aws-?-us-east-2.pooler.supabase.com:5432` | IPv4 | ✅ **la elegida**. La guía de migración: «Use Supavisor session mode for … pg_dump/restore» |
   | Pooler transacción | mismo host `:6543` | IPv4 | ❌ para `pg_dump` (sin sesión; es el que usa la app) |

   Usuario en el pooler: `<rol>.<ref>` → `backup_reader.ulnjhviyjcexuvddfepq`. Que Supavisor acepta roles
   propios lo da por hecho la guía de troubleshooting `EAUTHQUERY` («custom Postgres role used for the
   connection»); **la primera ejecución lo confirma** (3.13), y si falla es una pregunta para Jean, no un
   cambio silencioso a `postgres`. El host exacto (`aws-0`/`aws-1`) se copia del botón **Connect →
   Session pooler** del dashboard, no se adivina.
2. **TLS:** `PGSSLMODE=verify-full` + `PGSSLROOTCERT` = el **mismo PEM** que `SUPABASE_DB_CA_CERT` usa
   `db.ts` (guía «Postgres SSL Enforcement»: `verify-full` contra el pooler con el CA del dashboard; su
   ejemplo usa justo el host del pooler). Nunca `sslmode=require` ni `disable`.
3. **Versión:** servidor **17.6** (medido). `pg_dump` no vuelca un servidor más nuevo que él; la imagen
   del runner puede traer un cliente más viejo → se instala **`postgresql-client-17` del repositorio
   PGDG** (como hace la guía de migración de Supabase) y el job falla si `pg_dump --version` < 17.
4. **Rol de solo lectura:** `backup_reader` (`docs/SQL_T3_rol_respaldo.sql`): `LOGIN BYPASSRLS`, solo
   `SELECT` en `public` (+ privilegios por defecto para tablas futuras), `default_transaction_read_only`,
   `statement_timeout` 120 s. **Por qué `BYPASSRLS`:** las 6 tablas tienen RLS sin políticas; `pg_dump`
   corre con `row_security = off` y, sin `BYPASSRLS`, **falla** en vez de volcar vacío (correcto: nunca
   un respaldo vacío en silencio). `postgres` puede crearlo (tiene `CREATEROLE` y `BYPASSRLS`, medido).
5. **Qué se vuelca:** `pg_dump --schema=public --format=custom --no-owner --no-privileges` (comprimido;
   incluye DDL, `ENABLE ROW LEVEL SECURITY`, triggers e índices → resuelve también D10). No se vuelcan
   `auth`/`storage`/internos (la app no los usa).
6. **Restauración comprobada cada noche:** el job levanta un `postgres:17` como *service container*,
   restaura el volcado **antes de cifrarlo**, y compara `count(*)` por tabla (origen, leído con
   `backup_reader` en la misma ejecución) contra restaurado, y `relrowsecurity = true` en todas. Si algo
   no cuadra, el job falla y **no** sube artefacto. Solo los **conteos** van al resumen del job (nunca
   contenido).
7. **Cifrado: `age`** (paquete `age` de Ubuntu noble/universe; verificado en packages.ubuntu.com) con
   **clave pública** (`-r age1…`). En GitHub solo vive la clave pública: un secreto filtrado **no**
   descifra nada. La clave privada la genera Jean (`age-keygen`) y la guarda fuera de GitHub/Vercel/repo
   (gestor de contraseñas + copia offline). Perderla = todos los respaldos ilegibles → **dos copias**.
   Se prefiere a `gpg --symmetric` porque este exigiría guardar la frase en GitHub (mismo sitio que el
   respaldo).
8. **Dónde y cuántas copias:** artefacto de Actions (repo privado; GitHub Free incluye **500 MB** de
   almacenamiento de artefactos y **2.000 min/mes**, doc de facturación de GitHub). Solo se sube
   `*.dump.age` + `.sha256` + conteos; el volcado en claro se borra del runner. Retención: diaria
   **35 días** (~35 copias); la del día 1 de cada mes **400 días** (máximo para repos privados; exige que
   Jean suba la retención del repo de 90 → 400 en *Settings → Actions → Artifact and log retention*, si no
   GitHub la recorta a 90). Volumen: decenas de kB/día → < 50 MB/año. Releases privados descartados:
   no expiran solos y quedan atados a tags/historia del repo. **Segunda ubicación fuera de GitHub:**
   pregunta para Jean (§7.6).
9. **Secretos/variables en GitHub** (*Settings → Secrets and variables → Actions*), permisos mínimos:

   | Nombre | Tipo | Contenido | Alcance real |
   |---|---|---|---|
   | `BACKUP_DATABASE_URL` | secreto | URI del pooler de sesión con `backup_reader.<ref>` y su contraseña | solo `SELECT` en `public` |
   | `SUPABASE_DB_CA_CERT` | secreto | el mismo PEM que en Vercel | público de hecho; secreto por comodidad |
   | `BACKUP_AGE_RECIPIENT` | **variable** | clave pública `age1…` | no sensible |

   Workflow con `permissions: contents: read` (el token no escribe nada), sin acciones de terceros
   (solo `actions/*` oficiales, versión mayor vigente verificada en 3.13), `timeout-minutes`,
   `concurrency` (un respaldo a la vez).
10. **Horario:** `cron: '17 7 * * *'` (UTC) = 02:17 Bogotá, minuto impar para esquivar la congestión de
    las `:00`. **Los `schedule` solo corren desde la rama por defecto** (`main`): nada se ejecuta solo
    hasta mergear el PR.
11. **Cómo se entera Jean si falla:** (a) correo de GitHub: las notificaciones de un workflow programado
    van al usuario que creó el workflow o que modificó por última vez la línea `cron`, y si se
    deshabilita y rehabilita, a quien lo rehabilitó (doc «Notifications for workflow runs»). **Por eso,
    tras el merge, Jean deshabilita y rehabilita el workflow** en la pestaña Actions y comprueba en
    *Settings → Notifications → Actions* que recibe correo de ejecuciones fallidas; (b) prueba
    deliberada: `workflow_dispatch` con entrada `simulate_failure: true` → debe llegar el correo; (c) el
    resumen del job muestra los conteos. **Hueco:** si el workflow simplemente **deja de ejecutarse**
    (no falla), nadie recibe correo → pregunta para Jean (latido en `audit_events`, §7.6).

**C. Pausa de Supabase Free (verificado en la doc «Project Pausing», MCP, 2026-10-04).**

- **Qué cuenta:** «A Free plan project is considered inactive if it does not receive sufficient **user
  database activity** over the past week … Typically **a few user requests to the database each day**
  over the previous week is enough». El umbral exacto **no está publicado** («it's possible that usage
  is not enough»). Avisos: correo ~1 semana antes de pausar y otro al pausar. Un proyecto pausado se
  puede reanudar desde el dashboard **durante 90 días**.
- **¿Basta el respaldo nocturno?** Es una sesión diaria de un rol de usuario con decenas de consultas
  (`pg_dump` + conteos): encaja en «a few user requests … each day», pero sin umbral publicado **no se
  puede afirmar**. En producción el riesgo es casi nulo (la cola sondea cada 20 s en horario de
  recepción); el riesgo real es **ahora** (pre-producción) y en cierres largos de la clínica.
- **Decisión:** keep-alive mínimo en el **mismo** workflow: un segundo `cron` (`'43 19 * * *'` UTC =
  14:43 Bogotá) que solo corre `SELECT count(*)` sobre 2 tablas con `backup_reader` (≈ 10 s de runner,
  ~5 min/mes). Dos contactos diarios separados 12 h. **Redes de seguridad:** correo de aviso de
  Supabase una semana antes; si se pausa, el respaldo falla esa noche → correo de GitHub; reanudación
  ≤ 90 días.
- **GitHub y la inactividad:** la doc dice «**In a public repository**, scheduled workflows are
  automatically disabled when no repository activity has occurred in 60 days». El repo es **privado**
  → esa regla, tal como está publicada, no aplica. Se registra igualmente en §7.5 (si el repo pasara a
  público, el respaldo se apagaría en silencio a los 60 días).

**D. Filas `Draft` de sandbox y claims de prueba.** Las 6 filas de `invoices` y los 4 claims entran al
respaldo y a la restauración de prueba tal cual. **No se limpian en T3** (limpieza del día del corte).
No se generan eventos de auditoría retroactivos para ellas: `audit_events` empieza vacía.

### 7.3 Microtareas

Dos ramas independientes: **auditoría** (3.1–3.11) y **respaldo** (3.12–3.15). Orden recomendado:
3.12–3.15 primero (proteger los datos antes de añadir escrituras), pero ninguna depende de la otra.
Cada commit deja los 3 gates en verde. 👤 = requiere que Jean haga algo a mano.

- [x] **3.1 — 👤 Jean corre `docs/SQL_T3_auditoria.sql` y se registra el resultado**
  - Modelo: **Haiku** — solo registro en este archivo; el DDL ya está escrito y revisado en el plan.
  - Archivos: este informe.
  - Cambio: Jean corre el script en el SQL Editor de `fact-elect-vet`; pega V1–V5. Se anota en §7.3/§R.
  - Aceptación: V1 = 13 columnas; V2 = `true` y 0 políticas; V3 = 2 triggers; V4 = todo `false`; V5 anotado.
  - Commit: `docs: record task 3 audit table verification`
  - Depende de: —. **Bloquea el despliegue de 3.3** (sin tabla no hay rastro, aunque nada se rompe).
  - **Resultado (2026-10-04, proyecto `fact-elect-vet`):** DDL aplicado con autorización de Jean, vía MCP de Supabase y en pasos separados (el script completo en una sola llamada agotó los 60 s del MCP; tabla, índices/RLS/REVOKE, función y cada trigger por separado). V1 = **13 columnas** ✅; V2 = `relrowsecurity: true`, **0 políticas** ✅; V3 = **2 triggers** (`audit_events_no_truncate`, `audit_events_no_update_delete`) ✅; V4 = `anon` y `authenticated` con `can_select`/`can_insert` **false** ✅; V5 = `audit_events` **80 kB**, BD **11 MB** (línea base para los 500 MB). 3.3 ya no está bloqueada por la tabla.

- [x] **3.2 — Evento de auditoría (mapper) y escritor que nunca lanza**
  - Modelo: **Sonnet** — código nuevo aislado, sin claims ni rutas.
  - Archivos: `src/mappers/auditEvent.ts` (nuevo), `src/services/auditLog.ts` (nuevo, ≤ 150 líneas) + tests.
  - Cambio: `auditEventSchema` (Zod, espejo de los `CHECK` del DDL: regex de `event`, enums de `outcome`/
    `actor_role`, longitudes); `detail` por evento con `.strict()` (lista blanca de §7.2-A1);
    `sanitizeAuditEvent` (descarta lo que no cumple; si falla un obligatorio → `null`, no se escribe).
    `writeAuditEvent(e)`: un `INSERT` parametrizado, timeout de 3 s, **nunca lanza** (fallo →
    `console.error("[audit] …", e.event)` sin datos). Agregador de `auth.login_failed` (≤ 1 fila/min/
    instancia con `count`).
  - Aceptación: test de que ninguna clave fuera de la lista blanca llega al `INSERT` (p. ej. `email`,
    `identification`, `name`, `message`); BD que lanza → resuelve `undefined` y loguea; BD que no
    responde → resuelve a los 3 s; 100 fallos de login en 1 min → 1 `INSERT` con `count: 100`; gates.
  - Commit: `feat(audit): audit event schema and a writer that never throws`
  - Depende de: — (el DDL hace falta para desplegar, no para los tests).

- [x] **3.3 — `withAudit` + emisión de factura**
  - Modelo: **Opus** — envuelve la ruta que crea el documento DIAN; la respuesta y el claim no pueden
    cambiar. Salvaguarda: `/code-review high`.
  - Archivos: `src/services/withAudit.ts` (nuevo), `src/mappers/auditEvent.ts` (`describeInvoiceEmit`),
    `src/app/api/invoices/route.ts` + tests.
  - Cambio: §7.2-A7/A8. `after()` con *fallback* a promesa suelta; `req.clone()`/`res.clone()`; excepción
    del handler → evento `uncertain` `unhandled_exception` y **se relanza igual**. `describeInvoiceEmit`:
    200 → `ok` (`code` = `status` del stamp, `document_id`, `number`, `persisted`); códigos de error
    clasificados en `blocked`/`failed`/`uncertain` con tabla explícita (una por código de
    `errorTranslator` que devuelve la ruta; código desconocido → `uncertain`).
  - Aceptación: con el escritor simulado que **lanza** o **cuelga**, las respuestas de todos los tests
    existentes de `invoices/route.test.ts` son idénticas (mismo status y cuerpo) y el claim termina en el
    mismo estado; el escritor nunca se llama dentro de una transacción (test con el *fake* de
    `writeInTransaction`); 200 → 1 evento `ok` con `amount_cents` = Σ pagos; 4xx de Siigo → `failed`;
    timeout → `uncertain`; 409 de claim → `blocked`; ningún dato del cliente en el evento; mutación:
    quitar el `try/catch` del envoltorio rompe tests; gates.
  - Commit: `feat(audit): record invoice emission outcomes after the response`
  - Depende de: 3.2.
  - **Resultado (2026-10-04):** `withAudit` clona petición/respuesta, devuelve **el mismo objeto** y
    programa el evento con `after()` (*fallback*: promesa suelta); el rol se toma de la sesión **al inicio**
    de la petición (una sesión que caduca durante una emisión de 280 s conserva su evento); sin sesión →
    no se escribe (§7.2-A5). `invoiceRequestSchema` pasa a `src/schemas/invoiceRequest.ts` (sin cambios)
    porque `describeInvoiceEmit` lo reutiliza: petición rechazada por el esquema → `blocked`, sin
    `consultation_id` ni importe (podría traer cualquier texto). Tabla `INVOICE_EMIT_CODE_OUTCOMES`:
    un código por fila **con su status**; `request_timeout`/`service_unavailable` (502),
    `invalid_payload` (400 con petición válida), `default`, `duplicated_document`/`already_exists` y todo
    código desconocido → `uncertain`. Tests: la suite previa de la ruta corre **dos veces** (escritor que
    lanza / que cuelga) con sus aserciones intactas (83 → 166); 9 nuevos en la ruta, 9 en
    `withAudit.test.ts`, tabla completa en `auditEvent.test.ts`. Mutaciones comprobadas: quitar el
    `try/catch` de `record` rompe 2 tests (y deja rechazos sin manejar); leer el rol en el `after` rompe
    el test de caducidad. `/code-review high`: 9 hallazgos → aplicados 4 (rol al inicio, `blocked` solo con
    la respuesta propia del esquema, sin `consultation_id` de una petición rechazada, test del orden real
    de `after()`). **Abiertos:** (a) `detail.reconciled` no se rellena: la respuesta 200 no distingue una
    factura encontrada por conciliación y 3.3 no puede cambiar la respuesta; (b) **bug previo, fuera de
    alcance:** tras un POST ambiguo, un 4xx del GET de conciliación (p. ej. 429/401) hace que la ruta
    **libere** el claim (`provablyCreatedNothing`) aunque la factura pueda existir → riesgo de doble
    factura; el evento queda `uncertain` (`default` 4xx). Propuesto como tarea aparte. Descartado: que el
    handler informe el estado del claim en vez de la tabla (contradice §7.2-A8: la ruta solo cambia el
    `export`). Gates: `tsc` ✅, `vitest` 1826 ✅, `next build` ✅.

- [x] **3.4 — Auditoría de NC total y NC parcial**
  - Modelo: **Opus** — rutas que crean documentos DIAN. Salvaguarda: `/code-review high`.
  - Archivos: `src/mappers/auditEvent.ts`, `src/app/api/credit-notes/route.ts`,
    `src/app/api/partial-credit-notes/route.ts` + tests.
  - Cambio: `withAudit` en ambos `POST`; `describeAnnulmentEmit` / `describePartialCreditNoteEmit` (NC
    `Rejected`/`Draft` → `outcome: ok` con `code` = estado DIAN: el documento existe; el rechazo se ve en
    `code`).
  - Aceptación: ídem 3.3 (respuestas idénticas con escritor que lanza/cuelga; tests de C-10/C-19/4.9/4.10
    verdes); `related_id` = factura original / `provetCreditNoteId`; gates.
  - Commit: `feat(audit): record credit-note outcomes`
  - Depende de: 3.3.
  - **Resultado (2026-10-04):** ambos `POST` → `export const POST = withAudit(describe…, emit…)`; handlers sin
    cambios. Los esquemas de petición pasan a `src/schemas/creditNoteRequest.ts` y
    `src/schemas/partialCreditNoteRequest.ts` (sin cambios; mismo motivo que 3.3). `200` → `ok` con `code` =
    estado DIAN (`Accepted`/`Rejected`/`Draft`), `document_id` = NC, `related_id` = factura original /
    `provetCreditNoteId`; `annulledOriginal` = la fila original pasó a `Annulled`. **Clasificación sin lista
    cerrada de códigos Siigo:** en ambas rutas el único 4xx posterior al claim con un código ajeno a la ruta es
    el rechazo del POST que libera el claim (`provablyCreatedNothing`); la conciliación de NC solo lanza
    `default`/`invalid_payload`/`service_unavailable`/`request_timeout` (`creditNoteReconciliation.ts`) →
    «4xx no listado» = `failed` (D3/D4 quedan registrados aunque Siigo invente un código). Listas
    `ANNULMENT_EMIT_RULES`/`PARTIAL_CREDIT_NOTE_EMIT_RULES`: códigos previos al claim **con su status** →
    `blocked` (incluye `unauthorized`/`forbidden` del guard); códigos que pueden dejar documento o claim →
    `uncertain`. NC parcial: todo 502 salvo `credit_note_unknown` es lectura de Provet o auth de Siigo
    (previos al claim) → `blocked`. `amount_cents` (parcial) solo fuera de `blocked`: la ruta solo reclama
    tras cotejar Σ pagos con Provet al centavo. Tests: las suites previas corren **dos veces** (escritor que
    lanza / que cuelga) con aserciones intactas (97 → 194, C-10/C-19/4.9/4.10 incluidas); 17 nuevos en las
    rutas, tablas completas en `auditEvent.test.ts`. Mutaciones comprobadas: quitar `default` de los
    inciertos (2 rotos), quitar el 502→`blocked` de la parcial (4), exportar el handler sin `withAudit` (8).
    `/code-review high`: 9 hallazgos → aplicados 3 (#2 códigos del guard; #5 importe solo tras el cotejo; #8
    helper `paymentsCents`). **Abiertos:** (a) **bug previo, fuera de alcance:** `/api/credit-notes` no
    valida `X-Idempotency-Key` antes del claim (la parcial sí, «C-6 lesson»): una clave con guion hace que
    `postToSiigo` lance `ZodError` **tras** el claim sin enviar nada → se trata como POST ambiguo, concilia
    y, si la conciliación falla, la factura queda en `annulling` sin motivo; el evento sale `uncertain`.
    Propuesto como tarea aparte. (b) Falsos `uncertain` (dirección segura): un 4xx de Siigo sin cuerpo
    legible llega como `default`, y un POST ambiguo cuya conciliación prueba que no hay NC se re-lanza con
    el error original; ambos liberan el claim pero la respuesta no lo distingue de un claim retenido.
    (c) NC parcial sin `consultation_id` fuera del 200: la petición no lo trae y la respuesta de error no
    lo expone; añadirlo cambia la respuesta (§7.2-A8). Descartados: que el handler informe el destino del
    claim (contradice §7.2-A8, igual que en 3.3); unificar las dos tablas (semántica distinta a propósito:
    la de factura no puede usar «4xx no listado» por el bug abierto de 3.3); validar con un esquema más
    estrecho (el describer debe reproducir el rechazo del esquema de la ruta). Gates: `tsc` ✅,
    `vitest` 2012 ✅, `next build` ✅.

- [x] **3.5 — Liberación admin de `invoice_claims` con estado previo (D5)**
  - Modelo: **Opus** — toca `invoice_claims` y la acción que puede abrir una doble factura. Salvaguarda:
    `/code-review high`.
  - Archivos: `src/services/invoiceClaims.ts`, `src/app/api/invoice-claims/route.ts`,
    `src/mappers/auditEvent.ts` + tests.
  - Cambio: `releaseClaimAsAdmin` → `DELETE … RETURNING status, invoice_id` y devuelve
    `{ outcome, previous? }` (misma condición `status <> 'emitted'`, sin cambio de semántica); la
    respuesta 200 añade `previousStatus` y `previousInvoiceId`; `withAudit` en `DELETE` →
    `claim.admin_release`.
  - Aceptación: `emitted` sigue dando 409 sin borrar; liberar `unknown` → evento con
    `previousStatus: 'unknown'`; respuesta existente + 2 campos nuevos (el panel ignora extras: test);
    gates.
  - Commit: `feat(audit): record admin releases of emission claims with their prior state`
  - Depende de: 3.3.
  - **Resultado (2026-10-04):** `releaseClaimAsAdmin` → `DELETE … WHERE … AND status <> 'emitted' RETURNING
    status, invoice_id` (misma condición; una sola sentencia: el estado registrado es el de la fila borrada,
    no el de una lectura previa) y devuelve `{ outcome: "released", previous: { status, invoiceId } }` o
    `{ outcome: "not_found" | "refused_emitted" }`. 200 = cuerpo previo + `previousStatus` +
    `previousInvoiceId`; 404/409/400/500 sin cambios. `export const DELETE = withAudit(describeInvoiceClaimRelease,
    releaseClaim)`. `claim.admin_release`: 200 → `ok` / `released`, `document_id` = `invoice_id` previo,
    `detail.previousStatus`; `claim_not_found` 404 → `blocked` / `not_found`; `claim_emitted` 409 → `blocked` /
    `refused_emitted`; `invalid_consultation_id` 400 y `unauthorized`/`forbidden` del guard → `blocked`
    (tabla `CLAIM_RELEASE_REFUSALS`, código válido solo con su status); 500 y todo lo demás → `uncertain` (el
    `DELETE` pudo confirmarse antes de caer la conexión). **Desvío (archivo fuera de la lista):** el `DELETE`
    lleva su objetivo en la *query*, no en el cuerpo → `withAudit` pasa `query` al describer (primer valor por
    clave, como `searchParams.get`; objeto sin prototipo). `consultation_id` sale de la *query* solo si el
    esquema de la ruta la acepta; el esquema pasa a `src/schemas/invoiceClaimRelease.ts` (sin cambios; mismo
    motivo que 3.3). Tests: la suite `DELETE` previa corre **dos veces** (escritor que lanza / que cuelga) con
    aserciones intactas salvo los 2 campos nuevos del 200; 7 nuevos en la ruta (`unknown` → evento con
    `previousStatus: 'unknown'`; `emitted` → 409, sin borrar, 2 consultas: `DELETE` + `SELECT`; `GET` sin
    evento; ningún `message` en el evento), 1 en el servicio, tabla completa en `auditEvent.test.ts`, 1 en
    `withAudit.test.ts`, 1 en `invoiceClaimsAdmin.test.ts` (el panel ignora los extras). Mutaciones
    comprobadas: exportar el handler sin `withAudit` (6 rotos), volver a `RETURNING consultation_id` (1),
    aceptar un código de rechazo con cualquier status (1). `/code-review high`: 8 hallazgos → aplicados 3 (#4
    `previous` obligatorio, se decide por la fila devuelta; #5 `req.nextUrl.searchParams`; #8 indentación del
    `describe.each`). Descartados: #1 liberar `annulling` (semántica previa a propósito, 4.9: «un administrador
    libera este bloqueo» cuando la DIAN acepta la NC; la tarea pide no cambiarla — ahora queda rastro con
    `previousStatus` y la factura); #3 datos en la respuesta 200 (exigido por §7.2-A8 y la tarea; ruta solo
    admin y el `GET` ya expone `invoiceId`); #6 coste de construir `query` en los POST (despreciable); #7 doble
    verificación del token (diseño de 3.3). **Abierto (previo, bajo):** #2 si el `DELETE` no borra nada y entre
    él y el `SELECT` otra emisión toma el claim, la ruta responde 409 `claim_emitted` y el evento dice
    `refused_emitted` sobre un claim `pending`; el `outcome` (`blocked`, nada borrado) sigue siendo cierto.
    Gates: `tsc` ✅, `vitest` 2044 ✅, `next build` ✅.

- [x] **3.6 — Liberación admin de `credit_note_claims` con estado previo (D5)**
  - Modelo: **Opus** — estados de `credit_note_claims`. Salvaguarda: `/code-review high`.
  - Archivos: `src/services/creditNoteClaims.ts`, `src/app/api/credit-note-claims/route.ts`,
    `src/mappers/auditEvent.ts` + tests.
  - Cambio: igual que 3.5 con `RETURNING status, siigo_credit_note_id, original_consultation_id`; la
    condición de 4.10 (`unknown` con documento no liberable) intacta.
  - Aceptación: 409 de `resolved` y de `unknown` con documento sin cambios; evento con `previousStatus`;
    gates.
  - Commit: `feat(audit): record admin releases of credit-note claims with their prior state`
  - Depende de: 3.3.
  - **Resultado (2026-10-04):** `releaseCreditNoteClaimAsAdmin` → `DELETE … WHERE … AND status <> 'resolved' AND
    NOT (status = 'unknown' AND siigo_credit_note_id IS NOT NULL) RETURNING status, siigo_credit_note_id,
    original_consultation_id` (condición de 4.10 intacta; una sola sentencia) y devuelve `{ outcome: "released",
    previous: { status, siigoCreditNoteId, originalConsultationId } }` o `{ outcome: "not_found" | "refused_resolved" }`.
    200 = cuerpo previo + `previousStatus` + `previousSiigoCreditNoteId` + `originalConsultationId`; 404/409/400/500
    sin cambios (el panel solo mira el status del 200). `export const DELETE = withAudit(describeCreditNoteClaimRelease,
    releaseCreditNoteClaim)`. `credit_note_claim.admin_release`: 200 → `ok` / `released`, `related_id` =
    `provetCreditNoteId` (de la *query*, solo si el esquema de la ruta la acepta; esquema movido a
    `src/schemas/creditNoteClaimRelease.ts`, sin cambios), `consultation_id` = consulta original y `document_id` =
    `siigo_credit_note_id` previo (ambos leídos del 200, nunca inventados en un rechazo), `detail.previousStatus`;
    `claim_not_found` 404 → `blocked` / `not_found`; `claim_resolved` 409 → `blocked` / `refused_resolved` (cubre
    `resolved` y `unknown` con documento: el 409 no los distingue); `invalid_credit_note_id` 400 y
    `unauthorized`/`forbidden` → `blocked` (tabla `CREDIT_NOTE_CLAIM_RELEASE_REFUSALS`, código válido solo con su
    status); 500 y lo demás → `uncertain`. La parte del guard se comparte con 3.5 (`GUARD_RELEASE_REFUSALS`).
    Tests: la suite `DELETE` previa corre **dos veces** (escritor que lanza / que cuelga) con aserciones intactas
    salvo los 3 campos nuevos del 200; 7 nuevos de evento en la ruta (`rejected` con documento → evento completo;
    409 sin `consultation_id`/`document_id`; 400 sin `related_id`; empleado → `forbidden`; `GET` sin evento; ningún
    mensaje en el evento); servicio: `RETURNING` en 1 sola consulta, `resolved` y `unknown` con documento siguen
    sin borrarse (el falso pool lee las columnas del `RETURNING` del SQL); tabla completa en `auditEvent.test.ts`.
    Mutaciones comprobadas: exportar el handler sin `withAudit` (6 rotos), volver a `RETURNING
    provet_credit_note_id` (2), quitar la condición de 4.10 (1), aceptar un código de rechazo con cualquier status
    (1). `/code-review high`: 9 hallazgos → aplicados 2 (#6 tabla del guard compartida; #7 sin helper nuevo,
    mismo idioma `typeof` que el resto del archivo). Descartados: #3 registrar el estado real en el 409 (exige
    cambiar el 409; la tarea lo pide sin cambios); #4 `err.message` en el 500 (previo, igual en
    `/api/invoice-claims`, fuera de alcance); #5 fábrica común de los dos describers y #8 esquema común (dos rutas
    con contratos propios; con 2 casos la fábrica añade más indirección que la que quita); #9 tipo
    `CreditNoteClaimReleaseOutcome` (simetría con `ClaimReleaseOutcome` de 3.5). **Abiertos (previos):** #1
    liberar un `pending` mientras su POST a Siigo sigue en vuelo deja la NC emitida sin fila (el cierre `WHERE
    status = 'pending'` no encuentra nada) y fuera del tope; es la semántica de C-19 («si nadie la está
    emitiendo»), la tarea pide no cambiarla — ahora queda rastro con `previousStatus: 'pending'` y la hora;
    proteger con el `FOR UPDATE` de `invoice_claims` o una antigüedad mínima, como tarea aparte. #2 la misma
    carrera `DELETE`→`SELECT` que 3.5 (409 `refused_resolved` sobre un `pending` recién tomado; `blocked` sigue
    siendo cierto). Gates: `tsc` ✅, `vitest` 2074 ✅, `next build` ✅.

- [x] **3.7 — Cambios de configuración (D7)**
  - Modelo: **Sonnet** — envoltorio ya probado en 3.3; rutas admin sin claims.
  - Archivos: `src/mappers/auditEvent.ts`, `src/app/api/catalog-mapping/route.ts`,
    `src/app/api/emission-mode/route.ts` + tests.
  - Cambio: `withAudit` en ambos `PUT`. `config.catalog_mapping`: `versionFrom` (de la petición) →
    `versionTo` (de la respuesta); **nunca** el contenido del mapeo. `config.emission_mode`: `mode`.
  - Aceptación: 409 por versión → `blocked`; ningún ítem/pago del mapeo en el evento; `GET` sin evento;
    gates.
  - Commit: `feat(audit): record catalog mapping and emission mode changes`
  - Depende de: 3.3.
  - **Resultado (2026-10-04):** `export const PUT = withAudit(describeCatalogMappingChange, putCatalogMapping)` y
    `withAudit(describeEmissionModeChange, putEmissionMode)`; lógica de ambas rutas intacta (solo se renombró el handler).
    `config.catalog_mapping`: 200 → `ok` / `saved`, `detail.versionFrom` (cuerpo de la petición) → `versionTo` (cuerpo
    del 200); nunca ítems, pagos, ids ni el `current` del 409. Rechazos (tabla `CATALOG_MAPPING_REFUSALS`, código válido
    solo con su status): `invalid_payload` 400, `version_conflict` 409, `storage_unavailable` 503 (solo ocurre tras un
    `UPDATE` sin fila: nada escrito), `unauthorized`/`forbidden` → `blocked` con `versionFrom`; 500 y lo demás →
    `uncertain`. `config.emission_mode`: 200 → `ok` / `saved`, `detail.mode` = el modo que devuelve el 200; `invalid_payload`
    400 y guard → `blocked` (`EMISSION_MODE_REFUSALS`), sin modo; 500 → `uncertain` (el upsert pudo confirmarse), sin
    modo pedido. Tests: ambas rutas corren el `PUT` con escritor que lanza / que cuelga (misma respuesta); eventos de
    200, 409, 400, 500, 403 de empleado y `GET` sin evento; mapper: tablas completas, sanitizador descarta versiones/modos
    inválidos. Los tests previos de ambas rutas ahora simulan `after` y el escritor (si no, el audit consumía las
    respuestas del pool simulado). Mutaciones comprobadas: exportar el `PUT` sin `withAudit` (4 y 5 rotos).
    Gates: `tsc` ✅, `vitest` 2111 ✅, `next build` ✅.

- [x] **3.8 — Reparación de historial (D6)**
  - Modelo: **Sonnet** — ruta admin, sin tocar su lógica.
  - Archivos: `src/mappers/auditEvent.ts`, `src/app/api/invoice-history/repair/route.ts` + tests.
  - Cambio: `withAudit` en `POST` → `history.repair` (`code` = `repaired`/`already_present`/
    `error.code`; `kind` = tipo deducido). `GET` (listado) sin evento.
  - Aceptación: respuestas idénticas; evento por resultado; gates.
  - Commit: `feat(audit): record history repairs`
  - Depende de: 3.3.
  - **Resultado (2026-10-04):** `export const POST = withAudit(describeHistoryRepair, postRepair)`; lógica intacta (solo se renombró
    el handler y el `bodySchema` pasó a `src/schemas/historyRepair.ts` para compartirlo con el mapper). `history.repair`: 200 →
    `ok` / `repaired` (con `detail.kind` = el tipo deducido que devuelve la ruta) o `already_present` (sin `kind`: no se dedujo);
    `document_id` y `consultation_id` de la fila devuelta; nunca CUFE ni método de pago. Rechazos (tabla `HISTORY_REPAIR_REFUSALS`, código
    válido solo con su status): `invalid_payload` 400, `history_repair_not_found` 404, `_not_repairable`/`_mismatch`/`_claim_changed`
    409, `unauthorized`/`forbidden` → `blocked`; 502/504 (Siigo, transacción revertida) → `failed`; 500 y lo demás → `uncertain`
    (la transacción pudo confirmarse). `GET` sin evento. Tests: mapper (tabla completa, sanitizador), ruta (eventos de 200, 4 outcomes,
    400, 504/500, 403 de empleado, `GET`; escritor que lanza / que cuelga). Mutación comprobada: `POST` sin `withAudit` (rompe los eventos).
    Gates: `tsc` ✅, `vitest` 2140 ✅, `next build` ✅.

- [x] **3.9 — Login (D8)**
  - Modelo: **Opus** — autenticación y un vector de inundación anónimo. Salvaguarda: `/code-review high`.
  - Archivos: `src/app/login/page.tsx`, `src/mappers/auditEvent.ts` + tests.
  - Cambio: en `loginAction`, `after(() => writeAuditEvent(…))` en los tres desenlaces: éxito
    (`auth.login`, `role`), credenciales inválidas y bloqueo (`auth.login_failed` agregado,
    `code` = `invalid_credentials`/`locked_out`). Sin email, hash, IP ni user-agent. El orden y el
    tiempo del login no cambian (el `redirect` sigue fuera del `try`; scrypt único de `auth.ts` intacto).
  - Aceptación: test de que el evento no contiene el email ni derivados; ráfaga de fallos → 1 fila/min;
    escritor que lanza → el login responde igual; gates.
  - Commit: `feat(audit): record logins and aggregated login failures`
  - Depende de: 3.2.
  - **Resultado (2026-10-04):** `loginAction` programa con `schedule()` (el `after()` con *fallback* de `withAudit.ts`, ahora
    exportado; sin una segunda copia) los tres desenlaces: éxito → `writeAuditEvent(describeLogin(isAdmin))` (`auth.login`, `ok`,
    `actor_role` y `detail.role` = rol, `vercel_id` de `x-vercel-id`), programado **después** de fijar las dos cookies (si una
    falla no queda un login falso) y antes del `redirect` (Next: `after` corre también cuando `redirect` lanza; verificado con
    Context7); credenciales inválidas y formulario inválido (responde el mismo `invalid_credentials`) →
    `recordLoginFailure("invalid_credentials")`; bloqueo → `recordLoginFailure("locked_out")`. `missing_credentials` y errores
    inesperados no generan evento (no son un intento de credenciales). Orden y respuestas del login intactos; scrypt de `auth.ts`
    sin tocar. Nunca email, hash, IP ni user-agent: el evento no tiene campo que los lleve. **Desvío (archivos fuera de la
    lista):** `src/services/auditLog.ts` — `recordLoginFailure` hacía solo lo que decía la mitad de su comentario («timer, or
    the next failure after it»): en Vercel la instancia se congela tras responder y el `setTimeout` *unref* puede no correr
    nunca. Ahora el primer fallo tras una ventana vencida escribe esa fila y devuelve la promesa, que el `after()` espera
    (la instancia sigue viva para el `INSERT`); el timer queda como camino normal. `src/services/withAudit.ts`: solo `export`
    de `schedule`. Tests: `src/app/login/page.test.ts` (nuevo; la acción se obtiene del árbol que devuelve `LoginPage`): eventos
    de admin/empleado sin email, sus partes, su SHA-256 (clave de `login_rate_limits`), contraseña, UA ni IP; nada escrito antes
    de responder; sin evento si la cookie falla; orden rate-limit → cookies → redirect; fallo, formulario inválido y bloqueo →
    1 fila agregada con su código; ráfaga de 100 correos distintos → 1 fila `count: 100`, siguiente minuto otra con 30;
    instancia congelada → la fila vencida se escribe en el `after` del siguiente fallo; escritor que lanza / que cuelga /
    `after` no disponible → los tres desenlaces responden igual (y el escritor roto sí se ejerce). Mapper: `describeLogin`.
    `auditLog.test.ts`: ventana vencida. Mutaciones comprobadas: `INSERT` de éxito sin `after` (2 rotos), sin
    `locked_out` (1), sin el fallo de formulario (1), *fallback* que lanza (1), sin el flush vencido (2). `/code-review high`:
    9 hallazgos → aplicados 5 (#1/#2 flush vencido dentro del `after`; #5 evento tras las cookies; #6 `schedule` compartido;
    #7 `vercel_id`; #8 el test del escritor roto no lo ejercía por el timer real de la línea base). Descartados: #3 un
    `locked_out` en la ventana marca toda la fila (diseño de 3.2 y del techo «1 fila/min» de §7.2-A5; separar por código
    duplica el techo); #4 agregado en BD con `ON CONFLICT` (cambia el DDL y el diseño por instancia de §7.2-A5; el techo real es
    1 fila/min × instancias); #9 `detail.role` duplica `actor_role` (lo exige la tabla de §7.2-A1). **Abierto (bajo):** el
    recuento pendiente de una instancia reciclada antes de cerrar su ventana se pierde (≤ 1 min de fallos).
    Gates: `tsc` ✅, `vitest` 2157 ✅, `next build` ✅.

- [x] **3.10 — Lectura admin (`GET /api/audit-events`) + consultas SQL documentadas**
  - Modelo: **Opus** — nueva regla de autorización en `proxy.ts`. Salvaguarda: `/code-review high`.
  - Archivos: `src/services/auditLog.ts` (`listAuditEvents`), `src/app/api/audit-events/route.ts`
    (nuevo), `src/proxy.ts` + tests; `docs/SQL_T3_auditoria.sql` (sección «Consultas»: últimos 7 días,
    por consulta, liberaciones admin, rechazos de Siigo por semana).
  - Cambio: §7.2-A9. Filtros validados con Zod `.strict()`; `limit ≤ 200`; orden `id DESC`; BD caída →
    503, nunca lista vacía.
  - Aceptación: empleado → 403 (proxy y handler); admin → 200; filtros combinados; gates.
  - Commit: `feat(audit): admin read endpoint for audit events`
  - Depende de: 3.2.
  - **Resultado (2026-10-04):** `GET /api/audit-events` (nuevo): `requireAdmin` en el handler + regla
    `{ prefix: "/api/audit-events" }` en `ADMIN_ONLY_RULES` (admin en **todo** método). Query `.partial().strict()`:
    `since` (ISO 8601 con offset; se rechaza el Invalid Date que Zod deja pasar con `+99:99`), `event` (prefijo,
    `^[a-z_]+(\.[a-z_]*)*$`, comparado con `starts_with`: `_` no es comodín de `LIKE`; `auth.login` incluye
    `auth.login_failed`, documentado), `consultationId` (`consultationIdSchema`), `before` (cursor, ≤ 18 dígitos:
    siempre cabe en `bigint`), `limit` 1–200 (por defecto 50). Clave desconocida **o repetida** → 400
    `invalid_query` sin tocar la BD (un filtro mal escrito nunca devuelve el rastro sin filtrar). 200 =
    `{ events, count, nextCursor }`, orden `id DESC`, `limit + 1` filas leídas para el cursor; `id` como texto
    (bigint); sin `vercel_id`. `listAuditEvents` (`auditLog.ts`): una sola consulta parametrizada dentro de
    `BEGIN READ ONLY` + `SET LOCAL statement_timeout = 5000` (un filtro estrecho recorre la PK hacia atrás fila a
    fila; no puede retener una de las 5 conexiones del pool que usan las rutas fiscales); fallo → `ROLLBACK`,
    conexión descartada (`release(true)`) y excepción → la ruta responde **503** `audit_unavailable` **sin** clave
    `events` (nunca lista vacía); el log lleva solo el SQLSTATE/código (`42P01`, `57014`, `ECONNREFUSED`), nunca el
    mensaje. Leer no genera evento (no está en la tabla de §7.2-A1). `docs/SQL_T3_auditoria.sql`: sección
    «Consultas» Q1 últimos 7 días, Q2 por consulta, Q3 liberaciones admin con `previousStatus`, Q4 por semana
    (lunes, hora Bogotá) y documento: `rechazos_siigo` (`outcome = 'failed'`), `rechazos_dian` (`code =
    'Rejected'`), `inciertos`. Tests: ruta (empleado 403 y anónimo 401 sin leer la tabla; admin 200 con forma
    exacta y transacción BEGIN/SET/SELECT/COMMIT; filtros combinados en una consulta con 5 parámetros y ningún
    valor en el texto SQL; prefijo literal; cursor; 14 queries inválidas → 400; BD caída → 503 + `ROLLBACK` +
    `release(true)` + log sin mensaje), servicio (tope 200, `NaN` → tope, mapeo bigint/timestamptz, el error se
    propaga), proxy (empleado 403 en GET/POST/DELETE y con query; anónimo 401; admin 200). Mutaciones comprobadas:
    sin la regla del proxy (1 roto), sin `requireAdmin` (3), sin `.strict()` (2), sin rechazo de repetidas (2),
    lista vacía en el `catch` (2), sin el `refine` de `since` (1), sin `statement_timeout` (1). `/code-review high`:
    6 hallazgos → aplicados 5 (#1 Invalid Date en `since` → 400; #2 `statement_timeout` en transacción de solo
    lectura; #4 SQLSTATE en el log; #5 `limit` no finito; #6 tipos de fila como los devuelve `pg`). Descartado: #3
    filtro exacto por evento (§7.2-A9 define prefijo; el solape `auth.login`/`auth.login_failed` queda documentado
    y se separa por `outcome`). Gates: `tsc` ✅, `vitest` 2183 ✅, `next build` ✅.

- [x] **3.11 — Panel «Auditoría» en Ajustes**
  - Modelo: **Sonnet** — UI.
  - Archivos: `src/components/AuditPanel.tsx` (nuevo, ≤ 150 líneas), `src/app/settings/page.tsx`,
    `src/mappers/auditAdmin.ts` (nuevo, parser/vista testeable sin jsdom) + tests.
  - Cambio: bajo demanda (botón «Buscar»), filtros por evento y consulta, «Cargar más» por cursor, hora
    en `America/Bogota`, estilo `03_UI_UX_DESIGN_SPEC.md`. Solo admin.
  - Aceptación: cuerpo inesperado → error (nunca lista vacía falsa); vacío → «Sin eventos»; gates.
  - Commit: `feat(settings): audit events panel`
  - Depende de: 3.10.
  - **Resultado (2026-10-04):** `AuditPanel` (nuevo) montado en `/settings` solo si `isAdmin`; carga solo con «Buscar»
    (sin fetch al montar). Filtros: tipo de evento (prefijos de §7.2-A9) y n.º de consulta; filtros vacíos no se envían
    (la ruta es `.strict()`). «Cargar más» usa `nextCursor` y `mergeAuditPages` evita ids repetidos. Hora en
    `America/Bogota`. `src/mappers/auditAdmin.ts` (parser + consulta + textos, sin jsdom): cuerpo inesperado o
    `{error}` → `null` → mensaje de error, nunca «Sin eventos»; 503 → «no se muestra una lista incompleta». Clases de
    tono como literales completos (Tailwind no ve `status-${tone}-…`). 9 tests nuevos. Gates: `tsc` ✅, `vitest` 2191 ✅,
    `next build` ✅.

- [x] **3.12 — 👤 Rol `backup_reader`, clave `age` y secretos de GitHub**
  - Modelo: **Haiku** — solo registro; el SQL ya está escrito (`docs/SQL_T3_rol_respaldo.sql`).
  - Archivos: este informe.
  - Cambio (Jean, a mano): (1) correr el PASO 1 del SQL; (2) generar la contraseña fuera de Supabase,
    correr solo el `ALTER ROLE … PASSWORD` y borrar el snippet; (3) `age-keygen -o clave-respaldo.txt`
    en su equipo, guardar la privada en dos sitios fuera de GitHub; (4) crear en GitHub el secreto
    `BACKUP_DATABASE_URL` (host copiado de **Connect → Session pooler**, usuario
    `backup_reader.ulnjhviyjcexuvddfepq`), el secreto `SUPABASE_DB_CA_CERT` (mismo PEM que Vercel) y la
    variable `BACKUP_AGE_RECIPIENT`; (5) subir la retención de artefactos del repo a 400 días.
  - Aceptación: V1–V4 del SQL como se esperan (pegados aquí); los 3 nombres existen en GitHub (Jean lo
    confirma; nadie pega valores aquí).
  - Commit: `docs: record task 3 backup role and secrets setup`
  - Depende de: —.
  - **Avance (2026-10-04):** hecho el paso (1) en `fact-elect-vet` (ejecutado por Claude vía MCP a petición de Jean).
    El `ALTER ROLE … NOSUPERUSER … NOREPLICATION` del script falló con 42501 (PG ≥ 16: solo un superusuario toca esos
    atributos); se quitó del script (`CREATE ROLE` ya los deja en `NO*`). **V1** ✅ login true, bypassrls true,
    super/createrole/createdb/replication false, inherit false, `valid until infinity`. **V2** ✅ SELECT true y
    INSERT/UPDATE/DELETE/TRUNCATE false en las **7** tablas (`audit_events`, `catalog_mapping`, `credentials_config`,
    `credit_note_claims`, `invoice_claims`, `invoices`, `login_rate_limits`; el «6/6» de §7 es previo a `audit_events`).
    **V3** ✅ `can_create_in_public` false. **V4** ✅ `default_transaction_read_only=on`, `statement_timeout=120s`.
    **Pasos (2)–(5) hechos por Jean (2026-10-04), confirmados por él en el chat** (nadie pegó valores):
    (2) contraseña de `backup_reader` generada fuera de Supabase, `ALTER ROLE … PASSWORD` corrido a mano y snippet
    borrado; (3) clave `age` generada en su equipo (privada guardada fuera de GitHub/Vercel/repo; **se perdió la
    privada = no se pueden descifrar los respaldos**); (4) en GitHub: secretos `BACKUP_DATABASE_URL`
    (Session pooler `aws-0-us-east-2.pooler.supabase.com:5432`, usuario `backup_reader.ulnjhviyjcexuvddfepq`) y
    `SUPABASE_DB_CA_CERT`, y la variable `BACKUP_AGE_RECIPIENT`; (5) retención de artefactos del repo en **400 días**
    (Settings → Actions → General → «Check, workflow run, status, artifact and log retention»; el nombre de la sección
    cambió respecto a lo escrito arriba). **No verificable desde aquí:** el contenido de los secretos ni que la
    contraseña del rol sea la de la URL; lo prueba la primera ejecución de 3.13 (si falla por autenticación, se
    regenera la contraseña y se repite el paso 2).
    **§7.6 sin responder:** aplican los valores por defecto (sin purga; **sin** latido; solo GitHub; solo la clave de Jean).

- [x] **3.13 — Workflow de respaldo nocturno**
  - Modelo: **Sonnet** — workflow y script; sin código de la app.
  - Archivos: `.github/workflows/backup.yml` (nuevo), `src/test/backupWorkflow.test.ts` (nuevo, test de
    forma como `vercelSecurityHeaders.test.ts`: los gates no ven el YAML).
  - Cambio: §7.2-B. `schedule` + `workflow_dispatch` (entrada `simulate_failure`); `permissions:
    contents: read`; `concurrency`; `timeout-minutes: 15`; `services: postgres:17`; instalar
    `postgresql-client-17` (PGDG) y `age`; CA a archivo; `pg_dump` (`verify-full`); conteos de origen;
    `pg_restore` al contenedor + conteos + RLS; `age -r`; `sha256sum`; borrar el claro; `upload-artifact`
    solo `*.age`/`.sha256`/conteos, `if-no-files-found: error`, retención 35/400; resumen con conteos.
    Las flags exactas de `pg_restore` (p. ej. el `CREATE SCHEMA public` que emite `--schema=public`) las
    fija esta microtarea con la ejecución real y quedan anotadas para el simulacro (3.15). Primera
    ejecución: como los `schedule`/`workflow_dispatch` se resuelven desde `main`, se valida con un
    disparador `push` **temporal** limitado a esta rama y a la ruta del workflow (se quita en 3.14).
  - Aceptación: test de forma (sin `sslmode=require`/`disable`, sin `rejectUnauthorized`, `age -r`
    presente, la ruta subida solo `*.age`/`.sha256`/conteos, `permissions` mínimos, minuto del cron ≠ 0);
    una ejecución real en verde con conteos = los de §7.1 (o los vigentes) y 6/6 tablas con RLS tras
    restaurar; gates.
  - Commit: `feat(ops): nightly encrypted pg_dump with restore check`
  - Depende de: 3.12.
  - **Avance (2026-10-04):** `backup.yml` + `src/test/backupWorkflow.test.ts` (9 tests) escritos y subidos (`7a68341`;
    `actions/checkout`/`upload-artifact` v7 verificadas con `git ls-remote`). **Primera ejecución
    ([run 37242110131](https://github.com/JeanC221/fact_elect_vet/actions/runs/37242110131)) ❌ en «Check configuration»:
    `BACKUP_AGE_RECIPIENT` llega vacía** (`vars.BACKUP_AGE_RECIPIENT` no existe como variable de repositorio visible para
    este workflow). Los dos secretos sí llegan con valor. Nada más se ejecutó (ni `pg_dump`). **Pregunta para Jean:** ¿se
    creó como *secreto* en vez de *variable*, con otro nombre, o dentro de un *Environment*? Debe ser variable de
    **repositorio** (Settings → Secrets and variables → Actions → *Variables*). Tarea abierta hasta una ejecución en verde.
  - **Cierre (2026-10-05):** causa 1 = Jean la había creado como *secreto*; movida a *variable*. Segunda ejecución
    ([run 37247191115](https://github.com/JeanC221/fact_elect_vet/actions/runs/37247191115)) ❌ en «Count rows at the
    source»: `EAUTHQUERY unsupported or invalid secret format` porque `backup_reader` **no tenía contraseña**
    (`rolpassword IS NULL`, comprobado en la BD); Jean la fijó y actualizó `BACKUP_DATABASE_URL`. Tercera ejecución
    ([run 37249133349](https://github.com/JeanC221/fact_elect_vet/actions/runs/37249133349), `workflow_dispatch` sobre
    `main`) ✅ **13/13 steps**: conteos origen = restaurado (`diff` sin diferencias) `audit_events 0, catalog_mapping 1,
    credentials_config 1, credit_note_claims 0, invoice_claims 4, invoices 6, login_rate_limits 2` (7 tablas), todas con
    RLS tras restaurar, artefacto `backup-2026-10-05` (20.945 B, 35 d) con `.dump.age` + `.sha256` + `counts.txt`.
    Las flags de `pg_restore` de 3.15 son las del workflow (`--no-owner --no-privileges --exit-on-error` tras
    `DROP SCHEMA public CASCADE`). **No verificado:** descifrar y restaurar el artefacto con la clave privada (3.15).

- [x] **3.14 — Keep-alive y retirada del disparador temporal** — verificado en producción (2026-10-14)
  - Modelo: **Sonnet** — workflow.
  - Archivos: `.github/workflows/backup.yml`, `src/test/backupWorkflow.test.ts`.
  - Cambio: segundo `cron` (`'43 19 * * *'`) con un job que solo corre si
    `github.event.schedule == '43 19 * * *'`: `SELECT count(*)` sobre `invoice_claims` y `audit_events`
    con `backup_reader`, sin subir nada. Quitar el `push` temporal de 3.13.
  - Aceptación: test de forma (2 crons, keep-alive sin `upload-artifact`, sin `push`); gates.
  - Commit: `feat(ops): keep the free database awake with a daily read`
  - Depende de: 3.13.
  - **Avance (2026-10-04):** segundo `cron` + job `keep-alive` (solo `SELECT count(*)` de `invoice_claims` y
    `audit_events`, `verify-full`, sin subida) y job `backup` condicionado a `schedule != '43 19 * * *'`; `push`
    temporal retirado; test de forma ampliado (9 tests, `tsc` limpio). **Abierta:** 3.13 sigue sin ejecución en
    verde (falta `vars.BACKUP_AGE_RECIPIENT`) y, sin el `push`, el workflow solo se puede validar tras el merge a
    `main` (`workflow_dispatch`); el keep-alive no se ha ejecutado nunca.
  - **Actualización (2026-10-05):** 3.13 ya está en verde; el job `keep-alive` sigue **sin ejecutarse** (solo corre con el
    `schedule` de `43 19 * * *`; en la ejecución manual salió «skipped», como se diseñó). Abierta hasta su primera ejecución programada.
  - **Verificado (2026-10-14, historial de Actions vía MCP de GitHub, `backup.yml`):** el cron `43 19 * * *` corre **todos los días** y el job
    «Daily read (keeps the free database awake)» terminó en **éxito** las 6 veces desde el 2026-10-08 (runs 13, 15, 17, 19, 21 y 23: 8, 9, 10, 11, 12 y 13-oct, ~10 s
    c/u); en cada una el job de respaldo salió «skipped», como se diseñó (comprobado en el run 23). El respaldo de las 07:4x UTC también salió en éxito (runs 12, 14, 16, 18, 20 y 22).
    Cierra 3.14.

- [x] **3.15 — 👤 Notificaciones y simulacro de restauración** — (a) 2026-10-05, (b) 2026-10-14
  - Modelo: **Sonnet** — redacta el procedimiento; la ejecución es de Jean.
  - Archivos: `docs/RESTAURACION_T3.md` (nuevo) + este informe.
  - Cambio: procedimiento con las flags reales de 3.13: (1) descargar el artefacto de una ejecución;
    (2) `sha256sum -c`; (3) `age -d -i clave-respaldo.txt -o db.dump …dump.age`; (4)
    `docker run --rm -d --name restore-test -e POSTGRES_PASSWORD=test -p 55432:5432 postgres:17`; (5)
    `pg_restore` con las flags de 3.13; (6) conteos por tabla vs `counts.txt` del artefacto y
    `relrowsecurity`; (7) `docker rm -f restore-test` y borrar `db.dump`. Más el procedimiento de
    **desastre real** (proyecto Supabase nuevo en `us-east-2` → `pg_restore` por el pooler de sesión como
    `postgres` → re-correr los dos SQL de T3 → actualizar `DATABASE_URL`/`SUPABASE_DB_CA_CERT` en Vercel y
    `BACKUP_DATABASE_URL` en GitHub).
    Jean: tras el merge a `main`, deshabilitar y rehabilitar el workflow (notificaciones a su usuario,
    §7.2-B11), lanzar `workflow_dispatch` con `simulate_failure: true` y confirmar el correo, y hacer el
    simulacro con un artefacto real.
  - Aceptación: Jean registra aquí fecha, artefacto usado, conteos coincidentes y que recibió el correo
    de fallo; gates.
  - Commit: `docs: restore drill and failure notifications for the nightly backup`
  - Depende de: 3.13 y 3.14, y del merge a `main`.
  - **Avance (2026-10-04):** parte de redacción hecha: `docs/RESTAURACION_T3.md` (simulacro de 7 pasos con las flags
    de `backup.yml`, desastre real, y checklist de notificaciones). **Abierta, 👤 Jean:** (a) tras el merge y con 3.13
    en verde (falta `vars.BACKUP_AGE_RECIPIENT`), deshabilitar/rehabilitar el workflow, `simulate_failure: true` y
    confirmar el correo; (b) simulacro con un artefacto real. Registrar aquí: fecha, artefacto, conteos, correo.
    **No ejecutado ni verificado por mí:** ningún paso del procedimiento (no hay artefacto aún); el procedimiento de
    desastre (§2) usa `pg_restore -L` para omitir `CREATE SCHEMA public` y está marcado como no probado.
  - **Lo único que falta, 👤 Jean (2026-10-14):** hacer el simulacro (b) con un artefacto **reciente** (p. ej. `backup-2026-10-14`; el de 10-05 ya expiró o está por expirar según
    la retención de 35 d) siguiendo `docs/RESTAURACION_T3.md` §1 y pegar aquí: fecha, nombre del artefacto, «CONTEOS IGUALES» y la lista de tablas sin RLS (debe salir vacía).
    Requisitos: Docker, `age`, `psql`/`pg_restore` 17 y **`clave-respaldo.txt`** (sin ella no hay restauración posible: confirmar primero que la tiene). Tiempo estimado: ~30 min.
    En un PC Windows, correr los comandos dentro de WSL o de un contenedor; el procedimiento usa `sha256sum` y `age` de Linux.
  - **Actualización (2026-10-05):** (a) **hecho por Jean:** `workflow_dispatch` con `simulate_failure: true` sobre `main` y
    **el correo de fallo llegó** (confirmado por Jean). (b) **Pendiente 👤:** simulacro de restauración con el artefacto
    `backup-2026-10-05` y la clave privada; registrar aquí fecha y conteos.
  - **Hecho (b), Jean, 2026-10-14** (WSL Ubuntu + Docker Desktop; `psql`/`pg_restore` del contenedor `postgres:17`, sin instalar
    Postgres en el host): artefacto **`backup-2026-10-13`**; `sha256sum -c` → **OK**; `age -d` con la clave privada de Jean → `db.dump`
    de 37 KB (descifrar con éxito prueba que la clave corresponde a `BACKUP_AGE_RECIPIENT`); `DROP SCHEMA public CASCADE` +
    `pg_restore --no-owner --no-privileges --exit-on-error` → **RESTAURADO OK**; conteos vs `counts.txt` del mismo artefacto →
    **CONTEOS IGUALES**; tablas de `public` sin RLS → **ninguna**. Limpieza: contenedor borrado, `db.dump` y la copia de la clave
    con `shred -u`. Variante usada: los comandos de §1 vía `docker exec` (equivalentes; sin puerto publicado). **Cierra 3.15 y T3.**
    Riesgo residual anotado: la clave privada debe tener una segunda copia fuera del PC de Jean (si se pierde, ningún respaldo se abre).

- [x] **3.16 — Cierre de T3**
  - Modelo: **Sonnet** — documentación.
  - Cambio: tabla estilo §6.3b (`# | Estado | Dónde está en el código`) para D1–D10 de §7.1; §R;
    `PROJECT_STATE.md` (`### Resolved`: T-4 queda **mitigado**, no resuelto: el plan de pago sigue siendo
    decisión de la dueña); §H con lo que quede; reconfirmar los límites de §1.2 de los que depende T3
    (pausa, artefactos, minutos) con la doc del día.
  - Aceptación: cada D con evidencia en código o en una ejecución real (enlace a la ejecución del
    workflow; nunca «debería»); gates.
  - Commit: `docs: close task 3 (operation on free tiers)`
  - Depende de: 3.1–3.15.
  - **Avance (2026-10-04):** ejecutada como cierre **con excepción** (precedente T2/T4): 3.13–3.15 siguen abiertas, así
    que D10 y «Pausa» quedan ⏳ y D1 queda ⏳ por `reconciled`. Tabla en §7.4, `PROJECT_STATE.md`
    (`### Resolved — Tarea 3`, T-4 **mitigado**), §R y §H. Límites de §1.2 reconfirmados con búsqueda web (no con las
    páginas oficiales: el proxy bloquea `vercel.com`, `supabase.com` y `docs.github.com`) — ver §7.4.

**Resumen de modelos:** Opus 3.3, 3.4, 3.5, 3.6, 3.9, 3.10 · Sonnet 3.2, 3.7, 3.8, 3.11, 3.13, 3.14,
3.15, 3.16 · Haiku 3.1, 3.12. **Requieren a Jean:** 3.1, 3.12, 3.15 (y el merge a `main` para que
3.13–3.15 corran solos).

### 7.4 Cierre de T3 (2026-10-04, tras 3.16)

D1–D10 de §7.1 comprobados contra el código (no contra este informe):

| # | Estado | Dónde está en el código |
|---|---|---|
| D1 éxito sin hora/rol/reconciliación | ⚠️ **parcial** | `withAudit` + `describeInvoiceEmit`/`describeAnnulmentEmit`/`describePartialCreditNoteEmit` (3.3, 3.4) registran el evento de éxito con `persisted` (`src/mappers/auditEvent.ts`). **`reconciled` está permitido por el esquema (`auditEvent.ts:30`) pero ningún `describe*` lo rellena** (grep: solo aparece ahí) → «hubo reconciliación» no queda registrado. → §H |
| D2 4xx de factura borra el claim sin rastro | ✅ | `invoice.emit` `failed` (3.3, `src/services/withAudit.ts`, `describeInvoiceEmit`) |
| D3 4xx de NC total borra `last_error` | ✅ | `annulment.emit` `failed` (3.4, `src/app/api/credit-notes/route.ts`, `describeAnnulmentEmit`) |
| D4 4xx de NC parcial borra el claim | ✅ | `partial_credit_note.emit` `failed` (3.4, `src/app/api/partial-credit-notes/route.ts`, `describePartialCreditNoteEmit`) |
| D5 liberación admin sin rastro | ✅ | `RETURNING` + `*.admin_release` (3.5 `claim.admin_release`, `releaseClaimAsAdmin` + `describeInvoiceClaimRelease`; 3.6 `credit_note_claim.admin_release`, `releaseCreditNoteClaimAsAdmin` + `describeCreditNoteClaimRelease`) |
| D6 reparación sin rastro | ✅ | `history.repair` (3.8, `describeHistoryRepair`, `src/app/api/invoice-history/repair/route.ts`) |
| D7 configuración sin historial | ✅ | `config.*` (3.7) |
| D8 login sin historial | ✅ | `auth.login` + `auth.login_failed` agregado (3.9, `describeLogin`, `src/app/login/page.tsx`) |
| D9 credenciales en Vercel | n/a | fuera de la app (§7.1) |
| D10 sin respaldo / DDL fuera del repo | 🟡 **parcial** | `backup.yml` en verde: [run 37249133349](https://github.com/JeanC221/fact_elect_vet/actions/runs/37249133349) (dump cifrado con `age`, restore a `postgres:17` con conteos iguales y 7/7 tablas con RLS, artefacto 35 d); correo de fallo confirmado por Jean. **Abierto:** simulacro con la clave privada (`docs/RESTAURACION_T3.md`, no probado). El DDL de 5 de las 6 tablas sigue fuera del repo (el respaldo lo captura) |
| Pausa | ❌ **abierto** | keep-alive escrito (3.14), **nunca ejecutado**; umbral de pausa no publicado (§7.5) |

**Evidencia en ejecución real:** ninguna para D10 ni «Pausa». Para D1–D8, la evidencia es de código y tests (sin
ejecución contra BD/Siigo desde esta sesión). No se escribe «debería»: lo que no se ejecutó figura como abierto.

**Límites de §1.2 reconfirmados (2026-10-04, búsqueda web; las páginas oficiales no se pudieron abrir: el proxy bloquea
`vercel.com`, `supabase.com` y `docs.github.com`):**

| Límite | Resultado | Fuente |
|---|---|---|
| Pausa Supabase Free | ✅ coincide: pausa con poca actividad en **7 días**; «unas pocas consultas al día» bastan (no es un umbral oficial exacto); restaurable hasta 1 año | [Project Pausing](https://supabase.com/docs/guides/platform/free-project-pausing) |
| Backups Supabase Free | ✅ coincide: **ninguno** (ni PITR) | resultados de búsqueda de terceros |
| CPU activa Hobby | ✅ **4 CPU-h** | [Vercel limits](https://vercel.com/docs/limits) (extracto de búsqueda) |
| Logs Hobby | ✅ **1 h** | ídem |
| Cron Hobby | ⚠️ el extracto dice «2 cron jobs»; **«diario como máximo» no confirmado** (el extracto no lo cubre) | ídem |
| **Duración máxima de función Hobby** | ❌ **NO coincide con §1.2:** el extracto dice **10 s por defecto, configurable hasta 60 s**, no 300 s. Los 300 s de §1.2 dependen de **Fluid compute**, que sigue **sin confirmar en el dashboard** (§H 1.9). Si Fluid no está activo, `maxDuration = 300` en las 3 rutas de emisión no se respeta y todo el cálculo de T1 (§3.1.1) cae | ídem |
| Minutos de Actions (repo privado, Free) | 2.000 min/mes y 500 MB de artefactos (búsqueda). **Retención máxima de artefactos (400 d, 3.12) y regla de 60 días: no confirmadas** por esta vía | resultados de búsqueda |

**Excepciones (T3 no está «cerrada limpia»):** D10 y «Pausa» abiertos; D1 parcial; simulacro y correo de fallo sin hacer
(👤 Jean, 3.15); duración máxima de función sin confirmar (**riesgo alto**, ver §H). T-4 queda **mitigado, no resuelto**.

**Pendiente de Jean:** (1) crear `vars.BACKUP_AGE_RECIPIENT` como variable de **repositorio**; (2) tras el merge a
`main`, `workflow_dispatch` de `backup.yml` hasta tener una ejecución en verde y registrar aquí su enlace y los
conteos; (3) `simulate_failure: true` y confirmar el correo; (4) simulacro de restauración (`docs/RESTAURACION_T3.md`);
(5) confirmar Fluid compute en el dashboard de Vercel.

Verificado: 90 archivos / 2.200 tests, `tsc` 0, build exit 0.

---

### 7.5 Riesgos y abiertos

- **Umbral de pausa no publicado.** Respaldo + keep-alive = 2 contactos/día; Supabase no dice si basta.
  Mitigado por el correo de aviso (1 semana antes) y la reanudación ≤ 90 días; si alguna vez llega el
  aviso, subir la frecuencia del keep-alive.
- **Supavisor con rol propio sin probar.** Si el pooler rechaza `backup_reader`, la alternativa de usar
  `postgres` amplía el radio de un secreto filtrado a escritura total → **no** se cambia sin Jean.
- **Respaldo silenciosamente detenido** (workflow deshabilitado, cambio de visibilidad del repo a
  público → regla de 60 días, cuota de minutos agotada): no produce correo de fallo. Ver pregunta 2.
- **Una sola ubicación** (artefactos de GitHub): una cuenta de GitHub comprometida o borrada se lleva
  los respaldos. Ver pregunta 3.
- **Clave privada `age`:** perderla inutiliza todos los respaldos; filtrarla expone facturación
  (cifrado, no anonimizado). Dos copias offline; rotación = nuevo par + nueva variable (los respaldos
  viejos siguen necesitando la clave vieja).
- **`after()` y el `maxDuration`:** una emisión que agota los 300 s puede perder su evento; queda el
  `console.error` de la ruta (1 h). Aceptado.
- **El dueño de la tabla (`postgres`) puede desactivar el trigger de solo inserción.** Protege de bugs,
  no de quien tenga `DATABASE_URL`. Integridad fuerte (hash encadenado, copia externa) queda fuera.
- **`withAudit` lee el cuerpo dos veces** (`clone()`): coste despreciable con los tamaños actuales; si una
  ruta pasara a *streaming*, el envoltorio no aplica.
- **Volumen de `login_failed` bajo ataque:** acotado a ~0,7 MB/día/instancia por el agregado; la tabla
  `login_rate_limits` (preexistente) **no** está acotada → §H.
- **Vercel Hobby prohíbe uso comercial** (T-3): T3 no lo cambia. Un respaldo propio sí reduce el coste de
  migrar de plataforma si la dueña lo decide.

### 7.6 Preguntas para Jean

1. **Retención de `audit_events`.** ¿Cuánto tiempo? Opciones: (a) sin purga (≈ 9–27 MB/año, cabe >15 años);
   (b) 24 meses con purga manual anual (SQL ya escrito). Sin respuesta: (a), revisión de tamaño en cada
   cierre de tarea.
2. **Latido del respaldo.** Para detectar que el respaldo **dejó de correr** (no solo que falló):
   conceder a `backup_reader` `INSERT` (solo esa tabla, solo esas columnas) en `audit_events` para
   escribir `ops.backup` al terminar, y que el panel de Auditoría marque en rojo «último respaldo hace
   > 36 h». Coste: el rol deja de ser de solo lectura en una tabla. Sin respuesta: **no** se hace y Jean
   revisa la pestaña Actions una vez por semana.
3. **Segunda copia fuera de GitHub.** ¿Jean descarga el artefacto mensual (400 días) a un almacenamiento
   propio (disco cifrado / nube personal)? Sin respuesta: solo GitHub (riesgo de §7.5).
4. **¿Segundo destinatario `age` (la dueña)?** `age` cifra a varios destinatarios: la dueña podría
   restaurar sin Jean. Sin respuesta: solo la clave de Jean.

---

## 8. Tarea 6 — Reconciliación automática de claims huérfanos (desglose)

Primera del orden vigente tras T3 (§2). **Alcance:** un proceso idempotente que toma los claims de
`invoice_claims` que llevan más de N minutos en `pending`/`unknown` (y `annulling` sin motivo) y decide,
**solo con evidencia de Siigo**, entre: documento encontrado (→ `emitted`/`annulled` + fila de historial),
ausencia probada (→ liberación) o «sin decisión» (no se toca). Disparo por GitHub Actions (red de
seguridad) + al cargar la cola (horario de recepción) + botón admin. **Fuera:** `annulling` con
`last_error` (NC devuelta y no aceptada, 4.9) y `credit_note_claims` `unknown`/`rejected` con documento →
**T11** (reconsulta del estado DIAN por id, no por marca); la cola autoritativa (T5); identidad por
persona (T8: el actor es `system`/`admin`).

### 8.1 Diagnóstico (medido en el código y en la BD, 2026-10-05, `cf79e86`)

**A. Estados reales y transiciones de `invoice_claims`** (`src/services/invoiceClaims.ts`):

| Transición | Función (línea) | Guard SQL | ¿Toca `claimed_at`? |
|---|---|---|---|
| ∅/`annulled` → `pending` | `acquireInvoiceClaim` (137-161) | `ON CONFLICT … DO UPDATE … WHERE status = 'annulled'` (153) | sí (`now()`), guarda `idempotency_key` |
| `pending` → `emitted` | `markClaimEmitted` (320-328) | **ninguno** (`WHERE consultation_id = $1`; §H 4.2) | no |
| `pending` → `unknown` | `markClaimUnknown` (334-341) | **ninguno** | no |
| `pending` → ∅ (4xx) | `releaseInvoiceClaim` (348-350) | ninguno (`DELETE`) | — |
| `emitted` → `annulling` | `acquireAnnulmentClaim` (208-268) | `status = 'emitted' AND invoice_id = $2` (249) | **no** (solo `status`, `resolved_at = NULL`, `last_error = NULL`, 247-252) |
| `annulling` → `emitted` (4xx o NC ausente) | `releaseAnnulmentClaim` (306-313) | `status = 'annulling'` | no |
| `annulling` → `annulled` | `markClaimAnnulled` (360-369) vía `closeAnnulmentClaim` (431-440) | `status = 'annulling'` | no; `invoice_id` ← id de la NC |
| `annulling` + motivo (NC no `Accepted`) | `markAnnulmentUnconfirmed` (410-424) | `status = 'annulling'` | no |
| cualquiera ≠ `emitted` → ∅ (admin) | `releaseClaimAsAdmin` (489-502) | `status <> 'emitted'` | — |

**B. 🔴 Hallazgo crítico (medido en la BD de producción vía MCP, solo metadatos):** el `CHECK` real es
`invoice_claims_status_check: CHECK (status = ANY (ARRAY['pending','emitted','unknown','annulled']))`.
**No incluye `annulling`.** Toda anulación completa (C-10/T12) hace `UPDATE … SET status = 'annulling'`
(`invoiceClaims.ts:247-252`) → violación del `CHECK` → la transacción de `acquireAnnulmentClaim` hace
ROLLBACK y lanza **antes** de Siigo. Dirección segura (no se envía NC, el claim sigue `emitted`), pero
**la anulación completa no funciona en producción** y ningún test lo ve (BD simulada). No se había
detectado: hoy hay 4 claims, todos `emitted`, 0 anulaciones. 4.9 ya sospechaba «un `CHECK` sobre `status`
rompería en producción» sin medirlo. **Se corrige en 6.1/6.2 (DDL de Jean) y es independiente de T6:
debe ir antes de cualquier anulación real.** Esquema medido: 7 columnas
(`consultation_id` PK, `status` default `'pending'`, `invoice_id`, `idempotency_key` **NOT NULL**,
`claimed_at` default `now()`, `resolved_at`, `last_error`); sin otros índices. `credit_note_claims` sin
`CHECK` de estado (solo `amount_cents > 0`). `audit_events` existe con `actor_role` ∈
`admin/employee/anonymous/system` y **0 filas** (la auditoría de T3 aún no se ha ejercido en producción).

**C. Qué hace hoy la reconciliación por marca (solo dentro de la petición de emisión):**
- Marca por **intento**: `emissionKey` = `X-Idempotency-Key` del cliente o generado (`invoices/route.ts:384`),
  validado (`:396`); `marker = FEV:<emissionKey>` (`:403`, `invoiceReconciliation.ts:35-37`) va en
  `observations` (`:404`). El **mismo** `emissionKey` se guarda en el claim (`acquireInvoiceClaim(…, emissionKey)`,
  `:449`). El reintento interno usa Idempotency-Key **nueva** pero la **misma** marca (`:480`). ⇒ La marca de
  cualquier claim es reconstruible desde la BD (`idempotency_key` NOT NULL, medido).
- Tras un fallo ambiguo: `sleep(2 s)` + `reconcileInvoice` (`:461-462`); encontrada → `emitted` + fila
  (`:465`); ausente → **un** reintento (`:476-480`); el fallo de la verificación → `unknown` (`:538-549`).
- `findInvoiceByMarker` (`invoiceReconciliation.ts:223-261`): ventana **relativa a ahora**
  `created_start = ayer`, `created_end = mañana` (`:233-235`, `colombiaDate` `:99-102`); máx. 5 páginas × 100
  (`:104`); > 1 coincidencia → `AmbiguousReconciliationError` (`:252`); sin coincidencia y última página llena →
  `ReconciliationTruncatedError` (`:257-259`); toda respuesta no-2xx o malformada **lanza** (`:188-194`).
  ⇒ **No sirve tal cual para un huérfano de > 1 día:** la ventana ya no lo cubre y devolvería «ausente» falso.
- NC total: `findCreditNoteByInvoice` (`creditNoteReconciliation.ts:97-139`), sin marca, por `invoice.id`
  (`:129-131`), misma ventana relativa a ahora (`:107-109`). Una factura con NC parciales previas en Siigo
  (rechazadas o de un claim `annulled`) da > 1 coincidencia → ambigua.
- NC parcial: **sin reconciliación** a propósito (`partial-credit-notes/route.ts:209-219`, «a match would be a
  guess»); su marca `NC Provet #<id>` (`:145`) no es única por intento.
- **Ningún proceso fuera de la petición** vuelve a mirar un `pending`/`unknown`/`annulling`: hoy solo
  `releaseClaimAsAdmin` (a ciegas) o el panel de Emisiones Bloqueadas / `stale-pending` (2.18, solo lectura).

**D. 🔴 Hallazgo nuevo — un 4xx de la verificación libera el claim de una factura que pudo crearse.**
`fetchListPage`/`getInvoiceBody` lanzan `SiigoApiError("default", …, res.status)` con el **status del GET**
(`invoiceReconciliation.ts:188-190`, `:322-324`). `reconcileWithinBudget` solo captura
`ReconciliationBudgetExhaustedError` (`invoices/route.ts:149`) y relanza el resto al `catch` exterior, donde
`provablyCreatedNothing(err)` (`:215-219`) mira **ese** status: un 429 (cupo agotado), 401 (token) o 404 del
**GET de verificación** tras un POST ambiguo ⇒ `releaseInvoiceClaim` (`:541-542`) ⇒ consulta re-facturable con
la factura posiblemente timbrada. Sin test (los de `route.test.ts:663-704` usan errores sin status). La NC total
no lo sufre (`credit-notes/route.ts:240-252` marca `claimResolved` antes de relanzar). **T6 lo agrava:** el
reconciliador consume cupo de Siigo y sube la probabilidad de un 429 en la verificación de una emisión en vivo.
→ microtarea 6.3, antes de cualquier código que gaste cupo.

**E. Escritura claim + historial (T4) que el reconciliador debe reutilizar, no copiar.**
- `writeInTransaction` (`invoiceHistoryStore.ts:157-192`): BEGIN → transición + `insertHistoryRow`
  (`ON CONFLICT (invoice_id) DO NOTHING`, `:107`) → COMMIT; fallo → ROLLBACK + *fallback* de solo claim;
  nunca lanza; `persisted:false` si la fila no quedó. `recordInvoiceEmission` (`:209`) **exige el payload y el
  snapshot de la petición**, que el reconciliador no tiene.
- La reparación (4.7, `invoiceHistoryRepair.ts`) ya resuelve «documento confirmado sin payload»:
  `readFromSiigo` (`:202`) = 1 GET de `fetchInvoiceSource` → fila con `formSnapshot`/`patientName` `null` y
  `paymentMethod` por `historyPaymentMethod(undefined, …)`; `writeRow` (`:271`) re-bloquea el claim
  (`claimStillConfirms`, `:248`, `FOR UPDATE`) antes de insertar. Hoy rechaza `pending`/`unknown`/`annulling`
  como `not_repairable` («T6», `:155-165`). ⇒ El reconciliador = esa misma lectura + **transición guardada** +
  `insertHistoryRow` en una transacción.
- `persisted:false` deja el claim `emitted` (huérfano 3a) o, si también falla el *fallback*, **`pending` con el
  documento creado** (§6.2-A.2): ese `pending` es exactamente el que T6 cierra como `emitted`.

**F. Límites que acotan el diseño.**

| Límite | Valor | Fuente |
|---|---|---|
| Siigo producción / sandbox | **100 / 10 req/min por empresa**; 429 `requests_limit` | `API_SIIGO_REFERENCIA_COMPLETA.md:96-101` [DOC] |
| Bloqueo Siigo | > 80 % de errores en 7 días | `…REFERENCIA…:111-115` [DOC] |
| Creación de comprobantes | media < 2 s; Siigo recomienda timeouts ≥ 120 s | `…REFERENCIA…:104-108` [DOC] |
| Filtro del listado | `created_start/_end` = fecha de **creación**; fecha sin hora = `T00:00:00` | `…REFERENCIA…:537-544` [DOC]; zona de `metadata.created` **sin medir** (`EVIDENCIA_APIS.md` §1.4) |
| Listado | sin `stamp`; `observations` nullable | `EVIDENCIA_APIS.md` §1.4 [OBS] |
| Sandbox | **compartido entre empresas** → listados con documentos ajenos (más páginas, truncado probable) | `EVIDENCIA_APIS.md` §1.6 [OBS] |
| Función | `maxDuration = 300` (`invoices/route.ts:44`), `REQUEST_BUDGET_MS = 280_000` (`httpTimeout.ts:57`); **300 s solo con Fluid**, sin confirmar (§7.4: 60 s sin Fluid) | T1, §H |
| Cola | `consultations/route.ts:24` `maxDuration = 80`, sondeo 20 s/dispositivo; regla T5: el cruce con claims va **fuera** de la caché (`:34-38`) | T2 |
| Auth | `proxy.ts:102-120`: todo lo que no sea `/login` exige cookie de sesión → **401** sin ella | — |
| Auditoría | `withAudit` descarta `anonymous` (`withAudit.ts:104`) → una llamada sin sesión **no** deja evento por ese camino | T3 |
| GitHub Actions (privado, Free) | 2.000 min/mes; cada job se cobra **redondeado al minuto**; `schedule` solo desde `main` | §7.2-B8/B10 |
| Workflow existente | `backup.yml`: 2 crons (`17 7`, `43 19`), `permissions: contents: read`, `concurrency: nightly-backup` | `.github/workflows/backup.yml:7-25` |

**G. ¿Cuándo es seguro liberar un `pending`? — la regla y su evidencia.**

Liberar = el siguiente intento emite con **otra** marca y **otra** Idempotency-Key: si el documento viejo
existiera, habría dos facturas DIAN. Por eso «ausente» exige **todas** estas premisas, cada una con fuente:

| # | Premisa | Evidencia | Si falla |
|---|---|---|---|
| P1 | La marca identifica el intento | `idempotency_key` NOT NULL (medido) = `emissionKey` del POST (`route.ts:384,449`), 30 hexadecimales de un UUID v4 por intento (`siigoApi.ts:22-24`, `page.tsx:380`) | — |
| P2 | Siigo devuelve `observations` en el listado y no la recorta | [OBS] `invoiceReconciliation.ts:17-20`; límite 4.000 caracteres [DOC] `…REFERENCIA…:360`; la marca va en una cadena de ~70 | falso «ausente» → por eso P5/P6 |
| P3 | Ningún POST de ese intento sigue vivo de nuestro lado | la lambda muere a los ≤ 300 s (`maxDuration`); timeout del POST ≤ 120 s | se exige edad ≥ N = **15 min** (3 × 300 s) desde el **inicio del intento** |
| P4 | Siigo no crea el documento minutos después de recibirlo | **No documentado** ni medido; Siigo solo habla de picos > 120 s | riesgo residual → P6 + liberación automática **apagada por defecto** |
| P5 | El listado está **completo** en la ventana | ventana anclada al intento: `[fecha(inicio) − 1 d, fecha(inicio) + 2 d]` (cubre la zona horaria sin medir); todas las páginas 2xx y válidas; última página no llena (`ReconciliationTruncatedError` si no) | cualquier error/truncado = **sin decisión** |
| P6 | La ausencia es estable | **dos** escaneos completos sin la marca, separados ≥ 10 min, con el claim **idéntico** (estado + `idempotency_key` + inicio del intento) bajo `FOR UPDATE` | se reinicia el conteo |

**Regla:** encontrado 1 → cerrar como documento (siempre automático: riesgo fiscal cero). Encontrado > 1 →
`unknown` con motivo (nunca se elige). Ausente con P3–P6 → **«ausencia probada»**: se libera solo si
`RECONCILE_AUTO_RELEASE=on`; si no, queda marcada y el admin libera con la evidencia a la vista. Cualquier
otra cosa → no se toca (solo `reconcile_checked_at`). **Nunca** se decide «ausente» por un error, un 4xx,
un timeout o el presupuesto agotado (lección de D).

**Por qué hace falta DDL:** (1) el `CHECK` sin `annulling` (B); (2) `annulling` **no registra cuándo empezó**
(`acquireAnnulmentClaim` no toca `claimed_at`, A): con `claimed_at` (la emisión, quizá de hace meses) toda
anulación en curso parecería «vieja» y el reconciliador podría liberarla mientras su POST sigue vivo;
(3) P6 necesita guardar el primer «ausente» y el conteo; (4) dos instancias no deben escanear el mismo claim
a la vez (cupo). Sin DDL solo cabría «encontrado → cerrar», que no cumple el objetivo de §2.

### 8.2 Diseño

**A. DDL (`docs/SQL_T6_reconciliacion.sql`, idempotente, lo corre Jean).**
1. **Urgente, independiente de T6:** `ALTER TABLE invoice_claims DROP CONSTRAINT IF EXISTS invoice_claims_status_check, ADD CONSTRAINT invoice_claims_status_check CHECK (status IN ('pending','emitted','unknown','annulling','annulled'))`.
2. Columnas: `attempt_started_at timestamptz NOT NULL DEFAULT now()` (backfill `= claimed_at`),
   `reconcile_checked_at timestamptz`, `reconcile_absent_count smallint NOT NULL DEFAULT 0`,
   `reconcile_first_absent_at timestamptz`. Índice parcial `(attempt_started_at) WHERE status IN ('pending','unknown','annulling')`.
3. Verificación V1–V4 (columnas, `CHECK`, índice, conteos por estado). Sin datos personales.
4. Test de forma `src/test/invoiceClaimsSchema.test.ts`: el `CHECK` del SQL contiene **cada** valor de
   `InvoiceClaimStatus` (patrón de `vercelSecurityHeaders.test.ts`). Evita que vuelva a pasar B.

**B. Identidad del intento y lease (sin tabla nueva).**
- `acquireInvoiceClaim` y `acquireAnnulmentClaim` fijan `attempt_started_at = now()` y ponen a cero
  `reconcile_*` en el **mismo** `UPDATE`/`INSERT` que ya hacen (no añaden consultas).
- Identidad = (`status`, `idempotency_key`, `attempt_started_at`). Toda escritura del reconciliador va en una
  transacción que relee la fila `FOR UPDATE` y aborta con `claim_changed` si la identidad cambió.
- **Lease atómico por fila:** `UPDATE invoice_claims SET reconcile_checked_at = now() WHERE consultation_id = ANY($1)
  AND (reconcile_checked_at IS NULL OR reconcile_checked_at < now() - interval '5 minutes') RETURNING …` → dos
  instancias (cron + cola + admin) nunca escanean el mismo claim en la misma ventana de 5 min.

**C. Algoritmo de una pasada (`runClaimReconciliation({ trigger, deadline, maxSiigoRequests })`).**
1. Candidatos: `pending`/`unknown` y `annulling` **sin** `last_error`, con `attempt_started_at < now() − N`
   (`RECONCILE_MIN_AGE_MINUTES`, por defecto 15, **mínimo forzado 10**), orden por `reconcile_checked_at NULLS FIRST`,
   límite 10 → lease (B).
2. Sin candidatos → `ok` sin tocar Siigo (1 consulta de BD; sirve además de contacto diario para la pausa de Supabase).
3. Token de Siigo (caché por instancia, `siigoAuth.ts:37`).
4. **Facturas — un solo escaneo para todos:** unión de ventanas P5 (si abarca > 7 días, se parte por claim);
   `scanInvoiceMarkers(markers, ventana)` recorre las páginas **una vez** y devuelve `marker → coincidencias`, con el
   mismo criterio de truncado/ambigüedad por marca. Cada coincidencia única → 1 GET de detalle.
5. **NC total:** por claim, `findCreditNoteByInvoice(invoice_id, ventana)` **excluyendo** los
   `siigo_credit_note_id` de `credit_note_claims` de esa factura (NC parciales conocidas); 1 → detalle.
6. Decisión pura (tabla de 8.2-D) → escritura en transacción (B) + evento de auditoría (F).
7. Presupuesto: deadline de la petición; no se empieza un claim si quedan < 70 s (1 página + detalle + BD);
   tope de peticiones a Siigo por pasada (`maxSiigoRequests`): **12 en producción** (12 % de 100/min), **4 en
   sandbox** (`credentials_config.mode`); la primera respuesta no-2xx **corta la pasada** (no alimenta el 80 % de errores).

**D. Tabla de decisión (`src/mappers/claimReconciliation.ts`, pura).**

| Claim | Resultado del escaneo | Acción | `code` de auditoría |
|---|---|---|---|
| `pending`/`unknown` | 1 coincidencia + detalle OK | → `emitted` (guard de identidad) + `insertHistoryRow` (fila como la reparación, snapshot `null`), una transacción | `emitted` |
| `pending`/`unknown` | > 1 | → `unknown` con `last_error` «N facturas con la marca …; anule la sobrante» | `ambiguous` |
| `pending`/`unknown` | 0, completo, 1.ª vez (o < 10 min de la 1.ª) | `reconcile_absent_count++`, `reconcile_first_absent_at ??= now()` | `absent` |
| `pending`/`unknown` | 0, completo, ≥ 2.ª vez y ≥ 10 min desde la 1.ª | auto-release on → `DELETE` guardado; off → sin cambio (el panel muestra «ausencia probada») | `released` / `absent_proven` |
| `annulling` sin motivo | 1 NC + detalle OK | `closeAnnulmentClaim` (`Accepted` → `annulled`; si no → motivo de 4.9) + filas como `recordAnnulment` (NC + original `Annulled` si procede) | `annulled` / `annulment_unconfirmed` |
| `annulling` sin motivo | > 1 tras excluir parciales | sin cambio de estado | `ambiguous` |
| `annulling` sin motivo | 0 probado (P5–P6) | auto-release on → `releaseAnnulmentClaim` (→ `emitted`, factura vigente); off → marcado | `annulment_released` / `absent_proven` |
| cualquiera | truncado, timeout, no-2xx, presupuesto, `claim_changed` | nada (solo `reconcile_checked_at`) | `truncated` / `error` / `claim_changed` |
| `annulling` con motivo, `credit_note_claims` | — | **no candidatos** (T11) | — |

Encontrar un documento `Rejected`/`Draft` sigue siendo `emitted` (existe en Siigo), igual que la ruta; el
estado DIAN es T11.

**E. Endpoint y autenticación.**
- `POST /api/claims/reconcile` (`maxDuration = 300`, deadline `REQUEST_BUDGET_MS`). Dos formas de entrar:
  1. **Máquina:** `Authorization: Bearer <CRON_SECRET>` (mismo nombre que usa Vercel Cron, por si algún día se
     migra). Comparación de SHA-256 con `timingSafeEqual`; secreto ausente o < 32 caracteres → **503 fail-closed**;
     distinto → 401. Actor `system`.
  2. **Admin:** sesión con `admin` (botón del panel). Actor `admin`. Empleado → 403.
- `proxy.ts`: excepción **de ruta exacta + método** (`/api/claims/reconcile`, `POST`) que deja pasar sin cookie
  **solo si** trae cabecera `Bearer`; la verificación la hace el handler. Sin `Bearer`, regla admin normal.
  Cualquier otra ruta sigue igual (test en `proxy.test.ts`).
- **Radio de un secreto filtrado:** solo dispara reconciliaciones (idempotentes, con lease) → gasto de cupo de
  Siigo acotado por el tope por pasada y por un *throttle* global (si hubo pasada hace < 2 min → 200 `throttled`
  sin Siigo). No libera nada que no cumpla P3–P6, no lee datos, la respuesta solo trae conteos y códigos.
- GitHub guarda **solo** `CRON_SECRET` y la URL de producción; ninguna credencial de Siigo/Provet/BD.

**F. Workflow (`.github/workflows/reconcile-claims.yml`, separado de `backup.yml`).**
- `schedule: '23 * * * *'` (cada hora, minuto impar) + `workflow_dispatch`; `permissions: contents: read`;
  `concurrency: reconcile-claims`; `timeout-minutes: 6`; un paso `curl -fsS --max-time 300 -X POST
  -H "Authorization: Bearer $CRON_SECRET" "$APP_BASE_URL/api/claims/reconcile"`; falla si HTTP ≠ 2xx → correo
  (mismo mecanismo y paso de «deshabilitar/rehabilitar» que §7.2-B11).
- Coste: ~720 jobs × 1 min = **~720 min/mes** de 2.000 (el respaldo ~2 jobs/día). Va aparte de `backup.yml`
  porque usa otro secreto y otro destino (HTTPS a Vercel, no Postgres) y no debe compartir su `concurrency`.
- **Latido:** cada pasada escribe `ops.reconcile_run`; el panel avisa si la última tiene > 3 h (detecta un cron
  que dejó de correr, el hueco de §7.6-2 para este proceso).

**G. Disparo al cargar la cola.** En `GET /api/consultations`, **después** de responder (`after()`, fuera de
`queueReadCache`, regla T5 `:34-38`): *throttle* por instancia (≤ 1 vez / 5 min) → `runClaimReconciliation` con
`trigger: "queue"`, presupuesto propio de 40 s y máx. 1 claim. El lease (B) evita duplicar con el cron. La
respuesta de la cola no cambia (T5 decidirá cómo mostrar el estado).

**H. Auditoría y panel.**
- Eventos nuevos en `auditEvent.ts` (lista blanca `.strict()`): `claim.reconcile` (`consultation_id`,
  `document_id` encontrado, `code` de 8.2-D, `outcome`: `ok` en `emitted`/`annulled`/`released`, `uncertain` en el
  resto; `detail`: `previousStatus`, `absentCount`, `trigger`, `persisted`) y `ops.reconcile_run` (`detail`:
  `trigger`, `candidates`, `decided`, `siigoRequests`). Se escriben con `writeAuditEvent` directo (no `withAudit`:
  sin sesión sería `anonymous` y se descarta, F). Nunca dentro de la transacción del claim.
- `InvoiceClaimsPanel`: columnas «Último chequeo», «Ausente N veces desde …», etiqueta «Ausencia probada —
  liberación segura» y botón «Reconciliar ahora»; la liberación manual de un claim con `absent_count = 0` muestra
  aviso reforzado.

**I. Interacciones.**
- **`unknown`:** misma regla que `pending` (ambos = POST ambiguo). Si `last_error` ya dice «la factura SÍ existe
  (id X)» (`route.ts:157`), el escaneo la encuentra igual.
- **`annulling`:** solo sin motivo y con `attempt_started_at` (nuevo); con motivo → T11 (§H 4.9).
- **T12:** la NC total se ancla al `invoice_id` del claim (vínculo 12.2); `releaseAnnulmentClaim` deja la factura
  `emitted`, como hoy tras un 4xx. **No** se cambia en T6 la liberación inmediata de la ruta tras «NC ausente» (§H
  1.6): cambiarla obligaría a otro subestado; se registra en riesgos.
- **T4:** la fila se escribe con `insertHistoryRow` (`DO NOTHING`); si luego aparece como huérfano 3a, la
  reparación ya existente la cubre.
- **T3:** actor `system`/`admin`; `audit_events` admite ambos (medido).
- **T5:** consume `reconcile_*` y el estado; T6 no toca la forma de la respuesta de la cola.
- **§H (4.2) `markClaimEmitted` sin guard:** el reconciliador **no** lo usa; usa transiciones con guard de identidad.

### 8.3 Microtareas

Orden = numeración. 👤 = requiere a Jean. Cada commit deja los 3 gates en verde. **Ningún código que lea las
columnas nuevas se despliega antes de 6.2.** 6.3 es independiente y puede ir primero.

- [x] **6.1 — SQL de T6 (CHECK de `annulling` + columnas) y test de forma**
  - Modelo: **Opus** — esquema de BD y estados de `invoice_claims`. Salvaguarda: `/code-review high`.
  - Archivos: `docs/SQL_T6_reconciliacion.sql` (nuevo), `src/test/invoiceClaimsSchema.test.ts` (nuevo).
  - Cambio: §8.2-A (parte 1 separada y ejecutable sola, con su V1); test que exige cada `InvoiceClaimStatus` en el `CHECK`.
  - Aceptación: script idempotente (dos ejecuciones = mismo resultado, por lectura); el test falla si se quita
    `annulling` del SQL; gates.
  - Commit: `feat(db): T6 SQL — allow annulling in the claims CHECK and add reconciliation columns`
  - Depende de: —.
  - **Hecho (2026-10-05):** 2 transacciones (parte 1 sola = CHECK + V1). Parte 2: columna sin `DEFAULT` → backfill
    `= claimed_at` solo donde `IS NULL` → `SET DEFAULT now()` + `NOT NULL` (con `DEFAULT now()` al crearla las filas
    viejas tomarían la hora del script; sin el guard una 2.ª ejecución pisaría intentos vivos). Aborta antes del
    backfill si hay un `annulling` sin inicio (§H 6.1). `lock_timeout = 5s` en ambas. **Probado en Postgres 16
    local** con el DDL de `scripts/verificar-lock-nc.ts` + el CHECK medido: parte 1 sola admite `annulling`;
    script completo ×2 → V1–V4 idénticos (solo `NOTICE … skipping`), un `attempt_started_at` escrito entre
    ejecuciones no se pisa; caso de aborto → `ERROR` y 0 columnas nuevas (ROLLBACK). Test: 9 casos; mutaciones
    (quitar `annulling` del SQL, quitarlo del tipo → tsc, quitar el guard `IS NULL`, quitar el `DO`, mover
    `lock_timeout`, añadir `UPDATE invoices`) rompen ≥ 1 cada una.

- [x] **6.2 — 👤 Jean corre el SQL y se registra el resultado**
  - Modelo: **Haiku** — solo registro.
  - Archivos: este informe.
  - Cambio: Jean corre la **parte 1 de inmediato** (desbloquea las anulaciones, §8.1-B) y la parte 2; pega V1–V4.
  - Aceptación: `CHECK` con 5 estados; 4 columnas; índice; `attempt_started_at` = `claimed_at` en filas viejas.
  - Commit: `docs: record T6 SQL verification`
  - Depende de: 6.1.
  - **Hecho (2026-10-05):** el SQL de `docs/SQL_T6_reconciliacion.sql` se aplicó a producción (proyecto Supabase
    `fact-elect-vet`, `ulnjhviyjcexuvddfepq`) vía MCP de Supabase, por petición de Jean, en dos transacciones.
    - **Antes:** 4 claims `emitted`; CHECK con 4 estados (sin `annulling`) — coincide con lo medido en §8.1-B.
    - **V1:** `invoice_claims_status_check` = `status = ANY (ARRAY['pending','emitted','unknown','annulling','annulled'])` (5 estados).
    - **V2:** 11 columnas; `attempt_started_at timestamptz NOT NULL DEFAULT now()`, `reconcile_checked_at` (YES),
      `reconcile_absent_count smallint NOT NULL DEFAULT 0`, `reconcile_first_absent_at` (YES).
    - **V3:** `invoice_claims_reconcile_idx` parcial sobre `attempt_started_at WHERE status IN ('pending','unknown','annulling')`
      (más `invoice_claims_pkey`).
    - **V4:** `emitted`: 4 filas, `difiere = 0`, `con_chequeo = 0`, `ausentes = 0`. Sin filas `annulling` ni `pending`/`unknown`
      → nada que anotar para §H 6.1.
    - Parte 1 ya activa: las anulaciones completas dejan de fallar por el CHECK. 6.5+ puede desplegarse.

- [x] **6.3 — Un error de la verificación nunca libera el claim (§8.1-D)**
  - Modelo: **Opus** — liberación de claims e Idempotency. Salvaguarda: `/code-review high`.
  - Archivos: `src/app/api/invoices/route.ts` + `route.test.ts`.
  - Cambio: `reconcileWithinBudget` envuelve **todo** error de la verificación en un error propio sin status
    (`EmissionUnverifiedError`, conserva el mensaje y el error del POST) → `markClaimUnknown`, nunca
    `releaseInvoiceClaim`.
  - Aceptación: GET de verificación con 429/401/404 → claim `unknown`, 0 `DELETE`; `AmbiguousReconciliationError`/
    truncado siguen con su 409; mutación: volver a relanzar el original rompe ≥ 3 tests; gates.
  - Commit: `fix(invoices): never release the claim when the verification lookup fails`
  - Depende de: —.
  - **Hecho (2026-10-05):** `reconcileWithinBudget` deja pasar solo `AmbiguousReconciliationError`/
    `ReconciliationTruncatedError` (409) y `ReconciliationBudgetExhaustedError` (504); todo lo demás →
    `EmissionUnverifiedError` (sin status, no `SiigoApiError`) → 502 `emission_unverified`, claim `unknown`. Mensaje =
    `last_error`: error del POST primero (corte de 500), consejo al final. **Además (review):** (1) la decisión de liberar
    se toma donde Siigo rechaza el POST (`postRefused`), no re-derivada del error que llega al `catch`; (2)
    `reconcileInvoice` envuelve un fallo del GET de detalle tras encontrar la marca en `InvoiceDetailUnreadableError`
    (`invoiceReconciliation.ts`, fuera de los archivos listados) para que el id llegue al mensaje («SÍ existe … NO la
    reemita»), como ya hacía la rama de presupuesto; (3) `emission_unverified` en `errorTranslator.ts` (`retryable:
    false`) y en `INVOICE_EMIT_CODE_OUTCOMES` (502 → `uncertain`). Tests: GET 429/401/404 tras POST #1 y #2, C-5 + 404,
    marca encontrada + detalle 404, error no-Siigo, POST largo; 4 en `invoiceReconciliation.test.ts`. Mutación: relanzar
    el original rompe 20 tests; no envolver el detalle rompe 4. `postRefused` solo (con el envoltorio) no rompe ninguno:
    capa redundante sin camino alcanzable hoy. Gates: 91 archivos / 2.234 tests, `tsc` 0, build exit 0.

- [x] **6.4 — Búsqueda en Siigo con ventana explícita y escaneo por lotes**
  - Modelo: **Opus** — reconciliación. Salvaguarda: `/code-review high`.
  - Archivos: `src/services/invoiceReconciliation.ts`, `src/services/creditNoteReconciliation.ts` + tests.
  - Cambio: `window?: { start: string; end: string }` opcional en `findInvoiceByMarker`/`findCreditNoteByInvoice`
    (sin él, igual que hoy); `reconcileWindow(attemptStartedAt)` (P5); `scanInvoiceMarkers(markers, window, …)`
    (una pasada, mapa marca → coincidencias, truncado por pasada); `findCreditNoteByInvoice` con `excludeIds`.
  - Aceptación: claim de hace 10 días → URL con su ventana, no la de hoy; 3 marcas en 2 páginas → 2 GET; truncado
    sin coincidencias → error; coincidencia vista + presupuesto agotado → se devuelve (regla 1.10); llamadores
    actuales sin cambios de comportamiento; gates.
  - Commit: `feat(reconciliation): attempt-anchored search window and batched marker scan`
  - Depende de: —.
  - **Hecho (2026-10-05):** `ReconcileWindow` + `reconcileWindow(Date)` = `[fecha COT − 1 d, + 2 d]`; `windowQuery`
    (compartida con NC; sin ventana = ayer → mañana, igual que antes) rechaza fecha imposible, invertida o con
    hora **antes** de cualquier GET. `scanInvoiceMarkers(markers, window, token, partner, deadline?, maxPages ≤ 5)`
    → `{ matches: Map<marca, coincidencias>, incomplete?, requests }`: truncado y presupuesto agotado se guardan
    por pasada (`incomplete`), cualquier otro fallo lanza; `resolveMarker(scan, marca)` = 1 → la coincidencia,
    > 1 → `AmbiguousReconciliationError`, 0 → `null` **solo** con listado completo (si no, lanza `incomplete`);
    marca no escaneada → error. `findInvoiceByMarker(…, window?)` = escaneo de 1 marca (mismo comportamiento).
    `findCreditNoteByInvoice(…, deadline?, { window?, excludeIds? })`; el truncado se juzga sobre la página
    cruda (excluir no lo oculta). **Además (review):** coincidencia por **token completo** `FEV:<clave>`, no por
    subcadena (la clave del cliente admite 1–30 alfanuméricos: `FEV:abc` es prefijo de `FEV:abcdef` → el
    escaneo cerraría un claim con la factura de otro); marcas fuera de esa forma se rechazan. Mutaciones:
    ignorar `window` rompe 7, no lanzar `incomplete` 7, quitar el truncado 4, ignorar `excludeIds` 3.

- [x] **6.5 — Almacén de reconciliación: candidatos, lease y transiciones guardadas**
  - Modelo: **Opus** — estados de `invoice_claims` en transacción. Salvaguarda: `/code-review high`.
  - Archivos: `src/services/invoiceClaims.ts` (acquire* fijan `attempt_started_at` y ponen a cero `reconcile_*`),
    `src/services/claimReconciliationStore.ts` (nuevo) + tests.
  - Cambio: `leaseCandidates(minAgeMin, limit)`, `recordCheck`/`recordAbsent`, `closeFoundInvoice(client, identity,
    invoiceId)`, `releaseIfProven(identity)`, `releaseAnnulmentIfProven(identity)`, `markAmbiguous(identity, n)`;
    todas releen `FOR UPDATE` y comparan identidad (§8.2-B).
  - Aceptación: dos leases concurrentes → uno vacío; identidad cambiada → `claim_changed` sin escribir; re-claim de
    `annulled` y nueva anulación ponen `reconcile_*` a cero; `annulling` con motivo nunca es candidato; mutación:
    quitar el guard de identidad rompe tests; gates.
  - Commit: `feat(claims): reconciliation store with lease and identity-guarded transitions`
  - Depende de: 6.2 (columnas en producción antes de desplegar).
  - **Hecho (2026-10-05):** `acquireInvoiceClaim` (rama `DO UPDATE`) fija `attempt_started_at = now()` junto a
    `claimed_at = now()` (mismo valor → inicio fiable) y `acquireAnnulmentClaim` fija `attempt_started_at = now()`
    sin tocar `claimed_at`; ambos ponen `reconcile_*` a cero en la **misma** sentencia (el `INSERT` lo toma de los
    `DEFAULT`). `claimReconciliationStore.ts`:
    - **Identidad** = (`status`, `idempotency_key`, `invoice_id`, `attempt_started_at` en **µs calculados por
      Postgres**, `bigint` como texto: un `Date` solo guarda ms y nunca compararía igual) + `annulling` sin
      `last_error`. Doble guarda: `lockClaimIdentity` (`SELECT … FOR UPDATE` + comparación) **y** la misma identidad
      en el `WHERE` de cada escritura (atómica aunque `closeFoundInvoice` reciba un cliente fuera de transacción).
    - `leaseCandidates(minAgeMin, limit)`: un `UPDATE … FROM (SELECT … ORDER BY reconcile_checked_at NULLS FIRST
      LIMIT … FOR UPDATE SKIP LOCKED) … RETURNING`, con la elegibilidad (estado, edad, lease de 5 min) repetida en la
      fila exterior; edad mínima forzada a 10, lote ≤ 10. Devuelve `attemptStartReliable` (regla §H 6.1, calculada en
      SQL a µs).
    - `recordCheck`, `recordAbsent` (inicio no fiable → `unreliable_start`, solo `reconcile_checked_at`),
      `closeFoundInvoice(client, …)` (en la transacción del llamador), `markAmbiguous` (`pending`/`unknown` →
      `unknown` con «Siigo tiene N facturas con la marca FEV:…», conserva el `last_error` previo como «Error
      original» y el primer `resolved_at`; `annulling` sin cambio de estado ni motivo), `lockClaimIdentity`
      exportada (6.7 la usa con `closeAnnulmentClaim`).
    - **Desvío (review #1):** `releaseIfProven`/`releaseAnnulmentIfProven` **son** el último escaneo ausente (6.7 las
      llama **en lugar de** `recordAbsent` con auto-release on): prueba = ausencia previa registrada + primera
      ausencia ≥ 10 min antes (P6 exacto: dos escaneos ≥ 10 min separados) + inicio fiable; si no, registran esta
      ausencia (`not_proven` con el conteo). Con «≥ 2 ausencias + primera ≥ 10 min» en la fila, dos ausencias a
      t=0 y t=5 se liberaban a t=10 sin un tercer escaneo.
    - **Postgres 16 real** (DDL de `scripts/verificar-lock-nc.ts` + `docs/SQL_T6_reconciliacion.sql`, código de
      producción, 38 comprobaciones OK): 40 carreras de 2 leases → 0 claims compartidos (37 con un lease vacío); µs
      exactos; +1 µs en `attempt_started_at` → `claim_changed`; re-claim (`releaseClaimAsAdmin` + `acquire`) →
      `claim_changed` sin escribir, también con `closeFoundInvoice(pool)`; re-claim de `annulled` y nueva anulación
      → `reconcile_*` a cero y `attempt_started_at` correcto; `annulling` con motivo nunca candidato; inicio no
      fiable con 5 ausencias → nunca liberado. Tests (`vitest`, BD simulada que lee guards y SET del SQL): 69 en
      `claimReconciliationStore.test.ts` + 2 en `invoiceClaims.test.ts`. Mutaciones: quitar el guard de identidad
      en JS rompe 5, en el `WHERE` 7; quitar la prueba en SQL 2, en JS 1; quitar `SKIP LOCKED`, el suelo de edad,
      el filtro de `annulling` con motivo, el reset de `attempt_started_at` en cada `acquire*` → ≥ 1 cada una.

- [x] **6.6 — Regla de decisión pura**
  - Modelo: **Opus** — decide liberaciones. Salvaguarda: `/code-review high`.
  - Archivos: `src/mappers/claimReconciliation.ts` (nuevo) + test.
  - Cambio: `decideClaim(claim, scan, now, { autoRelease, minAgeMin, absentGapMin })` = tabla §8.2-D.
  - Aceptación: test de tabla con cada fila; 1 ausencia → nunca libera; 2 ausencias con < 10 min → no libera;
    `autoRelease: false` → nunca `released`; error/truncado → `none`; **inicio no fiable (§H 6.1) + ausente → nunca
    `absent`/`absent_proven`/liberación**; gates.
  - Commit: `feat(reconciliation): pure decision table for orphan claims`
  - Depende de: — (puede ir en paralelo con 6.4/6.5).
  - **Hecho (2026-10-05):** `decideClaim(claim, scan, now, { autoRelease, minAgeMin, absentGapMin })` →
    `{ action, code }`; `action` = la llamada al almacén de 6.5 (`close_invoice`, `close_annulment` con `invoiceId`,
    `mark_ambiguous`, `record_absent`, `release`, `check`). `scan` = `invoice_found`/`credit_note_found` (detalle ya
    leído)/`ambiguous`/`absent` (completo)/`failed` (`truncated`→`truncated`; `timeout`/`http`/`budget`→`error`;
    `claim_changed`). Liberar exige: inicio fiable + ausencia previa registrada + primera ausencia ≥ gap + `autoRelease`
    (con *off* → `record_absent` + `absent_proven`). Regla §H 6.1 **cerrada**: inicio no fiable + ausente →
    `check`/`unreliable_start`; documento encontrado → se cierra igual.
    - **Umbrales idénticos al SQL del almacén:** `clampMinutes` (suelo 10 + `Math.ceil`) compartido (el almacén lo
      importa; `ReconcilableStatus` y los suelos viven ahora en el mapper, sin ciclo); edad **estricta** (`<` del
      lease), separación **inclusiva** (`<=` de `PROOF_WHERE`) ⇒ una decisión `release` nunca es una que el almacén rechace.
    - **Códigos fuera de la tabla** (6.7 los añade a la lista blanca de `claim.reconcile`): `unreliable_start`,
      `document_seen`, `not_eligible` (edad < mínimo, `annulling` con motivo o sin `invoice_id`).
    - **Desvío (review, 🔴):** un `pending`/`unknown` cuyo `last_error` dice que Siigo **tenía** el documento («la factura
      SÍ/sí existe», «N facturas con la (misma) marca» de la ruta y de `markAmbiguous`) + ausente → `check`/`document_seen`:
      nunca cuenta ni libera (la ausencia contradice lo visto; liberar = otra factura DIAN). Detectado por texto
      (`DOCUMENT_SEEN`); un test fija cada frase en su archivo fuente.
    - Tests: 53 en `claimReconciliation.test.ts` (cada fila de §8.2-D, 1 ausencia, < 10 min, *off*, §H 6.1, P3, suelos,
      fraccionales, `document_seen`, entradas inválidas → lanza). Mutaciones: quitar conteo previo 1, gap estricto 5,
      ignorar `autoRelease` 4, ignorar inicio fiable 3, sin suelos 1, sin `ceil` 2, edad inclusiva 1, sin P3 3, sin
      `document_seen` 6, `annulling` sin `invoice_id` 1. Gates: 93 archivos / 2.393 tests, `tsc` 0, build exit 0.

- [x] **6.7 — Orquestador de la pasada + auditoría**
  - Modelo: **Opus** — claims, historial y cupo de Siigo. Salvaguarda: `/code-review high`.
  - Archivos: `src/services/claimReconciler.ts` (nuevo), `src/services/invoiceHistoryRepair.ts` (exporta la
    preparación de la fila desde Siigo, sin cambiar la reparación), `src/mappers/auditEvent.ts` (2 eventos) + tests.
  - Cambio: §8.2-C con dependencias inyectadas (`getSiigo`, `deadline`, `now`); tope de peticiones; corte en el
    primer no-2xx; `ops.reconcile_run` siempre (también con 0 candidatos).
  - Aceptación: `pending` con documento → `emitted` + fila en una transacción y 1 evento `ok`; BD falla tras leer
    Siigo → `persisted:false` sin lanzar y claim intacto; tope 4 en sandbox respetado; 429 corta la pasada sin
    decidir; presupuesto < 70 s → no empieza otro claim; gates.
  - Commit: `feat(reconciliation): reconcile orphan claims against Siigo in one bounded pass`
  - Depende de: 6.3, 6.4, 6.5, 6.6.
  - **Hecho (2026-10-05):** `runClaimReconciliation({ trigger, maxSiigoRequests, maxClaims?, minClaimBudgetMs?, settings? },
    { getSiigo, deadline, now? })` → resumen (`candidates`, `decided`, `skipped`, `siigoRequests`, `stop`, resultados por
    claim con código). Lanza **solo** si falla el lease (nada tocado); `ops.reconcile_run` se escribe siempre (`finally`).
    - **Orden:** < 70 s → ni siquiera se hace el lease (estamparía `reconcile_checked_at` sin escanear) → lease (≤ 10) →
      emisiones agrupadas por ventana (unión de ventanas P5 en orden de intento, partida si > 7 días) = **un** listado
      por grupo → por claim `resolveMarker` + 1 GET de detalle si hay 1 coincidencia → anulaciones (NC por factura,
      `excludeIds` de `credit_note_claims` + 1 detalle) → `decideClaim` (6.6) → almacén (6.5) → `claim.reconcile`
      **después** de la transacción.
    - **Tope:** cada GET cuenta (`scan.requests`; un escaneo que lanza tras llegar a Siigo cuenta todas sus páginas;
      NC vía `onRequest`; detalle +1); el token no cuenta (caché por instancia). Páginas por listado =
      `min(5, tope − usadas − 1)` (≥ 1): deja 1 para el detalle. `readSiigoRequestCap()` = 12 si
      `credentials_config.mode = 'production'`, si no (o ilegible) 4. Al llegar al tope: `stop = siigo_cap`.
    - **Corte:** cualquier fallo de Siigo salvo listado truncado (no-2xx, timeout, red, cuerpo inválido) →
      `stop = siigo_error`; sin tiempo → `deadline`; token fallido → `siigo_auth`. Los claims ya escaneados se deciden
      con lo leído (una ausencia de un listado completo sigue valiendo); los no alcanzados quedan arrendados, sin evento
      (`skipped`).
    - **Escritura:** `close_invoice` = `closeFoundInvoice` + `insertHistoryRow` en **una** transacción
      (`inTransaction` del almacén, ahora exportada); BD caída → ROLLBACK, `persisted:false`, claim intacto, sin lanzar.
      `close_annulment` = `lockClaimIdentity` + `closeAnnulmentClaim` + `writeAnnulmentRows` (extraída de
      `recordAnnulment`, mismo SQL). `release` → `releaseIfProven`/`releaseAnnulmentIfProven` (el almacén re-prueba con
      el reloj de la BD: `not_proven` → código `absent`).
    - **Auditoría:** `claim.reconcile` (`outcome: ok` solo si el código es `emitted`/`annulled`/`released`/
      `annulment_released` **y** se guardó) y `ops.reconcile_run` (`failed` si el lease falló, `uncertain` si Siigo cortó
      la pasada). Actor `admin` con disparo `admin`, si no `system`. **`code` con lista cerrada** por evento
      (`AUDIT_CODE_ALLOWLISTS`): `claim.reconcile` = los 14 códigos de 6.6 (test de tipos en ambos sentidos);
      `ops.reconcile_run` = `database_unavailable`/`deadline`/`siigo_cap`/`siigo_error`/`siigo_auth`. `detail` de la
      pasada lleva además `skipped` (desvío menor de §8.2-H).
    - **Decisiones abiertas que cierra:** (6.4) coincidencia vista con escaneo incompleto → **se cierra** (el documento
      existe, regla 1.10); (6.5) ambiguo eterno → un `pending`/`unknown` cuyo `last_error` dice «N facturas con la
      (misma) marca» **no** vuelve a Siigo (solo `recordCheck`, código `ambiguous`): el listado seguiría mostrando las
      dos (una anulada sigue listada).
    - **Fuera de los archivos listados** (mínimo): `invoiceHistoryStore.ts` (`writeAnnulmentRows`),
      `claimReconciliationStore.ts` (exporta `inTransaction`), `creditNoteReconciliation.ts` (`maxPages`, `onRequest`,
      `excludePartialMarks`), `invoiceReconciliation.ts` (exporta `MAX_RECONCILE_PAGES`, `isEmissionMarker`);
      `invoiceHistoryRepair.ts` exporta `prepareInvoiceRowFromSiigo` (+ `readPaymentMappings`), la reparación sin cambios.
    - Tests: 36 en `claimReconciler.test.ts` (Siigo real tras un `fetch` falso, mapper real, almacén falso con
      snapshot/ROLLBACK) + 5 en `creditNoteReconciliation.test.ts` + 3 en `auditEvent.test.ts`. Mutaciones (16): sin
      tope, sin corte en no-2xx, sin umbral de 70 s (por claim y antes del lease), sin fila en la transacción, páginas
      sin tope, no contar escaneo fallido, sin `excludeIds`, sin verificar la factura de la NC, `ok` sin persistir, sin
      reserva de escritura, sin excluir parciales, re-escanear ambiguos, sin filtro de marca, mapeo por hallazgo, sin
      cierre solo-claim → ≥ 1 test roto cada una; quitar un código de la lista → `tsc` falla.

- [x] **6.8 — Endpoint + autenticación de máquina**
  - Modelo: **Opus** — autorización. Salvaguarda: `/code-review high`.
  - Archivos: `src/app/api/claims/reconcile/route.ts` (nuevo), `src/services/cronAuth.ts` (nuevo), `src/proxy.ts`
    + tests (incl. `proxy.test.ts`).
  - Cambio: §8.2-E; respuesta solo con conteos/códigos; *throttle* global de 2 min (último `ops.reconcile_run`).
  - Aceptación: sin cabecera ni cookie → 401; Bearer erróneo → 401; `CRON_SECRET` ausente/corto → 503 sin Siigo;
    empleado → 403; admin → 200; Bearer correcto en **otra** ruta → 401 (la excepción es exacta); gates.
  - Commit: `feat(reconciliation): admin and cron-secret endpoint for orphan-claim reconciliation`
  - Depende de: 6.7.
  - **Hecho (2026-10-05):** `POST /api/claims/reconcile` (`maxDuration = 300`, deadline `REQUEST_BUDGET_MS`).
    - **Entrada:** con cabecera `Authorization: Bearer …` solo cuenta el secreto (`verifyCronSecret`: SHA-256 +
      `timingSafeEqual`; `CRON_SECRET` ausente o < 32 tras `trim` → 503 `cron_not_configured`; distinto → 401), aunque
      venga una cookie de admin → disparo `cron`, actor `system`. Sin Bearer → `requireAdmin` (empleado 403, nada 401)
      → disparo `admin`.
    - **`proxy.ts`:** excepción exacta `POST` + `/api/claims/reconcile` + Bearer presente (mismo `bearerToken` que el
      handler: un solo predicado). La ruta entra además en `ADMIN_ONLY_RULES`. Bearer en otro método, otra ruta,
      subruta o mayúsculas → 401 / redirección a `/login`.
    - **Respuesta:** solo `throttled`, `trigger`, `candidates`, `decided`, `skipped`, `siigoRequests`, `stop` y `codes`
      (conteo por código); nunca ids de consulta/documento ni estados previos. Pasada que lanza → 503
      `reconcile_failed` (sin afirmar que no se tocó nada).
    - **Desvío — *throttle*:** el plan decía «último `ops.reconcile_run`»; ese evento se escribe al **terminar** la
      pasada (hasta ~280 s después) y en modo best-effort, así que N peticiones durante una pasada no lo verían.
      `reconcileThrottle.ts` usa un **slot de inicio**: una transacción corta (`inTransaction`, `statement_timeout`
      5 s, `pg_advisory_xact_lock`, válido con el pooler de transacción) que comprueba e inserta
      `ops.reconcile_start` (nuevo en la lista blanca, insertado vía `sanitizeAuditEvent`). Un inicio cuya pasada
      registró después `ops.reconcile_run` `failed` **del mismo disparo** no cuenta (el «Reintente» de un lease fallido
      no recibe `throttled`). Slot ocupado → 200 `{ throttled: true }` sin Siigo; la BD falla al reservar → 503
      `database_unavailable`, nunca una pasada. Las pasadas `queue` (§8.2-G) no pasan por el slot.
    - **Verificación en Postgres 16 local:** consulta del slot en 6 escenarios (vacío, inicio reciente, `failed` de
      `queue` no libera, `failed` del mismo disparo libera, inicio nuevo tras él, inicio > 120 s) y 20 transacciones
      concurrentes → 1 solo `ops.reconcile_start`.
    - Tests: `route.test.ts` (15), `cronAuth.test.ts` (7), `reconcileThrottle.test.ts` (8 con `it.each`), `proxy.test.ts` (+3),
      `maxDuration.test.ts` (+1). Mutaciones: sin `trim` del secreto, sin correlación por disparo → 1 test roto cada una.

- [x] **6.9 — 👤 Workflow horario** _(2026-10-05, merge `2793d58`)_
  - Modelo: **Sonnet** — configuración de CI, sin lógica de claims.
  - Archivos: `.github/workflows/reconcile-claims.yml` (nuevo).
  - Cambio: §8.2-F. **Jean:** crea `CRON_SECRET` (≥ 32 caracteres aleatorios) en Vercel (Production) y el mismo
    valor como secreto de GitHub; variable `APP_BASE_URL`; tras el merge, `workflow_dispatch` en verde y
    deshabilitar/rehabilitar para recibir los correos de fallo.
  - Aceptación: YAML con `permissions: contents: read`, `concurrency`, `timeout-minutes`, sin acciones de terceros;
    primera ejecución manual en verde registrada aquí con su enlace.
  - Commit: `ci: hourly orphan-claim reconciliation`
  - Depende de: 6.8 desplegada.
  - **Avance (2026-10-05):** secretos y variable creados por Jean; tras el merge de #43 (`2793d58`), primera ejecución manual
    ([run 37357778390](https://github.com/JeanC221/fact_elect_vet/actions/runs/37357778390)) ✅ contra
    `https://fact-elect-vet.vercel.app` (dominio de producción, sin Deployment Protection que lo bloquee):
    `{"throttled":false,"trigger":"cron","candidates":0,"decided":0,"skipped":0,"siigoRequests":0,"stop":null,"codes":{}}`.
    0 candidatos es lo esperado (los 4 claims existentes están `emitted`); 0 peticiones a Siigo. **No verificado:** que el
    disparo `schedule` de las :23 llegue (primera ejecución programada pendiente) ni que el correo de fallo salga
    (Jean: deshabilitar/rehabilitar el workflow y probar un fallo, como en 3.15).

- [x] **6.10 — Disparo al cargar la cola**
  - Modelo: **Opus** — dispara transiciones de claims desde una ruta de empleados.
  - Archivos: `src/app/api/consultations/route.ts` + test.
  - Cambio: §8.2-G (`after()`, throttle por instancia, 40 s, máx. 1 claim, fuera de la caché).
  - Aceptación: la respuesta de la cola es idéntica con y sin el disparo; 2 sondeos en < 5 min → 1 pasada; un error
    del reconciliador no cambia el 200 de la cola; gates.
  - Commit: `feat(queue): opportunistic orphan-claim reconciliation after queue loads`
  - Depende de: 6.7.
  - **Hecho (2026-10-05):** `scheduleQueueReconciliation(startedAt, maxDuration·1000)` tras construir la respuesta 200 de
    `GET /api/consultations` (fuera de `queueReadCache.run`; un 502/503 o un 401 no disparan nada).
    - **Throttle por instancia:** slot de módulo tomado al **programar** (sondeos durante la pasada no abren otra), 5 min;
      una pasada que falla conserva el slot (BD caída no se martillea). No usa el slot global de 6.8; el lease (§8.2-B)
      evita escanear el mismo claim que el cron.
    - **Presupuesto (cierra §H 6.7 «70 s > 40 s»):** con los valores por defecto (70 s para empezar, 30 s de reserva)
      la pasada de 40 s nunca habría hecho el lease. La cola pasa `maxClaims: 1`, `minClaimBudgetMs: 20_000` y la
      opción **nueva** `writeReserveMs: 10_000` (1 escritura de claim + su evento + `ops.reconcile_run`): Siigo recibe
      ≥ 10 s para cada listado/detalle que empieza (timeout por GET = `min(30 s, restante)`). Con 1 claim una pasada
      envía como mucho 6 GET (≤ 5 páginas + 1 detalle), sea cual sea el tope.
    - **Fin absoluto:** `min(programación + 40 s, inicio de la petición + maxDuration − 10 s)`; el `after()` que arranca
      tarde recibe menos, no más. El tope se lee **antes** de crear el deadline; con < 20 s restantes no corre nada
      (sin lease ni evento) y el slot se devuelve.
    - `runClaimReconciliation` valida `writeReserveMs` (finito, ≥ 0, < `minClaimBudgetMs`) → `RangeError` antes del lease.
    - **Fuera de los archivos listados** (mínimo): `src/services/queueReconcileTrigger.ts` (nuevo, 88 líneas: throttle y
      presupuesto testables sin la ruta), `claimReconciler.ts` (`writeReserveMs`), `route.tenant.test.ts` (mock del
      disparo).
    - Tests: `route.test.ts` +6 (después de la respuesta; cuerpo/estado/cabeceras idénticos con y sin pasada; 2 sondeos
      en 4:59 → 1 pasada, a los 5:00 → 2; opciones; reconciliador que lanza → 200; 502/401 no gastan el slot),
      `queueReconcileTrigger.test.ts` (6), `claimReconciler.test.ts` +6. Mutaciones (11): sin throttle, slot nunca
      tomado, slot no devuelto, sin corte de vida, sin recomprobar en `after()`, deadline relativo, sin `after()`, sin
      `maxClaims`, reserva ignorada, sin validar reserva, sin disparo → ≥ 1 test roto cada una.

- [x] **6.11 — Panel admin**
  - Modelo: **Sonnet** — UI; la regla ya está en 6.6.
  - Archivos: `src/components/InvoiceClaimsPanel.tsx`, `src/mappers/invoiceClaimsAdmin.ts`,
    `src/app/api/invoice-claims/route.ts` + test del mapper.
  - Cambio: §8.2-H (columnas, etiqueta «Ausencia probada», botón «Reconciliar ahora», aviso del latido > 3 h).
  - Aceptación: error de reconciliación se muestra como error (nunca «sin pendientes»); gates.
  - Commit: `feat(settings): reconciliation status and trigger in the blocked-emissions panel`
  - Depende de: 6.8.
  - **Hecho (2026-10-05):** `GET /api/invoice-claims` añade `reconcile` por claim (`checkedAt`, `absentCount`,
    `firstAbsentAt`, `absentProven`) y `heartbeat` (`ok`/`none`/`unreadable`); `claimReconcileStatus.ts` (nuevo, solo
    lectura). El panel muestra «Último chequeo», «Ausente N veces desde …», «Ausencia probada — liberación segura»,
    botón «Reconciliar ahora» (POST `/api/claims/reconcile`) y el aviso del latido; aviso reforzado al desbloquear con
    `absent_count = 0` o estado ilegible.
    - **«Ausencia probada» = veredicto de la propia pasada**, no los contadores (la hora de la última ausencia no se
      guarda y `reconcile_checked_at` también se mueve en escaneos truncados): último `claim.reconcile` de la consulta
      con `code = 'absent_proven'`, no anterior a `attempt_started_at`, `absent_count >= 2`, inicio fiable y claim
      candidato. Evento perdido (auditoría best-effort) → «no probada» (dirección segura).
    - **Latido (requisito de 6.10):** solo `detail.trigger = 'cron'`. Se avisa si nunca corrió, es ilegible, tiene
      > 3 h o la última pasada fue `failed`; solo calla un cron sano. Un fallo al leer estado o latido nunca oculta la
      lista (`reconcile: null` / `unreadable` → aviso, no «todo bien»).
    - **Errores:** una pasada con `stop` = `database_unavailable`/`siigo_error`/`siigo_auth` es **error** (nunca «sin
      pendientes»); `deadline`/`siigo_cap`/código desconocido, aviso; `throttled`, aviso; 200 ilegible, error.
    - Tests: mapper +20 (`invoiceClaimsAdmin.test.ts`), ruta +5. Gates: 98 archivos / 2.519 tests, `tsc` 0, build exit 0.

- [x] **6.12 — La pasada también repara huérfanos 3a–3c** (confirmada por Jean, §8.5 pregunta 6)
  - Modelo: **Opus** — reconciliación + historial.
  - Archivos: `src/services/claimReconciler.ts` + test.
  - Cambio: tras los claims, hasta 2 `repairHistoryOrphan` por pasada dentro del mismo tope de Siigo.
  - Aceptación: huérfano 3a → fila; 2.ª pasada → `already_present` sin Siigo; gates.
  - Commit: `feat(reconciliation): repair history orphans in the reconciliation pass`
  - Depende de: 6.7.
  - **Resultado (2026-10-05):** `repairHistoryOrphans` en `claimReconciler.ts`: tras los claims, solo si la pasada no se
    cortó, hasta `MAX_HISTORY_REPAIRS = 2` llamadas a `repairHistoryOrphan` (4.7, sin cambios) con lo que dejaron el tope
    de Siigo y el tiempo (cada `getSiigo` = 1 GET contado; `already_present` no gasta ninguno). Cada intento escribe un
    `history.repair` con los **mismos códigos que la ruta admin** (`repaired`, `history_repair_mismatch`, …; fallo de Siigo
    → `failed` con el código de Siigo). El paso **nunca toca `stop`** (sigue significando «no se llegó a todos los claims»)
    y el primer fallo de Siigo lo termina. **Backoff:** un documento con un `history.repair` no-`ok` de `system` en las
    últimas 24 h se salta (consulta a `audit_events`), para que dos huérfanos que fallan siempre igual no ocupen los dos
    huecos cada hora. Respuesta del endpoint: `historyRepairs` = conteo por resultado, sin ids. La pasada de la cola
    (6.10) **no** repara (`maxHistoryRepairs: 0`: sus 40 s y su cupo son para 1 claim). **Desviación de archivos:**
    además de `claimReconciler.ts`, `claims/reconcile/route.ts` (conteos) y `queueReconcileTrigger.ts` (desactivarla)
    = 3 archivos de código. `/code-review high`: 8 hallazgos, 6 aplicados (backoff ×2, `stop` intacto, códigos de
    auditoría, tipo derivado de `RepairOutcome`, estado en `Pass`), 2 → §H (sin `LIMIT` en `listHistoryOrphans`; el panel
    admin no muestra `historyRepairs`). **No probado contra la BD real:** la consulta de backoff (`make_interval`,
    `ANY($1::text[])`) solo está cubierta por un mock. Gates: 98 archivos / 2.529 tests, `tsc` 0, build exit 0.

- [x] **6.13 — 👤 Activación y cierre de T6** _(cierre documental 2026-10-05; **activación del flag pendiente**, §8.6)_
  - Modelo: **Sonnet** — documentación; la activación del flag la decide Jean.
  - Cambio: tabla de cierre (regla P1–P6 contra el código), §R, `PROJECT_STATE.md`, §H; si Jean lo aprueba tras
    ≥ 1 semana con `absent_proven` revisados a mano, `RECONCILE_AUTO_RELEASE=on` en Vercel.
  - Commit: `docs: close task 6 (orphan claim reconciliation)`
  - Depende de: 6.1–6.11 (6.12 si se hace).
  - **Resultado (2026-10-05):** hecho el cierre documental (§8.6, §R, `PROJECT_STATE.md`, §H). **No se activó
    `RECONCILE_AUTO_RELEASE`**: la condición es ≥ 1 semana con `absent_proven` revisados a mano y hoy hay 0 candidatos
    (los 4 claims están `emitted`); la decisión es de Jean y queda abierta con su criterio en §8.6.

**Resumen de modelos:** Opus (+ `/code-review high`): 6.1, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.10, 6.12 · Sonnet:
6.9, 6.11, 6.13 · Haiku: 6.2. **Requieren a Jean:** 6.2 (SQL), 6.9 (secretos, URL, rehabilitar workflow), 6.13
(flag), y las respuestas de §8.5 antes de 6.6/6.8.

### 8.4 Riesgos y abiertos

- **P4 sin evidencia:** si Siigo pudiera crear un documento > 25 min después de recibir el POST, una liberación
  «probada» abriría la doble factura. Mitigación: liberación automática **apagada** por defecto; dos ausencias; la
  liberación queda auditada con la marca vieja. Mejora posible: re-escanear la marca liberada a las 24 h y alertar.
- **Zona horaria de `metadata.created` sin medir:** cubierta con ±1/+2 días de ventana; medirla cerraría la duda.
- **Sandbox compartido:** listados con documentos ajenos → truncado frecuente → el reconciliador casi nunca decidirá
  en sandbox (dirección segura; no sirve como prueba del flujo de liberación).
- **Fluid sin confirmar (§7.4):** si `maxDuration` real fuera 60 s, habría **más** `pending` huérfanos (lambdas
  cortadas a mitad de POST): T6 sube de prioridad, no cambia de diseño (N = 15 min sigue cubriendo P3).
- **Cupo compartido con emisiones en vivo:** tope 12/100 por pasada y corte en el primer no-2xx; 6.3 elimina el
  peor efecto (un 429 de verificación liberando un claim).
- **Ruta de NC total libera tras «NC ausente» inmediata** (§H 1.6), sin la regla P6. T6 no lo cambia.
- **Secreto filtrado:** solo gasta cupo; acotado por throttle y tope. Rotación = nuevo valor en Vercel y GitHub.
- **Deployment Protection de Vercel** (si está activa en producción) bloquea el `curl` → pregunta 5.
- **Claims `annulling` antiguos** (anteriores a 6.2) reciben `attempt_started_at = claimed_at` en el backfill:
  hoy no hay ninguno (medido: 4 `emitted`); si los hubiera, no serían candidatos hasta revisarlos a mano.

### 8.5 Preguntas para Jean

1. **¿Liberación automática?** (a) apagada: el sistema marca «ausencia probada» y el admin libera con un clic;
   (b) encendida desde el inicio. **Por defecto: (a)**; se revisa en 6.13 tras una semana.
2. **¿N = 15 min y 2 ausencias separadas ≥ 10 min?** **Por defecto: sí.**
3. **DDL de 6.1** (CHECK + 4 columnas + índice). La **parte 1 (CHECK) es urgente aunque T6 se aplace**: sin ella no
   se puede anular ninguna factura en producción. **Por defecto: sí, ambas partes.**
4. **Frecuencia del cron:** (a) cada hora 24/7 (~720 min/mes de Actions); (b) solo 06:00–21:00 Bogotá (~450).
   **Por defecto: (a)** (también da un contacto horario a la BD contra la pausa de Supabase).
5. **¿Está activa la Deployment Protection en el dominio de producción de Vercel, y cuál es esa URL?** Si está activa,
   el workflow necesita el *bypass token* de Vercel como segundo secreto. **Por defecto:** se asume que el dominio de
   producción es público y 6.9 lo comprueba con la primera ejecución.
6. **¿La pasada repara también los huérfanos 3a–3c (6.12)?** **Por defecto: sí** (riesgo fiscal cero, reutiliza 4.7).
7. **¿NC parciales `pending`/`unknown` dentro de T6?** Su marca no es única por intento; requeriría cambiar la marca.
   **Por defecto: no** (quedan en el panel y en T11).
8. **¿Reconciliar en modo sandbox?** **Por defecto: sí**, con tope de 4 peticiones por pasada.

**Respuestas de Jean (2026-10-05): acepta las respuestas por defecto de las 8 preguntas.**
1. Liberación automática **apagada** al inicio (`RECONCILE_AUTO_RELEASE` sin definir = off): el sistema marca
   «ausencia probada» y el admin libera con un clic. Se revisa en 6.13 tras ≥ 1 semana.
2. **N = 15 min** (mínimo forzado 10) y **2 ausencias separadas ≥ 10 min**.
3. **DDL aprobado, ambas partes** (CHECK con `annulling` + 4 columnas + índice). La parte 1 se corre en cuanto 6.1
   esté escrita, antes de cualquier anulación real.
4. Cron **cada hora, 24/7** (`'23 * * * *'`, ~720 min/mes de Actions).
5. Se asume el dominio de producción de Vercel **público** (sin Deployment Protection); la primera ejecución
   manual de 6.9 lo confirma. Si responde 401 de Vercel, pregunta nueva a Jean (bypass token), no un cambio silencioso.
6. **6.12 se hace** (la pasada repara también los huérfanos 3a–3c): deja de ser opcional.
7. NC parciales **fuera de T6** → panel y T11.
8. Reconciliar **también en sandbox**, con tope de 4 peticiones a Siigo por pasada.

---

### 8.6 Cierre de T6 (2026-10-05, tras 6.12)

Premisas P1–P6 de §8.2-G comprobadas contra el código (no contra este informe):

| # | Estado | Dónde está en el código |
|---|---|---|
| P1 la marca identifica el intento | ✅ | `idempotency_key` = 30 hex de un UUID v4 por intento (`siigoApi.ts:23`); el escaneo compara la marca exacta, no por subcadena (`scanInvoiceMarkers`/`resolveMarker`, 6.4) |
| P2 `observations` en el listado | ⚠️ **sin medir** | Sigue siendo [OBS] (`invoiceReconciliation.ts`); la protegen P5/P6, no una medición. Sandbox compartido: truncado frecuente → casi nunca decide (§8.4) |
| P3 ningún POST vivo | ✅ | Candidato solo con `attempt_started_at` estrictamente anterior a N (`DEFAULT_MIN_AGE_MINUTES = 15`, mínimo forzado 10: `MIN_AGE_FLOOR_MINUTES`, `clampMinutes`); mapper (`decideClaim`, `oldEnough`) y almacén (`leaseCandidates`) lo exigen por separado |
| P4 Siigo no crea el documento tarde | ❌ **sin evidencia** | No documentado ni medido. Mitigado, no cerrado: liberación automática **apagada** (`RECONCILE_AUTO_RELEASE` ≠ `on` → `autoRelease: false`), P6 y auditoría con la marca vieja |
| P5 listado completo en la ventana | ✅ | `reconcileWindow(attemptStartedAt)` = `[inicio − 1 d, inicio + 2 d]`; `scanInvoiceMarkers` marca `incomplete` (truncado/presupuesto/no-2xx) y `decideClaim` lo convierte en `check` (`truncated`/`error`), nunca en ausencia |
| P6 ausencia estable | ✅ | `decideAbsent`: `absentCount ≥ 1` y ≥ `MIN_ABSENT_GAP_MINUTES` (10) desde `first_absent_at`; el almacén revalida `FOR UPDATE` con la identidad (`status`, `idempotency_key`, `attempt_started_at` en µs) → `claim_changed` sin escribir; inicio no fiable (`unreliable_start`) o «documento visto» (`document_seen`) nunca prueban ausencia |

Objetivos de §2 y piezas del diseño:

| Pieza | Estado | Evidencia |
|---|---|---|
| CHECK con `annulling` + 4 columnas + índice (§8.2-A) | ✅ en producción | 6.2 (V1–V4) |
| Un error de la verificación nunca libera (D) | ✅ | 6.3 (`emission_unverified`, `postRefused`) |
| Pasada acotada, lease, tope 12/4 y corte en el primer no-2xx (C) | ✅ | 6.5, 6.7 |
| Endpoint con `CRON_SECRET` y excepción exacta en `proxy.ts` (E) | ✅ | 6.8 |
| Workflow horario (F) | ⚠️ **parcial** | 6.9: 1.ª ejecución manual en verde; **no verificados** el disparo `schedule` de las :23 ni el correo de fallo |
| Disparo al cargar la cola (G) | ✅ | 6.10 |
| Panel y latido > 3 h (H) | ✅ | 6.11 (solo `trigger = 'cron'`) |
| Huérfanos 3a–3c en la pasada | ✅ | 6.12 |
| NC parciales `pending`/`unknown`, `annulling` con motivo | fuera (T11) | §8.5-7 |

**T6 cerrada con excepciones.** Exacto lo que **no** está:
- **`RECONCILE_AUTO_RELEASE` apagada.** Activarla (valor `on` en Vercel Production, redeploy) es de Jean y solo si, tras
  ≥ 1 semana de cron en verde, cada `absent_proven` (lista «Ausencia probada» del panel) se revisó a mano contra Siigo y
  ninguno apareció después. Con 0 candidatos hoy, esa semana todavía no ha producido evidencia.
- **P4 sin evidencia y P2 sin medir** (arriba). Mejora posible de §8.4: re-escanear a las 24 h una marca liberada.
- **Cron sin verificar:** primera ejecución programada y correo de fallo (Jean: deshabilitar/rehabilitar como en 3.15).
- La ruta de NC total sigue liberando tras «NC ausente» inmediata (§H 1.6), sin P6.

## 9. Tarea 5 — Cola autoritativa + bloqueo blando (desglose)

Segunda del orden vigente (§2), tras T6. **Alcance:** `GET /api/consultations` devuelve, por fila, un estado de
facturación calculado en el servidor desde `invoice_claims` (+ historial y bloqueo), en **una** consulta de BD por
carga; un bloqueo blando por consulta (`editing_by`/`editing_until`) que **solo avisa**. **El claim sigue siendo el
único lock real**: el bloqueo blando no entra en `POST /api/invoices` ni en ninguna ruta de emisión/anulación.
**Fuera:** identidad por persona (T8), estado DIAN reconsultado (T11), sonido (T7), historial paginado (T13), NC
parciales (tienen su propia cola, `/api/credit-note-queue`).

### 9.1 Diagnóstico (medido en el código, 2026-10-05, `82d76c4`)

**A. Qué devuelve hoy `GET /api/consultations`** (`src/app/api/consultations/route.ts`):
- `requireSession` por petición (`:85`); el abanico de Provet va dentro de `queueReadCache.run` (`:88-99`),
  single-flight + TTL **30 s** por instancia (`queueReadCache.ts:26`, 2.7/2.15), payload congelado (`freezeDeep`).
- Respuesta: `{ rows, count, meta: { provetConsultations, syncWindowDays } }` (`:107-111`). **Ningún dato de
  claims ni de historial.** Cada fila sale de `buildQueueFromProvet` con `invoiceStatus: "Draft"` fijo
  (`provetToQueue.ts:230`).
- Regla T5 ya escrita en la ruta (`:35-39`): el cruce con `invoice_claims` va **por petición, después** de
  `queueReadCache.run`, nunca dentro de la función cacheada, y **construye filas nuevas** (el payload compartido
  está congelado).
- 6.10 (T6): `scheduleQueueReconciliation(startedAt, maxDuration·1000)` **después** de construir el 200 (`:114`),
  vía `after()` (`queueReconcileTrigger.ts:11`). 502/503/401 no disparan nada. **Restricción para T5:** el cruce
  debe ir **antes** de `:114` y su fallo no puede convertir el 200 en error (si no, la pasada de la cola deja de
  correr exactamente cuando la BD falla de forma intermitente) ni cambiar cuándo se programa.
- `maxDuration = 80` (`:25`), `QUEUE_BUDGET_MS = 60 s`. La consulta de BD **no tiene timeout**: el pool
  (`db.ts:66-72`) no fija `statement_timeout` ni `query_timeout`.
- Otro consumidor: `settings/mapping/page.tsx:132` lee `data.rows` → un campo **añadido** por fila no le afecta.

**B. Cómo decide hoy la UI qué está facturado — por el historial, no por el claim.**
- `page.tsx:233-240`: `pendingRows = rows.filter(r => !invoicedConsultationIds.has(r.id))`, con el conjunto
  sacado de `history` (todas las filas de `invoices`, cualquier estado). La cola renderiza `pendingRows` (`:440`).
- `history` = `GET /api/invoice-history` (`page.tsx:112-120`) = `SELECT … FROM invoices ORDER BY created_at`
  **sin límite** (`invoice-history/route.ts:21`), sondeado cada 20 s por pestaña visible (`page.tsx:150-157`),
  con *fallback* a `localStorage` si falla (`:133-136`).
- La insignia de la cola es `row.invoiceStatus` (`ConsultationQueue.tsx:195`): siempre **«Borrador»** desde el
  servidor; el cliente la pisa con `setRowStatus` tras emitir (`page.tsx:401`) y la conserva entre sondeos
  (`mergeQueueRows`, `provetToQueue.ts:241-252`). **No refleja ningún estado real.**

**Casos donde la fila se ve mal hoy** (todos medibles con el código citado):

| # | Situación | Claim | Historial | Qué muestra hoy | Qué pasa al pulsar «Facturar» |
|---|---|---|---|---|---|
| B1 | Otro dispositivo emitiendo | `pending` | sin fila | **Pendiente** («Borrador») | 409 `consultation_already_claimed` (`invoices/route.ts:554-558`) tras abrir el drawer, editar y releer Provet |
| B2 | Emisión ambigua / verificación fallida (6.3) | `unknown` | sin fila | **Pendiente** | 409 «resultado no se pudo confirmar» |
| B3 | Factura creada, fila no persistida (`persisted:false`, 4.5; huérfano 3a hasta que 6.12 lo repare) | `emitted` | sin fila | **Pendiente** en **todos** los dispositivos | 409 «ya fue facturada» |
| B4 | Huérfano `pending` > 15 min (T6, candidato del reconciliador) | `pending` | sin fila | **Pendiente**, indistinguible de B1 | 409 |
| B5 | Anulación completa en curso | `annulling` | fila `Accepted` | oculta | — |
| B6 | NC total no aceptada por la DIAN (4.9) | `annulling` + `last_error` | fila | oculta | — |
| B7 | **Factura anulada con NC `Accepted`** | `annulled` (re-facturable, `invoiceClaims.ts:44-50` y `:150-161`) | original → `Annulled` + fila de la NC, **ambas con el mismo `consultationId`** (`invoiceHistory.ts:174-193`) | **oculta para siempre** | **no se puede re-facturar desde la cola**: contradice el caso principal que justifica la NC («monto mal → anular → refacturar») |
| B8 | Factura rechazada por la DIAN | `emitted` | fila `Rejected` | oculta | — (T11 la reconsultará) |
| B9 | Fila de `invoices` **sin claim** (las 2 conocidas de antes del corte, `docs/SQL_T4_verificacion.sql` consulta 4) | — | fila | oculta | si la UI la mostrara, **`acquireInvoiceClaim` la aceptaría** (no hay claim) → **segunda factura DIAN**. Hoy solo la protege el filtro por historial del navegador |
| B10 | `GET /api/invoice-history` falla y `localStorage` está vacío/viejo | — | — | consultas facturadas **reaparecen** como pendientes | 409 si hay claim; **doble factura en B9** |

⇒ El filtro de la cola es **del cliente, depende de una lista sin paginar y no conoce el claim**. Dos
consecuencias de diseño: (1) el cruce del servidor debe incluir **también** el historial (B9), no solo los claims;
(2) **T13 (historial paginado) rompería la cola** si se hiciera antes de T5: el filtro dejaría de ver las páginas
no cargadas.

**C. Estados reales de los claims (medido en código y en el `CHECK` de producción, §8.1-B/6.2).**
- `invoice_claims.status` ∈ `pending | emitted | unknown | annulling | annulled` (`invoiceClaims.ts:52`; `CHECK`
  con 5 estados desde 6.2). Columnas: `consultation_id` PK, `invoice_id`, `idempotency_key`, `claimed_at`,
  `resolved_at`, `last_error`, `attempt_started_at`, `reconcile_checked_at`, `reconcile_absent_count`,
  `reconcile_first_absent_at`. **Un claim existe solo desde que empieza la emisión**; antes no hay fila.
- `credit_note_claims.status` ∈ `pending | resolved | unknown | rejected | annulled` (`creditNoteClaims.ts:53`),
  texto **sin `CHECK`**, PK = id de la NC de Provet, enlazada por `original_consultation_id`. **Su cola es otra**
  (`CreditNoteQueuePanel`, `/api/credit-note-queue`); el lock compartido con la NC total es el `FOR UPDATE` sobre
  la fila de `invoice_claims` (`creditNoteClaims.ts:17-30`).
- Precedente de cruce: `listClaimsForConsultations(ids)` (`invoiceClaims.ts:479-488`, `= ANY($1::text[])`, 1
  consulta) ya lo usa `stale-pending` (2.18) con la regla «solo `emitted` oculta; `annulled` o sin claim →
  sin documento DIAN» (`stalePending.ts:14,114,128`). Fragmentos SQL reutilizables: `CANDIDATE`,
  `RELIABLE_START` (`claimReconciliationStore.ts`, usados por `claimReconcileStatus.ts:40-43`).

**D. Identidad disponible hoy para `editing_by`.**
- JWT: `{ email, admin, cv, iat, exp }` (`jwt.ts:17-28`); **2 credenciales compartidas** (`auth.ts:223-241`): todas
  las recepcionistas son el mismo `email` con `admin:false`. **Con la sesión no se distingue a dos recepcionistas
  entre sí**, que es justo el caso del bloqueo blando.
- No hay `jti` ni id de sesión. ⇒ Lo único que distingue a dos puestos hoy es **un id generado en el navegador**.

**E. Costo y presupuesto.**
- Ids a cruzar = filas de la ventana (5 días, ~50/día → ~250; techo de lote 800 de T2). `= ANY($1::text[])` sobre
  PK: 1 viaje, índice de PK; `invoices.consultation_id` **sin índice declarado en el repo** (solo se verifica la
  única de `invoice_id`, `SQL_T4_verificacion.sql:14-19`) → la DDL de T5 lo añade (tabla pequeña hoy; crece con
  cada factura).
- Sondeo: 20 s por dispositivo con la pestaña visible (`useConsultationQueue.ts:69-72,196-201`) → 3 dispositivos ≈
  9 consultas/min. Pooler transaccional (`:6543`, `max: 5`): una sola sentencia, sin `PREPARE` con nombre ni estado
  de sesión → compatible.

**F. Concurrencia (2–3 recepcionistas).** Hoy dos puestos pueden abrir la misma consulta, editarla a la vez y
pulsar «Facturar»: gana el primer `acquireInvoiceClaim`, el otro recibe 409 **después** de haber rehecho el
formulario y de que la ruta haya releído Provet (`invoices/route.ts` previo al claim). Sin aviso previo. Ningún
dato de «quién la tiene abierta» existe en el servidor.

### 9.2 Diseño

**A. DDL (`docs/SQL_T5_cola.sql`, idempotente, lo corre Jean) — tabla nueva, `invoice_claims` intacta.**

Por qué **no** columnas en `invoice_claims`: el bloqueo se toma **antes** de que exista claim; meter una fila
«en edición» en la tabla de claims choca con `acquireInvoiceClaim` (`ON CONFLICT … WHERE status = 'annulled'`:
una fila `editing` haría fallar la emisión con 409) o obliga a añadir un sexto estado al guard fiscal. Tabla
aparte = el claim sigue siendo el único lock real **por construcción**.

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS consultation_edit_locks (
  consultation_id text PRIMARY KEY,
  editing_by      text NOT NULL CHECK (editing_by ~ '^[0-9a-f]{32}$'),  -- id de puesto (9.2-C)
  editing_role    text NOT NULL CHECK (editing_role IN ('admin','employee')), -- del JWT, nunca del cliente
  editing_since   timestamptz NOT NULL DEFAULT now(),
  editing_until   timestamptz NOT NULL,
  CHECK (editing_until > editing_since)
);
CREATE INDEX IF NOT EXISTS invoices_consultation_id_idx ON invoices (consultation_id);
COMMIT;
-- V1: columnas de consultation_edit_locks (5) · V2: índice de invoices
-- V3 (medición, solo lectura): filas de invoices sin claim que las respalde por consulta (caso B9)
SELECT i.consultation_id, count(*) AS filas, array_agg(DISTINCT i.status) AS estados
FROM invoices i
WHERE NOT EXISTS (SELECT 1 FROM invoice_claims c WHERE c.consultation_id = i.consultation_id)
GROUP BY i.consultation_id;
-- V4: conteo de invoice_claims por estado (línea base de la cola)
```

Sin FK a `invoice_claims` (no hay fila de claim al editar). Sin datos personales: el id de puesto es aleatorio.

**B. Estado por fila — función pura `src/mappers/queueState.ts`.** Entrada: claim (o `null`), resumen de
historial (`hasRows`, `hasLiveInvoice` = alguna fila no `Annulled`, `rejected` = la fila de `claim.invoice_id` es
`Rejected`), bloqueo vigente (o `null`), `deviceId` del que pregunta, `now` y `minAgeMinutes` (el mismo
`RECONCILE_MIN_AGE_MINUTES` de T6, mínimo 10). Salida:
`{ state, reason, invoiceId?, since?, editing?: { mine, role, until } }`. **Precedencia: claim > historial sin claim
> bloqueo > pendiente.**

| # | Claim | Otras condiciones | Estado | `reason` (texto en UI) | ¿Se puede pulsar «Facturar»? |
|---|---|---|---|---|---|
| 1 | — | sin historial, sin bloqueo ajeno vigente | **PENDIENTE** | — | sí |
| 2 | — | sin historial, bloqueo de **otro** puesto vigente | **EN_EDICIÓN** | «Abierta en otro puesto (recepción/admin) desde HH:MM» | sí, con aviso (9.2-E) |
| 3 | — | bloqueo **propio** vigente | **PENDIENTE** (`editing.mine`) | — | sí |
| 4 | — | **hay filas en `invoices`** (B9) | **FACTURADO** | `legacy_history`: «Facturada (registro sin claim)» | no (oculta como hoy) |
| 5 | `pending` | `attempt_started_at` ≥ now − N | **EN_PROCESO** | «Emitiéndose desde HH:MM» | no |
| 6 | `pending` | `attempt_started_at` < now − N | **ERROR** | `orphan_pending`: «Emisión sin confirmar; la revisión automática está en curso» | no |
| 7 | `unknown` | — | **ERROR** | `unknown`: `last_error` recortado | no |
| 8 | `emitted` | historial OK o sin fila (B3) | **FACTURADO** | `invoiceId`; sin fila: «Facturada (registro pendiente de reparar)» | no |
| 9 | `emitted` | fila de `claim.invoice_id` `Rejected` (B8) | **ERROR** | `dian_rejected`: «La DIAN rechazó la factura X» (la reconsulta es T11) | no |
| 10 | `annulling` | sin `last_error`, inicio ≥ now − N | **EN_PROCESO** | «Anulación en curso» | no |
| 11 | `annulling` | sin `last_error`, inicio < now − N | **ERROR** | `orphan_annulling` | no |
| 12 | `annulling` | con `last_error` (B6, 4.9) | **FACTURADO** | `annulment_unconfirmed`: `last_error` — la factura sigue vigente | no |
| 13 | `annulled` | — (B7) | **PENDIENTE** | `rebill`: «Factura X anulada; puede refacturarse» | **sí** (cierra B7) |
| 14 | estado no reconocido | — | **ERROR** | `unknown_status` | no (nunca se lee como «sin claim») |

- El bloqueo **nunca** cambia un estado de claim (filas 5–14 lo ignoran). En 13 (`annulled`) el bloqueo ajeno sí
  aplica → EN_EDICIÓN.
- `credit_note_claims` **no** cambia el estado de la fila: la consulta ya está FACTURADA y la NC parcial vive en
  su propia cola. No entra en el cruce (no hace falta para decidir «¿se puede facturar?»).
- `reconcile_absent_count`/«ausencia probada» no cambian el estado (fila 6 ya es ERROR); el detalle sigue en el
  panel admin de 6.11 (requiere `audit_events`, demasiado caro por sondeo).

**C. Identidad del bloqueo hoy y migración a T8.**
- `editing_by` = **id de puesto**: 32 hex (UUID v4 sin guiones, como `generateIdempotencyKey`) generado una vez por
  navegador y guardado en `localStorage` (`fact_vet.deviceId`). Dos pestañas del mismo navegador = mismo puesto
  (no se avisan entre sí: es la misma persona). Lo envía el cliente en `X-Device-Id`; el servidor valida la forma
  (Zod) y **no** confía en él para nada fiscal: falsificarlo solo altera avisos.
- `editing_role` lo pone el **servidor** desde el JWT (`admin` → `admin`, si no `employee`).
- La UI nunca recibe el `editing_by` ajeno: solo `editing.mine` (comparado en el servidor), `role` y `until`.
- **T8:** `ALTER TABLE consultation_edit_locks ADD COLUMN editing_user_id text` (nullable) y la UI muestra el
  nombre; `editing_by` sigue siendo el puesto (una persona con dos equipos sigue viendo el aviso, que es correcto).
  Sin migración de datos: los bloqueos duran segundos.

**D. Cruce en `GET /api/consultations` — 1 consulta por carga, fuera de la caché.**
- Nuevo `src/services/queueStateStore.ts` → `readQueueState(ids, deviceId, deadline)`:
  ```sql
  SELECT q.id,
         c.status, c.invoice_id, c.last_error, c.attempt_started_at,
         (now() - c.attempt_started_at) > make_interval(mins => $2) AS stale,
         h.has_rows, h.has_live, h.claim_row_status,
         l.editing_role, l.editing_until, (l.editing_by = $3) AS mine
  FROM unnest($1::text[]) AS q(id)
  LEFT JOIN invoice_claims c ON c.consultation_id = q.id
  LEFT JOIN LATERAL (
    SELECT count(*) > 0 AS has_rows,
           bool_or(i.status <> 'Annulled') AS has_live,
           max(i.status) FILTER (WHERE i.invoice_id = c.invoice_id) AS claim_row_status
    FROM invoices i WHERE i.consultation_id = q.id
  ) h ON true
  LEFT JOIN consultation_edit_locks l ON l.consultation_id = q.id AND l.editing_until > now()
  ```
  El «stale» y la vigencia del bloqueo se calculan con el `now()` de **Postgres** (un solo reloj para todos los
  puestos y lambdas). Ids vacíos → `[]` sin tocar la BD.
- **Orden en la ruta:** `queueReadCache.run` → `readQueueState` (ids de `rows`) → filas **nuevas**
  `{ ...row, queueState }` (nunca mutar el payload congelado) → `NextResponse.json` → `scheduleQueueReconciliation`
  (`:114`, sin cambios). Un hit de caché **sí** ejecuta el cruce (es por petición).
- **Timeout:** `min(5 s, restante del deadline)` con `Promise.race`; al vencer se responde sin estado (la consulta
  de solo lectura puede terminar en segundo plano; no hay transacción abierta).
- **Fallo de BD** (error o timeout): **200** con las filas de Provet, `queueState: null` en cada una y
  `meta.queueState: "unavailable"`. No 502: la lista de Provet sigue siendo útil y la emisión sigue protegida por
  el claim (que también necesita la BD). La UI muestra un aviso persistente y **vuelve al filtro por historial**
  (comportamiento de hoy) para no mostrar como pendiente lo facturado.
- Respuesta (aditiva): `rows[i].queueState`, `meta.queueState: "ok" | "unavailable"`, `meta.serverNow`.

**E. Bloqueo blando — `POST|DELETE /api/consultations/[id]/editing`.**
- `requireSession` (empleado o admin); `X-Device-Id` obligatorio (400 si falta o mal formado); `id` de consulta
  validado con la misma forma que la emisión.
- **Adquirir/renovar** (`POST`, cuerpo `{ takeover?: boolean }`), **una sentencia**:
  ```sql
  WITH pruned AS (DELETE FROM consultation_edit_locks WHERE editing_until < now() - interval '1 hour')
  INSERT INTO consultation_edit_locks AS l (consultation_id, editing_by, editing_role, editing_until)
  VALUES ($1, $2, $3, now() + make_interval(secs => $4))
  ON CONFLICT (consultation_id) DO UPDATE
    SET editing_by = EXCLUDED.editing_by, editing_role = EXCLUDED.editing_role,
        editing_since = CASE WHEN l.editing_by = EXCLUDED.editing_by THEN l.editing_since ELSE now() END,
        editing_until = EXCLUDED.editing_until
    WHERE l.editing_by = EXCLUDED.editing_by OR l.editing_until <= now() OR $5
  RETURNING editing_by = $2 AS held
  ```
  Sin fila devuelta → el bloqueo es de otro puesto: se responde `200 { held: false, holder: { role, since, until } }`
  (lectura aparte solo en ese caso). `takeover: true` ($5) pisa el ajeno.
- **Liberar** (`DELETE`, y `POST …/editing?release=1` para `navigator.sendBeacon`): `DELETE … WHERE
  consultation_id = $1 AND editing_by = $2` (solo el propio).
- **TTL = 90 s**, renovación cada **30 s** mientras el drawer esté abierto **y** la pestaña visible (3 latidos
  perdidos = expirado). Constantes exportadas, sin env var.
- **Nunca bloquea la emisión:** ni `POST /api/invoices` ni ninguna otra ruta fiscal lee esta tabla (test de grafo
  de importaciones, patrón de 2.15). Un fallo del endpoint de bloqueo **no** impide abrir el drawer ni facturar
  (el aviso dice «no se pudo comprobar si otro puesto la tiene abierta»).
- Auditoría: solo `takeover` (`queue.edit_takeover`, `consultation_id`, `outcome: ok`) vía `withAudit`; latidos y
  liberaciones **no** se auditan (ruido).

**F. Escenarios de concurrencia.**

| Escenario | Qué pasa |
|---|---|
| A y B abren la misma consulta | A adquiere. B recibe `held:false` → drawer con aviso «Abierta en otro puesto desde HH:MM» y botones «Cerrar» / «Continuar de todos modos» (takeover). La cola de C muestra EN_EDICIÓN en el siguiente sondeo |
| B toma el control (takeover) | El siguiente latido de A devuelve `held:false` → A ve «Otro puesto tomó esta consulta»; **su botón «Facturar» sigue activo** (soft) |
| Ambos pulsan «Facturar» | El primer `acquireInvoiceClaim` gana; el otro recibe el 409 de siempre (`claimConflictMessage`). **Ninguna diferencia fiscal respecto a hoy** |
| El bloqueo expira a mitad de edición (red caída > 90 s, pestaña oculta) | El siguiente latido lo re-adquiere si nadie lo tomó; si otro lo tomó → aviso como arriba. La emisión no se ve afectada |
| Se cierra el navegador / la pestaña | `pagehide` → `sendBeacon` de liberación; si no llega, expira en ≤ 90 s |
| Emisión correcta | No se toca el bloqueo en la ruta fiscal; el drawer se cierra → `DELETE`. Aunque quedara, la fila pasa a FACTURADO (el claim domina) |
| Mismo navegador, dos pestañas | Mismo puesto → sin aviso entre ellas (el claim sigue protegiendo) |
| BD caída | Cola: estado `unavailable` + filtro por historial. Bloqueo: aviso «no se pudo comprobar». Emisión: falla en el claim como hoy |

**G. Interacciones.**
- **T6:** el disparo `after()` de 6.10 queda **después** del cruce y de construir el 200, sin cambios (tests de 6.10
  en verde = aceptación). Lo que la pasada cierre (`emitted`, `unknown` ambiguo, liberación) se ve en el **siguiente
  sondeo** (≤ 20 s), no en la respuesta que la disparó. El panel admin (6.11) no cambia: sigue siendo el lugar de la
  «ausencia probada» y del botón «Liberar». T5 añade `meta.serverNow` para que la edad de un `pending` se calcule
  con el reloj del servidor.
- **T7 (sonido):** T5 garantiza ids estables y estado del servidor. La regla de T7 será «suena si aparece un id en
  PENDIENTE que no estaba en PENDIENTE en el sondeo anterior», lo que incluye una consulta re-facturable tras
  anulación (fila 13) o liberada por T6. El estado EN_EDICIÓN de otro puesto **no** debe sonar. T5 no implementa
  nada de esto.
- **T8:** columna `editing_user_id` (9.2-C). `emitted_by` es T8.
- **T11:** `dian_rejected` (fila 9) se lee hoy del historial; T11 lo hará fiable con la reconsulta y podrá añadir
  un estado propio.
- **T13:** tras 9.3-7 la cola ya no depende de cargar el historial entero → el historial puede paginarse sin
  romper la cola. **T5 debe cerrarse antes que la paginación de T13** (ya lo está por orden).

### 9.3 Microtareas

Orden = numeración. 👤 = requiere a Jean. Cada commit deja los 3 gates en verde. **Ningún código que lea
`consultation_edit_locks` o el índice nuevo se despliega antes de 5.2.** 5.3 y 5.4 son puros/testeables sin BD real.

- [x] **5.1 — SQL de T5 (tabla de bloqueo + índice de `invoices`) y test de forma**
  - Modelo: **Opus** — esquema de BD. Salvaguarda: `/code-review high`.
  - Archivos: `docs/SQL_T5_cola.sql` (nuevo), `src/test/editLocksSchema.test.ts` (nuevo).
  - Cambio: §9.2-A. Transacción con `lock_timeout`; V1–V4. Test de forma: el `CHECK` de `editing_role` contiene
    cada rol de `CredentialRole`; el de `editing_by` coincide con el regex de `X-Device-Id` (constante compartida);
    el SQL **no** contiene `invoice_claims` fuera de las consultas V (patrón `invoiceClaimsSchema.test.ts`).
  - Aceptación: idempotente (2 ejecuciones = mismos V1–V4), probado en Postgres 16 local como 6.1; mutaciones (quitar
    un rol, tocar `invoice_claims`) rompen ≥ 1 test; gates.
  - Commit: `feat(db): T5 SQL — soft edit locks table and invoices.consultation_id index`
  - Depende de: —.
  - **Hecho (2026-10-05):** una transacción (`lock_timeout = 5s` → tabla → índice → **RLS sin políticas + `REVOKE
    ALL … FROM anon, authenticated`**, como el resto de `public`; añadido por `/code-review high`, no estaba en
    §9.2-A) y V1 (columnas), V1b (PK + 3 `CHECK`), V1c (RLS, 0 políticas, `anon` sin privilegios, `backup_reader`
    con `SELECT`), V2 (índices de `invoices`), V3 (B9, con `max(created_at)` para decidir la ventana de 5 días), V4
    (claims por estado + bloqueos). Constante compartida nueva `src/mappers/deviceId.ts`: `DEVICE_ID_PATTERN` y
    `generateDeviceId()` (UUID sin guiones, 32 hex). **Corrige §9.2-C:** «como `generateIdempotencyKey`» era
    erróneo — esa función recorta a 30 caracteres y fallaría el `CHECK`; **5.6/5.8 usan `generateDeviceId`**.
    **Correrlo fuera del horario de atención:** `CREATE INDEX` detiene las escrituras de `invoices` hasta el
    `COMMIT` y las nuevas hacen cola detrás de su espera (encabezado del script). **Probado en Postgres 16 local**
    con `invoices`/`invoice_claims` mínimos y los roles de Supabase (`anon`/`authenticated` con privilegios por
    defecto, `backup_reader` con los *default privileges* de T3): ×2 → V1–V4 idénticos (solo `NOTICE … skipping`);
    los 3 `CHECK` rechazan mayúsculas, 31 hex, rol `root` y `until ≤ since`; el upsert de §9.2-E corre y devuelve
    `held = t`; `SET ROLE anon` → `permission denied`; con una fila de `invoices` bloqueada → `ROLLBACK` a los 5 s y
    0 objetos creados. Test: 10 casos; mutaciones (quitar `employee`, tocar `invoice_claims`, otro regex, quitar
    `lock_timeout`, índice sin `IF NOT EXISTS`) rompen 1 cada una; `Record<CredentialRole, true>` hace fallar `tsc`
    si el tipo cambia.

- [x] **5.2 — 👤 Jean corre el SQL y se registra el resultado (incl. medición B9)**
  - Modelo: **Haiku** — solo registro.
  - Archivos: este informe.
  - Cambio: Jean corre `docs/SQL_T5_cola.sql` y pega V1–V4. **V3 decide la fila 4 de 9.2-B:** si hay
    consultas con historial y sin claim **dentro** de la ventana de 5 días, se listan en §H.
  - Aceptación: tabla con 5 columnas y 3 `CHECK`; índice presente; V3 y V4 registrados.
  - Commit: `docs: record T5 SQL verification`
  - Depende de: 5.1.
  - **Resultado (2026-10-05, aplicado y verificado por Claude a petición de Jean, vía el conector de Supabase; el
    script no se corrió desde el SQL Editor):** antes: tabla inexistente, `invoices` con 6 filas, 1 consulta activa
    (la propia). Se ejecutó la parte transaccional (`lock_timeout 5 s`) sin error; después, V1–V4:
    V1 = 5 columnas (`editing_since` `timestamptz` `NOT NULL` `now()`; el resto `NOT NULL`); V1b = PK + 3 `CHECK`
    (`editing_by` 32 hex, `editing_role` `admin`/`employee`, `editing_until > editing_since`); V1c = RLS `true`, **0
    políticas, `anon` sin privilegios (`false`), `backup_reader` con `SELECT` (`true`)**; V2 = `invoices_pkey` +
    `invoices_consultation_id_idx` **+ `idx_invoices_consultation`**; V4 = `invoice_claims`: 4 `emitted`;
    `consultation_edit_locks`: 0. **V3 (B9):** 2 consultas con historial y sin claim, `19` (`Draft`, 2026-09-05) y `38`
    (`Draft`, 2026-09-04): las 2 filas `Draft` de antes del corte (SQL_T4 consulta 4), **ninguna dentro de la ventana de 5
    días**; la fila 4 de §9.2-B no cambia (B9 = FACTURADA solo cuenta lo de la ventana). Vercel: deploy de `c922395`
    en `READY`; los runs programados de «Reconcile claims» del 21:31 y 22:30 UTC en verde.

- [x] **5.3 — Regla pura del estado de la cola**
  - Modelo: **Opus** — mapea estados de `invoice_claims`. Salvaguarda: `/code-review high`.
  - Archivos: `src/mappers/queueState.ts` (nuevo) + test.
  - Cambio: §9.2-B (14 filas) con tipo `QueueState` exportado (lo reusan ruta y UI); `minAgeMinutes` con el suelo
    10 de T6 (reutilizar la constante/clamp de `claimReconciler.ts`, no copiarla).
  - Aceptación: un test por fila de la tabla; estado desconocido → ERROR; `annulled` → PENDIENTE (B7); historial sin
    claim → FACTURADO (B9); bloqueo nunca altera 5–12, 14; mutación «claim `annulled` → FACTURADO» y «sin claim +
    historial → PENDIENTE» rompen ≥ 1 test cada una; gates.
  - Commit: `feat(queue): pure per-row billing state from claims, history and soft lock`
  - Depende de: —.
  - **Hecho (2026-10-05):** `queueRowState(input)` → `{ state, reason, message, invoiceId?, creditNoteId?, since?,
    editing? }`; `QueueState` = `PENDIENTE | EN_EDICION | EN_PROCESO | FACTURADO | ERROR` (ASCII); `canBill(state)`
    (solo PENDIENTE y EN_EDICION). El suelo y el redondeo vienen de `claimReconciliation.ts` (`MIN_AGE_FLOOR_MINUTES`,
    `clampMinutes` y el nuevo `attemptOlderThan`, que `decideClaim` también usa ahora): **la constante vive en
    `src/mappers/claimReconciliation.ts`, no en `claimReconciler.ts`** como decía el plan. Desvíos de §9.2-B:
    (a) `message` no lleva horas («desde HH:MM» lo compone la UI con `since`; el reloj es el de Postgres);
    (b) **fila 13: `markClaimAnnulled` sobrescribe `invoice_id` con el id de la NC** → sale como `creditNoteId`, no
    `invoiceId`, y el texto es «Factura anulada (nota crédito X)»: el id de la factura anulada no está en el claim;
    (c) EN_EDICION siempre lleva `reason: editing_elsewhere` (también en 13 con bloqueo ajeno; `creditNoteId` se
    conserva); (d) `hasLiveInvoice` no se recibe: ninguna de las 14 filas lo usa (fila 4 = cualquier fila, respuesta 5
    de Jean); (e) `editing` solo aparece donde el bloqueo cuenta (1–3, 13); (f) fila 8 sin la fila de **su**
    `invoice_id` → `history_missing` aunque haya filas de facturas anteriores; (g) `annulling` viejo **sin**
    `invoice_id` → ERROR con «requiere revisión manual» (el reconciliador lo salta, `notOurs`). Tests: 39 (una por
    fila + bloqueo vs. 5–12/14 por igualdad estricta con/sin bloqueo propio/ajeno + suelo + entradas inválidas →
    `RangeError`). Mutaciones: `annulled` → FACTURADO rompe 2, sin claim + historial → PENDIENTE rompe 1, bloqueo en
    todos los estados rompe 10, estado desconocido → PENDIENTE rompe 4, sin suelo rompe 3.

- [x] **5.4 — Lectura cruzada en una consulta**
  - Modelo: **Opus** — lee `invoice_claims` y decide qué ve la recepción. Salvaguarda: `/code-review high`.
  - Archivos: `src/services/queueStateStore.ts` (nuevo) + test.
  - Cambio: §9.2-D (`readQueueState(ids, deviceId, deadline)`): una sentencia, `now()` de Postgres, timeout
    `min(5 s, restante)`, ids vacíos → sin BD. Devuelve filas crudas tipadas; la decisión es de 5.3.
  - Aceptación: test con pool simulado: exactamente **1** `query` para N ids; parámetros `text[]`; timeout →
    error tipado; probado en Postgres 16 local con el DDL de 5.1 + `invoice_claims` de 6.1 (B3, B7, B9, bloqueo
    vencido/ajeno/propio); gates.
  - Commit: `feat(queue): single-query claims/history/lock cross for the queue`
  - Depende de: 5.1 (DDL local); despliegue tras 5.2.
  - **Hecho (2026-10-05):** `readQueueState(ids, deviceId | null, deadline)` → `{ serverNow, rows: Map<id,
    { claim, history, lock }> }`: las entradas de `queueRowState` (5.3) salvo `now`/`minAgeMinutes`, sin decidir nada.
    Desvíos de §9.2-D: (a) **sin `stale` ni `has_live` en el SQL**: 5.3 calcula la antigüedad con `serverNow` (= `now()`
    de Postgres de la transacción, el mismo con el que se filtra el bloqueo) y no usa `has_live`; parámetros = `$1
    text[]` de ids y `$2` = puesto (`NULL` sin `X-Device-Id` → `mine` falso por `COALESCE`); se añade
    `editing_since` (5.3 lo necesita). (b) **Tope en los dos lados** (`/code-review high` #1/#2): el `Promise.race` de
    `min(5 s, restante)` cubre también la espera de conexión del pool (hasta 10 s), y la conexión que llega tarde se
    devuelve sin usar; en el servidor, `BEGIN READ ONLY; SET LOCAL statement_timeout = <restante>` (patrón de
    `listAuditEvents`) → un SELECT abandonado no ocupa una de las 5 conexiones de las rutas fiscales. Por eso son 3
    sentencias de cliente (`BEGIN+SET`, **1 SELECT**, `COMMIT`), no 1: el criterio «1 consulta para N ids» se cumple
    como 1 SELECT del cruce, nunca uno por id. (c) Ids repetidos se consultan una vez; ids vacíos → `serverNow: null`
    sin BD (5.5 decide qué poner en `meta.serverNow`). Errores: `QueueStateReadError` con `code` `budget_exhausted`
    (sin BD), `timeout` (carrera o `57014`), `query_failed` (con `cause`), `invalid_row` (fila sin estado, `attempt_
    started_at` nulo/ilegible, rol de bloqueo fuera del `CHECK`, id faltante o repetido: nunca un PENDIENTE
    silencioso); `RangeError` solo por fallo del llamador (puesto mal formado, id no string o vacío). Tests: 24 con
    pool simulado; mutaciones (sin abandono, tope fijo, sin dedupe, sin `COALESCE`, bloqueo vencido incluido, sin
    deadline) rompen 1, 1, 1, 1, 1 y 3. **Probado en Postgres 16 local** con el DDL de 5.1 y un `invoice_claims` con
    el `CHECK` de 6.1: 14 consultas (+1 repetida) → 3 sentencias y 1 SELECT; B3 → `history_missing`, B7 → `rebill`
    con `creditNoteId`, B9 → `legacy_history`, bloqueo vencido → sin bloqueo, ajeno → EN_EDICION, propio → `mine`,
    ajeno sobre `emitted` → ignorado, `pending` 2/30 min → EN_PROCESO/ERROR, `Rejected` → `dian_rejected`, `annulling`
    con motivo → `annulment_unconfirmed`; sin puesto → `mine: false`; tabla bloqueada con tope de 1,5 s → `timeout` a
    los 1.502 ms y **0 sentencias del cruce vivas en el servidor**; tabla inexistente → `query_failed`. `/code-review
    high`: 6 hallazgos, 2 aplicados (#1, #2), 4 descartados/derivados → §H.

- [x] **5.5 — `GET /api/consultations` devuelve el estado por fila**
  - Modelo: **Opus** — frontera caché/claims y ruta de la que depende el disparo de 6.10. Salvaguarda:
    `/code-review high`.
  - Archivos: `src/app/api/consultations/route.ts` + `route.test.ts` (+ mock en `route.tenant.test.ts`).
  - Cambio: §9.2-D (orden, filas nuevas, `X-Device-Id` opcional en el GET para `editing.mine`, `meta.queueState`,
    `meta.serverNow`).
  - Aceptación: hit de caché → 1 cruce y 0 llamadas a Provet; el payload cacheado sigue congelado e idéntico; fallo/
    timeout de BD → 200 con `queueState: null` y `meta.queueState: "unavailable"`; **todos los tests de 6.10 en
    verde sin cambios** y el disparo sigue después del 200; 502/503 de Provet no consultan la BD; `settings/mapping`
    sin cambios; gates.
  - Commit: `feat(queue): authoritative per-row state in the consultations response`
  - Depende de: 5.3, 5.4.
  - **Hecho (2026-10-05):** tras `queueReadCache.run`, `crossQueueState` = `readQueueState` (5.4) + `queueRowState`
    (5.3) con `now` = `serverNow` de Postgres y `minAgeMinutes` = `RECONCILE_MIN_AGE_MINUTES` (suelo 10 en 5.3).
    Respuesta aditiva: `rows[i].queueState` (`QueueRowState` o `null`, filas **nuevas**: el payload cacheado sigue
    congelado y sin `queueState`), `meta.queueState: "ok" | "unavailable"`, `meta.serverNow` (ISO). **Decisión de
    `meta.serverNow`:** `null` si el cruce falló **o** no hubo filas (sin ids no hay consulta ni reloj; nada que
    envejecer). `X-Device-Id` se valida con `DEVICE_ID_PATTERN`; ausente o mal formado → `null` (cierra «5.4, para 5.5»
    de §H: nunca 400/500 del sondeo). **Cualquier** fallo (`QueueStateReadError`, `RangeError` de una fila imposible o
    un bug) → 200 con `queueState: null` en cada fila y `unavailable`; se registra solo el `code` (un error que no es
    `QueueStateReadError` se registra entero: es un bug). 502/503 de Provet y 401 no tocan la BD. El disparo de 6.10
    sigue después del 200 (también con el cruce fallido). Lectura de `RECONCILE_MIN_AGE_MINUTES` movida a
    `minAgeMinutesSetting()` de `src/mappers/claimReconciliation.ts` (junto con `DEFAULT_MIN_AGE_MINUTES`), que ahora
    usa también `reconcileSettings`: la cola marca ERROR justo cuando el reconciliador puede empezar a decidir, sin
    importar `claimReconciler` (que el test de la ruta simula). **Desvío de la aceptación:** «tests de 6.10 sin cambios»
    no se cumple al pie de la letra: «la respuesta es idéntica con y sin la pasada» comparaba el cuerpo exacto, que
    ahora lleva `queueState`/`meta.queueState`/`meta.serverNow`; se actualizó solo el valor esperado (la propiedad
    probada —idéntica con y sin pasada— se mantiene). Igual con `meta` en 2.15 y la comparación de filas de
    `route.tenant.test.ts` (que simula el cruce: sin claim → PENDIENTE). `settings/mapping` sin cambios. Tests nuevos:
    14 (estado por fila; antigüedad con el reloj de Postgres y el ajuste de edad mínima con su suelo; hit de caché → 1
    cruce y 0 Provet; payload cacheado congelado e intacto; 4 fallos → `unavailable`; fila imposible → `unavailable`;
    cruce fallido sigue disparando 6.10; 502/503/401 sin BD; `X-Device-Id` válido/ausente/mayúsculas/31/33 hex;
    bloqueo propio/ajeno sin filtrar el id de puesto). Mutaciones: reloj de la lambda rompe 2, edad mínima fija 1, sin
    validar el puesto 1, propagar el error 6, mutar el payload cacheado 24. Gates: `tsc` y 2636 tests en verde.
    `/code-review high`: 9 hallazgos, 3 aplicados (un solo control de `serverNow`, docstring de registro, simulacro con
    ids vacíos), 6 descartados/derivados → §H.

- [x] **5.6 — Endpoint de bloqueo blando**
  - Modelo: **Opus** — esquema/escrituras de BD y autorización de una ruta nueva. Salvaguarda: `/code-review high`.
  - Archivos: `src/app/api/consultations/[id]/editing/route.ts` (nuevo), `src/services/editLockStore.ts` (nuevo),
    `src/mappers/auditEvent.ts` (`queue.edit_takeover`) + tests.
  - Cambio: §9.2-E (adquirir/renovar/takeover en una sentencia, liberar solo el propio, `sendBeacon`, TTL 90 s).
    Test de grafo: ninguna ruta de `invoices`/`credit-notes`/`partial-credit-notes` importa `editLockStore`.
  - Aceptación: dos puestos → el 2.º `held:false` con `holder`; takeover → el 1.º pierde en su siguiente latido;
    bloqueo vencido → lo toma otro; `DELETE` ajeno no borra; sin sesión 401; `X-Device-Id` inválido 400; rol tomado
    del JWT aunque el cuerpo diga otra cosa; gates.
  - Commit: `feat(queue): soft edit lock endpoint (advisory only, never gates emission)`
  - Depende de: 5.1 (DDL local); despliegue tras 5.2.
  - **Hecho (2026-10-06):** `src/services/editLockStore.ts` (`acquireEditLock`, `releaseEditLock`, `EditLockError`,
    `EDIT_LOCK_TTL_SECONDS = 90`, `EDIT_LOCK_HEARTBEAT_SECONDS = 30`, `EDIT_LOCK_TIMEOUT_MS = 5 s`) y
    `POST|DELETE /api/consultations/[id]/editing`. Respuestas: `200 { held: true, consultationId, since, until,
    tookOver, ttlSeconds, heartbeatSeconds }` · `200 { held: false, consultationId, holder: { role, since, until } }`
    (nunca el `editing_by` ajeno) · release `200 { released, consultationId }` · 400 `invalid_consultation_id`
    (`consultationIdSchema`, la forma de la emisión), `invalid_device_id`, `invalid_payload` (cuerpo `{ takeover?:
    boolean }` estricto; vacío = latido) · 401 del guard · 503 `edit_lock_unavailable` («no se pudo comprobar»). Rol
    del JWT (`admin` → `admin`, si no `employee`); un `role` en el cuerpo es 400. Desvíos de §9.2-E: (a) **la
    adquisición son 2 sentencias en una transacción**: `SELECT … FOR UPDATE` de la fila actual + el upsert de §9.2-E
    (sigue siendo **una** la sentencia que decide); la primera fija el titular previo, así `tookOver` (auditoría) es
    exacto y, si el upsert rechaza, el titular sale de esa fila sin otra lectura (solo si no existía —primer insert
    concurrente— se lee aparte, con la fila bloqueada por el upsert rechazado). (b) La poda de bloqueos muertos hace
    1 h va en el mismo upsert con **`FOR UPDATE SKIP LOCKED`** y excluye `$1`. (c) `sendBeacon` no puede enviar
    cabeceras: **en una liberación** (`DELETE` o `POST ?release=1`) el puesto se acepta también en `?deviceId=`
    (la cabecera manda si está); al adquirir solo la cabecera. (d) Tope en los dos lados: carrera de 5 s que cubre la
    espera de conexión y `SET LOCAL statement_timeout` **re-armado antes de cada sentencia con lo que queda** (nunca
    0, que lo desactivaría). (e) Auditoría `queue.edit_takeover` solo si el takeover **desplazó** a otro puesto
    (`code: taken_over`, `outcome: ok`, `consultation_id` del 200); un takeover respondido con 503 o que lanzó →
    `uncertain` (la transacción abandonada puede confirmar); latidos, rechazos, liberaciones y takeover sin titular
    no se registran. Test de grafo: **solo** la ruta de edición alcanza `editLockStore` (todas las demás rutas,
    incl. `invoices`/`credit-notes`/`partial-credit-notes`); el recorredor de 2.15 pasa a `src/test/importGraph.ts`
    (compartido con `queueReadCache.test.ts`). Tests: 49 del store (pool simulado + grafo, un caso por ruta), 26 de la ruta (modelo en memoria
    de la sentencia: dos puestos, takeover → el 1.º pierde en su latido, vencido → lo toma otro, `DELETE` ajeno no
    borra, 401, `X-Device-Id` ausente/mayúsculas/31/33 hex/UUID con guiones → 400, rol del JWT, beacon, auditoría), 11
    del describer. Mutaciones: poda sin excluir `$1` rompe 2, `DELETE` sin `editing_by` 1, takeover siempre 1, rol fijo
    `admin` 5, puesto por query al adquirir 2, auditar todo takeover 3, `invoices/route.ts` importando el store 2.
    **Probado en Postgres 16 local** con el DDL de 5.1: A toma; A renueva (`since` igual, `until` avanza); B →
    `held:false` con titular `employee`; B takeover → `tookOver: true`; latido de A → `held:false` (titular `admin`);
    takeover de B sobre lo propio → `tookOver: false`; `DELETE` de A → `released:false` y la fila sigue; vencido →
    C lo toma sin takeover; propio vencido → `since` nuevo; fila muerta de otra consulta podada y la de `$1`
    sobrescrita; carrera de 10 puestos → 1 ganador; fila bloqueada por otra transacción → `timeout` a los 5.000 ms;
    tabla inexistente → `query_failed`. **Estrés de la poda** (30 rondas × 8 adquisiciones concurrentes sobre filas
    muertas): sin `SKIP LOCKED` **239/240 fallan** (esperas cruzadas hasta el tope); con `SKIP LOCKED` 0/240.
    `/code-review high`: 7 hallazgos, 4 aplicados (#1 poda con `SKIP LOCKED`, #2 503 de takeover → `uncertain`, #3/#7
    `tookOver` exacto con `FOR UPDATE` en vez de la instantánea del `WITH prev`, #4 tope re-armado por sentencia), 2 →
    §H (#5, #6).

- [x] **5.7 — UI: la cola muestra el estado del servidor**
  - Modelo: **Sonnet** — UI; la regla está en 5.3.
  - Archivos: `src/app/page.tsx`, `src/components/ConsultationQueue.tsx`, `src/components/QueueStateBadge.tsx`
    (nuevo).
  - Cambio: `pendingRows` filtra por `queueState` (oculta FACTURADO, muestra el resto con insignia y `reason`);
    «Facturar» deshabilitado en EN_PROCESO/ERROR/FACTURADO, habilitado con aviso en EN_EDICIÓN; contador «N
    facturadas ocultas»; si `queueState` es `null` → filtro por historial de hoy + aviso persistente «No se pudo
    verificar el estado de facturación». La columna de estado deja de usar `invoiceStatus`.
  - Aceptación: B1–B10 de §9.1 se ven como en 9.2-B (test de componente con filas de cada estado); la paleta y
    densidad de `03_UI_UX_DESIGN_SPEC.md`; gates.
  - Commit: `feat(queue): render server billing state per row`
  - Depende de: 5.5.

- [x] **5.8 — UI: el drawer toma, renueva y suelta el bloqueo**
  - Modelo: **Sonnet** — UI y temporizadores; el endpoint ya decide.
  - Archivos: `src/hooks/useEditLock.ts` (nuevo, incl. id de puesto en `localStorage`), `src/app/page.tsx`,
    `src/components/QuickEditDrawer.tsx`.
  - Cambio: al abrir → `POST`; latido 30 s solo con el drawer abierto y la pestaña visible; al cerrar → `DELETE`;
    `pagehide` → `sendBeacon`; aviso con «Cerrar» / «Continuar de todos modos»; aviso si se pierde el bloqueo; el
    GET de la cola envía `X-Device-Id`. **El botón de emitir nunca se deshabilita por el bloqueo.**
  - Aceptación: tests del hook con reloj falso (latidos, pestaña oculta, pérdida, error de red → aviso sin bloqueo);
    `localStorage` no disponible → id en memoria por pestaña; gates.
  - Commit: `feat(queue): acquire, renew and release the soft lock from the edit drawer`
  - Depende de: 5.6, 5.7.
  - **Hecho (2026-10-06):** lógica sin React en `src/hooks/editLockController.ts` (`EditLockController`: `open` → `POST`,
    latido con el `heartbeatSeconds` de la respuesta (30 s por defecto) solo con la pestaña visible, `visibilitychange`
    → latido inmediato, `close` → `DELETE`, `pageHide` → `sendBeacon(?release=1&deviceId=)`, `takeover`); estados
    `idle|held|other|lost|unknown`. Una respuesta que llega tras cerrar se descarta y, si adquirió, se libera; un
    chequeo fallido no borra un aviso «otro puesto». `useEditLock` (envoltorio React), `deviceIdStorage.ts`
    (`getDeviceId`: `localStorage` `fact_vet.deviceId`, valor inválido se reemplaza, `localStorage` bloqueado → id en
    memoria por pestaña), `EditLockNotice.tsx` (aviso «Cerrar» / «Continuar de todos modos» = takeover; «Entendido»
    para perdido/sin comprobar). `useConsultationQueue` envía `X-Device-Id` en el GET. **`canSubmit` del drawer no lee
    el bloqueo** (el aviso es un componente aparte). Tests: 14 del controlador/aviso con reloj falso + 3 del id;
    mutaciones (latido sin mirar visibilidad, `inFlight` sin reiniciar) rompen 1 cada una.

- [x] **5.9 — Limpieza del estado falso del cliente**
  - Modelo: **Sonnet** — refactor cubierto por tests.
  - Archivos: `src/hooks/useConsultationQueue.ts`, `src/mappers/provetToQueue.ts`,
    `src/hooks/consultationQueueCache.ts`.
  - Cambio: retirar `setRowStatus`/la preservación de `invoiceStatus` en `mergeQueueRows` (§9.1-B) y la insignia
    «Borrador» de la cola; la caché de `sessionStorage` no rehidrata `queueState` como autoritativo (se marca
    obsoleto hasta el primer sondeo).
  - Aceptación: ningún consumidor de `invoiceStatus` en la cola (grep); la pantalla de mapeo intacta; gates.
  - Commit: `refactor(queue): drop client-invented invoice status from the queue`
  - Depende de: 5.7.
  - **Hecho (2026-10-06):** `invoiceStatus` eliminado de `ConsultationQueueRow` y de los dos constructores
    (`provetToQueue.ts`, `consultationQueue.ts`); `mergeQueueRows` y `setRowStatus` retirados (`decideAfterFetch`
    devuelve las filas vivas tal cual; `page.tsx` ya no escribe estado local tras emitir). La insignia «Borrador»
    ya no existía en la cola desde 5.7 (`StatusBadge` solo sirve al historial). La caché pasa a `v3` y
    `readQueueCache` descarta `queueState` al leer (el primer sondeo trae el estado real). Grep: ningún consumidor de
    `invoiceStatus` fuera de tests que afirman su ausencia. `settings/mapping` intacta. `tsc` limpio, 2752 tests.

- [x] **5.10 — 👤 Cierre de T5** _(cierre documental 2026-10-06; **prueba manual con 2 navegadores pendiente de Jean**, §9.6)_
  - Modelo: **Sonnet** — documentación.
  - Archivos: este informe, `PROJECT_STATE.md` (`### Resolved`).
  - Cambio: tabla de cierre contra el código (objetivo de §2 + B1–B10); prueba manual de Jean con 2 navegadores
    (abrir la misma consulta, takeover, cerrar pestaña, emitir en uno → FACTURADO en el otro ≤ 20 s).
  - Commit: `docs: close task 5 (authoritative queue and soft lock)`
  - Depende de: 5.1–5.9.

**Resumen de modelos:** Opus (+ `/code-review high`): 5.1, 5.3, 5.4, 5.5, 5.6 · Sonnet: 5.7, 5.8, 5.9, 5.10 ·
Haiku: 5.2. **Requieren a Jean:** 5.2 (SQL), 5.10 (prueba con 2 navegadores) y las respuestas de §9.5 antes de 5.3
(preguntas 1–3) y 5.7 (pregunta 4).

### 9.4 Riesgos y abiertos

- **B9 (historial sin claim):** si el cruce solo mirara claims, esas consultas saldrían PENDIENTES y
  `acquireInvoiceClaim` aceptaría una segunda factura. Mitigado con la fila 4 de 9.2-B. **No** se resuelve en
  T5 la protección en el servidor (la ruta de emisión sigue sin mirar `invoices`): → §H «(T5 plan)», decisión de Jean.
- **Fila 13 (refacturar tras anular) cambia el comportamiento visible:** hoy una consulta anulada desaparece; con
  T5 vuelve a la cola. Es lo que dice el contrato de `annulled` (`invoiceClaims.ts:44-50`), pero es nuevo para la
  recepción → pregunta 2.
- **`dian_rejected` desde el historial (fila 9):** el historial guarda el estado de la respuesta del POST, que
  T11 aún no refresca; puede quedar desfasado en ambos sentidos. Se muestra como ERROR informativo, no decide nada.
- **Sondeo + BD:** +1 consulta por sondeo y por dispositivo (≈ 9/min con 3 puestos). Si la BD se degrada, la cola
  sigue funcionando sin estado (filtro de hoy). No hay caché del cruce, a propósito (regla T5).
- **Reloj:** edades y vigencias con `now()` de Postgres; la UI solo formatea. Un desfase de reloj del navegador no
  afecta.
- **Id de puesto en `localStorage`:** borrar datos del navegador = puesto nuevo (el bloqueo viejo expira en 90 s).
  Navegación privada sin `localStorage` → id por pestaña.
- **Coste Vercel:** latidos solo con drawer abierto y visible (≈ 2/min por puesto editando). Insignificante frente
  al sondeo.
- **Sin garantía de aviso:** el bloqueo blando puede no avisar (latido perdido, BD caída). Es aceptable **solo**
  porque el claim sigue siendo el lock real; cualquier propuesta futura de «bloquear la emisión si está en
  edición» reabre este análisis.

### 9.5 Preguntas para Jean

1. **¿Tabla aparte (`consultation_edit_locks`) en vez de columnas `editing_by`/`editing_until` en
   `invoice_claims`?** Columnas en claims obligan a crear filas antes de la emisión y chocan con
   `acquireInvoiceClaim`. **Por defecto: tabla aparte** (mismos nombres de columna que §2).
2. **¿Una consulta anulada con NC `Accepted` vuelve a la cola como PENDIENTE («puede refacturarse»)?** Es el
   contrato de `annulled`; hoy queda oculta para siempre. **Por defecto: sí**, con la nota «Factura X anulada».
3. **¿TTL 90 s con latido 30 s, y «Continuar de todos modos» disponible para empleados (no solo admin)?** **Por
   defecto: sí** (es solo un aviso; el claim protege).
4. **¿Las FACTURADAS se ocultan de la cola (como hoy) o se muestran con insignia?** **Por defecto: ocultas**, con
   contador «N facturadas ocultas»; EN_PROCESO, EN_EDICIÓN y ERROR siempre visibles.
5. **¿Una consulta con fila en `invoices` y sin claim (B9) se trata como FACTURADA?** **Por defecto: sí** (es lo que
   hace hoy el filtro del navegador); V3 de 5.2 dirá cuántas hay.

**Respuestas de Jean (2026-10-05): acepta las respuestas por defecto de las 5 preguntas.**
1. **Tabla aparte** `consultation_edit_locks` (columnas `editing_by`/`editing_until`), sin tocar `invoice_claims`.
2. Una consulta **anulada con NC `Accepted` vuelve a la cola como PENDIENTE**, con la nota «Factura X anulada».
3. **TTL 90 s, latido 30 s**; «Continuar de todos modos» disponible **también para empleados** (es solo un aviso).
4. **FACTURADAS ocultas** con contador «N facturadas ocultas»; EN_PROCESO, EN_EDICIÓN y ERROR siempre visibles.
5. Fila en `invoices` sin claim (B9) = **FACTURADA**.

### 9.6 Cierre de T5 (2026-10-06, tras 5.9)

Comprobado contra el código (no contra este informe). `tsc` limpio, 2.752 tests.

**Objetivo de §2** (`/api/consultations` cruza con `invoice_claims` y devuelve estado por fila; bloqueo con expiración; el claim sigue siendo el único lock real):

| Pieza | Estado | Dónde está en el código |
|---|---|---|
| Estado por fila `PENDIENTE`/`EN_EDICIÓN`/`EN_PROCESO`/`FACTURADO`/`ERROR` desde el servidor | ✅ | `queueRowState` (`src/mappers/queueState.ts`), tabla 9.2-B filas 1–14 |
| Una consulta de BD por carga, fuera de la caché, reloj de Postgres | ✅ | `readQueueState` (`src/services/queueStateStore.ts`), `crossQueueState` en `consultations/route.ts` |
| Fallo de BD no rompe el 200 ni el disparo de T6 | ✅ | `meta.queueState = "unavailable"` y filas sin estado (5.5) |
| Bloqueo con expiración (TTL 90 s, latido 30 s, takeover) | ✅ | `editLockStore.ts`, `POST|DELETE /api/consultations/[id]/editing` |
| El bloqueo solo avisa | ✅ | ninguna ruta de emisión/anulación/NC importa `editLockStore` ni lee `consultation_edit_locks` (grep sobre `src/app/api/invoices`, `credit-notes`, `credit-note-queue`: 0); `canSubmit` del drawer no lee el bloqueo |
| La UI deja de inventar estado | ✅ | 5.7 (`partitionQueueRows`, `QueueStateBadge`) y 5.9 (`invoiceStatus`, `mergeQueueRows`, `setRowStatus` y «Borrador» retirados) |

**Casos B1–B10 de §9.1-B:**

| # | Estado | Cómo se resuelve |
|---|---|---|
| B1 otro dispositivo emitiendo | ✅ | fila 5 → EN_PROCESO, sin botón |
| B2 `unknown` | ✅ | fila 7 → ERROR con `last_error` |
| B3 `emitted` sin fila de historial | ✅ | fila 8 → FACTURADO (`history_missing`) |
| B4 `pending` huérfano | ✅ | fila 6 → ERROR `orphan_pending`, distinguible de B1 |
| B5 anulación en curso | ✅ | fila 10 → EN_PROCESO |
| B6 NC total no aceptada | ✅ | fila 12 → FACTURADO `annulment_unconfirmed` |
| B7 anulada y re-facturable | ✅ | fila 13 → PENDIENTE `rebill` (respuesta 2 de Jean) |
| B8 rechazada por la DIAN | ✅ | fila 9 → ERROR `dian_rejected` (la reconsulta es T11) |
| B9 historial sin claim | ✅ en la cola; ⚠️ **no en el servidor** | fila 4 → FACTURADO `legacy_history`; `POST /api/invoices` sigue sin mirar `invoices` (§H «(T5 plan)») |
| B10 historial caído y `localStorage` vacío | ✅ | con estado verificado la cola ya no depende del historial; sin él (`unavailable`) vuelve al filtro por historial y avisa (`unverified`) |

**T5 cerrada con excepciones.** Lo que **no** está:
- **Prueba manual con 2 navegadores: pendiente de Jean.** Guion: (1) abrir la misma consulta en A y B → B ve el aviso «Abierta en otro puesto»; (2) «Continuar de todos modos» en B → el siguiente latido de A avisa «Otro puesto tomó esta consulta» y su «Facturar» sigue activo; (3) cerrar la pestaña de A → el bloqueo desaparece en ≤ 90 s; (4) emitir en uno → FACTURADO en el otro en ≤ 20 s (un sondeo).
- **Protección en el servidor para B9** (guard en la ruta o claims `emitted` para esas filas): decisión de Jean, abierta (§H).
- **`invoices_consultation_id_idx` duplica `idx_invoices_consultation`** (§H 5.2): decisión de Jean.
- **Sin test de grafo de importaciones** que impida que una ruta fiscal importe `editLockStore`: la garantía hoy es el grep de arriba. Candidato a añadirse (patrón de 2.15).
- **Runbook `RESTAURACION_T3.md` corregido aquí:** ya no fija «6 tablas» con RLS (son 7 con `consultation_edit_locks`).

---

## 10. Tarea 11 — Seguimiento del estado DIAN (desglose)

Tercera del orden vigente (§2), tras T6 y T5. **Alcance:** volver a preguntar a Siigo, fuera de la petición de
emisión, el estado DIAN de los documentos que la app creó con `stamp.send: true` y que no están en un estado final;
leer el motivo de un rechazo (`GET /v1/invoices/{id}/stamp/errors`); reflejar `Rejected` («RECHAZADO_DIAN») en el
historial, la cola y Ajustes; y cerrar las NC que la DIAN acepta **después** del POST (salidas pendientes de §H
4.9/4.10). **Fuera:** timbrar desde la app (`POST /v1/invoices/{id}/stamp`), corregir/reenviar un documento rechazado
(se hace en Siigo Nube), anular en Siigo (`POST …/annul`), webhooks de Siigo, identidad por persona (T8: el actor es
`system`/sesión compartida), contrato de `mail.send` (T10).

### 10.1 Diagnóstico (medido en el código y en la BD, 2026-10-06, `e35228b`)

**A. Dónde vive hoy el estado DIAN y quién lo escribe.**

| Pieza | Dónde (línea) | Qué hace |
|---|---|---|
| Columna | `invoices.status text NOT NULL`, `CHECK (status IN ('Accepted','Draft','Rejected','Annulled'))` (**medido** vía MCP) | Único sitio del estado. **No hay** columna de «última consulta», de errores DIAN, de entorno ni de tipo de documento: 11 columnas (`invoice_id` PK, `invoice_number`, `cufe NOT NULL`, `status`, `consultation_id`, `payment_method`, `observations`, `emitted_at`, `form_snapshot`, `created_at`, `patient_name`) |
| Aplanado de la respuesta | `siigoInvoiceResponseSchema` (`src/schemas/siigo.ts:312-317`), `siigoCreditNoteResponseSchema` (`src/mappers/creditNote.ts:191-196`) | `stamp` ausente → `cufe: ""`, `status: "Draft"` |
| Estrechado | `mapSiigoInvoiceStatus` (`src/mappers/invoiceHistory.ts:87-91`) | cualquier texto fuera de los 4 valores → `"Draft"` |
| Escritura 1 (INSERT) | `insertHistoryRow` (`src/services/invoiceHistoryStore.ts:107-125`, `ON CONFLICT (invoice_id) DO NOTHING`) | Único INSERT. Lo llaman la emisión (`recordInvoiceEmission`, `:209`), la NC total y la parcial (`:273`, `:315`), la reparación 4.7 y el reconciliador T6. El estado es **el de la respuesta del POST** (o del GET de la reparación) **y nunca cambia después** |
| Escritura 2 (UPDATE) | `invoiceHistoryStore.ts:248` y `invoiceHistoryRepair.ts:384` | solo `→ 'Annulled'` (original tras una NC total no `Rejected`) |
| `PUT` del navegador | eliminado en 4.6 (`invoice-history/route.ts` solo tiene `GET`, `:13-30`) | — |
| Lectores del estado | `GET /api/invoice-history` (`:20-26`, todo-o-nada); cola: `claim_row_status` (`queueStateStore.ts:36`) → `dian_rejected` (`queueState.ts:143-146`); UI: `StatusBadge`, XML y «Anular» solo si `Accepted` (`InvoiceHistory.tsx:157-161`), `handleAnnul` (`page.tsx:273`); detector de anulaciones (`annulment-detector/route.ts:48`) | |

⇒ **F11 confirmado:** el estado se escribe una vez y nada lo refresca. Ningún módulo llama a `/stamp/errors`
(grep: 0 usos en `src/`).

**B. 🔴 «Draft» hoy significa cuatro cosas distintas, indistinguibles en la BD.**
1. Documento creado con `stamp.send: false` (modo sandbox, `stampSendFor`, `provetToSiigo.ts:320`): nunca se envió a la DIAN; `Draft` es su estado **final**.
2. `stamp` ausente en una respuesta con `stamp.send: true` (forma no medida, §1.3 de `EVIDENCIA_APIS.md`).
3. Un `stamp.status` que no es uno de los 4 valores (p. ej. un estado intermedio que la doc no lista) → `mapSiigoInvoiceStatus` lo colapsa en `Draft`.
4. Un `Draft` real devuelto por Siigo tras pedir el envío (la DIAN aún no contestó).

Solo 2–4 deben refrescarse; 1 no (gastaría cupo para siempre). Hoy no hay forma de separarlos: falta **qué se pidió**
(`stamp.send`) y **qué devolvió Siigo en crudo**. Nota: el aplanado de `siigo.ts:312-317` contradice la letra de
`.clinerules §3` («tolerancia»): es una excepción deliberada (lanzar tras un POST OK fijaría el claim en `unknown`,
comentario `siigo.ts:284-292`). T11 **no** la cambia en el POST; el refresco usa un lector crudo propio que sí
distingue ausente / conocido / desconocido y **nunca** escribe un estado que no vio.

**Medido en producción (MCP, solo metadatos, hoy):** `credentials_config.mode = 'sandbox'`; `invoices` = **6 filas,
todas `Draft`, `cufe = ''`, de 2026-09**: 4 con claim `emitted` que apunta a ellas y **2 sin claim** (las B9 de §9);
`invoice_claims` = 4 `emitted`; `credit_note_claims` = 0. Las 6 son del caso 1 (sandbox, `stamp.send: false`): **ninguna
es candidata** a refresco y ninguna está rechazada. Un `Rejected` hoy solo podría venir en la respuesta del POST
(`page.tsx:414` lo trata); un rechazo **posterior** al POST sería invisible.

**C. Qué dice Siigo — documentado vs. medido.**

| Hecho | Fuente | Estado |
|---|---|---|
| `GET /v1/invoices/{id}` existe | `API_SIIGO_REFERENCIA_COMPLETA.md:209` [SDK]; ya en uso (`getInvoiceBody`, `invoiceReconciliation.ts:433-458`) | **OBS** (ruta y cuerpo; T12) |
| Su `stamp`: `{status, cufe, cude, observations, errors}` con `errors` **texto** | `…REFERENCIA…:473-474` [DOC] | **sin medir** con CUFE (§1.3) |
| Estados `Draft` (no enviada, sin CUFE) / `Accepted` / `Rejected` («debe corregirse y **reenviarse desde Siigo Nube**») | `…REFERENCIA…:486-491` [DOC], clase A′ → **gana la doc** | documentado |
| `stamp` ausente si no se pidió el envío | `EVIDENCIA_APIS.md` §1.1 [OBS] | medido |
| `GET /v1/invoices/{id}` de 3 facturas del sandbox: `stamp` ausente en 2, `{status: "Draft"}` en 1 | §H «Medición T12» (`scripts/medir-t12.ts:243-246`) | medido (no son de la app) |
| Listado sin `stamp` | §1.4 [OBS] | medido → el refresco exige **1 GET por documento** |
| `GET /v1/invoices/{id}/stamp/errors` | `…REFERENCIA…:213` [SDK]: **solo ruta y verbo**; ninguna forma de respuesta en el repo; «de una factura rechazada» (`:1214`) | **sin documentar ni medir** |
| `/stamp/errors` de una NC | no aparece en el catálogo (`…REFERENCIA…:218-225`) | **no existe documentado** → para NC solo `stamp.errors` del GET |
| `GET /v1/credit-notes/{id}` | `…REFERENCIA…:224` [SDK]; ya en uso (`fetchCreditNoteDetail`, `creditNoteReconciliation.ts:172-200`) | ruta en uso; `stamp` sin medir |
| ¿El rechazo llega en la respuesta del POST o después? ¿Un `Rejected` corregido en Siigo Nube conserva el mismo `id`? ¿Qué texto trae un estado intermedio? | — | **NO SE SABE** (P-1) |

`scripts/medir-t12.ts` no responde esto: mide estructura de ítems y solo **presencia** de `stamp`; nunca llama a
`/stamp/errors`, y requiere credenciales (sandbox para T12; para un `stamp` con CUFE hacen falta las de producción, P-1).

**Regla de diseño que se deriva (fail-closed, conforme a la forma documentada):**
- Solo `stamp.status === "Accepted"` **con** `cufe` (factura) / `cude` o `cufe` (NC) no vacío cambia a `Accepted`.
  `Accepted` sin CUFE = anomalía (auditoría, sin escritura).
- Solo `stamp.status === "Rejected"` cambia a `Rejected`.
- `stamp` ausente, `Draft`, texto desconocido, 404, timeout, no-2xx, cuerpo ilegible → **sin cambio**; se guarda el
  estado crudo (≤ 50 caracteres) y la hora del chequeo. Nunca se infiere nada de un error.
- `/stamp/errors` **nunca decide** un estado: es texto para la persona. Parser permisivo (texto, arreglo de textos, o
  arreglo de objetos con `message`/`description`/`code`), truncado a 2.000 caracteres; cualquier otra forma →
  «Siigo no devolvió un detalle legible» + las claves que vinieron. Se lee una vez por paso a `Rejected`.
- Transiciones permitidas (monótonas): `Draft → Accepted`, `Draft → Rejected`, `Rejected → Accepted` (corregida y
  reenviada en Siigo Nube, [DOC]). **Nunca** desde `Accepted` ni desde `Annulled`; un `Rejected` o `Draft` leído sobre
  una fila `Accepted` = anomalía auditada, sin escritura.

**D. Claims: ¿qué hace un rechazo DIAN con el claim? — la regla y su evidencia.**

| Documento rechazado | Estado del claim hoy | Regla T11 | Evidencia |
|---|---|---|---|
| Factura `Rejected` | `emitted` (`markClaimEmitted` sin mirar el estado, `invoiceHistoryStore.ts:218`) | **sigue `emitted`** (bloquea). No se libera ni se crea estado nuevo de claim | [DOC] el documento rechazado **se corrige y reenvía en Siigo Nube** (`…REFERENCIA…:491`): sigue existiendo con su consecutivo; liberar el claim deja emitir una 2.ª factura mientras la 1.ª puede acabar `Accepted` → doble declaración. Mismo criterio que T6 (§8.2-D: «`Rejected`/`Draft` sigue siendo `emitted`») y que el contrato de `emitted` (`invoiceClaims.ts:495-500`, no liberable) |
| NC total no aceptada | `annulling` + `last_error` (4.9, `markAnnulmentUnconfirmed`, `invoiceClaims.ts:422-437`) | `Accepted` posterior → `annulled` + original `Annulled` (mismo cierre que `closeAnnulmentClaim`); `Rejected` → sigue `annulling` con el detalle | 4.9: solo `Accepted` anula (`creditNoteVoidsInvoice`, `:390-391`) |
| NC parcial `rejected`/`unknown` con documento | `credit_note_claims` (4.10, `closeCreditNoteClaim`, `creditNoteClaims.ts:283-305`) | `Accepted` posterior → `resolved` **solo si** Σ(NC activas) + esta ≤ total de la factura; si no, anomalía y sin cambio | §H (4.10) «`rejected` fuera del tope»: es la opción (c) |

⇒ **RECHAZADO_DIAN es un estado del documento (fila de `invoices` = `'Rejected'`), no del claim.** Sin DDL en
`invoice_claims` salvo para encontrar la NC pendiente (abajo). La cola ya lo muestra (fila 9 de §9.2-B,
`queueState.ts:143-146`) en cuanto la fila cambie: T11 alimenta lo que T5 ya pinta.

**Hueco que obliga a DDL para las NC:** el id de una NC total no aceptada **solo está en el texto** de `last_error`
(§H 4.9 «la NC solo está en `last_error`»); el claim conserva el id de la factura. La fila de la NC sí está en
`invoices` (si `persisted`), pero nada la distingue de una factura salvo el prefijo de `observations`
(`invoiceHistory.ts:186`, `:221`). Se necesita `document_kind` y `target_invoice_id` en `invoices`.

**🟠 Hallazgo nuevo — la anulación no comprueba el estado DIAN del original en el servidor.** `credit-notes/route.ts:172-191`
lee la factura (`fetchInvoiceSource`) y `creditNoteFromSiigoInvoice` la espeja sin mirar `stamp.status`
(`creditNoteFromSiigo.ts`: 0 menciones de `Accepted`). La única barrera es el navegador (`page.tsx:273`, fila del
historial `Accepted`). Una NC contra un original `Draft`/`Rejected` no anula nada en la DIAN. → microtarea 11.10
(guard, §1B por escrito).

**🟠 Hallazgo nuevo — el mensaje de rechazo en la emisión induce a reintentar.** `page.tsx:414`: «La DIAN rechazó la
factura. Corrija los datos y **reintente**». El reintento da 409 (claim `emitted`), y la doc dice que el rechazo se
corrige **en Siigo Nube**. → 11.11.

**E. Presupuesto y disparo.**

| Límite | Valor | Fuente |
|---|---|---|
| Siigo | **100 / 10 req/min** por empresa; > 80 % de errores en 7 días bloquea | `…REFERENCIA…:96-115` [DOC] |
| Pasada T6 | tope **12 prod / 4 sandbox** por pasada (`SIIGO_REQUEST_CAP`, `claimReconciler.ts:83`); claims → reparaciones (`:659-661`); corte en el primer no-2xx | §8.2-C.7 |
| Disparos T6 | cron horario `'23 * * * *'` (`reconcile-claims.yml`), botón admin, `after()` de la cola (1 claim) | §8.6 |
| Coste por documento | 1 GET (`/v1/invoices/{id}` o `/v1/credit-notes/{id}`) + 1 GET `/stamp/errors` solo al pasar a `Rejected` | C |
| Tamaño de archivo | `claimReconciler.ts` 688 líneas (límite 150, ya violado) | `.clinerules` → **no** se le añade una fase; módulo propio |

Volumen esperado (2–3 recepcionistas, decenas de facturas/día): si la DIAN contesta en minutos, casi todo pasa a
`Accepted` en la 1.ª consulta. Con el cupo que deje la pasada (≤ 12 − lo usado) cabe con holgura cada hora.

**Decisión de disparo:** (1) **pasada horaria existente** (mismo endpoint y secreto, sin minutos extra de Actions),
**después** de claims y reparaciones, con el cupo **restante**; (2) **botón por fila** «Consultar DIAN» en el
historial (1 documento, throttle 60 s por documento en BD, cualquier sesión: es lectura de Siigo + transición
monótona); (3) **no** al abrir el historial ni en el sondeo de la cola (cada pestaña gastaría cupo; el historial no
tiene caché ni dueño). El botón admin «Reconciliar ahora» de T6 ya cubre el disparo manual de la pasada.

**Calendario por documento (backoff desde `emitted_at`):** 1.ª consulta ≥ 5 min; luego ≥ 15 min, 1 h, 6 h, 24 h; a
las **72 h sin estado final** deja de ser candidato y sale como «Sin respuesta DIAN» en Ajustes (botón por fila sigue
disponible). `Rejected` se re-consulta cada 24 h durante 30 días (por si se corrigió en Siigo Nube) y luego solo a mano.

**F. UI y qué hace la recepcionista.**
- Hoy: `StatusBadge` ya tiene «Rechazada» (`StatusBadge.tsx:22-27`) y el filtro de historial ya tiene la pestaña
  (`HISTORY_STATUS_FILTERS`, `invoiceHistory.ts:76-82`); nada lo alimenta.
- T11: etiqueta «Rechazada por la DIAN» + detalle del rechazo desplegable; «Última consulta DIAN: hace N min»;
  «Consultar DIAN» por fila (`Draft` con envío pedido y `Rejected`); banner en la pantalla principal «N facturas
  rechazadas por la DIAN» (del historial ya cargado, 0 peticiones); panel admin «Estado DIAN» en Ajustes (rechazadas
  con detalle, `Draft` > 1 h con envío pedido, «Sin respuesta DIAN» > 72 h, latido de la última pasada).
- **Guion ante RECHAZADO_DIAN:** (1) leer el detalle; (2) **no** volver a facturar desde la app (el claim lo
  impide; el mensaje lo dice); (3) quien tenga acceso a Siigo Nube corrige el documento y lo reenvía allí; si el dato
  malo venía de Provet (cliente, NIT), corregirlo también en Provet; (4) «Consultar DIAN» → `Accepted`. Si la clínica
  decide **abandonar** el documento en vez de corregirlo, es una anulación en Siigo, fuera de la app (pregunta 7).

### 10.2 Diseño

**A. DDL (`docs/SQL_T11_estado_dian.sql`, idempotente, lo corre Jean).** Solo `invoices`; `invoice_claims` y el
`CHECK` de `invoices.status` **no cambian** (`'Rejected'` ya es válido).
- `stamp_requested boolean` (NULL = desconocido; filas viejas quedan NULL → **no candidatas**: las 6 de sandbox).
- `document_kind text CHECK (document_kind IN ('invoice','credit_note','partial_credit_note'))` (NULL = legado).
- `target_invoice_id text` (NC: la factura que acredita/anula).
- `dian_status_raw text` (≤ 50, último `stamp.status` crudo o `absent`), `dian_checked_at timestamptz`,
  `dian_check_count smallint NOT NULL DEFAULT 0`, `dian_status_changed_at timestamptz`, `dian_errors text` (≤ 2.000).
- Backfill **solo** de `document_kind`/`target_invoice_id` donde se puede probar: id = `invoice_claims.invoice_id`
  con claim `emitted` → `invoice`; id = `credit_note_claims.siigo_credit_note_id` → `partial_credit_note` +
  `siigo_invoice_id`; prefijo `Nota crédito que anula <id>` → `credit_note` + `<id>`. `stamp_requested` **sin
  backfill** (no hay evidencia de qué se pidió).
- Índice parcial `(dian_checked_at NULLS FIRST) WHERE stamp_requested AND status IN ('Draft','Rejected')`.
- V1–V4: columnas, `CHECK`, índice, recuento por (`document_kind`, `status`, `stamp_requested`). Sin datos personales.
- Test de forma (patrón de `invoiceClaimsSchema.test.ts`): el SQL contiene cada `document_kind` del tipo TS.

**B. Escritura en origen.** `insertHistoryRow` recibe `stampRequested` y `documentKind`/`targetInvoiceId`:
emisión = `payload.stamp.send`, `invoice`; NC total = `true`, `credit_note`, factura; NC parcial = `true`,
`partial_credit_note`, factura; reparación y reconciliador = `NULL` en `stamp_requested` (no lo saben; el admin puede
forzar con el botón). `DO NOTHING` intacto: un INSERT repetido no pisa nada.

**C. Lector crudo (`src/services/siigoDianStatus.ts`).** `readInvoiceStamp(id)` / `readCreditNoteStamp(id)` →
`{ kind: "found", stamp: { statusRaw, cufe, cude, errorsText } | "absent" } | { kind: "not_found" }` (404 = «Siigo no
lo encuentra», **no** «borrado») y lanza en todo lo demás; `readStampErrors(id)` → texto saneado. Transporte idéntico a
`getInvoiceBody` (`fetchWithTimeout`, mín(30 s, restante), sin filtrar el status de Siigo a la respuesta). Reutiliza
`getInvoiceBody`/`readJson` exportándolos, no los copia.

**D. Decisión pura (`src/mappers/dianStatus.ts`).** `decideDianTransition({ current, kind, stamp }) → { write:
"accepted" | "rejected" | null, code, anomaly? }` con la tabla de 10.1-C; `nextCheckAt(emittedAt, checkCount,
status)` con el calendario de 10.1-E; `formatStampErrors(unknown) → string`. Sin E/S.

**E. Almacén (`src/services/dianStatusStore.ts`).**
- **Lease atómico:** `UPDATE invoices SET dian_checked_at = now(), dian_check_count = dian_check_count + 1 WHERE
  invoice_id IN (SELECT … WHERE stamp_requested AND status IN ('Draft','Rejected') AND <calendario vencido> ORDER BY
  dian_checked_at NULLS FIRST LIMIT $n FOR UPDATE SKIP LOCKED) RETURNING …` → dos pasadas nunca consultan el mismo
  documento a la vez.
- **Transición guardada:** `UPDATE invoices SET status = $new, cufe = $cufe, dian_status_changed_at = now(), … WHERE
  invoice_id = $1 AND status = $prev` (0 filas = alguien lo cambió → `row_changed`, sin error).
- **NC total `Accepted`:** en **una** transacción: fila de la NC → `Accepted`; claim `annulling` cuya factura =
  `target_invoice_id` → `annulled` (`closeAnnulmentClaim` con `client`, guard `status = 'annulling'`); original →
  `Annulled` (`writeAnnulmentRows`). Claim en otro estado → solo la fila + anomalía.
- **NC parcial `Accepted`:** misma transacción con `credit_note_claims` (`FOR UPDATE` de todas las NC de la factura,
  como `acquireCreditNoteClaim`) → `resolved` solo si cabe en el tope; si no, `cap_exceeded` (anomalía, sin cambio).

**F. Pasada (`src/services/dianRefresher.ts`).** `runDianRefresh({ trigger, deadline, maxSiigoRequests, maxDocs })`:
lease → por documento 1 GET → decisión → escritura → si `Rejected` y `dian_errors` vacío, 1 GET de `/stamp/errors`
(si queda cupo; si no, en la próxima) → auditoría. Mismas reglas que T6: no empieza un documento con < 20 s; corta en
el primer no-2xx de Siigo (≠ 404) para no alimentar el 80 %; token compartido. `POST /api/claims/reconcile` la llama
**después** de `runClaimReconciliation` con `maxSiigoRequests = cap − summary.siigoRequests` (0 → no corre); la
respuesta añade `dian: { checked, accepted, rejected, unresolved, siigoRequests, stop }`.

**G. Botón por fila.** `POST /api/invoices/[id]/dian-status` (sesión admin o empleado): solo filas con
`stamp_requested` o `document_kind` conocido, `status ∈ {Draft, Rejected}`; throttle: si `dian_checked_at` < 60 s →
200 `throttled` sin Siigo; usa el mismo almacén y decisión (1–2 GET). Devuelve la fila actualizada. `maxDuration = 60`.

**H. Auditoría.** `auditEvent.ts` (lista blanca `.strict()`): `dian.refresh` (`document_id`, `outcome`: `ok` en
`accepted`/`rejected`, `uncertain` en el resto; `code`; `detail`: `previousStatus`, `statusRaw` ≤ 50, `trigger`,
`kind`). **Nunca** el texto de `/stamp/errors` en `audit_events` (puede llevar datos del cliente; vive solo en
`invoices`, que ya los tiene). `ops.reconcile_run` gana `dianChecked`/`dianSiigoRequests`.

**I. Interacciones.**
- **T4:** transiciones solo con guard `status = $prev`; `Annulled` nunca se toca; `DO NOTHING` del INSERT intacto.
- **T5:** la cola ya mapea `claim_row_status = 'Rejected'` → ERROR `dian_rejected`; T11 añade el `reason`
  `dian_pending` (FACTURADO, «pendiente de la DIAN») para `Draft` con envío pedido (cierra §H 5.3 en lo visible).
  `canBill` no cambia.
- **T6:** comparte endpoint, secreto, tope y latido; la fase DIAN va **después** (los claims tienen prioridad fiscal).
  Cierra §H (6.7) «`annulling` ambiguo» solo en lo que toca a NC no aceptadas (por id, no por marca).
- **T12:** guard de servidor «solo se anula un original `Accepted`» (11.10) usando el `stamp` que la ruta ya lee.
- **P-1:** el diseño funciona sin medición (fail-closed); la medición 11.14 lo confirma o abre un ajuste.

### 10.3 Microtareas

Orden = numeración. 👤 = requiere a Jean. Cada commit deja los 3 gates en verde. **Ningún código que lea las columnas
nuevas se despliega antes de 11.2.** 11.3 (script) y 11.11-parcial (mensaje de `page.tsx:414`) no dependen del DDL.

- [x] **11.1 — SQL de T11 (columnas de estado DIAN en `invoices`) y test de forma** — (este commit), 2.763 tests
  - Modelo: **Opus** — esquema de BD e historial. Salvaguarda: `/code-review high`.
  - Archivos: `docs/SQL_T11_estado_dian.sql` (nuevo), `src/test/invoicesDianSchema.test.ts` (nuevo).
  - Cambio: §10.2-A; backfill solo con evidencia; `lock_timeout = 5s`; V1–V4.
  - Aceptación: dos ejecuciones = mismo resultado; probado en Postgres 16 local con las 6 filas sintéticas del caso
    medido (4 con claim, 2 sin claim) → 4 `invoice`, 2 NULL, 0 `stamp_requested`; mutaciones (quitar un
    `document_kind`, quitar el guard `IS NULL` del backfill) rompen el test; gates.
  - Commit: `feat(db): T11 SQL — DIAN status tracking columns on invoices`
  - Depende de: —.
  - **Hecho (desvío del plan, del `/code-review high`):** 4 backfills en vez de 3, y en este orden: (1) NC parcial por
    `credit_note_claims`; (2) factura por claim `emitted` **o `annulling`** (la anulación en curso/no aceptada conserva
    el id de la factura, `invoiceClaims.ts:36-45`); (3) NC total por el prefijo exacto de `buildAnnulmentHistory`;
    (4) **factura ya anulada** (su claim `annulled` apunta a la NC) solo con enlace en los dos sentidos (NC «que anula
    X» + X «Anulada vía nota crédito NC»). Claims antes que texto: `observations` de una factura es texto libre.
    4 `CHECK` con nombre (`document_kind`, `dian_status_raw` ≤ 50, `dian_errors` ≤ 2.000, `dian_check_count ≥ 0`).
    Respuestas 2 y 6 de §10.5 **asumidas por defecto** (no estaban registradas): el SQL no se ejecuta hasta 11.2.

- [x] **11.2 — SQL aplicado en producción y V1–V4 registradas** _(cerrada 2026-10-06; ver «Aplicado y verificado»)_
  - Modelo: **Haiku** — solo registro.
  - Archivos: este informe.
  - Aceptación: 8 columnas nuevas, `CHECK` de `document_kind`, índice parcial, recuento por tipo/estado.
  - Commit: `docs: record T11 SQL verification`
  - Depende de: 11.1.
  - **CORRECCIÓN (2026-10-06, verificado por Claude, solo lectura sobre `fact-elect-vet`):** `invoices` tiene **11 columnas**, **0 de las 8 de T11** y el índice `invoices_dian_refresh_idx` **no existe**. El «Resultado» de abajo (19 columnas, 5 CHECK, índice, V4) **no se corresponde con la base de producción**: o el SQL se corrió en otra base, o el registro se escribió sin ejecutarlo. **No se debe dar por aplicado.** Hasta que Jean lo corra en el SQL Editor y pegue V1–V4 reales, 11.6 y siguientes no pueden desplegarse (ningún código de `main` lee esas columnas hoy: grep sin resultados fuera de `queueState`/`creditNoteClaims`, que solo usan la razón `dian_rejected`).
  - **Aplicado y verificado (2026-10-06, por Claude a petición de Jean, proyecto `fact-elect-vet` `ulnjhviyjcexuvddfepq`):** antes: 11 columnas, 0 nuevas, sin índice (confirma la corrección). Aplicado con `apply_migration` (`t11_invoices_dian_status_columns`) = el contenido de `docs/SQL_T11_estado_dian.sql` sin `BEGIN/COMMIT` ni V-consultas. V1 = **19 columnas** (las 8 nuevas con tipos y nullability esperados; `dian_check_count` smallint NOT NULL DEFAULT 0) ✅; V2 = **5 CHECK** (`invoices_status_check` intacto con 4 valores + `document_kind`, `dian_status_raw` ≤ 50, `dian_errors` ≤ 2.000, `dian_check_count` ≥ 0) ✅; V3 = `invoices_dian_refresh_idx` parcial (`dian_checked_at NULLS FIRST WHERE stamp_requested AND status IN ('Draft','Rejected')`) ✅; V4 = `invoice/Draft/NULL` = 4, `NULL/Draft/NULL` = 2, 0 con destino, 0 con chequeo ✅. 11.6 y siguientes ya pueden desplegarse.
  - **Resultado (2026-10-06, proyecto `fact-elect-vet`) — NO VERIFICADO, ver corrección:** SQL aplicado vía SQL Editor de Supabase (idempotente; segunda ejecución no pisa nada). V1 = **19 columnas** (11 originales + 8 nuevas: `stamp_requested`, `document_kind`, `target_invoice_id`, `dian_status_raw`, `dian_checked_at`, `dian_check_count`, `dian_status_changed_at`, `dian_errors`), con tipos correctos (boolean, text, smallint, timestamptz) y nullability ✅; V2 = **5 CHECK constraints** nombrados (status con 4 valores + `invoices_document_kind_check` con 3 valores + `invoices_dian_status_raw_check` ≤ 50 + `invoices_dian_errors_check` ≤ 2.000 + `invoices_dian_check_count_check` ≥ 0) ✅; V3 = **índice parcial** `invoices_dian_refresh_idx` (dian_checked_at NULLS FIRST, WHERE stamp_requested AND status IN ('Draft', 'Rejected')) ✅; V4 = recuento por tipo/estado/envío: 4 filas con `document_kind='invoice'`/`status='Draft'`/`stamp_requested=NULL`, 2 con `document_kind=NULL`/`status='Draft'`/`stamp_requested=NULL`, 0 con `target_invoice_id` (todavía), 0 con `dian_checked_at` ✅. Ningún código que lea las columnas nuevas se deploya antes de este punto.

- [x] **11.3 — Script de medición de `stamp` y `/stamp/errors` (P-1)**
  - Modelo: **Sonnet** — script aislado, solo GET.
  - Archivos: `scripts/medir-t11.ts` (nuevo).
  - Cambio: con ids pasados por argumento, `GET /v1/invoices/{id}`, `GET /v1/invoices/{id}/stamp/errors` y
    `GET /v1/credit-notes/{id}`; imprime **estructura** (claves, tipos, `stamp.status`, presencia de CUFE/CUDE, forma
    de `/stamp/errors`), nunca valores personales; presupuesto ≤ 1 + 3·N peticiones, N ≤ 3; 429 → un reintento si
    `Retry-After` ≤ 30 s (patrón de `medir-t12.ts`).
  - Aceptación: corre en seco sin credenciales con mensaje claro; gates.
  - Commit: `chore(scripts): add read-only DIAN stamp measurement (T11)`
  - Depende de: —. **Ejecución (👤):** Jean, con credenciales de producción, tras la primera emisión real (P-1) y, si
    existe, sobre un documento rechazado; se registra en `EVIDENCIA_APIS.md` §1.3 (Haiku) y, si la forma difiere de
    la documentada, se abre un ajuste de 11.4/11.5 **antes** de 11.8.
  - **Ampliación (2026-10-06):** opción `--name=<prefijo-número>` (p. ej. `FV-003-457`, el nombre que muestra Siigo Nube) que resuelve el id con `GET /v1/invoices?name=` (1 petición más; exige 1 coincidencia exacta). Permite medir cualquier factura aceptada de producción sin esperar a la primera emisión de la app. Presupuesto ≤ 1 + 3·N + nº de `--name`.

- [x] **11.4 — Decisión pura del estado DIAN** — (este commit), 2.827 tests
  - Modelo: **Opus** — decide el estado DIAN del historial.
  - Archivos: `src/mappers/dianStatus.ts` (nuevo) + test.
  - Cambio: §10.2-D (`decideDianTransition`, `nextCheckAt`, `formatStampErrors`).
  - Aceptación: tabla completa 10.1-C en tests (incl. `Accepted` sin CUFE → anomalía; `Rejected` sobre `Accepted` →
    anomalía; desconocido/ausente/`Draft` → sin escritura; `Annulled` nunca); calendario en sus bordes; parser de
    errores con 5 formas + forma desconocida; §1B por escrito en el informe de sesión; gates.
  - Commit: `feat(dian): pure DIAN status transition rules`
  - Depende de: —.
  - **Hecho.** `decideDianTransition({ current, kind, stamp })` → `{ write: "accepted", cufe } | { write: "rejected" } |
    { write: null, code, anomaly? }`. Orden: `Annulled` → nunca; `stamp` ausente → sin escritura; estado crudo fuera
    de `Accepted`/`Rejected`/`Draft` (comparación **exacta**, sin `trim` ni mayúsculas) → `unknown_status`; fila
    `Accepted` + `Rejected`/`Draft` → `regression_on_accepted` (anomalía); `Accepted` sin identificador →
    `accepted_without_cufe` (anomalía; factura = solo `cufe`, NC = `cude` o `cufe`; el identificador se escribe con
    `trim`); `Rejected → Draft` = sin escritura (puede estar corregida en Siigo Nube y aún sin reenviar). Estado actual
    fuera de los 4 → lanza. `DianStampRead` (`"absent" | { statusRaw, cufe, cude }`) es el contrato que debe devolver
    el lector de 11.5. `KNOWN_INVOICE_STATUSES` exportado de `invoiceHistory.ts` (una sola lista de los 4 estados).
  - **Desvíos (del `/code-review high`):** (1) **firma de `nextCheckAt`** = `{ emittedAt, lastCheckedAt,
    statusChangedAt, status, now }`, **sin `checkCount`**: el calendario por contador re-consultaba en cadena tras una
    pasada caída y no veía el botón manual; ahora `Draft` vence en el primer punto `emittedAt + {5 min, 15 min, 1 h,
    6 h, 24 h, 48 h}` posterior a la última consulta, y deja de ser candidato cuando `now − emittedAt ≥ 72 h`
    (aunque nunca se haya consultado). `Rejected` vence 24 h tras la última consulta y la ventana de 30 días corre
    desde `dian_status_changed_at` (o `emitted_at` si el rechazo vino en el POST), no desde la emisión. Bordes
    exactos (72 h, 30 d) = fuera. **Para 11.7:** el lease debe filtrar con `DRAFT_CHECK_POINTS_MS` ligado como
    `interval[]` (`EXISTS (… unnest($pts) p WHERE emitted_at + p <= now() AND (dian_checked_at IS NULL OR emitted_at +
    p > dian_checked_at))`) y las constantes `*_GIVE_UP_MS`, no con una copia del calendario; `dian_check_count` queda
    solo como métrica. (2) `formatStampErrors` lee también el sobre de error documentado de Siigo `{Status, Errors:
    [{Code, Message}]}` (`API_SIIGO_REFERENCIA_COMPLETA.md` §1.8) y las claves en PascalCase; 6 formas + objeto
    suelto. Forma desconocida → «Siigo no devolvió un detalle legible (claves: …)» con **solo** claves con forma de
    nombre de campo (`/^[A-Za-z_][A-Za-z0-9_]{0,39}$/`, máx. 10); las demás (un NIT, un nombre) se cuentan
    («+N sin listar»), nunca se muestran. Quita caracteres de control (NUL lo rechaza Postgres) y trunca a 2.000
    puntos de código sin partir pares sustitutos.
  - **Compuerta §1B (por escrito):**
    1. *¿Documentado?* Sí: estados `Draft` (sin CUFE) / `Accepted` / `Rejected` («se corrige y reenvía desde Siigo
       Nube») en `…REFERENCIA…:486-491` [DOC, clase A′ → gana la doc]; `stamp` ausente sin envío [OBS, §1.1]; `stamp`
       con `status: "Accepted"` + `cufe` medido en producción en 3 facturas (`EVIDENCIA_APIS.md` §1.13). Sobre de
       error [DOC] §1.8. **No documentado:** la forma de `/stamp/errors` y el campo de la NC (`cude` vs `cufe`) → el
       parser solo produce texto y la NC acepta cualquiera de los dos, ninguno decide un estado por sí solo.
    2. *¿Campo/endpoint nativo?* Sí y es el que se usa: `stamp.status` del `GET /v1/invoices/{id}` /
       `/v1/credit-notes/{id}` y `GET …/stamp/errors`. No hay webhook en alcance (§10 «Fuera»).
    3. *¿Puede existir en los datos de la clínica?* Sí: los 3 estados son el ciclo de vida documentado de toda
       factura electrónica, y `Accepted` + CUFE ya se vio en la cuenta real. Las ramas defensivas (desconocido,
       ausente, `Accepted` sin CUFE, regresión sobre `Accepted`) no bloquean nada: solo **no escriben**.
    4. *Radio si dispara mal:* ninguna rama toca la emisión ni un claim. El peor caso de un falso «sin escritura»
       es una fila que sigue `Draft`/`Rejected` y sale «Sin respuesta DIAN» a las 72 h (visible, botón por fila);
       el de una anomalía, un evento de auditoría. Un falso `write` es lo único caro y solo ocurre con el texto
       exacto documentado (y CUFE no vacío para `Accepted`).

- [x] **11.5 — Lector crudo del `stamp` y de `/stamp/errors`** — (este commit), 2.863 tests
  - Modelo: **Sonnet** — E/S aislada, sin decisión (la decide 11.4).
  - Archivos: `src/services/siigoDianStatus.ts` (nuevo) + test, `src/services/invoiceReconciliation.ts` (exportar
    `getInvoiceBody`/`readJson`, sin cambiar su comportamiento).
  - Cambio: §10.2-C.
  - Aceptación: 404 → `not_found`; 429/401/500/timeout/cuerpo ilegible → lanza (nunca «ausente»); `stamp` ausente →
    `absent`; deadline agotado → error de presupuesto; tests de `invoiceReconciliation` intactos; gates.
  - Commit: `feat(siigo): raw stamp and stamp-errors readers`
  - Depende de: —.
  - **Hecho.** `readInvoiceStamp` / `readCreditNoteStamp` → `{ kind: "found", stamp: DianStampRead } | { kind: "not_found" }`
    (`DianStampRead` de 11.4: `"absent"` o `{ statusRaw, cufe, cude }`, valores crudos sin `trim`); `readStampErrors` →
    `formatStampErrors(body)`. Solo el 404 es respuesta; 429/401/5xx, red, timeout (también a mitad de cuerpo), deadline
    agotado (`ReconciliationBudgetExhaustedError`, sin petición) y cuerpo/`stamp` que no es objeto lanzan. En
    `invoiceReconciliation.ts` solo se **exportan** `getInvoiceBody`, `readJson`, `lookupTimeoutMs` y `lookupTimeoutError`
    (sin cambio de comportamiento; sus tests intactos). La NC y `/stamp/errors` usan un `getJson` local con el mismo
    transporte. `/stamp/errors` con 404 lanza (no se asume «sin errores»); el llamador de 11.8 decide.

- [x] **11.6 — Escribir `stamp_requested`/`document_kind` al insertar el historial** — (este commit), 2.885 tests
  - Modelo: **Opus** — historial escrito en el servidor (T4).
  - Archivos: `src/services/invoiceHistoryStore.ts`, `src/mappers/invoiceHistory.ts`, `src/app/api/invoices/route.ts`
    (pasar `payload.stamp.send`).
  - Cambio: §10.2-B; `rowToEntry`/`INVOICE_COLUMNS` leen los campos nuevos como opcionales.
  - Aceptación: emisión en sandbox → `stamp_requested = false`; NC → `true` + `target_invoice_id`; reparación → NULL;
    el `GET /api/invoice-history` sigue validando filas viejas (NULL); gates.
  - Commit: `feat(history): record requested stamp and document kind on insert`
  - Depende de: 11.2.
  - **Hecho.** `DocumentKind`/`DOCUMENT_KINDS` en `invoiceHistory.ts`; `InvoiceHistoryEntry` y su schema ganan
    `stampRequested`, `documentKind`, `targetInvoiceId` (escritos en el INSERT) y `dianStatusRaw`, `dianCheckedAt`,
    `dianErrors` (solo lectura: los escribe el refresco desde 11.7; los necesitan 11.11/11.13, cuyos archivos no tocan el
    store). Todos opcionales: fila vieja (NULL) → campo ausente, el `GET` la sigue validando. Emisión =
    `payload.stamp.send` + `invoice`; NC total = `credit_note` + factura anulada; NC parcial = `partial_credit_note` +
    factura (`siigoInvoiceId` null → sin destino, nunca el texto `"null"`). El tipo lo fijan los builders puros, así que
    la reparación y el reconciliador también lo escriben (hay evidencia: el claim). `DO NOTHING` intacto; los `dian_*`
    nunca en el INSERT. El test de forma usa `Record<DocumentKind, true>` (cierra la nota «11.1, para 11.6»).
  - **Desvío de §10.2-B (del `/code-review high`):** NC escritas por el reconciliador o la reparación →
    `stamp_requested = true`, no NULL. Toda NC de un claim la creó esta app con `stamp.send: true`
    (`creditNoteFromSiigoInvoice`, `partial-credit-notes/route.ts`): con NULL una NC `Draft` reconciliada no sería nunca
    candidata al refresco. Constante `CREDIT_NOTE_STAMP_REQUESTED` en el mapper. Facturas de reparación/reconciliador
    siguen NULL (el modo pudo cambiar).
  - **Corregido del `/code-review high`:** límites de `dianStatusRaw` (50) y `dianErrors` (2.000) medidos en code points
    como `char_length` (con `.max()` de zod, un texto con emojis que la BD acepta tumbaba el historial entero con 503);
    `target_invoice_id` en blanco → ausente al leer.
  - **Aceptado / fuera de alcance:** (a) una factura con `persisted: false` reparada después queda `stamp_requested`
    NULL aunque la ruta lo sabía (el claim no guarda `stamp.send`; el admin puede forzar con el botón, §10.2-B);
    (b) el `GET` sigue todo-o-nada por fila (diseño de 4.6; pasar por `sanitizeEntryForStore` cambia su contrato);
    (c) leer las columnas T11 exige el DDL (11.2 aplicado en producción; no hay otra base); (d) la lista de opcionales
    de `sanitizeEntryForStore` sigue explícita (derivarla con `isOptional()` incluiría `paymentMethod`, que tiene
    `.default`); (e) `dian_errors` viaja en el `GET` (lo pide 11.11; filas rechazadas = pocas).

- [x] **11.7 — Almacén del refresco: lease y transición de facturas** — (este commit), 2.915 tests
  - Modelo: **Opus** — estados del historial bajo concurrencia.
  - Archivos: `src/services/dianStatusStore.ts` (nuevo) + test.
  - Cambio: §10.2-E (lease + transición guardada + `dian_errors`) solo para `document_kind = 'invoice'`.
  - Aceptación: dos lease concurrentes no comparten fila; `row_changed` sin escritura; `Annulled`/`Accepted` nunca
    candidatos; probado en Postgres 16 local además de los mocks; gates.
  - Commit: `feat(dian): lease and guarded status transition for invoices`
  - Depende de: 11.2, 11.4.
  - **Hecho.** `src/services/dianStatusStore.ts` (150 líneas):
    - `leaseDianCandidates(limit)` (tope `MAX_DIAN_LEASE = 12`, el cupo entero de una pasada): un solo `UPDATE … FROM
      (SELECT … FOR UPDATE SKIP LOCKED)` con la condición repetida fuera (patrón de `leaseCandidates` de T6). Filtra
      `stamp_requested AND status IN ('Draft','Rejected') AND document_kind = 'invoice'` (predicado del índice parcial)
      y el calendario de `nextCheckAt` **ligado como parámetros** (`DRAFT_CHECK_POINTS_MS` como `bigint[]` en ms,
      `*_GIVE_UP_MS`, `REJECTED_RECHECK_MS`), nunca copiado en SQL. El lease **es** el sello `dian_checked_at = now()`:
      tras él la fila deja de vencer. `dian_check_count = LEAST(+1, 32767)` (nota de 11.1), solo métrica. Devuelve
      `{ invoiceId, status, emittedAt, statusChangedAt, hasErrors, token: { checkedUs, previousUs } }`.
    - `applyInvoiceStampRead({ invoiceId, previous }, stamp)` → `{ decision, outcome }`: decide con
      `decideDianTransition` (11.4) y escribe en **un** `UPDATE … WHERE invoice_id = $1 AND status = $2 AND
      document_kind = 'invoice'`. `accepted` → `status`, `cufe` (con `trim`), `dian_status_changed_at = now()`,
      `dian_errors = NULL`; `rejected` → igual sin `cufe` (los errores los trae 11.8); el resto → solo
      `dian_status_raw`. 0 filas → `row_changed`. `previous` fuera de `Draft`/`Rejected` → `RangeError` sin consulta.
    - `dian_status_raw` = `stamp.status` crudo o `absent` (`statusRawForStore`: control → espacio, ≤ 50 code points).
    - `recordInvoiceStampErrors(id, text)`: solo sobre una factura aún `Rejected`; NUL → espacio, ≤ 2.000 code points.
  - **Desvío (del `/code-review high`, #1):** `releaseDianLease(lease)` — §10.2-E no lo tenía. El lease sella antes de
    leer Siigo; si 11.8 se corta (sin tiempo, sin cupo, primer no-2xx) una `Draft` sellada en su último punto (48 h)
    no vuelve a vencer y llega a las 72 h sin leerse. La liberación restaura el sello anterior **en µs** (el `token` lo
    lee Postgres; un `Date` pierde los µs, nota de T6) y resta el contador, solo si el sello sigue siendo el de este
    lease. **Para 11.8:** liberar cada fila arrendada que no se llegó a consultar.
  - **Descartado (#2):** que `applyInvoiceStampRead` selle `dian_checked_at`. El sello es el lease; sellar también al
    escribir contaría dos veces. **Para 11.12:** el botón debe tomar un lease de **una** fila con el throttle de 60 s
    (`dian_checked_at < now() − 60 s`) y luego llamar a `applyInvoiceStampRead`, no escribir sin lease.
  - **Postgres 16 local** (DDL de producción de `invoices` + `SQL_T11_estado_dian.sql`): (1) calendario — 6.000 filas
    aleatorias con bordes ±1 ms (5 min, 48 h, 72 h, 30 d), `now()` congelado en una transacción, lote de 12 → el lease
    toma **exactamente** las filas que `nextCheckAt` da por vencidas (370/370) y ninguna otra (incl.
    `stamp_requested` false/NULL, NC, `Accepted`, `Annulled`), y un segundo lease en el mismo instante no toma nada;
    (2) concurrencia — 20 rondas × 6 leases simultáneos sobre 30 filas → 30 tomadas, 0 repetidas, contador = 1;
    (3) transiciones, `row_changed`, NC intacta, `dian_status_raw` de 80 emojis → 50, contador tope 32.767;
    (4) liberación µs-exacta, doble liberación y sello movido → `row_changed`. **Mutaciones del SQL** (`<`→`<=` en
    72 h y 30 d, `>`→`>=` en el punto, `<=`→`<` en el vencimiento, `GREATEST`→`COALESCE`, quitar `document_kind`) →
    todas detectadas. Quitar la condición exterior no lo detecta ninguna prueba (solo cubre la carrera, igual que T6).
    La cota «vencimiento − base < 30 d» de `nextCheckAt` se omitió en SQL: la implican «vencimiento ≤ now» y
    «now − base < 30 d» (la mutación era equivalente).

- [x] **11.8 — Pasada de refresco en el endpoint de T6** — (este commit), 2.954 tests
  - Modelo: **Opus** — reconciliación y cupo de Siigo.
  - Archivos: `src/services/dianRefresher.ts` (nuevo) + test, `src/app/api/claims/reconcile/route.ts`,
    `src/mappers/auditEvent.ts`.
  - Cambio: §10.2-F y H (eventos `dian.refresh` + campos de `ops.reconcile_run`).
  - Aceptación: cupo restante 0 → 0 peticiones; corte en el primer no-2xx ≠ 404; `/stamp/errors` solo al pasar a
    `Rejected`; auditoría sin el texto del rechazo; un fallo de la fase DIAN no cambia el resultado de la de claims;
    gates.
  - Commit: `feat(dian): refresh DIAN status after the reconciliation pass`
  - Depende de: 11.5, 11.6, 11.7.
  - **Hecho.** `src/services/dianRefresher.ts` — `runDianRefresh({ trigger, maxSiigoRequests, maxDocs? }, { getSiigo,
    deadline })` → `{ checked, accepted, rejected, unresolved, siigoRequests, stop }`. Cupo 0 → ni lease ni token ni GET;
    < 20 s (`MIN_DOC_BUDGET_MS`) → sin lease (sellar sin leer solo haría perder el punto). Lease de `min(maxDocs, 12,
    cupo)` → por documento: token (uno por pasada), re-chequeo del tiempo **después** del token, 1 GET del `stamp`,
    `applyInvoiceStampRead`, y `/stamp/errors` solo si la fila **queda** `Rejected` sin detalle (transición `rejected`, o
    `already_rejected` con `hasErrors` falso: es «la próxima» del diseño) y queda cupo y tiempo. Lecturas Siigo con
    deadline − 5 s (`DIAN_WRITE_RESERVE_MS`). 404 del `stamp` → `not_found`, sin escritura, sigue; 404 de `/stamp/errors`
    → nada guardado, sigue; cualquier otro fallo de Siigo → corta (`siigo_error`, o `deadline` si fue el presupuesto); la
    transición ya escrita se queda. Fallo de BD → `database_unavailable`. Todo lease no respondido (no alcanzado, el
    GET que falló, el `UPDATE` que falló) se **libera** (`releaseDianLease`, contrato de 11.7). Nunca lanza por Siigo/BD
    (`maxDocs` inválido = `RangeError`, error de programación).
  - **Auditoría.** `dian.refresh` por documento leído (o cuyo GET falló): `ok` en `accepted`/`rejected`, `uncertain` en el
    resto; `code` en lista cerrada `DIAN_REFRESH_CODES` (= los 10 de 11.4, verificado por tipo, + `not_found`,
    `row_changed`, `siigo_error`, `deadline`, `database_unavailable`); `detail` = `previousStatus`, `statusRaw` (≤ 50
    **code points**, como `char_length`), `trigger`, `kind`. El texto de `/stamp/errors` solo va a `invoices`; test con
    un NIT y un nombre en el rechazo que no llegan a `audit_events`. `ops.reconcile_run` gana `dianChecked`,
    `dianSiigoRequests` y `dianStop` (solo si la fase corrió); su `code`/`outcome` siguen siendo los de los claims.
  - **Desvío de §10.2-F (forma, no efecto):** la fase no la llama la ruta **después** de `runClaimReconciliation`, sino
    un callback `dianRefresh` que la ruta le pasa y que `runClaimReconciliation` ejecuta al final, antes de escribir
    `ops.reconcile_run`. Motivo: ese evento (el latido) se escribe dentro de la pasada; llamarla después dejaba sus
    campos DIAN imposibles. Efecto idéntico: corre tras claims y reparaciones, con `cap − usado`, con el **mismo token**
    (`sharedToken`), y **no** corre si la pasada se cortó, si una reparación falló en Siigo (`repairSiigoFailed`: la
    reparación no marca `stop`) o si no queda cupo. Un `throw` de la fase se registra y el resumen de claims no cambia
    (test: resultado idéntico con y sin fallo). `ReconcileRunSummary.dian` (null = no corrió); la respuesta del
    endpoint añade `dian` con esos 6 contadores. El disparo de la cola (`after()`, 1 claim) **no** la pasa (§10.1-E 3).
  - **Del `/code-review high`:** (1) liberar también el lease cuyo GET falló (antes quedaba sellado: una `Draft` en su
    punto de 48 h llegaba a 72 h sin leer por un solo 429); el coste aceptado es que un documento con fallo persistente
    en Siigo encabece las pasadas siguientes y las corte (visible en `dian.refresh`/`dianStop`, se limita solo: 72 h
    `Draft`, 30 d `Rejected`); (2) re-chequeo del tiempo tras el token (un token lento ya no deja una lectura «fantasma»
    contada); (3) `dianStop` en `ops.reconcile_run`; (4) `statusRaw` en code points; (6) `maxDocs` inválido no se
    reporta como BD caída; (8) el resumen DIAN viaja en el resumen de la pasada, no en una variable capturada;
    (9) `sharedToken` en lugar de 3 copias del memo del token. **Descartados:** (5) sobreconteo de `/stamp/errors` en
    una ventana de < 1 ms tras `expired()`; (7) liberaciones en una sola sentencia (≤ 11 `UPDATE` con ≥ 15 s libres).
  - **Mutaciones** (todas detectadas): quitar `!lease.hasErrors`, tratar el 404 de `/stamp/errors` como fallo, quitar el
    corte por cupo 0, quitar el tope de cupo antes de `/stamp/errors`, no liberar, `/stamp/errors` solo en
    `already_rejected`, quitar el corte `siigo_cap` a mitad de pasada.
  - **Tamaño:** `dianRefresher.ts` = 185 líneas (> 150 de `.clinerules`); `claimReconciler.ts` 688 → 721 (ya violado;
    solo el callback, el memo y el flag). Aceptado por Jean (2026-10-06): el límite de 150 es flexible en archivos
    importantes si el exceso es pequeño. **Para 11.9:** la lógica de NC va en su propio módulo, no dentro de
    `dianRefresher.ts` (crecería a ~250+).

- [x] **11.9 — NC no aceptadas: cierre de claims cuando la DIAN acepta** — (este commit), 2.988 tests
  - Modelo: **Opus** — estados de `invoice_claims`/`credit_note_claims` y tope de crédito.
  - Archivos: `src/services/dianStatusStore.ts`, `src/services/dianRefresher.ts`, `src/services/creditNoteClaims.ts`
    (exponer el cálculo del tope con `client`).
  - Cambio: §10.2-E (NC total y parcial) en una transacción cada una.
  - Aceptación: `annulling`+motivo → `annulled` + original `Annulled` con NC `Accepted`; parcial `rejected`/`unknown` →
    `resolved` solo si cabe; `cap_exceeded` sin cambio; claim que avanzó entretanto → solo fila + anomalía; gates.
  - Commit: `feat(dian): close unconfirmed credit-note claims once the DIAN accepts`
  - Depende de: 11.8. Cierra §H (4.9) «sin camino de salida», (4.10) «sin salida de `unknown`/`rejected`» y la
    opción (c) de (4.10).
  - **Hecho.** Módulo propio `src/services/dianCreditNoteStore.ts` (100 líneas; nota de 11.8) —
    `applyCreditNoteStampRead(lease, stamp)` → `{ code, write, anomaly }`, **una** transacción por NC, orden de locks
    claims → `invoices`; los claims solo se bloquean si la lectura transiciona la fila (decisión de 11.4).
    - **Lease (11.7):** `DUE` acepta `document_kind IN ('invoice','credit_note','partial_credit_note')` (NULL legado
      sigue fuera); `DianLease` gana `kind` y `targetInvoiceId`. La escritura de 11.7 pasa a `writeStampRead(client,
      { documentId, kind, previous }, stamp)` con guard `document_kind = $4`; `applyInvoiceStampRead` la envuelve
      (factura, sin cambio de efecto). `recordInvoiceStampErrors` sigue solo para facturas.
    - **Pasada (11.8):** NC → `GET /v1/credit-notes/{id}` (`readCreditNoteStamp`, 11.5) y el módulo nuevo; nunca
      `/stamp/errors` (no documentado para NC, §10.1-C). `dian.refresh` lleva el `kind` real; `anomaly` → `uncertain`.
    - **NC total `Accepted`:** claim `annulling` cuyo `last_error` **nombra esta NC** (§H 4.9) → `annulled`
      (`markClaimAnnulled`, guard `annulling`) + original → `Annulled` (`markOriginalAnnulled`, ahora compartido con
      `writeAnnulmentRows`) + fila NC `Accepted` con su CUDE. **`Rejected`:** claim sigue `annulling`; su motivo pasa a
      «La DIAN rechazó…» (`markAnnulmentUnconfirmed`).
    - **NC parcial `Accepted`:** `resolveLateAcceptedCreditNoteClaim` (`creditNoteClaims.ts`): lock `invoice_claims` →
      todos los `credit_note_claims` de la factura → `resolved` solo si cabe. **`Rejected`:** claim `unknown` →
      `rejected` con el motivo de 4.10 (`markLateRejectedCreditNoteClaim`).
    - **Tope sin el total de la factura** (no se guarda: lo da Provet en la ruta): `unknown` ya cuenta en Σ activas y
      C-10 no anula con él activo → resolverlo no añade crédito; `rejected` cabe si **no hay otro crédito activo** (su
      adquisición probó `ya acreditado + monto ≤ total` con `ya acreditado ≥ 0`). Con otro crédito activo →
      `cap_unproven`; factura en anulación, anulada o re-facturada → `cap_exceeded`. Ambos: **ROLLBACK, nada escrito**
      (ni el estado crudo), anomalía auditada en cada lectura. Cálculo del tope expuesto con `client`:
      `activeCreditCents` (también lo usa `acquireCreditNoteClaim`).
    - Códigos nuevos en `DIAN_REFRESH_CODES`: `claim_unchanged`, `cap_exceeded`, `cap_unproven`
      (`CreditNoteReadCode`, en el mapper).
  - **Desvíos de §10.2-E (del `/code-review high`):** (#2) NC total `Accepted` con el claim en otro estado (liberado
    por un admin —el paso que pide el propio `last_error`—, anulado, de vuelta a `emitted`): el original pasa a
    `Annulled` **igualmente** (es el hecho DIAN; dejarlo `Accepted` permite pulsar «Anular» de nuevo) y el claim no se
    toca + `claim_unchanged`. §10.2-E decía «solo la fila». (#1) NC parcial `unknown` que la DIAN rechaza → `rejected`:
    sin esto el claim contaba y bloqueaba C-10 para siempre (un `unknown` con documento no es liberable). (#6) el
    claim `annulling` debe nombrar la NC en `last_error` (acoplamiento de texto: todo `markAnnulmentUnconfirmed`
    escribe el id; un motivo sin id → `claim_unchanged`, fail-closed).
  - **Postgres 16 local** (DDL de `invoices` + `SQL_T11`, `SQL_C19`, `SQL_T6`): cierre total, total sin claim, total
    `Rejected`, parcial sola/`cap_unproven`/`cap_exceeded`/`unknown` con otro crédito/`unknown`+`Rejected`; **carreras**
    40× cierre tardío vs `acquireCreditNoteClaim` (30.000 + 30.000 sobre 50.000) → 0 sobre-créditos, 0 deadlocks,
    ambos órdenes (23/17); 40× vs `acquireAnnulmentClaim` → nunca `annulling` + `resolved`, 0 deadlocks (22/18);
    lease con los 3 tipos y sin NULL. **Mutaciones** (14, todas detectadas): quitar la suma, el chequeo del claim de
    la factura o su `invoice_id`, sumar también para `unknown`, aceptar cualquier estado del claim, aceptar
    `annulling` sin motivo o de otra NC, COMMIT tras el tope, decidir por `statusRaw` (sin CUDE), no anular el
    original, no mover `unknown`→`rejected`, no actualizar el motivo, bloquear el claim siempre.
  - **Tamaño:** `dianStatusStore.ts` 150 → 175, `dianRefresher.ts` 185 → 194 (límite flexible, nota de 11.8);
    `creditNoteClaims.ts` 385 → 469 (ya violado; el cierre tardío vive con el tope que protege).

- [x] **11.9a — Historial: solo una NC `Accepted` anula el original** — (este commit), 3.005 tests
  - **Decidido (Jean, 2026-10-06):** cierra la decisión pendiente de §H (4.9) «Historial y claim discrepan» y el abierto
    (11.9) #3. Hoy `buildAnnulmentHistory` anula el original salvo NC `Rejected`; una NC `Draft` que la DIAN rechaza
    después deja original `Annulled` + NC `Rejected` + claim `annulling` («la factura sigue vigente»).
  - Modelo: **Opus** — documento DIAN e historial (T4). Salvaguarda: `/code-review high`.
  - Archivos: `src/mappers/invoiceHistory.ts` (`buildAnnulmentHistory`: `annulledOriginal` solo si
    `creditNoteStatus === "Accepted"`), `src/app/page.tsx` (toast del caso no `Accepted`: «… la factura X sigue vigente
    hasta que la DIAN acepte la nota crédito»), tests de los cuatro llamadores que heredan la regla sin tocar su código:
    `recordAnnulment`, reconciliador T6 (`writeAnnulmentRows`, 6.7), reparación 4.7 (`invoiceHistoryRepair.ts`) y el
    respaldo local de `page.tsx`.
  - Aceptación: NC `Accepted` → original `Annulled` (igual que hoy); `Draft`/sin estado/desconocido/`Rejected` → original
    intacto y `annulledOriginal: null`; 11.9 lo anula cuando la DIAN acepta (test existente de `dianCreditNoteStore`);
    toast correcto por estado; gates.
  - Sin migración: `credit_note_claims` = 0 y ninguna fila `credit_note` en producción (§10.1-B).
  - **Efectos conocidos (aceptados):** mientras la NC está `Draft`, (a) el historial muestra la factura `Accepted` con
    «Anular» visible, pero el servidor responde 409 (claim `annulling`, `acquireAnnulmentClaim` solo mueve `emitted`);
    (b) el detector de anulaciones (`annulmentDetector.ts:97`) la lista como candidata si Provet ya tiene la NC. Ambos
    desaparecen cuando 11.9 lee `Accepted`.
  - Commit: `fix(history): only a DIAN-accepted credit note annuls the original`
  - Depende de: 11.9.
  - **Hecho.** `buildAnnulmentHistory`: `annulledOriginal` solo si `creditNoteStatus === "Accepted"` (antes `!== "Rejected"`).
    Los cuatro llamadores heredan la regla sin cambiar su lógica: `recordAnnulment` (route), `writeAnnulmentRows`
    (reconciliador T6), reparación 4.7 y el respaldo local de `page.tsx`. **`page.tsx`:** toast y fusión del historial
    extraídos a `annulmentToastMessage` y `applyAnnulmentToHistory` (en `invoiceHistory.ts`, testeables); el toast no
    `Accepted`/`Rejected` dice «… la factura X sigue vigente hasta que la DIAN acepte la nota crédito». **Del
    `/code-review high` (#4):** la respuesta del servidor sin `annulledOriginal` (NC no aceptada, rollback,
    `persisted: false`) ya no cae al respaldo local (`??` → `server ? … : local`): antes la UI podía mostrar `Annulled`
    un original que la BD no anuló. Tests: mapper (`Draft`/sin estado/`Sent`/`Annulled`/`Rejected` → `null`; solo
    `Accepted` anula; toast por estado; fusión con y sin servidor), `recordAnnulment` (`Draft`/sin estado → original
    `Accepted`, sin `UPDATE invoices`), `writeAnnulmentRows` (`Accepted`/`Draft`/`Rejected`), reparación (`Draft`),
    route (`Draft` → `annulledOriginal: null`). El cierre tardío ya lo cubría 11.9 (`dianCreditNoteStore.test.ts`).
    **Mutaciones:** volver a `!== "Rejected"` → 11 tests fallan; volver a `??` en la fusión → 1. Comentarios de la regla
    vieja actualizados (`route.ts`, `invoiceHistoryStore.ts` ×3, `claimReconciler.ts`).
  - **Tamaño:** `invoiceHistory.ts` 419 → 449, `page.tsx` 465 → 459.

- [x] **11.9b — Claims con NC devuelta y no aceptada: no liberables por el admin** — (este commit), 3.013 tests
  - **Decidido (Jean, 2026-10-06):** revierte la decisión de 4.10 («`rejected` liberable con aviso») y cierra el
    abierto (11.9) #5 y el riesgo (a) de §H (4.10). Con 11.9 el cierre es automático; liberar solo sirve para re-emitir
    desde la app un documento que sigue vivo en Siigo → doble crédito / doble declaración.
  - Modelo: **Opus** — liberación de claims (T3/T4). Salvaguarda: `/code-review high`.
  - Archivos: `src/services/creditNoteClaims.ts` (`releaseCreditNoteClaimAsAdmin`: el `DELETE` excluye también
    `rejected` con `siigo_credit_note_id`), `src/services/invoiceClaims.ts` (`releaseClaimAsAdmin`: excluye `annulling`
    con `last_error` no vacío —solo lo escribe `markAnnulmentUnconfirmed`, verificado por grep—; nuevo resultado
    `refused_unconfirmed` → 409; `annulmentUnconfirmedMessage`: «se cierra sola cuando la DIAN la acepte; no la
    libere»), `src/mappers/invoiceClaimsAdmin.ts` (pistas y `releasable: false` para ambos casos, como el `unknown` con
    documento de 4.10), `src/mappers/auditEvent.ts` (código del 409 en la tabla de `claim.admin_release`), rutas
    `invoice-claims`/`credit-note-claims` + tests.
  - Aceptación: `annulling` **sin** motivo (intento muerto) sigue liberable; `annulling` con motivo → 409 sin borrar;
    `rejected` con documento → 409 sin borrar; `unknown` con documento sigue 409; `pending`/`unknown` sin documento
    siguen liberables; panel sin botón en los dos casos nuevos; auditoría del rechazo; gates.
  - **Consecuencia aceptada:** una NC que la clínica **abandona** (no la corrige en Siigo Nube) deja el claim bloqueado
    para siempre: NC total → `annulling` (la factura sigue vigente y facturada: correcto, pero no se puede intentar
    otra anulación desde la app); NC parcial → `rejected` (no cuenta en el tope; esa NC de Provet no se puede re-emitir
    desde la app). Salida: anular en Siigo Nube (respuesta 7 de §10.5) y, si hace falta reabrir, una acción admin
    nueva «devolver a emitida» (no destructiva) → abierto, fuera de 11.9b.
  - Commit: `fix(claims): refuse to release a claim whose credit note Siigo returned unaccepted`
  - Depende de: 11.9.
  - **Hecho.** **Factura:** `releaseClaimAsAdmin` — el `DELETE` añade `AND NOT (status = 'annulling' AND last_error IS
    NOT NULL)`; si no borra y el claim es `annulling` con motivo → `refused_unconfirmed` (si no, `refused_emitted`
    como antes). Ruta: 409 `claim_annulment_unconfirmed` («… se cierra solo cuando la DIAN la acepte; desbloquearla
    permitiría facturar de nuevo una consulta ya facturada»); auditoría `claim.admin_release` → `blocked` /
    `refused_unconfirmed` (`CLAIM_RELEASE_REFUSALS`). `annulmentUnconfirmedMessage` (el `last_error` de 4.9): «El
    bloqueo se cierra solo cuando la DIAN la acepte; no lo libere» (antes: «un administrador libera este bloqueo»).
    Único escritor de `last_error` sobre `annulling` verificado por grep: `markAnnulmentUnconfirmed`
    (`markAmbiguous` lo evita a propósito, `claimReconciliationStore.ts:388`). **NC parcial:**
    `releaseCreditNoteClaimAsAdmin` — `NOT (status IN ('unknown', 'rejected') AND siigo_credit_note_id IS NOT NULL)`;
    el 409 sigue siendo `claim_resolved`/`refused_resolved` (cubre los tres rechazos; mensaje generalizado: «ya existe
    en Siigo (aceptada, sin aceptación o rechazada por la DIAN)»). **Panel:** `claimStatusPresentation(status,
    lastError)` → `annulling` con motivo: «NC sin aceptación de la DIAN», `releasable: false`;
    `creditNoteClaimPresentation("rejected", id)` → `releasable: false` («el bloqueo se cierra solo cuando la DIAN la
    acepte»); `rejected` sin documento (ningún flujo lo produce: ambos escritores fijan el id) sigue liberable, igual
    que el servidor. `InvoiceClaimsPanel.tsx` pasa `c.lastError`.
  - **Del `/code-review high` (8 hallazgos):** aplicados (#4) mensaje del 409 de NC («ya se emitió» era falso para una
    rechazada) y (#6) «con motivo» = `last_error IS NOT NULL` en SQL, clasificación y panel (el plan decía «no
    vacío»; `''` quedaba liberable aquí y excluido del reconciliador, `claimReconciliationStore.ts:59`: un estado
    clasificado de dos formas; ahora fail-closed y un solo predicado). #1/#2 (claim bloqueado para siempre si la NC se
    abandona o el tope falla) = consecuencia aceptada del plan → §H. Descartados: #3 `last_error` viejos con «un
    administrador libera» (sin filas: ninguna NC en producción, §10.1-B); #5 carrera `DELETE`→`SELECT` que solo cambia
    el texto del 409 (patrón de 3.5, nada se borra); #7 helper `isAnnulmentUnconfirmed` (toca 4 módulos fuera de
    11.9b); #8 entrada genérica `rejected` liberable sin documento (refleja al servidor).
  - **Postgres 16 local:** ambos `DELETE` sobre `annulling` NULL/`''`/con motivo, `pending`/`unknown` con motivo,
    `emitted` y NC `rejected`/`unknown` con y sin documento, `pending`, `resolved`: solo se borran los liberables.
  - **Mutaciones** (todas detectadas): quitar la exclusión del `DELETE` de factura (3 tests), no clasificar
    `refused_unconfirmed` (1), volver a excluir solo `unknown` en NC (2), quitar las dos ramas del panel (2).
  - **Tamaño:** `invoiceClaims.ts` 514 → 524, `creditNoteClaims.ts` 472 → 474, `invoiceClaimsAdmin.ts` 431 → 454
    (ya violados; cambios mínimos).

- [x] **11.10 — Guard: solo se anula un original `Accepted` (servidor)** — (este commit), 3.035 tests
  - Modelo: **Opus** — documento DIAN y anulación.
  - Archivos: `src/app/api/credit-notes/route.ts` + test, `src/services/errorTranslator.ts`.
  - Cambio: tras `fetchInvoiceSource`, si `stamp.status` crudo ≠ `Accepted` → 409 `source_not_accepted` **antes** del
    claim y sin POST. §1B por escrito: documentado (`Draft`/`Rejected` no recibidos por la DIAN, `…REFERENCIA…:486-491`);
    no es artefacto de demo; radio = el mismo que ya impone la UI (`page.tsx:273`), así que no bloquea nada que hoy pase.
  - Aceptación: original `Draft`/`Rejected`/sin `stamp` → 409 sin claim ni POST; `Accepted` → flujo actual; gates.
  - Commit: `fix(credit-notes): refuse to annul an invoice the DIAN has not accepted`
  - Depende de: — (puede ir antes del DDL). Requiere la respuesta 5.
  - **Hecho.** Respuesta 5 de §10.5 **asumida por defecto** (no estaba registrada; mismo criterio que 11.1 con 2 y 6).
    `notAcceptedAdvice` en `route.ts`, tras `fetchInvoiceSource` y **antes** del espejo y del claim: lee el `stamp`
    con `toStampRead` (11.5, ahora exportado) y compara el `status` crudo y exacto, como `decideDianTransition` (11.4).
    `Accepted` → flujo actual; `Draft` o sin `stamp` (nunca enviada: el historial ya la lee como `Draft`,
    `schemas/siigo.ts`) → «espere a que la DIAN la acepte»; `Rejected` → «corríjala y reenvíela desde Siigo Nube»;
    `stamp` ilegible / estado desconocido / no exacto (`" accepted "`) → «verifique en Siigo Nube» (fail-closed). Todos
    → 409 `source_not_accepted`, sin claim ni POST, «No se envió nada y la factura no quedó bloqueada». Si Siigo
    devolvió **otra** factura el guard no opina y el espejo responde `credit_note_source_unverified`.
    **Desvíos de archivos:** `auditEvent.ts` (`source_not_accepted: [409]` → `blocked`; sin él la auditoría lo
    contaba `failed`), `siigoDianStatus.ts` (`export`), y en `errorTranslator.ts` el código va a la lista de
    pass-through (como `annulment_not_allowed`), no a la tabla: el consejo por estado lo da la ruta.
    **Del `/code-review high` (8 hallazgos):** aplicados #1 pass-through (la UI mostraba el texto genérico), #3 sin
    `stamp` = `Draft`, #5 reutilizar `toStampRead` en vez de un segundo parser, #6 id antes que estado. Descartados por
    spec: #4 comparar sin `trim` (spec: «crudo»; regla de 11.4) y #7 prefijo `credit_note_source_` (nombre fijado por
    la spec); #8 test del camino `Accepted` redundante (es el criterio de aceptación). #2 → §H (NC parcial).
    **Mutaciones:** guard `!== "Rejected"` → 14 tests fallan; sacar el código del pass-through → 1.

- [x] **11.11 — UI del historial y aviso en la pantalla principal** — (este commit), 3.043 tests
  - Modelo: **Sonnet** — UI.
  - Archivos: `src/components/InvoiceHistory.tsx`, `src/app/page.tsx`, `src/components/StatusBadge.tsx`.
  - Cambio: §10.1-F: etiqueta «Rechazada por la DIAN», detalle desplegable, «Última consulta DIAN», «Consultar DIAN»
    (llama a 11.12), banner «N rechazadas»; mensaje de `page.tsx:414` → «La DIAN rechazó la factura N. No la vuelva a
    emitir aquí: corríjala y reenvíela desde Siigo Nube».
  - Aceptación: estados por fila en test de componente; el banner no hace peticiones; gates.
  - Commit: `feat(history): show DIAN rejection details and manual status check`
  - Depende de: 11.6 (campos); el botón, de 11.12. El mensaje de `:414` puede ir solo y antes.
  - **Hecho.** `StatusBadge`: «Rechazada por la DIAN». `InvoiceHistoryRow` lleva `stampRequested`, `documentKind`,
    `dianCheckedAt`, `dianErrors`; helpers puros `canCheckDian` (mismo predicado que 11.7: `stampRequested` + `invoice` +
    `Draft`/`Rejected`), `countDianRejected`, `formatDianCheckedAgo(checkedAt, now)`. `InvoiceHistory`: `<details>` con
    el rechazo (solo `Rejected` con `dian_errors`) + instrucción de Siigo Nube, «Última consulta DIAN: hace N min», y
    botón «Consultar DIAN» **solo si llega `onCheckDian`**. `page.tsx`: banner «N facturas rechazadas por la DIAN»
    (derivado de `history`, 0 peticiones) y mensaje de `:414` con el número de factura.
  - **Hecho en 11.12:** `page.tsx` pasa `onCheckDian` y `busyDianCheck` (`handleCheckDian`). Test: `InvoiceHistory.test.ts` (`renderToStaticMarkup`, como `ConsultationQueue.test.ts`).

- [x] **11.12 — Consulta manual por fila** — (este commit), 3.121 tests
  - Modelo: **Opus** — escribe el estado DIAN del historial.
  - Archivos: `src/app/api/invoices/[id]/dian-status/route.ts` (nuevo) + test, `src/mappers/auditEvent.ts`.
  - Cambio: §10.2-G.
  - Aceptación: throttle 60 s sin Siigo; fila `Accepted`/`Annulled` → 409 sin Siigo; empleado y admin; auditoría
    `trigger: "manual"`; `maxDuration` en `maxDuration.test.ts`; gates.
  - Commit: `feat(dian): on-demand DIAN status check for one document`
  - Depende de: 11.7 (11.9 para NC).
  - **Hecho.** `POST /api/invoices/[id]/dian-status` (`requireSession`, empleado y admin; id con el schema de la
    descarga, movido a `schemas/siigoDocumentId.ts`; `maxDuration = 60`, presupuesto `DIAN_CHECK_BUDGET_MS = 50 s`,
    fijado en `maxDuration.test.ts`). Lógica en `services/dianManualCheck.ts` — `checkDianDocument` corre **la misma
    pasada de 11.8** (`runDianRefresh`, `maxSiigoRequests = 2`, `maxDocs = 1`) con el lease inyectado
    (`deps.lease`, nuevo): mismo lector, decisión, escrituras (factura y, 11.9, NC con su claim), `/stamp/errors`,
    liberación del lease no leído y `dian.refresh`. Así se cumple la nota de 11.7 (#2): lease de **una** fila y luego
    `applyInvoiceStampRead`, nunca escribir sin lease.
    - **Lease manual** (`leaseDianDocument`): el mismo sello que `leaseDianCandidates` (`dian_checked_at = now()`,
      contador con tope), puerta `status ∈ {Draft, Rejected}`, `document_kind` conocido, `stamp_requested IS TRUE`
      salvo admin (`$2`), y `dian_checked_at` ≤ now − 60 s (`DIAN_MANUAL_THROTTLE_MS`) en lugar del calendario.
      Condición repetida dentro (`FOR UPDATE`, sin `SKIP LOCKED`: espera y re-evalúa) y fuera. Tras un clic el punto
      del calendario queda consumido (la pasada no relee el mismo punto).
    - **Sin lease → por qué** (una lectura de la fila): no existe → 404 `invoice_not_found`; `Accepted`/`Annulled` →
      409 `dian_check_not_applicable` (`settled`); `document_kind` NULL → 409 (`unknown_kind`, también admin);
      `stamp_requested` no `true` y empleado → 409 (`stamp_not_requested`); leída en 60 s → 200 `throttled` con la
      fila; pasa todas las puertas sin lease (se movió bajo el clic) → 409 `dian_check_busy`. Ninguno llama a Siigo.
    - **Con lease:** 200 `{ result: "checked", outcome: accepted | rejected | unchanged, entry }` (la fila releída;
      `null` si la relectura falla). Siigo no respondió / sin tiempo → 502 `siigo_unavailable` (lease devuelto: el
      reintento no queda limitado). Escritura fallida → 503.
    - **Auditoría:** `DIAN_REFRESH_TRIGGERS` = `RECONCILE_TRIGGERS` + `manual`, solo en `dian.refresh` (los demás
      eventos no lo aceptan); `actor_role` = rol de la sesión (`DianRefreshOptions` es una unión: `manual` exige
      `actor`).
    - **UI:** `page.tsx` cablea `onCheckDian`/`busyDianCheck` (11.11); `mappers/dianCheck.ts` parsea la respuesta,
      reemplaza la fila por id y arma el toast desde el estado **actual** de la fila (nunca promete otra consulta
      automática). El botón sigue con `canCheckDian` (factura con envío pedido): el forzado de admin existe en el
      servidor, sin botón propio.
  - **Decisión (§H «11.1, para 11.12»):** empleado = solo `stamp_requested IS TRUE`; admin fuerza filas `NULL`/`false`
    (cada clic = 1 GET sobre un `Draft` que puede ser final). Filas legadas sin `document_kind`: nadie (la decisión
    de 11.4 necesita el tipo).
  - **Desvíos de archivos:** además de los 2 previstos, `dianManualCheck.ts` (nuevo, para no inflar
    `dianStatusStore.ts`: este solo exporta `US`, `LeaseRow`, `LEASE_RETURNING`, `toLease`), `dianRefresher.ts`
    (`deps.lease`, trigger `manual`), `httpTimeout.ts` (`DIAN_CHECK_BUDGET_MS`), `schemas/siigoDocumentId.ts`
    (schema compartido, sin duplicarlo), `mappers/dianCheck.ts` y `page.tsx` (botón de 11.11).
  - **Postgres 16 local** (`invoices` mínima + `SQL_T11_estado_dian.sql`): matriz de 12 filas × empleado/admin
    (estados, `stamp_requested` NULL/false, `document_kind` NULL/NC/parcial, 59 s/61 s/futuro), liberación
    µs-exacta y contador restaurado; 20 × 8 clics simultáneos → exactamente 1 lease por ronda, contador = 1;
    20 × clic vs `leaseDianCandidates` → exactamente 1 lector; extremo a extremo con Siigo falso (`Accepted` →
    fila `Accepted` + CUFE, 1 GET; segundo clic → `settled` sin GET; 5 s → `throttled`; 500 → lease devuelto
    µs-exacto; sin tiempo → fila intacta). 39/39. **Mutaciones** (todas detectadas): sin puerta `stamp_requested`
    (2), throttle invertido (4), `Accepted` candidata (1), sin `FOR UPDATE` **y** sin condición exterior (2);
    `throttled` sin `recent`, forzar siempre, clasificar sin puerta de empleado (tests unitarios). Quitar solo una de
    las dos guardas de concurrencia no lo detecta nada: cada una basta sola (el `UPDATE` re-evalúa tras esperar).
  - **Del `/code-review high` (9 hallazgos):** aplicados #1 (503 tras un fallo al guardar el detalle con el lease
    retenido: mensaje «reintente en 1 minuto», válido en ambos casos), #3 (toast «se volverá a consultar
    automáticamente» falso tras 72 h, fila forzada, 404 o `row_changed`: ahora dice el estado actual), #4
    (`busyDianCheck` de un solo id: el `finally` de A soltaba el de B), #5 (`recent` sin usar: ahora distingue
    `throttled` de `busy`), #6 (doble lectura de la fila), #7 (lease dentro de `deps.lease`: sin bandera ni
    liberación propia) y #8 (`as DianRefreshOptions` del test anulaba la unión). #2 y #9 → §H.
  - **Tamaño:** `dianRefresher.ts` 194 → 199, `dianStatusStore.ts` 175 → 181 (límite flexible, nota de 11.8);
    `page.tsx` 468 → 488 (ya violado).

- [x] **11.13 — Panel «Estado DIAN» en Ajustes y `reason` de la cola** — (este commit), 3.067 tests
  - Modelo: **Opus** — toca el mapper de estado de la cola (`queueState.ts`); el panel solo es UI.
  - Archivos: `src/components/DianStatusPanel.tsx` (nuevo), `src/app/settings/page.tsx`, `src/mappers/queueState.ts`.
  - Cambio: panel admin (rechazadas, `Draft` > 1 h con envío pedido, > 72 h «Sin respuesta DIAN», latido) con datos del
    `GET /api/invoice-history`; `reason: "dian_pending"` en FACTURADO. `canBill` sin cambio.
    **+ (de 11.9):** anomalías de NC (`dian.refresh` con `cap_exceeded`/`cap_unproven`/`claim_unchanged`).
  - Aceptación: test de `queueState` (fila 9 intacta, `dian_pending` nuevo); gates.
  - Commit: `feat(settings): DIAN status panel and pending-DIAN queue reason`
  - Depende de: 11.6, 11.8.
  - **Hecho.** Cola: `QueueHistoryInput.claimRowStampRequested` (`bool_and(i.stamp_requested)` de la fila del claim,
    mismo SELECT de `QUEUE_STATE_SQL`); `emitted` + fila `Draft` + `true` literal → FACTURADO `dian_pending` («Facturada
    (id); pendiente de la DIAN»). Fila 9 (`Rejected` → ERROR) intacta con cualquier valor del flag; `canBill` sin
    cambio. Panel (solo admin, al montar + «Actualizar», 0 Siigo): `DianStatusPanel.tsx` + `DianDocList.tsx`; lecturas
    en `services/dianPanelLoad.ts`; secciones en `mappers/dianStatusPanel.ts` (rechazadas con detalle, `Draft` con
    envío pedido 1–72 h, «Sin respuesta DIAN» ≥ 72 h, bloqueos por NC sin aceptar: `annulling` con motivo + NC
    parcial `rejected`/`unknown` con documento, marcados «la consulta automática ya no la revisa» con el mismo
    predicado que `DUE`) y `mappers/dianAnomalies.ts` (`cap_exceeded`/`cap_unproven`/`claim_unchanged` agrupadas por
    documento, 30 días, ≤ 5 páginas de 200 con aviso de cobertura). Latido: `heartbeatNotice` de 6.11. Una fuente
    ilegible → aviso y sin «Sin documentos pendientes»; historial ilegible → nada.
  - **Desvíos del plan (archivos):** además de los 3 previstos, `queueStateStore.ts` (el flag no estaba en el cruce) y
    `invoiceHistoryStore.ts`/`invoiceHistory.ts` (`dianStatusChangedAt` en el historial: sin él, el panel no puede
    saber si un `Rejected` salió del lease de 30 d). Los 2 módulos nuevos (`dianAnomalies.ts`, `dianPanelLoad.ts`) y
    `DianDocList.tsx` existen para respetar las 150 líneas.

- [x] **11.14 — Cierre de T11** — (este commit), 3.121 tests (cierre en §10.6)
  - Modelo: **Sonnet** — documentación.
  - Archivos: este informe, `PROJECT_STATE.md` (`### Resolved`, P-1 actualizado), `EVIDENCIA_APIS.md` si 11.3 corrió.
  - Cambio: tabla de cierre contra el código (objetivo de §2 + reglas de 10.1-C/D).
  - Commit: `docs: close task 11 (DIAN status tracking)`
  - Depende de: 11.1–11.13 (incl. 11.9a y 11.9b).

**Resumen de modelos:** Opus (+ `/code-review high`): 11.1, 11.4, 11.6, 11.7, 11.8, 11.9, 11.10, 11.12, 11.13 ·
Sonnet: 11.3, 11.5, 11.11, 11.14 · Haiku: 11.2 (y el registro de la medición de 11.3). **Requieren a Jean:** 11.2
(SQL), ejecución de 11.3 (credenciales de producción, P-1) y las respuestas de §10.5 antes de 11.1 (2, 6), 11.7 (3, 4),
11.9 (5→6), 11.10 (5) y 11.11 (7).

### 10.4 Riesgos y abiertos

- **Forma del `stamp` sin medir (P-1):** si producción nombra distinto `status`/`cufe`, el refresco **no escribe nada**
  (fail-closed) y todo queda «Sin respuesta DIAN» a las 72 h: visible, no silencioso. 11.3 lo confirma.
- **`/stamp/errors` sin forma documentada:** el parser es permisivo y solo muestra texto; nunca decide. Puede traer
  datos del cliente → no va a `audit_events` ni a logs.
- **¿Rechazo síncrono o asíncrono?** Desconocido. El diseño cubre ambos (el POST ya guarda `Rejected`; el refresco ve
  el asíncrono).
- **`Rejected` corregido en Siigo Nube con otro `id`:** si Siigo creara un documento nuevo al reenviar, el refresco
  nunca vería el `Accepted` y la fila quedaría `Rejected` (seguro: el claim sigue bloqueando; visible en el panel).
  Solo la medición lo resuelve.
- **Cambio sandbox → producción:** los ids de sandbox no existen en producción (404). Las filas viejas tienen
  `stamp_requested` NULL → no candidatas; si un admin las consulta a mano, 404 = `not_found` sin escritura.
- **Cupo compartido con emisiones en vivo:** la fase DIAN solo usa lo que dejan los claims y corta en el primer
  no-2xx; los 404 cuentan para el 80 % de errores de Siigo → por eso `stamp_requested` NULL no es candidato.
- **El aplanado `Draft` del POST** (`siigo.ts:312-317`) sigue existiendo; el historial puede mostrar `Draft` para un
  estado desconocido hasta la siguiente consulta. Cambiarlo es T10/P-1.
- **Tamaño de archivo:** módulos nuevos ≤ 150 líneas; `claimReconciler.ts` no crece.
- **Cron sin verificar (§8.6):** si el `schedule` no corre, solo queda el botón por fila; el latido del panel lo avisa.

### 10.5 Preguntas para Jean

1. **¿Una factura RECHAZADA por la DIAN mantiene el claim `emitted` (no se puede volver a facturar desde la app) y se
   corrige/reenvía en Siigo Nube?** **Por defecto: sí** (regla de 10.1-D).
2. **DDL de 11.1** (8 columnas en `invoices` + índice; sin tocar `invoice_claims` ni el `CHECK` de estado). **Por
   defecto: sí.**
3. **Disparo:** pasada horaria existente + botón por fila para **cualquier** sesión; **no** al abrir el historial ni
   en la cola. **Por defecto: sí.**
4. **Calendario:** 5 min → 15 min → 1 h → 6 h → 24 h; a las 72 h «Sin respuesta DIAN»; `Rejected` cada 24 h durante 30
   días. **Por defecto: sí.**
5. **Guard de 11.10** (el servidor rechaza anular un original no `Accepted`, como ya hace la UI). **Por defecto: sí.**
6. **¿El refresco cierra solo los claims de NC que la DIAN acepta tarde** (`annulling` → `annulled`; NC parcial
   `rejected`/`unknown` → `resolved` si cabe en el tope)? Es la opción (c) de §H (4.10). **Por defecto: sí.**
7. **¿Quién corrige un rechazo en Siigo Nube** (recepción, admin o contadora) y **qué pasa si se decide abandonar el
   documento** en vez de corregirlo? **Por defecto:** el aviso lo ve todo el mundo; corrige quien tenga acceso a Siigo
   Nube; abandonar = anulación en Siigo fuera de la app, y la fila queda `Rejected` con el claim bloqueando hasta que un
   admin decida (se registra como abierto).
8. **Filas viejas (las 6 `Draft` de septiembre, sandbox):** `stamp_requested` NULL → nunca se consultan solas. **Por
   defecto: sí.**
9. **Nombre:** «RECHAZADO_DIAN» es la etiqueta de UI/cola; en BD se mantiene el valor `'Rejected'` (ya admitido por el
   `CHECK`), sin estado nuevo. **Por defecto: sí.**

### 10.6 Cierre de T11 (2026-10-06, tras 11.13)

Comprobado contra el código (no contra este informe). `tsc` limpio, 3.121 tests (120 archivos).

**Objetivo de §2** (reconsultar a Siigo el estado DIAN fuera de la emisión; leer el motivo del rechazo; reflejar `Rejected` en historial, cola y Ajustes; cerrar las NC que la DIAN acepta tarde):

| Pieza | Estado | Dónde está en el código |
|---|---|---|
| Columnas de estado DIAN en `invoices` (8) + índice parcial, aplicadas y verificadas en producción | ✅ | `docs/SQL_T11_estado_dian.sql`; V1–V4 en 11.2 |
| Escritura en origen de `stamp_requested`/`document_kind`/`target_invoice_id` | ✅ | 11.6 (`invoiceHistory.ts`, `invoiceHistoryStore.ts`) |
| Lector crudo de `stamp` y de `/stamp/errors` (parser permisivo, ≤ 2.000 car.) | ✅ | `src/services/siigoDianStatus.ts` |
| Decisión pura fail-closed (`Accepted` solo con CUFE/CUDE; `Rejected` solo si el texto es `Rejected`; monótona) | ✅ | `src/mappers/dianStatus.ts` |
| Lease con calendario (5 min → 15 min → 1 h → 6 h → 24 h; 72 h; `Rejected` 24 h × 30 d) y transición con guard `status = $prev` | ✅ | `src/services/dianStatusStore.ts` |
| Pasada dentro del endpoint de T6, tras claims y reparaciones, con el cupo restante | ✅ | `src/services/dianRefresher.ts`, `src/app/api/claims/reconcile/route.ts` |
| Auditoría `dian.refresh` sin texto de `/stamp/errors` | ✅ | `auditEvent` (lista blanca `.strict()`), `dianRefresher.ts` |
| Botón por fila (cualquier sesión, 60 s por fila) | ✅ | `POST /api/invoices/[id]/dian-status`, `dianManualCheck.ts` |
| `Rejected` visible: historial («Rechazada por la DIAN» + detalle), aviso en la pantalla principal, cola, panel admin en Ajustes | ✅ | `StatusBadge`, `InvoiceHistory`, `page.tsx:434,463`, `queueState.ts` (`dian_pending`), `DianStatusPanel.tsx`, `dianPanelLoad.ts` |
| NC aceptadas tarde cierran el claim (`annulling` → `annulled` + original `Annulled`; NC parcial → `resolved` si cabe) | ✅ | `src/services/dianCreditNoteStore.ts` (11.9) |
| Solo una NC `Accepted` anula el original (historial) y un claim con NC devuelta no se libera | ✅ | 11.9a (`buildAnnulmentHistory`), 11.9b (`releaseClaimAsAdmin`) |
| Guard de servidor: no se anula un original que no esté `Accepted` | ✅ | `credit-notes/route.ts` (`notAcceptedAdvice`, 409 `source_not_accepted`) (11.10) |

**Reglas de 10.1-C (fail-closed) y 10.1-D (claims):**

| Regla | Estado | Evidencia |
|---|---|---|
| Solo `Accepted` + CUFE/CUDE no vacío → `Accepted`; `Accepted` sin CUFE = anomalía sin escritura | ✅ | `decideDianTransition` (`accepted_without_cufe`) |
| Solo `Rejected` → `Rejected`; `stamp` ausente/`Draft`/desconocido/404/timeout/no-2xx → sin cambio | ✅ | `dianStatus.ts` y su test |
| Nunca se baja desde `Accepted`/`Annulled`; `Rejected → Accepted` permitido | ✅ | `regression_on_accepted`; guard `status = $prev` en el almacén |
| `/stamp/errors` nunca decide ni va a `audit_events` ni a logs | ✅ | solo se persiste en `invoices.dian_errors` |
| Factura `Rejected`: el claim **sigue `emitted`** (no se libera, sin estado nuevo de claim) | ✅ | el refresco solo escribe `invoices`; `queueState` fila 9 → ERROR `dian_rejected` |
| NC total no aceptada: `Accepted` posterior cierra; `Rejected` sigue `annulling` | ✅ | `dianCreditNoteStore.ts`, 11.9 |
| NC parcial: `resolved` solo si Σ(NC activas) + esta ≤ total | ✅ | `dianCreditNoteStore.ts`, 11.9 |
| Mensaje de rechazo en la emisión ya no induce a reintentar | ✅ | `page.tsx:434`: «No la vuelva a emitir aquí: corríjala y reenvíela desde Siigo Nube» (11.11) |

**T11 cerrada con excepciones.** Lo que **no** está:
- **P-1 sigue abierto: nadie ha medido un `stamp` real con CUFE ni la forma de `/stamp/errors`.** `scripts/medir-t11.ts` existe (11.3) pero **no se ha ejecutado** (credenciales de producción, 👤 Jean) y `EVIDENCIA_APIS.md` §1.3 **no se ha tocado**. Consecuencia ya diseñada: si producción nombra distinto `status`/`cufe`, el refresco **no escribe nada** y todo queda «Sin respuesta DIAN» a las 72 h (visible, no silencioso). Si la forma difiere, se abre un ajuste de 11.4/11.5.
- **Sin prueba contra Siigo real** de ninguna transición (`Draft → Accepted/Rejected`, `Rejected → Accepted`, NC aceptada tarde): todo está probado con dobles.
- **Preguntas 7 y 8 de §10.5: respondidas por Jean (2026-10-06).** 7: corrige en Siigo Nube el admin/contadora; abandonar un documento rechazado = anulación en Siigo, fuera de la app (la fila queda `Rejected` y el claim bloquea hasta que un admin decida). 8: las filas anteriores a T11 (`stamp_requested` NULL) nunca se consultan solas. Sin cambio de código.
- Fuera de alcance, sin cambio: timbrar/reenviar desde la app, anular en Siigo, webhooks.

---

## 11. Tarea 9 — Cliente DIAN completo (desglose)

Primera del orden vigente tras T11 (§2). **Alcance:** que el bloque `customer` que la app manda a Siigo identifique
al adquirente como la DIAN lo exige: tipo de documento correcto (añadir TI, PPT, PEP, NIT extranjero, consumidor
final), NIT con dígito de verificación **calculado y validado**, persona natural vs. empresa según Provet, nombres
con dos apellidos sin partir mal, y `address.city` + `fiscal_responsibilities` cuando Siigo los necesite. **Fuera:**
crear/editar terceros en Siigo desde un panel propio, sincronizar Provet ← Siigo, reconstruir en el servidor todo el
payload desde Provet (ver hallazgo D), contrato `Partner-Id`/`mail.send`/redondeo (T10), identidad por persona (T8).

### 11.1 Diagnóstico (medido en el código, 2026-10-06, `37c8151`)

**A. Ruta real del dato del cliente (Provet → navegador → servidor → Siigo).**

| Paso | Dónde (línea) | Qué hace hoy |
|---|---|---|
| Lectura de Provet | `provetClientRawSchema` (`src/schemas/provetApi.ts:32-50`) | Trae `firstname`, `lastname`, `organization_name`, `customer_type` (texto), `id_number`, `vat_number`, `email`, `street_address`, `city` (texto libre), `country`. **No hay campo de tipo de documento** en Provet |
| Fila de cola | `inferIdentification` (`src/mappers/provetToQueue.ts:49-58`) | `organization_name` no vacío → `NIT`; si no → `CC`. **Nunca** CE/PA/TI/PPT/PEP. `clientName` (`:24-29`) concatena `firstname + lastname` en **un** texto; `customer_type`, `street_address` y `city` **se descartan** |
| Formulario | `quickEditFormSchema` (`src/mappers/consultationQueue.ts:261-283`), `QuickEditDrawer.tsx:133-137` | Select fijo `CC/CE/NIT/PA`; `email` **obligatorio** (`.email()`), `phone` ≥ 7; reutiliza `identificationSchema` |
| Construcción del payload (navegador) | `buildEmissionPayload` (`consultationQueue.ts:418-434`) | Ruta Provet real = `syntheticClient` con **`client_type: "natural"` fijo** y `address: "—"` |
| Bloque `customer` | `buildSiigoCustomer` (`src/mappers/customerNormalizer.ts:100-127`) | `person_type` desde `client_type` (→ siempre `Person`); `name` = `splitName` del texto completo; `check_digit` solo si el NIT trae guion; **sin** `address`, `phones`, `fiscal_responsibilities` |
| Validación en el servidor | `invoiceRequestSchema.payload` → `siigoCustomerSchema` (`src/schemas/siigo.ts:109-140`) | `id_type` = cualquier texto de 1–5; `identification` alfanumérico ≤ 30; `check_digit` = un dígito **sin comprobar**; Company ⇒ 1 nombre. **Nada** liga `id_type` con el formato del número ni el DV con el NIT |
| Envío | `provetToSiigo.ts:343` | `customer: buildSiigoCustomer(client)` tal cual |

**B. Defectos medidos (F9 confirmado y ampliado).**

| # | Defecto | Evidencia | Sev. |
|---|---|---|---|
| B1 | **Empresa emitida como persona natural.** La ruta Provet fija `client_type: "natural"` ⇒ `person_type: "Person"` y la razón social se parte en dos: «Veterinaria Los Andes SAS» → `["Veterinaria Los Andes", "SAS"]`. `siigoCustomerSchema` no lo detecta (solo valida Company ⇒ 1 elemento) | `consultationQueue.ts:432`, `customerNormalizer.ts:33-37,83-92` | 🔴 |
| B2 | **DV del NIT nunca calculado ni validado.** `900123456-1` con DV erróneo pasa; `900123456` (sin guion) se envía sin `check_digit`; `9001234561` (10 dígitos, DV pegado) pasa la regex `\d{8,11}` y se envía como NIT **9001234561**: identificación equivocada en un documento legal | `schemas/provet.ts:15`, `customerNormalizer.ts:71-80` | 🔴 |
| B3 | **Faltan tipos de documento.** Solo `CC(13)/CE(22)/NIT(31)/PA(41)`. Sin TI(12), PEP(47), PPT(48), NIT de otro país(50), documento extranjero(42), registro civil(11), NUIP(91). Un venezolano con PPT hoy se emite como CE o PA: tipo falso ante la DIAN | `customerNormalizer.ts:10-15`, `API_SIIGO_REFERENCIA_COMPLETA.md:796-812` [DOC] | 🔴 |
| B4 | **Sin consumidor final.** La regex de CC (6–10 dígitos) rechaza `222222222222` (12); `email` obligatorio en el formulario impide emitir a quien no da correo | `schemas/provet.ts:14`, `consultationQueue.ts:266` | 🟠 |
| B5 | **Dos apellidos mal partidos.** Provet separa nombre y apellidos, la cola los junta y `splitName` los vuelve a partir por el **último** espacio: «María José Pérez Gómez» → `["María José Pérez", "Gómez"]`. Una sola palabra → nombre = apellido | `provetToQueue.ts:28`, `customerNormalizer.ts:40-47` | 🟠 |
| B6 | **Regex más estricta que Siigo.** CC 6–10 vs. Siigo 3–13 dígitos (cédulas antiguas de 3–5 dígitos se rechazan); NIT 8–11 vs. 3–13 | `API_SIIGO_REFERENCIA_COMPLETA.md:1231-1232` | 🟡 |
| B7 | **Sin `address.city` ni `fiscal_responsibilities`.** Obligatorios al **crear** el tercero (`POST /v1/customers` y «crear el cliente desde la propia factura», §3.2/§5.1 [DOC]). Si el tercero **ya existe** en Siigo, la doc de la factura solo pide `identification` + `branch_office`. **NO SE SABE** qué hace Siigo con un tercero inexistente sin dirección (¿error? ¿código?) ni si un cuerpo completo sobre un tercero existente lo **actualiza**. **9.2 (sandbox):** con dirección crea el tercero; un tercero existente **no** se actualiza ⇒ rama X; sin dirección, sin reportar | [DOC] §3.2, §5.1; [OBS] sandbox `EVIDENCIA_APIS.md` §1.14 | 🟠 (🔴 si un tercero nuevo falla) |
| B8 | **`id_type` sin lista blanca en el servidor** (`max(5)` de texto libre) | `siigo.ts:112` | 🟡 |

**C. 🟠 Trampa de compatibilidad (la descubre este diagnóstico).** `invoiceHistoryEntrySchema.formSnapshot` y
`historySnapshotSchema` reutilizan `quickEditFormSchema` (`src/mappers/invoiceHistory.ts:93,208`), que a su vez aplica
`identificationSchema`. **Endurecer la validación del formulario (p. ej. exigir DV correcto) haría que filas ya
guardadas dejen de parsear** y `GET /api/invoice-history` es todo-o-nada (§10.1-A). ⇒ T9 separa un esquema
**estricto de entrada** (formulario y servidor en la emisión) de uno **tolerante de lectura** (historial). Ampliar el
`enum` de tipos es superconjunto: no rompe filas viejas.

**D. 🟠 Hallazgo — el servidor confía en el `customer` que arma el navegador.** C-12 rehace el **total** desde
Provet (`invoices/route.ts:365`), pero el bloque `customer` llega del navegador y solo pasa `siigoCustomerSchema`.
Reconstruirlo en el servidor desde Provet es más que T9 (otro viaje a `/client/`, contrato con el borrador del
formulario). T9 lo mitiga poniendo **todas** las reglas de identificación en `siigoCustomerSchema` (servidor, no
evadible). La reconstrucción completa → §H como abierto, no se arregla aquí.

**E. Qué dice cada fuente.**

| Hecho | Fuente | Estado |
|---|---|---|
| Códigos `id_type` (13, 31, 22, 42, 50, 91, 41, 47, 11, 43, 21, 12, 89, 48) y formato por tipo | `…REFERENCIA…:796-812` [DOC] | documentado |
| `check_digit` «se calcula automáticamente si se omite» | `…REFERENCIA…:773` [DOC], **solo** para `POST /v1/customers` | sin medir en la factura |
| Crear el cliente desde la factura exige `address` + `city{country_code,state_code,city_code}` | `…REFERENCIA…:495-525` [DOC] | sin medir |
| `fiscal_responsibilities[].code` obligatorio al crear tercero; común `R-99-PN` | `…REFERENCIA…:779,816-822` [DOC] | sin medir en la factura |
| `GET /v1/cities`, `/v1/id-types`, `/v1/fiscal-responsibilities` | `…REFERENCIA…:325-327` **[TER]** (MCP de terceros) | **404 en producción** (9.1, medido 2026-10-07): el [TER] era falso |
| `customer_settings`: el tercero debe tener contactos | `EVIDENCIA_APIS.md` §1.11 [DOC] | documentado |
| Provet `customer_type`: 0 persona, 1 empresa, 2 empresa UE, 3/4 beneficencia | `API_PROVET_CLOUD_GUIAS.md:320` [DOC] | **valor real del tenant sin medir** (el esquema lo lee como texto) |
| DV del NIT: módulo 11 con pesos 3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71 (de derecha a izquierda); resto 0/1 → DV = resto, si no 11 − resto | algoritmo público de la DIAN (Orden Administrativa 4/1989) | se fija con vectores conocidos en el test |
| Consumidor final: identificación `222222222222` | práctica del Anexo Técnico de FE | **No hay información confiable en el repo** sobre tipo exigido (13 vs. 31), nombre, ni límites; la búsqueda (Res. DIAN 165/2023) no lo aclara → **pregunta a Jean/contadora** |

**F. Medido en producción: nada.** Ni un tercero de Siigo ni un cliente de Provet de este tenant se ha leído campo a
campo para T9. No sé: cuántos clientes son empresa, cuántos tienen `city`, si el texto de `city` es utilizable, ni si
los terceros ya existen en Siigo (lo más probable para clientes recurrentes, lo opuesto para uno nuevo). Por eso la
primera microtarea es medir y las de dirección/responsabilidades son **condicionales**.

**Regla de diseño que se deriva (fail-closed, §1B por cada guard):**
- La app **nunca inventa** un tipo, un DV, una ciudad ni una responsabilidad fiscal: o se deriva con una regla
  probada (DV, Persona/Empresa desde Provet), o la elige una persona (select en el formulario, valor por defecto que
  configura un admin), o la emisión se bloquea con un mensaje que dice qué falta.
- NIT: la recepcionista escribe el número **base**; el DV se calcula y se muestra (`900123456-1`). Si escribe
  guion, el DV escrito debe coincidir o se bloquea. Un NIT de 10 dígitos sin guion cuyo último dígito **es** el DV de
  los 9 primeros = ambiguo ⇒ se pide confirmar con guion (no se adivina).
- Todo se valida **en el servidor** (`siigoCustomerSchema`): lista blanca de `id_type`, formato por tipo, DV.

### 11.2 Diseño

**A. Catálogo único de tipos (`src/mappers/identificationTypes.ts`, nuevo, puro).** Tabla
`{ key, siigoCode, label, pattern, personTypes }` para `CC 13`, `NIT 31`, `CE 22`, `PA 41`, `TI 12`, `PEP 47`,
`PPT 48`, `NIT_EXT 50`, `DIE 42` (los demás solo si la medición o Jean los piden). Formatos = los de Siigo [DOC]
(CC/NIT/RC numérico 3–13; resto alfanumérico 1–20; TI ≤ 20). Consumidor final **no** es un tipo: es un preset (D).
`identificationTypes` de `schemas/provet.ts` pasa a derivarse de esta tabla (una sola lista; el select del drawer y
`IDENTIFICATION_TYPE_MAP` también).

**B. DV (`src/mappers/nitCheckDigit.ts`, nuevo, puro).** `computeNitCheckDigit(base)`, `parseNitInput(raw) → { ok,
base, dv } | { ok: false, code: "bad_dv" | "ambiguous" | "format" }`. Sin E/S.

**C. Esquemas.** `identificationEntrySchema` (estricto: formato por tipo + DV) para formulario y emisión;
`identificationStoredSchema` (tolerante: solo `type ∈ catálogo ∪ viejos` + texto) para `formSnapshot` del historial.
`siigoCustomerSchema`: `id_type ∈` códigos del catálogo; `identification` según el formato del tipo; si `id_type =
31`, `check_digit` **obligatorio** e igual a `computeNitCheckDigit`; `name.length` = 1 ⇔ `Company`.

**D. Persona/Empresa y nombres.** La fila de cola lleva `firstName`, `lastName`, `organizationName`,
`customerType` (crudo de Provet) y `street`/`city` (texto) **separados**. Regla: `customer_type ∈ {1,2,3,4}` **o**
`organization_name` no vacío ⇒ `Company` (razón social en 1 elemento); si no ⇒ `Person` con `[firstname,
lastname]` tal cual de Provet (sin `splitName`; `splitName` solo queda para lo que escribe la recepcionista). El
formulario muestra Persona/Empresa editable y los campos que correspondan. Si la medición (9.1) muestra que
`customer_type` no se usa en el tenant, se cae a `organization_name` (la regla de hoy) y queda documentado.

**E. Consumidor final (condicional a la respuesta 1 de §11.5).** Botón «Consumidor final» en el drawer que fija los
valores que diga la contadora (por defecto: `id_type 13`, `222222222222`, `Person`, `["Consumidor", "Final"]`, sin
correo → `mail.send` no puede ser `true` sin contacto: el contrato de `mail.send` es T10; aquí solo se permite emitir
**sin** `contacts`). El servidor acepta ese par exacto como excepción del formato de CC (lista cerrada, no regex
laxa).

**F. Ciudad y responsabilidades (condicional a 9.1/9.2).**
- Catálogos en `siigoCatalogs.ts`: `fetchCities`, `fetchFiscalResponsibilities`, `fetchIdTypes` (mismo transporte con
  timeout; caché en el `catalog_mapping` o en memoria según tamaño medido).
- `catalog_mapping` gana `defaultCity {countryCode, stateCode, cityCode}` y `defaultFiscalResponsibility`
  (por defecto `R-99-PN`), elegidos por un admin en Ajustes. Campos con `.default(null)` en el JSON ⇒ **sin DDL** si
  la tabla guarda el mapeo como JSON (se verifica en 9.9 antes de tocarlo). **Verificado en 9.9: falso** — `catalog_mapping` usa columnas propias (`document_type_id`, `seller_id`…), así que hubo DDL: `docs/SQL_T9_ciudad_responsabilidad.sql`.
- Ciudad por cliente: el texto `city` de Provet se busca **exacto normalizado** (sin tildes, minúsculas) en el
  catálogo; 1 coincidencia ⇒ preseleccionada; 0 o >1 ⇒ `defaultCity` preseleccionada y **visible** en el drawer para
  que la recepcionista la confirme o cambie. Nunca se elige por similitud.
- **Rama X (Siigo usa el tercero existente e ignora el cuerpo):** se envían `address`/`city`/`fiscal_responsibilities`
  siempre (solo sirven al crear). **Rama Y (el cuerpo actualiza el tercero):** se envían **solo** si el tercero no
  existe ⇒ 1 `GET /v1/customers?identification=&branch_office=0` previo en el servidor (cupo: +1 por emisión).
  **Rama Z (no medible):** se queda en X y se documenta el riesgo. Se decide en 9.2 con la evidencia.
- **Decidido en 9.2 (2026-10-07): rama X** (sandbox: un tercero existente no cambia con otro nombre, dirección y
  ciudad; `EVIDENCIA_APIS.md` §1.14). Consecuencias: (1) `address`/`city`/`fiscal_responsibilities` van **siempre**
  en el bloque `customer`, sin `GET` previo (0 peticiones extra por emisión); (2) para un tercero que ya existe,
  **todo** el bloque salvo `identification`/`branch_office` se ignora: nombre, Persona/Empresa, ciudad y
  responsabilidad que la recepcionista corrija en el drawer **no** llegan a la factura; los datos del adquirente son
  los guardados en Siigo, y corregirlos es tarea en Siigo Nube (fuera de T9).
- **Catálogos: los 3 endpoints dan 404 en producción** (9.1). `fetchCities`/`fetchFiscalResponsibilities`/
  `fetchIdTypes` **no se implementan**; las listas son propias y cerradas (9.9).

**G. Errores.** `errorTranslator`: mensajes por código nuevo (`bad_dv`, `ambiguous_nit`, `unsupported_id_type`,
`missing_city`) y `customer_settings` (el tercero no tiene contactos en Siigo) con acción concreta.

**H. Interacciones.**
- **T4/T11:** el historial lee `formSnapshot` con el esquema tolerante; ninguna fila vieja deja de cargar (test con
  las formas de las 6 filas medidas).
- **T5:** la cola no cambia de estado por T9; solo lleva más campos del cliente (mismo `/client/` ya descargado por
  ids, 0 peticiones a Provet extra).
- **T12/NC:** la NC copia el `customer` de la factura de Siigo (`creditNoteFromSiigo.ts`); T9 no la toca. Test de
  que una NC de una factura con NIT + DV conserva `check_digit`.
- **T10:** `mail.send` sin contacto (consumidor final) y `Partner-Id` son de T10; T9 deja anotado el cruce.

### 11.3 Microtareas

Orden = numeración. 👤 = requiere a Jean. Cada commit deja los 3 gates en verde. 9.1–9.2 no bloquean 9.3–9.8
(DV, tipos, Persona/Empresa no dependen de la medición); **sí** bloquean 9.9–9.10 (ciudad/responsabilidades).

- [x] **9.1 — Script de medición del cliente (Siigo + Provet), solo lectura**
  - Modelo: **Sonnet** — script aislado, solo GET.
  - Archivos: `scripts/medir-t9.ts` (nuevo).
  - Cambio: Siigo: `GET /v1/id-types`, `/v1/fiscal-responsibilities`, `/v1/cities` (claves, tipos, nº de elementos,
    paginación, ¿filtra por departamento?); `GET /v1/customers?identification=<id>&branch_office=0` para ids pasados
    por argumento (N ≤ 5) incl. `222222222222`: **presencia** de `id_type`, `check_digit`, `person_type`,
    `address.city.*`, `fiscal_responsibilities`, nº de `contacts`. Provet: `GET /client/?id__in=` (ids por argumento):
    distribución de `customer_type`, nº con `organization_name`, `city`, `street_address`, `id_number`, `vat_number`.
    **Nunca** imprime valores personales (solo claves, tipos, recuentos y longitudes). Presupuesto ≤ 1 + 3 + N
    peticiones a Siigo; 429 → un reintento si `Retry-After` ≤ 30 s (patrón de `medir-t11.ts`).
  - Aceptación: corre en seco sin credenciales con mensaje claro; test de que no imprime un valor de muestra; gates.
  - Commit: `chore(scripts): add read-only customer measurement (T9)`
  - Depende de: —. **Ejecución (👤):** Jean, con credenciales de producción.
  - **Hecho (2026-10-07, 3.129 tests):** `scripts/medir-t9.ts` + `src/test/medirT9.test.ts` (8 casos). Bloques
    opcionales: `--customer=<id>` (≤ 5; activa los 3 catálogos de Siigo) o `--catalogs` solo; `--provet-client=<id>`
    (≤ 25, **una** petición `id__in`). Presupuesto Siigo ≤ 1 + 3 + N. Credenciales verificadas **antes** de la primera
    petición (sin medición a medias). Las funciones de resumen son puras y exportadas; `main` no corre bajo Vitest.
    **Desvío menor:** imprime los `code` de `/v1/id-types` y `/v1/fiscal-responsibilities` (catálogo de referencia, tope
    40) y los valores de `customer_type` de Provet (solo si son un dígito 0–9); el resto, solo claves, tipos, recuentos y
    longitudes. Los ids pasados por argumento no se imprimen (solo su longitud). «¿Filtra por departamento?» solo se puede
    inferir de si el elemento de `/v1/cities` trae `state_code`/`state`/`department`; probar un filtro costaría otra
    petición y no está documentado. **Falta la ejecución real (👤 Jean)** → insumo de 9.2.

- [x] **9.2 — 👤 Registro de la medición y decisión de rama (X/Y/Z de §11.2-F)**
  - Modelo: **Opus** — decide qué datos fiscales se envían.
  - Archivos: `EVIDENCIA_APIS.md` (sección nueva), este informe.
  - Cambio: pegar la salida de 9.1; si Jean autoriza la prueba de sandbox (pregunta 6), registrar qué devuelve
    `POST /v1/invoices` (`stamp.send: false`, **solo sandbox**) para un tercero inexistente sin dirección y con
    dirección, y si un cuerpo completo cambia un tercero existente. Fijar rama X/Y/Z y ajustar 9.9–9.10 **antes**
    de ejecutarlas.
  - Commit: `docs: record T9 customer measurement`
  - Depende de: 9.1.
  - **Avance (2026-10-07), sin cerrar:** medición de 9.1 ejecutada por Jean. **Siigo (producción):** `/v1/id-types`,
    `/v1/fiscal-responsibilities` y `/v1/cities` → **404** (el origen [TER] era falso; 9.9 hay que replantearla con listas
    propias); los «terceros 2 y 3» (3 caracteres) **no son identificaciones reales**: Jean escribió los marcadores `CC1` y `CC2` del ejemplo, así que «no existen» no dice nada; el consumidor final `222222222222` **existe** (con `check_digit`,
    `address.city` como objeto sin claves, 1 responsabilidad fiscal, 1 contacto). **Provet (sandbox 9174, 5 clientes):**
    `customer_type` = 0 en los 5, 0 con `organization_name`, 0 con `id_number`/`vat_number`, 5/5 con `city` y
    `street_address` (**nada sobre empresas ni sobre producción**). B7 sigue abierto: `scripts/probar-t9-sandbox.ts`
    (solo sandbox, `stamp.send:false`) lo cierra; el contenedor de Claude no alcanza `api.siigo.com`, lo corre Jean.
  - **Hecho (2026-10-07): rama X.** Jean corrió `scripts/probar-t9-sandbox.ts` (sandbox, `stamp.send:false`,
    `mail.send:false`). Lo que reportó: **C → HTTP 201** y el tercero creado en B **no cambia** aunque el cuerpo de C
    trae otro nombre (`["Prueba","Gamma"]`), otra dirección y otra ciudad (Medellín `05001` en vez de Bogotá `11001`).
    Deducido del script, no reportado: B respondió 200/201 y creó el tercero (C solo corre en ese caso), y lo hizo
    con `country_code: "Co"`. **No reportado:** el resultado de A (tercero nuevo **sin** `address` ni
    `fiscal_responsibilities`) ni qué guardó B en `address.city`/`fiscal_responsibilities`; la salida cruda no está
    pegada (`EVIDENCIA_APIS.md` §1.14 la deja pendiente). Para la rama da igual: X envía siempre esos campos.
    **Segunda ejecución de `medir-t9.ts`** (01:02:54Z, salida pegada en §1.14): dos identificaciones de 9 y 10
    caracteres **no existen** en Siigo (0 coincidencias); `222222222222` igual que antes, y el `GET` devuelve `id_type`
    como objeto `{code, name}` y una clave `vat_responsible`; Provet devolvió 0 de 2 clientes (nada medido).
    Registro en `EVIDENCIA_APIS.md` §1.14. **Ajustes:** §11.2-F (decisión), 9.9 (listas propias: los 3 catálogos
    dan 404), 9.10 (sin GET previo ni cambios en `invoices/route.ts`), §11.4 y respuesta 4 de §11.5.
    **Barranquilla verificada:** DIVIPOLA del DANE `08001` (departamento Atlántico `08`, municipio capital `001`). Que
    Siigo acepte `{Co, 08, 08001}` **no está observado**: los ejemplos de la doc de Siigo (`11/11001`, `05/05001`)
    coinciden con DIVIPOLA, de ahí la inferencia; la primera emisión a un tercero nuevo lo confirma o lo tumba (9.10).

- [x] **9.3 — DV del NIT (puro)**
  - Modelo: **Opus** — identificación del adquirente en el documento DIAN.
  - Archivos: `src/mappers/nitCheckDigit.ts` (nuevo) + test.
  - Cambio: §11.2-B.
  - Aceptación: vectores conocidos (≥ 10, incl. resto 0 y 1, NIT de persona natural de 10 dígitos); entrada con
    puntos/espacios/guion; DV erróneo → `bad_dv`; 10 dígitos cuyo último = DV de los 9 primeros → `ambiguous`;
    mutaciones (cambiar un peso, invertir el sentido) rompen el test; §1B por escrito; gates.
  - Commit: `feat(customer): NIT check digit computation and validation`
  - Depende de: —.
  - **Hecho (2026-10-07, 3.163 tests):** `src/mappers/nitCheckDigit.ts` (`computeNitCheckDigit`, `parseNitInput`)
    + `nitCheckDigit.test.ts` (30 casos). Sin E/S; aún **no se usa** en ningún sitio (lo cablean 9.4–9.5).
    - **Vectores (14):** DIAN `800197268-4`, Davivienda `860034313-7` y SENA `899999034-1` contrastados con
      documentos públicos (normograma DIAN, SECOP II); Ecopetrol `-1`, Bancolombia `-8`, Éxito `-9`, EPM `-1`,
      `901351524-1` (SECOP II); sintéticos calculados a mano: resto 0 (`860000000-0`), resto 1 (SENA/Ecopetrol/EPM),
      persona natural de 10 dígitos (`1012345678-9`), dos de 13 dígitos (los 13 pesos que admite Siigo) y el mínimo
      de 3. **Confirmado: el DV de `900123456` es 8** (la pista `900123456-1` de mocks/drawer → `bad_dv`; lo rompe 9.5).
    - **Mutaciones:** el test comprueba que el juego de vectores distingue la implementación de 40 mutantes (cada peso
      1–13 ±1, 12 pares de pesos adyacentes intercambiados, lectura de izquierda a derecha, sin la rama resto 0/1). Encontró un
      hueco real (peso 12 +1 sobrevivía: restos 10 y 1 dan el mismo DV 1) → segundo vector de 13 dígitos. Además,
      6 mutaciones aplicadas a mano sobre `nitCheckDigit.ts` (peso 13, peso 3, sentido, sin rama 0/1, umbral de
      ambigüedad, comparación del DV escrito): las 6 rompen el test.
    - **Formato:** se ignoran puntos y espacios (también alrededor del guion); base de 3–13 dígitos (Siigo, id_type 31
      [DOC]); como mucho un guion y DV de un dígito; letras, comas, raya larga, guion sin DV → `format`.
    - **Desvío menor:** la regla «ambiguo» se aplica a **≥ 10** dígitos sin guion, no solo a 10 (`10123456789` =
      cédula de 10 + DV pegado sería un NIT de 11 dígitos equivocado). 9 dígitos nunca es ambiguo (longitud del NIT de
      empresa; marcarlo bloquearía ~1 de cada 11 NIT legítimos). Coste: ~1 de cada 11 NIT de persona de ≥ 10 dígitos
      escritos sin guion pide confirmar con guion.
    - **§1B (por escrito):**
      1. *¿Documentado?* Siigo: `check_digit` 0–9, «se calcula si se omite» **solo** en `POST /v1/customers`
         (`API_SIIGO_REFERENCIA_COMPLETA.md:773` [DOC]); nada para la factura. El algoritmo es el público de la DIAN
         (pesos y mod 11), fijado con NIT reales publicados. Formato 3–13 dígitos: `…REFERENCIA…:1232` [DOC].
      2. *¿Nativo?* No hay endpoint de validación de NIT en Siigo (los catálogos auxiliares dan 404, 9.1). Ni Provet
         ni Siigo exponen el DV para un NIT arbitrario.
      3. *¿Forma posible en la clínica?* Sí: NIT con DV erróneo, sin guion o con el DV pegado son entradas de teclado
         reales (B2), no artefactos del tenant demo. Sin datos medidos de cuántos NIT hay (Provet sandbox: 0 con
         `id_number`/`vat_number`).
      4. *Radio si falla:* hoy ninguno (función pura sin consumidores). Cuando 9.4/9.5 la usen: un falso `bad_dv`
         bloquea la emisión a ese cliente con mensaje (corregible tecleando el DV del RUT); un falso `ambiguous` pide
         escribir el guion. Un falso positivo aceptado emitiría un NIT equivocado: los vectores públicos lo acotan.

- [x] **9.4 — Catálogo único de tipos de identificación + esquemas estricto/tolerante**
  - Modelo: **Opus** — esquema del documento DIAN y lectura del historial (T4).
  - Archivos: `src/mappers/identificationTypes.ts` (nuevo) + test, `src/schemas/provet.ts`,
    `src/mappers/invoiceHistory.ts` (usar el tolerante en `formSnapshot`).
  - Cambio: §11.2-A y C (sin tocar aún `siigo.ts` ni la UI).
  - Aceptación: los 4 tipos viejos mapean igual (13/22/31/41); TI/PEP/PPT/NIT_EXT/DIE con su código y formato
    [DOC]; CC 3–13; **las formas de las 6 filas medidas del historial** y un `formSnapshot` con NIT sin DV siguen
    parseando; un tipo desconocido en el formulario se rechaza; gates.
  - Commit: `feat(customer): single identification-type catalog with strict entry and tolerant stored schemas`
  - Depende de: 9.3.
  - **Hecho (2026-10-07, 3.201 tests):** `src/mappers/identificationTypes.ts` (tabla `{key, siigoCode, label,
    pattern, personTypes}` para CC 13, CE 22, NIT 31, PA 41, TI 12, PEP 47, PPT 48, NIT_EXT 50, DIE 42; formatos
    `…REFERENCIA…:796-812` [DOC]: CC/NIT numérico 3–13, resto alfanumérico 1–20) + `identificationTypes.test.ts`
    (19 casos). `identificationTypes` de `schemas/provet.ts` y `mapIdentificationType` se derivan de la tabla.
    - **Estricto** (`identificationSchema`, `quickEditFormSchema`): formato por tipo; NIT vía `parseNitInput`
      (`bad_dv` / `ambiguous` / `format` con mensaje propio en `identificationNumber`). CC pasa de 6–10 a 3–13 (B6).
    - **Tolerante** (`identificationStoredSchema`, `quickEditFormStoredSchema`): tipo del catálogo + texto 1–30.
      Lo usan `invoiceHistoryEntrySchema.formSnapshot` **y** `historySnapshotSchema` (campo `history` de la
      emisión: es solo visualización, §6.4; con el estricto, un NIT con DV erróneo en el snapshot daría 400 antes del
      claim por un dato que no alimenta nada fiscal). El guard fiscal del servidor es 9.5.
    - **«Las 6 filas medidas»:** el informe solo midió metadatos (6 `Draft`, `cufe = ''`, sandbox), **no** la forma de
      su `form_snapshot`, y no la leí en producción. El test cubre todas las formas que el código anterior podía
      escribir: NIT sin DV (lo que el servidor guarda), `900123456-1` (DV erróneo), `9001234561`, CC/CE/PA viejos, fila
      sin `formSnapshot`, snapshot sin `netConfirmed`.
    - **Mutaciones:** volver al esquema estricto en `formSnapshot` o en `quickEditFormStoredSchema` rompe el test.
    - **Desvíos menores:** (1) toca `consultationQueue.ts` (el esquema tolerante del formulario vive junto al
      estricto; +13 líneas en un archivo que ya excedía 150) y `customerNormalizer.ts` (`IDENTIFICATION_TYPE_MAP`
      era `Record<tipo, …>` y no compila con 9 tipos; ahora lee el catálogo); `check_digit` sigue igual hasta 9.5.
      (2) El DV erróneo del mock (`src/mocks/provet.ts`, `900123456-1`) se corrige a `-8` aquí y no en 9.5: el
      formulario estricto ya lo rechaza; 4 tests ajustados al dato (no a la regla). (3) La pista del drawer
      (`QuickEditDrawer.tsx:137`) solo cambia texto (CC 3–13, ejemplo `900123456-8`); el select sigue con 4 tipos
      hasta 9.7.

- [x] **9.5 — Guard de servidor en `siigoCustomerSchema`**
  - Modelo: **Opus** — validación no evadible del documento DIAN. Salvaguarda: `/code-review high`.
  - Archivos: `src/schemas/siigo.ts` + test, `src/mappers/customerNormalizer.ts` (enviar siempre `check_digit`
    calculado para 31; tipo desde el catálogo).
  - Cambio: §11.2-C; cierra B2 y B8 en el servidor (y lo que deja abierto el hallazgo D).
  - Aceptación: `POST /api/invoices` con `id_type` fuera del catálogo / NIT con DV erróneo / NIT sin `check_digit` /
    CC con letras → 400 **antes del claim**; payload correcto pasa igual que hoy; la NC (que copia el cliente de
    Siigo) no se ve afectada (test); §1B por escrito (¿puede un NIT legítimo fallar el DV? no: el DV es función del
    número); gates.
  - Commit: `fix(customer): validate id type, format and NIT check digit on the server`
  - Depende de: 9.4.
  - **Hecho (2026-10-07, 3.236 tests):** `siigoCustomerSchema` (`src/schemas/siigo.ts`) valida con el catálogo de
    9.4: `id_type ∈ SIIGO_ID_TYPE_CODES`; `identification` con el `pattern` del tipo (CC/NIT 3–13 dígitos, resto
    alfanumérico 1–20); NIT ⇒ `check_digit` **obligatorio** e igual a `computeNitCheckDigit`; `check_digit` en un tipo
    ≠ NIT ⇒ rechazado; `name` = 1 ⇔ `Company` (Person exige 2). Corre dentro de `invoiceRequestSchema.parse`, la
    primera línea de la ruta ⇒ 400 `invalid_payload` **antes** de Provet, de la auth de Siigo y del claim (test de
    ruta: 4 casos de la aceptación + NIT correcto emite igual que antes). `src/schemas/siigoCustomer.test.ts` (nuevo).
    - **Normalizador:** `splitNitCheckDigit` usa `parseNitInput`: NIT válido ⇒ base + DV **calculado** (también sin
      guion); NIT rechazado ⇒ nunca se «arregla»: con guion conserva el DV tecleado (el guard dice «no coincide»), sin
      guion va sin DV (el guard dice «obligatorio»). Mock `src/mocks/siigo.ts` `900123456-1` → `-8` (dato, no regla).
    - **NC:** `siigoCreditNoteSchema` **no lleva `customer`** (`creditNote.ts`: el vínculo es `invoice` por GUID) y
      `creditNoteFromSiigoInvoice` no lee el cliente de la factura. §11.2-H («la NC copia el `customer`») es inexacto
      en eso. Test: una factura cuyo cliente el guard rechazaría (tipo `99`, DV erróneo) sigue generando su NC válida.
    - **Mutaciones (a mano, 5):** sin lista blanca (7 tests rompen), sin formato (6), sin comparar DV (3), sin
      exigir DV (1, tras fijar el mensaje en el test), sin regla de nombre de Person (1).
    - **`/code-review high`:** 8 hallazgos. Aplicados: DV tecleado erróneo se reenvía en vez de pegarse al número
      (mensaje engañoso), `check_digit` en tipo ≠ NIT, issue duplicado (regex base + formato del tipo / DV de 2
      dígitos), `"31"` hardcodeado → `type.key === "NIT"`. **No aplicados:** (a) `Company` + tipo solo de persona (CC,
      CE…) — rechazarlo cambiaría payloads que hoy pasan (cliente Provet `juridical` con CC); queda para **9.6**, que
      decide Persona/Empresa; (b) códigos de error por motivo (`bad_dv`, `unsupported_id_type`) en vez de
      `invalid_payload` — es **9.11**; (c) doble búsqueda del código y tests dentro de `describe.each` — coste nulo /
      patrón del archivo.
    - **§1B (por escrito):**
      1. *¿Documentado?* Códigos y formatos: `API_SIIGO_REFERENCIA_COMPLETA.md:796-812` [DOC]; `check_digit` 0–9 y
         «se calcula si se omite» solo en `POST /v1/customers` (`:773` [DOC]), nada para la factura ⇒ se envía
         siempre. Algoritmo DV: DIAN, vectores públicos (9.3).
      2. *¿Nativo?* Siigo no valida el DV de forma documentada en `POST /v1/invoices` ni expone un endpoint de
         validación (9.1: catálogos 404). El guard es propio.
      3. *¿Puede un NIT legítimo fallar?* No por el DV: es función del número. Sí por formato si un NIT real tuviera
         < 3 o > 13 dígitos de base (fuera de lo que admite Siigo [DOC]). Un tipo legítimo fuera del catálogo (RC, NUIP…)
         sí se bloquea: es la decisión de 9.4 (solo los 9 tipos), ampliable en la tabla.
      4. *Radio si falla:* un falso rechazo = 400 antes del claim (nada enviado, nada bloqueado; se corrige y se
         reintenta). Un falso aceptado = el mismo riesgo de antes de 9.5. Clientes en caché del navegador con el
         payload viejo: el builder viejo solo enviaba DV con guion ⇒ un NIT sin guion da 400 hasta recargar.
    - **Abierto:** el guard no detecta un NIT con el DV pegado cuyo número completo tenga DV coherente
      (`9001234568` + `8` pasa: el servidor no puede distinguirlo; lo cubre `ambiguous` en el cliente, 9.3/9.4).

- [x] **9.6 — Persona/Empresa y nombres desde Provet**
  - Modelo: **Opus** — nombre y tipo de persona del adquirente.
  - Archivos: `src/mappers/provetToQueue.ts`, `src/mappers/consultationQueue.ts`, `src/mappers/customerNormalizer.ts`
    (+ tests).
  - Cambio: §11.2-D; quitar `client_type: "natural"` fijo del `syntheticClient`; la fila de cola lleva
    nombre/apellidos/razón social/`customer_type`/calle/ciudad separados; `inferIdentification` deja de ser la única
    fuente del tipo (la sugiere; la decide el formulario).
  - Aceptación: empresa con razón social de 4 palabras → `Company` + 1 elemento; «María José» / «Pérez Gómez» →
    `["María José", "Pérez Gómez"]`; nombre de una palabra sin apellido → bloquea con mensaje (no duplica); filas de
    cola en caché del navegador sin los campos nuevos siguen funcionando (opcionales); gates.
  - Commit: `fix(customer): person type and names from Provet's own fields`
  - Depende de: 9.4.
  - **Hecho (2026-10-07, 3.255 tests):** la fila de cola lleva `customer?: QueueCustomer` (`firstName`, `lastName`,
    `organizationName`, `customerType` crudo, `street`, `city`; calle/ciudad sin consumidor hasta 9.10) y
    `QuickEditDetail` la arrastra (`page.tsx`, 1 línea). `isQueueCustomerCompany`: `customer_type ∈ {1,2,3,4}` **o**
    `organization_name` no vacío (respuesta 5 de §11.5). El `syntheticClient` deja el `client_type: "natural"` fijo:
    `customerIdentity` da `juridical` a una empresa (razón social en 1 elemento) y, a una persona, `person_names =
    [firstname, lastname]` de Provet **tal cual** mientras el nombre del drawer sea el que dio Provet (espacios aparte).
    `buildCustomerName(fullName, personType, personNames?)`: con las mitades de Provet no hay `splitName`; sin ellas
    (texto escrito por la recepcionista) se parte como antes; persona sin nombre o sin apellido ⇒
    `IncompleteCustomerNameError` (mensaje en español), nunca `[x, x]` ni «Cliente sin nombre». El contacto de una
    persona lleva los mismos nombres. `inferIdentification` usa la misma regla de empresa y solo **sugiere** el tipo.
    - **Aceptación:** «Veterinaria Los Andes SAS» (`customer_type 1`) → `Company` + `["Veterinaria Los Andes SAS"]` y
      pasa `siigoInvoicePayloadSchema`; «María José»/«Pérez Gómez» → `["María José", "Pérez Gómez"]`; «Juan» sin
      apellido → bloquea con mensaje (escribir «Juan Pérez» en el drawer desbloquea); fila sin `customer` (caché de
      sesión previa a 9.6) → emite como antes (`Person`, nombre partido del texto); test de punta a punta desde
      `provetClientRawSchema` (`customer_type: 0` numérico → `"0"`).
    - **Mutaciones (a mano, 6):** `natural` fijo (3 tests rompen), regla de empresa sin `customer_type` (2), sin
      `person_names` (3), duplicar la palabra única (1), ignorar si el nombre se editó (2), `inferIdentification` vieja (1).
    - **Desvíos menores:** (1) toca `src/schemas/provet.ts` (`Client.person_names` opcional: el `Client` es el único
      canal hasta `buildSiigoCustomer` sin tocar `provetToSiigo.ts`) y `src/app/page.tsx` (`customer: row.customer` en
      el detalle de respaldo); 5 archivos de código en vez de 3. (2) Fixtures con nombre de una palabra («Cliente»,
      «O’Connor») cambiados al dato, no a la regla: ahora bloquean, que es la aceptación. (3) Si Provet guarda el nombre
      completo en `firstname` con `lastname` vacío, se parte el nombre mostrado como texto escrito (comportamiento previo)
      en vez de bloquear: bloquear dejaba el drawer sin salida (reescribir el mismo nombre no lo cambiaba).
    - **`/code-review high`:** 9 hallazgos. Aplicados: #2 callejón sin salida con `lastname` vacío (desvío 3), #6
      `Person` con nombre vacío → «Cliente sin nombre» inventado (ahora bloquea), #8 comentario «C-11 escape hatch»
      desplazado por el código nuevo. **No aplicados** (→ §H): #1 clave de caché `v3` sin subir, #3 una edición del
      nombre pierde la partición de Provet, #4 sin rama en `errorTranslator`, #5 Persona/Empresa sin control en el
      drawer ni cruce con el tipo, #7 `customer_type` 1–4 sugiere NIT con `id_number`; #9 (normalización de espacios
      repetida en 3 sitios) coste nulo.
    - **§1B (por escrito)** — el único guard nuevo es el bloqueo de nombre incompleto:
      1. *¿Documentado?* Siigo: `name` de Person = **2** elementos (`API_SIIGO_REFERENCIA_COMPLETA.md:774` [DOC]);
         Provet: `customer_type` 0 persona, 1 empresa, 2 empresa UE, 3/4 beneficencia (`API_PROVET_CLOUD_GUIAS.md` §4
         [DOC]). Ninguno dice qué hacer con una persona sin apellido: duplicar el nombre era invención propia.
      2. *¿Nativo?* Provet separa `firstname`/`lastname`: se usan en vez de reconstruirlos con `splitName`.
      3. *¿Forma posible en la clínica?* Sí: un cliente de una sola palabra o con el nombre entero en un campo es una
         entrada de teclado real, no un artefacto del tenant demo. **Sin medir** en producción: el sandbox (11 clientes)
         tiene `customer_type 0` y 0 con `organization_name` (9.2); ni una empresa medida.
      4. *Radio si falla:* un falso bloqueo = mensaje en el drawer antes de cualquier petición (nada enviado ni
         bloqueado; se corrige escribiendo nombre y apellido). Un `customer_type` mal leído (texto ≠ dígito) cae en
         `Person` = el comportamiento anterior a 9.6.
    - **Rama X (9.2):** para un tercero que **ya existe** en Siigo, el nombre y `person_type` enviados se ignoran;
      9.6 solo corrige terceros nuevos (§11.4).

- [x] **9.7 — Formulario: tipos nuevos, DV visible, Persona/Empresa**
  - Modelo: **Sonnet** — UI con la lógica ya probada en 9.3–9.6.
  - Archivos: `src/components/QuickEditDrawer.tsx` (+ test de componente), `src/mappers/consultationQueue.ts`
    (`quickEditFormSchema` con los campos nuevos).
  - Cambio: select con etiquetas del catálogo; NIT muestra «900123456-**1**» calculado en vivo; aviso de NIT ambiguo;
    toggle Persona/Empresa con nombre+apellidos o razón social; pistas de formato por tipo.
  - Aceptación: test de componente por tipo; `formSnapshot` nuevo parsea con el esquema tolerante; gates.
  - Commit: `feat(quick-edit): new id types, live NIT check digit and person/company fields`
  - Depende de: 9.6.
  - **Hecho (2026-10-07, 3.274 tests):** `QuickEditDrawer.tsx`: select con las 9 etiquetas del catálogo; pista por tipo
    (`identificationHint`, derivada del patrón); NIT muestra «900123456-**8**» en vivo (`parseNitInput`) o el aviso de
    NIT ambiguo; radio Persona/Empresa con Nombres + Apellidos o Razón social, inicializado desde `customer` (9.6) o,
    sin él, partiendo el nombre mostrado. `quickEditFormObject` gana `personType`/`firstName`/`lastName` **opcionales**
    (un `formSnapshot` previo a 9.7 sigue parseando con el esquema tolerante); el estricto exige ambos nombres a una
    Persona. `customerIdentity`/`overriddenClient` toman la elección del formulario antes que la lectura de Provet:
    cierra §H «edición del nombre pierde la partición» y «Persona/Empresa sin control» (9.6 #3 y #5).
    - **Sin bloquear** `Company` + CC/CE/TI…: la doc de Siigo no liga `person_type` con `id_type` (§1B, pregunta 1).
    - **Tests:** `QuickEditDrawer.test.ts` (render estático por tipo, DV, ambiguo, persona/empresa/sin `customer`;
      esquema; payload con mitades tipeadas y toggle que sobrescribe a Provet). Sin pruebas de interacción (el repo no
      tiene jsdom/testing-library).

- [x] **9.8 — Consumidor final (condicional a la respuesta 1 de §11.5)**
  - Modelo: **Opus** — excepción de formato en el guard del servidor.
  - Archivos: `src/mappers/identificationTypes.ts` (preset), `src/schemas/siigo.ts`, `QuickEditDrawer.tsx`.
  - Cambio: §11.2-E. Si la respuesta es «no», la microtarea se cierra sin código y se registra.
  - Aceptación: el preset exacto pasa el servidor; `222222222222` con otro nombre/tipo no; emitir sin correo solo con
    el preset; test de que no reabre la CC laxa; gates.
  - Commit: `feat(customer): final-consumer preset`
  - Depende de: 9.5, 9.7, respuesta de Jean (y de 9.2 si el tercero `222222222222` no existe en Siigo).
  - **Cerrada sin código (2026-10-07):** respuesta 1 de §11.5 = **no** se factura a consumidor final por ahora. Sin
    preset, sin excepción en el servidor, sin emitir sin correo (§11.2-E queda como diseño en espera; reabrirla es una
    tarea nueva con los valores exactos de la contadora).
    - **Origen del «no»:** Jean respondió «por defecto en todas» y el defecto de la pregunta 1 era «no se implementa
      hasta tener respuesta»; no fue un «no» explícito. Revisado con Jean el mismo día: **se deja cerrada** porque la
      clínica pide siempre los datos del cliente y la factura se le envía por correo.
    - **Norma (Res. DIAN 000165 de 2023 y doctrina, búsqueda 2026-10-07):** para facturar a nombre del adquirente solo
      se pueden pedir **nombre, identificación y correo** (pedir dirección u otros datos personales está prohibido; el
      teléfono no es dato mínimo). El adquirente **no está obligado** a darlos: si no pide la factura a su nombre o no
      se identifica, la factura se emite igual a «consumidor final» `222222222222`, sin obligación de pedirle datos.
      Fuentes: [Res. 0165/2023](https://normograma.mintic.gov.co/docs/pdf/resolucion_dian_0165_2023.pdf),
      [Gerencie](https://www.gerencie.com/facturacion-electronica-cuando-el-cliente-no-se-identifica.html),
      [El Tiempo](https://www.eltiempo.com/economia/finanzas-personales/resolucion-de-la-dian-introduce-cambios-en-la-factura-electronica-hay-datos-que-no-se-deben-pedir-evite-sanciones-3456589).
    - **Encaje con la app:** el formulario exige identificación, nombre y correo = los datos mínimos; no pide
      dirección. **Pero exige teléfono** (`quickEditFormSchema`, `consultationQueue.ts:296`: `min(7)`), que la norma
      no incluye entre los datos que se pueden pedir: si un cliente no lo da, la app no emite. Viene prellenado de
      Provet; **no se cambia en 9.8** (abierto para 9.12: volverlo opcional). **Hueco:** un cliente que **se niega** a dar datos debe facturarse igual y la
      app no emite sin correo. Hoy se resuelve a mano: CC `222222222222` + el correo de la clínica.
    - **Cuándo reabrir:** si en la clínica hay clientes que se niegan a identificarse. Antes, confirmar con la contadora
      cómo está creado el consumidor final en Siigo Nube (tipo, nombre, correo) y aplicar §11.2-E.
    - **Medido en el código tras 9.4 (no lo cubría B4):** `222222222222` ya **pasa** como CC (`NUMERIC_3_13`,
      `identificationTypes.ts:23,36`: 12 dígitos ⊂ 3–13) con cualquier nombre y con correo obligatorio. La mitad
      «regex rechaza» de B4 ya no es cierta; la de «correo obligatorio» sigue. No se bloquea: no hay requisito que lo
      pida y bloquearlo sería un guard nuevo sin §1B.
    - **Radio:** el tercero `222222222222` **existe** en Siigo (9.1) y, por la rama X (9.2), el nombre/tipo enviados se
      ignoran ⇒ la factura sale a ese tercero existente; el correo tecleado va en `contacts` (no medido qué hace Siigo
      con él en un tercero existente). Abierto para 9.12.

- [x] **9.9 — Catálogos de ciudades y responsabilidades fiscales + valores por defecto en Ajustes**
  - Modelo: **Sonnet** — E/S de catálogo y configuración.
  - Archivos: `src/mappers/customerFiscalCatalog.ts` (nuevo, puro, + test), `src/mappers/catalogMapping.ts`,
    `src/app/api/catalog-mapping/route.ts`. **No** se toca `src/services/siigoCatalogs.ts` (sin E/S nueva).
  - Cambio (**replanteada en 9.2**: `/v1/cities`, `/v1/fiscal-responsibilities` y `/v1/id-types` → 404 en producción):
    listas **propias y cerradas**. Ciudades: `{ key, label, countryCode: "Co", stateCode, cityCode }` con
    Barranquilla `08/08001` (DIVIPOLA verificada en 9.2) y las dos documentadas por Siigo, Bogotá `11/11001` y Medellín
    `05/05001`; ampliar la lista es un cambio de código con su fuente DIVIPOLA, nunca texto libre. Responsabilidades:
    las 5 de `API_SIIGO_REFERENCIA_COMPLETA.md` §5.1 (`R-99-PN`, `O-13`, `O-15`, `O-23`, `O-47`). `catalog_mapping`
    gana `defaultCity` (una `key` de la lista) y `defaultFiscalResponsibility` (por defecto `R-99-PN`), elegidos por
    admin en Ajustes (select, no texto); verificar primero cómo se persiste `catalog_mapping` (si exige DDL, se para y
    se planifica un SQL aparte, Opus). `country_code` = `"Co"`: es lo que aceptó el sandbox en 9.2 (la doc escribe
    `"CO"`; no se probó cuál rechaza).
  - Aceptación: códigos de la lista con formato `^\d{2}$`/`^\d{5}$` y `cityCode` empieza por `stateCode` (test);
    `defaultCity` fuera de la lista → rechazado por el esquema (400 en la ruta); mapeos viejos sin los campos siguen
    cargando (`.default(null)`); búsqueda de la ciudad de Provet exacta normalizada (sin tildes, minúsculas) sobre la
    lista; gates.
  - Commit: `feat(catalogs): closed city and fiscal responsibility lists with admin defaults`
  - **Hecho (2026-10-07):** `customerFiscalCatalog.ts` (+ test), `defaultCity`/`defaultFiscalResponsibility` en el esquema
    (`.nullable().optional()` en vez de `.default(null)`: los literales de ~40 tests y los mapeos viejos siguen
    válidos; la ruta guarda `NULL`), ruta con 2 columnas nuevas y tests. SQL aplicado por Jean (verificado: ambas
    columnas `text`, `YES` nulable). **Abierto:** no hay select en Ajustes (`settings/mapping/page.tsx` no estaba en los
    archivos de 9.9); sin él nadie fija los defaults → **entra en 9.10** (decidido por Jean). Gates: tsc y 3297 tests verdes.
  - Depende de: 9.2.

- [x] **9.10 — `address.city` y `fiscal_responsibilities` en el bloque `customer` (rama de 9.2)**
  - Modelo: **Opus** — datos fiscales del adquirente. Salvaguarda: `/code-review high`.
  - Archivos: `src/mappers/customerNormalizer.ts`, `src/schemas/siigo.ts`, `QuickEditDrawer.tsx` (ciudad visible),
    `src/app/settings/mapping/page.tsx` (selects de `defaultCity` y `defaultFiscalResponsibility`, solo admin; movido desde 9.9). **Rama
    X (9.2):** sin `GET` de tercero y sin cambios en `src/app/api/invoices/route.ts`.
  - Cambio: §11.2-F rama X: `address` (calle de Provet o la escrita), `address.city` y `fiscal_responsibilities`
    siempre en el bloque `customer`; ciudad de Provet por coincidencia exacta en la lista de 9.9 o la por defecto,
    siempre visible. El drawer dice que ciudad y responsabilidad **solo se usan si el cliente aún no existe en
    Siigo** (rama X: un tercero existente ignora el cuerpo).
  - Aceptación: sin `defaultCity` configurada y sin coincidencia → bloqueo con mensaje (nunca ciudad inventada);
    `siigoCustomerSchema` acepta solo `city`/`fiscal_responsibilities` de las listas de 9.9 (el servidor no confía
    en el navegador, hallazgo D); calle vacía → bloqueo con mensaje; gates. **Primera emisión real a un tercero
    nuevo:** confirmar que Siigo acepta `{Co, 08, 08001}` (no observado en 9.2) y anotarlo en `EVIDENCIA_APIS.md` §1.14.
  - Commit: `feat(customer): send address city and fiscal responsibilities to Siigo`
  - Depende de: 9.2, 9.7, 9.9.
  - **Código presente sin registrar (detectado en 9.12, 2026-10-07):** entró en `cd08596` con mensaje de otro commit
    («docs: record Provet support's answer…»). Verificado en 9.12: `customerAddress.ts` (+ test, 12 casos), `siigo.ts`
    (address/city/responsabilidades de las listas, obligatorios), `refineCustomerAddress` en el formulario, ciudad y
    responsabilidad visibles con aviso de rama X en el drawer, selects de defaults en Ajustes. Aceptación cubierta
    por tests (sin ciudad → bloqueo; calle vacía → bloqueo; ciudad fuera de lista → 400).
  - **`/code-review high` (2026-10-07, tras 9.12; commit `fix(customer): address review fixes for task 9.10`):** 10
    hallazgos. **Aplicados (7):** #1 el efecto que recargaba los defaults reiniciaba **todo** el formulario (nombre,
    identificación, pago, monto) al llegar el mapeo del servidor o un evento `storage`: ahora solo rellena una ciudad
    vacía y una responsabilidad que siga en el default anterior; #2 `MissingCustomerAddressError` sin rama en
    `errorTranslator` (salía el genérico) → `missing_city`/`missing_address` con su mensaje; #5 fallback muerto en
    `formAddress` eliminado; #6 `EVIDENCIA_APIS.md` con la respuesta de Provet duplicada y una viñeta que la
    contradecía; #7 el formulario aceptaba la calle `—` que el mapper rechaza (regla única `isMissingStreet`); #8
    R-99-PN dos veces en el select de Ajustes; #9 `.max()` redundante. **No aplicados:** #3 la dirección y la ciudad
    se exigen también a terceros que ya existen en Siigo (que las ignoran): es la aceptación de 9.10; distinguirlos
    costaría un `GET /v1/customers` por emisión (rama Y, descartada en 9.2). Un cliente de una ciudad fuera de la lista
    sale con la ciudad por defecto visible, configurada por un admin; #4 una pestaña con el bundle anterior a 9.10
    recibe 400 `invalid_payload` hasta recargar (mismo precedente que 9.5); #10 el commit `cd08596` mal etiquetado: no
    se reescribe historia publicada, queda documentado aquí. **Sin test de interacción** para #1 (el repo no tiene
    jsdom/testing-library); +1 test (traducción por campo) y un caso nuevo (calle `—`).
  - **Sigue abierto (👤 Jean):** primera emisión real a un tercero nuevo para confirmar `{Co, 08, 08001}` en
    `EVIDENCIA_APIS.md` §1.14. Ver §11.6.

- [x] **9.11 — Traducción de errores del cliente**
  - Modelo: **Sonnet** — textos.
  - Archivos: `src/services/errorTranslator.ts` + test.
  - Cambio: §11.2-G.
  - Aceptación: cada código nuevo con mensaje y acción; `invalid_identification` ya no dice «cédula o NIT» si el
    tipo es otro; gates.
  - Commit: `feat(errors): customer identification messages`
  - **Hecho (2026-10-07):** `errorTranslator.ts`: `invalid_identification` sin «cédula o NIT» (habla de tipo y número);
    entradas `bad_dv`, `ambiguous_nit`, `unsupported_id_type` (acción `edit_identification`) y `missing_city` (sin
    acción, apunta a Ajustes); rama para `IncompleteCustomerNameError` (`incomplete_customer_name`, conserva su mensaje,
    `edit_identification`); `customer_settings` ya existía. **Abierto:** ningún código emite aún `bad_dv`/`ambiguous_nit`/
    `unsupported_id_type`/`missing_city` (la ruta sigue devolviendo `invalid_payload` por Zod, y `missing_city` lo
    emitirá 9.10); las entradas quedan listas, el cableado de la ruta no estaba en los archivos de 9.11.
  - Depende de: 9.5.

- [x] **9.12 — Cierre de T9**
  - Modelo: **Opus** — comprobar contra el código, no contra este informe.
  - Archivos: este informe (§11.6), `PROJECT_STATE.md` (`### Resolved`).
  - Aceptación: tabla objetivo de §2 + B1–B8 con evidencia por línea; abiertos explícitos (hallazgo D, medición).
  - Commit: `docs: close task 9 (complete DIAN customer)`
  - Depende de: todas.
  - **Hecho (2026-10-07, 3.332 tests):** §11.6. **T9 cerrada con excepciones:** 9.10 con código pero sin
    `/code-review high` ni registro (entró en `cd08596`); `{Co, 08, 08001}` sin observar en Siigo; códigos de error de
    9.11 sin emisor; teléfono obligatorio; hallazgo D.

Reparto: **Opus 8** (9.2, 9.3, 9.4, 9.5, 9.6, 9.8, 9.10, 9.12), **Sonnet 4** (9.1, 9.7, 9.9, 9.11),
Haiku 0.

### 11.4 Riesgos y abiertos

- **Comportamiento de Siigo con un tercero inexistente: medido a medias (9.2).** Con `address` + `city` +
  responsabilidad crea el tercero (B); un tercero existente ignora el cuerpo (C) ⇒ rama X. **Sin reportar:** qué pasa
  **sin** dirección (A). Hoy (antes de 9.10) la app no envía dirección, así que cada factura a un cliente nuevo puede
  estar fallando o creando un tercero incompleto hasta que 9.10 esté desplegada.
- **Rama X: los datos del adquirente los decide Siigo, no el drawer.** Un tercero existente con nombre, tipo o
  ciudad equivocados sale así en la factura DIAN aunque la recepcionista lo corrija en la app. Mitigación: aviso en
  el drawer (9.10); la corrección es manual en Siigo Nube. Actualizar el tercero (`PUT /v1/customers`) queda fuera de T9.
- **`/v1/cities` y `/v1/fiscal-responsibilities` → 404 en producción (9.1):** 9.9 usa listas propias cerradas.
  Riesgo: una ciudad fuera de la lista cae en la por defecto (visible, la recepcionista la ve); `{Co, 08, 08001}`
  sin observar en Siigo hasta la primera emisión a un tercero nuevo.
- **DV calculado vs. dato de Provet:** si Provet guarda el NIT con el DV pegado sin guion, la regla «ambiguo ⇒
  confirmar» añade un paso a la recepcionista. Preferible a emitir un NIT equivocado.
- **Responsabilidades fiscales de empresas** (O-13, O-15…): `R-99-PN` por defecto puede ser falso para un gran
  contribuyente. Si el tercero ya existe en Siigo con sus responsabilidades, la rama X/Y decide si se pisan. No se
  infiere nada desde Provet (no tiene el dato).
- **Hallazgo D (servidor confía en el `customer` del navegador):** mitigado por el guard de 9.5, no resuelto. → §H.
- **Tamaño de archivo:** `consultationQueue.ts` (434 líneas) y `invoices/route.ts` (678) ya superan 150; las piezas
  nuevas van en módulos propios (`nitCheckDigit.ts`, `identificationTypes.ts`).
- **Mocks y fixtures con DV falso:** `src/mocks/provet.ts:19` y la pista del drawer usan `900123456-1`; el DV de
  `900123456` por módulo 11 es **8** (cálculo a mano en esta planificación; 9.3 lo fija en test). 9.5 rompe esos
  tests: se corrige el dato de prueba, no la regla.

### 11.5 Preguntas para Jean

1. **¿Se factura a «consumidor final»?** Si sí: ¿con qué identificación, tipo y nombre exactos (lo que use la
   contadora en Siigo Nube), y existe ya ese tercero en Siigo? **No lo sé y la búsqueda no lo aclara**; por defecto
   **no** se implementa hasta tener la respuesta (9.8 condicional).
2. **¿Qué tipos de documento ve la clínica en la práctica?** Por defecto: CC, NIT, CE, PA, TI, PEP, PPT, NIT
   extranjero y documento extranjero.
3. **NIT escrito sin guion = número base sin DV**, y el DV lo calcula la app (10 dígitos ambiguos ⇒ pedir guion).
   **Por defecto: sí.**
4. **Ciudad por defecto** (la de la clínica) y **responsabilidad fiscal por defecto `R-99-PN`**, configurables por
   admin. **Por defecto: sí**; ¿cuál es la ciudad?
5. **Empresa = `customer_type` 1–4 de Provet o razón social no vacía.** **Por defecto: sí.**
6. **¿Autoriza una prueba en sandbox** (`POST /v1/invoices` con `stamp.send: false`) con un tercero inexistente para
   ver qué hace Siigo? **Por defecto: no** (solo lectura; si 9.1 no basta, se queda en rama Z).
7. **¿Ejecuta `scripts/medir-t9.ts` con credenciales de producción** cuando exista (9.1)? Sin eso, 9.9–9.10 no
   avanzan.
8. **Correo opcional:** ¿se puede emitir sin correo del cliente (hoy es obligatorio en el formulario)? **Por
   defecto: solo** con el preset de consumidor final; el resto sigue exigiéndolo (T10 decide `mail.send`).

**Respuestas de Jean (2026-10-07): por defecto en todas, y la ciudad es Barranquilla.**
1. **No** se factura a consumidor final por ahora: la 9.8 se cierra sin código (ver 9.8).
2. Tipos: CC, NIT, CE, PA, TI, PEP, PPT, NIT extranjero y documento extranjero.
3. NIT sin guion = número base; la app calcula el DV (10 dígitos ambiguos ⇒ pedir guion).
4. **Ciudad por defecto: Barranquilla** (Atlántico); responsabilidad fiscal por defecto `R-99-PN`; ambas configurables
   por admin. ~~El código DANE de la ciudad se toma de `GET /v1/cities` en 9.9~~ (**corregido en 9.2:** el endpoint da
   404; se usa DIVIPOLA `08001`, departamento `08`, verificado contra el DANE, en la lista cerrada de 9.9).
5. Empresa = `customer_type` 1–4 de Provet o razón social no vacía.
6. **Sin** prueba en sandbox: solo lectura.
7. Jean corre `scripts/medir-t9.ts` con credenciales de producción cuando exista (como la medición de T12).
8. Correo obligatorio salvo con el preset de consumidor final (que hoy no existe).

### 11.6 Cierre de T9 (2026-10-07, tras 9.11)

Comprobado contra el código (no contra este informe), HEAD `582bfbe`. `tsc` 0, **3.332 tests (128 archivos)**,
`next build` exit 0.

**⚠️ Hallazgo del cierre — 9.10 sin registrar** (resuelto el mismo día: `/code-review high` hecha y 7 de 10
hallazgos aplicados, ver 9.10). El código de 9.10 **está** en la rama, pero entró dentro del commit
`cd08596` con mensaje equivocado («docs: record Provet support's answer…», 19 archivos, +377 líneas:
`customerAddress.ts` + test, `siigo.ts`, `consultationQueue.ts`, `QuickEditDrawer.tsx`, `settings/mapping/page.tsx`,
`page.tsx`, `schemas/provet.ts`, mocks). No hubo commit `feat(customer): send address city…`, ni fila en §R, ni
`/code-review high` (salvaguarda de 9.10). 9.12 verificó su aceptación contra el código y los tests (tabla B7); la
revisión y la emisión real siguen pendientes (abajo).

**Objetivo de §2** (tipos PPT/PEP/TI/NIT extranjero; consumidor final; DV calculado y validado; `address.city` +
`fiscal_responsibilities`; dos apellidos; §1B por guard):

| Pieza | Estado | Dónde está en el código |
|---|---|---|
| Catálogo único de 9 tipos (CC 13, CE 22, NIT 31, PA 41, TI 12, PEP 47, PPT 48, NIT_EXT 50, DIE 42) | ✅ | `src/mappers/identificationTypes.ts:36-44`; select del drawer y `IDENTIFICATION_TYPE_MAP` derivados (9.4, 9.7) |
| DV del NIT calculado (mód. 11) y validado; `ambiguous` para ≥ 10 dígitos sin guion | ✅ | `src/mappers/nitCheckDigit.ts:28,51`; vista en vivo `QuickEditDrawer.tsx:81,197` (9.3, 9.7) |
| Guard de servidor: lista blanca de `id_type`, formato por tipo, `check_digit` obligatorio = DV calculado | ✅ | `src/schemas/siigo.ts:124-127,182-203`, dentro de `invoiceRequestSchema` ⇒ 400 antes del claim (9.5) |
| Esquema estricto (formulario/emisión) vs. tolerante (historial) | ✅ | `quickEditFormSchema` / `quickEditFormStoredSchema` (`consultationQueue.ts`), `invoiceHistory.ts` (9.4) |
| Persona/Empresa desde Provet + control en el drawer | ✅ | `isQueueCustomerCompany` (`consultationQueue.ts:72`), `customerIdentity`/`formIdentity` (`:439,456`); `siigo.ts:168-180` (9.6, 9.7) |
| Nombres con dos apellidos sin `splitName` | ✅ | `buildCustomerName` (`customerNormalizer.ts:105`) con `person_names` de Provet o del drawer (9.6, 9.7) |
| `address.city` + `fiscal_responsibilities` | ✅ con desvío | Listas **propias cerradas** (`customerFiscalCatalog.ts`), no `GET /v1/cities`/`/v1/fiscal-responsibilities` (404 en producción, 9.1); `customerAddress.ts:24-35`; `siigo.ts:151-165` (9.9, 9.10) |
| Defaults de ciudad/responsabilidad por admin | ✅ | `settings/mapping/page.tsx` (selects), columnas de `docs/SQL_T9_ciudad_responsabilidad.sql` aplicadas (9.9, 9.10) |
| Consumidor final | ❌ por decisión | Respuesta 1 de §11.5 = no (9.8). `222222222222` pasa como CC con correo |
| Mensajes de error por código | ⚠️ parcial | Entradas en `errorTranslator.ts` (9.11); **ningún código las emite** (ver abiertos) |
| §1B por guard | ✅ | Escrito en 9.3, 9.5, 9.6; 9.7 lo cita para no bloquear `Company` + CC |

**B1–B8 (§11.1-B) contra el código:**

| # | Estado | Evidencia |
|---|---|---|
| B1 Empresa emitida como persona | ✅ cerrado | `client_type: "natural"` fijo eliminado: `consultationQueue.ts:439-461`; `Company` ⇔ 1 elemento en el servidor `siigo.ts:168-173`. Test «Veterinaria Los Andes SAS» → `Company` (9.6) |
| B2 DV nunca calculado ni validado | ✅ cerrado | `splitNitCheckDigit` (`customerNormalizer.ts:71`) envía el DV calculado; `siigo.ts:200-203` rechaza DV ausente o erróneo. **Residual:** NIT con DV pegado cuyo número completo sea coherente (`9001234568`) solo lo frena `ambiguous` en el navegador |
| B3 Faltan tipos | ✅ cerrado | `identificationTypes.ts:36-44` (los 9 de la respuesta 2). RC/NUIP/otros: fuera, ampliable en la tabla |
| B4 Sin consumidor final | ⚪ no se implementa | 9.8 cerrada sin código. Mitad «regex rechaza» ya falsa (CC 3–13); «correo obligatorio» sigue (`consultationQueue.ts:296`) |
| B5 Dos apellidos mal partidos | ✅ cerrado | `[firstname, lastname]` de Provet o campos Nombres/Apellidos del drawer; persona sin apellido ⇒ `IncompleteCustomerNameError` |
| B6 Regex más estricta que Siigo | ✅ cerrado | `NUMERIC_3_13` (`identificationTypes.ts:23`) para CC y NIT |
| B7 Sin `address.city`/`fiscal_responsibilities` | ✅ en código, ⚠️ sin observar en Siigo | Siempre en el bloque (rama X): `customerNormalizer.ts:140` → `customerAddress.ts`; calle vacía o `—` / sin ciudad ⇒ `MissingCustomerAddressError`; formulario `refineCustomerAddress` (`consultationQueue.ts:345`); servidor acepta solo triples y códigos de las listas (`siigo.ts:151-165`). Tests: `customerAddress.test.ts` (12), `route.test.ts:402-404`. **Sin observar:** que Siigo acepte `{Co, 08, 08001}` y qué hace sin dirección (caso A de 9.2) |
| B8 `id_type` sin lista blanca | ✅ cerrado | `siigo.ts:124-127` |

**T9 cerrada con excepciones.** Lo que **no** está:
- ~~**9.10 sin `/code-review high` ni registro**~~ **Hecho tras el cierre** (ver 9.10): 7 hallazgos aplicados.
- **Primera emisión real a un tercero nuevo (👤 Jean):** confirmar que Siigo acepta `{Co, 08, 08001}` y anotarlo en
  `EVIDENCIA_APIS.md` §1.14. Hasta entonces Barranquilla es inferencia (DIVIPOLA = ejemplos de la doc de Siigo).
- **Ninguna regla de T9 probada contra Siigo real** salvo la rama X en sandbox (9.2): todo lo demás con dobles.
- **Códigos de error sin emisor:** el servidor sigue devolviendo `invalid_payload` (Zod) para DV, tipo y ciudad;
  `bad_dv`/`ambiguous_nit`/`unsupported_id_type` existen en `errorTranslator.ts` pero nada los produce
  (`missing_city`/`missing_address` sí, desde `MissingCustomerAddressError`, tras la revisión de 9.10).
  Impacto bajo: el formulario estricto bloquea antes con mensaje por campo.
- ~~**Teléfono obligatorio**~~ **Hecho tras el cierre (decisión de Jean, 2026-10-07):** teléfono opcional en
  `quickEditFormSchema` (vacío o 7–20) y `clientSchema`; el contacto de Siigo ya lo omitía si venía vacío
  (`customerNormalizer.ts`). Etiqueta «Teléfono (opcional)» en el drawer.
- **Rama X:** para un tercero que ya existe en Siigo, nombre, tipo, dirección, ciudad y responsabilidad del drawer se
  ignoran (aviso visible, `QuickEditDrawer.tsx:224`). Corregir terceros (`PUT /v1/customers`) queda fuera.
- **Hallazgo D** (el servidor confía en el `customer` del navegador): mitigado por 9.5 y 9.10 (listas cerradas en el
  servidor), no resuelto → §H.
- **Clave de caché de la cola `v3` sin subir** (§H, 9.6 #1): tras 9.10, una fila en caché sin `customer` ya no emite
  en silencio como `Person` sin dirección: el formulario exige calle y ciudad. Riesgo B1 residual igual.
- **Medición de producción:** ninguna empresa de Provet medida (sandbox: `customer_type 0` en los 5); la regla
  `customer_type 1–4 ∨ razón social` está sin contrastar con datos reales.

---

## 12. Tarea 10 — Contrato Siigo (desglose)

Segunda del orden vigente tras T9 (§2). **Alcance:** que cada petición a Siigo cumpla el contrato documentado y que
ningún documento llegue a Siigo con un dato que la app no puede justificar: `Partner-Id` también en `POST /auth`; una
sola URL base; espera ante 429 en el servidor (no solo en el navegador); `mail.send` ligado a `stamp.send` y a la
existencia de un contacto; ítem sin mapear bloqueado **antes** de Siigo; redondeo comprobado contra la fórmula
documentada y la forma real de §1.13; decisión escrita sobre pago mixto, retenciones y medio de pago de Provet (H-17).
Incluye F10 y los ítems de §H con destino T10: `res.json()` crudo en `siigoCatalogs.ts` y el texto de
`emission_time_budget_exhausted`. **Fuera:** reconstruir el payload entero en el servidor desde Provet (hallazgo D de
§11.1), actualizar terceros (`PUT /v1/customers`), descargas PDF/XML (T13), identidad por persona (T8), refactor de
presupuesto de §H (1.6).

### 12.1 Diagnóstico (medido en el código, 2026-10-07, `dfe1ca2`)

Línea base: `tsc` 0 · **3.335 tests / 128 archivos** en verde (`next build` no se corrió: sesión solo de docs).

**A. Fuentes externas consultadas hoy (2026-10-07).** `developers.siigo.com` bloquea el proxy de esta sesión
(`EGRESS_BLOCKED`); se leyó por un lector web externo. Lo que dice la doc **vigente**:

| Hecho | Fuente | Estado |
|---|---|---|
| `Partner-Id` va en **todas** las peticiones, 3–100 alfanuméricos sin espacios ni especiales; Siigo bloquea usuarios API que no envíen «información real» | `developers.siigo.com/docs/siigoapi/partner-id/` [DOC] | igual que `API_SIIGO_REFERENCIA_COMPLETA.md §1.2` |
| La página de **Autenticación** declara `Authorization` y `Partner-Id` como cabeceras de `POST /auth` (el `curl` de ejemplo no lo lleva: la doc se contradice; se sigue la regla general) | `…/siigoapi/autenticacion/autenticacion` [DOC] | **nuevo**: el repo no lo tenía |
| El **valor** de `Partner-Id` es el **nombre del software integrado**, en camelCase (`shopifyEcommerce`), igual para todas las empresas; **no** lo emite Siigo | Portal de clientes, «Campo obligatorio para Siigo API Partner-id» [DOC, manual] | **contradice** `…REFERENCIA…:52` («Mi credencial API entrega Partner-ID») |
| Límite: **100 req/min por empresa** en producción, **10 req/min** en la empresa de pruebas; error `requests_limit` (HTTP 429); «recomendamos una retirada exponencial» | `…/manejo-de-errores/`, `…/codigos-de-estado-http/` [DOC] | igual que `…REFERENCIA…§1.4` |
| Bloqueo temporal si en 7 días los errores superan el **80 %** de las peticiones | `…/bloqueo-de-usuarios/` [DOC] | igual |
| `Retry-After` en el 429 | — | **No hay información confiable**: la doc no lo menciona y nunca se ha capturado un 429 (T2, T12: 0) |
| `mail.send` / `stamp.send`: opcionales, por defecto `false` | `…/invoice/1-create-invoice` [DOC] | igual |
| `payments[]`: varios medios permitidos; **solo uno** con `due_date`; Σ `payments` = total de la factura | ídem [DOC] | ⇒ pago mixto **soportado** por Siigo |
| `retentions[]`: ids de ReteICA, ReteIVA o Autorretención (`/taxes`), según la configuración del comprobante; `invalid_retentions` si no aplica | ídem + `manejo-de-errores` [DOC] | igual |
| Total por ítem: `ValorBase = Redondear(Cant × ValorUnitario − Desc, 2)`, `IVA = Redondear(Base × % / 100, 2)`, `Total = Redondear(Base + IVA, 2)` | `manejo-de-errores` (`invalid_total_payments`) [DOC] | igual que `EVIDENCIA_APIS.md §1.7` |
| Cómo deriva Siigo `price` (neto) a partir de `taxed_price` | — | **No documentado. No lo sé.** |

**B. Defectos medidos (F10 confirmado y ampliado).**

| # | Defecto | Evidencia | Sev. |
|---|---|---|---|
| B1 | **`POST /auth` sin `Partner-Id`.** Cabeceras = solo `Content-Type`. Si Siigo empieza a exigirlo (la doc ya lo declara) **toda** la app queda sin token. `partnerId` se resuelve y se devuelve, pero no se envía ni se valida antes del POST | `siigoAuth.ts:167-175` (headers en `:171`) | 🟠 |
| B2 | **Dos URL base que pueden divergir.** `siigoAuth.ts:45-51` lee `SIIGO_API_BASE_URL ?? SIIGO_BASE_URL`; `siigoApi.ts:19` (constante de módulo), `siigoCatalogs.ts:22-24`, `products/route.ts:27`, `payment-types/route.ts:28` leen **solo** `SIIGO_API_BASE_URL`. Con solo `SIIGO_BASE_URL` definida —lo que pide el `README.md:62,138,171`— el token sale de esa URL y el POST de la factura, la reconciliación y la DIAN van a `https://api.siigo.com` por defecto. `.env.example:77-80` documenta ambas («Base usada por el chequeo de salud/autenticación»). Scripts: `?? SIIGO_BASE_URL` en `medir-t9/t11/t12.ts`, `smoke-h11.ts`; no en `probar-t9-sandbox.ts:51` | líneas citadas | 🟠 (🔴 si Vercel solo tiene `SIIGO_BASE_URL` apuntando a sandbox: token sandbox contra producción) |
| B3 | **Sin espera ante 429 en el servidor.** `toSiigoError` mapea 429 → `requests_limit` (`siigoApi.ts:43-46`); la ruta lo ve como 4xx «nada creado» (`invoices/route.ts:267-271`), **libera el claim** y devuelve 429. Quien reintenta es el **navegador**: `retryWithBackoff` hasta **5 veces** (1–16 s) con la **misma** `X-Idempotency-Key` (`page.tsx:401-418`, `errorTranslator.ts:415-462`). Cada reintento repite `getProvetAccessToken` + 2–3 lecturas de Provet + (si el token caducó) `/auth` + POST. Si Siigo registra la clave aunque responda 429 (como con el 500, `EVIDENCIA_APIS.md §1.5`), el 2.º intento sale `400 documents_service` → liberado → error opaco. **No sé** si un 429 consume la clave | líneas citadas | 🟠 |
| B4 | **429 en lecturas tras un POST ambiguo** = `EmissionUnverifiedError` → claim `unknown` (`invoices/route.ts:188-217`); igual en la NC. Correcto (fail-closed) pero sin una sola espera: un pico de cupo convierte un 500 recuperable en un bloqueo manual | `invoiceReconciliation.ts:355,447`, `creditNoteReconciliation.ts:135,184` | 🟡 |
| B5 | **Ítem sin mapear llega a Siigo con el código de Provet y sin IVA.** `code: product?.code ?? item.code` y `taxes` solo si hay producto mapeado (`provetToSiigo.ts:346-357,371,381`). Si el código de Provet **coincide** con un producto de Siigo, la factura se acepta **sin `taxes`** ⇒ IVA 0 en un documento DIAN (Siigo no aplica impuestos por su cuenta, `EVIDENCIA_APIS.md §1.7` [OBS]). Si no coincide, 400 y el claim se libera (menor). El servidor **no** comprueba códigos ni impuestos: el payload lo arma el navegador (`consultationQueue.ts:546,559`) | líneas citadas | 🔴 |
| B6 | **El código de respaldo vive en `localStorage`** de cada navegador (`emissionOptionsStorage.ts:29`, `useEmissionOptions.ts:55`), texto libre, y se envía tal cual sin `taxes` (`provetToSiigo.ts:328-335` + B5) | líneas citadas | 🟠 |
| B7 | **`mail.send: true` fijo** en la factura (`provetToSiigo.ts:395-397`), también con `stamp.send: false` (sandbox): Siigo enviaría al cliente un documento **sin validez DIAN**. Sin contacto (sin correo) el bloque `contacts` se omite (`customerNormalizer.ts:144`) y `mail.send` sigue `true`; Siigo documenta que el tercero debe tener contactos (`customer_settings`, `EVIDENCIA_APIS.md §1.11`). Hoy el formulario exige correo (T9), así que el caso sin contacto solo llega por POST directo o por un tercero **existente** sin contactos en Siigo (rama X de T9: el cuerpo se ignora). NC: `mail.send: true` con `stamp.send: true` fijos (`creditNoteFromSiigo.ts:178-179`, `partialCreditNote.ts:304-305`) — ligados ya, pero sin mirar contactos. El servidor no valida la relación (`siigo.ts:302-303`) | líneas citadas | 🟠 |
| B8 | **Redondeo: el cuadre depende de cómo Siigo trate `taxed_price`, que nadie ha medido.** La app envía `taxed_price = round2(unit × (1+t) − desc/q)` y `payments.value = round2(Σ taxed_price × q)` (`provetToSiigo.ts:290-295,337`); el servidor compara `Σ q × taxed_price` con el total de Provet al centavo (`invoices/route.ts:228-246`). **Simulación de esta planificación** (`scratchpad`, no código del repo) aplicando la fórmula documentada sobre `price = taxed_price / (1 + t)`: con precios enteros en pesos, **15,9 %** de los casos al 19 % y **4,1 %** al 5 % salen a ±1 centavo del pago (p. ej. **35.000 al 19 % → base 29.411,76 + IVA 5.588,23 = 34.999,99**; 58.000 al 5 % → 58.000,01). Si Siigo calcula así, esas facturas vuelven con `invalid_total_payments` (400 ⇒ claim liberado, nada creado). Hay totales **inalcanzables** al 19 %: ninguna base da 35.000,00 exacto (cada centavo de base mueve el total 1,19 centavos). **Contraevidencia:** `EVIDENCIA_APIS.md §1.7` [OBS] (`taxed_price 119` + 19 % → 100 + 19 = 119, caso limpio) y §1.13 [OBS] (Σ ítems − total = 0 en 3 facturas de producción **no** emitidas por la app, ítems con `price` neto). **Ninguna emisión con un precio «sucio» observada** | simulación + líneas citadas | 🔴 si la hipótesis se confirma (bloquea ~1 de cada 6 líneas al 19 %); ⚪ si Siigo fuerza total = `taxed_price` |
| B9 | **`invalid_total_payments` mal traducido**: «Verifique los montos», acción `edit_payments` (`errorTranslator.ts:74-79`). Si B8 ocurre, manda a la recepcionista a corregir datos que están bien (ya anotado en `EVIDENCIA_APIS.md §1.7`) | línea citada | 🟡 |
| B10 | **`res.json()` crudo en catálogos (§H 1.5 → T10).** `getFromSiigo` hace `schema.parse(await res.json())` (`siigoCatalogs.ts:53`): un timeout mientras llega el cuerpo sale como `DOMException` y un cuerpo no-JSON como `SyntaxError`, no como `SiigoApiError`; un cuerpo con otra forma, como `ZodError` crudo | `siigoCatalogs.ts:52-53` | 🟡 |
| B11 | **Catálogos sin paginar.** `fetchProducts` y `fetchSellers` leen **solo la página 1** de `/v1/products` y `/v1/users` (`siigoCatalogs.ts:76-82,102-107`); el `page_size` por defecto del ejemplo de la doc es 25 (`…REFERENCIA…:175`). Con más productos que una página, los restantes **no se pueden mapear** ⇒ alimentan B5. **No sé** cuántos productos tiene la cuenta de producción | líneas citadas | 🟠 |
| B12 | **Texto de `emission_time_budget_exhausted` (§H 1.10 → T10).** El traductor dice «Siigo falló y no se reintentó por tiempo» (`errorTranslator.ts:187-195`), pero desde 1.10 el mismo código cubre también «la reconciliación se quedó sin tiempo» y «la factura **SÍ existe**, NO la reemita» (`invoices/route.ts:204-215`). El banner muestra `detail` debajo (`ErrorBanner.tsx:78-79`), pero el texto principal es falso en 2 de los 3 casos | líneas citadas | 🟡 |
| B13 | **Rutas sin uso que leen su propia URL y hacen `fetch` sin timeout**: `GET /api/products`, `GET /api/payment-types` (0 llamadores en `src/`, verificado con grep) | `products/route.ts:27-34`, `payment-types/route.ts:28-31` | 🟡 |

**C. Pago, retenciones y medio de pago (lo que hay, sin juicio).**
- **Un solo pago** por factura: `payments: [{ id: paymentTypeId, value: paymentValue }]` (`provetToSiigo.ts:393`); el medio
  sale de lo que elige la recepcionista en el drawer (`resolvePaymentTypeId`, `catalogMapping.ts:302-306`), mapeado a un
  `payment-type` de Siigo; un medio con `due_date` se bloquea (H-6, `provetToSiigo.ts:313-318`).
- **Sin retenciones:** el payload no tiene `retentions` (`siigo.ts:291-304`). Siigo las admite según la configuración del
  comprobante.
- **Medio de pago de Provet ignorado (H-17, abierto «sin decidir»):** Provet registra su `payment_type`; la app no lo lee
  (`/paymentmethod/` → 403) y pregunta a la recepcionista. Si eligen distinto, el documento DIAN y el registro clínico
  divergen en silencio (`PROJECT_STATE.md` H-17). El enum de Provet está incompleto (`EVIDENCIA_APIS.md §2.11-quinquies`).

**D. 🟠 Hallazgo — el servidor confía en `stamp.send` del navegador.** El modo de emisión vive en `credentials_config`
(`GET /api/emission-mode`), pero `POST /api/invoices` usa `payload.stamp.send` tal cual (`invoices/route.ts:496`); un
navegador con el modo viejo en caché, o un POST directo, decide si la factura va a la DIAN. Ligar `mail.send` a
`stamp.send` sin cerrar esto deja la regla del lado del cliente. **Propuesta:** guard de servidor «`stamp.send` = modo
de BD» (10.14, condicional a la pregunta 6 de §12.5).

**E. Medido en producción: nada de T10.** 0 respuestas 429 capturadas (T2, T12); ninguna factura emitida por la app;
ningún `Retry-After` visto; valores de `SIIGO_PARTNER_ID`, `SIIGO_API_BASE_URL` y `SIIGO_BASE_URL` en Vercel
**desconocidos** (la lectura de nombres de variables por el conector de Vercel dio 403 en esta sesión).

**Regla de diseño que se deriva (fail-closed, §1B por guard):**
- Ningún dato fiscal sale de un valor por defecto que nadie eligió: un ítem sin producto Siigo mapeado, o con impuestos
  distintos a los del producto mapeado, **no se emite**.
- Una espera ante 429 solo se hace si **cabe** en el deadline de la petición (T1) y nunca convierte un error ambiguo en
  «nada creado».
- Cada guard nuevo vive **en el servidor** (`invoiceRequestSchema` o la ruta, antes del claim); el del navegador es UX.

### 12.2 Diseño

**A. URL base única (`src/services/siigoConfig.ts`, nuevo, puro salvo `process.env`).** `siigoApiBaseUrl()`:
`SIIGO_API_BASE_URL` es la variable canónica; `SIIGO_BASE_URL` queda como **alias en lectura** solo si la canónica no
existe; si **ambas** existen y difieren (sin `/` final) ⇒ `SiigoConfigError("siigo_base_url_conflict")`, sin petición.
Se evalúa **en cada llamada** (fuera la constante de módulo `SIIGO_API_BASE_URL` de `siigoApi.ts:19`). Todos los
lectores (auth, POST, reconciliación ×2, DIAN, catálogos, descargas, scripts) usan esta función. `.env.example` y
`README.md` pasan a una sola variable. Las rutas muertas `/api/products` y `/api/payment-types` se **borran** (la
sincronización de Ajustes usa `/api/catalogs/sync`).

**B. `Partner-Id` en `/auth`.** `partnerIdHeaderSchema` se exporta desde `siigoApi.ts` (hoy privado, `:27`) y se aplica
en `requestSiigoToken` **antes** del `fetch`: inválido ⇒ `SiigoAuthError("invalid_partner_id")`, 0 peticiones (no suma al
80 % de errores). La cabecera también entra en `getFromSiigo` validada (hoy pasa sin validar, `siigoCatalogs.ts:37`). El
**valor** lo decide Jean (pregunta 1): la doc dice «nombre del software en camelCase», no un id de Siigo.

**C. 429 en el servidor.**
- Helper puro `src/services/siigoRateLimit.ts`: `rateLimitWaitMs({ attempt, retryAfter, remainingMs, reserveMs })` →
  `number | null`. Espera = `Retry-After` en segundos si viene y ≤ 10 s; si no, `1 s × 2^attempt` + 0–250 ms de jitter,
  tope 4 s. `null` si `espera + reserveMs > remainingMs` o `attempt ≥ 2`. Valores de diseño, no medidos (el 429 nunca se
  ha visto). `toSiigoError` conserva el `Retry-After` crudo en el `SiigoApiError` (campo nuevo opcional).
- **POST de factura (ruta):** un 429 en el POST #1 (o #2) ⇒ si el helper da espera ⇒ `sleep` y **nuevo** POST con
  **nueva** `Idempotency-Key` (no se sabe si el 429 consume la clave; una clave nueva es segura porque el claim y la marca
  `observations` siguen siendo los mismos) y `reserveMs = MIN_POST_TIMEOUT_MS + reconcileReserveMs()`. Sin espera posible
  ⇒ comportamiento de hoy (liberar + 429). **Supuesto que se mantiene, no se introduce:** 429 = nada creado (ya es la
  regla de `provablyCreatedNothing`; §1B lo anota explícito). Máximo 2 esperas por petición ⇒ ≤ 3 POST a Siigo.
- **Lecturas bajo deadline** (reconciliación factura/NC, lectura DIAN): un 429 ⇒ como mucho **una** espera si cabe;
  después, el error de hoy (fail-closed).
- **Navegador:** `retryWithBackoff` deja de reintentar `requests_limit` en `/api/invoices` (el servidor ya esperó;
  reintentar multiplica peticiones y errores). Se mantiene para la NC total (su ruta no cambia aquí) — anotado en §H si
  la NC necesita lo mismo.
- **Sin** contador global de cupo entre instancias (necesitaría estado compartido en BD; el riesgo sigue en §H 11.12).

**D. Ítem sin mapear (dos capas).**
1. **Mapper (UX, navegador):** `provetToSiigoInvoice` lanza `UnmappedItemError(items[])` si un ítem no tiene producto
   Siigo mapeado, o si el producto mapeado no está en el catálogo cargado (hoy `?? item.code`). El drawer lo muestra
   antes de enviar. Mismo trato al código de respaldo: debe resolver a un producto del catálogo.
2. **Servidor (no evadible):** el mapeo guarda, por cada `siigoProductId`, una **instantánea** `siigoProductCode` y
   `siigoTaxIds` tomada del catálogo al guardar en Ajustes (campos opcionales en el JSON de `catalog_mapping.items` ⇒
   **sin DDL**). El código de respaldo pasa a una entrada reservada del mismo JSON (`provetCode: "__fallback__"`), no a
   `localStorage`. La ruta, en la **misma** consulta que ya hace a `catalog_mapping` (`readPaymentMappings`,
   `invoices/route.ts:54`), exige: cada `items[].code` ∈ códigos de la instantánea **y** `taxes` (como conjunto) = los
   `siigoTaxIds` de ese código; si no ⇒ 400 `unmapped_item` / `item_taxes_mismatch` **antes del claim**. Una fila de
   mapeo sin instantánea (mapeos guardados antes de T10) ⇒ el guard bloquea con «guarde de nuevo el mapeo en Ajustes».
   Coste: 0 peticiones extra a Siigo.
   - Regalos (`price: 0`, H-18) pasan por el mismo guard de código e impuestos.
   - **No** cubre la NC parcial (`partial-credit-notes`), cuyo payload también lo arma el navegador → §H.

**E. `mail.send`.** Regla única `mailSendFor(stampSend, customer) = stampSend && (customer.contacts?.length ?? 0) > 0`
en el mapper de factura y en los dos de NC. Servidor: `superRefine` en `siigoInvoicePayloadSchema`/`invoiceRequestSchema`:
`mail.send ⇒ stamp.send ∧ contacts ≥ 1`, si no ⇒ 400 antes del claim. **Tercero existente sin contactos en Siigo** (rama
X): no detectable sin un `GET /v1/customers`; queda como riesgo (12.4) con su error ya traducido (`customer_settings`).

**F. Redondeo.** Primero medir, luego decidir (no se cambia la fórmula a ciegas):
1. Función pura `siigoLineTotal(q, unitNet, discount, rate)` con la fórmula documentada + vectores (35.000 al 19 %,
   58.000 al 5 %, 119 al 19 %, regalo) — solo referencia y tests, sin efecto en la emisión.
2. 👤 **Sonda en sandbox** (si Jean la autoriza, como en 9.2): `POST /v1/invoices` con `stamp.send: false` y
   `taxed_price` 35.000 (IVA 19 %) y 58.000 (IVA 5 %) + sus `payments` = `taxed_price`; registrar si Siigo acepta y qué
   `total`, `price` e impuestos devuelve. ≤ 1 `/auth` + 2 POST + 2 GET (cupo sandbox 10/min).
3. **Rama R1** (Siigo acepta y `total = taxed_price`): nada que cambiar; se documenta en `EVIDENCIA_APIS.md` y B8 se
   cierra. **Rama R2** (`invalid_total_payments` o total ≠): el cuadre de la app debe usar la fórmula de Siigo para
   `payments` y el guard C-12 necesita una tolerancia explícita frente a Provet (Σ ±1 centavo por línea) — **decisión de
   Jean/contadora** (pregunta 4), en 10.17. **Rama R3** (no medible): se queda como hoy y B8 queda abierto con el
   traductor corregido (B9).

**G. Pago mixto, retenciones, medio de pago de Provet — propuesta (decide Jean):**

| Tema | Propuesta por defecto | Por qué |
|---|---|---|
| Pago mixto | **No** en T10: un solo medio por factura; un cobro mixto se factura en Siigo Nube | Siigo lo soporta, pero exige drawer con N líneas y Σ = total al centavo (choca con B8), historial y NC parcial con un solo `paymentMethod`; frecuencia en la clínica **desconocida** |
| Retenciones | **No** se envían | La retención la practica el comprador agente retenedor; el emisor solo la informa si su comprobante la tiene configurada. Clientes mayoritariamente personas naturales. **Confirmar con la contadora** |
| Medio de pago de Provet | **La recepcionista decide** (como hoy) y queda documentado como fuente de verdad del documento DIAN; aviso de divergencia **no** en T10 | Leer `invoicepayment` de Provet es otra petición y otro permiso sin medir; el enum de Provet está incompleto (§2.11-quinquies) |

**H. Errores (`errorTranslator.ts`).** `emission_time_budget_exhausted`: texto válido para los 3 casos («No quedó tiempo
para confirmar el resultado en Siigo; la consulta quedó bloqueada. El detalle dice si la factura ya existe: no la
reemita, revísela en Siigo Nube»). `invalid_total_payments`: «diferencia de redondeo entre la app y Siigo; avise al
administrador», sin `edit_payments`. Nuevos: `unmapped_item`, `item_taxes_mismatch`, `invalid_partner_id`,
`header_required`, `siigo_base_url_conflict`, `requests_limit` (ya sin «reintento automático»).

**I. Interacciones.**
- **T1:** toda espera nueva descuenta del deadline y respeta `MIN_POST_TIMEOUT_MS` + `reconcileReserveMs()`; el peor
  caso sigue ≤ 280 s (test con reloj falso).
- **T6/T11:** la reconciliación y la pasada DIAN no cambian de contrato; solo ganan una espera opcional ante 429.
- **T9:** `mail.send` sin contacto era el cruce pendiente (§11.2-H); el correo sigue obligatorio en el formulario.
- **T12:** la NC total copia ítems de Siigo (código e impuestos ya válidos): el guard D no se le aplica.
- **T13:** las descargas usan `siigoApiBaseUrl()` (10.2) pero su `fetch` sin `fetchWithTimeout` sigue siendo T13.

### 12.3 Microtareas

Orden = numeración. 👤 = requiere a Jean. Cada commit deja los 3 gates en verde. 10.1–10.4 son independientes;
10.6 → 10.7/10.8; 10.10 → 10.11 → 10.12; 10.15 → 10.16 → 10.17; 10.19 espera las respuestas de §12.5.

- [x] **10.1 — Docs: contrato vigente de Siigo**
  - Modelo: **Sonnet** — solo docs, con juicio sobre fuentes.
  - Archivos: `API_SIIGO_REFERENCIA_COMPLETA.md` (§1.1, §1.2, §1.4), `EVIDENCIA_APIS.md` (§1.15 nueva, [DOC] fechado
    2026-10-07).
  - Cambio: `Partner-Id` también en `/auth` (página de Autenticación); el valor es el nombre del software en camelCase,
    no una credencial (corrige `:52`); sandbox 10/min; `Retry-After` **no documentado**; pago mixto permitido (un solo
    medio con `due_date`).
  - Aceptación: cada frase con su URL y fecha; nada marcado OBSERVADO.
  - Commit: `docs(siigo): record current Partner-Id, rate-limit and payments contract`
  - Depende de: —.

- [x] **10.2 — URL base única: módulo y núcleo**
  - Modelo: **Sonnet** — configuración.
  - Archivos: `src/services/siigoConfig.ts` (nuevo) + test, `siigoApi.ts`, `siigoAuth.ts`, `siigoCatalogs.ts`.
  - Cambio: §12.2-A. `siigoApi.ts` deja de exportar la constante y exporta `siigoApiBaseUrl` (re-export) para no romper
    los importadores hasta 10.3.
  - Aceptación: tests de las 4 combinaciones (ninguna, solo canónica, solo alias, ambas iguales/distintas ⇒ conflicto
    sin `fetch`); auth y POST usan la misma URL en el mismo test.
  - Commit: `fix(siigo): resolve one Siigo base URL for every request`
  - Depende de: —.

- [x] **10.3 — URL base única: lectores, scripts y docs de entorno**
  - Modelo: **Sonnet**.
  - Archivos: `invoiceReconciliation.ts`, `creditNoteReconciliation.ts`, `siigoDianStatus.ts` (+ scripts
    `medir-t9/t11/t12.ts`, `smoke-h11.ts`, `probar-t9-sandbox.ts`, `.env.example`, `README.md` — no cuentan como código
    de la app, pero se listan).
  - Cambio: todos a `siigoApiBaseUrl()`; `.env.example` y `README.md` con una sola variable y nota del alias.
  - Aceptación: `grep -rn "SIIGO_BASE_URL\|SIIGO_API_BASE_URL" src scripts` solo en `siigoConfig.ts` y tests; gates.
  - Commit: `refactor(siigo): route every Siigo reader through the single base URL`
  - Depende de: 10.2.

- [x] **10.4 — Borrar `/api/products` y `/api/payment-types`**
  - Modelo: **Sonnet** — borrado con verificación.
  - Archivos: `src/app/api/products/route.ts`, `src/app/api/payment-types/route.ts` (+ sus tests si existen,
    `proxy.ts` si las lista).
  - Cambio: re-verificar 0 llamadores (grep en `src/`, `scripts/`, `proxy.ts`) y borrar.
  - Aceptación: build sin esas rutas; ningún test las importa.
  - Commit: `chore(api): remove unused Siigo catalog routes`
  - Depende de: —.

- [x] **10.5 — `Partner-Id` en `POST /auth`** — `4fbe415`, 3.335 tests
  - Modelo: **Sonnet** — cabecera + validación con tests.
  - Archivos: `siigoAuth.ts`, `siigoApi.ts` (exportar `partnerIdHeaderSchema`), `siigoCatalogs.ts`.
  - Cambio: §12.2-B. **§1B:** guard nuevo (Partner-Id inválido ⇒ sin petición) — escribir la entrada.
  - Aceptación: test de que `/auth` lleva `Partner-Id`; inválido ⇒ `invalid_partner_id` y 0 `fetch`; catálogos validan.
  - Commit: `fix(siigo): send Partner-Id on the token request`
  - Depende de: —.
  - **Hecho:** `partnerIdHeaderSchema` exportado; `requestSiigoToken` lo valida antes del `fetch` y envía la cabecera
    saneada (`invalid_partner_id`, 0 peticiones); `getFromSiigo` valida igual. Los tests con `VET-PARTNER-01`,
    `PARTNER-A/B`, `P1`, `P2` usaban guiones o <3 caracteres (inválidos para Siigo): renombrados.
  - **§1B (por escrito):** (1) documentado: `Partner-Id` 3–100 alfanuméricos y cabecera de `/auth`
    (`API_SIIGO_REFERENCIA_COMPLETA.md §1.2`, 10.1); se reutiliza el esquema que ya validaba el POST, no se inventa
    otro. (2) No hay campo nativo alternativo. (3) La forma no depende de datos de clínica: es configuración de
    entorno/credenciales. (4) Radio de impacto: si `SIIGO_PARTNER_ID` en Vercel tiene guion o espacio, **toda** la app
    queda sin token (antes ya fallaba en el POST de factura y no en catálogos); verificar el valor real (pregunta 1,
    §12.5) antes de desplegar.

- [x] **10.6 — Helper puro de espera ante 429** — 3.343 tests
  - Modelo: **Sonnet** — código nuevo aislado.
  - Archivos: `src/services/siigoRateLimit.ts` (nuevo) + test, `siigoApi.ts` (`toSiigoError` guarda `retryAfter`).
  - Cambio: §12.2-C, primer punto.
  - Aceptación: vectores: sin `Retry-After`, con `Retry-After` 3/30/no numérico, deadline justo, `attempt` 2 ⇒ `null`.
  - Commit: `feat(siigo): add a bounded rate-limit wait helper`
  - Depende de: —.
  - **Hecho:** `rateLimitWaitMs({ attempt, retryAfter, remainingMs, reserveMs, random? })` → `number | null`.
    `Retry-After` numérico ≤ 10 s se respeta; > 10 s, no numérico (incluida fecha HTTP) o ausente ⇒ `1 s × 2^attempt` +
    0–250 ms de jitter, tope 4 s. `null` si `attempt ≥ 2` o `espera + reserveMs > remainingMs` (igual a `remainingMs`
    ⇒ cabe). `SiigoApiError.retryAfter?` (4.º parámetro) guarda el valor crudo en los 4 caminos de `toSiigoError`.
    Sin llamadores aún (10.7/10.8). Un test ajeno (`queueStateStore`, `statement_timeout 1199 ≠ 1200`) falló una vez por
    reloj y pasó en la repetición: intermitente, no tocado.

- [x] **10.7 — Espera ante 429 en el POST de factura** — `7d0b8d0`, 3.359 tests / 129 archivos
  - Modelo: **Opus** — claim, Idempotency-Key, deadline. `/code-review high` antes del push.
  - Archivos: `src/app/api/invoices/route.ts` (+ test).
  - Cambio: §12.2-C, POST. **§1B:** rama defensiva nueva — entrada que cite «429 = nada creado» como supuesto heredado.
  - Aceptación: 429 → espera → 200 con clave nueva y misma marca; 429 ×3 → claim liberado + 429; 429 sin tiempo ⇒ igual
    que hoy; el peor caso respeta el deadline (reloj falso); un 500 tras un 429 sigue la reconciliación de siempre.
  - Commit: `fix(invoices): back off on Siigo 429 inside the request budget`
  - Depende de: 10.6.
  - **Hecho:** `submitWithRateLimitWait` (local a la ruta) envuelve **los dos** POST (#1 y el reintento tras 500
    ambiguo). Ante `SiigoApiError` con `status 429` que `provablyCreatedNothing` también da por «nada creado»:
    `rateLimitWaitMs({ attempt, retryAfter, remainingMs, reserveMs: MIN_POST_TIMEOUT_MS + reconcileReserveMs() })`;
    `null` ⇒ se relanza el 429 (claim liberado, como antes). Si hay espera: `sleep`, timeout del nuevo POST =
    `min(120 s, restante − reserva de reconciliación)` (si un timer tardío lo deja < 30 s, el 429 se mantiene) y
    **clave nueva**; la marca (`observations`) no cambia. Contador de esperas **compartido** por la petición (máx. 2):
    ≤ 3 POST en la cadena de 429; combinado con el reintento por 500, ≤ 4 POST, todos dentro del deadline. Log
    `console.warn` con `observations` (consulta + marca). 8 tests nuevos ×2 modos de auditoría (reloj falso +
    `setTimeout` instantáneo): aceptación completa, 4xx ≠ 429 sin espera, 429 en el POST #2. Peor caso medido en test:
    120 s POST → 10 s espera → 90 s POST → 500 → reconciliación con sus 60 s ⇒ 280 s exactos, claim `unknown`.
  - **§1B (por escrito):** (1) ¿Documentado? Siigo documenta el 429 `requests_limit` y recomienda «retirada
    exponencial» (§12.1-A); **no** documenta `Retry-After` ni si un 429 crea documento o consume la clave. (2) ¿Nativo?
    No hay endpoint de cupo; la clave de idempotencia es el mecanismo nativo y se respeta (clave nueva por reintento,
    misma marca). (3) ¿Existe en datos reales? Sí: el cupo es 100/min (10/min sandbox) y es compartido entre
    instancias; 0 capturados en producción (§12.1-E). (4) Radio de impacto: **supuesto heredado, no introducido —
    «429 = nada creado»** (ya era la regla de `provablyCreatedNothing` para liberar el claim). Si fuera falso, hoy
    el navegador reintenta con la misma clave (→ `400 documents_service`, opaco); con 10.7 el servidor reintenta con
    clave nueva y misma marca, y un duplicado sale en la reconciliación como `AmbiguousReconciliationError` (409),
    no en silencio. Sin espera posible el comportamiento es el de antes.
  - **`/code-review high`:** 10 hallazgos. Arreglados: log sin consulta/marca; spies del test viejo sin `finally`.
    No arreglados (→ §H o decisión de diseño): reintentos navegador × servidor (lo cierra **10.9**), `Retry-After` > 10 s
    y `Retry-After: 0` en el helper de 10.6, espera que deja el 500 posterior sin segundo reintento (fail-closed
    correcto), clave nueva sin reconciliar antes (diseño §12.2-C), helper no compartido con NC/Provet.

- [x] **10.8 — Una espera ante 429 en las lecturas bajo deadline** — `db2ebbf`, 3.387 tests / 129 archivos
  - Modelo: **Opus** — reconciliación.
  - Archivos: `invoiceReconciliation.ts`, `creditNoteReconciliation.ts`, `siigoDianStatus.ts`.
  - Cambio: §12.2-C, lecturas. Sin espera posible ⇒ error de hoy.
  - Aceptación: 429 + 200 ⇒ resultado; 429 + 429 ⇒ error de hoy; ninguna espera fuera del deadline.
  - Commit: `fix(siigo): retry one rate-limited read when the budget allows`
  - Depende de: 10.6.
  - **Hecho:** `RateLimitWait` + `withRateLimitWait` (`invoiceReconciliation.ts`): ante `SiigoApiError` 429,
    `rateLimitWaitMs({ attempt: 0, … reserveMs })` (reserva por defecto `RATE_LIMIT_READ_RESERVE_MS` = 10 s, valor de
    diseño: un GET); `null`, sin `deadline` o ya esperado ⇒ se relanza el 429. **Una** espera por objeto, compartida por
    todas las GET de la operación (páginas + detalle de una reconciliación). Las lecturas guardan `Retry-After` crudo
    en el error (`retryAfterOf`). `getJson` de `siigoDianStatus.ts` se fusionó en `getSiigoJson` (era copia de
    `getInvoiceBody`). `onRequest` de `findCreditNoteByInvoice` cuenta también la GET reintentada.
  - **Opt-in, no por defecto (desviación de §12.2-I):** la espera solo existe donde **una persona espera** la
    respuesta: reconciliación de `POST /api/invoices` y `POST /api/credit-notes`, lectura de la factura fuente de la NC
    total (reserva = lectura + POST mínimo + reconciliación, antes del claim) y «Consultar DIAN» (`rateLimitWait: true`
    en `runDianRefresh`; la GET extra **cuenta** contra su tope de 2 y en el tope no hay reintento). Las pasadas
    programadas (T6 `claimReconciler`, reparación de historial, pasada DIAN del cron) **no** esperan: §8.2-C.7 exige
    que toda GET cuente contra `maxSiigoRequests` y que el primer fallo corte la pasada; un reintento invisible al
    contador rompía ese tope. Una lectura sin `RateLimitWait` se comporta exactamente como antes.
  - **§1B (por escrito):** (1) Siigo documenta el 429 y recomienda retirada exponencial; `Retry-After` no documentado
    (§12.1-A). (2) No hay endpoint de cupo. (3) 0 respuestas 429 capturadas (§12.1-E). (4) Radio de impacto: una GET
    es de solo lectura — reintentarla no crea nada; lo peor es una lectura más contra un cupo ya agotado, acotada a 1
    por operación y siempre dentro del deadline (el error final sigue siendo el de hoy: «no se pudo verificar», nunca
    «ausente»).

- [x] **10.9 — El navegador deja de reintentar `requests_limit` en la emisión**
  - Modelo: **Sonnet** — UI.
  - Archivos: `src/app/page.tsx`, `errorTranslator.ts` (opción para excluir códigos).
  - Cambio: §12.2-C, navegador.
  - Aceptación: test de que un 429 de `/api/invoices` se muestra sin reintento; la NC total no cambia.
  - Commit: `fix(ui): stop client retries of rate-limited emissions`
  - Depende de: 10.7.
  - **Hecho:** `RetryOptions.nonRetryableCodes` en `retryWithBackoff`; `page.tsx` (emisión de factura) pasa
    `["requests_limit"]` ⇒ un 429 se muestra sin reintento del navegador (el servidor ya reintentó, 10.7). Otros
    códigos reintentables (`service_unavailable`) siguen igual. La NC total (`page.tsx:313`) no cambia. Test nuevo en
    `errorTranslator.test.ts`.

- [x] **10.10 — Ítem sin mapear bloqueado en el mapper** — `a94012b`, 3.404 tests / 130 archivos
  - Modelo: **Opus** — impuestos del documento DIAN. `/code-review high`.
  - Archivos: `provetToSiigo.ts`, `consultationQueue.ts` (propagar el error), `QuickEditDrawer.tsx` (mensaje).
  - Cambio: §12.2-D.1. **§1B:** guard nuevo.
  - Aceptación: ítem sin mapeo, mapeo a producto ausente del catálogo y respaldo no resoluble ⇒ `UnmappedItemError` con
    los nombres; ítem mapeado sin impuestos (exento) pasa con `taxes` omitido como hoy.
  - Commit: `fix(invoices): block unmapped items before Siigo`
  - Depende de: —.
  - **Hecho:** `UnmappedItemError(items: { name, code, reason }[])`, `reason` ∈ `no_mapping` (sin entrada o mapeado a
    `null`), `product_not_in_catalog`, `fallback_not_in_catalog` (el código de respaldo es código **Siigo** y debe
    coincidir con **exactamente un** producto del catálogo; duplicado = desconocido). Fuera `?? item.code`: cada línea
    sale con `product.code` y, si el producto tiene `taxes`, con sus ids; sin `taxes` (exento) se omite como antes. Se
    lanza tras `EmptyConsultationError` y con **todas** las líneas a la vez. `MissingGiftTaxBaseError` pierde
    `no_mapped_product` (inalcanzable). `findUnmappedItems` (pura, misma función que usa el mapper) alimenta el drawer:
    aviso con nombres y botón deshabilitado **antes** de enviar (`page.tsx` la calcula; una consulta sin líneas y $0 no
    la usa, es `EmptyConsultationError`). `consultationQueue.ts` sin cambios: `buildInvoicePayloadFromQuickEdit` ya
    propaga sin `catch`. Traductor: `unmapped_item` con el mensaje tal cual. **Fuera del plan, por `/code-review`:**
    `readProducts` (`emissionOptionsStorage.ts`) caía a `mockSiigoProducts` en un dispositivo sin sincronizar, lo que
    dejaba pasar el guard contra fixtures (respaldo = código de un mock ⇒ línea sin IVA); ahora `[]`. Fixtures de tests
    que emitían ítems sin mapear: `identityItemCatalog` (`mocks/siigo.ts`); dos tests que fijaban el comportamiento
    viejo («conserva el código de Provet», «omite taxes sin producto») pasan a esperar `UnmappedItemError`.
  - **§1B (por escrito):** (1) Documentado: Siigo no aplica impuestos sin `items.taxes` (`EVIDENCIA_APIS.md §1.7`
    [OBS]); un código desconocido ⇒ 400. (2) Nativo: el `code` y los `taxes` del producto del catálogo de Siigo son la
    fuente; no se inventa nada. (3) Datos reales: catálogo de producción **no medido** (B11, página 1); una cuenta con
    ítems sin mapear verá el bloqueo en cada consulta afectada hasta mapearlos — es el comportamiento buscado. (4) Radio de
    impacto: un dispositivo que nunca sincronizó el catálogo de Siigo ya **no** puede emitir (antes emitía con códigos de
    Provet y sin IVA); el mensaje indica Ajustes → Mapeo. Capa de navegador (UX): un POST directo o una pestaña con el
    bundle viejo siguen pasando — lo cierra **10.12**.
  - **`/code-review high`:** 8 hallazgos. Arreglados: semilla de mocks en `readProducts`; acople por índice
    líneas↔productos (ahora pares); aviso del drawer en una consulta $0 sin líneas; comentario falso en
    `partialCreditNote.ts`. No arreglados: NC parcial con `?? line.itemCode` (fuera de alcance por §12.2-D, → §H);
    producto gravado sin `taxes` en la caché y POST directo (→ 10.11/10.12, instantánea + guard de servidor); respaldo
    sensible a mayúsculas y sin pasar por el mapeo (es código Siigo por diseño; el error lo nombra); join
    mapeo↔catálogo repetido en `catalogMapping.ts`/`partialCreditNote.ts` (se unifica con 10.11/10.12).

- [x] **10.11 — Instantánea de código e impuestos en el mapeo + respaldo en BD**
  - Modelo: **Opus** — fuente del guard fiscal del servidor.
  - Archivos: `catalogMapping.ts`, `settings/mapping/page.tsx`, `useEmissionOptions.ts`.
  - Cambio: §12.2-D.2 (campos opcionales `siigoProductCode`, `siigoTaxIds`; entrada `__fallback__`; migración de
    `localStorage` → mapeo al guardar). Sin DDL (verificar antes que `items` es JSON: `catalog-mapping/route.ts:117`).
  - Aceptación: guardar escribe la instantánea; `reconcileMapping` la refresca al sincronizar; filas viejas siguen
    parseando.
  - Commit: `feat(mapping): snapshot Siigo product code and taxes per mapped item`
  - Depende de: 10.10.
  - **Hecho (2026-10-12).** `itemMappingSchema` gana `siigoProductCode`/`siigoTaxIds` opcionales (`[]` = producto sin
    impuestos; ausente = sin instantánea). **Sin DDL:** `items` es JSON — la ruta lo escribe con `JSON.stringify` y el GET
    lo valida como array sin parsear (`catalog-mapping/route.ts:115-127`, `:37`); con una columna de texto el GET daría
    503 siempre. `snapshotMapping` (puro) la escribe al **Guardar**; `reconcileMapping` la **refresca** desde el catálogo
    al sincronizar. Respaldo: entrada `provetCode: "__fallback__"` con `siigoProductCode`; `siigoProductId`/`siigoTaxIds`
    solo si el código resuelve a **un** producto. Respaldo vacío ⇒ entrada sin código («ninguno»), para que la clave
    `localStorage` legacy de otro dispositivo no lo resucite; `fallbackCodeOf` → código | `null` | `undefined` (mapeo
    previo a 10.11, único caso en que se lee la clave legacy). Migración: Ajustes muestra el código legacy, marca
    «Pendiente de guardar» y al guardar lo escribe en el mapeo y borra la clave. `useEmissionOptions` prefiere el mapeo.
    Ajustes ya **no** siembra `mockSiigoProducts` (la instantánea saldría de fixtures); sin catálogo en caché no se
    reconcilia al cargar (con `[]` anulaba todos los ids y el siguiente Guardar lo persistía). Tests:
    `catalogMappingSnapshot.test.ts` (filas viejas, escritura, refresco, respaldo, migración/borrado).
  - **`/code-review high`:** 10 hallazgos. Arreglados: respaldo borrado resucitado por la clave legacy; 409 que dejaba
    el respaldo local obsoleto y lo reescribía; reconcile al cargar con catálogo vacío; `maxLength` 50 en el campo;
    `setItemMapping` arrastraba la instantánea del producto anterior; `readProducts` reutilizado; `prodIds` duplicado.
    No arreglados: entrada reservada vs. campo propio (lo fija §12.2-D.2, sin DDL); `defaultItemMapping` sin llamador
    en la app (fuera de alcance). **Riesgo aceptado (→ 10.12/§H):** la instantánea es tan fresca como el catálogo en
    caché del dispositivo que guarda; un dispositivo con caché vieja que guarda puede devolver impuestos anteriores. El
    guard de 10.12 garantiza payload ≡ mapeo guardado, no ≡ configuración actual de Siigo; la frescura depende de
    «Sincronizar» antes de «Guardar». Commit `48d2212`.

- [x] **10.12 — Guard de servidor de código e impuestos por ítem** — `6220878`, 3.447 tests / 132 archivos
  - Modelo: **Opus** — guard fiscal no evadible. `/code-review high`.
  - Archivos: `src/mappers/payloadItemGuard.ts` (nuevo, puro) + test, `invoices/route.ts`.
  - Cambio: §12.2-D.2, ruta (una sola consulta a `catalog_mapping` para pagos e ítems). **§1B.**
  - Aceptación: código fuera de la instantánea ⇒ 400 `unmapped_item` sin claim; impuestos distintos ⇒ 400
    `item_taxes_mismatch`; mapeo sin instantánea ⇒ 400 con instrucción; regalo válido pasa.
  - Commit: `fix(invoices): verify item codes and taxes against the saved mapping`
  - Depende de: 10.11.
  - **Hecho (2026-10-12).** `checkPayloadItems(items, mapping | null)` (puro): índice código Siigo → conjuntos de
    `siigoTaxIds` de la instantánea, solo de filas con producto mapeado + la entrada `__fallback__` (una fila con
    `siigoProductId: null` no aporta aunque arrastre instantánea). Cada línea: código ∈ índice, si no ⇒ `unmapped_item`
    con los nombres; el código debe tener **exactamente un** conjunto de impuestos (ninguno = respaldo guardado sin
    resolver; dos distintos = mapeo contradictorio) si no ⇒ `unmapped_item` «guarde de nuevo»; `taxes` como conjunto
    (sin repetidos; omitido = `[]`) = el de la instantánea, si no ⇒ `item_taxes_mismatch` con enviados vs. mapeo. Un
    respaldo sin impuestos **no** anula una fila ordinaria del mismo código que sí los tiene. Mapeo previo a 10.11 (sin
    `__fallback__` o fila mapeada sin `siigoProductCode`) ⇒ el mensaje de código ausente pasa a «se guardó sin los
    códigos e impuestos de Siigo… un administrador debe Sincronizar y Guardar» (Ajustes/PUT son solo admin, `proxy.ts`).
    Ruta: `readPaymentMappings` → `readCatalogMapping` (`SELECT payments, items`, **una** consulta); `items` ilegible ⇒
    `null` ⇒ bloquea (al revés que `payments`, que nunca bloquea); sin fila ⇒ `[]` ⇒ todo sin mapear. Corre tras
    C-12/C-18/C-19 y antes de `getSiigoAccessToken` y del claim ⇒ 400 sin claim ni Siigo. Fallo de BD sigue siendo 503
    `database_unavailable`; la clase pasa a `CatalogMappingUnavailableError` (log `[invoices]`, ya no `[history]`).
    `auditEvent.ts`: `unmapped_item` e `item_taxes_mismatch` a 400 ⇒ `blocked` (sin eso el audit los marcaba
    `uncertain`). Regalos: mismo guard (test puro); en la ruta no llegan a él — ver §H «regalo ⇒ `total_mismatch`».
    Tests: `payloadItemGuard.test.ts` (16), ruta +6 ×2 (una consulta; código ajeno; impuestos distintos/iguales; mapeo
    viejo; `items` corrupto/NULL). Fixture de la ruta: `snapshotItems()` en `resetDb`. Mutación: sin el `return` del
    guard fallan 8 tests de la ruta. 1 fallo intermitente en la suite completa en
    `queueStateStore.test.ts` (presupuesto de 5 s, archivo no tocado); 3 corridas aisladas + suite completa en verde.
  - **§1B (por escrito):** (1) Documentado: Siigo no aplica impuestos sin `items.taxes` (`EVIDENCIA_APIS.md §1.7`
    [OBS]); el `code` debe existir en Siigo (400 si no). (2) Nativo: no hay endpoint que diga «estos impuestos son los
    del producto» sin un `GET /v1/products` por emisión; la instantánea de 10.11 es la fuente (0 peticiones extra).
    (3) Datos reales: catálogo de producción **no medido**; mapeos de producción guardados antes de 10.11 **no tienen
    instantánea** ⇒ tras desplegar, **toda** emisión da 400 hasta que un administrador sincronice y guarde el mapeo
    (comportamiento buscado por §12.2-D.2, es fail-closed). (4) Radio de impacto: falso positivo = factura bloqueada
    con 400 antes del claim (reintentable tras corregir el mapeo; no deja la consulta en `unknown`). Garantía: payload ≡
    mapeo guardado, **no** ≡ configuración actual de Siigo (riesgo aceptado en 10.11).
  - **`/code-review high`:** 9 hallazgos. Arreglados: códigos nuevos sin fila en `INVOICE_EMIT_CODE_OUTCOMES`
    (audit `uncertain`); respaldo sin resolver que bloqueaba una fila ordinaria del mismo código; fila desmapeada con
    instantánea residual que seguía autorizando su código; mensaje que pedía a cualquiera ir a Ajustes (es solo admin);
    nombre/log del error de BD. No arreglados → §H: intercambio de códigos entre productos mapeados (el guard es por
    conjunto de códigos, como fija §12.2-D.2); despliegue que bloquea hasta re-guardar; 400 antes del 409 de claim en
    un reintento con mapeo cambiado; guard tras las lecturas de Provet; parseo de `payments` duplicado con
    `invoiceHistoryRepair.readPaymentMappings` (preexistente, no cambia aquí).

- [x] **10.13 — `mail.send` ligado a `stamp.send` y al contacto** — `4b1b570`, 3.457 tests / 132 archivos
  - Modelo: **Opus** — cambia el payload DIAN y un guard de servidor.
  - Archivos: `provetToSiigo.ts`, `creditNoteFromSiigo.ts`, `partialCreditNote.ts` (+ `schemas/siigo.ts` refine).
  - Cambio: §12.2-E. **§1B.**
  - Aceptación: sandbox ⇒ `mail.send: false`; producción con correo ⇒ `true`; sin contacto ⇒ `false`; POST con
    `mail.send: true` y `stamp.send: false` ⇒ 400 antes del claim.
  - Commit: `fix(siigo): send the customer email only for stamped documents with a contact`
  - Depende de: —.
  - **Hecho (2026-10-12).** `schemas/siigo.ts`: `mailSendFor(stampSend, hasContact)` (regla única) +
    `customerHasContact(customer)` (`contacts.length ≥ 1`, compartido por mapper y servidor). Factura:
    `mail.send = mailSendFor(stamp.send, customerHasContact(customer))` (antes `true` fijo).
    `siigoInvoicePayloadSchema.superRefine`: `mail.send ⇒ stamp.send ∧ contacto`, issue en `["mail","send"]`; va dentro de
    `invoiceRequestSchema` ⇒ 400 `invalid_payload` antes de Provet, del token Siigo y del claim. `mail.send: false`
    siempre pasa. **NC (decisión de Jean, 2026-10-12, en esta sesión):** el payload de NC no lleva `customer` y ni el
    `GET /v1/invoices/{id}` (`customer` = id/identificación, §1.13) ni el historial del servidor dan contactos sin una
    consulta nueva ⇒ el contacto se **hereda** de la factura que emitió la app (el formulario exige correo desde T9):
    `CREDIT_NOTE_CUSTOMER_HAS_CONTACT = true`, `mail.send = mailSendFor(true, …)` en `creditNoteFromSiigo.ts` y
    `partialCreditNote.ts` ⇒ comportamiento de NC **sin cambio** (`true`), ahora explícito y con test. **Desvíos:**
    (1) el refine vive en `siigoInvoicePayloadSchema` (lo usan `invoiceRequestSchema` y `submitInvoice`), no se duplicó
    en `invoiceRequestSchema`; (2) `src/mocks/siigo.ts` tenía `stamp:false + mail:true` (justo lo prohibido) ⇒ pasa a
    `mail:false` (3 tests de `auditEvent` lo detectaron); (3) sin refine en el esquema de NC: la ruta parcial ya fuerza
    `stamp.send: true` (`partial-credit-notes/route.ts:151`), así que `mail ⇒ stamp` se cumple y el contacto no es
    verificable (→ §H). Tests: `siigo.test.ts` +5 (tabla de `mailSendFor`, acepta/rechaza), `provetToSiigo.test.ts`
    (sandbox ⇒ `false`; producción sin correo ⇒ `false` y pasa el esquema), ruta +2 ×2 (`stamp:false + mail:true` y
    sin contacto ⇒ 400 sin claim, sin Provet, sin Siigo), NC ×2 fijan `mail.send: true`. RED confirmado (6 fallos).
    Mutación: sin el `superRefine` fallan 4 tests de la ruta.
  - **§1B (por escrito):** (1) Documentado: `mail.send` opcional, por defecto `false` (`API_SIIGO_REFERENCIA_COMPLETA.md`
    §3.1); `customer_settings` = «el tercero relacionado no tiene contactos creados» (`…REFERENCIA…:1024`,
    `EVIDENCIA_APIS.md` §1.11). Que Siigo **envíe** un correo de un documento sin timbre: **no medido** (nunca se ha
    emitido con `mail.send: true`); el guard no depende de ello — un documento sin validez DIAN no se le manda al
    cliente por regla propia. (2) Nativo: no hay campo que diga «este tercero tiene contactos» sin `GET /v1/customers`
    (descartado: petición extra bajo deadline). (3) Datos reales: el flujo normal (drawer, correo obligatorio) siempre
    trae contacto; producción ⇒ `mail:true`, sandbox ⇒ `false`. Solo un POST directo o un **bundle viejo en caché en
    modo sandbox** (envía `stamp:false + mail:true`) cae en el 400. (4) Radio de impacto: falso positivo = 400 antes del
    claim, nada creado, reintentable recargando la página; no bloquea producción con el bundle nuevo ni viejo
    (viejo en producción manda `stamp:true + mail:true + contacts` ⇒ pasa).
  - **`/code-review high`:** 9 hallazgos. Arreglado: la prueba «tiene contacto» estaba duplicada en mapper y refine ⇒
    `customerHasContact`. No arreglados: rechazar en vez de calcular `mail.send` en el servidor (la aceptación pide 400);
    bundle viejo en sandbox ⇒ 400 hasta recargar (riesgo de despliegue aceptado, abajo); mensajes del refine en inglés
    (como el resto del esquema; textos → 10.19); constante `true` que «oculta» el condicional (se mantiene: nombra el
    supuesto y es localizable con grep). → §H: NC de una factura sin contacto, rama X, NC parcial sin chequeo de
    servidor, `toCreditNotePayload` muerto.

- [x] **10.14 — (condicional, pregunta 6) `stamp.send` igual al modo de BD** — `fdfe8cf`, 3.475 tests / 132 archivos
  - Modelo: **Opus** — decide si un documento va a la DIAN.
  - Archivos: `invoices/route.ts`, lector del modo (`credentials_config`).
  - Cambio: §12.1-D: el servidor lee el modo y rechaza un `stamp.send` distinto (400 antes del claim). Si Jean dice no,
    se cierra sin código y queda en §H.
  - Commit: `fix(invoices): enforce the stored emission mode on stamp.send`
  - Depende de: 10.13.
  - **Hecho (2026-10-12).** Pregunta 6 = **sí** (§12.5). `src/services/emissionModeStore.ts` (nuevo):
    `readCredentialsConfig()` ⇒ `absent | ok | corrupt` (mismo esquema `credentialsConfigSchema` y mismas reglas que
    `GET /api/emission-mode`: sin fila = sandbox, fila inválida = desconocido, fallo de query = throw) +
    `storedEmissionMode()`. Ruta: **primer** chequeo tras `invoiceRequestSchema.parse` (una query local, antes de Provet,
    del token Siigo y del claim): `payload.stamp.send !== stampSendFor(modo)` ⇒ 400 `emission_mode_mismatch` con el modo
    configurado e instrucción «Recargue la página»; fila corrupta ⇒ 503 `config_corrupt`; query caída ⇒ 503
    `database_unavailable`. **Rechaza, no reescribe**: el drawer, el historial (`stamp_requested`) y el documento nunca
    divergen del modo que la recepcionista vio. `auditEvent.ts`: `emission_mode_mismatch` (400) y `config_corrupt` (503)
    ⇒ `blocked`. `errorTranslator.ts`: ambos códigos pasan el mensaje del servidor (sin eso el banner decía «Verifique
    los datos» y la instrucción de recargar quedaba en el `detail`). Tests: ruta +7 ×2 (producción + `stamp:false`;
    sandbox + `stamp:true` con y sin correo; sin fila = sandbox; producción + `stamp:true` emite y la fila `invoices`
    guarda `stamp_requested = true`; una sola lectura, antes de Provet; BD caída; fila corrupta ×2), traductor +2.
    Fixture de la ruta: `db.config` (sandbox, como los payloads del mock). Mutación: sin el `if` del guard fallan 6
    tests; sin el bloqueo de fila corrupta, 2. **Desvío:** 4 archivos de código (+`errorTranslator.ts`, una línea por
    código; el límite §0 es 1–3) — sin él el guard funciona pero el usuario no ve la acción correcta.
  - **§1B (por escrito):** (1) Documentado: `stamp.send` decide si Siigo envía el documento a la DIAN
    (`API_SIIGO_REFERENCIA_COMPLETA.md` §3.1); el modo de la cuenta es dato propio (`credentials_config`), no de Siigo.
    (2) Nativo: Siigo no expone «esta cuenta timbra» por API; la fuente es la BD que ya consulta `GET /api/emission-mode`.
    (3) Datos reales: el drawer confirmado en la sesión envía `stampSendFor(modo del servidor)` ⇒ coincide siempre;
    solo diverge una pestaña con el modo en caché (`cached_production` con servidor caído, o un admin que cambió el
    modo con la pestaña abierta) o un POST directo. (4) Radio de impacto: falso positivo = 400 antes del claim y de
    Provet, nada creado, se resuelve recargando; BD caída o fila corrupta ⇒ 503 (antes: con la BD caída el drawer ya se
    bloqueaba salvo `cached_production`, que ahora tampoco emite — fail-closed buscado).
  - **`/code-review high`:** 8 hallazgos. Arreglados: traducción genérica que ocultaba «Recargue» (#1); log de fila
    corrupta sin detalle (#3); `dbError === null` como señal de «corrupta» ⇒ `kind: "database" | "corrupt"` (#4); el
    test de producción no miraba `stamp_requested` (#7). No arreglados → §H: `refreshMode()` del navegador ante el 400
    (#2, `page.tsx` fuera de alcance); lector triplicado (#5); query sin deadline (#6); una ida extra a BD por emisión
    (#8).

- [x] **10.15 — Fórmula de Siigo como función pura + vectores**
  - Modelo: **Sonnet** — código nuevo aislado, sin efecto en la emisión.
  - Archivos: `src/mappers/siigoRounding.ts` (nuevo) + test.
  - Cambio: §12.2-F.1, con los vectores de B8.
  - Commit: `test(siigo): pin Siigo's documented line-total rounding`
  - **Hecho:** `siigoLineTotal(q, unitNet, discount, ratePercent)` → `{base, iva, total}` (`API_SIIGO_REFERENCIA_COMPLETA.md` §3.1, cada paso a 2 decimales). Sin llamadores. 7 vectores: ejemplo oficial 1130,50; 119 al 19 % = 119; **35.000 al 19 % = 34.999,99** (red y neto a 6 decimales); **58.000 al 5 % = 58.000,01**; regalo = 0; descuento. Confirma la simulación de B8 sobre la fórmula; lo que hace Siigo de verdad lo mide 10.16.
  - Depende de: —.

- [x] **10.16 — 👤 Sonda de redondeo en sandbox y decisión R1/R2/R3** — **R1**
  - Modelo: **Opus** — decide montos del documento DIAN.
  - Archivos: `scripts/probar-t10-redondeo.ts` (nuevo, `stamp.send: false`, imprime solo importes de prueba y claves),
    `EVIDENCIA_APIS.md` (§1.16), este informe.
  - Cambio: §12.2-F.2–3. **Escritura en sandbox: solo con autorización explícita de Jean** (pregunta 3); sin ella, R3.
    **Variante autorizada por Jean (2026-10-07): 4 facturas en sandbox en total** (2 con `taxed_price` + 2 así; cupo: ≤ 1 `/auth` + 4 POST + 4 GET): los mismos 2 importes enviados como
    `price` **neto con 6 decimales** (`items.price` admite 6, `API_SIIGO_REFERENCIA_COMPLETA.md:378`; la app hoy
    redondea a 2 y envía `taxed_price`, `provetToSiigo.ts:291`): 35.000 / 1,19 = 29.411,764706. Si Siigo calcula el
    IVA sobre la base sin redondear (5.588,235 → 5.588,24) el total da 35.000,00 exacto y R2 no requiere tolerancia.
    Ruta alternativa si ninguna variante cuadra: línea de ajuste de ±0,01 exenta — **no** sin aval de la contadora.
  - Commit: `docs: record Siigo rounding probe (T10)`
  - Depende de: 10.15.
  - **Parcial (2026-10-12):** `scripts/probar-t10-redondeo.ts` escrito con la variante autorizada (A1/A2 al 19 %,
    B1/B2 al 5 %), cupo impuesto en código (lanza antes de la 10.ª petición, sin reintentos: un 5xx puede haber
    creado la factura, `EVIDENCIA_APIS.md` §1.5) y sin GET de catálogos (ids por argumento). Un tercero inventado por
    factura para no chocar con el 409 de duplicado. Verificado: guardas sin credenciales/producción salen sin
    peticiones; contra `fetch` simulado usa 8–9 peticiones y no imprime token ni tercero. **No ejecutado:** la sesión
    no tenía credenciales de Siigo ⇒ **rama R3 provisional**, B8 abierto, 10.17 bloqueada. `EVIDENCIA_APIS.md` §1.16
    con predicciones y lectura. Falta 👤: Jean corre la sonda y pega la salida; con ella se decide R1/R2 y se cierra.
  - **Hecho (2026-10-12): rama R1.** Jean la corrió dos veces. 1.ª (tipo 27860): 4 × 400 `already_exists: The number
    already exists: -1` (consecutivo roto del comprobante en el sandbox compartido; nada creado). 2.ª (tipo 26562,
    autorizada por Jean): 4 × 201, **A1/A2 = 35.000 y B1/B2 = 58.000 exactos**. Siigo guarda `price` = `taxed_price`
    / (1 + t) a 6 decimales y calcula el IVA sobre la base sin redondear ⇒ **la app no cambia**, B8 cerrado en sandbox.
    La fórmula documentada (y `siigoRounding.ts`, 10.15) **no** coincide con lo observado → §H. Detalle en
    `EVIDENCIA_APIS.md` §1.16. Pendiente: confirmarlo en la primera emisión real (P-1); no probados `quantity` > 1,
    descuentos ni varias líneas. Hallazgo colateral (§1.16): `already_exists` llegó **sin** documento creado.

- [x] **10.17 — (condicional, R2) Cuadre con la fórmula de Siigo** — **cerrada sin código (R1, 10.16)**
  - Modelo: **Opus** — montos. `/code-review high`.
  - Archivos: `provetToSiigo.ts`, `invoices/route.ts` (tolerancia C-12), `consultationQueue.ts`.
  - Cambio: según la decisión de la pregunta 4. Si R1/R3, se cierra sin código.
  - Commit: `fix(invoices): match Siigo's per-line rounding`
  - Depende de: 10.16.

- [x] **10.18 — Catálogos: cuerpo leído con error tipado + paginación** — 3.488 tests
  - Modelo: **Sonnet**.
  - Archivos: `siigoCatalogs.ts` (+ test).
  - Cambio: B10 (timeout de cuerpo ⇒ `request_timeout`; no-JSON/forma ⇒ `invalid_payload`) y B11 (`page_size=100`,
    páginas hasta `total_results`, tope 10 páginas ⇒ error explícito si se trunca; cada página respeta 10.6).
  - Aceptación: tests de cuerpo cortado, no-JSON, 3 páginas, truncado.
  - Commit: `fix(catalogs): type Siigo catalog body errors and page through products`
  - Depende de: 10.6.
  - **Hecho:** `getFromSiigo` lee el cuerpo con `try/catch` (`TimeoutError`/`AbortError` ⇒ `request_timeout`; no-JSON o forma
    inválida ⇒ `invalid_payload`, nunca `SyntaxError`/`ZodError` crudo). `getAllPages` (productos y usuarios):
    `?page=N&page_size=100` hasta `total_results` (sin él, hasta una página corta); tras 10 páginas con registros
    pendientes ⇒ `SiigoApiError("catalog_truncated")` (código nuevo, sin texto propio en `errorTranslator`: 10.19).
    «Respeta 10.6»: cada página conserva `status`/`Retry-After` del 429, pero **no duerme** (los catálogos no tienen
    `Deadline`; el helper exige uno, igual que `withRateLimitWait`); la sincronización falla y se repite.

- [x] **10.19 — Textos de error** — 3.490 tests / 133 archivos
  - Modelo: **Sonnet** — UI/textos.
  - Archivos: `errorTranslator.ts` (+ test).
  - Cambio: §12.2-H. Cierra §H (1.10) «texto de `emission_time_budget_exhausted`».
  - Commit: `fix(errors): accurate texts for time budget, rounding and Siigo contract codes`
  - Depende de: 10.2, 10.5, 10.7, 10.12 (10.2 produce `siigo_base_url_conflict`; 10.10 `unmapped_item`, vía 10.12).
  - **Hecho (2026-10-12).** `errorTranslator.ts`: `emission_time_budget_exhausted` con el texto de §12.2-H (válido para
    los 3 casos; el detalle dice si la factura existe); `invalid_total_payments` ⇒ «diferencia de redondeo… avise al
    administrador», `quickAction: "none"` (sin `edit_payments`); `requests_limit` sin «reintento automático»
    (`quickAction: "none"`, `retryable` sigue `true` para `isRetryable`; `page.tsx` ya lo excluye con `nonRetryableCodes`).
    Entradas nuevas: `unmapped_item`, `item_taxes_mismatch`, `invalid_partner_id`, `header_required`,
    `siigo_base_url_conflict` y `catalog_truncated` (código de 10.18). `SiigoConfigError` (no hereda de `SiigoApiError`)
    ahora se traduce en vez de caer en el texto por defecto. Tests: +3 y 3 ajustados. `header_required` no lo produce
    ningún código del repo: es el código que devolvería Siigo; texto supuesto, sin respuesta real medida.

- [x] **10.20 — 👤 Decisión documentada: pago mixto, retenciones, medio de pago de Provet**
  - Modelo: **Sonnet** — documentación de una decisión ya tomada por Jean.
  - Archivos: `01_PROJECT_REQUIREMENTS.md §1.2.1`, `PROJECT_STATE.md` (H-17), este informe.
  - Cambio: registrar las respuestas 2 y 5 de §12.5 con fecha; si alguna es «sí», abrir tarea nueva (no se implementa
    en T10).
  - Commit: `docs: record payment, retention and payment-source decisions (T10)`
  - Depende de: respuestas de Jean.
  - **Hecho (2026-10-12).** Solo documentación; sin código ni tests. Respuestas de Jean del 2026-10-07 (§12.5), todas
    en el sentido del valor por defecto ⇒ **ninguna tarea nueva**: (2) pago mixto **no** en T10, se factura en Siigo
    Nube; (5) retenciones **no** se envían (sin respuesta de Jean ⇒ por defecto) y el medio de pago sigue saliendo de la
    recepcionista (la divergencia con el `payment_type` de Provet queda aceptada). Registrado en
    `01_PROJECT_REQUIREMENTS.md §1.2.1` (sustituye el «Open, not decided») y en `PROJECT_STATE.md` H-17. Las
    retenciones no estaban confirmadas por la clínica: si aparece un cliente agente retenedor, se abre tarea nueva.

- [x] **10.21 — Cierre de T10**
  - Modelo: **Sonnet** — documentación.
  - Cambio: comprobar B1–B13 y el objetivo de §2 contra el código; §R; `PROJECT_STATE.md` (F10, Partner-Id, H-17);
    abrir en §H lo que quede.
  - Commit: `docs: close task 10 (Siigo contract)`
  - **Hecho (2026-10-12).** Solo documentación: §12.6, fila en §R, `PROJECT_STATE.md` y §H. T10 cerrada **con excepciones**.
    Gates: `tsc` 0, 133 archivos / 3.490 tests (`next build` no se corrió: sin cambios de código).

**Microtareas de seguimiento de T10 (añadidas el 2026-10-12, tras 10.21; Jean pidió hacerlas antes de pasar a T8).** Cierran
los abiertos de §12.6 que se pueden resolver con código o con una medición. Cada commit deja los 3 gates en verde. Orden:
10.22 → 10.23 → 10.24 → 10.26 → 10.25; 10.27 es independiente (requiere a Jean). Al terminarlas se actualiza §12.6 y la fila
de §R (una sola fila «10.22–10.27»).

- [x] **10.22 — El regalo cuenta como 0 en el cuadre de la factura**
  - Modelo: **Opus** — montos del documento DIAN. `/code-review high`.
  - Archivos: `src/app/api/invoices/route.ts` (`assertPayloadMatchesProvetTotal`) + su test.
  - Cambio: hoy toda línea sin `taxed_price` se rechaza (`total_mismatch`), incluida la de obsequio de H-18 (`price: 0` +
    `tax_base`, sin `taxed_price`). Una línea con `price === 0` y sin `taxed_price` suma 0 al cuadre; cualquier otra línea sin
    `taxed_price` se sigue rechazando. **§1B:** rama nueva sobre un guard fiscal — escribir la entrada (el regalo no mueve el
    total, `EVIDENCIA_APIS.md` H-18; riesgo: una línea de `price: 0` que oculte un importe no puede existir, su suma es 0).
  - Aceptación: consulta con una línea de pago y una de regalo ⇒ pasa el cuadre; `price: 0` con `taxed_price` ⇒ como hoy;
    línea con `price > 0` y sin `taxed_price` ⇒ sigue rechazada; el total de Provet distinto de la suma ⇒ sigue rechazado.
    Mutación: sin el filtro del regalo falla el primer caso. Cierra §H «(10.12) Consulta con regalo ⇒ `total_mismatch`».
  - Commit: `fix(invoices): count gift lines as zero in the Provet total check`
  - Depende de: —.
  - **Hecho (2026-10-12).** `assertPayloadMatchesProvetTotal` excluye del rechazo la línea sin `taxed_price` con
    `price === 0` **y** `taxpayer === "Company"` (suma 0); cualquier otra línea sin `taxed_price` sigue ⇒ `total_mismatch`.
    **Desvío:** se exige además `taxpayer: "Company"` (hallazgo #1 del `/code-review high`): con `"Customer"` el IVA del regalo
    lo paga el cliente y la línea sí movería lo cobrado; el mapper solo emite `"Company"` (`provetToSiigo.ts`), así que no
    bloquea nada legítimo. **§1B:** (1) documentado: `API_SIIGO_REFERENCIA_COMPLETA.md §3.8` (obsequio = `price: 0` +
    `tax_base` + `taxpayer`); (2) campo nativo: es el mecanismo documentado, no un sustituto; (3) existe en los datos: 10
    consultas del tenant con fila `sum_total: 0` (H-18, `PROJECT_STATE.md`), no es artefacto de §3 de `PROTOCOLO_HALLAZGOS.md`;
    (4) si dispara mal: la rama **relaja** el guard solo para `price` exactamente 0 a cargo de la empresa, que no puede ocultar
    un importe cobrado; el peor caso es declarar un obsequio no facturado en Provet (abierto en §H). Tests: +5 casos ×2 modos
    del escritor de auditoría (pago + regalo ⇒ 200; total de Provet distinto ⇒ `total_mismatch`; `price > 0` sin `taxed_price`
    ⇒ rechazado; regalo con `taxpayer: "Customer"` ⇒ rechazado; `price: 0` + `taxed_price` ⇒ `invalid_payload`, como hoy).
    Mutación: sin el filtro fallan pago+regalo y total distinto; sin la condición de `taxpayer` falla el caso `"Customer"`.
    `/code-review high`: 7 hallazgos — #1 aplicado; #2–#6 → §H; #7 (unificar `isGiftLine` con los `.refine` de `siigo.ts`)
    descartado: los tres predicados expresan reglas distintas. Gates: `tsc` 0, 133 archivos / 3.500 tests, `next build` exit 0. Commit `695638d`.

- [x] **10.23 — Guard de código e impuestos en la NC parcial**
  - Modelo: **Opus** — impuestos de un documento DIAN, claim de NC. `/code-review high`.
  - Archivos: `src/app/api/partial-credit-notes/route.ts`, `src/mappers/payloadItemGuard.ts` (aceptar el tipo de ítem de la NC)
    + tests.
  - Cambio: la ruta lee `catalog_mapping` (una sola consulta, como `readCatalogMapping` de la factura) y llama a
    `checkPayloadItems` **antes del claim** y de Siigo ⇒ 400 `unmapped_item` / `item_taxes_mismatch`. Tipar el guard por lo que
    usa (`code`, `taxes`, `description`) y no por `SiigoInvoicePayload`. `items` ilegible ⇒ bloquea (como en la factura); fallo de
    BD ⇒ 503 `database_unavailable`. Códigos nuevos ya están en `auditEvent.ts` (400 ⇒ `blocked`). **§1B.**
  - Aceptación: NC parcial con código fuera de la instantánea ⇒ 400 sin claim ni Siigo; impuestos distintos ⇒ 400; mapeo
    previo a 10.11 ⇒ 400 con la instrucción de Sincronizar y Guardar; ítems válidos ⇒ emite como hoy. Mutación: sin el `return`
    del guard fallan los casos 400. Cierra §H «(plan T10) NC parcial sin guard de ítems».
  - Commit: `fix(credit-notes): verify partial credit note items against the saved mapping`
  - Depende de: —.
  - **Hecho (2026-10-12).** `partial-credit-notes/route.ts` lee `catalog_mapping.items` (una consulta, `readItemMapping`:
    ilegible ⇒ `null` ⇒ bloquea; sin fila ⇒ `[]`) y llama a `checkPayloadItems` ⇒ 400 `unmapped_item`/`item_taxes_mismatch`;
    fallo de BD ⇒ 503 `database_unavailable`. `payloadItemGuard.ts` tipado por lo que lee (`code`, `description`, `taxes`).
    **Desvíos:** (a) el plan decía que los códigos ya estaban en `auditEvent.ts`: solo en las reglas de la **factura**; en
    `PARTIAL_CREDIT_NOTE_EMIT_RULES` un 400 `unmapped_item` salía `failed` y el 503 `uncertain` ⇒ añadidos como `blocked`
    (tercer archivo de código). (b) El guard corre **antes de Provet**, no solo antes del claim: un rechazo no gasta lecturas
    de Provet. (c) Los mensajes del guard decían «recargue la consulta»; ahora «la consulta o la cola de notas crédito»
    (hallazgo #6). (d) El test de 4.4 que enumera las consultas a BD incluye la lectura del mapeo (antes de `BEGIN`).
    **§1B:** (1) documentado: Siigo no aplica impuesto sin `items.taxes` (`EVIDENCIA_APIS.md §1.7`, citado en el guard); el
    guard es el de 10.12 reutilizado, no una defensa nueva. (2) Campo nativo: Siigo no valida un payload contra el mapeo de la
    app; no hay sustituto nativo. (3) Existe en los datos: el navegador arma los ítems con el mismo mapeo
    (`toPartialCreditNotePayload`, `partialCreditNote.ts:269-283`) y una línea sin mapear sale con el código de Provet y sin
    `taxes`: forma real, no artefacto del tenant demo. (4) Si dispara mal: 400 antes de Provet, claim y Siigo (nada creado ni
    retenido); se recupera mapeando el ítem / Sincronizar + Guardar. Peor caso: una factura emitida con un ítem luego
    desmapeado o sin mapear no admite NC parcial hasta mapearlo (→ §H); sin emisiones de producción aún (P-1 abierto).
    Tests: +9 casos ×2 modos del escritor de auditoría (código fuera de la instantánea, línea sin mapear del navegador,
    impuestos distintos, sin impuestos, mapeo previo a 10.11 ⇒ «Sincronizar… Guardar», `items` ilegible, sin fila ⇒ 400 sin
    Provet/claim/Siigo; BD caída ⇒ 503; válido ⇒ 200 con una sola lectura) + 3 de auditoría (`blocked`). RED: 21 fallos.
    Mutación: sin el `return` del guard fallan 16 (los 7 casos 400 ×2 + 2 de auditoría). `/code-review high`: 7 hallazgos —
    #6 aplicado; #1, #2, #3, #5 → §H; #4 (el navegador toma impuestos del catálogo vivo, el guard de la instantánea)
    descartado: mismo diseño que la factura en 10.12 («payload ≡ mapeo guardado»); #7 (lectura sin deadline) ya en §H
    «(10.14) Lecturas de BD previas al claim sin deadline». Gates: `tsc` 0, 133 archivos / 3.524 tests, `next build` exit 0. Commit `172db1a`.

- [x] **10.24 — Espera ante 429 en NC total y parcial; el navegador deja de reintentar**
  - Modelo: **Opus** — Idempotency-Key, deadline y claim de NC. `/code-review high`.
  - Archivos: `src/services/siigoApi.ts` (mover/generalizar `submitWithRateLimitWait`), `credit-notes/route.ts`,
    `partial-credit-notes/route.ts`, `src/app/page.tsx` (`nonRetryableCodes` en la anulación) + tests.
  - Cambio: el helper de la ruta de factura pasa a `siigoApi.ts` con la función `submit*` como parámetro; la factura lo importa
    (comportamiento idéntico, sus 8 tests de 10.7 siguen verdes sin tocarse). La NC total y la parcial lo usan con su propia
    reserva (la parcial no reconcilia: reserva = `MIN_POST_TIMEOUT_MS`) y **clave nueva** por reintento. Navegador: la
    anulación (`page.tsx:313`) pasa `nonRetryableCodes: ["requests_limit"]`. **§1B:** mismo supuesto heredado que 10.7
    («429 = nada creado», `provablyCreatedNothing`) — citarlo; para la NC el riesgo de duplicar es una NC repetida, que la
    reconciliación de NC detecta (`creditNoteReconciliation.ts`).
  - Aceptación: por ruta, 429 → espera → 201 con clave nueva; 429 ×3 ⇒ claim liberado + 429; 429 sin tiempo ⇒ como hoy; peor
    caso ≤ 280 s con reloj falso; un 500 tras un 429 sigue la reconciliación. Test de `page.tsx`/traductor: un 429 de la
    anulación se muestra sin reintento. Cierra §H «(10.7) NC total y parcial sin espera» y «(plan T10) La NC total reintenta
    `requests_limit`».
  - Commit: `fix(credit-notes): back off on Siigo 429 inside the request budget`
  - Depende de: —.
  - **Hecho (2026-10-12).** `submitWithRateLimitWait` pasa de `invoices/route.ts` a `siigoApi.ts` con `submit(key, timeout)`
    como parámetro y opciones con nombre (`minPostTimeoutMs`, `afterPostReserveMs`, `waits`, `logLabel`,
    `provablyCreatedNothing`). La factura lo envuelve en `submitInvoiceWithRateLimitWait` (mismas reservas y clamp; sus tests de
    10.7 siguen verdes sin tocarse). NC total: reserva = POST corto + reconciliación (`reconcileReserveMs`); NC parcial: reserva
    = POST corto (no reconcilia, `afterPostReserveMs: () => 0`); clave nueva por reintento en ambas. Navegador: la anulación
    pasa `nonRetryableCodes: SERVER_RETRIED_CODES` (`["requests_limit"]`, constante nueva en `errorTranslator.ts`, también
    usada por la factura de 10.9). **Desvíos:** (a) el helper recibe la regla de liberación de la ruta
    (`provablyCreatedNothing`) en vez de copiarla en línea (hallazgo #3 del `/code-review high`): reintento y liberación no
    pueden divergir. (b) La NC parcial expone el timeout del reintento a la rama 504 escribiendo `postTimeoutMs` desde el
    `submit` (cubierto por el test «retry clamped … 504»). **§1B:** mismo supuesto heredado que 10.7, **no medido**: un 429 no
    crea nada (`provablyCreatedNothing`, 4xx ≠ `duplicated_document`/`already_exists`), por eso el último 429 libera el claim.
    Si falla: factura ⇒ marcador en `observations`; NC total ⇒ `creditNoteReconciliation.ts` (una NC por factura); **NC parcial
    ⇒ no se detecta** (no reconcilia; → §H). Ningún 429 de Siigo observado en el tenant. Tests: +7 NC total, +7 NC parcial
    (429 → espera → 200 con clave nueva; 429 ×3 ⇒ 3 POST con claves distintas, claim liberado + 429; sin tiempo ⇒ 1 POST como
    hoy; peor caso dentro del deadline con reloj falso; 500 tras 429 ⇒ reconciliación / `unknown`; reintento recortado que
    vence ⇒ 504; otro 4xx sin espera) + 1 de `retryWithBackoff` con `SERVER_RETRIED_CODES`. Mutación: helper sin espera ⇒ 38
    fallos en `src/app/api`; quitar el predicado de liberación del helper no rompe ningún test (un 429 siempre es
    `requests_limit`: rama inalcanzable hoy, igual que en 10.7). `/code-review high` (8 hallazgos, sin verificador): #3
    aplicado; #1 (NC parcial con clave nueva sin reconciliación) aceptado por diseño del plan — comentario del helper
    corregido, riesgo → §H; #4 (el navegador tampoco reintenta un 429 que el servidor no pudo esperar) es el trade-off de
    10.9 extendido — comentario de `SERVER_RETRIED_CODES` corregido, → §H; #2 (timeout del primer POST sin re-chequear
    `MIN_POST_TIMEOUT_MS` tras el claim) preexistente → §H; #6/#8 (copias de `provablyCreatedNothing`/`MIN_POST_TIMEOUT_MS`/
    `sleep` y bucle 429 duplicado con `RateLimitWait`) → §H; #5 (efecto lateral en `postTimeoutMs`) y #7 (envoltorio
    posicional de la factura) descartados: cubierto por test / el plan exige no tocar los tests de 10.7. Gates: `tsc` 0,
    133 archivos / 3.553 tests (1 fallo intermitente ajeno en `queueStateStore.test.ts`, → §H), `next build` exit 0. Código en `b161756` + commit
    `33ab2d5`.

- [x] **10.26 — Borrar `siigoRounding.ts`**
  - Modelo: **Haiku** — borrado de código sin llamadores, sin lógica.
  - Archivos: `src/mappers/siigoRounding.ts`, `src/mappers/siigoRounding.test.ts`.
  - Cambio: re-verificar 0 llamadores (`grep -rn siigoRounding src scripts`) y borrar ambos; `EVIDENCIA_APIS.md §1.16` y este
    informe conservan la fórmula documentada y los vectores observados (no se pierde el dato).
  - Aceptación: `tsc` y build sin esos archivos; ningún test los importa. Cierra §H «(10.16) `siigoRounding.ts` codifica la
    fórmula refutada».
  - Commit: `chore(siigo): remove the unused documented-rounding formula`
  - Depende de: —.

- [x] **10.25 — Guard de ítems por línea ↔ ítem de Provet**
  - Modelo: **Opus** — cierra la causa raíz del hallazgo D de §11.1 para ítems. `/code-review high`.
  - Archivos: `src/mappers/payloadItemGuard.ts`, `src/app/api/invoices/route.ts`, `src/mappers/provetToSiigo.ts` (solo si hace
    falta llevar el id de Provet en el payload) + tests.
  - Cambio: hoy el guard comprueba que cada `(code, taxes)` exista en el mapeo, pero no que esa línea corresponda a ese ítem de
    Provet: un POST directo puede facturar un producto gravado con el código (e impuestos) de otro mapeado exento y el total
    cuadra. Cierre: la ruta ya sabe leer las filas de `/invoicerow/` de la consulta; cruzar cada línea con su fila (por
    posición/importe o por un id de Provet que el mapper añada) y exigir `provetCode → producto` del mapeo (`siigoProductCode` y
    `siigoTaxIds`). **Primer paso de la sesión (sin código):** leer cómo se arman las líneas y las filas y **escribir en este
    informe el diseño elegido**; si exige cambiar el contrato del payload con el navegador, parar y preguntar a Jean.
    **§1B.** Los regalos (`price: 0`) y las líneas de cola (`ROW-`) se tratan explícitamente.
  - Aceptación: POST directo con código/impuestos de otro producto mapeado ⇒ 400 `item_taxes_mismatch` o `unmapped_item` sin
    claim; payload del drawer ⇒ pasa; consulta con varias líneas del mismo producto ⇒ pasa; coste: 0 peticiones nuevas a Siigo y
    ninguna a Provet que la ruta no haga ya. Mutación: sin el cruce, el caso del intercambio pasa y el test falla. Cierra §H
    «(10.12) El guard valida por conjunto de códigos».
  - Commit: `fix(invoices): tie each payload line to its Provet item before emitting`
  - Depende de: 10.22 (la línea de regalo ya cuenta en el cuadre), 10.23 (guard tipado por ítem).
  - **Diseño (2026-10-12, escrito antes del código).** Lectura del código:
    - **Cómo se arma cada línea (navegador).** `provetToQueue.ts` hace una `QuickEditItem` por fila de `/invoicerow/` de la
      factura ordinaria (las de NC quedan fuera, C-18): `code` = id del ítem de Provet (`extractId(r.item)`) o
      `ROW-<id de fila>` si la fila no enlaza ítem; `lineTotal = sum_total`. `toSiigoLine` la pasa al mapper con
      `quantity: 1` y `unit_price = lineTotal`; `provetToSiigoInvoice` emite `code` = código del producto mapeado,
      `taxes` = sus impuestos, `quantity: 1` y `taxed_price = round2(sum_total)`, o el regalo (`price: 0` + `tax_base` +
      `taxpayer: "Company"`) si `round2(sum_total) === 0`. Sin filas: una sola línea con el código de respaldo
      (`__fallback__`) por el total de Provet. Los ítems **no son editables** en el drawer: el payload es función de las
      filas y del mapeo.
    - **Elegido: comparación por multiconjunto de firmas, sin cambiar el contrato del payload.** El servidor lee las filas
      de la factura ordinaria de la consulta (ya conoce su id por `resolveConsultationInvoiceTotal`: exactamente una) y
      deriva, con el mapeo guardado, la línea que el mapper habría emitido por fila: firma = `código Siigo | impuestos
      (conjunto) | cantidad | centavos de taxed_price` o `regalo`. El payload debe tener **exactamente** el mismo
      multiconjunto de firmas. Orden-independiente (el orden de `/invoicerow/` no está documentado como estable) y admite
      varias líneas del mismo producto. Se compara también el importe por línea: un POST que mueva valor de una línea
      gravada a una exenta conservando códigos cuadra el total y pasaría un cruce solo de códigos.
    - **Descartado:** por posición (depende del orden de `/invoicerow/`; un orden distinto rechazaría facturas legítimas) y
      por un id de Provet en el payload (cambia el contrato con el navegador y el servidor seguiría necesitando las filas
      para verificarlo).
    - **Casos explícitos.** Regalo: firma `regalo` (su `tax_base` sigue sin verificarse → §H 10.22). `ROW-`: mismo código
      que el navegador (función compartida, exportada de `provetToQueue.ts`); si la fila no trae `url`, el índice de
      respaldo depende del orden ⇒ puede rechazar (falla cerrado). Fila cuyo ítem no está mapeado en la instantánea, o
      mapeado sin código/impuestos ⇒ `unmapped_item`. Firmas distintas ⇒ `item_taxes_mismatch`. La descripción **no** se
      compara (la arma el navegador con el nombre y la cantidad; no es importe ni impuesto).
    - **Coste — desvío del plan.** «Ninguna petición a Provet que la ruta no haga ya» no se puede cumplir: hoy la ruta solo
      lee `/invoicerow/` cuando hay NC (C-19). Sin NC se añade **1 GET filtrado** (`invoice__in=<id ordinaria>`, antes del
      claim, con el deadline de la petición); con NC se reutiliza la lectura de C-19 (que ya incluye la ordinaria), sin
      petición nueva. 0 peticiones nuevas a Siigo. Cualquier diseño necesita las filas: no hay variante sin esta lectura.
    - **Alcance.** Solo la factura. La NC parcial (§H «(10.23) La NC parcial también valida por conjunto de códigos») queda
      para una microtarea hermana: su ruta tiene otro modelo de líneas (`analysis.lines`).
  - **Hecho (2026-10-12).** `src/mappers/payloadLineBinding.ts` (nuevo, `checkPayloadLinesAgainstRows`): por cada fila de la
    factura ordinaria deriva con el mapeo guardado la línea que emitiría el mapper y exige el mismo multiconjunto de firmas
    (`código | impuestos | cantidad | centavos` o `regalo`); fila sin producto con instantánea ⇒ 400 `unmapped_item`; firmas
    distintas ⇒ 400 `item_taxes_mismatch`; antes del claim y de Siigo, tras `checkPayloadItems`. `provetToQueue.ts` exporta
    `invoiceRowItemCode` (misma clave `ROW-` en navegador y servidor); `consultationInvoiceTotal.ts` exporta
    `resolveConsultationInvoice` (total y filas de la **misma** factura); `partialCreditNote.ts` exporta `invoiceIdOf`.
    **Desvíos:** (a) coste: +1 GET `/invoicerow/` por emisión sin NC (ver Diseño), **en paralelo** con la lectura de NC
    (hallazgo #5 del `/code-review high`), así que no alarga la fase previa al claim más que la más lenta de las dos; con NC,
    las filas de la NC se leen aparte (2 GET en vez de 1). (b) Un `taxed_price` con decimales por debajo del centavo nunca
    iguala al del mapper (hallazgo #1: el esquema admite 6 decimales y un `toCents` habría aceptado la deriva). (c) Test de
    contrato (`payloadLineBinding.contract.test.ts`): filas crudas → `buildQueueFromProvet` → `buildInvoicePayloadFromQuickEdit`
    → cruce; mutar `toSiigoLine` lo rompe (hallazgo #4, mitigado, no resuelto → §H). **§1B:** (1) documentado: el guard nace
    del hallazgo D de §11.1 y de §H «(10.12) El guard valida por conjunto de códigos»; Siigo no aplica impuesto sin
    `items.taxes` (`EVIDENCIA_APIS.md §1.7`). (2) Campo nativo: Siigo no conoce las filas de Provet ni el mapeo; no hay
    sustituto. (3) Existe en los datos: la forma comparada es la que el navegador construye de verdad (test de contrato sobre
    el mapper real); filas con `item`/`url` y `sum_total` presentes en 223/223 del tenant (`provetApi.ts`). (4) Si dispara mal:
    400 antes de claim y Siigo (nada creado ni retenido); se recupera recargando la consulta o mapeando el ítem. Peor caso: una
    fila `ROW-` sin `url` en otro orden rechaza una emisión legítima (→ §H). Tests: +12 unitarios, +2 de contrato, +6 de ruta
    ×2 modos (intercambio gravado↔exento ⇒ 400 sin claim; payload del drawer ⇒ 200; valor movido entre líneas con códigos
    correctos ⇒ 400; varias líneas del mismo producto en otro orden ⇒ 200; ítem sin mapear ⇒ `unmapped_item`; filas de otra
    factura no cuentan); 4 tests existentes ajustados (lectura de filas en todo POST; ítems de fixtures mapeados) y un espejo
    `drawerRows` por defecto en `route.test.ts`. Mutación: sin el cruce fallan 8 (los 4 casos 400 ×2). `/code-review high`:
    10 hallazgos — #1, #5 (y con él #6), #7, #8, #9 aplicados; #2 → comentario + §H 10.22 (ya abierto); #3 y #4 → §H; #10
    (`itemMappings ?? []` muerto) se queda con comentario: el tipo no se estrecha solo. Gates: `tsc` 0, 134 archivos /
    3.572 tests, `next build` exit 0. Commit `bc58785`.

- [x] **10.27 — 👤 Sonda de redondeo ampliada (cantidad > 1, descuento, varias líneas)** — C1 y C3 cuadran; C2 = `discount` es valor sobre base neta (la app no lo envía)
  - Modelo: **Sonnet** — script de medición; sin tocar la emisión. Si el resultado fuera R2, la decisión de montos pasa a Opus.
  - Archivos: `scripts/probar-t10-redondeo.ts`, `EVIDENCIA_APIS.md` (§1.16), este informe.
  - Cambio: añadir casos a `CASES`: **C1** `quantity: 3` al 19 % con `taxed_price` no divisible (p. ej. 11.900 → base de 6
    decimales); **C2** descuento (`discount` por línea) al 19 %; **C3** factura con dos líneas (19 % y 5 %) y un solo pago que
    suma ambas. Mismo límite de cupo del script (lanza antes de la 10.ª petición, sin reintentos, `stamp.send: false`, un tercero
    inventado por factura); ≤ 1 `/auth` + 3 POST + 3 GET. Registrar `total`, `price` e impuestos devueltos y comparar con los
    `payments` enviados. **Escritura en sandbox: solo con autorización explícita de Jean**; sin ella, queda abierto en §12.6.
  - Aceptación: salida pegada por Jean en `EVIDENCIA_APIS.md §1.16` con veredicto por caso: cuadra al centavo (B8 cerrado
    también para estos casos), o descuadra ⇒ rama R2 con la decisión (a) de Jean (±1 centavo aceptado) como microtarea nueva.
    Verificar antes sin red contra el `fetch` simulado que el script respeta el cupo.
  - **Autorización de Jean (2026-10-12): sí, la corre él** (3 POST + 3 GET en sandbox, `stamp.send: false`, sin reintentos). Salida pendiente.
  - **Estado (2026-10-12): script listo, sonda SIN ejecutar** (autorizada; sigue abierto en §12.6 hasta pegar la salida). Modo
    `--ampliada` en `scripts/probar-t10-redondeo.ts`: C1 `quantity` 3 × `taxed_price` **11.999** (el 11.900 del texto da base
    10.000 exacta, no prueba nada) ⇒ `payments` 35.997; C2 `discount` 10 ⇒ 31.500 **si es porcentaje** (la referencia dice «valor o
    porcentaje según configuración»: un total distinto es el dato, no hay cupo para repetir); C3 dos líneas 19 %/5 % ⇒ 93.000.
    Cupo 7 (1 `/auth` + 3 POST + 3 GET), sin reintentos. Verificado sin red contra `fetch` simulado: 7/7 peticiones, sin token ni
    clave en la salida, veredicto CUADRA/NO cuadra correcto; el modo base (A1–B2) no cambió. Correr:
    `npx tsx --env-file=.env.sandbox scripts/probar-t10-redondeo.ts --ampliada --document-type=26562 --seller=10929 --payment-type=8147 --product=AUTO10439 --tax19=1270 --tax5=1271 > prueba-t10-ampliada.txt`
  - **Hecho (2026-10-12): Jean corrió la sonda.** C1 (cantidad 3) y C3 (dos líneas 19 %/5 %) **cuadran al centavo** (35.997 y 93.000).
    C2 (`discount` 10) → 400 `invalid_total_payments`, «total calculado 34988.1» = (base neta − 10) × 1,19: **`discount` de Siigo es un
    valor en pesos sobre la base neta antes del IVA**, no un porcentaje. La app **no envía `discount`** (lo resta de `taxed_price`,
    `provetToSiigo.ts:383`), así que no hay cambio: B8 cerrado también para cantidad > 1, varias líneas y descuento.
    Detalle en `EVIDENCIA_APIS.md §1.16` (Ejecución 3). Residuo: el descuento de Provet se asume **con IVA incluido** (sin medir).
  - Commit: `docs: record extended Siigo rounding probe (T10)`
  - Depende de: autorización de Jean para la sonda (el tipo de comprobante del sandbox debe tener consecutivo sano: la 1.ª
    corrida de 10.16 falló con `already_exists … [number] -1`).

### 12.4 Riesgos y abiertos

- ~~**Redondeo (B8) sin medir:**~~ **Medido en sandbox (10.16): R1, cuadra al centavo.** Texto original: la simulación usa la fórmula documentada y una hipótesis sobre `taxed_price`; si es
  cierta, ~16 % de las líneas al 19 % fallan con `invalid_total_payments` (sin documento creado, pero sin emisión). Hasta
  10.16 no hay forma de saberlo salvo la primera emisión real (P-1).
- **Totales inalcanzables (R2):** al 19 % algunos totales de Provet no existen bajo la fórmula de Siigo: el documento
  DIAN diferiría de Provet en 1 centavo por línea. Es decisión fiscal, no técnica.
- **«429 = nada creado»** es supuesto heredado (`provablyCreatedNothing`), no medido. 10.7 no lo empeora (reintenta con
  la misma marca y nueva clave, y la reconciliación sigue cubriendo 5xx).
- **Cupo compartido sin coordinación:** las instancias serverless no comparten contador; 3 recepcionistas + cron T6 +
  pasada DIAN pueden rozar 100/min en un pico. Los 429 cuentan probablemente para el 80 % de errores (no documentado).
- **Partner-Id real desconocido:** si `SIIGO_PARTNER_ID` en Vercel es un valor aleatorio o un id, Siigo puede bloquear
  el usuario API (doc). Lo corrige Jean en Vercel, no el código.
- **URL base en Vercel desconocida:** si hoy solo existe `SIIGO_BASE_URL`, 10.2 cambia a qué host va el POST (lo
  corrige: auth y POST al mismo). Verificar antes de desplegar (pregunta 7).
- **Tercero existente sin contactos** (rama X): `mail.send: true` puede fallar con `customer_settings`; no detectable sin
  un `GET` extra.
- **NC parcial** sin el guard de ítems (D) → §H.
- **Pasadas programadas sin espera ante 429 (10.8):** T6 y la pasada DIAN del cron cortan en el primer 429 (§8.2-C.7);
  el siguiente cron vuelve a leer. Si el cupo compartido hace que el cron corte de forma recurrente, la espera puede
  extenderse contando la GET extra en `pass.used`/`scan.requests` (hoy `scanInvoiceMarkers` no la acepta).
- **Tamaño de archivo:** `invoices/route.ts` (678) y `provetToSiigo.ts` (398) ya superan 150: las piezas nuevas van en
  `siigoRateLimit.ts`, `payloadItemGuard.ts`, `siigoRounding.ts`, `siigoConfig.ts`.

### 12.5 Preguntas para Jean

1. **Valor de `SIIGO_PARTNER_ID`:** la doc pide el nombre del software en camelCase (p. ej. `vetFacturacionProvet`), no
   un id. ¿Qué valor está hoy en Vercel? **Por defecto:** se mantiene la variable; si no es un nombre de software, Jean
   lo cambia.
2. **Pago mixto:** ¿cuántas veces al mes se cobra una consulta con dos medios? **Por defecto: no** en T10 (se factura en
   Siigo Nube).
3. **¿Autoriza la sonda de redondeo en sandbox** (2 facturas con `stamp.send: false`, como en 9.2)? **Por defecto: no**
   ⇒ rama R3 y B8 queda abierto hasta P-1.
4. **Si R2:** ¿qué prefiere la contadora — (a) documento DIAN con la fórmula de Siigo y diferencia de ±1 centavo por
   línea frente a Provet, aceptada por la app, o (b) bloquear esas líneas y facturarlas a mano? **Por defecto: (b)**
   hasta que la contadora responda.
5. **Retenciones:** ¿algún cliente de la clínica es agente retenedor y exige ReteIVA/ReteICA en la factura? **Por
   defecto: no** se envían. **Medio de pago:** ¿la recepcionista sigue siendo la fuente del medio de pago del documento
   DIAN aunque Provet registre otro? **Por defecto: sí.**
6. **`stamp.send` decidido por el servidor** desde el modo guardado en BD (10.14). **Por defecto: sí.**
7. **Variables de URL en Vercel:** ¿existe `SIIGO_BASE_URL`, `SIIGO_API_BASE_URL` o ambas, y con qué host? (el conector
   de Vercel dio 403). **Por defecto:** 10.2 acepta el alias y falla si ambas difieren.

**Respuestas de Jean (2026-10-07):**

| # | Respuesta | Decisión vigente |
|---|---|---|
| 1 | `.env.local` tenía `SandboxPartner123`; **Jean ya lo cambió** (2026-10-07) | Era un **marcador**, no el nombre del software. Jean **sobrescribe** `SIIGO_PARTNER_ID` en Vercel (Production y Preview) y en `.env.local` con `factElectVet` (alfanumérico, camelCase, 3–100). No hace falta ver el valor viejo para reemplazarlo |
| 2 | Casi siempre un solo pago; el mixto puede pasar | **Por defecto: no** en T10; el cobro mixto se factura en Siigo Nube |
| 3 | **Sí**, ampliada a **4 facturas** (2026-10-07) | **Sonda autorizada** en sandbox (10.16): 4 facturas con `stamp.send: false` (35.000 al 19 % y 58.000 al 5 %, cada una como `taxed_price` y como `price` neto de 6 decimales), ≤ 1 `/auth` + 4 POST + 4 GET. Producción: no |
| 4 | «¿Por qué se descuadraría?» | Explicado: Siigo no recibe el total, lo **recalcula** (base neta redondeada + IVA redondeado). Hipótesis sin medir (B8). **Decisión de Jean: (a)**, se acepta ±1 centavo por línea frente a Provet si sale R2 (10.17). No consta que lo haya confirmado la contadora |
| 5 | «¿El medio de pago da igual?» | **No da igual:** cada forma de pago de Siigo lleva su cuenta contable (caja vs. bancos/datáfono) y su código de medio DIAN. **Por defecto: sí**, la recepcionista es la fuente. Retenciones: sin respuesta ⇒ **por defecto no** |
| 6 | «Elige lo mejor» | **Sí:** `stamp.send` lo decide el servidor (10.14) |
| 7 | «Las mismas del repo»; en Vercel están marcadas **Sensitive** (el valor no se puede leer, por diseño) | Recomendación: en Production dejar **una sola**, `SIIGO_API_BASE_URL = https://api.siigo.com` (no es secreto: puede ir sin Sensitive), y borrar `SIIGO_BASE_URL`. Hoy `siigoApi.ts:19` solo lee `SIIGO_API_BASE_URL` y `siigoAuth.ts:47-48` lee ambas: si difieren, token de un host y facturas a otro. El repo (`.env.example`) declara **ambas vacías**. **Por defecto** (10.2: alias, falla si difieren). Jean cambiará la access key si caducó (no afecta a las URL) |


### 12.6 Cierre de T10 (2026-10-12, tras 10.20; actualizado tras 10.22–10.27)

Comprobado contra el código (no contra este informe). `tsc` 0, 3.490 tests (133 archivos) en 10.20; **3.572 tests (134 archivos) tras 10.27**.

**Objetivo de §2** (`Partner-Id` en `/auth`; URL base única; espera ante 429 en el servidor; `mail.send` ligado a `stamp.send`; ítem sin mapear bloqueado antes de Siigo; redondeo verificado; decisión escrita sobre pago mixto, retenciones y medio de pago):

| Pieza | Estado | Dónde está en el código |
|---|---|---|
| `Partner-Id` validado y enviado en `POST /auth` | ✅ | `siigoAuth.ts:158-172` (`partnerIdHeaderSchema`, 0 peticiones si es inválido) |
| Una sola URL base | ✅ | `siigoConfig.ts` (`SIIGO_API_BASE_URL`; alias en lectura; conflicto ⇒ `SiigoConfigError`); `grep` en `src`/`scripts`: solo ahí, el traductor y los tests |
| 429 en el POST de factura, dentro del deadline | ✅ | `invoices/route.ts` `submitWithRateLimitWait` + `siigoRateLimit.ts` |
| 429 en lecturas bajo deadline | ✅ parcial | una espera, solo donde una persona espera (10.8); T6/cron no esperan |
| `mail.send` ligado a `stamp.send` y contacto | ✅ factura · ⚠️ NC | `schemas/siigo.ts` (`mailSendFor`, `superRefine`); NC hereda `true` por decisión de Jean (10.13) |
| Ítem sin mapear bloqueado antes de Siigo | ✅ factura · ❌ NC parcial | `provetToSiigo.ts` (`UnmappedItemError`) + `payloadItemGuard.ts` en `invoices/route.ts:570` |
| `stamp.send` = modo de BD (pregunta 6) | ✅ | `emissionModeStore.ts` + `invoices/route.ts` (10.14) |
| Redondeo | ✅ sandbox (R1) | `EVIDENCIA_APIS.md §1.16`: 35.000 y 58.000 exactos; la app no cambia |
| Pago mixto, retenciones, medio de pago | ✅ decidido | `01_PROJECT_REQUIREMENTS.md §1.2.1`, `PROJECT_STATE.md` H-17 (10.20) |

**Defectos B1–B13:**

| # | Estado | Cerrado por / residuo |
|---|---|---|
| B1 | ✅ | 10.5 |
| B2 | ✅ | 10.2, 10.3. **Pendiente 👤:** Jean deja una sola variable en Vercel (pregunta 7) |
| B3 | ✅ | 10.7 + 10.9 (el navegador ya no reintenta `requests_limit` en la factura). 10.24: NC total y parcial esperan el 429 en el servidor; la anulación ya no reintenta en el navegador |
| B4 | ✅ parcial | 10.8: una espera en reconciliación; la pasada programada corta en el primer 429 (§12.4) |
| B5 | ✅ factura | 10.10 + 10.12. NC parcial sin guard (§H) |
| B6 | ✅ | 10.11: el respaldo vive en `catalog_mapping` (`__fallback__`), `localStorage` solo migra el valor legado |
| B7 | ✅ factura · ⚠️ NC | 10.13. NC con contacto heredado; rama X sin cubrir (§12.4, §H) |
| B8 | ✅ sandbox | 10.16 (R1) + 10.27: cantidad > 1 y varias líneas cuadran; `discount` de Siigo es valor sobre base neta y la app no lo envía. Confirmar en la primera emisión real (P-1) |
| B9 | ✅ | 10.19 |
| B10 | ✅ | 10.18 |
| B11 | ✅ | 10.18 (`page_size=100`, tope 10 páginas ⇒ `catalog_truncated`) |
| B12 | ✅ | 10.19 |
| B13 | ✅ | 10.4 (rutas borradas) |

**F10** (`/auth` sin `Partner-Id`, dos URL base, `mail.send` en sandbox): cerrado. Registrado en `PROJECT_STATE.md → Resolved — Tarea 10`.

**Decisiones de 10.21 sobre los dos ítems que 10.16 dejó para el cierre** (sin código: este cierre es solo documentación):
- **`already_exists` con `[number]` −1:** se **deja como está**. Tratarlo como «el documento existe» falla cerrado (el claim queda
  `unknown` y lo resuelve la reconciliación por marca, T6), y distinguirlo por el texto del mensaje sería parsear un mensaje
  de Siigo medido **una vez**. Abierto en §H para decidir con más muestras.
- **`siigoRounding.ts`:** código muerto con una fórmula **refutada** por la sonda. Propuesta: **borrarlo** con su test, no
  corregirlo (corregirlo con dos vectores sería fijar una hipótesis). Abierto en §H como microtarea propia.

**T10 completa en código y sandbox (10.1–10.27 hechas). Abiertos que son tuyos o de despliegue, no de código** (cada uno en §H con su destino):
1. 👤 Jean: verificar `SIIGO_PARTNER_ID` = `factElectVet` y una sola URL en Vercel (Production y Preview) **antes** de desplegar.
2. 👤 Despliegue: 10.12 bloquea toda emisión hasta que un administrador haga Ajustes → Mapeo → Sincronizar → Guardar.
3. ~~🟠 Consulta con regalo ⇒ 400 `total_mismatch` en la ruta (10.12).~~ Cerrado en 10.22.
4. ~~🟠 NC parcial sin guard de ítems; NC total y parcial sin espera ante 429 en el servidor.~~ Cerrado en 10.23 (guard) y 10.24 (espera).
5. Primera emisión real (P-1) sin hacer: el motor de producción, `Retry-After` y el 429 siguen sin observarse. Redondeo con `quantity` > 1, varias líneas y descuento: medido en sandbox (10.27), cuadra.
6. ~~El guard de ítems valida por conjunto de códigos, no por línea↔ítem de Provet.~~ Cerrado en 10.25 para la factura; la
   NC parcial sigue igual (§H 10.23).

---

## 13. Tarea 8 — Identidad individual (desglose)

Tercera del orden vigente tras T9 y T10 (§2). **Alcance:** que cada persona del personal entre con su propio usuario
(tabla `staff_users` + scrypt, rol `admin`/`employee`), que la BD diga **quién** emitió, anuló o acreditó cada documento
(`emitted_by`/`annulled_by`) y quién tiene una consulta en edición (`editing_user_id`, §9.2-C), que `audit_events`
nombre a la persona y no solo el rol (actor `system`/`admin` de T3/T6), y que el límite de intentos de login funcione
**por email y por IP** sin bloquear a toda la recepción. Incluye F8 y los ítems de §H con destino T8: `login_rate_limits`
sin tope (purga de filas con `locked_until` vencido), D4 de §5.4/§H 12.6 (la anulación no deja rastro de quién la pidió)
y la nota de §6.4 (quién envió el snapshot). **Fuera:** MFA, recuperación de contraseña por correo (no hay SMTP),
Supabase Auth (el stack es `pg` directo, §1.1; adoptarlo es otra dependencia, otro proveedor de JWT y otro modo de
fallo), el bypass de `Authorization: Bearer` en `proxy.ts` (§H T6, «menor»), el tope global del botón DIAN (§H 11.12).

### 13.1 Diagnóstico (medido en el código, 2026-10-12, `7ecb88b`)

Línea base: `tsc` 0 · **3.572 tests / 134 archivos** en verde (`next build` no se corrió: sesión solo de docs).

**A. Login, sesión y rate limit hoy.**

| Pieza | Qué hace hoy | Evidencia |
|---|---|---|
| Credenciales | **2 juegos en env**: `ADMIN_EMAIL`/`ADMIN_PASSWORD_HASH` y `EMPLOYEE_EMAIL`/`EMPLOYEE_PASSWORD_HASH`. «There is no user table by design» | `auth.ts:68-75`, `:177-185`; `.env.example:50-53` |
| Hash | scrypt `N=16384, r=8, p=1, keylen 32`, sal 16 B, formato `scrypt.N.r.p.salt.dk` (parámetros viajan en el hash), `maxmem` 256 MiB, `timingSafeEqual`; formato legado rechazado | `passwordHash.ts:67`, `:83`, `:190-219` |
| Script de hash | **Copia** los parámetros (`PARAMS`) en vez de importar `SCRYPT_PARAMS`: subir N en un lado no sube el otro | `scripts/gen-password-hash.ts:48` vs `passwordHash.ts:67` |
| Anti-enumeración | Siempre **una** derivación scrypt, el email exista o no (`decoy` = hash de admin o empleado) | `auth.ts:218-233` |
| Login | Server action dentro de `login/page.tsx`: Zod → leer rate limit → `authenticate` → escribir rate limit → cookies → `redirect("/")`. Auditoría con `after()` | `login/page.tsx:23-65` |
| Token | JWT HS256 propio (Web Crypto), payload `{ email, admin, cv, iat, exp }`, TTL **8 h** | `jwt.ts:17-30`, `:90-106`; `sessionCookies.ts:31` |
| Revocación (A-3) | `cv = HMAC(JWT_SECRET, "<rol>:" + PASSWORD_HASH)`: rotar el hash de un rol mata **todas** las sesiones de ese rol en el siguiente despliegue. Sin I/O | `auth.ts:110-132`, `:152-162`; `docs/DISENO_A3_REVOCACION.md §3` |
| Cookies | `vet_session`: `httpOnly`, `SameSite=Strict`, `Secure` en prod, `path=/`, `maxAge` 8 h. `vet_role` (`admin`/`user`) legible por JS, solo UI | `sessionCookies.ts:34-44`, `:60-70` |
| Logout | Solo borra las dos cookies; el JWT sigue válido hasta `exp` si alguien lo copió | `actions.ts:11-15` |
| Frontera | `proxy.ts` (Node, Next 16.3.4) verifica firma + `exp` + `cv` en cada petición salvo `login` y estáticos; `ADMIN_ONLY_RULES` por prefijo/método. **Las 22 rutas `/api` llaman además a `requireSession`/`requireAdmin`** (o `verifyCronSecret`) — verificado con grep | `proxy.ts:76-98`, `:128-147`; `routeGuard.ts:43-66` |
| Verificación de sesión | 7 consumidores de `verifySessionToken`: `proxy.ts`, `routeGuard.ts`, `withAudit.ts`, `login/page.tsx`, `settings/page.tsx`, `settings/profile/page.tsx` (+ `auth.ts`) | grep |
| Rate limit | **Solo por email**: 5 fallos en 15 min ⇒ bloqueo 15 min; fila por `sha256(email normalizado)`; fail-open si la BD falla | `loginRateLimit.ts:1-3`, `:26-31`; `loginRateLimitStore.ts:19-23`, `:44-58` |

**B. Defectos medidos.**

| # | Defecto | Evidencia | Sev. |
|---|---|---|---|
| B1 | **F8 confirmado.** Todas las recepcionistas usan el mismo `EMPLOYEE_EMAIL`: 5 fallos de una (o de un tercero que conozca el correo) bloquean a **toda la recepción** 15 min. Ninguna fila dice qué persona hizo qué | `loginRateLimit.ts:1-3`, `auth.ts:177-185` | 🟠 |
| B2 | **Rate limit no atómico.** Lectura (`page.tsx:35`) → scrypt → escritura (`page.tsx:51`, `INSERT … ON CONFLICT DO UPDATE SET attempts = EXCLUDED.attempts`, `loginRateLimitStore.ts:49-52`). N intentos en paralelo leen el mismo estado y se pisan: **el tope de 5 no acota ráfagas concurrentes** | líneas citadas | 🟠 |
| B3 | **`login_rate_limits` sin tope (§H T3 plan → T8).** Cada email que falla crea una fila; nada las borra; un anónimo con correos distintos la hace crecer sin límite | `loginRateLimitStore.ts:44-58` | 🟡 (500 MB Free) |
| B4 | **Sin límite por IP.** Un atacante puede probar 4 contraseñas por correo con infinitos correos (o una contraseña contra N correos) sin tocar ningún bloqueo | `login/page.tsx:35` (solo email) | 🟠 |
| B5 | **Sin actor en las tablas fiscales.** `invoice_claims` (`invoiceClaims.ts:148`), `invoices` (`invoiceHistoryStore.ts:134`), `credit_note_claims` (`creditNoteClaims.ts:210`) no tienen columna de persona. La anulación (D4) y la NC parcial no dejan rastro de quién las pidió | líneas citadas | 🟠 |
| B6 | **`audit_events` guarda rol, no persona.** `actor_role ∈ {admin, employee, anonymous, system}` (`SQL_T3_auditoria.sql:19-20`); `withAudit` lo saca del JWT (`withAudit.ts:80-83`); el reconciliador, el throttle y la pasada DIAN escriben `admin`/`system` según el disparo (`claimReconciler.ts:475,611,697`, `reconcileThrottle.ts:55`, `dianRefresher.ts:148`) | líneas citadas | 🟡 |
| B7 | **Bloqueo de edición sin persona.** `consultation_edit_locks` tiene `editing_by` (puesto, 32 hex) y `editing_role`; la UI solo puede decir «otro puesto (recepción)» | `SQL_T5_cola.sql:46-47`, `editLockStore.ts:56` | 🟡 |
| B8 | **A-3 se queda corto con N personas.** El diseño A-3 rechazó el epoch persistido porque «este sistema tiene dos identidades, no N usuarios» (§6, razón 4) y dejó escrita la condición que lo reabre. Con usuarios por persona, desactivar a **una** recepcionista no puede exigir rotar la credencial de todas: la razón 4 deja de valer | `DISENO_A3_REVOCACION.md §6` | 🟠 (al implementar T8) |
| B9 | **Perfil muestra el correo compartido** como identidad del turno | `settings/profile/page.tsx:66` | ⚪ |

**C. Qué tablas guardan hoy el actor.**

| Tabla | Columna de actor | Granularidad |
|---|---|---|
| `audit_events` | `actor_role` | rol (+ `anonymous`, `system`) |
| `consultation_edit_locks` | `editing_by`, `editing_role` | puesto + rol |
| `invoice_claims`, `credit_note_claims`, `invoices`, `catalog_mapping`, `credentials_config` | — | ninguna |
| `login_rate_limits` | `email_hash` | correo (hoy = rol) |

**D. Fuentes externas consultadas hoy (2026-10-12).** `nextjs.org`, `cheatsheetseries.owasp.org`, `supabase.com` y
`vercel.com` no resuelven desde el proxy de esta sesión (`ENOTFOUND`); se leyeron por su repo fuente, el MCP de
documentación del proveedor o el buscador.

| Hecho | Fuente | Consecuencia |
|---|---|---|
| scrypt (si no hay Argon2id): **N=2^17 (128 MiB), r=8, p=1**; equivalentes 2^16/p=2, 2^15/p=3, **2^14/p=5**, 2^13/p=10 | OWASP Password Storage Cheat Sheet, fuente en `github.com/OWASP/CheatSheetSeries/…/Password_Storage_Cheat_Sheet.md` | Los parámetros actuales (2^14, **p=1**) están **por debajo** de la tabla OWASP. Argon2id es la preferencia de OWASP; si `node:crypto` de Node 24 lo ofrece estable: **no lo sé** (no verificado hoy) ⇒ se queda scrypt, que ya está en el código |
| Node `crypto.scrypt`: N potencia de 2; falla si `128·N·r > maxmem`; por defecto `maxmem` 32 MiB; corre en el threadpool de libuv | `nodejs.org/api/crypto.html` (lectura parcial; el fragmento de scrypt quedó fuera del tramo leído) | `maxmem` ya es 256 MiB (`passwordHash.ts:83`): 2^17 cabe. **Sin verificar en la fuente primaria hoy** |
| Contraseña de un solo factor: **mínimo 15**, aceptar ≥ 64; 8 solo si se usa con MFA | NIST SP 800-63B-4 §3.1.1.2, **vía resúmenes secundarios** (no se leyó el PDF de NIST) | El mínimo de 8 de `loginFormSchema` (`mappers/auth.ts:17`) no cumple la versión final. Decisión de Jean (pregunta 4) |
| Cookie de sesión: `httpOnly`, `secure`, `sameSite`, expiración, `path`. Sesiones sin estado vs. en BD | Next.js, `docs/01-app/02-guides/authentication.mdx` (rama `canary`) | La cookie actual ya cumple |
| **Proxy: solo comprobaciones optimistas** desde la cookie; «evitar comprobaciones en BD» por rendimiento; no debe ser la única defensa; verificación central en un `verifySession()` (DAL) | ídem | El chequeo contra `staff_users` va en `routeGuard`/páginas, **no** en `proxy.ts` (coincide con A-3 §6, razón 3) |
| Vercel **sobrescribe `x-forwarded-for` por defecto para evitar suplantación de IP**; `x-real-ip` = `x-forwarded-for`; `ipAddress(request)` de `@vercel/functions` la extrae | Vercel docs, *Request headers* y *@vercel/functions* (MCP de documentación de Vercel) | La IP es fiable **en Vercel**; un resumen del buscador dijo lo contrario sin citar a Vercel ⇒ se sigue la doc. Fuera de Vercel (local, T7/hosting) no hay garantía ⇒ sin IP, sin límite por IP |
| Supabase Free: pausa tras **7 días** de baja actividad; **sin backups** descargables; 500 MB de BD | Supabase docs, *Production Checklist* y *Project Pausing* (MCP); 500 MB en la página de precios vía buscador | Tablas nuevas diminutas; `login_rate_limits` necesita purga (B3); `staff_users` entra en el respaldo de T3 |

**E. Interacción con el respaldo de T3 (medido).** `backup.yml:86-93` respalda **todas** las tablas de `public` y
`:130` **falla** si una tabla restaurada no tiene RLS. Los privilegios por defecto dan `SELECT` a `backup_reader` sobre
tablas nuevas de `postgres` (`SQL_T3_rol_respaldo.sql:38-41`). ⇒ `staff_users` **debe** nacer con RLS o el respaldo
nocturno se pone rojo; y el respaldo pasará a contener hashes scrypt (ya va cifrado con `age`, §7).

**Regla de diseño que se deriva:**
- Nadie se queda fuera: las credenciales de env siguen entrando hasta que Jean apague el modo compartido (fase 2).
- Un fallo de la BD de usuarios **nunca** se lee como «sesión válida» ni como «sesión inválida»: es 503 (no desloguea).
- Ningún secreto en el repo ni en el chat: contraseñas iniciales generadas y mostradas **una vez** en la terminal de Jean.
- El actor de un documento lo pone el **servidor** desde la sesión verificada, nunca el cuerpo de la petición.

### 13.2 Diseño

**A. Esquema (`docs/SQL_T8_identidad.sql`, idempotente, aditivo, 👤 Jean lo aplica).**

```text
staff_users
  id                    uuid PK DEFAULT gen_random_uuid()
  email                 text NOT NULL, CHECK (email = lower(btrim(email)) AND length ≤ 254), UNIQUE
  display_name          text NOT NULL, CHECK (length 1–80)
  role                  text NOT NULL CHECK (role IN ('admin','employee'))
  password_hash         text NOT NULL CHECK (password_hash LIKE 'scrypt.%')
  active                boolean NOT NULL DEFAULT true
  must_change_password  boolean NOT NULL DEFAULT true
  session_epoch         integer NOT NULL DEFAULT 0
  created_at / updated_at / password_changed_at / last_login_at   timestamptz
  RLS activado sin políticas; REVOKE ALL a anon/authenticated (patrón SQL_T3_auditoria.sql:44-46)
  Sin DELETE: un usuario se desactiva, nunca se borra (las FK de abajo lo exigen)

invoices                 + emitted_by uuid NULL REFERENCES staff_users(id), + annulled_by uuid NULL REFERENCES staff_users(id)
invoice_claims           + attempt_by uuid NULL REFERENCES staff_users(id)     -- quién inició el intento vigente
credit_note_claims       + attempt_by uuid NULL REFERENCES staff_users(id)
consultation_edit_locks  + editing_user_id uuid NULL REFERENCES staff_users(id) ON DELETE SET NULL
audit_events             + actor_user_id uuid NULL                              -- sin FK: tabla de solo inserción
login_rate_limits        + kind text NOT NULL DEFAULT 'email' CHECK (kind IN ('email','ip')), PK (kind, key_hash)
                         + updated_at timestamptz; índice por updated_at para la purga
                         ⚠ 8.1: PK y nombre se quedan en (email_hash); ver nota abajo
```

- **Todas las columnas nuevas son `NULL`**: el código actual (que inserta con lista explícita de columnas) sigue
  funcionando con el esquema nuevo ⇒ el SQL se puede aplicar **antes** del despliegue y la reversión del código no
  necesita revertir el SQL. `NULL` = «anterior a T8 o hecho por el sistema».
- `editing_user_id` es `uuid` con FK, no `text` como anticipó §9.2-C (el id ya existe y la FK impide basura).
- `login_rate_limits`: la PK cambia de `email_hash` a `(kind, key_hash)` dentro de una transacción con las filas
  existentes marcadas `kind = 'email'` (hoy 2 filas, §7.1). **Desvío en 8.1:** la PK y el nombre de columna se
  **conservan** (`email_hash`). El código desplegado hace `ON CONFLICT (email_hash)`; sin índice único sobre esa columna
  la escritura falla, el almacén la traga (fail-open) y el límite quedaría apagado en silencio entre la fase 0 y 8.5. No
  hace falta cambiarla: la clave de 8.5 es `HMAC(JWT_SECRET, "rl:<kind>:" + valor)`, el tipo ya va dentro del hash. En
  8.5, «`key_hash`» = `email_hash`. `updated_at` lo mantiene un trigger `BEFORE UPDATE` (el upsert actual no lo toca). Sección de **reversión** en el mismo archivo
  (`DROP COLUMN`/PK anterior) y consultas de verificación V1–Vn, como `SQL_T5_cola.sql`.

**B. Hash.** `SCRYPT_PARAMS` sube a **N=2^17, r=8, p=1** (fila 1 de OWASP; 128 MiB, bajo el `maxmem` de 256 MiB).
`needsRehash(stored)` compara los parámetros del hash con los vigentes; tras un login correcto con un hash más débil
se re-deriva y se guarda (sin pedir nada a la persona). El script importa `SCRYPT_PARAMS` (se acaba la copia de
`gen-password-hash.ts:48`). **Sin medir:** latencia y memoria de 2^17 en la función de Vercel → 8.2 lo mide; si pasa de
~1 s o la memoria no alcanza, se baja a 2^16/p=2 (OWASP) y se anota.

**C. Sesión: sin estado en la frontera, con estado en la puerta de los datos.**
- JWT v2: `{ sub, role, sv, mcp, email, iat, exp }`. `sub` = `staff_users.id` (o `"legacy:admin"`/`"legacy:employee"`
  en modo compartido); `sv = HMAC(JWT_SECRET, "user:" + id + ":" + password_hash + ":" + session_epoch)`; `mcp` =
  debe cambiar la contraseña. TTL 8 h sin cambios.
- `proxy.ts` (optimista, sin I/O): firma + `exp` + rol del token para `ADMIN_ONLY_RULES` + si `mcp`, redirige a
  `/settings/password` (páginas) o 403 `password_change_required` (API). Es lo que recomienda la doc de Next.js (D).
- `verifySession()` (DAL, en `routeGuard.ts` y en las páginas de servidor): firma + `exp` + fila de `staff_users` por
  `sub` ⇒ `active`, `role` = rol del token, `sv` recalculado = `sv` del token, `mcp` = columna. Fila leída con **caché
  por instancia de 60 s** (variante que A-3 §6 dejó escrita para cuando se reabriera). Desactivar o cambiar contraseña
  surte efecto en ≤ 60 s; rotar `JWT_SECRET` sigue siendo el corte global inmediato.
- BD caída al verificar ⇒ **503 `session_store_unavailable`**, ni 401 (desloguearía a la clínica) ni éxito.
- Coste: la cola sondea cada 20 s por dispositivo; con la caché, ~1 lectura de `staff_users` por persona e instancia
  y minuto. `GET /api/consultations` ya consulta la BD en cada carga (T5), así que no se añade un modo de fallo nuevo.
- `logout` **no** sube `session_epoch` por defecto (cerraría las sesiones de la misma persona en otros equipos);
  «cerrar sesiones de X» = `session_epoch + 1` desde el script o el panel (pregunta 6).

**D. Login.**
1. Zod (email + contraseña; longitudes de la pregunta 4).
2. IP: `ipAddress()` / `x-real-ip` (D). Sin IP ⇒ no hay límite por IP (local), sí por email.
3. **Reserva atómica** del intento antes de derivar (corrige B2): una transacción bloquea `FOR UPDATE` las filas
   `('ip', hmac(ip))` y `('email', hmac(email))` en ese orden fijo (sin interbloqueos), aplica el mapper puro, añade el
   intento y responde «bloqueado» o «adelante». Las claves son `HMAC(JWT_SECRET, "rl:<kind>:" + valor)`: un SHA-256
   de una IPv4 se invierte por fuerza bruta; T3 prohíbe guardar la IP.
4. `authenticate`: `SELECT … FROM staff_users WHERE email = $1`; inexistente o `active = false` ⇒ derivación contra
   un **señuelo** con los parámetros vigentes (memoizado por instancia) ⇒ `invalid_credentials` (mismo tiempo, mismo
   mensaje: no revela si la cuenta existe ni si está desactivada). Modo compartido (`LEGACY_SHARED_LOGIN=on`): si el
   email no está en la tabla, se prueba el par de env como hoy.
5. Éxito ⇒ se borra el intento de la fila de email y el último de la de IP; `last_login_at`, rehash si toca; cookie.
6. Umbrales (valores de diseño, no medidos): **email 5 fallos / 15 min ⇒ 15 min** (como hoy, pero ahora afecta solo a
   esa persona); **IP 30 fallos / 15 min ⇒ 15 min**. La IP es alto a propósito: la clínica sale a internet por una sola
   IP (NAT), y un tope de 5 por IP reintroduciría F8.
7. **Purga (B3):** la misma transacción borra hasta 100 filas con `updated_at < now() − 1 h` y sin bloqueo vigente
   (`FOR UPDATE SKIP LOCKED`, patrón de `editLockStore.ts:48-54`). Con el límite por IP, el ritmo de filas nuevas por
   atacante queda acotado.
8. Fail-open del almacén se mantiene (decisión documentada, `loginRateLimitStore.ts:5-11`); con usuarios en BD, la
   misma caída ya impide el login, así que el fail-open solo aplica a fallos parciales.

**E. Contraseña inicial y cambio obligatorio.**
- `scripts/usuarios.ts` (👤 Jean, con `DATABASE_URL` en su máquina): `crear --email --nombre --rol`, `resetear`,
  `desactivar`, `reactivar`, `cerrar-sesiones`, `listar` (sin hashes). Genera una contraseña temporal aleatoria
  (`randomBytes`, ≥ 20 caracteres), la imprime **una sola vez** en la TTY (se niega si la salida no es TTY, como el
  script de hash), guarda solo el hash con `must_change_password = true` y escribe `staff.user_*` en `audit_events`
  (`actor_role = 'system'`). Nada a disco ni a logs.
- `/settings/password` (server action): contraseña actual + nueva (mínimo de la pregunta 4, ≠ email), mismo
  limitador de intentos, `password_changed_at`, `must_change_password = false`, cookie reemitida con el `sv` nuevo.
- Recuperación: «olvidé la contraseña» = pedírsela a un administrador (`resetear`). Sin correo.

**F. Actor en BD (el servidor lo pone desde `verifySession()`).**

| Acción | Columna | Dónde |
|---|---|---|
| Emitir factura | `invoice_claims.attempt_by` al reclamar; `invoices.emitted_by` en la misma transacción de `markClaimEmitted` | `invoices/route.ts` → `acquireInvoiceClaim`, `recordInvoiceEmission` |
| Anular (NC total) | `invoice_claims.attempt_by` al reclamar la anulación; fila de la NC `emitted_by`; factura original `annulled_by` | `credit-notes/route.ts` → `acquireAnnulmentClaim`, `recordAnnulment`/`markOriginalAnnulled` |
| NC parcial | `credit_note_claims.attempt_by`; fila de la NC `emitted_by` | `partial-credit-notes/route.ts` → `acquireCreditNoteClaim`, `recordPartialCreditNote` |
| Reconciliación (T6) / reparación (4.7) | copia `attempt_by` del claim a `emitted_by`/`annulled_by` (el documento lo pidió esa persona, el sistema solo lo confirmó) | `claimReconciliationStore.ts`, `invoiceHistoryRepair.ts` |
| Bloqueo de edición | `editing_user_id`; la cola devuelve `editing.name` (`display_name`) en vez de solo el rol | `editLockStore.ts`, `queueStateStore.ts`, `consultations/[id]/editing/route.ts` |
| Auditoría | `actor_user_id` en todo evento con sesión; `system` sigue `NULL` (cron, workflow); botón admin de T6/T11 ⇒ id del admin | `auditEvent.ts`, `auditLog.ts`, `withAudit.ts`, `claimReconciler.ts`, `reconcileThrottle.ts`, `dianRefresher.ts` |

Liberación admin de claims (`releaseClaimAsAdmin`) ya se audita (`claim.admin_release`); gana `actor_user_id`.
Historial: columnas «Emitida por» / «Anulada por» con `display_name` (join en el `GET`), «—» para filas previas.

**G. Migración sin dejar a nadie fuera (fases).**

| Fase | Quién | Qué | Reversión |
|---|---|---|---|
| 0 | 👤 Jean | Aplica `SQL_T8_identidad.sql` (aditivo) y corre V1–Vn | Sección de reversión del SQL; el código viejo no lo necesita |
| 1 | código | Despliegue con `LEGACY_SHARED_LOGIN=on` (por defecto): entran usuarios de la tabla **y** los dos pares de env. Formato de token v2 ⇒ **un relogin forzado** al desplegar (como A-3) | Revertir el despliegue: las env nunca se tocaron |
| 2 | 👤 Jean | `usuarios.ts crear` para cada persona (incluido al menos **un** admin), entrega cada contraseña temporal en persona, cada una entra y la cambia | `desactivar` |
| 3 | 👤 Jean | Verifica (consulta de 8.18): cada persona tiene `last_login_at` y `must_change_password = false`; `audit_events` muestra `auth.login` con `actor_user_id` de cada una | — |
| 4 | 👤 Jean | `LEGACY_SHARED_LOGIN=off` en Vercel + redespliegue: las sesiones compartidas mueren (su `sub` es `legacy:*`) y el par `EMPLOYEE_*` deja de entrar. `ADMIN_*` según la pregunta 2 | Volver a `on` + redespliegue (las env siguen ahí) |
| 5 | código + 👤 | ≥ 14 días después sin incidentes: se borra el modo compartido del código y Jean borra `EMPLOYEE_*` (y `ADMIN_*` si la pregunta 2 dice «no») | `git revert` + volver a poner las env (Jean las tiene) |

**H. Interacciones.**
- **T1:** el login no está bajo el deadline de emisión; scrypt 2^17 se mide (8.2). `verifySession()` con caché no
  añade I/O medible a `POST /api/invoices`.
- **T3:** RLS obligatoria en `staff_users` (13.1-E); eventos nuevos `staff.user_created` (`detail.role`),
  `staff.password_reset`, `staff.user_deactivated`, `staff.user_reactivated`, `staff.sessions_revoked` (script, 8.4) y
  `staff.password_changed` (la propia persona, 8.8) en la lista blanca de `auditEvent.ts`; `auth.login_failed`
  sigue agregado y anónimo (nunca el email).
- **T4/T12:** el actor se escribe en la **misma** transacción que la fila de historial; no cambia ningún estado.
- **T5:** `editing_by` sigue siendo el puesto (una persona con dos equipos sigue viendo el aviso, §9.2-C).
- **T6/T11:** el cron sigue `system`; el botón admin pasa el id.
- **T7/hosting:** la IP fiable depende de Vercel; si se migra de hosting (§2), revisar de dónde sale la IP.

### 13.3 Microtareas

Orden = numeración. 👤 = requiere a Jean. Cada commit deja los 3 gates en verde. 8.1 y 8.2 son independientes;
8.3 → 8.5 → 8.6 → 8.7 → 8.8; 8.9 → 8.10 → 8.11; 8.12, 8.13 y 8.14 tras 8.6; 8.17 → 8.18 → 8.19 → 8.20.
**Todo lo que toca esquema, autenticación, sesión o el actor de documentos fiscales es Opus con `/code-review high`
antes del push** (§0.6); Sonnet hace auditoría, UI y docs sobre columnas ya creadas.

- [x] **8.1 — SQL de identidad**
  - Modelo: **Opus** — esquema de BD. `/code-review high` sobre el SQL.
  - Archivos: `docs/SQL_T8_identidad.sql` (nuevo).
  - Cambio: §13.2-A completo, idempotente, con reversión y verificación V1–Vn. Sin datos: ningún usuario se crea en SQL.
  - Aceptación: corre dos veces sin error en una BD local con el DDL de producción (`pg_dump --schema-only`); RLS en
    `staff_users`; el código actual pasa sus tests contra el esquema nuevo (columnas `NULL`).
  - Commit: `docs(sql): add staff users and actor columns for T8`
  - Depende de: —. **👤 Jean lo aplica** (fase 0) antes de desplegar 8.6.
  - **Resultado (2026-10-12):** `docs/SQL_T8_identidad.sql` + `src/test/staffUsersSchema.test.ts` (8 tests de forma).
    BD local: Postgres **16.14** con el esquema `public` de producción **reconstruido desde el catálogo** (leído por el
    MCP de Supabase, solo lectura; producción es 17.6 — no se hizo `pg_dump`: no hay `DATABASE_URL` en esta sesión) +
    `SQL_T3_auditoria.sql` + `SQL_T5_cola.sql`. Medido: **2 corridas sin error, V1–V7 idénticos**; código actual contra
    el esquema nuevo con los stores reales (`loginRateLimitStore`, `invoiceClaims`, `insertHistoryRow`,
    `creditNoteClaims`, `editLockStore`, `auditLog`): **24/24** (incluye `ON CONFLICT (email_hash)`, `audit_events`
    sigue de solo inserción, `hashPassword()` pasa el `CHECK`, FK impide borrar a quien emitió, `SET NULL` en el
    bloqueo, trigger de `updated_at`); `pg_dump`/`pg_restore` como `backup.yml` → 0 tablas sin RLS; reversión y
    re-aplicación OK. Desvío: PK de `login_rate_limits` (nota en §13.2-A). `/code-review high`: 10 hallazgos, 8
    aplicados (#1 orden de bloqueo claims → `invoices` como la app, evita que Postgres aborte una emisión por
    interbloqueo; #2 trigger `updated_at`; #5 email sin espacios y con dominio; #6 N, r, p ≥ 1 y ≤ 512 caracteres;
    #3/#4/#10 test; #9 comentario), #7/#8 descartados (patrón de los otros 3 tests de esquema; el SQL no tiene `--`
    en literales).
  - **Fase 0 aplicada (2026-10-12, 15:36 Bogotá, proyecto `fact-elect-vet`)** por Claude vía MCP de Supabase, **con
    autorización explícita de Jean**. Antes: 0 claims `pending`/`annulling`, 0 NC `pending`, 0 transacciones activas
    (último claim 2026-09-05). El script entero en una llamada agotó los 60 s del MCP **sin aplicar nada** (verificado:
    sin tabla, sin columnas, 0 locks en espera); igual que en T3, se aplicó **por pasos**, cada uno idempotente: (1)
    tabla + RLS + REVOKE juntos, (2) `invoice_claims`/`credit_note_claims`/`invoices`, (3) bloqueo, `audit_events`,
    `login_rate_limits` + índices, (4) función, (5)–(6) cada trigger por separado (los dos juntos también agotaron el
    tiempo sin aplicar nada). Verificación consolidada, **10/10 = esperado**: V1 12 columnas; V2 `cccccpu`; V3
    `true|0|false|false|true` (RLS, 0 políticas, anon/authenticated sin acceso, `backup_reader` con SELECT); V4 6
    columnas de actor `uuid NULL`; V5 `consultation_edit_locks:n, credit_note_claims:a, invoice_claims:a, invoices:a,
    invoices:a`; V6 PK `(email_hash)`, `email=2`; V7 0 usuarios, 2 índices, 2 triggers. **8.3 desbloqueada.**

- [x] **8.2 — Parámetros scrypt OWASP + rehash**
  - Modelo: **Opus** — autenticación.
  - Archivos: `passwordHash.ts` (+ test), `scripts/gen-password-hash.ts`.
  - Cambio: §13.2-B. `needsRehash`. El script importa `SCRYPT_PARAMS`.
  - Aceptación: hashes viejos (2^14) siguen verificando; `needsRehash` true para ellos; medición de tiempo de una
    derivación 2^17 local anotada aquí (preview: en 8.18).
  - Commit: `feat(auth): raise scrypt cost to OWASP parameters with rehash on login`
  - Depende de: —.
  - **Resultado (2026-10-12):** `SCRYPT_PARAMS` = **N=2^17, r=8, p=1** (test que lo fija); `needsRehash` (true si N, r,
    p, longitud de clave difieren en cualquier dirección o la sal es < 16 bytes; true si no se puede parsear);
    parser único `parseStored` para `verifyPassword`/`needsRehash`. El script importa `hashPassword` por ruta relativa
    (se acaba la copia de parámetros) + `src/test/genPasswordHashScript.test.ts` lo ejecuta con `tsx` y verifica la
    salida. Hashes 2^14 (vector fijado, `auth.test.ts`) siguen verificando y `needsRehash` = true. **Medido local**
    (Node 22.22, Xeon 2.1 GHz, 4 vCPU, 11 corridas, `scryptSync`): 2^14 mediana **38 ms**; 2^17 mediana **436 ms**
    (404–521), RSS pico 205 MiB (+128 MiB) ⇒ bajo ~1 s, se queda 2^17. Vercel sin medir ⇒ 8.18.
    **Desvío:** el «se re-deriva y se guarda tras el login» no se cablea aquí: las credenciales viven en env y no se
    pueden reescribir en ejecución; el guardado llega con `staff_users` (8.6, `updatePasswordHash` de 8.3). En su
    lugar `authenticate` avisa (`console.warn`) en cada login si un `*_PASSWORD_HASH` está por debajo de la política.
    `/code-review high`: 9 hallazgos. Aplicados: #1 (parcial) el señuelo deriva al coste del hash de admin ⇒ con una
    env a 2^14 y otra a 2^17 el tiempo revela qué correo existe; no se puede igualar con una sola derivación, así que
    el aviso y el script piden **regenerar las dos a la vez** (hoy ambas están a 2^14: sin fuga); el señuelo con
    parámetros vigentes de §13.2-D.4 lo resuelve en 8.6. #3 aviso; #4 test con `process.execPath` + stderr; #5
    timeout 20 s; #6/#7 parser único (el `try/catch` de `Buffer.from` era código muerto); #8 sal corta; #9 comentario
    de latencia en `auth.ts`. Pendiente: #2 amplificación de memoria (128 MiB por intento, el límite actual es solo
    por email) ⇒ lo cierra el límite por IP de **8.5**.
    **👤 Jean (opcional, sin prisa):** regenerar `ADMIN_PASSWORD_HASH` **y** `EMPLOYEE_PASSWORD_HASH` juntos con el
    script y redesplegar sube ambas a 2^17; si no, quedan a 2^14 hasta que la fase 5 retire el modo compartido.

- [x] **8.3 — Almacén de usuarios**
  - Modelo: **Opus** — autenticación + BD.
  - Archivos: `src/services/staffUserStore.ts` (nuevo) + test, `src/schemas/staffUser.ts` (nuevo).
  - Cambio: `findByEmail`, `findById` (caché por instancia 60 s, invalidable en el mismo proceso), `recordLogin`,
    `updatePasswordHash`, `bumpSessionEpoch`. Zod sobre cada fila (una fila corrupta = usuario inexistente + log).
  - Aceptación: caché expira a los 60 s (reloj falso); error de BD ⇒ excepción tipada, nunca `null`.
  - Commit: `feat(auth): add staff user store`
  - Depende de: 8.1.
  - **Resultado (2026-10-12):** `src/schemas/staffUser.ts` (Zod de la fila ⇒ `StaffUser` en camelCase, congelado) +
    `src/services/staffUserStore.ts` (+ 52 tests): `findStaffUserByEmail` (normaliza trim + minúsculas; sin caché),
    `findStaffUserById` (caché por instancia **60 s contados desde que empezó la lectura**, también para «no existe»;
    lecturas concurrentes comparten una consulta; no-uuid ⇒ `null` sin consultar), `recordStaffLogin`,
    `updateStaffPasswordHash` (`rehash`: condicionado al hash que verificó el login, no toca banderas; `change`:
    `password_changed_at = now()`, `must_change_password = false`), `bumpStaffSessionEpoch` (devuelve el epoch nuevo),
    `invalidateStaffUser`. Toda escritura invalida su id **aunque falle**. Error de BD ⇒ `StaffUserStoreError`
    (`timeout` | `query_failed`), nunca `null` ni en caché; fila corrupta ⇒ `null` + un log con id y nombres de campo
    (sin email ni hash). Cada consulta acotada a 5 s (`query_timeout` de pg, que `@types/pg` no declara). La caché
    reutiliza `ttlFlight` (+ `invalidate(key)`) y `singleFlight` (+ `forget(key)`) con tests propios.
    **Medido** contra Postgres 16 local con la tabla, función y trigger de `SQL_T8_identidad.sql` y un hash real de
    `hashPassword()`: **19/19** (tipos de `pg` pasan el Zod; `updated_at` lo mueve el trigger; rehash con hash viejo ⇒
    `false`; epoch 1, 2; cambio externo oculto por la caché y visible tras invalidar; escritura bloqueada por un
    `FOR UPDATE` ⇒ `timeout` en 5,0 s; BD inalcanzable ⇒ `StaffUserStoreError`). La tabla acepta nombres con NBSP o
    tabulador final y con emoji (45 puntos de código = 85 unidades UTF-16): el Zod también.
    **Para 8.6:** (a) el `sv` incluye el hash ⇒ un rehash o cambio cierra las otras sesiones de esa persona; reemitir la
    cookie actual. (b) Una escritura con `timeout` puede haberse aplicado igual (medido: el `bump` abandonado se
    confirmó al soltar el bloqueo, epoch 3); una lectura de otra petición entre el timeout y ese commit puede cachear
    el valor previo ≤ 60 s. (c) `findStaffUserByEmail` devuelve también usuarios inactivos: decide el llamador.
    `/code-review high`: 10 hallazgos, **10 aplicados**: #1/#8 `findByEmail` ya no escribe en la caché (una lectura de
    login que terminaba tras una escritura volvía a meter la fila vieja); #2 TTL desde el inicio y no se guarda una
    lectura más lenta que el TTL (vía `ttlFlight`); #3 `btrim()` solo quita espacios ASCII ⇒ el Zod solo rechaza
    espacio inicial/final (antes: una fila válida con NBSP = usuario inexistente); #4 longitudes en puntos de código
    (`char_length`), también en el corte previo de `findByEmail`; #5 timeout por mensajes exactos de pg/pg-pool (+ el
    tercero, `Connection terminated due to connection timeout`) y SQLSTATE 57014, no por `/timeout/i`; #6/#7 caché
    sobre `ttlFlight` (desaparecen el mapa de generaciones sin tope y la copia de la lógica; tope de entradas retirado:
    solo llegan ids de tokens firmados); #9 objetos congelados; #10 `refine` muerto de fecha.

- [x] **8.4 — Script de gestión de usuarios** 👤 (lo corre Jean)
  - Modelo: **Opus** — crea credenciales y escribe en BD.
  - Archivos: `scripts/usuarios.ts` (nuevo) + test de las funciones puras.
  - Cambio: §13.2-E. Rechaza salida no-TTY; nunca imprime hashes; contraseña temporal solo en pantalla.
  - Aceptación: crear/resetear/desactivar/cerrar-sesiones contra BD local; `audit_events` con el evento y sin datos
    personales; ningún `console.log` del hash ni de la temporal fuera del único print.
  - Commit: `feat(scripts): manage staff users from the terminal`
  - Depende de: 8.2, 8.3.
  - **Resultado (2026-10-12):** `scripts/usuarios.ts` + `src/test/usuariosScript.test.ts` (26 tests: parser, contraseña,
    TLS, filas de auditoría y `runCommand` contra una BD simulada). Comandos `crear --email --nombre --rol
    admin|recepcion` (`recepcion` = `employee`), `resetear`, `desactivar`, `reactivar`, `cerrar-sesiones`, `listar`
    (columnas explícitas, sin hash), `--ayuda`. Cada cambio es **una transacción con su fila de auditoría**
    (`lock_timeout` 5 s, `statement_timeout` 15 s): `staff.user_created` (`detail.role`), `staff.password_reset`,
    `staff.user_deactivated`, `staff.user_reactivated`, `staff.sessions_revoked`; `actor_role = 'system'`,
    `actor_user_id` NULL, id del afectado en `related_id`; la fila pasa por `sanitizeAuditEvent` al escribirse (si la
    rechaza, se revierte todo). Contraseña temporal: 20 símbolos de un alfabeto de 56 sin 0/O/1/l/I (`randomBytes`
    con descarte de bytes ≥ 224, sin sesgo), en grupos de 4 con guiones (24 caracteres, ~116 bits); se imprime una vez
    por stdout **solo si stdout es TTY** (si no, se niega antes de generar, derivar o conectar); a la BD va solo el hash
    (`hashPassword`, 2^17). `resetear` pone `must_change_password = true` y sube `session_epoch`; `desactivar` pone
    `active = false` y sube `session_epoch` (reactivar no revive tokens viejos) y **se niega a dejar 0 admins activos**
    (bloquea a todos los admins activos en orden de id antes que al afectado). TLS: verificado con
    `SUPABASE_DB_CA_CERT`; sin CA solo `localhost`/loopback; se rechaza una URL con `?host=`, `?hostaddr=`, `?ssl*=` o
    `?uselibpqcompat=` (pg los aplica **encima** de la opción `ssl`: `?sslmode=disable` apagaría el TLS — medido con
    `pg-connection-string`). Un error se imprime solo por su mensaje (el `detail` de pg puede citar el hash).
    **Medido** contra Postgres 16.14 local con `SQL_C19` + `SQL_T3_auditoria` + `SQL_T5_cola` + `SQL_T8_identidad`
    (TTY simulada con `script`): crear ×4, duplicado ⇒ exit 1 sin print; la temporal verifica con `verifyPassword` y
    `needsRehash` = false (N = 131072); resetear cambia hash, `must_change_password` y epoch; desactivar ×2 (segundo:
    «ya estaba», sin evento), última admin ⇒ rechazo; reactivar; cerrar-sesiones; inexistente ⇒ exit 1 sin evento;
    salida a archivo ⇒ exit 1, 0 bytes en stdout. `audit_events`: 1 fila por cambio, `actor_user_id` NULL, **0 filas**
    que contengan correo, nombre o `scrypt`. Carrera: dos `desactivar` simultáneos sobre los 2 únicos admins, 4 rondas
    (una con el bloqueo retenido 2 s por otra transacción) ⇒ siempre exactamente 1 admin activo.
    `/code-review high`: 10 hallazgos, 8 aplicados: #1/#2 `?host=`/`?sslmode=` en la URL pasaban por encima del TLS
    (rechazados; host vacío también, pg caería a `PGHOST`); #3/#4 correo y nombre rechazan invisibles (`\p{C}`,
    U+2028/2029: ESC, U+202E, ancho cero), `listar` los enmascara; #6 `resetear` sube el epoch (no depende de que 8.6
    meta el hash en `sv`); #7 auditoría vía `sanitizeAuditEvent` al escribir (`tsx` resuelve los `@/` internos por
    `tsconfig`); #9 opción repetida, opciones sin comando y `--ayuda` con comando ⇒ error, no «ayuda, exit 0»; #10
    `preflight` único (ayuda + TTY) para `main` y `runCommand`. #5 (nombres de evento ≠ §13.2-H) ⇒ se corrige §13.2-H:
    `staff.password_changed` queda para el cambio por la propia persona (8.8). #8 descartado: el SQL del script va por
    email, en transacción con su auditoría; el del almacén va por id y sin auditoría (otro llamador, otro contrato).

- [x] **8.5 — Rate limit por email e IP, atómico, con purga**
  - Modelo: **Opus** — autenticación.
  - Archivos: `src/mappers/loginRateLimit.ts`, `src/services/loginRateLimitStore.ts` (+ tests), `src/services/clientIp.ts`
    (nuevo, ≤ 30 líneas).
  - Cambio: §13.2-D pasos 2, 3, 5, 6, 7. Cierra B2, B3, B4 y el ítem de §H «`login_rate_limits` crece sin tope».
  - Aceptación: 10 intentos concurrentes al mismo email ⇒ exactamente 5 llegan a scrypt (test con BD o con el
    contrato SQL simulado); IP en 30; un email bloqueado no bloquea otro email de la misma IP; la purga borra filas
    viejas y no las bloqueadas; sin IP ⇒ solo email.
  - Commit: `fix(auth): make login throttling atomic per email and per IP`
  - Depende de: 8.1.
  - **Resultado (2026-10-13):** `reserveLoginAttempt(email, ip)` / `releaseLoginAttempt(reserva, "success" |
    "not_checked")` sustituyen a `read/writeRateLimitState`. Una transacción (`statement_timeout` y `lock_timeout` 2 s,
    un solo viaje): **purga** (≤ 100 filas con `updated_at` > 1 h y sin bloqueo vigente, `FOR UPDATE SKIP LOCKED`, más
    antiguas primero, nunca las propias) ⇒ **bloquea** IP y luego email con un upsert `ON CONFLICT (email_hash) DO
    UPDATE` (crea la fila si falta y la bloquea; si la purga la borró entre medias, Postgres reintenta el insert) ⇒ el
    mapper puro `decideAttempt` cuenta el intento **antes** de scrypt en todas las claves, o bloquea si **cualquiera**
    está bloqueada (sin contar nada). El 5.º intento (30.º por IP) pasa y bloquea el siguiente. Éxito: fila de email a
    cero (como antes) y en la de IP solo se quita este intento; `missing_credentials` devuelve el intento en las dos;
    un error inesperado lo conserva (pudo haber derivación). `releaseAttempt` recalcula un bloqueo que contó el intento
    devuelto (28 fallos + A + typo de B que bloquea + éxito de A ⇒ 29 ⇒ sin bloqueo). Claves `HMAC(JWT_SECRET,
    "rl:<kind>:" + valor)` en `email_hash` (PK intacta, nota de §13.2-A). `clientIp.ts`: solo `x-real-ip` (nunca
    `x-forwarded-for`); IPv6 agrupada por /64; IPv4-mapeada (cualquier grafía) ⇒ IPv4; inválida ⇒ sin límite por IP.
    **Fallo:** abierto ante error inmediato (como antes); **cerrado** ante timeout (`55P03`, `57014`, espera del pool):
    un atacante los provoca inundando una clave y cada uno sería una adivinanza gratis ⇒ «Espere 1 minuto», nada contado.
    **Medido** contra Postgres 16.14 local con la tabla de producción (columnas leídas del catálogo vía MCP, solo
    lectura: `attempts jsonb NOT NULL DEFAULT '[]'`, `locked_until bigint`, `kind`, `updated_at`; fase 0 ya aplicada) +
    la parte de `SQL_T8_identidad.sql` sobre la tabla: 10 concurrentes al mismo email ⇒ **5/5 rondas, exactamente 5**
    llegan a scrypt; 40 de una IP con emails distintos ⇒ **30**; email bloqueado no bloquea otro email de la misma IP;
    sin IP 40/40 y 0 filas `ip`; purga: 150 viejas ⇒ 50 tras un login (100), 0 tras el segundo; la retenida por otra
    transacción, la bloqueada y la de 59 min se quedan; reserva con fila retenida 5 s ⇒ bloqueado en **2.003 ms**; 200
    concurrentes cruzados (7 emails × 5 IP) ⇒ **0 errores** (sin interbloqueos). Tests: contrato SQL simulado con
    bloqueos de fila reales (26; mutación «sin bloqueo» ⇒ fallan los de 10 y 40 concurrentes), mapper, `clientIp`,
    página. **Efecto del despliegue:** las filas viejas (`sha256` hex) ya no se leen ⇒ los contadores vigentes vuelven
    a 0 y la purga las borra en ≥ 1 h; rotar `JWT_SECRET` también los reinicia. `scripts/migrate-blob-to-postgres.ts`
    (único uso, ya corrido) escribe el formato viejo: no volver a correrlo.
    `/code-review high`: 10 hallazgos, 6 aplicados: #1 timeouts provocables ⇒ fail-closed; #3 `releaseAttempt` dejaba
    un bloqueo con < máx. intentos (F8 en la IP de la clínica); #5 purga antes de bloquear las filas propias; #6 los
    dos `SET LOCAL` en un viaje; #7 IPv4-mapeada en otras grafías caía en un /64 compartido; #10 sin alias
    `MAX_ATTEMPTS…` y `policy` obligatoria en `recordFailure` (un llamador no puede aplicar 5/IP por omisión).
    Descartados: #2 (`attempts` tiene DEFAULT en producción, leído del catálogo); #4 el éxito borra intentos en vuelo
    del mismo email (comportamiento previo, ≤ 5 más por éxito, documentado en el código); #8 script de migración
    (nota arriba); #9 reutilizar `inTransaction` de `claimReconciliationStore.ts` metería el módulo de reconciliación
    de Siigo en el login y no fija los timeouts.

- [x] **8.6 — Token v2 y `verifySession()`**
  - Modelo: **Opus** — sesión y autorización.
  - Archivos: `src/services/jwt.ts`, `src/services/auth.ts`, `src/services/routeGuard.ts` (+ tests; `proxy.ts` solo
    cambia el import si hace falta).
  - Cambio: §13.2-C. `verifySessionOptimistic` (proxy) y `verifySession` (DAL). Modo compartido con `sub` `legacy:*` y
    el `cv` de A-3 intacto mientras `LEGACY_SHARED_LOGIN=on`. 503 si la BD falla.
  - Aceptación: usuario desactivado ⇒ 401 en ≤ 60 s; contraseña cambiada ⇒ token viejo 401; rol cambiado en BD ⇒ el
    token viejo no obtiene admin; BD caída ⇒ 503 en `routeGuard`, proxy sigue dejando pasar; `legacy:*` rechazado con
    el modo apagado.
  - Commit: `feat(auth): bind sessions to individual staff users`
  - Depende de: 8.3.
  - **Resultado (2026-10-13):** token v2 `{ sub, role, sv, mcp, email, iat, exp }` (`jwt.ts`: forma estricta;
    `admin` se **deriva** de `role` al decodificar, nunca se lee del token; un token v1 `{ email, admin, cv }` no
    pasa ⇒ **un relogin forzado al desplegar**, como A-3). **Desvío de archivos:** lo que no hace I/O vive en
    `src/services/sessionToken.ts` (nuevo): `credentialFingerprint` (movida desde `auth.ts`, re-exportada),
    `isLegacySharedLoginEnabled` (`LEGACY_SHARED_LOGIN`: solo `off` lo apaga, ausente = encendido), `staffSessionVersion`
    (`HMAC("user:" + id + ":" + hash + ":" + epoch)`), `signStaffSessionToken`, `signLegacySessionToken`,
    `sessionUserId` (`legacy:*` ⇒ `null`, para 8.10/8.12) y `verifySessionOptimistic`. Motivo: `auth.ts` lee
    `staff_users` (pg) y el proxy no debe importar un cliente de BD (13.1-D); un test del grafo de imports lo fija
    (mutación «proxy importa `auth.ts`» ⇒ falla). `auth.ts`: `verifySession` (DAL) = optimista + fila por `sub`
    (caché 60 s de 8.3) ⇒ `active`, `role`, `sv` y `mcp` iguales al token; error de BD ⇒ `StaffUserStoreError` sube
    (nunca `null`). Token compartido: `sub` `legacy:<rol>` + `sv` = el `cv` de A-3, sin leer la BD, rechazado con el
    modo apagado; `authenticate` sigue con el par de env (8.7 añade la tabla) y con el modo apagado responde
    `invalid_credentials` tras la misma derivación. `routeGuard`: `StaffUserStoreError` ⇒ **503
    `session_store_unavailable`** (`routeAuthz.SESSION_STORE_UNAVAILABLE`); `proxy.ts`: `verifySessionOptimistic`.
    Consumidores: `withAudit` (error de BD ⇒ log + sin evento: comparte la lectura del guard, que ya respondió 503),
    `settings` y `settings/profile` (error de BD ⇒ `error.tsx`, «Intentar de nuevo»), `login` (error de BD ⇒ muestra
    el formulario; otro error se propaga). Fixture `src/test/staffSession.ts` (fila + token de persona);
    `sessionRequest.ts` firma tokens `legacy:*` (los ~13 archivos de rutas no necesitan mock de BD).
    **Aceptación (tests, almacén real sobre pool falso y reloj falso):** desactivado ⇒ pasa a 59.999 ms (caché) y
    `null` a los 60.000 ms; contraseña cambiada ⇒ token viejo `null`; `cerrar-sesiones` en la misma instancia ⇒
    `null` al instante; admin degradado ⇒ `requireAdmin` 401 (y empleado promovido ⇒ 401, relogin); BD caída ⇒ 503
    en `routeGuard` y el proxy deja pasar (200); `legacy:*` con `off` ⇒ 401 en proxy y guard. Test 2.15
    (`queueReadCache.test.ts`): `ttlFlight` se alcanza ahora vía `staffUserStore`; ese camino se salta
    (`reachableFrom(…, skip)`), cualquier otro sigue fallando.
    `/code-review high`: 9 hallazgos, 4 aplicados: #4 `withAudit` omitía el evento sin log; #5 el test 2.15 había
    perdido `ttlFlight` (restaurado con el salto acotado); #6 patrón uuid duplicado ⇒ `STAFF_ID_PATTERN` único en
    `schemas/staffUser.ts` (su import de tipo pasa a `jwt.ts` para no arrastrar `auth.ts` al proxy); #9 el login
    tragaba cualquier error. Descartados: #1 páginas de ajustes sin `catch` (caen en `error.tsx`, que ya ofrece
    reintentar: ni 401 ni éxito); #2 `mcp` no se impone en rutas ⇒ es **8.8** (nadie recibe un token de persona antes
    de 8.7); **para 8.8: imponerlo también en `routeGuard`, no solo en el proxy**; #3 el rehash silencioso cambia el
    `sv` y cierra las otras sesiones de esa persona ⇒ es el diseño de §13.2-C (8.3 nota a), ocurre una vez por subida
    de parámetros; #7 HMAC por verificación (µs; cachearlo añade estado); #8 email del token sin comparar con la fila
    (solo se muestra; no hay comando que cambie un email; 8.14 mostrará `display_name` de la fila).

- [x] **8.7 — Login por persona**
  - Modelo: **Opus** — autenticación.
  - Archivos: `src/app/login/page.tsx`, `src/services/auth.ts` (`authenticate`), `src/mappers/auth.ts` (+ tests).
  - Cambio: §13.2-D pasos 1, 4, 5; señuelo memoizado; mensajes sin enumeración (inexistente = desactivado = clave
    errónea).
  - Aceptación: una sola derivación por intento en todas las ramas (espía sobre `verifyPassword`); `auth.login` con
    `actor_user_id`; env siguen entrando con el modo encendido.
  - Commit: `feat(auth): authenticate staff against the users table`
  - Depende de: 8.2, 8.5, 8.6.
  - **Resultado (2026-10-13):** `authenticate(email, password)` ⇒ `{ token, admin, userId }`. Orden: (1) con
    `LEGACY_SHARED_LOGIN` encendido, diagnóstico de los dos hashes de env **para todo intento y antes de leer la tabla**
    (un hash roto ⇒ `missing_credentials` para cualquier correo; apagado ⇒ las env ni se miran); (2)
    `lookupStaffUserByEmail` (nuevo en `staffUserStore.ts`: `found` | `absent` | `unusable`; `findStaffUserByEmail` queda
    como envoltorio); (3) candidato: fila activa ⇒ su hash; fila desactivada **o inutilizable** (no pasa el Zod) ⇒
    señuelo, aunque un par de env tenga ese correo (la fila gana); sin fila y modo encendido ⇒ par de env; si no ⇒
    señuelo; (4) **un solo `verifyPassword`** en todas las ramas; inexistente = desactivado = clave errónea ⇒
    `invalid_credentials` (mismo mensaje). Señuelo: `decoyPasswordHash()` (nuevo en `passwordHash.ts`): formato
    `scrypt.` con los `SCRYPT_PARAMS` vigentes, sal y «derivada» aleatorias, **sin derivar** para crearlo, memoizado
    por instancia. Error al leer `staff_users` ⇒ `store_unavailable` («No se pudo verificar el acceso…») **antes de
    derivar**; la página devuelve el intento (`not_checked`). Éxito de persona: rehash si `needsRehash` (condicionado al
    hash verificado; fallo ⇒ log, el login sigue) y token con el hash que quedó en la fila; `last_login_at` vía
    `recordLogin` **con `after()`** tras responder (nunca lanza). `auth.login` lleva `actor_user_id` (columna nueva en
    `auditEventSchema` + `INSERT`, uuid o `NULL`; el resto de eventos en 8.12). `loginFormSchema`: máximo 128.
    **Desvío:** el mínimo de 15 de la pregunta 4 **no** se aplica al login (las contraseñas compartidas de env pueden
    ser más cortas y siguen entrando hasta la fase 4) ⇒ va donde se elige la contraseña, **8.8**. `withAudit`/`schedule`
    sin cambios.
    **Aceptación (tests):** espía sobre `verifyPassword` (`authTiming.test.ts`): 1 llamada en inexistente, desactivado
    (contra el señuelo, no contra su hash), contraseña errónea, éxito, par de env con el modo apagado; **0** con la tabla
    caída; señuelo idéntico entre llamadas y con N=2^17. `auth.login` con `actor_user_id` (página: parámetro 12) y
    `NULL` para `legacy:*`; env siguen entrando con el modo encendido (tests de A-3 intactos) y dejan de entrar con
    `off`. Mutación «desactivado usa su hash» ⇒ 2 tests fallan.
    `/code-review high`: 8 hallazgos, 5 aplicados: #1 el diagnóstico de env solo para los correos compartidos los
    respondía al instante con otro mensaje y sin contar el intento (oráculo de enumeración sin límite) ⇒ diagnóstico
    para todo intento antes de leer la tabla; #4 una fila corrupta = «no existe» caía al par de env ⇒ `unusable`; #6
    `last_login_at` fuera del camino crítico (`after()`); #7 comentario falso en la página; #8 formato del señuelo
    copiado ⇒ `decoyPasswordHash()` dueño en `passwordHash.ts`. Descartados: #3 `mcp` no se impone ⇒ es **8.8** (sin
    despliegue entre 8.7 y 8.8); #5 tabla caída bloquea también las env ⇒ intentar el par de env sin poder leer la
    tabla daría un oráculo de los correos compartidos durante la caída y con la BD caída la app no funciona igual; #2
    timing: el señuelo deriva a 2^17 y los hashes de env a 2^14 responden ~400 ms antes ⇒ revela los **dos correos
    compartidos** (no los de las personas, todos a 2^17 por el script). No se iguala sin una segunda derivación.
    **👤 Jean, antes de desplegar T8 (fase 1):** regenerar `ADMIN_PASSWORD_HASH` **y** `EMPLOYEE_PASSWORD_HASH` con
    `scripts/gen-password-hash.ts` (salen a 2^17); el `console.warn` de cada login lo recuerda mientras no se haga.

- [x] **8.8 — Cambio de contraseña obligatorio**
  - Modelo: **Opus** — autenticación.
  - Archivos: `src/app/settings/password/page.tsx` (nuevo), `src/proxy.ts` (redirección `mcp`), `src/components/
    PasswordChangeForm.tsx` (nuevo) (+ tests).
  - Cambio: §13.2-E, segunda viñeta. Contraseña nueva: **mínimo 15, máximo 128** (`PASSWORD_MAX_LENGTH` de
    `mappers/auth.ts`; pregunta 4) y con la misma normalización que el login (`trim`, como `loginFormSchema`).
  - Aceptación: con `mcp` toda página redirige y toda API responde 403 `password_change_required` salvo la de cambio
    y el logout; tras cambiar, la sesión sigue viva con el `sv` nuevo y las demás sesiones de esa persona mueren.
  - Commit: `feat(auth): force a password change on first login`
  - Depende de: 8.7.
  - **Resultado (2026-10-13):** `proxy.ts`: token con `mcp` ⇒ toda página (también las de admin y para un admin)
    redirige a `/settings/password` y toda API responde **403 `password_change_required`**; solo pasa ese path exacto
    (GET y los POST de sus server actions: el cambio y el logout). **También en `routeGuard`** (lo pidió la revisión de
    8.6): `resolveRouteAccess` lo aplica después del 401 y antes del rol (`PASSWORD_CHANGE_REQUIRED`,
    `PASSWORD_CHANGE_PATH` en `routeAuthz.ts`, un solo literal para las dos capas); `settings` y `settings/profile`
    redirigen además desde el servidor. `passwordChangeSchema` (`mappers/auth.ts`): `trim` como el login, mínimo **15
    caracteres (code points)**, máximo 128 en las mismas unidades que `loginFormSchema` (lo que se fija siempre se puede
    teclear en el login), confirmación igual, distinta de la actual. `changeStaffPassword` (`auth.ts`): `legacy:*` ⇒
    `shared_login`; fila **fresca** (invalida la caché) que debe seguir emitiendo esa sesión (activa, rol, `mcp` y
    `sv` iguales) o `session_changed`; nueva = email ⇒ `password_equals_email`, ambos **antes de derivar**; una derivación
    para la actual (`invalid_current_password`), otra para la nueva; token nuevo con `mcp = false`. Página: mismo
    limitador del login (`reserveLoginAttempt` con el email de la sesión) **antes** de derivar; clave errónea queda
    contada, el resto devuelve el intento; éxito ⇒ `success`, cookie de sesión y de rol reemitidas, `redirect("/")`,
    `staff.password_changed` (`actor_user_id` = `related_id` = la persona, sin `detail`) con `after()`. Sesión
    compartida ⇒ texto explicativo, sin formulario. Enlace «Cambiar contraseña» en Configuración.
    **Desvío:** `CHANGE_STAFF_PASSWORD_SQL` pasa a ser condicional (`AND password_hash = $3 AND active`): un `resetear` o
    `desactivar` entre la lectura y la escritura gana y el cambio responde `session_changed`, en vez de pisarlo.
    **Aceptación (tests):** proxy: 6 páginas ⇒ 307 a `/settings/password` y 5 API ⇒ 403 `password_change_required` para
    empleado y admin; el path exacto pasa (GET/POST), `/settings/passwords` y `/settings/password/x` no. `routeGuard`
    sin proxy: `requireSession`/`requireAdmin` ⇒ 403 con `mcp`. Tras cambiar (almacén real sobre tabla falsa): el token
    nuevo verifica con `mcp = false` y el de otro equipo ⇒ `null` al instante en esa instancia (≤ 60 s en las demás,
    §13.2-C); el token `mcp` viejo ⇒ 401 en `routeGuard`. Página: orden limitador → cambio → `success` → cookies →
    redirect; evento sin email ni contraseñas ni IP. Total **3876/3876**, `tsc` y `next build` limpios.
    `/code-review high`: 8 hallazgos, 5 aplicados: #1 **la fila fresca no se comparaba con el `sv`/`mcp` de la sesión**:
    una sesión ya revocada por `cerrar-sesiones`, aún aceptada por la caché de 60 s, podía cambiar la contraseña y
    obtener un token con el epoch nuevo (mutación «sin comparar `sv`» ⇒ 2 tests fallan); #2 error inesperado sin log;
    #4 formulario sin `catch`; #6 mensaje de bloqueo duplicado ⇒ `lockoutMessage()`; #7 cast ⇒ `PasswordChangeResult`.
    Descartados: #3 la exención por path deja llegar cualquier `Next-Action` a esa ruta ⇒ es igual con los roles en
    cualquier página; hoy ninguna server action hace trabajo privilegiado (anotado en `proxy.ts`: una que lo haga debe
    comprobar sesión y `mcp` ella misma); #5 helper de sesión para páginas (refactor fuera de alcance); #8 doble lectura
    de `staff_users` por envío (acción rara; la lectura fresca es la que decide).

- [x] **8.9 — Actor en los almacenes de claims e historial**
  - Modelo: **Opus** — `invoice_claims`/`credit_note_claims` y filas fiscales.
  - Archivos: `invoiceClaims.ts`, `creditNoteClaims.ts`, `invoiceHistoryStore.ts` (+ tests).
  - Cambio: parámetro `actorUserId: string | null` (obligatorio en la firma, `null` explícito para el sistema) en
    `acquireInvoiceClaim`, `acquireAnnulmentClaim`, `acquireCreditNoteClaim`, `recordInvoiceEmission`,
    `recordAnnulment`, `markOriginalAnnulled`, `recordPartialCreditNote`. Ningún `WHERE` ni estado cambia.
  - Aceptación: tests de SQL: las columnas se escriben en la misma sentencia/transacción; re-claim tras anulación
    sobrescribe `attempt_by`; snapshot de tests de estados sin cambios.
  - Commit: `feat(claims): record which staff member started each attempt`
  - Depende de: 8.1.
  - **Resultado (2026-10-13):** `actorUserId: string | null` obligatorio en las 7 funciones. Claims: `attempt_by` en
    la **misma sentencia** que toma el claim (`INSERT … ON CONFLICT` con `attempt_by = EXCLUDED.attempt_by` en el
    `DO UPDATE` de `acquireInvoiceClaim`/`acquireCreditNoteClaim`; `attempt_by = $3` en el `UPDATE` guardado de
    `acquireAnnulmentClaim`); `WHERE`, `RETURNING` y estados intactos. Historial: `insertHistoryRow(client, entry,
    emittedBy)` escribe `emitted_by` en el `INSERT` (`DO NOTHING` ⇒ una fila existente conserva el suyo);
    `markOriginalAnnulled(…, annulledBy)` escribe `annulled_by` en el mismo `UPDATE … AND status <> 'Annulled'`;
    `writeAnnulmentRows` recibe el actor (NC `emitted_by` + original `annulled_by`). Todo dentro de la transacción de
    `writeInTransaction`: un fallo ⇒ `ROLLBACK` y ninguna columna de actor queda escrita.
    Llamadores con `null` explícito hasta su tarea: rutas (**8.10**), `claimReconciler.ts` e `invoiceHistoryRepair.ts`
    (**8.11**), `scripts/verificar-lock-nc.ts`.
    **Desvíos (de `/code-review high`):** (a) `releaseAnnulmentClaim` pone `attempt_by = NULL`: la anulación sobrescribió
    al emisor y, si Siigo no creó nada, un claim `emitted` no puede quedar a nombre de quien no emitió la factura;
    (b) aceptación tardía de la DIAN (`dianCreditNoteStore.ts`, 11.9): `annulled_by` = `emitted_by` de la fila de la
    NC (quien la pidió), no `NULL` — ninguna tarea cubría ese camino; (c) la reparación usa `markOriginalAnnulled` en
    vez de su copia del `UPDATE` (un solo sitio para `annulled_by` en 8.11).
    **Para 8.11:** `attempt_by` describe **solo el intento vigente** del claim: un claim `annulled`/`annulling` lleva
    al anulador, no al emisor. Reparar la **factura** desde un claim que pasó por anulación no debe copiar
    `attempt_by` a `emitted_by` (⇒ `NULL`). Riesgo aceptado: un id de sesión que ya no exista en `staff_users` hace
    fallar la FK ⇒ en el claim, la emisión no empieza (lado seguro); en la fila, `persisted: false` y la fila queda
    para la reparación (D3, sin documento perdido). `staff_users` no se borra (solo `desactivar`).
    **Aceptación (tests):** fakes que leen el SQL (columna, ranura de `VALUES`, `EXCLUDED.attempt_by`, `= $3`):
    `attempt_by` en la misma sentencia y parámetro; re-claim tras `annulled` sobrescribe (también a `NULL`); claim
    perdido o anulación rechazada/de otra factura no lo tocan; las transiciones de cierre no lo escriben; `emitted_by`
    en el `INSERT` dentro de `BEGIN…COMMIT`; fallo ⇒ ninguna fila; `annulled_by` solo con NC `Accepted`.
    Mutaciones «sin `attempt_by = EXCLUDED.attempt_by`» y «sin `attempt_by = $3`» ⇒ tests fallan. Tests de estados
    sin cambios salvo 4 aserciones que fijaban la lista exacta de parámetros. **Postgres 16 real** (tablas mínimas +
    los `ALTER` literales de `SQL_T8_identidad.sql`, stores reales): **14/14** (emisión → anulación → re-claim, NC
    parcial, re-claim tras `annulled`, liberación, FK `23503` con id inexistente). Total **3908/3908**, `tsc` y
    `next build` limpios.
    `/code-review high`: 7 hallazgos, 3 aplicados (a–c arriba). Descartados: #4 reconciliador con `null` ⇒ es **8.11**
    (orden 8.10 → 8.11 sin despliegue entre medias); #5 `COALESCE` en conflicto ⇒ cambiaría `DO NOTHING` por
    `DO UPDATE` y el `rowCount` del que depende `already_present` de la reparación; #6 `scripts/smoke-h11.ts` ya era una
    copia desfasada (sin las columnas de T6) y corre con claims nuevos; #7 duplicación entre fakes de dos archivos
    de test, patrón del repo (cada test lleva su fake).

- [x] **8.10 — Rutas fiscales pasan el actor**
  - Modelo: **Opus** — rutas de emisión y anulación.
  - Archivos: `invoices/route.ts`, `credit-notes/route.ts`, `partial-credit-notes/route.ts` (+ tests).
  - Cambio: el id sale de `guard.payload` (8.6), nunca del cuerpo; `legacy:*` ⇒ `null`.
  - Aceptación: un cuerpo con `emittedBy` falso se ignora (test); la fila de historial lleva el id de la sesión.
  - Commit: `feat(invoices): stamp the emitting staff member on fiscal rows`
  - Depende de: 8.6, 8.9.
  - **Resultado (2026-10-13):** cada ruta calcula `actorUserId = sessionUserId(guard.payload)` una vez, justo tras
    `requireSession`, y lo pasa a los 6 sitios que llevaban `null`: `acquireInvoiceClaim` + `recordInvoiceEmission`
    (factura, también la reconciliada tras un POST ambiguo: comparten el cierre `emitted`), `acquireAnnulmentClaim` +
    `recordAnnulment` (anulación, también la reconciliada), `acquireCreditNoteClaim` + `recordPartialCreditNote` (NC
    parcial). Ningún esquema de petición gana campo de actor. Cuerpo con `emittedBy`/`actorUserId`: factura y NC
    parcial ⇒ Zod lo descarta (200, se usa la sesión); anulación ⇒ **400** (`creditNoteRequestSchema` ya es
    `.strict()`), sin claim ni POST. Llamador con `null` que queda: solo `scripts/verificar-lock-nc.ts`.
    **Aceptación (tests):** sesión de persona (fixture `staffSession`; los fakes de BD responden la lectura de
    `staff_users`, que llega como objeto `{ text, values, query_timeout }`) ⇒ `attempt_by` (parámetro del claim) y
    `emitted_by` (`$14` del `INSERT INTO invoices`) = `STAFF_ID`; anulación ⇒ además `annulled_by` (`$3`) del original;
    caminos reconciliados ⇒ igual; `legacy:*` ⇒ `NULL` en todos; el id falso del cuerpo no aparece en ninguna sentencia;
    el evento de auditoría lleva el mismo `actor_user_id`. **6/6 mutaciones** (cada sitio de vuelta a `null`) ⇒ tests
    fallan. Total **3953/3953**, `tsc` y `next build` limpios. Intermitente ajeno al cambio:
    `queueStateStore.test.ts` («bounded on the server by what is left of the 5 s», test de tiempo) falló 2 de 6
    corridas completas bajo carga; pasa aislado.
    `/code-review high`: 7 hallazgos, 2 aplicados (#3 test del camino reconciliado de la anulación; #6 `asPerson`
    reutiliza `makeRequest` con cookie opcional en vez de copiar la derivación de `sentItems`). Descartados: #1 un
    claim que pasó por una anulación liberada pierde al emisor ⇒ límite aceptado en 8.9/8.11 (`attempt_by` = solo el
    intento vigente); #2 la NC parcial verifica el argumento, no el parámetro SQL ⇒ el SQL de `attempt_by` lo fijan
    los tests de `creditNoteClaims` (8.9); #4 el 400 de la anulación prueba `.strict()` ⇒ es el contrato vigente de
    esa ruta, y es más estricto que «se ignora»; #5 que `requireSession` devuelva `userId` ⇒ refactor de 6 rutas
    (incluye las de 8.12), fuera de alcance; #7 `withAudit` vuelve a verificar la sesión ⇒ diseño de 8.12 (caché de
    60 s de 8.3), fuera de alcance.

- [x] **8.11 — Reconciliación y reparación copian `attempt_by`**
  - Modelo: **Opus** — reconciliación.
  - Archivos: `claimReconciliationStore.ts`, `invoiceHistoryRepair.ts` (+ tests).
  - Cambio: §13.2-F, fila de T6. Sin cambio de decisión ni de tope de peticiones.
  - Aceptación: claim `pending` con `attempt_by` reconciliado ⇒ fila con `emitted_by` = ese id; sin `attempt_by` ⇒ `NULL`.
  - Commit: `feat(reconcile): carry the attempt owner onto reconciled rows`
  - Depende de: 8.9.
  - **Resultado (2026-10-13):** `attempt_by` se lee **bajo el bloqueo del claim**, en la misma transacción que la fila.
    Reconciliación: `closeFoundInvoice` devuelve `attemptBy` con `RETURNING attempt_by` del mismo `UPDATE` guardado
    por identidad (sigue siendo atómico si el cliente no está en transacción) ⇒ `insertHistoryRow(…, attemptBy)`;
    `lockClaimIdentity` expone `attemptBy` ⇒ el cierre de `annulling` pasa el anulador a `writeAnnulmentRows` (NC
    `emitted_by`; original `annulled_by` solo si `Accepted`, regla 11.9a sin cambios; NC no aceptada ⇒ su fila igual
    lleva al anulador, que la aceptación tardía copia luego al original). Reparación: `claimStillConfirms` devuelve
    `attempt_by` del claim re-bloqueado (`invoice_claims` o `credit_note_claims`) ⇒ `emitted_by` de la fila y
    `annulled_by` del original; `already_present` conserva el suyo. Ninguna decisión, estado ni tope de peticiones
    cambia. Llamadores con `null` que quedan: solo las rutas (**8.10**) y `scripts/verificar-lock-nc.ts`.
    **Desvío:** `releaseAnnulmentIfProven` (`annulling` → `emitted` por ausencia probada) ahora pone
    `attempt_by = NULL`, igual que `releaseAnnulmentClaim` (8.9 a): sin esto, un claim `emitted` quedaba a nombre del
    anulador y una reparación posterior de la factura lo habría copiado a `emitted_by`. Con eso, todo camino a
    `emitted` deja el emisor o `NULL`, nunca al anulador.
    **Aceptación (tests):** fakes que leen el SQL (columna seleccionada / `RETURNING` / `attempt_by = NULL` en el
    `SET`): reconciliado con `attempt_by` ⇒ `emitted_by` = ese id; sin él ⇒ `NULL`; anulación ⇒ anulador en NC y
    original (el original conserva su `emitted_by`); NC `Rejected`/`Draft` ⇒ solo la NC; parcial ⇒ `emitted_by` de
    `credit_note_claims`; valor leído bajo el re-bloqueo, no antes; check/ausencia/ambigua no tocan `attempt_by`.
    **9/9 mutaciones** (cada `null` en lugar del actor, cada columna fuera del `SELECT`/`RETURNING`, sin
    `attempt_by = NULL`) ⇒ tests fallan. **Postgres 16 real** (tablas mínimas + `ALTER` literales de T6/T11/T8,
    stores reales, Siigo simulado): **5/5** (reconciliado con/sin actor, anulación reconciliada con FK reales,
    liberación por ausencia ⇒ `attempt_by NULL`, reparación de factura/NC total/NC parcial). Total **3926/3926**,
    `tsc` y `next build` limpios.
    `/code-review high`: 4 hallazgos, 2 aplicados (condición redundante en `closeFoundInvoice`; test de la rama NC
    no aceptada). Descartados: #1 una factura huérfana cuyo claim pasó por una anulación liberada se repara con
    `emitted_by NULL` aunque el emisor se supo ⇒ límite aceptado en 8.9 (`attempt_by` = solo el intento vigente);
    arreglarlo exige otra columna (cambio de esquema, fuera de alcance; caso raro: emisión con `persisted: false` +
    anulación rechazada antes de reparar); #2 mover el cierre de anulación a una función del store ⇒ refactor sin
    cambio de comportamiento, fuera de alcance.

- [x] **8.12 — `actor_user_id` en la auditoría**
  - Modelo: **Sonnet** — columna ya creada; fontanería con tests, sin estado fiscal.
  - Archivos: `mappers/auditEvent.ts`, `services/auditLog.ts`, `services/withAudit.ts` (+ tests; los llamadores
    `claimReconciler.ts`, `reconcileThrottle.ts`, `dianRefresher.ts` solo añaden el campo).
  - Cambio: §13.2-F, fila de auditoría; eventos `staff.*` en la lista blanca; `GET /api/audit-events` devuelve el
    nombre (join) a admin.
  - Aceptación: evento con sesión ⇒ id; cron ⇒ `NULL`; `auth.login_failed` sigue sin id.
  - Commit: `feat(audit): record the acting staff member`
  - Depende de: 8.6.
  - **Resultado (2026-10-13):** `withAudit` resuelve rol **e** id de la sesión (`sessionUserId`: `legacy:*` ⇒ `NULL`) y
    escribe `actor_user_id` en todo evento descrito; lo que el describidor ponga se **sobrescribe** (el actor es el de la
    sesión). `auth.login`/`staff.password_changed` ya lo llevaban (8.7/8.8); `auth.login_failed` sigue anónimo y sin id;
    los `staff.*` no necesitan lista blanca nueva (solo `staff.user_created` tiene `detail`; el resto, ninguno).
    Llamadores: `claimReconciler` (opción `actorUserId` ⇒ `claim.reconcile`, `history.repair`, `ops.reconcile_run`),
    `reconcileThrottle.claimReconcileSlot(trigger, windowMs, actorUserId)` (`ops.reconcile_start`), `dianRefresher`
    (`actorUserId` en el llamador `admin`/`manual`; `dianManualCheck` y `dian-status/route.ts` lo pasan). La ruta
    `claims/reconcile` lo pasa solo con sesión de persona admin; cron y pasada de la cola ⇒ `NULL`.
    `GET /api/audit-events`: `LEFT JOIN staff_users` ⇒ `actorName` (`display_name`; nunca id ni correo; `NULL` para
    compartido, sistema y filas previas); columnas calificadas con alias `a`. **Aceptación (tests):** persona ⇒ id,
    compartido ⇒ `NULL`, describidor falsificado ⇒ ignorado, cron ⇒ `NULL`, admin persona ⇒ id en slot/pasada/DIAN,
    `actorName` en el listado. Total **3934/3934**, `tsc` limpio.

- [x] **8.13 — `editing_user_id` en el bloqueo blando**
  - Modelo: **Sonnet** — el bloqueo es aviso, no control fiscal (§9.2-C).
  - Archivos: `editLockStore.ts`, `queueStateStore.ts`, `consultations/[id]/editing/route.ts` (+ tests).
  - Cambio: escribir `editing_user_id`; la cola expone `editing.name` del otro puesto (nunca su id ni su correo).
  - Aceptación: dos usuarios ⇒ cada uno ve el nombre del otro; modo compartido ⇒ como hoy (rol).
  - Commit: `feat(queue): show who is editing a consultation`
  - Depende de: 8.6, 8.1.
  - **Resultado (2026-10-13):** `acquireEditLock` recibe `userId` (`sessionUserId`: `legacy:*` ⇒ `NULL`) y el upsert escribe
    `editing_user_id` (`$6::uuid`; se sobrescribe también al renovar/tomar). El titular que rechaza una toma
    (`holder.name`) y la cola (`editing.name`) salen de `LEFT JOIN staff_users` ⇒ `display_name`; `FOR UPDATE OF l`
    para no bloquear `staff_users`. En la cola el SQL devuelve `NULL` si el bloqueo es **propio** (`mine`), así que
    `name` solo describe al otro puesto; id y correo nunca salen. Compartido/previo a T8 ⇒ `name: null` (como hoy, rol).
    Mensaje de la cola sin cambios (la UI «En edición por <nombre>» es 8.14). Total **3939/3939**, `tsc` limpio.

- [x] **8.14 — UI: perfil, historial y aviso de edición**
  - Modelo: **Sonnet** — UI.
  - Archivos: `settings/profile/page.tsx`, componente del historial, componente del aviso «en edición».
  - Cambio: nombre de la persona en el perfil (B9); columnas «Emitida por»/«Anulada por»; «En edición por <nombre>».
  - Aceptación: filas previas muestran «—»; textos en español.
  - Commit: `feat(ui): show staff names on profile, history and edit locks`
  - Depende de: 8.10, 8.13.
  - **Resultado (2026-10-13):** Perfil: `findStaffUserById(sessionUserId)` ⇒ `display_name` sobre el correo; compartido o
    lectura fallida ⇒ solo el correo (no bloquea la página). Historial: `GET /api/invoice-history` añade
    `emittedByName`/`annulledByName` por **subconsulta** sobre `staff_users` (`HISTORY_ACTOR_NAMES_SQL`; un `JOIN` choca
    en `created_at`/`status`); solo `display_name`, nunca id ni correo; columnas «Emitida por»/«Anulada por», «—» si no
    hay nombre. Cola: el wire expone `editing.name` y `queueStateDetail` muestra «En edición por <nombre>» (sin nombre ⇒
    el mensaje por rol de antes). **Nota:** 8.10 sigue sin hacerse ⇒ hasta entonces las rutas escriben `NULL` y todas las
    filas muestran «—». Tests: `t8StaffNamesUi.test.ts`. Total **3944/3944**, `tsc` limpio.

- [x] **8.15 — Docs de entorno y requisitos**
  - Modelo: **Sonnet** — solo docs.
  - Archivos: `.env.example`, `README.md`, `01_PROJECT_REQUIREMENTS.md §2`, `docs/DISENO_A3_REVOCACION.md` (adenda:
    la condición de §6 se cumple; epoch cacheado 60 s implementado), `PROJECT_STATE.md`.
  - Commit: `docs(auth): document per-person login and the shared-login switch`
  - Depende de: 8.8.
  - **Resultado (2026-10-13):** `.env.example`: `LEGACY_SHARED_LOGIN` (solo `off` apaga; ausente ⇒ on; rige tras
    redesplegar) y los `*_HASH` marcados como login heredado. `README.md`: filas de hash corregidas (scrypt, no
    SHA-256), fila del interruptor y sección «Per-person accounts» (comandos de `usuarios.ts`, cambio obligatorio,
    orden de despliegue). `01_PROJECT_REQUIREMENTS.md §2`: directiva 3 de identidad (la de APIs pasa a 4).
    `DISENO_A3_REVOCACION.md`: adenda bajo §6. `PROJECT_STATE.md`: entrada T8/8.15. Solo docs; sin tests de código.

- [x] **8.16 — Cierre de código (antes de desplegar)**
  - Modelo: **Opus** — revisión de seguridad de todo T8.
  - Cambio: `/code-review high` sobre el diff acumulado 8.2–8.14 + `/security-review`; arreglar lo bloqueante.
  - Commit: `fix(auth): address T8 security review` (si hay cambios).
  - Depende de: 8.2–8.15.
  - **Resultado (2026-10-13):** diff `a94070c..55d4f71`. `/security-review`: **0 vulnerabilidades** nuevas con
    confianza > 80 % (22 rutas con `requireSession`/`requireAdmin`; `mcp` bloqueado en proxy y DAL; actor siempre de la
    sesión; SQL parametrizado; solo `display_name` sale al cliente; IP solo de `x-real-ip`). `/code-review high`:
    10 hallazgos, **4 aplicados**:
    1. **`verifySession` y la caché de 60 s:** otra instancia con la fila vieja rechazaba la sesión recién emitida
       tras cambio de contraseña/reset/rehash (401 hasta 60 s). Ahora, si el token es posterior a lo que la caché pudo
       leer (`(iat+1)·1000 > now − TTL`), una relectura antes de rechazar; un token más viejo que el TTL nunca relee
       (un token revocado viejo no llega a la base).
    2. **`CHANGE_STAFF_PASSWORD_SQL` + `AND session_epoch = $4`:** «cerrar sesiones» durante las dos derivaciones ya
       no deja cambiar la contraseña a la sesión revocada.
    3. **Limitador fail-open en timeouts de pg:** `isTimeout` de `loginRateLimitStore` no reconocía
       `Connection terminated due to connection timeout` ni `Query read timeout` ⇒ intento sin contar. Misma lista que
       `staffUserStore` ⇒ falla cerrado.
    4. **`console.warn` de hash env bajo política:** una vez por instancia, no por intento anónimo.
    **Descartados:** decoy a 2^17 vs. hashes env a 2^14 revela los correos compartidos por tiempo ⇒ operativo:
    **regenerar `ADMIN_/EMPLOYEE_PASSWORD_HASH` con `gen-password-hash.ts` en 8.17** (añadido abajo); coste 2^17 como
    DoS ⇒ riesgo aceptado §13.4 (medición en 8.18); rehash cierra otras sesiones ⇒ por diseño (`sv` = hash + epoch,
    cambio de parámetros raro); páginas de ajustes sin `catch` de `StaffUserStoreError` ⇒ `error.tsx` es el diseño
    (§13.1: ni cerrar sesión ni dejar pasar); `inTransaction` duplicado ⇒ refactor fuera de alcance; límite del cambio
    de contraseña con el `email` del token ⇒ el correo no es editable (`usuarios.ts` no lo cambia), teórico.
    Tests: `verifySession.test.ts` (+3), `passwordChange.test.ts` (+1), `loginRateLimitStore.test.ts` (+2).
    Total **3959/3959**, `tsc` limpio.

- [x] **8.17 — 👤 Fase 0 y 1: SQL + despliegue en modo compartido**
  - Modelo: **Sonnet** — guía la sesión y registra; Jean ejecuta.
  - Jean: aplica `SQL_T8_identidad.sql`, corre V1–Vn, confirma `LEGACY_SHARED_LOGIN` ausente u `on`, despliega.
    **Antes de desplegar (8.16):** regenerar `ADMIN_PASSWORD_HASH` y `EMPLOYEE_PASSWORD_HASH` con
    `npx tsx scripts/gen-password-hash.ts` (parámetros 2^17): con hashes a 2^14 el tiempo de respuesta delata los
    correos compartidos frente al decoy.
    El respaldo nocturno de esa noche debe salir verde (RLS, 13.1-E).
  - Commit: `docs: record T8 schema rollout`
  - Depende de: 8.1, 8.16.
  - **Avance (2026-10-13) — parcial, 8.17 sigue abierta:**
    - **Fase 0 SQL: hecho.** `SQL_T8_identidad.sql` ya estaba aplicado en producción (proyecto `fact-elect-vet`, PG 17.6;
      aplicado por pasos en 8.1). No se re-corrió; V1–V7 de solo lectura vía MCP, todos como lo esperado:
      V1 12 columnas; V2 PK 1 / UNIQUE 1 / CHECK 5; V3 RLS `true`, 0 políticas, `anon` y `authenticated` `false`,
      `backup_reader` `true`; V4 6 columnas de actor uuid nullable; V5 5 FK (`n` en `consultation_edit_locks`, `a` en
      las 4 fiscales); V6 PK `(email_hash)`, `email = 2`; V7 `staff_users` = 0, 2 índices, 2 triggers.
    - **Pendiente 👤 Jean (secretos, no automatizable aquí):** regenerar `ADMIN_PASSWORD_HASH` y
      `EMPLOYEE_PASSWORD_HASH` con `gen-password-hash.ts` (2^17) en Vercel (Production y Preview); confirmar
      `LEGACY_SHARED_LOGIN` ausente u `on`; desplegar 8.16; verificar login con el par actual.
    - **Cierre (2026-10-13):** respaldo nocturno **#22 verde** (2:41 AM Bogotá, 39 s, `main` en `67618eb`, tras el
      despliegue; #21 y anteriores también verdes). Hashes `ADMIN_/EMPLOYEE_PASSWORD_HASH`: **omitidos**, 8.19 apagó el
      login compartido (`LEGACY_SHARED_LOGIN=off`) y el código los ignora; solo harían falta si se revierte a `on`.
      No se abrió el log del run para ver la línea `relrowsecurity`.

- [x] **8.18 — 👤 Fase 2 y 3: usuarios y verificación** — 5 de 5 activos y con contraseña propia
  - Modelo: **Sonnet**.
  - Jean: `usuarios.ts crear` por persona; entrega las temporales en persona; cada una entra y cambia; Jean corre la
    consulta de verificación (sin correos en la salida: id, nombre, rol, `last_login_at`, `must_change_password`).
    Medición en preview: tiempo de login con 2^17.
  - Commit: `docs: record T8 user provisioning`
  - Depende de: 8.17.
  - **Avance (2026-10-13):** 5 usuarios creados por Jean con `usuarios.ts crear` (1 `admin`, 4 `employee`; correos `nombre@38plus.com`,
    §13.5). Verificado de solo lectura en producción: **4 de 5** cambiaron la contraseña y entraron (`must_change_password = false`,
    `last_login_at` no nulo); el 5.º (el último creado, `recepcion3`, sin uso) sigue con la temporal sin usar. Pendiente 👤: `desactivar` ese
    usuario si no se va a usar. Medición de tiempo de login con 2^17 en producción: sin hacer.
  - **Cierre (2026-10-13):** verificado de solo lectura en producción: **5 de 5** con `must_change_password = false` y `last_login_at` no nulo (`recepcion3` también entró: Jean decidió usarla, no se desactiva). Medición del tiempo de login con 2^17 en producción: sin hacer (no bloquea).

- [x] **8.19 — 👤 Fase 4: apagar el login compartido**
  - Modelo: **Sonnet**.
  - Jean: `LEGACY_SHARED_LOGIN=off` (Production y Preview) + redespliegue; prueba que el par `EMPLOYEE_*` ya no entra.
  - Commit: `docs: record shared-login shutdown`
  - Depende de: 8.18.
  - **Resultado (2026-10-13):** Jean creó `LEGACY_SHARED_LOGIN=off` en Production y Preview (la variable no existía; ausente
    = `on`, `sessionToken.ts`) y redesplegó. Verificado por Jean: el par compartido `EMPLOYEE_*` **ya no entra** (login
    falla); los usuarios personales (admin y employee) **sí entran**. No verificado: 401 de una sesión compartida abierta
    antes del apagado. Regenerar `ADMIN_/EMPLOYEE_PASSWORD_HASH` (8.17) queda **omitido**: con `off` el código ignora esos
    hashes y 8.20 borra las variables; solo haría falta si se revierte a `on`. Rollback: borrar la variable o ponerla en
    `on` y redesplegar. Siguiente: 8.20 tras ≥ 14 días sin incidentes.

- [x] **8.20 — Fase 5: borrar el modo compartido**
  - Modelo: **Opus** — autenticación. `/code-review high`.
  - Archivos: `auth.ts`, `jwt.ts`, `routeGuard.ts` (+ tests). **👤** Jean borra `EMPLOYEE_*` (y `ADMIN_*` según
    la pregunta 2) en Vercel.
  - Aceptación: `grep -rn "EMPLOYEE_\|LEGACY_SHARED_LOGIN" src` vacío; `credentialFingerprint` por rol eliminado.
  - Commit: `refactor(auth): remove the shared credential login`
  - Depende de: 8.19 + ≥ 14 días sin incidentes.
  - **Resultado (2026-10-13) — código hecho, falta 👤:** la ventana de 14 días **se saltó por decisión de Jean** (mismo
    día que 8.19). Motivo aceptado: el rollback por `LEGACY_SHARED_LOGIN=on` ya estaba degradado (hashes env a 2^14,
    8.17 omitido ⇒ reabría el oráculo de tiempo) y ambos rollbacks exigen redespliegue; ahora el rollback es
    `git revert` de este commit + redespliegue.
    - `sessionToken.ts`: fuera `credentialFingerprint`, `signLegacySessionToken`, `isLegacySession`,
      `isLegacySharedLoginEnabled`, `LEGACY_SUBJECTS`; `verifySessionOptimistic` solo acepta `sub` uuid ⇒ un token
      `legacy:*` aún firmado muere en proxy, guard y DAL aunque las variables sigan en Vercel. `sessionUserId` ⇒ `string`.
    - `auth.ts`: login solo contra `staff_users` (fila activa o decoy, una derivación); fuera `sharedPairs`,
      `shared_login`; `AuthResult.userId: string`. `jwt.ts`, `routeGuard.ts`: solo comentarios.
    - Páginas: `/settings/password` sin rama compartida; `/settings/profile` explica cambiar contraseña /
      `usuarios.ts cerrar-sesiones` en vez de rotar hashes en Vercel; login agenda `recordLogin` siempre.
    - Código muerto borrado: `describeStoredHash` (diagnóstico del hash env), `scripts/gen-password-hash.ts` y su test.
      `.env.example`, README (tabla de env, runbook de rotación, troubleshooting) y `01_PROJECT_REQUIREMENTS.md` sin
      el login compartido.
    - Tests: el fixture `src/test/sessionRequest.ts` firma tokens de **persona** (2 ids fijos por rol);
      `src/test/setup.ts` (vitest `setupFiles`) sirve esas 2 filas a `findStaffUserById`, el resto pasa al store real.
      Regresiones nuevas: token `legacy:*` bien firmado ⇒ rechazado en `sessionToken`, `verifySession` (sin leer BD),
      `routeGuard` (401) y `proxy` (401 / `/login`), con las variables viejas presentes y el switch ausente u `on`;
      par env ya no inicia sesión; hash env roto ya no bloquea a nadie.
    - Aceptación: `grep -rn "EMPLOYEE_\|LEGACY_SHARED_LOGIN" src` **vacío en código de producción**; quedan coincidencias
      solo en tests (regresiones que fijan esas variables a propósito) y en el nombre del fixture `EMPLOYEE_SESSION`
      (25 archivos; renombrarlo no aporta). `credentialFingerprint` eliminado. `tsc` limpio, **3895/3895**.
      `/code-review high`: aplicados todos los hallazgos salvo uno (abajo).
    - **Aplazado:** estrechar `actorUserId: string | null` a `string` en los stores (invoiceClaims, creditNoteClaims,
      invoiceHistoryStore, editLockStore…). `null` sigue siendo real para cron/sistema y filas previas a T8; separar
      ambos casos toca ~10 firmas ⇒ fuera del alcance de 8.20.
    - ~~**Pendiente 👤 Jean:**~~ **Hecho (Jean, 2026-10-13, «ya borré eso y funciona todo bien»; no verificado desde aquí: Vercel no deja leer las variables):** borrar `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`, `EMPLOYEE_EMAIL`, `EMPLOYEE_PASSWORD_HASH` y
      `LEGACY_SHARED_LOGIN` en Vercel (Production y Preview) tras desplegar. Riesgo abierto: **1 solo `admin`** en
      `staff_users` (la pregunta 2 asumía 2); la emergencia depende de `usuarios.ts` con `DATABASE_URL`.

- [x] **8.21 — Cierre de T8 (§13.6)**
  - Modelo: **Sonnet** — solo docs, contra el código.
  - Commit: `docs: close T8`
  - Depende de: 8.20 (o 8.19 si Jean aplaza 8.20).
  - **Hecho (2026-10-13):** §13.6 escrito contra el código; `tsc` 0, 3.895/3.895 (144 archivos); `grep` de `EMPLOYEE_\|LEGACY_SHARED_LOGIN` sin código de producción.

- [x] **8.23 — Test intermitente de `vitest`** (añadida 2026-10-13 a pedido de Jean)
  - Modelo: **Sonnet** — diagnóstico de tests. **Si la causa está en código de emisión, anulación, reconciliación o
    sesión, el arreglo pasa a Opus** con `/code-review high`.
  - Hecho medido: el 2026-10-13, dos `npx vitest run` completos dieron **1 fallido** (1/3.667 y 1/3.895) y todas las
    repeticiones pasaron (≥ 12 seguidas, una con `next build` en paralelo). El nombre del test no quedó capturado.
  - Cambio: correr la suite en bucle con `--reporter=json --outputFile` (y `--sequence.shuffle`, y bajo carga) hasta
    capturar el fallo; explicar la carrera; arreglarla de forma determinista (temporizadores falsos o reloj inyectado).
    **Prohibido:** reintentos, `skip`, aflojar la aserción. Sospechosos sin confirmar: tests con reloj real
    (`siigoAuth.test.ts` usa un `AbortSignal.timeout` real de ~30 ms; `singleFlight`, `editLockStore`, `jwt`,
    `verifySession`, `staffUserStore`).
  - Aceptación: test identificado con la salida del fallo pegada aquí; causa explicada; ≥ 20 corridas completas en verde
    tras el arreglo; fila en §H.
  - Commit: `test: make <nombre> deterministic` (o `fix(...)` si la causa es de código).
  - Depende de: —. Independiente de 8.21.
  - **Hecho (2026-10-13), causa solo en tests; sin cambio de código de producción (se queda en Sonnet):**
    - Método: bucle de `vitest run --reporter=json` (alternando `--sequence.shuffle`); fallo capturado, luego repetición del
      archivo con shuffle y bajo carga de CPU para reproducir y comprobar.
    - **Test A** — `src/app/api/consultations/route.test.ts` › *2.15 … changing PROVET_SYNC_WINDOW_DAYS never serves the other
      window's data*. Salida: `AssertionError: expected { provetConsultations: 1, …(3) } to deeply equal { provetConsultations: 1,
      …(3) }` (`route.test.ts:316`). Causa: los `beforeEach` de 6.10 y 5.5 fijan `buildQueueFromProvet.mockReturnValue(filas)`
      y 5.5 también `readQueueState`; `vi.clearAllMocks()` no borra implementaciones, así que el test de 2.15 (que asume «sin
      filas», `serverNow: null`) fallaba si corría después de ellos. Solo con shuffle (~50 % de las corridas del archivo);
      6.10 sufría lo mismo con `readQueueState` (1/30 tras el primer arreglo). Arreglo: `mockReset()` de ambos en el
      `beforeEach` global (vuelve a la implementación de fábrica). Tras el arreglo: 0/60 con shuffle.
    - **Test B** (el flake sin shuffle) — `src/services/queueStateStore.test.ts` › *readQueueState — one statement runs in a
      read-only transaction bounded on the server by what is left of the 5 s* (`queueStateStore.test.ts:106`, corrida completa
      17 de 20). Causa: `runCross` calcula `SET LOCAL statement_timeout = timeoutMs − (Date.now() − startedAt)` con reloj
      real; si el reloj cruza 1 ms bajo carga, sale `4999` en vez de `5000`. Reproducido: 3/40 bajo carga de CPU. Arreglo:
      `vi.useFakeTimers({ toFake: ["Date"] })` en ese test (el `afterEach` ya restaura). Tras el arreglo: 0/40 bajo carga.
    - Sospechosos del enunciado (`siigoAuth`, `singleFlight`, `editLockStore`, `jwt`, `verifySession`, `staffUserStore`): no
      fallaron en ninguna de ~60 corridas completas.
    - Aceptación: **20/20 corridas completas en verde (3895/3895; 10 con `--sequence.shuffle`)** con ambos arreglos.
    - Commits: `eced759` (A) y `99bd55d` (B, `test: make queueStateStore statement_timeout test deterministic`).
    - Revisado (2026-10-14): ambos commits están en la historia de la rama; el estado de la tarea sigue `[x]`. No se
      re-corrió la suite en esa revisión. Pendientes derivados (no son parte de 8.23): `--sequence.shuffle` en `Gates` y
      auditar otros archivos con el patrón `clearAllMocks` + `mockReturnValue` (ver lección en §H, línea «8.23»).

**Opcional (pregunta 3):** **8.22 — Panel de usuarios en Ajustes** (admin): listar, crear con temporal mostrada una
vez, desactivar, resetear, cerrar sesiones. Modelo **Opus** (crea credenciales desde la web). Depende de 8.8.

### 13.4 Riesgos y abiertos

- **Coste de scrypt 2^17 sin medir** en la función de Vercel (memoria y latencia); 128 MiB por login concurrente.
  Plan B documentado (2^16/p=2). La memoria configurada de la función **no se consultó** hoy.
- **Revocación con retraso de hasta 60 s** (caché por instancia): una persona desactivada puede seguir hasta un minuto
  en una instancia caliente. Rotar `JWT_SECRET` sigue siendo el corte inmediato (desloguea a todos).
- **IP compartida de la clínica:** el límite por IP (30) es deliberadamente alto; un atacante con muchas IPs solo choca
  con el límite por email. Sin CAPTCHA (fuera de alcance).
- **IP fiable solo en Vercel:** si cambia el hosting (decisión aplazada de §2), revisar la cabecera.
- **El respaldo contendrá hashes scrypt** (cifrado con `age`). Un respaldo filtrado + la clave de `age` = ataque
  offline a contraseñas elegidas por personas; mitigado por 2^17 y el mínimo de la pregunta 4.
- **Contraseñas temporales** circulan de Jean a cada persona: en persona, nunca por chat/WhatsApp/correo.
- **Un solo admin en la tabla** ⇒ si olvida su contraseña, solo Jean (script) o el break-glass de la pregunta 2 la
  recuperan.
- **Sesiones vivas durante el despliegue de 8.6:** formato v2 ⇒ un relogin forzado (como A-3); avisar a recepción.
- **Filas anteriores a T8** quedan con actor `NULL` para siempre: la auditoría por persona empieza en la fase 2.
- **Tamaño de archivo:** `invoices/route.ts` (818), `credit-notes/route.ts` (438) ya superan 150; T8 solo añade el
  paso del id. `auth.ts` (244) crecerá: el almacén va en `staffUserStore.ts`.

### 13.5 Preguntas para Jean

1. **¿Quiénes son los usuarios iniciales?** Nombre visible y correo de cada persona y su rol. ¿La dueña es `admin`?
   ¿Jean tendrá usuario propio en producción? **Por defecto:** una fila por persona que hoy usa la app; Jean sin
   usuario en producción (opera por script).
2. **¿Se conserva `ADMIN_*` de env como acceso de emergencia** (break-glass, auditado como `legacy:admin`) tras la
   fase 4? **Recomendación: no** — reintroduce una credencial compartida sin persona; la emergencia se cubre con dos
   admins en la tabla + el script. **Por defecto:** se conserva **hasta 8.20** y se borra con ella.
3. **¿Panel de usuarios en la app (8.22) o solo script?** El script exige a Jean con `DATABASE_URL` cada vez que
   alguien entra, sale u olvida la contraseña. **Por defecto:** solo script en T8; panel tras T7 si la dueña lo pide
   (es la misma condición de gobernanza de A-3 §6).
4. **Longitud mínima de contraseña.** NIST 800-63B-4 pide **15** para contraseña sin MFA (fuente secundaria, 13.1-D);
   hoy son 8. **Recomendación: 15** (frase de 3–4 palabras), máximo 128. **Por defecto: 15.**
5. **Umbrales del rate limit:** email 5/15 min y IP 30/15 min (diseño, no medido). **Por defecto:** esos.
6. **¿«Cerrar sesión» debe cerrar las sesiones de esa persona en todos sus equipos?** **Por defecto: no**; existe
   `cerrar-sesiones` en el script.
7. **¿Se puede cambiar el rol de alguien con sesión abierta?** Con el diseño, el cambio surte efecto en ≤ 60 s. **Por
   defecto: sí**, sin aviso.

**Respuestas de Jean (2026-10-12):**

| # | Respuesta | Decisión vigente |
|---|---|---|
| 1 | 1–2 recepcionistas, Jean (admin, para revisar fallos) y la dueña | **4 usuarios como máximo:** recepcionistas = `recepcion`; **Jean = `admin` con usuario propio en producción** (cambia el valor por defecto); **la dueña = `admin`** (segundo admin, cubre la emergencia de la pregunta 2). **Falta 👤:** nombre visible y correo de cada persona — se piden en 8.18, antes de crear usuarios |
| 2 | No | **Sin acceso de emergencia por `ADMIN_*`:** el par de env vive solo durante la transición (`LEGACY_SHARED_LOGIN`) y se borra en 8.20. La emergencia se cubre con dos admins en la tabla + el script de 8.4 |
| 3 | «Como crees que es mejor» | **Decisión de Claude: solo script en T8; 8.22 (panel) aplazado.** Con ≤ 4 usuarios las altas, bajas y reseteos son raros, y un panel que crea credenciales desde la web es superficie de ataque nueva (Opus + revisión). Se reabre si un reseteo de contraseña llega a depender de Jean más de lo tolerable o si la dueña lo pide |
| 4 | Dale | **Mínimo 15 caracteres** (frase de 3–4 palabras), máximo 128 
| 4 (cambio, 2026-10-13) | «Para qué 15, déjalo mínimo 10» | **Mínimo 10 caracteres** (máximo 128). Desvío documentado de NIST SP 800-63B-4 (15 sin segundo factor): herramienta interna de 5 cuentas, límite por correo e IP, scrypt 2^17. `PASSWORD_MIN_LENGTH = 10` en `src/mappers/auth.ts`. Las contraseñas ya cambiadas a ≥ 15 siguen valiendo |
| 1 (ajuste, 2026-10-13) | La dueña entra pero no va a administrar nada: «con mi admin o como empleada» | **La dueña NO usa el usuario de Jean** (rompería la identidad por persona, objetivo de T8). **Usuario propio con rol `recepcion`** (mínimo privilegio); si algún día necesita ver o cambiar Ajustes, Jean le sube el rol con el script (efecto ≤ 60 s). **Un solo `admin` (Jean)**; la recuperación de acceso la cubre el script con `DATABASE_URL`, que no depende de ninguna cuenta. Cuentas totales: 1 admin + dueña + 1–2 recepcionistas |
| 1 (usuarios, 2026-10-13) | «Es solo interno»: dominio `38plus` y nombres de recepción por identificar | **Formato de usuario: `nombre@38plus.com`** (nombre de pila; `nombre.apellido` si se repite). El punto en el dominio es para que el formulario de 8.7 (Zod `.email()`) lo acepte; la base solo exige `algo@algo`. No se envía correo a esas direcciones. **No reutilizar** `ADMIN_EMAIL`/`EMPLOYEE_EMAIL` del login compartido. **Falta 👤:** nombre de pila de la dueña y de cada recepcionista (se preguntan en 8.18). El script no cambia un correo ya creado: ante un error, `desactivar` + `crear` |
| 1 (cuentas finales, 2026-10-13) | La dueña es Andrea; las recepcionistas no tienen nombre conocido: «identifícalas por sesión o PC» | **Usuarios:** `jean@38plus.com` (`admin`), `andrea@38plus.com` (`recepcion`), y **uno por PC de recepción**: `recepcion1@38plus.com`, `recepcion2@38plus.com` (`recepcion`). Decisión de Jean: se identifica el **puesto**, no la persona; el historial dirá «recepcion1», no quién estaba sentada. Si dos personas comparten un PC, comparten ese usuario (límite aceptado). Si hay un solo PC de recepción, una sola cuenta. 👤 En 8.18 Jean confirma cuántos PCs hay y cuál es 1 y cuál 2 |
| 1 (cantidad, 2026-10-13) | «Mínimo 3 empleados, el de Andrea y el mío; no importa si no se usan» | **Sin tope de usuarios** en el código ni en la tabla `staff_users` (se midió en `usuarios.ts`, `SQL_T8_identidad.sql`, `staffUserStore.ts`). **5 cuentas:** `jean` (`admin`), `andrea`, `recepcion1`, `recepcion2`, `recepcion3` (`recepcion`). Las de recepción sin uso se crean y se **desactivan** de inmediato (`desactivar`): sin credencial viva hasta que se necesiten (`reactivar` + `resetear`) |
| 5–7 | Sin respuesta | **Por defecto:** rate limit email 5/15 min e IP 30/15 min; «cerrar sesión» solo en ese equipo; cambio de rol con sesión abierta permitido (efecto ≤ 60 s) |

### 13.6 Cierre de T8 (2026-10-13, tras 8.20 y 8.23)

Comprobado contra el código (no contra este informe). `tsc` 0, **3.895 tests (144 archivos)** en verde, corrida hecha en 8.21. `next build` no se corrió en esta microtarea (solo docs).

**Objetivo de §13 (cada persona con su usuario; la BD dice quién emitió/anuló/acreditó; la auditoría nombra a la persona; límite de login por email **e** IP):**

| Pieza | Estado | Dónde está en el código |
|---|---|---|
| Tabla `staff_users` + scrypt 2^17 (OWASP) con rehash | ✅ | `docs/SQL_T8_identidad.sql`; `passwordHash.ts:68` (`N: 131072`); `staffUserStore.ts` |
| Alta, reseteo, baja, reactivación y cierre de sesiones | ✅ solo script | `scripts/usuarios.ts` (la temporal solo a TTY, solo el hash a la BD). Panel web (8.22) **aplazado** (pregunta 3) |
| Login por persona, mismo mensaje y una derivación por intento | ✅ | `auth.ts` (solo `staff_users`: fila activa o señuelo); `login/page.tsx` |
| Rate limit por email (5/15 min) **e** IP (30/15 min), atómico, con purga | ✅ | `mappers/loginRateLimit.ts:16-17`; `loginRateLimitStore.ts` (`FOR UPDATE` IP→email, purga con `SKIP LOCKED`); `clientIp.ts` (`x-real-ip`) |
| Sesión por persona y revocación individual | ✅ | `sessionToken.ts` (token v2 `sub` uuid, `sv` = HMAC(id, hash, epoch), sin I/O para el proxy); `verifySession` con caché de 60 s; `usuarios.ts cerrar-sesiones` sube `session_epoch` |
| Cambio de contraseña obligatorio con la temporal | ✅ | `proxy.ts` (`mcp` solo deja pasar a `/settings/password`); `staffUserStore.ts` |
| Actor en las tablas fiscales | ✅ | `invoiceClaims.ts`, `creditNoteClaims.ts`, `invoiceHistoryStore.ts`, `claimReconciler.ts` y `invoiceHistoryRepair.ts` (`attempt_by`/`emitted_by`/`annulled_by`) |
| Actor en la auditoría | ✅ | `withAudit.ts:128` (`actor_user_id`) |
| Persona en el bloqueo de edición | ✅ | `editLockStore.ts` (`editing_user_id`) |
| Login compartido eliminado | ✅ | `grep -rn "EMPLOYEE_\|LEGACY_SHARED_LOGIN" src`: **0 coincidencias en código de producción**; solo tests (regresiones que fijan esas variables a propósito) y el nombre del fixture `EMPLOYEE_SESSION`. `credentialFingerprint` y `gen-password-hash.ts` ya no existen (solo los cita `scripts/parche-docs-2026-09-18.py`, un parche histórico) |

**Defectos B1–B9 (§13.1):**

| # | Estado | Cerrado por / residuo |
|---|---|---|
| B1 (F8) | ✅ | 8.5 (límite por email e IP) + 8.7 (usuario por persona): fallos de una persona no bloquean a las demás |
| B2 | ✅ | 8.5: reserva atómica en una transacción antes de scrypt (probado con 10 concurrentes ⇒ exactamente 5) |
| B3 | ✅ | 8.5: purga de ≤ 100 filas inactivas > 1 h por login |
| B4 | ✅ | 8.5 (IP, 30/15 min). Con NAT de la clínica el tope es deliberadamente alto (§13.4) |
| B5 | ✅ | 8.9–8.11: la anulación (D4) y la NC parcial dejan el actor. Filas **anteriores a T8** quedan en `NULL` para siempre |
| B6 | ✅ | 8.12 (`actor_user_id`). `actor_role` sigue siendo el rol; reconciliador, throttle y pasada DIAN siguen `system`/`admin` por diseño |
| B7 | ✅ | 8.13–8.14 (`editing_user_id`, el aviso nombra a la persona) |
| B8 | ✅ | 8.3/8.6: `session_epoch` persistido + caché 60 s; adenda en `DISENO_A3_REVOCACION.md`. Revocación con retraso de hasta 60 s por instancia (§13.4) |
| B9 | ✅ | 8.14: el perfil muestra a la persona y explica cómo cambiar la contraseña |

**Migración en 5 fases (§13.2):** 0 SQL (8.17) · 1 despliegue en modo compartido (8.17) · 2–3 usuarios y verificación (8.18: **5 de 5** activos, todos cambiaron la temporal) · 4 apagado (`LEGACY_SHARED_LOGIN=off`, 8.19) · 5 borrado (8.20). Los 14 días entre 8.19 y 8.20 **se saltaron por decisión de Jean** (mismo día).

**T8 completa en código y producción. Abiertos (cada uno en §H o §13.4 con su destino):**
1. 👤 **Vercel:** las 5 variables (`ADMIN_*`, `EMPLOYEE_*`, `LEGACY_SHARED_LOGIN`) las borró Jean («ya borré eso y funciona todo bien»); **no verificado desde aquí** (Vercel no deja leer los valores). El código ya las ignora: un `legacy:*` firmado muere en proxy, guard y DAL.
2. **Un solo `admin`** (Jean) en `staff_users`: si olvida su contraseña, solo el script con `DATABASE_URL` la recupera (la pregunta 2 asumía dos).
3. **Sin medir:** latencia y memoria de scrypt 2^17 en la función de Vercel (128 MiB por login concurrente; plan B 2^16/p=2) y 401 de una sesión compartida abierta antes del apagado.
4. **Aplazado (8.20):** estrechar `actorUserId: string | null` a `string` en los stores (~10 firmas). `null` sigue siendo real para cron/sistema y filas previas.
5. **Sin script repetible de punta a punta:** la prueba con servidor real (8.16/8.17, lección en §H) fue descartable; `Gates` solo corre `tsc`, `vitest` y `build`. Candidato a microtarea.
6. **Registro §R incompleto:** las filas de 8.2 y 8.8–8.20 no se escribieron en su momento; el resultado de cada una está en su entrada de §13.3. Esta microtarea no las reconstruye.
7. **Opcional:** 8.22 (panel de usuarios) sigue aplazada; se reabre si los reseteos pesan sobre Jean o la dueña lo pide.

---

## 14. Tarea 13 — Descargas, historial y limpieza (desglose)

Cuarta del orden vigente tras T9, T10 y T8 (§2). **Alcance (F13 + objetivo de §2):** (a) mocks fuera del bundle de
producción, (b) historial paginado en el servidor sin romper a sus consumidores, (c) PDF/XML de NC por su endpoint y
con `fetchWithTimeout`, (d) README reescrito contra el código, (e) validación Zod **por fila** al leer el historial
(D4 de §H 4.11), (f) CSP en modo enforce (P-5). Incluye los ítems de §H con destino T13: paginación del historial
(§9.1-B, §9.2-G, §H 4.11) y la descarga sin `fetchWithTimeout` (§H 1.9, §12.2 «T13»). **Fuera:** ver §14.7.

### 14.1 Diagnóstico (medido en el código y en la BD, 2026-10-13, `1a68fa3`)

Línea base: `tsc` 0 · **3.895 tests / 144 archivos** en verde · `next build` exit 0 (corrido en esta sesión para medir
el bundle). BD de producción (`fact-elect-vet`) leída por el MCP de Supabase, **solo lectura**.

**A. Afirmaciones de F13 y §H, verificadas una a una.**

| Afirmación | ¿Cierta hoy? | Evidencia |
|---|---|---|
| «Mocks en el bundle de producción como fallback (`useConsultationQueue.ts`)» | **Sí, y en 2 sitios más** | `useConsultationQueue.ts:6` importa `@/mocks/provet`; `:24-28` `MOCK_ROWS`; `:140` `decideAfterFetch(…, MOCK_ROWS)` siembra mocks si el sondeo falla y no hay caché (`consultationQueueCache.ts:84-95`); el aviso dice «Mostrando datos de respaldo» (`:33`). Además `page.tsx:47`, `:198`, `:404` (busca la consulta **primero en los mocks** para el drawer y el payload) y `settings/mapping/page.tsx:28`, `:54`, `:63`, `:71`, `:169` (`mockSiigoPaymentTypes` como semilla y como respaldo de una caché corrupta) |
| …y llegan al navegador | **Sí, medido** | `next build` de `1a68fa3`: `CLI-001`, `CON-001`, «María García López» (nombre, CC, correo y teléfono ficticios) y el texto «datos de respaldo» están en `.next/static/chunks/22teencn_9iqf.js` (100.527 B, el chunk del panel); «Transferencia Bancaria» e id `10948` en `.next/static/chunks/0r5dy6b2c8l97.js` (24.655 B, Ajustes → Mapeo). Peso exacto de los fixtures dentro de cada chunk: **no medido** (el chunk es minificado; se mide en 13.1 comparando tamaños antes/después) |
| Un id mock puede emitirse | **No** | El servidor busca la factura de Provet por `consultation__is` y lanza `NoInvoiceForConsultationError` **antes** del claim (`invoices/route.ts:451-452`, `consultationInvoiceTotal.ts:63-66`). Los ids reales de Provet son numéricos; `CON-001` no colisiona. Impacto: UX (la recepción ve 3 clientes inventados como pendientes) y datos personales ficticios en el bundle |
| «Historial sin paginar (`invoice-history/route.ts`)» | **Sí en el servidor; la UI ya pagina** | `route.ts:20-22`: `SELECT … FROM invoices ORDER BY created_at ASC`, sin `LIMIT`. La UI ya pagina **en el cliente** (15/25/50, búsqueda, filtro de estado y orden por 7 columnas, `InvoiceHistory.tsx:78-98`, `:205`). El problema es lo que viaja: el historial **entero** cada 20 s por pestaña visible (`page.tsx:121-158`, `POLL_MS` en `:160`) |
| D4 (§H 4.11): una fila inválida tumba todo el historial | **Sí** | `route.ts:24-25`: `z.array(…).safeParse` del arreglo entero → 503 + `[]` |
| §H 4.2: el `GET` arrastra los módulos de claims | **Sí** | `route.ts:7` importa de `invoiceHistoryStore.ts`, que importa `invoiceClaims` y `creditNoteClaims` (`:3-4`) |
| «PDF/XML de NC por `/v1/invoices/` (`siigoApi.ts:183`)» | **Sí; la línea es `siigoApi.ts:286`** | `fetchInvoiceFile` arma siempre `/v1/invoices/{id}/{format}`. La fila de una NC en el historial lleva su id de Siigo en `invoiceId` (`documentKind` `credit_note`/`partial_credit_note`, `invoiceHistory.ts:290`, `:335`) y muestra los mismos botones PDF/XML (`InvoiceHistory.tsx:181-186`) ⇒ la descarga de una NC pide **la factura** con el id de la NC |
| «Descargas sin `fetchWithTimeout`» (§H 1.9) | **Sí, y peor de lo anotado** | `siigoApi.ts:277-278`: `AbortController` + `setTimeout(SIIGO_POST_TIMEOUT_MS)` = **120 s para un GET**; el temporizador se limpia en el `finally` (`:297-298`) **antes** de leer el cuerpo (`res.clone().json()` / `res.blob()`, `:303-308`) ⇒ la lectura del cuerpo no tiene tope (el mismo defecto que 1.5 corrigió en el POST). La ruta pide el token sin `deadline` (`[format]/route.ts:46`, firma con `deadline` opcional en `siigoAuth.ts:114-117`) y **no fija `maxDuration`** (grep: las otras 8 rutas largas sí) |
| §H 1.9: `siigoAuth.ts:117` también usa `setTimeout` | **Ya no** | `siigoAuth.ts:168` usa `fetchWithTimeout` (cerrado en T10). Queda solo la descarga |
| «README con instrucciones obsoletas» | **Sí (ver C)** | `README.md` (281 líneas; último commit `82f80cb`, que solo actualizó la parte de T8) |

**B. Consumidores del historial (todo lo que se rompe si `GET /api/invoice-history` deja de devolver la tabla entera).**

| # | Consumidor | Qué usa del historial | ¿Se rompe con paginación? | Evidencia |
|---|---|---|---|---|
| 1 | Cola, modo verificado (`queueState = ok`) | nada: el servidor cruza claims + `invoices` por id | **No** (T5) | `queueStateStore.ts:41`; §9.6 |
| 2 | **Cola, modo de respaldo** (`queueState = unavailable` o fila sin estado) | `Set` de `consultationId` de **todo** el historial (o su copia en `localStorage`) para ocultar lo facturado | **Sí**: con una página, una consulta facturada fuera de ella vuelve a salir como pendiente. El claim da 409, pero las **2 filas sin claim** (B9) quedarían sin protección | `page.tsx:253-262`; `queueStateWire.ts:47-70`; B9 medido abajo |
| 3 | NC parcial (`buildPartialPayloadFromQueueItem`) | la fila de la **factura original** por `invoiceId` (de ahí sale el medio de pago) | **Sí**: si la original no está en la página cargada ⇒ `OriginalInvoiceNotInHistoryError` | `creditNoteQueueView.ts:113-114`; `page.tsx:363` |
| 4 | Contador «N rechazadas por la DIAN» | `countDianRejected(history)` sobre todo el historial | **Sí** (contaría solo la página) | `page.tsx:461`; `invoiceHistory.ts:154-156` |
| 5 | Panel admin «Estado DIAN» | todo el historial: `Rejected`, `Draft` + `stamp_requested`, NC de claims `annulling` | **Sí** | `dianPanelLoad.ts:47`; `dianStatusPanel.ts:48`, `:81-91`, `:121-127` |
| 6 | Anular, descargar, «Consultar DIAN», ver snapshot | la fila sobre la que se hizo clic | No (la fila está en la página visible) | `page.tsx:276`, `:291`, `:307` |
| 7 | Búsqueda, filtro y orden de la tabla | todo el historial en memoria | **Sí**: deben pasar a SQL | `InvoiceHistory.tsx:88-98`; `invoiceHistory.ts:477-491` (busca en `clientName`, `clientDoc`, `invoiceId`) |
| 8 | Reconciliador (T6), reparación (4.10), refresco DIAN (T11), cola del servidor | consultas **por id** o por índice parcial | No | `claimReconciler.ts`, `invoiceHistoryRepair.ts:91-101`, `dianStatusStore.ts:84`, `dianManualCheck.ts:58-93` (grep `FROM invoices`) |
| 9 | Detector de anulaciones (admin) | `SELECT consultation_id, invoice_id, status FROM invoices` (3 columnas, toda la tabla, a demanda) | No usa la ruta; lectura sin tope pero estrecha | `annulment-detector/route.ts:47-48` |

**C. README: afirmaciones contrastadas con el código.**

| README dice | Código | Evidencia |
|---|---|---|
| `SIIGO_CLIENT_ID`, `SIIGO_CLIENT_SECRET`, `PROVET_CLINIC_ID` (tabla y `vercel env add`) | **Ninguna se lee** | grep de `process.env` en `src/` y `scripts/` |
| — | Se leen y el README **no** las nombra: `CRON_SECRET`, `PROVET_CLIENT_ID`, `PROVET_CLIENT_SECRET`, `PROVET_TOKEN_URL`, `RECONCILE_MIN_AGE_MINUTES`, `RECONCILE_AUTO_RELEASE`, `SIIGO_RECONCILE_DELAY_MS`, `CREDIT_NOTE_ALERT_BUSINESS_DAYS` | mismo grep |
| `SIIGO_SANDBOX_MODE` «toggle sandbox/production» | Su **único** lector es `healthCheck.ts:82-83`: en `true` devuelve un informe **inventado** («online», latencias 12/34 ms, `:86-94`) sin llamar a nadie. El modo real lo deciden `SIIGO_API_BASE_URL` y el modo de emisión en BD | grep |
| `PROVET_BASE_URL` | Fila **duplicada** con dos ejemplos distintos | `README.md` tabla de §2 |
| Node 18.17+ | `engines.node = "24.x"` | `package.json` |
| Vitest 2.0, «edge-runtime middleware», `src/middleware.ts` | Vitest **4.1.11**; `src/proxy.ts` (Node); `middleware.ts` no existe | `package.json`; `ls` |
| JWT de **24 h** | **8 h** | `sessionCookies.ts:31` |
| 429: «System automatically retries with exponential backoff» | Backoff del 429 en el servidor (T10) con `Retry-After` acotado; el texto mezcla el reintento del navegador | `siigoApi.ts:216-260` |
| «Invoice stuck in Draft … saves as draft for manual retry» / «PDF fails → wait for DIAN acceptance» | Draft = sin respuesta DIAN; el botón «Consultar DIAN» (T11) y el panel admin son el camino; no hay «reintento manual» del borrador | `InvoiceHistory.tsx:187`; §10.6 |
| «DIAN Compliance … Resolution 948» | **No verificado** en esta sesión (no se buscó la norma vigente); se quita la afirmación o se cita con fuente | — |
| Checklist «Confirm PDF/XML downloads work» sin marcar | Ninguna descarga observada contra Siigo real: producción tiene **0** NC (medido) y el XML de factura es `[TER]` en la referencia del repo | `API_SIIGO_REFERENCIA_COMPLETA.md:226-236` |

**D. Datos medidos en producción (2026-10-13, solo lectura).**

| Dato | Valor | Consecuencia |
|---|---|---|
| Filas en `invoices` | **6** (2026-09-01 → 2026-09-05), todas `Draft`; 4 `invoice` con claim, **2 sin `document_kind` y sin claim** (B9 de §9.1) | Hoy el historial completo pesa ~4,5 kB: la paginación es **preventiva**, no urgente por volumen actual |
| Tamaño | 72 kB tabla + índices; **~752 B** de JSON por fila (`row_to_json`, máx. 761) | Con la premisa de §4 (≤ 50 consultas/día ⇒ ≤ 18.250 filas/año) la respuesta crece ~1,1 MB/mes; a 3 sondeos/min, 9 h/día, eso es ~1,8 GB/día **por pestaña** tras un mes de operación (sin gzip; compresión **no medida**) |
| Índices de `invoices` | `invoices_pkey (invoice_id)`, `idx_invoices_consultation` y `invoices_consultation_id_idx` (duplicados, §H 5.2/8.1), `invoices_dian_refresh_idx` (parcial). **Ninguno en `created_at`** | Ver 14.2-A (no hace falta índice nuevo a este volumen) |
| `created_at` | `timestamptz NOT NULL DEFAULT now()`; 0 empates hoy | `now()` es fijo dentro de una transacción ⇒ la anulación (original + NC en la misma transacción) **puede** empatar: el orden necesita desempate por `invoice_id` |
| Filas de NC | **0** | El defecto de la descarga de NC nunca se ha disparado en producción |
| `catalog_mapping.payments` | 5 entradas con ids `10948, 5636, 5636, 8466, 11100` (versión 16, 2026-10-13) | **Tres de los cuatro ids distintos son exactamente los del fixture** `mockSiigoPaymentTypes` (`mocks/siigo.ts:44-48`). Si existen en el tenant de Siigo con ese significado: **no medido** (ver B6) |

**E. Fuentes externas (2026-10-13).**

| Hecho | Fuente | Consecuencia |
|---|---|---|
| `GET /v1/credit-notes/{id}/pdf` existe («Gets the credit note PDF by GUID») | SDK oficial `SiigoDev/siigo_sdk_javascript`, `docs/CreditNoteApi.md`; coincide con `API_SIIGO_REFERENCIA_COMPLETA.md:236` (`[SDK]`) | Endpoint correcto para el PDF de NC |
| **No hay XML de NC** en el SDK (métodos: crear, consultar, listar, PDF) | mismo documento | XML de NC: **no disponible por API hasta medir lo contrario** |
| El SDK de facturas **tampoco** lista `/v1/invoices/{id}/xml`; solo terceros lo documentan | SDK `docs/InvoiceApi.md`; `API_SIIGO_REFERENCIA_COMPLETA.md:227` (`[TER]`) | El XML de factura que la app ya ofrece está **sin verificar** contra Siigo |
| Formato de respuesta del PDF (base64 en JSON vs binario) | Solo fuentes de terceros (servidores MCP comunitarios) dicen base64 | El código ya acepta ambos (`siigoApi.ts:303-308`); se conserva |

### 14.2 Defectos

| # | Defecto | Evidencia | Sev. |
|---|---|---|---|
| B1 | **Fixtures en el bundle y en pantalla.** Si `/api/consultations` falla y no hay caché, la recepción ve 3 consultas inventadas como pendientes con el aviso «Mostrando datos de respaldo» | `useConsultationQueue.ts:24-28`, `:140`; `consultationQueueCache.ts:84-95`; chunk medido | 🟡 |
| B2 | **`page.tsx` busca la consulta primero en los mocks** para el drawer y el payload de emisión. Inofensivo con ids numéricos (medido), pero es una rama de datos falsos dentro del camino de emisión | `page.tsx:198`, `:404` | 🟡 |
| B3 | **Descarga de NC por el endpoint de facturas**: botón PDF/XML en filas de NC ⇒ `/v1/invoices/{idNC}/…` | `siigoApi.ts:286`; `InvoiceHistory.tsx:181-186` | 🟡 (0 NC hoy) |
| B4 | **Descarga sin presupuesto**: GET a 120 s, cuerpo sin tope, token sin `deadline`, ruta sin `maxDuration` ⇒ peor caso 120 s (token) + 120 s + cuerpo ilimitado | `siigoApi.ts:277-308`; `[format]/route.ts:46-47` | 🟡 |
| B5 | **Historial entero cada 20 s por pestaña** y validación del arreglo entero (D4) | `invoice-history/route.ts:20-25`; `page.tsx:121-165` | 🟡 hoy (6 filas) → 🟠 en meses |
| B6 | **Semilla de medios de pago con ids del fixture** en Ajustes → Mapeo: un equipo sin catálogo sincronizado (o con la caché corrupta) propone y puede **guardar** ids inventados en el mapeo compartido; producción contiene 3 ids idénticos a los del fixture | `settings/mapping/page.tsx:54`, `:63`, `:71-77`, `:169-175`; 14.1-D | 🟠 (sin medir si son reales) |
| B7 | **Salud «online» inventada en sandbox** y variable `SIIGO_SANDBOX_MODE` cuyo único efecto es ese | `healthCheck.ts:81-94`, `:122` | 🟡 |
| B8 | **README desalineado** (14.1-C): variables que no existen, faltan las que sí, versiones, TTL y archivos | `README.md` | 🟡 |
| B9 | **CSP solo en Report-Only y sin colector**: la condición de salida de la fase 2 (P-5) es inobservable; el análisis de nonces de `PROJECT_STATE.md` se hizo sobre Next 14.2.35 y el proyecto está en 16.3.4 | `vercel.json` (`Content-Security-Policy-Report-Only`, sin `report-uri`/`report-to`); `src/test/vercelSecurityHeaders.test.ts:27-28`; `PROJECT_STATE.md` P-5 | 🟡 |
| B10 | **Botón «Anular factura» en filas de NC** `Accepted`. El servidor lo rechaza (T12: el claim exige `invoice_id = payload.invoice`), pero la UI lo ofrece | `InvoiceHistory.tsx:192` (solo mira `status`); `page.tsx:306-311` | ⚪ |

### 14.3 Diseño

**A. Paginación del historial: offset + total, no cursor.**

| Criterio | Offset (`LIMIT/OFFSET` + total) | Cursor (keyset) |
|---|---|---|
| Lo que pide la especificación | ✅ «Mostrando 1–15 de 142» y páginas numeradas (`03_UI_UX_DESIGN_SPEC.md` §2.2) | ❌ sin total ni salto a página N sin contar aparte |
| Orden por columnas elegidas por el usuario (hoy 7) | ✅ cualquier `ORDER BY` de una lista blanca | ❌ un cursor por cada orden posible |
| Estabilidad si entra una fila mientras se pagina | ⚠️ puede desplazar una fila entre páginas | ✅ |
| Coste a 18.250 filas/año | `count(*)` + `OFFSET` sobre ~14 MB: despreciable | despreciable |

**Decisión: offset.** El desplazamiento al insertar es visual (la siguiente lectura lo corrige) y no afecta a nada
fiscal: ningún flujo de escritura lee el historial paginado (14.1-B, fila 8). El cursor ya existe para `audit_events`
(`auditLog.ts:157-200`) porque allí no hay orden por columnas ni total.

**Contrato nuevo** (`GET /api/invoice-history?page=&pageSize=&status=&q=&sort=&dir=`):
- `pageSize ∈ {15, 25, 50}` (los de la UI; otro valor ⇒ 400), `page ≥ 1`, `status ∈ {All, Accepted, Draft, Rejected,
  Annulled}`, `q` ≤ 100 caracteres, `sort` de una **lista blanca** que traduce a SQL fijo:
  `invoiceId → coalesce(invoice_number, invoice_id)`, `clientName → form_snapshot->>'name'`,
  `patientName → patient_name`, `total → (form_snapshot->>'paidAmount')::numeric`, `paymentMethod → payment_method`,
  `emittedAt → emitted_at`, `status → status`; **siempre** con desempate `created_at DESC, invoice_id DESC`. Por
  defecto: `created_at DESC` (lo más nuevo primero; hoy es `ASC`).
- Búsqueda: `ILIKE` con `%` escapado sobre `invoice_id`, `invoice_number`, `form_snapshot->>'name'` y
  `form_snapshot->>'identificationNumber'` (lo que busca hoy `filterInvoiceHistory`). **Pérdida aceptada:** las 2 filas
  sin `form_snapshot` (B9) ya no se encuentran por el nombre del cliente que la UI tomaba de la cola de Provet.
- Respuesta: `{ entries, total, page, pageSize, counts: { rejected }, skipped }`. Cada fila se valida **por
  separado**: la inválida se descarta, se cuenta en `skipped` y se loguea su `invoice_id` (cierra D4).
- Lectura en una transacción `READ ONLY` con `statement_timeout` (patrón de `auditLog.ts`), en un módulo de lectura
  propio que **no** importe los stores de claims (cierra §H 4.2).

**Índice: ninguno nuevo.** Con 6 filas y ≤ 18.250/año, `ORDER BY … LIMIT 50 OFFSET n` + `count(*)` es un recorrido
secuencial de < 15 MB. Umbral para revisarlo: `EXPLAIN ANALYZE` > 50 ms o > 50.000 filas ⇒ índice
`(created_at DESC, invoice_id DESC)` con `CREATE INDEX CONCURRENTLY` (👤). El índice duplicado de `consultation_id`
sigue siendo decisión de Jean (pregunta 5).

**Consumidores (14.1-B) y cómo queda cada uno:**

| # | Consumidor | Cambio |
|---|---|---|
| 2 | Cola, modo de respaldo | Deja de usar el historial. El cliente guarda en `localStorage` el conjunto de consultas que **el servidor** dijo `FACTURADO` en el último sondeo verificado (incluye las B9 `legacy_history`) y, en modo `unavailable`, filtra con ese conjunto ∪ los `consultationId` de la página de historial cargada. Es más fiel que hoy (es el veredicto del servidor, no una copia del historial) y está acotado por la ventana de la cola. Una consulta facturada en otro puesto después del último sondeo verificado sale como pendiente **igual que hoy**: el claim da 409 |
| 3 | NC parcial | `GET /api/invoice-history/{invoiceId}` (fila única, misma validación) antes de armar el payload; sin fila ⇒ el mismo `OriginalInvoiceNotInHistoryError` de hoy |
| 4 | Contador DIAN | `counts.rejected` de la respuesta (un `count(*) FILTER (WHERE status = 'Rejected')`) |
| 5 | Panel «Estado DIAN» | `GET /api/invoice-history?view=dian`: solo filas `status IN ('Draft','Rejected')` (cubre `Rejected`, `Draft`+`stamp_requested` y las NC no aceptadas de claims `annulling`), tope 500 + `truncated`; el panel ya sabe decir «incompleto» (`complete`) |
| 6 | Anular / descargar / DIAN / snapshot | Sin cambio; tras una acción se recarga **la página actual** |
| 7 | Búsqueda, filtro, orden | A SQL (contrato de arriba); búsqueda con espera de 300 ms; cambiar filtro u orden vuelve a la página 1 |
| — | Sondeo de 20 s | Solo la página visible (≤ 50 filas ≈ 38 kB) y `counts`; deja de espejar el historial entero en `localStorage` (`fact_vet.invoiceHistory` se borra al cargar) |

**Transición sin romper pestañas abiertas:** durante un despliegue, una pestaña con el JS viejo llama al `GET` sin
parámetros y espera un arreglo. 13.10 conserva esa respuesta (arreglo, ahora validado por fila) cuando no hay
parámetros; 13.15 la retira **un despliegue después** de 13.13.

**B. Mocks fuera del bundle.**
- La cola: sin `MOCK_ROWS`. Error de red + sin filas previas ⇒ lista **vacía** + aviso «No se pudieron consultar las
  atenciones en Provet» (sin «datos de respaldo»). `decideAfterFetch` pierde el parámetro `mockRows`.
- `page.tsx`: las dos llamadas pasan `[]` en lugar de los arreglos mock. **No se cambia la firma** de los mappers
  (`buildQuickEditDetail`, `buildInvoicePayloadFromQuickEdit`): sus tests con fixtures siguen valiendo y el
  comportamiento con ids reales es idéntico (medido: los ids reales nunca coinciden).
- Ajustes → Mapeo: semilla `[]`; sin catálogo de medios de pago sincronizado, la tabla de pagos se muestra
  deshabilitada con «Sincronice los catálogos de Siigo» y **«Guardar» no envía `payments`** construidos sobre una
  lista vacía o inventada.
- Salud: en sandbox se hace la comprobación real contra la URL de sandbox (no hay nada que proteger); se borra
  `mockHealthReport`. Qué hacer con `SIIGO_SANDBOX_MODE`: pregunta 3.
- **Garantía:** test con `src/test/importGraph.ts` (el mismo de 2.15 y T5): ningún módulo fuera de `*.test.*` y
  `src/test/` alcanza `src/mocks/`. Los 12 tests que importan `@/mocks/*` no cambian. Aceptación medible en el bundle:
  `grep -rl "CLI-001\|María García López\|Transferencia Bancaria" .next/static` ⇒ 0.

**C. Descargas PDF/XML.**
- El tipo del documento lo decide el **servidor** leyendo `invoices.document_kind` por `invoice_id` (nunca la URL ni
  el cliente). Id que no está en `invoices` ⇒ 404 `document_not_found` (hoy se puede pedir cualquier id con formato
  válido; esto acota la ruta a documentos de esta app). `document_kind` `NULL` (2 filas B9) ⇒ factura.
- Endpoint: factura → `/v1/invoices/{id}/pdf|xml`; NC total o parcial → `/v1/credit-notes/{id}/pdf`; **XML de NC ⇒
  409 `credit_note_xml_unavailable`** («Descárguelo desde Siigo Nube») hasta que 13.9 lo mida.
- Tiempo: `fetchWithTimeout` de **30 s** que cubre también la lectura del cuerpo (mismo patrón que 1.5); token con
  `deadline`; `maxDuration = 60` en la ruta (como `dian-status`) y presupuesto de 55 s. Timeout ⇒ 504
  `request_timeout`, sin reintento automático.
- UI: XML deshabilitado en filas de NC con `title` explicativo; nombre de archivo `nota-credito-…`; «Anular» solo en
  filas `documentKind === "invoice"` o sin tipo (B10).

**D. CSP enforce (P-5).** El colector público que pedía `PROJECT_STATE.md` es superficie nueva sin autenticar en una
app de 5 usuarios ⇒ **se sustituye por medición**: (1) script con Chromium (preinstalado) contra `next build && next
start`, que inyecta la política de `vercel.json` como `Content-Security-Policy` (enforcing) en cada respuesta y
recorre `/login`, `/`, las pestañas y todas las páginas de `/settings/*` con sesión, registrando
`securitypolicyviolation` y errores de consola; (2) 👤 Jean abre la consola del navegador en producción (la política
Report-Only ya está activa: el navegador **escribe** las violaciones en la consola aunque no haya colector) en las
mismas páginas; (3) con ambas en 0, se cambia la clave en `vercel.json` y en su test. `'unsafe-inline'` en
`script-src` se mantiene (los nonces rompen las páginas estáticas, `PROJECT_STATE.md` «Why not a nonce»; **re-medir**
en el paso 1 porque ese análisis es de Next 14).

**E. README.** Reescrito desde el código, no desde el README actual: variables = salida del grep de `process.env`
(14.1-C) con su lector; scripts de `package.json`; versiones de `package.json`; estructura real (`proxy.ts`,
`services/`, `mappers/`, `schemas/`, `hooks/`, `docs/SQL_*.sql`); operación (usuarios con `scripts/usuarios.ts`,
cron de GitHub Actions, respaldo de T3, `RESTAURACION_T3.md`). Sin afirmaciones normativas sin fuente. Test barato:
cada variable nombrada en el README tiene un lector en `src/` o `scripts/` (y viceversa, con lista de exclusiones
explícita).

**F. Validación Zod de filas de BD.** Alcance de T13: **solo el historial** (lectura paginada, fila única y vista DIAN),
que es la única lectura que hoy falla «todo o nada» delante del personal. Los stores de claims leen columnas con
`CHECK` en la BD y tipos de TS; añadirles Zod es otra tarea (pregunta 4).

### 14.4 Microtareas

Orden = numeración salvo lo indicado. 👤 = requiere a Jean. Cada commit deja los 3 gates en verde. Dependencias:
13.1, 13.2, 13.3, 13.5 independientes; 13.6 → 13.7 → 13.8; 13.10 → (13.11, 13.12, 13.13, 13.14) → 13.15;
13.17 → 13.18 → 13.19; 13.20 al final (describe el estado ya cambiado); 13.21 cierra. **Opus solo en lo que decide qué
se ofrece para facturar o qué entra en un documento de emisión/NC** (13.2, 13.11, 13.12), con `/code-review high`
antes del push (§0.6). Ninguna microtarea toca esquema de BD.

- [x] **13.1 — Cola sin mocks**
  - Modelo: **Sonnet** — UI/hook, sin efecto en la emisión (el servidor ya rechaza ids mock).
  - Archivos: `src/hooks/useConsultationQueue.ts`, `src/hooks/consultationQueueCache.ts` (+ tests),
    `src/test/noMocksInProduction.test.ts` (nuevo, con `importGraph`).
  - Cambio: 14.3-B (cola). El test de grafo empieza con una lista de excepciones conocidas (`page.tsx`,
    `settings/mapping/page.tsx`) que 13.2 y 13.3 vacían.
  - Aceptación: error de red sin caché ⇒ `rows = []` + aviso sin «respaldo»; con caché ⇒ conserva la caché (como hoy);
    test de grafo en verde; tamaño del chunk del panel antes/después anotado aquí.
  - Hecho: chunk del panel 100.527 B → 100.436 B (−91 B; «datos de respaldo» ya no está). `María García` sigue en el
    chunk porque `page.tsx` aún importa los mocks (13.2). Test de grafo: `page.tsx` y `settings/mapping/page.tsx`
    quedan como excepciones (`it.skip`) hasta 13.2/13.3.
  - Commit: `fix(queue): drop mock fallback rows from the production bundle`
  - Depende de: —.

- [x] **13.2 — Drawer y payload sin mocks**
  - Modelo: **Opus** — toca la construcción del payload de emisión. `/code-review high`.
  - Archivos: `src/app/page.tsx`, `src/test/noMocksInProduction.test.ts`.
  - Cambio: `buildQuickEditDetail([], [], [], …)` y `buildInvoicePayloadFromQuickEdit([], [], [], …)`; quitar el import.
  - Aceptación: test de que, con un id que antes coincidía con un mock, el detalle sale de la fila de la cola; los tests
    de emisión de `page`/mappers sin cambios; `page.tsx` fuera de la lista de excepciones.
  - Commit: `refactor(dashboard): build drawer and payload from queue rows only`
  - Depende de: 13.1 (test de grafo).
  - **Resultado (2026-10-13):** `page.tsx` ya no importa `@/mocks/provet`: el detalle del drawer sale solo de la fila
    de la cola y el payload se arma con `buildInvoicePayloadFromQuickEdit([], [], [], …)` (firma sin cambios). Test de
    grafo: `page.tsx` fuera de las excepciones (queda `settings/mapping/page.tsx` ⇒ 13.3). **Desvío (3 archivos de
    código en vez de 1):** `buildQuickEditDetail([], …)` siempre devolvía `undefined` ⇒ en lugar de pasarle `[]` se
    quitó la llamada, y el objeto que `page.tsx` armaba en línea pasó a `buildQuickEditDetailFromQueueRow(row, mapping)`
    en `consultationQueue.ts` (mismos 16 campos, comportamiento idéntico) para poder probarlo sin renderizar la página.
    Tests nuevos (+3, `consultationQueue.test.ts`): una fila con id `CON-001` (el del mock) da el detalle de la fila
    campo por campo; arrastra las guardas C-11/C-16/C-18; el payload con arreglos vacíos sale de esa fila (total
    80.000, no los 95.200 del mock). Comentarios «page.tsx's demo mode» corregidos. **Medido:** chunk del panel
    100.436 B → **97.878 B** (−2.558 B); `grep -rl "CLI-001\|María García López" .next/static` ⇒ **0** archivos
    («Transferencia Bancaria» sigue en el chunk de Ajustes ⇒ 13.3). Gates: `tsc` 0 · **3.902 tests + 1 skip / 145
    archivos** · `next build` exit 0.
    `/code-review high`: 7 hallazgos. Aplicados: #1 (solo comentarios; la lógica ⇒ §H), #5 (aserción trivial
    eliminada). Descartados: #2 quitar los arreglos de la firma (14.3-B lo excluye explícitamente ⇒ §H); #3
    `buildQuickEditDetail`/`buildConsultationQueue` sin llamador de producción (⇒ §H); #4 `paymentMethod: ""` y #7
    recálculo por sondeo: comportamiento previo idéntico, fuera de alcance; #6 `hasCreditNote` opcional (⇒ §H).

- [x] **13.3 — Ajustes → Mapeo sin medios de pago inventados**
  - Modelo: **Sonnet** — Ajustes, no emisión; el mapeo se valida en el servidor. Revisión `/code-review` recomendada
    por B6.
  - Archivos: `src/app/settings/mapping/page.tsx` (+ test), `src/test/noMocksInProduction.test.ts`.
  - Cambio: 14.3-B (Ajustes). Sin catálogo ⇒ tabla de pagos deshabilitada y «Guardar» no reescribe `payments`.
  - Aceptación: sin `SIIGO_PAYMENT_TYPES_KEY` (o corrupto) no aparece ningún id del fixture y el `PUT` no lleva
    `payments`; con catálogo, igual que hoy. Lista de excepciones vacía ⇒ grep del bundle (14.3-B) = 0.
  - Commit: `fix(settings): never seed payment mapping from fixtures`
  - Depende de: 13.1.
  - **Resultado (2026-10-13):** `settings/mapping/page.tsx` ya no importa `@/mocks/siigo`: `payments` arranca `[]`, el
    catálogo de pagos sale de `parsePaymentTypesCache` (Zod; ausente/corrupto ⇒ `[]`) y la tabla queda deshabilitada con
    aviso cuando está vacío. `reconcileKeepingPayments` (carga y «Sincronizar») conserva los `payments` guardados si no hay
    catálogo, en vez de anularlos. **Desvío (3 archivos de código extra: `catalogMapping.ts`, `PaymentMapping.tsx`, test
    nuevo):** el esquema del `PUT` exige `payments`, así que «no lleva `payments`» se cumple como «lleva los del servidor
    sin tocar» (sin cambiar la ruta); nunca ids del fixture. Lista de excepciones de `noMocksInProduction` vacía.
    **Medido:** `grep -rl "Transferencia Bancaria\|CLI-001" .next/static` ⇒ **0** archivos. Gates: `tsc` 0 · **3.908
    tests / 146 archivos** · `next build` exit 0. `/code-review` (recomendado por B6): no ejecutado.

- [x] **13.4 — 👤 Verificar los ids de medios de pago de producción**
  - Modelo: **Sonnet** (solo docs).
  - Qué hace Jean: Ajustes → Mapeo → «Sincronizar catálogos» en producción y comparar los ids `10948`, `5636`, `8466`,
    `11100` con la lista que devuelve Siigo (nombre y tipo). Claude anota el resultado aquí.
  - Aceptación: los 4 ids existen en el tenant con el medio esperado, **o** Jean corrige el mapeo y se anota la versión
    nueva de `catalog_mapping`.
  - Commit: `docs: record production payment-type ids check`
  - Depende de: — (puede hacerse ya; idealmente antes de facturar en producción).
  - **Resultado parcial (2026-10-13, captura de Jean de Ajustes → Mapeo, producción):** 4/4 mapeados, todos «Mapeado»
    (ninguno «Inactivo en Siigo»): Efectivo → «Efectivo» (cash); Transferencia → «Transferencia Bancaria» (transfer);
    Tarjeta Crédito → «Tarjeta Crédito» (card); Tarjeta Débito → «Tarjeta Crédito» (card). El `<select>` solo muestra
    un nombre si el id guardado está en el catálogo sincronizado (si no, queda «Sin mapear»), así que los 4 ids
    existen y activos con ese nombre y tipo. **No verificado:** los ids numéricos (`10948`, `5636`, `8466`, `11100`) —
    la UI no los muestra— ni que fueran estos cuatro. **Abierto:** «Tarjeta Débito» usa el medio «Tarjeta Crédito»;
    confirmar que el tenant no tiene un medio de débito propio. **Decisión de Jean (2026-10-13):** se acepta
    así. Los ids numéricos no se cotejaron (verificación por nombre/tipo en la UI). «Tarjeta Débito» → «Tarjeta Crédito»
    es deliberado: Siigo exige un medio de pago y para el negocio es solo formal. **Cerrada.**

- [x] **13.5 — Salud real también en sandbox**
  - Modelo: **Sonnet**.
  - Archivos: `src/services/healthCheck.ts` (+ test).
  - Cambio: borrar `mockHealthReport`; según la respuesta a la pregunta 3, borrar o conservar `SIIGO_SANDBOX_MODE`.
  - Aceptación: con `SIIGO_SANDBOX_MODE=true` se llama a la URL configurada (test con `fetch` simulado); ningún
    `latencyMs` fijo en el código.
  - Commit: `fix(health): check real services in sandbox mode`
  - Depende de: pregunta 3 (por defecto se aplica).

- [x] **13.6 — Descarga: endpoint por tipo y presupuesto**
  - Modelo: **Sonnet** — lectura, sin claims.
  - Archivos: `src/services/siigoApi.ts` (+ test).
  - Cambio: `fetchDocumentFile(id, kind, format, token, partnerId, timeoutMs)` con `fetchWithTimeout` (30 s) que
    incluye la lectura del cuerpo; `credit_note`/`partial_credit_note` ⇒ `/v1/credit-notes/{id}/pdf`; XML de NC ⇒
    `SiigoApiError("credit_note_xml_unavailable")` **sin** petición.
  - Aceptación: tests de URL por tipo; cuerpo que no termina ⇒ `request_timeout` a los 30 s (reloj falso); XML de NC
    ⇒ 0 llamadas a `fetch`; `setTimeout` + `AbortController` desaparecen del archivo.
  - Commit: `fix(siigo): download credit-note PDFs from their endpoint with a bounded timeout`
  - Depende de: —.
  - **Hecho (2026-10-13):** `fetchDocumentFile` reemplaza a `fetchInvoiceFile`; `fetchInvoicePdf/Xml` quedan como
    envoltorios de factura (la ruta no cambia hasta 13.7). `fetchWithTimeout` 30 s cubre la lectura del cuerpo
    (`arrayBuffer`). `setTimeout`/`AbortController` ya no están en la descarga (queda `setTimeout` solo en `sleep`, el
    backoff de reintentos, ajeno). **Desvío:** el test de timeout usa un `timeoutMs` real de 20 ms, no reloj falso:
    `AbortSignal.timeout` no obedece a `vi.useFakeTimers` (igual que `httpTimeout.test.ts`). Gates: `tsc` 0 · 3.914
    tests / 146 archivos.

- [x] **13.7 — Ruta de descarga: tipo desde la BD, `maxDuration`, token con deadline**
  - Modelo: **Sonnet**.
  - Archivos: `src/app/api/invoices/[id]/[format]/route.ts` (+ test).
  - Cambio: 14.3-C (servidor). `SELECT document_kind FROM invoices WHERE invoice_id = $1`; 404 si no existe;
    `maxDuration = 60`; `createDeadline(55_000)` compartido por token y descarga.
  - Aceptación: NC ⇒ endpoint de NC; id ajeno ⇒ 404 sin llamar a Siigo; BD caída ⇒ 503 sin llamar a Siigo; test de
    `maxDuration` añadido a `src/app/api/maxDuration.test.ts`.
  - Commit: `fix(api): resolve download endpoint from the stored document kind`
  - Depende de: 13.6.
  - **Hecho (2026-10-13):** la ruta lee `document_kind` de la BD (404 `invoice_not_found` sin llamar a Siigo; error de BD ⇒
    503 `database_unavailable` sin llamar a Siigo) y llama a `fetchDocumentFile` con ese tipo. `maxDuration = 60`;
    `createDeadline(55_000)` (`DOWNLOAD_BUDGET_MS`) se pasa a `getSiigoAccessToken` y acota el `timeoutMs` de la descarga
    (`min(30 s, restante)`). **Decisión:** una fila sin `document_kind` (anterior al seguimiento) se trata como factura
    (comportamiento previo). `fetchInvoicePdf/Xml` quedan sin uso en producción (solo su test). Un XML de NC devuelve
    `credit_note_xml_unavailable` (502) tras pedir token; el botón se deshabilita en 13.8.

- [x] **13.8 — UI de descargas y anulación por tipo de documento**
  - Modelo: **Sonnet**.
  - Archivos: `src/components/InvoiceHistory.tsx`, `src/app/page.tsx` (`handleDownload`) (+ tests).
  - Cambio: 14.3-C (UI): XML deshabilitado en NC, nombre `nota-credito-…`, «Anular» solo en facturas (B10).
  - Aceptación: tests de render por `documentKind`; ninguna fila de NC muestra «Anular».
  - Commit: `fix(history): per-document-kind download and annul actions`
  - Depende de: 13.7.
  - **Hecho (2026-10-13):** `isCreditNoteKind` (exportado de `InvoiceHistory.tsx`): en NC total/parcial el botón XML
    queda deshabilitado (título «El XML de la nota crédito no está disponible») y «Anular factura» no se renderiza;
    filas sin `documentKind` se tratan como factura. `handleDownload` nombra `nota-credito-…` y el aviso dice «nota
    crédito»; `handleAnnul` rechaza NC (defensa extra). Tests: 4 casos de render por `documentKind`. Gates: `tsc` 0 ·
    3.925 tests / 146 archivos.

- [x] **13.9 — 👤 Medir descargas reales en sandbox**
  - Modelo: **Sonnet** (script de medición + docs).
  - Archivos: `scripts/medir-t13-descargas.ts` (nuevo).
  - Qué mide: PDF y XML de una factura de sandbox y PDF de una NC de sandbox (y si `/v1/credit-notes/{id}/xml`
    responde): código HTTP, `Content-Type`, forma del cuerpo (JSON base64 o binario), tamaño y tiempo.
  - Qué hace Jean: correrlo con credenciales de **sandbox** (necesita una NC de sandbox: si no hay, emitir una con el
    flujo de anulación en sandbox).
  - Aceptación: resultados anotados aquí. Si el XML de NC existe ⇒ microtarea nueva que quita el 409; si el XML de
    factura no existe ⇒ microtarea nueva que oculta ese botón.
  - Commit: `docs: record T13 Siigo download measurements`
  - Depende de: 13.6 (el script reutiliza `fetchDocumentFile`).
  - **Script listo (2026-10-13), medición PENDIENTE de Jean:** `scripts/medir-t13-descargas.ts` usa `fetch` directo (no
    `fetchDocumentFile`: éste bloquea el XML de NC y no expone status/Content-Type). ≤ 7 peticiones. Uso:
    `npx tsx --env-file=.env.local scripts/medir-t13-descargas.ts [INVOICE_ID] [CREDIT_NOTE_ID]`. Pegar la tabla aquí y
    marcar `[x]`.
  - **Medido (2026-10-13, sandbox, 7 peticiones):**

    | Endpoint | HTTP | Cuerpo | Tamaño | Tiempo |
    |---|---|---|---|---|
    | `/v1/invoices/{id}/pdf` | 200 | JSON `{id, base64}` → PDF 83.855 B | 111.865 B | 3,1 s |
    | `/v1/invoices/{id}/xml` | **400** | JSON `{status, errors}` | 230 B | 0,4 s |
    | `/v1/credit-notes/{id}/pdf` | 200 | JSON `{id, base64}` → PDF 77.904 B | 103.929 B | 2,4 s |
    | `/v1/credit-notes/{id}/xml` | **400** | JSON `{status, errors}` | 230 B | 0,2 s |

    **Segunda corrida (con mensaje):** ambos XML ⇒ 400 `invalid_document: The id field has an invalid value`, con el
    mismo id que sí sirve para el PDF. El mensaje **no** dice «endpoint no soportado»: apunta al estado del documento
    (probable: XML disponible solo si la DIAN lo aceptó; los documentos de sandbox no se timbran). Es una hipótesis, no
    un hecho medido. El PDF de factura tardó **19,4 s** en esta corrida (3,1 s en la anterior): el timeout de 30 s se
    queda justo, no sobra.

    **Conclusiones:**
    - PDF de factura y de NC: confirmados (JSON `{id, base64}` → PDF), 2–19 s.
    - XML de NC: no hay 200 ⇒ **el 409 se mantiene** (sin microtarea).
    - XML de factura: **no ocultar el botón** con esta evidencia; en sandbox no se puede probar. Queda abierto hasta
      medir una factura **aceptada por la DIAN** (GET de solo lectura sobre una factura real de producción, decisión de Jean).
  - **Medición de factura real de producción — script listo, PENDIENTE de Jean (2026-10-14):** Jean dio los nombres de facturas reales
    de Siigo Nube (columna «Comprobante», p. ej. `FV-3-19627`, DIAN «Aprobada»). `scripts/medir-t13-factura-produccion.ts` (solo GET + `/auth`, 4
    peticiones, sin reintentos) resuelve el nombre → id con `GET /v1/invoices?name=` (filtro documentado, `API_SIIGO_REFERENCIA_COMPLETA.md:549`) y mide
    (1) `GET /v1/invoices/{id}/xml` sobre una factura aceptada y (2) la forma de `stamp` y `mail` (valor de `status`; sin imprimir correos ni datos del
    cliente). Verificado contra un Siigo simulado local: 4 peticiones (1 POST `/auth` + 3 GET), 0 datos del cliente en la salida. Correr con las
    credenciales de **producción** en `.env.local` (y borrarlas al terminar): `npx tsx --env-file=.env.local scripts/medir-t13-factura-produccion.ts FV-3-19627`.
    Hallazgo de la lista de Siigo Nube (captura de Jean): de 10 facturas del 13-oct, **Correo** = 4 «Enviado», 5 «Sin enviar», 1 «Fallo de envío» ⇒ candidata
    a microtarea posterior a T13: estado del correo en el historial + reenvío (`POST /v1/invoices/{id}/mail`, hasta 5 copias; solo [DOC]).
  - **Medido (Jean, 2026-10-14, producción, solo lectura, 4 peticiones, factura `FV-3-19627`, DIAN «Aprobada», correo «Enviado»):**

    | Qué | Resultado |
    |---|---|
    | `GET /v1/invoices?name=FV-3-19627` | HTTP 200, 1 resultado, nombre devuelto = pedido (593 ms): el filtro por nombre **funciona** |
    | `GET /v1/invoices/{id}` | HTTP 200, 2.166 B. `stamp` = `{status, cufe}` con `status = "Accepted"`; `mail` = `{status, observations}` con `status = "sent"` (`observations` presente, 50 caracteres) |
    | **`GET /v1/invoices/{id}/xml`** | **HTTP 200**, JSON `{id, base64}` (64.877 B) → base64 decodifica a **XML** (48.615 B), 573 ms |

    **Conclusiones:** (1) el XML de una factura aceptada por la DIAN **sí** se descarga ⇒ el botón XML **se queda**; en sandbox daba 400
    `invalid_document` porque no se timbra (hipótesis de 13.9 confirmada para facturas). (2) `fetchDocumentFile` (`siigoApi.ts:289-336`) ya
    maneja ese cuerpo `{id, base64}` (`siigoFileResponseSchema`) para PDF y XML ⇒ **sin cambio de código**. (3) El XML de **NC** sigue sin medirse en
    producción (la guarda `credit_note_xml_unavailable` se mantiene). (4) `mail.status` en inglés: `sent` ⇔ «Enviado» en Siigo Nube; los valores
    de «Sin enviar» y «Fallo de envío» **no medidos** ⇒ correr el mismo script con `FV-3-19625` (Sin enviar) y `FV-3-19626` (Fallo de envío).
  - **Medido (Jean, 2026-10-14, producción, solo lectura, 4 peticiones cada una):** `FV-3-19625` («Sin enviar») y `FV-3-19626` («Fallo de envío») devuelven **ambas**
    `stamp.status = "Accepted"`, `mail.status = "not_sent"` y `mail.observations` de **37 caracteres** (misma longitud; contenido no impreso), y el XML con HTTP 200
    (40.818 B y 48.567 B). **Conclusión: por `mail.status` la API NO distingue «Sin enviar» de «Fallo de envío»**: ambos son `not_sent`; si la nube de Siigo los separa, lo
    hace con otro dato que el detalle no trae (o con el texto de `observations`, sin leer). Para la app basta un estado **«No enviado»** (⇔ `not_sent`) con reenvío; «Enviado» ⇔
    `sent`. **No hace falta medir más.** El CUFE ya lo guarda la app (`stamp.cufe` → `invoices.cufe`, `dianStatusStore.ts`), no hay que dárselo a mano.

- [x] **13.10 — Lectura paginada del historial en el servidor**
  - Modelo: **Sonnet** — lectura; no decide nada fiscal. `/code-review` recomendado (SQL dinámico de la lista blanca).
  - Archivos: `src/services/invoiceHistoryRead.ts` (nuevo: `INVOICE_COLUMNS`, `rowToEntry`, lectura paginada, fila
    única, vista DIAN), `src/services/invoiceHistoryStore.ts` (re-exporta lo movido), `src/schemas/invoiceHistoryQuery.ts`
    (nuevo, Zod de los parámetros) (+ tests).
  - Cambio: 14.3-A (contrato, lista blanca, desempate, validación por fila, `READ ONLY` + `statement_timeout`).
  - Aceptación: tests de cada `sort` (SQL generado = literal esperado, ningún parámetro del usuario concatenado);
    `q` con `%`/`_` escapados; una fila inválida ⇒ `skipped: 1` y el resto sale; empates de `created_at` en orden
    estable; contra Postgres local (como 8.1): 2 páginas de 15 sin solapes con 40 filas sembradas.
  - Commit: `feat(history): paginated, row-validated history read`
  - Depende de: —.

- [x] **13.11 — Ruta `GET /api/invoice-history` paginada y fila única**
  - Modelo: **Opus** — la fila única alimenta el payload de la NC parcial (13.13). `/code-review high`.
  - Archivos: `src/app/api/invoice-history/route.ts`, `src/app/api/invoice-history/[invoiceId]/route.ts` (nuevo)
    (+ tests); `src/proxy.ts` solo si hace falta regla (hoy el prefijo es de sesión, `proxy.ts:90`).
  - Cambio: con parámetros ⇒ contrato nuevo; `view=dian`; sin parámetros ⇒ arreglo validado por fila (transición).
  - Aceptación: 400 con parámetros inválidos; 503 si la BD falla (nunca `[]` con 200); `[invoiceId]` 404 si no existe;
    `requireSession` en ambas.
  - Commit: `feat(api): paginate invoice history and add single-entry read`
  - Hecho: con cualquiera de `page|pageSize|status|q|sort|dir` (aunque vaya vacío) ⇒ página; `view=dian` ⇒
    `{entries, truncated, skipped}` (combinado con parámetros de página o con otro valor ⇒ 400); sin ninguno (los
    desconocidos se ignoran) ⇒ arreglo de transición validado por fila, con el mismo `[]` + 503 de antes. 400
    `invalid_query` nombra los campos; 503 `database_unavailable` en página, vista y fila única. Fila única: `{entry}`;
    404 `invoice_not_found`; **500 `history_entry_invalid`** si la fila existe pero no valida (no se entrega para armar
    un payload). Su id solo llega a un parámetro SQL ⇒ esquema propio (1–128 caracteres), no el de descarga de Siigo.
    `proxy.ts`: los prefijos de `ADMIN_ONLY_RULES` casan por **segmento** (`/repair` ya no captura `/repair-77`).
    `/code-review high`: aplicados esos dos más tests con SQL literal y helper 503 compartido. **Aceptados** (riesgo
    de transición, acotado por 13.15): (a) el arreglo sin parámetros descarta filas inválidas sin avisar ⇒ **13.14 debe
    tratar `skipped > 0` como `complete: false`**; (b) la lectura completa corre ahora con `statement_timeout` de 5 s
    (6 filas hoy; 13.15 la retira).
  - Depende de: 13.10.

- [x] **13.12 — Filtro de respaldo de la cola sin historial**
  - Modelo: **Opus** — decide qué consultas se ofrecen para facturar cuando el estado del servidor no está. `/code-review
    high`.
  - Archivos: `src/mappers/queueStateWire.ts`, `src/hooks/useConsultationQueue.ts` (o `consultationQueueCache.ts`),
    `src/app/page.tsx` (+ tests).
  - Cambio: 14.3-A fila 2: conjunto `FACTURADO` del último sondeo verificado en `localStorage` (clave versionada) ∪
    `consultationId` de la página de historial cargada.
  - Aceptación: tabla de casos: verificado ⇒ sin cambio; `unavailable` con conjunto ⇒ oculta lo `FACTURADO`
    (incluidas filas `legacy_history`); `unavailable` sin conjunto ⇒ igual que hoy sin historial (lista + aviso
    «sin verificar»); clave corrupta ⇒ conjunto vacío, nunca excepción.
  - Commit: `fix(queue): fallback filter from the last verified server state`
  - Hecho: `nextVerifiedInvoicedIds` (`queueStateWire.ts`): tras un sondeo `ok` el conjunto = sus filas `FACTURADO`
    (incluidas `legacy_history`); una fila sin estado conserva lo que decía el conjunto anterior; las que salen de la
    ventana se caen (acotado); cualquier otro estado ⇒ el conjunto anterior intacto; mismo contenido ⇒ mismo objeto
    (sin escritura ni re-render). Clave `fact_vet.verifiedInvoicedConsultations.v1` en `localStorage` (compartida por
    las pestañas; las que el throttle deja sin sondear la toman por el evento `storage`). Corrupta ⇒ conjunto vacío;
    almacenamiento bloqueado o lleno ⇒ la pestaña usa su copia en memoria (no la vacía). `page.tsx`: filtro =
    conjunto ∪ `consultationId` del historial cargado. Tabla de casos en `ConsultationQueue.test.ts`, almacenamiento en
    `consultationQueueCache.test.ts`. `/code-review high`: aplicados los dos de almacenamiento bloqueado, la escritura
    redundante y la sincronización entre pestañas. **Aceptados:** (a) una consulta anulada y refacturable (`rebill`)
    sigue oculta en modo de respaldo si su factura está en el historial cargado (igual que antes de 13.12; el
    diseño pide la unión); (b) el conjunto no caduca: su frescura es la del último sondeo verificado (14.5); (c) si un
    sondeo `ok` devolviera una lista truncada, las ausentes salen del conjunto (no observado: las filas `ok` y
    `unavailable` vienen del mismo sondeo de Provet); (d) el guard de servidor para B9 sigue fuera de alcance (14.7).
  - Depende de: 13.11 (deja de depender del historial completo).

- [x] **13.13 — Historial paginado en la UI**
  - Modelo: **Sonnet** — UI.
  - Archivos: `src/hooks/useInvoiceHistoryPage.ts` (nuevo), `src/components/InvoiceHistory.tsx`, `src/app/page.tsx`
    (+ tests).
  - Cambio: 14.3-A filas 4, 6, 7 y sondeo; NC parcial con `GET /api/invoice-history/{id}` (fila 3); borra
    `fact_vet.invoiceHistory` de `localStorage`.
  - Aceptación: una página por sondeo (test de la URL pedida); el contador sale de `counts.rejected`; búsqueda con
    espera de 300 ms; NC parcial con la original fuera de la página ⇒ payload correcto (test); `InvoiceHistory` sin
    `filterInvoiceHistory`/`paginateHistory` en el cliente.
  - Commit: `feat(history): server-side pagination in the dashboard`
  - Hecho: `useInvoiceHistoryPage` (página, tamaño, estado, orden y búsqueda con espera de 300 ms; cualquier cambio salvo
    la página vuelve a la 1; una respuesta vieja no pisa a una nueva; si la página deja de existir salta a la última) +
    `mappers/invoiceHistoryPage.ts` (URL, contrato, fila original de la NC parcial). Sondeo de 20 s = la página visible;
    pausa mientras se emite o anula. Contador DIAN = `counts.rejected`. Tras emitir, anular o emitir NC se vuelve a leer
    la página (ya no se espeja la fila en el estado); «Consultar DIAN» sustituye la fila en su sitio. NC parcial: lee
    `GET /api/invoice-history/{id}` y solo 404 ⇒ `OriginalInvoiceNotInHistoryError`; 503/500/cuerpo inválido ⇒ error, sin
    armar el payload. `fact_vet.invoiceHistory` se borra al cargar. Error de lectura ⇒ aviso, nunca «Sin facturas
    emitidas». `filterInvoiceHistory` y `paginateHistory` eliminadas. Pendiente 13.14: `dianPanelLoad.ts` sigue llamando
    al `GET` sin parámetros (transición).
  - Depende de: 13.11, 13.12.

- [x] **13.14 — Panel «Estado DIAN» con la vista acotada**
  - Modelo: **Sonnet**.
  - Archivos: `src/services/dianPanelLoad.ts` (+ test).
  - Cambio: `?view=dian`; `truncated` ⇒ `complete: false` + aviso.
  - Aceptación: tests del panel sin cambios en `buildDianPanel`; con `truncated` el panel no dice «nada pendiente».
  - Commit: `refactor(dian-panel): read only non-accepted documents`
  - Hecho: `loadDianPanel` pide `?view=dian` y valida `{entries, truncated, skipped}` en el propio servicio
    (`buildDianPanel` y `parseHistoryBody` intactos; el arreglo plano ya no se acepta ⇒ `null`). `truncated` o
    `skipped > 0` ⇒ aviso + `complete: false` (cierra el riesgo (a) aceptado en 13.11).
  - Depende de: 13.11.

- [x] **13.15 — Retirar el contrato de transición**
  - Modelo: **Sonnet**.
  - Archivos: `src/app/api/invoice-history/route.ts` (+ test).
  - Cambio: sin parámetros ⇒ primera página por defecto (no la tabla entera). Grep: ningún llamador sin parámetros.
  - Aceptación: test; grep `"/api/invoice-history"` sin `?` = 0 en `src/` salvo la fila única.
  - Commit: `refactor(api): drop unbounded invoice history response`
  - Hecho: sin parámetros (o solo desconocidos) ⇒ primera página con los valores por defecto (`page=1`, `pageSize=15`,
    `All`, más reciente primero); `listAllInvoiceHistory`, `LEGACY_HISTORY_SQL` y el `503` con `[]` eliminados (ahora
    `503 database_unavailable` en todos los casos). Grep `"/api/invoice-history"` sin `?` en `src/`: solo rutas hijas
    (`/repair`, `/{invoiceId}`) y comentarios. Cierra el riesgo (b) de 13.11 (lectura completa con `statement_timeout`).
  - Depende de: 13.13 y 13.14 **desplegadas** (un despliegue después).

- [x] **13.16 — 👤 Verificación en producción del historial paginado** — hecha por Jean (2026-10-14); tamaño sin anotar
  - Modelo: **Sonnet** (docs).
  - Qué hace Jean: abrir el historial, cambiar página/tamaño/orden, buscar por nombre y por número; en la pestaña
    «Red» del navegador anotar el tamaño de la respuesta del sondeo.
  - Aceptación: anotado aquí; respuesta del sondeo < 50 kB.
  - Commit: `docs: record T13 history pagination check`
  - Depende de: 13.15 desplegada.
  - **Resultado (2026-10-14):** Jean dijo haber hecho la verificación en producción (historial, página/tamaño/orden, búsqueda) y que «todo funciona». **No pasó el
    tamaño de la respuesta del sondeo**, así que el criterio «< 50 kB» no está medido con cifra: B5 queda «observado sin cifra».

- [ ] **13.17 — Medición de la CSP en modo enforce (local)** — **no se hará** (decisión de cierre, 2026-10-14): la CSP ya está en enforce y Jean confirmó el uso normal
  - Modelo: **Sonnet**.
  - Archivos: `scripts/medir-csp.ts` (nuevo); `playwright-core` como `devDependency` (pregunta 6) usando el Chromium
    preinstalado (`/opt/pw-browsers`).
  - Cambio: 14.3-D paso 1, con sesión de un usuario de prueba en una BD local.
  - Aceptación: lista de páginas visitadas y **0 violaciones** anotadas aquí; si hay violaciones, la lista exacta y
    la directiva que las causa (no se cambia la política en esta microtarea).
  - Commit: `chore(csp): add enforce-mode CSP measurement script`
  - Depende de: —.

- [x] **13.18 — 👤 Consola de producción en Report-Only**
  - Modelo: **Sonnet** (docs).
  - Qué hace Jean: en producción, con DevTools abierto, visitar las mismas páginas que 13.17 y copiar cualquier línea
    «[Report Only] Refused to …».
  - Aceptación: resultado anotado (0 líneas, o la lista).
  - Commit: `docs: record production CSP report-only console check`
  - Depende de: 13.17.
  - Hecho (2026-10-13, Jean, producción): despliegue `6f42f40` (Production, Current; merge del PR #49), DevTools →
    Console. **Líneas «[Report Only] Refused to …»: 0.** Único mensaje relacionado con la CSP en `/`: «`upgrade-insecure-requests`
    is ignored when delivered in a report-only policy» (aviso, no violación; desaparece en enforce). El resto de la
    consola: `favicon.ico` 404 y un `TypeError` de código anónimo (`VM…`, atribuido a una extensión del navegador),
    ninguno de CSP; la pestaña Issues sin avisos de CSP. Resultado comunicado por Jean; no se anotó el detalle por página ni
    se verificó aquí la cabecera `content-security-policy-report-only` en la respuesta.

- [x] **13.19 — CSP en modo enforce**
  - Modelo: **Sonnet** — una clave de `vercel.json`, pero una política mala deja páginas en blanco (`PROJECT_STATE.md`).
  - Archivos: `vercel.json`, `src/test/vercelSecurityHeaders.test.ts`.
  - Cambio: `Content-Security-Policy-Report-Only` → `Content-Security-Policy`, misma política.
  - Aceptación: test actualizado; 👤 Jean, tras el despliegue, entra y emite/consulta normalmente; vuelta atrás =
    revertir el commit.
  - Commit: `feat(security): enforce the content security policy`
  - Depende de: 13.17 y 13.18 con 0 violaciones.
  - Hecho (2026-10-13): clave de `vercel.json` renombrada a `Content-Security-Policy` (política idéntica); test actualizado
    (`CSP_KEY`, «el enforcing»). 👤 Jean confirmó (2026-10-13) la verificación tras el despliegue; sin pendientes. Vuelta atrás =
    revertir el commit.

- [x] **13.20 — README reescrito**
  - Modelo: **Sonnet**.
  - Archivos: `README.md`, `.env.example` (añadir las que lee el código y faltan; quitar las que no), `src/test/
    readmeEnv.test.ts` (nuevo).
  - Cambio: 14.3-E.
  - Aceptación: test de variables README ↔ código en verde; cada comando del README existe en `package.json` o
    `scripts/`; ningún archivo citado falta en el repo (test o grep anotado).
  - Commit: `docs: rewrite README against the current code`
  - Depende de: 13.5 (variables), 13.19 (estado de la CSP).
  - Hecho (2026-10-13): README reescrito desde el código (versiones de `package.json`/`node_modules`, Node 24.x, tabla de
    variables con su lector, scripts, estructura real, cuentas, workflows, respaldo, CSP enforce). Se quitaron las variables
    sin lector (`SIIGO_CLIENT_ID/SECRET`, `PROVET_CLINIC_ID`, `SIIGO_SANDBOX_MODE` en el README) y la fila duplicada de
    `PROVET_BASE_URL`. `.env.example`: añadida `CREDIT_NOTE_ALERT_BUSINESS_DAYS` (la leía el código y faltaba). Test nuevo
    `src/test/readmeEnv.test.ts` (7): variable del README ⇒ lector; variable leída ⇒ README (exclusiones explícitas:
    `NODE_ENV`, `VITEST`, `SIIGO_SANDBOX_MODE`, `VERIFY_*`); README ↔ `.env.example`; cada `npm run`, `npx tsx scripts/…` y
    archivo citado existe. Gates: `tsc` 0 · **4.028 tests / 152 archivos (1 omitido)**; `next build` no se ejecutó (solo
    docs y un test). Pendiente 👤 Jean: ninguno.

- [x] **13.21 — Cierre de T13**
  - Modelo: **Sonnet** (docs).
  - Cambio: cierre contra el código (objetivo de §2 + B1–B10 con línea), §H y `PROJECT_STATE.md` (P-5). **Desvío:** el
    cierre está en **§14.8**, no en §14.6 (§14.6 ya son las preguntas a Jean, como §13.6 era el cierre de T8).
  - Commit: `docs: close T13`
  - Depende de: todas.
  - **Hecho (2026-10-13):** §14.8, §H (3 abiertos) y `PROJECT_STATE.md` (P-5 y cierre). **Cerrada con excepciones:** 13.16
    (👤) y 13.17 sin hacer; ver §14.8. Gates: `tsc` 0 · **4.028 tests + 5 omitidos / 152 archivos (151 pasan, 1 omitido)**;
    `next build` no se corrió (solo docs).

### 14.5 Riesgos y abiertos

- **Paginación con offset:** una emisión durante la navegación desplaza una fila entre páginas (visual; la lectura
  siguiente lo corrige). Aceptado (14.3-A).
- **Búsqueda sobre `form_snapshot`:** las 2 filas sin snapshot (B9) no se encuentran por nombre del cliente.
- **Filtro de respaldo de la cola:** sigue siendo tan fresco como el último sondeo verificado (igual que hoy con el
  historial). La protección real es el claim; las 2 filas B9 dependen de que el conjunto `FACTURADO` se haya
  guardado al menos una vez en ese equipo. El guard de servidor para B9 sigue siendo decisión abierta de T5 (§9.6).
- **XML de factura sin verificar** contra Siigo (`[TER]`); **XML de NC** se bloquea hasta 13.9.
- **Descargas restringidas a ids de `invoices`:** un documento emitido fuera de la app (Siigo Nube) deja de poder
  descargarse desde aquí. Hoy nadie lo hace (no hay UI para pedir un id arbitrario).
- **CSP:** si 13.17/13.18 encuentran violaciones, la política cambia y vuelve a medirse; el flip no se hace con
  violaciones abiertas. El análisis de nonces es de Next 14: se re-mide en 13.17.
- **Contrato de transición:** 13.15 exige un despliegue intermedio; si se agrupan, una pestaña abierta durante el
  despliegue verá el historial vacío hasta recargar (sin efecto fiscal).
- **Vercel:** compresión de la respuesta, `maxDuration` por defecto de la ruta de descarga y ancho de banda del plan:
  **no medidos** desde aquí (Vercel → *Observability*/*Usage* del proyecto, o `curl -sI --compressed` contra
  producción con una cookie de sesión).

### 14.6 Preguntas para Jean

1. **¿Paginar ya o solo dejar de sondear el historial entero?** Con 6 filas el coste es nulo hoy; a ~50/día crece
   ~1 MB/mes. **Recomendación:** paginar ahora (13.10–13.16): T13 es la última tarea antes de T7 y producción.
   **Por defecto:** se pagina.
2. **¿XML de notas crédito?** No hay endpoint en el SDK oficial. **Recomendación:** botón deshabilitado con
   «Descárguelo desde Siigo Nube» hasta que 13.9 mida otra cosa. **Por defecto:** eso.
3. **`SIIGO_SANDBOX_MODE`:** su único efecto es inventar la salud. **Recomendación:** borrarla del código, del README
   y de Vercel (👤). **Por defecto:** se borra del código y del README; Jean la borra de Vercel cuando quiera (el código
   ya no la lee).
4. **Zod en las demás lecturas de BD** (claims, NC, mapeo). **Recomendación:** no en T13; los `CHECK` de la BD ya
   acotan los estados y el coste es tocar 10 stores fiscales con Opus. **Por defecto:** solo el historial.
5. **Índice duplicado `idx_invoices_consultation` / `invoices_consultation_id_idx`** (abierto desde 5.2). **Recomendación:**
   `DROP INDEX public.idx_invoices_consultation;` (👤, sin bloqueo largo a este tamaño). **Por defecto:** se deja como
   está (no afecta a T13).
6. **`playwright-core` como dependencia de desarrollo** para medir la CSP. **Recomendación:** sí (solo dev, sin
   descarga de navegador). **Por defecto:** sí.
7. **Orden por defecto del historial:** hoy el más viejo primero. **Recomendación:** el más nuevo primero. **Por
   defecto:** el más nuevo primero.

**Respuestas de Jean (2026-10-13): «déjalas por defecto».**

| # | Decisión vigente |
|---|---|
| 1 | Se pagina ahora (13.10–13.16) |
| 2 | XML de NC deshabilitado («Descárguelo desde Siigo Nube») hasta que 13.9 mida otra cosa |
| 3 | `SIIGO_SANDBOX_MODE` se borra del código y del README en 13.5/13.20; 👤 Jean la borra de Vercel cuando quiera |
| 4 | Zod por fila solo en el historial |
| 5 | Índice duplicado de `invoices.consultation_id` se deja como está |
| 6 | `playwright-core` como `devDependency` (13.17) |
| 7 | Historial ordenado del más nuevo al más viejo por defecto |

### 14.7 Fuera de alcance

- **T7** (notificación sonora) y la **decisión de hosting** (§2, se revisa tras T7).
- **MFA**, panel de usuarios (8.22), recuperación de contraseña por correo.
- **Guard de servidor para B9** (historial sin claim): decisión abierta de T5 (§9.6).
- **Refactor del presupuesto** de las rutas de emisión (§H 1.6/1.10/2.x): las descargas usan su propio deadline.
- **Detector de anulaciones** (`SELECT` de 3 columnas sin tope): estrecho y a demanda; se revisa si la tabla pasa de
  50.000 filas.
- **Lista de pendientes de la ventana de Provet sin paginar** (§H 2.18) y paginación de las tablas de Ajustes (la
  especificación también la pide): no son el historial.
- **Validación Zod de los stores de claims** (pregunta 4) y estrechar `actorUserId` (§13.6-4).
- P-1, 3.14/3.15, `Partner-Id`/URL en Vercel y demás abiertos 👤 de tareas cerradas.

### 14.8 Cierre de T13 (2026-10-13, microtarea 13.21)

Comprobado contra el código (no contra este informe). `tsc` 0 · **4.028 tests pasan, 5 omitidos (152 archivos)**. `next build`
no se corrió en esta microtarea (solo docs); la última medición de bundle es la de 13.3.

**Objetivo de §14 / §2 (a–f):**

| Pieza | Estado | Dónde está en el código |
|---|---|---|
| (a) Mocks fuera del bundle | ✅ | `noMocksInProduction.test.ts` (4 entradas, lista de excepciones vacía); `grep -rl "CLI-001\|María García López\|Transferencia Bancaria" .next/static` = 0 (medido en 13.2/13.3) |
| (b) Historial paginado en el servidor | ✅ | `invoiceHistoryRead.ts:131-134` (`ORDER BY … LIMIT/OFFSET`, lista blanca); `invoice-history/route.ts` (sin parámetros ⇒ primera página); `useInvoiceHistoryPage.ts`; vista DIAN acotada `invoiceHistoryRead.ts:78,232-238` |
| (c) PDF/XML de NC por su endpoint y con `fetchWithTimeout` | ✅ PDF · ⚪ XML | `siigoApi.ts:289-323` (`/v1/credit-notes/{id}/pdf`, 30 s que cubren el cuerpo); XML de NC ⇒ `credit_note_xml_unavailable` sin petición (`:294-298`; medido 400 en sandbox, 13.9) |
| (d) README contra el código | ✅ | `README.md` + `readmeEnv.test.ts` (13.20) |
| (e) Zod por fila del historial | ✅ | `invoiceHistoryRead.ts:139-151` (`validateHistoryRows`: fila inválida ⇒ `skipped`, no 503 de toda la lista) |
| (f) CSP en enforce | ✅ con excepción | `vercel.json:30` (`Content-Security-Policy`); **medida en el navegador de producción (13.18), no con el script local 13.17** |

**Defectos B1–B10 (§14.2):**

| # | Estado | Cerrado por / evidencia |
|---|---|---|
| B1 Fixtures en bundle y pantalla | ✅ | 13.1: `useConsultationQueue.ts` ya no importa mocks; error de red sin caché ⇒ `rows = []` (`consultationQueueCache.ts:86`) |
| B2 Drawer/payload buscan en mocks | ✅ | 13.2: `page.tsx:123` (`buildQuickEditDetailFromQueueRow`), `:312` (arreglos `[]`). Rama muerta residual ⇒ §H (13.2) |
| B3 NC descargada por endpoint de facturas | ✅ | 13.6/13.7: `siigoApi.ts:309` (`credit-notes` según el tipo); la ruta lee `document_kind` de la BD (`[format]/route.ts:57-72`); id ajeno ⇒ 404 sin llamar a Siigo |
| B4 Descarga sin presupuesto | ✅ | `fetchWithTimeout` 30 s con cuerpo (`siigoApi.ts:279,313`); `maxDuration = 60` y deadline de 55 s para token y descarga (`[format]/route.ts:13-15,78-85`). **Residual medido (13.9):** un PDF de factura tardó 19,4 s en una corrida ⇒ 30 s sobra poco |
| B5 Historial entero cada 20 s | ✅ en código · ⚠️ sin medir en producción | 13.10–13.15; el contador DIAN sale de `counts.rejected` (`useInvoiceHistoryPage.ts:58`). **13.16 (👤) sin hacer** ⇒ la respuesta < 50 kB no está medida |
| B6 Semilla de pagos con ids del fixture | ✅ | 13.3: `settings/mapping/page.tsx:14-15,40` (catálogo Zod; ausente ⇒ `[]`, tabla deshabilitada, `payments` guardados intactos). 13.4: los 4 medios existen por nombre y tipo (ids numéricos no cotejados) |
| B7 Salud inventada en sandbox | ✅ | 13.5: `mockHealthReport` borrado; `healthCheck.test.ts:145` fija que `SIIGO_SANDBOX_MODE=true` sigue llamando al servicio real. La variable ya no la lee la app (solo scripts `probar-*`; `readmeEnv.test.ts:23`) |
| B8 README desalineado | ✅ | 13.20 |
| B9 CSP Report-Only sin colector | ✅ con excepción | Sin colector (decisión 14.3-D). 13.18: 0 líneas «[Report Only] Refused to …» en producción; 13.19: enforce. **13.17 no se hizo:** el script local con Chromium no existe (`scripts/medir-csp.ts` ausente, `playwright-core` no está en `package.json`) ⇒ la política se activó con la medición de Jean en producción, que el diseño (14.3-D) pedía **además** de la local. Nadie re-midió el análisis de nonces de Next 14 contra 16.3.4; `'unsafe-inline'` se mantiene |
| B10 «Anular» en filas de NC | ✅ | 13.8: `InvoiceHistory.tsx:72,192,200`; `page.tsx:183` |

**T13 cerrada (actualizada el 2026-10-14). Lo que queda, sin trabajo de código:**
1. ~~👤 **13.16**~~ **Hecha por Jean (2026-10-14)**: historial paginado verificado en producción, «todo funciona». Falta solo la **cifra** del tamaño del sondeo (< 50 kB):
   sin ella B5 es «observado, sin medir». No bloquea.
2. **13.17 no se hará** (ver B9): la política ya está en enforce y Jean confirmó el uso normal tras el despliegue (13.19). Se reabre solo si aparece una violación.
3. **XML:** de NC no hay endpoint que responda (13.9) ⇒ botón deshabilitado, «Descárguelo desde Siigo Nube» (XML de NC **no medido en producción**).
   De **factura**: ~~falta medir una aceptada por la DIAN~~ **medido el 2026-10-14 en producción** (`FV-3-19627`, `FV-3-19625`, `FV-3-19626`): HTTP 200,
   `{id, base64}` → XML (40–49 kB), 0,3–0,6 s ⇒ **el botón XML se queda**, sin cambio de código (`EVIDENCIA`/§13.9, `scripts/medir-t13-factura-produccion.ts`).
4. **Tiempo de las descargas:** 30 s por petición con picos medidos de 19,4 s para un PDF de sandbox.
5. ~~👤 **Vercel:** borrar `SIIGO_SANDBOX_MODE`~~ **Hecho por Jean (2026-10-14)**, con redespliegue.
6. **Fuera de alcance, sin cambio:** guard de servidor para B9 de T5 (historial sin claim), Zod de los stores de claims, índice
   duplicado de `invoices.consultation_id`, T7 y la decisión de hosting (§14.7).
7. `/code-review` de 13.3 y 13.10 «recomendado»: 13.3 no se ejecutó; 13.10 se revisó en `f2be43f`.

---

## 16. Fase M — Varios PCs a la vez (desglose)

Planificación (2026-10-14, Opus, sesión de solo planificación, base `38fd41b`). Pedido de Jean: con 4–5 PCs abiertos
(jean, andrea, recepcion1/2/3), **ninguna factura ni nota crédito se emite dos veces**, y la UI explica qué pasa. Esta
sección audita T5/T6/T12/T4 contra escenarios multi-PC y planifica **solo lo que falta**. No se tocó código.

### 16.1 Qué se verificó y cómo

| Fuente | Resultado |
|---|---|
| Código (lectura) | `invoices/route.ts`, `credit-notes/route.ts`, `partial-credit-notes/route.ts`, `invoiceClaims.ts`, `creditNoteClaims.ts`, `claimReconciler.ts`, `claimReconciliationStore.ts`, `editLockStore.ts`, `queueStateStore.ts`, `consultations/route.ts`, hooks de cola y bloqueo, `page.tsx`, `QuickEditDrawer`, `CreditNoteModal`, `queueStateWire.ts` |
| Postgres de producción (MCP Supabase, **solo `SELECT`**) | PK en `invoice_claims(consultation_id)`, `credit_note_claims(provet_credit_note_id)`, `consultation_edit_locks(consultation_id)`; `CHECK` de estado solo en `invoice_claims` (`credit_note_claims.status` sin `CHECK`, ya documentado en C-19). Índice parcial `invoice_claims_reconcile_idx`. Índice duplicado en `invoices.consultation_id` (ya en §14.8-6). Filas: **4 claims `emitted`** (2026-09-01…09-05, sandbox ⇒ limpieza C-08c), 0 `credit_note_claims`, 0 bloqueos |
| **Prueba de concurrencia real** (desechable, no está en el repo) | Postgres 16 local + el SQL **copiado literal** de `invoiceClaims.ts`/`creditNoteClaims.ts` (`38fd41b`), `Promise.all` con pool de 30 conexiones. Script y salida en el scratchpad de la sesión; se reescribe como test en M.1 |

Resultado de la prueba:

| # | Escenario | Rondas | Resultado |
|---|---|---|---|
| S1 | 2 / 5 / 25 `acquireInvoiceClaim` simultáneos sobre la misma consulta | 40 c/u | **Siempre 1 ganador** ✅ |
| S1b | 5 re-claims simultáneos de una consulta `annulled` | 40 | **Siempre 1 ganador** ✅ |
| S5 | Anular (C-10) ∥ NC parcial (C-19) ∥ Anular, misma factura | 60 | 56 gana la anulación (parcial → `precondition:annulling`, 2.ª anulación → `not_allowed`); 4 gana la parcial (ambas anulaciones → `blocked_by_partial`). **Nunca las dos** ✅ |
| S6 | Dos NC parciales distintas (70 + 70 > 100) simultáneas | 60 | **Siempre `pending` + `exceeds`** ✅ (el tope acumulado aguanta) |
| S2 | Admin «Desbloquea» un claim `pending` **en vuelo**; PC B toma el claim; llega la respuesta de A | 1 | ❌ B emite **un segundo documento**; `markClaimEmitted` de A escribe `INV-A` sobre el claim de B y luego B lo pisa con `INV-B`: **2 documentos en Siigo, el claim solo registra uno** |
| S3 | Igual, pero A termina con un 4xx probado | 1 | ❌ `releaseInvoiceClaim` de A **borra el claim vivo de B**; un PC C puede tomarlo mientras B sigue en vuelo |
| S4 | B emitió OK; llega tarde el timeout de A | 1 | ❌ `markClaimUnknown` de A deja el claim de B en `unknown` (bloqueo falso, `invoice_id` de B conservado) |

**Conclusión:** el mutex (claim atómico + fila bloqueada compartida entre anulación y parcial) **es correcto bajo
concurrencia real**. El único camino a un duplicado encontrado es **el desbloqueo manual de admin sobre un intento
todavía en vuelo**, agravado porque las escrituras posteriores a Siigo **no están cercadas por intento** (S2–S4). El
reconciliador automático no puede provocarlo: solo toca claims con `attempt_started_at` ≥ 10 min (`MIN_AGE_FLOOR_MINUTES`,
por defecto 15) y la función muere a los 300 s (`maxDuration`).

### 16.2 Matriz de escenarios

Leyenda: **Dup** = ¿puede salir un segundo documento DIAN hoy? · **Prueba** = qué la cubre hoy.

| # | Escenario | Qué pasa hoy (evidencia) | Dup | Prueba | Hueco → microtarea |
|---|---|---|---|---|---|
| E1 | 2–5 PCs pulsan «Emitir Factura» sobre la misma consulta en el mismo segundo | Lecturas de Provet antes del claim; `acquireInvoiceClaim` (`invoices/route.ts:635`, `invoiceClaims.ts:151-173`, `INSERT … ON CONFLICT … WHERE status='annulled'`) ⇒ 1 ganador; el resto 409 `consultation_already_claimed` con texto por estado (`invoiceClaims.ts:90-120`), mostrado tal cual (`errorTranslator.ts:458-474`) | No | S1 (real, desechable); `invoices/route.test.ts` solo con mocks | Test real permanente → **M.1**; quién emite en el mensaje → **M.6** |
| E2 | Igual con 2–5 s de diferencia / B con el panel abierto 10 min | Igual que E1: B pasa todas las validaciones y pierde en el claim. **El panel abierto no se entera** de que A emitió: `QuickEditDrawer` no lee `queueState` (botón habilitado, `page.tsx:120-124`, `QuickEditDrawer.tsx:152`) | No | — | Panel sigue el estado de la fila → **M.5**; sondeo liviano → **M.6** |
| E3 | Mismo usuario, dos pestañas | `deviceId` en `localStorage` compartido (`deviceIdStorage.ts:4,21-32`) ⇒ ambas pestañas «tienen» el bloqueo, ninguna avisa; cerrar el panel en una hace `DELETE` del bloqueo que usa la otra (`editLockController.ts:116-125`). El claim sigue siendo único | No | — | Identidad de bloqueo por pestaña → **M.7** |
| E4 | Doble clic / Ctrl+Enter | Factura: `canSubmit` incluye `!isSubmitting` (`QuickEditDrawer.tsx:152,157`). **Anulación: Ctrl+Enter sin guarda** (`CreditNoteModal.tsx:35`) ⇒ 2.º POST con clave nueva → 409 `annulment_not_allowed` que pisa el mensaje del 1.º | No (claim) | — | Guarda + test → **M.9** |
| E5 | Pestaña dormida que despierta / botón atrás | No sondea oculta; revalida en `focus`/`visibilitychange` (`useConsultationQueue.ts:228-248`), pero el sello compartido `fact_vet.lastQueuePoll` puede hacerle saltar el fetch (`consultationQueueCache.ts:104-165`). Filas de `sessionStorage` = «Sin verificar» **y facturables** (`queueStateWire.ts:58-63`). El conjunto «facturada» de otra pestaña solo se aplica a filas SIN `queueState` (`queueStateWire.ts:57-69`) ⇒ una pestaña con PENDIENTE viejo la sigue ofreciendo | No (claim) | — | **M.8** |
| E6 | Dos instancias de Vercel con listas distintas | `queueReadCache` por instancia solo guarda Provet; el cruce con claims/bloqueos es por petición (`consultations/route.ts:106-108`) ⇒ el **estado** es fresco; la lista (filas nuevas) puede tener ≤ 30 s | No | `consultations/route.test.ts` (mocks) | Ninguno de seguridad; ver riesgo R-M2 (429) |
| E7 | A emite y su respuesta se pierde (red o 300 s); B ve la consulta | Servidor: claim `unknown` (`invoices/route.ts:759-770`) o `pending` si la plataforma mató la función ⇒ B recibe 409. Reconciliador por marca `fact-vet:<key>` (≥ 15 min, 2 ausencias ≥ 10 min antes de liberar). Cliente de A: sin timeout propio (`apiClient.ts:51-56`); un error de red o un 5xx no JSON muestra «No se pudo emitir la factura. Verifique los datos e intente nuevamente.» (`errorTranslator.ts:370-375`) y **no refresca la cola** (`page.tsx:354`) ⇒ invita a reintentar | No (claim) | `invoices/route.test.ts`, `claimReconciler.test.ts` (mocks) | Mensaje «resultado desconocido, no reintente» + refresco → **M.4** |
| E8 | **Admin desbloquea un claim en vuelo** (`pending`, o `annulling` sin motivo) | `releaseClaimAsAdmin` borra cualquier estado ≠ `emitted` sin mirar la edad (`invoiceClaims.ts:521-536`); igual `releaseCreditNoteClaimAsAdmin` con `pending` (`creditNoteClaims.ts:454-480`). Luego las escrituras del intento viejo no están cercadas: `markClaimEmitted`/`markClaimUnknown`/`releaseInvoiceClaim` filtran solo por `consultation_id` (`invoiceClaims.ts:344-374`); `releaseAnnulmentClaim`/`closeAnnulmentClaim` solo por `status='annulling'` (`:330-337`, `:384-464`); `markCreditNoteResolved/Unknown`, `releaseCreditNoteClaim` solo por `status='pending'` (`creditNoteClaims.ts:334-415`) | **SÍ** 🔴 | S2–S4 (real) | **M.2 + M.3** |
| E9 | Admin desbloquea un `unknown` (intento terminado) | Por diseño, con verificación humana en Siigo Nube; si Siigo creó el documento tarde y nadie lo vio ⇒ duplicado. El panel ya muestra la evidencia del reconciliador (`absentProven`, `invoice-claims/route.ts`) pero no la exige | Posible (error humano) | — | Pregunta **Q1** → **M.3** |
| E10 | A anula mientras B abre el panel / anulación ∥ NC parcial / dos NC de la misma factura | Fila de `invoice_claims` `FOR UPDATE` compartida (`invoiceClaims.ts:230-289`, `creditNoteClaims.ts:186-236`), tope acumulado, NC parcial con PK por id de Provet | No | S5, S6 (real); tests de ruta (mocks) | Test permanente → **M.1** |
| E11 | Dos PCs emiten la misma NC parcial | PK `provet_credit_note_id` + `FOR UPDATE` ⇒ 409 `credit_note_already_claimed`. La cola de NC **no se sondea** (`page.tsx:80-110`) ⇒ B la sigue viendo pendiente | No | mocks | Refresco de la cola NC → **M.9** |
| E12 | NC parcial con resultado incierto | `unknown`/`pending` sin reconciliación automática (`partial-credit-notes/route.ts:268-278`); bloquea también Anular (C-10) hasta que un admin la resuelva. Fail-closed | No | mocks | Pregunta **Q5** (fuera de M salvo que Jean lo pida) |
| E13 | Provet cambia entre abrir el panel y emitir (otra persona edita, deja de estar Finalizada, aparece NC) | El servidor relee en CADA POST: factura Finalizada (`:457`), total (`:540`), filas línea a línea (`:586`, 10.25), NC reales y reversión total (`:490-526`). Rechazo ANTES del claim ⇒ nada bloqueado | No | `invoices/route.test.ts` | El panel no avisa del cambio (valores del formulario solo se reinician si cambia `detail.id`, `QuickEditDrawer.tsx:97-102`) → **M.5** |
| E14 | Caída a mitad de emisión / expiración | Claim `pending` huérfano ⇒ reconciliador (cron + al cargar la cola, 1 claim, throttle 120 s). Bloqueo blando expira a 90 s, se poda a la hora | No | `claimReconciler*.test.ts` (mocks) | — |
| E15 | Relojes de PCs distintos | Toda expiración y edad usa `now()` de Postgres (claims, bloqueos, `server_now` de la cola). El cliente solo formatea «desde HH:MM» | No | `queueStateStore.test.ts` | — |
| E16 | Bloqueo blando ignorado («Continuar de todos modos») | Consultivo por diseño (`page.tsx:52`): el claim es el único candado real | No | `editing/route.test.ts` | Mostrar el nombre del titular (hoy solo el rol: `parseHolder` lo descarta, `editLockController.ts:45-52`) → **M.7** |
| E17 | Cupo Siigo 100/min compartido | La cola no llama a Siigo salvo el reconciliador (throttle 120 s, tope 12/pasada). Una emisión ≈ 1 POST (+ ≤ 2 lecturas si es ambigua). 5 PCs emitiendo a la vez ≈ 5–15 peticiones | No | — | Ninguno (cálculo, no medición) |
| E18 | Cupo Provet (100/min en `/invoicerow/`) con 5 PCs | Por instancia: 1 lectura de cola / 30 s compartida por todos los PCs de esa instancia + `invoiceRowCache`; cada emisión relee ~4 endpoints. **No medido**: `/api/credit-note-queue` en cada carga del Dashboard × 5 PCs, y N instancias calientes | No (fiscal); sí 429 | — | Riesgo **R-M2**, medición **M.11** |

### 16.3 Diseño de lo que falta

**A. Cercar cada escritura por intento (servidor, 🔴).** Toda escritura posterior a Siigo exige que el claim siga siendo
el del intento que la hace:
- Factura: `markClaimEmitted`, `markClaimUnknown`, `releaseInvoiceClaim` reciben `idempotencyKey` y añaden
  `AND status = 'pending' AND idempotency_key = $k`. `recordInvoiceEmission` ya devuelve si actualizó el claim: si 0 filas
  ⇒ el documento existe igual (200 al cliente con la factura), la fila del historial se escribe, y se registra
  `claim.fence_miss` en `audit_events` (incidente: hay que revisar un posible duplicado).
- Anulación: `acquireAnnulmentClaim` devuelve el `attempt_started_at` en µs (como la identidad del reconciliador,
  `claimReconciliationStore.ts:55`) y `releaseAnnulmentClaim`/`closeAnnulmentClaim` lo exigen en el `WHERE`.
- NC parcial: `markCreditNoteResolved/Unknown`, `closeCreditNoteClaim`, `releaseCreditNoteClaim` añaden
  `AND idempotency_key = $k` (la columna ya existe).

**B. El desbloqueo de admin no toca un intento que puede seguir vivo.** `releaseClaimAsAdmin` y
`releaseCreditNoteClaimAsAdmin` rechazan (409 `claim_may_be_in_flight`) `pending` y `annulling` sin motivo con
`attempt_started_at`/`claimed_at` > `now() - 6 min` (300 s de `maxDuration` + margen; reloj de la BD). Mensaje: «Esta
emisión puede seguir en curso (empezó hace N min). Espere a que pasen 6 minutos o a la revisión automática.»
Para `unknown`: según **Q1**.

**C. Estado de la fila en vivo y quién la tiene (UI + lectura liviana).**
- `GET /api/queue-state?ids=…` (sesión obligatoria, ≤ 200 ids, solo `readQueueState`, sin Provet ni Siigo, `no-store`).
  Sondeo cada **5 s** para la fila del panel abierto y cada **10 s** para la página visible; el sondeo pesado (Provet)
  sigue en 20 s. Coste: una consulta indexada por petición (≈ 1 req/s con 5 PCs).
- `QUEUE_STATE_SQL` añade `attempt_name` (`staff_users.display_name` de `c.attempt_by`) y el mapper lo expone.
- Textos para recepción (español, sin jerga):

| Situación | Fila | Panel abierto | «Emitir Factura» |
|---|---|---|---|
| Otro PC emitiendo (`pending`) | «Emitiendo · Andrea · desde 10:42» | Banner ámbar «Andrea está emitiendo esta factura en este momento. Espere; no la emita aquí.» | Deshabilitado |
| Facturada hace segundos | Desaparece (FACTURADO) | Banner verde «Esta consulta ya fue facturada (factura N) desde otro puesto.» + «Cerrar» | Deshabilitado |
| `unknown` (revisión automática en curso) | «Verificando con Siigo» | «No sabemos todavía si la factura se creó. La app lo está comprobando con Siigo; no la emita de nuevo. Si en 30 min sigue así, avise a administración.» | Deshabilitado |
| Mi propia respuesta se perdió (red, 5xx no JSON, 502 `emission_unverified`, 504) | Se refresca al instante | «No sabemos si la factura se creó. No la vuelva a emitir: la cola mostrará el resultado en unos segundos.» | Deshabilitado hasta un sondeo verificado posterior |
| Otro PC con el panel abierto (bloqueo blando) | «Abierta por Andrea desde 10:40» | «Andrea tiene abierta esta consulta desde 10:40. Si ambos la emiten, solo se acepta la primera.» | Habilitado (consultivo) |
| Bloqueo vencido/perdido | — | «Otro puesto tomó esta consulta. Revise antes de emitir.» | Habilitado |
| Provet cambió la consulta bajo el panel | — | «Provet cambió esta consulta mientras la tenía abierta (total o líneas). Revise los datos antes de emitir.» | Habilitado tras revisar |
| Fila «Sin verificar» (caché o fallo del cruce) | «Verificando estado…» | — | Deshabilitado (ver **Q2**) |

**D. Identidad por pestaña.** El bloqueo blando se pide con un `tabId` nuevo por carga de página (en memoria, 32 hex,
cumple `DEVICE_ID_PATTERN`), no con el `deviceId` de `localStorage`, que sigue solo para el sello de sondeo compartido.
Dos pestañas del mismo usuario se avisan entre sí y cerrar una no libera el bloqueo de la otra. Coste: recargar la
pestaña cuenta como otro puesto durante ≤ 90 s (el bloqueo viejo expira solo o lo libera el `sendBeacon` de `pagehide`).

**E. Pruebas de concurrencia permanentes.** Dos niveles, contra Postgres real (`TEST_PG_URL`, patrón de
`invoiceHistoryRead.pg.test.ts`; se saltan sin la variable):
1. Servicios: las funciones REALES de `invoiceClaims.ts`/`creditNoteClaims.ts` con `getPool` → pool de prueba (S1–S6).
2. Rutas: `Promise.all` de N `POST /api/invoices` (y `/credit-notes`, `/partial-credit-notes`) con Provet/Siigo falsos
   (`vi.mock`, latencia configurable) y la BD real ⇒ **exactamente 1 POST a Siigo**, N−1 respuestas 409 con su texto;
   más el caso «admin desbloquea en vuelo» ⇒ 409 `claim_may_be_in_flight`.

### 16.4 Microtareas

Orden: **M.1 → M.2a → M.2b → M.3** (seguridad, Opus) → M.4 … M.9 (UI, independientes entre sí salvo M.6b tras M.6a) →
M.10 → M.11. Merge a `main` solo con «mergea» de Jean; el bloque de seguridad (M.1–M.3) puede mergearse solo.

- [x] **M.1 — Suite de concurrencia real de claims (servicios)** — Modelo: **Opus**
  - Archivos: `src/services/claimsConcurrency.pg.test.ts` (nuevo).
  - Cambio: S1, S1b, S5, S6 de §16.1 con las funciones reales (no SQL copiado); S2–S4 como `it.fails` que documentan el
    hueco (los voltea M.2a/M.3). Esquema mínimo en un `schema` desechable, como 13.10.
  - Aceptación: con `TEST_PG_URL` (Postgres 16 local) verde; sin la variable, se salta; gates.
  - Commit: `test(claims): real-Postgres concurrency suite for invoice and credit-note claims (M.1)`.
  - **Hecho (2026-10-14, `49cb647`, sin mergear).** 12 tests en el esquema desechable `tm1_claims` (DDL de producción:
    `CHECK` de estado, `attempt_started_at NOT NULL`), pool de 30 conexiones precalentadas (`idleTimeoutMillis: 0`),
    60 s por test. Medido contra Postgres 16.14 local: S1 (2/5/25 × 40) siempre 1 ganador y el claim con su clave;
    S1b (5 × 40) 1 ganador; S5 (× 60) nunca los dos — reparto **58 anulación / 2 parcial** (otra corrida 57/3) — más
    un caso determinista «parcial primero» (× 20, ambas anulaciones `blocked_by_partial`) porque la carrera casi no
    cae en esa rama; S6 (× 60) siempre 1 `pending` + `exceeds` (7.000 + 7.000 > 10.000); **E11** (misma NC parcial
    desde 5 PCs × 40, añadido) 1 claim + 4 `CreditNoteClaimConflictError`. S2–S4 `it.fails`; pasados a `it` fallan por
    el hueco exacto (S2 `emitted`/`INV-A`, S3 fila borrada, S4 `unknown`). Como `it.fails` pasa con cualquier
    excepción, el arranque común tiene su propio `it` normal, y el intento A se atrasa 7 min para que M.3 no rompa el
    arranque. Sin `TEST_PG_URL`: 12 saltados. `/code-review high`: 7 hallazgos, 5 aplicados en el test; #2 y #3 → §H
    (M.1-1, M.1-2).
- [x] **M.2a — Escrituras de emisión cercadas por intento** — Modelo: **Opus** (+ `/code-review high`)
  - **Leer §H M.1-1 antes de implementar:** la cerca por `idempotency_key` no distingue el intento de su propio reintento.
  - Archivos: `src/services/invoiceClaims.ts`, `src/services/invoiceHistoryStore.ts`, `src/app/api/invoices/route.ts`.
  - Cambio: §16.3-A (factura). Fence miss ⇒ 200 con el documento + `claim.fence_miss` (outcome `uncertain`) y
    `history.persisted` según la fila.
  - Aceptación: S2–S4 de M.1 pasan a `it` normales y verdes; tests de ruta existentes verdes; test nuevo: fence miss
    no borra ni pisa el claim ajeno.
  - Commit: `fix(claims): fence post-Siigo writes on the emission attempt (M.2a)`.
  - **Hecho (2026-10-14, `45de106`, sin mergear).** Identidad del intento = clave **+**
    `attempt_started_at` en µs calculado por Postgres (la del reconciliador), no solo la clave (§H M.1-1):
    `acquireInvoiceClaim` devuelve `EmissionAttempt` (`RETURNING … AS attempt_us`); `markClaimEmitted`,
    `markClaimUnknown` y `releaseInvoiceClaim` reciben el intento y filtran `consultation_id + idempotency_key + µs` y
    `status = 'pending'`; `markClaimEmitted` acepta además `emitted` con **la misma** factura (idempotente para su
    propio intento: un COMMIT aplicado que devolvió error ya no produce un fence miss falso en el fallback). Las tres
    devuelven si tocaron la fila. `recordInvoiceEmission` toma `attempt` y devuelve `fenceMiss` (solo si la última
    escritura completada no casó; BD caída ⇒ `false`, no probado); la fila del historial se escribe igual (§6.2-D).
    Ruta: fence miss tras `emitted` ⇒ 200 con el documento, `history` sin cambios de forma, evento
    `claim.fence_miss` (`uncertain`, `code` `emitted`, `document_id`); tras `unknown` ⇒ mismo evento con `code`
    `unknown`; tras un 4xx probado (`released`) solo `console.error` (no se creó nada). Sin cambio de esquema ni de
    `auditEvent.ts` (`code` libre, sin `detail`). Postgres 16.14 local: suite M.1 **22 tests** (S2–S4 en `it`, cada uno
    con B = otro puesto **y** B = reintento con la misma clave; control sin desbloqueo; µs exacto; 1 µs de diferencia
    ⇒ miss; re-pin idempotente; re-claim tras anulación). Mutaciones: sin cerca ⇒ 30 fallos; solo clave sin µs ⇒ 13
    fallos (las variantes «misma clave»). `/code-review high`: 7 hallazgos, 2 aplicados (COMMIT ambiguo; `released`
    sin incidente); #1/#2 → §H M.2a-1, #5 → §H M.2a-2; #6/#7 descartados (misma regla de rol que `withAudit`; `claimed`
    existe por el narrowing de TS en closures). Gates: 154 archivos (152 + 2 `.pg` saltados) / **4.111 tests**
    (4.084 + 27 saltados sin `TEST_PG_URL`; con ella, los 27 en verde), `tsc` 0, build exit 0.
- [x] **M.2b — Anulación y NC parcial cercadas por intento** — Modelo: **Opus** (+ `/code-review high`)
  - Archivos: `src/services/invoiceClaims.ts` (anulación), `src/services/creditNoteClaims.ts`,
    `src/app/api/credit-notes/route.ts`, `src/app/api/partial-credit-notes/route.ts` (las rutas cuentan como el mismo
    cambio; si pasa de 3 archivos de código, partir en M.2b-1 anulación / M.2b-2 parcial).
  - Cambio: §16.3-A (anulación por `attempt_started_at` µs; parcial por `idempotency_key`).
  - Aceptación: casos S2–S4 equivalentes para anulación y parcial en M.1, verdes; gates.
  - **Hecho (2026-10-14, `e5f1904`, sin mergear).** 3 archivos de código + las 2 rutas (no se partió):
    `invoiceHistoryStore.ts` entra porque `recordAnnulment`/`recordPartialCreditNote` cierran el claim. **Parcial: clave
    + µs de `claimed_at`, no solo la clave** (§H M.1-1: el reintento reusa la clave; `credit_note_claims` no tiene
    `attempt_started_at` y `claimed_at` toma `now()` en cada adquisición, sin DDL). Anulación: solo µs de
    `attempt_started_at` (la anulación conserva el `idempotency_key` de la emisión). `acquireAnnulmentClaim` devuelve
    `AnnulmentAttempt`, `acquireCreditNoteClaim` devuelve `CreditNoteAttempt` (`RETURNING … µs`).
    `releaseAnnulmentClaim`, `closeCreditNoteClaim`/`markCreditNoteResolved`, `markCreditNoteUnknown` y
    `releaseCreditNoteClaim` exigen el intento y devuelven si tocaron la fila. `markClaimAnnulled`,
    `markAnnulmentUnconfirmed` y `closeAnnulmentClaim` aceptan `AnnulmentTarget = string | AnnulmentAttempt`: con
    intento, cercadas; con id suelto, sin cerca (pase DIAN `dianCreditNoteStore.ts` y reconciliador, que ya bloquean
    la fila y comprueban su propia identidad — no se tocaron). Idempotentes para su propio intento (COMMIT ambiguo →
    fallback): `annulled` con la misma NC; parcial en el mismo estado y documento. `recordAnnulment` y
    `recordPartialCreditNote` reciben el intento y devuelven `fenceMiss` (helper `fencedClose`, compartido con la
    emisión de M.2a). Ruta de anulación: miss tras NC devuelta ⇒ 200 + `claim.fence_miss` (`code` `annulment`); miss
    al liberar (4xx o reconciliación que prueba ausencia) ⇒ solo `console.error`. Ruta parcial: miss ⇒ 200 +
    `credit_note_claim.fence_miss` (`code` `closed`, `related_id` = id Provet = marca `NC Provet #id`); `unknown` ⇒
    mismo evento sin documento; liberación ⇒ solo log. Sin cambio de esquema ni de `auditEvent.ts`.
    Postgres 16.14 local: suite M.1 **43 tests** (+21: S2/S2b/S3 de anulación sobre re-facturación + nueva anulación;
    S2 ×3 estados DIAN, S3, S4, S4b de parcial con B = otro puesto **y** B = reintento con la misma clave; µs exacto,
    1 µs ⇒ miss, re-cierre idempotente; id suelto sigue cerrando). Mutaciones: sin cerca ⇒ 15 fallos; parcial solo
    clave ⇒ 6 fallos (las variantes «misma clave»); sin rama idempotente ⇒ 6 fallos. `/code-review high`: 6
    hallazgos, 1 aplicado (un miss probado dentro de la transacción ya no se pierde si el fallback falla: el µs no
    vuelve, el miss es permanente; afecta también a la emisión); #2/#3/#4 → §H M.2b-1/2/3; #5 descartado (el µs va
    al final a propósito para que la variante sin cerca conserve `$2`; documentado); #6 descartado (`related_id`
    localiza la NC en Siigo). §H M.2a-2 **sigue abierto**: unificar `ATTEMPT_US` tocaba `claimReconciliationStore.ts`
    (4.º archivo). Gates: 154 archivos (152 + 2 `.pg` saltados) / **4.164 tests** (4.116 + 48 saltados sin
    `TEST_PG_URL`; con ella, los 4.164 en verde), `tsc` 0, build exit 0.
- [x] **M.3 — Desbloqueo de admin no toca intentos vivos** — Modelo: **Opus** (+ `/code-review high`)
  - Archivos: `src/services/invoiceClaims.ts`, `src/services/creditNoteClaims.ts`, `src/app/api/invoice-claims/route.ts`,
    `src/app/api/credit-note-claims/route.ts` (+ texto en el panel si el código nuevo necesita su mensaje).
  - Cambio: §16.3-B; `unknown` según **Q1**.
  - Aceptación: test real: `pending` de 1 min ⇒ 409 `claim_may_be_in_flight`; de 7 min ⇒ liberado; `claim.admin_release`
    registra el rechazo; gates.
  - **Hecho (2026-10-19, `6e9e9c8` + arreglos de la revisión, sin mergear).** `releaseClaimAsAdmin`: el DELETE solo borra
    `annulled`, o `pending`/`unknown` con **ausencia probada** por el reconciliador (`ABSENT_PROVEN`) y más viejos que la
    ventana (`ADMIN_RELEASE_IN_FLIGHT_MINUTES` = 6, ≥ `maxDuration` 300 s + 60 s, fijado en `maxDuration.test.ts`), o un
    `unknown` **ambiguo** (las dos redacciones: «Siigo tiene N facturas con la marca…» y «…facturas con la misma
    marca…», `AMBIGUOUS_LAST_ERROR`). Una `annulling` sin motivo con ausencia probada **vuelve a `emitted`** (no se
    borra: su NC no existe y la factura sigue viva), igual que `releaseAnnulmentIfProven`. Todo dentro de la propia
    escritura (reloj de la BD). Rechazos: 409 `claim_may_be_in_flight` (con edad) y 409 `claim_not_proven_absent`;
    `claim.admin_release` los registra como `blocked`. **La revisión amplió Q1:** la edad no prueba nada — un `pending`
    huérfano es la misma incertidumbre que un `unknown` (el lambda pudo morir tras crear la factura), así que también
    exige la prueba. NC parcial: `pending` < 6 min ⇒ 409; más vieja o `unknown` sin documento ⇒ manual (Q5, el texto
    manda a comprobar en Siigo Nube). Predicados SQL a un módulo hoja (`claimPredicates.ts`: `CANDIDATE`,
    `RELIABLE_START`, `ABSENT_PROVEN`, `AMBIGUOUS_LAST_ERROR`) usado por reconciliador, panel y desbloqueo (sin ciclo
    de importación ni copia). Textos en `claimReleaseMessages.ts` (uno para las dos rutas). Panel: «Desbloquear» solo
    si el servidor lo aceptará (`claimReleaseAvailability`), con la razón si no; mensaje propio para la anulación
    restaurada. Postgres 16 local: suite **50 tests** (M.3: en vuelo, borde 5/6 min con prueba, sin prueba, veredicto
    viejo u otro veredicto más reciente, ambiguo ×2, anulación restaurada que no deja re-facturar, NC parcial).
    Mutaciones (sin cerca de edad ni prueba): 19 fallos. `/code-review high`: 10 hallazgos — #1, #2, #4, #5, #6, #7,
    #8, #9 y #10 aplicados; #3 → §H M.3-1. Gates: **4.180 tests** con `TEST_PG_URL` (4.125 + 55 saltados sin ella),
    `tsc` 0, build exit 0.
- [x] **M.4 — «Resultado desconocido» en la emisión** — Modelo: **Sonnet**
  - Archivos: `src/app/page.tsx`, `src/services/errorTranslator.ts` (+ test).
  - Cambio: error de red, 5xx no JSON, `emission_unverified`, `emission_time_budget_exhausted` y
    `consultation_already_claimed` ⇒ texto de §16.3-C, `handleRefresh()` inmediato y «Emitir Factura» deshabilitado para
    esa consulta hasta un sondeo verificado posterior. Igual para anulación y NC parcial («Failed to fetch» ya no se muestra crudo).
  - Aceptación: tests del traductor por código; Playwright con la API interceptada (red cortada ⇒ mensaje y botón
    deshabilitado); gates.
  - **Hecho (2026-10-19, `b729614`, sin mergear).** 3 archivos de código (`page.tsx`, `errorTranslator.ts` y
    `QuickEditDrawer.tsx`, este último solo para la prop `emissionBlocked` que entra en `canSubmit`, que cubre también
    Ctrl+Enter). Factura: un `fetch` rechazado (`sendOrLost`), un 5xx **sin JSON** (`failureError`: página 502/504 de la
    plataforma) y un 2xx ilegible (antes `ZodError` ⇒ «Verifique los datos e intente nuevamente», que invitaba a reintentar
    sobre una factura que sí pudo crearse) pasan a `emission_response_lost`; junto con `emission_unverified`,
    `emission_time_budget_exhausted` y `consultation_already_claimed` forman `holdsEmission`: texto de §16.3-C (los dos
    primeros reemplazan su mensaje de tabla; el del servidor queda en `detail` del banner y el panel muestra solo el
    texto fijo), `handleRefresh()` + recarga del historial al instante y «Emitir Factura» **deshabilitado para esa consulta**
    hasta que `advanceEmissionHolds` la suelte: **dos** sondeos con `queueState` verificado (`ok`) completados después del
    fallo — el que estaba en vuelo pudo empezar antes del claim, el segundo no (los sondeos no se solapan, `inFlight`). Un
    sondeo `unavailable` no cuenta. `consultation_already_claimed` conserva el texto del servidor por estado (quién/qué,
    `claimConflictMessage`), más preciso que el genérico del plan; solo gana la retención y el refresco. Reabrir el
    panel de una consulta retenida muestra el mensaje fijo. Anulación y NC parcial: mismo tratamiento de la respuesta
    perdida (`credit_note_response_lost`, texto propio que remite a Siigo Nube), recarga de historial, cola NC y cola;
    «Failed to fetch» ya no se muestra crudo en el drawer de NC parcial. **No** se retienen los botones de Anular/NC
    parcial (`CreditNoteModal`/`PartialCreditNoteDrawer` quedaban fuera del alcance; el claim `annulling`/`pending` ya
    rechaza el segundo intento con 409) → M.9. Tests: +9 en `errorTranslator.test.ts` (traductor por código, `sendOrLost`,
    `failureError`, `holdsEmission`, `advanceEmissionHolds`); uno existente cambia de texto a propósito. Playwright
    (`playwright-core` en el scratchpad, **no** se añade al repo; Chromium local, `next start` con APIs interceptadas y
    sesión firmada con un `JWT_SECRET` de prueba, sin Siigo ni Provet): red cortada, 504 HTML, 502 `emission_unverified`,
    200 con cuerpo ilegible y 409 `consultation_already_claimed` ⇒ 1 POST, texto correcto, 0 «Failed to fetch»,
    botón deshabilitado, +1 lectura de la cola al instante, y vuelve a habilitarse tras 2 sondeos verificados (3 lecturas
    en total). Gates: **4.189 tests** (4.134 + 55 saltados sin `TEST_PG_URL`; la suite `.pg` no cambia: no se tocaron
    servicios), `tsc` 0, build exit 0. Sin `/code-review` (modelo Sonnet).
- [x] **M.5 — El panel sigue el estado de su fila** — Modelo: **Sonnet**
  - Archivos: `src/components/QuickEditDrawer.tsx`, `src/app/page.tsx` (+ helper puro con test).
  - Cambio: el panel recibe `queueState` de la fila; banner y botón según §16.3-C; aviso «Provet cambió esta consulta…»
    al cambiar total o líneas respecto a la apertura.
  - Aceptación: test del helper (estado → banner/botón); Playwright con 2 contextos y cola interceptada: B ve el banner al
    pasar la fila a EN_PROCESO y luego a FACTURADO; gates.
  - **Hecho (a714b8f):** helper puro `src/mappers/drawerRowStatus.ts` (+ test, 11 casos): `drawerRowStatus(queueState, status)`
    → banner/tono/texto fijo o `null`; solo cuenta un estado verificado (`queueStateStatus === "ok"`, igual que
    `partitionQueueRows`), así que una fila de caché o un cruce caído nunca bloquea el botón (el claim sigue siendo el
    candado). EN_PROCESO (`emitting`/`annulling`) → ámbar; FACTURADO → verde con «factura N» y «Cerrar»; ERROR
    (`unknown`, `orphan_pending`, `orphan_annulling`, `dian_rejected`, `unknown_status`) → bloqueado con texto propio;
    PENDIENTE/rebill/EN_EDICION → nada (el bloqueo blando sigue siendo de `EditLockNotice`). `QuickEditDrawer` recibe
    `rowState` + `queueStateStatus` y los suma a `canSubmit` (también corta Ctrl+Enter). Aviso E13 «Provet cambió esta
    consulta…»: firma `total + líneas (código|cantidad|total)` tomada al abrir (efecto de `detail.id`); si un sondeo la
    cambia, el botón queda deshabilitado hasta «Revisé los datos» (que fija la firma nueva). `page.tsx` pasa
    `selectedRow.queueState`. Textos sin nombre: «Otro puesto está emitiendo…» (Q6: sin `attempt_name` hasta M.6a/M.6b, que
    pasarán a «Andrea está emitiendo…»); no se toca `parseHolder` (M.7). Gates: **4.200 tests** (4.145 + 55 saltados sin
    `TEST_PG_URL`; +11 sobre 4.189), `tsc` 0, build exit 0. Playwright (`playwright-core` del scratchpad, **no** se añade al
    repo; Chromium local, `next start` con APIs interceptadas, sesión firmada con `JWT_SECRET` de prueba, sin Siigo ni
    Provet): panel de B abierto con «Emitir Factura» habilitado → la cola pasa a EN_PROCESO ⇒ banner ámbar y botón
    deshabilitado → a FACTURADO ⇒ banner verde con «factura FV-1-77», botón deshabilitado, «Cerrar» cierra → total
    50.000→60.000 ⇒ aviso Provet y botón deshabilitado hasta «Revisé los datos». **Limitación:** un solo contexto de B contra
    una cola simulada cuyo estado cambié a mano (no dos navegadores emitiendo de verdad); se esperó el sondeo real de 20 s.
    Sin `/code-review` (modelo Sonnet). Sin pruebas de concurrencia en BD: la microtarea no toca servicios ni `invoice_claims`.
- [x] **M.6a — Lectura liviana del estado + quién emite** — Modelo: **Opus** (ruta nueva con autorización; lee claims)
  - Archivos: `src/app/api/queue-state/route.ts` (nuevo, + test), `src/services/queueStateStore.ts`, `src/mappers/queueState.ts`.
  - Cambio: §16.3-C (ruta y `attempt_name`). Sin Provet, sin Siigo, sin caché.
  - Aceptación: test de ruta (sin sesión 401, > 200 ids 400, sin llamadas a Provet); test del SQL con `TEST_PG_URL`; gates.
  - **Hecho (2026-10-19, `b87d7d3`, sin mergear).** 3 archivos de código. `GET /api/queue-state?ids=a,b,…`
    (`requireSession`, empleado o admin): un solo parámetro `ids`, separado por comas, cada id con `consultationIdSchema`
    (1–100), **≤ 200** (`MAX_QUEUE_STATE_IDS`; más ⇒ 400 `too_many_ids`; vacío, elemento vacío o el parámetro repetido ⇒
    400 `invalid_ids`, antes de tocar la BD), duplicados colapsados. `readQueueState` + `queueRowState`, nada más:
    sin Provet, sin Siigo, sin `queueReadCache`, sin disparar el reconciliador (test del grafo de importación).
    Misma forma que `GET /api/consultations` (`rows[].queueState`, `meta.queueState`, `meta.serverNow`) para que M.6b
    parsee las dos con `queueStateWire.ts`; filas en **arreglo**, nunca objeto con el id como clave (`__proto__`).
    Cruce caído ⇒ 200 `unavailable` con todo `queueState: null`. `Cache-Control: no-store`; `X-Device-Id` igual que la
    cola (solo `editing.mine`). Presupuesto 10 s (`QUEUE_STATE_ROUTE_BUDGET_MS`, el cruce sigue acotado a 5 s),
    `maxDuration = 15`, ambos fijados en `maxDuration.test.ts`. `QUEUE_STATE_SQL`: `LEFT JOIN staff_users a ON a.id =
    c.attempt_by` → `attempt_name` (join propio, distinto del `u` del bloqueo). Mapper: `attemptName` solo en las razones
    con un intento que puede seguir vivo (`emitting`, `orphan_pending`, `annulling`, `orphan_annulling`); normalizado como
    cualquier celda (`trimMessage`, ≤ 200); sin nombre (login compartido, sistema, previo a T8) ⇒ **ausente** y la UI dirá
    «otro puesto» (Q6). `QueueStateWire` lo hereda por tipo (sin cambio). Postgres 16.14 local
    (`queueStateStore.pg.test.ts`, esquema `tm6a_queue_state`, 7 tests): nombre del intento, `attempt_by` NULL ⇒ sin
    nombre; claim de Andrea + bloqueo de Jean en la misma fila ⇒ cada nombre en su sitio y EN_PROCESO gana; anulación
    con `acquireAnnulmentClaim` real ⇒ nombre de quien anula; **5 PCs corren `acquireInvoiceClaim` real mientras 12
    sondeos leen, × 30**: 1 ganador y cada sondeo ve PENDIENTE o EN_PROCESO **con el nombre del ganador** (19/30 rondas
    con los dos estados entrelazados, medido); `pending → emitted` bajo sondeo; 200 ids en una lectura; la ruta de punta
    a punta con sesión firmada. Mutaciones: nombre del bloqueo como `attempt_name` ⇒ 6 fallos; join que nunca casa ⇒ 6
    (+ ruta); `attemptName` en toda razón ⇒ 7. `/code-review high`: 7 hallazgos, ninguno de corrección; aplicados #2
    (la regla «en vuelo» sale de `reason`, no de una copia del `switch`), #5 (nombre normalizado y acotado) y #6
    (presupuestos fijados); #1 → §H M.6a-1, #3 → §H M.6a-2; #4 descartado (ids de Provet numéricos ≈ 8 caracteres ⇒
    200 ids ≈ 1,6 KB de URL; el 431/414 del servidor llega antes que cualquier tope de la ruta); #7 descartado (el
    historial, `GET /api/invoice-history`, ya muestra a cualquier sesión toda factura y quién la emitió; la ruta no
    añade otro dato que el nombre del intento en vuelo). Gates: 157 archivos (154 + 3 `.pg` saltados) / **4.245 tests**
    (4.183 + 62 saltados sin `TEST_PG_URL`; con ella, los 4.245 en verde), `tsc` 0, build exit 0.
- [x] **M.6b — Sondeo liviano en el cliente** — Modelo: **Sonnet**
  - Archivos: `src/hooks/useConsultationQueue.ts` (o hook nuevo `useQueueStatePoll.ts`), `src/app/page.tsx`.
  - Cambio: 5 s para la fila abierta, 10 s para la página visible; pausa con la pestaña oculta; fusiona estado sobre las
    filas Provet sin esperar al sondeo de 20 s; textos con nombre (§16.3-C).
  - Aceptación: Playwright 2 contextos: B ve «Emitiendo · <nombre>» ≤ 6 s después de que A pulse; gates.
  - **Hecho (2026-10-19, `504beae`, sin mergear).** Código: hook nuevo `useQueueStatePoll.ts`, módulo puro
    `queueStatePoll.ts` (URL, parseo estricto de la respuesta, `mergeQueueStates`, `keepNewerStates`),
    `useConsultationQueue.ts` y `page.tsx`; textos con nombre en `drawerRowStatus.ts` y `QueueStateBadge.tsx` (no
    cuentan como cambio de lógica). `GET /api/queue-state`: **5 s** para la fila del panel (más una lectura inmediata al
    abrirlo) y **10 s** para las filas listadas (solo con la pestaña «Cola» visible; máx. 200 ids, la abierta siempre
    primero); pausa con la pestaña oculta y lectura inmediata al volver; una petición a la vez por tipo. Solo se
    aplica un veredicto `ok`; error, `unavailable` o forma rara no cambian nada (el sondeo de Provet sigue dueño del
    banner de error y de «Sin verificar»). El estado se funde sobre las filas de Provet sin esperar a los 20 s y
    **devuelve el mismo arreglo si nada cambió** (sin render). **Las retenciones de M.4 ya no cuentan por cambio de
    `rows`** (el sondeo liviano las soltaría antes de tiempo): `verifiedPollSeq` sube solo con un sondeo de Provet
    verificado y es lo que mueve `advanceEmissionHolds`. Un sondeo de Provet que EMPEZÓ antes de una fusión liviana no
    vuelve a poner el estado viejo (`keepNewerStates`: una fila FACTURADO no reaparece como PENDIENTE con el botón
    habilitado hasta el siguiente sondeo). Textos (§16.3-C, Q6): panel «Andrea está emitiendo esta factura…» /
    «…anulando…», sin nombre «Otro puesto está…»; fila «Emitiendo · Andrea · desde 10:42» / «Anulando · Andrea», sin
    nombre el mensaje del servidor. **Limitaciones:** el sondeo liviano no sube `queueStateStatus` a `ok` (con filas de
    caché o un sondeo de Provet caído, sus estados se ignoran hasta el siguiente sondeo de Provet, M.8); la fusión no
    actualiza el conjunto «facturada» de 13.12. Tests: +13 (`queueStatePoll.test.ts` ×10, nombres en
    `drawerRowStatus.test.ts` y `t8StaffNamesUi.test.ts`). Playwright (`playwright-core` del scratchpad, **no** se añade
    al repo; Chromium local, `next start`, APIs interceptadas, sesión firmada con un `JWT_SECRET` desechable, sin Siigo ni
    Provet): 3 contextos; A pulsa «Emitir Factura» (el POST lo intercepta y cambia el estado compartido) ⇒ el panel
    abierto de B muestra el banner con el nombre a los **2,8 s** y el botón se deshabilita; la lista de C (panel cerrado)
    muestra «Emitiendo · Andrea · desde 08:11» a los **8,9 s**; B hizo 0 lecturas de Provet y 3 livianas en ese lapso.
    **Limitación:** el cambio de estado lo simula el interceptor, no un claim real (eso lo cubre la suite `.pg` de
    M.6a). Postgres 16 local: los 158 archivos (incl. los 3 `.pg`) en verde con `TEST_PG_URL`. Gates: **4.258 tests**
    (4.196 + 62 saltados sin `TEST_PG_URL`; +13 sobre 4.245), `tsc` 0, build exit 0. Sin `/code-review` (modelo Sonnet).
- [x] **M.7 — Bloqueo blando: nombre y pestañas** — Modelo: **Sonnet**
  - Archivos: `src/hooks/editLockController.ts`, `src/hooks/deviceIdStorage.ts`, `src/components/EditLockNotice.tsx` (+ tests).
  - Cambio: `parseHolder` conserva `name` («Andrea tiene abierta esta consulta…»); identidad de bloqueo por pestaña (§16.3-D).
  - Aceptación: tests del controlador (dos pestañas ⇒ la 2.ª ve aviso; cerrar una no libera la otra); gates.
  - **Hecho (2026-10-19, `024e4be`, sin mergear).** Los 3 archivos declarados + 3 cambios de una línea (`useEditLock`,
    `useConsultationQueue`, `useQueueStatePoll`: `getDeviceId` → `getTabId`). `getTabId()` (`deviceIdStorage.ts`): id nuevo
    por carga de página, solo en memoria (nunca `localStorage`), mismo formato `DEVICE_ID_PATTERN`. Lo usan el bloqueo
    **y** las lecturas de la cola/sondeo liviano como `X-Device-Id`, para que `editing.mine` signifique «esta pestaña»
    (si no, la propia pestaña vería su bloqueo como ajeno). `getDeviceId` (localStorage) queda sin llamadores en la
    app; se conserva por el diseño §16.3-D (sello compartido) y su test. `parseHolder` conserva `name` (recortado, ≤ 200;
    ausente ⇒ texto genérico «otro puesto», Q6). Textos: «Andrea tiene abierta esta consulta desde 10:40. Si ambos la
    emiten, solo se acepta la primera.» / «Andrea tomó esta consulta desde…»; sin nombre, los de antes. El servidor ya
    devolvía `holder.name` (T8): sin cambio de servidor. Tests: +5 (aviso con/sin nombre; dos pestañas con un servidor
    falso que aplica la regla real «DELETE solo libera lo propio» ⇒ la 2.ª ve aviso con el nombre y cerrar una no libera
    la otra; `getTabId` estable, sin `localStorage`, distinto del `deviceId` y de otra carga). **Limitación:** sin
    Playwright (no estaba en el aceptación); recargar una pestaña cuenta como otro puesto ≤ 90 s (§16.3-D). Gates:
    **4.263 tests** (4.201 + 62 saltados sin `TEST_PG_URL`; +5 sobre 4.258), `tsc` 0, build exit 0. Sin `/code-review`
    (modelo Sonnet); no se tocaron servicios ni `invoice_claims`.
- [x] **M.8 — Pestañas dormidas y filas sin verificar** — Modelo: **Sonnet**
  - Archivos: `src/mappers/queueStateWire.ts` (+ test), `src/components/ConsultationQueue.tsx`.
  - Cambio: el conjunto «facturada» compartido entre pestañas se aplica también sobre un `queueState` PENDIENTE más
    viejo; filas «Sin verificar» con «Facturar» deshabilitado («Verificando estado…») si **Q2** = sí.
  - Aceptación: tests de `partitionQueueRows`; gates.
  - **Hecho (2026-10-19, `3fa2c7f`, sin mergear).** 3 archivos de código (`queueStateWire.ts`, `ConsultationQueue.tsx` y
    `page.tsx`, este último solo para pasar `verifiedInvoicedIds`). `partitionQueueRows` recibe un 4.º argumento opcional,
    el conjunto «facturada» **verificado** (el compartido entre pestañas por `storage`, sin la página de historial: una
    factura anulada está en el historial y sigue facturable): con estado de confianza, un `PENDIENTE` **sin `reason`** que
    ese conjunto da por facturado se oculta y cuenta en `hiddenInvoiced`. `rebill`, `EN_PROCESO` y `EN_EDICION` no se
    tocan aunque estén en el conjunto. **Q2:** una fila sin `queueState` (caché al cargar, sondeo caído o fila que el
    servidor no clasificó) deja «Facturar» **deshabilitado** con el título «Verificando estado…»; la insignia sigue
    diciendo «Sin verificar». Un cruce caído de forma sostenida bloquea toda la cola (aceptado en Q2: sin BD tampoco
    se puede tomar el claim). **Limitaciones:** el conjunto solo cambia con un sondeo de Provet o un evento `storage`;
    sin Playwright (no estaba en el aceptación). No se tocaron servicios ni `invoice_claims`, así que no hay prueba
    contra Postgres: ninguna `TEST_PG_URL` conocida respondió en esta sesión (el Postgres local no aceptó las
    credenciales por defecto) y la microtarea no cambia SQL. Tests: +6 (`ConsultationQueue.test.ts`: fila sin verificar
    deshabilitada, caché ⇒ ninguna facturable, PENDIENTE obsoleto oculto, rebill/EN_PROCESO/EN_EDICION intactos, el
    historial solo no oculta, sin conjunto ⇒ igual); uno existente cambia a propósito. Gates: **4.268 tests** (4.206 +
    62 saltados sin `TEST_PG_URL`; +5 pasan sobre 4.201), `tsc` 0, build exit 0. Sin `/code-review` (modelo Sonnet).
- [x] **M.9 — Notas crédito con varios PCs** — Modelo: **Sonnet**
  - Archivos: `src/components/CreditNoteModal.tsx`, `src/app/page.tsx`, `src/components/CreditNoteQueuePanel.tsx`.
  - Cambio: guarda `isSubmitting` en Ctrl+Enter; tras un 409 de NC recargar la cola de NC; recarga cada 60 s **solo con la
    pestaña «Notas crédito» visible** y solo si M.11 muestra que `/api/credit-note-queue` cabe en el cupo de Provet
    (si no, solo el refresco tras 409).
  - Aceptación: test del atajo; gates.
  - **Hecho (2026-10-19, `f62d951`, sin mergear).** Código: `CreditNoteModal.tsx` (`shouldConfirmOnShortcut`: Ctrl/Cmd+Enter
    solo con fila y sin `isSubmitting`), `page.tsx` e `isClaimConflict` en `errorTranslator.ts` (409 de NC). Anulación: un
    409 (`annulment_not_allowed`, claim ajeno) recarga historial, cola NC y cola de consultas, igual que la respuesta
    perdida de M.4. NC parcial: ya recargaba la cola NC tras **cualquier** fallo; ahora un 409 recarga además el
    historial. **Sondeo de 60 s de la pestaña «Notas crédito»: NO implementado** — la microtarea lo condiciona a que M.11
    demuestre que `/api/credit-note-queue` cabe en el cupo de Provet y M.11 aún no existe; queda solo el refresco tras
    409 (la rama «si no» de la propia microtarea). `CreditNoteQueuePanel.tsx` no cambió (su «Actualizar» ya existía).
    Tests: +5 (`CreditNoteModal.test.ts`: atajo ×4, `isClaimConflict`). Gates: **4.273 tests** (4.211 + 62 saltados
    sin `TEST_PG_URL`; +5 sobre 4.268), `tsc` 0, build exit 0. No se tocaron servicios ni `invoice_claims`: sin prueba
    de concurrencia en BD. Sin Playwright (no estaba en el aceptación). Sin `/code-review` (modelo Sonnet).
- [x] **M.10 — Concurrencia de punta a punta en las rutas** — Modelo: **Opus**
  - Archivos: `src/app/api/invoices/route.concurrency.pg.test.ts`, `src/app/api/credit-notes/route.concurrency.pg.test.ts`
    (nuevos; parcial en el mismo archivo de NC).
  - Cambio: §16.3-E nivel 2, con N = 2, 5 y 10; latencias de Siigo 0–2 s; un caso con la respuesta de A perdida (timeout
    falso) y B reintentando ⇒ 409, 1 solo POST.
  - Aceptación: verde con `TEST_PG_URL`; se registra en §R el número de POST a Siigo por escenario.
  - **Hecho (2026-10-19, `4a10fed`, sin mergear).** Solo tests (sin cambio de producción): los 2 archivos declarados
    + `src/test/pgRouteHarness.ts` (helper sin `vitest`, como `sessionRequest.ts`: DDL de las 6 tablas de las rutas con
    los `CHECK` de producción —incl. `invoices.status`/`document_kind` de T11—, `warmPool`, `seededRandom`,
    `untilInFlight`, `waitForAuditRow`). Handlers, claims, historial y auditoría **reales** contra Postgres 16.14 local
    (esquemas desechables `tm10_invoices`, `tm10_credit_notes`; pool de 30 precalentado); sesiones firmadas reales
    (empleado y admin alternados = varios PCs). Falsos: solo Provet y Siigo — POST de factura / NC espejo / NC parcial
    (latencia configurable, registro de POST, almacén de documentos), lectura de la factura y las búsquedas de
    reconciliación (por token `FEV:` completo; > 1 coincidencia ⇒ `AmbiguousReconciliationError`, como la real).
    Escenarios, todos con **exactamente 1 POST a Siigo** (cifras en §R): emisión, anulación y NC parcial con
    N = 2/5/10 × latencia 0 ms / 2 s / aleatoria 0–2 s (sembrada) × 3 rondas ⇒ 1 × 200 + N−1 × 409 con su texto
    (`consultation_already_claimed` pendiente/emitida, `annulment_not_allowed`, `credit_note_already_claimed`), claim y
    una sola fila de historial; anulación ∥ parcial ∥ anulación × 10 rondas × 3 latencias (reparto medido 7–8 / 2–3) +
    los dos órdenes deterministas; respuesta perdida: factura (`emission_unverified` ⇒ `unknown`, 3 reintentos 409;
    búsqueda que la encuentra ⇒ 200 y reintento con la misma clave 409), anulación (`annulling`, 502) y parcial
    (`credit_note_unknown`); reintento con A todavía en Siigo ⇒ 409 y A termina 200; desbloqueo de admin en vuelo
    (factura y NC parcial) ⇒ 409 `claim_may_be_in_flight`, auditado `blocked`, sin `claim.fence_miss`. Mutaciones:
    claim de emisión que toma un `pending` ⇒ 11/13 fallan; anulación desde `annulling` ⇒ 12/12 de anulación; NC parcial
    sin chequeo de conflicto ⇒ 11. `TEST_PG_URL=postgres://postgres:postgres@127.0.0.1:5432/factvet_test` (contraseña
    local fijada con `ALTER ROLE` vía `su postgres`: lo que falló en M.8). `/code-review high`: 9 hallazgos, todos en los
    tests, **9 aplicados** (espera en vuelo que falla rápido; `release` en `finally`; búsqueda falsa por token y
    ambigua; `CHECK` de producción en el DDL; casos deterministas en vez de un contador siempre 10; DDL compartido;
    ausencia de `fence_miss` sin sondeo de 2 s; logs del handler impresos si el test falla; latencia aleatoria
    sembrada). Las suites `.pg` previas conservan su DDL → §H M.10-1. Gates: 161 archivos (156 + 5 `.pg` saltados) /
    **4.313 tests** (4.211 + 102 saltados sin `TEST_PG_URL`; con ella, los 4.313 en verde; +40 sobre 4.273), `tsc` 0,
    build exit 0.
- [x] **M.11 — Gates con Postgres y medición del cupo** — Modelo: **Sonnet**
  - Archivos: `.github/workflows/` (job con servicio `postgres:16` que exporta `TEST_PG_URL` y corre `*.pg.test.ts`) — según **Q4**;
    `scripts/medir-cupo-multipc.ts` (solo GET a Provet de producción, como `medir-t2.ts`): llamadas por `GET /api/consultations`
    en frío/caliente y por `GET /api/credit-note-queue`, proyectadas a 5 PCs y 1–3 instancias.
  - Aceptación: job verde en la rama; tabla de llamadas/min en §16.6.
  - **Hecho PARCIAL (2026-10-19, `7c53d7b`, sin mergear).** Entregado: job `concurrency-pg` en `.github/workflows/ci.yml`
    (servicio `postgres:16`, `TEST_PG_URL` exportada, `npx vitest run .pg.test.ts`; el filtro de vitest es subcadena, no
    regex) y `scripts/medir-cupo-multipc.ts` (solo GET; reutiliza las funciones reales de `provetApi.ts` bajo
    `withPollMetrics`; mide `consultations` en frío y caliente y `credit-note-queue` —cota superior, sin claims— y proyecta
    llamadas/min para 3–5 PCs × 1–3 instancias). **Pendiente, no verificable desde esta sesión:** (1) el job no se ha
    ejecutado en GitHub Actions (sin acceso a Actions; se verá en el primer push/PR a `main`, el trigger es el de `gates`);
    local, las 5 suites `.pg` pasan con Postgres 16.14: 102/102. (2) La medición **no se corrió**: no hay credenciales de
    Provet de producción en la sesión; Jean debe ejecutar `npx tsx --env-file=.env.local scripts/medir-cupo-multipc.ts` y pegar
    la tabla en §16.6. Hasta entonces R-M2 sigue **sin medir** y el sondeo de 60 s de M.9 sigue sin implementarse. Gates:
    **4.313 tests** (4.211 + 102 saltados sin `TEST_PG_URL`; sin cambio sobre M.10), `tsc` 0, build exit 0. Sin
    `/code-review` (modelo Sonnet).
  - **Medición corrida por Jean (2026-10-19 14:30 UTC, producción, ventana 5 d).** Llamadas HTTP por petición: `consultations`
    en frío **70** (48 de `/invoicerow/`, 9 de `/invoice/`), en caliente **22**, `credit-note-queue` **99** (91 de
    `/invoicerow/`, 8 de `/invoice/`), **0 × 429**; 13,5 s / 4,2 s / 21,3 s. Cola NC medida sin claims: 125 NC, 110
    consultas, 235 facturas. Límites por minuto medidos por endpoint: `/invoice/` **60**, `/consultation/` 100,
    `/invoicerow/` 100, `/client/` 125, `/patient/` 300, `/phonenumber/` 900. **Conclusión:** 12 de 12 escenarios con carga NC
    ≥ 0,2/PC/min superan el 50 % del límite (peor: `/invoicerow/` al 455 % con 5 PCs × 1 carga/min; con 0,2 cargas/min,
    5 PCs ⇒ 91 %; 3 instancias ⇒ `/invoice/` 98–103 %). **Decisión: el sondeo de 60 s de «Notas crédito» (M.9) NO se
    implementa**; queda solo el refresco tras 409 y el botón «Actualizar». La causa es que `credit-note-queue` **no tiene
    caché** y cada carga cuesta ~99 llamadas. Microtarea nueva **M.13 (Sonnet)**: caché de instancia de 30 s (con
    coalescencia de peticiones simultáneas) para `credit-note-queue`, reutilizando `invoiceRowCache`; sin ella, 3–5 PCs
    abriendo «Notas crédito» a la vez ya rozan el cupo. R-M2 pasa de «sin medir» a **medido, 🟠 abierto (M.13)**.
- [x] **M.13 — Caché de la cola de notas crédito** — Modelo: **Sonnet**
  - Archivos: `src/services/creditNoteQueueCache.ts` (nuevo), `src/app/api/credit-note-queue/route.ts`, tests.
  - Cambio: la lectura de Provet (NC sin ventana, facturas ordinarias de las consultas a analizar y filas por factura) se
    comparte 30 s por instancia con coalescencia (`ttlFlight`); las filas usan **su propia** instancia de
    `createInvoiceRowCache` (la de la cola de consultas se vaciaría mutuamente). **Los claims no se cachean**: se leen en
    cada petición y se cruzan, así que el claim de otro PC se ve al instante; solo el lado Provet puede tener ≤ 30 s
    (filas ≤ 10 min como en la cola de consultas). La clave de las ordinarias es el conjunto ordenado de consultas, y un
    fallo de Provet no se cachea. Las rutas de emisión no la alcanzan (`queueReadCache.test.ts` ampliado).
  - **Hecho (2026-10-19, sin mergear).** Tests: +4 (`route.test.ts`: 2.ª carga sin llamadas, 5 simultáneas = 1 lectura,
    claim nuevo visible al instante, fallo no cacheado) y 2 en el guardián de importaciones. Gates: **4.317 tests**
    (4.215 + 102 saltados sin `TEST_PG_URL`), `tsc` 0, build exit 0. Efecto esperado: de ~99 llamadas por carga a ~99
    por 30 s y por instancia; **no medido en producción** (verificar con `medir-cupo-multipc.ts` tras el despliegue). Con
    esto el sondeo de 60 s de M.9 sería viable, pero **no se activa** sin esa medición. Sin `/code-review` (Sonnet).
  - **Re-medición tras M.13 (2026-10-19 17:14 UTC, producción).** Cola NC en frío: 99 llamadas / 23,6 s; **con las filas en
    caché: 8 llamadas (solo `/invoice/`) / 5,0 s**; consultations 69 frío / 22 caliente; **0 × 429**. Confirma el diseño de
    M.13: la 2.ª lectura no repite `/invoicerow/`. El modelo del script (`8178e31`) contaba el frío como si fuera por minuto
    y exageraba; corregido (frío amortizado en 10 min por instancia, `INVOICE_ROW_CACHE_MAX_AGE_MS`). Proyección corregida
    con estos datos: **el límite que manda es `/invoice/` (60/min)** y lo consume sobre todo la propia cola de consultas
    (9 llamadas × 2 abanicos/min por instancia = 18/min/instancia). 1 instancia: 39–58 % (3–5 PCs); 2 instancias: 71–76 %
    con 0,2 cargas NC/PC/min y 103–116 % con 1; 3 instancias: 102–107 % solo con 0,2. `/invoicerow/` queda ≤ 27 % en
    régimen. **Decisión: el sondeo de 60 s de «Notas crédito» sigue NO activado** (1 instancia llegaría al 58 %; 2, a más
    del 100 %). Riesgo real restante: el **pico en frío** de una instancia que despierta (~140 llamadas a `/invoicerow/`
    en ~40 s contra 100/min) y cuántas instancias abre Vercel con 5 PCs (**no lo sé**; Fluid suele reutilizar una).
    Mitigación si aparecen 429: persistir filas en Postgres (ya listado como arreglo duradero) o subir el TTL de 30 s.
- [ ] **M.12 — Simulacro con PCs reales** — 👤 **Jean** (guía Opus)
  - El primer día de producción, con una consulta real lista para facturar: 2 PCs pulsan «Emitir Factura» a la vez; se
    comprueba 1 factura en Siigo, el texto en el otro PC y el claim. Sin emisiones de prueba en producción.

### 16.5 Riesgos abiertos

| # | Riesgo | Sev. | Estado |
|---|---|---|---|
| R-M1 | Duplicado por desbloqueo de admin en vuelo (E8) | 🔴 | Emisión (M.2a), anulación y NC parcial (M.2b) cercadas: el intento viejo ya no pisa, cierra, revierte ni borra el claim de otro; queda el caso «fila borrada y nadie la retoma» (§H M.2a-1). **M.3 lo cierra** (el desbloqueo exige ausencia probada y 6 min). Queda §H M.3-1 (ambiguo). En una **anulación** (`annulling` sin motivo) la edad que muestra el panel es la de la emisión, no la del intento (§H M.1-2): no desbloquearla sin preguntar a recepción cuándo pulsó «Anular» |
| R-M2 | 429 de Provet con 5 PCs y varias instancias (cola + cola NC en cada carga) | 🟠 | Medido (M.11): la cola NC costaba ~99 llamadas sin caché → M.13 (caché 30 s, sin medir en producción); ya visto en producción antes del arreglo de C |
| R-M3 | `unknown` liberado a mano tras verificación humana incompleta (E9) | 🟠 | **Q1** |
| R-M4 | 429 final de Siigo tratado como «no se creó nada» (libera el claim) | 🟡 | Supuesto de T10 (10.24), sin evidencia contraria; no se reabre en M |
| R-M5 | NC parcial `unknown` bloquea Anular hasta que admin actúe (E12) | 🟡 | Fail-closed; **Q5** |
| R-M6 | Claims de sandbox con ids que chocan con producción (4 `emitted` en la BD) | 🟠 | Limpieza C-08c del corte, antes de que recepción use la cola |

### 16.6 Preguntas para Jean

1. **Q1 — Desbloquear un `unknown`:** ¿exigir la prueba del reconciliador (`absentProven`: dos búsquedas completas sin el
   documento con ≥ 10 min de diferencia) o basta confirmación escrita del admin («Verifiqué en Siigo Nube que no existe»)?
   Recomendación: **exigir la prueba** salvo `ambiguous`, que siempre es manual.
2. **Q2 — Filas «Sin verificar»** (caché al cargar o fallo del cruce con la BD): ¿deshabilitar «Facturar» hasta verificar?
   Recomendación: **sí**; si la BD no responde tampoco se puede tomar el claim, así que no se pierde nada.
3. **Q3 — Bloqueo blando:** ¿sigue consultivo (recomendado: el claim ya impide el duplicado; un candado duro bloquearía
   recepción si un PC se queda con el panel abierto) o pasa a duro?
4. **Q4 — CI:** ¿se aprueba un job de GitHub Actions con Postgres para las pruebas de concurrencia (minutos de Actions)?
5. **Q5 — NC parcial incierta:** ¿reconciliación automática por la marca «NC Provet #id» (nueva microtarea Opus, fuera de M)
   o sigue manual?
6. **Q6 — Nombres:** el texto mostrará `display_name` de cada cuenta. ¿Son «Andrea», «Recepción 1»…, o hay que fijarlos con
   `scripts/usuarios.ts`?

**Respuestas de Jean (2026-10-14): «deja todo en lo recomendado».**

| # | Decisión |
|---|---|
| Q1 | **Exigir la prueba del reconciliador** (`absentProven`) para desbloquear un `unknown`; `ambiguous` siempre manual (admin) |
| Q2 | **Sí:** filas «Sin verificar» con «Facturar» deshabilitado («Verificando estado…») |
| Q3 | Bloqueo blando **consultivo** (el claim es el que impide el duplicado) |
| Q4 | **Aprobado** el job de GitHub Actions con Postgres para las pruebas de concurrencia |
| Q5 | NC parcial incierta: **sigue manual** en M (la reconciliación automática queda fuera, §16.7) |
| Q6 | Se muestra el `display_name` que ya tiene cada cuenta (columna `NOT NULL` desde T8); **no se renombra nada**. Si una fila no trae nombre (cuenta borrada o `attempt_by` nulo), texto genérico **«otro puesto»** |

### 16.7 Fuera de alcance

Rediseño visual (T14), notificación sonora (T7), reconciliación automática de NC parciales (Q5), cambio de hosting,
y cualquier escritura en Siigo (sandbox con autorización explícita de Jean; producción nunca).

---

## R. Registro de ejecución

| Microtarea | Commit | Tests | Fecha | Nota |
|---|---|---|---|---|
| plan | (este commit) | 1.139 | 2026-10-02 | Roadmap + desglose T1 |
| 1.1 | (este commit) | 1.145 | 2026-10-02 | `httpTimeout.ts`: `createDeadline`, `fetchWithTimeout`, `HttpTimeoutError` |
| 1.2 | (este commit) | 1.148 | 2026-10-02 | Timeouts 30 s (página) / 15 s (token); `Retry-After` > 10 s → `requests_limit` sin dormir |
| 1.3 | (este commit) | 1.155 | 2026-10-02 | 5 `fetch` → `fetchWithTimeout` (30 s c/u); timeout → `SiigoApiError("request_timeout")` sin `status`: rutas lo tratan como ambiguo (factura → `unknown`, NC → `annulling`), nunca libera |
| 1.4 | (este commit) | 1.158 | 2026-10-02 | `maxDuration = 300` en las 3 rutas de emisión; `REQUEST_BUDGET_MS = 280_000` en `httpTimeout.ts`; test `src/app/api/maxDuration.test.ts` |
| 1.5 | (este commit) | 1.167 | 2026-10-02 | `submitInvoice(…, timeoutMs)` vía `fetchWithTimeout` (por defecto 120 s; timeout al leer el body de un 2xx → `request_timeout` sin status). Ruta: deadline al entrar; POST #1 = min(120 s, restante − reserva de reconciliación 2 s + 60 s); si < 30 s → 503 `emission_not_started_time_budget` **sin claim**; POST #2 solo si restante ≥ 120 s + reserva, si no → `unknown` + 504 `emission_time_budget_exhausted`. Ambos códigos en `errorTranslator`. `/code-review high`: 7 hallazgos, 6 aplicados; #5 (liberar en vez de `unknown` cuando la reconciliación dio `null`) descartado por spec |
| 1.6 | (este commit) | 1.192 | 2026-10-02 | `submitCreditNote(…, timeoutMs)` (por defecto 120 s). `reconcileCreditNote`/`findCreditNoteByInvoice`/`fetchCreditNoteDetail` aceptan `deadline` opcional: cada GET = min(30 s, restante); sin tiempo o cortado por el deadline → `ReconciliationBudgetExhaustedError` (subclase de `request_timeout` sin status); `res.json()` con `TimeoutError` → `request_timeout` sin status. Anular: deadline al entrar; si min(120 s, restante − 62 s) < 30 s → 503 `credit_note_not_started_time_budget` **sin claim**; POST recalculado tras el claim (el lock no come la reserva); reconciliación sin tiempo → claim `annulling` + 504 `annulment_time_budget_exhausted`. Parcial: POST = min(120 s, restante) (sin reserva: no reconcilia), mismo rechazo previo al claim; POST cortado por el deadline → `unknown` + 504 `credit_note_time_budget_exhausted`. 4xx sigue liberando. 3 códigos en `errorTranslator`. Mensaje de timeout de `postToSiigo` neutro ("El documento…"). `/code-review high`: 10 hallazgos, 4 aplicados (#2–#4 recalcular tras claim + log del error original, #10 mensaje); #1 descartado por spec; #5–#9 → §H |
| 1.7 | (este commit) | 1.195 | 2026-10-02 | `attachDatabasePool(pool)` de `@vercel/functions@3.9.11` (firma `attachDatabasePool(dbPool): void`, *Experimental*; doc: github.com/vercel/vercel `packages/functions/docs/index/functions/attachDatabasePool.md`, vía Context7). `idleTimeoutMillis` 5 s (default pg-pool 10 s) y `connectionTimeoutMillis` 10 s (default pg-pool 0 = sin límite): valores elegidos por el proyecto, no recomendados por el vendor. `createPool` exportado + `db.test.ts` (3 tests). **Pendiente: medición de fugas de conexión en preview** (no medible aquí). Lock: `npm install` reescribía campos `libc` ajenos (deriva de versión de npm); se conservaron solo las 4 entradas nuevas de `@vercel/functions` |
| 1.8 | (este commit) | 1.195 | 2026-10-02 | `vercel.json` `regions`: `["iad1"]` → `["cle1"]` (Cleveland, mismo metro que AWS `us-east-2`; región Supabase confirmada por el usuario en el dashboard). Docs Vercel: vercel.com/docs/functions/configuring-functions/region. `vercelSecurityHeaders.test.ts` fijaba `iad1`: actualizado. **Latencia antes/después: pendiente de medir en preview** (no medible aquí; comparar `Server-Timing`/duración de una ruta con consulta a BD en `iad1` vs `cle1`). |
| 1.9 | (este commit) | 1.195 | 2026-10-02 | Solo docs. §3.1.1 recalculada contra el código (no contra el informe): **peor caso teórico ≈ 400 s, no ≤ 280 s** — `reconcileInvoice` sin deadline (§H, 1.5), fases previas sin deadline (§H, 1.9). Las 4 menciones vigentes de `iad1` actualizadas a `cle1`. T1 cerrada **con excepción**; nueva 1.10. `### Resolved` de P-3/N11 en `PROJECT_STATE.md`. P-3 sigue abierto en su mitad de producción: confirmar Fluid compute y medir latencia/fugas en preview |
| 1.10 | (este commit) | 1.214 | 2026-10-02 | `reconcileInvoice`/`findInvoiceByMarker`/`fetchInvoiceDetail` aceptan `deadline` opcional (patrón 1.6): cada GET = min(30 s, restante); sin tiempo o cortado por el deadline → `ReconciliationBudgetExhaustedError` (subclase de `request_timeout` sin status, `name` propio); `res.json()` con `TimeoutError` → `request_timeout` sin status (`readJson`). Ruta: deadline a las dos reconciliaciones; sin tiempo → claim `unknown` + 504 `emission_time_budget_exhausted`, sin POST extra; error original del POST en log y en `last_error`. `/code-review high`: 9 hallazgos, 4 aplicados (#1/#2 una coincidencia ya vista no se degrada a «no verificado»: si se agota el tiempo en una página posterior se devuelve el hit (razonamiento C-7), y si se agota en el detalle el error lleva `foundInvoice` → mensaje/`last_error` «la factura SÍ existe (id, número), NO la reemita»; #3 error del POST en `last_error`; #8 `name`); #7 descartado (con < 30 s restantes el corte sí es del deadline, misma semántica que 1.6); #4, #5, #6, #9 → §H. §3.1.1 recalculada: camino con claim ≤ 300 s, global no (tramo previo) |
| T2 plan | (este commit) | 1.214 | 2026-10-02 | Solo docs. Desglose de T2 en §4 (13 microtareas, 2.1–2.13). Medido en el código: 6 de 7 colecciones de la cola sin ventana ni ids; `/consultationitem/` se descarga y se descarta; el `invoice__in` de H-1 recibe los ids de **todas** las facturas → la cola falla con > 800 facturas históricas; `page_size=1000` = peso 20 por llamada → con 1 dispositivo `/invoice/` ya está al 100 % de 60/min (cálculo desde el peso documentado, sin 429 capturados); la emisión baja `/invoice/` entero (también `partial-credit-notes` y `credit-note-queue`). §H (1.9) → 2.3–2.5; `getSiigoAccessToken` entra en T2 (2.4): sin él, peor caso global 280 + 120 = 400 s. 2.8–2.12 bloqueadas por la medición de 2.1 (sin salida a Provet desde aquí: el proxy devuelve 403). Registro y hallazgos pasan de §4/§5 a §R/§H. Gates: 69 archivos / 1.214 tests, build exit 0 |
| 2.1 | (este commit) | 1.214 | 2026-10-02 | `scripts/medir-t2.ts` (solo lectura; sin `src/`). Mide los 4 puntos de §4.3: totales (`page_size=1`), filtros declarados en el OpenAPI, filtros que funcionan (filtrado vs total + toda fila cumple; incluye `consultation__is`, `credit_note__is`) y `page_size` por defecto + cabeceras antes/después de `page_size=1000` y `50` (sobre `/patient/`, no `/invoice/`). Presupuesto: ≤ 36 GET / peso 55, ≤ 20 % del límite por endpoint, limitador propio 50 %, 1 reintento por 429. Verificado solo contra un Provet simulado en local (veredictos FUNCIONA/NO FILTRA correctos); **ejecutado por Jean contra Provet el 2026-10-02** (35 GET, peso 54, 0 × 429): resultado en `medicion-t2.txt` y `EVIDENCIA_APIS.md` §2.14 (los filtros por `original_consultation` y `credit_note_original_invoice` no filtran → solo queda el candidato (c); 2.8–2.12 desbloqueadas). Gates: 69 archivos / 1.214 tests, build exit 0 |
| 2.3 | (este commit) | 1.225 | 2026-10-02 | `provetApi.ts`/`provetAuth.ts`: `deadline?: Deadline` opcional en `fetchProvetPage`, `firstPage`, todos los `fetch*` y `getProvetAccessToken`; timeout = `min(tope, restante)`; restante 0 → `request_budget_exhausted` sin `fetch`; `Retry-After`/backoff ≥ restante no se duerme; `res.json()` con `TimeoutError` → `request_timeout` (`isTimeoutError` en `httpTimeout.ts`). Ningún llamador pasa aún el deadline (2.5) |
| 2.4 | `862a4fb` | 1.229 | 2026-10-02 | `siigoAuth.ts`: `deadline?: Deadline` opcional; `AbortController` propio → `fetchWithTimeout`; timeout = `min(120 s, restante)`; restante 0 → `request_budget_exhausted` sin `fetch`; `TimeoutError` al leer cuerpo → `request_timeout`. Ningún llamador pasa aún el deadline (2.5). Test H-7 adaptado (`AbortSignal.timeout` usa timers nativos: deadline real de 30 ms) |
| 2.5 | (este commit) | 1.248 | 2026-10-02 | Las 3 rutas de emisión pasan el `deadline` a Provet (`getProvetAccessToken`, `fetchInvoicesForConsultation`, `fetchInvoices`, `fetchInvoiceRowsForInvoices`) y a `getSiigoAccessToken`; sin tiempo antes del claim → 503 de los códigos existentes, sin claim ni POST. `/code-review high`: 9 hallazgos, 4 aplicados (#1/#2 `request_timeout` con deadline vencido → 503, no 502; #8 el test realista devolvía éxito fuera del timeout recortado → transporte falso que respeta el timeout; #9 `PROVET_BASE_URL` restaurado); #3/#4/#5, #6, #7 → §H. §3.1.1: peor caso global ≤ 300 s (BD sana). §H (1.9) «Fases previas» CERRADO. Gates: 69 archivos / 1.248 tests, `tsc` 0, build exit 0 |
| 2.8 | (este commit) | 1.274 | 2026-10-03 | `fetchCreditNotesForConsultation` (`credit_note__is=true` sin ventana + `hasRealCreditNote` por fila); la emisión deja de llamar a `fetchInvoices` y une ordinarias + NC deduplicadas por id. Firma sin `ordinaryInvoiceIds` (ver la microtarea). Peso `/invoice/` por emisión: 20 + 20 · ceil(N_NC / 1000), independiente de N; igual que hoy con < 1000 facturas hasta 2.12. `/code-review high`: 8 hallazgos, 2 aplicados (#5, #8), #1 descartado por spec, #2 → 2.12, #3/#4/#6/#7 → §H. Gates: 70 archivos / 1.274 tests, `tsc` 0, build exit 0 |
| 2.9 | (este commit) | 1.291 | 2026-10-03 | `fetchCreditNotes` (NC sin ventana, filtro en cliente) y `fetchInvoicesForConsultations` (`consultation__in`, techo 800 fail-loud); `fetchInvoicesForConsultation` filtra en cliente (cierra §H 2.8). NC parcial: NC por la lista de NC + ordinaria por `consultation__is` (desvío: sin `GET /invoice/{id}/`, no observado). Cola de NC: NC sin ventana (§1B: la ventana escondía NC pendientes antiguas) + ordinarias por `consultation__in`. 0 `/invoice/` sin filtro; nº de llamadas independiente de N; peso 40 con < 1000 facturas hasta 2.12. `/code-review high`: 7 hallazgos, 1 aplicado (#6), #1/#2 → 2.12, #3/#4/#5/#7 → §H. Gates: 70 archivos / 1.291 tests, `tsc` 0, build exit 0 |
| 2.10 | (este commit) | 1.306 | 2026-10-03 | `fetchQueueInvoices`: ordinarias por `consultation__in` (ventana) ∥ NC sin ventana filtradas en cliente por `original_consultation` en la ventana (`hasRealCreditNote`); unión disjunta por construcción. La cola deja de llamar a `fetchInvoices`; `invoice__in` con los ids de esa unión → el techo de 800 cuenta la ventana, no la historia. Filas idénticas al join entero (test con fetchers y mapper reales); N = 50 frente a 5.000 → mismas llamadas. Peso `/invoice/` 40 por sondeo hasta 2.12. `/code-review high`: 9 hallazgos, 2 aplicados (#3, #6), #2 → 2.12, #1/#4/#5/#7 → §H, #8 → 2.11, #9 descartado. Gates: 71 archivos / 1.306 tests, `tsc` 0, build exit 0 |
| 2.11 | (este commit) | 1.321 | 2026-10-03 | `fetchByIds` común (dedupe + techo 800, reusado por filas y `consultation__in`); `fetchClientsByIds`/`fetchPatientsByIds` (`id__in`) y `fetchPhoneNumbersByClients` (`client__in`) por los ids de la ventana, sin `modified__gte`. `fetchClients`/`fetchPatients`/`fetchPhoneNumbers` sin llamadores de producción (§H → 2.13) |
| 2.12 | (este commit) | 1.323 | 2026-10-03 | `ENDPOINT_PAGE_SIZE` = 50 por endpoint (peso 1), techo `MAX_RECORDS` = 50.000 en registros (1.000 páginas); peso `/invoice/` con 3 dispositivos 18/60 = **30 % (> 25 %, no cumple)**; 4 fixtures de historia con menos NC |
| 2.13 | (este commit) | 1.318 | 2026-10-03 | Cierre de T2 **con excepción**: borradas `fetchClients/Patients/Invoices/PhoneNumbers` (sin llamadores); criterio de nº de llamadas cumplido (independiente del histórico, pero crece con la ventana); peor caso ≤ 300 s; **peso ≤ 25 % con 3 dispositivos NO cumplido** (`/invoice/` 30 %; 105 % con 300 consultas en ventana). H-1 cerrado; H-15 sigue abierto (sin cabeceras ni 429) |
| 2.16 | (este commit) | 1.365 | 2026-10-03 | Default de `PROVET_SYNC_WINDOW_DAYS` 30 → 5 (`DEFAULT_SYNC_WINDOW_DAYS`); `.env.example`, `README.md`; UI «últimos N días» desde `meta.syncWindowDays`. 4 archivos de código (`provetApi.ts` + hook + página + componente) por la cláusula de UI de la propia tarea. El detector de anulaciones pierde alcance (§H). Peso real: leer `provet_queue_poll` tras desplegar |
| 2.17 | (este commit) | 1.373 | 2026-10-03 | `fetchByIds`: > 200 ids únicos → lotes en serie de ≤ 200 con el mismo `deadline` (comprobado entre lotes → `request_budget_exhausted`), concatenados; techo 20 lotes (4.000 ids) fail-loud sin truncar; un lote que falla falla toda la lectura. Peso: llamadas por endpoint = lotes × páginas. Tests: 1.500 ids → 8 lotes en serie, 4.001 → error. |
| 2.18 | (este commit) | 1.404 | 2026-10-03 | `GET /api/stale-pending` (admin) + `stalePending.ts` + `stalePendingAdmin.ts` + `StalePendingPanel.tsx` (Ajustes, bajo demanda). Rango `[windowStart − 30 d, windowStart]`, solo `modified__gte`; facturas por `consultation__in`, NC, cruce con `invoice_claims` en servidor. Solo `emitted` oculta; `annulled`/sin claim → sin documento DIAN; resto → «sin confirmar». **Desvío:** una factura de Provet no oculta (no es documento DIAN). `/code-review high`: 10 hallazgos, 9 aplicados, #3 → §H. Gates: 78 archivos / 1.404 tests, `tsc` 0, build exit 0 |
| T2 cierre | (este commit) | 1.404 | 2026-10-03 | Solo docs (§4.5). T2 cerrada **con excepción**: criterios de llamadas, techo, single-flight, ≤ 300 s y fuera-de-ventana cumplidos; peso recalculado con caché de 30 s y ventana de 5 d: `/invoice/` 20 % ✅ y **`/invoicerow/` ≈ 44 % ❌ (no se había contado antes)**, todo × nº de instancias calientes, sin medir. H-15 abierto |
| T12 plan | (este commit) | 1.404 | 2026-10-03 | Solo docs (§5). Diagnóstico D1–D5 (claim no vinculado a `payload.invoice`, ítems armados en el navegador, `stamp.send` del cliente, anulación por cualquier sesión, estado `Accepted` fijo); 6 microtareas 12.1–12.6; 12.4 bloqueada por la medición 12.1 (lo ejecuta Jean) |
| 12.1 | (este commit) | 1.404 | 2026-10-03 | `scripts/medir-t12.ts` (solo lectura; sin `src/`): forma de `GET /v1/invoices/{id}` (≤ 5 peticiones) y cuadre Σ(ítems) = Σ(pagos) = `total`, en estructura sin datos. Probado contra un Siigo simulado en local; **no ejecutado contra Siigo** (lo corre Jean). 12.4 sigue bloqueada |
| T12 orden | (este commit) | 1.404 | 2026-10-03 | Solo docs. Decisión de Jean: 12.4 se hace con la forma documentada y fallando cerrado (condiciones en 12.4); la medición real de 12.1 pasa a ser requisito de producción. Orden: 12.2 → 12.3 (requiere que Jean confirme la premisa de dos credenciales compartidas) → 12.4 → 12.5 → 12.6, cada una en su sesión con el modelo que declara |
| 12.2 | (este commit) | 1.413 | 2026-10-03 | `acquireAnnulmentClaim(consultationId, siigoInvoiceId)`: `AND invoice_id = $2` en el `UPDATE` + chequeo tras el lock antes de las NC parciales → `AnnulmentInvoiceMismatchError` → 409 `annulment_invoice_mismatch`, 0 llamadas a Siigo, claim sigue `emitted`. Código en `errorTranslator`. `/code-review high`: 8 hallazgos, 4 aplicados, #2 → §H, #6/#7 descartados, #8 = 12.4. Gates: 78 archivos / 1.413 tests, `tsc` 0, build exit 0 |
| 12.3 | `5f3d3e5` | 1.420 | 2026-10-03 | Ejecutada (solo admin en proxy + ruta + UI) |
| 12.3 revert | (este commit) | 1.414 | 2026-10-03 | **Revertida por decisión de Jean:** la anulación es para todo el personal. D4 = riesgo aceptado. Test en `proxy.test.ts`: empleado → `POST /api/credit-notes` 200 en el proxy. Orden restante: 12.4 → 12.5 → 12.6 |
| 12.4 | (este commit) | 1.476 | 2026-10-03 | `POST /api/credit-notes` acepta solo `{ consultationId, invoiceId, reason }` (`.strict()`, `payload` → 400). La NC se arma en el servidor desde `GET /v1/invoices/{id}` (`fetchInvoiceSource` + `creditNoteFromSiigoInvoice`) con la forma **documentada** y fallando cerrado: esquema estricto, aritmética por línea y Σ al céntimo → 409 `credit_note_source_unverified`/`_mismatch` **antes del claim**; `stamp.send: true`, `reason: 2` y tipo de comprobante del servidor. `siigoMirroredCreditNoteSchema` + `submitMirroredCreditNote`. 5 códigos en `errorTranslator`. `/code-review high`: 9 hallazgos, 6 aplicados, #1 = 12.5, #6/#9 descartados. **No desplegar sin 12.5 ni a producción sin `medir-t12.ts`.** Gates: 79 archivos / 1.476 tests, `tsc` 0, build exit 0 |
| 12.5 | (este commit) | 1.480 | 2026-10-03 | `handleAnnulConfirm` envía `{ consultationId, invoiceId, reason }`; fuera `buildInvoicePayloadFromQuickEdit`/`toCreditNotePayload`/`formSnapshot` del camino de anulación. `buildAnnulmentHistory` (mapper puro, 4 tests): fila de la NC con `status`/`cufe` de la respuesta (`Draft` → `Draft`), original `Annulled` solo si la NC no es `Rejected`; toast según estado. `annulment_not_allowed`/`annulment_blocked_by_credit_note` pasan el mensaje del servidor (§H 12.2). `retryWithBackoff` solo reintenta `requests_limit`/`service_unavailable`, no un 4xx (§H 12.4 cerrado). **12.4 + 12.5 ya pueden desplegarse juntas.** Gates: 79 archivos / 1.480 tests, `tsc` 0, build exit 0 |
| 12.6 | (este commit) | 1.480 | 2026-10-03 | Solo docs (§5.4). D1–D5 comprobados contra el código: D1, D2, D3, D5 cerrados; D4 riesgo aceptado (12.3 revertida). T12 cerrada **con excepción**: forma de `GET /v1/invoices/{id}` sin medir (12.1 → 401) → `medir-t12.ts` es requisito de producción. §H actualizado. Gates: 79 archivos / 1.480 tests |
| T4 plan | (este commit) | 1.480 | 2026-10-03 | Solo docs (§6) + `docs/SQL_T4_verificacion.sql` (solo lectura; T4 no necesita DDL). T4 antes que T3 (nota de §2). Diagnóstico D1–D5: fila escrita por el navegador sin `await`; PUT de sesión reescribe `cufe`/`status`; **fallo de BD tras Siigo OK → `markClaimUnknown` + 500** (`invoices/route.ts`), claim liberable → riesgo de doble factura; una fila inválida tumba el GET entero. Corrección a la premisa: `credit-note-queue` no lee `invoices` (lo lee el cliente al armar la NC parcial: `paymentMethod` es dato fiscal). 9 microtareas 4.1–4.9 (Opus: 4.2, 4.3, 4.4, 4.6, 4.7; Sonnet: 4.1, 4.5, 4.8, 4.9). 3 preguntas a Jean (§6.5). Gates: 79 archivos / 1.480 tests, `tsc` 0, build exit 0 |
| T4 decisiones | (este commit) | 1.480 | 2026-10-03 | Solo docs. Respuestas de Jean a §6.5: sin `invoice_history_drafts`; 4.6 borra el `PUT` (Sonnet); nueva 4.9 (NC completa `Rejected` no anula el claim, Opus); nueva 4.10 (mismo defecto en la NC parcial, verificado en `partial-credit-notes/route.ts:180`, Opus); cierre → 4.11 |
| 4.2 | (este commit) | 1.513 | 2026-10-03 | `invoiceHistoryStore.ts`: claim + fila en una transacción con fallback de solo claim; nunca lanza tras Siigo OK. Sin llamadores (4.3/4.4). `/code-review high`: 9 hallazgos, 5 aplicados, 4 → §H. Verificación SQL de Jean pendiente de registrar (bloquea el despliegue de 4.3) |
| 4.3 | (este commit) | 1.530 | 2026-10-03 | `POST /api/invoices` escribe la fila con `recordInvoiceEmission` en los 3 caminos de éxito; fallo de BD tras Siigo OK → 200 + `persisted: false` (cierra D3 en la factura). `history?` en la petición; `paymentMethod` por `historyPaymentMethod` (nuevo, `catalogMapping.ts`). `/code-review high`: 9 hallazgos, 6 aplicados, 3 → §H. Verificación SQL de Jean aún pendiente (bloquea el despliegue) |
| 4.4 | (este commit) | 1.539 | 2026-10-04 | `credit-notes` (2 caminos de éxito) → `recordAnnulment`; `partial-credit-notes` → `recordPartialCreditNote`; respuestas + `history`. Fallo de BD tras Siigo OK → 200 + `persisted: false` (cierra D3 en las NC). `/code-review high`: 10 hallazgos, 2 aplicados, 2 descartados por spec, 6 → §H. Verificación SQL de Jean aún pendiente (bloquea el despliegue) |
| 4.5 | (este commit) | 1.545 | 2026-10-04 | El navegador deja de escribir el historial: envía `history` en la emisión, usa `history.entry`/`annulledOriginal` del servidor (fallback local si falta) y avisa de `persisted: false` con un banner persistente. Sin `PUT` en `page.tsx`. Sonnet, sin salvaguarda extra |
| 4.7 | (este commit) | 1.589 | 2026-10-04 | `GET`/`POST /api/invoice-history/repair` (admin): huérfanos 3a–3c y reparación idempotente con 1 lectura de Siigo, verificación de ids y transacción que re-bloquea el claim. `/code-review high`: 9 hallazgos, 4 aplicados, 1 descartado, 1 = 4.8, 3 → §H |
| 4.8 | (este commit) | 1.595 | 2026-10-04 | Panel admin «Reparar historial» en Ajustes: lista bajo demanda de huérfanos, botón y resultado por fila; error nunca se muestra como lista vacía. Mapper `historyRepairAdmin.ts` + 6 tests. Sonnet, sin salvaguarda extra |
| 4.9 | (este commit) | 1.622 | 2026-10-04 | NC completa: solo `Accepted` pasa el claim a `annulled`; `Rejected`/`Draft`/sin estado lo dejan `annulling` sobre la factura original con el motivo en `last_error` → re-emisión y 2.ª anulación dan 409 con ese motivo, visible en Emisiones Bloqueadas. `closeAnnulmentClaim` en `recordAnnulment` (transacción y *fallback*). §1B por escrito. `/code-review high`: 8 hallazgos, 2 aplicados, 1 descartado, 5 → §H |
| 4.10 | (este commit) | 1.654 | 2026-10-04 | NC parcial: solo `Accepted` → `resolved`; `Rejected` → estado nuevo `rejected` (fuera del tope, en la cola con el motivo, reintento → 409); `Draft`/sin estado → `unknown` con el id del documento (cuenta, bloquea, no liberable). `closeCreditNoteClaim` en `recordPartialCreditNote` (transacción y *fallback*). §1B por escrito. `/code-review high`: 10 hallazgos, 5 aplicados, 5 → §H |
| T4 cierre | (este commit) | 1.654 | 2026-10-04 | Solo docs (§6.3b). D1, D2, D3, D5 cerrados contra el código; D4 mitigado en escritura, **abierto en lectura** (`GET` todo-o-nada). T4 cerrada **con excepción**: verificación SQL previa de Jean sin registrar; tras desplegar, Jean re-corre 3a–3c (deben salir vacías). §H actualizado |
| T4 verificación | (este commit) | 1.654 | 2026-10-04 | Solo docs. Resultados de `SQL_T4_verificacion.sql` registrados: consultas 1 y 2 correctas, 3a/3b/3c vacías como línea base; `PROVET_SYNC_WINDOW_DAYS=5` en Vercel. Sin bloqueos de BD para mergear el PR #41 |
| T3 plan | (este commit) | 1.654 | 2026-10-04 | Solo docs (§7) + `docs/SQL_T3_auditoria.sql` y `docs/SQL_T3_rol_respaldo.sql` (idempotentes, los corre Jean). Diagnóstico D1–D10: solo `console.*` (~1 h); los 4xx de Siigo y la **liberación admin borran el claim sin rastro**; config y login sin historial; sin respaldo y con el DDL de 5/6 tablas fuera del repo. Medido en BD (solo conteos): 6 tablas, ~250 kB, BD 10,7 MiB, PG 17.6, RLS sin políticas. Verificado en doc vigente: directa solo IPv6 en Free, Actions solo IPv4 → pooler de sesión; `verify-full` con el CA de `db.ts`; regla de 60 días de GitHub solo para repos públicos; umbral de pausa no publicado → keep-alive. 16 microtareas (Opus 6, Sonnet 8, Haiku 2); 4 preguntas a Jean (§7.6) |
| 3.12 | (este commit) | 1.654 | 2026-10-04 | Solo docs. Pasos (2)–(5) hechos y confirmados por Jean (contraseña del rol, clave `age`, 2 secretos y 1 variable en GitHub, retención 400 d); lo comprobable desde aquí (V1–V4) ya estaba registrado. 3.13 desbloqueada |
| T3 cierre | (este commit) | 2.200 | 2026-10-04 | Solo docs (§7.4). T3 cerrada **con excepción**: D2–D8 ✅ contra el código; D1 parcial (`reconciled` nunca se escribe); **D10 y Pausa abiertos** (3.13 sin ejecución en verde, 3.14 sin ejecutar, 3.15 sin simulacro). Límites de §1.2 reconfirmados por búsqueda web: **duración máxima Hobby = 60 s según el extracto, no 300 s** (depende de Fluid, sin confirmar). `PROJECT_STATE.md`: T-4 mitigado. Gates: 90 archivos / 2.200 tests, `tsc` 0, build exit 0 |
| T6 plan | (este commit) | 2.200 | 2026-10-05 | Solo docs (§8). Diagnóstico medido en código y BD (MCP, solo metadatos): **el `CHECK` real de `invoice_claims.status` no admite `annulling`** → toda anulación completa falla en producción antes de Siigo; **un 4xx del GET de verificación libera el claim** de una factura ambigua (`invoices/route.ts:541`); la ventana de búsqueda es relativa a hoy (inútil para huérfanos > 1 día); `annulling` no registra cuándo empezó. Regla de «ausencia probada» P1–P6; DDL de 4 columnas + CHECK; 13 microtareas (Opus 9, Sonnet 3, Haiku 1); 8 preguntas a Jean con respuesta por defecto |
| T6 decisiones | (este commit) | 2.200 | 2026-10-05 | Solo docs. Jean acepta las 8 respuestas por defecto de §8.5: liberación automática apagada al inicio, N = 15 min + 2 ausencias ≥ 10 min, DDL completo aprobado (CHECK urgente), cron horario 24/7, dominio de producción público (a confirmar en 6.9), 6.12 confirmada, NC parciales fuera (T11), sandbox con tope 4 |
| 6.1 | (este commit) | 2.209 | 2026-10-05 | `docs/SQL_T6_reconciliacion.sql` (parte 1 = CHECK con 5 estados + V1, sola; parte 2 = 4 columnas, backfill solo `IS NULL`, aborto si hay `annulling` sin inicio, índice parcial; V2–V4) + `src/test/invoiceClaimsSchema.test.ts` (9 tests; `Record<InvoiceClaimStatus, true>` hace fallar tsc si el tipo cambia). Probado ×2 en Postgres 16 local. `/code-review high`: 7 hallazgos, 6 aplicados (aborto de `annulling`, encabezado, comentario del índice, test de tablas sin `public.`, `lock_timeout` dentro de la transacción, CRLF); #5 (estados no terminales derivados del tipo) descartado: no derivable del tipo. Regla de inicio no fiable → §H 6.1 y aceptación de 6.6. Gates: 91 archivos / 2.209 tests, `tsc` 0, build exit 0 |
| 6.3 | (este commit) | 2.234 | 2026-10-05 | Un fallo del GET de verificación tras un POST ambiguo → 502 `emission_unverified`, claim `unknown`, nunca `DELETE`; liberación decidida en el sitio (`postRefused`); marca encontrada + detalle fallido conserva el id (`InvoiceDetailUnreadableError`). `/code-review high`: 7 hallazgos, 5 aplicados (id perdido, decisión en el sitio, corte de 500, comentarios de `auditEvent.ts`, tests con el código real + caso de detalle), 2 → §H |
| 6.4 | (este commit) | 2.269 | 2026-10-05 | Ventana anclada al intento (`reconcileWindow`, `windowQuery` validada), `scanInvoiceMarkers` (una pasada, `incomplete` por pasada, `maxPages`) + `resolveMarker`; `findCreditNoteByInvoice` con `window`/`excludeIds`; llamadores actuales sin cambios. `/code-review high`: 7 hallazgos, 4 aplicados (#1 token completo en vez de subcadena, #6 mismo arreglo O(1) por factura, #5 fecha imposible, #3 contar `maxPages` si el escaneo lanza), #2 descartado por spec (regla 1.10 es criterio de aceptación) → §H, #4/#7 → §H. Gates: 91 archivos / 2.269 tests, `tsc` 0, build exit 0 |
| 6.5 | (este commit) | 2.340 | 2026-10-05 | `acquire*` fijan `attempt_started_at` y ponen `reconcile_*` a cero en la misma sentencia; `claimReconciliationStore.ts`: `leaseCandidates` (un `UPDATE` con `FOR UPDATE SKIP LOCKED`), identidad con `attempt_started_at` en µs y doble guarda (`FOR UPDATE` + `WHERE`), `recordCheck`/`recordAbsent`/`closeFoundInvoice`/`releaseIfProven`/`releaseAnnulmentIfProven`/`markAmbiguous`. Postgres 16 real: 38/38 (40 carreras de lease sin solapes). `/code-review high`: 10 hallazgos, 5 aplicados (#1 P6 entre ausencias → las liberaciones son el último escaneo, #3, #5, #8, #10), 1 descartado (#6, columnas ya en producción), 4 → §H. Gates: 92 archivos / 2.340 tests, `tsc` 0, build exit 0 |
| 6.7 | (este commit) | 2.437 | 2026-10-05 | `claimReconciler.ts`: una pasada acotada (lease → un listado por grupo de ventanas → detalle → `decideClaim` → almacén → auditoría); tope por pasada (12/4 por `credentials_config.mode`), corte en el primer fallo de Siigo, ≥ 70 s para empezar, 30 s reservados a escrituras; `claim.reconcile`/`ops.reconcile_run` con `code` de lista cerrada. `/code-review high`: 10 hallazgos, 9 aplicados (NC parcial sin fila tomada como anulación, cierre solo-claim si la fila es inválida, reserva de 30 s, ambiguos sin Siigo, marca inválida aislada, mapeo de pagos una vez por pasada y antes de contar, retorno sin uso, `MAX_PAGES` duplicado), 1 → §H. Gates: 94 archivos / 2.437 tests, `tsc` 0, build exit 0 |
| 6.8 | (este commit) | 2.472 | 2026-10-05 | `POST /api/claims/reconcile`: Bearer `CRON_SECRET` (SHA-256 + `timingSafeEqual`, 503 si falta o < 32, con la cabecera solo cuenta el secreto) o sesión admin; excepción exacta ruta + método + Bearer en `proxy.ts`; respuesta solo con conteos y códigos; *throttle* global de 2 min con slot de inicio `ops.reconcile_start` bajo `pg_advisory_xact_lock` (desvío del plan: el último `ops.reconcile_run` llega al terminar la pasada). `/code-review high`: 9 hallazgos, 4 aplicados (#1 un `failed` de otro disparo liberaba el slot, #5 `inTransaction` reutilizada, #6 fila vía `sanitizeAuditEvent`, #8 `trim` del secreto), 2 descartados (#2 ventana < presupuesto: el plan fija 2 min y el lease evita solapes de claims; #9 lectura del tope en paralelo: 1 consulta), 3 → §H (#3/#4/#7). SQL del slot probado en Postgres 16 local (6 escenarios + 20 concurrentes → 1). Gates: 97 archivos / 2.472 tests, `tsc` 0, build exit 0 |
| 6.10 | (este commit) | 2.492 | 2026-10-05 | `GET /api/consultations` programa tras su 200 (`after()`, fuera de la caché) una pasada `queue`: 1 claim, 40 s con fin absoluto ≤ `maxDuration` − 10 s, 20 s para empezar y 10 s de reserva (opción nueva `writeReserveMs`; cierra §H 6.7 «70 s > 40 s»), slot por instancia de 5 min tomado al programar y devuelto si no llega a correr. Servicio nuevo `queueReconcileTrigger.ts`. `/code-review high`: 9 hallazgos, 4 aplicados (#1 fin absoluto, #2 tope leído antes del deadline, #5 validar la reserva, #6 comentarios), 3 descartados (#3 cupo entre instancias: ≤ 6 GET por pasada; #8, #9), 2 → §H (latido filtrado por `cron` para 6.11; ruido de `ops.reconcile_run`). Gates: 98 archivos / 2.492 tests, `tsc` 0, build exit 0 |
| 6.12 | (este commit) | 2.529 | 2026-10-05 | La pasada cron/admin repara hasta 2 huérfanos 3a–3c (4.7) tras los claims, dentro del mismo tope de Siigo, sin tocar `stop`, con backoff de 24 h por documento fallido (vía `audit_events`) y auditoría con los códigos de la ruta admin; la cola no repara. `/code-review high`: 8 hallazgos, 6 aplicados, 2 → §H. Gates: 98 archivos / 2.529 tests, `tsc` 0, build exit 0 |
| 6.12 §H | (este commit) | 2.534 | 2026-10-05 | Cierra los 2 abiertos de 6.12: `listHistoryOrphans({ limit, excludeDocumentIds })` (exclusión del backoff antes del `LIMIT`; la pasada pide 2 filas) y el panel informa `historyRepairs` (fallo de reparación → aviso). SQL de listado y backoff probado en Postgres 16 local. Gates: 98 archivos / 2.534 tests, `tsc` 0, build exit 0 |
| 6.12 §H review | (este commit) | 2.538 | 2026-10-05 | `/code-review high` sobre el commit anterior: 8 hallazgos, 5 aplicados (validar `maxHistoryRepairs`; backoff fusionado en la consulta de huérfanos como `NOT EXISTS` = 1 viaje y sin array, comentario falso eliminado; `claim_changed` no es fallo en el panel; reset de `orphanParams` en tests), 1 descartado (#2 admin fuera del backoff: diseño), 2 → §H. SQL probado en Postgres 16 local. Gates: 98 archivos / 2.538 tests, `tsc` 0, build exit 0 |
| 6.12 §H #7 | (este commit) | 2.541 | 2026-10-05 | `mappers/historyRepairOutcome.ts`: una tabla por resultado de 4.7 (`audit`, `code`, `needsReview`) que usan el reconciliador (auditoría `history.repair`) y el panel («sin reparar»); sustituye `REPAIR_AUDIT` y `HISTORY_REPAIR_NO_ACTION`. Sin cambio de comportamiento. Gates: 99 archivos / 2.541 tests, `tsc` 0, build exit 0 |
| 6.12 §H #2 | (este commit) | 2.543 | 2026-10-05 | Las reparaciones de la pasada auditan `detail.trigger`; el backoff de 24 h cuenta cualquier pasada (cron o «Reconciliar ahora»), no solo `system`; la ruta manual de reparación sigue fuera. Opción renombrada a `skipPassFailuresWithinHours`. SQL probado en Postgres 16 local. Gates: 99 archivos / 2.543 tests, `tsc` 0, build exit 0 |
| 6.12 §H review 2 | (este commit) | 2.549 | 2026-10-05 | `/code-review high` sobre `dea2468..242d481`: 8 hallazgos, 8 aplicados. Backoff solo por fallos persistentes (`detail.persistent`, decidido por la pasada; transitorios y `claim_changed` se reintentan) en vez de por quién escribió la fila; sin la rama `actor_role = 'system'`; test que emula el predicado sobre los eventos escritos (segunda pasada salta / reintenta; mutaciones detectadas); contrato SQL fijado en el test; `hasOwnProperty.call` en vez de `Object.hasOwn` (bundle cliente); la ruta admin lee sus códigos de `HISTORY_REPAIR_OUTCOMES`; `audit` como subobjeto `{ outcome, code }`. SQL probado en Postgres 16 local (7 casos). Gates: 99 archivos / 2.549 tests, `tsc` 0, build exit 0 |
| 6.13 | (este commit) | 2.549 | 2026-10-05 | Solo docs (§8.6). T6 cerrada **con excepciones**: P1, P3, P5, P6 ✅ contra el código; **P4 sin evidencia y P2 sin medir**; cron `schedule` y correo de fallo sin verificar. **`RECONCILE_AUTO_RELEASE` NO activada** (decisión de Jean, ≥ 1 semana de `absent_proven` revisados a mano; hoy 0 candidatos) |
| T5 plan | (este commit) | 2.549 | 2026-10-05 | Solo docs (§9). Medido en el código: la cola se filtra en el navegador contra el historial entero (`page.tsx:233-240`), no contra el claim; la insignia es siempre «Borrador» (`provetToQueue.ts:230`); `pending`/`unknown`/`emitted` sin fila se ven pendientes (409 al emitir); **una consulta anulada (`annulled`, re-facturable) queda oculta para siempre**; filas de `invoices` sin claim solo las protege ese filtro; la sesión no distingue recepcionistas (id de puesto en el navegador). Diseño: tabla aparte `consultation_edit_locks` (no toca `invoice_claims`), cruce de 1 consulta tras `queueReadCache` y antes del disparo de 6.10, tabla de 14 casos → 5 estados, TTL 90 s / latido 30 s, nunca bloquea la emisión. 10 microtareas (Opus 5, Sonnet 4, Haiku 1); 5 preguntas a Jean con respuesta por defecto. Gates: 99 archivos / 2.549 tests (sin cambios de código) |
| 5.1 | (este commit) | 2.559 | 2026-10-05 | `docs/SQL_T5_cola.sql` (`consultation_edit_locks` con 3 `CHECK`, índice `invoices(consultation_id)`, RLS + `REVOKE` a `anon`/`authenticated`; V1–V4) + `src/mappers/deviceId.ts` (`DEVICE_ID_PATTERN`, `generateDeviceId`) + `src/test/editLocksSchema.test.ts` (10 tests). Probado ×2 en Postgres 16 local, incl. `lock_timeout` y `anon`. `/code-review high`: 7 hallazgos, 5 aplicados (#1 RLS/`REVOKE`, #2 el test ya no impedía añadirlos, #3 «correr fuera de horario», #4 el test exige `IF NOT EXISTS` en cada `CREATE`, #5 `generateDeviceId` — el diseño citaba `generateIdempotencyKey`, de 30 caracteres), #6 → §H, #7 (helper SQL compartido entre tests de forma) descartado: refactor de otro test, fuera de alcance. Gates: 100 archivos / 2.559 tests, `tsc` 0, build exit 0 |
| 5.3 | (este commit) | 2.598 | 2026-10-05 | `src/mappers/queueState.ts` (`queueRowState`, `QueueState`, `canBill`) + 39 tests; `attemptOlderThan` exportado de `claimReconciliation.ts` y usado por `decideClaim` y la cola (un solo criterio de «huérfano»). Fila 13 → `creditNoteId` (el claim `annulled` guarda la NC). `/code-review high`: 10 hallazgos, 7 aplicados (#1 `annulling` sin factura no promete revisión automática, #2 EN_EDICION siempre `editing_elsewhere`, #3 `creditNoteId`, #4 `last_error` en blanco → texto fijo, #5 fechas del bloqueo validadas, #8 `attemptOlderThan` compartido, #9 recorte por punto de código), #6 descartado por spec (respuesta 5 de Jean), #7 → §H, #10 descartado (`CHECK` de BD + tipo). Gates: 101 archivos / 2.598 tests, `tsc` 0, build exit 0 |
| 5.4 | (este commit) | 2.622 | 2026-10-05 | `src/services/queueStateStore.ts` (`readQueueState`, `QueueStateReadError`, `QUEUE_STATE_SQL`, `QUEUE_STATE_TIMEOUT_MS`) + 24 tests. 1 SELECT para N ids (`unnest($1::text[])`), `now()` de Postgres, en `BEGIN READ ONLY` con `statement_timeout` = restante de `min(5 s, deadline)`; la conexión que llega tras el tope se devuelve sin usar. Sin `stale`/`has_live` (los decide 5.3). Probado en Postgres 16 local (B3, B7, B9, bloqueo vencido/ajeno/propio, timeout con cancelación en servidor). `/code-review high`: 6 hallazgos, 2 aplicados (#1 tope en servidor, #2 espera de conexión), 4 → §H. Gates: 102 archivos / 2.622 tests, `tsc` 0, build exit 0 |
| 5.6 | (este commit) | 2.723 | 2026-10-06 | `src/services/editLockStore.ts` + `POST|DELETE /api/consultations/[id]/editing` (adquirir/renovar/takeover con `FOR UPDATE` + upsert, liberar solo el propio, `?release=1` para `sendBeacon`, TTL 90 s / latido 30 s, tope 5 s en ambos lados) + `describeEditTakeover` (`queue.edit_takeover`) + `src/test/importGraph.ts` (recorredor de 2.15 compartido). Grafo: solo la ruta de edición alcanza el store. Probado en Postgres 16 local, incl. estrés de la poda (sin `SKIP LOCKED` 239/240 fallan; con él 0). `/code-review high`: 7 hallazgos, 4 aplicados, 2 → §H. Gates: 104 archivos / 2.723 tests, `tsc` 0, build exit 0 |
| 5.7 | `98d6d02` | 2.735 | 2026-10-06 | `src/mappers/queueStateWire.ts` (tipos de cable sin tocar la capa de BD, `partitionQueueRows`, `canBillState`, `formatQueueTime`) + `QueueStateBadge.tsx` + cola y `page.tsx`: con `meta.queueState = "ok"` se oculta FACTURADO («N facturadas ocultas») y se muestra el resto con insignia y mensaje del servidor (HH:MM en Bogotá); «Facturar» deshabilitado en EN_PROCESO/ERROR/FACTURADO y habilitado con aviso en EN_EDICIÓN; la columna deja de usar `invoiceStatus`. Si el estado es `unavailable`, no hay fetch vivo, error de red o fila sin clasificar → filtro por historial, `queueState` descartado y aviso persistente «No se pudo verificar el estado de facturación» (caché/mock nunca se muestran como estado vigente). Test de componente con `renderToStaticMarkup` (12). Gates: 105 archivos / 2.735 tests, `tsc` 0, build exit 0 |
| 5.10 | (este commit) | 2.752 | 2026-10-06 | Solo docs (§9.6). T5 cerrada **con excepciones**: objetivo de §2 y B1–B10 ✅ contra el código (B9 solo en la cola, no en el servidor); **prueba manual con 2 navegadores pendiente de Jean**; índice duplicado y guard B9 siguen abiertos. Corrige «6 tablas» en `RESTAURACION_T3.md` |
| T11 plan | `c832977` | 2.752 | 2026-10-06 | Solo docs (§10). Medido: `invoices.status` se escribe una vez (INSERT `DO NOTHING`) y solo cambia a `Annulled`; «Draft» mezcla 4 casos (sandbox sin envío, `stamp` ausente, estado desconocido, Draft real); BD: 6 filas `Draft` sin CUFE en modo sandbox (4 con claim, 2 sin claim), 0 candidatas. `/stamp/errors` sin forma documentada. Regla: RECHAZADO_DIAN = fila `Rejected`, claim sigue `emitted`. Hallazgos: anulación sin guard de estado DIAN en servidor; mensaje de rechazo invita a reintentar. 14 microtareas, 9 preguntas |
| 11.1 | (este commit) | 2.763 | 2026-10-06 | `docs/SQL_T11_estado_dian.sql` (1 transacción, `lock_timeout` 5 s, 8 columnas, 4 `CHECK`, 4 backfills con guard `document_kind IS NULL`, índice parcial `invoices_dian_refresh_idx`, V1–V4) + `src/test/invoicesDianSchema.test.ts` (11 tests; prefijos derivados de `buildAnnulmentHistory`). **Postgres 16 local:** caso medido (6 filas, 4 con claim `emitted`) → 4 `invoice` / 2 NULL / 0 `stamp_requested`, idéntico en 2 ejecuciones; 19 filas sintéticas (NC total/parcial, `annulling`, `unknown`, original anulado con enlace doble y simple, prefijo con `_`, id vacío o con espacio, factura con texto de NC, fila ya escrita por la app) → todas según §10.2-A, idempotente; `CHECK` rechaza `document_kind` inválido y `dian_status_raw` de 51. **Mutaciones:** 8/8 rompen el test (incl. quitar un `document_kind` y quitar el guard `IS NULL`). `/code-review high`: 10 hallazgos, 5 aplicados (#1 `annulling`, #2 original anulado, #4 orden claims→texto, #6 test del `CHECK` del contador, #7 prefijo del mapper), 5 → §H/descartados (#3, #5, #8, #9, #10). Gates: 108 archivos / 2.763 tests, `tsc` 0, build exit 0 |
| 11.7 | (este commit) | 2.915 | 2026-10-06 | `src/services/dianStatusStore.ts` (150 líneas: lease con calendario ligado de 11.4 + `SKIP LOCKED`, transición guardada `status = $prev` solo para facturas, `dian_status_raw`/`dian_errors` acotados, `releaseDianLease` en µs) + test (30). Postgres 16 local: 6.000 filas contra `nextCheckAt` (370/370), 20×6 leases concurrentes sin repetidos, liberación µs-exacta, 7 mutaciones del SQL detectadas. `/code-review high`: 6 hallazgos, 3 aplicados (#1 `releaseDianLease`, #3 NUL en `dian_errors`, #5 un solo `UPDATE`), #2 descartado (nota para 11.12), #4/#6 → §H. Gates: 111 archivos / 2.915 tests, `tsc` 0, build exit 0 |
| 11.4 | (este commit) | 2.827 | 2026-10-06 | `src/mappers/dianStatus.ts` (150 líneas, sin E/S) + test (64 tests): tabla 10.1-C completa, calendario por tiempo (no por contador) con bordes 72 h / 30 d, `formatStampErrors` con sobre de error de Siigo y claves con forma de dato ocultas. `KNOWN_INVOICE_STATUSES` exportado de `invoiceHistory.ts`. §1B por escrito en la microtarea. `/code-review high`: 10 hallazgos, 9 aplicados (#1 sobre `{Errors}` PascalCase, #2 corte de 72 h por tiempo, #3 claves sin pares sustitutos partidos, #4 el botón manual mueve el calendario, #5 30 d desde el rechazo, #7 calendario exportado como datos para el lease, #8 lista de estados única, #9 tests `Rejected → Accepted` sin CUFE, #10 claves con datos), #6 → §H. Gates: 109 archivos / 2.827 tests, `tsc` 0, build exit 0 (1 de 3 corridas completas: fallo intermitente ajeno, ver §H) |
| 11.9 | (este commit) | 2.988 | 2026-10-06 | `src/services/dianCreditNoteStore.ts` (nuevo, 100 líneas) + test (27): NC aceptada tarde → claim `annulled`/`resolved` en una transacción con la fila; lease de 11.7 abierto a los 3 tipos; `writeStampRead` con `client`; `activeCreditCents`, `resolveLateAcceptedCreditNoteClaim`, `markLateRejectedCreditNoteClaim` en `creditNoteClaims.ts`; `markOriginalAnnulled` compartido. Postgres 16 local: escenarios + 2 carreras ×40 sin sobre-crédito ni deadlock. 14 mutaciones detectadas. `/code-review high`: 10 hallazgos, 4 aplicados (#1, #2, #6, #7), #3/#4/#5 → §H, #8/#9/#10 descartados. Gates: 113 archivos / 2.988 tests, `tsc` 0, build exit 0 |
| 11.9a/b plan | (este commit) | 2.988 | 2026-10-06 | Solo docs. Decisiones de Jean sobre los abiertos de 11.9: 11.9a (historial: solo NC `Accepted` anula el original; cierra §H 4.9 «Historial y claim discrepan») y 11.9b (claims con NC devuelta no aceptada no liberables; revierte 4.10 «`rejected` liberable»). Anomalías de NC → panel de 11.13 |
| 11.9a | (este commit) | 3.005 | 2026-10-06 | `buildAnnulmentHistory`: solo NC `Accepted` anula el original (4 llamadores heredan la regla); `annulmentToastMessage` + `applyAnnulmentToHistory` extraídos de `page.tsx` (toast «sigue vigente hasta que la DIAN acepte»; la respuesta del servidor sin `annulledOriginal` ya no cae al respaldo local). +17 tests; 2 mutaciones detectadas. `/code-review high`: 8 hallazgos, 4 aplicados (#4, #5, #6, #8), #1/#2/#3 → §H, #7 descartado. Gates: 113 archivos / 3.005 tests, `tsc` 0, build exit 0 |
| 11.9b | (este commit) | 3.013 | 2026-10-06 | Claims con NC devuelta y no aceptada dejan de ser liberables: `annulling` con `last_error` → 409 `claim_annulment_unconfirmed` / `refused_unconfirmed`; NC parcial `rejected` con documento → 409 `claim_resolved`; panel sin botón en ambos. `annulmentUnconfirmedMessage` ya no pide liberar. Postgres 16 local: predicados de ambos `DELETE`. +8 tests; 4 mutaciones detectadas. `/code-review high`: 8 hallazgos, 2 aplicados (#4, #6), #1/#2 → §H (consecuencia aceptada), #3/#5/#7/#8 descartados. Gates: 113 archivos / 3.013 tests, `tsc` 0, build exit 0 |
| 11.10 | (este commit) | 3.035 | 2026-10-06 | Guard de servidor: `POST /api/credit-notes` responde 409 `source_not_accepted` (sin claim ni POST) si el `stamp.status` crudo del original ≠ `Accepted`; consejo por estado (`Draft`/sin `stamp`, `Rejected`, ilegible). Respuesta 5 asumida por defecto. `auditEvent` → `blocked`. +11 tests; 2 mutaciones detectadas. `/code-review high`: 8 hallazgos, 4 aplicados (#1, #3, #5, #6), #4/#7/#8 descartados, #2 → §H. Gates: 113 archivos / 3.035 tests, `tsc` 0, build exit 0 (1 de 3 corridas: fallo intermitente ajeno de `queueStateStore`, ya en §H) |
| 11.13 | (este commit) | 3.067 | 2026-10-06 | `reason: "dian_pending"` (FACTURADO) para `emitted` con fila `Draft` y `stamp_requested`; fila 9 intacta. Panel admin «Estado DIAN» en Ajustes: rechazadas, `Draft` > 1 h, > 72 h, bloqueos por NC sin aceptar (fuera de lease = predicado de `DUE`), anomalías `dian.refresh` de 11.9 y latido; 0 Siigo. `dianStatusChangedAt` expuesto en el historial. +24 tests; 3 mutaciones detectadas. `/code-review high`: 10 hallazgos, 9 aplicados (#1 banner verde con fuentes ilegibles, #2 NC `Accepted` leída como «no encontrada», #3 NC parcial `unknown`, #4 `Rejected` > 30 d, #5 filas que el lease no toma, #6 filas legadas sin `document_kind`, #8 anomalías en 1 página, #9 cargas solapadas / `isLoading` colgado, #10 clases duplicadas), #7 → §H. Gates: 117 archivos / 3.067 tests, `tsc` 0, build exit 0 |
| 11.12 | (este commit) | 3.121 | 2026-10-06 | `POST /api/invoices/[id]/dian-status` (empleado y admin, 60 s por fila, `maxDuration` 60): lease de una fila (`dianManualCheck.ts`) + la pasada de 11.8 con lease inyectado (mismas escrituras, `/stamp/errors`, liberación, `dian.refresh` con trigger `manual` y el rol de la sesión). Admin fuerza filas sin `stamp_requested` (cierra §H «11.1, para 11.12»). Botón de 11.11 cableado en `page.tsx`. Postgres 16: matriz de puertas, 20×8 clics → 1 lease, clic vs pasada → 1 lector, extremo a extremo; 7 mutaciones detectadas. `/code-review high`: 9 hallazgos, 7 aplicados, #2/#9 → §H. Gates: 120 archivos / 3.121 tests, `tsc` 0, build exit 0 |
| 11.14 | (este commit) | 3.121 | 2026-10-06 | Solo docs. §10.6: cierre de T11 contra el código (objetivo de §2 + reglas 10.1-C/D). Abiertos: P-1 (`medir-t11.ts` sin ejecutar, `EVIDENCIA_APIS.md` sin tocar) y sin prueba contra Siigo real. Preguntas 7–8 de §10.5 respondidas. |
| T9 plan | (este commit) | 3.121 | 2026-10-06 | Solo docs (§11). Medido en el código (`37c8151`): la ruta Provet emite **toda empresa como `Person`** con la razón social partida (`client_type: "natural"` fijo, `consultationQueue.ts:432`); DV del NIT nunca calculado ni validado (`9001234561` sale como NIT de 10 dígitos); solo 4 tipos de documento; sin consumidor final; apellidos mal partidos; sin `address.city`/`fiscal_responsibilities`; `id_type` sin lista blanca en el servidor. Trampa: `formSnapshot` del historial reutiliza el esquema del formulario (endurecerlo rompería filas viejas → esquema estricto/tolerante). Comportamiento de Siigo con tercero inexistente **sin medir** → 9.1/9.2 primero; 9.9–9.10 condicionales. 12 microtareas (Opus 8, Sonnet 4), 8 preguntas a Jean. Gates: 120 archivos / 3.121 tests (sin cambios de código) |
| 9.2 | (este commit) | 3.129 | 2026-10-07 | Solo docs. **Rama X**: en sandbox, C (tercero existente, otro nombre/dirección/ciudad) → HTTP 201 y el tercero **no cambia**; A sin reportar. Los 3 catálogos de Siigo → 404 en producción ⇒ 9.9 con listas propias cerradas (Barranquilla DIVIPOLA `08/08001` verificada contra el DANE; aceptación por Siigo sin observar). 9.10 sin GET previo ni cambios en `invoices/route.ts`. Nuevo riesgo en §11.4: con rama X las correcciones del drawer no llegan a un tercero existente. `EVIDENCIA_APIS.md` §1.14 |
| 9.4 | (este commit) | 3.201 | 2026-10-07 | Catálogo único de 9 tipos (`identificationTypes.ts`); esquema **estricto** (formato por tipo + DV vía `parseNitInput`) para formulario, **tolerante** (tipo del catálogo + texto) para `formSnapshot` del historial y el campo `history` de la emisión. CC 3–13. Mock NIT corregido a `900123456-8`. Formas reales de las 6 filas **no medidas** (solo metadatos); test con todas las formas que el código anterior podía escribir. Gates: 124 archivos / 3.201 tests, `tsc` 0, build exit 0 |
| 9.6 | (este commit) | 3.255 | 2026-10-07 | Fila de cola con `customer` (nombre, apellidos, razón social, `customer_type`, calle, ciudad separados); `customer_type` 1–4 o razón social ⇒ `Company` con 1 elemento; persona ⇒ `[firstname, lastname]` de Provet sin `splitName` si el nombre no se editó; persona sin nombre o apellido ⇒ `IncompleteCustomerNameError` (no duplica). Filas en caché sin `customer` emiten como antes. 6 mutaciones rotas. `/code-review high`: 9 hallazgos, 3 aplicados, 5 → §H. Desvío: +`schemas/provet.ts` y `page.tsx` (5 archivos de código). Gates: 125 archivos / 3.255 tests, `tsc` 0, build exit 0 |
| 9.8 | (este commit) | 3.274 | 2026-10-07 | Solo docs. **Cerrada sin código**: respuesta 1 de §11.5 = no se factura a consumidor final. Medido: tras 9.4, `222222222222` pasa como CC (3–13 dígitos) con correo obligatorio; por la rama X saldría al tercero existente en Siigo. Abierto para 9.12. |
| 9.12 | (este commit) | 3.332 | 2026-10-07 | Solo docs. §11.6: cierre de T9 contra el código (objetivo de §2 + B1–B8 con línea). **Cerrada con excepciones.** Hallazgo: el código de 9.10 entró en `cd08596` con mensaje de otro commit, sin fila en §R ni `/code-review high`; aceptación verificada con tests, 9.10 queda sin marcar. Abiertos: `{Co, 08, 08001}` sin observar en Siigo, códigos de 9.11 sin emisor, teléfono obligatorio, hallazgo D. Gates: 128 archivos / 3.332 tests, `tsc` 0, build exit 0 |
| 9.10 review | (este commit) | 3.333 | 2026-10-07 | `/code-review high` del código de 9.10 (entró en `cd08596`). 10 hallazgos: 7 aplicados (#1 el drawer ya no reinicia el formulario al cargar los defaults, #2 `MissingCustomerAddressError` traducido, #5 fallback muerto, #6 `EVIDENCIA_APIS.md` duplicada/contradictoria, #7 calle `—` en el formulario, #8 R-99-PN duplicado en Ajustes, #9 `.max` redundante); #3/#4 por diseño (→ §H / precedente 9.5), #10 historia no se reescribe. 9.10 marcada. Gates: 128 archivos / 3.333 tests, `tsc` 0, build exit 0 |
| plan T10 | (este commit) | 3.335 | 2026-10-07 | Solo docs. §12: desglose de T10 (21 microtareas). Medido: `/auth` sin `Partner-Id`, URL base partida entre `SIIGO_API_BASE_URL`/`SIIGO_BASE_URL`, 429 solo reintentado por el navegador (5× misma clave), ítem sin mapear enviado con el código de Provet y sin `taxes`, `mail.send: true` fijo. Simulación: con la fórmula documentada, 15,9 % de precios enteros al 19 % descuadran 1 centavo (sin medir en Siigo) |
| 10.21 | (este commit) | 3.490 | 2026-10-12 | Solo docs. §12.6: cierre de T10 contra el código (objetivo de §2 + B1–B13 con línea). **Cerrada con excepciones** (ver §12.6). Decisiones: `already_exists` `[number]` −1 se deja; `siigoRounding.ts` se propone borrar. Gates: 133 archivos / 3.490 tests, `tsc` 0 |
| plan T8 | (este commit) | 3.572 | 2026-10-12 | Solo docs. §13: desglose de T8 (21 microtareas + 1 opcional). Medido: 2 credenciales de env compartidas, rate limit solo por email y no atómico (lectura→scrypt→escritura), `login_rate_limits` sin purga, ninguna tabla fiscal guarda la persona, scrypt 2^14/p=1 bajo la tabla OWASP. Diseño: `staff_users` + `verifySession()` con caché 60 s (proxy sin I/O), actor en BD, límite por email (5) e IP (30), migración en 5 fases con `LEGACY_SHARED_LOGIN` |
| 8.1 | (este commit) | 3.580 | 2026-10-12 | `docs/SQL_T8_identidad.sql`: `staff_users` (RLS sin políticas, REVOKE, `CHECK` de email/nombre/rol/hash/epoch, sin datos), 6 columnas de actor `uuid NULL` (FK NO ACTION en las 4 fiscales, `SET NULL` en el bloqueo, sin FK en `audit_events`), `login_rate_limits` + `kind`/`updated_at` (+ trigger) **sin cambiar la PK** (desvío, §13.2-A). Probado en Postgres 16 local con el esquema de producción reconstruido: 2 corridas, código actual 24/24, restore sin tablas sin RLS, reversión OK. `/code-review high`: 10 hallazgos, 8 aplicados. Gates: 135 archivos / 3.580 tests, `tsc` 0, build exit 0 |
| 8.1 fase 0 | (este commit) | 3.580 | 2026-10-12 | Solo docs. SQL aplicado en producción por Claude vía MCP con autorización de Jean, por pasos (el script entero agota los 60 s del MCP sin aplicar nada). V1–V7 consolidados: 10/10 = esperado. 8.3 desbloqueada |
| 8.3 | (este commit) | 3.641 | 2026-10-12 | `staffUserStore.ts` + `schemas/staffUser.ts`: lecturas por email/id (caché 60 s desde el inicio de la lectura, invalidable por id), `recordStaffLogin`, `updateStaffPasswordHash` (`rehash` condicionado / `change`), `bumpStaffSessionEpoch`; error de BD ⇒ `StaffUserStoreError`, fila corrupta ⇒ `null` + log sin datos personales. `ttlFlight.invalidate`/`singleFlight.forget` (aditivos). Postgres 16 local: 19/19. `/code-review high`: 10/10 aplicados (§13.3, 8.3) |
| 8.4 | (este commit) | 3.667 | 2026-10-12 | `scripts/usuarios.ts`: crear/resetear/desactivar/reactivar/cerrar-sesiones/listar; una transacción por cambio con su `staff.*` en `audit_events` (sin datos personales, vía `sanitizeAuditEvent`); temporal de 24 caracteres solo a TTY, solo el hash a la BD; no deja 0 admins activos; TLS verificado y URL sin `?host=`/`?ssl*=`. Postgres 16 local: todos los comandos + carrera de 2 `desactivar`. `/code-review high`: 10 hallazgos, 8 aplicados. Gates: 138 archivos / 3.667 tests, `tsc` 0, build exit 0 |
| 8.5 | (este commit) | 3.716 | 2026-10-13 | Rate limit atómico por email (5/15 min) **e** IP (30/15 min): reserva en una transacción con `FOR UPDATE` (IP→email) antes de scrypt, purga ≤ 100 filas > 1 h con `SKIP LOCKED`, claves HMAC, `clientIp.ts` (`x-real-ip`, IPv6 /64). Fail-open ante error inmediato, fail-closed ante timeout. Postgres 16 local: 10 concurrentes ⇒ 5 (5/5), IP ⇒ 30, purga, 0 interbloqueos en 200. `/code-review high`: 10 hallazgos, 6 aplicados. Gates: 140 archivos / 3.716 tests, `tsc` 0, build exit 0 |
| 8.6 | (este commit) | 3.782 | 2026-10-13 | Token v2 `{ sub, role, sv, mcp, email }` (v1 ⇒ relogin forzado). `sessionToken.ts` (sin I/O, lo usa el proxy): `sv` de persona = HMAC(id, hash, epoch), `legacy:*` con el `cv` de A-3 y `LEGACY_SHARED_LOGIN` (solo `off` apaga). `verifySession` (DAL, `auth.ts`): fila de `staff_users` (caché 60 s) ⇒ activo, rol, `sv`, `mcp`; BD caída ⇒ 503 `session_store_unavailable` en `routeGuard`, el proxy deja pasar. `/code-review high`: 9 hallazgos, 4 aplicados. Gates: 142 archivos / 3.782 tests, `tsc` 0, build exit 0 |
| 8.7 | (este commit) | 3.819 | 2026-10-13 | Login por persona: `staff_users` primero (activa ⇒ su hash; desactivada o fila inutilizable ⇒ señuelo, gana sobre el par de env), luego el par de env con `LEGACY_SHARED_LOGIN` encendido; 1 derivación por intento en todas las ramas, mismo mensaje. Señuelo `decoyPasswordHash()` a 2^17 sin derivar, memoizado. Tabla caída ⇒ `store_unavailable` sin derivar. Rehash tras éxito; `last_login_at` con `after()`; `auth.login` con `actor_user_id`. `/code-review high`: 8 hallazgos, 5 aplicados. 👤 regenerar los dos hashes de env a 2^17 antes de desplegar. Gates: 142 archivos / 3.819 tests, `tsc` 0, build exit 0 |
| 8.21 | (este commit) | 3.895 | 2026-10-13 | Solo docs. §13.6: cierre de T8 contra el código (objetivo, B1–B9, 5 fases, 7 abiertos). Falta el registro de 8.2 y 8.8–8.20 en esta tabla (detalle en §13.3) |
| plan T13 | (este commit) | 3.895 | 2026-10-13 | Solo docs. §14: desglose de T13 (21 microtareas, 6 👤). Medido en `1a68fa3`: fixtures de `src/mocks` en 2 chunks del navegador (`CLI-001`, «María García López», id de pago `10948`) importados por la cola, `page.tsx` (drawer y payload) y Ajustes → Mapeo; el servidor rechaza un id mock antes del claim. Historial: la UI ya pagina en el cliente; el servidor manda la tabla entera cada 20 s y valida el arreglo entero (D4); 5 consumidores dependen de la tabla completa (respaldo de la cola, NC parcial, contador DIAN, panel DIAN, búsqueda/orden). Producción (MCP, solo lectura): 6 filas, ~752 B/fila, sin índice en `created_at`, 0 NC; `catalog_mapping.payments` con 3 ids idénticos al fixture (sin verificar en Siigo). Descarga: NC por `/v1/invoices/` (`siigoApi.ts:286`), GET a 120 s con el cuerpo sin tope, token sin deadline, sin `maxDuration`; `siigoAuth` ya usa `fetchWithTimeout` (§H 1.9 desactualizado). SDK oficial: `/v1/credit-notes/{id}/pdf` sí, XML de NC no. README: 3 variables inexistentes, 8 sin documentar, TTL 24 h (real 8 h), `middleware.ts`. Diseño: offset + total con lista blanca de orden, validación por fila, sin índice nuevo; CSP por medición en vez de colector. `tsc` 0, vitest 3.895/144, `next build` exit 0 |
| plan T13 respuestas | (este commit) | 3.895 | 2026-10-13 | Solo docs. §14.6: Jean acepta los 7 valores por defecto |
| M.1 | `49cb647` | 4.072 (4.055 + 17 saltados sin `TEST_PG_URL`) | 2026-10-14 | `claimsConcurrency.pg.test.ts`: 9 verdes + 3 `it.fails` (S2–S4) contra Postgres 16 local; S5 58/2 anulación/parcial. 154 archivos (152 + 2 `.pg` saltados) |
| M.2a | `45de106` | 4.111 (4.084 + 27 saltados sin `TEST_PG_URL`) | 2026-10-14 | Cerca por intento (clave + µs de `attempt_started_at`) en `markClaimEmitted`/`markClaimUnknown`/`releaseInvoiceClaim`; `claim.fence_miss` tras `emitted`/`unknown`. Postgres 16 local: suite M.1 22/22 (S2–S4 en `it`, también con la misma clave). `/code-review high`: 7 hallazgos, 2 aplicados. `tsc` 0, build exit 0 |
| M.2b | `e5f1904` | 4.164 (4.116 + 48 saltados sin `TEST_PG_URL`) | 2026-10-14 | Anulación cercada por µs de `attempt_started_at`; NC parcial por clave + µs de `claimed_at`. `claim.fence_miss` (`annulment`) y `credit_note_claim.fence_miss`. Postgres 16 local: suite M.1 43/43. `/code-review high`: 6 hallazgos, 1 aplicado. `tsc` 0, build exit 0 |
| M.3 | `6e9e9c8` + arreglos | 4.180 (4.125 + 55 saltados sin `TEST_PG_URL`) | 2026-10-19 | Desbloqueo de admin exige ausencia probada (pending/unknown/annulling) y ventana de 6 min; ambiguo manual; anulación probada vuelve a `emitted`. Postgres 16 local: suite 50/50. `/code-review high`: 10 hallazgos, 9 aplicados. `tsc` 0, build exit 0 |
| M.6a | `b87d7d3` | 4.245 (4.183 + 62 saltados sin `TEST_PG_URL`) | 2026-10-19 | `GET /api/queue-state` (sesión, ≤ 200 ids, sin Provet/Siigo/caché, `no-store`) + `attempt_name` en el cruce. Postgres 16 local: `queueStateStore.pg.test.ts` 7/7 (5 PCs × 30 con sondeos: siempre el nombre del ganador). `/code-review high`: 7 hallazgos, 3 aplicados. `tsc` 0, build exit 0 |
| M.10 | `4a10fed` | 4.313 (4.211 + 102 saltados sin `TEST_PG_URL`) | 2026-10-19 | Rutas reales + Postgres 16 local, Provet/Siigo falsos. **POST a Siigo por escenario = 1 en todos**: emisión, anulación y NC parcial con N = 2/5/10 × latencia 0 / 2 s / 0–2 s × 3 rondas (27 rondas por tipo ⇒ 81 documentos para 459 peticiones); anulación ∥ parcial ∥ anulación 30 rondas (≈ 23 anulación / 7 parcial, nunca las dos); respuesta perdida (factura ×2, anulación, parcial) + reintentos ⇒ 1; reintento con A en vuelo ⇒ 1; desbloqueo admin en vuelo (factura, parcial) ⇒ 409 `claim_may_be_in_flight` y 1. `/code-review high`: 9 hallazgos (tests), 9 aplicados. `tsc` 0, build exit 0 |

## H. Hallazgos durante la ejecución

_(Fuera de alcance de la microtarea en curso. Se anotan aquí, no se arreglan.)_

**Estado tras T1 (revisado en 1.9 contra el código, 2026-10-02):**

| Hallazgo | Estado | Destino |
|---|---|---|
| (1.5) `reconcileInvoice` sin deadline | **CERRADO** en 1.10 (NC en 1.6) | — |
| (1.5) `res.json()` con `TimeoutError` crudo | **ABIERTO** en `provetApi.ts:149`, `provetAuth.ts:104,114`, `siigoCatalogs.ts:53`. Cerrado en `postToSiigo`, `creditNoteReconciliation.ts` e `invoiceReconciliation.ts` (1.10) | Provet → **2.3** (corrección medida en el desglose de T2: en `provetAuth.ts:104,114` el `res.json()` ya está en `try/catch`; no es crudo sino mal etiquetado como `auth_failed`); catálogos → T10 (**10.18**, §12) |
| (1.6) POST de NC recortado + reconciliación `null` libera el claim | **ABIERTO** (riesgo de NC duplicada) | T12 / C-19 |
| (1.6) Presupuesto calculado a mano en 3 rutas | **ABIERTO** (verificado: `invoices/route.ts:209-220` y `credit-notes/route.ts`) | refactor, tras 1.10 |
| (1.6) `readJson` duplicado | **ABIERTO**; 1.10 añade la 2.ª copia (ver abajo) | mismo refactor |
| (1.10, nuevo) `ReconciliationBudgetExhaustedError` + helpers duplicados en `invoiceReconciliation.ts` y `creditNoteReconciliation.ts` | **ABIERTO** | mismo refactor |
| (1.10, nuevo) Timeout del POST #1 calculado antes del claim | **ABIERTO** (ya listado en (1.6) «Presupuesto…»); con 1.10 una espera de claim > 60 s ya no rebasa el deadline en la reconciliación, pero sí adelanta el 504 | mismo refactor |
| (1.10, nuevo) Texto de `emission_time_budget_exhausted` en `errorTranslator` | **CERRADO** (10.19) | — |
| (1.10, nuevo) NC: hit visto + detalle sin tiempo → «no verificado» | **ABIERTO** | T12 / C-19 |
| (1.7) Medición de fugas de conexión en preview | **ABIERTO** (no medible fuera de preview) | validación en preview |
| (1.8) Latencia antes/después de `cle1` | **ABIERTO** (no medible aquí) | validación en preview |
| (1.9, nuevo) Fases previas sin deadline | **CERRADO** en 2.5 (servicios en 2.3/2.4) | — |
| (2.5, nuevo) Tramo previo con el deadline entero (280 s), no con el útil | **ABIERTO** | mismo refactor que (1.6) «Presupuesto…» |
| (2.5, nuevo) `fetchInvoicesForConsultation` redundante con `fetchInvoices` | **CERRADO**: la emisión dejó de llamar a `fetchInvoices` en 2.8; desde 2.9 ninguna ruta de NC lo llama | — |
| (2.5, nuevo) `request_budget_exhausted` como string en 3 clases | **ABIERTO** | mismo refactor que (1.6) |
| (2.16, nuevo) `/api/annulment-detector` usa `fetchCreditNotesInProvet` con `modified__gte` = ventana: con 5 d no ve una anulación hecha en Provet hace más de 5 días sin reconciliar (el detector existe justo para eso). Salida honesta: usar `fetchCreditNotes` (NC sin ventana, ya existe desde 2.9) en el detector, o una constante propia de 30 d | **ABIERTO** | decisión de Jean; microtarea propia (Opus: toca H-14) |
| (1.9, nuevo) Fluid compute sin confirmar | **ABIERTO** (mitad de producción de P-3) | acción de Jean en el dashboard |
| (2.8, nuevo) Las dos lecturas de Provet de la emisión (`consultation__is` y NC) van en serie: hasta 2 × 30 s del tramo previo | **ABIERTO** (`Promise.all` las solaparía; cambia el orden de errores y los tests de reloj) | mismo refactor que (1.6) «Presupuesto…» |
| (2.8, nuevo) `unionById` existe porque `fetchInvoicesForConsultation` devuelve la respuesta sin filtrar; cualquier otro llamador que una dos lecturas de `/invoice/` debe deduplicar | **CERRADO** en 2.9: `fetchInvoicesForConsultation` filtra en cliente por `consultation`; los conjuntos son disjuntos. `unionById` queda como defensa redundante (ver (2.9) abajo) | — |
| (2.8, nuevo) La clave de identidad de factura `extractId(url) ?? id` está en 3 sitios (`invoiceIdOf` privado en `partialCreditNote.ts`, `relatedIds` y `unionById` en `invoices/route.ts`) | **ABIERTO** | mismo refactor |
| (2.8, nuevo) `provetApi.ts` (servicio) importa un mapper (`hasRealCreditNote`); ya había precedente en otros servicios, sin ciclo hoy | **ABIERTO** (riesgo de ciclo si un mapper importa `provetApi`) | mismo refactor |
| (2.9, nuevo) Cola de NC: los lotes `consultation__in` e `invoice__in` crecen con **todas** las NC (resueltas, anuladas, historia previa a la app); el de filas ya lo hacía antes de 2.9. Con > ~400 consultas con NC → `invoice_batch_too_large` → 502 en cada GET | **ABIERTO**: 2.10 acotó solo la cola de consultas; `credit-note-queue` sigue igual (no se puede filtrar por NC antes del fetch: `findFullReversal` necesita todas las NC de una consulta; habría que filtrar por consulta) | fuera de 2.10; 2.13 no lo cierra: **sin tarea asignada**, decisión de Jean (filtrar por consulta, subir el techo con medición o acotar la ventana de NC) |
| (2.9, nuevo) `GET /api/credit-note-queue` sin deadline ni `maxDuration`; desde 2.9 hace 4 lecturas en serie (token, NC, ordinarias, filas) | **ABIERTO** | patrón de 2.7 |
| (2.9, nuevo) `unionById` y su comentario en `invoices/route.ts` (líneas ~341-347) son redundantes: los conjuntos ya son disjuntos | **ABIERTO** (fuera de los archivos de 2.9; inocuo) | mismo refactor que (1.6) |
| (2.9, nuevo) `fetchCreditNotes` ≈ `fetchCreditNotesInProvet` (solo cambian la ventana y el filtro en cliente, que el de H-14 no tiene); `fetchInvoicesForConsultations` copia dedupe + techo de `fetchInvoiceRowsForInvoices` | **ABIERTO** | **2.11** (helper `fetchByIds`) |
| (2.9, nuevo) NC parcial por `GET /invoice/{id}/` (1 llamada, 250/min) en vez de la lista de NC | **ABIERTO** (requiere medir el detalle y su 404 contra Provet) | medición de Jean |
| (2.10, nuevo) La lectura de NC de la cola (`credit_note__is`, sin ventana) va encadenada a `/consultation/` aunque no necesita sus ids: suma un salto si tarda más que la de `consultation__in` (ambas 1 página con < 1000 registros) | **ABIERTO** (lanzarla en paralelo obliga a pedirla también con ventana vacía) | mismo refactor que (1.6) «Presupuesto…» |
| (2.10, nuevo) Techo de 800 sobre las consultas **de la ventana**: ≈ 27 consultas/día con 30 d → `consultation_batch_too_large` en cada sondeo. Antes el techo caía con > 800 facturas en toda la historia | **ABIERTO** (el diseño pide lote único; `medir-h1.ts` midió 8000 ids sin error de servidor; opciones: lotes, subir el techo con medición o acortar la ventana) | decisión de Jean |
| (2.10, nuevo) Paginación con `ordering=-modified`: un registro editado durante la lectura puede salir en dos páginas (o faltar). Con NC parciales repetidas, `findFullReversal` las sumaría dos veces | **ABIERTO** (preexistente en todas las lecturas paginadas, también en el `fetchInvoices` anterior; imposible con 1 página) | mismo refactor que (2.8) «clave de identidad» |
| (2.10, nuevo) `fetchInvoices` (lee `/invoice/` entero) sin llamadores de producción; solo exportado y en tests | **CERRADO** en 2.13 (borrada) | — |
| (2.11, nuevo) `fetchClients`, `fetchPatients`, `fetchPhoneNumbers` (tablas enteras) sin llamadores de producción; solo exportados y en tests | **CERRADO** en 2.13 (borradas) | — |
| (2.13, nuevo) **Criterio de peso de T2 no cumplido**: `/invoice/` 30 % con 3 dispositivos aun con una sola página (2 llamadas por sondeo), y el nº de llamadas por colección crece con `ceil(N_ventana / 50)` (105 % en `/invoice/` con 300 consultas en ventana) | **ABIERTO** | decisión de Jean: single-flight por clave de ventana **con TTL** entre dispositivos (T2 lo excluyó, §4.2), espaciar el sondeo (`NEXT_PUBLIC_QUEUE_POLL_MS`), o aceptar 1–2 dispositivos; medir N_ventana real y capturar un 429 |
| (2.13, nuevo) H-15: sin cabeceras de rate limit ni 429 capturados; el peso sigue siendo documentado | **ABIERTO** | medición de Jean en producción/preview |

- **(1.9) Las fases previas a la emisión no consumen el deadline.** Provet
  (`firstPage`: 30 s/página, ≤ 50 páginas, ≤ 4 esperas de 10 s por página) y
  `getSiigoAccessToken` (120 s, `AbortController` propio en `siigoAuth.ts:117`,
  no `fetchWithTimeout`) usan topes fijos. La compuerta de 1.5 rechaza sin claim
  si el restante no alcanza, pero solo si la función sigue viva: un tramo previo
  > 280 s lo mata la plataforma antes de llegar a la compuerta (sin claim, sin
  daño, pero con 504 no-JSON). Arreglo: pasar el `Deadline` a `fetchProvetPage`
  y a `getSiigoAccessToken`; T2 ya reduce las llamadas a Provet.
- **(2.5) El tramo previo usa el deadline entero, no el útil.** La compuerta
  exige `MIN_POST_TIMEOUT_MS + reconcileReserveMs()` ≈ 92 s libres (30 s en la
  parcial), pero Provet y el auth reciben los 280 s: pasado P ≈ 188 s el 503 ya
  es seguro y aun así se siguen pidiendo páginas (hasta ~90 s de espera y peso
  de rate limit de Provet perdidos). Arreglo: un deadline del tramo previo =
  `280 s − reserva − POST mínimo`, o comprobar la compuerta también antes del
  auth. Sin riesgo de claim; latencia y carga. Del `/code-review high` de 2.5.
- **(2.5) `fetchInvoicesForConsultation` es redundante** con `fetchInvoices`
  (sin filtro, se pide en cada emisión desde C-18): `resolveConsultationInvoiceTotal`
  ya filtra en cliente, así que daría lo mismo con `allProvetInvoices`. Una
  petición a `/invoice/` de más por emisión. Lo resuelve 2.9 al dejar de bajar
  `/invoice/` entero.
- **(2.5) `request_budget_exhausted` se compara como string** en `ProvetAuthError`,
  `ProvetApiError` y `SiigoAuthError`, con tres formas en tres rutas. Un servicio
  nuevo con deadline o una errata caen en silencio al 502. Arreglo: una
  `RequestBudgetExhaustedError` en `httpTimeout.ts`. Mismo refactor que (1.6).
- **(1.10) Duplicación de la reconciliación bajo deadline.** `ReconciliationBudgetExhaustedError`,
  `lookupTimeoutMs`, `lookupTimeoutError`, `readJson` y `SIIGO_RECONCILE_TIMEOUT_MS`
  existen ahora en `invoiceReconciliation.ts` **y** en `creditNoteReconciliation.ts`
  (fuera del alcance de 1.10). Son dos clases distintas con el mismo nombre: un
  `instanceof` contra la importación equivocada falla en silencio (cae al 502
  genérico; claim igualmente no liberado). Arreglo: exportar una sola vez desde
  `invoiceReconciliation.ts` (del que `creditNoteReconciliation.ts` ya depende).
  Sugerencia del review, mismo refactor: mapear el 504 en el `catch` exterior
  en lugar del envoltorio `reconcileWithinBudget`.
- **(1.10) `errorTranslator.emission_time_budget_exhausted` dice «no se reintentó
  por tiempo».** Desde 1.10 el código también cubre «no quedó tiempo para
  verificar» (tras el POST #1 **o** el #2) y «la factura SÍ existe, CUFE sin leer».
  El mensaje de la API (y `last_error`) es exacto; el texto traducido por código
  que vea la recepcionista, no. Fuera de alcance (`errorTranslator.ts`).
- **(1.10) Mismo caso en NC:** `reconcileCreditNote` con la NC ya encontrada y el
  detalle sin tiempo lanza `ReconciliationBudgetExhaustedError` sin el id; una
  coincidencia en una página anterior también se pierde si se agota el tiempo en
  la siguiente. 1.10 lo corrigió solo en facturas (`foundInvoice`).
- **(1.9) `siigoApi.ts:194` y `siigoAuth.ts:117` siguen usando
  `setTimeout`+`AbortController` en vez de `fetchWithTimeout`** (descarga PDF/XML
  y auth). Sin riesgo de claim; inconsistencia de patrón. **(plan T13)** `siigoAuth.ts` ya usa
  `fetchWithTimeout` (`:168`); la descarga sigue abierta → 13.6/13.7 (§14).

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
- **(2.18) Techo de 4.000 ids en el rango de pendientes antiguos.** `fetchByIds`
  (2.17) falla con `consultation_batch_too_large` por encima de 20 lotes × 200;
  2.18 le pasa ~30 d de consultas. Con 50/día = 1.500 (8 lotes); el techo llega
  con ≈ 133/día. Falla con un 502 visible (nunca una lista truncada). Si la
  premisa de volumen sube, partir el rango en tramos o subir el techo solo para
  esta ruta. Del `/code-review high` de 2.18.
- **(2.18) No hay forma de emitir una consulta que salió de la ventana.** La
  vista solo informa; la cola no la muestra. Hoy el camino es ampliar
  `PROVET_SYNC_WINDOW_DAYS` temporalmente. Decidir si hace falta una acción
  «traer a la cola» (fuera del alcance: 2.18 es solo lectura).
- **(2.18) La lista no está paginada.** `03_UI_UX_DESIGN_SPEC` pide paginación
  explícita; con la premisa (consultas facturadas al momento) la lista debería
  estar casi vacía. Truncarla sería un falso negativo; paginar si crece.
- **(2.18) Una consulta revertida del todo por una NC de Provet sale como
  pendiente** (marcada «con nota crédito»), aunque no quede nada que facturar:
  decidir la reversión total exige las filas (`findFullReversal`), que la vista
  no pide. Falso positivo, no negativo.
- **(T2 cierre) `/invoicerow/` es el endpoint más cargado de la cola** (≈ 22
  páginas por abanico con 250 consultas en la ventana → ≈ 44 % de 100/min por
  instancia). Opciones: pedir filas solo de las consultas sin documento DIAN, o un
  TTL mayor. Decidir con el log de 2.14.
- **(12.2) Los 409 de anulación no tienen traducción.** `annulment_not_allowed` y
  `annulment_blocked_by_credit_note` no están en `ERROR_TRANSLATIONS`; el cliente
  (`page.tsx`, `translateSiigoError`) los muestra con el texto genérico «No se pudo
  emitir la factura… intente nuevamente», y se pierde el motivo del servidor (p. ej.
  «ya tiene nota(s) crédito parcial(es)… cree la nota crédito en Provet»). Añadir
  las entradas o dejar pasar el mensaje del servidor como hace
  `consultation_already_claimed`. Del `/code-review high` de 12.2. **CERRADO en 12.5**
  (el cliente pasa el mensaje del servidor).
- **(12.4) Forma de `GET /v1/invoices/{id}` sin medir.** El espejo usa la forma
  DOCUMENTADA (§3.1) y falla cerrado. Antes de producción con DIAN real: correr
  `scripts/medir-t12.ts` contra Siigo y registrar en `EVIDENCIA_APIS.md`; si
  `description`, `discount` (objeto), `taxes[].base_value` o `price` neto difieren, ajustar
  `siigoInvoiceSourceSchema`. Condición 4 de 12.4.
- **(12.4) Descuentos y obsequios no se pueden anular desde la app.** Una línea con
  descuento ≠ 0 o `price` 0 → 409 (NC manual). Hoy la app no emite ninguna de las dos
  (descuento 0; un obsequio sí: H-18, `price: 0` + `tax_base`), así que **una factura
  con obsequio no se puede anular desde la app**. Resolver cuando 12.1 muestre si la
  respuesta trae `tax_base`/`taxpayer`.
- **(12.5) `toCreditNotePayload` sin llamadores de producción.** Solo lo usan
  `creditNote.test.ts` y `siigoApi.test.ts`. No se borró aquí (arrastra tests del
  contrato de NC); borrar junto con sus tests.
- **(12.4) `retryWithBackoff` del cliente reintenta un 400.** Visto en el
  `/code-review high` de 12.4 (#1): con el cliente viejo, el 400 de `payload` se repite
  hasta 5 veces. **CERRADO en 12.5** (`retryWithBackoff` solo reintenta
  `requests_limit`/`service_unavailable`).
- **(12.6) `mail.send: true` fijo en la NC de anulación** (`creditNoteFromSiigo.ts`),
  igual que `stamp.send`: siempre se envía correo al cliente al timbrar. Si T10 hace
  configurable el envío, ligar `mail.send` a `stamp.send` (sin timbre no hay correo). → **10.13** (§12).
- **(12.6) D4 aceptado:** sin identidad individual (credenciales compartidas), la
  anulación no deja rastro de quién la pidió. Revisar cuando exista login por persona.
- **(12.6) Las NC parciales (C-19) y la reconciliación con `null` que libera el claim**
  (1.6/1.10, «T12 / C-19») **siguen ABIERTOS**: T12 solo cubrió la anulación total.
- **(T4 plan) NC `Rejected` marca el claim `annulled`.** `credit-notes/route.ts`
  llama a `markClaimAnnulled(consultationId, response.id)` sea cual sea el estado de la
  NC; 12.5 solo corrigió el historial (el original no pasa a `Annulled` si la NC es
  `Rejected`). Con el claim `annulled`, `acquireInvoiceClaim` deja re-facturar una
  consulta cuya factura sigue **viva** en la DIAN → doble declaración. T4 (4.4) mantiene
  la regla actual del claim por alcance. **ABIERTO** → T11 o microtarea propia (Opus),
  pregunta 3 de §6.5.
- **(T4 plan) `releaseClaimAsAdmin` libera `pending`/`unknown`/`annulling`** aunque el
  documento pueda existir; solo `emitted` está protegido. T4 deja de producir `unknown`
  por un fallo de BD tras Siigo OK (4.3), pero el resto sigue → T6.
- **(4.2) `markClaimEmitted` no tiene guard de estado** (`WHERE consultation_id = $1`): si un admin libera el
  claim y otra emisión crea uno `pending` nuevo, la emisión vieja que vuelve de Siigo lo pisa (`emitted` con su
  factura) sin log. Preexistente; 4.2 conserva el guard actual (§6.2-G). **ABIERTO** → T6 (o junto a 4.9/4.10).
- **(4.2) `INVOICE_COLUMNS`/`rowToEntry` viven en `invoiceHistoryStore.ts`:** el `GET` de solo lectura de
  `invoice-history/route.ts` arrastra los módulos de claims. Moverlos a un módulo de filas propio. Refactor menor.
- **(4.2) INSERT duplicado:** el `PUT` de `invoice-history/route.ts` mantiene su propia lista de columnas y
  mapeo de parámetros. Desaparece con 4.6.
- **(4.3) Escritura del historial tras Siigo sin deadline:** `recordInvoiceEmission` (connect + transacción y, si
  falla, un segundo connect del fallback) no consume `deadline`. Con `connectionTimeoutMillis` del pool, un BD lento
  tras una reconciliación que agotó el presupuesto (280 s) puede pasar `maxDuration` (300 s): factura timbrada,
  claim `pending`, el cliente no ve el CUFE. Antes de 4.3 ya había 1 escritura sin deadline (`markClaimEmitted`);
  4.3 la duplica en el peor caso. Arreglo posible: reservar tiempo de BD en `reconcileReserveMs` o acotar el
  `connect` con el tiempo restante. **ABIERTO** (afecta igual a 4.4).
- **(4.3) Lectura de `catalog_mapping` en serie y sin deadline** antes del claim (1 consulta, hasta el
  `connectionTimeoutMillis` si la BD tarda) resta tiempo al primer POST. Aceptado en §6.4 (1 consulta más); se
  podría lanzar en paralelo con las lecturas de Provet. Menor.
- **(4.3) Hasta 4.5, el `PUT` del navegador pisa la fila del servidor** (`DO UPDATE`), incluido el
  `payment_method` corregido por `historyPaymentMethod`, con `values.paymentMethod` del drawer. Es el caso de §6.2-E
  («inocuo y temporal») pero no del todo inocuo: la etiqueta decide la NC parcial. **Desplegar 4.3–4.5 juntas.**
- **(4.4) Escritura del historial de las NC sin deadline:** mismo hallazgo que (4.3), confirmado en las dos NC.
  Total: tras una reconciliación que gaste `reconcileReserveMs` (~62 s), `recordAnnulment` (connect + transacción con
  `FOR UPDATE` + connect del *fallback*) puede pasar `maxDuration`. Parcial: el POST recibe **todo** el restante
  (sin reserva) y el comentario de `MIN_POST_TIMEOUT_MS` cuenta solo «esa escritura de BD» (antes 1 `UPDATE`, ahora
  una transacción + *fallback*). Resultado si pasa: NC timbrada, claim `annulling`/`pending`, el cliente no ve el
  CUDE; en la total, `annulling` es liberable por admin → riesgo de 2.ª NC. **ABIERTO** → mismo refactor de
  presupuesto que (1.6) (reservar tiempo de BD o acotar el `connect` con el restante).
- **(4.4) Hasta 4.5, el `PUT` del navegador también pisa las filas de NC** (`page.tsx`: `buildAnnulmentHistory`,
  `buildPartialCreditNoteEntry` con datos del historial **local**): si el original no está en el historial local, la
  NC parcial queda con `payment_method = ""` en BD, y es la etiqueta que decide el medio de pago. Mismo caso que
  (4.3). **Desplegar 4.3–4.5 juntas.**
- **(4.4) La fila de la NC parcial copia el `formSnapshot` del original** (`buildPartialCreditNoteEntry`, literal de
  `page.tsx` desde 4.1): el historial muestra como «Total» de la NC el `paidAmount` de la factura entera, no el
  valor acreditado. Preexistente en el cliente; desde 4.4 queda fijo en BD (`DO NOTHING`, y sin `PUT` desde 4.6).
  **ABIERTO**: forzar `paidAmount` = Σ `payload.payments` de la NC (como en la factura) en el constructor; menor,
  sin efecto fiscal.
- **(4.4) Tras Siigo OK las rutas de NC dependen de que el store nunca lance.** Se quitó el `try/catch` local: si
  `recordPartialCreditNote` lanzara (hoy no puede: contrato y tests de 4.2), el `catch` exterior marcaría `unknown`
  + 502 un documento timbrado; en la total, 500. Defensa posible: bandera «timbrado» antes del store. Menor.
- **(4.4) Mock en memoria de `invoices` repetido** en `invoices`, `credit-notes`, `partial-credit-notes` e
  `invoiceHistoryStore` (`*.test.ts`), con diferencias (copia superficial vs profunda). Extraer a `src/test/`.
  Refactor menor.
- **(4.2) Saneado repetido:** `recordAnnulment`/`recordPartialCreditNote` construyen y sanean la fila fuera y
  dentro de la transacción, e `insertHistoryRow` vuelve a sanear (hasta 3 `safeParse`). Coste despreciable frente
  al POST a Siigo; simplificable.
- **(4.7) Huérfanos cuyo claim ya avanzó no se ven ni se reparan.** La lista (3a–3c) y la deducción del tipo parten
  del `invoice_id` **actual** del claim: una factura `persisted: false` que luego se anula (el claim pasa a guardar el id
  de la NC) o una NC total sin fila cuya consulta se re-factura (el claim pasa a la factura nueva) quedan fuera →
  `not_found`. La fila del original tampoco se reconstruye al reparar la NC (solo se marca `Annulled` si existe).
  Arreglo posible: buscar documentos por `credit_note_claims.siigo_invoice_id` y por las filas de NC (`observations`),
  o guardar el id original en una columna (DDL). **ABIERTO**, menor (requiere dos fallos seguidos).
- **(4.7) Lecturas duplicadas:** `readRow` de `invoiceHistoryRepair.ts` copia el `readHistoryRow` privado del store, y
  `readPaymentMappings` copia la de `invoices/route.ts` (ya eran 2 lectores de `catalog_mapping`, §6.4). Exportarlas
  del store / de un servicio de `catalog_mapping`. Refactor menor.
- **(4.9) Sin camino de salida automático para una NC no aceptada.** El claim queda `annulling` hasta que un admin lo
  libera (borra) tras verificar en Siigo Nube que la NC corregida fue aceptada; nada vuelve a consultar el estado
  DIAN. Si producción devuelve la NC sin `stamp` o en `Draft` (nunca medido, §4.1 [OBS]), **toda** anulación pasa
  por ese paso admin. **ABIERTO** → medir con la primera NC real; T6/T11 (reconsulta de `GET /v1/credit-notes/{id}`
  y transición a `annulled`). **Cerrado en 11.9** (la pasada DIAN reconsulta la NC y cierra el claim; la medición sigue pendiente).
- **(4.9) Panel admin no distingue «NC no aceptada» de «anulación muerta».** `invoiceClaimsAdmin.ts:60` muestra la
  pista genérica de `annulling` (`releasable: true`); el motivo sí sale en «Último error». Liberar antes de que la
  DIAN acepte la NC corregida reabre la doble declaración. **ABIERTO** → pista específica cuando `last_error` existe
  (UI, Sonnet) o T6.
- **(4.9) Historial y claim discrepan con NC `Draft`/sin estado.** `buildAnnulmentHistory` (12.5) marca el original
  `Annulled` salvo `Rejected`, y el toast dice «la factura … se marcó anulada»; el claim ahora la trata como vigente.
  Seguro en lo fiscal (bloquea), confuso en pantalla. ~~ABIERTO~~ **Cerrado en 11.9a** (historial y toast: solo
  `Accepted` anula).
- **(4.9) NC no aceptada + fallo de BD → la reparación no la encuentra.** Con `persisted: false` la NC `Rejected`
  queda sin fila y el claim conserva el id de la factura (el de la NC solo está en `last_error`): 3b solo mira
  claims `annulled` → `not_found`. Requiere dos fallos seguidos. **ABIERTO**, mismo arreglo que (4.7) «Huérfanos…».
- **(4.9) `annulling` + `last_error` es un subestado implícito.** Los demás lectores lo tratan como anulación en curso
  (`stalePendingAdmin` «anulación sin terminar»; `creditNoteClaims.ts:102` rechaza la NC parcial con «anulada o en
  anulación», lo que es seguro). Un estado propio (`annulment_unconfirmed`) o una columna con el id de la NC exige DDL.
  **ABIERTO** → T6/T11.
- **(4.10) `rejected` fuera del tope y fuera del guard de C-10 — riesgo de crédito de más si se reenvía.** Por
  requisito, una NC parcial `rejected` no suma al tope, y `acquireAnnulmentClaim` (`invoiceClaims.ts:235`, lista
  `pending/resolved/unknown` copiada a mano, no `ACTIVE_CREDIT_NOTE_STATUSES`) tampoco la ve. Pero el documento
  rechazado **sigue en Siigo** y el mensaje indica «corríjala y reenvíela en Siigo Nube»: si la DIAN la acepta tras el
  reenvío, el claim sigue `rejected` y otra NC parcial o un Anular pueden pasar → crédito total > factura. **ABIERTO —
  decisión de Jean:** (a) mantener (riesgo aceptado, requiere que el reenvío nunca se haga sin avisar), (b) contar
  `rejected` en el tope y en C-10 (contradice el requisito «no suma al tope»), o (c) T6/T11: reconsulta de
  `GET /v1/credit-notes/{id}` que mueva `rejected`/`unknown` → `resolved`. Unificar las dos listas de estados activos. **Opción (c) aplicada en 11.9** (respuesta 6 de §10.5 por defecto); el riesgo de una `rejected` liberada sigue
  (§H 11.9) → **cerrado en 11.9b** (`rejected` con documento ya no es liberable); las dos listas siguen sin unificar.
- **(4.10) Sin salida de `unknown`/`rejected` con documento.** Igual que (4.9): nada vuelve a consultar el estado DIAN.
  Un `unknown` con documento ya no es liberable (cierra la vía de duplicado), así que queda en la cola para siempre
  aunque la DIAN lo acepte. Si producción devuelve `Draft` tras el POST (nunca medido), **toda** NC parcial queda así.
  **ABIERTO** → medir con la primera NC real; T6/T11 (misma reconsulta). **Cerrado en 11.9** (`unknown`/`rejected` → `resolved` si cabe; `unknown` + `Rejected` → `rejected`).
- **(4.10) NC parcial no aceptada + fallo de BD → la reparación no la encuentra.** 3c y `resolveTarget`/
  `claimStillConfirms` (`invoiceHistoryRepair.ts`) solo aceptan `resolved`; con `persisted: false` una NC `Rejected`/
  `Draft` queda sin fila y `not_repairable`. Requiere dos fallos seguidos. **ABIERTO**, junto con (4.9) ídem.
- **(4.10) Toast «emitida» para una NC rechazada.** `page.tsx` (`handlePartialCreditNoteConfirm`) trata cualquier 200 con
  `id` como éxito; la cola se recarga al instante y la muestra `rejected`, pero el toast miente. **ABIERTO** → UI
  (Sonnet): toast/banner según `status`, junto con el toast de (4.9) «Historial y claim discrepan».

**Estado tras T4 (revisado en 4.11 contra el código, 2026-10-04):**

- **(4.11) D4 sigue abierto en la lectura.** `GET /api/invoice-history` (`route.ts:23-24`) valida el arreglo entero
  con `safeParse`: una sola fila inválida **ya guardada** devuelve 503 + `[]` y deja a todo el personal sin
  historial. T4 solo evita que el servidor escriba filas así. **ABIERTO** → validar fila por fila (descartar y
  loguear la mala, devolver el resto) o T13 (paginación del historial). Sonnet, sin salvaguarda extra. **(plan T13)** → 13.10 (validación por fila, §14.3-A).
- **(4.11) Verificación SQL de Jean sin registrar.** Consultas 1–2 de `docs/SQL_T4_verificacion.sql` (restricción
  única en `invoices.invoice_id`, columnas) y, tras desplegar, 3a–3c vacías. **ABIERTO** → Jean.
- **(4.9/4.10) Decisiones de Jean pendientes** (alinear historial a «solo `Accepted` anula»; `rejected` fuera del
  tope y de C-10): ver los hallazgos 4.9/4.10 de arriba. No se resolvieron en el cierre.

**Hallazgos del plan de T3 (2026-10-04):**

- **(T3 plan) `login_rate_limits` crece sin tope.** `writeRateLimitState` (`loginRateLimitStore.ts`) hace `INSERT … ON
  CONFLICT` por hash de **cualquier** email que falle el login: un anónimo con correos distintos crea filas sin límite
  y nada las borra (`recordSuccess` solo reescribe la del email correcto). Preexistente, fuera de T3 (T3 acota solo su
  propia tabla, §7.2-A5). **ABIERTO** → T8 (rate limit por email **e** IP) o purga de filas con `locked_until`
  vencido. Opus (autenticación). **CERRADO en 8.5** (§13.3): purga de ≤ 100 filas inactivas > 1 h por login + límite
  por IP.
- **(T3 plan) El DDL de 5 de las 6 tablas no está en el repo** (`invoices`, `invoice_claims`, `catalog_mapping`,
  `credentials_config`, `login_rate_limits`; solo `credit_note_claims` tiene SQL). El respaldo de 3.13 lo captura;
  versionarlo en `docs/` sigue **ABIERTO** (Sonnet, solo docs, a partir de `pg_dump --schema-only`).

**Hallazgos del cierre de T3 (2026-10-04):**

- **(3.16, nuevo) Fluid compute / duración máxima en Hobby: contradicción con §1.2.** La búsqueda de hoy da 10 s por
  defecto y hasta 60 s para Hobby; §1.2 y T1 asumen 300 s (Fluid). Sin Fluid activo, `export const maxDuration = 300`
  no se respeta y el peor caso de emisión (T1) deja de estar acotado. **ABIERTO, riesgo alto:** Jean confirma Fluid en
  el dashboard o se corrige §1.2 y T1 con el valor real (mismo ítem que (1.9) «Fluid compute sin confirmar»).
- **(3.16, nuevo) `reconciled` del evento `invoice.emit` nunca se escribe** (permitido por el esquema, sin productor):
  D1 queda parcial. **ABIERTO**; microtarea propia (toca el mapper y la ruta de emisión → Opus).
- **(3.16, nuevo) Límites sin confirmar con fuente oficial:** cron «diario como máximo», retención máxima de artefactos
  (400 d) y regla de 60 días de GitHub. **ABIERTO**: confirmarlos con acceso a las páginas oficiales.
- **(T6 plan, nuevo, 🔴) `invoice_claims_status_check` no incluye `annulling`** (medido en producción, 2026-10-05):
  `CHECK (status IN ('pending','emitted','unknown','annulled'))`. `acquireAnnulmentClaim` (`invoiceClaims.ts:247-252`)
  viola el `CHECK` → ROLLBACK antes de Siigo: **ninguna anulación completa funciona en producción** (falla cerrada, sin
  NC). Los tests no lo ven (BD simulada). **ABIERTO → 6.1/6.2**; la parte 1 del SQL debe correrse antes de cualquier
  anulación real, aunque T6 se aplace.
- **(T6 plan, nuevo, 🔴) Un 4xx del GET de verificación libera el claim.** `fetchListPage`/`getInvoiceBody` lanzan con el
  status del GET (`invoiceReconciliation.ts:188-190,322-324`); `reconcileWithinBudget` lo relanza (`invoices/route.ts:149`)
  y `provablyCreatedNothing` lo lee como rechazo del POST → `releaseInvoiceClaim` (`:541-542`) tras un POST ambiguo
  (429/401/404 en la verificación). Sin test. La NC total no lo sufre (`claimResolved`). **CERRADO en 6.3.**
- **(T6 plan) `audit_events` tiene 0 filas en producción** (medido): la auditoría de T3 aún no se ha ejercido allí
  (¿no desplegada o sin tráfico?). Comprobar al desplegar; no es de T6.

**Hallazgos de 6.1 (2026-10-05, `/code-review high`):**

- **(6.1, nuevo, 🔴 para 6.6/6.7) `attempt_started_at` puede quedar viejo entre la parte 2 y el despliegue de 6.5.**
  `DEFAULT now()` solo actúa en `INSERT`; hasta 6.5 dos `UPDATE` no lo tocan: la re-adquisición de un `annulled`
  (`acquireInvoiceClaim`, `ON CONFLICT … DO UPDATE`, `claimed_at = now()`) y `emitted → annulling`
  (`acquireAnnulmentClaim`, no toca `claimed_at`). Una ventana P5 anclada a ese inicio viejo no ve el documento de hoy
  → falso «ausente» → liberación → **doble documento DIAN**. Mitigación en el SQL: aborta si al correr la parte 2
  ya hay un `annulling` sin inicio. **Regla para 6.6 (decisión) — ABIERTO:** inicio **fiable** si
  `pending`/`unknown` con `attempt_started_at >= claimed_at`, o `annulling` con `attempt_started_at > claimed_at`
  (tras 6.5 ambos se cumplen siempre: `INSERT`/re-claim fijan los dos a `now()`; la anulación fija solo el inicio).
  Inicio no fiable: documento encontrado → se cierra igual (riesgo fiscal cero); ausente → **sin decisión**, nunca
  cuenta ausencias ni libera (queda al admin). Operativo: Jean corre las partes 1 y 2 juntas (hoy 0 anulaciones) y
  6.2 registra cualquier fila con `difiere > 0` o `annulling` (V4). **6.5:** los dos `UPDATE` ya fijan el inicio
  (fuente cerrada desde su despliegue); `leaseCandidates` devuelve la regla calculada en SQL
  (`attemptStartReliable`) y el almacén se niega a contar ausencias o liberar sin ella. La regla de 6.6 sigue
  **ABIERTA** como criterio de aceptación de 6.6.
- **(6.1) Índice parcial vs. orden de candidatos:** `invoice_claims_reconcile_idx (attempt_started_at)` sirve el
  filtro de §8.2-C.1; el `ORDER BY reconcile_checked_at NULLS FIRST LIMIT 10` se ordena en memoria sobre ese
  puñado de filas. Aceptado (tabla pequeña); 6.5 no debe asumir que el índice da el orden.

**Hallazgos de 6.3 (2026-10-05, `/code-review high`):**

- **(6.3) Tras el reintento solo se guarda el error del POST #2.** Si el POST #1 colgó y el #2 dio 5xx, `last_error`
  muestra solo el #2 (igual que la rama de presupuesto de 1.10). **ABIERTO**, menor: el panel no distingue «dos POST
  enviados»; el riesgo ya lo cubre el claim `unknown`.
- **(6.3) Mensajes de error construidos en dos sitios** (`errorText`/`foundInvoiceLabel` en la ruta y el mensaje propio
  de `ReconciliationBudgetExhaustedError`/`InvoiceDetailUnreadableError` en el servicio). Aceptado: textos distintos
  por capa.

**Hallazgos de 6.4 (2026-10-05, `/code-review high`):**

- **(6.4, para 6.6/6.7) Una coincidencia con escaneo incompleto se devuelve** (`resolveMarker`, regla 1.10/C-7): un
  duplicado con la misma marca en páginas no leídas quedaría sin ver y el claim se cerraría `emitted` en vez de
  `ambiguous`. Descartado como defecto (es criterio de aceptación de 6.4 y la dirección es segura: se cierra con un
  documento que existe), pero `MarkerScan.incomplete` queda expuesto: **6.7 decide** si con `incomplete` cierra igual
  o registra además `truncated`. **ABIERTO** (decisión de 6.6/6.7).
- **(6.4) Bucle de NC duplicado y sin regla 1.10.** `findCreditNoteByInvoice` mantiene su propio bucle de páginas: con
  la NC vista en la página 1 y el presupuesto agotado en la 2, lanza (la factura la devuelve). Ya listado en (1.10)
  «NC: hit visto…». Unificarlo con `scanListing` (endpoint + predicado) = refactor de (1.6)/(1.10). **ABIERTO**.
- **(6.4) Tamaño:** `invoiceReconciliation.ts` pasa de 371 a 479 líneas (ya era una de las 17 violaciones del límite
  de 150). Partirlo (ventana + escaneo a su propio módulo) va con el mismo refactor. **ABIERTO**.
- **(6.4) Marcas por subcadena en la ruta de emisión hasta 6.4:** `findInvoiceByMarker` buscaba con `includes`, así
  que una clave de cliente corta (`FEV:abc`) coincidía con la factura de otra (`FEV:abcdef`). **CERRADO en 6.4**
  (token completo). La clave del navegador son 30 hexadecimales fijos (`page.tsx:380`), así que el caso solo era
  alcanzable con una `X-Idempotency-Key` de cliente más corta.

**Hallazgos de 6.10 (2026-10-05, `/code-review high`: 9 hallazgos, 4 aplicados):**

- **(6.10) Aplicados:** #1 el presupuesto se calculaba al programar pero el deadline empezaba al correr `after()` → la
  pasada podía terminar después del margen de `maxDuration` (ahora fin absoluto); #2 la lectura del tope comía
  presupuesto tras la comprobación de 20 s → pasada sin lease que gastaba el slot y escribía `ops.reconcile_run`
  `deadline` (ahora se lee antes y se recomprueba; el slot se devuelve); #5 `writeReserveMs` sin validar (≥ el mínimo
  para empezar = claims arrendados sin tiempo para Siigo); #6 comentarios que fijaban 70 s / 30 s.
- **(6.10) No aplicado — cupo de Siigo entre instancias:** la pasada de la cola no usa el slot global. Con 1 claim son
  ≤ 6 GET por pasada y por instancia cada 5 min (el revisor suponía 12): 4 instancias + cron ≈ 36 en el peor minuto,
  < 100/min. Aceptado; un slot en BD para la cola costaría 1 transacción por sondeo cada 5 min.
- **(6.10, para 6.11) El latido del panel debe filtrar `detail.trigger = 'cron'`:** las pasadas `queue` también
  escriben `ops.reconcile_run`; mientras alguien tenga la cola abierta, un aviso «última pasada > 3 h» sin ese filtro
  nunca saltaría aunque el cron esté muerto. **ABIERTO** → requisito de 6.11.
- **(6.10) Ruido de auditoría:** cada pasada `queue` sin candidatos escribe `ops.reconcile_run` (+ 1 lectura de
  `credentials_config` y 1 lease): ~12/h por instancia caliente. El diseño pide la fila siempre (§8.2-C.2 la usa como
  contacto diario con la BD). **ABIERTO**, menor: omitir la fila en pasadas `queue` con 0 candidatos si molesta en el
  panel.
- **(6.10) No aplicado:** #8 extraer un `startReconcilePass` común con `claims/reconcile/route.ts` (2 llamadores,
  diferencias reales de opciones) y #9 `startedAt` junto al deadline de la cola (el `Deadline` no expone su inicio).

**Hallazgos de 6.8 (2026-10-05, `/code-review high`: 9 hallazgos, 4 aplicados):**

- **(6.8) Aplicados:** #1 el «inicio fallido no cuenta» aceptaba un `ops.reconcile_run` `failed` de **cualquier**
  disparo (una pasada `queue` fallida liberaba el slot de un cron en curso) → correlación por `detail.trigger`;
  #5 `claimReconcileSlot` copiaba el envoltorio BEGIN/COMMIT/ROLLBACK → `inTransaction`; #6 la fila
  `ops.reconcile_start` se insertaba con SQL crudo sin pasar por la lista blanca → `sanitizeAuditEvent`; #8
  `CRON_SECRET` pegado con salto de línea nunca coincidía (401 confuso) → `trim` antes de la longitud.
- **(6.8) Descartados:** #2 ventana de 120 s < presupuesto de 280 s (dos pasadas pueden solaparse): el plan fija
  2 min, el lease (`SKIP LOCKED`) impide que tomen los mismos claims y el gasto por hora de Siigo sigue acotado por
  inicios, no por solapes. #9 leer el tope de Siigo en paralelo con el slot: ahorra 1 consulta de ms.
- **(6.8) Un fallo que no deja `ops.reconcile_run` `failed` mantiene el slot 2 min** (#3/#4): si la BD cae durante el
  lease, el evento best-effort tampoco se escribe; si la pasada lanza por otra causa, su evento no es `failed`. El
  reintento antes de 2 min recibe 200 `throttled` (el 503 ya dice «Reintente en unos minutos»), y un cron que cae en
  esa ventana sale verde sin pasada (la siguiente hora corre). Arreglo de raíz (#7): tabla de una fila
  `reconcile_slot(started_at, finished_at)` reclamada con un `UPDATE … RETURNING` y liberada en `finally` — exige
  DDL de Jean. **ABIERTO** (con 6.11: el latido > 3 h cubre el caso persistente).

**Hallazgos de 6.7 (2026-10-05, `/code-review high`: 10 hallazgos, 9 aplicados):**

- **(6.7) Aplicados:** #1 🔴 una NC parcial cuya fila de `credit_note_claims` ya no existe (liberada por el admin) o
  sin id se tomaba como la anulación total → claim `annulled` y original `Annulled` sin NC total (ahora
  `excludePartialMarks`: fuera toda fila con `observations` «NC Provet #…»); #2 una factura que no produce fila válida
  dejaba el claim `pending` para siempre (gastando cupo y liberable por el admin) → `InvalidHistoryEntryError` cierra
  el claim solo (`persisted:false`, la fila queda a la reparación); BD caída sigue dejando el claim intacto; #3
  escrituras tras agotar el deadline en un listado → Siigo recibe `deadline − 30 s`; #4 ambiguos re-escaneados (ver
  6.7); #5 una clave sin forma de marca tumbaba el grupo y contaba páginas fantasma; #6/#7 mapeo de pagos leído por
  hallazgo y contado como petición; #8 retorno sin uso en `writeAnnulmentRows`; #9 `MAX_PAGES` duplicado.
- **(6.7) La ruta de anulación tiene el mismo defecto que #1** (`reconcileCreditNote` en `credit-notes/route.ts` busca
  sin `excludePartialMarks`): tras un POST ambiguo cuya NC total no se creó, una NC parcial previa de la misma factura
  en la ventana de ayer → mañana se tomaría como la anulación. No se cambia en 6.7 (llamadores sin cambios, §8.3 6.4).
  **ABIERTO**, microtarea propia (Opus: claims de anulación). Además, una NC parcial creada **a mano en Siigo Nube** (sin
  la marca) sigue sin poder distinguirse de la total: `reason` no figura en la respuesta documentada del GET
  (`API_SIIGO_REFERENCIA_COMPLETA.md` §4.1). **ABIERTO**, medir con la primera NC real.
- **(6.7) `annulling` ambiguo sigue re-escaneándose** cada 5 min (`markAmbiguous` no le deja motivo, a propósito: 4.9).
  Acotado por el tope por pasada. **ABIERTO**, menor.
- **(6.7) La reparación (`invoiceHistoryRepair.writeRow`) mantiene su copia** del `UPDATE … 'Annulled'` y de
  `buildAnnulmentHistory` (necesita comprobar la consulta del original antes de escribir). Unificar con
  `writeAnnulmentRows` = refactor de 4.7. **ABIERTO**, menor.
- **(6.7, para 6.10) `MIN_CLAIM_BUDGET_MS` = 70 s > presupuesto de 40 s de la cola (§8.2-G):** con los valores por
  defecto el disparo de la cola nunca empezaría un claim. **CERRADO en 6.10** (20 s para empezar, 10 s de reserva
  con la opción nueva `writeReserveMs`).
- **(6.7) Tamaño:** `claimReconciler.ts` = 562 líneas (límite 150, `.clinerules`). **ABIERTO**, con el resto.

**Hallazgos de 6.6 (2026-10-05, `/code-review high`: 9 hallazgos, 8 aplicados):**

- **(6.6) Aplicados:** redondeo distinto mapper/almacén (10,5 min → `release` que el almacén rechaza); límite de edad
  inclusivo vs. `<` del lease; `unknown` ambiguo liberable tras dos ausencias (ampliado a todo `last_error` que vio el
  documento, ver 6.6); `atLeast` duplicaba `minutes`; re-export muerto; dependencia en ambos sentidos
  mapper ↔ almacén; `close_annulment` sin `invoiceId`; tests sin fraccionales.
- **(6.6) No aplicado — el mapper importa `creditNoteVoidsInvoice` de `invoiceClaims` (→ `db.ts`):** `db.ts` no abre
  nada al importarse; copiar la regla 4.9 sería una segunda fuente. Aceptado.
- **(6.6, para 6.7) `document_seen` depende del texto de `last_error`** (truncado a 500; la frase va al principio en
  todos los casos). Un estado o columna propia lo haría robusto. **ABIERTO**, menor.

**Hallazgos de 6.5 (2026-10-05, `/code-review high`: 10 hallazgos, 5 aplicados):**

- **(6.5) Aplicados:** #1 P6 no exigía ≥ 10 min **entre** las dos ausencias (ver desvío en 6.5); #3 identidad
  repetida en el `WHERE` de cada escritura; #5 `markAmbiguous` pisaba el diagnóstico de la ruta y `resolved_at`;
  #8 SQL duplicado (`touch`, `END_STREAK`); #10 el registro en Postgres real que cita el test (arriba, 6.5).
- **(6.5, para 6.7) Un claim ambiguo sigue siendo candidato para siempre** (`unknown` siempre lo es; `annulling`
  ambiguo no lleva motivo). Cada 5 min como mucho vuelve a gastar 1–2 peticiones a Siigo de la pasada, hasta que
  el admin lo libera. Acotado por el tope por pasada (12/4) y por el orden `reconcile_checked_at NULLS FIRST` (no
  deja sin turno a los demás). Excluirlos cambia la regla de candidatos de §8.2-C.1. **ABIERTO**: 6.7 decide
  (p. ej. no reescanear un `unknown` cuyo `last_error` empieza por «Siigo tiene » o un *backoff* diario).
- **(6.5) Lease de 5 min = `maxDuration` de 300 s.** Un claim tomado al principio se procesa antes de
  `REQUEST_BUDGET_MS` (280 s) y 6.7 no empieza un claim con < 70 s; el margen son 20 s. Si dos pasadas llegaran a
  escanear el mismo claim, la doble ausencia **no** acorta P6 (la prueba exige la primera ausencia ≥ 10 min antes).
  Coste: cupo duplicado. Aceptado (el diseño fija 5 min, §8.2-B).
- **(6.5) Sin cambio — columnas en producción:** el review avisa que `acquire*` falla con 42703 si se despliega
  sin la parte 2 del SQL. Ya aplicada en producción (6.2, V2). Descartado.
- **(6.5) Inicio fiable inferido de dos columnas** (`>=`/`>` entre `attempt_started_at` y `claimed_at`): es la
  regla de §H 6.1. Si algún camino futuro tocara `claimed_at` sin `attempt_started_at`, cambiaría el veredicto.
  Hoy solo los dos `acquire*` los escriben, y los dos están cubiertos por test. **ABIERTO**, menor.
- **(6.5) Quinto esqueleto BEGIN/COMMIT/ROLLBACK/`release(broken)`** (`invoiceHistoryStore`, `creditNoteClaims`,
  `invoiceHistoryRepair`, `invoiceClaims`, este). Un `withTransaction` en `db.ts` los unificaría (ya divergen:
  `acquireAnnulmentClaim` no destruye un cliente roto). Refactor fuera de alcance. **ABIERTO**.
- **(6.5) 4 viajes a la BD por `recordCheck`** (BEGIN, `FOR UPDATE`, `UPDATE`, COMMIT) cuando el `UPDATE` con la
  identidad en el `WHERE` bastaría. Lo pide §8.2-B («todas releen `FOR UPDATE`»). Aceptado.
- **(6.5) Tamaño:** `claimReconciliationStore.ts` = 405 líneas (límite de 150, `.clinerules`). **ABIERTO**, con el
  resto de violaciones.

- **(T6 pre-merge, `/code-review high` 2026-10-05) Corregido:** `EmissionUnverifiedError` ponía los textos de error del POST y de la
  verificación (sin límite) delante de «SÍ existe» / «NO la reemita»; el corte de 500 caracteres de `last_error` podía
  borrarlos y el guard `DOCUMENT_SEEN` del reconciliador ya no habría reconocido el claim (con
  `RECONCILE_AUTO_RELEASE=on`, riesgo de doble factura). Ahora cada texto se acota a 100 caracteres
  (`route.ts`, test nuevo). `.env.example` documenta `CRON_SECRET`, `RECONCILE_AUTO_RELEASE`, `RECONCILE_MIN_AGE_MINUTES`.
- **(T6, abierto, no bloquea el merge: la liberación automática está apagada)** (1) Una anulación ambigua
  (`annulling` con varias NC) se vuelve a escanear en cada pasada porque `KNOWN_AMBIGUOUS` solo corta las emisiones:
  gasta cupo de Siigo. (2) La expresión «facturas con la (misma) marca» está duplicada en `claimReconciliation.ts` y
  `claimReconciler.ts`; unificar en una constante exportada. (3) `proxy.ts`: cualquier `Authorization: Bearer` salta la
  comprobación de cookie en la ruta de reconciliación; una sesión admin con ese encabezado ajeno recibe 401/503.
  (4) `mappers/claimReconciliation.ts` se declara puro pero importa `creditNoteVoidsInvoice` de `invoiceClaims`
  (arrastra el pool de BD). (5) El mapper juzga edad/ausencia con el reloj de la app y el almacén con el de la BD:
  seguro (el almacén revalida) pero puede gastar peticiones. Candidatas a 6.10/6.12.

- **(6.12, cerrado 2026-10-05)** ~~`listHistoryOrphans()` no tiene `LIMIT`~~: acepta
  `{ limit, skipPersistentFailuresWithinHours }` (antes `skipSystemFailuresWithinHours`); la pasada hace **una sola consulta** con el backoff como `NOT EXISTS`
  sobre `audit_events` **antes** del `LIMIT` (un documento en backoff nunca ocupa un hueco) y pide solo
  `MAX_HISTORY_REPAIRS` filas; `maxHistoryRepairs` no entero → `RangeError` (si no, el `LIMIT` fallaría en silencio).
  La ruta admin sigue sin límite ni backoff. Probado en Postgres 16 local: el backoff ignora fallos de `admin`,
  > 24 h, `ok`, otros eventos y `document_id` nulo; esto cierra también el «no probado contra la BD real» de 6.12.
- **(6.12, cerrado 2026-10-05)** ~~El panel de Ajustes ignora `historyRepairs`~~: `interpretReconcileResponse` añade
  «Historial de facturas: N filas reparadas, M sin reparar (ver auditoría «history.repair»)»; `already_present` no
  cuenta; cualquier resultado distinto de `repaired`/`already_present` baja una pasada limpia a **aviso**; un
  `historyRepairs` ilegible = respuesta ilegible (error). `claim_changed` no cuenta como fallo (4.7 lo rechaza a
  propósito y la siguiente pasada lo reintenta).
- **(6.12 §H, cerrado 2026-10-05)** (1) ~~Las pasadas de «Reconciliar ahora» no alimentaban el backoff~~: cada
  `history.repair` de la pasada lleva `detail.trigger` y, si el fallo se repetirá, `detail.persistent = true`
  (rechazo `not_found`/`not_repairable`/`mismatch`, fila inválida, documento ilegible `invalid_payload` o 404 de
  Siigo). El backoff cuenta **solo** `persistent`, sea cual sea el disparo: caídas, timeouts, 5xx/429, auth y
  `claim_changed` se reintentan en la pasada siguiente; la ruta manual nunca escribe la marca. Los eventos
  anteriores al cambio no la llevan (como mucho 24 h de reintentos de ≤ 2 documentos). Probado en Postgres 16 local.
  (2) **Cerrado 2026-10-05:**
  ~~la lista «sin acción» del panel se mantenía a mano junto a `REPAIR_AUDIT`~~ → tabla única
  `HISTORY_REPAIR_OUTCOMES` en `mappers/historyRepairOutcome.ts` (puro, solo `import type` de `RepairOutcome`;
  `Record` → `tsc` falla si 4.7 gana un resultado), con `audit`/`code` para la auditoría del reconciliador y
  `needsReview` para el panel y el backoff; la ruta admin también lee sus códigos de error de la tabla; test: los
  códigos de rechazo son los de `HISTORY_REPAIR_REFUSALS`.

**Estado tras T6 (revisado en 6.13 contra el código, 2026-10-05) — abiertos que sobreviven al cierre:**

| Hallazgo | Estado | Destino |
|---|---|---|
| (6.7) `annulling` ambiguo se re-escanea en cada pasada (`KNOWN_AMBIGUOUS` solo corta emisiones); claim ambiguo candidato para siempre (6.5) | **ABIERTO** (gasta cupo, no abre riesgo fiscal) | T11 / excluirlos cambia §8.2-C.1 |
| (6.7) La ruta de anulación busca la NC sin `window`/`excludeIds` (puede tomar una NC parcial de ayer como la anulación) | **ABIERTO** | T11 |
| (T6) `proxy.ts`: cualquier `Authorization: Bearer` salta la comprobación de cookie en `/api/claims/reconcile` | **ABIERTO** (admin con cabecera ajena → 401/503) | menor |
| (T6) «facturas con la marca» duplicado en mapper y reconciliador; mapper «puro» importa `creditNoteVoidsInvoice` (arrastra el pool); reloj de la app vs. de la BD | **ABIERTO** (cosmético / seguro: el almacén revalida) | límite de tamaño |
| (6.5, 6.7) `claimReconciliationStore.ts` 405 y `claimReconciler.ts` 562 líneas (límite 150) | **ABIERTO** | límite de tamaño (§H) |
| (6.10) La pasada de la cola no usa el slot global de Siigo (1 claim) y escribe `ops.reconcile_run` sin candidatos | **ABIERTO**, aceptado | — |
| (6.9) Disparo `schedule` y correo de fallo sin verificar | **ABIERTO** | Jean |
| (T5 plan) `POST /api/invoices` no mira `invoices`: una consulta con fila de historial y **sin** claim (2 conocidas, `SQL_T4_verificacion.sql` consulta 4) se puede volver a emitir si llega a la ruta; hoy solo la oculta el filtro del navegador y, tras T5, el estado FACTURADO de la cola (§9.2-B fila 4) | **ABIERTO** (UX, no guard del servidor) | decisión de Jean: guard en la ruta (§1B) o crear claims `emitted` para esas filas; V3 de 5.2 da el tamaño |
| (§8.4) P4 sin evidencia; P2 sin medir | **ABIERTO** | decide el flag `RECONCILE_AUTO_RELEASE` |
| (6.7) Consulta de backoff y listado probados en Postgres 16 local, no en la BD de producción | **CERRADO** como riesgo (SQL estándar, 7 casos) | — |

**Medición T12 en sandbox (2026-10-05, `scripts/medir-t12.ts`, 5 peticiones, 3 facturas) — cierra la excepción de forma de 12.4:**
- Forma real de `GET /v1/invoices/{id}`: ítems con `code`, `description`, `id`, `price`, `quantity`, `total`, `taxes[]` (`id`, `name`, `percentage`, `type`, `value`); **sin `discount`, sin `taxed_price` y sin `taxes[].base_value`**. `price` es **neto** (`value` = `round2(cantidad × price × % / 100)` y `total` = base + IVA en 8/8 ítems); Σ(ítems) = Σ(pagos) = `total` en 3/3; IVA 19 %, 5 % y 0 % vistos. `stamp` ausente en 2 e `{status: Draft}` en 1.
- **Defecto hallado y corregido:** `creditNoteFromSiigo.ts` exigía `discount` y `base_value`; toda anulación completa real habría fallado cerrada. Ahora ambos son opcionales (sin `discount` = 0; `base_value` se compara con la base solo si viene; el `value` del impuesto y el `total` se siguen comprobando; un descuento ≠ 0 sigue rechazado). Tests con la forma observada.
- **Límites:** ninguna de las 100 facturas llevaba la marca `FEV:` (no son de la app); no se midió ninguna con descuento; no hay NC. Repetir con una factura emitida desde la app en sandbox.

**(5.1) Respaldo y restauración no cuentan la tabla nueva — ABIERTO.** `docs/RESTAURACION_T3.md` (§1.6 y paso 5)
fija la aceptación «las 6 tablas con `relrowsecurity = true`»; tras 5.2 `public` tiene **7** (`consultation_edit_locks`,
con RLS por el propio script). El respaldo sí la incluye (`backup_reader` la lee por los *default privileges* de T3;
V1c lo comprueba). Corregir el número del runbook (o hacerlo independiente del recuento) en 5.10 o como docs aparte;
`.github/workflows/backup.yml:197` solo cuenta `invoice_claims` y `audit_events` y no necesita cambio.

- **(5.2, abierto, menor)** `invoices` ya tenía el índice `idx_invoices_consultation` sobre `(consultation_id)`: el plan
  (§9.1, «esa columna no tiene índice») y 5.1 asumieron lo contrario, y `CREATE INDEX IF NOT EXISTS` por nombre creó
  `invoices_consultation_id_idx`, **un duplicado** (costo: una escritura de más por fila en una tabla de 6 filas).
  Decisión pendiente de Jean: dejarlo (el script del repo lo recrea siempre) o borrar uno de los dos
  (`DROP INDEX public.idx_invoices_consultation;` conserva el nombre del repo). No afecta a 5.3–5.9.
- **(5.3, abierto, menor)** Un claim `emitted` cuya fila de historial (`invoice_id` del claim) está `Annulled` o `Draft`
  sale como FACTURADO normal (`reason: null`): la contradicción claim/historial no se señala. No está en la tabla de
  §9.2-B y no cambia «¿se puede facturar?» (no). Candidato a un `reason` propio en T11 (reconsulta DIAN).
- **(5.4, para 5.5) — CERRADO en 5.5** `readQueueState` lanza `RangeError` con un `deviceId` mal formado (fallo del
  llamador). La ruta valida `X-Device-Id` en el GET y pasa `null` si falta **o es inválido** (`deviceIdOf`); además
  cualquier error del cruce responde `unavailable`, nunca 500. Del `/code-review high` de 5.4 (#3).
- **(5.4, abierto, por diseño)** `has_rows` cuenta filas de `invoices` de **cualquier** estado (fila 4 de §9.2-B,
  respuesta 5 de Jean). Una consulta cuyo único historial está `Annulled` y cuyo claim `annulled` borró un admin
  («Liberar» de 6.11 admite claims no `emitted`) queda FACTURADO (`legacy_history`) y no se puede refacturar desde la
  cola. Hoy (filtro del navegador) pasa lo mismo. Decisión de Jean si se quiere `has_live` en la fila 4.
  Del `/code-review high` de 5.4 (#4).
- **(5.4, aceptado)** Una sola fila imposible por el esquema (`attempt_started_at` nulo, rol fuera del `CHECK`) deja
  **toda** la cola en `unavailable` (`invalid_row`) en vez de marcar esa fila como ERROR: falla cerrado (la UI vuelve
  al filtro por historial) y lo impiden `NOT NULL`/`CHECK`. El `Promise.race` con tope sigue duplicado en forma con
  `writeAuditEvent` (semántica distinta: aquí abandona la conexión). Del `/code-review high` de 5.4 (#5, #6).
- **(5.5, para 5.9)** La caché de `sessionStorage` del cliente (`consultationQueueCache.ts`) guarda las filas **con**
  `queueState` y las vuelve a mostrar tras un error de red: un estado viejo se vería como actual, y `since`/
  `editing.until` vuelven como texto (`rowReviver` solo revive `createdAt`). Hoy la UI no lee `queueState`; 5.9 ya
  pide no rehidratarlo como autoritativo. Del `/code-review high` de 5.5 (#1).
- **(5.5, para 5.7)** Los tipos del cliente no conocen los campos nuevos (`QueueMeta` sin `queueState`/`serverNow`,
  `ConsultationQueueRow` sin `queueState`): 5.7 los añade al consumirlos. Del `/code-review high` de 5.5 (#6).
- **(5.5, aceptado)** El cruce corre en **cada** petición (también en hit de caché, por diseño §9.2-D) y no se agrupa
  entre sondeos concurrentes: cada uno toma una de las 5 conexiones del pool hasta 5 s (lectura, `statement_timeout`
  en el servidor). Con 3–4 puestos ≈ 9–12 lecturas/min de milisegundos. Si la BD se pone lenta, las emisiones compiten
  por conexión; medir antes de añadir *single-flight* (el `mine` depende del puesto). La pantalla `settings/mapping`
  también lo dispara al cargar (solo usa `rows`): una lectura de más por visita, aceptada para no tocarla. Una fila
  imposible deja toda la cola en `unavailable` (igual que `invalid_row` de 5.4: falla cerrado). `X-Device-Id` en
  mayúsculas se descarta, no se normaliza: 5.6 responde 400 a ese id, así que nunca hay un bloqueo suyo que
  reconocer. Del `/code-review high` de 5.5 (#2, #3, #4, #5).
- **(5.6, aceptado)** `editLockStore.bounded` repite la forma del tope de `queueStateStore.runCross` (carrera +
  conexión tardía devuelta + `ROLLBACK`/destruir) y `isRole`/`toDate`; difieren en el re-armado por sentencia (5.6) y
  en `READ ONLY`. Extraer un `runBoundedTransaction` compartido toca 5.4 y sus tests de secuencia de sentencias: fuera
  de alcance. Un arreglo en uno no llega al otro. Del `/code-review high` de 5.6 (#5).
- **(5.6, aceptado)** La poda (bloqueos muertos hace > 1 h) corre en **cada** latido y recorre la tabla entera (sin
  índice en `editing_until`). La tabla tiene a lo sumo unas pocas filas vivas (duran segundos) más las del día sin
  podar; con `SKIP LOCKED` no espera a nadie. Mover la poda al cron de reconciliación si la tabla creciera. Del
  `/code-review high` de 5.6 (#6).
- **(11.1, para 11.12) — Hecho en 11.12** (empleado: solo `stamp_requested IS TRUE`; admin fuerza). Tras el backfill, las 4 filas de sandbox quedan `document_kind = 'invoice'` con
  `stamp_requested` NULL; la puerta del botón de §10.2-G («`stamp_requested` **o** `document_kind` conocido») las
  admite, y cada pulsación gasta 1 GET de Siigo sobre un documento cuyo `Draft` es final (caso 1 de §10.1-B). §10.2-B
  lo quiere así («el admin puede forzar»), pero el botón es para cualquier sesión. 11.12 debe decidir: exigir
  `stamp_requested IS TRUE` o NC (`document_kind` ≠ `invoice`) para empleado, y dejar el forzado solo a admin. Del
  `/code-review high` de 11.1 (#3).
- **(11.1, para 11.6) — Hecho en 11.6.** `DOCUMENT_KINDS` del test de forma es una lista literal porque aún no existe el tipo TS; 11.6 la
  convierte en `Record<DocumentKind, true>` (patrón de `invoiceClaimsSchema.test.ts`) para que `tsc` detecte la deriva.
- **(11.1, descartado)** NC parcial sin claim (#5): no se clasifica por el texto «Nota crédito parcial (NC Provet #N)
  sobre <id>» porque `<id>` puede ser literalmente `null` (`siigoInvoiceId: string | null`) y en producción hay 0 NC
  (medido §10.1-B). Índice no reemplazable al re-correr (#9): mismo patrón que T5/T6; un cambio de definición va en un
  SQL nuevo. `dian_check_count smallint` (#10): desborda tras 32.767 consultas de un documento (≈ 22 días pulsando cada
  60 s); 11.7 debe incrementar con `LEAST(dian_check_count + 1, 32767)`. Helpers duplicados en los 3 tests de forma
  SQL (#8): extraerlos toca tests de T5/T6, fuera de alcance.

- **(T5 pre-merge, `/code-review high` 2026-10-06) Corregido:** tras emitir con éxito, la fila seguía como PENDIENTE y
  facturable hasta el siguiente sondeo (5.9 retiró `setRowStatus` y `partitionQueueRows` ignora el historial local con
  estado de servidor `ok`). Un segundo clic llegaba al claim y daba un 409 de una consulta ya facturada. `handleSubmit`
  ahora pide `handleRefresh()` tras el éxito (se descartó filtrar por historial local: ocultaría las consultas anuladas
  y re-facturables, B7). `page.tsx`.
- **(T5, abierto, bajo)** `editLockController.ts`: (1) un `acquire` en vuelo que resuelve `held` tras `close()` envía un
  `DELETE` del mismo puesto y consulta y puede borrar el bloqueo que un drawer reabierto acaba de tomar (también en el
  doble montaje de StrictMode); (2) «Entendido» solo oculta el aviso `lost`/`unknown` hasta el siguiente latido
  (30 s); (3) `pagehide` suelta el bloqueo y no hay re-adquisición en `pageshow` si la página vuelve del bfcache con el
  drawer abierto. El bloqueo solo avisa: ninguno afecta a la emisión.
- **(T5, abierto, bajo)** `ConsultationQueue.tsx:237`: el título del botón en `EN_EDICION` oculta los avisos de
  `totalMismatch` / `hasCreditNote`. Duplicación: `canBillState` (`queueStateWire.ts`) copia `canBill`
  (`queueState.ts`); `editLockStore.bounded()` copia el patrón de `queueStateStore.runCross` (y `toDate`, `isRole`);
  cada latido son ~6 viajes a la BD con un pool de 5; `consultationQueueCache` persiste `queueState` y lo descarta al
  leer. Mensaje del `pending` huérfano («la revisión automática está en curso»): cierto para cerrar el claim si el
  documento existe, pero con `RECONCILE_AUTO_RELEASE` apagada no se libera solo si está ausente.
- **(11.4, abierto, bajo)** `decideDianTransition` no recibe el CUFE guardado: una lectura `Accepted` con un CUFE
  distinto sobre una fila `Accepted` da `already_accepted` sin anomalía (hallazgo #6 del `/code-review high`). No
  aplicado: una fila `Accepted` nunca es candidata (lease y botón filtran `Draft`/`Rejected`, §10.2-E/G); solo se
  vería en una carrera, que el guard `status = $prev` de 11.7 ya resuelve. Reabrir si un flujo llega a consultar
  filas `Accepted`.
- **(11.7, aceptado — duplicación)** `asDate` (`Date | string` → `Date`) queda con 5 copias locales
  (`claimReconciliationStore`, `creditNoteClaims`, `claimReconcileStatus`, `invoiceHistoryRepair`, `dianStatusStore`) y
  el recorte «N code points + caracteres de control» con 2 (`dianStatus.ts` privado, `dianStatusStore.ts`; el primero
  conserva `\n`, el segundo lo blanquea en `dian_status_raw`). Extraerlos toca 4 módulos fuera de 11.7. Del
  `/code-review high` de 11.7 (#4, #6).
- **(11.9, abierto — decisión de Jean pendiente desde 4.9)** NC total devuelta `Draft` en el POST y luego **rechazada**
  por la DIAN: `buildAnnulmentHistory` ya marcó el original `Annulled` (salvo `Rejected`) y 11.9 no lo revierte
  (`Annulled` nunca se toca, regla T4). Queda NC `Rejected` + original `Annulled` + claim `annulling` («la factura sigue
  vigente»). Seguro en lo fiscal (el claim bloquea), engañoso en el historial. Es el abierto (4.9) «Historial y claim
  discrepan»; la salida es alinear el historial a «solo `Accepted` anula». Del `/code-review high` de 11.9 (#3).
  **Decidido (Jean, 2026-10-06) → 11.9a. Cerrado en 11.9a.**
- **(11.9, aceptado)** Tope que falla (`cap_exceeded`/`cap_unproven`): nada se escribe y la fila se re-lee en su
  calendario (`Rejected`: 1 GET/día durante 30 días; `Draft`: hasta 72 h), con un `dian.refresh` `uncertain` por
  lectura; luego sale del lease y la NC aceptada queda `Draft`/`Rejected` en local con el claim sin cerrar. Lo resuelve
  un admin (Emisiones Bloqueadas). Es el «sin cambio» de §10.2-E. Reabrir si el total de la factura llega a guardarse
  (con él, `cap_unproven` desaparece). Del `/code-review high` de 11.9 (#4). **Para 11.13:** el panel «Estado DIAN»
  lista las anomalías `dian.refresh` (`cap_exceeded`, `cap_unproven`, `claim_unchanged`); `cap_exceeded` = crédito ya
  aceptado por la DIAN por encima de la factura → contadora.
- **(11.9, abierto — riesgo de 4.10 sin cambio)** NC parcial `rejected` **liberada** por un admin y luego aceptada tras
  el reenvío en Siigo Nube: 11.9 no encuentra claim (`claim_unchanged`, anomalía) y ese crédito no cuenta en ningún
  tope → otra NC parcial podría acreditar de más. Es el riesgo (a) de §H (4.10) «`rejected` fuera del tope»; 11.9 solo
  lo hace visible en `audit_events`. Del `/code-review high` de 11.9 (#5). **Decidido (Jean, 2026-10-06) → 11.9b**
  (claims con NC devuelta y no aceptada dejan de ser liberables). **Cerrado en 11.9b.**
- **(11.9, descartados)** #8 doble `decideDianTransition` (pura, mismas entradas por construcción); #9 la suma del tope
  en una consulta aparte de los `FOR UPDATE` (lo pedía 11.9: «exponer el cálculo del tope con `client`»; 1 consulta);
  #10 sin `/stamp/errors` para NC (no documentado para NC, §10.1-C).
- **(11.9a, abierto — ventana del refresco)** Con «solo `Accepted` anula», el original de una NC no aceptada al
  escribirse solo se anula si 11.9 la lee `Accepted` **dentro del lease**: `Draft` < 72 h desde `emitted_at`,
  `Rejected` < 30 d desde el cambio de estado (`dianStatusStore.ts` DUE). Aceptada después (p. ej. reenviada desde
  Siigo Nube a las 5 semanas) → original `Accepted` + NC `Draft`/`Rejected` + claim `annulling` para siempre, aunque la
  DIAN la anuló. Coherente entre historial y claim (los dos dicen «vigente»), pero falso frente a la DIAN; antes de
  11.9a el `Draft` se anulaba al instante (y mal si luego se rechazaba). Mismo límite que ya tenía el claim con 11.9
  (§H «Tope que falla»). Agravante: el reconciliador T6 escribe la NC con `emitted_at = claim.attemptStartedAt`, así
  que una NC `Draft` encontrada > 72 h después del intento nace fuera del lease. Salida posible: re-lectura sin plazo
  para filas `credit_note` cuyo claim siga `annulling`, o que T6 use `now()` para la NC. **Para 11.13:** listar en el
  panel «Estado DIAN» las NC `credit_note` fuera de lease con claim `annulling`. Del `/code-review high` de 11.9a (#1, #2).
- **(11.9a, aceptado)** Reparación 4.7 de una anulación: solo corre con claim `annulled` (que por 4.9 prueba NC
  `Accepted`), pero aplica la regla al `stamp.status` que devuelve `GET /v1/credit-notes/{id}`; sin `stamp` → `Draft` →
  el original queda `Accepted` junto a una consulta ya re-facturable. Requiere un detalle sin `stamp` para una NC que el
  POST vio `Accepted` (no observado; `credit_note_claims` = 0 y ninguna fila `credit_note` en producción). Se respeta
  «sin tocar su código» del plan; arreglo si aparece: con claim `annulled`, tratar la NC como `Accepted`. Del
  `/code-review high` de 11.9a (#3).
- **(11.9a, descartado)** #7 dos predicados de «solo `Accepted`» (`creditNoteVoidsInvoice` sobre el texto crudo en
  `invoiceClaims.ts`, `=== "Accepted"` sobre el estado mapeado en `invoiceHistory.ts`): equivalentes por construcción
  (`mapSiigoInvoiceStatus` es una lista blanca exacta, sin normalizar). Unificarlos obliga a importar un servicio con
  `pg` desde un mapper que usa `page.tsx` (bundle del cliente) o a mover el predicado en 4 módulos fuera de 11.9a.
- **(11.9, nota)** `invoiceHistoryRepair.ts:384` conserva su propia copia del `UPDATE … 'Annulled'` (11.9 solo unificó
  `writeAnnulmentRows` y el cierre tardío). El registro R no tiene filas de 11.2/11.3/11.5/11.6/11.8 (preexistente).
- **(11.9b, aceptado — consecuencia del plan)** Un claim con NC devuelta y no aceptada ya no tiene salida desde la
  app si la DIAN pass no lo cierra: NC **abandonada** en Siigo Nube; NC aceptada **fuera del lease** (`Draft` > 72 h,
  `Rejected` > 30 d, §H 11.9a «ventana del refresco»); o NC parcial aceptada con el tope fallido (`cap_unproven`/
  `cap_exceeded`, §H 11.9 «Tope que falla», cuyo «lo resuelve un admin» ya no vale para `rejected` —ni valía para
  `unknown` con documento desde 4.10—). NC total → `annulling` (factura vigente, no se re-anula desde la app); NC
  parcial → `rejected` (no cuenta en el tope; esa NC de Provet no se re-emite). Salida: anular en Siigo Nube
  (respuesta 7 de §10.5) y, para reabrir, una acción admin nueva «devolver a emitida» (no destructiva) → **ABIERTO**,
  fuera de 11.9b. Del `/code-review high` de 11.9b (#1, #2). **Para 11.13:** el panel «Estado DIAN» debería listar
  estos claims (`annulling` con motivo y `rejected` con documento fuera de lease).
- **(11.13, abierto, bajo — `dian_pending` no se ve en la cola)** El plan pone el `reason` en FACTURADO y
  `partitionQueueRows` oculta toda fila FACTURADO (§9.5-4): la recepción no ve «pendiente de la DIAN» en la cola; solo
  cuenta en «N facturadas ocultas». Lo visible está en el panel «Estado DIAN» (admin) y en el historial (11.11). Salida
  si Jean lo quiere en la cola: listar FACTURADO con `reason` ≠ null (cambia §9.5-4) o un contador aparte. Del
  `/code-review high` de 11.13 (#7).
- **(11.12, abierto, bajo — sin tope global de Siigo en el botón)** El límite es por fila (60 s), no global: una
  sesión puede pulsar N filas (o un script, N ids) → hasta 2 GET por fila y minuto fuera del tope por pasada de
  §10.1-E; y un GET fallido devuelve el lease (necesario para no perder el punto del calendario), así que durante una
  caída de Siigo cada clic vuelve a llamar. Radio: solo filas `Draft`/`Rejected` con envío pedido (pocas) y sesión
  válida; Siigo corta con 429 y el lector lo trata como fallo. Salida si se mide presión: un contador global por
  minuto (patrón `reconcileThrottle.ts`) o no devolver el lease en el camino manual. Del `/code-review high` de 11.12 (#2).
- **(11.12, descartado)** Los clics manuales suman `dian.refresh` y `dian_check_count` (#9): ambos registran
  lecturas reales; una anomalía de NC vista en un clic es la misma anomalía (su conteo «veces» es correcto). El
  tope de 5 × 200 eventos del panel (11.13) ya avisa cuando no cubre los 30 días.
- **(11.13, aceptado)** Anomalías de NC: la ruta de auditoría no filtra por `code`, así que el panel lee hasta 1.000
  eventos `dian.refresh` de 30 días y avisa hasta dónde llegó. Una anomalía abierta se repite en cada lectura mientras
  la fila sigue en lease; una vieja fuera de lease puede quedar fuera de la ventana. Arreglo si molesta: filtro `code`
  en `GET /api/audit-events`.
- **(11.4, abierto, bajo — test intermitente ajeno)** `src/services/queueStateStore.test.ts` «runs in a read-only
  transaction bounded on the server by what is left of the 5 s» falló 1 de 3 corridas de la suite completa (pasa
  4/4 aislado y en el commit base): `fixedDeadline(1_200)` usa el reloj real y bajo carga queda `statement_timeout`
  < 1200. Arreglo probable: reloj falso o tolerancia en el test. No se toca en 11.4.
- **(11.10, abierto — NC parcial sin guard DIAN)** Del `/code-review high` de 11.10 (#2). La regla «solo contra un
  original `Accepted`» queda solo en la anulación total. `partial-credit-notes/route.ts` no lee la factura en Siigo
  (arma la NC desde Provet) y `acquireCreditNoteClaim` solo exige el claim `emitted`: una NC parcial contra un original
  `Draft`/`Rejected` sale con `stamp.send = true` y no acredita nada en la DIAN. Cerrarlo cuesta un `GET
  /v1/invoices/{id}` antes del claim (peso Siigo y tiempo de la ruta) o leer el `stamp` del historial (`invoices`),
  que puede estar desfasado. Fuera de 11.10 (spec: solo `credit-notes`); decisión de Jean.
- **(T9 plan, abierto — el servidor confía en el `customer` del navegador)** C-12 rehace el total desde Provet
  (`invoices/route.ts:365`), pero el bloque `customer` del payload lo arma el navegador (`buildEmissionPayload`,
  `consultationQueue.ts:418-434`) y el servidor solo aplica `siigoCustomerSchema`. Una sesión válida puede emitir a
  nombre de cualquier identificación bien formada. T9 lo mitiga (9.5: tipo, formato y DV en el servidor); reconstruir
  el cliente en el servidor desde `/client/` (y confirmar los cambios del drawer contra Provet) queda fuera de T9;
  decisión de Jean.
- **(9.12, cerrado el mismo día) Código de 9.10 sin revisión ni registro.** Entró en `cd08596` («docs: record Provet
  support's answer…»); `/code-review high` hecha después, 7 de 10 hallazgos aplicados (ver 9.10).
- **(9.12, abierto, bajo) Códigos de error de T9 sin emisor.** `bad_dv`/`ambiguous_nit`/`unsupported_id_type` en
  `errorTranslator.ts` sin productor (la ruta devuelve `invalid_payload`). El formulario estricto bloquea antes con
  mensaje por campo.
- **(9.10 review #3, abierto — decisión de Jean) Dirección y ciudad obligatorias también para terceros existentes.**
  Siigo las ignora (rama X) pero la app no sabe si el tercero existe sin un `GET` por emisión. Un cliente de una ciudad
  fuera de la lista de 3 sale con la ciudad por defecto; ampliar la lista es cambio de código con fuente DIVIPOLA.
- **(9.6, abierto — `/code-review high` #1) Clave de caché de la cola sin subir.** `consultationQueueCache.ts` pide subir
  `v3` al añadir un campo en el que confíe la UI; 9.6 no la sube porque su aceptación exige que las filas en caché sin
  `customer` sigan funcionando, y sin `customer` se emite **como antes de 9.6** (no como «comprobado»). Riesgo acotado
  a una pestaña abierta antes del despliegue cuyo primer sondeo falle: una empresa sale como `Person` (B1). Subir la
  clave lo cierra a costa de mostrar mocks si ese sondeo falla.
- **(9.6, **cerrado en 9.7**) Una edición del nombre pierde la partición de Provet** (#3): hasta que el drawer tenga campos
  de nombre y apellidos separados, corregir una tilde vuelve a partir por el último espacio (B5 para nombres editados).
- **(9.6, **cerrado en 9.7** — toggle; el cruce con el tipo sigue sin bloquear) Persona/Empresa sin control en el drawer** (#5) y sin cruce con el tipo de documento:
  `Company` + CC/CE/TI… pasa (lo dejó 9.5 para 9.6). **No se bloquea**: la doc de Siigo no liga `person_type` con
  `id_type` (§1B, pregunta 1); el toggle de 9.7 da la salida. Ninguna empresa medida en Provet.
- **(9.6, **cerrado en 9.11**) `IncompleteCustomerNameError` sin rama en `errorTranslator`** (#4): el mensaje útil sale
  solo en el detalle del aviso genérico.
- **(9.6, abierto, bajo) `customer_type` 1–4 sugiere NIT con `id_number`** si no hay `vat_number` (#7): misma regla que
  ya tenía la razón social; es una sugerencia que la recepcionista confirma y el DV estricto la frena si no cuadra.

- ~~**(plan T10, abierto) NC parcial sin guard de ítems.**~~ **Cerrado en 10.23.** `buildPartialPayloadFromQueueItem` arma en el navegador los
  ítems de la NC parcial con el mismo mapeo que la factura (`page.tsx:351-358`); el guard de código e impuestos de
  10.12 solo cubre `POST /api/invoices`. Salida: reutilizar `payloadItemGuard.ts` en `partial-credit-notes/route.ts`.
- ~~**(10.12, abierto, 🟠) Consulta con regalo ⇒ 400 `total_mismatch` en la ruta.**~~ **Cerrado en 10.22.** H-18 emite la línea de obsequio con
  `price: 0` + `tax_base` (sin `taxed_price`, que es `positive()`), y `assertPayloadMatchesProvetTotal`
  (`invoices/route.ts`) rechaza **cualquier** línea sin `taxed_price` («trae líneas con `price`…»). Leído en el código,
  no reproducido con un payload real del drawer. Medido en el tenant demo: 10 consultas con fila `sum_total: 0` (H-18).
  Salida: contar las líneas de regalo como 0 en el cuadre (siguen sin mover el total) en vez de rechazarlas.
- ~~**(10.12, abierto) El guard de ítems valida por conjunto de códigos, no por línea↔ítem de Provet.**~~ **Cerrado en 10.25**
  para la factura (la NC parcial sigue abierta, ver la entrada 10.23). Texto original: Un POST directo
  puede facturar la línea de un producto gravado con el código (e impuestos) de otro producto mapeado exento: el total
  cuadra y el guard pasa. Cerrarlo exige ligar cada línea a su ítem de Provet (filas de `/invoicerow/` que la ruta ya
  sabe leer, o el id de Provet en el payload) y comparar con `provetCode → producto` del mapeo.
- **(10.12, abierto, despliegue) Tras desplegar 10.12, toda emisión da 400 hasta que un administrador abra Ajustes →
  Mapeo, pulse Sincronizar y Guardar** (mapeos previos a 10.11 sin instantánea). Hacerlo en el mismo despliegue.
- **(10.12, abierto, bajo)** El guard corre tras 2–4 lecturas de Provet (podría ir antes, con una consulta a BD); y un
  reintento con el payload viejo de una consulta ya reclamada, si el mapeo cambió, recibe el 400 del guard en vez del
  409 `consultation_already_claimed` (el 400 dice «no se envió nada», cierto; el claim sigue protegiendo).
- **(plan T10, **cerrado en 10.24**) La NC total reintenta `requests_limit` desde el navegador** (`page.tsx:313`, 5× la misma clave).
  10.9 solo lo quita de la emisión de factura; si 10.7 se extiende a `credit-notes/route.ts`, quitarlo también aquí.
- **(10.7, abierto, 🟠 hasta 10.9) No desplegar 10.7 sin 10.9.** El servidor ya hace hasta 3 POST ante 429 (≤ ~220 s) y
  el navegador sigue reintentando `requests_limit` 5× (`page.tsx:402`): un clic puede llegar a ~18 POST contra un cupo
  agotado y varios minutos de espera. 10.9 lo cierra.
- **(10.7, abierto, bajo) Helper de 10.6:** `Retry-After` > 10 s cae a 1–4 s de backoff (reintento casi seguro a otro
  429; `provetApi.ts` falla rápido en ese caso) y `Retry-After: 0` gasta una espera en 0 ms. Ningún `Retry-After` de
  Siigo medido: decidir cuando se vea uno. Además duplica el parser de `provetApi.ts` (`retryDelayMs`).
- **(10.7, abierto, bajo) Una espera reduce el margen del reintento por 500.** Un 500 tras un 429 esperado se reconcilia
  igual, pero el segundo POST (exige 120 s + reserva) cabe menos: más casos acaban en `emission_time_budget_exhausted`
  con claim `unknown` donde antes el 429 liberaba. Fail-closed correcto; anotado por si se observa en producción.
- **(10.7, **cerrado en 10.24**) NC total y parcial sin espera ante 429 en el servidor** (`credit-notes`, `partial-credit-notes`):
  si se extiende, mover `submitWithRateLimitWait` junto a los `submit*` de `siigoApi.ts` con la función como parámetro.
- **(10.13, abierto, 🟡) NC de una factura emitida sin contacto.** Desde 10.13 una factura sin contactos (solo por POST
  directo: el formulario exige correo) se timbra con `mail.send: false`; su NC (total o parcial) sigue con
  `mail.send: true` (`CREDIT_NOTE_CUSTOMER_HAS_CONTACT`) ⇒ si Siigo exige contactos, `customer_settings` (4xx, nada
  creado) bloquea la anulación hasta crear el contacto en Siigo Nube. Cierre posible: leer `form_snapshot.email` de la
  fila `invoices` en `credit-notes/route.ts` y del historial en `creditNoteQueueView.ts` (opción descartada en 10.13
  por alcance).
- **(10.13, abierto, 🟡) Rama X y `mail.send`.** El contacto que mira el guard es el del payload; un tercero **existente**
  en Siigo ignora el cuerpo (`EVIDENCIA_APIS.md` §1.14): con contactos en el payload y ninguno en Siigo ⇒
  `customer_settings` tras el claim (ya traducido, liberado como 4xx); con contactos en Siigo y sin correo en Provet ⇒
  `mail.send: false` y el cliente no recibe la factura (solo POST directo). Igual que §12.4.
- **(10.13, abierto, bajo) NC parcial sin chequeo de `mail.send` en el servidor.** `partial-credit-notes/route.ts:151`
  fuerza `stamp.send: true` pero pasa el `mail.send` del navegador; `siigoCreditNoteSchema` no tiene refine. Con
  `stamp` forzado `mail ⇒ stamp` se cumple siempre; un `mail.send: false` del navegador solo omite el correo.
- **(10.13, abierto, bajo) `toCreditNotePayload` (`creditNote.ts:200`) sin llamadores en `src/`** (solo tests) y con
  `mail: { send: true }` literal fuera de `mailSendFor`. Borrar con sus tests.
- **(10.13, despliegue) Bundle viejo en sandbox ⇒ 400.** Una pestaña abierta antes del despliegue envía
  `stamp:false + mail:true` en sandbox ⇒ `invalid_payload` hasta recargar. Producción no se afecta.
- **(10.14, abierto, 🟡) El navegador no se corrige solo ante `emission_mode_mismatch`.** `useEmissionOptions` expone
  `refreshMode()` (`useEmissionOptions.ts:68`), pero `page.tsx` no lo llama al recibir el 400: cada reintento sin
  recargar vuelve a fallar. Cierre: en `handleSubmit`, ante ese código, `await options.refreshMode()` y reconstruir el
  payload (o pedir confirmación del modo nuevo antes de reemitir).
- **(10.14, abierto, bajo) Lector de `credentials_config` triplicado.** `emissionModeStore.readCredentialsConfig`
  (guard), `GET /api/emission-mode` (`emission-mode/route.ts:27`, `row.updated_at.toISOString()` sin guardia ⇒ 500 si
  el driver devolviera texto, donde el guard lo acepta) y `claimReconciler.readSiigoRequestCap` (`:115`, solo `mode`,
  ilegible ⇒ sandbox, a propósito: es un tope, no una emisión). Unificar GET con el store; el reconciliador puede usar
  `storedEmissionMode`.
- **(10.14, abierto, bajo) Lecturas de BD previas al claim sin deadline.** La de `credentials_config` (nueva) y la de
  `catalog_mapping` (10.12) no consumen `deadline`: una conexión colgada agota la función sin 503. Igual que el resto de
  queries del pool.
- **(10.14, abierto, bajo) Dos idas a BD antes del claim** (`credentials_config` antes de Provet, `catalog_mapping`
  después). Unirlas obliga a mover la de `catalog_mapping` antes de Provet; no se hizo para no tocar 10.12.
- **(10.14, despliegue) Pestaña con modo viejo ⇒ 400.** Tras desplegar, una pestaña que no confirmó el modo del
  servidor (`cached_production` con la API caída) o que lo cargó antes de que un admin lo cambiara recibe 400 hasta
  recargar. Es el comportamiento buscado.
- **(10.16, abierto, medio) `already_exists` no siempre prueba que el documento existe.** La sonda recibió 400
  `already_exists: The number already exists: -1 [number]` sin crear nada (comprobante con consecutivo roto).
  `API_SIIGO_REFERENCIA_COMPLETA.md:1171` y la app lo leen como «ya creado». **Decidido en 10.21: se deja** (falla
  cerrado; el claim queda `unknown` y lo resuelve T6). Reabrir si se mide otra respuesta `already_exists` con `[number]` −1.
- **(10.16, CERRADO en 10.26, bajo) `siigoRounding.ts` codifica la fórmula documentada, refutada por la sonda** (Siigo calcula
  el IVA sobre la base de 6 decimales, no redondeada). Sin llamadores. **Borrado en 10.26** (archivo + test) en
  microtarea propia; corregirlo con dos vectores fijaría una hipótesis.
- **(10.22, abierto, 🟠) Una factura con regalo no se puede anular ni abonar.** `siigoInvoiceSourceSchema`
  (`creditNoteFromSiigo.ts`) y el ítem de NC (`creditNote.ts`) exigen `price` positivo: el `GET` de una factura con obsequio
  (`price: 0`) da `CreditNoteSourceUnverifiedError`, y aun pasando el parseo `assertLineArithmetic` fallaría (base del
  impuesto = `tax_base` ≠ qty × 0). En la NC parcial, una fila de Provet de 0 da `taxed_price: 0` (`partialCreditNote.ts`), que
  el esquema rechaza. Desde 10.22 esas facturas sí se emiten: decidir cómo se representa el obsequio en la NC antes de la
  primera anulación real (forma de la respuesta de Siigo para un ítem de obsequio **no observada**).
- **(10.22, abierto, 🟡) El servidor no liga la línea de regalo a una fila de Provet ni verifica su `tax_base`.** **10.25 cierra
  la mitad «obsequios inexistentes»** (cada regalo exige una fila de Provet con `sum_total` 0); el `tax_base` sigue sin
  verificarse (el servidor no tiene el precio de lista del catálogo de Siigo). Texto original: Un POST
  directo puede añadir obsequios inexistentes en Provet (código mapeado, `price: 0`, `taxpayer: "Company"`) o un `tax_base`
  arbitrario (el mapper lo toma del precio de lista del producto, `resolveGiftTaxBase`); el cuadre y `checkPayloadItems` pasan.
  Misma causa raíz que «(10.12) El guard de ítems valida por conjunto de códigos»: se cierra con la misma ligadura línea↔fila.
- **(10.22, abierto, 🟡) «El regalo no mueve el total de Siigo» no está medido.** §3.8 es [DOC] y no dice si Siigo suma el
  IVA del obsequio (`tax_base` × tarifa, `taxpayer: "Company"`) al `total`. Si lo sumara, `payments` ≠ `total` ⇒ 400
  `invalid_total_payments` (sin documento creado; falla cerrado). Candidato a un caso más de la sonda 10.27.
- **(10.23, abierto, 🟠) La NC parcial también valida por conjunto de códigos, no por línea↔ítem de Provet.** Un POST
  directo puede abonar la línea de un producto gravado con el código (e impuestos, `[]`) de otro producto mapeado exento: los
  dos pares están en la instantánea y cantidades/importes cuadran con Provet ⇒ NC sin reverso de IVA. La ruta ya tiene
  `analysis.lines[i].itemCode` tras leer Provet: el cruce es barato. 10.25 lo planea **solo para la factura**: ampliarla a la
  NC parcial o abrir microtarea hermana.
- **(10.23, abierto, 🟡) La NC parcial se compara con el mapeo actual, no con lo que llevó la factura original.** (a) Una
  factura con una línea sin mapear (emitida antes de 10.10) no admite NC parcial: 400 `unmapped_item` hasta mapear el ítem,
  y entonces la NC abona un producto que la factura no tenía. (b) Si el ítem se remapea de un producto gravado a uno exento
  tras facturar, la NC sale con el nuevo y pasa el guard. Lo correcto sería copiar código e impuestos de la línea de la
  factura en Siigo (como la anulación total, `creditNoteFromSiigoInvoice`). Sin emisiones de producción aún (P-1).
- **(10.23, abierto, bajo) El drawer de NC parcial no bloquea antes de enviar una línea sin mapear.** `toPartialCreditNotePayload`
  (`partialCreditNote.ts:278-280`) sigue cayendo al código de Provet sin `taxes` y su comentario («this one does not yet») ya
  es falso: el servidor lo rechaza. Falta el equivalente de `UnmappedItemError` (10.10) en el navegador; hoy el usuario ve el
  400 tras pulsar Emitir.
- **(10.23, abierto, bajo) `readItemMapping` (NC parcial) duplica la rama `items` de `readCatalogMapping` (factura).** Mismo
  SQL, mismo `safeParse`, misma regla «ilegible ⇒ `null`». Un archivo de ruta no puede exportar nombres arbitrarios: moverla
  a un servicio compartido (tocaría `invoices/route.ts`).
- **(10.24, abierto, 🟡) La NC parcial reintenta un 429 con clave nueva y sin reconciliación.** Si el supuesto «429 = nada
  creado» falla (p. ej. un gateway responde 429 tras registrar la NC), el reintento crea una segunda NC parcial y nadie lo
  detecta (la ruta no reconcilia: cruzar por factura sería adivinar). Factura y NC total sí lo detectarían. Medir un 429 real
  de Siigo antes de producción o reconciliar por número/valor.
- **(10.24, abierto, bajo) La anulación ya no reintenta en el navegador un 429 que el servidor no pudo esperar** (presupuesto
  agotado por las lecturas previas ⇒ 0 esperas). Mismo trade-off que la factura desde 10.9; el usuario reintenta a mano.
- **(10.24, abierto, bajo, preexistente) El primer POST de NC total y parcial no re-chequea `MIN_POST_TIMEOUT_MS` tras el
  claim** (`credit-notes/route.ts:280`, `partial-credit-notes/route.ts:207`): un bloqueo largo de la fila puede dejar un
  timeout mínimo o negativo ⇒ claim `unknown`/`annulling` por un POST que Siigo apenas vio.
- **(10.24, abierto, bajo) Reglas compartidas duplicadas.** `provablyCreatedNothing` y `MIN_POST_TIMEOUT_MS` siguen en las
  tres rutas; `sleep` tiene ~5 copias; el bucle 429 de POST (`siigoApi.ts`) y el de lecturas (`RateLimitWait`,
  `invoiceReconciliation.ts`) repiten el patrón `rateLimitWaitMs` + sleep + log.
- **(10.24, abierto, bajo) Test intermitente ajeno:** `queueStateStore.test.ts` «bounded on the server by what is left of
  the 5 s» falla ~1 de 4 ejecuciones (espera `statement_timeout = 1200` con un deadline de reloj real).
- **(10.25, abierto, bajo) Clave `ROW-<índice>` de una fila sin ítem ni `url`.** El navegador usa la posición de la fila en su
  lectura de la cola y el servidor en la suya; si Provet devolviera esas filas en otro orden, una emisión legítima recibe 400
  `item_taxes_mismatch` (falla cerrado). Requiere una fila sin `item` **y** con `url` ilegible: no observada (223/223 filas del
  tenant traen `url`).
- **(10.25, abierto, bajo) El cruce replica a mano la forma de línea del mapper** (`quantity: 1`, `round2(sum_total)`, regalo
  en 0, línea de respaldo). Lo vigila un test de contrato (`payloadLineBinding.contract.test.ts`: filas → cola → payload del
  navegador → cruce); la salida limpia es una función compartida «filas + mapeo ⇒ líneas» que usen navegador y servidor.
  Relevante para 10.27 (cantidad > 1, descuento).
- **(10.25, abierto, bajo) La descripción de la línea no se cruza.** Un POST directo puede cambiar el texto de una línea (no su
  código, impuestos ni importe). No es importe ni impuesto; el documento DIAN mostraría otro nombre.
- **(10.25, abierto, 🟡) Hermana para la NC parcial.** Mismo cruce para `partial-credit-notes/route.ts` (entrada 10.23 «La NC
  parcial también valida por conjunto de códigos»): no se hizo en 10.25 por alcance.
- **(8.1, abierto, bajo) Índice duplicado en `invoices`.** Producción tiene `idx_invoices_consultation` **e**
  `invoices_consultation_id_idx`, ambos btree sobre `(consultation_id)` (catálogo leído 2026-10-12): el segundo lo creó
  `SQL_T5_cola.sql` sin saber del primero (DDL fuera del repo, D10). Coste: escritura y espacio dobles, mínimos. Destino:
  `DROP INDEX` de uno en una tarea de mantenimiento con Jean.
- **(8.1, abierto, bajo) Reconstrucción local ≠ `pg_dump`.** El esquema de prueba de 8.1 salió del catálogo (columnas,
  restricciones, índices), no de un volcado: no incluye privilegios exactos ni versión 17. El volcado real lo tiene el
  artefacto de `backup.yml` (cifrado con `age`); 8.18 lo puede usar para probar en preview.
- **(8.5, abierto, bajo) Un timeout del almacén bloquea 1 minuto a quien comparta la clave inundada.** Fail-closed ante
  `lock_timeout`/`statement_timeout`/espera del pool (§13.3, 8.5): si un atacante inunda la fila de IP de la clínica
  necesitaría estar detrás de su NAT; inundando un email solo bloquea a esa persona (que ya quedaría bloqueada a los 5
  fallos); con el pool de una instancia saturado, esa instancia responde «Espere 1 minuto» a todos. Sin medir en Vercel.
- **(8.5/8.7, producción 2026-10-13, CORREGIDO) Todo login daba 500: `TypeError: a.get is not a function`.** `clientIpKey` llamaba a
  `ipAddress(await headers())` de `@vercel/functions@3.9.11`, que toma cualquier objeto con propiedad `headers` por un `Request`
  y lee `.headers.get`. El `ReadonlyHeaders` de Next (`HeadersAdapter`) tiene una propiedad `headers` interna (un objeto plano
  con `Proxy`), sin `get` ⇒ la excepción rompía el login **compartido y el de cada persona**. Los tests pasaban porque usaban
  `new Headers()`, que no la tiene. Ahora `clientIpKey` lee `headers.get("x-real-ip")` y un test de regresión usa el
  `HeadersAdapter` real de Next (medido: con `ipAddress()` lanza el mismo error; con el cambio, no). Lección: los dobles de
  tests de objetos de Next deben ser el objeto real. Otros usos de `ipAddress`: ninguno.
- **(8.16/8.17, lección, 2026-10-13) La revisión de T8 no incluyó una prueba de punta a punta con el servidor real, y por eso el 500 llegó a
  producción.** Tras el arreglo se hizo una (descartable, no está en el repo): `next build` + `next start` (producción), Postgres 16 local con TLS
  y CA propia (`db.ts` exige `SUPABASE_DB_CA_CERT`), el SQL del repo (T3, T5, T8) con tablas mínimas de relleno para `invoices`/`*_claims`/
  `login_rate_limits`, `scripts/usuarios.ts crear` bajo una TTY simulada, y Chromium (Playwright) contra `/login`. Medido: temporal ⇒ `/settings/password`
  y ir a `/` sin cambiarla vuelve ahí; cambiar la contraseña (3 campos) ⇒ `/`; entrar con la nueva ⇒ `/`; la temporal vieja ⇒ «incorrectos»; contraseña
  mala y correo desconocido ⇒ el mismo mensaje genérico; login compartido (hash 2^17) ⇒ `/`. **Candidato a microtarea:** convertir esto en un
  script/CI repetible (hoy `Gates` solo corre `tsc`, `vitest` y `build`). Residuo: el SQL local usó tablas de relleno, no el esquema real completo de producción.
- **(8.23, lección, 2026-10-13, CERRADO) Mocks que se filtran entre tests.** `vi.clearAllMocks()` conserva las implementaciones fijadas
  con `mockReturnValue`/`mockResolvedValue`; un `describe` que las cambia sin restaurarlas contamina a los siguientes y solo se nota con
  `--sequence.shuffle`. Y un test que compara un valor derivado de `Date.now()` real con igualdad exacta es intermitente bajo carga
  (`queueStateStore`). Candidato: correr la suite con `--sequence.shuffle` en `Gates`. No revisado: otros archivos con el mismo patrón
  (10 corridas con shuffle completas en verde, pero no es una auditoría).
- **(13.21, abierto) T13 se cerró sin 13.16 ni 13.17.** El tamaño de la respuesta del sondeo del historial en producción
  y la medición local de la CSP no se hicieron (§14.8). Destino: 13.16 👤 Jean; 13.17 microtarea suelta opcional.
- **(13.9/13.21, abierto) XML de factura sin evidencia positiva.** En sandbox ambos XML dan 400; el botón sigue activo para
  facturas `Accepted`. Se resuelve midiendo una factura aceptada por la DIAN en producción (lectura).
- **(13.21, abierto, bajo) El análisis de nonces de la CSP es de Next 14.2.35 y el proyecto está en 16.3.4.** No se
  re-midió (13.17); `'unsafe-inline'` en `script-src` se mantiene. Revisar si se quiere endurecer la política.
- **(13.2, abierto, bajo) Rama mock muerta en `buildInvoicePayloadFromQuickEdit`.** Desde 13.2 el único llamador de
  producción pasa `[], [], []`: la rama `consultation && client` (y el `hasCreditNote = consultation ? false : …`, que
  se salta C-18 si alguien vuelve a pasar consultas reales) solo la ejercen tests. `buildQuickEditDetail` y
  `buildConsultationQueue` quedan sin llamador de producción, y `QuickEditDetail.hasCreditNote` sigue opcional por
  ellos. Destino: refactor que quite los tres arreglos de la firma, haga `detail` obligatorio y `hasCreditNote`
  requerido, migrando los tests con fixtures (Opus: toca el payload de emisión). Hoy sin efecto: nada de producción
  entra por esa rama.
- **(M.1-1, cerrado en M.2a + M.2b) La cerca de §16.3-A por `idempotency_key` no separa un intento de su reintento.**
  `page.tsx:323-327` genera `idemKey` una vez y `retryWithBackoff` (`errorTranslator.ts:524-542`) reenvía el mismo
  `X-Idempotency-Key` en cada reintento; igual en la anulación (`page.tsx:236-239`). Secuencia: A (clave K) en vuelo,
  el navegador da A por fallido y reintenta A' (también K) tras un «Desbloquear» del admin ⇒ A' toma el claim; las
  escrituras tardías de A con `AND idempotency_key = K` siguen casando con el claim de A' ⇒ E8 sigue abierto. Destino:
  M.2a/M.2b cercan por la identidad del intento que ya usa el reconciliador (`attempt_started_at` en µs,
  `claimReconciliationStore.ts:55`) o por un token generado en el servidor, un mismo mecanismo para los tres flujos.
  Fuente: `/code-review high` de M.1; verificado en el código.
- **(M.1-2, abierto, 🟠) El panel de Emisiones Bloqueadas muestra la edad de `claimed_at`, no la del intento.**
  `InvoiceClaimsPanel.tsx:231` pinta «Bloqueada {formatClaimAge(c.claimedAt)}»; `acquireAnnulmentClaim` solo mueve
  `attempt_started_at`, así que una anulación de hace 1 min aparece «bloqueada» desde la emisión (días o semanas) y la
  instrucción provisional de R-M1 («no desbloquear un claim de menos de 10 min») no se puede seguir en anulaciones.
  Destino: M.3 (el rechazo por edad usa `attempt_started_at` y el panel debe mostrar esa misma edad). Mitigación
  hasta M.3 anotada en R-M1.
- **(M.2a-1, abierto, 🔴 hasta M.3) Fence miss sobre una fila BORRADA deja el documento sin claim.** Si el admin
  «Desbloquea» el intento A en vuelo y **nadie** retoma la consulta (o la retoma B, el reintento de A con la misma
  clave, y Siigo le responde 400 `documents_service` por clave repetida ⇒ B libera su propio claim), el éxito tardío
  de A no encuentra fila: `markClaimEmitted` devuelve `false`, se registra `claim.fence_miss` y la factura queda en
  Siigo **sin claim** ⇒ la consulta vuelve a ser facturable por la ruta (la cola la oculta por la fila de `invoices`,
  B9, pero un POST directo no). Igual con `markClaimUnknown`. **No es regresión:** antes de M.2a el `UPDATE` sin cerca
  tampoco encontraba fila. Arreglo posible: ante un miss con la fila ausente, `INSERT … ('emitted'|'unknown') ON
  CONFLICT DO NOTHING` con la clave del intento (el reconciliador resuelve el `unknown` por la marca). Destino: M.3 lo
  cierra por construcción (no se puede desbloquear un intento < 6 min y la función muere a los 300 s); reabrir si M.3
  cambia. Fuente: `/code-review high` de M.2a (#1, #2).
- **(M.2a-2, abierto, bajo) La expresión de µs del intento está en dos sitios.** `ATTEMPT_US` en `invoiceClaims.ts`
  (cerca de M.2a) y en `claimReconciliationStore.ts:55` (identidad del reconciliador); `EmissionAttempt` ≈
  `Pick<ClaimIdentity, …>`. Si una cambia (redondeo, columna), la ruta y el reconciliador dejan de coincidir.
  Destino: exportar una sola desde `invoiceClaims.ts` al hacer M.2b (que ya toca el mismo módulo). Fuente:
  `/code-review high` de M.2a (#5). **M.2b no lo hizo:** habría sido el 4.º archivo de código (`claimReconciliationStore.ts`);
  M.2b añadió un tercer sitio, `CLAIMED_US` en `creditNoteClaims.ts` (otra columna, misma fórmula). Destino nuevo: M.3
  (toca `invoiceClaims.ts` y ya lee la edad del intento) o microtarea suelta.
- **(M.2b-1, abierto, bajo) Falso `fence_miss` si el pase DIAN mueve el claim entre un COMMIT ambiguo y el fallback.**
  La rama idempotente de `closeCreditNoteClaim` exige el mismo estado y documento; `markAnnulmentUnconfirmed`, seguir en
  `annulling`. Si el COMMIT se aplicó pero el cliente vio error y, antes del fallback (ms), el pase DIAN pasó la NC parcial
  `unknown` → `resolved`/`rejected` o la anulación `annulling` → `annulled`, el fallback no casa y se registra un
  incidente falso. Dirección fail-loud, sin daño de datos (no se reescribe nada). Arreglo posible: tratar como propio
  cualquier estado con el mismo `siigo_credit_note_id`/`invoice_id` sin reescribirlo. Fuente: `/code-review high` de M.2b (#2).
- **(M.2b-2, abierto, bajo) `AnnulmentTarget = string | AnnulmentAttempt` deja la variante sin cerca a un id de
  distancia.** Un llamador nuevo que pase `attempt.consultationId` compila y cierra el `annulling` vigente, sea de quien
  sea (E8). Hoy solo el pase DIAN (`dianCreditNoteStore.ts`) y el reconciliador (`claimReconciler.ts`) usan el id
  suelto, ambos tras bloquear la fila y comprobar su identidad; la ruta no puede (`recordAnnulment` exige el intento).
  Arreglo: funciones sin cerca con nombre explícito (`…Locked`) o que esos llamadores pasen su identidad bloqueada.
  Toca 2 archivos fuera del alcance de M.2b. Fuente: `/code-review high` de M.2b (#3).
- **(M.3-1, abierto, medio) Desbloquear un `unknown` ambiguo borra el claim aunque quede una factura viva.** El mensaje
  del reconciliador pide «Anule la sobrante en Siigo Nube y luego libere este bloqueo»; tras anular la sobrante sigue
  existiendo UNA factura válida, pero el DELETE deja la consulta facturable otra vez ⇒ una tercera factura posible si
  recepción la emite. Lo correcto es cerrar el claim como `emitted` con la factura que queda. Requiere que el admin
  indique esa factura (dato que la app no puede deducir: el listado de Siigo sigue mostrando las anuladas, §H 6.5).
  Propuesta: acción de panel «Cerrar como facturada con la factura N» (Opus, ruta + mapper + panel). Hasta entonces:
  **tras desbloquear un ambiguo, no volver a facturar esa consulta** (instrucción a Jean/admin). Fuente: `/code-review
  high` de M.3 (#3).
- **(M.2b-3, abierto, bajo) `recordFenceMiss` está copiado en las 3 rutas de emisión** (`invoices`, `credit-notes`,
  `partial-credit-notes`), con diferencias (evento, `related_id`). Un cambio en la forma del evento o en el rol del actor
  se hace tres veces. Destino: helper en `withAudit.ts`/`auditLog.ts`. Fuente: `/code-review high` de M.2b (#4).
- **(M.6a-1, abierto, bajo) El cruce de estado está en dos rutas.** `GET /api/queue-state` repite el
  `crossQueueState`/`deviceIdOf` de `consultations/route.ts` (leer → `minAgeMinutesSetting` → `queueRowState` → log del
  fallo); un `route.ts` no puede exportar helpers a otro. Hoy coinciden salvo una rama inalcanzable (`serverNow` nulo
  solo sin ids, y la ruta nueva rechaza 0 ids). Arreglo: módulo `src/services/queueStateCross.ts` usado por las dos (los
  tests de la cola siguen mockeando `readQueueState`, que el módulo importaría). Habría sido el 4.º y 5.º archivo de
  código de M.6a. Fuente: `/code-review high` de M.6a (#1).
- **(M.6a-2, abierto, medio — para M.6b) El sondeo liviano comparte el pool de 5 conexiones con las rutas fiscales.**
  Cada `GET /api/queue-state` es una transacción de lectura (≤ 5 s, normalmente ms). Con 5 PCs a 5 s (fila abierta) +
  10 s (página) ≈ 1,5 req/s repartidas entre instancias. M.6b debe: **un solo sondeo por pestaña** (la fila abierta va
  dentro del de la página, no en otro), sin solaparse (`inFlight`), y pausa con la pestaña oculta. Si M.11 mide esperas de
  conexión en `/api/invoices`, bajar a 10 s o reservar conexiones. Fuente: `/code-review high` de M.6a (#3).
- **(M.10-1, abierto, bajo) Las suites `.pg` de servicios repiten su DDL.** `claimsConcurrency.pg.test.ts` (M.1) y
  `queueStateStore.pg.test.ts` (M.6a) crean a mano `invoice_claims`/`credit_note_claims`/`staff_users`/`audit_events`;
  M.10 dejó una sola definición en `src/test/pgRouteHarness.ts` (`createEmissionSchema`).
  Migrarlas al helper evita que una migración futura deje una copia vieja. Fuera de M.10 (tocar suites ya cerradas).
  Fuente: `/code-review high` de M.10 (#6).
