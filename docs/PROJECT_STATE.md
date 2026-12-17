# Current Project State: Provet Cloud ↔ Siigo Nube Integrator

## Overview
Internal web application (Middleware API + Operational Dashboard) designed to automate DIAN-approved electronic invoicing for a Colombian veterinary clinic, connecting Provet Cloud (PMS) with Siigo Nube (ERP)[cite: 1, 6].

---

## Technical & Design Specifications
- Requirements & Domain Rules: `docs/proyecto/PROJECT_REQUIREMENTS.md`[cite: 1, 3]
- Agent Execution Protocol & Governance: `docs/proyecto/AGENT_WORKFLOW_RULES.md` + `.claude/CLAUDE.md`
- Clinical UI/UX System Specification: `docs/proyecto/UI_UX_DESIGN_SPEC.md`[cite: 3, 7]

---

## Current Phase Roadmap
- [x] **Phase 1: Base Architecture & Mock Schemas**
  - [x] Setup Next.js/Node.js project with TypeScript & Zod strict validation.
  - [x] Create mock data schemas for Provet (`consultations`, `clients`, `patients`) and Siigo (`/products`, `/payment-types`, `/invoices`).
  - [x] Complete Next.js base scaffold (`next.config.js`, `tailwind.config.ts`, `postcss.config.js`, `app/layout.tsx`, `app/page.tsx`).
  - [x] Create typed mock fixtures for Provet and Siigo conforming 100% to Zod schemas.
- [x] **Phase 2: API Services & Pure Mappers**[cite: 3]
  - [x] Implement REST/OAuth adaptors for Provet and Siigo APIs[cite: 3, 10].
  - [x] Implement pure data mapping functions (`provetToSiigoInvoice`)[cite: 3].
- [x] **Phase 3: Interactive Web Dashboard**[cite: 3, 11]
  - [x] View pending & closed consultations from Provet[cite: 3, 6].
  - [x] Quick-edit modal (Identification/NIT, email, payment methods) and 1-Click Invoicing[cite: 3, 11].
  - [x] Invoice history, DIAN status badge (Accepted/Rejected), and PDF/XML download actions[cite: 3, 11].
    (`InvoiceHistory.tsx`, `StatusBadge.tsx`, `GET /api/invoice-history`, `GET /api/invoices/[id]/[format]`)
  - [x] Credit Notes / Invoice Annulment module[cite: 3, 11].
    (`CreditNoteModal.tsx`, `mappers/creditNote.ts`, `POST /api/credit-notes` — server-side only)
  - [x] Employee JWT authentication & login system[cite: 1, 3, 11].
- [x] **Phase 4: Settings & Catalog Mapping**[cite: 3, 11]
  - [x] Dynamic mapping interface for items/services and payment methods between Provet & Siigo[cite: 1, 3].
  - [x] Secure credentials configuration panel and Sandbox vs. Production toggle[cite: 1, 3].
  - [x] Activate live `fetch()` POST /v1/invoices in `siigoApi.submitInvoice` (Partner-Id, Idempotency-Key, Authorization headers).
- [x] **Phase 5: Error Handling & Fallbacks**[cite: 1, 3]
  - [x] User-friendly Spanish translation layer for raw Siigo/DIAN error responses[cite: 1, 3].
  - [x] Retries panel with exponential backoff for 429/503 responses[cite: 1, 3].
- [x] **Phase 6: Performance Optimization & Deployment**[cite: 1, 3]
  - [x] Core Web Vitals audit (Lighthouse / GTmetrix optimization)[cite: 1, 3].
  - [x] Web production deployment (Vercel configuration, security headers, environment variables documentation)[cite: 1, 3, 11].

---

## Current State — Backlog Consolidado (sesión 0, 2026-09-10)

> **2026-10-02 — roadmap pre-producción en `docs/AUDIT_REPORT.md`** (13 tareas,
> microtareas con checklist). Ese archivo es el plan de ejecución; este backlog
> sigue siendo la fuente de verdad del estado. Cada tarea cerrada allí se
> registra aquí como `### Resolved`.

Fusión de `AUDITORIA_PROYECTO_2026-09-09.md` (22 hallazgos de proceso/infra) y
`AUDITORIA_FACT_ELECT_VET_2026-09-09.md` (22 hallazgos de código), más lo medido
en vivo el 2026-09-10. **Numeración única.** Los prefijos antiguos (`N`, `H`, `P`,
`S`, `B`, `D`, `T`) se conservan entre paréntesis solo para poder rastrear el
origen; la referencia válida a partir de hoy es la columna `#`.

**Conflicto resuelto entre los dos informes:** el informe de proyecto decía
"funcionalmente terminado"; el de código decía que la anulación no puede funcionar.
**Gana el de código.** "Terminado" es falso mientras la anulación legal no exista.

### Nombres de sesión vs. alcance — leer antes de renumerar nada

**Los `prompt_sesion_N.md` son etiquetas de chat, no fases del proyecto.** La
sesión 2 se abrió con ocho hallazgos (C-11, C-1, C-2, C-3, C-4, C-5, C-6, C-7)
y cerró tres. Los cinco restantes viven en `prompt_sesion_3.md` **sin dejar de
pertenecer al alcance de la sesión 2**: el archivo se llamó así al empaquetar el
cierre y el nombre se quedó.

**Retirados de la raíz el 2026-11-02.** Los `prompt_sesion_N.md` (1–19, sin el 17)
y los `scripts/parche-docs-*.py` (parches de documentación de un solo uso, ya
aplicados) se borraron del árbol; las citas que quedan en este archivo, en
`docs/` y en comentarios de `src/` son procedencia histórica. Siguen en el
historial de git: `git show 968b12e:prompt_sesion_3.md`. Las salidas de medición
que estaban en la raíz (`c18.md`, `medicion-t2.txt`, `medicion-h1.txt`) se
movieron a `docs/evidencia/mediciones/`. El prompt vigente es
`docs/PROMPTS_SIGUIENTES.md`. También se retiró `docs/ui/antes/` (665 capturas
«antes» de T14/T16; `docs/ui/despues/` se conserva): `git checkout 968b12e -- docs/ui/antes`.

**Documentación movida de la raíz a `docs/` el 2026-11-02.** Si un prompt, un
comentario o un archivo histórico cita el nombre viejo, el archivo es hoy:

| Nombre viejo (raíz) | Ruta actual |
| :--- | :--- |
| `.clinerules` | `.claude/CLAUDE.md` (recortado; texto completo: `git show 882c811:docs/proyecto/AGENT_DIRECTIVES.md`) |
| `01_PROJECT_REQUIREMENTS.md` | `docs/proyecto/PROJECT_REQUIREMENTS.md` |
| `2_AGENT_WORKFLOW_RULES.md` (a veces citado `02_…`) | `docs/proyecto/AGENT_WORKFLOW_RULES.md` |
| `03_UI_UX_DESIGN_SPEC.md` | `docs/proyecto/UI_UX_DESIGN_SPEC.md` |
| `PROTOCOLO_HALLAZGOS.md` | `docs/proyecto/PROTOCOLO_HALLAZGOS.md` |
| `API_PROVET_CLOUD_GUIAS.md`, `API_PROVET_CLOUD_REFERENCIA_COMPLETA.md`, `API_SIIGO_REFERENCIA_COMPLETA.md`, `EVIDENCIA_APIS.md` | `docs/apis/` (mismo nombre) |
| `PROJECT_STATE.md` | `docs/PROJECT_STATE.md` (este archivo) |
| `docs/SQL_*.sql` | `docs/sql/` (mismo nombre) |
| `AGENTS.md` (citado en `docs/PROMPTS_SIGUIENTES.md`) | **Nunca existió.** Reglas del proyecto: `.claude/CLAUDE.md`; las de Next 16: `node_modules/next/dist/docs/` |

Las referencias vivas (este archivo, `docs/AUDIT_REPORT.md`, `docs/proyecto/`,
`docs/apis/`, `src/`, `scripts/`) ya usan la ruta nueva. `docs/CHANGELOG_SESIONES.md`,
`docs/audits/` y `docs/evidencia/` conservan la de su fecha. Índice completo:
`docs/README.md`.

**La referencia válida de alcance es la columna `#` de este backlog.** Si un
prompt y esta tabla se contradicen sobre a qué sesión pertenece un hallazgo,
gana esta tabla. Un hallazgo **nunca** se renumera para que cuadre con el
nombre de un archivo: los prefijos antiguos ya se retiraron una vez por eso
mismo.

Y esta nota vive **solo aquí**. No se copia al conocimiento del Project de
Claude: duplicar gobernanza sin mecanismo de sincronización ya provocó que un
agente leyera un `.clinerules` viejo durante varias sesiones.

### Bloqueantes de corrección — sesión 2 (ruta crítica de la factura)

| # | Origen | Qué | Evidencia |
|---|---|---|---|
| **C-1** | nuevo 2026-09-10 | **Omisión de abonos de Provet en la cola.** `provetToQueue.ts:105-115` construye `consultationByInvoiceId` desde `inv.consultation`, que es `null` en toda nota de crédito, así que el documento entero desaparece. Medido: factura 5 = 1699.04, abono de 125.00 sobre `invoicerow/3` de esa misma factura → la cola factura 1699.04 en vez de 1574.04. **Sobrefacturación de 125.00 con validez fiscal.** El join correcto es `credited_invoicerow` → fila → factura → consulta | `EVIDENCIA §2.8` |
| **C-2** | N5 | `provetToQueue.ts:117` — `if (lineTotal <= 0) continue` descarta filas en silencio. **CUANTIFICADO el 2026-09-11: 7 de 52 facturas del tenant no cuadran, y en las 7 la causa es esta.** El caso que importa es la **factura 12**: `total_with_vat` 158.28, lo que emitiría el código **187.50** → **+29.22 de sobrefacturación** en un documento positivo que **no** es nota de crédito. Las facturas **10** y **32** traen total negativo **sin** ser notas de crédito, lo que vuelve a confirmar que el signo no identifica un abono. Distinto de C-1 y con fix distinto. La justificación se escribe como "descarta filas negativas reales"; **no** como "descarta descuentos", que sigue sin verificar | `EVIDENCIA §2.8 d/e` + medición 2026-09-11 |
| **C-3** ✅ **CERRADO 2026-09-15 (sesión 10)** — ver `### Resolved — sesión 10, C-3/C-15` | N16 **ampliado** | Tres fallos en la misma costura del drawer. (a) El `balanced` de `QuickEditDrawer.tsx:56` compara `detail.total` contra lo tecleado, nunca contra `sumLineTotals`. (b) `values.paidAmount` no llega al payload. (c) **`formatCOP` redondea al mostrar**, medido el 2026-09-11: `consultationQueue.ts:38` usa `maximumFractionDigits: 0`, así que **33.5 se pinta `$34`** (y 32.5 → `$33`). La columna Total de la cola imprime el número crudo y el drawer lo pasa por `formatCOP`: **el mismo importe sale como 33.5 en una pantalla y $34 en la otra**. Muerde en `QuickEditDrawer.tsx:134`, que es el monto que el staff teclea para cuadrar el pago. **El payload a Siigo NO está afectado**: `provetToSiigo.ts` nunca llama a `formatCOP` | medición 2026-09-11 |
| **C-16** ✅ **CERRADO 2026-09-14 (sesión 2)** — ver `## Resolved — sesión 2, C-16/C-4/C-7/C-5/C-6` | nuevo 2026-09-11 (C-2) | **Una consulta revertida entera se factura igual.** `consulta #10`: `factura #18` = 24.11, `NC #19` la abona por −24.11, neto **0.00**. Con C-1 y C-2 dentro deja de emitir 24.11 y pasa a bloquearse, pero con el mensaje de `TotalMismatchError` — *"uno de los dos importes es incorrecto"*— que **es falso**: los dos son correctos y suman cero. Estado propio y mensaje propio: no hay factura que emitir, no hay descuadre que revisar. Detección independiente de la convención de signo: `Σ items == 0` con `total != 0`. **Se ejecuta ANTES que C-4.** Único de los seis bloqueados que hoy factura dinero que no existe | medición 2026-09-11 |
| **C-4** ✅ **CERRADO 2026-09-14 (sesión 2)** — ver `## Resolved — sesión 2, C-16/C-4/C-7/C-5/C-6` | N17 | `invoiceReconciliation.ts:92-94` — `created_end` sin hora se interpreta `T00:00:00` y excluye la factura del día. Devuelve `null`, la ruta lo lee como "no existe" y **emite una segunda factura timbrada**. Aplica idéntico a `GET /v1/credit-notes` | `API_SIIGO §Listar` |
| **C-5** ✅ **CERRADO 2026-09-14 (sesión 2)** — ver `## Resolved — sesión 2, C-16/C-4/C-7/C-5/C-6` | N7 | `duplicated_document` llega como 400 y `provablyCreatedNothing` lo trata como "no se creó nada". Es el único 4xx que significa lo contrario | — |
| **C-6** ✅ **CERRADO 2026-09-14 (sesión 2)** — ver `## Resolved — sesión 2, C-16/C-4/C-7/C-5/C-6` | N6 | La `X-Idempotency-Key` se valida después de tomar el claim; una clave malformada deja la consulta en `unknown` sin tocar Siigo | — |
| **C-7** ✅ **CERRADO 2026-09-14 (sesión 2)** — ver `## Resolved — sesión 2, C-16/C-4/C-7/C-5/C-6` | N18 | Reconciliación truncada a 500 documentos: "no lo encontré" se convierte en "no existe" | — |
| **C-11** ✅ **CERRADO 2026-09-11 (sesión 2)** — ver `## Resolved — sesión 2` | nuevo 2026-09-11 · enunciado corregido el 2026-09-11 al abrir la sesión 2 | **Assert por consulta entre los dos números que el propio código produce: `sum(items[].lineTotal)` contra `row.total` (que sale de `invoice.total_with_vat`), fail-loud.** Hoy el total mostrado sale de `total_with_vat` y las líneas de `sum_total`, **sin una sola comparación entre ambos en todo el código** — `EVIDENCIA §2.6` lo llama el control de mayor retorno del backlog. **Corrección (a): el assert NO detecta C-1.** La nota de crédito es una factura distinta (id 6), no una fila de la factura 5; la suma de filas de la 5 cuadra con su `total_with_vat` 1699.04 antes y después de C-1. Lo que sí hace es **fallar en la consulta 4 una vez C-1 esté arreglado** (items 1574.04 contra total 1699.04), impidiendo dejar ese fix a medias. **Corrección (b): comparar filas CRUDAS contra `total_with_vat` da verde en la factura 12** — mide la aritmética de Provet, no el pipeline; la comparación válida es contra las filas ya filtradas por el código. Para C-2 sí dispara hoy, en las 7 facturas. **Se construye ANTES de tocar C-1 y C-2.** Tolerancia: `toCents` (`provet.ts:29`), céntimos enteros, **nunca un epsilon de coma flotante**. Mecanismo: **A + D** — flag por fila + `expectedTotal` verificado en `POST /api/invoices`. **El guard de A es evadible por un POST directo a `/api/invoices`: la ruta NO queda protegida por él, solo por D, y D tampoco resiste a un cliente malicioso — su modelo de amenaza son los bugs, no la malicia.** Ver C-12 | `EVIDENCIA §2.6` |

### Abiertos por la sesión 2 — desbloqueo y contrato de datos

Numeración: `C-1..C-12` y `H-13..H-14` estaban tomados; éstos arrancan en 15.
`C-16` no vive aquí: está insertado arriba, encima de C-4, que es su orden de
ejecución.

| # | Origen | Qué | Evidencia |
|---|---|---|---|
| **C-15** ✅ **CERRADO 2026-09-15 (sesión 10)** — ver `### Resolved — sesión 10, C-3/C-15` | nuevo 2026-09-11 (C-1 + C-2) · **reescrito el 2026-09-11** | **Confirmación humana del neto cuando la consulta tiene nota de crédito.** C-1 enruta el abono a su consulta y C-2 deja de tirarlo, así que `items` ya refleja la nota; el `total` sigue saliendo crudo de `invoice.total_with_vat` de la factura original, los dos dejan de cuadrar y el guard de C-11 bloquea. El drawer muestra las líneas de la factura y las del abono con el neto calculado, y una persona de la clínica **confirma el importe** antes de emitir. **No se deduce ninguna convención de signo: se le enseña a alguien lo que Provet dice y decide.** Toca UI, así que va junto a C-3, en la sesión que tenga preview y guion de verificación manual. Ver abajo por qué NO se netea automáticamente | volcado crudo de las 8 NC + volcado de `consultation`, 2026-09-11 |
| **C-17** ✅ **CERRADO 2026-09-15 (sesión 9)** — ver `### Resolved — sesión 9, C-17/H-18` | nuevo 2026-09-11 (C-2) | **`sum_total: z.coerce.number().default(0)` convierte un campo ausente en un importe plausible.** Medido: `sum_total: null` o ausente → `0`, y el filtro lo descarta como si fuera un obsequio. Es **la misma clase de fallo que el `cufe: ""`** — un `.default()` que fabrica un valor creíble para un dato que no llegó — y viola el contrato de tolerancia del proyecto: el esquema tolera campos extra, la lógica no tolera campos ausentes. **Desbloqueante: medir cuántas filas del tenant vienen sin `sum_total`. Si son cero, quitar el `.default(0)` es gratis.** `NaN` y las cadenas no numéricas ya las rechaza el esquema, y como el parse es un `safeParse` sobre la página entera, una sola fila así tira el fetch con `ProvetApiError("parse_failed")` | medición 2026-09-11 |
| **H-18** ✅ **CERRADO 2026-09-15 (sesión 9)** — ver `### Resolved — sesión 9, C-17/H-18` | nuevo 2026-09-11 (C-2) | **Las líneas de obsequio no se pueden representar.** Diez consultas (`#18, #23, #24, #28, #30, #32, #33, #34, #35, #36`) traen una fila de `sum_total` exactamente `0`, siempre el mismo ítem. C-2 las sigue descartando **a propósito**: no mueven ningún total y `siigoInvoicePayloadSchema.taxed_price` es `positive()` — medido, `0` → *"Number must be greater than 0"*. Emitirlas exige `items.tax_base` y `items.taxpayer`, que no existen ni en `src/schemas/siigo.ts` ni en `provetToSiigo.ts`. Sin esto, quitar el filtro cambiaría 4 consultas mal facturadas por 10 que dejan de emitir | `API_SIIGO §3.1` + medición 2026-09-11 |
| **C-18** ✅ **CERRADO 2026-09-16 (sesión 12, mismo chat)** — ver `### Resolved — sesión 12, C-18 (completo)`. **REPLANTEADO 2026-09-16 (sesión 11), tras leer las guías de Provet.** **El hallazgo original estaba bien; la pregunta estaba mal.** Se planteó como *"¿cómo se representa una línea negativa en un payload de Siigo?"*. La respuesta es que **no se representa**: Siigo no admite importes negativos (`invalid_amount` exige monto positivo; la sección de NC dice explícitamente que los valores van en positivo porque la NC ya es el documento de reversión). **La pregunta correcta es de qué documento es cada fila.** Medido el 2026-09-16 (`scripts/medir-c18.ts`, salida en `docs/evidencia/mediciones/c18.md`): de las 10 filas con `sum_total < 0` del tenant, **las 6 que alcanzan una consulta vienen TODAS de una factura con `credit_note: true`**; las otras 4 cuelgan de facturas sin `consultation` ni `original_consultation` (`#10`, `#32`) y la integración **no las ve** (`provetToQueue.ts`, `if (!cid) continue`). **Causa raíz estructural:** `provetToQueue.ts` construye `consultationByInvoiceId` y después **descarta la procedencia** al empujar a `itemsByConsultation`; `QuickEditItem` es `{code,name,quantity,lineTotal}` y no lleva de qué factura vino ni si esa factura es NC. Resultado: la cabecera sale de la factura ordinaria (`invoiceByConsultation` excluye las NC **a propósito**, línea 119-121) mientras las líneas mezclan ordinaria + NC. **La asimetría es el bug.** **Medido y confirmado:** Σ(filas de cada factura) == su propio `total_with_vat` en **52 de 52** facturas, Δ=0 al centavo. Separar por factura padre hace que cada documento cuadre solo. Cero consultas con más de una NC. **El neteo NO se deriva del signo: se deriva de `credited_invoicerow`**, que enlaza cada fila de NC con la fila original que acredita, y que `POST /invoice/<id>/partial_refund/` fija explícitamente. Campo con cero apariciones en el código (ya registrado en `EVIDENCIA §2.6`). Detalle en `docs/apis/EVIDENCIA_APIS.md §2.13` y `docs/apis/API_PROVET_CLOUD_GUIAS.md §1.4/§1.5`. **Alcance: (a) separar las filas por factura padre — HECHO sesión 12; (b) bloquear por nombre la consulta con NC real, reemplazando el mensaje FALSO de `TotalMismatchError` (*"uno de los dos importes es incorrecto"* — los dos son correctos) — HECHO sesión 12, `ConsultationHasCreditNoteError` (cliente) / `EmissionCreditNoteConfirmationRequiredError` (servidor); (c) el bypass del checkbox de C-15 NO se desactivó — Jean confirmó explícitamente ("arregla eso") cerrar solo la brecha server-side, manteniendo el mecanismo de confirmación humana intacto.** **El conjunto emisible no cambia**: las 6 consultas con NC siguen bloqueadas hasta que alguien confirme el checkbox. **Brecha server-side cerrada, mismo chat:** `invoices/route.ts` ahora llama `fetchInvoices` (verificación de NC real) en **toda** petición, no solo cuando `netConfirmed=true` — se aceptó el costo de una llamada extra a Provet por emisión para cerrar el hueco que abrió (a): antes, un payload ordinaria-only ya cuadraba con `resolveConsultationInvoiceTotal` y `assertPayloadMatchesProvetTotal` dejaba de detectar la NC. Nueva respuesta `409 credit_note_confirmation_required`, verificada con un test que reproduce exactamente el escenario (payload ordinaria-only construido a mano, NC real, `netConfirmed` ausente). **La mitad NC no se automatiza en esta sesión:** `toCreditNotePayload` está cableado a anulación total (`reason: 2` siempre, `items` espejo de toda la factura) y no puede expresar una devolución parcial; el `reason` DIAN no tiene fuente en Provet; y la NC de Siigo exige el GUID de la factura ya emitida, lo que abre una ventana de fallo que `invoice_claims` no modela. **Ya NO es Opus High:** la ambigüedad de causa raíz está resuelta. Implementación con Sonnet 5 Medium | medición 2026-09-16 (sesión 11), tenant completo · implementación 2026-09-16 (sesión 12) |
| **C-19** | ✅ **IMPLEMENTADO 2026-09-22 (sesión 19) — ver `### Resolved — sesión 19, C-19`. Pendiente: la corrida real contra la cuenta Siigo de la clínica (la validación DIAN no se puede ejercer en el sandbox) y la confirmación de la dueña sobre §8.2.** Historia previa: **NUEVO 2026-09-16 (sesión 11) — emisión automática de notas crédito. DISEÑO ESCRITO, NO IMPLEMENTADO: `docs/DISENO_NOTA_CREDITO.md`.** Abierto a petición explícita de Jean, sobre la premisa que él fijó: *"el flujo que ellos usaban va a cambiar sí o sí con esta app"*, por lo que el diseño **no** se construye sobre cómo la clínica registra hoy las reversiones sino sobre el modelo nativo de Provet, que la app impone como único camino soportado. **Arquitectura elegida: Provet sigue siendo el origen y la app espeja** (la app NO escribe en Provet, sigue read-only). El argumento decisivo es que el registro clínico —inventario, historia, saldo— debe estar correcto con independencia de la DIAN: si falla el espejado, Provet queda bien y solo falta el documento fiscal, que además queda visible en la cola. **Hallazgo de diseño que reduce el alcance:** la ventana de fallo "factura timbrada sin su NC" era **artefacto de asumir una sola acción**. Con la NC como ítem propio de la cola y una **precondición** (la factura de esa consulta ya debe existir en `invoices`), no hay transacción que abarque dos documentos y **`invoice_claims` no se toca**. **Modelo de datos: tabla NUEVA `credit_note_claims`**, PK = id de la factura-NC de Provet (clave natural distinta de `consultation_id`: una NC trae `consultation: null` y solo `original_consultation`). Se descarta extender `invoice_claims` con PK compuesta: es un guard fiscal probado y cambiarle la PK lo debilita sin ganar nada. SQL listo en el diseño §4, a correr a mano en Supabase. **Motivo DIAN corregido:** son **SEIS**, no cinco. El Anexo Técnico 1.9 (Res. 000165 del 01/11/2023, obligatorio desde el 01/05/2024) **eliminó "Otros"** y añadió "Descuento comercial por pronto pago" y "por volumen de ventas". El concepto `2` (Anulación) **exige NC referenciada** o la DIAN la rechaza por regla CBF03a. Y por el Decreto 1074 de 2015 art. 2.2.2.53.4 par. 3, **no se puede aplicar NC a una factura con evento de aceptación expresa o tácita** — ventana de tiempo real, error nuevo a manejar fail-loud. **El motivo no se deriva de Provet y no se inventa:** dropdown de seis opciones en un drawer propio, con default sugerido por la forma del documento (`full_refund` → 2, `partial_refund` → 1) y confirmación humana, exactamente el patrón del Quick-Edit actual. **Depende de C-18** (procedencia de fila) y de leer `credited_invoicerow`. **Siete tareas, ninguna requiere Opus.** **BLOQUEADO por tres decisiones abiertas (diseño §8):** apagar el permiso `invoice-negative-amount` en Provet · confirmar que la plantilla habilita `partial_refund` · decisión de la dueña sobre la reversión total (interacción con C-16: emitiría factura completa **y** NC completa, dos documentos DIAN por algo que la clínica considera nunca facturado) | diseño 2026-09-16 (sesión 11) |

**Abierto sin numerar — no es un hallazgo, es una medición pendiente.** El
`sum_total` de `row #48` (21.4502 de `sum` contra 170 × 0.1 = 17.00) y de
`row #112` (754.4484 contra 150 × 5 = 750.00) lleva **4.45 embebidos** que con
IVA 12.4% son los **5.00** de diferencia; `row #113` lleva 8.90 → 10.00. El
`is_dispense_fee_item` de esas filas es `null`, así que el cargo no existe como
fila aparte. **No está explicado de dónde sale.** No bloquea nada mientras se
trabaje con cabeceras y con `sum_total` literal, y es exactamente por esto que
`sum_total` nunca se recalcula.

### Resolved — sesión 2, C-2 (2026-09-11)

Base: `a7475e3` (merge del PR #18, C-1). Baseline verificado antes de tocar
nada: 45 files / 658 tests, `tsc` limpio, build `(8/8)`, 20 rutas, 4 estáticas,
`npm audit` 0/0.

**El filtro `<= 0` tapaba tres casos sin relación.** `if (lineTotal === 0)
continue` los separa:

1. **Negativos — se conservan.** Es dinero real. Medido sobre el tenant con
   C-1 dentro: `consulta #1` emite 2870.00 en vez de 2682.50, `#9` 115.00 en
   vez de 100.00, `#10` 24.11 en vez de 0.00, `#20` 3344.38 en vez de 2513.24.
   **1057.75 sobrefacturados con validez fiscal.** Las cuatro pasan a estar
   bloqueadas por el guard de C-11.
2. **Ceros — se siguen descartando, a propósito.** Ver `H-18`. Quitar el filtro
   entero cambiaría 4 consultas mal facturadas por 10 que dejan de emitir.
3. **No finitos — se conservan, y `CorruptInvoiceRowError` los para en la
   frontera del payload.** Dos capas, la misma forma de C-11: el mapper marca,
   `buildInvoicePayloadFromQuickEdit` lanza. **El throw NO va en el mapper**:
   `buildQueueFromProvet` no lanza (C-11, capa 1) o una fila corrupta deja la
   cola entera en blanco. Dentro del guard `enforceTotalMatch`, así que la
   exención de la anulación lo cubre. Solo `Infinity` llega hasta ahí.

**Fixture de C-11 rebasado.** Su reproducción era `factura #12` y su premisa
era el propio bug: el filtro tiraba el −29.22 y las filas conservadas sumaban
187.50 contra una cabecera de 158.28. C-2 conserva esa fila, los dos lados
cuadran y el escenario deja de existir. Además mezclaba importes de documentos
distintos presentándolos como una factura medida — la conflación de la que
salió el 1574.04 retirado. Sustituido por `consulta #8`, medido literal y sin
nada sintético: `factura #11` (2380.85, 6 filas) más `NC #12` (158.28, 3 filas)
→ items 2539.13 contra cabecera 2380.85. Paga la deuda registrada en C-11.

**Corrección al enunciado de C-2.** Decía que el caso que importa es la
`factura #12`, "un documento positivo que **no** es nota de crédito". Medido:
`credit_note: true`, `consultation: null`, `original_consultation: #8`. Y las
`factura #10` y `#32`, negativas y no notas de crédito, **no tienen consulta y
nunca entran en la cola**, así que no sobrefacturan nada. La justificación real
de C-2 son las notas de crédito, no esas dos.

**Mutación: 5 mutantes, 5 muertos.** Volver a `<= 0` · quitar el filtro entero
· volver a tirar los no finitos · quitar el throw de la capa 2 · sacar la capa
2 del guard de la anulación.

Gates al cerrar: `tsc` exit 0 · **45 files / 664 tests** · build exit 0 `(8/8)`,
20 rutas, 4 estáticas · `npm audit` 0/0.

**Pendiente de verificación manual:** ninguna nueva. C-2 no toca UI. El mensaje
de `CorruptInvoiceRowError` viaja por la misma capa visual de C-11 que sigue
sin verse renderizada.

### Por qué C-15 NO netea la cabecera — medido, no opinado

La primera redacción de C-15 decía "netear el abono en el `total` de la fila de
cola". **Está falsificada.**

Medido en las 8 notas de crédito y en las 8 facturas que abonan: **la cabecera
de cada documento cuadra siempre con la suma de sus propias filas**, sin una
sola excepción. Entonces, si se netea:

```
items = filas de la factura original + filas de la NC
total = cabecera original + cabecera de la NC
```

y como cada cabecera **es** la suma de sus filas, `total == Σ items` por
construcción, siempre. **El guard de C-11 no volvería a dispararse nunca en una
consulta con nota de crédito.**

C-11 existe porque Provet publica **dos cuentas independientes** del mismo
importe: la cabecera y las filas. En cuanto hay nota de crédito deja de haber
dos. Netear no desbloquea: apaga el control justo donde más hace falta, en un
documento que la DIAN timbra y que solo se deshace con otra nota de crédito.

**Descartado también:** deducir la convención de signo. No existe en estos
datos — `NC #13/#17/#19/#31` son la fila abonada con la cantidad negada,
`NC #6` trae `quantity: +2` contra el `quantity: 1` de la fila que abona, y
`NC #12/#14/#16` no traen `credited_invoicerow`. Y no hay campo que la resuelva:
`invoice` expone 45 claves y ninguna es tipo de documento; `consultation` expone
36 y **ninguna lleva importes**, así que Provet no publica un total de consulta.

**Pendiente `P-*` asociado:** verificar contra la **primera nota de crédito real
del tenant de la clínica** que las líneas que el drawer muestra son las
correctas. No depende de Jean y no existe hasta que la clínica emita una.

### El tenant medido NO es el de la clínica

Medido el 2026-09-11 al volcar `consultation` e `invoice`:

| Campo | Valor |
|---|---|
| `payer_country` / `payer_country_code` | `United States of America` / `US` |
| `payer_city`, `payer_street_address` | `Colorado Springs`, `551 Nevada Avenue` |
| `payer_name`, `complaint` | `TEST CLIENT`, `TEST PVC` |
| Fechas de los documentos | 2021 |
| `vat_percentage` | **12.4%** — en Colombia solo existen 19%, 5% y 0% |

Es el entorno de demostración de Provet, no datos de la veterinaria.
**Consecuencias, y son varias:**

1. Las seis consultas bloqueadas por C-1 y C-2 (`#1, #4, #8, #9, #10, #20`) son
   registros de demo de 2021. **No existen en producción** y el bloqueo no viaja
   al cutover.
2. Toda cifra de impacto medida contra este tenant —incluida la "7 de 52" de
   C-11 y los "1057.75 sobrefacturados" de C-2— describe el dataset de demo.
   **Los hallazgos siguen siendo válidos; las magnitudes no se citan como si
   fueran de la clínica.**
3. Varios registros son incoherentes entre sí y hechos a mano. **No se derivan
   reglas de negocio de aquí.** Para eso hace falta el tenant real.
4. Lo que sí sigue valiendo son los **contratos de la API**: qué campos existen,
   qué tipos tienen y qué joins funcionan. Eso es Provet, no el dataset.

### Bloqueante crítico — sesión 3 (nota crédito) — CERRADO sesión 3 (rev.), ver `### Resolved — sesión 3, C-8/C-9/C-10`

| # | Origen | Qué |
|---|---|---|
| **C-8** | N8 | ~~El mapper de nota crédito está construido contra un contrato inventado~~ — **resuelto**, ver Resolved abajo |
| **C-9** | N14 | ~~`creditNote.test.ts` — 23 tests que blindan el contrato equivocado~~ — **borrado y reescrito (29 tests nuevos)** |
| **C-10** | N13 | ~~La ruta de notas crédito no tiene claim, marcador ni reconciliación~~ — **resuelto**, ver Resolved abajo |

### Resolved — sesión 3, C-8/C-9/C-10 (2026-09-14)

- **C-9 primero, como manda el protocolo:** `src/mappers/creditNote.test.ts` (23 tests contra el contrato inventado) borrado ANTES de tocar el mapper.
- **C-8 — `src/mappers/creditNote.ts` reescrito contra `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` §4.1 y `docs/apis/EVIDENCIA_APIS.md` §1.8, campo a campo:**
  - `invoice` (GUID string) reemplaza a `base_document: {id, cufe}` — este proyecto SIEMPRE anula una factura que ya existe en Siigo Nube (nunca el path `invoice_data`), así que `customer`/`seller` **dejan de enviarse** (solo son obligatorios en el path de factura externa).
  - `date` (YYYY-MM-DD, hora Colombia) — antes ausente.
  - `reason` es ahora `z.number().int().min(1).max(6)` en el schema; el mapper **siempre envía `2`** ("Anulación de factura electrónica") vía la constante `ANNULMENT_DIAN_REASON`, independientemente del motivo elegido en el dropdown de la UI (`AnnulmentReason`, 5 valores) — este proyecto solo anula facturas completas, nunca hace devolución parcial (códigos 1/3/4/6/7). El motivo de UI se preserva en `observations` vía `buildAnnulmentObservations()`, no en el `reason` de la petición.
  - `items.price`/`payments.value` ahora **positivos** (antes negados) — Siigo trata la NC como documento de reversión por naturaleza. Precisión de `items.price`/`taxed_price` a **6 decimales** (el doc de NC lo especifica así, distinto de las 2 decimales de factura — no es el mismo campo aunque comparta nombre).
  - `total` eliminado del payload — no es campo de request, solo de respuesta.
  - Refine de totales ahora compara `items` vs `payments` directamente (cent-integer, `toCents`), ya que no hay `total` que comparar.
  - **Respuesta (`siigoCreditNoteResponseSchema`):** decisión de diseño corregida a mitad de sesión — se propuso inicialmente "fail-loud" (lanzar si `stamp.cufe` falta), pero se verificó contra el precedente YA establecido para facturas (`siigoInvoiceRawResponseSchema`, con su propio razonamiento documentado: nadie ha visto nunca un `stamp` real poblado, ni para facturas ni para NC — `docs/apis/EVIDENCIA_APIS.md` §1.8, "Sigue NO VERIFICADO"). Se adoptó el mismo patrón: `stamp` `.nullish()`, default `cufe: ""` / `status: "Draft"` — consistente con el `InvoiceStatus` que la app ya modela (`"Draft"` es un estado visible, no oculto). Response ahora también modela `invoice: {id, name}`, el ancla de C-10.
- **C-10 — reconciliación y candado de anulación, mirando el patrón ya probado de `invoices/route.ts`:**
  - Nuevo estado `annulling` en `invoice_claims.status` (antes: `pending | emitted | unknown | annulled`). Transición atómica `emitted → annulling` vía `acquireInvoiceClaim`'s hermano nuevo, `acquireAnnulmentClaim` (`src/services/invoiceClaims.ts`) — MUST llamarse antes de tocar Siigo, igual que `acquireInvoiceClaim` para emisión. Bloquea dos anulaciones concurrentes de la misma consulta.
  - `markClaimAnnulled` ahora exige `WHERE status = 'annulling'` (antes sin condición) — defensa en profundidad.
  - Nuevo `src/services/creditNoteReconciliation.ts`: localiza una NC por el GUID de su factura padre (`invoice.id` en `GET /v1/credit-notes`) — **sin marcador en `observations`**, como corrigió el informe. Reutiliza `AmbiguousReconciliationError`/`ReconciliationTruncatedError` de `invoiceReconciliation.ts`.
  - `src/app/api/credit-notes/route.ts` reescrita: claim antes de Siigo → si Siigo falla con 4xx probatorio (no `duplicated_document`/`already_exists`) → libera el claim a `emitted`. Si falla de forma ambigua (timeout/5xx) → reconcilia por GUID; si encuentra la NC, reporta éxito; si confirma ausencia genuina, libera el claim y reporta el error original; **si la propia reconciliación falla, el claim queda `annulling`** (visible/liberable desde el panel admin), nunca se revierte adivinando.
  - `src/mappers/invoiceClaimsAdmin.ts`: `annulling` añadido al enum de wire y a `STATUS_PRESENTATION` (liberable, mismo razonamiento que `pending`: proceso que puede haber muerto a mitad de camino).
  - `releaseClaimAsAdmin` (`invoice_claims/route.ts`) no necesitó cambios — su guarda ya es genérica (`status <> 'emitted'`), cubre `annulling` sin tocar código.
- **Descubierto durante mutación manual — hallazgo nuevo (H-19, no arreglado esta sesión):** el `WHERE status = 'emitted'` de `acquireAnnulmentClaim` (y su análogo preexistente en `acquireInvoiceClaim`) **no tiene ningún test que lo ejercite contra SQL real** — toda la suite de `invoice_claims` mockea `getPool().query` con respuestas canned, así que un mutante que borra esa cláusula WHERE no lo detecta ningún test existente. `invoiceClaims.ts` no tiene archivo de test propio en todo el proyecto. Riesgo real: un futuro refactor de esa cláusula podría romper la exclusión mutua sin que ningún gate lo note.
- **Corrección de una premisa del prompt de la sesión:** `prompt_sesion_4.md` decía que `credit-notes/route.ts` "no toma ningún claim hoy". Falso contra el código real de esa base: ya llamaba `markClaimAnnulled` tras un 200 síncrono. Lo que de verdad faltaba era el candado de exclusión mutua y la reconciliación ante fallo ambiguo — eso es lo que se construyó.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **46 files / 711 tests** (683 → 711, +28: 29 en `creditNote.test.ts` recreado − 23 borrados + 14 nuevos en `route.test.ts` − 9 anteriores + 14 nuevos en `creditNoteReconciliation.test.ts` + ajustes en `siigoApi.test.ts`/`invoiceClaimsAdmin.test.ts`) | `env -u NODE_ENV npx next build` ✅ exit 0, **20 rutas, 4 estáticas, `(8/8)`** | `npm audit` **0/0, sin cambio**. Mutación manual (sin Stryker), 5 mutantes: 4 muertos por tests existentes, 1 sobrevivió (H-19, arriba) — no se agregó test ad-hoc para matarlo porque ninguna otra parte de `invoice_claims` tiene ese nivel de cobertura; se registra como deuda consciente en vez de tratarlo como parte de C-10.
- **Entregable:** un solo ZIP (`sesion4_notacredito.zip`), 13 archivos, SHA-256 por archivo dado en el chat. **No aplicado todavía** — Jean lo aplica con `rsync` y confirma los gates de su lado antes de mergear.



Base: `412619b` (`Session updated`, commit de documentación con un solo padre,
no merge). Delta contra el merge de la sesión 1 (`0684cfb`): solo
`docs/PROJECT_STATE.md` y `prompt_sesion_2.md`, cero archivos bajo `src/`.
Baseline verificado antes de tocar nada: 45 files / 637 tests, `tsc` limpio,
build `(8/8)`, 20 rutas, 4 estáticas, `npm audit` 0/0.

**Tres capas, todas con los tres gates verdes entre sub-paso y sub-paso:**

1. **Detección** — `detectTotalMismatch(expectedTotal, items)` en
   `src/mappers/consultationQueue.ts`, aplicada por los dos constructores de
   cola (`buildQueueFromProvet` y `buildConsultationQueue`). Materializa
   `ConsultationQueueRow.totalMismatch` y `QuickEditDetail.totalMismatch`.
   Compara `toCents(Σ lineTotal)` contra `toCents(total)` — **la misma forma
   exacta que `provet.ts:116`**, no un epsilon. `buildQueueFromProvet` NO lanza:
   7 de 52 facturas descuadran hoy y lanzar dejaría la cola entera en blanco.
2. **Bloqueo** — `TotalMismatchError` (`provetToSiigo.ts`) lanzado por
   `buildInvoicePayloadFromQuickEdit` antes de construir nada.
3. **Servidor (decisión D)** — `expectedTotal` **obligatorio** en el body de
   `POST /api/invoices`; `assertPayloadMatchesProvetTotal` compara
   `Σ quantity × taxed_price` con `toCents`. Responde `400 total_mismatch`.
   **Se comprueba ANTES de `acquireInvoiceClaim` y antes de tocar Siigo**, para
   que un request rechazado no deje la consulta en `unknown` (el error de orden
   que describe C-6, al revés). Un payload con `price` (IVA excluido) se
   **rechaza**, no se compara: no es comparable contra un header
   `total_with_vat`, y el mapper solo emite `taxed_price`.
4. **UI** — fila de cola: segunda línea roja bajo el Total con la suma de las
   líneas, y botón `Facturar` deshabilitado con `title` explicativo. Drawer:
   banner en paleta `status-rejected` (no `status-draft`, porque esto no se
   arregla desde Ajustes) y `canSubmit` en falso.

**Excepción deliberada — la anulación NO se bloquea.**
`buildInvoicePayloadFromQuickEdit` lo usa también el flujo de nota crédito. Una
factura ya timbrada en una consulta descuadrada tiene que seguir siendo
anulable: bloquearla dejaría el documento equivocado vivo ante la DIAN sin forma
de revertirlo, que es estrictamente peor que el problema que el guard evita. La
exención es explícita y se nombra en el punto de llamada
(`QuickEditPayloadOptions.enforceTotalMatch: false`), nunca escondida en los
datos; cualquier llamador nuevo hereda el guard por defecto.

**Efecto colateral corregido:** `consultationQueueCache` usa `sessionStorage`
sin esquema, así que un snapshot escrito antes de este cambio deserializa con
`totalMismatch` **undefined** — falsy — y pintaría una consulta descuadrada como
verificada. Clave versionada a `fact_vet.consultationQueue.v2`. **Bumpear la
clave siempre que se añada a `ConsultationQueueRow` un campo del que dependa la
UI.**

**Contrato de entrada cambiado.** `POST /api/invoices` ahora exige
`expectedTotal`. Cualquier cliente que no lo mande recibe `400 invalid_payload`.
Es obligatorio y no opcional a propósito: opcional permitiría saltarse el
control por omisión.

**Gates finales:** `tsc --noEmit` exit 0 · `vitest run` **45 files / 651 tests**
(637 → 651) · `env -u NODE_ENV npx next build` exit 0, `(8/8)`, 20 rutas, 4
estáticas, `ƒ Proxy (Middleware)`. `tsconfig.json` y `next-env.d.ts` sin
modificar tras el build.

**Nueve mutantes, nueve muertos** (4 en detección, 5 en bloqueo/D). Los dos que
importan: el que compara **filas crudas** en vez de filtradas — la hipótesis
original de C-11 — y el que quita la exención de la anulación.

**Sin cobertura automática:** los dos `.tsx`. `vitest.config.ts` usa
`environment: "node"` y no hay jsdom ni testing-library instalados, así que
probarlos exigiría dependencias nuevas. Verificación manual en preview, guion en
la entrega.

**PENDIENTE DE VERIFICACIÓN MANUAL — mergeado sin ella (2026-09-11).** Jean no
tuvo acceso a un preview en esta sesión. Lo mergeado está cubierto por los tres
gates y por 651 tests; lo que queda sin comprobar es **únicamente el render** de
`ConsultationQueue.tsx` y `QuickEditDrawer.tsx`, que no pueden tener test sin
añadir jsdom/testing-library. La exención de la anulación **sí** tiene test
(`does NOT block the annulment path`) y mutante que lo mata. **Verificar en el
preview de la última sesión, antes del cutover de producción.**

*(Reintegrado a mano el 2026-09-11: el commit `ab1f423` que traía este bloque
quedó en `sesion2/c11-assert-totales` sin mergear, porque el PR de C-2 tocó este
mismo archivo y entró antes. El PR de C-11 se cierra sin mergear; el contenido
es éste.)*

**Efecto en producción al desplegar esto:** las consultas que descuadran pasan a
tener `Facturar` deshabilitado. Es el comportamiento buscado —hoy se emiten con
el importe equivocado— pero recepción lo va a notar. Avisar antes. **La cifra
"7 de 52" que se midió aquí es del tenant de demo y ya no aplica: ver
`### El tenant medido NO es el de la clínica`.**

**Deuda registrada, no pagada:** `consultationQueue.ts` pasa de 197 a 284 líneas
(límite `.claude/CLAUDE.md` 150). Tercera vez que crece en esta sesión. Decidir si se
parte cuando se toque C-3.

### Resolved — sesión 2, C-16/C-4/C-7/C-5/C-6 (2026-09-14)

Base: `83ad9ac` (merge del PR #21, nota de alcance). Baseline verificado antes
de tocar nada: 45 files / 664 tests, `tsc` limpio, build `(8/8)`, 20 rutas, 4
estáticas, `npm audit` 0/0. Orden obligatorio de `prompt_sesion_3.md` seguido
al pie: C-16 → C-4 → C-7 → C-5 → C-6, los tres gates entre hallazgo y
hallazgo, uno a la vez.

**C-16 — estado y mensaje propios para la reversión total.**
`detectFullReversal(expectedTotal, items)` nuevo en `consultationQueue.ts`:
`Σ items == 0` en céntimos con `total != 0` en céntimos, **y `items.length >
0`** — un header con total pero CERO filas (el caso preexistente de C-11) NO
es una reversión, sigue siendo mismatch; hay test que fija exactamente ese
límite (`provetToQueue.test.ts`, "flags an invoice that has a header total
but no rows at all"). `detectTotalMismatch` delega en ella primero y devuelve
`null` cuando aplica. Nuevo campo `fullyReversed: boolean` en
`ConsultationQueueRow` y `QuickEditDetail`, propagado en los dos
constructores de cola y en los tres puntos de `page.tsx` que reconstruyen
`QuickEditDetail`. Nueva `ReversedConsultationError` (`provetToSiigo.ts`),
lanzada por `buildInvoicePayloadFromQuickEdit` ANTES del check de mismatch
genérico (y después del de fila corrupta). **UI también tocada a propósito:**
sin actualizar `ConsultationQueue.tsx`/`QuickEditDrawer.tsx`, dejar
`totalMismatch` en `null` para una fila revertida REACTIVABA el botón
`Facturar` — una regresión peor que el bug original. Badge y mensaje propios
(paleta `status-draft`, no `status-rejected`: no es un error a corregir en
Provet). **No se tocó `route.ts` para este hallazgo**: `provetToSiigoInvoice`
nunca construye un payload para una consulta revertida (el guard la
intercepta antes), y `siigoInvoicePayloadSchema.taxed_price` es `positive()`,
así que un payload ya validado no puede tener `items` sumando 0 salvo con
`items: []` (caso ya cubierto, no es este). **No se tocó
`GET /v1/credit-notes`**: cero reconciliación implementada hoy sobre ese
endpoint en todo el repo (`grep` de `created_end`/`created_start` da un solo
archivo, `invoiceReconciliation.ts`); la nota del backlog es para cuando esa
reconciliación se construya.

**C-4 — `created_end` extiende a mañana, no a hoy.** Enunciado contrastado
contra `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` (clase A, "Trampa de fechas sin
hora") antes de tocar código. `colombiaDate(-1)` en vez de `colombiaDate(0)`
en `invoiceReconciliation.ts`; la función ya soportaba offsets negativos, solo
hacía falta invocarla así. Único punto del repo que usa `created_end`.

**C-7 — la verificación truncada deja de leerse como "no existe".** Nueva
`ReconciliationTruncatedError`: se lanza cuando se agotan las
`MAX_RECONCILE_PAGES` (5) con la última página llena (100) y CERO
coincidencias — deliberadamente NO se lanza si ya se encontró al menos una
coincidencia dentro de esas páginas, aunque la última siga llena. Mapeada en
`route.ts` a 409 `reconciliation_truncated` con mensaje propio (no reutiliza
el de `ambiguous_reconciliation`), y entrada dedicada en
`errorTranslator.ts`.

**C-5 — `duplicated_document`/`already_exists` dejan de leerse como "no se
creó nada".** `provablyCreatedNothing` (`route.ts`) ahora devuelve `false`
para esos dos códigos aunque sean 4xx. Efecto real: en el intento inicial,
enruta al mismo camino de reconciliación por marcador que un 5xx ambiguo (en
vez de fallar de inmediato); en el catch final, si la reconciliación no
encuentra el marcador, el claim queda `unknown` (revisión manual) en vez de
liberarse — liberarlo habría dejado la puerta abierta a que el siguiente clic
de recepción generara un timbrado duplicado real.

**C-6 — la `Idempotency-Key` se valida antes del claim, no dentro de
`submitInvoice`.** `idempotencyKeyHeaderSchema` exportado desde
`siigoApi.ts` (antes privado) y reutilizado en `route.ts` con un
`safeParse` justo después de leer el header, ANTES de `getSiigoAccessToken`
y de `acquireInvoiceClaim`. Una clave malformada ahora devuelve 400 sin tocar
la tabla `invoice_claims` en absoluto. **No se tocó `credit-notes/route.ts`**:
esa ruta no toma ningún claim (no llama `acquireInvoiceClaim`), así que el
efecto colateral que describe C-6 no existe ahí hoy.

**19 tests nuevos, repartidos:** 11 en `consultationQueue.test.ts` (C-16) + 2
en `invoiceReconciliation.test.ts` (C-4) + 2 en `invoiceReconciliation.test.ts`
(C-7) + 3 en `route.test.ts` (C-7 uno, C-5 dos) + 1 en `route.test.ts` (C-6).

**Mutación por hallazgo, todos muertos:** C-16 — 5 mutantes (invertir signo de
`expectedCents`, quitar guard de `items.length===0`, quitar la delegación en
`detectTotalMismatch`, quitar el `throw`, colar la frase prohibida en el
mensaje). C-4 — 2 mutantes (volver a `colombiaDate(0)`, `colombiaDate(-2)`).
C-7 — 3 mutantes (quitar el `throw`, invertir `lastPageWasFull`, quitar
`matches.length===0`). C-5 — 2 mutantes (quitar cada código de la exclusión
por separado). C-6 — 2 mutantes (revertir el orden del check, invertir la
condición). **Manual, sin Stryker** (no configurado en el repo); cada mutante
verificado con `diff` vacío tras restaurar antes de continuar al siguiente.

**Gates finales (acumulado de los cinco):** `tsc --noEmit` exit 0 · `vitest
run` **45 files / 683 tests** (664 → 683) · `env -u NODE_ENV npx next build`
exit 0, `(8/8)`, 20 rutas, 4 estáticas · `npm audit` 0/0.

**Entregado como ZIP único** (`sesion3_c16_c4_c7_c5_c6.zip`, 14 archivos, SHA-256
por archivo en el chat) — no cinco ZIPs separados. Dos archivos llevan cambios
de más de un hallazgo: `invoiceReconciliation.ts` (C-4 + C-7) y `route.ts`
(C-7 + C-5 + C-6).

**Pendiente de verificación manual — nueva, se suma a la de C-11.** C-16 toca
`ConsultationQueue.tsx` y `QuickEditDrawer.tsx` (badge y mensaje de
"revertida"). Ningún test de render existe para estos dos componentes
(`vitest.config.ts` en `environment: "node"`, sin jsdom/testing-library). Los
tres gates y los 683 tests cubren la lógica; el render en sí sigue sin
verse. Va al mismo guion de la última sesión, con preview, junto con C-11 y
C-2.

**De la sesión 2 original (C-11, C-1, C-2, C-3, C-4, C-5, C-6, C-7) solo queda
abierto C-3**, deliberadamente, junto con C-15 en la sesión de UI con
preview.

### Frontera de autorización — sesión 4

| # | Origen | Qué |
|---|---|---|
| **A-1** ✅ **CERRADO 2026-09-14 (sesión 4)** — ver `### Resolved — sesión 4, A-1/A-2/A-3/C-12` | N15 | `PUT /api/catalog-mapping` y `POST /api/credentials/health` solo piden `requireSession`. Un `employee` puede cambiar por API el tipo de comprobante DIAN y todo el mapeo. Misma clase que D0; sobrevivió al chat 6a |
| **A-2** ✅ **CERRADO 2026-09-14 (sesión 4)** — ver `### Resolved — sesión 4, A-1/A-2/A-3/C-12` | N19 | El comentario de `auth.ts:14-19` afirma que el hash es irreversible. `sha256` sin sal ni coste no lo es. **La afirmación es falsa y hoy sirve de argumento para aplazar D1** |
| **A-3** ✅ **CERRADO 2026-09-17 (sesión 17)** — ver `### Resolved — sesión 17, A-3/D1` y `docs/DISENO_A3_REVOCACION.md` | N20 | Sin revocación de sesión: cambiar la contraseña no invalidaba JWT vivos. Mitigado en sesión 4 (TTL 24h → 8h, sigue vigente) y **cerrado en sesión 17 con un claim `cv` ligado a la credencial** — NO con el epoch en `credentials_config` que este backlog anticipaba: esa tabla es config de Siigo/Provet y no toca al personal, cuyas credenciales son env vars que la frontera ya ve gratis desde A-4. Cero round-trips, cero `ALTER TABLE`, granularidad por rol. **El botón de "cerrar todas las sesiones" se decidió NO construir** (§6 del diseño), con la condición de reapertura documentada |
| **A-4** ✅ **CERRADO 2026-09-15 (sesión 8)** — ver `### Resolved — sesión 8, A-4` | nuevo | **`middleware.ts` → `proxy.ts` y decisión de runtime.** Diferido desde la sesión 1 a propósito (ver Decisiones de plataforma). Aquí viven los tests de `proxy`/`routeGuard`/`routeAuthz`. **Confirmado en vivo contra 16.3.4: `proxy` corre SIEMPRE en Node y su runtime no es configurable.** La frontera de autorización quedó en Node; el matcher no cambió |
| **C-12** ✅ **CERRADO 2026-09-14 (sesión 4)** — ver `### Resolved — sesión 4, A-1/A-2/A-3/C-12` | nuevo 2026-09-11 (sesión 2) | **Assert de total server-side re-fetcheando Provet dentro de `POST /api/invoices`.** Es la **única** variante del control de C-11 que no se puede evadir. La de la sesión 2 no lo es: **A** vive en el mapper y en la UI, y **D** (`expectedTotal` en el body) lo manda el propio cliente, así que **un POST directo a `/api/invoices` con un `expectedTotal` coherente con un `items` equivocado pasa los dos**. A+D atrapan bugs, no malicia — que es exactamente su modelo de amenaza declarado. Coste de C-12: un round-trip a Provet por emisión. **No se implementó en la sesión 2 por desproporcionada, no por innecesaria** |

### Resolved — sesión 4, A-1/A-2/A-3/C-12 (2026-09-14)

Base: `f706263` (merge del PR sesión 3, `sesion4/nota-credito`, sobre
`93880d1`). Baseline verificado antes de tocar nada: 46 files / 711 tests,
`tsc` limpio, build `(8/8)`, 20 rutas, 4 estáticas, `npm audit` 0/0 —
coincidió al dígito con `prompt_sesion_5.md`. Orden ejecutado: A-1 → A-2 →
C-12, con los tres gates completos entre cada uno; A-3 (mitigación) se
intercaló entre A-2 y C-12 tras confirmar el TTL con Jean.

- **A-1 — `PUT /api/catalog-mapping` y `POST /api/credentials/health` pasan a admin-only**, en ambas capas (defensa en profundidad, mismo patrón que `PUT /api/emission-mode`):
  - `src/middleware.ts`: `ADMIN_ONLY_RULES` gana `{ prefix: "/api/catalog-mapping", sessionOnlyMethods: ["GET"] }` y `{ prefix: "/api/credentials/health" }`.
  - `src/app/api/catalog-mapping/route.ts`: `PUT` pasa de `requireSession` a `requireAdmin` (GET sin cambio — lectura, sin consecuencia fiscal).
  - `src/app/api/credentials/health/route.ts`: `POST` pasa de `requireSession` a `requireAdmin`.
- **A-2 — comentario falso en `auth.ts:14-19` corregido.** Ya no afirma que el hash SHA-256 es "irreversible" (sin sal ni coste, es crackeable offline por diccionario/rainbow table). Documenta que esa afirmación falsa se usaba como argumento para aplazar D1, y referencia D1/`docs/PROJECT_STATE.md` como la corrección real pendiente. Sin cambio de comportamiento, sin tests nuevos — es una corrección de documentación, no un bug de lógica.
- **A-3 — mitigación, NO el diseño completo (decisión explícita de Jean).** `SESSION_TTL_SECONDS` baja de 24h a 8h (`src/services/sessionCookies.ts`). Acota la ventana de "contraseña rotada en Vercel pero JWT viejo sigue vivo" a un turno en vez de un día completo; no la cierra — sigue sin existir un mecanismo de revocación inmediata más allá de rotar `JWT_SECRET` (que además desloguea a todo el mundo, admin incluido). De paso se corrigió una violación de ZERO DUPLICATION que este mismo cambio habría dejado mintiendo: `src/app/settings/profile/page.tsx` tenía un `SESSION_TTL_HOURS = 24` hardcodeado e independiente de `SESSION_TTL_SECONDS`; ahora se deriva de la constante única. El diseño completo (epoch de sesión en `credentials_config`, `ALTER TABLE`, UI de "cerrar todas las sesiones") queda para su propia sesión con Opus High.
- **C-12 — assert de total server-side, ya no evadible.** Nuevo `src/mappers/consultationInvoiceTotal.ts`: `resolveConsultationInvoiceTotal(consultationId, invoices)` filtra por `!credit_note && extractId(consultation) === consultationId` (reutiliza `extractId` de `provetToQueue.ts`), y **falla loud** — `NoInvoiceForConsultationError` con cero matches, `AmbiguousConsultationInvoiceError` con más de uno. **Decisión explícita de Jean: NO replicar el "último gana" de `invoiceByConsultation` — más de una factura es una ambigüedad fiscal que se revisa a mano en Provet, no se adivina.** Nueva `fetchInvoicesForConsultation` en `provetApi.ts` (extiende `firstPage`/`fetchProvetPage` con un `extraQuery` opcional) pide `GET /invoice/?consultation__is=<id>` — **DOCUMENTADO en el schema OpenAPI, NO OBSERVADO en vivo** (`docs/apis/EVIDENCIA_APIS.md §2.9`); por eso el filtrado real ocurre client-side en el mapper, no confía en que el filtro del servidor haya funcionado. `src/app/api/invoices/route.ts`: el fetch a Provet ocurre ANTES de tomar el claim y antes de tocar Siigo (mismo principio ya establecido para el check C-11/D); `expectedTotal` del cliente queda **vestigial** para el check real — sigue siendo obligatorio en el schema (compat de contrato con el frontend) pero ya no es el valor contra el que se compara `payload`. Nuevas ramas de error: `no_provet_invoice` (409), `ambiguous_consultation_invoice` (409), y mapeo de `ProvetAuthError`/`ProvetApiError` a 502 — las tres ocurren antes de `acquireInvoiceClaim`, así que ninguna toca la tabla de claims.
- **Mutación manual (sin Stryker), 3 mutantes verificados, los 3 muertos:** subir el umbral de ambigüedad a `> 2` (muere en `consultationInvoiceTotal.test.ts`), quitar la exclusión de notas crédito (muere en el mismo archivo), y reemplazar el total de Provet por un valor fijo en `route.ts` (muere 29/38 tests de `invoices/route.test.ts` — confirma que el número realmente se usa, no decorativo).
- **Verification:** `npx tsc --noEmit` ✅ exit 0 (los 4 sub-pasos) | `npx vitest run` ✅ **47 files / 733 tests** (711 → 733: +6 A-1, +0 A-2, +0 neto A-3 [2 asserts actualizados], +16 C-12 [3 en `provetApi.test.ts` + 7 en `consultationInvoiceTotal.test.ts` nuevo + 6 en `invoices/route.test.ts`]) | `env -u NODE_ENV npx next build` ✅ exit 0, **20 rutas, 4 estáticas, `(8/8)`**, sin cambio de forma | `npm audit` **0/0, sin cambio**.
- **Entregable:** un solo ZIP (`sesion5_frontera_autorizacion.zip`), SHA-256 por archivo dado en el chat. **No aplicado todavía** — Jean lo aplica con `rsync` y confirma los gates de su lado antes de mergear.

### Higiene, desacople, CI — sesión 5

| # | Origen | Qué |
|---|---|---|
| **H-1** ✅ **CERRADO 2026-09-16 (sesión 15)** — ver `### Resolved — sesión 15, H-1/H-11` | N10 **reclasificado** | **Rediseño del fetch de Provet, no ajuste de paginación.** `invoice__in` funciona (8 filas vs 223 sin filtro), así que `/invoicerow/` deja de traerse entera. `/consultationitem/` se queda como está: para esa colección no hay filtro por padre y la causa raíz escrita era correcta. **Medición del tamaño de lote hecha en sesión 14** (`scripts/medir-h1.ts`, tenant real de Jean): 10/50/100/200/500/1000 ids todos devolvieron 200 (URL de hasta 4926 caracteres); no se encontró techo real dentro del rango probado. `type_code` en `/consultationitem/` confirmado que SÍ filtra server-side (Σ=199=total), pero no resuelve el filtrado por consulta padre — no cambia el veredicto sobre esa colección. **Diseño confirmado por Jean, sesión 14: un solo `invoice__in` por poll, SIN loteo múltiple; techo de seguridad ~800 ids, falla loud por encima, no trunca.** **Implementado sesión 15**: `fetchInvoiceRowsForInvoices` (`provetApi.ts`) + consumidor secuencial en `consultations/route.ts`. **Sonnet 5 Medium**. **Techo de 800 corregido en Tarea 2 (2.10, cierre 2.13, 2026-10-03)**: se aplicaba a los ids de TODA la historia de `/invoice/` y ahora a los de la ventana — ver `### Resolved — Tarea 2` |
| **H-2** ✅ **CERRADO 2026-09-15 (sesión 7)** — ver `### Resolved — sesión 7, Higiene` | nuevo 2026-09-10 | **`provetApi.ts` pedía 7 colecciones sin barra final → 301.** Cada página, dos viajes de red. Recontado en sesión 7: son 7 literales, no 6 (`/consultation`, `/client`, `/patient`, `/invoice` ×2, `/phonenumber`, `/consultationitem`, `/invoicerow`) |
| **H-3** ✅ **CERRADO 2026-09-15 (sesión 7)** — ver `### Resolved — sesión 7, Higiene` | N1 | `Partner-Id` acepta guiones que Siigo rechaza |
| **H-4** ✅ **CERRADO 2026-09-15 (sesión 7)** — ver `### Resolved — sesión 7, Higiene` | N2 **BAJO→MODERADO** | Decimales invertidos. Ya no es latente: `Amoxicillin 250mg` tiene `quantity 0.028` en el tenant y Siigo admite 2 decimales |
| **H-5** ✅ **CERRADO 2026-09-15 (sesión 7)** — ver `### Resolved — sesión 7, Higiene` | N3 | `observations` limitado a 500 donde Siigo permite 4.000 — y ese campo lleva el marcador de reconciliación |
| **H-6** ✅ **CERRADO 2026-09-15 (sesión 7)** — ver `### Resolved — sesión 7, Higiene` | N4 | `payments.due_date` no modelado; un medio de pago de cartera rompe toda emisión |
| **H-7** ✅ **CERRADO 2026-09-15 (sesión 7)** — ver `### Resolved — sesión 7, Higiene` | N12 | `fetchInvoiceFile` y `getSiigoAccessToken` sin timeout |
| **H-8** ✅ **CERRADO 2026-09-15 (sesión 7)** — ver `### Resolved — sesión 7, H-19/H-8` | N23 | 18 `fetch` crudos en 7 archivos (recontado en sesión 7 — el "12 en 5" original no sumaba). No existía `src/services/apiClient.ts` |
| **H-9** ✅ **CERRADO 2026-09-15 (sesión 7)** — ver `### Resolved — sesión 7, Higiene` | L2/L4 | **Cuatro** implementaciones de `America/Bogota` (no tres). Redondeo (`round2`/`toCents`) quedó **sin tocar** — ver riesgo nuevo N24 abajo |
| **H-10** ✅ **CERRADO 2026-09-15 (sesión 6)** — ver `### Resolved — sesión 6, H-10` | D-c | **CI en GitHub Actions.** ~15 min. El mayor retorno por esfuerzo del backlog |
| **H-11** ✅ **CERRADO 2026-09-16 (sesión 15)** — ver `### Resolved — sesión 15, H-1/H-11` | D-d | **Smoke test de emisión autenticado.** Habría atrapado 3 de los 4 fallos que escaparon a los tres gates. **Seguridad CERRADA en sesión 14 (ver `## Previous Update`): es seguro usar `stamp.send: true` en el sandbox — su habilitación DIAN está rota (NIT no coincide, confirmado en el asistente de habilitación de Siigo), estructuralmente imposible que produzca un documento legal real. El sandbox NO puede validar el camino feliz completo — ningún documento de ningún tester ha logrado un envío exitoso a la DIAN ahí.** **Implementado sesión 15 como `scripts/smoke-h11.ts`** (no un test de Vitest: hace un POST real a Siigo + escribe/borra en `invoice_claims` real, así que corre en la máquina de Jean, nunca en este contenedor) — prueba que un rechazo real del sandbox se maneja igual que `route.ts` (`provablyCreatedNothing` → libera el claim o lo marca `unknown`), y que la consulta vuelve a ser facturable de inmediato tras liberarse. No prueba ni puede probar el camino feliz (`cufe` real) |
| **H-12** ✅ **CERRADO 2026-09-15 (sesión 7)** — ver `### Resolved — sesión 7, Higiene` | D-j | Sanear texto también en `creditNote.ts` (fallback `?? reason` de `annulmentReasonLabel`) |
| **H-13** ✅ **CERRADO 2026-09-15 (sesión 7), ya estaba resuelto** — ver `### Resolved — sesión 7, Higiene` | D-k | `customer_settings` en la tabla de traducción de errores. **Hallazgo obsoleto: la entrada ya existía en `ERROR_TRANSLATIONS`** de una sesión anterior sin marcar en el backlog; solo le faltaba test dedicado |
| **H-14** ✅ **CERRADO 2026-09-16 (sesión 13)** — ver `### Resolved — sesión 13, H-14` | P-1 rama A | **Detector de anulaciones en Provet.** `GET /api/annulment-detector` (admin-only), join por `original_consultation` (un salto, ya medido en vivo, no `credit_note_original_invoice`), filtro nativo `credit_note__is=true`. Panel `AnnulmentDetectorPanel.tsx`, solo lectura. Una fila se omite si la factura local ya está `Annulled` (ajuste de Jean) |
| **N24** ✅ **CERRADO 2026-09-15 (sesión 8)** — ver `### Resolved — sesión 8, N24` | nuevo, sesión 7 | **Riesgo de redondeo real, no solo estilo — descubierto al mirar H-9.** `toCents(n) = Math.round(n*100)` puede redondear mal en el límite exacto `x.xx5` (ej. `1.005` → 100 en vez de 101) por el error de punto flotante de la multiplicación directa. `round2` en `provetToSiigo.ts` usa el truco de notación exponencial (`` `${n}e2` ``) que sí lo evita. `toCents` se usa en los guards de coincidencia de totales de C-11/C-12 (ruta crítica legal) — un valor exactamente en el borde podría dar un falso mismatch/match. **Confirmado con Jean: unificar hacia el truco de `round2`, y consolidar ambas en una sola primitiva compartida (`shiftRound`/`roundTo` en `schemas/provet.ts`)** |
| **N25** ✅ **CERRADO 2026-09-15 (sesión 8) — documental, sin cambio de código** — ver `docs/apis/EVIDENCIA_APIS.md §1.12` | nuevo, sesión 7 | `creditNote.ts` tiene el mismo cap de `observations` a 500 que tenía la factura (H-5). **Confirmado vía el portal de ayuda al cliente de Siigo** (fuente distinta de la doc de API citada en H-5): 5 páginas del manual coinciden en 500 caracteres para nota crédito. El cap actual es correcto, no se tocó nada. **Más débil que un 400 real en sandbox — queda pendiente de confirmación empírica si algún día hay POST real de nota crédito (P-2)** |
| **H-19** ✅ **CERRADO 2026-09-15 (sesión 7)** — ver `### Resolved — sesión 7, H-19/H-8` | nuevo 2026-09-14 (sesión 3) | **`invoice_claims` no tenía archivo de test propio en todo el proyecto.** Los guards `WHERE status = 'emitted'`/`'annulling'` de `acquireInvoiceClaim`/`acquireAnnulmentClaim` solo se ejercitaban indirectamente vía tests de ruta que mockeaban `getPool().query` con respuestas canned — un mutante que borraba esa cláusula WHERE no lo detectaba ningún test existente (confirmado por mutación manual en la sesión 3, y de nuevo — ya muerto — en la sesión 7) |

### Resolved — sesión 6, H-10 (2026-09-15)

Base: `65bbb63` (HEAD real de `main` al clonar, confirmado — sin PR pendiente
de merge esta vez). Baseline verificado antes de tocar nada: 47 files / 733
tests, `tsc` limpio, build `(8/8)`, 20 rutas, 4 estáticas, `npm audit` 0/0 —
coincidió al dígito con `prompt_sesion_6.md`.

- **H-10 — CI en GitHub Actions.** Nuevo `.github/workflows/ci.yml`: un job
  (`gates`) en `push`/`pull_request` sobre `main`, que corre los tres gates
  exactos de `.claude/CLAUDE.md §Verification and delivery` como steps separados — `npx tsc --noEmit`,
  `npx vitest run`, `env -u NODE_ENV npx next build` — sin `npm run lint`
  (alias de `tsc`, no añade cobertura) ni `npm audit` (no es uno de los tres
  gates oficiales; se puede añadir aparte si se decide que lo sea). Node fijado
  en **24**, no 20: Vercel deprecó Node 20 para Builds/Functions el 1 de
  octubre de 2026 (`vercel.com/changelog/node-js-20-is-being-deprecated`, medido
  el 2026-09-15), y 24 es lo que Jean ya tiene puesto en Vercel → Project
  Settings → Node.js Version, y coincide con su máquina local (`v24.15.0`,
  medido en sesión 1). Confirmado en la sesión: el `next build` de este mismo
  repo pasa sin ninguna variable de entorno de secretos seteada (Postgres,
  Siigo, Provet) — las rutas dinámicas (`ƒ`) no las evalúan en build time, solo
  en runtime — así que el workflow **no requiere GitHub Secrets** para pasar.
- **Cierra de paso la brecha abierta desde la sesión 1** ("el repo no fija
  versión de Node en ningún lado"): `package.json` gana
  `"engines": { "node": "24.x" }`. Es el mecanismo que Vercel documenta para
  sobreescribir Project Settings si el selector cambia sin que nadie lo note.
- **TDD no aplica** — configuración pura (YAML + `engines`), sin lógica que un
  test de Vitest pueda ejercitar; se dice explícito en vez de fabricar un test
  decorativo, como exige el protocolo para cambios de solo-configuración.
  **Mutación manual tampoco aplica**, por la misma razón: no hay rama de
  código que mutar.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **47
  files / 733 tests, sin cambio** | `env -u NODE_ENV npx next build` ✅ exit 0,
  **20 rutas, 4 estáticas, `(8/8)`, sin cambio de forma** | `npm audit`
  **0/0, sin cambio**. Los tres gates se corrieron dos veces: baseline antes
  de tocar nada, y de nuevo después de añadir `engines` a `package.json` por
  si `npm ci` cambiaba algo — no cambió (solo un warning `EBADENGINE` no
  bloqueante en el entorno de verificación, que corre Node 22; ni la máquina
  de Jean —Node 24.15.0— ni el CI —Node 24 fijado en `setup-node`— lo verán).
  El YAML se validó por separado con un parser antes de entregarlo (no es
  posible disparar un run real de GitHub Actions desde este entorno).

### Resolved — sesión 7, Higiene (2026-09-15)

Base: `71235bb4abdc307d2c781996d2efb1013d06f2ba` (HEAD real de `main` al
clonar, confirmado — commit directo, sin PR pendiente). Baseline verificado
antes de tocar nada: 47 files / 733 tests, `tsc` limpio, build `(8/8)`, 20
rutas, 4 estáticas, `npm audit` 0/0 — coincidió al dígito con
`prompt_sesion_7.md`. Confirmado además en GitHub Actions: el run de CI sobre
ese mismo commit terminó en **Success** (job `Gates`, 1m 4s). Orden ejecutado:
H-19 → H-8, con los tres gates completos entre cada uno.

- **H-19 — `src/services/invoiceClaims.test.ts` (nuevo, 49 tests).** Cierra
  el hueco de dos formas complementarias por cada query con guard: (1)
  aserción literal sobre el SQL enviado a `queryMock` (falla si se borra o
  reescribe la cláusula), y (2) un fake de `pg` que lee el SQL real vía regex
  (`SET status = 'x'`, `AND status = 'y'`, `status <> 'y'`) en vez de decidir
  el resultado por qué función se está probando — si el guard desaparece del
  SQL fuente, el regex del fake deja de matchear y reproduce lo que haría
  Postgres real sin esa cláusula (write incondicional), así que las
  aserciones de comportamiento fallan también, independientemente de (1).
  También cubre, sin test dedicado previo: `getInvoiceClaim` (incluida la
  rama defensiva de `claimed_at` como string), `listOpenClaims`,
  `releaseClaimAsAdmin` (los tres outcomes), `markClaimEmitted`/
  `markClaimUnknown` (truncación a 500 chars), y todas las ramas de
  `claimConflictMessage`/`annulmentConflictMessage`, incluida la rama
  `default` ante un status corrupto.
  - **Mutación manual (sin Stryker), 3 mutantes verificados, los 3 muertos:**
    borrar `WHERE invoice_claims.status = 'annulled'` de `acquireInvoiceClaim`
    (6 tests fallan), borrar `AND status = 'emitted'` de
    `acquireAnnulmentClaim` — **el hallazgo original de H-19, sobrevivió sin
    detectar en la sesión 3** (5 tests fallan), y borrar
    `AND status = 'annulling'` de `markClaimAnnulled` (2 tests fallan).
    `invoiceClaims.ts` verificado idéntico al HEAD tras restaurar cada
    mutante (`diff` limpio).
- **H-8 — `src/services/apiClient.ts` (nuevo) + refactor de 7 archivos.**
  Inventario propio antes de diseñar (el "12 fetch en 5 archivos" de
  `docs/audits/AUDITORIA_FACT_ELECT_VET_2026-09-09.md` no sumaba ni
  internamente y está fechado antes de que existieran los hooks actuales):
  **18 `fetch` crudos en 7 archivos** (`page.tsx` 5, `settings/mapping/page.tsx`
  4, `settings/credentials/page.tsx` 3, `InvoiceClaimsPanel.tsx` 2,
  `HealthCheckStatus.tsx` 1, `emissionOptionsStorage.ts` 2,
  `useConsultationQueue.ts` 1). Diseño confirmado con Jean antes de tocar
  código: `apiRequest(path, options)` centraliza **solo** construcción de
  headers (`Content-Type`, `X-Idempotency-Key`) y `res.json().catch(() =>
  null)` — **nunca** reintenta, **nunca** valida con Zod, **nunca** lanza por
  status no-2xx. Cada call site conserva su propia lógica de 503/409/403,
  `retryWithBackoff`, parseo Zod y fire-and-forget, porque estas 18 llamadas
  genuinamente no comparten esa forma (inventariado antes de escribir una
  línea). El download de blob (`handleDownload` en `page.tsx`) queda **fuera**
  de `apiClient` — no es JSON.
  - **Cambio de comportamiento documentado:** en las dos rutas legalmente
    críticas (`POST /api/invoices`, `POST /api/credit-notes`), un 2xx con
    body no-JSON antes lanzaba un `SyntaxError` crudo (`res.json()` sin
    catch); ahora `apiRequest` devuelve `data: null` y cada call site lo
    convierte explícitamente en fallo ruidoso — `credit-notes` con un
    `throw new Error(...)` explícito ante `data === null`, `invoices` dejando
    que `siigoInvoiceResponseSchema.parse(null)` lance el `ZodError`. Mismo
    resultado observable (falla ruidosa, ninguna emisión fantasma), mecanismo
    distinto — sin test hermano de `page.tsx` que lo cubra (Vitest usa
    `environment: "node"`, sin DOM — brecha estructural preexistente, no de
    esta sesión). **Pedirle a Jean que lo confirme en un preview antes de
    mergear.**
  - `src/services/apiClient.test.ts` (nuevo, 14 tests): construcción de la
    request (headers, serialización string-vs-objeto, idempotencia, merge de
    headers del caller) y manejo de la respuesta (200/429/503/409, body no-JSON
    → `null` sin lanzar, fallo de red → promesa rechazada).
- **Verification (H-19/H-8 solos):** `npx tsc --noEmit` ✅ exit 0 |
  `npx vitest run` ✅ **49 files / 796 tests** (733 → 796) | `next build` ✅
  exit 0, sin cambio de forma | `npm audit` **0/0, sin cambio**.

**El chat continuó en la misma sesión** después de entregar el ZIP de
H-19/H-8 (nunca aplicado por Jean): "termina los que puedas usar con Sonnet
en este chat, si no rompe nada, menos los de Opus". Se tomaron 7 hallazgos
de Higiene más, en orden, con los tres gates completos + mutación manual
entre cada uno. El ZIP final de esta sesión (más abajo) reemplaza al
`sesion7_higiene_apiclient.zip` parcial — **no aplicar ese ZIP intermedio**.

- **H-3 — `Partner-Id` ya no acepta guiones.** `partnerIdHeaderSchema` en
  `siigoApi.ts` pasa de `/^[A-Za-z0-9-]+$/` a `/^[A-Za-z0-9]+$/`, igual que
  `idempotencyKeyHeaderSchema` en el mismo archivo y que `credentialsSchema`
  en `mappers/credentials.ts` (que ya estaba bien — el hueco era solo en la
  defensa server-side). 1 test nuevo en `siigoApi.test.ts`.
- **H-2 — 7 literales de Provet con barra final**, no 6 como decía la
  auditoría vieja (recontado): `/consultation/`, `/client/`, `/patient/`,
  `/invoice/` (×2, incluida la variante filtrada de C-12), `/phonenumber/`,
  `/consultationitem/`, `/invoicerow/`, todos en `provetApi.ts`. Test
  table-driven existente extendido con un assert de barra final por colección
  en vez de un describe nuevo (evita duplicar la tabla).
- **H-7 — timeout con `AbortController` en `fetchInvoiceFile` (descarga
  PDF/XML) y `getSiigoAccessToken` (`/auth`)**, las dos únicas llamadas a
  Siigo sin él (`postToSiigo` ya lo tenía). Mismo `SIIGO_POST_TIMEOUT_MS`
  (120s), ahora exportado desde `siigoApi.ts` y reusado en `siigoAuth.ts`
  para no duplicar el número. 2 tests nuevos con `vi.useFakeTimers()` +
  `vi.advanceTimersByTimeAsync(120_000)` — sin este fix, cada test colgaba
  literalmente 5s hasta el timeout de Vitest, lo cual por sí solo demuestra
  el hallazgo.
- **H-4 — decimales invertidos, corregido.** `siigoInvoiceItemSchema` en
  `schemas/siigo.ts`: `quantity` gana `hasMaxDecimals(n, 2)` (antes sin
  validar — una cantidad de dosificación de Provet como `0.028` pasaba Zod y
  Siigo la rechazaba, quemando el Idempotency-Key); `price`/`taxed_price`
  suben de `hasMaxDecimals(n, 2)` a `hasMaxDecimals(n, 6)`, el límite real
  documentado (`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md`, dos secciones distintas lo
  confirman, incluida la nota nº17: *"quantity admite 2 decimales; price,
  6"*). 3 tests de `siigo.test.ts` que fijaban el límite viejo corregidos al
  contrato real (no son casos nuevos: son los mismos casos con la aserción
  invertida — el patrón "tests que blindan el contrato equivocado" ya visto
  en `creditNote.test.ts` antes de la sesión 3), más 3 tests nuevos.
- **H-5 — `observations` de facturas: 500 → 4.000 caracteres**
  (`siigoInvoicePayloadSchema` en `schemas/siigo.ts`), el límite real
  documentado. 2 tests de límite corregidos, 1 nuevo. **`creditNote.ts` NO
  se tocó** — mismo cap de 500, pero sin evidencia documentada de un número
  distinto para notas crédito (ver N25 en el backlog).
- **H-6 — bloqueo de emisión si el medio de pago mapeado requiere
  `due_date`.** Nueva `PaymentTypeRequiresDueDateError` en `provetToSiigo.ts`
  (mismo patrón que `MissingEmissionSettingError`/`EmptyConsultationError`):
  Siigo exige `payments[].due_date` para medios de cartera y esta integración
  no tiene de dónde sacar esa fecha (Provet no la modela), así que se
  bloquea en vez de inventar una fecha o dejar que Siigo rechace el
  documento con `parameter_required` quemando la Idempotency-Key. Hilado
  completo, no solo el guard: `ProvetToSiigoOptions.siigoPaymentTypes?`
  (opcional, default `[]`, retrocompatible con todo call site existente) →
  `readPaymentTypes()` nuevo en `emissionOptionsStorage.ts` (mismo patrón que
  `readProducts`, pero cae a `[]`, no a un mock, si no hay nada cacheado —
  nunca más permisivo que el comportamiento previo a H-6) → conectado en
  `useEmissionOptions.ts` (estado + listener de `storage` + valor de
  retorno). 3 tests nuevos en `provetToSiigo.test.ts`.
- **H-9 — cuatro implementaciones de `America/Bogota` (no tres), unificadas
  en una sola: `formatColombiaDate(d: Date)` nueva en `schemas/provet.ts`**,
  junto a `toCents`/`hasMaxDecimals` (mismo precedente de primitivas
  compartidas). Las cuatro quedan como wrappers de una línea sobre la
  primitiva: `todayInColombia()` en `provetToSiigo.ts`, `formatDate()` en
  `consultationQueue.ts`, y el `colombiaDate(daysAgo)` local — antes
  duplicado byte a byte — en `invoiceReconciliation.ts` y
  `creditNoteReconciliation.ts`. Comportamiento idéntico, cero tests
  rotos. 3 tests nuevos dedicados a `formatColombiaDate` en
  `provet.test.ts` (no tenía ninguno propio, solo cobertura indirecta vía
  cada consumidor). **El redondeo (`round2`/`toCents`) se dejó sin tocar a
  propósito — ver N24, riesgo real descubierto de paso, no un problema de
  estilo.**
- **H-12 — sanear texto también en `creditNote.ts` (fallback sin sanear).**
  `annulmentReasonLabel` devolvía `ANNULMENT_REASONS.find(...)?.label ??
  reason` — las etiquetas fijas siempre son seguras, pero el fallback
  `?? reason` (una rama defensiva para un valor fuera del enum
  `AnnulmentReason`, nunca alcanzable hoy a través de la UI tipada, pero no
  garantizado en runtime) reenviaba el string crudo sin pasar por
  `sanitizeText`. Ahora todo el valor de retorno se sanea. 1 test nuevo que
  fuerza la rama con un `as AnnulmentReason` corrupto.
- **H-13 — ya estaba resuelto.** `customer_settings` ya vivía en
  `ERROR_TRANSLATIONS` (`errorTranslator.ts`) con mensaje, severidad,
  `quickAction` y `retryable` completos — de una sesión anterior que nunca
  actualizó el backlog. Solo le faltaba test dedicado (como a varias otras
  entradas de la tabla, que no es un hallazgo nuevo: es una brecha de
  cobertura general de la tabla, no específica de `customer_settings`). 1
  test nuevo.
- **H-11 y H-1, no tomados — bloqueados por falta de acceso, no por
  complejidad.** H-11 (smoke test autenticado) necesita credenciales sandbox
  reales de Siigo; H-1 (rediseño del fetch con `invoice__in`) necesita medir
  el tamaño de lote real contra Provet. Ninguna de las dos existe en este
  entorno (`.env.example` vacío, nada en `env`) — mismo bloqueo que P-2.
- **H-14, no tomado a propósito — es feature nueva, no higiene.** El
  detector de anulaciones en Provet cambia qué hace la app con datos
  detectados (¿panel admin? ¿solo log?), una decisión de diseño no tomada.
  Tratarlo como hygiene y decidir la UI unilateralmente violaría "ningún
  cambio de modelo/flujo grande sin proponer el diseño primero".
- **Dos hallazgos nuevos, deliberadamente NO arreglados sin confirmación de
  Jean — registrados como N24 y N25 en el backlog** (ver tabla): el riesgo
  de redondeo en `toCents` cerca del borde `x.xx5` (afecta guards fiscales
  C-11/C-12), y el cap de `observations` en `creditNote.ts` sin evidencia de
  cuál es el límite real para notas crédito.
- **Verification (conjunto completo de la sesión):** `npx tsc --noEmit` ✅
  exit 0 (corrido tras cada uno de los 9 hallazgos) | `npx vitest run` ✅
  **49 files / 812 tests** (733 → 812: +79 en total — 49 H-19, 14 H-8, 1 H-3,
  0 neto H-2 [assert extendido, no test nuevo], 2 H-7, 6 H-4, 3 H-5, 3 H-6, 3
  H-9, 1 H-12, 1 H-13) | `env -u NODE_ENV npx next build` ✅ exit 0, **20
  rutas, 4 estáticas, `(8/8)`, sin cambio de forma** | `npm audit` **0/0, sin
  cambio**.
- **Mutación manual (sin Stryker), un mutante por hallazgo con fix de
  lógica, todos verificados muertos y restaurados:** H-3 (guion en
  Partner-Id), H-2 (una colección sin barra), H-7 ×2 (signal ausente en cada
  función), H-4 ×2 (quantity sin validar, price a 2 decimales), H-5 (cap a
  500), H-6 (guard removido), H-9 (timezone a UTC), H-12 (sanitizeText
  removido). H-13 no aplica — no había lógica nueva que mutar.
- **Entregable:** un solo ZIP (`sesion7_higiene_completa.zip`), SHA-256 por
  archivo dado en el chat — **reemplaza** al `sesion7_higiene_apiclient.zip`
  entregado a mitad de la sesión (no aplicar ese). **No aplicado todavía** —
  Jean lo aplica con `rsync` y confirma los gates de su lado antes de
  mergear.


- **Confirmado en producción, commit `efc52b8` (2026-09-15):** Jean aplicó,
  corrió los 3 gates de su lado (idénticos, sin cambio de forma) y pusheó a
  `main`. El primer run real de GitHub Actions pasó en verde — **47/47
  archivos, 733/733 tests** — con un único warning no bloqueante: GitHub
  fuerza `actions/checkout@v4`/`actions/setup-node@v4` a correr sobre un
  runtime interno Node 24 vía shim porque su propio Node 20 está deprecado
  (`github.blog/changelog/2025-09-19-deprecation-of-node-20-on-github-actions-runners`).
  **Distinto del Node 24 de la app** — es el runtime con el que GitHub
  ejecuta el *código* de la action, no el que compila/testea el proyecto.
  Corregido en el mismo chat: bump a `actions/checkout@v5` /
  `actions/setup-node@v5`, que migraron de verdad su `action.yml` a
  `using: node24` (confirmado contra el registro de cambios real de
  `actions/setup-node`, PR #1325 "Upgrade action to use node24") — no como
  `actions/upload-artifact@v5`, que pese al major bump se quedó en
  `using: node20` hasta su v6; ese es el caso a vigilar si se agregan más
  actions al workflow: el número de versión mayor no garantiza el runtime,
  hay que mirar el `action.yml` de cada tag. No requiere rerun de los 3 gates
  locales — cambio de metadata de CI, no toca código de la app.
- **Entregable:** `sesion6_higiene_h10.zip` (`package.json` únicamente) +
  `ci_workflow_sesion6.yml.txt` **suelto, fuera del ZIP** — `.github/` es un
  dotfolder en la raíz y Archive Utility lo habría descartado en la
  extracción, el mismo problema que ya perdió un `.clinerules` entero. SHA-256
  de cada uno dado en el chat. **Aplicado y confirmado en `main` (`efc52b8`).**
  El bump a v5 de `checkout`/`setup-node` queda como entregable suelto nuevo
  (`ci_workflow_sesion6_v2.yml.txt`) para que Jean lo aplique encima.

### Con credenciales de producción — sesión 6

| # | Origen | Qué |
|---|---|---|
| **P-1** | B1/B2 | Primera emisión real con `stamp.send: true` y captura del JSON crudo. **Nadie ha visto nunca un `stamp` con CUFE.** **T11 cerrada sin esta medición (2026-10-06):** `scripts/medir-t11.ts` está listo y **sin ejecutar** (credenciales de producción, Jean); el refresco es fail-closed, así que una forma distinta de `status`/`cufe` deja los documentos en «Sin respuesta DIAN» a las 72 h, sin escribir nada. Ver `### Resolved — Tarea 11` |
| **P-2** | N8 | Captura del 201 crudo de nota crédito y resolución de la contradicción del enum `reason` (la tabla lista 1,2,3,4,6,7; el esquema declara 1-6) |
| **P-3** | N11 | Confirmar Fluid compute y fijar `maxDuration` explícito. **`maxDuration` FIJADO (Tarea 1, 2026-10-02) — ver `### Resolved — Tarea 1, P-3/N11`. Pendiente: confirmar Fluid compute en el dashboard** |
| **P-4** | N17 | Confirmar si la ventana de reconciliación sobraba, y si `created` viene en COT o UTC |
| **P-5** | — | ~~CSP fase 2~~ **Hecho (T13, 13.18/13.19, 2026-10-13):** `vercel.json` envía `Content-Security-Policy` (enforce, misma política que Report-Only); sin colector (se midió en la consola de producción: 0 violaciones). **No** se hizo la medición local con Chromium (13.17) ni se re-midió el análisis de nonces en Next 16.3.4; `'unsafe-inline'` se mantiene. Ver `docs/AUDIT_REPORT.md §14.8` |
| **P-6** | P-1 | Correr `GET /invoice/?credit_note__is=true` contra el tenant de **producción**. Decide si el detector H-14 hace falta |

### Bloqueantes de terceros — no dependen de Jean

| # | Qué | De quién |
|---|---|---|
| **T-1** | Credenciales de producción de Siigo y Provet | Dueña |
| **T-2** | Resolución DIAN activa y `documentTypeId` de la cuenta | Dueña |
| **T-3** | **Plan Vercel Pro.** El ToS se incumple hoy por dos vías | Dueña |
| **T-4** | Plan de Supabase con backups. **MITIGADO (no resuelto) 2026-10-04:** respaldo propio cifrado escrito (`backup.yml`, Tarea 3) pero **sin ejecución en verde ni simulacro de restauración**; ver `### Resolved — Tarea 3`. El plan de pago sigue siendo decisión de la dueña | Dueña |
| **T-5** | ✅ **CERRADO 2026-09-18 — Provet concedió los tres permisos.** Medido contra el sandbox (Provet Cloud ID 9174) con `scripts/verificar-permisos-provet.ts` y `scripts/verificar-lock-date.ts`: los 7 catálogos responden **200** (`/item/` con 176 registros), `GET /settings/department/` responde **200** (ids 1 y 3) y `financial_period_lock_date` es legible en lista y detalle. Evidencia en `docs/apis/EVIDENCIA_APIS.md §2.11-bis`. **Dos cosas siguen abiertas y NO son este ítem:** producción (ID 5904) no está medida — es otra plantilla, no hay credenciales — y `partial_refund` no se verificó a propósito, porque llamarlo crearía una reversión real; esa confirmación se pide por escrito. **Actualización 2026-10-07 (soporte de Provet, por escrito):** 5904 aún no está habilitada (avisarán); `partial_refund` va con el permiso de facturas y exige escritura, que **no se pide** porque la app solo lee de Provet (`docs/apis/EVIDENCIA_APIS.md §2.11-bis`). **Y el permiso no es el consumidor:** ningún archivo de `src/` llama a esos 7 endpoints, ver H-16. Historia previa, que se conserva porque nombra las claves exactas: **CORREGIDO 2026-09-16 — son TRES permisos con clave exacta, no uno.** La versión anterior decía "permiso `Settings`, una sola petición, no dos": falso. La lista oficial (`developers.provetcloud.com/restapi/permissions.html`, capturada en `docs/apis/API_PROVET_CLOUD_GUIAS.md §7`) los publica por separado: **`settings-items`** (desbloquea `/item/` y los 6 catálogos por tipo) · **`settings-department`** (desbloquea `GET /settings/department/<id>/`) · **`settings-department-finance`** (desbloquea `financial_period_lock_date` y demás campos financieros). Pedirlo como "Settings" a secas es probablemente por qué sigue sin resolverse. Los permisos se gestionan por **plantilla**, que hay que solicitar a soporte de Provet para la plantilla de la integración; sin plantilla la integración hereda los del grupo **Users**. Sigue en pie: la hipótesis de que los catálogos por tipo esquivaran el 403 es FALSA, los 7 dan 403 | Dueña / Provet |
| **T-6** | ¿Se anula alguna vez desde Provet? P-6 puede responderlo sin preguntar | Dueña |

### Hallazgos abiertos el 2026-09-18

| # | Qué | Evidencia |
|---|---|---|
| **H-15** | **La cola degrada la latencia de forma monótona: 3,8 s → 44 s.** Observado en `npm run dev` con la cola abierta, sin cambiar consulta ni volumen. Cada refresco (20 s, `NEXT_PUBLIC_QUEUE_POLL_MS`) dispara 7 endpoints con `page_size=1000`, y el peso documentado es `ceil(page_size / default_page_size)` = **20 peticiones por llamada** contra un límite de 60/min por endpoint. **La latencia está medida; la causa es hipótesis** — no se capturaron los 429 ni las cabeceras de rate limit. **Antes de tocar `page_size` hay que medir el `default_page_size` real por endpoint**; el 50 es documentado, no medido. Cambiarlo sin eso es adivinar. **ABIERTO, causa acotada en Tarea 2 (2.12/2.13, 2026-10-03): ya no se pide `page_size=1000`; el default 50 está medido en 3 de 7 endpoints; Provet NO devuelve cabeceras de rate limit y la medición dio 0 × 429, así que el peso sigue siendo documentado — ver `### Resolved — Tarea 2`** | `docs/apis/EVIDENCIA_APIS.md §2.4`, `§2.14` |
| **H-16** | ✅ **CERRADO 2026-09-21.** La pantalla de mapeo usa el catálogo maestro `GET /item/` (una llamada, no siete: `/item/` es la base polimórfica de los seis tipos, medido en `docs/apis/EVIDENCIA_APIS.md §2.11-quater`), más los `ROW-` de la cola marcados como "Sin ítem en Provet"; archivados y ocultos se muestran con distintivo. **Cero migración:** la clave `provetCode` guarda el id del item, el mismo espacio que `/item/`. **Cierra un defecto que estaba ahí desde siempre:** `reconcileMapping` borraba sin aviso el mapeo de todo ítem no facturado dentro de `PROVET_SYNC_WINDOW_DAYS`. Al implementar aparecieron dos más, también cerrados: el catálogo caído reabría ese borrado por la puerta del error (`preserveSavedCodes`), y elegir producto para un ítem ausente del mapeo guardado era un no-op silencioso (`setItemMapping`). Diseño en `docs/DISENO_H16_CATALOGO.md`. Historia previa: **El permiso de catálogo está concedido y el consumidor no existe.** Ningún archivo de `src/` llama a `/item/`, `/medicine/`, `/procedure/`, `/supply/`, `/food/`, `/laboratoryanalysis/` ni `/laboratoryanalysispanel/` (verificado por `grep` el 2026-09-17). La pantalla de mapeo deriva los ítems de `data.rows[].items` de `/api/consultations`, o sea **solo lo facturado dentro de `PROVET_SYNC_WINDOW_DAYS`** — 176 ítems en el catálogo del sandbox frente a los pocos que caen en la ventana. T-5 se pidió para arreglar esto y se pidió **antes** de que existiera el código que lo usa; el ítem faltaba en el backlog. **Candidato a delegar**: es mecánico y los tres gates lo validan | `docs/apis/EVIDENCIA_APIS.md §2.3`, §2.11-bis |
| **H-17** | ✅ **CERRADO 2026-09-22 — no era un resto de maqueta.** La lista es el vocabulario propio de la app para un dato que la recepcionista ELIGE en el drawer; nada se lee de Provet, así que el 403 de `GET /paymentmethod/` (permiso `Settings: Settings page`, otra clave más) **no bloquea nada y no hay que pedirlo**. Lo que sí faltaba: nadie había contrastado la lista con lo que la clínica cobra. La dueña confirmó el 2026-09-22 **cuatro** formas — Efectivo, Transferencia (cubre Nequi y Bancolombia: "es lo mismo"), Tarjeta Crédito y Tarjeta Débito — y se retiró `Nequi/Daviplata`, que se ofrecía sin que la clínica lo acepte con ese nombre. La lista sale de `page.tsx` a `src/mappers/paymentMethods.ts`, con test y procedencia, y queda documentada en `docs/proyecto/PROJECT_REQUIREMENTS.md §1.2.1`. **Decidido 2026-10-12 (T10, 10.20; respuestas de Jean del 2026-10-07):** la recepcionista sigue siendo la fuente del medio de pago del documento DIAN aunque Provet registre otro `payment_type` (cada forma de pago de Siigo lleva su cuenta contable y código de medio DIAN); la divergencia con el registro clínico se acepta. Pago mixto: no en T10 (se factura en Siigo Nube). Retenciones: no se envían (sin respuesta ⇒ por defecto). Detalle en `docs/proyecto/PROJECT_REQUIREMENTS.md §1.2.1`. Historia previa: **`FIXED_PROVET_PAYMENT_METHODS` está hardcodeado** en `src/app/settings/mapping/page.tsx` como array literal de cinco cadenas (`Efectivo`, `Tarjeta Crédito`, `Tarjeta Débito`, `Transferencia`, `Nequi/Daviplata`). No viene de ninguna API. **Sin decidir**: si es una lista deliberada del lado Provet (el enum real de `invoicepayment.payment_type` tiene 14 valores documentados) o un resto de maqueta que sobrevivió. Contrastar contra la regla del proyecto sobre valores inventados antes de tocarlo | `docs/apis/API_PROVET_CLOUD_GUIAS.md §1.6` |

### Evidencia medida el 2026-09-11 — no repetir como hallazgo nuevo

- **El tenant de sandbox NO es colombiano — bloquea decidir decimales.** Medido
  el 2026-09-11 sobre `awstest.provetcloud.com/9174`: una línea de la factura 5
  trae **`vat_percentage` 12.4 %**, que en Colombia no existe (19 %, 5 % o 0 %),
  los importes llevan céntimos y los datos son de 2021. Es el tenant de
  demostración genérico de Provet. **Cualquier política de decimales o de
  redondeo escrita contra estos datos habrá que reescribirla** cuando llegue el
  tenant real (T-1). Lo que sí se puede hacer sin esperar es C-11, que grita
  ante un descuadre sea cual sea la moneda.
- **Una línea puede llevar un cargo fijo que no sale de `price × quantity`.**
  Medido el 2026-09-11, factura 5 fila 1 (`Amoxicillin 250mg`): `price 48.93`,
  `price_with_vat 55.00`, `quantity 0.028` → 1.54, y sin embargo
  `sum_total = 11.54`. **Faltan 10.00 exactos** que no salen de ningún campo de
  precio. La aritmética interna sí cuadra (`sum 10.27` + `sum_vat 1.27`, con
  12.4 % sobre 10.27). No es un error de Provet: es un cargo fijo dentro de la
  línea (dispensación o mínimo por administración). **Es la demostración
  numérica de por qué `sum_total` se lee literal.** Registrado como evidencia,
  no como tarea.

### Cerrado en la sesión 0

| Origen | Estado |
|---|---|
| H-1 (informe de proyecto) | **Cerrado.** `docs/apis/EVIDENCIA_APIS.md` y las dos referencias de API están commiteadas en la raíz (`a882791`, `0019ef5`) y añadidas a `.claude/CLAUDE.md §Sources` |
| H-2 (informe de proyecto) | **Cerrado.** Una sola definición del cap, en `.claude/CLAUDE.md §Code`: 150 líneas crudas en `/services`, `/mappers`, `/components`; `/src/app` fuera. 17 violaciones, no remediadas a propósito |
| N21 | **Cerrado.** El repo es la única fuente. Prohibido duplicar gobernanza en el Project |
| N22 | **Cerrado por Jean** en `instrucciones_proyecto.md` (quinta tabla `invoice_claims` + ruta `api/invoice-claims`) |
| Gate 3 | **Corregido** en `.claude/CLAUDE.md §Verification and delivery` y `docs/proyecto/AGENT_WORKFLOW_RULES.md §1`: `next build`, no `npm run lint` |
| P-7 (`external_info`) | **Descartado, no diferido.** No existe en `/invoice/`. Sustituto registrado: `set_integration_status` |
| Sobrescritura en `provetToQueue.ts:87-90` | **Hipótesis falsificada.** `consultation` es `null` en las NC, así que `.set()` nunca se sobrescribe. Registrada para que nadie la reabra. El fallo real es C-1, por omisión |
| `status = 99` como marcador de anulación | **Sin evidencia.** `status` es `integer` `readOnly` sin enum publicado; las 4 filas medidas traen `3`. El marcador es `credit_note` |

### Decidido NO hacer — no reabrir

| Descartado | Por qué |
|---|---|
| Refactorizar los 17 archivos que exceden el cap | Deuda cosmética con riesgo de regresión real. Se arregló la regla |
| Mitigar CVE-2026-44581 en `middleware.ts` | La sesión 1 lo cierra igual |
| Migrar a Next.js 15.x como paso intermedio | EOL 2026-10-21, confirmado en endoflife.date |
| `ANNULMENT_REASONS` con 5 motivos | El flujo real es siempre `reason: 2` |
| Migrar `invoice_claims` a `external_info` | Imposible: el campo no existe en `invoice` |
| `ts-prune` como tarea recurrente | Falsos positivos con `z.infer` |
| Las 2 filas `invoices` sin `claim` como tarea de código | Limpieza de datos del día del corte. SQL preparado |
| Subir `@hookform/resolvers` a 5.x en la sesión 1 | Arrastra un bump de Zod, que valida todos los payloads de Siigo. Otra sesión. **Hecho el 2026-11-04 (F-15b, `476e101`): zod 4.6.7 + resolvers 5.9.2, con los cambios de semántica medidos** |

---

### Resolved — Plan U

#### U1 · servicio compartido de usuarios (2026-11-19)
- **Archivos nuevos:**
  - `src/services/staffAdmin.ts` (150 líneas): transacción por cambio, con su evento `staff.*`. Usuario por `email` (script) o por `id` (web). El listado se valida con Zod y nunca lleva hash. `createStaffUser` vuelve a validar correo y nombre.
  - `src/services/staffAdminSql.ts` (59): el SQL del script, en variantes por `email` o `id`, más `INSERT_STAFF_AUDIT_BY_ADMIN_SQL`. Es un desvío del plan: el SQL no cabía en 150 líneas junto al servicio.
  - `src/services/temporaryPassword.ts` (27): el generador, sin cambios.
  - `src/mappers/staffAdminRules.ts` (100): `parseEmail`, `parseDisplayName`, `deactivationVerdict` (no existe / ya inactivo / a sí mismo / último admin) y `staffAuditRow` (actor `system` o `admin`).
- **Script:** `scripts/usuarios.ts` re-exporta lo que importa su test. `usuariosScript.test.ts` está **sin editar** y en verde. `listar` ahora también lee `id` (no se imprime).
- **Evidence gate (plan §2):**
  1. Documentado en el repo: `LOCK_ACTIVE_ADMINS_SQL` y `AUDIT_REPORT.md` §13.2.
  2. Campos nativos: `active`, `session_epoch`, `must_change_password`.
  3. Posible en los datos de la clínica: 2 admins; desactivar al segundo no debe poder pasar.
  4. Radio de daño bajo: no toca emisión. Un falso 409 se salva con el script.
- **Tests:**
  - `staffAdminRules.test.ts` (9) y `staffAdmin.test.ts` (11): RED confirmado (módulos inexistentes).
  - `staffAdmin.pg.test.ts` (4), corrido en **Postgres 16 real**: dos admins desactivados a la vez (×25), tres a la vez mezclando panel y script, desactivarse a sí mismo, y desactivar mientras se reactiva. Nunca quedan 0 admins.
  - Validación de la `.pg`: sin `FOR UPDATE` en `LOCK_ACTIVE_ADMINS_SQL`, falla (2 «done»); mutación revertida.
- **Gates:** `tsc` limpio · `vitest` 246 archivos / 6012 pasan, 190 omitidas · `next build` OK.
- **`/code-review high`:** 4 hallazgos menores.
  - 1 corregido: el servicio vuelve a validar correo y nombre.
  - 2 quedan para U2: validar el id con Zod e invalidar la caché de `staffUserStore`.
  - 1 sin cambio: el listado no se vuelve más estricto.
- **`wc -l`:** `scripts/usuarios.ts` 539 → 378 (fuera del límite, H-6). Archivos nuevos: todos ≤ 150.

#### U2 · API de usuarios (2026-11-19)
- **Rutas nuevas** (solo administración: prefijo `/api/settings/users` en `ADMIN_ONLY_RULES` **y** `requireAdmin` en cada handler):
  - `GET /api/settings/users`: listado de `listStaffUsers` (sin hash), `Cache-Control: no-store`.
  - `POST /api/settings/users`: crea la cuenta; la contraseña temporal sale **una vez** en la respuesta 201, `no-store`. Correo repetido ⇒ 409.
  - `PATCH /api/settings/users/[id]` con `{action}`: `reset` (clave una vez), `deactivate`, `reactivate`, `revoke`. `self` / `last_admin` / `already` ⇒ 409 en español; cuenta inexistente ⇒ 404. Tras cada cambio (y en el 503 incierto) `invalidateStaffUser(id)` en esta instancia.
- **Esquema:** `src/schemas/staffUserAdmin.ts` (35): cuerpo de creación estricto con `parseEmail`/`parseDisplayName`, id uuid en minúsculas, acción estricta. Las guardas siguen **solo** en `deactivationVerdict` (U1); la ruta solo traduce el veredicto.
- **H-4 resuelto:** sin `withAudit`. El servicio ya escribe `staff.*` en la misma transacción con `actor_role = 'admin'` y `actor_user_id` del admin de la sesión; `withAudit` escribiría un segundo evento después de la respuesta y fuera de la transacción. `auditEvent.ts` no cambia. Contraseña y correo nunca en logs (solo el SQLSTATE).
- **Evidence gate (plan §2):** el de U1 aplica tal cual (la guarda no se duplica en la ruta). 1) documentada en el repo; 2) campos nativos `active`, `session_epoch`; 3) 2 admins en la clínica; 4) radio bajo, no toca emisión.
- **Tests:** `staffUserAdmin.test.ts` (9), `users/route.test.ts` (10), `users/[id]/route.test.ts` (19), `proxy.test.ts` +2. RED confirmado (rutas inexistentes; el proxy dejaba pasar al empleado con 200). `staffAdmin.pg.test.ts` 4/4 de nuevo en **Postgres 16 real**.
- **Gates:** `tsc` limpio · `vitest` 249 archivos / 6058 pasan, 190 omitidas · `next build` OK (`/api/settings/users`, `/api/settings/users/[id]`).
- **`/code-review high`:** 5 menores. 1 corregido (invalidar la caché también en el 503 incierto). 4 quedan: intentos rechazados sin auditoría (decisión H-4); el admin puede restablecer o revocar su propia cuenta (U3 puede ocultarlo en su fila); helpers de respuesta repetidos en las dos rutas (Next no permite exportar no-handlers desde `route.ts`); `already` responde 409 (U3 lo muestra como aviso, no como error).
- **`wc -l`:** `src/proxy.ts` 171 → 173 (fuera del ámbito del límite). Archivos nuevos: todos < 150.

#### U3 · pantalla de usuarios (2026-11-19)
- **Pantalla** `/settings/users` (solo administración: `proxy.ts` `ADMIN_ONLY_RULES` + redirección en la página, segunda línea) según el mockup aprobado U-01…U-05. Enlace «Usuarios» en Ajustes solo para administración; el aviso del empleado ahora dice «Credenciales, catálogo y usuarios: solo el administrador».
- **Esqueleto de carga:** la tabla pinta `TableSkeleton` (5 filas × 5 columnas, `aria-busy`, «Cargando usuarios…», `motion-safe:animate-pulse`) hasta que llega la lista; nunca «Sin usuarios» antes de leer. Si la lectura falla, no queda un esqueleto eterno: sale el aviso con «Reintentar».
- **Archivos nuevos:**
  - `src/app/settings/users/page.tsx`.
  - `src/components/UsersPanel.tsx` (87), `UsersTable.tsx` (76), `UserCreateDrawer.tsx` (87), `TemporaryPasswordDialog.tsx` (74).
  - `src/services/staffAdminClient.ts` (73): la única puerta del navegador a `/api/settings/users`. Los componentes no llaman a la API (un test lo comprueba).
  - Desvíos del plan por el límite de 150 líneas y las capas: `src/mappers/staffUsersView.ts` (87; esquema de lectura, textos, «hoy/ayer/hace N» en `America/Bogota`, botones por fila), `src/hooks/useStaffUsers.ts` (101; estado de la lista y de la acción en curso) y `UsersTable.tsx` (la tabla fuera del panel).
- **Contraseña temporal:** solo vive en memoria del diálogo. Sin `console`, `localStorage` ni `sessionStorage` (test). Solo «Ya la copié» lo cierra: Esc y clic fuera están desactivados para no perder una clave que no se puede volver a leer. Si el portapapeles falla, el aviso dice cómo copiarla a mano.
- **Guardas:** la pantalla no decide «último administrador»; muestra el 409 en español del servidor con el título «No se puede desactivar a …» (U-05). Lo único que anticipa, como el mockup aprobado, es «Desactivar» apagado en la propia cuenta (con el motivo en `title`); el servidor lo vuelve a negar.
- **Rol por defecto del cajón:** Recepción (el de menos permisos); Administración se elige a propósito.
- **Tests:** `staffUsersView.test.ts` (13), `staffAdminClient.test.ts` (12), `UsersPanel.test.ts` (21), `proxy.test.ts` +1 ruta (`/settings/users` redirige al empleado). RED confirmado (módulos inexistentes; el proxy dejaba pasar al empleado con 200).
- **Gates:** `tsc` limpio · `vitest` 252 archivos / 6104 pasan, 190 omitidas · `next build` OK (`/settings/users`).
- **Sin correr en navegador:** la sesión no tiene la base ni las credenciales para entrar a la app; la pantalla se probó con `renderToStaticMarkup`. Jean la prueba con una cuenta de recepción de prueba (§3 del plan).
- **`wc -l`:** `src/app/settings/page.tsx` 129 → 131 y `src/proxy.ts` 173 → 175 (ambos fuera del límite). Archivos nuevos: todos < 150.

#### U4 · cierre (2026-11-19)
- **Docs:** `README.md` (§3.1 inicio, «Cuentas», §7.5, §7.6) y `PROJECT_REQUIREMENTS.md` (T8) ahora dicen que las cuentas se gestionan en **Ajustes → Usuarios**; `scripts/usuarios.ts` queda como **respaldo de emergencia** (ningún admin puede entrar).
- **Ayuda:** pantalla nueva `usuarios` en `src/content/ayuda.ts`, `estado: "porRevisar"`; **aprobada por Jean el 2026-11-19** → `"aprobado"`. No lleva `AyudaBoton` (U4 no toca componentes): va en `SOLO_EN_LA_GUIA`. `NOTA_PERSONAL_ADMIN` **no se cambió** (sigue diciendo que lo hace el técnico con el script): Jean decide su texto nuevo.
- **Tests:** `ayuda.test.ts` (RED confirmado: 2 fallos): ids admin con `usuarios`, nuevo test «porRevisar», lista de pendientes = `["pantalla:usuarios"]`.
- **Gates:** `tsc` OK · `vitest` 252 archivos / 6105 tests OK (13 archivos y 190 omitidos, `.pg`) · `next build` OK.

### Resolved — Plan MD

#### MD0 y MD1 (2026-11-19)
- Plan escrito y aprobado; mockup `docs/ui/mockups/23-modos.html` (+ `.png`) aprobado por Jean. Sin código tocado.

#### MD2 · chip, franja, barra y pie del cajón (2026-11-19)
- **Qué:** `emissionModeTag().label` de Pruebas pasa a «Pruebas · sin DIAN» (también el pie de `QuickEditDrawer.tsx`; `CredentialsForm` queda para MD3). `EmissionModeTag.tsx`: chip por estado (Producción blanco con punto verde; Pruebas sólido `#B45309`, mayúsculas, frasco; sin confirmar rojo sólido), franja con etiqueta «Pruebas» / «Emisión bloqueada» y botón **Recargar** (`window.location.reload()`), `modeBarClass(tag)` calcula el borde superior de 3 px que `NavBar` solo aplica. Tokens `--mode-test`, `--mode-test-soft`, `--mode-test-ink` (+ punto de Producción) y sus utilidades en `globals.css`. `data-mode`/`data-mode-strip`, `MEANING`/`sr-only` y la lógica de `emissionModeTag()` intactos.
- **Tests (RED confirmado, 7 fallos → verde):** `EmissionModeTag.test.ts` (chips, franjas, Recargar, `modeBarClass`), `emissionModeState.test.ts` (nombre nuevo).
- **Gates:** `tsc` 0 · `vitest run` 258 archivos ✔ / 14 saltados, 6.224 tests ✔ · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `EmissionModeTag.tsx` 90 → 111 (no estaba en H-7, < 150) · `NavBar.tsx` 167 → 167 · `QuickEditDrawer.tsx` 595 → 595 · `emissionModeState.ts` 203 → 203 · `globals.css` 43 → 71.

#### MD3 · Credenciales: tarjetas y diálogo (2026-11-19)
- **Qué:** `EmissionModeCards.tsx` (nuevo): dos tarjetas con encabezado de color + ícono, «¿Llega a la DIAN?» / «¿Tiene validez legal?» (Sí/No), pie corto y radio real «Usar Pruebas» / «Usar Producción» (`aria-labelledby`); «Modo actual» solo en `initialMode` (`aria-describedby`). `ModeChangeSummary.tsx` (nuevo): origen tenue con borde punteado → destino pleno. `CredentialsForm.tsx` los usa; `onSave`, la confirmación, el `PUT` y los textos de consecuencia no cambian.
- **Tests (RED confirmado → verde):** `EmissionModeCards.test.ts` (nuevo), `CredentialsForm.test.ts` (ya no fija «no van a la DIAN»; fija «Usar …» y «Modo actual»). **No cubierto:** «sin confirmar no hay guardado» y el literal de la consecuencia (no hay Testing Library; el flujo del diálogo necesita jsdom + react-hook-form). El código de ese flujo no se tocó.
- **`/code-review high`:** 4 hallazgos; 2 de accesibilidad y 1 test redundante corregidos; el test del diálogo queda **sin aplicar** (arriba).
- **Gates:** `tsc` 0 · `vitest run` 259 archivos ✔ / 14 saltados, 6.231 tests ✔ · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `CredentialsForm.tsx` 240 → 179 · `EmissionModeCards.tsx` 94 (nuevo) · `ModeChangeSummary.tsx` 25 (nuevo).

#### MD4 · cierre (2026-11-19)
- **Qué:** verificación en Chromium real (Postgres 16 local con datos ficticios, `GET /api/emission-mode` interceptado; procedimiento de `docs/ui/captura/README.md`). Barra a 1366, 820 y 390 px en Producción, Pruebas y sin confirmar: `data-mode` correcto, Producción sin franja, Pruebas con franja y borde superior de 3 px `#B45309` (`box-shadow` inset), sin confirmar con «EMISIÓN BLOQUEADA» + **Recargar** (recarga la página); sin scroll horizontal ni errores de página. Credenciales (1366/820): dos radios «Usar Pruebas»/«Usar Producción», «Modo actual» una vez en el modo vigente; flechas cambian de radio con foco visible (contorno 2 px); cambio a Pruebas abre el diálogo (origen → destino, peligro en bloque rojo, textos intactos); **sin confirmar no hay `PUT`**, Escape cierra sin guardar, confirmar envía un solo `PUT`. A 390 px Credenciales sigue oculta con aviso «use un computador» (AJ4, por diseño).
- **Cubre lo que MD3 dejó sin test unitario:** «sin confirmar no hay guardado» y el literal de la consecuencia, ahora verificados en navegador (no hay test automático).
- **Docs:** `INVENTARIO.md` (nombre «Pruebas · sin DIAN»), `UI_UX_DESIGN_SPEC.md` §1 (tokens y jerarquía). `README.md` no cita el chip. La ayuda no cambia (H-5).
- **Observación (no bloquea):** a 390 px el chip dice «Modo sin confirmar» y la franja ocupa 4 líneas; el diseño pedía chip corto y franja de una línea en el teléfono. Los chips de Pruebas/Producción sí caben. Decide Jean si se ajusta.
- **Gates:** `tsc` 0 · `vitest run` 259 archivos ✔ / 14 saltados, 6.231 tests ✔ · `env -u NODE_ENV npx next build` ✔ (corrido al inicio de la sesión sobre el mismo código; este cambio solo toca docs).

#### Cambio de modo sin llaves de Siigo (2026-11-19, fuera del plan MD)
- **Por qué:** el formulario exigía Partner-Id, usuario y llave para guardar el modo, pero el `PUT /api/emission-mode` no las recibe (solo `mode`, banderas `configured`, `expectedMode`); se descartaban. Era un resto anterior a que el modo viviera en Postgres.
- **Qué:** `credentialsOptionalSchema` (vacías valen; si se escribe una, formato válido) para guardar; `strictCredentialErrors` hace que **«Probar conexión»** siga exigiendo las tres (errores por campo, sin llamar a la API). Aviso y ayuda («Credenciales y modo») ajustados; `INVENTARIO.md` al día. El diálogo de confirmación, `onSave`, el `PUT` y `src/app/api/**` no cambian.
- **Tests (RED → verde):** `credentials.test.ts` (+3), `CredentialsForm.test.ts` (aviso nuevo). **Playwright:** con campos vacíos, elegir Pruebas abre el diálogo; confirmar envía un solo `PUT` sin valores de llaves; «Probar conexión» vacía muestra errores de campo.
- **Gates:** `tsc` 0 · `vitest run` 259 archivos ✔ / 14 saltados, 6.234 tests ✔ · `env -u NODE_ENV npx next build` ✔. `wc -l`: `CredentialsForm.tsx` 179 → 181 · `credentials.ts` 125 → 141.
- **Textos de ayuda** modificados: `ayuda.ts` (pantalla `credenciales`) sigue `aprobado`; Jean revise la redacción.

#### El modo de emisión se actualiza solo en pantalla (2026-11-20, fuera de plan)
- **Por qué:** el chip de modo de la barra (`useEmissionModeTag`) leía `/api/emission-mode` una sola vez al montarse; tras guardar el modo en Credenciales, la barra seguía con el viejo hasta F5. `useEmissionOptions` (el cajón) igual: solo releía con «Reintentar». Sin riesgo fiscal (el servidor compara el modo de cada emisión con el guardado, `emission_mode_mismatch`), pero la pantalla podía decir «Producción» estando en Pruebas.
- **Qué:** `src/hooks/emissionModeSync.ts` (nuevo): aviso `announceEmissionModeChange()`, suscripción `subscribeEmissionModeSync()` (aviso + volver a la pestaña + sondeo de 60 s solo con la pestaña a la vista) y `nextServerMode()` (si la relectura falla se conserva el último modo confirmado; sin modo previo sigue «sin confirmar»). El chip y `useEmissionOptions` usan la misma lectura (`fetchServerMode`, ahora `cache: "no-store"`). Credenciales avisa al guardar y ante un 409. En `useEmissionOptions`, el evento `storage` de otra pestaña vuelve a confirmar al instante en vez de esperar al sondeo.
- **Evidence gate:** no es un guard de emisión; la ruta `POST /api/invoices` y la comparación de modo del servidor no se tocan. Radio de daño si falla: la barra muestra un modo viejo hasta el siguiente disparo (≤ 60 s) o F5, igual que antes.
- **Tests (RED → verde):** `src/hooks/emissionModeSync.test.ts` (12): relectura, visibilidad, sondeo con temporizador simulado, cancelación, sin navegador y que chip, cajón y Credenciales lo usen. **No probado en navegador real.**
- **Gates:** `tsc` 0 · `vitest run` 260 archivos ✔ / 14 saltados, 6.246 tests ✔ · `env -u NODE_ENV npx next build` ✔. `wc -l`: `EmissionModeTag.tsx` 111 → 113; `emissionModeSync.ts` 57 (nuevo).
- **Decisión (Jean, 2026-11-20): regla anotada, proveedor compartido diferido.** La regla «contrato de refresco» quedó en `.claude/CLAUDE.md` (§Code). El chip y el cajón piden el modo por separado (2 GET por minuto por PC en `/`, solo a Postgres). Un proveedor compartido del modo (React Context en el layout) **no se hace antes del primer uso real**: toca `useEmissionOptions`, que arma la compuerta de emisión. Se retoma si el chip o el cajón se desincronizan en la práctica, o si se agrega otro dato global a la barra. No se reescriben cola, historial ni catálogo con una librería sin un problema medido.

### Resolved — Plan AJ

#### AJ5 · cierre (2026-11-19)
- **Qué:** `ayuda.ts`: `RUTINA_ADMIN` dice «En **Ajustes → Herramientas**, mire **Estado DIAN**»; la pantalla «paneles» cita la ruta y pasa a `estado: "porRevisar"` (no se muestra hasta el «sí» de Jean; `ayuda.test.ts` espera `["pantalla:paneles"]` y `«Ajustes → Herramientas»` entra en `NO_LITERALES`, como «Ajustes → Conexiones»). `README.md` (§ tabla de pantallas y árbol), `docs/ayuda/MANTENIMIENTO.md` y `INVENTARIO.md` apuntan a `settings/tools/page.tsx` y `mappers/settingsNav.ts`.
- **Playwright (Chromium real, Postgres 16 local con datos ficticios, Provet/Siigo apuntados a un puerto muerto; procedimiento de `docs/ui/captura/README.md`):** admin: 7 secciones, la activa lleva `aria-current`, un solo `<main>`, los 6 paneles en `/settings/tools`, `/settings` sin paneles apilados. Recepción: 3 secciones + nota «solo el administrador»; `/settings/tools|users|credentials|mapping` redirigen a `/`. Contraseña temporal (`mcp`): sin menú ni enlaces; `/settings`, `/settings/profile`, `/settings/tools` → `/settings/password`. Teclado: Tab recorre las 7 secciones con `:focus-visible` y anillo visible; Enter navega. Anchos: 820 px menú lateral (200 px); 767 y 390 px barra superior (49 px alto), sin scroll horizontal; a 390 px los paneles de administración quedan ocultos con aviso.
- **Observaciones (no son fallos de AJ):** (1) `/settings/password` no lleva menú tampoco con admin: es lo que decidió AJ3 (la página dibuja su marco con «Ajustes»). (2) Tras el login con contraseña temporal la URL sigue en `/` hasta la primera navegación dura (la redirección a `/settings/password` la hace `proxy.ts` al recargar); es anterior a AJ, el login no se tocó.
- **Fuera de alcance, sin tocar:** los mensajes de `creditNoteQueue.ts` dicen «Ajustes → Emisiones bloqueadas» (ahora en Herramientas; texto fiscal con tests) y `README.md:432` igual; decide Jean.
- **Gates:** `tsc` 0 · `vitest run` 258 archivos ✔ / 14 saltados, 6.218 tests ✔ · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `ayuda.ts` 446 → 447 (en `src/content`, fuera del límite de 150).

#### AJ4 · contenido de `/settings` y `/settings/tools` (2026-11-19)
- **Qué:** `src/app/settings/tools/page.tsx` (nuevo, servidor): los seis paneles (Estado DIAN, Emisiones bloqueadas, Reparar historial, Facturas revertidas, Pendientes antiguos, Auditoría) en el mismo orden, con `AyudaBoton pantalla="paneles"` y el aviso bajo 640 px (H-5). Redirige: sin sesión → `/login`, `mcp` → `/settings/password`, no admin → `/`. `proxy.ts`: prefijo `/settings/tools` en `ADMIN_ONLY_RULES`. `/settings` queda en Conexiones + «Inicio de la app»; se retiran los paneles y los enlaces apilados (los reemplaza el menú). `src/app/api/**` sin diff.
- **Tests (RED: proxy daba 200 al empleado; página inexistente):** `proxy.test.ts` (+`/settings/tools` en la prueba de redirección del empleado); `tools/page.test.ts` 4 (sin sesión, `mcp`, empleado, admin con los 6 paneles en orden + ayuda + aviso); `settingsNav.test.ts` ya no exime a `/settings/tools`.
- **`/code-review high`:** 2 nits. Sin cambio: título repetido en el aviso móvil; los docs `MANTENIMIENTO.md`/`INVENTARIO.md` que citan `settings/page.tsx` los actualiza AJ5.
- **Gates:** `tsc` 0 · `vitest run` 258 archivos ✔ / 14 saltados, 6.218 tests ✔ · `env -u NODE_ENV npx next build` ✔ (`/settings/tools` en la tabla de rutas).
- **`wc -l` antes → después:** `settings/page.tsx` 121 → 50 · `proxy.ts` 175 → 177 (fuera del límite; +2). Nuevo: `tools/page.tsx` 54.
- **Pendiente:** 👤 Jean revisa el menú como administración y como recepción; AJ5 (Playwright + ayuda).

#### AJ3 · marco compartido (2026-11-19)
- **Qué:** `src/app/settings/layout.tsx` (nuevo, servidor): verifica la sesión y pasa `role`/`mcp` a `SettingsShell` (cliente: un `NavBar`, `SettingsMenu` y el área de contenido; un solo `<main>`). `SettingsMenu` (lateral ≥ 768 px, barra horizontal abajo; la nota de recepción solo ≥ 768 px). `/settings/password` y la sesión `mcp` se pintan **sin marco ni menú** (H-4). Las 5 `page.tsx` (`/settings`, `credentials`, `mapping`, `users`, `profile`) pierden `<main>`, `NavBar` y el botón «Inicio»/«Ajustes»; sus títulos, `AyudaBoton` y avisos bajo 640 px no cambian. `proxy.ts` y `src/app/api/**` sin diff. El menú no es una frontera de seguridad (H-3).
- **Tests (RED: módulo inexistente):** `SettingsShell.test.ts` 8: un NavBar y un `<main>`, 7 secciones y una activa; recepción sin enlaces de administración y con la nota; rol desconocido ⇒ recepción; password y `mcp` sin marco; ninguna página de `settings/*` (salvo password) importa `NavBar`, dibuja `<main>` ni `ArrowLeft`.
- **`/code-review high`:** 5 observaciones menores. Corregida: la nota de recepción ya no entra en la barra móvil. Sin cambio: sesión del layout persistente al navegar (los flujos terminan en navegación completa); `mcp` fuera de password sin `<main>` (proxy y páginas ya redirigen); la prueba del layout es de texto; enlaces apilados de `/settings` hasta AJ4.
- **Gates:** `tsc` 0 · `vitest run` 257 archivos ✔ / 14 saltados, 6.213 tests ✔ · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `settings/page.tsx` 130 → 121 · `credentials/page.tsx` 198 → 192 · `mapping/page.tsx` 600 → 594 · `users/page.tsx` 44 → 34 · `profile/page.tsx` 89 → 87 (`src/app`, fuera del límite). Nuevos: `SettingsShell.tsx` 28, `SettingsMenu.tsx` 54, `layout.tsx` 20.
- **Pendiente:** Playwright en AJ5; AJ4 debe quitar la excepción de `/settings/tools` en `settingsNav.test.ts`.

#### AJ2 · navegación pura (2026-11-19)
- **Qué:** `src/mappers/settingsNav.ts` (nuevo, 78 líneas): `SETTINGS_SECTIONS` (7 secciones, URL sin cambios), `settingsMenuFor({role, mcp})` (solo `admin` exacto ve Administración; rol ausente/desconocido ⇒ menú de recepción; sesión `mcp` ⇒ sin menú) y `activeSection(pathname)` (prefijo por segmento, gana el más largo). No decide acceso (H-3).
- **Tests (RED: módulo inexistente):** `settingsNav.test.ts` 20: recepción nunca recibe sección de administración + nota; fail-closed; `mcp` sin menú; nombres de H-6; URL fijas; cada ruta existe como página (`/settings/tools` exenta hasta AJ4: **AJ4 debe quitar la excepción**); activa por ruta.
- **Gates:** `tsc` 0 · `vitest run` 256 archivos ✔, 6.201 tests ✔ (14 archivos `.pg` omitidos) · `env -u NODE_ENV npx next build` ✔. `wc -l`: 78 + 117 (archivos nuevos).

#### AJ1 · mockup `21-ajustes.html` (2026-11-19)
- **Qué:** `docs/ui/mockups/21-ajustes.html` (nuevo, solo documentación): A-01 admin/Conexiones, A-02 Herramientas (seis paneles en una página, P-AJ1 default), A-03 recepción, A-04 tablet/teléfono (pestañas arriba), A-05 contraseña temporal sin menú. **Aprobado por Jean: «aprobado todo».** AJ2…AJ5 desbloqueadas.
- **Gates:** sin código (solo un HTML en `docs/`); renderizado en Chromium sin errores de JS.

### Resolved — Plan UP

#### UP1 · servicio: quitar bloqueo y editar nombre (2026-11-19)
- **Qué:** `src/services/loginRateLimitClear.ts` (nuevo): `clearEmailLockout(q, email)` borra **solo la fila de correo** del freno (`WHERE email_hash = $1 AND kind = 'email'`, clave por `rateLimitKey`, nunca el formato `rl:email:` a mano) y `readEmailLockoutRows`. `src/services/staffAdminProfile.ts` + `staffAdminProfileSql.ts` (nuevos): `unlockStaffLogin` (busca el correo por id, borra, audita `staff.lockout_cleared`; sin fila ⇒ éxito idempotente, igual auditado), `renameStaffUser` (`parseDisplayName` antes de la BD, `FOR UPDATE`, solo `display_name`, mismo nombre ⇒ `changed: false` sin escritura ni auditoría; `staff.name_changed` sin nombre), `readEmailLockouts` (`lockedUntil` solo si está en el futuro; `locked_until` ilegible ⇒ lanza). Todo en `transaction` con `TX_SETUP_SQL` (`lock_timeout` 5 s).
- **H-10 resuelto:** `auditEventSchema.event` acepta cualquier `^[a-z_]+(\.[a-z_]+)+$` y un evento sin entrada en `AUDIT_DETAIL_SCHEMAS` queda con `detail: null` ⇒ `auditEvent.ts` **no se tocó**. `staffAdminRules.ts`: +2 eventos.
- **Fuera de la fila (0 líneas):** `staffAdmin.ts` exporta `transaction`, `audit` y `targetOf` para no copiarlos (reuse-first). `loginRateLimitStore.ts`: solo `export` de `rateLimitKey`.
- **Tests (RED confirmado: módulos inexistentes):** `staffAdminProfile.test.ts` 19 (fila de correo sí, IP no; clave normalizada; `not_found`; idempotente auditado; correo nulo ⇒ ROLLBACK; 6 nombres inválidos sin tocar la BD; 80 emoji válido; auditoría sin nombre ni correo; lockouts vencidos/ausentes/ilegibles). `staffAdminProfile.pg.test.ts` 7 con **Postgres 16 real** y el login real (`reserveLoginAttempt`): bloqueada ⇒ quitar ⇒ entra, fila IP idéntica; login sosteniendo IP→correo ⇒ el borrado espera y termina; login que no suelta ⇒ `55P03` en < 8 s sin cambios; 10 rondas de logins + unlocks concurrentes sin rechazos ni `[loginRateLimit]` en el log; dos «quitar bloqueo» seguidos y simultáneos sin fallo (4 auditados); rename solo cambia `display_name`.
- **Evidence gate (plan §2):** (1) documentado en el repo (§13.2-D.6, valores de diseño), sin vía manual previa: función nueva acotada. (2) se reutiliza `login_rate_limits` y `rateLimitKey`. (3) posible: 5 personas, una IP, clave mal escrita en hora pico (H-2). (4) radio: 5 intentos más sobre **una** cuenta, solo admin, auditado, la fila de IP intacta; si falla, se vence sola en 15 min. Ninguna ruta de emisión tocada.
- **`/code-review high`:** 5 hallazgos. 3 corregidos (el `.pg` de carrera ahora falla si el login registra un deadlock/timeout; nota de los intentos en vuelo que el borrado no recuenta; aserción vacía en el unit). 2 sin cambio: el listado no refleja el bloqueo **de IP** (P-UP3, por diseño; **UP2/UP5 deben decirlo**: si nadie entra, esperar 15 min) y los `export` de `staffAdmin.ts` (anotados arriba).
- **Gates:** `tsc --noEmit` 0 · `vitest run` con `TEST_PG_URL` (Postgres 16 local) 267 archivos ✔, 6.321 tests ✔ (0 saltados) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `loginRateLimitStore.ts` 236 → 236 · `staffAdmin.ts` 150 → 150 · `staffAdminRules.ts` 100 → 102 · `auditEvent.ts` 829 → 829. Nuevos: `loginRateLimitClear.ts` 60, `staffAdminProfile.ts` 66, `staffAdminProfileSql.ts` 19.

#### UP2 · API: quitar bloqueo, editar nombre (2026-11-19)
- **Qué:** `src/schemas/staffUserAdmin.ts`: unión discriminada por `action` (`reset|deactivate|reactivate|revoke|unlock` y `rename` con `displayName` por `parseDisplayName`), `.strict()` por acción. El tipo `StaffUserAction` sigue siendo las 4 acciones que envía la pantalla (UP4 lo amplía). `[id]/route.ts`: `unlock` ⇒ `{id, cleared}`; `rename` ⇒ `{id, changed, displayName}` (404 en español si no existe, 400 si el servicio rechaza el nombre); `reset` llama a `unlockStaffLogin` después de la contraseña, dentro de un `try/catch` (solo el SQLSTATE al log) y responde `lockoutCleared`. `route.ts`: `GET` suma `lockedUntil` con `readEmailLockouts`.
- **H-9 (medido en el código):** `vet_name` se escribe solo en `login/page.tsx` y `settings/password/page.tsx` (`createNameCookie`); el perfil lee la BD (caché ≤ 60 s). Renombrar no actualiza la barra de esa persona hasta que reingrese.
- **Tests (RED confirmado: 1 en el esquema, 11 en las rutas):** esquema +9; `[id]/route.test.ts`: 401/403 también en `unlock`/`rename`, 400 de `rename` (vacío, 81 caracteres, invisible, sin nombre, `displayName` en `unlock`), 404, `reset` limpia el bloqueo y sobrevive a que falle (sin la clave en el log), el nombre no se registra; `route.test.ts`: `lockedUntil` por correo y 503 si falla la lectura.
- **Evidence gate (plan §2):** igual que UP1; esta tarea solo expone la función a administración con sesión y 403 a recepción. Radio: 5 intentos más sobre una cuenta, auditado, IP intacta; `reset` nunca pierde la contraseña por este paso.
- **`/code-review high`:** 3 observaciones menores, sin cambio: `reset` audita `staff.lockout_cleared` aunque no hubiera bloqueo (decisión de UP1: idempotente y auditado); `lockoutCleared: true` significa «no queda bloqueo de correo», no «había uno»; la barra superior (H-9, arriba).
- **Gates:** `tsc --noEmit` 0 · `vitest run` 253 archivos ✔ / 14 saltados (`.pg` sin `TEST_PG_URL`; UP2 no agrega `.pg`), 6.150 tests ✔ · `env -u NODE_ENV npx next build` ✔.
- **`wc -l`:** `route.ts` 74 → 79 · `[id]/route.ts` 91 → 121 · `staffUserAdmin.ts` 35 → 51 (`src/app` fuera del límite; el esquema < 150).

#### UP4 · Pantalla: Quitar bloqueo, Editar nombre, Ocultar desactivadas (2026-11-19)
- **Qué:** `staffUsersView.ts`: `lockedUntil` obligatorio en la fila, `isLocked`/`formatLockedUntil` (Bogotá), `visibleUsers`/`hiddenCount`, `rowActions` suma «Quitar bloqueo» (solo bloqueadas, primero) y «Editar nombre» (solo activas). `staffAdminClient.ts`: `renameStaffUserRequest`. `useStaffUsers.ts`: `unlock` por `act`, `rename` con mensaje en español. `UsersTable`: insignia «Bloqueada hasta HH:mm». `UserRenameDialog.tsx` (nuevo). `UsersPanel`: casilla «Ocultar desactivadas · N ocultas» (activa por defecto, estado local; sin desactivadas no se muestra). Sin llamadas directas a la API desde componentes; emisión y servidor intactos.
- **Tests (RED confirmado: 11 fallos):** mapper +7, cliente +3, componentes +4 (fila bloqueada, Editar nombre, diálogo, límites de líneas).
- **Gates:** `tsc --noEmit` 0 · `vitest run` 253 archivos ✔ / 14 saltados (`.pg`), 6.166 tests ✔ · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `UsersTable` 76 → 77 · `UsersPanel` 87 → 108 · `staffUsersView` 87 → 112 · `staffAdminClient` 73 → 85 · `useStaffUsers` 101 → 120 · nuevo `UserRenameDialog` 68. Todos < 150.
- **Pendiente de Jean:** prueba manual con cuenta de prueba (plan §3). Playwright no corrido.

#### UP5 · Cierre: ayuda y README (2026-11-19)
- **Qué:** `src/content/ayuda.ts`: 3 términos nuevos del glosario (`quitar-bloqueo`, `editar-nombre`, `ocultar-desactivadas`) con `estado: "porRevisar"` (no se muestran hasta el «sí» de Jean); la pantalla `usuarios` (aprobada, intacta en pasos/viñetas) los cita en `terminos`. Dicen lo medido: el bloqueo se vence a los 15 min, el de IP no lo toca el botón (H-1/P-UP3) y el nombre nuevo se ve al volver a entrar (H-9). README §Cuentas (acciones nuevas, «no se borran usuarios» = H-8 como decisión, `reset` limpia el bloqueo) y §7.6 (fila «Login bloqueado»). `docs/ayuda/TEXTOS.md` con los textos por revisar. P-U4 anotada como **revisada** en `PLAN_USUARIOS_PANEL.md`. `PROJECT_REQUIREMENTS.md` no cita el rename: sin cambio.
- **Tests (RED confirmado: 2 fallos):** `ayuda.test.ts`: la lista de pendientes ahora son los 3 términos; estado `porRevisar`, citados por la pantalla y con 15 minutos / volver a entrar.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 253 archivos ✔ / 14 saltados (`.pg`), 6.167 tests ✔ · `env -u NODE_ENV npx next build` ✔.
- **Textos:** Jean dio el «sí» el 2026-11-19: los 3 términos pasan a `aprobado` (el glosario ya los muestra).
- **Pendiente de Jean:** la prueba manual de UP4 (plan §3).

### Resolved — Revisión de la base y los workers (2026-11-20)
- **Qué:** revisión de Supabase (`fact-elect-vet`, Postgres 17, 13 MB, 11 tablas con RLS) y de los 3 workflows de GitHub Actions. Medido: `ops.reconcile_run` con trigger `cron` 1077 corridas desde 2026-10-05, 24 en las últimas 24 h; `backup.yml` 98 corridas, las 20 últimas `success`; `backup_reader` solo con `SELECT`. Índices, triggers, columnas y CHECK coinciden con `docs/sql`.
- **Corregido (aplicado a mano, ver `docs/sql/SQL_HARDENING.sql`):** (1) `anon` y `authenticated` tenían todos los privilegios (incluido `TRUNCATE`) en `invoices`, `invoice_claims`, `credit_note_claims`, `catalog_mapping`, `credentials_config`, `login_rate_limits` (permisos por defecto de Supabase); `REVOKE` aplicado y verificado en 0 filas, más `ALTER DEFAULT PRIVILEGES`. (2) Índice duplicado `idx_invoices_consultation` borrado; queda `invoices_consultation_id_idx`.
- **Abierto, sin tocar:** `invoices`, `invoice_claims`, `credit_note_claims`, `catalog_mapping` y `credentials_config` están vacías (comprobar antes del primer uso); el repo no trae el `CREATE TABLE` de 5 tablas y Supabase registra 1 sola migración, así que el esquema no se reconstruye solo con el repo; función `rls_auto_enable` en vivo sin mención en el repo; el plan Free pausa tras 7 días sin actividad (hoy no ocurre: reconciliación horaria y keep-alive diario) y no ofrece respaldos descargables, por eso T-4 sigue en «mitigado» hasta un simulacro con la clave `age`.
- **Ruido conocido:** el log de Postgres de Supabase repite `schema "pg_pgrst_no_exposed_schemas" does not exist` (~112/h, anterior al `REVOKE`); es de la API REST (PostgREST), que la app no usa. Causa inferida, no confirmada en la documentación.
- **Gates:** solo documentación y un `.sql` a mano; no hay código, así que tsc/vitest/build no cambian.

### Resolved — Facturas sin DIAN: tres arreglos de código (2026-12-17, rama para revisión de Jean)
- **Origen:** revisión de solo lectura de producción (Supabase `audit_events`/`invoices`/`invoice_claims` y errores de Vercel), 2026-11-25 → 2026-12-17. Producción corre el commit de #138, detrás de `main` (#142).
- **1 · Obsequio con precio $0 y líneas negativas (`provetToSiigo.ts`, `siigoLineErrors.ts`, `errorTranslator.ts`):** `resolveGiftTaxBase` ya no devuelve un `tax_base` de 0 cuando el producto Siigo mapeado tiene precio de lista $0 (`MissingGiftTaxBaseError` con motivo `zero_price`); una línea negativa lanza `NegativeLineError` antes de construir nada. Ambos van al traductor con `retryable: false`. Medido: la visita 11260012622 (12-14) quedó descartada tras rechazos de Zod por `tax_base` 0, y un rechazo `taxed_price` ≤ 0 venía de una línea negativa. **Evidence gate:** (1) el schema del payload exige `tax_base` y `taxed_price` positivos; (2) sin campo nativo; (3) visto en la clínica; (4) radio: ninguno, el servidor ya los rechazaba; ahora el mensaje dice qué línea es. **Cambio de contrato:** el test C-16 «does NOT block the annulment path» esperaba que un payload con una línea revertida (−24,11) se construyera con `enforceTotalMatch: false`; el único que pasa `false` hoy es la emisión con «neto confirmado» (`invoiceEmissionClient.ts`) y ese payload nunca pasaba el `taxed_price` positivo de la ruta. Ahora espera `NegativeLineError`. **Revisar con Jean.**
- **2 · Auditoría de envíos rechazados (`auditRefusedInvoice.ts`, `auditEvent.ts`):** un `invoice.emit` `invalid_payload` guarda la `documentKey` si pasa su schema estricto y hasta 5 rutas de campo (`detail.fields`, solo rutas seguras, nunca valores). Antes no se podía saber de qué consulta era (refusals de 11-27/28, 12-01/02/04/10). Ajustados 2 tests de `auditEvent.test.ts` y 1 de `invoices/route.test.ts` que fijaban `consultation_id: null`.
- **3 · Facturas recuperadas sin revisión DIAN (`recoveredStamp.ts`, `recoveredStampMode.ts`, `invoiceHistoryRepair.ts`):** `prepareInvoiceRowFromSiigo` (reparación y reconciliador) escribe `stamp_requested`: `true` si la lectura de Siigo trae `stamp`; si no, según el modo guardado (`production` → `true`, `sandbox`/sin fila → `false`); modo ilegible o corrupto → NULL y log `[history-repair]`, sin bloquear la reparación. **Desvío de 11.6** («reparación → NULL»): el refresco DIAN solo relee filas con `stamp_requested`, y FV-3-21017/21018 (Draft, recuperadas 11-25) nunca se revisaron. **Evidence gate:** (1) Siigo omite `stamp` en una factura sin timbrar y la ruta rechaza un `stamp.send` distinto del modo; (2) sin campo nativo; (3) visto en la clínica; (4) radio: un `true` equivocado solo cuesta lecturas DIAN por 72 h.
- **4 · Emisiones atascadas:** sin código. El panel «Emisiones bloqueadas» ya lista los claims `unknown` con `absentProven` y permite liberarlos; el log del reconciliador en cada pasada es el que alimenta `ABSENT_PROVEN`, así que no se toca.
- **Sin tocar la base:** las 5 filas existentes (FV-3-21017, 21018, 21019, 21245, 21794) siguen con `stamp_requested` NULL y fuera de la ventana de 72 h; se revisan con «Consultar DIAN» como admin, o con un `UPDATE` que Jean apruebe. La consulta 11260011846 (claim `unknown` desde 11-25) se libera en el panel tras comprobar Siigo Nube.
- **Tests (RED confirmado en los tres):** `provetToSiigo.lineGuards.test.ts`, `auditRefusedInvoice.test.ts` (5), `recoveredStamp.test.ts` (3), 5 casos nuevos en `invoiceHistoryRepair.test.ts`. Mutación: quitar el guard de línea negativa rompe 1 test; ignorar el `stamp` rompe 3.
- **Gates:** `tsc` ✔, `vitest` ✔ (373 archivos / 7.681), `next build` ✔. **No se probó en el navegador ni contra Siigo.**

## Decisiones de plataforma — cerradas el 2026-09-10, no relitigar

1. **Vercel Pro es el destino de producción.** La razón no es el precio: es cero
   migración, y que Vercel es la implementación de referencia del middleware —que
   en Next 16 pasa a llamarse Proxy— y sigue siendo un obstáculo arquitectónico
   declarado para el resto de proveedores. **Toda la frontera de autorización de
   esta app es middleware.**

2. **Render Starter ($7/mes) queda como alternativa evaluada y NO descartada**,
   con condición de entrada explícita: **bloqueada hasta que H-1 esté cerrado**.
   Motivo medible: `provetApi.ts:144` hace `all.push(...results)` con
   `page_size=1000` sobre seis colecciones, contra los 512 MB de Starter.
   A favor de Render: región Ohio (`us-east-2`), donde vive Supabase; al
   decidirse esto el despliegue estaba en `iad1`, Virginia (desde la Tarea 1.8
   está en `cle1`, Cleveland — ver `### Resolved — Tarea 1, P-3/N11`).
   *Actualización del 2026-09-10:* con `invoice__in` confirmado, la huella de
   `/invoicerow/` no se reduce — **se elimina**. La condición se relaja.

3. **Firebase App Hosting: descartado por ahora.** Limita el cacheo en apps Next.js
   con middleware, y su free tier de 180.000 vCPU-segundos es justo contra el
   sondeo de 20 s. **Firebase Auth y Firestore descartados sin condición:**
   adoptarlos supondría reescribir la capa de autorización endurecida en los
   chats 5 y 6a, y sustituir la atomicidad del `INSERT ... ON CONFLICT` de
   `acquireInvoiceClaim`, que es el guardián contra el doble timbrado ante la DIAN.

4. **H-1 (ex N10) sube de categoría:** sigue en la sesión 5, pero deja de ser
   higiene de rate limit y pasa a ser además **prerrequisito de infraestructura**.

5. **`maxDuration` explícito en `vercel.json` deja de ser opcional.** Con Pro son
   300 s por defecto y 800 s de máximo; el peor caso medido de una emisión con
   reintento y reconciliación ronda los 250 s. Eso cierra N11 sin migrar nada,
   pero hay que **fijarlo, no asumirlo**, y confirmar antes Fluid compute.
   *Corrección 2026-10-02 (Tarea 1.9):* ese «peor caso ~250 s» no incluía la
   reconciliación sin tope; el cálculo verificado contra el código da ≈ 400 s teóricos
   (`docs/AUDIT_REPORT.md §3.1.1`).
   *Matiz medido:* Fluid compute viene **habilitado por defecto**; el modo heredado
   solo afecta a proyectos desplegados antes del 2025-04-23. Este es de 2026, así
   que la verificación es una confirmación, no un bloqueante.

6. **Edge congelado en la sesión 1.** `middleware.ts` se mantiene tal cual, con su
   deprecación aceptada. Verificado empíricamente contra Next 16.3.4: el build
   **pasa con exit 0** y emite solo un aviso —`The "middleware" file convention is
   deprecated. Please use "proxy" instead.`— con codemod disponible
   (`npx @next/codemod@canary middleware-to-proxy .`), **no ejecutado**. El paso a
   `proxy.ts` y la decisión de runtime van a la sesión 4 (A-4). Razón: un cambio
   por sesión. Si se rompe tras cambiar framework, nombre de archivo y runtime a la
   vez, no se sabe cuál lo causó, y el síntoma es un `employee` con acceso de admin.
   **Nota:** `proxy` NO soporta el runtime `edge` y su runtime `nodejs` no es
   configurable, así que el paso a `proxy.ts` mueve toda la frontera de
   autorización a Node. Es una decisión de arquitectura, no un `mv`.

### Resolved — sesión 8, N25 (2026-09-15)

Base: `369e2351f8d35a2750b40bdd0e34ca75d7ad527a` (HEAD real de `main` al
clonar, confirmado — merge de sesión 7, sin PR pendiente). Baseline
verificado antes de tocar nada: 49 files / 812 tests, `tsc` limpio, build
`(8/8)`, 20 rutas, 4 estáticas, `npm audit` 0/0 — coincidió al dígito con
`prompt_sesion_8.md`.

- **N25 — cerrado documentalmente, sin cambio de código.** El cap de 500
  caracteres en `creditNote.ts` (`siigoCreditNoteSchema.observations`) se
  confirmó correcto contra el portal de ayuda al cliente de Siigo (fuente
  distinta de la doc de API para desarrolladores citada en H-5) — ver
  `docs/apis/EVIDENCIA_APIS.md §1.12` para el detalle completo y la salvedad de que es
  más débil que OBSERVADO. TDD no aplica: es una tarea de investigación
  documental, no un fix de código.
- **Verification:** ningún cambio de código — no aplica correr los tres
  gates. Solo se editaron `docs/apis/EVIDENCIA_APIS.md` y este archivo
  (`docs/PROJECT_STATE.md`).

### Resolved — sesión 8, N24 (2026-09-15)

Base: la misma del baseline de esta sesión (`369e2351...`, 49 files / 812
tests, `tsc` limpio, build `(8/8)`, 20 rutas, 4 estáticas, `npm audit` 0/0).

- **Análisis de impacto antes de tocar código** (pedido explícito del
  prompt): releídos `toCents`/`formatColombiaDate` (`schemas/provet.ts`),
  `round2` (`provetToSiigo.ts`), y los 4 call sites de `toCents`
  (`schemas/provet.ts:129`, `invoices/route.ts:91`,
  `consultationQueue.ts:103/134`, `creditNote.ts:135`). El riesgo real se
  concentra en `consultationQueue.ts` (`detectFullReversal`/
  `detectTotalMismatch`, C-11/C-16): `lineTotal` es una cadena de
  multiplicación cruda (`unit_price * quantity * (1+tax_rate) - discount`)
  que nunca pasa por `round2` antes de llegar a `toCents`. Los otros tres
  sitios operan sobre valores ya limpiados a 2 decimales (por `round2` o por
  `hasMaxDecimals` de Zod), riesgo mucho menor pero no cero.
  - **Impacto verificado empíricamente, no solo en teoría:** se parcheó
    `toCents` al truco de `round2` de forma temporal y se corrió la suite
    completa antes de escribir nada — **49 files / 812 tests, cero roto** —
    y se revirtió. Confirma que unificar la aritmética no cambia ningún
    total ya probado en la suite existente, tal como pedía el prompt.
  - **Caso negativo revisado aparte** (relevante por las filas de descuento
    negativas de C-16): el drift de `n * 100` en un borde `x.xx5` negativo
    (ej. `-1.005 → -100.49999999999999`) coincide con el resultado del truco
    corregido (`-100.5` exacto) porque la regla de empate de `Math.round` en
    JS siempre redondea hacia `+Infinity` — no hay caso negativo donde el fix
    cambie algo.
- **Fix — `src/schemas/provet.ts`:** nueva primitiva compartida
  `shiftRound(n, decimals)` (usa `Number(`${n}e${decimals}`)`, el mismo
  truco de notación exponencial que ya tenía `round2`, en vez de
  `n * 10**decimals`) y `roundTo(n, decimals)` sobre ella. `toCents` pasa a
  ser `shiftRound(n, 2)` — antes `Math.round(n * 100)`.
- **Consolidación — `src/mappers/provetToSiigo.ts`:** `round2` deja de tener
  su propia implementación local y pasa a ser un wrapper de una línea sobre
  `roundTo(n, 2)` importado de `schemas/provet.ts` — mismo patrón de
  primitiva-compartida-con-wrappers ya establecido en H-9 para
  `formatColombiaDate`. Bit-a-bit idéntico al `round2` viejo (verificado con
  los mismos valores del código real: `7763.980000000001`, `33.335`,
  `-50.005`, etc. — todos coinciden).
- **TDD:** red confirmado antes del fix (`toCents(1.005)` esperaba `101` y
  el código viejo devolvía `100`; ídem `1.015`/`1.025`/`1.035`). 3 tests
  nuevos en `provet.test.ts` cubren el borde `x.xx5` de `toCents`, más 2
  tests nuevos de `roundTo` (incluido el caso negativo). Mutación manual: se
  revirtió `shiftRound` a `Math.round(n * Math.pow(10, decimals))` (el bug
  original) — 2 tests mueren, confirmando que no son decorativos — y se
  restauró el archivo idéntico al fix (`diff` limpio).
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **49
  files / 815 tests** (812 → 815, +3) | `env -u NODE_ENV npx next build` ✅
  exit 0, **20 rutas, 4 estáticas, `(8/8)`, sin cambio de forma** | `npm
  audit` **0/0, sin cambio**.
- **Archivos tocados (3):** `src/schemas/provet.ts`,
  `src/schemas/provet.test.ts`, `src/mappers/provetToSiigo.ts`. Contenido
  completo de cada uno dado en el chat, ruta exacta confirmada.

### Resolved — sesión 8, A-4 (2026-09-15)

`src/middleware.ts` → `src/proxy.ts`. Se trató como decisión de arquitectura,
no como `mv`, según la decisión de plataforma nº 6.

- **Verificación de la premisa contra 16.3.4, antes de tocar nada.** La
  afirmación "`proxy` no soporta `edge` y su runtime `nodejs` no es
  configurable" sigue siendo cierta, y ahora está verificada en tres fuentes
  independientes en vez de asumida: (1) el propio paquete instalado —
  `next/dist/build/analysis/get-page-static-info.js` lanza `E1031` con el
  mensaje *"Route segment config is not allowed in Proxy file… Proxy always
  runs on Node.js runtime"* si un archivo proxy declara `runtime`; (2)
  `next/dist/build/templates/middleware.js` resuelve la frontera como
  `(isProxy ? mod.proxy : mod.middleware) || mod.default`, con
  `isProxy = page === '/proxy' || page === '/src/proxy'`; (3) la doc oficial
  de Next y la de Vercel, que además confirman que `middleware.ts` sigue
  disponible solo para casos de Edge y será eliminado en una versión futura.
  **Nada cambió desde la sesión 1.**
- **El cambio de runtime es real y está medido, no inferido.** Diff de los
  artefactos de build entre las dos versiones, con el resto del repo idéntico:

  | Artefacto | Con `middleware.ts` | Con `proxy.ts` |
  |---|---|---|
  | `middleware-manifest.json` | `middleware: { "/": … }`, entrypoint `server/edge/chunks/…edge-wrapper…`, `sortedMiddleware: ["/"]` | `middleware: {}`, `sortedMiddleware: []` — **vacío** |
  | `functions-config-manifest.json` | `functions: {}` | `"/_middleware": { "runtime": "nodejs", matchers: […] }` |
  | Aviso de build | `⚠ The "middleware" file convention is deprecated` | **sin aviso** |

  El `regexp` y el `originalSource` del matcher son **byte-idénticos** entre
  ambos builds. La frontera pasó de Edge a una función Node; no se ensanchó ni
  se angostó su alcance.
- **Por qué el port no requirió tocar la criptografía:** `jwt.ts` ya era Web
  Crypto puro (`crypto.subtle`, `TextEncoder`, `btoa`/`atob`), todos globales
  en Node 18+ — verificado ejecutándolo en Node pelado. Además Vitest corre
  con `environment: "node"`, así que los 13 tests del guard llevaban desde
  siempre ejercitando esta ruta **en Node**, que es exactamente el runtime al
  que se mudó. Ese es el mayor factor de desriesgo de esta sesión y es
  preexistente, no mérito del cambio.
- **2 tests nuevos de contrato (`src/proxy.test.ts`, 13 → 15).** Los tres
  gates no ven ninguna de las dos cosas: un matcher distinto pero válido
  compila y pasa, y un `export default` reintroducido ganaría precedencia en
  silencio. Mismo razonamiento que `vercelSecurityHeaders.test.ts`. Mutación
  manual, 2 mutantes, los 2 muertos: alterar el matcher (1 test muere) y
  reintroducir `export const middleware = proxy` (1 test muere); archivo
  restaurado idéntico (`diff` limpio) tras cada uno.
- **Comentarios obsoletos corregidos en 12 archivos.** El repo ya se quemó una
  vez con un comentario que afirmaba algo falso (el "hash irreversible" de
  A-2, usado como argumento para no priorizar D1), así que las referencias a
  "Edge runtime" y a `middleware.ts` se actualizaron en vez de dejarse
  pudrir: `proxy.ts`, `jwt.ts`, `routeAuthz.ts`, `routeGuard.ts`,
  `routeGuard.test.ts`, `auth.ts`, `sessionCookies.ts`, `settings/page.tsx`,
  `NavBar.tsx`, `InvoiceClaimsPanel.tsx`, `invoice-claims/route.ts`,
  `credentials/health/route.ts`, `catalog-mapping/route.ts`, y las 11
  referencias a `middleware.test.ts` en tests de rutas.
- **A-4 cambia la mitad de una pregunta abierta de A-3, y conviene no
  malinterpretarlo.** La nota de `sessionCookies.ts` decía que el epoch de
  sesión dependía de "si el middleware de Edge puede pagar una lectura a
  Postgres por request". Con la frontera en Node, `pg` es ahora **alcanzable**
  desde ahí — no lo era desde Edge. Eso elimina un bloqueante duro, **no** la
  pregunta de costo: un round trip a Postgres en cada request que matchee
  sigue siendo una decisión de diseño abierta para la sesión de A-3, y esta
  sesión **no la midió**. Comentario actualizado en ese sentido.
- **Consecuencia operativa que Jean debe decidir por separado (no es un
  bloqueante de este cambio, pero es real):** en Vercel, el middleware de Edge
  corría en el CDN con arranque en frío casi nulo; una función Node arranca en
  la región de `vercel.json` (`cle1` desde 2026-10-02; era `iad1`) y tiene arranque en frío
  sustancialmente peor. Como el matcher cubre todo salvo `login` y estáticos,
  **cada request de la clínica paga ahora una invocación de función Node**.
  Esto mueve consumo de la cuota de Edge Middleware a la de Functions, lo cual
  interactúa con el pendiente de Hobby → Pro. **Medirlo requiere un deploy
  real: los tres gates no pueden verlo, y esta sesión no lo midió.**
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **49
  files / 817 tests** (815 → 817, +2) | `env -u NODE_ENV npx next build` ✅
  exit 0, **20 rutas, 4 estáticas, `(8/8)`, sin cambio de forma, y ya sin el
  aviso de deprecación** | `npm audit` **0/0, sin cambio**.

---

### Resolved — sesión 9, C-17/H-18 (2026-09-15)

Base: `454dc8bc25c6fa710c906eac3b9739da929e0ded` (HEAD real de `main` al
clonar — merge de la sesión 8 más el commit solo-doc que agregó
`prompt_sesion_9.md`, sin tocar código). Baseline verificado antes de tocar
nada: 49 files / 817 tests, `tsc` limpio, build `(8/8)`, 20 rutas, 4
estáticas, `npm audit` 0/0 — coincidió al dígito con `prompt_sesion_9.md`.

**C-17 — quitado `.default(0)` de `sum_total`.**

- Medido en vivo contra el sandbox real de Provet (mismo tenant citado en
  `provetApi.ts`, 223 invoicerows): **0 de 223 filas vienen sin la clave
  `sum_total`.** El desbloqueante del hallazgo se resolvió con evidencia real,
  no supuesta — quitar el `.default(0)` no cambia ningún dato existente.
- `src/schemas/provetApi.ts`: `sum_total: z.coerce.number()` (sin default).
  Una fila que llegara sin la clave ahora falla la validación de esa página
  completa en vez de fabricar `0` — mismo contrato de tolerancia que el resto
  del schema (extra sí, ausente no).
- 3 tests nuevos en `provetApi.test.ts`. TDD: rojo con el código viejo, fix,
  verde. Mutación manual (reinsertar `.default(0)`), 1 mutante, muerto.

**H-18 — líneas de obsequio (`sum_total: 0`) ahora representables en Siigo.**

- Medido en vivo: las 10 filas reales en `sum_total: 0` (mismo ítem —
  "PureVax DH2PP Vaccine") traen **también** `price: 0` y `price_with_vat: 0`
  — Provet no da ningún valor de referencia para lo que se regaló. La única
  fuente disponible es el **precio de lista del producto Siigo mapeado**.
  Verificado contra `GET /v1/products` real (130 productos, sandbox Siigo,
  2026-09-15): `prices[].price_list[]` existe en ~84% de los productos,
  **siempre con exactamente una entrada** (`position: 1`); el 16% restante no
  trae `prices` en absoluto — caso real, no hipotético. Ninguna entrada
  múltiple fue observada.
- **Diseño confirmado por Jean** (no inferido): `tax_base` = precio de lista
  del producto Siigo mapeado; `taxpayer` fijo en `"Company"` (la clínica
  asume el IVA del regalo — no hay indicio de que deba trasladarse al
  cliente); si el producto no tiene un único precio configurado, **falla
  loud** en vez de adivinar.
- `src/schemas/siigo.ts`:
  - `siigoProductSchema.prices` tipado (antes solo pasaba por `.passthrough()`
    sin validar forma).
  - `siigoInvoiceItemSchema`: `price` pasa de `.positive()` a `.nonnegative()`
    (permite `0`); nuevos campos `tax_base` (positivo, máx 2 decimales) y
    `taxpayer` (`"Customer"` | `"Company"`); dos refines nuevos: una línea con
    `price: 0` exige ambos, una línea normal no puede llevarlos.
- `src/mappers/provetToQueue.ts`: ya no descarta `sum_total === 0` — se
  mantiene como cualquier otra fila (igual que los negativos desde C-2). Esta
  capa nunca lanza (C-11, capa 1); la validación de si la línea es
  representable vive en la frontera del payload.
- `src/mappers/provetToSiigo.ts`: `MissingGiftTaxBaseError` (nueva) +
  `resolveGiftTaxBase()`. Cuando `lineUnitPrice(item) === 0`, resuelve
  `tax_base` desde el producto mapeado; si no hay producto, no hay precio, o
  hay más de un precio configurado, lanza por nombre en vez de fabricar un
  número en un documento con validez legal ante la DIAN.
- 19 tests nuevos en total (5 `prices[]` + 6 ítem-obsequio en
  `siigo.test.ts`, 2 actualizados en `provetToQueue.test.ts`, 6 en
  `provetToSiigo.test.ts`). TDD en cada capa. Mutación manual: quitar el
  chequeo de "más de un precio" (muerto) y romper la condición de detección
  de línea gratis (muerto, 6 tests lo cazan); archivo restaurado idéntico
  tras cada uno.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **49
  files / 836 tests** (817 → 836: +3 C-17, +16 H-18) | `env -u NODE_ENV npx
  next build` ✅ exit 0, **20 rutas, 4 estáticas, `(8/8)`, sin cambio de
  forma** | `npm audit` **0/0, sin cambio**.

---

### Resolved — sesión 10, C-3/C-15 (2026-09-15)

Base: `684cffd53887826dd7c414d7e09278002222b8e3` (HEAD real de `main` al
clonar — un commit por encima del `3d3d320` que `prompt_sesion_10.md`
esperaba, pero ese commit es solo-doc: actualiza el propio
`prompt_sesion_10.md` con las confirmaciones de cierre de sesión 9, no toca
código). Baseline verificado antes de tocar nada: 49 files / 836 tests,
`tsc` limpio, build `(8/8)`, 20 rutas, 4 estáticas, `npm audit` 0/0 —
coincidió al dígito con lo que el prompt anotaba.

**C-3(a) — `balanced` comparaba contra el campo equivocado.**

- Nueva función pura `sumQuickEditItems` en `consultationQueue.ts`: replica
  exactamente el redondeo por línea de `sumLineTotals` (`provetToSiigo.ts`)
  a partir de `lineTotal`/`quantity` — algebraicamente idéntico a
  `lineUnitPrice` sin necesitar `unit_price`/`tax_rate`/`discount` por
  separado, que `QuickEditItem` no carga.
- `QuickEditDrawer.tsx:balanced` ahora compara contra
  `sumQuickEditItems(detail.items)`, nunca contra `detail.total` crudo.
- 5 tests nuevos, TDD. Mutación manual: 3 mutantes (quitar el redondeo por
  línea, quitar el `round` final, invertir división↔multiplicación), los 3
  muertos — el segundo requirió un caso adicional (0.1+0.2, ruido de punto
  flotante) para dejar de sobrevivir.

**C-3(b) — `paidAmount` no llega al payload.**

**Cerrado documental, sin cambio de código.** Medido: `handleSubmit` en
`page.tsx` pasa `values` completo (con `paidAmount`) a
`toInvoiceHistoryEntry`, que lo persiste tal cual en `formSnapshot` →
`PUT /api/invoice-history` → columna `form_snapshot` jsonb. Ya se lee de
vuelta: `invoiceHistory.ts:141` usa `formSnapshot?.paidAmount` para el Total
del histórico. El dato nunca se perdió — correctamente no llega al
`payments[]` de Siigo, que por diseño se recalcula siempre de
`sumLineTotals(items)` porque Siigo exige que cuadre centavo a centavo con
`items`. Mismo tratamiento que N25 (sesión 8).

**C-3(c) — `formatCOP` inconsistente entre pantallas.**

- `ConsultationQueue.tsx`: la columna Total ahora pasa por `formatCOP(row.total)`
  en vez de imprimir el número crudo — mismo tratamiento que el badge de
  mismatch justo al lado, que ya usaba `formatCOP`.
- Cambio de render puro, sin test automatizado posible (`vitest.config.ts`
  en `environment: "node"`, sin jsdom/testing-library — misma limitación
  documentada para C-16). Va al guion de verificación manual existente.

**C-15 — confirmación humana del neto, dos capas independientes.**

El diseño inicial (checkbox + `enforceTotalMatch: false` en el cliente) no
alcanza: el guard de C-11 tiene una segunda capa, **D**, server-side
(`assertPayloadMatchesProvetTotal` en `/api/invoices/route.ts`, añadida en
C-12), que recalcula el total de Provet de forma independiente y **no tenía
ningún mecanismo de bypass**. Sin tocarla, la capa D rechaza cualquier
emisión con nota de crédito aunque la capa A la deje pasar.

Un primer diseño de la capa D (`netConfirmed: true` salta el chequeo sin
más) fue rechazado por Jean en revisión: reabría exactamente lo que C-12
cerró — cualquier cliente podría mandar `netConfirmed: true` en cualquier
factura. Diseño ajustado y confirmado: el servidor **verifica
independientemente** que existe una nota de crédito real antes de honrar la
confirmación humana — nunca infiere el neto (eso sigue sin ser derivable,
medido en `### Por qué C-15 NO netea la cabecera`), solo confirma que la
decisión humana tenía algo real detrás.

- **Capa D** (`consultationInvoiceTotal.ts`): nueva función pura
  `hasRealCreditNote(consultationId, invoices)` — mismo join que C-1 ya
  estableció (`credit_note === true && original_consultation ===
  consultationId`). Deliberadamente reusa `fetchInvoices` (el fetch
  completo, sin filtro, que `provetToQueue.ts` ya usa para la cola) en vez
  de un filtro Provet nuevo (`original_consultation__is=`) que nunca se usó
  ni se verificó en este repo — evita asumir un contrato de API no medido.
  7 tests nuevos, TDD. Mutación manual: 4 mutantes (quitar el filtro
  `credit_note === true` — pedido explícito de Jean para probar que el
  bypass no se activa con cualquier invoice viejo —, invertir `&&`→`||`,
  invertir `credit_note === true`→`!== true`), los 4 muertos.
- `src/app/api/invoices/route.ts`: `invoiceRequestSchema` gana
  `netConfirmed: z.boolean().default(false)`. `skipTotalMatch = netConfirmed
  && hasRealCreditNote(...)` — `fetchInvoices` solo se llama cuando
  `netConfirmed` es `true` (cortocircuito de `&&`, sin costo extra en el
  camino normal). Sin nota de crédito real detrás, `netConfirmed: true`
  sigue produciendo `EmissionTotalMismatchError`, sin excepción. 6 tests
  nuevos, TDD. Mutación manual: 4 mutantes (quitar el guard, invertir
  `&&`→`||`, default `true` en el schema, `hasRealCreditNote` fijo en
  `true`), los 4 muertos.
- **Capa A** (cliente): `quickEditFormSchema` gana `netConfirmed:
  z.boolean().default(false)` — viaja dentro de `QuickEditFormValues`, así
  que queda en `formSnapshot` para auditoría sin plumbing nuevo, igual que
  `paidAmount`. `QuickEditDrawer.tsx`: checkbox "Confirmo que el neto
  mostrado es correcto", visible para **cualquier** `totalMismatch` (nunca
  restringido a "cuando parece nota de crédito" — restringirlo reintroduce
  la inferencia de convención de signo que el propio hallazgo prohíbe).
  `canSubmit`: `(!totalMismatch || values.netConfirmed)`. `page.tsx`:
  `buildInvoicePayloadFromQuickEdit(..., { enforceTotalMatch:
  !values.netConfirmed })` + `netConfirmed` viaja explícito en el body de
  `POST /api/invoices`.
- Añadir `netConfirmed` a `QuickEditFormValues` (requerido, con default en
  el schema) rompió la compilación de varios literales construidos a mano
  en tests y en la ruta de anulación de `page.tsx` — se les agregó
  `netConfirmed: false` explícito en cada uno; en la ruta de anulación es
  irrelevante porque ese camino siempre pasa `enforceTotalMatch: false` por
  la exención propia de anulación, nunca vía `netConfirmed`.
- Combinación `canSubmit`/checkbox en el `.tsx`: sin test automatizado
  posible (mismo motivo que C-3(c)). Va al guion de verificación manual.

**19 tests nuevos en total** (5 `sumQuickEditItems` + 7 `hasRealCreditNote` +
6 `netConfirmed` en `route.test.ts` + 1 en `formatCOP`'s vecindad — el resto
son ajustes de tipo, no tests nuevos).

- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **49
  files / 854 tests** (836 → 854, +18: +5 sumQuickEditItems, +7
  hasRealCreditNote, +6 route.ts) | `env -u NODE_ENV npx next build` ✅ exit
  0, **20 rutas, 4 estáticas, `(8/8)`, sin cambio de forma** | `npm audit`
  **0/0, sin cambio**. `package-lock.json` se descartó del entregable: el
  contenedor de esta sesión trae npm 11.x y regeneró metadata irrelevante
  (`engines`, campos `libc` por plataforma) que no refleja ningún cambio de
  dependencias real — Jean no debería verlo en su `git diff` al aplicar.

### Addendum — sesión 10, verificación manual (2026-09-15, mismo día)

El entregable de arriba pasó los tres gates automatizados, pero la
verificación manual contra el preview (`fact-elect-4fbirzizm-dev-12b1.vercel.app`,
consulta real #20) encontró **dos bugs que ningún gate podía atrapar**, más un
hallazgo nuevo del backlog (`C-18`, ver tabla arriba) que ninguno de los dos
hotfixes intenta resolver.

**Hotfix 1 — el botón "Facturar" de la fila dejaba el checkbox de C-15
inalcanzable.** `ConsultationQueue.tsx` tenía su propio gate independiente
(`disabled={... || row.totalMismatch !== null || ...}`), el único punto de
entrada al drawer. Bloqueaba abrir el drawer exactamente en el caso que C-15
existe para atender — el checkbox nuevo nunca se llegaba a ver. Fix: ese
`disabled` ya no incluye `totalMismatch` (sigue incluyendo `fullyReversed`,
que no tiene nada que confirmar). Commit `121a857`.

**Hotfix 2 — "Monto pagado" no se autocompletaba al confirmar el neto.**
Con el checkbox marcado, `balanced` (C-3(a)) seguía comparando "Monto
pagado" —precargado con `detail.total`, la cabecera cruda— contra
`sumQuickEditItems(items)`, así que el botón "Emitir Factura" seguía
deshabilitado sin ningún mensaje que lo explicara. Fix: al marcar el
checkbox, `QuickEditDrawer.tsx` autocompleta "Monto pagado" con
`sumQuickEditItems(detail.items)` — solo al marcar, nunca al desmarcar (no
pisa un valor que el staff haya retipeado a mano).

Ninguno de los dos hotfixes tiene test automatizado posible (mismo motivo
que C-3(c): sin jsdom/testing-library). Verificados en el preview real tras
cada uno — el segundo dejó ver el hallazgo `C-18` (línea negativa
irrepresentable en el payload de Siigo), que **queda abierto, sin intentar
fix sin evidencia** — ver la fila C-18 en el backlog más arriba.

**Gates tras ambos hotfixes:** `tsc` exit 0 · 49 files / 854 tests (sin
cambio — ambos son render puro) · build exit 0 sin cambio de forma · `npm
audit` 0/0, en cada uno por separado.

**Estado real de C-15 al cerrar la sesión:** el mecanismo de confirmación
(checkbox + verificación server-side de NC real) está **correcto y
verificado de punta a punta** — incluida la verificación de que rechaza
consultas sin NC real. Pero el objetivo final (que una consulta con NC real
efectivamente logre emitirse) sigue bloqueado por `C-18`, que es un hallazgo
distinto y más profundo, preexistente desde C-2. C-15 se cierra como
"mecanismo construido y probado"; `C-18` queda como el bloqueante real para
el camino feliz completo.

---

### Resolved — sesión 12, C-18 (completo: a+b+c cerrado en el mismo chat, 2026-09-16)

Detalle completo en `## Previous Update` inmediatamente abajo. Resumen para
referencia rápida desde el backlog: `provetToQueue.ts` separa `items` por
factura padre (solo la ordinaria entra al payload); `hasCreditNote` +
`ConsultationHasCreditNoteError` (cliente) reemplazan el `TotalMismatchError`
falso. La brecha server-side que (a) abrió en `invoices/route.ts` se cerró en
el mismo chat, con confirmación explícita de Jean ("arregla eso"): la
verificación de NC real (`hasRealCreditNote`) ahora corre en **toda**
petición, no solo cuando `netConfirmed=true`, con nueva respuesta
`409 credit_note_confirmation_required`. El bypass del checkbox
(`netConfirmed`) **no se desactivó** — sigue siendo el mecanismo de
confirmación humana, ahora sin el hueco.

### Resolved — sesión 13, H-14 (detector de anulaciones, 2026-09-16)

Detalle completo en `

#### CP6 ✅ (2026-11-22)
- **Qué:** nuevo ancho `xl` = 640 px en `ui/Drawer.tsx` (`md` 480 y `wide` 560 no cambian, los demás drawers siguen igual); `QuickEditDrawer.tsx` lo usa (`width="xl"`, misma línea, Δ 0).
- **Medición (Playwright, Chromium, CSS real del build; el cajón renderizado con `renderToStaticMarkup`, sin Provet/Siigo):** 6 casos (nuevo, existente con correo distinto, correo de 76 caracteres, sin correo en Siigo, 20 ítems, 177 ítems) × 480/560/640: **0 px de scroll horizontal y 0 de desborde en los tres anchos** (CP2 resolvió el correo largo). Lista de 177 ítems con nombres de 44 caracteres: **83 truncados a 480, 13 a 560, 0 a 640**. Select «Responsabilidad fiscal» (texto 224 px): **175 px disponibles a 480 (cortado), 215 a 560 (cortado), 255 a 640 (entra)**. Cliente nuevo abierto: a 640 el formulario es 27 px más bajo que a 480 (menos líneas partidas).
- **Decisión:** 640 px (P-CP3 por defecto: medir y elegir). Por debajo de 640 px de pantalla el panel sigue siendo de pantalla completa (`max-w-full`).
- **Límite de la medición:** el detalle de ítems y el cliente plegado se midieron con el markup estático (la lista abierta se renderizó aparte con `DrawerItemsFold open`); no se probó con datos reales de la clínica ni con la app arrancada (sin credenciales en la sesión): eso es CP7.
- **Tests:** `ui.test.ts` +1 (RED confirmado: `drawerClasses("xl")` con `sm:w-[640px]` y `max-w-full`).
- **Gates:** `tsc` ✔, `vitest` 339 archivos / 7356 tests ✔ (16 skipped), `next build` ✔. Emisión, snap y golden intactos.
- **`wc -l` antes → después:** `QuickEditDrawer.tsx` 143 → 143; `ui/Drawer.tsx` 64 → 64.
- **Playwright de la app real: sin correr** (la app no arranca sin `.env.local`); la medición de arriba es sobre el cajón aislado. CP7 la cubre.
- **Siguiente:** `/subtarea CP7` (Sonnet).

## Last Update` inmediatamente abajo. Resumen para
referencia rápida desde el backlog: nuevo `GET /api/annulment-detector`
(admin-only, `ADMIN_ONLY_RULES` + `requireAdmin`) que cruza los créditos
recientes de Provet (`fetchCreditNotesInProvet`, filtro nativo
`credit_note__is=true`, ventana `PROVET_SYNC_WINDOW_DAYS`) contra la tabla
local `invoices`, vía el join de un salto ya establecido
(`original_consultation`, el mismo que usan `hasRealCreditNote` y
`provetToQueue.ts`). **Solo detector — sin acción de emitir, anular ni
escribir nada.** Ajuste explícito de Jean sobre la primera propuesta: una
fila NO se muestra si la factura local de esa consulta ya está en estado
`Annulled` — evita ruido cuando la NC ya se reconcilió a mano o vía
`POST /api/credit-notes`. Panel `AnnulmentDetectorPanel.tsx` (mismo patrón
que `InvoiceClaimsPanel.tsx`, sin test — render puro, sin jsdom) montado en
`/settings`, admin-only.

### Resolved — sesión 15, H-1/H-11 (2026-09-16)

Detalle completo en `## Last Update` inmediatamente abajo. Resumen para
referencia rápida desde el backlog: **H-1** — `fetchInvoiceRowsForInvoices`
(`provetApi.ts`), un solo `invoice__in` sin loteo múltiple, techo de
seguridad de 800 ids fail-loud; `consultations/route.ts` lo llama
secuencialmente después de resolver `invoices` (dependencia real, ya no
paralelo). **H-11** — `scripts/smoke-h11.ts`, smoke test de escritura real
contra el sandbox de Siigo (no un test de Vitest: hace un POST real con
`stamp.send: true` y escribe/borra en `invoice_claims` real, así que corre
en la máquina de Jean) que prueba el manejo de un rechazo real, replicando
`provablyCreatedNothing`/`releaseInvoiceClaim`/`markClaimUnknown` de
`route.ts`. **Hallazgo de proceso, no de código:** el diff de H-1 apareció
ya escrito en el working tree al leer `provetApi.ts`, sin que el agente lo
hubiera escrito en esta sesión ni hubiera hook/script/mount que lo
explicara — verificado con ciclo rojo→verde retroactivo (11 tests fallan
contra la implementación vieja, pasan con el diff) más 2 mutaciones
manuales (techo off-by-one, dedupe removido) antes de aceptarlo, en vez de
confiar en la procedencia. Ver `## Last Update` para el detalle completo.

**`scripts/smoke-h11.ts` corrido por Jean contra el sandbox real (2026-09-16, después del cierre inicial de esta sesión):** `PASA`. Siigo rechazó con `HTTP 400 parameter_required` (`due_date` faltante en la forma de pago elegida por el script — dato de catálogo de esa forma de pago puntual, no un bug de la app; el catálogo real que usa `provetToSiigo.ts` vía `resolvePaymentTypeId`/`CatalogMapping` ya modela `due_date` desde H-6). Clasificado correctamente como 4xx probatorio (no `duplicated_document`/`already_exists`) → `releaseInvoiceClaim` → confirmado `invoice_claims` sin fila para la consulta sintética → confirmado reclamable de inmediato (cola no bloqueada). Primer corrida chocó con un `.env.local` mal formado del lado de Jean (comillas de `SUPABASE_DB_CA_CERT` cerradas antes de `-----END CERTIFICATE-----`, y basura de un comando de `psql` pegada al final de `DATABASE_URL`) — corregido, segunda corrida limpia.

### Resolved — sesión 17, A-3/D1 (2026-09-17)

Detalle completo en `## Last Update` inmediatamente abajo. Resumen para
referencia rápida desde el backlog: **A-3 CERRADO** con un claim `cv` en el JWT
—huella `HMAC-SHA256(JWT_SECRET, "<rol>:" + <PASSWORD_HASH>)` recomputada al
verificar— y **no** con el epoch en `credentials_config` que el backlog venía
anticipando desde la sesión 4. Ese framing partía de una premisa falsa:
`credentials_config` es la config de Siigo/Provet (`mode`, `configured`,
`updated_at`), no tiene nada del personal, y las credenciales del personal son
env vars de Vercel que `verifySessionToken` ya ve gratis desde que A-4 puso la
frontera en Node. **Cero round-trips a Postgres, cero `ALTER TABLE`, cero SQL a
mano, y granularidad por rol** (rotar recepción no desloguea a la dueña).
**D1 CERRADO** en la misma entrega: `scrypt` con sal por credencial, formato
autodescriptivo `scrypt.N.r.p.sal.derivada` (separador PUNTO, ver abajo).
Las dos van juntas a propósito —
ambas obligan a regenerar los hashes en Vercel, y separadas habrían hecho pasar
a la dueña por ese trámite dos veces. **Decidido NO construir** el botón de
"cerrar todas las sesiones" (§6 del diseño): no resuelve el incidente que dice
resolver y costaría una lectura a Postgres en la frontera en cada request.

### Resolved — sesión 19, C-19 (notas crédito parciales, 2026-09-22)

**Baseline medido al empezar** (clon fresco, HEAD `c08ef69`): `tsc` 0 · 59 archivos /
984 tests · `next build` 0 — coincidía con el prompt. **Al cerrar:** `tsc` 0 · 66 archivos /
1139 tests · `next build` 0.

**Decisiones de §8 aplicadas tal como se cerraron** (§8.2 decidido por Jean, **pendiente de
confirmar con la dueña**; §8.3 aceptado con la alerta dentro del alcance; tabla nueva,
`invoice_claims` sin tocar). Dos decisiones nuevas de Jean en la sesión, abajo.

**Qué se construyó**
- `credited_invoicerow` leído en `provetInvoiceRowRawSchema` (clave ausente → `null`).
- `src/mappers/partialCreditNote.ts`: `analyzeProvetCreditNote` (parcial / total / inválida,
  con los guards de diseño §6) y `toPartialCreditNotePayload` (signo cambiado solo en la
  frontera: `|sum_total / quantity|`, nunca recalculado). `toCreditNotePayload` (C-10) no
  se tocó.
- `credit_note_claims` (tabla nueva; SQL en `docs/sql/SQL_C19_credit_note_claims.sql`, **añade
  `amount_cents`** respecto del diseño) y `src/services/creditNoteClaims.ts`.
- Cola de NC como ítem propio: `GET /api/credit-note-queue` + `buildCreditNoteQueue`
  (precondición "emita primero la factura", fail-loud), panel "Notas crédito pendientes"
  y drawer con los seis motivos DIAN (2 deshabilitado en parcial). Emisión:
  `POST /api/partial-credit-notes`, que **re-deriva la NC desde Provet** y exige que el
  payload coincida al centavo (mismo criterio que C-12).
- **Alerta de vencimiento:** visible desde el día 0; `VENCIDA` a los **3 días hábiles**
  (lun–vie, calendario de Bogotá, festivos contados como hábiles → solo puede adelantarse),
  configurable con `CREDIT_NOTE_ALERT_BUSINESS_DAYS`. Fecha desconocida → vencida.
  La cola se lee **sin ventana**: una NC cuya factura emitió la app no desaparece nunca por
  antigüedad.
- Panel admin: `/api/credit-note-claims` (admin-only en `proxy.ts`), `resolved` no liberable.

**Decisión nueva 1 (Jean, 2026-09-22) — guards cruzados con C-10.** La reversión total
posterior a la factura **ya tenía camino**: detector H-14 + botón Anular (C-10) vía
`invoice_claims`. Con dos rutas y dos tablas sin verse, una NC parcial más un Anular
acreditaban más de lo facturado. Resolución: la total posterior va **solo** por C-10 (la cola
la muestra como "Reversión total → Anular"); la cola nueva emite **solo parciales**. Ambas
adquisiciones toman `SELECT … FROM invoice_claims … FOR UPDATE` como mutex compartido
(lectura con lock, **la tabla y su `ON CONFLICT` no cambian**); `acquireAnnulmentClaim` pasa a
transacción y rechaza (`AnnulmentBlockedByCreditNoteError`, 409
`annulment_blocked_by_credit_note`) si hay una NC parcial `pending/resolved/unknown` sobre la
factura. Tope acumulado por factura en `credit_note_claims`. H-14 deja de listar NC que ya
tienen claim.

**Medido contra Postgres 16 real** (`scripts/verificar-lock-nc.ts`, código de producción,
latencia aleatoria inyectada, 60 y 100 iteraciones): con el lock, 0 carreras perdidas en
(A) dos NC que exceden la factura, (B) NC parcial vs Anular, (C) misma NC dos veces. **Sin el
`FOR UPDATE`: A 51/60 y B 60/60 dejan pasar a los dos.** Un fake no podía probar esto.

**Decisión nueva 2 (Jean, 2026-09-22) — §8.2 no estaba cubierto.** Tras C-18(a) las filas de
una NC nativa no entran en `items`, así que C-16 (`Σ items == 0`) ya no veía la reversión
total. Medido: consulta #10 (24.11 + NC −24.11) daba `fullyReversed: false,
hasCreditNote: true`, y con el checkbox se emitía la bruta de 24.11 — justo lo que §8.2
decidió no hacer. Cerrado con `findFullReversal` (una NC total, o parciales que suman la
factura) en la cola (`fullyReversed`) y server-side en `POST /api/invoices` (409
`consultation_fully_reversed`, también con `netConfirmed`). Cuesta una llamada filtrada a
`/invoicerow/` por emisión **solo** cuando hay NC.

**Compuerta de evidencia (PROTOCOLO_HALLAZGOS §1)**
1. Documentado: sí — `partial_refund/` y `credited_invoicerow` (`docs/apis/API_PROVET_CLOUD_GUIAS.md §1.4`),
   signo negativo (§1.5).
2. Nativo: se usa `credited_invoicerow`; nada se infiere del signo.
3. ¿Forma de la clínica?: NC parcial nativa, sí. Signos mezclados, NC positiva y abono que
   excede su línea son artefactos del §3 → **se bloquean, no se modelan**.
4. Radio: los guards nuevos bloquean **solo la NC** (visible en la cola), nunca la factura. El
   único guard nuevo en la ruta de la factura es el de §8.2, y bloquea exactamente lo decidido.

**TDD y mutación.** Fase roja confirmada antes de cada implementación, salvo
`creditNoteClaims.ts` (código antes que test — declarado y compensado con mutación). **70
mutantes manuales** en total; 6 sobrevivieron la primera pasada (uno era una sustitución mal
aplicada al comentario) y forzaron tests más fuertes: carrera en el `ON CONFLICT`, filtro por
factura en el tope, día de Bogotá vs UTC, línea extra en el payload. Todos muertos al cierre. La fase roja del schema cazó un defecto real: `rel`
(`z.coerce.string()`) convierte una clave **ausente** en el string `"undefined"`.

**No verificado — no escribir "verificado" sobre esto (clase A′)**
- Timbrado DIAN real: el sandbox es `NoElectronic`. La forma del `stamp`/CUDE de una NC sigue
  sin verse.
- Forma real de `credited_invoicerow` en una NC creada con el botón nativo en la cuenta de la
  clínica: documentada y observada como URI, nunca medida en una NC nativa real.
- Si Siigo acepta motivo 1/3/4/5/6 con NC referenciada parcial sin reparos: no ejercido.
- `invoice_date`/`created` en `/invoice/`: no declarados en el schema; se leen defensivamente.
- Reconciliación automática de una NC parcial ambigua: **no se intenta** (Siigo lista NC por
  factura y una factura puede tener varias); queda `unknown`, visible en el panel admin.

**Hallazgos registrados, no resueltos**
- `rel` en `provetApi.ts`: toda relación ausente se lee como `"undefined"`. Solo se corrigió
  para `credited_invoicerow`.
- La ventana de aceptación del Decreto 1074 **no aplica a ventas de contado** (la aceptación
  tácita exige venta a crédito + eventos del comprador + registro del emisor; Siigo). La
  clínica cobra de contado (H-17), así que el umbral de la alerta es decisión de negocio, no
  plazo legal. Mismo motivo para no escribir un guard contra el rechazo por aceptación: no se
  conoce el código de error.

**Orden de despliegue — obligatorio:** correr `docs/sql/SQL_C19_credit_note_claims.sql` en
Supabase **antes** de desplegar. Desde este código, Anular (C-10) consulta la tabla nueva.

### Resolved — Tarea 1, P-3/N11 (presupuesto de ejecución serverless, 2026-10-02)

Plan y registro en `docs/AUDIT_REPORT.md` (§3, microtareas 1.1–1.9). **Cerrada con
excepción:** el criterio «ninguna ruta puede superar 300 s» **no se cumple** para
`POST /api/invoices` (ver abajo).

- **Hecho (verificado contra el código el 2026-10-02):**
  - `src/services/httpTimeout.ts`: `createDeadline`, `fetchWithTimeout`,
    `REQUEST_BUDGET_MS = 280_000` (300 s de `maxDuration` − 20 s de margen).
  - `export const maxDuration = 300` en `invoices`, `credit-notes` y
    `partial-credit-notes` (N11: **fijado, no asumido**).
  - Timeouts: Provet token 15 s, página 30 s (`Retry-After` > 10 s →
    `requests_limit` sin dormir); reconciliación y catálogos Siigo 30 s/GET;
    POST a Siigo 120 s por defecto, recortado al presupuesto restante.
  - Emisión de factura: POST #1 = min(120 s, restante − reserva de 62 s); si < 30 s →
    503 `emission_not_started_time_budget` **sin claim**; POST #2 solo si restante ≥
    182 s, si no `unknown` + 504 `emission_time_budget_exhausted`. Notas crédito:
    mismo patrón con deadline también en la reconciliación.
  - Pool de Postgres: `idleTimeoutMillis` 5 s, `connectionTimeoutMillis` 10 s,
    `attachDatabasePool` de `@vercel/functions`.
  - Región de funciones: `iad1` → `cle1` (Supabase en `us-east-2`, confirmado por Jean).
- **NO cumplido:** peor caso teórico de `POST /api/invoices` ≈ **400 s** (no ≤ 280 s).
  `reconcileInvoice` (hasta 5 páginas + detalle × 30 s = 182 s) no recibe el deadline, y
  las fases previas (Provet, auth de Siigo) tampoco. Si ocurre, la plataforma mata la
  función con el claim en `pending` (bloqueante, sin doble timbrado) y el usuario ve un
  504 no-JSON. Cálculo en `AUDIT_REPORT.md §3.1.1`; corrección en la microtarea **1.10**.
- **Pendiente de Jean / de preview (no medible fuera de Vercel):** confirmar Fluid
  compute en el dashboard (P-3); medir fugas de conexión del pool (1.7) y latencia
  antes/después de `cle1` (1.8). Los topes de 15/30/60/120 s son valores de diseño, no
  latencias medidas.
- Hallazgos abiertos tras T1: `AUDIT_REPORT.md §H` (tabla de estado).

### Resolved — Tarea 2, H-1 (techo sobre la ventana) y H-15 parcial (carga de Provet acotada, 2026-10-03)

Plan y registro en `docs/AUDIT_REPORT.md` (§4, microtareas 2.1–2.13). **Cerrada con
excepción:** el criterio de peso «≤ 25 % con 3 dispositivos» **no se cumple**.

- **Hecho (verificado contra el código el 2026-10-03):**
  - Cola: `/consultation/` con ventana es la única lista abierta; facturas
    (`consultation__in` + NC `credit_note__is` filtradas en cliente), filas
    (`invoice__in`), clientes y pacientes (`id__in`) y teléfonos (`client__in`) por ids
    de la ventana. `/consultationitem/` ya no se descarga (2.2). Nº de llamadas
    independiente del histórico (tests N = 50 frente a 5.000).
  - Emisión, NC parcial y cola de NC sin `/invoice/` entero (2.8/2.9).
  - Deadline en Provet, auth de Siigo y tramo previo de las rutas de emisión
    (2.3–2.5); single-flight de tokens y de la cola (2.6/2.7); peor caso global
    ≤ 300 s (`AUDIT_REPORT.md §3.1.1`).
  - `page_size` por endpoint = 50 (peso 1, antes 20), techo en 50.000 registros (2.12).
  - Borradas `fetchClients`, `fetchPatients`, `fetchInvoices`, `fetchPhoneNumbers`
    (sin llamadores de producción).
- **H-1 — cerrado también por el techo.** `MAX_INVOICE_BATCH_IDS = 800` ya no se
  compara con el total histórico (> 800 facturas en toda la historia dejaba la cola
  en 502 permanente) sino con las consultas de la **ventana**. Riesgo residual
  ABIERTO (`AUDIT_REPORT.md §H`, 2.10): ≈ 27 consultas/día con ventana de 30 d lo
  alcanzan → `consultation_batch_too_large`; y los lotes de la cola de NC crecen con
  todas las NC (2.9).
- **H-15 — NO se cierra.** Se pedía una medición de cabeceras/429 tras el cambio y no
  existe: Provet no expone cabeceras de rate limit y la medición de 2.1 (35 GET) dio
  0 × 429. Causa acotada: el `page_size=1000` (peso 20 × 7 endpoints) era el consumo
  dominante documentado; el default 50 está medido en `/invoice/`, `/invoicerow/` y
  `/consultationitem/`, **no** en `/consultation/`, `/client/`, `/patient/`,
  `/phonenumber/`. Falta capturar un 429 o la latencia real con la cola abierta.
- **NO cumplido:** peso con 3 dispositivos (sondeo 20 s): `/invoice/` **30 %** (mínimo
  2 llamadas por sondeo) con ≤ 50 consultas en ventana; con 300, **105 %** de
  `/invoice/` y 54 % de `/consultation/`/`/invoicerow/`. El nº de llamadas crece con
  `ceil(N_ventana / 50)`. Cálculo en `AUDIT_REPORT.md §4.3` (2.13). Decisión de Jean:
  single-flight con TTL entre dispositivos, espaciar el sondeo, o acotar dispositivos.
- Hallazgos abiertos tras T2: `AUDIT_REPORT.md §H`.
- **Extensión 2.14–2.18 y cierre definitivo (2026-10-03, `AUDIT_REPORT.md §4.4/§4.5`):**
  log de llamadas/429 por endpoint (2.14), caché de 30 s entre dispositivos de una
  instancia (2.15), ventana por defecto de 5 d (2.16), lotes de 200 ids con techo de
  4.000 (2.17) y vista admin bajo demanda de consultas fuera de la ventana sin
  documento DIAN (2.18). Peso recalculado por instancia caliente: `/invoice/` 20 % ✅;
  **`/invoicerow/` ≈ 44 % ❌** (no se había contado). **Sin medir:** depende de que Jean
  fije `PROVET_SYNC_WINDOW_DAYS` en Vercel y lea `provet_queue_poll` tras desplegar.
  Siguiente: **T12 adelantada** (`AUDIT_REPORT.md §5`).
- **T12 cerrada con excepción (2026-10-03, `AUDIT_REPORT.md §5.4`) — C-10 endurecido:**
  el claim de anulación se vincula a `invoice_id` (12.2); la NC total se arma en el
  servidor desde `GET /v1/invoices/{id}` con `stamp.send: true`, `reason: 2` y tipo de
  comprobante propios, fallando cerrado (12.4); el cliente solo manda
  `{ consultationId, invoiceId, reason }` y el historial refleja el estado real de
  Siigo (12.5). **Excepciones:** la forma de la factura de Siigo no está medida →
  correr `scripts/medir-t12.ts` antes de producción con DIAN real; la anulación sigue
  abierta a todo el personal (D4, decisión de Jean). 1.480 tests.
- **T4 cerrada con excepción (2026-10-04, `AUDIT_REPORT.md §6.3b`) — historial escrito en el servidor:**
  las 3 rutas que crean un documento DIAN (factura, NC total, NC parcial) escriben su fila de `invoices` en la
  misma transacción que cierra el claim; un fallo de BD tras Siigo OK responde 200 con `history.persisted: false`
  (nunca `unknown`); el navegador dejó de escribir y el `PUT /api/invoice-history` se borró (405); admin repara
  huérfanos desde Ajustes → «Reparar historial»; una NC no aceptada por la DIAN no cierra el claim. **Excepciones:**
  el `GET` del historial sigue siendo todo-o-nada ante una fila inválida ya guardada (D4); falta registrar la
  verificación SQL previa de Jean. **Pendiente de Jean tras desplegar:** re-correr 3a–3c de
  `docs/sql/SQL_T4_verificacion.sql` (deben salir vacías o repararse). 1.654 tests.

### Resolved — Tarea 3, T-4 mitigado (operación sobre Free, 2026-10-04)

- **T3 cerrada con excepción (2026-10-04, `AUDIT_REPORT.md §7.4`) — operación sobre Free:**
  eventos de auditoría (`audit_events`) para fallos 4xx y éxito de factura/NC total/NC parcial, liberación admin de
  claims, reparación de historial, configuración y login, con lectura admin (`GET /api/audit-events`) y panel en
  Ajustes (D2–D8 ✅ contra el código). Respaldo nocturno cifrado con `age` y keep-alive escritos
  (`.github/workflows/backup.yml`, rol `backup_reader` de solo lectura creado y verificado). **Excepciones:**
  **T-4 queda MITIGADO, no resuelto** (el plan de pago es de la dueña); el respaldo **no tiene ninguna ejecución en
  verde** (la primera falló por `vars.BACKUP_AGE_RECIPIENT` vacía), el keep-alive nunca corrió y el simulacro de
  restauración no se hizo (D10 y «Pausa» abiertos); `reconciled` nunca se escribe en `invoice.emit` (D1 parcial).
  **Límite sin confirmar y de riesgo alto:** la duración máxima de función en Hobby figura como 10–60 s en la
  búsqueda de hoy, no 300 s; los 300 s dependen de Fluid compute, sin confirmar (P-3). **Pendiente de Jean:** crear
  la variable de repositorio, correr `backup.yml` tras el merge, probar el correo de fallo y el simulacro, confirmar
  Fluid. 2.200 tests.

### Resolved — Tarea 9, cliente DIAN completo (2026-10-07)

- **T9 cerrada con excepciones (2026-10-07, `AUDIT_REPORT.md §11.6`) — el adquirente sale identificado como pide la
  DIAN (F9):** catálogo único de 9 tipos (CC, CE, NIT, PA, TI, PEP, PPT, NIT extranjero, documento extranjero; CC/NIT
  3–13 dígitos); DV del NIT calculado (mód. 11) y validado, con aviso de NIT ambiguo; guard de servidor en
  `siigoCustomerSchema` (lista blanca de `id_type`, formato por tipo, `check_digit` = DV) antes del claim; esquema
  estricto para el formulario y tolerante para el historial; Persona/Empresa desde `customer_type` 1–4 o razón social,
  editable en el drawer; nombres y apellidos de Provet sin re-partir; `address` + ciudad + responsabilidad fiscal
  siempre en el bloque `customer` (rama X: solo cuentan al crear el tercero) desde **listas propias cerradas**
  (Barranquilla `08001`, Bogotá, Medellín; 5 responsabilidades, `R-99-PN` por defecto) porque `/v1/cities` y
  `/v1/fiscal-responsibilities` dan 404 en producción; defaults por admin en Ajustes. Consumidor final **no**
  (respuesta de Jean). El código de 9.10 entró en `cd08596` con mensaje de otro commit; su `/code-review high` se
  hizo tras el cierre (7 de 10 hallazgos aplicados). **Excepciones:** `{Co, 08, 08001}` sin observar en Siigo (primera emisión a un tercero nuevo, 👤 Jean);
  códigos de error de 9.11 sin emisor; teléfono sigue obligatorio (la Res. DIAN 0165/2023 no lo exige); hallazgo D
  (el servidor confía en el `customer` del navegador) mitigado, no resuelto; dirección y ciudad se exigen también a
  terceros que ya existen en Siigo. 3.333 tests.

### Resolved — Tarea 10, contrato Siigo (2026-10-12)

- **T10 cerrada con excepciones (2026-10-12, `AUDIT_REPORT.md §12.6`) — cada petición a Siigo cumple el contrato y ningún
  ítem sin justificar llega al documento DIAN (F10):** `Partner-Id` validado y enviado también en `POST /auth`
  (`invalid_partner_id` sin petición si es inválido); una sola URL base (`SIIGO_API_BASE_URL`, `SIIGO_BASE_URL` como alias,
  conflicto ⇒ error sin petición); espera acotada ante 429 en el POST de factura (clave nueva, misma marca, dentro del
  deadline de 280 s) y una espera en las lecturas de reconciliación donde una persona espera; el navegador ya no reintenta
  `requests_limit` en la emisión; ítem sin mapear bloqueado en el mapper y en el servidor (`payloadItemGuard.ts`, 400 antes
  del claim, contra una instantánea de código e impuestos guardada en `catalog_mapping`; el código de respaldo vive allí,
  no en `localStorage`); `mail.send` ligado a `stamp.send` y a un contacto; `stamp.send` fijado por el servidor al modo de BD;
  catálogos con error tipado y paginados; textos de error corregidos; rutas `/api/products` y `/api/payment-types` borradas.
  Redondeo **medido en sandbox (R1)**: 35.000 al 19 % y 58.000 al 5 % cuadran exactos; la app no cambia.
  **Excepciones:** NC parcial sin guard de ítems y NC total/parcial sin espera ante 429 en el servidor; consulta con regalo
  ⇒ 400 `total_mismatch`; el guard valida por conjunto de códigos, no por línea↔ítem de Provet (factura: cerrado en 10.25,
  cada línea se cruza con su fila de `/invoicerow/`; NC parcial: abierto); redondeo no probado con
  `quantity` > 1, descuentos ni varias líneas; `Retry-After` y el 429 nunca observados; `siigoRounding.ts` (borrado en 10.26;
  fórmula refutada). 3.490 tests.
- **Partner-Id:** el valor es el **nombre del software** en camelCase, no una credencial de Siigo; Jean fijó `factElectVet`
  (2026-10-07). Verificar que Vercel (Production y Preview) y `.env.local` lo tengan antes de desplegar. Sustituye la nota
  del backlog «`Partner-Id` regex… not tightened»: ya se valida (H-3, 10.5).
- **H-17** (medio de pago, pago mixto, retenciones): decidido en 10.20, ver su fila arriba. Sin tarea nueva.
- **Despliegue 👤:** tras desplegar 10.12 toda emisión da 400 hasta que un administrador haga Ajustes → Mapeo →
  Sincronizar → Guardar (mapeos previos a 10.11 sin instantánea).

### Resolved — Tarea 11, seguimiento del estado DIAN (2026-10-06)

- **T11 cerrada con excepciones (2026-10-06, `AUDIT_REPORT.md §10.6`) — el estado DIAN deja de escribirse una sola vez:**
  `invoices` gana 8 columnas de seguimiento (aplicadas y verificadas en producción, 11.2). La pasada del endpoint de T6
  (`/api/claims/reconcile`, cron horario) reconsulta a Siigo `GET /v1/invoices/{id}` o `/v1/credit-notes/{id}` de los
  documentos con envío pedido y sin estado final, tras claims y reparaciones y con el cupo restante (calendario 5 min → 15 min → 1 h
  → 6 h → 24 h; a las 72 h «Sin respuesta DIAN»; `Rejected` cada 24 h durante 30 días). Decisión pura **fail-closed**:
  solo `Accepted` con CUFE/CUDE y `Rejected` explícito escriben; todo lo demás deja la fila igual. El motivo del rechazo
  (`/stamp/errors`) se guarda en `invoices.dian_errors`, nunca en auditoría ni logs. Un rechazo **no libera el claim**
  (`emitted` sigue bloqueando; se corrige y reenvía en Siigo Nube). NC aceptadas tarde cierran su claim
  (`annulling` → `annulled`, NC parcial → `resolved` si cabe en el tope); solo una NC `Accepted` anula el original y el
  servidor rechaza anular un original no `Accepted` (409 `source_not_accepted`). UI: «Rechazada por la DIAN» con detalle,
  botón «Consultar DIAN» por fila (60 s por fila), aviso en la pantalla principal, razón `dian_pending` en la cola y panel
  admin «Estado DIAN» en Ajustes. **Excepciones:** **P-1 abierto** (`scripts/medir-t11.ts` sin ejecutar;
  `docs/apis/EVIDENCIA_APIS.md` §1.3 sin actualizar); ninguna transición probada contra Siigo real (solo dobles). Preguntas 7–8 de §10.5 respondidas por Jean: corrige el admin/contadora en Siigo Nube; abandonar = anular en Siigo, fuera de la app. 3.121 tests.

### Resolved — Tarea 5, cola autoritativa y bloqueo blando (2026-10-06)

- **T5 cerrada con excepciones (2026-10-06, `AUDIT_REPORT.md §9.6`) — la cola deja de depender del navegador:**
  `GET /api/consultations` cruza en una sola consulta (reloj de Postgres, fuera de la caché) `invoice_claims`,
  historial y bloqueo, y devuelve por fila `PENDIENTE`/`EN_EDICIÓN`/`EN_PROCESO`/`FACTURADO`/`ERROR`; una consulta
  anulada vuelve a la cola como re-facturable; si la BD falla, 200 sin estado y la cola vuelve al filtro por historial.
  Bloqueo blando por puesto (`consultation_edit_locks`, TTL 90 s, latido 30 s, «Continuar de todos modos») que
  **solo avisa**: ninguna ruta de emisión lo lee, el claim sigue siendo el único lock. Retirado el estado inventado
  por el cliente («Borrador», `mergeQueueRows`, `setRowStatus`). **Excepciones:** **prueba manual con 2 navegadores
  pendiente de Jean**; `POST /api/invoices` sigue sin mirar `invoices` (B9, decisión de Jean); índice duplicado
  `invoices_consultation_id_idx`/`idx_invoices_consultation` sin decidir. 2.752 tests.

### Resolved — Tarea 6, reconciliación de claims huérfanos (2026-10-05)

- **T6 cerrada con excepciones (2026-10-05, `AUDIT_REPORT.md §8.6`) — claims `pending`/`unknown`/`annulling` huérfanos:**
  una pasada acotada (cron horario `23 * * * *`, disparo tras cargar la cola y botón «Reconciliar ahora») busca la marca
  en Siigo con ventana anclada al intento: encontrada → cierra el claim y escribe el historial; varias → `unknown` con
  motivo; ausente con P3–P6 → «ausencia probada» en el panel. También repara hasta 2 huérfanos 3a–3c por pasada. Un error
  de verificación ya nunca libera un claim, y el `CHECK` de producción admite `annulling` (las anulaciones completas ya
  no fallan). **Excepciones:** `RECONCILE_AUTO_RELEASE` **apagada** (el admin libera con un clic; activarla es decisión de
  Jean tras ≥ 1 semana con `absent_proven` revisados a mano); **P4 sin evidencia** (¿crea Siigo el documento > 25 min
  después?) y **P2 sin medir**; falta verificar el disparo `schedule` del workflow y el correo de fallo. 2.549 tests.

### Resolved — Auditoría integral pre-producción, 8 ejes (2026-11-04)

Base `bb56000` (merge del PR #96). Línea base: `tsc` 0 · `vitest` 193 archivos (+7 saltados) / **5.073** ✔ / 135
saltados · `next build` ✔ (36 rutas). Cierre: `tsc` 0 · `vitest` 197 (+7) / **5.146** ✔ / 135 saltados · `next build` ✔
(mismas rutas). Rama `claude/great-ride-8ekqyr`, sin mergear.

| Id | Eje | Archivo:línea | Sev. | Qué se cambió | Test | Commit |
|---|---|---|---|---|---|---|
| F-03 | 2 | `src/services/siigoApi.ts` (`postToSiigo`), `src/app/api/invoices/route.ts`, `credit-notes/route.ts`, `partial-credit-notes/route.ts` | 🔴 | Un **2xx de Siigo con cuerpo ilegible** (fuera del esquema, no JSON o cortado) lanzaba un `ZodError`/`SyntaxError` crudo y las rutas lo trataban como fallo ambiguo: la factura **reenviaba con clave nueva** si la lista aún no la mostraba (2.ª factura DIAN) y la anulación **liberaba el claim** y respondía 400 «Petición de anulación inválida» (2.ª NC al siguiente clic). Ahora `SiigoResponseUnreadableError` (sin status, id si legible, «SÍ existe» para `DOCUMENT_SEEN`): factura `unknown`, anulación `annulling`, NC parcial `unknown`, nunca reenvío. Códigos nuevos `emission_created_unreadable` / `annulment_created_unreadable` / `credit_note_created_unreadable` (traductor + `EMISSION_HOLD_CODES`) | `siigoApi.test.ts` (F-03 ×3, 2xx timeout ×2), `invoices/route.test.ts` (F-03 ×2), `credit-notes/route.test.ts`, `partial-credit-notes/route.test.ts`, `errorTranslator.test.ts` | `ac6f371` |
| F-03b | 7 | `src/app/api/invoices/route.test.ts:782` | 🟠 | El test «KEEPS the claim as unknown when the Siigo response body fails validation» **no contaba los POST**: con la reconciliación vacía por defecto pasaba con dos. Cubierto por los F-03 que exigen `toHaveBeenCalledTimes(1)` | — | `ac6f371` |
| F-01 | 1 | `src/app/api/health/route.ts:27` | 🟠 | `POST /api/health` aceptaba credenciales Siigo del cuerpo con solo `requireSession`: oráculo de credenciales para un empleado (mismo hueco que A-1 cerró en `/api/credentials/health`) y cada intento gastaba el presupuesto de errores de `/auth`. Sin consumidor: eliminado | `src/app/api/health/route.test.ts` (nuevo) | `de4ea75` |
| F-02 | 1, 3 | 20 `catch` en `src/app/api/**` | 🟠 | Devolvían `err.message` crudo (texto de `pg` en inglés con tabla/constraint/host, o de un `TypeError`). `src/services/routeErrors.ts`: `opaqueError` (log en servidor + mensaje en español) y `provetFailureMessage` (conserva el texto propio de `ProvetApiError`/`ProvetAuthError`). Cuerpo no JSON en `/api/invoices`, `/api/credit-notes` y `PUT /api/emission-mode` → 400 `invalid_payload` (antes 500). Tildes en mensajes de autenticación | `routeErrors.test.ts` (nuevo) + aserciones en 9 tests de ruta | `83eeabd` |
| F-07 | 1 | `package.json` (`next`) | 🔴 | `npm audit`: next 16.3.4 crítico. Aplican **GHSA-p3m5-59mp-jv5r** (DoS con Server Actions: login/logout/contraseña) y **GHSA-2464-fhr4-w9xw** (sharp/librsvg en Image Optimization). → **16.4.5** (0 vulns de next; 16.3.8 aún tenía 3). Matcher compilado del proxy idéntico; probado con `next start`: sin cookie 307/401, empleado 403 en rutas admin, `mcp` 403/307, Bearer de cron llega al handler | gates + prueba manual (commit) | `fb93ef7` |
| F-06 | 1, 4 | `src/services/provetApi.ts` (`firstPage`) | 🟠 | El `next` de Provet se pedía tal cual con el Bearer: otro host/puerto o `http` habría entregado el token. Ahora solo el mismo origen que `PROVET_BASE_URL` (`invalid_next_link`). **Evidence gate:** (1) documentado: `next` https absoluto del mismo host (`API_PROVET_CLOUD_REFERENCIA_COMPLETA.md:163`); (2) sin mecanismo nativo; (3) en producción la paginación ya es de mismo origen (≈40 páginas en corte C, y `fetch` quita `Authorization` entre orígenes); (4) si dispara mal: la lectura falla con mensaje propio (502), nunca factura de menos | `provetApi.test.ts` (F-06 ×3) | `da23ae0` |
| F-08 | 4 | `src/services/invoiceClaims.ts` (`acquireAnnulmentClaim`), `creditNoteClaims.ts` (`acquireCreditNoteClaim`) | 🟡 | Tras un `ROLLBACK` fallido devolvían el cliente al pool (podía seguir en la transacción). Ahora `release(true)`, como los otros 7 stores | `invoiceClaims.test.ts`, `creditNoteClaims.test.ts` | `d206691` |
| F-09 | 1, 7 | `src/test/noMocksInProduction.test.ts` | 🟡 | La guarda vigilaba 4 entradas a mano; ahora todas las `page/layout/route/error` de `src/app` + `proxy.ts` (40). Ninguna alcanza `src/mocks` | el propio test | `c19088c` |
| F-10 | 8 | `login/page.tsx`, `AyudaGlobo.tsx`, `SessionExpiredDialog.tsx`, `ui/ConfirmDialog.tsx` | 🟡 | `rounded-lg`/`rounded-xl` → `rounded-md` (spec §4.1). Test estático nuevo | `src/test/uiSpecRadius.test.ts` | `d868597`, `049d743` |
| F-11 | 1 | `.gitignore` | 🟠 | Salidas documentadas por scripts sin ignorar: `cedula-provet.txt` (**cédulas**), `prueba-t9.txt`, `prueba-t10.txt`, `catalogos-t10.txt` | `src/test/scriptOutputsIgnored.test.ts` | `dcbaa36` |
| F-12 | 8 | `src/services/sessionCookies.ts`, `README.md` | 🟡 | Comentario describía las credenciales por env y el claim `cv` (retirados en 8.20); versión de Next en README | — | `827c4da`, `a9d7506` |

**Segunda pasada, mismo día (2026-11-04) — los propuestos, corregidos a pedido de Jean («los demás Fs propuestos, arréglalos»):**

| Id | Eje | Archivo | Sev. | Qué se cambió | Test | Commit |
|---|---|---|---|---|---|---|
| F-14 | 2 | `src/services/invoiceReconciliation.ts` (`resolveMarker`, `findInvoiceByMarker`, `reconcileInvoice`), `claimReconciler.ts`, `invoices/route.ts` | 🟠 | La marca `FEV:<clave>` sale de la `X-Idempotency-Key` del navegador: una clave reutilizada hacía que la reconciliación «encontrara» la factura de **otra** consulta (este claim `emitted` con factura ajena; anularla anulaba la otra). Ahora la consulta del claim es obligatoria y un documento cuyo `observations` empieza por `Consulta Provet #<otra> · ` no cuenta (log). Sin prefijo (editado a mano) sigue contando | `invoiceReconciliation.test.ts` (F-14 ×4), `claimReconciler.test.ts`; mutación: 4 tests caen sin el chequeo | `5cec1fd` |
| F-04 | 1 | `src/services/db.ts`, `src/mappers/databaseUrl.ts` (nuevo), `scripts/usuarios.ts` | 🟠 | `createPool` rechaza (sin crear el pool) una `DATABASE_URL` con `ssl*`/`uselibpqcompat`/`host`/`hostaddr`, que `pg` aplicaría **encima** del TLS verificado (`?sslmode=no-verify` quitaba la verificación en silencio). Misma regla que ya aplicaba `usuarios.ts`, ahora compartida. `.env.example` y README decían «CA opcional en desarrollo»: falso, `db.ts` la exige siempre | `databaseUrl.test.ts` (nuevo), `db.test.ts`, `usuariosScript.test.ts` | `4a9b257` |
| F-05 | 2 | `src/schemas/provetApi.ts`, `consultationInvoiceTotal.ts`, `invoices/route.ts`, `partialCreditNote.ts`, `provetToQueue.ts`, `stalePending*.ts` | 🟠 | Importes y cantidades ausentes/`null` ⇒ `null`, nunca 0/1 fabricados. **Además:** el respaldo `total_with_vat ?? total` comparaba el payload CON IVA contra `total`, que es SIN IVA (referencia de Provet). Emisión: total con IVA `null` ⇒ **409 `provet_total_missing`** antes del claim; NC parcial: `missing_total`/`missing_quantity`; cola: la cantidad solo describe la línea (se factura 1 unidad por `sum_total`) | `provetApi.test.ts` (esquema), `consultationInvoiceTotal`, `partialCreditNote`, `provetToQueue`, `stalePending*`, ruta de emisión, traductor | `c05f0cf` |
| F-13 | 2 | `src/mappers/dianIdentifier.ts` (nuevo), `schemas/siigo.ts`, `mappers/creditNote.ts`, `dianStatus.ts` | 🟠 | `cufe: raw.stamp?.cufe ?? ""` + status crudo: una factura «Accepted» sin CUFE quedaba Accepted con CUFE vacío y el refresco DIAN (T11) no la vuelve a leer; la NC leía solo `cufe` y **descartaba el CUDE**. Regla única `initialDianRecord` = `decideDianTransition` desde Draft (test de contrato, 33 combinaciones): Accepted solo con identificador (factura CUFE; NC CUDE o CUFE), Rejected tal cual, todo lo demás Draft (lo relee T11). El valor crudo sigue en `stamp` | `dianIdentifier.test.ts` (nuevo), `schemas/siigo.test.ts`, `creditNote.test.ts`; mutación: 11 tests caen | `9bd3714` |
| F-15a | 1 | `package.json`, `package-lock.json` | 🟡 | vitest 4.1.12 y `npm audit fix` (undici, vite, sharp, postcss-selector-parser, source-map-js, `@vercel/functions` 3.10.6, `@vercel/blob` 2.8.2), hechos con **npm 11.21.1** (npm 10.9.9 falla con `edgesOut`). `npm ci` de npm 10 instala el lock sin problema | gates | `ca934e3` |
| F-15b | 1, 2 | `package.json` (zod 4.6.7, `@hookform/resolvers` 5.9.2, `overrides`), `billingCutoff.ts`, `auth.ts`, `schemas/provetApi.ts` | 🟠 | GHSA-mrhx-c7xc-m3w5 (zod < 4.6.6). **npm audit: 0 vulnerabilidades.** Cambios de zod 4 medidos y neutralizados: `datetime({offset})` rechaza `-0500` y hora sin segundos ⇒ `invoice_date` usa la gramática exacta de zod 3 (regex, 14 casos idénticos; si no, una fecha legible pasaba a `unknown` y la emisión se rechazaba); `.max()` cuenta puntos de código ⇒ contraseñas de vuelta a UTF-16; `next` de Provet sin `.url().catch(null)` (truncaba la lectura en silencio) | `billingCutoff.test.ts`, `auth.test.ts`, `provetApi.test.ts` (next malformado; mutación cae); login probado en Chromium | `476e101` |

**Aún abierto tras la segunda pasada:**
- **`.max()`/`.min()` de strings en puntos de código (zod 4):** solo difiere con caracteres astrales (emoji) en textos que van
  a Siigo. NO VERIFICADO si Siigo/DIAN cuentan UTF-16 o puntos de código; si alguno superara el límite de Siigo, la respuesta
  sería un 4xx que libera el claim (sin duplicado).
- **`sumQuickEditItems` (`consultationQueue.ts:221`)** reconstruye `round2(lineTotal/qty)·qty`, pero el payload factura cada
  línea como 1 unidad por `lineTotal` (`toSiigoLine`): el «Total» del cajón puede diferir unos céntimos del pago enviado
  (cubierto por la tolerancia de 1,00 de `isBalanced`). Hallazgo nuevo, sin corregir.
- **Límite de 150 líneas:** siguen **66** violaciones (sin cambio neto). No se partió ningún archivo: el riesgo de regresión
  en `invoiceClaims`/`provetApi`/`claimReconciler` no se justifica en una auditoría.
- **P-6 ya respondido por evidencia:** `docs/apis/EVIDENCIA_APIS.md:1051` midió **208** NC en producción
  (`credit_note__is=true`, 2026-10-14): el detector H-14 hace falta y T-6 se responde «sí, se anula desde Provet».

**Lo que no se verificó en esta sesión:** la lectura línea a línea de los ~48.000 de `src/` + `scripts/` no fue completa;
se leyeron enteros proxy, auth, guardas, las 26 rutas API, `siigoApi`, `siigoAuth`, `invoiceReconciliation`,
`invoiceClaims`, `provetAuth`, `loginRateLimitStore`, `db`, `healthCheck`, `provetApi` (paginación) y esquemas de
Provet/Siigo; el resto (componentes, hooks, mappers de cola/NC/historial, `claimReconciler`) por búsqueda dirigida.
`docs/AUDIT_REPORT.md` (1,3 MB) se leyó por secciones (§0–2, §H). Sin credenciales de producción: nada se midió contra
Siigo/Provet reales.

### Resolved — Plan V

#### V6.3 ✅ (2026-11-21) — el cajón dice «No se factura: Control y corte de puntos»
- `nonBillableNotice.ts` (nuevo, 26, mapper puro) + `QuickEditNonBillableNote.tsx` (nuevo, 19): misma regla D-5 que el payload. Ítem `504` a $0 exacto ⇒ nota informativa «No se factura: Control y corte de puntos» (si es lo único que trae: «no hay nada que emitir»). `504` con precio o importe no finito ⇒ alerta «tiene precio en Provet», nunca «No se factura». Sin `504`, no pinta nada. La línea sigue visible en la tabla; no se oculta nada.
- `QuickEditDrawer.tsx` 590→590 (un import junto a otro, la nota tras la tabla). **Refresco:** sin dato propio; lee `detail.items` de la fila (poller de 20 s y `queue-state`).
- Tests (RED visto: módulo inexistente): `nonBillableNotice.test.ts` (6), `QuickEditNonBillableNote.test.ts` (3). Gates: `tsc` ✔, `vitest` 6843 ✔ (236 `.pg` omitidos), `next build` ✔. Sin guard (solo presentación): emisión, `src/app/api/**` y payload intactos. Playwright no corrido (no es criterio).

#### V6.2 ✅ (2026-11-21) — la línea $0 de «Control y corte de puntos» no va a Siigo
- **Navegador** (`provetToSiigo.ts`, 466→466): `provetToSiigoInvoice` quita las líneas omitibles (D-5: ítem `504` **y** importe verbatim 0) antes de resolver productos; si **todas** lo eran ⇒ `OnlyNonBillableItemsError` (nunca la línea de respaldo). `findUnmappedItems` ignora esas líneas: un `504` sin mapear ya no bloquea la factura mixta ni la cuenta en «Falta mapear». Un `504` con precio se factura como cualquier línea (sin mapeo ⇒ `UnmappedItemError`); otro ítem en $0 sigue siendo obsequio (H-18).
- **Servidor** (`payloadLineBinding.ts`, 128→131; fuera de la fila §8 pero obligatorio: sin él, 409 `item_taxes_mismatch`): el espejo 10.25 no espera línea para la fila omitible; si todas lo son, rechaza con el mensaje de `OnlyNonBillableItemsError` en vez de esperar la de respaldo. Σ líneas == total intacto (las omitidas valen 0).
- **Cola** (`queueZeroTotal.ts` 11→16, `queueReasonView.ts` 66→66): una fila cerrada cuyas líneas son todas omitibles va a «Sin cobro» aunque la cabecera no sea 0 (defensa, hoy 0 casos; la cola la leería `fullyReversed`, pero no hubo nada que revertir); **nunca** con cabecera negativa ni con NC. El ojo dice «Solo trae ítems que no se facturan» y la cabecera de Provet.
- `nonBillableItems.ts` 24→46: `withoutOmittableLines` y `OnlyNonBillableItemsError`.
- **Evidence gate (guarda nueva):** 1 Documentado: Provet fija el precio del servicio en 0 [MEDIDO H-11]. 2 Nativo: no hay campo «no facturable» en Provet. 3 Posible en los datos: sí, 4/4 filas `504` con $0 (3 solas, 1 mixta). 4 Radio: si omitiera de más facturaría de menos ⇒ solo con `504` **y** 0 verbatim (ausente o no finito no es 0); la omisión se muestra en el cajón en V6.3.
- **Refresco:** «Sin cobro» y el ojo salen de la cola (poller de 20 s y `queue-state`), sin dato nuevo.
- Tests (RED visto: 6 de 9 fallando; los 3 restantes fijan lo que no cambia): `nonBillableLines.v62.test.ts` (10, contrato navegador→servidor con filas crudas). `provetToSiigo.contado.golden.test.ts` sin editar y verde. Gates: `tsc` ✔, `vitest` 6834 ✔ (236 `.pg` omitidos; una corrida previa dio 1 fallo no reproducido en 3 corridas siguientes, no identificado), `next build` ✔.
- `/code-review high`: 7 hallazgos. Corregidos: cabecera negativa escondida, ojo sin la cabecera, camino mock (solo 0 verbatim), test del ojo. **Abierto (no se escribe guarda sin evidencia):** una NC de Provet de una factura mixta que incluya la fila `504` en $0 sería `zero_line` en `analyzeProvetCreditNote`; no está medida la forma (H-17 midió NC sin `504`). Medir antes de la primera NC sobre una factura mixta. **Medido por Jean (2026-11-21, `scripts/medir-nc-504.ts`, 730 d, 195 NC, 0 originales sin leer): solo 1 NC acredita una factura con el 504, y ese 504 tenía PRECIO positivo (no $0, contra H-11); la NC no trae fila del 504 y no dispara `zero_line`. El caso de V6.2 (504 en $0 en factura mixta con NC) sigue SIN medir: n=0. No se escribe guarda.** Hallazgo aparte: existe un 504 con precio ⇒ D-5 lo factura y el cajón (V6.3) avisa.

#### V6.1 ✅ (2026-11-21) — lista de ítems no facturables (`504`) y regla D-5
- `src/mappers/nonBillableItems.ts` (nuevo, 24, mapper puro): `NON_BILLABLE_ITEM_CODES = ["504"]`, `isNonBillableItem(code)` (coincidencia exacta) e `isOmittableNonBillableLine({code, sum_total})`: omitible solo si el ítem está listado **y** `sum_total === 0`; con precio (±) o `sum_total` ausente/no finito se queda (nunca se asume 0). Nadie lo usa aún: lo conecta V6.2.
- **Refresco:** sin dato nuevo en pantalla.
- Tests (RED visto: módulo inexistente): `nonBillableItems.test.ts` (6). Gates: `tsc` ✔, `vitest` 6824 ✔ (236 `.pg` omitidos), `next build` ✔. `wc -l`: nuevo 24; ningún archivo existente tocado. Sin guard en la emisión; payload, `src/app/api/**` y «Sin cobro» intactos.

#### V5.3 ✅ (2026-11-21) — ayuda y globos: «Sin finalizar» y «Ya facturadas» viven en «Otras»
- **Qué:** `src/content/ayuda.ts` (pantalla Cola): «Para qué sirve» cita ventas; paso 2 = filtro **Listas por facturar** + **Estado** = **Por facturar**; las fallas ya no dicen «Dice **Sin finalizar en Provet**» (en «Otras» no hay columna Estado): «una fila no está en **Listas por facturar**: búsquela en **Otras** y pulse el ojo», y **Ya facturadas en Siigo** / **Sin finalizar en Provet** como filtros de «Otras». Globo `sin-finalizar` pasa a **Listas por facturar** (antes «Por facturar»). Término nuevo `ya-esta-en-siigo` (aprobado por Jean el 2026-11-21) citado por la Cola. Espejo en `docs/ayuda/TEXTOS.md` e `INVENTARIO.md` (filtros fijos + menú «Otras»; «Listas para facturar» ya no queda en `docs/ayuda`).
- **Tests (RED visto: 3 fallos):** `ayuda.test.ts` (+2: textos de la Cola citan «Otras» y no tratan los filtros como estado; `ya-esta-en-siigo` porRevisar y oculto; lista de pendientes = `paneles` + `termino:ya-esta-en-siigo`).
- **Gates:** `tsc` ✔, `vitest` 6818 ✔ (236 `.pg` omitidos), `next build` ✔. `wc -l` `ayuda.ts` 446 → 449 (fuera del alcance del límite de 150: `src/content`). Sin guard; emisión, `src/app/api/**` y payload intactos.
- **Pendiente (Jean):** leer en pantalla los textos nuevos de la Cola. `auditAdmin.ts` sigue mostrando los eventos de descarte con su id (no es texto de ayuda; no entra en V5.3).

#### V5.2b ✅ (2026-11-21) — el ojo muestra el motivo, la fecha de finalización y «Volver a la lista»
- `queueReasonView.ts` (nuevo, 66, mapper puro): motivo por fila fuera de «Listas», en el orden de los filtros (fuera de corte → descartada → ya facturada en Siigo → sin cobro → borrador); `null` en «Listas». `formatReasonDate` (hora de Colombia) sale de `ConsultationReadOnlySummary.tsx` y lanza ante una fecha inválida. `QueueReasonSection.tsx` (nuevo, 31): caja «Por qué no está en Listas» + «Fechas» (Creada, Finalizada solo si Provet dio el instante; nunca se inventa). El ojo la usa en lugar de «Estado» cuando hay motivo; una fila de «Listas» (celular) conserva «Estado». «Volver a la lista» sigue siendo el pie de V3.4, solo para descartadas.
- **Refresco:** sin dato nuevo; lee la fila de la cola (sondeo de 20 s y `queue-state`; el evento tras guardar de V3.4).
- Tests: `queueReasonView.test.ts` (9; RED: módulo inexistente) y `ConsultationReadOnlySummary.reason.test.ts` (5).
- Gates: `tsc` ✔, `vitest` 6816 ✔ (236 `.pg` omitidos), `next build` ✔. `wc -l`: `ConsultationReadOnlySummary.tsx` 100→99 (delta −1); nuevos 66 y 31. Sin guard; emisión, `src/app/api/**` y payload intactos. Playwright no corrido (no es criterio).
- Nota: el texto de «Sin cobro» es «No hay nada que facturar» (el mockup dice «Solo Control y corte de puntos»; la fila no distingue la causa del $ 0; V6.3 lo detalla).

#### V5.2 ✅ (2026-11-21) — vistas de «Otras»: sin Finalizada, sin Estado, sin botones; solo el ojo
- `QueueTable.tsx` (nuevo, 122): la tabla de escritorio sale de `ConsultationQueue.tsx`. `compact` = vista de «Otras» (Sin finalizar, Ya facturadas en Siigo, Anterior al inicio, Sin cobro, Descartadas): sin columnas Finalizada y Estado, sin botones, solo el ojo. En «Todas» la fila que no es de «Listas por facturar» (`isListRow`) lleva solo el ojo y deja Finalizada y Estado vacíos; las de «Listas» conservan botones y no llevan ojo. `queueDates.ts` (nuevo, 18) recibe `formatQueueDate`, `finalizedDate` y `effectiveDate`; `ConsultationQueue.tsx` los reexporta (importadores y tests sin cambios). La lista móvil (solo consulta) no cambia.
- **Refresco:** sin dato nuevo en pantalla; lo mismo que la cola (sondeo de 20 s y `queue-state`).
- Tests: `QueueTable.otras.test.ts` (6; RED confirmado: módulo inexistente). El motivo y la fecha de finalización en el ojo: V5.2b.
- Gates: `tsc` ✔, `vitest` 6802 ✔ (236 `.pg` omitidos), `next build` ✔. `wc -l`: `ConsultationQueue.tsx` 401→298 (delta −103); nuevos `QueueTable.tsx` 122, `queueDates.ts` 18. Sin guard nuevo; la emisión, `src/app/api/**` y el payload no cambian. Playwright no corrido (no es criterio de V5.2).
- Pendiente: V5.2b (motivo, fecha y «Volver a la lista» en el ojo; hoy el motivo de una fila de «Otras» solo se ve ahí tras V5.2b, así que **no mergear V5.2 sin V5.2b**), V5.3 (ayuda).

#### V5.1 ✅ (2026-11-21) — barra de la cola: fijos y menú «Otras»
- `queueFilters.ts`: filtro nuevo `discarded` («Descartadas», estado `DESCARTADA`); una descartada sale de Listas, Sin finalizar, Sin cobro, Falta mapear y Ya facturadas en Siigo y solo cuenta en «Descartadas» (conteos disjuntos; «Todas» no oculta nada). «Listas para facturar» → **«Listas por facturar»** (M-1). `queueFilterGroups.ts`: fijos = Listas · Falta mapear (solo con filas) · Todas; menú «Otras» = Sin finalizar, Ya facturadas en Siigo, Anterior al inicio, Sin cobro, Descartadas (cada una solo con filas o si es la elegida), con su línea explicativa. Vacío de «Descartadas» y subtítulo en `QueueEmptyState.tsx` / `ConsultationQueue.tsx`.
- Tests: `queueFilterGroups.test.ts`, `QueueFilterBar.test.ts`, `ConsultationQueue.test.ts` (bloque V5.1: disjunción de conteos, pendiente descartada), `QueueEmptyState.test.ts`. RED confirmado (20 fallos) antes del código.
- Gates: `tsc` ✔, `vitest` 6796 ✔, `next build` ✔. `wc -l`: `queueFilters.ts` 72→81, `queueFilterGroups.ts` 40→42, `ConsultationQueue.tsx` 401→401 (delta 0). Sin guard nuevo; la emisión, `src/app/api/**` y el payload no cambian.
- Pendiente: V5.2 (la tabla de «Otras» sin Finalizada/Estado/botones, solo ojo) y V5.2b; hasta entonces las descartadas se ven en «Descartadas» con la tabla de siempre. V5.3 (Haiku) revisa los textos de ayuda (solo se cambió la cita «Listas por facturar» en `ayuda.ts`).

#### V4.3 ✅ (2026-11-21) — aviso «el tercero ya existe en Siigo con otros datos» (H-10)

- **Qué:** `POST /api/siigo-customer {identification, isNit}` (cualquier sesión, `no-store`, 503 en español si Siigo falla): **un** `GET /v1/customers?identification=…&branch_office=0` (forma medida, `EVIDENCIA §1.14`), **0 escrituras** a Siigo y Provet. Un NIT se consulta sin DV; `222222222222` y NIT mal escritos ⇒ 400 sin llamar. Mapper puro `siigoCustomerNotice.ts` (compara solo **nombre** y **correo**: el valor de `id_type` y la ciudad no están medidos, `PV-1`); servicio `siigoCustomerLookup.ts` (0 resultados = `none`; 2+ o ilegible = error, nunca «no existe»); hook `useSiigoCustomer` y `QuickEditIdentityAids` (reemplaza a `QuickEditFinalConsumer` en el cajón; el aviso es informativo, no bloquea el botón).
- **Refresco:** se pide al abrir el cajón y solo al cambiar el documento o su tipo (espera de 700 ms); lo que Siigo confirmó se conserva mientras el cajón vive; si falla, «Tercero en Siigo sin confirmar» y reintento al siguiente cambio. Dueño: `src/hooks/useSiigoCustomer.ts`.
- **Evidence gate (no es un guard de emisión):** 1) Siigo documenta `GET /v1/customers`; 2) no hay campo nativo en Provet para esto; 3) posible: el caso medido (§1.14); el aviso solo aparece con diferencia real; 4) si se equivoca: un aviso de más o de menos, la emisión no cambia.
- **Tests:** `siigoCustomerNotice.test.ts` (18), `siigoCustomerLookup.test.ts`, `siigo-customer/route.test.ts` (12), `QuickEditIdentityAids.test.ts`; RED confirmado en mapper y servicio (módulos inexistentes). La ruta y el componente se escribieron junto a su implementación (sin corrida RED separada).
- **Gates:** `tsc` limpio, `vitest` 293 archivos ✔ / 6793 tests ✔ (236 `.pg` omitidos), `next build` ✔. `wc -l`: `QuickEditDrawer.tsx` 590 → 590 (delta 0); nuevos: mapper 104, servicio 42, hook 66, componente 33, ruta 50.
- **Sin probar en navegador** (solo render estático), como PV-3.

#### V4.2 ✅ (2026-11-21) — acción «Consumidor final» en el cajón
- **Qué:** `src/components/QuickEditFinalConsumer.tsx` (36 líneas, nuevo): botón explícito que fija CC · `222222222222` · Persona · «Consumidor Final» (`FINAL_CONSUMER_PATCH`); no toca correo, teléfono, monto ni forma de pago. Montado en `QuickEditDrawer.tsx` bajo el selector Persona/Empresa. D28 intacta (`emissionEligibility.ts`, `quickEmitReadiness.test.ts` sin editar): «Facturar» directo sigue bloqueado, «Revisar y facturar» activo.
- **Tests:** `QuickEditFinalConsumer.test.ts` (5): preset, esquema estricto sin reabrir la CC laxa, cajón no bloqueado, `onApply` y botón apagado al enviar, render en el cajón. RED: módulo inexistente.
- **Pendiente de medir:** el *valor* de `id_type`/`name` del tercero `222222222222` en Siigo solo se midió por claves (`EVIDENCIA_APIS §1.14`). Se usó el valor por defecto de `AUDIT_REPORT §11.2-E` (CC/13, «Consumidor Final»). Siigo ignora el `customer` del cuerpo para un tercero existente, así que no cambia lo que Siigo guarda. El correo sigue obligatorio en el formulario (fuera del alcance de V4.2).
- **Compuerta de evidencia:** sin guard nuevo.
- **Gates:** `tsc` ✔ · `vitest` 289 archivos, 6751 ✔ (236 `.pg` omitidos) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l`:** `QuickEditDrawer.tsx` 590 → 590 (delta 0; un comentario se compactó para compensar el import y el montaje).

#### V4.1 ✅ (2026-11-21) — cliente nuevo con datos de Provet incompletos; la app no escribe en Provet
- **Qué:** solo tests (`src/test/ventasClienteIncompleto.test.ts`, 111 líneas, 8 casos). Venta de mostrador sin correo ni calle (7 % [MEDIDO]): «Facturar» directo sale bloqueado con D20 y D22 (nada inventado); el cajón nombra qué falta y el campo (`qe-email`, bloque fiscal); al teclear correo, dirección y ciudad los bloqueos desaparecen; solo falta correo ⇒ solo D20; correo inválido ⇒ D20. Vigilante: ningún `src/services/provet*.ts` declara `method:` salvo el POST del token OAuth, `provetRequest.ts` no contiene PUT/PATCH/DELETE/POST y el resto no llama `fetch`.
- **RED:** no aplica (no hay código nuevo). Validado por mutación: `method: "PUT"` en `provetCounterSales.ts` ⇒ 1 fallo; desactivar D20 ⇒ 4 fallos; ambas revertidas.
- **Compuerta de evidencia:** sin guard nuevo. 1) documentado: el tercero de Siigo pide correo y dirección (`EVIDENCIA_APIS §1.14`); 2) sin campo nativo que lo sustituya; 3) forma medida en ventas reales; 4) sin cambio de producción, nada puede dispararse mal.
- **Gates:** `tsc` ✔ · `vitest` 288 archivos, 6746 ✔ (236 `.pg` omitidos) · `env -u NODE_ENV npx next build` ✔.

#### V3.5 ✅ (2026-11-21) — texto corto de «Posible FV en Siigo»
- **Qué:** la insignia de `externalMarkView` (`src/mappers/externalMatchView.ts`) pasa de «Posible factura en Siigo» a «Posible FV en Siigo · FV-3-20841» (una FV) o «Posible FV en Siigo · FV-3-20422 (+1)» (varias: la primera y cuántas más). La nota sin pareja ya no repite la FV cuando es una sola («revise antes de emitir»); con varias sigue listándolas todas. Las notas de pares (`externalPairNotes`) no cambian. Solo texto: la lógica del cruce, el botón «Facturar» y la comprobación en vivo de la emisión no cambian.
- **Tests (RED visto: 5 fallos):** `externalMatchView.test.ts` (+2: una FV, tres FV; 2 ajustados) y `ConsultationQueue.test.ts` (1 ajustado).
- **Gates:** `tsc` ✔, `vitest` 6738 ✔ (236 `.pg` omitidos, V3.5 no tiene), `next build` ✔. `wc -l` `externalMatchView.ts`: 128 → 131.
- **Compuerta de evidencia:** sin guard nuevo. **Pendiente:** Jean revisa el texto en pantalla (copy redactado con `ux-research:ux-copy`).

#### V3.4 ✅ (2026-11-21) — «Ya está en Siigo» y «Volver a la lista» en la UI
- **Qué:** `QueueDismissAction.tsx` (nuevo, 60): `DismissAction` (botón → «¿Ya se facturó en Siigo? Sale de «Listas» y queda en «Descartadas».» → «Sí, ya está en Siigo» / Cancelar con el foco, como «Sí, ya lo hice») y `RestoreAction` (pie del ojo, «¿Volver a «Listas»? Se podrá facturar de nuevo.»). El servidor decide: su mensaje en español se muestra tal cual; sin red o 200 sin JSON ⇒ mensaje humano, nunca «guardado». Nuevo mapeador puro `queueDismissClient.ts` (29: `canDismissRow` = finalizada + estado facturable verificado + clave de 11 dígitos; mensajes; nombre del evento) y servicio `queueDismissalClient.ts` (23). `QueueRowActions` gana la prop opcional `dismiss` (la cola la pasa; sin ella la celda es la de antes: golden intacto); el botón no sale en filas facturadas, en proceso, fuera de corte, borradores ni con id de consulta, ni con las acciones deshabilitadas. `rowHasActions` es falso para una DESCARTADA ⇒ lleva el ojo; el cajón del ojo (`ConsultationReadOnlySummary`) trae «Volver a la lista» solo si la fila está descartada (cualquier usuario con sesión; en el celular también) y se cierra al volver.
- **Refresco (contrato):** tras guardar, el servicio emite el evento `queue-dismissal-changed`; `useQueueStatePoll` (dueño) lee el estado de esa fila de inmediato y lo mezcla con `mergeQueueState` (que además lo protege 60 s de un sondeo de Provet más viejo); los demás puestos lo ven con el sondeo ligero de 10 s. Un fallo no cambia nada en pantalla.
- **Compuerta de evidencia:** sin guard nuevo en el servidor: es solo la UI de V3.2/V3.3 (decisión de Jean, P3/Q5). Si el botón saliera de más, el servidor rechaza con 409 y la acción es reversible desde el ojo, auditada.
- **Tests (RED visto: 3 suites sin módulo):** `queueDismissClient.test.ts` (5), `queueDismissalClient.test.ts` (5, `fetch` simulado: POST/DELETE, evento solo tras confirmar, rechazo, sin red, 200 vacío), `QueueDismissAction.test.ts` (6: botones, prop `dismiss`, ojo y pie). Los goldens de `QueueRowActions.test.ts` no se editaron.
- **Gates:** `tsc` ✔ · `vitest` 287 archivos, 6736 ✔ · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `QueueRowActions.tsx` 127 → 135 · `ConsultationReadOnlySummary.tsx` 93 → 100 · `useQueueStatePoll.ts` 89 → 101 · `queueFilters.ts` 72 → 72 · `ConsultationQueue.tsx` 401 → 401 (delta 0).
- **Pendiente / notas:** hasta V5.1/V5.2 (menú «Otras → Descartadas») una descartada sigue dentro del filtro «Listas» con su insignia y el ojo. Texto de ayuda de «Ya está en Siigo»: V5.3 (`porRevisar`). Verlo en pantalla (Playwright no corrido: no es criterio de V3.4).

#### V3.3 ✅ (2026-11-21) — el servidor rechaza emitir una factura descartada (409) y rechaza descartar una factura con claim
- **Qué:** `POST /api/invoices` llama a `assertNotDismissed` (`src/services/queueDismissals.ts`) dos veces: **antes** de Provet, Siigo y el claim (409 `queue_row_dismissed`, 0 lecturas, 0 claim) y **después** de que el claim queda confirmado, bajo un lock consultivo por factura (`pg_advisory_xact_lock(3303, hashtext(clave))`); si otro puesto descartó entre medio, el claim se libera (nada se envió) y responde 409. `dismissQueueRow` toma el mismo lock y lee `invoice_claims`: `pending`/`emitted`/`unknown`/`annulling` (y cualquier estado futuro) ⇒ 409 `queue_row_claimed` sin escribir; `annulled` sí se descarta. Con el lock, «Emitir» y «Ya está en Siigo» sobre la misma factura **nunca ganan los dos**. Si la base no responde ⇒ 503 `database_unavailable`, nunca «no descartada». Nuevo mapeador puro `src/mappers/dismissalGate.ts` (73): `DismissalGateError`, textos en español y `claimBlocksDismissal`. `auditEvent.ts`: `queue_row_dismissed` 409 ⇒ `blocked`. El POST reserva además los 5 s de la re-verificación en su presupuesto (hallazgo de `/code-review high`).
- **Compuerta de evidencia:** 1) decisión de Jean (P3, Q5), no de un proveedor; 2) no hay campo nativo: no se escribe en Provet ni en Siigo (D-4); 3) sí ocurre (FV hechas a mano en Siigo); 4) si dispara mal, una factura legítima no sale desde la app: 409 en español con quién la descartó y cómo deshacerlo («Volver a la lista»), auditado. Un descarte erróneo no crea documentos.
- **Tests (RED visto: 21 fallos + 1 suite sin módulo; la carrera dejaba ganar a ambos):** `dismissalGate.test.ts` (11), `queueDismissal.test.ts` (+1), ruta de descartes (+4), `invoices/route.test.ts` (+6: antes/después del claim, 503 en ambos, `direct`), `queueDismissals.pg.test.ts` (+6), `route.concurrency.pg.test.ts` (+5 sobre el handler real: descartada primero, emitida primero / anulada, 12 rondas × 3 latencias de carrera). **Mutaciones:** sin la re-verificación posterior al claim, 3/3 carreras fallan; sin el lock en la emisión, fallan en cada corrida. Ajustes de tests existentes: el `BEGIN` del historial ahora es el último (`lastIndexOf`); el tope del primer POST de la tarea 1.5 pasa de 70 s a 65 s; el `.pg` de V3.2 «el claim manda» inserta el descarte directo en la tabla. `createEmissionSchema` crea `queue_dismissals` con el SQL real.
- **Gates:** `tsc` ✔ · `vitest` con `TEST_PG_URL` (Postgres 16 local) **300 archivos, 6956 ✔** · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `invoices/route.ts` 1147 → **1139** · `auditEvent.ts` 829 → 829 · `queueDismissals.ts` 90 → 130 · `queueDismissal.ts` 95 → 102 · `queue-dismissals/route.ts` 84 → 87 · nuevo `dismissalGate.ts` 73.
- **No cambia:** el payload de contado (golden intacto), la máquina de los claims (`invoiceClaims.ts` intacto), nada en Provet ni Siigo, sin DDL. SQL de V3.1 ya aplicado en producción.
- **Pendiente antes de mergear:** V3.4 (botón en la UI); el servidor ya es seguro.

#### V3.2 ✅ (2026-11-20) — descartes de la cola: servicio, `/api/queue-dismissals` y estado DESCARTADA en el cruce
- **Qué:** nuevo `src/services/queueDismissals.ts` (90): `dismissQueueRow` (upsert que solo escribe si la fila no existe o estaba restaurada; un descarte activo **no se reescribe**: primera persona y fecha se conservan, `fresh: false`) y `restoreQueueRow` (`restored_at = GREATEST(now(), dismissed_at)`; ya restaurada ⇒ fecha original; nunca descartada ⇒ nada). Una transacción corta con `statement_timeout` 5 s; persona = sesión, hora = Postgres. Nueva ruta `src/app/api/queue-dismissals/route.ts` (84): `POST { documentKey }` y `DELETE ?documentKey=`, `requireSession` (cualquier sesión, Q5), clave = `documentKeySchema` (11 dígitos; consulta, `borrador-`, `consulta-` o número JSON ⇒ 400), 200 idempotente, 404 `not_dismissed`, 503 en español; `withAudit` con `queue.dismiss` / `queue.restore` (clave en `consultation_id`, D-1; sin `detail`, sin nombre ni correo). Nuevo mapeador puro `src/mappers/queueDismissal.ts` (95): `applyDismissal` (solo reemplaza un estado **facturable**; claim e historial mandan; mensaje «Descartada por <nombre>», `since` = fecha del descarte), respuestas y describers. El SQL del cruce pasa a `src/services/queueStateSql.ts` (46) con `LEFT JOIN queue_dismissals … restored_at IS NULL` y el `display_name` de quien descartó (nunca su id); `queueStateStore.ts` lo re-exporta y mapea `dismissal` (ausente = sin descarte; fecha ilegible ⇒ `invalid_row`). `queueStateCross.ts` aplica el descarte **antes** del corte (una descartada no se clasifica por corte). `QueueState` gana `DESCARTADA`. Cliente mínimo para leerlo (UI real: V3.4/V5): `queueStatePoll.ts` lo acepta, insignia «Ya está en Siigo» y cajón que bloquea emitir con «Cerrar».
- **Bug hallado por el `.pg`:** con `now()`, un «Volver a la lista» que esperó el bloqueo de fila mientras otro puesto volvía a descartar quedaba con `restored_at` anterior a `dismissed_at` ⇒ 23514 (`restored_after`). Corregido con `GREATEST`; validado por mutación (sin él, la carrera falla).
- **Tests (RED visto: 5 archivos, 6 fallos + 2 suites sin módulo):** `queueDismissal.test.ts` (18), `route.test.ts` de la ruta (18), `queueStateStore.test.ts` (+3), `queueStateCross.test.ts` (+3), `queueStatePoll.test.ts` (+1), `queueDismissals.pg.test.ts` (9, SQL real de V3.1: alta, idempotencia, restaurar/volver a descartar, 8 puestos a la vez ⇒ un solo `fresh`, 20 rondas de carreras mixtas sin violar CHECK, claim manda, claves de consulta/borrador nunca coinciden, ruta de punta a punta con su fila de `audit_events` y la persona). `queueDismissalView.test.ts` (3, insignia/cajón/no facturable) escrito después del código, sin RED. `queueStateStore.pg.test.ts` crea ahora `queue_dismissals` con el script real.
- **Gates:** `tsc` ✔ · `vitest` con `TEST_PG_URL` (Postgres 16 local) **299 archivos, 6920 ✔, 0 omitidos** · `env -u NODE_ENV npx next build` ✔ (`ƒ /api/queue-dismissals`).
- **`wc -l` antes → después:** `queueStateStore.ts` 263 → **239** · `queueState.ts` 286 → 286 · `queueStateCross.ts` 124 → 126 · `QueueStateBadge.tsx` 129 → 132 · `drawerRowStatus.ts` 116 → 124 · `queueStatePoll.ts` 84 → 84. Nuevos < 150.
- **Refresco:** DESCARTADA llega por el poll ligero `/api/queue-state` (fila abierta 5 s, página 10 s, `useQueueStatePoll`) y el de Provet (20 s); V3.4 agrega el evento tras guardar.
- **No cambia:** emisión, claims, `invoices/route.ts`, golden de contado, filtros de la cola (una descartada sigue contándose en «Listas» con «Facturar» bloqueado hasta V5.1); nada en Provet ni Siigo; sin DDL nuevo. `auditAdmin.ts` (197) no gana etiquetas: los eventos nuevos se muestran con su id hasta V5.3.
- **Compuerta de evidencia (bloqueo de UI, la guarda del servidor es V3.3):** 1) decisión de Jean (P3, Q5), no de un proveedor; 2) sin campo nativo: Provet y Siigo no se escriben (D-4); 3) sí ocurre (FV hechas a mano en Siigo); 4) si dispara mal, una factura no se emite desde la app; reversible con «Volver a la lista» (`DELETE`), auditado.
- **Pendiente antes de mergear:** V3.3 (el servidor rechaza emitir una descartada). SQL: ya aplicado (V3.1).

#### V3.1 ✅ (2026-11-20) — DDL de descartes de la cola (`queue_dismissals`)
- **Qué:** nuevo `docs/sql/SQL_V_descartes.sql` (una transacción, `lock_timeout` 5 s, aditiva e idempotente). Tabla `public.queue_dismissals`: `document_key text PK CHECK ~ '^[0-9]{11}$'` (mismo patrón que `documentKeySchema`: id de consulta, `consulta-<id>` y `borrador-<id>` no entran), `dismissed_by uuid NOT NULL` y `restored_by uuid` → `staff_users(id)` sin `ON DELETE` (como `attempt_by`, T8), `dismissed_at timestamptz NOT NULL DEFAULT now()`, `restored_at`; CHECK `restored_pair` (ambos o ninguno) y `restored_after` (restaurar no precede al descarte). Descartada = `restored_at IS NULL`; volver a descartar reescribe la misma fila; el historial completo va a `audit_events` (V3.2). RLS sin políticas + `REVOKE` a anon/authenticated. Verificación V1–V3 después del `COMMIT`. `pgRouteHarness.ts` + `queueDismissalsScript` (198 → 203; `src/test` fuera del límite).
- **Tests (RED visto: 2 archivos fallan sin el SQL):** `src/test/queueDismissalsSchema.test.ts` (6: forma, solo sentencias aditivas, 5 columnas, sin `ON DELETE`, el patrón del CHECK acepta/rechaza lo mismo que `documentKeySchema`, RLS/REVOKE, verificación de solo lectura) y `src/test/queueDismissalsDdl.pg.test.ts` (15, el SQL real en Postgres: idempotente con filas, una fila por clave (23505), restaurar y volver a descartar, 7 claves no emitibles (23514), autor obligatorio y real (23502/23503), pares de `restored_*` (23514), no se borra a quien descartó (23503), RLS/anon/authenticated).
- **Supabase producción (`fact-elect-vet`), 2026-11-20, por Claude vía MCP a pedido explícito de Jean:** precheck (`staff_users` existe, `queue_dismissals` no, rol `postgres`); transacción del archivo tal cual; **V1** 5 columnas como lo esperado; **V2** 1 PK, 2 FK sin `ON DELETE`, 3 CHECK; **V3** RLS true, 0 políticas, anon y authenticated false, `backup_reader` true, 0 filas.
- **Gates:** `tsc` ✔ · `vitest` con `TEST_PG_URL` (Postgres 16 local) **295 archivos, 6862 ✔, 0 omitidos** · `env -u NODE_ENV npx next build` ✔.
- **`wc -l`:** ningún archivo de §1.3 tocado; nuevos: SQL 79, tests 62 y 107.
- **No cambia:** código de la app, emisión, claims, `src/app/api/**`; nada en Provet ni Siigo. Sin guarda nueva (no aplica la compuerta de evidencia; la de «descartada no se emite» es V3.3).
- **Pendiente para Jean:** nada; el SQL ya está aplicado. V3.2 puede declararse lista para merge en cuanto al SQL.

#### V1.7 ✅ (2026-11-20) — aceptación de las 6 ventas de mostrador (formas medidas, montos sintéticos)
- **Qué:** `src/test/ventasMostradorAceptacion.test.ts` (nuevo, 172 líneas, 4 pruebas). Seis ventas con Σ = $174.100 pasan por `GET /api/consultations` (mapeador, corte y cruce de estado reales; Provet mockeado) → filtro «Listas por facturar» → mapeador del cajón → `siigoInvoicePayloadSchema` en sandbox. Comprueba: 6 filas en «Listas» con el número de factura como id y sin consulta; Σ = 174.100; `sum_total` verbatim por línea; por venta, líneas = pagos = total y `stamp.send=false`.
- **Montos NO reales:** los de la clínica siguen fuera del repo (la salida de `medir-mostrador` queda fuera de git y Jean no los pegó); las fixtures reproducen las formas medidas (H-2, H-3, H-4) con montos sintéticos. Al pegarlos Jean, solo cambia la constante `SALES`. El ítem `504` a $0 (H-11) lo cubre `counterSaleToQueue.test.ts`; V6.2 cambia cómo se emite, por eso no entra aquí.
- **Tests:** no hay RED natural (código ya hecho); validada mutando una línea (32.500 → 32.400): 3 de 4 fallan; revertida.
- **Gates:** `tsc` ✔ · `vitest` 276 archivos, 6611 ✔ (201 omitidos: `.pg`, sin Postgres en esta sesión) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l`:** solo archivo nuevo de prueba; ningún archivo de §1.3 tocado.
- **No cambia:** emisión, `src/app/api/**`, golden de contado, claims; sin DDL.
- **Pendiente antes de mergear:** V8.6 (la cola aún lista como «Listas» una venta con NC de Provet; el servidor la rechaza con 409) y los montos reales de las 6 ventas. Siguiente: V3.1 (Opus) o V8.6 (Sonnet, requiere el mockup aprobado).

#### V1.5 ✅ (2026-11-20) — emisión de una venta de mostrador, por factura
- **Qué:** `POST /api/invoices` acepta `consultationId: null` (= venta de mostrador; ausente sigue siendo 400). Nuevo `src/services/counterSaleEmission.ts` (96): `readCounterSaleInvoice` relee `GET /invoice/{id}/` (`fetchInvoicesByIdOneByOne`, V8.3), exige id y número iguales a los de la petición y que sea venta (`assertCounterSaleDocument`, nuevo en `emissionDocument.ts`: `countersale === true`, no NC, sin consulta) y Finalized; un id no numérico o un 404 ⇒ 409 `provet_document_mismatch` («recargue»). Después del corte (la misma regla y el mismo claim previo que una consulta), `readCounterSaleAmounts` lee en paralelo todas las NC (`fetchCreditNotes`) y las filas de la venta; **una NC de Provet de la venta** (por `credit_note_original_invoice`, V8.5; NC de NC no netea) ⇒ 409 `counter_sale_has_credit_note`, **también con `netConfirmed`** (no hay camino de confirmación ni de reversión para una venta); `total_with_vat` ausente ⇒ 409 `provet_total_missing`. Total del payload, unión de líneas con filas (10.25), ítems, forma de pago, claim, historial, marca, reconciliación y Siigo: el mismo código que una consulta. Mensajes con `emissionSubject` («la consulta #…» / «la venta de mostrador <número>») y `heldNoun` para la cola del texto («la factura no quedó bloqueada»). Cliente: `emissionBody` envía el `null` de la fila (D-2); en blanco o ausente no envía nada.
- **Tests (RED visto: 5 archivos, 31 fallos):** `counterSaleEmission.test.ts` (15, nuevo), `emissionDocument.test.ts` (+9; el texto de consulta byte a byte), `invoiceRequest.test.ts` (+5), `invoiceEmissionClient.test.ts` (+2), `route.test.ts` (+13 × 2 modos de auditoría: emite leyendo por id y nunca por consulta; NC por factura bloquea con y sin `netConfirmed`; NC de otra factura no; factura de consulta enviada como venta, otro número, id no numérico y 404 ⇒ 409 sin claim; no finalizada; corte con texto de venta; total distinto ⇒ 400 aunque `netConfirmed`; sin total; una consulta nunca se lee como venta). `provetToSiigo.contado.golden.test.ts` y el golden de contado de la ruta **sin editar** y verdes.
- **Gates:** `tsc` ✔ · `vitest` con `TEST_PG_URL` (Postgres 16 local) **289 archivos, 6808 ✔, 0 omitidos** · `env -u NODE_ENV npx next build` ✔.
- **`/code-review high`:** 7 hallazgos. Corregidos: textos «la consulta no quedó bloqueada» en la venta (corte, demasiadas FV); cola del texto atada a un prefijo (ahora `heldNoun` junto a `emissionSubject`); logs con «consulta null»; id no numérico ⇒ 502 (ahora 409 antes de leer Provet); `consultationId` en blanco en el cliente. Sin cambio (otra tarea): **(1)** la cola marca `hasCreditNote: false` en las ventas (V1.3), así que una venta con NC sale en «Listas» y el servidor la rechaza (falla cerrado; V8.6/V1.7); **(2)** `observations` en Siigo sigue con el prefijo «Consulta Provet #<número>» en una venta (V2.4 lo dejó; cambiarlo exige que `resolveMarker` siga leyendo el viejo).
- **Compuerta de evidencia (venta con NC de Provet ⇒ no emitir, plan §2):** (1) documentado: el enlace `credit_note_original_invoice` está en las 45 claves de `/invoice/` [MEDIDO §2.15]; (2) nativo: sí, ese campo (obligatorio en una NC desde V8.2) y `countersale` (V1.1); no se arma un sustituto; (3) posible en los datos: sí, 23 de 70 NC son de venta de mostrador [M10], 4 parciales [H-17a]; (4) radio si dispara mal: una venta legítima no se emite (p. ej. con una NC anulada en Provet, no medida) y sale el 409 en español con los #id de las NC; 0 claim, 0 POST; se factura a mano. **Clase de documento (D-3):** (1) decisión D-3 aprobada; (2) nativo: `countersale`, `consultation`, `invoice_number` del mismo `GET /invoice/{id}/`; (3) posible: una pestaña con la cola vieja o un POST directo; (4) radio: 409 «recargue», nada bloqueado.
- **`wc -l` antes → después:** `invoices/route.ts` 1153 → 1147 · `emissionDocument.ts` 54 → 82 · `invoiceEmissionClient.ts` 129 → 130 · `consultationInvoiceTotal.ts` 139 → 139 · `invoiceCreditNote.ts` 91 → 91 · `provetApi.ts` 783 → 783 · nuevo `counterSaleEmission.ts` 96.
- **No cambia:** payload de contado, claims y su máquina, la app no escribe en Provet (solo GET), sin DDL, sin ID de Siigo en código, sin dato nuevo en pantalla (sin refresco nuevo).
- **Pendiente para Jean:** ninguna acción manual. Antes de mergear: V1.7 (aceptación con las 6 ventas reales) y que la cola no ofrezca «Facturar» en una venta con NC.

#### V8.8 ✅ (2026-11-20) — Pruebas con las formas medidas de NC (H-17)
- **Qué:** sin cambio de código. Nuevo `src/test/ventasNotasCreditoFormasMedidas.test.ts` (129 líneas, 11 tests) que recorre la cadena pura (cola de devoluciones → reversa total por factura → bloqueo «tiene NC real de Provet») con cuatro formas: NC de consulta (total), NC total de venta de mostrador, NC parcial de venta (1 fila, `credited_invoicerow`) y NC de NC (manual, Q7). Montos: valores de prueba (los reales no están en el repo).
- **Cubre:** con factura de la app ⇒ `full_reversal` (consulta y venta, clave = número de factura, `consultationId` null en venta) o `ready` (parcial); sin factura en la app ⇒ la total no es ítem y la parcial es `needs_invoice`; una venta con NC de Provet no se puede emitir (`InvoiceHasCreditNoteError`), también con la NC de NC; la NC de NC no se lista ni netea; fila de NC sin `credited_invoicerow` ⇒ `invalid`.
- **RED:** no hay (la lógica precede a la tarea). Validado por mutación: la cola dejando pasar la NC de NC ⇒ falla; quitar la guarda `positive_credit_note` ⇒ falla; revertidas.
- **Gates:** `tsc` ✔ · `vitest` 279 archivos, 6640 ✔, 201 omitidos (`.pg`) · `env -u NODE_ENV npx next build` ✔.
- **Hallazgo cerrado (medido por Jean con `scripts/medir-nc-parcial.ts`, 2026-11-20):** la NC parcial 22379 no tenía un `sum_total` positivo: es una **NC de $0** (cabecera 0, una fila con cantidad -1 y `sum_total` 0, `credited_invoicerow` válido contra una fila de $135.000 de la original 19765). La guarda `zero_line` la rechaza en voz alta: correcto, **no se cambia ninguna guarda**. Las otras 3 (18383, 19760, 25977): fila y cabecera negativas, el enlace apunta a una fila de la original, el monto no la excede y Σ filas = cabecera. Acción de la clínica: revisar en Provet por qué se creó una NC en $0 (la venta 19765 queda bloqueada para emitir mientras exista, lado seguro).

#### V8.7 ✅ (2026-11-20) — NC de una NC: manual, fuera de la app (Q7)
- **Qué:** sin cambio de código. La exclusión ya existía: `creditNoteToAnalyse` (V8.3) descarta la NC cuya original es otra NC **antes** de leer `/invoicerow/`, `POST /api/partial-credit-notes` (V8.4) responde 409 `credit_note_invalid` sin claim ni POST a Siigo, y `findFullReversalOfInvoice` solo suma las NC enlazadas a la factura. V8.7 fija ese contrato con las formas de H-17b.
- **Tests:** nuevo `src/mappers/creditNoteOfCreditNote.test.ts` (9): exclusión sin filas, con y sin `original_consultation` (no medido); consulta y venta de mostrador: solo la NC original queda, `ready` y sin netear; cadena NC→NC→NC; NC deshecha ya `resolved` no reaparece; la NC de NC no cuenta en `findFullReversalOfInvoice` ni en `findFullReversal` por consulta. `credit-note-queue/route.test.ts` (+1): la NC de NC no sale en la respuesta, 0 lecturas por id y su id no va en `invoice__in`. La emisión (409) ya la cubría `partial-credit-notes/route.test.ts:299`.
- **RED:** no hay (la lógica precede a la tarea). Validado por mutación: la cola conservando la NC de NC como «inválida» ⇒ 7 fallos en unit y 1 en la ruta; revertida.
- **Compuerta de evidencia:** (1) documentado: Q7 de Jean («manual, fuera de la app»); el enlace `credit_note_original_invoice` está en 70/70 NC [M10]; (2) nativo: sí, ese campo y `credit_note`; (3) posible en los datos: sí, 5 de 70 NC [H-17b]; (4) radio si dispara mal: una NC legítima no aparece en la cola de devoluciones; solo dispara si la original es `credit_note: true`, y la NC que deshace sigue visible.
- **Gates:** `tsc` ✔ · `vitest` 278 archivos, 6629 ✔, 201 omitidos (`.pg`) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l`:** `creditNoteQueue.ts` 229 → 229 (no se tocó); nuevo test 106.
- **Observación (no medido, fuera de alcance):** si una NC de NC trajera `original_consultation`, la cola de consultas marcaría `hasCreditNote` por consulta (lado seguro: bloquea, no emite). Lo confirma V8.8 o una medición.

#### V8.6 ✅ (2026-11-20) — «Anular» y devoluciones con número de factura y «Venta de mostrador»
- **Qué:** nuevo `src/mappers/creditNoteOriginView.ts` (puro): número de la factura original + tipo («Consulta» / «Venta de mostrador», de `originKind`, nunca del número) + frase («factura 1126…»); una fila vieja sin clave conserva «consulta #id»; sin original resuelta, «—». Nuevo `CreditNoteOriginCell.tsx`. `CreditNoteQueuePanel`: columna «Factura original» (antes «Consulta #id», que era `null` en ventas). `PartialCreditNoteDrawer`: título por número de factura y fila «Origen» con el tipo. `CreditNoteModal` («Anular»): prop `kind`; la consecuencia dice «la venta vuelve a la cola» solo si la fila en vivo es venta, «la consulta» si es consulta (sin dato no se afirma venta). `page.tsx`: el contexto de la cola y el cliente del cajón buscan por `documentKey` (antes por `consultationId`, que es `null` en ventas) y pasa `kind` al modal.
- **Refresco:** sin dato nuevo en pantalla; el tipo sale de `rows` (poller de la cola, 20 s) y de `cnQueue` (su refresco actual).
- **Tests:** `creditNoteOriginView.test.ts` (4, nuevo), `CreditNoteQueuePanel.test.ts` (+2: venta y consulta con clave), `CreditNoteModal.test.ts` (+2 y 1 actualizado: título por número). RED confirmado antes del código.
- **Gates:** `tsc` ✔ · `vitest` 277 archivos, 6619 ✔, 201 omitidos (`.pg`) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `CreditNoteQueuePanel.tsx` 207 → 207; `PartialCreditNoteDrawer.tsx` 156 → 156; `CreditNoteModal.tsx` 127 → 129 (<150); nuevos `CreditNoteOriginCell.tsx` 14, `creditNoteOriginView.ts` 25.
- **No tocado:** `InvoiceHistory.tsx` (la tabla ya muestra el número; el tipo no está en la fila del historial, no se infiere). Sin guard nuevo.

#### V8.5 ✅ (2026-11-20) — «esta factura tiene una NC real de Provet», por factura
- **Qué:** nuevo `src/mappers/invoiceCreditNote.ts` (puro, O(n)): `invoiceCreditNotes(original, invoices)` devuelve las NC (`credit_note === true`) cuyo `credit_note_original_invoice` nombra la factura (dedupe, en orden) y, aparte, la cadena de NC de NC que las revierten (seguida hasta el final, sin ciclos); `hasRealCreditNoteOfInvoice`; `assertNoCreditNoteOfInvoice` + `InvoiceHasCreditNoteError` (español, con el número de factura y los #id de las NC) para que **V1.5** no emita una venta con NC; `CreditNoteAsOriginalError` si se pregunta por una NC como original (V8.7). **NC de NC no netea** (H-17b, Q7 «manual»): la factura sigue «con NC» y el mensaje lo manda a resolver a mano. El estado de la NC no se lee (igual que `hasRealCreditNote`): una NC anulada no está medida y bloquear es el lado seguro.
- **Sin cambio de código:** `consultationInvoiceTotal.ts` (139 → 139; la emisión de consultas conserva su unión por `original_consultation`). `AnnulmentBlockedByCreditNoteError` ya es por factura: busca `credit_note_claims` por `siigo_invoice_id` (`invoiceClaims.test.ts:348`; el `.pg` de V8.4 lo fija para una venta de mostrador). Nadie llama aún al mapeador nuevo: lo conecta V1.5.
- **Compuerta de evidencia (plan §2):** (1) documentado: el enlace `credit_note_original_invoice` está en las 45 claves de `/invoice/` [MEDIDO §2.15]; (2) nativo: sí, ese campo (requerido en NC desde V8.2); (3) posible en los datos: sí, 23 de 70 NC son de venta de mostrador [M10], 4 parciales con 1 fila cada una [H-17a]; (4) radio si dispara mal: bloquea la emisión de una venta legítima (p. ej. NC anulada en Provet) con mensaje en español; 0 claim, 0 POST; revisión manual.
- **Tests:** `invoiceCreditNote.test.ts` (13, nuevo): sin NC; NC de venta por enlace; parciales con dedupe; el signo no decide (22379); factura de consulta por enlace, no por `original_consultation`; enlace con id suelto o sin barra; NC de NC no cuenta ni netea; cadena completa; NC como original ⇒ error con nombre; mensaje con número, #id y «a mano»; sin `invoice_number` ⇒ «Provet #id». RED visto (módulo inexistente; luego 1 fallo de la cadena antes de su arreglo).
- **Gates:** `tsc` ✔ · `vitest` 274 archivos, 6553 ✔, 201 omitidos (`.pg` sin `TEST_PG_URL`; V8.5 no tiene `.pg`) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `consultationInvoiceTotal.ts` 139 → 139; nuevo `invoiceCreditNote.ts` 91; nuevo test 129.
- **`/code-review high`:** 5 hallazgos. Corregidos: error sin nombre (ahora `CreditNoteAsOriginalError`, para un 409); cadena de NC de NC de un solo nivel. Sin cambio: NC anulada cuenta (no medida; documentado); unión por el último segmento de la URL (preexistente, falla cerrado); cobertura de «Anular» ya existe en unit.
- **No cambia:** emisión, payload de contado, claims, la app no escribe en Provet, sin DDL, sin dato nuevo en pantalla.
- **Pendiente para Jean:** ninguna acción manual. La rama sigue sin mergearse hasta V1.5.

#### V8.4 ✅ (2026-11-20) — claim de NC con la clave de la factura original; NC parcial y reversión total por factura
- **Qué:** `analyzeProvetCreditNote` (`partialCreditNote.ts`) ya no exige `original_consultation`: analiza la NC contra la original que le da quien llama (la que nombra `credit_note_original_invoice`); `consultationId` sale de la **original** (nulo en una venta de mostrador); se quita el código `no_consultation`; los mensajes nombran la factura, no la consulta. La reversión total §8.2 se mueve a `src/mappers/creditNoteReversal.ts` (nuevo, 72): `findFullReversalOfInvoice` (NC por su enlace; la NC de NC nunca cuenta) y `findFullReversal` por consulta con el **mismo contrato** (emisión y cola de consultas sin cambio de comportamiento). `invoiceIdOf` pasa a `creditNoteOriginal.ts` (sin ciclo de imports). Ruta `partial-credit-notes`: la original se lee por id del enlace (`fetchInvoicesByIdOneByOne`, V8.3), se resuelve con `resolveCreditNoteOriginal` (no leída, no finalizada, sin número, NC de NC ⇒ 409 `credit_note_invalid`, 0 claim, 0 POST; enlace con id no numérico ⇒ 409, no 502) y **claim, historial y auditoría llevan el número de la original** (antes el id de consulta ⇒ `no_invoice` desde V2.3). Cola de NC: §8.2 por factura (`findFullReversalOfInvoice`), y la ruta junta las NC hermanas por original, no por consulta. `creditNoteClaims.ts`: el campo `consultationId` (columna `original_consultation_id`, sin renombrar) documentado como la clave; mensajes de precondición «la factura <número>».
- **Tests:** `creditNoteReversal.test.ts` (6, nuevo), `partialCreditNote.test.ts` (+3 V8.4, −1 `no_consultation`), `creditNoteQueue.test.ts` (+4: venta parcial `ready`, §8.2 por venta, suma de parciales, fila de otra factura ⇒ inválida; reemplaza «until V8.4… invalid»), `partial-credit-notes/route.test.ts` (+4; fixtures con número y enlace reales; inquilino falso responde `GET /invoice/{id}/`), `.pg` `credit-notes/route.concurrency.pg.test.ts` (mundo con clave de 11 dígitos; +3: 2 y 5 PC sobre la NC parcial de una **venta de mostrador** ⇒ 1 NC en Siigo, claim e historial con el número, «Anular» luego bloqueado; claim de factura bajo el id de consulta ⇒ `credit_note_precondition`, 0 POST). RED visto: 4 en la cola, 3 en el mapeador, toda la ruta y 15 del `.pg` antes del código.
- **Gates:** `tsc` ✔ · `vitest` con `TEST_PG_URL` (Postgres 16 local) 287 archivos, 6741 ✔, 0 omitidos · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `partialCreditNote.ts` 367 → 324; `creditNoteClaims.ts` 546 → 546; `creditNoteQueue.ts` 232 → 229; `provetToQueue.ts` 268 → 268; `invoices/route.ts` 1153 → 1153; `creditNoteOriginal.ts` 123 → 125; nuevo `creditNoteReversal.ts` 72; `partial-credit-notes/route.ts` (`src/app`) 342 → 355.
- **`/code-review high`:** 5 hallazgos. Corregidos: enlace no numérico salía 502 (ahora 409 en español); mensaje `invoice_mismatch` confuso. Sin cambio: la original debe estar Finalized (una factura emitida por la app solo sale del estado 3 si se anula, y anulada se rechaza bien). **Abiertos para otras tareas:** (a) la NC parcial medida **22379** (H-17: `sum_total` no negativo) la rechaza en voz alta el guard de signo (`positive_credit_note`/`zero_line`) — medir su `sum_total` exacto y decidir en **V8.8**; (b) `InvoiceClaimsPanel` muestra «consulta #<número>» para el claim de NC — texto de **V8.6**.
- **No cambia:** emisión de facturas (`invoices/route.ts` solo cambia la ruta de un import), payload de contado, claims de factura, la app no escribe en Provet, sin DDL.
- **Refresco:** sin dato nuevo en pantalla (la cola de NC mantiene su refresco).
- **Pendiente para Jean:** ninguna acción manual. La rama sigue sin mergearse hasta V8.5/V1.5.

#### V8.3 ✅ (2026-11-20) — NC → factura original por `credit_note_original_invoice` (**no mergear hasta V8.4**)
- **Decisión de Jean en esta sesión (opción A):** las originales de venta de mostrador no salen con ningún filtro medido (`/invoice/?id__in` nunca se midió; `credit_note_original_invoice__in` se ignora, EVIDENCIA §2.14), así que se leen una a una por `GET /invoice/{id}/` (la vía de V8.1).
- **Qué:** `src/mappers/creditNoteOriginal.ts` (nuevo, 123 líneas, puro): `resolveCreditNoteOriginal` une la NC con su original por el id del enlace y **clasifica por la original**: `consultation` (número de factura + id de consulta), `counter_sale` (número, consulta nula), `credit_note` (NC de NC, Q7) o `unresolved` (enlace ausente, original no leída, no finalizada, sin número de 11 dígitos, ni consulta ni venta, o ambas) con mensaje en español; `creditNoteInScope` (qué NC necesitan su original antes de leer nada), `missingOriginalIds`, `creditNoteDate` (movida de la cola), `originLabel` / `outsideAppMessage` (textos de consulta byte a byte; venta = «la venta de mostrador <número>»). `creditNoteQueue.ts`: `creditNoteToAnalyse` reemplaza a `creditNoteConsultationToAnalyse`; el claim de la factura se busca por el **número de la original** (la clave desde V2.3; antes buscaba por id de consulta y daba «Facture primero…» con la factura emitida); la NC de NC no entra a la cola; una original no leída sale `invalid` (nunca se descarta); el ítem gana `documentKey` y `originKind`, y `consultationId` pasa a nullable (`creditNoteQueueView.ts` igual). `src/services/provetRequest.ts` (nuevo, 149): el GET de Provet (timeout, 429, métricas) **movido sin cambios** de `provetApi.ts` para compartirlo; `src/services/provetInvoiceDetail.ts` (nuevo, 63): `fetchInvoicesByIdOneByOne` (ids numéricos, dedupe, 404 ⇒ ausente, otro error o id distinto ⇒ falla toda la lectura, **tope 10** ⇒ `original_invoice_reads_too_many`). Ruta `credit-note-queue`: originales = NC ∪ `consultation__in` (con `original_consultation` solo como **pista de lectura**) ∪ por id lo que falte; filas solo de lo que la cola puede listar (Corte C). `creditNoteQueueCache` gana `originals` (30 s).
- **Alcance de las NC viejas (`creditNoteInScope`):** fuera del análisis una NC anterior a la ventana **y** a la fecha de inicio de la app (la app no emite una factura finalizada antes del inicio, `before_billing_start`, y una NC es posterior a su original). Sin fecha de inicio guardada decide solo la ventana (producción no emite sin ella, `billing_start_missing`). Cambio frente a hoy: en sandbox sin fecha de inicio, una NC vieja de una factura emitida en sandbox ya no se lista.
- **Intermedio, a propósito:** `analyzeProvetCreditNote` y `findFullReversal` siguen exigiendo `original_consultation` (V8.4 los pasa a «por factura»): **una NC de venta de mostrador sale `invalid` en voz alta** («no trae original_consultation»), nunca se descarta ni se emite. El panel (`CreditNoteQueuePanel.tsx`) aún escribe «Consulta #» (V8.6).
- **Tests:** `creditNoteOriginal.test.ts` (22), `provetInvoiceDetail.test.ts` (9), `creditNoteQueue.test.ts` (+9 V8.3; fixtures con el enlace real y la clave), `route.test.ts` (+3 V8.3; el inquilino falso responde `GET /invoice/{id}/`). RED visto: 2 archivos sin módulo y 15 fallos en la cola antes del código.
- **Gates:** `tsc` ✔, `vitest` 6520 ✔ (198 omitidos: `.pg` sin Postgres), `next build` ✔.
- **`wc -l` antes → después:** `creditNoteQueue.ts` 237 → 232; `provetApi.ts` 783 → 661; `creditNoteQueueView.ts` 133 → 135; `creditNoteQueueCache.ts` 41 → 45; `route.ts` (credit-note-queue, `src/app`) 106 → 119; nuevos: `creditNoteOriginal.ts` 123, `provetRequest.ts` 149, `provetInvoiceDetail.ts` 63.
- **Evidence gate (alcance y tope):** (1) ¿Documentado? El enlace `credit_note_original_invoice` es campo nativo [MEDIDO §2.15, 70/70]; la guía no documenta filtro por id en `/invoice/` (§1.2), por eso la lectura de detalle. (2) ¿Nativo? Sí: el enlace y `GET /invoice/{id}/`; no se reimplementa nada. (3) ¿Posible en los datos? Sí: 23 de 70 NC son de venta y ninguna trae `original_consultation` (H-14). (4) Radio si dispara mal: el alcance deja fuera una NC anterior a la ventana y al inicio (si alguien adelanta la fecha de inicio después de emitir, una NC vieja de esa factura dejaría de verse: no adelantarla); el tope deja la cola de notas crédito en 502 en español (nada se emite) si hay más de 10 originales de venta por leer a la vez.
- **Riesgo abierto:** las NC de venta con fecha ≥ inicio que nunca se resuelven (venta no emitida por la app, o anterior al inicio) se leen por id en cada lectura (30 s) y se acumulan; al pasar de 10 la cola de NC falla en voz alta. Salidas posibles (fuera de V8.3): medir `/invoice/?id__in`, o guardar el id de Provet en el claim (DDL).
- **Refresco:** sin dato nuevo en pantalla (la cola de NC mantiene su refresco actual; Provet compartido 30 s).
- **Pendiente para Jean:** ninguna acción manual. La rama sigue sin mergearse hasta V8.4.

#### V8.2 ✅ (2026-11-20) — `credit_note_original_invoice` en `provetInvoiceRawSchema`
- **Qué:** campo `credit_note_original_invoice` (`z.string().trim().nullish().catch(null)`) más un `.superRefine`: **si `credit_note` es true y el enlace falta, es vacío o no es texto, la página de Provet falla en voz alta** (`parse_failed`, sin `null` silencioso). En una factura ordinaria es opcional. Sigue `.passthrough()`. Medido: el enlace viene en 70/70 NC (H-14).
- **Tests:** `provetApi.test.ts` +6 casos «V8.2» (RED visto: 7 fallos antes del código). Fixtures de NC en 9 archivos de test ganan el enlace (las NC sintéticas sin él ya no son válidas por diseño).
- **Gates:** `tsc` limpio, `vitest` 6478 ✔ / 198 `.pg` omitidos, `next build` ✔. `src/schemas/provetApi.ts` 260→276 (esquema, fuera del límite de 150).
- **Evidence gate (guard nuevo):** (1) ¿Documentado? Sí: el enlace es campo nativo de `/invoice/` [MEDIDO §2.15]. (2) ¿Campo nativo? Sí, no se reimplementa. (3) ¿Posible en los datos? 70/70 NC lo traen en producción. (4) Radio de daño: si Provet mandara una NC sin enlace, **toda** la página de `/invoice/` falla (cola, devoluciones) en español y sin emitir nada; no bloquea ninguna emisión por sí mismo.
- **Refresco:** sin dato nuevo en pantalla.

#### V1.6 ✅ (2026-11-20) — etiqueta «Venta de mostrador» / «Consulta»
- **Qué:** `queueRowKind` y `QueueDocLabel` en `QueueCells.tsx`: `consultationId === null` ⇒ «Venta de mostrador» (D-2); con id o sin el campo (fila en caché) ⇒ «Consulta». La tabla pone el tipo bajo el número (M-3), la tarjeta del celular lo antepone a la línea de cliente, y `ConsultationReadOnlySummary` lo muestra junto a la fecha; el paciente «—» no se imprime en el resumen.
- **Tests:** `QueueCells.kind.test.ts` (3; RED visto antes del código). **Gates:** `tsc` limpio, `vitest` 6468 ✔ / 198 `.pg` omitidos, `next build` ✔.
- **Archivos:** `QueueCells.tsx` 94→114, `ConsultationReadOnlySummary.tsx` 93→93, `ConsultationQueue.tsx` 401→401 (delta 0; ya estaba bajo los 406 del plan). Solo presentación: sin emisión, claims ni API.
- **Refresco:** sin dato nuevo; el tipo sale de la fila que ya trae el poller de 20 s y `queue-state` (V1.4). Evidence gate: no aplica (no es un guard).

#### V1.4 ✅ (2026-11-20) — la cola junta consultas y ventas de mostrador
- **Qué:** `GET /api/consultations` (`fetchQueue`) lee `fetchCounterSales` (V1.2) dentro del mismo `Promise.all` (un fallo de la lectura de ventas falla el poll: 502, nunca una cola sin ventas ni promesa sin manejar) y concatena `buildCounterSaleQueue` (V1.3) tras las filas de consultas. Todo cae en el mismo `queueReadCache` (30 s): corte, estado de cola (`crossQueueState`, `queueCutoffFacts`) y coincidencia con Siigo corren por fila sobre la lista unida. `meta.provetConsultations` sigue contando solo consultas.
- **Refresco:** el poller de 20 s y `queue-state` (sin proveedor nuevo). Una venta sin fecha válida ⇒ 502 en voz alta, nunca «ahora».
- **Tests:** `route.countersales.test.ts` (6; RED confirmado: 6 fallan sin el cambio). `route.test.ts` y `route.tenant.test.ts`: la lectura de ventas se simula vacía / el Provet falso honra `countersale__is` (MEDIDO H-2); sus aserciones de consultas no cambian.
- **Gates:** `tsc` limpio · `vitest` 269 archivos / 6465 pasan (198 omitidos: `.pg`) · `next build` OK.
- **`wc -l`:** `src/app/api/consultations/route.ts` 248 → 254 (`src/app` fuera del límite de 150; +2 imports, +4 de lógica).
- **Carga:** +2 llamadas a `/invoice/` y 1 lote de `/invoicerow/` por fan-out (como máximo 2/min por instancia, TTL 30 s); VZ.1 lo mide.
- **Evidence gate:** no es guard de emisión (lectura). Sin guard de ids duplicados: una venta trae `consultation: null` (H-2, 47/47), así que no puede repetir la clave de una consulta (punto 3 sin caso medido ⇒ no se escribe).

#### V1.3 ✅ (2026-11-20) — venta de mostrador → fila de cola
- **Qué:** mapeador puro nuevo `src/mappers/counterSaleToQueue.ts` (124 líneas): `buildCounterSaleQueue({finalized, drafts, clients, phones, rows})` (la salida de `fetchCounterSales`, V1.2) → `ConsultationQueueRow[]`. Clave `rowKeyFromInvoice` (Finalized ⇒ número de 11 dígitos verbatim, si no `DocumentKeyError`; borrador ⇒ `borrador-<id>`); `consultationId: null`, `invoiceId` de Provet (D-1/D-2). Ítems con `sum_total` **verbatim**, sin descartar ninguna fila ($0 del ítem `504` y negativas se conservan; omitir la de $0 es V6.2); `total = total_with_vat` (falta ⇒ 0 y `detectTotalMismatch` la marca); `fullyReversed` por `detectFullReversal`; `finalizedAt = invoice_date` (F.2); `createdAt` = `invoice_date`, si no `modified`; sin fecha válida ⇒ `CounterSaleMappingError` en español (nunca «ahora»); paciente «—». Cliente con las mismas reglas que una consulta: `provetToQueue.ts` solo exporta `clientName`, `clientDoc`, `pickPhoneNumber`, `queueCustomer`, `inferIdentification` (0 líneas).
- **`hasCreditNote: false` a propósito:** la NC de Provet de una venta se enlaza por `credit_note_original_invoice` (V8.3/V8.5). La emisión de ventas (V1.5) no sale sin V8.5. Aún nadie llama al mapeador (lo conecta V1.4).
- **Pendiente (no inventado):** los montos de las 6 ventas reales ($174.100) siguen fuera del repo. Las fixtures reproducen las formas medidas (H-2, H-3, H-4, H-11) con montos sintéticos; la aceptación con los datos reales es V1.7 cuando Jean los pegue.
- **Refresco:** sin dato nuevo en pantalla (V1.4 lo conecta al poller de 20 s y `queue-state`).
- **Tests:** `counterSaleToQueue.test.ts` (23, por los esquemas Zod reales): clave/estado/fechas, borrador no emitible, número inválido y sin fecha ⇒ error, `sum_total` verbatim (≠ cantidad × precio), filas $0 y negativas conservadas, `total_with_vat` vs `total`, desacuerdo y reverso, unión por factura (con y sin URL), 6 ventas de 1–6 filas, cliente persona/empresa/desconocido, teléfono móvil primario, pureza. RED confirmado (módulo inexistente).
- **Gates:** `tsc` limpio (exit 0) · `vitest` 268 archivos / 6459 pasan (198 omitidos: `.pg`) · `next build` OK.
- **`wc -l` antes → después:** `provetToQueue.ts` 268 → 268 · `counterSaleToQueue.ts` nuevo, 124.
- **Evidence gate:** no es guard de emisión (mapeador de lectura). Los dos `throw` son contrato de entrada: número de 11 dígitos (H-3, 0 repetidos) y fecha (las Finalized llegan por `invoice_date__gte` y los borradores por `modified__gte`, así que por construcción la traen).

#### V1.2 ✅ (2026-11-20) — lectura de ventas de mostrador
- **Qué:** servicio nuevo `src/services/provetCounterSales.ts` (87 líneas): `fetchCounterSales(token, deadline?)` → `{finalized, drafts, clients, phones, rows}`. Finalized: `status__is=3&invoice_date__gte=<windowStart>`; borradores: `status__is=0&modified__gte=<windowStart>`; ambos `countersale__is=true`, re-filtrados en el cliente (venta, no NC, estado) y deduplicados por id. Hijos con los lectores por id de la cola; las filas se filtran por factura. `too_many_pages`, `*_batch_too_large` o un lote hijo fallido ⇒ toda la lectura falla. En `provetApi.ts` solo se añadió `export` a `firstPage` y `toProvetDateParam` (0 líneas).
- **Refresco:** sin dato nuevo en pantalla (lo conecta V1.4 al poller de 20 s).
- **Tests:** `provetCounterSales.test.ts` (10). RED confirmado (módulo inexistente).
- **Gates:** `tsc` limpio · `vitest` 267 archivos / 6436 pasan (198 omitidos) · `next build` OK.
- **`wc -l`:** `provetApi.ts` 783 → 783 · `provetCounterSales.ts` nuevo, 87.
- **Evidence gate:** no hay guard de emisión (solo lectura; filtros medidos H-2 y PV3; la app no escribe en Provet).

#### V1.1 ✅ (2026-11-20) — `countersale` obligatorio en `provetInvoiceRawSchema`
- **Qué:** `countersale: z.boolean()` sin `.catch` ni valor por defecto (`src/schemas/provetApi.ts`, 252 → 260 líneas; archivo de `src/schemas`, fuera del límite de 150). Falta o no booleano (`null`, `"true"`, `1`, `0`, `""`) ⇒ la página de `/invoice/` falla en voz alta (`parse_failed`); `passthrough` intacto. Medido H-2: 159/159 facturas Finalized lo traen.
- **Fixtures existentes:** 40 fixtures de factura cruda en 16 archivos de test (y `pgRouteHarness`/`.pg`) ganan `countersale: false`; ninguna expectativa cambia.
- **Pendiente (no inventado):** los datos de las 6 ventas reales ($174.100) no están en el repo (la salida de `medir-mostrador` queda fuera de git). Se anonimizan en V1.3/V1.7 cuando Jean los pegue.
- **Refresco:** sin dato nuevo en pantalla.
- **Tests:** `provetApi.test.ts` (+8: true/false verbatim, falta ⇒ falla, 5 no booleanos ⇒ falla, passthrough). RED confirmado (6 fallos) antes de implementar.
- **Gates:** `tsc` limpio · `vitest` 6426 ✔ (198 omitidos: `.pg`) · `next build` ok.
- **Evidence gate:** no es guard de emisión (esquema de lectura); fallo en voz alta exigido por el plan y por la «Tolerance contract».

#### V2.7 ✅ (2026-11-20) — historial: venta de mostrador emitida aparece y se anula
- **Qué:** `buildInvoiceHistory` (`invoiceHistory.ts`, 485 → 485 líneas, una línea cambiada): una entrada con snapshot, sin `patientName` y sin fila en vivo muestra paciente «—» (una venta no tiene paciente) en vez de «Paciente desconocido»; sin snapshot sigue «Paciente desconocido». El resto ya cubierto por V2.3: la entrada se guarda con el número de factura (`consultation_id`), se une a la cola por clave (`row.id`) y `POST /api/credit-notes` (H-15) no lee la consulta.
- **Refresco:** sin dato nuevo en pantalla; mismas cargas del historial tras emitir/anular.
- **Tests:** `invoiceHistory.test.ts` (+5: aparece sin fila en cola con «—», entrada vieja sigue «desconocido», paciente guardado gana, unión por clave con fila de venta, anulación conserva la clave y deja la original `Annulled`). RED confirmado (1 fallo) antes de implementar.
- **Gates:** `tsc` limpio; `vitest` 6418 ✔ (198 omitidos: `.pg`); `next build` ok.
- **Evidence gate:** no aplica (presentación; no es guard de emisión). La anulación de ventas sigue en P8 (V8.x).

#### V2.6 ✅ (2026-11-20) — paneles de administración y ayuda sin «consulta #<clave>»
- **Qué:** `documentRefTitle` (nuevo en `documentNumberView.ts`: «Factura 11260004512», «Borrador 8841 de Provet», un id anterior a V2.2 conserva «Consulta #id»). `StalePendingPanel` (2 cabeceras), `AnnulmentDetectorPanel` e `InvoiceClaimsPanel` (cabecera, error de red, confirmación de desbloqueo, casilla «Ya verifiqué… que NO existe una factura emitida para factura …», botón «Desbloquear factura …») usan el número. `releaseConfirmationMessage`: «Busque en Siigo Nube una factura emitida para factura …». Ayuda (`src/content/ayuda.ts` + `docs/ayuda/TEXTOS.md`): «número de factura» en Cola y «busque primero la factura en Siigo Nube» en Emisiones bloqueadas (estado `aprobado` sin cambio; **Jean: revisar estas 2 frases**).
- **No tocado a propósito:** `CreditNoteQueuePanel` («Consulta #…») y la fila «Devolución #… de Provet · consulta #…» de `InvoiceClaimsPanel` muestran el **id real de consulta de Provet** (original de la devolución), no una clave de claim: se migran con V8.3/V8.6. `HistoryRepairPanel.orphanDetail` y `PartialCreditNoteDrawer` (fuera de la fila de V2.6) siguen con «consulta #» y caen en V8.6/V2.7.
- **Refresco:** sin datos nuevos; mismos pollers/cargas de cada panel.
- **Tests:** `documentNumberView.test.ts` (+3), `invoiceClaimsAdmin.test.ts` (+1), `documentRefPanels.test.ts` (nuevo, 3, vigila el fuente de los paneles). RED confirmado (7 fallos) antes de implementar.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 266 archivos / 6413 pasan (198 skipped, sin `.pg`) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `InvoiceClaimsPanel.tsx` 519→519 · `invoiceClaimsAdmin.ts` 488→488 · `StalePendingPanel.tsx` 171→167 · `AnnulmentDetectorPanel.tsx` 159→156 · `documentNumberView.ts` 57→62.
- **Siguiente:** V2.7 (ver plan).

#### V2.5 ✅ (2026-11-20) — número de factura visible + búsqueda por número (cola, cajón, historial, auditoría)
- **Qué:** `src/mappers/documentNumberView.ts` (nuevo, 57 líneas): `documentNumberLabel` (número tal cual, sin «#»; `Borrador N`; `Consulta N · sin factura`), `documentRefText` («factura 11260004512»; un id anterior a V2.2 conserva «consulta #id»), `matchesDocumentSearch` (cliente, documento, paciente y tramo del número, aunque se pegue con «#», puntos o espacios; un texto sin dígitos no coincide con todo) y `normalizeDocumentFilter`. Cola: título «Cola de facturas» (M-4), columna «Factura», número sin «#» en tabla y tarjeta móvil, buscador «Cliente, paciente o n.º de factura» (el selector de `page.tsx` cambia con él), ojo «Ver factura <número>». Cajón «Facturar factura <número>», resumen de solo lectura y anuncio «Emitiendo la factura de <número>». Auditoría: «factura <número>» y filtro «N.º de factura» (acepta «#» y puntos; el API no cambia). Historial: la búsqueda del servidor también mira `consultation_id` (el número de Provet) y el cajón «lo que se envió» dice «Provet <número>».
- **Refresco:** sin datos nuevos del servidor; todo sale de la fila que la cola ya tiene (poller de 20 s) y del historial/auditoría que ya se leen.
- **Tests:** `documentNumberView.test.ts` (14), `auditAdmin.test.ts` (+2), `QuickEditDrawer.test.ts` (+1), `ConsultationQueue.test.ts` (+2 y 2 ajustados al texto nuevo), `QueueRowActions.test.ts` (1 ajustado), `invoiceHistoryRead.test.ts` (literal SQL) y `invoiceHistoryRead.pg.test.ts` (+1, Postgres 16 local). RED confirmado en el módulo nuevo antes de implementar.
- **Gates:** `tsc --noEmit` 0 · `vitest run` con `TEST_PG_URL` 279 archivos, 6.604 tests ✔ · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` antes → después:** `ConsultationQueue.tsx` 406→401, `QuickEditDrawer.tsx` 595→590, `auditAdmin.ts` 197→197, `QueueRowActions.tsx` 126→127, `ConsultationReadOnlySummary.tsx` 92→93, `InvoiceSnapshotDrawer.tsx` 89→90, `invoiceHistoryRead.ts` 247→247.
- **Fuera de alcance (V2.6):** los textos «consulta #» de `StalePendingPanel`, `InvoiceClaimsPanel`, `CreditNoteQueuePanel`, `AnnulmentDetectorPanel` y `src/content`. Mockup `24-cola-ventas.html` ya aprobado (plan, 2026-11-20). Siguiente: **V2.6 (Sonnet)**.

#### V2.4 ✅ (2026-11-20) — sin cambio de código de producción
- **Qué:** confirmado que la marca de emisión y el reconciliador **no dependen del id de consulta**. La marca es `FEV:<Idempotency-Key>` (`emissionMarker.ts`, por intento de emisión, no por documento). El único acople con una clave es el filtro F-14 (`resolveMarker` → `namesAnotherConsultation`), que compara `observations` contra la **clave del claim**: la ruta le pasa `documentKey` (`invoices/route.ts:925,954`) y el reconciliador `claim.identity.consultationId` (`claimReconciler.ts:291`), que desde V2.3 guarda el número de factura. Una venta de mostrador (sin consulta) reconcilia igual. `claimReconciler.ts` no se tocó (la fila decía «solo si hace falta»).
- **Prefijo de `observations`:** queda «Consulta Provet #<número de factura> · FEV:…» (**decisión de Jean en esta sesión**: no cambiar el payload). Impreciso para ventas de mostrador, pero el payload de contado no cambia.
- **Tests:** `src/services/emissionMarkerDocumentKey.test.ts` (nuevo, 10): marca solo de la clave de emisión; misma marca para dos claves de documento; `observations` con la clave verbatim; F-14 con claves de 11 dígitos (propia encontrada, ajena excluida, propia gana a ajena, id de consulta viejo ≠ clave, dos propias ⇒ ambigua, editada a mano cuenta). `claimReconciler.test.ts`: el caso F-14 usa claves de 11 dígitos (0 líneas netas). Son de caracterización: el RED se validó por **mutación** (F-14 ignorando la clave ⇒ 4 fallos; marca dependiente de la clave de documento ⇒ 2 fallos), revertida.
- **Gates:** `tsc` limpio (exit 0) · `vitest` 264 archivos / 6387 pasan (197 skipped) · `next build` OK.
- **`wc -l` antes → después:** `claimReconciler.ts` 731 → 731 · `invoiceReconciliation.ts` 590 → 590 · `invoices/route.ts` 1153 → 1153 · `claimReconciler.test.ts` 994 → 994 · `emissionMarkerDocumentKey.test.ts` nuevo 98.
- **Evidence gate:** no aplica (sin guard nuevo).
- **Pendiente:** la rama sigue sin mergearse hasta V8.4 (V2.3). Jean: ninguna acción manual.

#### V2.3 ✅ (2026-11-20) — **la rama no se mergea hasta V8.4** (ver «Pendiente»)
- **Qué:** la petición de `POST /api/invoices` lleva `documentKey` (número de factura de Provet, 11 dígitos, `documentKeySchema`) + `invoiceId` + `consultationId` (D-1/D-2). Un borrador, `consulta-<id>` o un id de consulta suelto ⇒ 400 antes de leer nada. El servidor relee las facturas de la consulta en Provet y `assertEmissionDocument` (`src/mappers/emissionDocument.ts`, nuevo, 54 líneas) exige que la factura resuelta tenga **ese id, ese número y esa consulta**; si no, 409 `provet_document_mismatch` en español, antes del claim y de Siigo (D-3). Claim, fila del historial, auditoría (`describeInvoiceEmit` y eventos de la ruta), marca en `observations` y reconciliación usan la clave; las lecturas de Provet siguen por consulta. Sin cambiar columnas, sin DDL. Cliente: `QuickEditDetail` lleva `consultationId`/`invoiceId` de la fila (0 líneas netas) y `emissionBody` los envía; si faltan (fila en caché anterior a V2.2) no se envía nada.
- **Desvío de D-3, a propósito:** no se añade un `GET /invoice/{id}/`. Para una fila de consulta, la lectura fresca `consultation__is` ya devuelve el mismo registro de `/invoice/` y se verifican los tres datos contra ella (0 llamadas nuevas; `provetApi.ts` no crece). La lectura por id llega con V1.5 (ventas de mostrador, sin consulta).
- **`observations` en Siigo:** ahora dice `Consulta Provet #<número de factura> · FEV:…`. Es obligatorio: el reconciliador (`resolveMarker` → `namesAnotherConsultation`) compara contra la clave del claim; con el id de consulta habría tomado la factura propia por ajena. El golden de contado de la ruta (`CONTADO_BODY_BEFORE_T6`) **no se editó**: la prueba exige que la única diferencia sea ese id. `provetToSiigo.contado.golden.test.ts` intacto. Cambiar el prefijo («Consulta» → «Factura») queda para V2.4.
- **Tests:** `emissionDocument.test.ts` (11), `invoiceRequest.test.ts` (+12), `route.test.ts` (+6 casos V2.3; fixtures con `DOCUMENT_KEY` y `invoice_number`), `invoiceEmissionClient.test.ts` (golden del cuerpo con los tres campos, +3 sin ids), `auditEvent.test.ts`, `consultationQueue.test.ts` (+1), `route.concurrency.pg.test.ts` (cuerpo con los campos nuevos; ids de 11 dígitos). RED confirmado (5 archivos, 163 fallos) antes de implementar.
- **Gates:** `tsc` limpio (exit 0) · `vitest` 263 archivos / 6377 pasan (197 skipped) · `next build` OK · **`.pg`: 14 archivos / 197 pasan** en Postgres 16.15 local de la sesión (`TEST_PG_URL`).
- **`/code-review high`:** 6 hallazgos, ninguno en el camino de emisión. Fuera del alcance de esta tarea (sus tareas los resuelven): **(1)** la cola de devoluciones (`creditNoteQueue.ts`) y la NC parcial (`acquireCreditNoteClaim`) buscan el claim por id de consulta ⇒ una NC de Provet sobre una factura emitida por la app sale como «Facture primero…» y se rechaza con `no_invoice` (falla en voz alta; no hay segunda emisión porque el claim existe con la clave); **(2)** el detector de anulaciones cruza el historial (clave) con `original_consultation` ⇒ no las ve. Ambos son V8.3/V8.4. Textos «consulta #» con el número (V2.5/V2.6), prefijo de `observations` (V2.4), mensaje genérico si faltan los ids y filtro de auditoría (V2.5): nits.
- **`wc -l` antes → después:** `invoices/route.ts` 1154 → 1153 · `invoiceClaims.ts` 699 → 699 (sin cambios: la clave llega validada por el esquema) · `consultationQueue.ts` 599 → 599 · `auditEvent.ts` 829 → 829 · `invoiceEmissionClient.ts` 126 → 129 · `emissionDocument.ts` nuevo 54.
- **Evidence gate (`provet_document_mismatch`):** 1) D-3 del plan, aprobado por Jean: el servidor no confía en la clave del cliente; 2) nativo: `invoice_number` e id del registro `/invoice/` de Provet, leídos en la misma llamada de hoy; 3) posible en los datos: una fila cacheada en otra pestaña tras una NC + refacturación, o un POST directo con otra clave (H-3: números únicos, 0 repetidos); 4) radio si dispara mal: una factura legítima no sale hasta recargar la cola; nada queda bloqueado (antes del claim) y el mensaje lo dice.
- **Pendiente:** no mergear hasta V8.4 (hallazgo 1). Jean: ninguna acción manual en esta tarea.


#### V2.2 ✅ (2026-11-20) — **la rama no se mergea hasta V2.3**
- **Qué:** la fila de consulta de la cola lleva como `id` el **número de su factura Finalized** (D-1) y, aparte, `consultationId` e `invoiceId` de Provet (D-2). `src/mappers/queueRowKey.ts` (nuevo, 78 líneas): `invoicesByConsultation` (índice O(n)) y `consultationRowRef`: una Finalized ⇒ número verbatim; una sola no finalizada (Draft/Sent/Open/Invoicing) ⇒ `borrador-<id de factura>`; ninguna o 2+ no finalizadas ⇒ `consulta-<id>` (D-1b, decisión de Jean en esta sesión); Voided y NC no cuentan; **2+ Finalized ⇒ `DocumentKeyError`** con los dos números (no elige una). `documentKey.ts`: `consultationKey`/`consultationKeySchema` dentro de `queueRowKeySchema`; `assertEmittableKey` la rechaza. `provetToQueue.ts`: usa el índice (la cabecera sigue siendo «la última gana», sin cambio de total ni estado) y la ref. `routeErrors.ts`: un `DocumentKeyError` llega a la UI con su texto en español (antes habría sido el genérico «Error inesperado al consultar Provet»).
- **Estado intermedio, a propósito (Jean, esta sesión):** el cliente sigue mandando `row.id` como `consultationId`; hasta V2.3 «Facturar» falla en voz alta (el servidor no encuentra factura para esa «consulta», antes de cualquier claim o POST a Siigo). Los claims, bloqueos y el cruce de la cola ya usan la clave nueva de forma consistente.
- **Tests:** `queueRowKey.test.ts` (17), `documentKey.test.ts` (+8: `consultationKey`), `provetToQueue.test.ts` (+3), `routeErrors.test.ts` (+1). RED confirmado antes de implementar. Fixtures con ids no numéricos (`C-1`, `INV-1`) pasados a ids de Provet reales (numéricos, número de 11 dígitos) en `provetToQueue.test.ts`, `payloadLineBinding.contract.test.ts`, `consultationQueue.test.ts`, `route.tenant.test.ts` (expectativas de `id` con la clave nueva).
- **Gates:** `tsc` limpio (exit 0) · `vitest` 262 archivos / 6338 pasan (197 skipped) · `next build` OK.
- **`wc -l` antes → después:** `provetToQueue.ts` 271 → 268 · `consultationQueue.ts` 599 → 599 · `documentKey.ts` 109 → 131 · `routeErrors.ts` 27 → 34 · `queueRowKey.ts` nuevo 78.
- **Evidence gate (2+ Finalized ⇒ error):** 1) la guía de Provet describe «NC y volver a facturar», pero no dos Finalized para una consulta; 2) nativo: `consultation.invoice` / `credit_note_original_invoice`, no usados aquí para no elegir; 3) **no posible en los datos medidos** (V2.1/M11: 0 en 117 + 42 consultas) ⇒ no hay guard con bloqueo por fila, solo la clave que se niega a elegir; 4) radio si pasa: la cola entera responde 502 con el mensaje que nombra la consulta y los dos números, hasta corregirlo en Provet; nada se emite.
- **Pendiente detectado, fuera del alcance:** la cabecera (`total`, estado) sigue tomando la última factura de la consulta, incluida una Voided; la clave ignora las Voided. Con una Voided después de la Finalized, la fila muestra el número de la Finalized pero estado «pendiente». 0 casos medidos; el servidor ya rechaza 2+ facturas (`AmbiguousConsultationInvoiceError`).

#### V0.3 ✅ (2026-11-20)
- **Qué:** mockup `docs/ui/mockups/24-cola-ventas.html` (V-01…V-07), **aprobado por Jean el 2026-11-20**: barra Listas por facturar · Falta mapear · Todas · Otras ▾ (Sin finalizar, Ya facturadas en Siigo, Anterior al inicio, Sin cobro, Descartadas); columna «Factura» con número de Provet y tipo (Consulta / Venta de mostrador); paciente «—» en ventas; «Ya está en Siigo» en todas las filas de Listas con confirmación en línea; «Otras» solo con el ojo; el ojo con «Por qué no está en Listas» y «Volver a la lista» en Descartadas.
- **Decisiones de Jean (M-1…M-4, plan §6):** «Listas por facturar»; **sin ojo en «Listas»** (solo en «Otras»); tipo en las dos clases; panel «Cola de facturas».
- **Gates:** solo documentación (HTML de mockup y plan); sin código, tsc/vitest/build no cambian.
- **Desbloquea:** V1.6, V2.5, V3.4, V4.2, V5.2, V5.2b, V6.3, V8.6 (cada una con sus otras dependencias).

#### V0.1 ✅ (2026-11-20)
- **Qué:** `src/mappers/documentKey.ts` (nuevo, 109 líneas), D-1/D-2 de `docs/PLAN_VENTAS_MOSTRADOR.md`: `documentKeySchema` (`invoice_number` de 11 dígitos ASCII, marcado con `.brand`, un número JS se rechaza porque perdería ceros), `draftKey`/`draftKeySchema` (`borrador-<id de factura de Provet>`), `queueRowKeySchema`, `parseDocumentKey`, `rowKeyFromInvoice` (Finalized ⇒ número verbatim o `DocumentKeyError`; borrador (0) ⇒ `borrador-<id>`; Sent/Open/Invoicing/Voided ⇒ error) y `assertEmittableKey` (un borrador o un id de consulta no pasan a claims ni emisión). Puro, sin recortes ni respaldo al id de consulta. Aún no lo usa nadie (V1.3, V2.2, V2.3).
- **Tests:** `src/mappers/documentKey.test.ts` (39): 11 dígitos; rechaza id de consulta (5–6 dígitos), 10/12 dígitos, espacios, prefijo, guion, dígitos no ASCII, número JS; borrador bien y mal formado; estados. RED confirmado (módulo inexistente) antes de implementar.
- **Fuera del alcance, necesario para el gate:** `tsc` ya fallaba en la base por `scripts/medir-frecuencia-nc.ts` (único script sin `import`/`export`, sus globales chocaban). Se le añadió `export {};` (1 línea); el script corre igual con `tsx`.
- **Gates:** `tsc` limpio (exit 0) · `vitest` 261 archivos / 6309 pasan (197 skipped) · `next build` OK.
- **`wc -l` antes → después:** ningún archivo de §8 tocado (`provetToQueue.ts` 271, `invoices/route.ts` 1154, etc. sin cambios).
- **Evidence gate:** no aplica (no es guard de emisión; tipo y validación de clave, aún sin uso).

### Resolved — Plan EM

#### EM3 ✅ (2026-11-19)
- **Qué:** cierre del plan EM. Solo documentación: `docs/PLAN_EMISOR_AVATAR.md` (EM3 ✅ en «Estado de ejecución») y este bloque. El README no cita la columna «Emitida por» ni la chapa, así que no cambia. La ayuda no cambia. Sin código, sin DDL, sin tocar emisión.
- **Gates:** `tsc` limpio (exit 0) · `vitest` 255 archivos / 6181 pasan (197 skipped) · `next build` OK (exit 0).
- **`wc -l` antes → después:** sin archivos de código tocados.
- **Evidence gate:** no aplica (no es guard).
- **Pendiente de Jean (no bloquea el cierre):** probar la chapa en el Historial y el cajón con una cuenta real; revisar `docs/README.md` línea 41, que aún dice «borrador 2026-11-19, pendiente de Jean» para el plan EM (ya aprobado).

#### EM2 ✅ (2026-11-19)
- **Qué:** `src/mappers/staffBadge.ts` (nuevo, 64 líneas): `staffBadge(name)` → `{initials, tone}` o `null`; iniciales de las 2 primeras palabras (tilde conservada, emoji se salta, vacío/solo emoji ⇒ `null`); tono = FNV-1a del nombre normalizado (sin tildes, minúsculas, espacios colapsados) mod 6; `STAFF_TONES` (6 tonos del mockup 22) y `contrastRatio`. `src/components/StaffBadge.tsx` (nuevo, 27 líneas): `StaffName` pinta chapa `rounded-md` 24/20 px + nombre siempre al lado; sin nombre ⇒ «—». Usado en Historial (columnas, notas con prefijo) y cajón (`… por {chapa} nombre`). Servidor y emisión intactos; sin DDL.
- **Tests:** `staffBadge.test.ts` (10: iniciales, tildes, espacios, una palabra, emoji, vacío, mismo nombre ⇒ mismo tono, 6 tonos, contraste ≥ 4,5:1 de los 6, sin colores de estado) y `StaffBadge.test.ts` (4). RED confirmado antes de implementar.
- **Gates:** `tsc` limpio · `vitest` 255 archivos / 6181 pasan (197 skipped) · `next build` OK.
- **`wc -l` antes → después:** `InvoiceHistory.tsx` 533 → 532 · `InvoiceSnapshotDrawer.tsx` 89 → 89.
- **Evidence gate:** no aplica (no es guard de emisión; solo presentación).

### Resolved — Plan NP
Plan `docs/PLAN_NC_SEGUN_MODO_PAGO.md` (pestaña «Notas crédito» según la forma de pago), **aprobado por Jean el 2026-11-21** («sí a todo lo recomendado»). Tareas NP0…NP7 en §13, estado en §14.
- **NP0 ✅ (2026-11-21)** — Plan registrado: hallazgos H1–H6 verificados en el código y H7–H9 nuevos (§9), decisiones 1–8 de Jean (§10), evidence gate de «Ya la hice en Siigo» en filas a crédito (§11), tamaños (§12), tabla de microtareas con modelo, skill y `/code-review` (§13). Prefijo NP añadido a `.claude/skills/subtarea/SKILL.md` (plan, orden, modelo Opus para NP1/NP2, sin SQL, textos `porRevisar`, reglas que no se negocian). Solo documentación. Gates: `tsc`, `vitest` 7037 ✔, `next build`. Siguiente: NP1 (Opus).
- **NP1 ✅ (2026-11-21, `b0850ef`)** — Nuevo mapper puro `src/mappers/creditNoteRowPolicy.ts` (77 líneas): `creditNoteRowPolicy({ state, message, invoicePaymentMode, outsideMarked })` → `emit` / `goToInvoice` / `markOutside` / `closedByMark` / `modeBlock` (`credit` · `unknown` · `null`) / `label` / `note`, y `normalizeInvoicePaymentMode` (solo `contado`/`credito` exactos; `NULL`, sin fila o fuera del enum ⇒ `unknown`). El modo solo cuenta en `ready` y `full_reversal`; contado ⇒ «Emitir» (`ready`) o «Ir a la factura» (`full_reversal`); crédito o sin confirmar ⇒ ambos ocultos, «Ya la hice en Siigo» ofrecido y la marca cierra la fila (decisiones 1, 2 y 6); `outside_app` igual que hoy; `needs_invoice`, `in_progress`, `unknown`, `rejected`, `invoice_blocked`, `invalid` sin acciones y la marca se ignora. Sin textos nuevos: etiquetas y notas de `creditModeView.ts` («Factura a crédito», «Forma de pago sin confirmar», `creditNote`, `annulShort`), `creditNoteQueueView.ts` y `creditNoteStateNote`. Aún no lo usa nadie: NP2 lo conecta al servidor, NP3 a la fila.
  - *Tests.* `src/test/creditNoteRowPolicy.test.ts` (40): tabla §2.2 completa; marca aplicada vs. ignorada; normalización del modo; **contrato** con `assertCreditNoteAllowedByPaymentMode` (contado, crédito, `NULL`, sin fila, `CONTADO`, número): la fila ofrece emitir/anular ⇔ el servidor lo permite, y ofrece la marca ⇔ el servidor lo bloquea. RED confirmado (módulo inexistente) antes del código.
  - *Evidence gate* (plan §11). 1) Documentado: Plan A2 §5, las NC de facturas a crédito se hacen en Siigo Nube; `creditModeBlock.ts` lo implementa. 2) Sin campo nativo (Provet no tiene «nota hecha en Siigo»; vínculo Siigo↔Provet no concluyente, `EVIDENCIA_APIS.md` §1.24): se reutiliza `credit_note_outside_marks`. 3) Posible en datos reales: el selector de producción está en crédito; ≈ 3 parciales y ≈ 2 totales al mes (§1.23); NC de Provet **Real** (`PROTOCOLO_HALLAZGOS.md` §3). 4) Radio de daño: una marca falsa oculta una devolución pendiente ante la DIAN; mitigado con «Deshacer» y auditoría. Si la política ve contado donde hay crédito, la marca se ignora y la fila sigue visible; la emisión la sigue frenando el servidor (409). No toca emisión ni `stamp.send`.
  - *`/code-review high`.* 2 hallazgos `nit`: (a) **arreglado**: la nota de `outside_app` duplicaba `creditNoteStateNote`, ahora lo reutiliza; (b) **sin cambio, por diseño**: una fila `full_reversal` guardada como contado cuya anulación frena la señal 1 (pagos de Siigo a crédito, huérfana mal reparada) queda solo con «Ir a la factura»; la política sigue la señal 2 como el plan §11.
  - *Tamaños.* `creditNoteQueue.ts` 244 → 244 y `CreditNoteQueuePanel.tsx` 156 → 156 (sin tocar). Gates: `tsc` ✔, `vitest` 7077 ✔ (320 archivos, 16 `pg` omitidos), `next build` ✔. Siguiente: NP2 (Opus).
- **NP2 ✅ (2026-11-21, `7a79a4a`)** — Servidor de la cola. Nuevo `src/services/invoicePaymentModes.ts` (59): `readInvoicePaymentModes(ids)` (una consulta `SELECT invoice_id, payment_mode FROM invoices WHERE invoice_id = ANY($1)`, sin ids no consulta), `queueInvoiceIds` (solo claims `emitted` de las claves que la cola lista) y `readCurrentInvoicePaymentMode()` (selector de `catalog_mapping`; sin fila ⇒ contado, NULL/fuera del enum ⇒ error); todo fallo es `InvoicePaymentModesUnavailableError` ⇒ **503** en español, nunca «contado» ni mapa vacío. `GET /api/credit-note-queue`: cada fila lleva `invoicePaymentMode` (`contado`/`credito`/`unknown`; `null` donde el modo no aplica) y `meta.currentPaymentMode` (selector, solo encuadre). `buildCreditNoteQueue` recibe `invoicePaymentModes` (obligatorio) y aplica la marca con `applyRowPolicy` (nuevo, en `creditNoteRowPolicy.ts`, que sigue siendo el único dueño de la regla): crédito o sin confirmar + marca ⇒ `outsideMarked` (sale de `meta.overdue`, chips y badge); contado + marca ⇒ ignorada; id sin fila en `invoices` ⇒ `unknown` (decisión 2). Esquema Zod del cliente: ambos campos obligatorios (ausentes o inventados ⇒ `null`, el panel no se pinta). La pantalla aún no usa el modo (NP3).
  - *Tests.* `src/services/invoicePaymentModes.test.ts` (7, nuevo), `creditNoteQueue.test.ts` (+6: crédito/ready y crédito/full_reversal marcadas cierran; contado ignorada; NULL, `CONTADO` o sin fila ⇒ `unknown` y cierra; claim sin `invoice_id` ⇒ `unknown`; estados sin modo ⇒ `null`), `route.test.ts` (+6: modo por fila y en `meta`, solo se leen las facturas de la cola, crédito marcada fuera de `overdue`, contado ignorada, sin fila ⇒ `unknown`, lectura caída ⇒ 503, selector ilegible ⇒ 503 sin tocar Provet), `creditNoteQueueView.test.ts` (+2, esquema). Fixtures de 8 tests suman los campos nuevos. RED confirmado (7 fallos + módulo inexistente) antes del código.
  - *Evidence gate* (plan §11, mismas 4 respuestas que NP1). 1) Plan A2 §5 / `creditModeBlock.ts`. 2) Sin campo nativo; se reutiliza `credit_note_outside_marks`, sin tabla nueva. 3) Selector de producción en crédito; ≈ 3 parciales y ≈ 2 totales al mes. 4) Una marca falsa oculta una devolución pendiente ante la DIAN; mitigado con «Deshacer» y auditoría; el modo lo lee el servidor (`invoices.payment_mode`), nunca el navegador; lectura caída ⇒ 503. La emisión no cambia (`creditModeBlock.ts`, claims, `src/app/api/credit-notes/**` y `stamp.send` intactos). Sin DDL.
  - *`/code-review high`.* 1 hallazgo `nit` **arreglado**: el `ANY($1::text[])` suponía que `invoices.invoice_id` es `text` (el DDL base no está en `docs/sql/`); ahora `ANY($1)` toma el tipo de la columna. **Sin correr** contra Postgres real (no hay `.pg` para esta consulta).
  - *Tamaños.* `creditNoteQueue.ts` 244 → 241, `CreditNoteQueuePanel.tsx` 156 → 156 (sin tocar), `creditNoteQueueView.ts` 137 → 144, `creditNoteRowPolicy.ts` 77 → 94, `invoicePaymentModes.ts` 59 (nuevo). Gates: `tsc` ✔, `vitest` 7098 ✔ (321 archivos, 16 `pg` omitidos), `next build` ✔. Siguiente: NP3 (Sonnet); NP4 y NP6 también quedan desbloqueadas.
- **NP3 ✅ (2026-11-21, `4cbd943`)** — Fila de la pestaña. `CreditNoteQueueRow.tsx` decide acciones, insignia y nota con `creditNoteRowPolicy(item)` sobre `item.invoicePaymentMode` (lo estampa el servidor, NP2); ya no lee el historial cargado: `creditBlock` sale de `CreditNoteRowContext` (`CreditNoteQueuePanel.tsx`) y de `cnRowContext` (`src/app/page.tsx`), lo que cierra **H3** (una factura fuera de la página ya no deja el botón encendido). Crédito o sin confirmar: «Emitir nota crédito» e «Ir a la factura» **ocultos** (antes «Emitir» solo se apagaba y la devolución total decía «Anule la factura desde el historial», **H4**), insignia «Factura a crédito» / «Forma de pago sin confirmar» en ámbar, nota `creditNote` (lista) o `annulShort` (total) y botón «Ya la hice en Siigo» (decisiones 1, 2 y 6). Contado, `outside_app`, `needs_invoice` y demás estados: sin cambios. Sin textos nuevos. El diálogo sigue siendo el de hoy (NP5 lo adapta por motivo).
  - *Tests.* `src/components/CreditNoteQueuePanel.credito.test.ts` reescrito (7, render estático sin jsdom): crédito/lista, sin confirmar/lista, crédito/total, sin confirmar/total (sin «Emitir»/«Ir a», con «Ya la hice en Siigo» y su nota), contado de control, un `creditBlock` heredado en el contexto ya no apaga una fila de contado, `outside_app`/`needs_invoice` sin cambios. RED confirmado (5 de 7) antes del código.
  - *Tamaños.* `CreditNoteQueuePanel.tsx` 156 → 149, `CreditNoteQueueRow.tsx` 88 → 87, `page.tsx` 638 → 637 (fuera del límite). Gates: `tsc` ✔, `vitest` 7102 ✔ (321 archivos, 16 `pg` omitidos), `next build` ✔. **Sin probar en navegador.** Siguiente: NP4, NP5 o NP6 (Sonnet).
- **NP4 ✅ (2026-11-21, `16b6a7d`)** — Chips y aviso de la pestaña (H5, H7). `creditNoteQueueSummary` decide con `creditNoteRowPolicy` por fila: «N listas para emitir» cuenta solo filas que la app emite (contado); chip nuevo **«N a crédito: hacer en Siigo Nube»** (lista o total a crédito, tono neutro); forma de pago sin confirmar ⇒ «por revisar»; marcadas siguen sin contar. Nuevo `creditNoteQueueNotice(threshold, meta.currentPaymentMode)`: con el selector en contado el aviso es el de siempre; en crédito suma el texto de la decisión 5 («Modo actual: crédito. Las notas de facturas a crédito se hacen en Siigo Nube con el área que corresponde; márquelas con «Ya la hice en Siigo».»). **Texto nuevo `porRevisar`** hasta el «sí» de Jean (se registra en `TEXTOS.md` en NP7). Refresco: el de la cola (al abrir, tras escribir, «Actualizar»; sin sondeo, H-15). `creditNoteStateNote` se movió a `creditNoteRowPolicy.ts` (re-exportado desde el resumen) para que el resumen use la política sin ciclo de imports; es la única salida del alcance de la fila.
  - *Tests.* `creditNoteQueueSummary.test.ts` (+5: crédito lista/total en su chip y no en «listas»; sin confirmar ⇒ «por revisar»; crédito marcada no cuenta; aviso en contado sin cambios y en crédito con el modo), `CreditNoteQueuePanel.test.ts` (+2: aviso y chips por modo del selector). RED confirmado (5 de 7) antes del código.
  - *Tamaños.* `CreditNoteQueuePanel.tsx` 149 → 149, `creditNoteQueueSummary.ts` 92 → 101, `creditNoteRowPolicy.ts` 94 → 104, `creditNoteQueue.ts` 241 (sin tocar). Gates: `tsc` ✔, `vitest` 7109 ✔ (321 archivos, 16 `pg` omitidos), `next build` ✔. **Sin probar en navegador.** Siguiente: NP5 o NP6 (Sonnet).
- **NP5 ✅ (2026-11-21, `6404f52`)** — Diálogo «Ya la hice en Siigo» por motivo. Nuevo `outsideMarkDialogCopy(item)` en `creditNoteOutsideMark.ts` (puro, decide con `creditNoteRowPolicy`, la misma regla de la fila): `outside_app` ⇒ el texto aprobado de siempre, sin cambios; **factura a crédito** ⇒ «La factura se emitió a crédito: confirme que la nota crédito de esta devolución ya está hecha en Siigo Nube. Esta devolución dejará de aparecer en la lista. La app no puede comprobarlo: queda guardado quién la marcó y cuándo.»; **sin confirmar** ⇒ igual con «No se pudo confirmar cómo se emitió esta factura». En crédito y sin confirmar el número de Siigo sigue **opcional** pero se pide destacado (etiqueta en negrita y pista «Anótelo si lo tiene a mano: así se encuentra la nota en Siigo si hay que revisarla.», `aria-describedby`) — decisión 4, sin guarda en el servidor. **Nada sobre el recibo ni el abono** (decisión 3, K-P4). Una fila de contado no ofrece la marca: pedir su texto lanza error (inalcanzable desde la fila; el destino del diálogo es una instantánea tomada al pulsar). **Textos nuevos aprobados por Jean el 2026-11-21** («si» en la sesión de NP5); NP7 los registra en `TEXTOS.md` como `aprobado`. La emisión, el servidor de la marca y la tabla no cambian; sin DDL.
  - *Tests.* `creditNoteOutsideMark.test.ts` (+5: texto por motivo, `NULL`/`unknown`/`CONTADO` ⇒ sin confirmar, ningún texto menciona recibo/abono/pago, contado lanza), `CreditNoteOutsideDialog.test.ts` (+3: sin pista en `outside_app`, crédito y sin confirmar renderizados). RED confirmado (6 fallos) antes del código.
  - *Tamaños.* `CreditNoteOutsideDialog.tsx` 46 → 52, `creditNoteOutsideMark.ts` 82 → 112; `creditNoteQueue.ts` y `CreditNoteQueuePanel.tsx` sin tocar. Gates: `tsc` ✔, `vitest` 7117 ✔ (321 archivos, 16 `pg` omitidos), `next build` ✔. **Sin probar en navegador.** Siguiente: NP6 (Sonnet); NP7 tras NP6.
- **NP6 ✅ (2026-11-21, `3d0b82a`)** — `AnnulmentDetectorPanel` («Facturas revertidas en Provet y vigentes aquí», Ajustes → Herramientas) coherente con la forma de pago (H8). `GET /api/annulment-detector` suma `payment_mode` al `SELECT` que ya hacía sobre `invoices` (misma consulta: si falla, el 503 de siempre, nunca «contado») y cada candidato lleva `invoicePaymentMode` normalizado con `normalizeInvoicePaymentMode` (NP1: `NULL`, sin fila o fuera del enum ⇒ `unknown`). El esquema Zod del panel lo **exige** (ausente o fuera del enum ⇒ respuesta ilegible, no una lista). Nuevo `annulmentCandidateView` en `annulmentDetectorAdmin.ts` (puro, con `creditModeBlockView`): contado ⇒ «Falta anular» y el texto de siempre («anúlela desde el historial…»); crédito / sin confirmar ⇒ insignia «Factura a crédito» / «Forma de pago sin confirmar» y el `annulShort` aprobado («…anúlela en Siigo Nube con el área que corresponde.»), sin «historial» ni «Anular». **Sin textos nuevos.** La emisión, los claims, `src/app/api/credit-notes/**` y `annulmentDetector.ts` no cambian; sin DDL.
  - *Tests.* `annulmentDetectorAdmin.test.ts` (+4: modo obligatorio, contado sin cambios, crédito y sin confirmar sin «historial»), `annulment-detector/route.test.ts` (+1: modo por candidato contado/crédito/`NULL` ⇒ `unknown` y `payment_mode` en la consulta; el existente ahora espera `unknown`). RED confirmado (6 fallos) antes del código.
  - *Tamaños.* `AnnulmentDetectorPanel.tsx` 156 → 154, `annulmentDetectorAdmin.ts` 63 → 82. Gates: `tsc` ✔, `vitest` 7122 ✔ (321 archivos, 16 `pg` omitidos), `next build` ✔. **Sin probar en navegador.**
  - *Hallazgo para Jean.* Nada escribe `invoices.status = 'Annulled'` cuando la factura se anula **en Siigo Nube** (solo la anulación desde la app, `invoiceHistoryStore.ts:297`). Por eso el texto de contado «Si ya la anuló en Siigo Nube, el aviso se va solo en la próxima revisión» parece falso (anterior a NP, no se tocó), y en crédito el aviso **no se cierra nunca** tras anular en Siigo: este panel no tiene salida para esas filas. No se agregó la frase en crédito. Decidir fuera de NP6 (marca manual como «Ya la hice en Siigo» o reparación del historial).
- **NP7 ✅ (2026-11-21, `6fec377`)** — Ayuda y documentos coherentes con la forma de pago. `src/content/ayuda.ts`: pantalla «Notas crédito», paso 4 cubre **Hacer en Siigo Nube**, **Factura a crédito** y **Forma de pago sin confirmar** (la nota se hace en Siigo Nube con el área que corresponde; luego **Ya la hice en Siigo**) y cita los términos `factura-credito` y `forma-sin-confirmar`; pantalla «Paneles», «Facturas revertidas…» dice contado ⇒ **Historial**, si no ⇒ Siigo Nube (NP6/H8). `docs/ayuda/TEXTOS.md`: mismos cambios y bloque nuevo «Plan NP» con el aviso de NP4, el chip y los tres textos del diálogo de NP5. `docs/ayuda/GUIA_NOTAS_CREDITO.html`: casos 4 (crédito) y 5 (sin confirmar) con chips de NP4, aviso de modo, botón **Ya la hice en Siigo** en vez de «Emitir» apagado; caso 10 (total) con el caso crédito; §2, §5 y preguntas frecuentes (más «¿contado o crédito?»). `docs/ayuda/GUIA_CREDITO.md`: recepción, contaduría y «Volver atrás» describen la pestaña (la marca no dice nada del recibo, K-P4). **Textos aprobados por Jean en esta sesión** («Sí, apruebo 1, 2 y 3»): paso 4 de «Notas crédito», línea de «Paneles» (la pantalla deja de estar `porRevisar`, también por AJ5) y el aviso «Modo actual: crédito…» de NP4. `pendientesDeRevision()` queda vacía. Sin código de la app ni del servidor; sin DDL.
  - *Tests.* `src/content/ayuda.test.ts`: +1 (NP7: pasos de «Notas crédito» con crédito/sin confirmar y **Ya la hice en Siigo**, términos citados, sin «recibo»/«abono», «Paneles» por forma de pago, estado aprobado); «pendientes de aprobación» pasa de `["pantalla:paneles"]` a `[]` por el «sí» de Jean. RED confirmado (el test NP7 falla con el `ayuda.ts` anterior) antes de dejar el texto.
  - *Tamaños.* `creditNoteQueue.ts` 241 y `CreditNoteQueuePanel.tsx` 149 (sin tocar); `ayuda.ts` 449 → 449 (`src/content`, fuera del límite). Gates: `tsc` ✔, `vitest` 7123 ✔ (321 archivos, 16 `pg` omitidos), `next build` ✔. **Sin probar en navegador.** Plan NP completo.

### Resolved — Plan CF

Plan `docs/PLAN_CAJON_FACTURAR.md` (rediseño del cajón «Facturar factura», opción B «Resumen y confirmar»), **aprobado por Jean el 2026-11-22**. Tareas CF0…CF8 en §6, estado en §8. Mockup `docs/ui/mockups/33-cajon-facturar.html` (8 estados del cliente, selector crédito/contado). Hallazgos H1–H12 en §0 y decisiones de Jean 1–12 en §1.

#### CF0 ✅ (2026-11-22)
- **Qué:** plan registrado en `docs/PLAN_CAJON_FACTURAR.md` (§8 en «⏳» hasta este commit); mockup 33 añadido al menú y a la tabla de `docs/ui/mockups/index.html`. Índice de mockups: solo se añadió el 33; los 20–32 no están listados y quedan fuera de este cambio.
- **Backlog:** opción B de dirección (H2) registrada como pendiente, fuera de este plan: para un cliente existente con otros datos, mandar solo el documento a Siigo, sin dirección.
- **Pendiente de Jean (primera factura real, no bloquea):** en Siigo Nube, ver a qué correo envía Siigo cuando el tercero ya existe con contacto (`docs/apis/EVIDENCIA_APIS.md` §1.25 midió 5 de 40 terceros sin correo; el destino de envío no está medido).
- **Gates:** `tsc` exit 0 · `vitest` 322 archivos / 7126 pasan (16 omitidos) · `next build` exit 0. Sin código ni tests nuevos: tarea documental.
- **Evidence gate:** no aplica (no es guard).
- **Siguiente:** CF1, CF2, CF3, CF4 y CF6 (Sonnet, en cualquier orden), luego CF5, CF7 (Opus, `/code-review high`) y CF8.

#### CF1 ✅ (2026-11-22)
- **Qué:** mapper puro `src/mappers/drawerCustomerView.ts` (95 líneas, nuevo): `drawerCustomerView({siigo, provet, form, selector, errors})` → estado (`checking`, `existing`, `existing_diff`, `existing_no_email`, `new`, `unconfirmed`, `final_consumer`), insignia, filas de solo lectura, diferencias (reusa `customerDifferences`), campos visibles/con error (opción A), chips del cliente nuevo, `documentChanged` + «Distinto de Provet (CC …)» y `canRetry`. Sin guard: nada bloquea; no toca emisión ni `emissionEligibility.ts`.
- **Decisiones:** `documentChanged` se deriva de `form` vs `provet` (no es un parámetro aparte); tras ✎ la comparación usa los valores del formulario (CF2 los vacía), nunca los de Provet. «Sin correo en Siigo» gana a «correo distinto». El estado de 2 terceros no existe (H4).
- **Tests:** `src/mappers/drawerCustomerView.test.ts`, 16 casos (RED confirmado: módulo inexistente; luego GREEN). Cubre los 8 estados de §2, opción A (existente + dirección vacía ⇒ solo `address`), `emails: []` y nunca «existente» sin `found`.
- **Gates:** `tsc` exit 0 · `vitest` 323 archivos / 7142 pasan (16 omitidos) · `next build` exit 0.
- **`wc -l`:** `drawerCustomerView.ts` 0 → 95; ningún archivo de §5 tocado.
- **Evidence gate:** no aplica (no es guard).
- **Siguiente:** CF2, CF3, CF4, CF6 (Sonnet, cualquier orden), luego CF5.

#### CF2 ✅ (2026-11-22)
- **Qué:** dos mappers puros nuevos. `src/mappers/customerDataWarnings.ts` (34 líneas): `customerDataWarnings({form, provetCity, defaultCity, state})` → avisos ámbar `single_name` (persona con nombres sin apellidos) y `city_replaced` (ciudad de Provet sin coincidencia exacta y el formulario quedó con la de Ajustes); solo en `new`/`unconfirmed`. `src/mappers/documentOverride.ts` (24 líneas): `applyDocumentOverride` (al cambiar el documento vacía nombre, nombres, apellidos, correo y dirección; conserva ciudad, responsabilidad fiscal, teléfono y pago; mismo documento ⇒ devuelve el mismo objeto) y `restoreProvetDocument` («Volver al de Provet»).
- **Decisión:** `restoreProvetDocument` restaura solo la **identidad** de Provet (tipo/número, nombre, correo, dirección, personType) y conserva lo tecleado en el pago; el plan decía «= `initialValues`», que borraría forma de pago y neto confirmado. Si Jean prefiere el reinicio total, es cambiar una línea.
- **Sin guard:** los avisos no entran en `emissionBlockers` ni `directEmissionBlockers` (test que lo comprueba con un detalle real); `emissionEligibility.ts` intacto.
- **Tests:** `customerDataWarnings.test.ts` (8) y `documentOverride.test.ts` (5); RED confirmado (módulos inexistentes), luego GREEN.
- **Gates:** `tsc` exit 0 · `vitest` 325 archivos / 7155 pasan (16 omitidos) · `next build` exit 0.
- **`wc -l`:** los dos archivos 0 → 34 y 0 → 24; `emissionEligibility.ts` 150 → 150.
- **Evidence gate:** no aplica (no es guard).
- **Siguiente:** CF3, CF4, CF6 (Sonnet, cualquier orden), luego CF5.

#### CF3 ✅ (2026-11-22)
- **Qué:** `customer_settings` en `src/services/errorTranslator.ts` deja de apuntar a «Corregir el correo» (`edit_email`, que Siigo ignora en un tercero existente, H5/H6). Ahora `quickAction: "reload"` y el texto manda a corregirlo en Siigo Nube: «El cliente no tiene contactos con correo en Siigo Nube. Agréguele uno en Siigo Nube, recargue la cola y vuelva a emitir.» Valores cambiados en su lugar; sin tipos ni ramas nuevas.
- **Tests:** `errorTranslator.test.ts`: el caso «H-13» (esperaba `edit_email`) se reemplaza por el de CF3 (acción `reload`, ≠ `edit_email`, texto nombra Siigo Nube); el motivo: Siigo ignora el correo del cuerpo para un tercero existente. RED confirmado, luego GREEN.
- **Gates:** `tsc` exit 0 · `vitest` 325 archivos / 7155 pasan (16 omitidos) · `next build` exit 0.
- **`wc -l`:** `errorTranslator.ts` 654 → 654 (Δ 0).
- **Evidence gate:** no hay guard nuevo (el error ya existía y no bloquea nada nuevo); documentado en EVIDENCIA §1.11.
- **Pendiente de Jean:** el texto entra como propuesta; su «sí» al copy no se pidió en esta sesión.
- **Siguiente:** CF4, CF6 (Sonnet, cualquier orden), luego CF5.


#### CF4 ✅ (2026-11-22)
- **Qué:** `useSiigoCustomer` devuelve `{ state, retry }`. `retry()` borra la caché de **ese** documento (`forgetCustomer`) y repite la consulta sin debounce. Lógica pura movida a `src/hooks/siigoCustomerLookup.ts` (43 líneas, nuevo: `readSiigoCustomer`, `forgetCustomer`, `customerKey`); solo se guarda lo que Siigo confirmó (`found`/`not_found`); un fallo, red caída o respuesta ilegible ⇒ `unavailable`, nunca otro estado; `invalid_document` ⇒ `idle`.
- **Refresco:** sin cambio de contrato: al abrir, al cambiar documento (700 ms) y ahora «Reintentar». Dueño: `useSiigoCustomer.ts`.
- **Tests:** `siigoCustomerLookup.test.ts` (5; RED confirmado antes: módulo inexistente). Único consumidor actual (`QuickEditIdentityAids.tsx`) adaptado a `{ state }`; CF7 lo retira.
- **Gates:** `tsc` ✔ · `vitest` 326 archivos / 7160 pasan (16 omitidos) · `next build` ✔.
- **`wc -l`:** `useSiigoCustomer.ts` 66 → 56; `siigoCustomerLookup.ts` 0 → 43.
- **Evidence gate:** no aplica (no es guard; no bloquea nada).
- **Siguiente:** CF6 o CF5 (CF5 requiere CF1, CF2, CF4 ✅: ya cumple), luego CF7 (Opus).

#### CF6 ✅ (2026-11-22)
- **Qué:** refactor sin cambio de comportamiento. Los avisos superiores del cajón salen de `QuickEditDrawer.tsx` a `DrawerAlerts.tsx` (rechazada, resultado sin confirmar, error de emisión, bloqueo de edición, estado de fila, «Provet cambió», modo; el scroll al error se movió con ellos). **Desviación del plan:** el archivo único habría pasado de 150 líneas (183), así que los avisos de configuración y datos de Provet (ítems sin mapear, configuración de Siigo, totales, nota crédito, casilla de neto, revertida) están en `DrawerDataAlerts.tsx`. `splitFirstSentence` pasó a `DrawerAlerts.tsx` (sin otros importadores). La casilla `qe-netConfirmed` y sus ids/`data-testid` no cambian.
- **Tests:** `QuickEditDrawer.test.ts` y `.credito.test.ts` verdes **sin editar** (50). Nuevo `DrawerDataAlerts.test.ts` (4) por hallazgo del `/code-review high`. Sin RED: es un movimiento de código.
- **`/code-review high`:** 5 nits, 4 corregidos (comentarios C-11/C-16/C-18 restaurados, comentario viejo, tests, desviación registrada); 1 omitido (`money` duplicado: ya existe igual en otros 4 archivos; limpieza aparte).
- **Gates:** `tsc` ✔ · `vitest` 327 archivos / 7164 pasan (16 omitidos) · `next build` ✔.
- **`wc -l`:** `QuickEditDrawer.tsx` 590 → 423; `DrawerAlerts.tsx` 0 → 123; `DrawerDataAlerts.tsx` 0 → 97.
- **Evidence gate:** no aplica (no es guard).
- **Siguiente:** CF5 (Sonnet, `frontend-stack`), luego CF7 (Opus).

#### CF5 ✅ (2026-11-22)
- **Qué:** 5 componentes de presentación nuevos en `src/components/`, sin montar aún en el cajón (eso es CF7): `DrawerCustomerBlock` (insignia, solo lectura, tabla Provet ↔ «Sale en la factura», ✎, «Volver al de Provet», Reintentar), `DrawerCustomerFields` (campos de `view.visibleFields` con origen, chips ✓/✕, avisos ámbar, ids `qe-*`), `DrawerPaymentLedger` (libro `Forma ··· Crédito|Contado`, «Recibo pendiente», selector solo si falta el medio, «Pagado» solo si no cuadra), `DrawerItemsFold` (plegado, cuenta ítems) y `DrawerTotal` («Total factura», un solo precio; exporta `drawerMoney`).
- **Tests (RED confirmado, módulos inexistentes):** `DrawerCustomerBlock.test.ts` (12, los 8 estados de §2 + consultando + opción A + edición del documento sin ids duplicados) y `DrawerPaymentParts.test.ts` (8).
- **Gates:** `tsc` ✔ · `vitest` 329 archivos / 7184 pasan (16 omitidos) · `next build` ✔.
- **`wc -l`:** `DrawerCustomerBlock` 94 · `DrawerCustomerFields` 82 · `DrawerPaymentLedger` 81 · `DrawerItemsFold` 31 · `DrawerTotal` 14 (todos < 150).
- **Decisiones para CF7:** (1) el ledger de contado muestra también «Medio ··· Efectivo» cuando hay medio (dato que sale en la factura; el mockup solo muestra «Contado»); quitar si Jean lo prefiere. (2) `DrawerCustomerFields` trae su propio NIT-DV (`nit-dv`, `nit-ambiguous`) y el cajón aún tiene el suyo: CF7 borra el viejo. (3) `DrawerPaymentLedger` recibe `mode` ausente como contado. (4) Los errores a mostrar los decide el padre (`errors`): CF7 pasa todos al abrir si el cliente es nuevo (H10). (5) El selector Persona / Empresa / Consumidor final y el estado `editingDocument` viven en CF7.
- **Evidence gate:** no aplica (no es guard; ningún estado bloquea).
- **Siguiente:** CF7 (Opus, `/code-review high`); CF8 después.

#### CF7 ✅ (2026-11-22)
- **Qué:** el cajón monta la opción B. `QuickEditDrawer.tsx` usa `DrawerCustomerSection` (nuevo: selector Persona / Empresa / Consumidor final con el mismo `FINAL_CONSUMER_PATCH`, `DrawerCustomerBlock` + `DrawerCustomerFields`, ✎ vía `applyDocumentOverride`), `DrawerPaymentLedger`, `DrawerItemsFold`, `DrawerTotal` y `DrawerFooter` (nuevo: botón «Crear cliente y emitir» / «Emitir factura» / «Reintentar emisión», sin monto; sin «Esc cierra»; sin el resumen «Total · Pagado · Cuadra»). Estado y efectos del formulario a `src/hooks/useQuickEditForm.ts` (mismo comportamiento); la lectura de Siigo + vista CF1/CF2 a `src/hooks/useDrawerCustomer.ts`; props a `quickEditDrawerProps.ts`. Errores visibles al abrir salvo en «sin confirmar» (E-02; dirección, ciudad y responsabilidad siempre, como antes). Los destinos `qe-*` y «Corregir…» abren el campo oculto (H11). Se borran `QuickEditIdentityAids.tsx` y `QuickEditFinalConsumer.tsx` (+ tests); el patch pasa a `documentOverride.ts` y su test a `finalConsumerPatch.test.ts`.
- **Desviaciones (mínimas, en archivos de CF1/CF5):** `drawerCustomerView` gana el campo `phone`, visible **solo** si Provet trae uno inválido (si no, D21 «teléfono válido» apuntaría a un campo inexistente); `DrawerPaymentLedger` gana `forceSelector` (si faltaba el medio al abrir, el selector no desaparece al elegir) y `onMethodBlur`; `customerFieldOrigins` (origen «Provet»/«Ajustes») en `customerDataWarnings.ts`; `useSiigoCustomer` arranca en `loading` si hay documento, para que `idle` signifique «Siigo lo rechazó» ⇒ «sin confirmar».
- **Emisión sin cambio:** payload de 3 formularios (existente, nuevo, consumidor final) capturado **antes** del cambio en `__snapshots__/QuickEditDrawer.payload.test.ts.snap` (jsdom: se pulsa el botón y se arma el cuerpo) y **idéntico** después. `src/app/**`, Zod, `emissionEligibility.ts` (150) y sus tests, `consultationQueue.ts` (599), `errorTranslator.ts` (654) y el golden de contado intactos. Ningún guard nuevo: ningún estado del cliente bloquea.
- **Tests:** nuevos `QuickEditDrawer.estados.test.ts` (13: los estados de §2, opción A, teléfono, un precio, consultando, documento inválido, D13), `.interaccion.test.ts` (4, jsdom: selector ida y vuelta, ✎ + «Volver al de Provet», «Corregir el correo» abre el campo, venta de mostrador 222222222222 ⇒ Persona abre el documento), `.payload.test.ts` (3 snapshots), `finalConsumerPatch.test.ts` (4), y casos en `drawerCustomerView`, `DrawerPaymentParts`, `customerDataWarnings`. RED confirmado (18). Tests viejos del cajón: `vi.mock` de la lectura en «sin confirmar» (= comportamiento previo) y 15 aserciones cambiadas con su motivo en línea (botón sin monto, un solo precio, sin `<details>`, «Forma ··· Crédito» + «Recibo pendiente», origen en la etiqueta, nota de rama X). `zeroTotalRows`: «Cuadra» ⇒ «Total factura».
- **Ayuda:** la pantalla `facturar` describía el cajón viejo («Mire que diga Cuadra», «Emitir factura de $…»): reescrita y pasada a **`porRevisar`** (oculta al personal: «Texto en revisión») hasta el «sí» de Jean en CF8; término `direccion-ciudad` retirado (ya no sale en pantalla). `ayuda.test.ts` actualizado.
- **`/code-review high`:** 5 hallazgos; 4 corregidos (venta de mostrador con documento genérico sin salida, «Consultando…» eterno tras `invalid_document`, D13 sin motivo en el pie, error de forma de pago al salir del campo) con tests; 1 diferido a CF8 (ayuda oculta y `docs/ayuda/TEXTOS.md` / `GUIA_CREDITO.md` aún dicen «Emitir factura de $…»).
- **Gates:** `tsc` exit 0 · `vitest` 331 archivos / 7207 pasan · `next build` exit 0.
- **`wc -l`:** `QuickEditDrawer.tsx` 423 → 142; nuevos `DrawerCustomerSection` 71, `DrawerFooter` 89, `quickEditDrawerProps.ts` 39, `useQuickEditForm.ts` 65, `useDrawerCustomer.ts` 40; `DrawerCustomerFields` 82 → 83, `DrawerPaymentLedger` 81 → 84, `drawerCustomerView.ts` 95 → 96, `customerDataWarnings.ts` 34 → 46, `documentOverride.ts` 24 → 37, `useSiigoCustomer.ts` 56 → 57; `consultationQueue.ts` 599, `errorTranslator.ts` 654, `emissionEligibility.ts` 150 sin cambio. `QuickEditIdentityAids` 33 y `QuickEditFinalConsumer` 36 borrados.
- **Evidence gate:** no aplica (no hay guard; ningún estado bloquea).
- **Para Jean:** (1) tras ✎ hacia un tercero que ya existe en Siigo, el Zod exige nombre, correo y dirección (vaciados por la decisión 11) aunque Siigo los ignore: es la opción A; la opción B de dirección (backlog) lo resolvería. (2) La nota A2 «vencimiento el mismo día» ya no sale (el mockup aprobado la reemplaza por «Recibo pendiente»). (3) **No desplegar CF7 sin CF8** (ayuda del cajón en revisión).
- **Siguiente:** CF8 (Sonnet + `run`): Playwright de los estados y textos de ayuda.

#### CF8 ✅ (2026-11-22)
- **Qué:** prueba en navegador (Playwright, Chromium real) del cajón «Facturar factura» y textos de ayuda. Entorno: Postgres 16 local con datos ficticios, `next start -p 3100`, `/api/siigo-customer`, `/api/catalogs` e `/api/invoices` interceptados en el navegador (procedimiento de `docs/ui/captura/README.md`; no toca producción ni sandbox). Script en el scratchpad de la sesión, fuera de git.
- **Resultado (9 escenarios, todos OK):** `existente` (✓ Cliente existente; nombre, documento ✎, correo de Siigo) · `existente con otros datos` (insignia «nombre distinto», tabla Provet ↔ «Sale en la factura», «corríjalo en Siigo y recargue») · `sin correo en Siigo` (aviso + Reintentar; no bloquea) · `nuevo` (chips ✓, campos con origen «Provet»/«Ajustes», botón «Crear cliente y emitir») · `sin confirmar` (Siigo 503 ⇒ «Sin confirmar en Siigo»; **Reintentar** ⇒ pasa a existente) · `consumidor final` (222222222222; ida y vuelta a Persona) · `documento cambiado` (✎ ⇒ nombre/correo/dirección vacíos, «Distinto de Provet (CC …)», **Volver al de Provet** restaura) · opción A (existente + dirección vacía ⇒ solo «Correo» y «Dirección» editables) · pago (contado sin medio ⇒ botón apagado con «Para emitir falta: forma de pago»; al elegir, habilita; **un** `POST /api/invoices`). En todos: un solo precio («Total factura»), sin «Esc cierra», sin «Saldo/Cuadra», sin enlaces «Abrir/Revisar en Siigo».
- **Hallazgo de entorno (no del cajón):** las filas del fixture de capturas no traen `invoiceId`/`consultationId` (Plan V); la emisión se detiene en el cliente con «Esta fila no trae la factura de Provet…». El script de CF8 las añade. Las capturas viejas (`capture.cjs`) siguen sin ellas; `lib.cjs` apunta a `chromium-1194` (hoy `chromium-1243`) y a un `playwright-core` que no está en `node_modules`: se resolvió en el script sin tocar `lib.cjs`.
- **Textos:** `docs/ayuda/TEXTOS.md` sección «Facturar consulta (panel)» reemplazada por el texto nuevo (igual al de `ayuda.ts`, `estado: "porRevisar"`, oculto al personal hasta el «sí» de Jean); «Emitir factura de $…» ⇒ «Emitir factura» en `TEXTOS.md` (Su día en 4 pasos), `GUIA_CREDITO.md` (§1, texto ya aprobado el 2026-11-16: solo cambia el nombre del botón) e `INVENTARIO.md`. `src/content/ayuda.ts` sin cambios en CF8 (CF7 ya dejó el texto en `porRevisar`).
- **Gates:** `tsc` exit 0 · `vitest` 331 archivos / 7207 pasan (16 omitidos) · `next build` exit 0 (corrido antes de la prueba; desde entonces solo cambió documentación).
- **`wc -l`:** sin cambios en `src/` (`QuickEditDrawer.tsx` 142).
- **Evidence gate:** no aplica (no hay guard).
- **Aprobación (2026-11-22):** Jean aprobó los textos del cajón; `ayuda.ts` `facturar` ⇒ `aprobado`, `ayuda.test.ts` sin pendientes. **Para Jean:** (1) ~~«sí» a los textos~~ hecho. (2) Aprobar el cambio de nombre del botón en `GUIA_CREDITO.md`. (3) Primera factura real: ver en Siigo Nube a qué correo llegó (lista de activación CF0).
- **Plan CF completo:** CF0–CF8 ✅.

### Resolved — Plan CE

Plan `docs/PLAN_CLIENTE_EXISTENTE_SOLO_DOCUMENTO.md` (cliente existente: la factura manda solo el documento; opción B de dirección del Plan CF), **aprobado por Jean el 2026-11-22** con los defaults de §10 (bandera `CUSTOMER_ID_ONLY_ENABLED` apagada por defecto, existente sin correo en Siigo sin cambio, historial con los datos de Siigo, documentación de Siigo como base y la primera factura real como medición). Tareas CE0…CE8 en §6, estado en §11. Toca el cuerpo de la factura, su Zod y la regla D22: solo en lo que §6 asigna.

#### CE0 ✅ (2026-11-22)
- **Qué:** plan aprobado y registrado: `docs/PLAN_CLIENTE_EXISTENTE_SOLO_DOCUMENTO.md` (§11 con CE0 ✅), prefijo `CE` en `.claude/skills/subtarea/SKILL.md` (descripción, argumento, fila del plan, orden y modelo, reglas y guard). Solo documentación: sin código ni tests; los gates no cambian.
- **Pendiente de Jean:** CE8 (encender la bandera en Vercel y emitir una factura real supervisada con el contador a un cliente que ya existe; revisar en Siigo Nube a qué correo llegó).
- **Siguiente:** `/clear` y `/subtarea CE1` (Sonnet): auditoría sin código de los lectores de `payload.customer.*` y del `formSnapshot`.

#### CE1 ✅ (2026-11-22)
- **Qué:** auditoría **sin código**, registrada en el plan §0.1. Lectores de `payload.customer.*`: solo `route.ts:864-865` y `invoiceHistory.ts:256` (`identification`, `id_type`, ambos conservados por la variante); ningún lector usa `name`, dirección, ciudad ni responsabilidad fiscal; claims, reconciliador y notas crédito no leen `customer`. El `formSnapshot` es el formulario del cajón (no se deriva del cuerpo); su esquema guardado exige `name`, `email`, `paymentMethod`, `paidAmount` y deja `address`/`cityKey`/`fiscalResponsibility`/`phone` opcionales.
- **Decisión (P-CE3):** en la variante el cajón rellena `name` y `email` del formulario con los de Siigo; el historial muestra eso. Sin cambio de esquema ni DDL. Sin nombre de Siigo ⇒ no hay variante.
- **Gates:** no aplican (solo documentación; ningún archivo de `src/` tocado). `wc -l`: sin cambios en `src/`.
- **Siguiente:** `/clear` y `/subtarea CE2` (**Opus**, `/code-review high`).

#### CE2 ✅ (2026-11-22)
- **Qué:** variante «solo referencia» del cliente en el cuerpo de `POST /v1/invoices`, detrás de la bandera `CUSTOMER_ID_ONLY_ENABLED` (apagada salvo el texto exacto `true`).
  - `src/schemas/customerRef.ts` (nuevo, 104): `siigoCustomerRefSchema` estricto `{ id_type, identification, check_digit?, branch_office: 0, contacts: [{ email }] }` (exactamente un correo; sin correo no hay variante). Las reglas de identificación de 9.5 (`siigoIdentificationShape`, `refineIdentification`) se movieron aquí desde `siigo.ts` y las usan las dos ramas. `invoiceCustomerSchema` elige la rama por la presencia de `person_type`/`name`/`address`/`fiscal_responsibilities`. No es `z.union`, para que los errores de la rama completa conserven su ruta (`customer.address`, …). `isCustomerRef`.
  - `siigo.ts`: `payload.customer` = completo o referencia. La unión vive en el esquema del payload, no en `invoiceRequestSchema`, porque `siigoApi.ts` vuelve a validar con él antes del POST. `invoiceRequest.ts` no cambia. Tipo nuevo `SiigoFullInvoicePayload`, lo que arma el mapper. `provetToSiigo.ts`, `consultationQueue.ts` y `src/mocks/siigo.ts` solo cambian el nombre del tipo (Δ 0).
  - `src/services/idOnlyFlag.ts` (nuevo, 24): `customerIdOnlyEnabled()` y el 400 `customer_id_only_disabled`.
  - `invoices/route.ts`: con la bandera apagada, una referencia es 400 antes de leer nada (0 claim, 0 Provet, 0 POST). `auditEvent.ts`: el código cuenta como `blocked` (Δ 0).
  - `GET /api/emission-mode` devuelve `customerIdOnly` (el 503 no la lleva). README y `.env.example` documentan la variable.
- **Evidence gate (plan §4):**
  1. Documentado: sí, Siigo exige solo `identification` (H1).
  2. Nativo: sí, el mismo `POST /v1/invoices`; el correo sale del `GET /v1/customers` del cajón.
  3. Posible en los datos: 423/435 clientes existen en Siigo. Sin medir que esta cuenta acepte el cuerpo reducido: lo mide CE8.
  4. Radio: con la bandera apagada (default) no cambia nada. Encendida, un rechazo de Siigo es 4xx sin crear nada y se apaga la bandera; el tercero facturado es el mismo de hoy (H2).
- **Tests (RED confirmado):**
  - `customerRef.test.ts` (12).
  - `idOnlyFlag.test.ts` (9).
  - `invoices/route.test.ts` CE2 (9): bandera apagada en 5 valores ⇒ 400 sin claim ni POST, auditoría `blocked`; completo intacto; encendida ⇒ 200 con la referencia tal cual; cuerpo a medias o sin correo ⇒ `invalid_payload`.
  - `emission-mode/route.test.ts` (+6; 3 aserciones ampliadas con `customerIdOnly: false`).
  - Golden de contado y `QuickEditDrawer.payload.test.ts.snap` sin editar y verdes.
- **`/code-review high`:** 3 nits.
  - Corregidos: texto neutro para ventas de mostrador; despacho por los campos de la rama completa, para que un cuerpo sin `person_type` nombre ese campo.
  - Queda para CE3/CE4: consumidor final siempre con el cuerpo completo; lo decide el cliente.
- **Gates:** `tsc` ✔, `vitest` 334 archivos / 7274 ✔ (236 skipped), `next build` ✔.
- **`wc -l`:** `siigo.ts` 458 → 423, `route.ts` 1139 → 1145 (solo la comprobación), `emission-mode/route.ts` 148 → 151 (`src/app` fuera de la regla de 150), `provetToSiigo.ts` 466 → 466, `consultationQueue.ts` 599 → 599, `auditEvent.ts` 829 → 829. `emissionEligibility.ts` (150) y `errorTranslator.ts` (654) no se tocaron.
- **Siguiente:** `/clear` y `/subtarea CE3` (**Opus**, `/code-review high`) o CE6 (Sonnet).

#### CE3 ✅ (2026-11-22)
- **Qué:** el cuerpo que arma el cliente lleva la referencia cuando aplica; en cualquier otro caso es el de hoy, byte a byte.
  - `src/mappers/customerRef.ts` (nuevo, 74), puro:
    - `customerRefSource`: la regla única que CE4/CE5 deben reutilizar, sin copiarla. Exige bandera encendida, Siigo `found` con nombre (≤ 100, el límite del `formSnapshot` guardado) y un correo válido (el primero válido), y que no sea consumidor final. Si no se cumple, `null`: cuerpo completo.
    - `buildCustomerRef`: `id_type`, `identification` y `check_digit` (solo NIT) con las mismas funciones del bloque completo (`mapIdentificationType`, `splitNitCheckDigit`), más `branch_office: 0` y el único contacto.
    - `idOnlySnapshot` (P-CE3): el historial guarda el nombre y el correo de Siigo, sin dirección, ciudad, responsabilidad ni nombres/apellidos tecleados.
  - `provetToSiigo.ts` y `consultationQueue.ts`: opción genérica `customer?` en `ProvetToSiigoOptions`; si no se pasa, se usa `buildSiigoCustomer` como hoy. Hacía falta porque el bloque completo **lanza** si falta dirección, ciudad o nombre: la variante no puede ser «armar completo y reemplazar». `siigo.ts`: tipo `SiigoInvoicePayloadWith<C>`.
  - `invoiceEmissionClient.ts`: `submitEmission(…, { customerRef })`. Sin él (camino directo y cajón hasta CE5) nada cambia. El hook y el cajón **aún no lo pasan**: eso lo conecta CE5.
- **Evidence gate (plan §4):**
  1. Documentado: sí, Siigo exige solo `identification` (H1).
  2. Nativo: sí, el mismo `POST /v1/invoices`; el correo sale del `GET /v1/customers` del cajón.
  3. Posible en los datos: 423/435 clientes existen en Siigo. Sin medir que esta cuenta acepte el cuerpo reducido: lo mide CE8.
  4. Radio: con la bandera apagada, o con un cliente nuevo, sin confirmar, sin correo, sin nombre o consumidor final, el cuerpo es el de hoy (test byte a byte). El tercero facturado no cambia (H2).
- **Tests (RED confirmado):**
  - `customerRef.test.ts` (17).
  - `invoiceEmissionClient.test.ts` (+9):
    - variante exacta y validada por `siigoInvoicePayloadSchema`;
    - se arma sin dirección, ciudad ni nombres;
    - en producción `mail.send: true` por el contacto;
    - 5 estados con el cuerpo de hoy byte a byte;
    - sin variante, una dirección vacía sigue frenando antes de enviar.
  - Golden de contado y `QuickEditDrawer.payload.test.ts.snap` sin editar y verdes.
- **`/code-review high`:** 6 hallazgos.
  - Corregidos (3): nombre de Siigo > 100 ⇒ 400 del historial (ahora cae al cuerpo completo), comentario huérfano en `siigo.ts`, teléfono del snapshot documentado como solo visualización.
  - Para CE4/CE5 (3): la regla de «existente» del cajón debe ser `customerRefSource` (un correo malformado hoy cuenta como existente en `drawerCustomerView`); `useSiigoCustomer` no expone el documento consultado; el cast `as C` del genérico.
- **Gates:** `tsc` ✔, `vitest` 335 archivos / 7300 ✔ (236 skipped), `next build` ✔.
- **`wc -l`:**
  - Bajan: `provetToSiigo.ts` 466 → 463.
  - Sin cambio: `consultationQueue.ts` 599, `emissionEligibility.ts` 150, `errorTranslator.ts` 654.
  - Suben: `siigo.ts` 423 → 425 (bajo los 458 de referencia del plan), `invoiceEmissionClient.ts` 130 → 136.
- **Siguiente:** CE6 (Sonnet) si no está hecha, luego `/clear` y `/subtarea CE4` (**Opus**, `/code-review high`).

#### CE6 ✅ (2026-11-22)
- **Qué:** mensajes humanos cuando Siigo rechaza el cliente o el servidor rechaza la variante (solo texto; sin lógica de emisión).
  - `invalid_reference` y `parameter_inactive`: el texto nombra al cliente («debe existir y estar activo en Siigo Nube»), pide recargar la cola y volver a emitir; `quickAction` pasa de `none` a `reload`. El texto de catálogos (Ajustes) se conserva como segunda lectura, porque estos códigos también los usa el catálogo y la nota crédito.
  - `customer_id_only_disabled` (400 del servidor con la bandera apagada, CE2): se muestra el texto del servidor («recargue; el panel enviará los datos completos»), nunca «verifique los datos».
  - No se inventó el código con el que Siigo rechaza un tercero inexistente: no está medido (clase A′). Los dos códigos de arriba son los documentados para referencia inexistente o inactiva; lo confirma CE8.
- **Evidence gate:** no hay guard nuevo; solo texto y acción de UI. Blast radius: un texto más largo y un botón «recargar»; no bloquea ni habilita emisiones.
- **Tests (RED confirmado):** `errorTranslator.test.ts` +2 (cliente en `invalid_reference`/`parameter_inactive`; `customer_id_only_disabled` con texto del servidor).
- **Gates:** `tsc` ✔, `vitest` 335 archivos / 7302 ✔ (236 skipped), `next build` ✔.
- **`wc -l`:** `errorTranslator.ts` 654 → 653.
- **Siguiente:** `/clear` y `/subtarea CE4` (**Opus**, `/code-review high`).

#### CE4 ✅ (2026-11-22)
- **Qué:** la regla del botón (`emissionBlockers`) deja de pedir lo que la variante no envía.
  - `src/mappers/idOnlyEligibility.ts` (nuevo, 28), puro: `formErrors` movido aquí sin cambios (reexportado desde `emissionEligibility.ts`, los importadores no cambian). `eligibilityErrors(values, customerRef?)`: sin variante, `formErrors` de hoy. Con variante (`customerRefSource`, la misma regla de CE3, sin copiarla), valida el formulario que se guarda (`idOnlySnapshot`: nombre y correo de Siigo) y descarta `firstName`, `lastName`, `address`, `cityKey` y `fiscalResponsibility`. Quedan off D18, D20 y D22. Siguen activos D19 (documento), D21 (teléfono, que el snapshot guarda), D23 y D24.
  - `emissionEligibility.ts`: `EmissionInput.customerRef?: CustomerRefInput` (el mismo objeto que recibe `submitEmission`). `DirectContext` lo excluye: el camino directo no envía la variante, así que el botón directo no puede divergir del envío. Nadie lo pasa todavía: lo conecta CE5.
- **Evidence gate (plan §4):**
  1. Documentado: sí, Siigo exige solo `identification` (H1).
  2. Nativo: sí, el mismo `POST /v1/invoices`; el correo sale del `GET /v1/customers` del cajón.
  3. Posible en los datos: 423/435 clientes existen en Siigo. Sin medir que esta cuenta acepte el cuerpo reducido: lo mide CE8.
  4. Radio: sin `customerRef`, con la bandera apagada, o con un cliente nuevo, sin confirmar, sin correo, sin nombre o consumidor final, los bloqueos son los de hoy (test de igualdad). Con la variante, el botón se habilita solo cuando `submitEmission` arma la referencia (test de acuerdo botón ↔ envío).
- **Tests (RED confirmado, 4/17 con stub):** `idOnlyEligibility.test.ts` (17).
  - Reexportación idéntica.
  - Existente + dirección, ciudad y nombres vacíos ⇒ sin D18/D20/D22.
  - Nuevo + dirección vacía ⇒ D22.
  - 6 estados sin variante ⇒ bloqueos idénticos a hoy.
  - Consumidor final.
  - D19, D21, D23, D24, D16 y D17 siguen.
  - Sin bloqueos ⇒ `submitEmission` envía la referencia exacta.
  - `emissionEligibility.test.ts`, golden de contado y `QuickEditDrawer.payload.test.ts.snap` sin editar y verdes.
- **`/code-review high`:** 3 hallazgos, todos para CE5 (fuera de los archivos de CE4):
  - `useSiigoCustomer` no expone el documento consultado: tras ✎, un `found` viejo habilitaría la variante con otro documento. CE5 debe pasar `customerRef` solo si coincide con `values.identificationNumber`.
  - `QuickEditDrawer.tsx:44` muestra los errores de campo con `formErrors`: CE5 debe usar `eligibilityErrors` para que los campos y el botón coincidan.
  - Un teléfono inválido sigue dando D21: CE5 debe dejarlo visible (`drawerCustomerView` ya muestra los campos marcados).
- **Gates:** `tsc` ✔, `vitest` 336 archivos / 7319 ✔ (236 skipped), `next build` ✔.
- **`wc -l`:**
  - Bajan: `emissionEligibility.ts` 150 → 149.
  - Sin cambio: `provetToSiigo.ts` 463, `consultationQueue.ts` 599, `errorTranslator.ts` 653.
  - Nuevo: `idOnlyEligibility.ts` 28.
- **Siguiente:** `/clear` y `/subtarea CE5` (Sonnet + `frontend-stack`), con los 3 puntos de arriba.

#### CE5 ✅ (2026-11-22)
- **Qué:** el cajón activa la variante «solo documento» (CE2–CE4 ya existían; nadie la pasaba).
  - **Bandera:** `src/hooks/serverModeRead.ts` (nuevo, 31): una sola lectura de `GET /api/emission-mode` (`mode` + `customerIdOnly`). Solo el booleano `true` la enciende. `useEmissionOptions` guarda esa lectura y expone `customerIdOnly`; refresco: el de `emissionModeSync.ts` (aviso al guardar, volver a la pestaña, sondeo de 60 s). `nextServerRead`: una relectura fallida conserva la última confirmada; sin lectura previa, apagada. El chip de la barra no cambia (`fetchServerMode` sigue igual, ahora en el archivo nuevo y reexportado).
  - **Hallazgo 1 del code-review de CE4 (documento viejo):** `useSiigoCustomer` guarda cada respuesta con su documento (`settledCustomerState`): una respuesta de otro documento (tras ✎, antes de que corra el efecto) se ve como «consultando», nunca habilita la variante.
  - **Hallazgos 2 y 3:** `useDrawerCustomer` calcula `customerRef = { enabled, siigo }` y los errores con `eligibilityErrors(values, customerRef)`; el cajón usa esos errores para campos **y** botón (`emissionBlockers` recibe el mismo `customerRef`), así coinciden. Un teléfono inválido sigue dando D21 y su campo sigue visible.
  - **Envío:** el cajón pasa `customerRef` a `onSubmit` → `submitInvoice` → `submitEmission`; el reenvío F.8 («Emitir de todos modos») lo conserva en `externalMatch`, para armar el mismo cuerpo. Camino directo: sin cambio.
  - **Vista:** `drawerCustomerView` gana `idOnly` (solo con Siigo `found`, no consumidor final); `DrawerCustomerBlock` muestra la nota «Siigo ya tiene a este cliente: la factura se envía solo con su documento…». Estados nuevo, sin confirmar, sin correo en Siigo (P-CE2) y consumidor final: idénticos a hoy.
- **Evidence gate:** sin guard nuevo; usa `customerRefSource` (CE3), la única regla. Blast radius: bandera apagada o desconocida ⇒ cajón y cuerpo de hoy. Si la pantalla y el servidor discreparan, el servidor sigue rechazando la variante con la bandera apagada (`customer_id_only_disabled`, CE2/CE6) y el panel dice «recargue».
- **Tests (RED confirmado, 13 fallos sin la implementación):** `QuickEditDrawer.soloDocumento.test.ts` (10: bandera encendida/apagada, nuevo, sin correo, sin confirmar, consumidor final, D21, `customerRef` llega a `onSubmit`), `siigoCustomerLookup.test.ts` +4, `emissionOptionsStorage.test.ts` +2, `emissionModeSync.test.ts` +3 (y el chequeo de `no-store` apunta al archivo nuevo), `drawerCustomerView.test.ts` +2. Golden de contado, `emissionEligibility.test.ts`, `QuickEditDrawer.test.ts` y el snapshot del payload sin editar y verdes.
- **Gates:** `tsc` ✔, `vitest` 337 archivos / 7340 ✔ (236 skipped), `next build` ✔. Playwright: es CE7.
- **`wc -l` (antes → después):** `useEmissionOptions.ts` 213 → 212, `emissionOptionsStorage.ts` 224 → 214, `useInvoiceEmission.ts` 110 → 110, `QuickEditDrawer.tsx` 142 → 143, `invoiceEmissionClient.ts` 136 → 137, `useDrawerCustomer.ts` 40 → 50, `drawerCustomerView.ts` 96 → 102, `DrawerCustomerBlock.tsx` 99 → 102. Los archivos sobre 150 no crecen.
- **Para Jean:** nada nuevo. La bandera sigue apagada en Vercel hasta CE8.
- **Siguiente:** `/clear` y `/subtarea CE7` (Sonnet + `run`).

#### CE7 ✅ (2026-11-22)
- **Qué:** prueba en navegador (Playwright, Chromium real) del cajón con la bandera `CUSTOMER_ID_ONLY_ENABLED` encendida y apagada, y texto de ayuda nuevo. Entorno de `docs/ui/captura/README.md`: Postgres 16 local con datos ficticios, `next start -p 3100`, y `/api/emission-mode`, `/api/siigo-customer`, `/api/catalogs`, `/api/consultations` e `/api/invoices` interceptados en el navegador (no toca producción ni sandbox). Script en el scratchpad de la sesión, fuera de git.
- **Resultado (8 escenarios × bandera, 0 `pageerror`):**
  - **Encendida:** existente con correo en Siigo (mismo nombre u otro) ⇒ nota «solo con su documento», **ningún campo**, y el `POST /api/invoices` lleva `customer = { id_type, identification, branch_office: 0, contacts: [{ email de Siigo }] }`. Existente **con dirección vacía en Provet** ⇒ botón activo y la misma variante (CE4). Existente sin correo en Siigo ⇒ campos y cuerpo completo (P-CE2). Nuevo ⇒ «Crear cliente y emitir», campos de hoy y cuerpo completo; con dirección vacía el botón queda apagado (D22). Sin confirmar (Siigo 503) ⇒ campos de hoy, cuerpo completo. Consumidor final ⇒ cuerpo completo con `222222222222`.
  - **Apagada:** ninguna nota, cuerpo completo en todos los estados. Existente con dirección vacía ⇒ botón apagado y el campo **Dirección** a la vista (opción A, como antes de CE).
- **Hallazgo de entorno:** el catálogo interceptado debe traer `version` y `syncedAt` (`serverCatalogSchema`); sin ellos el panel bloquea con «catálogo de Siigo sin confirmar». No es un fallo de la app.
- **Textos:** término nuevo `solo-documento` («Solo con su documento») en `src/content/ayuda.ts`, `estado: "aprobado"` (Jean lo aprobó el 2026-11-22; nació `porRevisar`), citado en `terminos` de `facturar`; texto completo y detalle para el personal en `docs/ayuda/TEXTOS.md` («POR REVISAR · Solo con su documento»). La pantalla `facturar` (aprobada) no cambia de texto ni de estado.
- **Tests (RED confirmado, 2 fallos sin `ayuda.ts`):** `ayuda.test.ts`: pendientes = `["termino:solo-documento"]`; el término no sale en `terminosVisibles(facturar)` y lo aprobado sí.
- **Evidence gate:** no hay guard; solo prueba y texto.
- **Gates:** `tsc` ✔, `vitest` 337 archivos / 7341 ✔ (236 skipped), `next build` ✔.
- **`wc -l`:** sin cambios en `src/services`, `src/mappers` ni `src/components`; `ayuda.ts` 451 → 453 (`src/content` fuera de la regla).
- **Para Jean:** (1) ~~«sí» al texto `solo-documento`~~ hecho. (2) CE8: encender la bandera en Vercel con el contador y emitir **una** factura a un cliente que ya existe en Siigo y tiene correo (§7 del plan); la prueba de hoy no mide que Siigo acepte el cuerpo reducido.
- **Siguiente:** CE8 (Jean). Plan CE: CE0–CE7 ✅.

### Resolved — Plan CP

Plan `docs/PLAN_CAJON_PULIDO.md` (pulido del cajón), **aprobado por Jean el 2026-11-22**. Tareas CP0…CP7 en §1, estado en §5. Solo presentación.

#### CP1 ✅ (2026-11-22)
- **Qué:** mockup `docs/ui/mockups/34-cajon-pulido.html` (enlazado en `index.html`), 5 casos × 3 anchos (480 / 560 / 640 px), datos ficticios: (A) cliente nuevo plegado en verde y abierto con la dirección en rojo, (B) existente con correo largo que parte la línea, (C) 20 ítems sin producto con aviso agrupado y detalle cerrado, (D) lista «nombre ····· cantidad × valor» con scroll propio. Revisado en Chromium: sin desborde horizontal en ningún caso, 0 errores de página.
- **Sin código ni tests:** los gates no aplican; no se tocó `src/`.
- **Aprobado por Jean el 2026-11-22**, con un ajuste (P-CP5): en un cliente existente el cajón dice con claridad «La factura sale con los datos de Siigo» (entra en CP2). Elegir el ancho se decide midiendo en CP6.
- **Siguiente:** `/subtarea CP2` y `/subtarea CP3` (no necesitan el mockup); tras su «aprobado», CP4 y CP5.

#### CP2 ✅ (2026-11-22)
- **Qué:** `DrawerCustomerBlock.tsx`: la tabla Provet ↔ «Sale en la factura» pasa a filas apiladas (etiqueta arriba, dato a todo el ancho, `min-w-0` + `break-words`), sin `<table>` ni scroll horizontal; etiqueta «Sale en la factura · dato de Siigo». Nota P-CP5 con la bandera encendida: «**La factura sale con los datos de Siigo.** Siigo ya tiene a este cliente: se envía solo su documento y Siigo usa su nombre, su correo y su dirección. Para cambiarlos, edite el cliente en Siigo Nube.»; apagada no sale (como hoy).
- **Tests:** `DrawerCustomerBlock.test.ts` +2 (RED confirmado: estructura apilada con correo de 70 caracteres; nota P-CP5); `QuickEditDrawer.soloDocumento.test.ts` cambia la frase buscada a «La factura sale con los datos de Siigo» (misma lógica bandera on/off).
- **Glosario:** el término `solo-documento` se renombra a «La factura sale con los datos de Siigo» en `ayuda.ts` (`ayuda.test.ts` exige que el nombre exista en pantalla). Globo y `estado: "aprobado"` sin cambios; **Jean: confirme el nombre** (y si quiere, el globo).
- **Gates:** `tsc` 0 errores · `vitest` 337 archivos / 7343 tests verdes (16 skipped, 236 skipped tests) · `next build` OK. Emisión, snap y golden intactos.
- **`wc -l`:** `DrawerCustomerBlock.tsx` 102 → 110 (≤ 150).
- **Siguiente:** `/subtarea CP3` (Sonnet).

#### CP3 ✅ (2026-11-22)
- **Qué:** el detalle de ítems del cajón **nunca** se abre solo (`QuickEditDrawer.tsx`: `open={f.itemsOpen ?? false}`, Δ 0 líneas). El aviso de ítems sin producto (`DrawerDataAlerts.tsx`) sale **una vez** y agrupado por nombre («20 ítems no tienen producto en Siigo: «Medicamento Recetado» ×14, «GASES VENOSOS» ×6»); el detalle plegable (códigos distintos, máx. 5 y «y N más») ahora lo ven también administradores, sin repetir el texto. Mapper puro nuevo `src/mappers/unmappedSummary.ts`. El botón sigue bloqueado (D15, `emissionEligibility.ts` intacto) y el motivo «producto en Siigo de N ítems» no cambia.
- **Tests:** `unmappedSummary.test.ts` (3: 4 grupos, texto, detalle) y +1 en `QuickEditDrawer.test.ts` (20 ítems: aviso agrupado, detalle cerrado, sin `<table>`, botón bloqueado). RED confirmado antes. Un assert de `QuickEditDrawer.test.ts` (insignia «Sin producto en Siigo» con el detalle autoabierto) pasa a `not.toContain`: la insignia con el detalle abierto ya la cubre `DrawerPaymentParts.test.ts`.
- **Gates:** `tsc` ✔, `vitest` 7347 ✔, `next build` ✔.
- **`wc -l` antes → después:** `QuickEditDrawer.tsx` 143 → 143; `DrawerDataAlerts.tsx` 97 → 99; `unmappedSummary.ts` nuevo 42. `useQuickEditForm.ts` sin cambios (65).
- **Evidence gate:** no hay guard nuevo (solo presentación; el bloqueo es el de hoy).

#### CP4 ✅ (2026-11-22)
- **Qué:** `DrawerCustomerFold.tsx` (nuevo): resumen de una línea (insignia, nombre, documento, chips ✓/✗, «ver datos / ocultar», `aria-expanded`) y `customerFoldOpen` (error ⇒ abierto; si no, la elección de la persona, cerrado por defecto). `DrawerCustomerSection.tsx` pliega solo el estado `new` (el cuerpo queda montado con `hidden`: los ids `qe-*` siguen en el DOM). `useQuickEditForm.ts`: `customerOpen` (se reinicia al cambiar de fila; `reveal()` lo abre, así «Corregir…» alcanza el campo).
- **Tests:** `DrawerCustomerFold.test.ts` (RED confirmado: módulo inexistente): todo en verde ⇒ cerrado; dirección vacía ⇒ abierto aunque se haya cerrado; chip ✗; ids `qe-*` con el cuerpo oculto; el existente no lleva pliegue.
- **Gates:** `tsc` ✔, `vitest` 7355 ✔ (339 archivos), `next build` ✔. Emisión, Zod, `src/app/api/**` y snapshots sin tocar.
- **`wc -l` antes → después:** `DrawerCustomerSection.tsx` 71 → 81 · `useQuickEditForm.ts` 65 → 69 · `QuickEditDrawer.tsx` 143 → 143 · `DrawerCustomerFold.tsx` nuevo 36.
- **Refresco:** sin dato de servidor nuevo (estado local del cajón).
- **Siguiente:** `/subtarea CP5` (Sonnet).

#### CP5 ✅ (2026-11-22)
- **Qué:** `DrawerItemsFold.tsx`: el detalle abierto deja de ser `<table>` y pasa a una fila por ítem «nombre ····· cantidad × valor» (puntos guía, nombre cortado con `title`, insignia «Sin producto en Siigo» en línea, valor con `drawerMoney`, lista con alto máximo 190 px y scroll). Plegado y `onToggle` sin cambios.
- **Tests:** `DrawerPaymentParts.test.ts` (RED confirmado: seguía habiendo `<table>`): sin tabla, una fila por ítem, `N ×`, valor, puntos, `title`, una insignia.
- **Gates:** `tsc` ✔, `vitest` 7355 ✔, `next build` ✔. Emisión, Zod, `src/app/api/**` y snapshots sin tocar.
- **`wc -l` antes → después:** `DrawerItemsFold.tsx` 31 → 30.
- **Refresco:** sin dato de servidor nuevo.
- **Siguiente:** `/subtarea CP6` (Sonnet; ya están CP3, CP4 y CP5).

#### CP7 ✅ (2026-11-22)
- **Qué:** prueba en Playwright (Chromium real) del cajón «Facturar factura» sobre la **app real** (`next build` + `next start -p 3100`, Postgres 16 local con datos ficticios, entorno de `docs/ui/captura/README.md`; `/api/consultations`, `/api/catalogs`, `/api/emission-mode` con `customerIdOnly: true` y `/api/siigo-customer` interceptados en el navegador: no toca producción ni sandbox). Script en el scratchpad, fuera de git. Sin cambios en `src/`.
- **Resultado (5 casos × 1366 y 1920 px, 0 `pageerror`):**
  - Ancho del cajón **640 px** en ambos; **0 scroll horizontal**, 0 `<table>` en todos.
  - **Existente con correo distinto** y **existente con correo largo (97 caracteres)**: nota «La factura sale con los datos de Siigo», etiqueta «Sale en la factura · dato de Siigo»; el correo parte la línea y no se sale.
  - **Existente sin correo en Siigo:** sin nota, campos de hoy (P-CE2).
  - **Cliente nuevo:** plegado a una línea (nombre, documento, chips ✓) con todo en verde; botón «Crear cliente y emitir».
  - **20 ítems sin producto:** aviso **una sola vez**, agrupado (««Medicamento Recetado» ×14, «GASES VENOSOS» ×6»), detalle de ítems cerrado, botón bloqueado con el motivo «producto en Siigo de 20 ítems».
- **Textos:** sin cambios (`ayuda.ts` y `TEXTOS.md` no se tocaron). **Jean:** el nombre del término «La factura sale con los datos de Siigo» (CP2) sigue por confirmar.
- **Gates:** `tsc` ✔, `vitest` 339 archivos / 7356 ✔, `next build` ✔ (sin cambios de código desde CP6).
- **`wc -l`:** sin cambios en `src/`.
- **Plan CP: CP0–CP7 ✅.**

#### CP8 ✅ fila de la cola sin aviso falso de dirección (2026-11-22)
- **Qué:** con `CUSTOMER_ID_ONLY_ENABLED` encendida, si lo **único** que bloquea la fila es la dirección/ciudad (D22), la cola no muestra el aviso «Falta dirección o ciudad del cliente» ni el «Facturar» gris: queda solo «Revisar y facturar» (la fila no consulta a Siigo; el cajón sí sabe si el cliente existe). Cualquier otro bloqueo o la bandera apagada: la fila de hoy. Lectura nueva `reviewOnly` en `rowEmitReadiness` (`quickEmitReadiness.ts`), `QueueRowActions.tsx` la respeta, `page.tsx` pasa `options.customerIdOnly`. La emisión, `emissionEligibility.ts` y el cajón no cambian.
- **Tests:** `quickEmitReadiness.soloDocumento.test.ts` (5; RED confirmado: 2 fallaban sin la lectura): bandera encendida + solo D22 ⇒ un botón y sin aviso; bandera apagada/ausente, otro bloqueo además de D22 y fila lista ⇒ como hoy.
- **Gates:** `tsc` ✔, `vitest` 340 archivos / 7361 ✔, `next build` ✔.
- **`wc -l`:** `quickEmitReadiness.ts` 90 → 93; `QueueRowActions.tsx` 148 → 149.
- **Refresco:** sin dato de servidor nuevo (la bandera ya la refresca `emissionModeSync.ts`).
- **Costo conocido:** en un cliente **nuevo** la fila ya no avisa la dirección faltante; se ve en rojo al abrir el cajón, que sigue exigiéndola.

#### CP9 ✅ aviso de nota crédito parcial según la forma de pago (2026-11-23)
- **Qué:** el aviso del cajón «Esta consulta tiene una nota crédito parcial en Provet» decía siempre que la nota «se emite después, aparte, desde "Notas crédito pendientes"», falso con la factura a crédito (la app no la emite: `creditModeBlock.ts`). Ahora `partialCreditNoteAlertText(mode)` (`src/mappers/partialCreditNoteAlert.ts`, pura, 14 líneas): **contado** ⇒ el texto de siempre; **crédito** ⇒ «la nota crédito de la devolución se hace después en Siigo Nube con el área que corresponde, y se marca «Ya la hice en Siigo» en la pestaña «Notas crédito»»; **modo sin leer** ⇒ neutro, no afirma quién la emite. El modo (`options.mapping?.invoicePaymentMode`) ya llegaba al cajón; ahora baja hasta `DrawerDataAlerts` por `DrawerAlerts`. La emisión, la casilla de confirmación y los bloqueos no cambian. Texto nuevo de interfaz, redactado en esta sesión con el «sí» de Jean a corregirlo; **Jean: revise la redacción**.
- **Tests:** `QuickEditDrawer.notaCreditoModo.test.ts` (3; RED confirmado: 2 fallaban): crédito, contado y modo sin leer.
- **Revisión de la pestaña «Notas crédito» (Chromium sobre la app arrancada, cola simulada con filas de contado, crédito y total a crédito, selector en crédito):** filas a crédito ⇒ insignia «Factura a crédito», nota «hacer en Siigo Nube con el área que corresponde» y botón «Ya la hice en Siigo», sin «Emitir» ni «Ir a la factura»; fila de contado lista ⇒ «Emitir nota crédito»; chips «N a crédito: hacer en Siigo Nube» y «N lista para emitir» (solo contado); aviso «Modo actual: crédito…»; 0 errores de página. Los fixtures de `docs/ui/captura/fixtures.cjs` están viejos (faltan `documentKey`, `originKind`, `alert`, `businessDaysPending`): el esquema del cliente los rechaza y la pestaña muestra «No se pudo consultar Provet». No es un fallo de la app; no se tocaron.
- **Gates:** `tsc` ✔, `vitest` ✔, `next build` ✔.
- **`wc -l`:** `DrawerDataAlerts.tsx` 99 → 103, `DrawerAlerts.tsx` 123 → 125, `QuickEditDrawer.tsx` 143 → 143.

#### CP10 ✅ pestaña «Notas crédito»: columna «Pago» y filtros (2026-11-23)
- **Qué:** columna **«Pago»** (Contado · Crédito · Sin confirmar; «—» donde el modo no aplica: falta la factura, hecha fuera de la app; oculta bajo 1024 px porque la insignia de «Estado» ya lo dice) y barra con dos menús multiselección, **«Estado ▾»** (Vencidas · Lista para emitir · Hacer en Siigo Nube · Falta la factura · Por revisar) y **«Pago ▾»** (Contado · Crédito · Sin confirmar), con el número de cada opción, «Mostrando N de M» y «Quitar filtros». Dentro de un menú es «o», entre menús «y»; una fila sin modo nunca coincide con una opción de «Pago» (no se trata como contado). Los criterios de estado son los de los chips. Un filtro sin coincidencias dice «Ninguna devolución coincide con el filtro», nunca «No hay devoluciones por emitir». Solo pantalla: servidor, emisión, `creditNoteRowPolicy.ts` y los chips de resumen (cuentan todas las filas) no cambian. Mapper nuevo `creditNoteQueueFilter.ts` (62), `CreditNoteQueueFilters.tsx` (38), `CreditNoteQueueHead.tsx` (21; el encabezado salió del panel); reutiliza `QueueFilterMenu`.
- **Refresco:** el filtro es estado local del panel y sobrevive a «Actualizar»; los datos siguen el refresco de la cola (al abrir, tras escribir, «Actualizar»; sin sondeo, H-15).
- **Tests:** `creditNoteQueueFilter.test.ts` (8) y `CreditNoteQueue.filtros.test.ts` (5), RED confirmado. Navegador (Chromium, app arrancada, cola simulada): «Pago ▾ → Crédito» deja 2 de 5 con «Mostrando 2 de 5»; «Estado ▾ → Lista para emitir» encima ⇒ aviso de sin coincidencias; «Quitar filtros» vuelve a 5; 0 errores de página.
- **Gates:** `tsc` ✔, `vitest` ✔, `next build` ✔.
- **`wc -l`:** `CreditNoteQueuePanel.tsx` 149 → 146; `CreditNoteQueueRow.tsx` 87 → 90.
- **Límite conocido:** los números de las opciones cuentan todas las filas, no las ya filtradas: combinar dos filtros puede dar cero.

#### CP11 ✅ pestaña «Notas crédito»: sin aviso azul ni chips (2026-11-23)
- **Qué (pedido de Jean):** se quitan el aviso azul sobre la tabla («Son devoluciones que alguien registró en Provet… Modo actual: crédito…», NP4 decisión 5) y los chips de conteo del encabezado («N vencidas», «N listas para emitir», «N a crédito: hacer en Siigo Nube», «N esperan la factura», «N por revisar»). El resumen vive solo en los menús **«Estado»** y **«Pago»**, con el conteo de cada opción (CP10). Se eliminan del código `creditNoteQueueSummary()` y `creditNoteQueueNotice()` (sin uso) y sus tests; `creditNoteQueueFilter.ts` conserva los mismos criterios de estado. El plazo de cada devolución sigue en su fila (insignia roja «Vencida…» y «Vence …») y la insignia roja de la pestaña (`cn-tab-badge`) sigue contando las vencidas.
- **Tests:** `CreditNoteQueuePanel.test.ts` (bloque «Encabezado sin aviso azul ni chips», RED confirmado: 3 fallaban; se ajustan los asserts que buscaban chips y el del aviso con el umbral), `CreditNoteQueue.filtros.test.ts`, y se quitan los de `creditNoteQueueSummary.test.ts` que probaban chips y aviso.
- **Documentación:** `docs/ayuda/TEXTOS.md` (aviso y chip NP4 marcados como retirados), `GUIA_CREDITO.md` y `GUIA_NOTAS_CREDITO.html` (pregunta «¿contado o a crédito?» ahora cita la columna y el filtro «Pago»). Los dibujos de ejemplo de la guía HTML conservan chips: son ilustraciones, no se tocaron.
- **Navegador (Chromium, app arrancada):** encabezado solo con el título, «Actualizado…», «¿Cómo funciona?» y «Actualizar»; barra «Estado ▾ / Pago ▾»; 0 errores de página.
- **Gates:** `tsc` ✔, `vitest` 343 archivos / 7366 ✔, `next build` ✔.
- **`wc -l`:** `CreditNoteQueuePanel.tsx` 146 → 136.
- **Costo conocido:** ya no se ve «a la vista» cuántas están vencidas o listas sin abrir el menú «Estado». Es lo pedido.

#### CP12 ✅ el número de la devolución es el de Provet (2026-11-23)
- **Qué:** la pestaña «Notas crédito» mostraba «Devolución #7731» con `provetCreditNoteId`, el id interno de la URL de Provet, que el personal no ve. Medición en producción (`scripts/medir-numero-devolucion.ts`, solo lectura; `EVIDENCIA_APIS.md` §2.16): las 212 notas crédito traen `invoice_number` de 11 dígitos, sin prefijo, y `id` nunca coincide. Ahora el ítem de la cola lleva `creditNoteNumber` (`invoice_number` de la nota, con `invoice_prefix-` si hubiera; `null` sin número, nunca cae al id) y se muestra «Devolución 11240000134» en la fila, la lista de marcadas, el diálogo «Ya la hice en Siigo» y el cajón de nota crédito parcial (`creditNoteLabel`, mapper puro nuevo). Sin número: «Devolución sin número (Provet #id)». `provetCreditNoteId` sigue siendo la clave técnica de claims, marcas y emisión: nada de eso cambia.
- **Sin cambio (anotado):** `InvoiceClaimsPanel` (Ajustes → Herramientas) todavía rotula con el id interno (`Devolución #id de Provet`): sus datos salen de la tabla de claims, que solo guarda el id.
- **Falta confirmar a ojo (Jean):** que ese número coincide con el de la pantalla «Devoluciones» de Provet. Los datos lo dicen (única columna con forma de número de documento), no se vio en pantalla.
- **Tests:** `creditNoteLabel.test.ts` (2), `creditNoteQueue.test.ts` (+3: número de la nota, prefijo, borrador), `CreditNoteQueuePanel.test.ts` (+2), RED confirmado (módulo inexistente y 3 fallos). Se actualizan los tests que fijaban «Devolución #id».
- **Refresco:** sin dato nuevo de servidor más allá del campo en la misma respuesta de la cola (al abrir, tras escribir, «Actualizar»).
- **Gates:** `tsc` ✔, `vitest` ✔, `next build` ✔.

#### CP13 ✅ aviso de nota crédito parcial del cajón: dos fallas de redacción (2026-11-23)
- **Qué:** `partialCreditNoteAlertText` (CP9) decía «la factura ordinaria **(arriba)**», pero el aviso ya va arriba del cajón y no hay nada que señalar, y mandaba a «**Notas crédito pendientes**», que es el título del panel; la pestaña se llama «Notas crédito». Ahora: «Se emite la factura ordinaria por su valor completo; la nota crédito se emite después, aparte, desde la pestaña «Notas crédito». Confirme abajo antes de emitir.» (contado); crédito y modo sin leer igual sin «(arriba)». Solo texto; la emisión y la casilla no cambian.
- **Tests:** `QuickEditDrawer.notaCreditoModo.test.ts` ajustado (RED confirmado: fallaban los 3 casos).
- **Gates:** `tsc` ✔, `vitest` 344 archivos / 7373 ✔, `next build` ✔.

### Plan UX: UX8 ✅ Ayuda alineada con la pantalla (Y-01, Y-02, Y-03, H-03, AJ-01) (2026-11-23)
- **Texto aprobado por Jean el 2026-11-23 («tienes mi sí»):** las correcciones propuestas en el informe. `ayuda.ts`: Historial «Pulse **PDF** o el ojo (**Ver lo que se envió**)»; Anular «abra **⋯** en la fila y elija **Anular factura**»; Conexiones «Provet, Siigo y la DIAN responden»; Catálogo sin la nota C1/C2 (ahora explica Métodos de pago); Paneles: «Pendientes antiguos» = ventas viejas nunca facturadas aquí; Cola: «**Todas** (o **Otras**, si aparece)». Y-01: `guiaHref()` en `ayuda.ts`; «Ver la guía completa» abre `/ayuda?guia=admin#id` en pantallas de administración. Y-03 :390/:391 ya estaban en UX3.
- Test `src/content/ayuda.ux8.test.ts` (5, RED confirmado antes). Gates: `tsc` ✔, `vitest` 7465 ✔, `next build` ✔. `wc -l`: `AyudaBoton.tsx` sin crecer en lógica (import + href); `ayuda.ts` 453→458 (`src/content`, fuera del límite). Refresh: sin cambios.

## Last Update

### Facturas sin DIAN: rama `fix/facturas-sin-dian-2026-12-17` (2026-12-17, pedido de Jean)
- Tres arreglos con tests (detalle en `### Resolved — Facturas sin DIAN`): obsequio $0 y líneas negativas paran antes de Siigo con mensaje claro; la auditoría guarda la consulta y los campos de un envío rechazado; las facturas recuperadas quedan con `stamp_requested` para que el refresco DIAN las relea. Sin deploy, sin cambios en la base.
- **Pendiente de Jean:** revisar la rama (y el cambio del test C-16); decidir si se corrige `stamp_requested` en las 5 filas existentes o se revisan a mano con «Consultar DIAN»; liberar 11260011846 en el panel tras mirar Siigo Nube.

### «Crear usuario» rediseñado: solo el usuario, sin «Recepción» sola (2026-11-23, pedido de Jean)
- **Usuario sin dominio:** el formulario pide **Usuario** con `@38plus.com` fijo al lado y muestra «Entrará con ana@38plus.com»; arma el correo con `src/mappers/staffUsername.ts` (`parseUsername`/`usernameToEmail`, 2–40 caracteres `a-z 0-9 . _ -`, minúsculas, sin `@`). El contrato de `POST /api/settings/users` no cambia: sigue recibiendo `email` y lo valida igual (`parseEmail`). **El inicio de sesión no cambia:** se entra con el correo completo.
- **Roles al crear:** solo **Recepción con catálogo** (`mapper`, la elegida de inicio) y **Administración** (`admin`), como dos tarjetas de radio con lo que hace cada una. `createStaffUserBodySchema` usa `CREATABLE_ROLES = ["mapper","admin"]`: un `POST` con `employee` es 400. **Las cuentas `employee` existentes siguen funcionando** (etiqueta «Recepción») y `scripts/usuarios.ts` aún puede crearlas.
- **Ayuda:** `ayuda.ts` (pantalla «usuarios», pasos 2 y 3 de la guía de administración) deja de decir «correo» al crear; texto aprobado cambiado por pedido de Jean.
- **Evidence gate:** (1) decisión de la clínica; (2) n/a; (3) posible; (4) **radio:** un usuario mal escrito crea una cuenta con otro correo (se corrige con «Desactivar»); no toca la emisión.
- **Tests:** `staffUsername.test.ts` (nuevo, RED antes), `staffUserAdmin.test.ts`, `settings/users/route.test.ts`, `UsersPanel.test.ts`. **Gates:** `tsc` ✔, `vitest` ✔ (370 archivos / 7660), `next build` ✔. `UserCreateDrawer` 104→128 líneas. **No se probó a ojo en el navegador.**

### Revisión del IVA: Siigo contra Provet después de emitir (2026-11-23, pedido de Jean)
- **Hallazgo:** la app manda a Siigo el valor con IVA de Provet (`taxed_price`), así que el **total** siempre coincide; el **IVA** lo decide Siigo con el impuesto del producto mapeado. `sum_vat`/`vat_percentage` de Provet se leían (`provetApi.ts`) pero nada los comparaba. Si Provet cobra 19% a un ítem cuyo producto Siigo está mapeado como excluido, el total cuadra y la DIAN recibe otro IVA, sin aviso.
- **Qué cambia (solo avisa, no bloquea):** `src/mappers/vatCrossCheck.ts` (`crossCheckVat`, puro, 54 líneas) compara Σ `sum_vat` de las filas de Provet con Σ `items[].taxes[].value` de la respuesta de Siigo, a centavos, con tolerancia de 1 centavo por línea. `POST /api/invoices` lo corre en `emitted` y escribe el evento `invoice.vat_check` (`ok` si coincide; `uncertain` si no coincide o no se pudo comprobar). `code`: `match`, `mismatch`, `no_provet_rows`, `provet_vat_missing`, `siigo_taxes_missing`; `detail` solo con montos en centavos (`provetVatCents`, `siigoVatCents`). La respuesta HTTP y el flujo de emisión no cambian. **Sin DDL.**
- **Evidence gate:** (1) Provet documenta `sum_vat` («IVA de la línea») y Siigo devuelve `items[].taxes[]` (§3.1); (2) campos nativos, nada a mano; (3) **sin medir en la clínica**: el sandbox usa IVA 12.4%, por eso es alerta y no bloqueo; (4) **radio:** un falso positivo solo deja un evento `uncertain` y un log; la factura ya existe y nada se rechaza.
- **Dónde se ve:** Ajustes → Herramientas → panel «Auditoría» (solo administración), tipo «Facturas»; aparece como «Revisión del IVA (Siigo contra Provet)» (`AUDIT_EVENT_LABELS`), con el resultado en «Detalle técnico» (`code` + montos en centavos).
- **Visibilidad (pedido de Jean, mismo día):** `GET /api/audit-events` excluye `invoice.vat_check` (`NOT starts_with`, en SQL, para no romper la paginación) salvo para la cuenta cuyo id de `staff_users` está en `VAT_CHECK_VIEWER_ID` (`src/services/vatCheckViewer.ts`; falla cerrado: sin definir o inválida, nadie lo ve). Hay que definir esa variable en Vercel. El evento solo se guarda en `audit_events`: sin `console.error` ni log de Vercel (quitado a pedido de Jean).
- **Abierto:** mirar `invoice.vat_check` unos días en producción. Si hay `siigo_taxes_missing` constante, la respuesta del POST no trae impuestos y habría que leer `GET /v1/invoices/{id}`; si hay `mismatch` reales, decidir si pasa a advertencia en el cajón o a bloqueo antes de emitir.
- **Tests:** `vatCrossCheck.test.ts` (8, RED confirmado antes) y 3 en `route.test.ts`; `auditedEvents()` ignora `invoice.vat_check` y la prueba del orden de `after()` espera 2 tareas.
- **Gates:** `tsc` ✔, `vitest` ✔ (369 archivos / 7636), `next build` ✔.

### Usuarios: se quita la contraseña temporal de la web (2026-11-23, pedido de Jean)
- **Qué cambia:** «Crear usuario» pide **Contraseña** y **Repita la contraseña** (10–128, `chosenPasswordSchema`); esa contraseña es la **definitiva**: el `INSERT` va con `must_change_password = false` (`INSERT_STAFF_USER_CHOSEN_SQL`) y la persona no es llevada a `/settings/password`. `POST /api/settings/users` exige `password` y **no la devuelve**. Se quita la acción `reset` (contraseña aleatoria) de `PATCH /api/settings/users/[id]`, el botón «Restablecer contraseña», su confirmación, `TemporaryPasswordDialog` y el estado `temp` de `useStaffUsers`. Queda **«Escribir contraseña…»** (`setPassword`, ya definitiva y ya limpiaba el bloqueo del correo).
- **Textos:** `LoginForm` (pista del bloqueo), `ayuda.ts` (**pantalla «usuarios» aprobada el 2026-11-19 y el paso 2 de «entrar»**) y `docs/ayuda/TEXTOS.md`, README §Cuentas. Cambio pedido por Jean; hablaban de una clave temporal que ya no existe.
- **Evidence gate:** (1) decisión de la clínica, no mecanismo del proveedor; (2) n/a; (3) posible; (4) **radio:** quien crea la cuenta conoce la contraseña mientras la persona no la cambie (ella puede en «Cambiar contraseña»); no toca la emisión.
- **Script (`scripts/usuarios.ts`, mismo día, pedido de Jean):** `crear` y `resetear` ya no generan ni imprimen clave temporal: piden la contraseña por teclado (dos veces, sin mostrarla, modo raw; `chosenPasswordSchema`) y es definitiva. No se recibe por argumento ni por tubería (sin terminal con teclado se niega). Se eliminó `src/services/temporaryPassword.ts`, la opción `mustChange` y la rama «forzar cambio»: `INSERT_STAFF_USER_SQL` y `resetStaffPasswordSql` escriben siempre `must_change_password = false`. `listar` muestra «por cambiar» (no «temporal») solo para filas viejas.
- **Queda a propósito:** la columna `must_change_password`, `mcp` en la sesión y `/settings/password` con su aviso: sirven a las **cuentas ya creadas con clave temporal** que aún no la cambiaron. No hay SQL que correr.
- **Gates:** `tsc` ✔, `vitest` ✔ (368 archivos / 7625; 17 / 245 omitidos sin base), `.pg` con Postgres 16 local 17 archivos / 245 ✔, `next build` ✔. Probado el prompt oculto del script en una pty (no se ve lo escrito; la repetición distinta se rechaza antes de conectar). `wc -l`: `UserCreateDrawer` 88→108, `staffAdmin.ts` 153→152.

### Descartes solo admin · rol «Recepción con catálogo» · eliminar cuentas (2026-11-23, pedido de Jean tras la prueba en vivo)
- **1 · «Ya está en Siigo» y «Volver a la lista» solo administración.** `POST`/`DELETE /api/queue-dismissals` pasan de `requireSession` a `requireAdmin` y entran a `ADMIN_ONLY_RULES` (`proxy.ts`). La cola no dibuja el «⋯» de descartar (`QueueTable`: `dismiss={isAdmin}`) ni «Volver a la lista» (`ConsultationReadOnlySummary`) a quien no es admin. **Evidence gate:** (1) decisión de la clínica, no mecanismo del proveedor; (2) n/a; (3) posible; (4) **radio:** un puesto de recepción que necesitaba descartar ahora lo pide a administración; no bloquea emitir una factura válida. Los `.pg` que descartaban con recepción pasan a administración.
- **2 · Rol `mapper` = Recepción + mapear ítems** (la pantalla lo llama «Recepción con catálogo»). Factura, ve cola, historial y notas **como recepción**; además entra a `/settings/mapping` y guarda el mapeo. `SessionRole` = `admin | employee | mapper`. `resolveRouteAccess`: `session` = recepción, mapper o admin; `admin`; `mapping` = mapper o admin (solo `PUT /api/catalog-mapping`). Todo lo de administración le sigue negado igual que a recepción. `proxy.ts`: las dos únicas rutas extra del mapper están en `mapperExtraAccess` (página `/settings/mapping` y `PUT /api/catalog-mapping`). **`PUT /api/catalog-mapping` con rol mapper lee lo guardado y rechaza con 403 `mapping_scope_forbidden`** cualquier campo distinto de `items` (comprobantes, vendedor, formas de pago, modo contado/crédito, «Facturar directo», ciudad/responsabilidad por defecto) antes del `UPDATE`; el `version = $6` cierra la carrera. La pantalla del mapper guarda sus ítems sobre lo último que el servidor confirmó (`withServerScope`), oculta las secciones de administración y el botón de sincronizar catálogos (admin). **El mapeo es global:** vive en `catalog_mapping` (fila `id = 1`), igual para todos los puestos (cada uno lo relee en ≤ 60 s).
- **Evidence gate del rol:** (1) decisión de la clínica; (2) n/a; (3) posible; (4) **radio:** un fallo del rol afecta solo a quien lo tiene; la ruta de emisión no cambia. El mapper emite, así que **sus emisiones se auditan como `mapper`** (`actor_role`), no como «employee».
- **Auditoría y cookie:** `AUDIT_ACTOR_ROLES` y el `detail.role` de `auth.login`/`staff.user_created` aceptan `mapper` (el sanitizador borraba el `detail` con un rol desconocido; lo destapó un test); `mapping_scope_forbidden: 403` entra a `CATALOG_MAPPING_REFUSALS`. Cookie `vet_role` = `mapper`; la barra y el menú de Ajustes dibujan lo de recepción + Catálogo (`roleCookie.ts`, `settingsNav`). Crear la cuenta: Ajustes → Usuarios, o `scripts/usuarios.ts --rol mapeo`. Los bloqueos de edición de la cola lo cuentan como «employee» (su CHECK no cambia).
- **3 · Eliminar cuentas (no administración).** Acción `delete` en `PATCH /api/settings/users/[id]` (solo admin): `deletionVerdict` niega las cuentas de administración (también la propia y cualquier rol ilegible); el `DELETE` va en la misma transacción que el evento `staff.user_deleted` (sin nombre ni correo). La base lo rechaza (23503) si la persona **emitió, descartó o confirmó** algo a su nombre (`invoice_claims.attempt_by/emitted_by/annulled_by`, `queue_dismissals`, `credit_note_outside_marks`, recibos…): respuesta 409 «Desactívela», y se deshace todo, evento incluido. Si se elimina, sus eventos de auditoría viejos quedan sin su id (`ON DELETE SET NULL`). Botón «Eliminar» en la fila con confirmación; nunca en administración ni en la propia. Probado contra Postgres real, incluida la carrera de dos eliminaciones a la vez.
- **✅ SQL aplicado en producción (2026-11-23, a pedido de Jean):** `docs/sql/SQL_M_rol_mapeo.sql` corrido en el proyecto Supabase `fact-elect-vet` (`ulnjhviyjcexuvddfepq`). Verificado: `staff_users_role_check` admite `admin, employee, mapper`; `audit_events_actor_role_check` admite `admin, employee, mapper, anonymous, system`; 0 filas fuera. Probado antes en Postgres 16 (`mapperRoleDdl.pg.test.ts`). `consultation_edit_locks.editing_role` no se toca.
- **Límites conocidos:** la ayuda «Ya está en Siigo» (`ayuda.ts`, texto aprobado) aún no dice «solo administración»; cambiarla pide el «sí» de Jean. El mapper fija el código y los impuestos de un ítem como un admin; el servidor no los valida contra el catálogo sincronizado en el `PUT` (igual que antes para admin). Eliminar no se ofrece para quien ya emitió: se desactiva.
- **Gates:** `tsc` ✔, `vitest` 368 archivos / 7622 ✔ (17 / 245 omitidos sin base), `.pg` con Postgres 16 local 17 archivos / 245 ✔, `next build` ✔. `wc -l` de lo tocado: `routeAuthz.ts` 114→127, `catalogMappingScope.ts` 57 (nuevo), `mapperRoutes.ts` 17 (nuevo), `roleCookie.ts` 27 (nuevo), `staffAdminDelete.ts` 29 (nuevo, para no crecer `staffAdmin.ts`, que ya tenía 153 y sigue en 153); `auth.ts` y `auditEvent.ts` ya superaban 150. Refresh: sin cambios.

### Plan UX: UX11 ✅ Móvil y navegación (C-05, C-09, U-04, P-01, T-03, L-02, CA-02, F-11) (2026-11-23)
- **Confirmados en el código** los ocho. Textos y reglas puras en `src/mappers/uxMovil.ts` (nuevo, 54 líneas, `uxMovil.test.ts`). **C-09:** el vacío de la búsqueda dice «n.º de factura de Provet». **C-05:** bajo 640 px las vistas, Estado, Tipo y Ordenar van tras un botón «Filtros (n)» (`QueuePhoneFilters.tsx`, nuevo); «Actualizar desde Provet» queda solo con icono (texto `sr-only`); «Solo consulta» en una línea; desde 640 px no cambia nada (`sm:contents`). Las cuatro notas grises de la vista salieron de `ConsultationQueue.tsx` a `QueueFilterNote`. **U-04:** Usuarios bajo 640 px muestra el aviso «se administra desde un computador» (como Credenciales y Catálogo), no la tabla recortada. **P-01:** el cambio voluntario de contraseña va dentro del marco de Ajustes (barra, menú, «Cerrar sesión» de la barra); sin su propio `<main>`, botón «Ajustes» ni «Cerrar sesión»; con contraseña temporal (`mcp`) sigue sin marco. **T-03:** índice de seis anclas en Herramientas y un `id` por panel. **L-02:** «Iniciar sesión» del diálogo de sesión vencida va a `/login?motivo=expirada&volver=<ruta>`; el login muestra «Su sesión se cerró» y vuelve a esa ruta (solo rutas internas, `safeReturnPath`; si no, «/»). **CA-02:** `useUnsavedChangesGuard` en Catálogo: recargar o cerrar usa el aviso del navegador y un enlace interno pregunta «Tiene N cambios sin guardar. ¿Salir sin guardar?». **F-11 (P-UX5):** Ctrl/Cmd+Enter se quitó de `UI_UX_DESIGN_SPEC.md` §5.2 (`noCtrlEnter.test.ts` lo vigila).
- **No hecho / a tener en cuenta:** sin guards, sin cambios de emisión, de `src/app/api/**` ni de refresco. La barra de Usuarios y el perfil ya cabían en el celular; no se tocaron. La prueba del diálogo de sesión vencida cubre la URL (el `window.location.assign` no corre en SSR). Arnés de capturas: `capture.cjs` (grupo `movil`) abre «Filtros» antes de elegir «Todas»; `historial-tarjetas` falla en el arnés por un selector anterior a UX11 (el filtro del Historial dejó de ser un `radio`, UX10), sin relación con esta tarea. Capturas vistas fuera del repo: cola 375 (la lista pasa de ~1,5 a más de 2 tarjetas), Usuarios 375, Herramientas 1280, contraseña voluntaria con marco.
- **Gates:** `tsc` ✔, `vitest` 364 archivos / 7499 ✔, `next build` ✔. `wc -l` (antes→después): `ConsultationQueue.tsx` 314→293, `QueueEmptyState.tsx` 116→117 (116 ya cumplía; < 150), `SettingsShell.tsx` 28→29; nuevos: `QueuePhoneFilters.tsx` 31, `uxMovil.ts` 54, `useUnsavedChangesGuard.ts` 28. Refresh: sin cambios.

### Plan UX: UX10 ✅ Duplicados y pulido (2026-11-23)
- **Hecho (textos en `src/mappers/uxPulido.ts`, nuevo, 45 líneas, con `uxPulido.test.ts`):** G-12 un solo diálogo/verbo de sesión («Su sesión se cerró… Inicie sesión de nuevo»); L-01 sin «credenciales» y sin el aviso duplicado del formulario; F-06 «Enviando la factura a Siigo…» (a «Siigo y la DIAN» solo en Producción); F-08 título del cajón «Emitir factura · Provet N»; F-10; AJ-04; CA-04; U-03 (`PanelCard` gana `hideTitle`, queda `sr-only`); C-12 (`formatCOP`; sale «$40.000»); C-13; C-15 (sin `tfoot` «Total» ni fecha duplicada en el ojo); AJ-02 (`AyudaBoton` gana `label`); CR-03; H-04 («Ver en Siigo» en gris); H-05 según estado (Aceptada / Rechazada / Borrador); H-06 «Historial» (pestaña y título); H-07 motivo de «Anular» visible desde `sm`; N-05 `maxLength={400}` y contador; N-07 `ConfirmDialog` gana `focusSelector` y el campo recibe el foco; CR-04 Enter en una llave ejecuta «Probar conexión» (no guarda el modo).
- **Cerrado después, con el «sí» de Jean («de lo pendiente, sí»):** **C-03** el menú Estado ofrece solo Revisar en Siigo, Nota crédito, En edición y Emitiendo (Lista, Falta mapear y Sin finalizar ya son vistas; `rowStateFacets` y los 7 estados siguen en el modelo; tests de `QueueFilterBar`, `queueFacets` y `ConsultationQueue.facets` ajustados); **CA-03** la radio queda marcada al elegirla, sin «Confirmar cambio»; crédito muestra el aviso y la confirmación es «Guardar» (el servidor sigue rechazando `credito` sin forma válida; `PaymentModeSetting` pierde `initialPending`); **F-08** título de ayuda «Emitir factura» y el paso de crédito en `ayuda.ts`, `GUIA_CREDITO.md` y `TEXTOS.md` sin «Confirmar cambio».
- **Sigue sin hacerse (a propósito):** **G-11** (P-UX4: no tocar el menú doble). N-05, N-07 y CR-04 sin test propio (DOM; el arnés es SSR). Sin guards, sin cambios de emisión, de `src/app/api/**` ni de refresco.
- **Gates:** `tsc` ✔, `vitest` 360 archivos / 7474 ✔, `next build` ✔. `wc -l` (antes→después): `InvoiceHistory.tsx` 528→528, `PartialCreditNoteDrawer.tsx` 156→156, `CredentialsForm.tsx` 181→180, `BillingStartCard.tsx` 253→244, `ConfirmDialog.tsx` 141→144, `QuickEditDrawer.tsx` 146→146.

### Plan UX: UX7 ✅ Glosario único (G-01, G-02, G-07…G-10, F-03, F-07, C-04, C-10, C-11, CA-06) (2026-11-23)
- Lista de términos de P-UX3 (informe §3.1) en `src/content/glosario.ts` (nuevo, 33 líneas) con `glosario.test.ts`. Textos como `porRevisar` hasta el «sí» de Jean. **Hecho:** «el área que corresponde» → «Administración» en ~56 archivos (sin `ayuda.ts`); administración recibe «soporte técnico» (catálogo, `DirectEmissionSetting`); título «Ventas por facturar» y columna «N.º Provet»; «Devolución #N» en mensajes (la marca guardada `NC Provet #` en observaciones **no cambia**: la reconciliación la busca); «Resultado sin confirmar»; «llaves de Siigo»; rol vía `roleLabel()`; «Medio de pago» (cajón y Catálogo); «Descartada · ya en Siigo»; «facturas de Siigo»/«solicitudes»/«leer las ventas».
- **No hecho (a propósito):** `ayuda.ts` (UX8); D23 «Falta la forma de pago» (`emissionEligibility.ts` y su test no se editan por regla de planes CE/CF); «Documento» del Historial y «Por facturar» de la pestaña; clave→contraseña en `ayuda.ts`. Sin guards, sin cambios de emisión ni de `src/app/api/**` salvo mensajes.
- Gates: `tsc` ✔, `vitest` 7460 ✔, `next build` ✔. `wc -l`: `ConsultationQueue.tsx` 314→314, `QuickEditDrawer.tsx` 146, `QueueTable.tsx` 143.

### Plan UX: UX6 ✅ Cajón: foco, etiqueta, correo, teclado, origen y motivos visibles (F-01, F-02, F-04, F-09, F-12, C-14) (2026-11-23)
- **Confirmados en el código** los seis. **F-01:** `Drawer` gana `focusFirstError`; el cajón de facturar abre con el foco en el primer campo con `aria-invalid` y, si no hay, en el título (`tabIndex=-1`), no en «¿Cómo funciona?». Los demás cajones no cambian (`findInitialFocus` en `useDialogBehavior.ts`). **F-02:** `aria-label="Valor pagado"`. **F-04:** `emailHint` (`src/mappers/emailHint.ts`, nuevo): sin «@» → «Falta la arroba (@)»; con espacios → «Quite los espacios del correo»; resto → el texto de siempre. El Zod no cambia. **F-09:** teléfono `inputMode="tel"` + `autoComplete="off"`; documento `inputMode="numeric"` solo para CC y TI. **Desvío del informe:** el NIT queda sin `inputMode`, porque se escribe con guion antes del dígito de verificación y el teclado numérico no lo tiene. **F-12:** el origen «Ajustes» → «Por defecto». **C-14:** `RowReviewButton.tsx` (nuevo) muestra el motivo del botón deshabilitado como línea `text-xs` bajo el botón; habilitado o sin motivo, el marcado es el de antes. Solo cambian 3 celdas fijadas en `QueueRowActions.test.ts` (sin estado, en proceso, revertida), a propósito.
- Sin guards (evidence gate no aplica), sin cambios de emisión, Zod, `src/app/api/**` ni refresco. Tests: `emailHint.test.ts`, `ux6.cajon.test.ts`, `ui/initialFocus.test.ts`, `ui/drawerFocus.test.ts` (jsdom) nuevos, con RED confirmado; ajustes en `customerDataWarnings.test.ts` y `QueueRowActions.test.ts`. Gates: `tsc` ✔, `vitest` 357 archivos ✔ / 236 omitidos, `next build` ✔. `wc -l` antes→después: `QuickEditDrawer.tsx` 146→146, `DrawerPaymentLedger.tsx` 84→84, `DrawerCustomerFields.tsx` 85→87, `QueueRowActions.tsx` 149→147, `consultationQueue.ts` 599→599.

### Plan UX: UX5 ✅ GUID de Siigo fuera de la vista y rutas con el nombre real (G-05, G-04, G-03, N-03, T-02, CR-05) (2026-11-23)
- **Confirmados en el código** los seis. **G-05:** el toast de NC parcial, los avisos «no se pudo registrar», el historial, «Recibos por hacer», el panel Estado DIAN (`dianStatusPanel.ts`) y el error de «factura original no encontrada» mostraban el GUID; ahora usan `siigoDocLabel()` (`src/mappers/siigoDocLabel.ts`, nuevo): el número o «sin número todavía (ver en Siigo Nube)», nunca el id. El `title` de la celda del número en el historial **se conserva** (los tests de fila lo usan de localizador; solo sale al pasar el cursor). El mensaje de anulación sin leer (`credit-notes/route.ts`) ya no imprime el id.
- **G-03/G-04/CR-05:** 13 mensajes decían «Ajustes → Mapeo de Catálogo/catálogos»: ahora «Ajustes → Catálogo»; «Emisiones Bloqueadas» → «Emisiones bloqueadas (Ajustes → Herramientas)»; un solo separador «→»; «Reparar historial» en «Ajustes → Herramientas». `auth_failed` ya no manda a una «Configuración» que no existe, y `invalid_partner_id`, `siigo_base_url_conflict` y `unhandled_error` ya no muestran nombres de variables ni el correo de soporte de la API de Siigo.
- **N-03 / T-02:** la cola de NC manda a «Administración (Ajustes → Herramientas → Emisiones bloqueadas)», no muestra el `lastError` crudo y traduce el estado de la factura («en emisión», `invoiceClaimStateText.ts`, nuevo). Estado DIAN: «anulada» en español; «Consulta #X desbloqueada» con `documentRefTitle`; sin la línea «Reservado…»; «nota crédito parcial» sin abreviatura. Pendiente fuera de alcance: el `lastError` de administración en detalle plegado.
- Sin guards (evidence gate no aplica), sin cambios de emisión, Zod ni refresco. Tests: `siigoDocLabel.test.ts`, `src/test/uxRutasAjustes.test.ts` (nuevos) y ajustes en `dianStatusPanel`, `creditNoteQueue`, `creditNoteQueueView`, `invoiceClaimsAdmin`, `errorTranslator`, `credit-notes/route`, `QuickEditDrawer`, `provetToSiigo`. Gates: `tsc` ✔, `vitest` 7437 ✔ / 236 omitidos, `next build` ✔. `wc -l` antes→después: `InvoiceHistory.tsx` 530→528, `creditNoteQueue.ts` 253→248, `errorTranslator.ts` 653→653, `provetToSiigo.ts` 463→463, `catalogMapping.ts` 578→578, `dianStatusPanel.ts` 130→137 (bajo 150); nuevos `siigoDocLabel.ts` 12, `invoiceClaimStateText.ts` 7.

### Plan UX: UX4 ✅ Estados que mienten (C-02, H-01, H-02, N-01, AJ-01) (2026-11-23)
- **Confirmados en el código** los cinco. **C-02:** con `connectionIssue` y sin filas, la cola dice «Sin datos de Provet», sin contadores y sin el aviso «según el historial». **H-01:** con `loadError` y sin filas, el historial dice «Sin datos» y no pinta la paginación («Mostrando 0 de 0»). **H-02:** `historyLoadError(ok)`: respuesta ok pero ilegible ⇒ «El servidor respondió algo inesperado…»; el resto conserva el aviso de conexión. **N-01:** título «No se pudo cargar la lista de notas crédito», cuerpo sin «revise en Provet», y el detalle técnico solo con `isAdmin` (nueva prop; `page.tsx` la pasa). **AJ-01:** `summarizeHealth` (movido a `src/mappers/healthSummary.ts`, reexportado) evalúa la DIAN: «La DIAN no responde (según Siigo): puede emitir, pero las facturas quedarán en «Esperando respuesta»».
- Textos y reglas en `src/mappers/uxEstados.ts` (nuevo, 20 líneas). **La línea de ayuda `ayuda.ts:221` («Todo funciona»…) queda para UX8** (texto aprobado por Jean). Sin guards, sin cambios de refresco, de emisión ni de `src/app/api/**`.
- Tests: `uxEstados.test.ts` (RED por módulo ausente, luego GREEN) y ajuste de `CreditNoteQueuePanel.test.ts`. Gates: `tsc` ✔, `vitest` 7424 ✔ / 236 omitidos, `next build` ✔. `wc -l` antes→después: `ConsultationQueue.tsx` 314→314, `InvoiceHistory.tsx` 530→530, `CreditNoteQueuePanel.tsx` 136→139, `HealthCheckStatus.tsx` 189→160, `useInvoiceHistoryPage.ts` 129→128.

### Plan UX: UX3 ✅ «Facturar» descrito según la emisión directa (C-01, Y-03) (2026-11-23)
- **Confirmado en el código:** sin `direct` (interruptor apagado, lo normal en este servidor) la fila dice **Facturar** y abre el panel (`QueueRowActions.tsx:107`, celda fijada byte a byte en `QueueRowActions.test.ts`). Con el interruptor encendido, en contado la fila muestra solo «Revisar y facturar», y en crédito «Facturar» emite tras confirmar en la fila. **P-UX1 (default):** el botón no cambia; se corrigen los textos.
- **Ajuste** (`DirectEmissionSetting.tsx`): ayuda fija, «Mientras tanto…» de los avisos «No disponible» y «No se pudo comprobar», y la confirmación al apagar. Antes decían «deja solo Revisar y facturar» y «deja de mostrar Facturar», y eso era falso.
- **Ayuda** (`ayuda.ts`): paso 3 de `DIA_RECEPCION`, pasos 3 y 5 de `cola`, y los globos `facturar-directo` y `revisar-y-facturar` (Y-03 :390, :391). Espejo en `docs/ayuda/TEXTOS.md` («UX3 · …», **aprobado por Jean el 2026-11-23**).
- **`/code-review high`:** 6 hallazgos. Corregidos: el globo decía que un «Facturar» gris abre el panel; la ayuda decía «pulse Facturar» en contado con el interruptor encendido; el paso 5 decía «abre el panel siempre». Omitidos, por ser menores: las filas «solo documento» en el texto del ajuste y la cita vieja en `PLAN_FACTURAR_DIRECTO.md` (registro histórico).
- Sin guards; la emisión y `src/app/api/**` no cambian. Tests: RED confirmado (7 fallos) y luego GREEN. Gates: `tsc` ✔, `vitest` 7412 ✔ / 236 omitidos, `next build` ✔. `wc -l`: `QueueRowActions.tsx` 149→149, `DirectEmissionSetting.tsx` 77→79, `ayuda.ts` 453→453.

### Plan UX: UX2 ✅ Confirmar antes de cortar a alguien y antes de descartar el cajón (U-01, U-02, F-05) (2026-11-23)
- **U-01:** «Restablecer contraseña» y «Cerrar sesiones» piden confirmar con un solo `ConfirmDialog`, el mismo de «Desactivar». Los textos están en `src/mappers/staffUserConfirm.ts` (nuevo, 49 líneas). En la propia fila el botón dice «Cerrar mis sesiones» y avisa «incluida esta»: el servidor sube `session_epoch` y cierra todas, así que «sus otras sesiones» habría sido falso. **U-02:** «Elegir contraseña» → «Escribir contraseña…», y el título del diálogo es «Escribir la contraseña de X». «Restablecer contraseña» **no** cambia porque la ayuda aprobada (`ayuda.ts:343`, `:348`) lo cita; renombrarlo a «Generar contraseña temporal» queda para UX7/UX8 con el «sí» de Jean.
- **F-05 (P-UX2 default):** Esc, clic fuera, la X, «Cerrar» del aviso de bloqueo y del estado de la fila preguntan «¿Descartar los cambios de esta factura?» («Seguir editando» / «Descartar cambios») solo si el formulario difiere del de apertura (`src/mappers/quickEditDirty.ts`; la base está en `useQuickEditForm.ts` y recibe el mismo relleno tardío de los defaults, así que un sondeo de Provet o la ciudad por defecto no cuentan como cambio). Con la emisión retenida (`emissionBlocked`), cerrar no pregunta. Hook en `src/components/ui/useDiscardGuard.tsx` (nuevo, 25 líneas). `useDialogBehavior.ts` ahora lleva una pila: solo el diálogo de arriba atiende Esc/Tab, y uno que se cierra debajo de otro no le quita el foco (caso del restablecimiento → contraseña temporal; hallazgo de `/code-review high`). No es una guarda de emisión: la emisión, `src/app/api/**` y el Zod no cambian.
- Tests (RED confirmado; las mutaciones de la pila, del foco y de la base fallan): `staffUserConfirm.test.ts`, `quickEditDirty.test.ts`, `ui/discardGuard.test.ts` (jsdom), `QuickEditDrawer.descartar.test.ts` (jsdom), `UsersPanel.test.ts` (etiquetas). `/code-review high`: 3 hallazgos, los 3 corregidos. Gates: `tsc` ✔, `vitest` 7410 ✔, `next build` ✔. `wc -l` antes→después: `QuickEditDrawer.tsx` 143→146, `UsersPanel.tsx` 112→115, `UserPasswordDialog.tsx` 89→89, `useDialogBehavior.ts` 73→82, `useQuickEditForm.ts` 69→78, `staffUsersView.ts` 113→113, `UsersTable.tsx` 77→77, `Drawer.tsx` 64→64.

### Plan UX: UX9 ✅ Ortografía y concordancia (G-13, C-06, C-07, C-08, AJ-03, CR-02, CA-05) (2026-11-23)
- Textos en `src/mappers/uxOrtografia.ts` (nuevo, 23 líneas) con test `uxOrtografia.test.ts`: «La cuenta de X quedó desactivada/activa», nota de ventas abiertas en singular/plural (`counts.pending`), «1 consulta sincronizada», «Falta mapear N productos» y «mapearlo/mapearlos», «No se pudieron revisar/buscar/consultar…», «Ya está en el servidor», «Está inactivo… con él». Solo gramática: C-07 y C-08 **no** cambian el vocabulario («consulta», «mapear») porque es de UX7 (P-UX3). El test se escribió junto con el cambio (RED no confirmado por separado). Gates: `tsc` ✔, `vitest` 7388 ✔, `next build` ✔. `wc -l`: `ConsultationQueue.tsx` 314→314, `HealthCheckStatus.tsx` 189→189, `StalePendingPanel.tsx` 167→167.

### Plan UX: UX1b ✅ «Laconsulta» y las etiquetas de impuesto en inglés (A-01, CA-01) (2026-11-23)
- A-01: `CreditNoteModal.tsx` pegaba «La» a «consulta»/«venta» (salto de línea en JSX); ahora `La{" "}`. CA-01: `taxLabel()` nuevo en `catalogMappingView.ts` traduce `Taxed/Exempt/Excluded` (lo que Siigo devuelve) y conserva las claves del mock; `CatalogMapping.tsx` ya no lleva su tabla. Tests: `CreditNoteModal.test.ts` (render) y `catalogMappingView.test.ts`, RED confirmado antes. Gates: `tsc` ✔, `vitest` 7381 ✔, `next build` ✔. `wc -l`: `CatalogMapping.tsx` 443→435, `CreditNoteModal.tsx` 134→134, `catalogMappingView.ts` 56→72.

### Plan UX: UX1a ✅ «en Pruebas nada llega a la DIAN» ya no se dice (G-06) (2026-11-23)
- Textos aprobados por Jean el 2026-11-23: franja y tooltip de Pruebas, tarjeta de modo (pie y preguntas «¿Las facturas…?»), ayuda de Credenciales y globo «modo» (también en `docs/ayuda/TEXTOS.md`), y la confirmación de «Volver a Pruebas». Aviso nuevo «Está en modo Pruebas, pero la nota crédito sí se envía a la DIAN.» (`SandboxCreditNoteNote`, `emissionModeCopy.ts`) en los diálogos de anulación y de nota crédito parcial; lo recibe de la página con el modo confirmado por el servidor, sin fetch propio. `/code-review high` hecho. **Cerrado con el «sí» de Jean (2026-11-23):** el `paraQue` corto de Credenciales; la insignia y el pie del modo dicen «Pruebas» (sin «sin DIAN»); con el modo sin confirmar los diálogos dicen «No se pudo confirmar el modo. Si está en Pruebas, la nota crédito igual se envía a la DIAN.» (`creditNoteModeNote`); la franja dice «tienen efecto real». F-06 (pie «Emitiendo… a la DIAN») queda para UX10. Gates: `tsc` ✔, `vitest` 7378 ✔, `next build` ✔.

### Plan UX: UX0 ✅ arnés de capturas al día (2026-11-23)
- Plan `docs/PLAN_UX_AUDITORIA.md` **aprobado por Jean el 2026-11-23** (defaults de §3). UX0: `docs/ui/captura/lib.cjs` ya no depende de `chromium-1194` ni de `node_modules/playwright-core` (busca el Chromium más nuevo de `/opt/pw-browsers`, o `CHROMIUM_PATH`, y Playwright en el repo o en `/opt/node-tools`); las fixtures de historial (`counts` de recibos, `paymentMode`) y de la cola de notas crédito (`documentKey`, `originKind`, `invoicePaymentMode`, `creditNoteNumber`, `meta.currentPaymentMode`) pasan el parseo actual; `capture.cjs` con los selectores vigentes y sin la captura de «Preguntar a la DIAN» (ya no existe). Corrida `historial notas`: 31 capturas, 0 fallos; se ve en pantalla «Laconsulta» del modal de anulación (A-01). Sin código de la app. Gates: `tsc` ✔, `vitest` 7373 ✔, `next build` ✔. **Siguiente: UX1a** (G-06; necesita el texto exacto de Jean).

### Plan CP: CP13 ✅ aviso de nota crédito parcial del cajón: sin «(arriba)» y con el nombre real de la pestaña (2026-11-23)
- Solo texto del aviso. Gates: `tsc` ✔, `vitest` 7373 ✔, `next build` ✔. Detalle en `### Resolved — Plan CP`.

### Plan CP: CP12 ✅ el número de la devolución es el de Provet (2026-11-23)
- La pestaña «Notas crédito» muestra el `invoice_number` de la nota (medido: 11 dígitos en las 212), no el id interno de la URL. Jean: confirme a ojo que coincide con «Devoluciones» en Provet. Gates: `tsc` ✔, `vitest` ✔, `next build` ✔. Detalle en `### Resolved — Plan CP` y `EVIDENCIA_APIS.md` §2.16.

### Plan CP: CP11 ✅ pestaña «Notas crédito» sin aviso azul ni chips (2026-11-23)
- Se quitan el aviso azul y los chips de conteo del encabezado; el resumen queda en los menús «Estado» y «Pago» con el conteo de cada opción. Gates: `tsc` ✔, `vitest` 7366 ✔, `next build` ✔. Detalle en `### Resolved — Plan CP`.

### Plan CP: CP10 ✅ pestaña «Notas crédito»: columna «Pago» y filtros (2026-11-23)
- La pestaña gana la columna «Pago» y los menús «Estado» y «Pago» (con conteos, «Mostrando N de M» y «Quitar filtros»); solo pantalla. Gates: `tsc` ✔, `vitest` ✔, `next build` ✔. Detalle en `### Resolved — Plan CP`.

### Plan CP: CP9 ✅ aviso de nota crédito parcial según la forma de pago (2026-11-23)
- El aviso del cajón ya no dice que la app emite la nota crédito parcial cuando la factura es a crédito: dice que se hace en Siigo Nube y se marca «Ya la hice en Siigo». Pestaña «Notas crédito» revisada en navegador (crédito: sin «Emitir», con «Ya la hice en Siigo»). Gates: `tsc` ✔, `vitest` ✔, `next build` ✔. Jean: revise la redacción. Detalle en `### Resolved — Plan CP`.

### Plan CP: CP8 ✅ fila de la cola sin aviso falso de dirección (2026-11-22)
- Con la bandera «solo documento» encendida, la fila ya no dice «Falta dirección o ciudad» ni muestra «Facturar» gris cuando eso es lo único que falta: queda «Revisar y facturar». Gates: `tsc` ✔, `vitest` 7361 ✔, `next build` ✔. Detalle en `### Resolved — Plan CP`.

### Plan CP: CP7 ✅ prueba en la app real (2026-11-22)
- Los 5 casos de las capturas probados en Chromium sobre la app arrancada (1366 y 1920 px): cajón de 640 px sin scroll horizontal, correo largo contenido, cliente nuevo plegado, 20 ítems sin producto con un solo aviso agrupado y botón bloqueado. Sin cambios de código ni de textos. Plan CP: CP0–CP7 ✅. Detalle en `### Resolved — Plan CP`.

### Plan CP: CP6 ✅ (2026-11-22)
- El cajón «Facturar factura» pasa de 480 a 640 px (nuevo ancho `xl`): medido, a 480 se truncaban 83 de 177 ítems de 44 caracteres y el select de responsabilidad fiscal quedaba cortado; a 640 ninguno. Gates: `tsc` ✔, `vitest` 7356 ✔, `next build` ✔. Playwright sobre el cajón aislado; la app real queda para CP7. Detalle en `### Resolved — Plan CP`. Siguiente: `/subtarea CP7` (Sonnet).

### Plan CP: CP5 ✅ (2026-11-22)
- Ítems del cajón como «nombre ····· cantidad × valor» (sin tabla, nombre largo cortado con `title`, insignia «Sin producto en Siigo»). Gates: `tsc` ✔, `vitest` 7355 ✔, `next build` ✔. Detalle en `### Resolved — Plan CP`. Siguiente: `/subtarea CP6` (Sonnet).

### Plan CP: CP4 ✅ (2026-11-22)
- «Cliente nuevo» se pliega a una línea (nombre, documento, chips ✓/✗) cuando todo está en verde; con un campo en rojo se abre solo y «Corregir…» también lo abre. Los demás estados del cliente no cambian. Gates: `tsc` ✔, `vitest` 7355 ✔, `next build` ✔. Detalle en `### Resolved — Plan CP`. Siguiente: `/subtarea CP5` (Sonnet).
### Plan CP: CP3 ✅ (2026-11-22)
- Ítems sin producto: el detalle del cajón queda siempre cerrado y el aviso sale una sola vez, agrupado («Medicamento Recetado ×14, …»); el botón sigue bloqueado. Gates: `tsc` ✔, `vitest` 7347 ✔, `next build` ✔. Detalle en `### Resolved — Plan CP`. Siguiente: `/subtarea CP4` (Sonnet; mockup ya aprobado).
### Plan CP: CP2 ✅ correo largo apilado + nota P-CP5 (2026-11-22)
- Detalle en `### Resolved — Plan CP`. Siguiente: CP3.

### Plan CP: CP1 ✅ mockup listo (2026-11-22)
- `docs/ui/mockups/34-cajon-pulido.html`: cliente plegable, ítems «nombre ····· valor», aviso agrupado de ítems sin producto, correo largo y anchos 480/560/640. Aprobado por Jean (ajuste P-CP5: «La factura sale con los datos de Siigo»); CP4–CP6 desbloqueadas. Solo documentación y mockup: sin gates. Siguiente: CP2 y CP3 (sin mockup). Detalle en `### Resolved — Plan CP`.
### Plan CP (pulido del cajón) aprobado + backlog Plan CU (2026-11-22)
- **Plan CP aprobado** por Jean (`docs/PLAN_CAJON_PULIDO.md`, CP0–CP7, todas Sonnet, solo presentación): correo de Siigo que se sale, ítems sin producto (detalle cerrado + aviso agrupado), cliente plegable, ítems «nombre ..... valor» y ancho del cajón. Prefijo CP registrado en la skill `/subtarea`. CP0 ✅. Siguiente: `/subtarea CP2` o `CP3` (sin mockup) y `CP1` (mockup).
- **Backlog, Plan CU (sin plan escrito, no aprobado):** completar desde el cajón el correo (luego dirección, ciudad y responsabilidad fiscal) de un cliente que **ya existe** en Siigo, escribiendo en el tercero. Hoy no se puede: Siigo ignora el bloque `customer` de la factura cuando el tercero existe (`EVIDENCIA_APIS.md` §1.14). Vía posible: `PUT /v1/customers/{id}` (**solo documentado, nunca medido**). Riesgos: escritura nueva a terceros; si el `PUT` reemplaza todo, un envío parcial borra datos (mitigar con leer-mezclar-escribir); fallo a medias entre el `PUT` y la factura; el cambio afecta a todas las facturas futuras del cliente. Condición para empezar: un tercero propio de Jean en Siigo (sin facturas) para medir primero con un script de solo lectura y luego una escritura supervisada. Modelo previsto: **Opus** con `/code-review high` y evidence gate. Prioridad: después de CE8 y CP.
### Plan CE: CE8 pendiente de Jean (anotado 2026-11-22)
- CE0–CE7 ✅ y mergeado a `main` (PR 133, `6f5d61e`); `CUSTOMER_ID_ONLY_ENABLED` **no existe en Vercel** (apagada: producción igual que antes). Jean avisará cuando haga la prueba en vivo. Al avisar: (1) anotar el resultado en `docs/apis/EVIDENCIA_APIS.md` (¿Siigo aceptó el cuerpo reducido? ¿a qué correo salió? ¿DIAN aceptada?), (2) marcar CE8 en el plan §11, (3) si Siigo lo rechazó, apagar la bandera y registrar el código exacto del 4xx (CE6 no lo conoce).
### Plan CE (cliente existente, solo documento): CE7 ✅ (2026-11-22)
- Probado en Chromium real, con la bandera encendida y apagada, el cajón en los estados de §2: encendida, el existente con correo no pide nada y envía solo su documento y el correo de Siigo (también con la dirección vacía en Provet); nuevo, sin confirmar, sin correo y consumidor final siguen como hoy; apagada, el cajón es el de hoy. Texto de ayuda «Solo con su documento» aprobado por Jean el 2026-11-22. Gates: `tsc` ✔, `vitest` 7341 ✔, `next build` ✔. Detalle en `### Resolved — Plan CE`. Siguiente: **CE8 (Jean)**: encender la bandera en Vercel y emitir una factura real supervisada.
### Plan CE (cliente existente, solo documento): CE5 ✅ (2026-11-22)
- El cajón ya usa la variante: con la bandera `CUSTOMER_ID_ONLY_ENABLED` encendida y un cliente que Siigo tiene con nombre y correo, no pide dirección, ciudad ni nombre, lo dice en una nota y emite con solo el documento (el reenvío F.8 también). Bandera apagada o desconocida: el cajón de hoy. Gates: `tsc` ✔, `vitest` 7340 ✔, `next build` ✔. Detalle en `### Resolved — Plan CE`. Siguiente: `/subtarea CE7` (Sonnet).
### Plan CE (cliente existente, solo documento): CE4 ✅ (2026-11-22)
- Con la variante activa para el cliente, el botón ya no pide nombre, dirección, ciudad ni responsabilidad fiscal (`src/mappers/idOnlyEligibility.ts`). En todo otro estado, los bloqueos son los de hoy. El cajón todavía no la pasa: lo hace CE5. Gates: `tsc` ✔, `vitest` 7319 ✔, `next build` ✔. Detalle en `### Resolved — Plan CE`. Siguiente: `/subtarea CE5` (Sonnet).
### Plan CE (cliente existente, solo documento): CE6 ✅ (2026-11-22)
- Si Siigo rechaza el cliente (inexistente o inactivo) o el servidor rechaza la variante con la bandera apagada, el panel dice qué pasó, nombra Siigo Nube y ofrece recargar. Solo textos. Gates: `tsc` ✔, `vitest` 7302 ✔, `next build` ✔. Detalle en `### Resolved — Plan CE`. Siguiente: `/subtarea CE4` (**Opus**).

### Plan CE (cliente existente, solo documento): CE3 ✅ (2026-11-22)
- Con la bandera encendida y un cliente que Siigo tiene con nombre y correo, el cuerpo que arma el cliente lleva solo la referencia (`src/mappers/customerRef.ts`); en todo otro caso es el de hoy, byte a byte. El cajón todavía no la activa (CE5). Gates: `tsc` ✔, `vitest` 7300 ✔, `next build` ✔. Detalle en `### Resolved — Plan CE`. Siguiente: `/subtarea CE6` (Sonnet) y luego `/subtarea CE4` (**Opus**).

### Plan CE (cliente existente, solo documento): CE2 ✅ (2026-11-22)
- El servidor acepta el cliente «solo referencia» (documento + el correo de Siigo) solo con `CUSTOMER_ID_ONLY_ENABLED=true`; apagada (default) responde 400 antes de leer nada. `GET /api/emission-mode` expone `customerIdOnly`. El cuerpo completo no cambia (golden verde sin editar). Gates: `tsc` ✔, `vitest` 7274 ✔, `next build` ✔. Detalle en `### Resolved — Plan CE`. Siguiente: `/subtarea CE3` (**Opus**) o CE6 (Sonnet).

### Plan CE (cliente existente, solo documento): CE1 ✅ (2026-11-22)
- Auditoría sin código (plan §0.1): ningún lector del cuerpo necesita nombre/dirección/ciudad/responsabilidad; el historial guarda el formulario (con `name` y `email` de Siigo en la variante). Solo documentación. Detalle en `### Resolved — Plan CE`. Siguiente: `/clear` y `/subtarea CE2` (**Opus**, `/code-review high`).

### Cajón: la insignia «nombre distinto» abre su globo de ayuda (2026-11-22)
- `DrawerCustomerBlock.tsx` muestra el «?» (`AyudaGlobo term="nombre-distinto"`, texto aprobado) junto a la insignia solo cuando la diferencia incluye el **nombre** (no con «correo distinto», existente ni nuevo). 99 líneas. Refresco: ninguno nuevo (texto estático).
- **Bug encontrado al probarlo en el navegador:** `AyudaGlobo` escuchaba Esc en `document` (captura) y el cajón (`useDialogBehavior`) también, registrado antes: el primer Esc cerraba el cajón entero. Primer uso del globo dentro de un cajón. Arreglo: el globo escucha en `window` (captura, corre antes). Test jsdom nuevo `AyudaGlobo.esc.test.ts` (RED confirmado): el primer Esc cierra solo el globo, el segundo cierra el cajón. Playwright (Chromium real): globo abre, Esc lo cierra y el cajón sigue abierto.
- Gates: `tsc` ✔, `vitest` 332 archivos / 7237 ✔, `next build` ✔. La emisión no cambia.

### Ayuda: «Cliente existente · nombre distinto» (2026-11-22)
- A pedido de Jean: término de glosario `nombre-distinto` en `src/content/ayuda.ts` (`estado: "aprobado"`), citado en `terminos` de la pantalla `facturar`; detalle para explicar al personal en `docs/ayuda/TEXTOS.md` (qué significa, qué pasa si se emite, qué hacer antes, dónde se corrige cada dato, cuándo sale). `ayuda.test.ts` espera `["termino:nombre-distinto"]` como pendiente. No está enlazado a la insignia de la pantalla (cambio de UI aparte). Gates: `tsc` ✔, `vitest` ✔, `next build` ✔. **Aprobado por Jean el 2026-11-22** (`estado: "aprobado"`, `ayuda.test.ts` sin pendientes).

### Fix cajón: «nombre distinto» solo si de verdad es otro (2026-11-22)
- **Medición completa (2026-11-22, 435 clientes con documento, 423 existen en Siigo):** con la regla anterior 16 (3,8 %) salían «nombre distinto». 5 eran falsos: texto entre paréntesis de Provet («(APODO)») y apellidos partidos/pegados («SAN JUAN» ↔ «SANJUAN», «DE ALO» ↔ «DEALO»). La lógica de nombres se movió a `src/mappers/customerNameMatch.ts` (80 líneas; `siigoCustomerNotice.ts` 149 → 94): ignora paréntesis y compara también con las partículas (`de del la las los san santa`) pegadas a la palabra siguiente o quitadas. Con los 16 pares reales: 5 → igual, 11 siguen marcados: 3 son posible documento equivocado (otra persona/empresa con el mismo documento), 6 ambiguos (nombre intermedio o apellido distinto, razón social vs. nombre comercial) y EPS SURA. Los tests usan nombres ficticios. **Correo (misma medición):** sin correo en Siigo 38 (9 %), Provet sin correo 3, correo de Provet distinto de todos los de Siigo 55 (13 %): informativo, no se tocó. Gates: `tsc` ✔, `vitest` 7235 ✔ (331 archivos), `next build` ✔.
- **Medición real y tolerancia a typos (2026-11-22, Jean corrió `medir-nombres-siigo.ts`, solo lectura):** de 59 terceros que existen en Siigo, 13 (22 %) salían «nombre distinto»; 12 eran la misma persona con errores de digitación (`LISETH/LIZETH`, `ANNIE/ANNY`, `ENRIQUEZ/HENRIQUEZ`, nombre de más o de menos) y 1 una razón social distinta (EPS SURA ↔ SEGUROS GENERALES SURAMERICANA SA; marcado correcto). `sameName` ahora compara palabra a palabra con tolerancia (1 letra de diferencia en palabras de 4+ letras, 2 en las de 5+; ≤ 3 letras exactas; inicial = comienzo de palabra; cada palabra empareja una distinta). Con los 13 pares reales: 12 → igual, 1 → marcado. Los tests usan nombres ficticios con los mismos patrones (los reales no van a git). `drawerCustomerView.test.ts` y `DrawerCustomerBlock.test.ts` cambian el nombre «distinto» de fixture (ya era el mismo) por uno realmente distinto. Costo conocido: nombres propios a 1–2 letras (MARIA/MARIO) con el mismo documento se leen como iguales. Gates: `tsc` ✔, `vitest` 7226 ✔ (331 archivos), `next build` ✔. `siigoCustomerNotice.ts` 149 líneas.
- **Medición preparada (2026-11-22):** `scripts/medir-nombres-siigo.ts` (solo lectura; lo corre Jean con credenciales de producción) compara nombres reales Provet ↔ Siigo con `customerDifferences` y cuenta/lista los marcados, para ajustar `sameName` con datos (empresas de una palabra, razón social vs. comercial). Salida a `/medicion-nombres.txt` (ignorado por git). Sin correr aún.
- **Ampliación (2026-11-22):** la comparación también ignora puntuación (`S.A.S.` = `SAS`, `Ltda.` = `LTDA`, coma y guion separan) y acepta una inicial por el nombre (`Sara D. Medina` = `Sara Daniela Medina`; en ambos sentidos). Una inicial sin palabra correspondiente, una sola palabra en común o un apellido distinto siguen marcando. 7 tests nuevos (RED confirmado). Gates: `tsc` ✔, `vitest` 7216 ✔ (331 archivos), `next build` ✔. `siigoCustomerNotice.ts` 119 líneas.
- Hallazgo de Jean en producción: «SARA MEDINA CORDERO» (Provet) vs «Medina Cordero Sara Daniela» (Siigo) salía «Cliente existente · nombre distinto». `customerDifferences` (`siigoCustomerNotice.ts`) ahora trata como mismo nombre el que está contenido en el otro (≥ 2 palabras, sin importar tildes, mayúsculas ni orden). Es un aviso informativo; no bloquea ni toca la emisión. Una sola palabra en común o un apellido distinto sigue marcando diferencia.
- Tests: 2 nuevos en `siigoCustomerNotice.test.ts` (RED confirmado); `QuickEditDrawer.estados.test.ts` cambia «MARIA PEREZ» por «CARLOS RAMIREZ» (el viejo caía en el caso nuevo). Gates: `tsc` ✔, `vitest` 7209 ✔ (331 archivos), `next build` ✔. `siigoCustomerNotice.ts` 104 → 114.

### Plan CF (cajón Facturar): CF8 ✅ (2026-11-22)
- Prueba en navegador de los estados del cajón (9 escenarios OK) y textos de ayuda del cajón actualizados en `TEXTOS.md` (siguen `porRevisar` hasta el «sí» de Jean). Gates: `tsc` ✔, `vitest` 7207 ✔ (331 archivos), `next build` ✔. Plan CF completo. Detalle en `### Resolved — Plan CF`. Pendiente de Jean: «sí» a los textos; no desplegar CF7 sin ellos.

### Plan CF (cajón Facturar): CF7 ✅ (2026-11-22)
- El cajón monta la opción B (selector Persona / Empresa / Consumidor final, bloque del cliente según Siigo, pago en libro, ítems plegados, «Total factura», botón sin monto); `QuickEditDrawer.tsx` 423 → 142. Payload de 3 formularios idéntico al capturado antes. Ayuda `facturar` en `porRevisar` hasta CF8. Gates: `tsc` ✔, `vitest` 7207 ✔ (331 archivos), `next build` ✔. Detalle en `### Resolved — Plan CF`. Siguiente: `/clear` y `/subtarea CF8` (Sonnet + `run`).

### Plan CF (cajón Facturar): CF5 ✅ (2026-11-22)
- 5 componentes de presentación del cajón (`DrawerCustomerBlock`, `DrawerCustomerFields`, `DrawerPaymentLedger`, `DrawerItemsFold`, `DrawerTotal`), aún sin montar; 20 tests. Gates: `tsc` ✔, `vitest` 7184 ✔ (329 archivos), `next build` ✔. Detalle en `### Resolved — Plan CF`. Siguiente: `/clear` y `/subtarea CF7` (**Opus**, `/code-review high`).

### Plan CF (cajón Facturar): CF6 ✅ (2026-11-22)
- Avisos del cajón extraídos a `DrawerAlerts.tsx` y `DrawerDataAlerts.tsx`; `QuickEditDrawer.tsx` 590 → 423; tests del cajón sin editar. Gates: `tsc` ✔, `vitest` 7164 ✔ (327 archivos), `next build` ✔. Detalle en `### Resolved — Plan CF`. Siguiente: `/clear` y `/subtarea CF5` (Sonnet).

### Plan CF (cajón Facturar): CF4 ✅ (2026-11-22)
- `useSiigoCustomer` gana `retry()`; lógica pura en `siigoCustomerLookup.ts` (5 tests). Gates: `tsc` ✔, `vitest` 7160 ✔ (326 archivos), `next build` ✔. Detalle en `### Resolved — Plan CF`. Siguiente: `/clear` y `/subtarea CF6` (Sonnet; luego CF5).

### Plan CF (cajón Facturar): CF3 ✅ (2026-11-22)
- `customer_settings` ⇒ acción `reload` y texto «agréguele un contacto con correo en Siigo Nube». Gates: `tsc` ✔, `vitest` 7155 ✔ (325 archivos), `next build` ✔. Detalle en `### Resolved — Plan CF`. Siguiente: `/clear` y `/subtarea CF4` (Sonnet).

### Plan CF (cajón Facturar): CF2 ✅ (2026-11-22)
- Mappers `customerDataWarnings.ts` y `documentOverride.ts` (13 tests). Gates: `tsc` ✔, `vitest` 7155 ✔ (325 archivos), `next build` ✔. Detalle en `### Resolved — Plan CF`. Siguiente: `/clear` y `/subtarea CF3` (Sonnet + `ux-copy`).

### Plan CF (cajón Facturar): CF1 ✅ (2026-11-22)
- Mapper `drawerCustomerView.ts` (16 tests). Gates: `tsc` ✔, `vitest` 7142 ✔ (323 archivos), `next build` ✔. Detalle en `### Resolved — Plan CF`. Siguiente: `/clear` y `/subtarea CF2` (Sonnet).

### Plan CF (cajón Facturar): CF0 ✅ (2026-11-22)
- Plan `docs/PLAN_CAJON_FACTURAR.md` aprobado por Jean y registrado en `/subtarea` (prefijo CF). Detalle en `### Resolved — Plan CF`. Mockup 33 en el índice de mockups. Gates: `tsc` ✔, `vitest` 7126 ✔ (322 archivos), `next build` ✔. Siguiente: `/clear` y `/subtarea CF1` (Sonnet).

### Pendiente con Jean: explicarle el plan NP (anotado 2026-11-22)
- Jean pidió que se le explique más tarde, con calma, cómo quedó la pestaña «Notas crédito» tras el plan NP (PR 129, desplegado el 2026-11-21): regla por forma de pago de cada factura, «Ya la hice en Siigo» en crédito y sin confirmar, chips y aviso de modo, controles del servidor, riesgos (marca de confianza, recibo de abono K-P4, «Facturas revertidas» sin salida tras anular en Siigo). Material: `docs/PLAN_NC_SEGUN_MODO_PAGO.md`, `docs/ayuda/GUIA_NOTAS_CREDITO.html` y la presentación de la reunión de dirección. Sin cambios de código pendientes.
### Plan NP: NP7 ✅ (2026-11-21) — plan NP completo
- La ayuda de la app («Notas crédito», «Paneles»), `TEXTOS.md`, `GUIA_NOTAS_CREDITO.html` y `GUIA_CREDITO.md` explican las filas a crédito y sin confirmar: sin «Emitir», cerrar con «Ya la hice en Siigo», nada sobre el recibo. Textos aprobados por Jean (2026-11-21); ya no queda ningún texto `porRevisar`. Detalle en `### Resolved — Plan NP`. Gates: `tsc`, `vitest` 7123 ✔, `next build`. Pendiente fuera de NP: el hallazgo de NP6 (revertidas a crédito sin salida tras anular en Siigo).
### Plan NP: NP6 ✅ (2026-11-21)
- «Facturas revertidas en Provet y vigentes aquí» dice qué hacer según la forma de pago de cada factura: contado ⇒ anular desde el historial; crédito o sin confirmar ⇒ anular en Siigo Nube con el área que corresponde (H8). Detalle en `### Resolved — Plan NP`. Gates: `tsc`, `vitest` 7122 ✔, `next build`. Siguiente: `/subtarea NP7` (Sonnet).
### Plan NP: NP5 ✅ (2026-11-21)
- El diálogo «Ya la hice en Siigo» dice por qué la nota se hace fuera de la app (antes de la app / factura a crédito / forma de pago sin confirmar), pide el número de Siigo de forma destacada en crédito y no dice nada del recibo. Textos aprobados por Jean (2026-11-21). Detalle en `### Resolved — Plan NP`. Gates: `tsc`, `vitest` 7117 ✔, `next build`. Siguiente: `/subtarea NP6` (Sonnet).
### Plan NP: NP4 ✅ (2026-11-21)
- Chips y aviso de «Notas crédito» según la forma de pago: «listas» solo cuenta lo que la app emite, chip «N a crédito: hacer en Siigo Nube», y con el selector en crédito el aviso dice el modo actual (texto `porRevisar`). Detalle en `### Resolved — Plan NP`. Gates: `tsc`, `vitest` 7109 ✔, `next build`. Siguiente: `/subtarea NP5` o `/subtarea NP6` (Sonnet).
### Plan NP: NP3 ✅ (2026-11-21)
- La fila de «Notas crédito» decide sus acciones con la forma de pago de su factura (`item.invoicePaymentMode`), no con el historial cargado (H3, H4): en crédito o sin confirmar se ocultan «Emitir» e «Ir a la factura» y se ofrece «Ya la hice en Siigo». Detalle en `### Resolved — Plan NP`. Gates: `tsc`, `vitest` 7102 ✔, `next build`. Siguiente: `/subtarea NP4` (Sonnet).
### Plan NP: NP2 ✅ (2026-11-21)
- `GET /api/credit-note-queue` lee `invoices.payment_mode` de las facturas de la cola (una consulta) y el selector; cada fila lleva `invoicePaymentMode`, `meta` lleva `currentPaymentMode`, y la marca «Ya la hice en Siigo» cierra filas a crédito o sin confirmar (nunca de contado). Lectura caída ⇒ 503. Detalle en `### Resolved — Plan NP`. Gates: `tsc`, `vitest` 7098 ✔, `next build`. Siguiente: `/subtarea NP3` (Sonnet).
### Plan NP: NP1 ✅ (2026-11-21)
- `creditNoteRowPolicy.ts`: la regla única por fila de la pestaña «Notas crédito» según la forma de pago guardada de la factura; 40 tests, con contrato contra `creditModeBlock`. Detalle en `### Resolved — Plan NP`. Gates: `tsc`, `vitest` 7077 ✔, `next build`. Siguiente: `/subtarea NP2` (Opus).
### Plan NP (notas crédito según contado/crédito): NP0 ✅ (2026-11-21)
- Plan `docs/PLAN_NC_SEGUN_MODO_PAGO.md` aprobado por Jean y registrado en `/subtarea` (prefijo NP). Detalle en `### Resolved — Plan NP`. Sin código ni SQL. Gates: `tsc`, `vitest` 7037 ✔, `next build`. Siguiente: `/subtarea NP1` (Opus).
### Textos: las áreas, no las personas («contaduría», «administración») ✅ (2026-11-21)
- Por pedido de Jean: los textos de la app y de la ayuda dejan de nombrar a la persona. «con la contadora» / «con el contador» → **«con contaduría»**; «avise / pida / pídale / contacte al administrador» → **«a administración»**; «Detalle para el administrador» → «Detalle para administración». 30 archivos de `src/`, `docs/ayuda/` y `GUIA_NOTAS_CREDITO.html`, con sus tests.
- **Incluye textos ya «aprobados»** de la ayuda (`ayuda.ts`: pantalla notas, factura a crédito y término «Hacer en Siigo Nube»; `TEXTOS.md`): solo cambió el sujeto, no el sentido.
- **No se tocó**: la palabra «administrador» como **rol** (selector de usuarios, «Solo el administrador puede cambiar la fecha», permisos), ni los planes, auditorías y maquetas históricas (`docs/PLAN_*`, `docs/audits/`, `docs/ui/mockups/`), que conservan el texto de su fecha.
- **Segunda pasada (2026-11-21):** «el técnico» / «un técnico» → **«soporte técnico»** (`CredentialsForm`, `ayuda.ts`, `TEXTOS.md`, `INVENTARIO.md`); «Solo el administrador…» → **«Solo administración…»** (`BillingStartCard`, `settingsNav`: nota de Ajustes); «el administrador debe fijarla» → «administración debe fijarla». Siguen igual: el rol «Administrador» del selector de usuarios y los comentarios de código. **Pendiente de Jean:** `GUIA_CREDITO.md` nombra a «la dueña» (recibos en Siigo) como persona distinta de contaduría; no se cambió sin saber a qué área corresponde.
- **Tercera pasada (2026-11-21):** para no confundir roles al usar el programa, toda indicación de **a quién acudir** dice **«al área que corresponde»**: «avise / pida / pídale / pídaselo / pregunte / hable / contacte a administración, soporte técnico o contaduría» y «con contaduría» (≈ 55 archivos, textos de la app, ayuda, `TEXTOS.md` y `GUIA_NOTAS_CREDITO.html`, con sus tests). **Sin cambiar** (describen un permiso, no a quién acudir): «Esta sección es solo para administración», «Solo administración la cambia», «Detalle para administración», «Herramientas de administración», «Su cuenta no es de Administración». Consecuencia: la regla de `TEXTOS.md` «Avisar a: siempre administración» ya no coincide con la app.
- Gates: `tsc`, `vitest` 7037 ✔, `next build`.
### UI · Notas crédito: propuestas 1, 2, 4, 5, 6, 7 y 9 ✅ (2026-11-21)
- Por pedido de Jean (maqueta `mockup-notas-credito`, paleta de producción). **Antes de mergear: correr `docs/sql/SQL_NC_hechas_en_siigo.sql` en Supabase** (tabla `credit_note_outside_marks`). Sin ella `GET /api/credit-note-queue` responde 503 en español (a propósito: una tabla ilegible nunca se lee como «sin marcas»).
- **#1** Fila vencida resaltada (`bg-status-rejected-bg/40` + borde izquierdo `danger`). *(Se había agregado «Abrir en Siigo Nube ↗» y Jean pidió quitarlo el mismo día: no queda ningún enlace a Siigo en la fila. La regla NC3 «sin botón» se cumple salvo «Ya la hice en Siigo».)*
- **#2** **«Ya la hice en Siigo»** (solo `outside_app`): diálogo con número de Siigo opcional (≤ 40) → `POST /api/credit-note-outside-marks` / `DELETE ?provetCreditNoteId=` (`withAudit`: `credit_note.mark_outside` / `unmark_outside`, id en `related_id`, nunca el número de Siigo). `buildCreditNoteQueue(outsideMarkedIds)` marca SOLO filas `outside_app` con `outsideMarked: true`; sobre cualquier otro estado la marca se ignora. No se escribe nada en Provet ni en Siigo. **Deshacer:** las marcadas siguen en la respuesta (al final, sin contar en `meta.overdue`, chips ni badge) y se ven plegadas en «Marcadas como hechas en Siigo (N)» bajo la tabla, cada una con **Deshacer** (`DELETE`; tras confirmar el servidor la fila vuelve a la lista).
  - *Evidence gate.* 1) Provet no documenta un campo para «nota crédito hecha fuera»: `mark_sent` es de `/consultation/` (guías §3.4), no de notas crédito. 2) Sin endpoint nativo equivalente. 3) Posible en datos reales: sí, es el caso `outside_app` medido el 2026-11-18 (NC1/NC3; P-NC1). 4) Radio de daño: marcar por error oculta una devolución que sigue vencida ante la DIAN; acotado a `outside_app` (la app no la podía emitir), con confirmación, auditoría y `DELETE`. Un reclamo de nota crédito (`credit_note_claims`) no puede coexistir: esos estados salen antes de `outside_app`.
- **#4** Encabezado con conteos (`creditNoteQueueSummary`): vencidas · listas (siempre, «0 listas» informa) · esperan la factura · para hacer en Siigo Nube · por revisar. El badge de la pestaña **no cambia** (cuenta todo lo pendiente y ya va rojo con vencidas; contar solo lo emitible lo silenciaría).
- **#5** Factura original: «Consulta · 12-nov-2026» (`originalDate`, `invoice_date` de Provet; día de Bogotá). **No** se agregó el n.º de consulta: V8.6 decidió que el n.º de factura de Provet es el ID y un test lo fija.
- **#6** La etiqueta «Hacer en Siigo Nube» **se conserva** (texto aprobado en glosario y ayuda, NC4); solo se acorta la línea de abajo a «Se facturó antes de usar la app.». Pendiente de Jean si quiere cambiar la etiqueta: tocaría `ayuda.ts`, `TEXTOS.md` y sus tests.
- **#7** «Vence mar 24-nov» / «Vence hoy» / «Venció mar 17-nov» bajo el plazo: `businessDayDeadline` = el día en que `businessDaysElapsed` llega al umbral (misma regla Lun–Vie, sin festivos; nunca contradice la alerta).
- **#9** «Actualizado hace X» (`refreshAgeLabel`). **Contrato de refresco:** la lista se lee al montar, tras emitir/anular/marcar y con «Actualizar» (sin sondeo: H-15, `page.tsx`); la antigüedad se redibuja cada 30 s (`src/hooks/useNow.ts`). Si la lectura falla, no se muestra hora (la pantalla ya muestra el error y no una lista vieja).
- `CreditNoteQueuePanel.tsx` pasa de 207 a 149 líneas (fila extraída a `CreditNoteQueueRow.tsx`). `creditNoteQueue.ts` sigue en 240 (violación previa de las 150).
- Gates: `tsc`, `vitest` 7030 ✔ (16 archivos `pg` omitidos), `next build`. **Sin correr** SQL contra la base (`creditNoteOutsideMarks.ts` no tiene test `pg`; la forma del DDL está fijada en `src/test/creditNoteOutsideMarksSchema.test.ts`). **Sin probar en navegador.**
### Historial: chip «Recibo pendiente» / «Recibo hecho» y filtro «Recibos hechos» ✅ (2026-11-21)
- Por pedido de Jean (maqueta 31): junto a «Aceptada» sale el chip del recibo de las facturas a crédito aceptadas o en espera: **«Recibo pendiente»** (ámbar; el detalle —número, total, forma de pago— en el `title`) o **«Recibo hecho · dd/mm/aa»** (**azul**, no el verde de «Aceptada»). Reemplaza la línea de texto (`receiptChip`, `receiptsPending.ts`; sale `receiptStateNote`). Contado, nota crédito, anulada, rechazada y sin confirmar no llevan chip. También en la tarjeta del celular.
- **Filtro «Recibos hechos (N)»** junto a «Recibos por hacer»: solo aparece si hay hechos o es el elegido; muestra la tabla completa. Servidor: estado `ReceiptsDone`, `RECEIPTS_DONE_WHERE` (misma población que los pendientes con `receipt_confirmed_at IS NOT NULL`) y contador `receipts_done` en `counts.receiptsDone` (obligatorio en el contrato del cliente). Ayuda (`ayuda.ts`, `GUIA_CREDITO.md`) ajustada.
- Gates: `tsc`, `vitest` 6971 ✔, `next build`. **Sin correr** el test contra la base (`invoiceHistoryRead.pg.test.ts` no cubre el filtro nuevo). Sin probar en navegador.
### Historial: las notas crédito guardan su número («NC-1-…») ✅ (2026-11-21)
- `siigoDocumentNumber` (`invoiceHistory.ts`): nombre de Siigo → consecutivo → nada. Lo usan facturas, `buildAnnulmentHistory` (anulación total) y `buildPartialCreditNoteEntry`; la reparación del historial pasa `name`/`number` de la nota leída de Siigo. Completa M-24 (el aviso de anulación ya pedía `invoiceNumber ?? id`). **No medido**: si la respuesta del *POST* `/v1/credit-notes` trae `name`/`number` (el detalle y el listado sí: 44 de 44); si no, la fila queda sin número y la tabla muestra el id, nunca uno inventado. Test: `invoiceHistory.test.ts`.
- **Idea desarrollada, no implementada**: estado «Recibo pendiente» / «Recibo hecho · fecha» como chip junto a «Aceptada» (maqueta `docs/ui/mockups/31-estado-recibo.html`). Por decidir con Jean: color (azul propuesto), filtro «Recibos hechos» y si reemplaza la línea de texto actual. Gates: `tsc`, `vitest` 6962 ✔.
### Historial: el número de factura es el nombre de Siigo («FV-3-…») ✅ (2026-11-21)
- **Hallazgo** (Jean preguntó si coincidía con Siigo Nube): `toInvoiceHistoryEntry` guardaba `response.number` (solo el consecutivo, «19861») antes que `response.name` («FV-3-19861»). Ahora guarda **`name`** y cae al consecutivo si no hay nombre (`invoiceHistory.ts`). Evidencia: `EVIDENCIA_APIS.md` (facturas de la propia cuenta, `name` = «FV-3-19861»; `GET /v1/invoices?name=` lo encuentra); la cola ya usaba ese formato. **No verificado**: lo que muestra la pantalla de Siigo Nube, ni una factura emitida por la app (no hay ninguna en producción). Tests: `invoiceHistory.test.ts` (nuevo), `invoiceHistoryRepair.test.ts` (esperaba el consecutivo).
- **Pendiente**: las **notas crédito** (total y parcial) **no guardan número**; la tabla muestra el id interno de Siigo. Requiere leer `name` de la respuesta de las rutas de nota crédito y guardarlo. Maqueta `docs/ui/mockups/30-historial-por-caso.html` (una tabla por caso). Gates: `tsc`, `vitest` 6960 ✔.
### UI · Historial: la columna «Pago» dice cómo se emitió ✅ (2026-11-21)
- Por pedido de Jean, «Pago» ya no muestra la forma de pago de Provet (Efectivo, Tarjeta…) sino **A crédito / De contado / Sin confirmar** (`paymentModeLabel`, `paymentMode.ts`). Sale de `invoices.payment_mode`, **guardado al emitir** (leído del catálogo en ese momento, verificado por el servidor); **no** lee el catálogo de hoy, así que una factura vieja conserva su modo aunque el catálogo cambie. Sin modo guardado: «Sin confirmar» (en gris, con el motivo al pasar el cursor), sin adivinar. Una nota crédito muestra «—». Mismo texto en la nota bajo el Total y en la tarjeta del celular.
- **Orden**: el encabezado «Pago» ordena por `payment_mode` (clave `paymentMode` en lugar de `paymentMethod` en `HISTORY_SORT_KEYS`/`HISTORY_SORT_SQL`). La forma de pago de Provet sigue guardada y se ve en «Recibos por hacer» («Forma real del pago»). Gates: `tsc`, `vitest`, `next build`. Test pg del orden ajustado, sin correr aquí.
### UI · Historial: arreglos 1, 2, 5 y 6 de la revisión de botones ✅ (2026-11-21)
- **1 PDF/XML que falla** (`mappers/downloadFailure.ts`, nuevo): el aviso dice qué puede estar pasando según el estado (esperando: «el PDF puede no estar listo»; rechazada/anulada: remite a Siigo Nube). **No se limitó el botón** y no se midió qué devuelve Siigo en esos estados: el texto no afirma una causa.
- **2** «Copiar número» sin permiso de portapapeles dice «No se pudo copiar». **5** el motivo de «Anular» apagado pasa a una línea (`annulShort`: «A crédito: anúlela en Siigo Nube con la contadora.» / «Forma de pago sin confirmar: …»), el texto completo en el `title`. **6** la tarjeta del celular muestra la línea del recibo pendiente (sin botones).
- **3** (factura a crédito en espera sin «Recibo hecho» en «Todos») **se deja como está**, decisión de Jean. Maqueta 29 actualizada. Gates: `tsc`, `vitest` 6953 ✔, `next build`.
### UI · Historial: «Copiar número» y «Recibo hecho» junto al ojo ✅ (2026-11-21)
- Por pedido de Jean, el aviso de recibo deja de ser una caja bajo la fila: una factura a crédito **aceptada** sin recibo muestra **«Copiar número» y «Recibo hecho»** a la izquierda de «Ver» (`ReceiptRowActions.tsx`, nuevo; «Recibo hecho» sigue en 2 pasos y la pregunta ocupa la celda; si el servidor no guarda, vuelve a preguntar). Bajo el estado queda una línea (`receiptStateNote`, `receiptsPending.ts`): «Recibo de abono pendiente · número · total en forma de pago» (ámbar) o «Recibo de abono hecho · fecha». Una factura a crédito aún **en espera** muestra la línea pero no los botones (salen al aceptarse); en la vista «Recibos por hacer» sí tiene «Recibo hecho». Sale `CreditReceiptAlert` (y su test) y el ocultar/mostrar del recibo.
- **Revisión de botones del Historial** (maqueta `docs/ui/mockups/29-historial-casos.html`, sección E8): por decidir con Jean — (1) PDF se ofrece en cualquier estado y no se sabe qué devuelve Siigo en Esperando/Rechazada/Anulada; (2) «Copiar número» falla en silencio sin portapapeles; (3) factura a crédito en espera: botón en «Recibos por hacer» pero no en «Todos»; (4) nota crédito parcial: el panel «lo que se envió» muestra la factura original; (5) el aviso de «Anular» apagado (3–4 líneas) agranda cada fila a crédito; (6) los recibos pendientes no se ven en el celular.
- Gates: `tsc`, `vitest` 6945 ✔, `next build`. Sin probar en navegador.
### UI · Historial: H-04 (línea de estado) y aviso de recibo compacto ✅ (2026-11-21)
- **H-04** (Jean: «H-04 sí»; maqueta `28-historial-estado-dian.html`). Nuevo `mappers/dianStateNote.ts` (puro): «Esperando respuesta» → «Aún sin consultar…», «Consultada hace N min · la app vuelve a preguntar sola», «Más de 1 h sin respuesta · avise a administración», «Más de 72 h sin respuesta. La app dejó de preguntar…» (72 h = tope del refresco automático). **Solo promete «la app pregunta sola» si `stampRequested === true`** (el criterio de `dianStatusStore.ts`); sin eso queda la nota de antes. «Rechazada» → con el motivo oculto, el principio del mensaje de la DIAN (80 caracteres, sin reescribir); sin mensaje, «La DIAN no dio un motivo. Revise la factura en Siigo Nube.» (texto nuevo, aprobado con el sí).
- **Recibo de abono** (`CreditReceiptAlert`): sin el párrafo «En Siigo Nube: Recibo de caja → abono…» (sale `detail` de `creditReceiptNotice`), **de una línea** (título + «Copiar número» + «Recibo hecho»; al confirmar, la pregunta ocupa la misma línea) y **se oculta/muestra** con «Ocultar/Ver recibo pendiente» bajo el estado, igual que el motivo (sale abierto; con el recibo hecho queda la nota fija). **Sin «Abrir Siigo Nube»**: llevaba al inicio de Siigo Nube, no al recibo (`EVIDENCIA_APIS.md` §1.21); también salió de «Recibos por hacer».
- Tests: `dianStateNote.test.ts`, `InvoiceHistory.acciones.test.ts` (jsdom), `CreditModeParts`, `creditModeView`, `.credito`, `.recibos` ajustados. Gates: `tsc`, `vitest` 6944 ✔, `next build`. Sin probar en navegador.
### UI · Historial: acciones en «⋯» (H-05), vacío con camino (H-07), sin «Preguntar a la DIAN» ✅ (2026-11-21)
- Maqueta `docs/ui/mockups/27-historial.html`; Jean eligió H-05 y H-07, y quitar «Preguntar a la DIAN». **Fila** (`InvoiceHistory.tsx`): «Ver», «PDF» (con texto desde 1024 px) y «⋯» en todos los anchos; «⋯» trae «Descargar XML» y, al final, «Anular factura» (apagado con su motivo si es a crédito o de modo desconocido, igual que antes). Una nota crédito no tiene «⋯». **Vacío**: «Cada factura o nota crédito que emita desde esta app queda aquí…» y «Ir a «Por facturar»» (`onGoToQueue`, `page.tsx` → pestaña de la cola); con filtros sin resultado no cambia.
- **«Preguntar a la DIAN» retirado de la pantalla**: salen el botón, `handleCheckDian`, `busyDianCheck`, `canCheckDian` y su test. **Siguen**: la ruta `POST /api/invoices/[id]/dian-status`, `mappers/dianCheck.ts` y `dianCheckToastTone` (sin uso en la UI) y el refresco automático (5 min, 15 min, 1 h, 6 h, 24 h, 48 h; a las 72 h deja de preguntar). **Riesgo a decidir**: una factura «Esperando respuesta» de más de 72 h ya no tiene forma de reconsultarse desde la app. Ayuda (`ayuda.ts`, `TEXTOS.md`, `INVENTARIO.md`) ajustada.
- Tests: `InvoiceHistory.acciones.test.ts` (jsdom), `InvoiceHistory.test.ts` y `.credito.test.ts` actualizados. Gates: `tsc`, `vitest`, `next build`. Sin probar en navegador.
### Cola: «Volver a la lista» refresca la fila al instante ✅ (2026-11-21)
- **Causa (probable, sin medir en producción):** con corte de facturación guardado, `/api/queue-state` no clasifica un estado facturable sin los hechos de Provet del último sondeo completo en esa instancia (60 s); respondía `null` y la fila seguía «Descartada» hasta el sondeo de 20 s. «Ya está en Siigo» no lo sufre (DESCARTADA no es facturable).
- **Cambio:** `needsFullRefresh` (`queueDismissClient.ts`) y `onFullRefresh` en `useQueueStatePoll`: si la lectura ligera tras guardar no trae la fila, se lanza el refresco completo de inmediato (`page.tsx` pasa `handleRefresh`). Refresco: evento tras guardar (`queue-dismissal-changed`), dueño `useQueueStatePoll.ts`. Duplicados: revisado, no hay (PK por factura, JOIN solo al descarte activo). Gates: `tsc`, `vitest`, `next build`.
- **Hueco cerrado (mismo día):** un refresco pedido con un sondeo de Provet en vuelo se descartaba (`inFlight`) y ese sondeo podía traer el estado anterior. Ahora `useConsultationQueue` lo recuerda (`rerunAfter`) y repite el sondeo completo al terminar el que estaba en vuelo; sin apilar peticiones. Test `useConsultationQueue.rerun.test.ts` (falla sin el cambio). Sin probar en navegador.
### UI · Cola: la tabla se queda quieta al cambiar de filtro; ayuda de «Otras» ✅ (2026-11-21)
- **Columnas** (`QueueTable.tsx`): antes el ancho salía del contenido de las filas visibles y saltaba al cambiar de filtro o de vista (medido a 1892 px con las mismas columnas: Cliente 209 → 276 → 497 px, Estado 199 → 349). Ahora un `<colgroup>` con anchos fijos (Factura 190, Cliente 220, Documento 130, Paciente 150, Total 150, Pago 120, fecha 150, Estado 240, Acción 270) que cubren lo más ancho que trae cada celda; son los mismos en «Listas», «Todas» y «Otras». En «Otras» (sin Estado) el ojo ocupa los dos últimos huecos (`colSpan` 2, a la derecha) y la fecha (Creada) queda en el hueco de Finalizada. Medido de nuevo a 1892 px: posiciones y anchos idénticos en las tres vistas. **A 1366 px queda una variación de ~14 px** entre vistas (ahí el ancho apenas alcanza para el contenido más ancho y gana el contenido); no se fuerza `table-fixed` para no cortar los botones. Sin cambio de columnas, botones, id ni filtros. Test: `QueueTable.cols.test.ts` (falla sin el cambio).
- **Ayuda**: «Una fila no está en Listas por facturar: búsquela en **Otras** o en **Todas**…» (`ayuda.ts`, `TEXTOS.md`), con el sí de Jean.
- Gates: `tsc`, `vitest`, `next build`. Sin probar con datos reales.
### UI · Cola: filtros Estado y Tipo, sin pestaña «Falta mapear» ✅ (2026-11-21)
- Por pedido de Jean (maqueta B, «Estado dentro de la vista»). **Barra** (`QueueFilterBar.tsx`, `QueueFilterMenu.tsx`): vistas «Listas por facturar · Todas · Otras ▾» y, aparte, **Estado ▾**, **Tipo ▾** y «Quitar filtros» a su derecha (solo con algo marcado). **Estado** (`queueFacets.ts`): Para facturar (Lista, Falta mapear, Revisar en Siigo, Nota crédito) y En curso (Sin finalizar en Provet, En edición, Emitiendo), color por familia (mismo `Badge` que la tabla; `queueFacets.test.ts` comprueba que cada fila cae en los estados que la tabla pinta). Varios estados = cualquiera; **Tipo** (Consulta / Venta de mostrador) se cruza con Estado. Ambos se aplican **dentro de la vista**; las cuentas (pestañas, subtítulo, y cada opción con el otro filtro puesto) los siguen; una opción con 0 filas sale apagada salvo que esté marcada; cambiar de vista conserva los filtros; cada cambio vuelve a la página 1. Sin filas con esos filtros: «Ninguna consulta con esos filtros» + «Quitar filtros» (`QueueFacetEmpty.tsx`), no «No hay consultas por facturar». **Menús**: aspecto de la maqueta; un clic afuera los oculta, Esc los cierra y devuelve el foco, ↑/↓/Inicio/Fin recorren, solo uno abierto; se quitaron «Varios = cualquiera» y «Sin marcar = todos». «Otras» pierde «Sin finalizar en Provet» (ahora es un estado) y su cuenta suma 4 vistas. En «Todas» las filas abiertas en Provet ahora muestran su Estado (antes la celda quedaba vacía). Sin cambio: columnas, botones, id, reglas de emisión y qué contiene cada vista (`queueFilters.ts`; los ids `unmapped`/`pending` siguen en el tipo pero ya no tienen botón). **Pendiente del sí de Jean**: `ayuda.ts` y `TEXTOS.md` dicen «búsquela en **Otras**» para una fila que no está en Listas; una venta sin finalizar ya no está en Otras (se ve en Todas o con Estado). Refresco: el de la cola (sondeo); los filtros son estado local de la pantalla (se pierden al recargar). Tests: `queueFacets.test.ts`, `QueueFilterBar.test.ts`, `QueueFilterBar.menus.test.ts` y `ConsultationQueue.facets.test.ts` (jsdom), y los de `queueFilterGroups`/`ConsultationQueue` actualizados. Gates: `tsc`, `vitest`, `next build`. Sin probar en navegador.
### UI · Tabla de la cola: mezcla aprobada (estado de C, hora de B) ✅ (2026-11-21)
- Por elección de Jean (maqueta, textos aprobados). **Estado** (`QueueCells.tsx`): «Lista» en verde cuando no hay nada que atender (antes «Por facturar» en cada fila); «Revisar en Siigo» + nota «Mismo valor que FV-3-20841, 20842» (`externalMatchView.ts`, nuevo `fvList`; con menos FV que consultas la nota sigue diciendo «puede faltar facturar alguna», para no esconder una venta sin facturar); «Nota crédito» en rojo pasa de bajo el total a Estado (las líneas «Líneas: $…» y «Revertida» siguen bajo el total); «Falta mapear» sola, sin «Lista». «Factura anulada · puede refacturarse», en proceso, error y los demás estados: sin cambio. **Fecha** (`queueDates.ts` `formatQueueWhen`, `DateCell`): hora en negrita y día relativo, «20:07 Ayer», «jue 19 nov», «10 nov», sin año si es el actual. **Columna Creada** fuera en «Listas»/«Todas»; la tabla de «Otras» la conserva (no tiene Finalizada). En «Todas» las filas con solo el ojo ahora muestran Finalizada (antes solo Creada; sin ella quedaban sin fecha). Sin cambio: columna Factura/id, botones, Cliente/Documento/Paciente/Total. Refresco de «Hoy»/«Ayer»: depende de que la tabla se repinte; el dueño es el sondeo de la cola (`useConsultationQueue.ts`, intervalo configurable). **No verificado** que se repinte cuando el sondeo no trae cambios: si no, «Hoy» puede quedar pegado pasada la medianoche hasta el próximo cambio o F5. Ayuda: «La columna Estado debe decir **Lista**» (`ayuda.ts`, `TEXTOS.md`, `INVENTARIO.md`). Tests: `queueDates.when.test.ts`, `QueueStatusContent.new.test.ts`, y los de `externalMatchView`/`ConsultationQueue` actualizados. Gates: `tsc`, `vitest` 6877 ✔, `next build`. Sin probar en navegador.
### UI · Cajón del ojo, propuesta A «Veredicto primero» ✅ (2026-11-21)
- Por elección de Jean (maqueta de 3 propuestas, A de 3). `QueueReasonSection.tsx` pasa a banner de veredicto por tono: ámbar (borrador), **verde** (`status-accepted`, «Ya facturada en Siigo») y neutro, con icono y botón «Copiar» del número de FV (`queueReasonView.ts` suma `tone: "ok"` y `reference`; el botón avisa «No se pudo copiar» si el navegador lo niega). `ConsultationReadOnlySummary.tsx`: total grande arriba (con los avisos de la cola), «Cliente y pago» en una rejilla con Creada y Finalizada (ya no hay «Fechas» aparte), «Líneas (n)» con encabezado Ítem/Cant./Valor y fila de total (`row.total`, sin recalcular). Pendiente por no haber enlace real: «Abrir en Siigo / Provet» y agrupar líneas idénticas (alteraría lo que se factura). Refresco: el de la cola (poller), sin cambio. Tests: `ConsultationReadOnlySummary.reason.test.ts` (+4). Gates: `tsc`, `vitest` 6866 ✔, `next build`. Sin probar en navegador.
### UI · Cola: tres controles siempre; «Facturar» gris con el motivo debajo ✅ (2026-11-21)
- Por pedido de Jean se revierte la parte de 26-A que quitaba «Facturar» de las filas no listas: la fila de crédito trae siempre [Facturar] [Revisar y facturar] [⋯]. Si falta mapeo o un campo está mal, «Facturar» vuelve **gris** (`aria-disabled`, enfocable, motivos en el `title`; sigue sin emitir), «Revisar y facturar» es el sólido, y debajo un aviso ámbar con icono: «Falta mapear 1 producto» / «Faltan mapear N productos» (`rowBlockNote.ts`, nuevo; `EmitReadiness.unmappedCount` sale de D15) seguido del motivo del campo tal como lo dice la regla. Pulsar el aviso abre el panel en ese campo. La regla de emisión (`emissionEligibility.ts`) no cambia. Ayuda de «Cola» vuelve a decir «Si **Facturar** está gris…» (texto por revisar por Jean). `QueueRowActions.tsx` 148 líneas. Gates: `tsc`, `vitest` 6862 ✔, `next build`. Sin probar en navegador.
### UI · /settings: sin chip de modo ni «Cerrar sesión» repetidos ✅ (2026-11-21)
- El marco de `/settings/*` (AJ3) ya trae una barra con el chip de modo y «Cerrar sesión»; `credentials/page.tsx` y `mapping/page.tsx` los repetían en su encabezado. Se quitan (con sus imports). `/settings/password` conserva su salida (con sesión temporal va sin marco). Test: `src/test/settingsNoDuplicateBar.test.ts`. Refresco del chip: el de la barra (`emissionModeSync.ts`), sin cambio. Gates: `tsc`, `vitest` 6856 ✔, `next build`.
### UI · Corrección de 26-A: «Ya está en Siigo» toma toda la celda ✅ (2026-11-21)
- Al pedir la confirmación, la celda muestra **solo** la pregunta y [Sí, ya está en Siigo] / [Cancelar]: se ocultan «Facturar», «Revisar y facturar», el «⋯» y los avisos (antes quedaban a la vista, con dos botones sólidos y el texto cortado por el `nowrap`). El estado sube de `DismissAction` a la celda (`useDismissAction`). Ayuda de «Cola» corregida: ya no dice «Si **Facturar** está gris… nota gris» sino «solo trae **Revisar y facturar**… nota amarilla» (`ayuda.ts` y `docs/ayuda/TEXTOS.md`; **pendiente el «sí» de Jean sobre el texto nuevo**). `docs/PLAN_FACTURAR_DIRECTO.md` §5 sigue describiendo el «Facturar» gris: es histórico, lo reemplaza el mockup 26-A. `QueueRowActions.tsx` 146 líneas. Gates: `tsc`, `vitest` 6852 ✔, `next build`.
### UI · Botones de acciones de la cola, mockup 26-A ✅ (2026-11-21)
- Un solo botón sólido por fila: con la fila lista, «Facturar» (sólido) + «Revisar y facturar» (neutro); con algo por revisar, **no hay «Facturar» apagado**: «Revisar y facturar» es el sólido y el aviso pasa a línea ámbar con icono (sigue abriendo el panel en el campo). «Ya está en Siigo» pasa al menú «⋯» (`QueueRowMenu.tsx`, nuevo, 71 líneas: `fixed` para no recortarse en el scroll; teclado y Escape). La etiqueta «Revisar y facturar» se conserva en todas partes (la ayuda aprobada la cita; el mockup decía «Revisar»). Directo apagado sin `dismiss`: la celda es la de antes, carácter por carácter. `QueueRowActions.tsx` 135→142 líneas, `QueueDismissAction.tsx` 60→61. Sin cambio de datos ni de emisión. Gates: `tsc`, `vitest` 6849 ✔, `next build`. Sin probar en navegador (el «⋯» y su posición `fixed` solo se ven con la app corriendo).
### UI · Tipo de documento en la cola, mockup 25-A ✅ (2026-11-21)
- «Consulta» y «Venta de mostrador» pasan de texto gris a chip con icono y color (`QueueDocKind.tsx`, 16 líneas; azul `info` y verde azulado nuevo `sale` en `tailwind.config.ts`, distinto del verde de «Aceptada»). Solo la primera columna de la tabla; el cajón del ojo y las tarjetas del celular siguen con texto. `QueueCells.tsx` 114→114 líneas. Sin cambio de datos ni de emisión; refresco: el de la cola (poller de 20 s). Gates: `tsc`, `vitest` 6846 ✔, `next build`. Sin probar en navegador.
### Plan V · V6.3 ✅ (2026-11-21)
- El cajón nombra la línea de «Control y corte de puntos»: «No se factura» solo con `504` a $0 exacto; con precio, alerta. V6.2 ya se puede mergear. Gates: `tsc`, `vitest` 6843 ✔, `next build`. Siguiente: **V6 completo**; sigue V8.6–V8.8 (V8.7 Opus) y VZ.
### Plan V · V6.2 ✅ (2026-11-21)
- La línea $0 del ítem `504` sale del payload y del espejo del servidor; solo-`504` ⇒ «Sin cobro» y error por nombre. Gates: `tsc`, `vitest` 6834 ✔, `next build`. **No mergear sin V6.3.** Siguiente: **V6.3 (Sonnet)**.
### Plan V · V6.1 ✅ (2026-11-21)
- Lista `504` + regla D-5 en `nonBillableItems.ts` (aún sin uso). Gates: `tsc`, `vitest` 6824 ✔, `next build`. Siguiente: **V6.2 (Opus + `/code-review high`)**.
### Plan V · V5.3 ✅ (2026-11-21)
- Ayuda de la Cola: «Sin finalizar en Provet» y «Ya facturadas en Siigo» son filtros de **Otras**, no un estado de la columna; globo nuevo «Ya está en Siigo» aprobado por Jean. Gates: `tsc`, `vitest` 6818 ✔, `next build`. Siguiente: V6.1 (Sonnet); V5 completo.
### Plan V · V5.2b ✅ (2026-11-21)
- El ojo trae «Por qué no está en Listas» (descartada: quién y cuándo + sospecha de la app; ya facturada en Siigo · FV; anterior al inicio; sin cobro; borrador), la fecha de finalización y, solo en descartadas, «Volver a la lista». Gates: `tsc`, `vitest` 6816 ✔, `next build`. Siguiente: **V5.3 (Haiku)**.
### Plan V · V5.2 ✅ (2026-11-21)
- Las vistas de «Otras» sin Finalizada, Estado ni botones (solo el ojo); la tabla sale a `QueueTable.tsx` (`ConsultationQueue.tsx` 401→298). Gates: `tsc`, `vitest` 6802 ✔, `next build`. Siguiente: **V5.2b (Sonnet)**; no mergear V5.2 sin V5.2b (el motivo pasa al ojo).
### Plan V · V5.1 ✅ (2026-11-21)
- Fijos Listas por facturar · Falta mapear · Todas; «Otras» = Sin finalizar, Ya facturadas en Siigo, Anterior al inicio, Sin cobro, Descartadas (nuevo filtro `discarded`). Gates: `tsc`, `vitest` 6796 ✔, `next build`. Siguiente: V5.2 (Sonnet, requiere mockup 24 ya aprobado).
### Plan V · V4.3 ✅ (2026-11-21)
- Aviso en el cajón cuando el tercero ya existe en Siigo con otro nombre/correo (`POST /api/siigo-customer`, lectura, 0 escrituras). Gates: `tsc`, `vitest` 6793 ✔, `next build`. Siguiente: V5.1 (orden: V5 antes de V4.5); V4.4 bloqueada (sin sandbox), V4.5 es de Jean.
### Plan V · V4.2 ✅ (2026-11-21)
- Botón «Consumidor final» en el cajón (preset CC · 222222222222 · «Consumidor Final»); D28 igual. Gates: `tsc`, `vitest` 6751 ✔, `next build`. Siguiente: V4.3 (Sonnet). Pendientes abiertos PV-1…PV-3 (`PLAN_VENTAS_MOSTRADOR.md`, antes de §5): valor real del tercero `222222222222`, correo obligatorio, prueba en navegador.
### Plan V · V4.1 ✅ (2026-11-21)
- Tests de cliente incompleto (sin correo ni calle ⇒ D20/D22, el cajón deja completarlos) y vigilante de que la app no escribe en Provet. Sin cambio de código. Gates: `tsc`, `vitest` 6746 ✔, `next build`. Siguiente: V4.2 (Sonnet).
### Plan V · V3.5 ✅ (2026-11-21)
- Insignia «Posible factura en Siigo» → «Posible FV en Siigo · FV-3-20841» (varias: «… (+N)»). Solo texto. Gates: `tsc`, `vitest` 6738 ✔ (236 `.pg` omitidos), `next build`. Siguiente: V4.1 (Sonnet); V5.1/V5.2 traen «Otras → Descartadas».
### Plan V · V3.4 ✅ (2026-11-21)
- UI de «Ya está en Siigo» (botón con confirmación en línea en cada fila facturable de «Listas») y «Volver a la lista» dentro del ojo de una descartada. Gates: `tsc`, `vitest` 6736 ✔ (236 `.pg` omitidos, V3.4 no tiene), `next build`. Detalle en «Resolved — Plan V». Siguiente: **V3.5 (Sonnet)**; V5.1/V5.2 traen la vista «Otras → Descartadas».
### Plan V · V3.3 ✅ (2026-11-21)
- El servidor rechaza emitir una factura descartada (409 `queue_row_dismissed`, antes y después del claim, bajo un lock por factura) y rechaza descartar una con claim (409 `queue_row_claimed`). Con esto, emitir y descartar la misma factura nunca ganan los dos (`.pg` y mutaciones). `/code-review high`: 1 corregido, 2 aceptados. Gates: `tsc`, `vitest` 6956 ✔ con Postgres, `next build`. Siguiente: V3.4 (Sonnet).
### Plan V · V3.2 ✅ (2026-11-20)
- «Ya está en Siigo» / «Volver a la lista» en el servidor: `POST`/`DELETE /api/queue-dismissals` (cualquier sesión, auditado), estado DESCARTADA en el cruce de la cola (claim e historial mandan; antes del corte). Bug de carrera hallado y corregido por el `.pg` (`restored_after`). Gates: `tsc`, `vitest` 6920 ✔ con Postgres, `next build`. Siguiente: V3.3 (Opus + `/code-review high`).
### Plan V · V3.1 ✅ (2026-11-20)
- DDL `docs/sql/SQL_V_descartes.sql`: tabla `queue_dismissals` (una fila por factura, clave de 11 dígitos), RLS sin políticas. **Aplicada en Supabase producción** (pedido de Jean: «corre tú en supabase»), V1–V3 verificadas, 0 filas. Gates: `tsc`, `vitest` 6862 ✔ con Postgres, `next build`. Siguiente: V3.2 (Opus).
### Plan V · V8.8 ✅ (2026-11-20)
- Pruebas con las formas medidas de NC (consulta, venta total, venta parcial, NC de NC): 11 tests, sin cambio de código, validados por mutación. Gates: `tsc`, `vitest` 6640 ✔, `next build`. **Hallazgo cerrado:** la NC 22379 es de $0 (medido) y `zero_line` la rechaza con razón; sin cambio de guardas. Siguiente: V3.1 (Opus) o V6.1.
### Plan V · V8.7 ✅ (2026-11-20)
- NC de NC (5 de 70, Q7): ni en la cola de devoluciones ni emitible; sin cambio de código, 10 tests que lo fijan (validados por mutación). Gates: `tsc`, `vitest` 6629 ✔, `next build`. Siguiente: V8.8 (Sonnet).
### Plan V · V8.6 ✅ (2026-11-20)
- Cola de devoluciones, cajón de NC parcial y «Anular» muestran el número de factura y «Venta de mostrador»; sin «consulta #null». Gates: `tsc`, `vitest` 6619 ✔, `next build`. Siguiente: V8.7 (Opus).
### Plan V · V1.7 ✅ (2026-11-20) — no mergear hasta V8.6
- Aceptación de las 6 ventas de mostrador (Σ $174.100, montos sintéticos con las formas medidas): aparecen en «Listas» y generan payload válido de Siigo en mock. Gates: `tsc`, `vitest` 6611 ✔ (201 `.pg` omitidos), `next build`. Siguiente: V8.6 o V3.1.
### Plan V · V1.5 ✅ (2026-11-20) — no mergear hasta V1.7
- Emisión de ventas de mostrador: lectura por id de factura, clase y número verificados, corte, NC de Provet por factura ⇒ 409, total y filas de la venta; el resto del flujo es el de una consulta. Gates: `tsc`, `vitest` 6808 ✔ con Postgres, `next build`. Siguiente: V1.7 (Sonnet), o V3.1 (Opus).
### Plan V · V8.5 ✅ (2026-11-20) — no mergear hasta V1.5
- Mapeador puro `invoiceCreditNote.ts`: «tiene NC real de Provet» por factura (enlace `credit_note_original_invoice`), NC de NC sin netear, error en español para V1.5. Gates: `tsc`, `vitest` 6553 ✔, `next build`. Siguiente: V1.5 (Opus + `/code-review high`).
### Plan V · V8.4 ✅ (2026-11-20) — no mergear hasta V8.5/V1.5
- NC parcial y §8.2 por factura (consulta o venta de mostrador); claim, historial y auditoría de la NC con el número de la original. Gates: `tsc`, `vitest` 6741 ✔ con Postgres, `next build`. Siguiente: V8.5 (Opus + `/code-review high`).
### Plan V · V8.3 ✅ (2026-11-20) — no mergear hasta V8.4
- La cola de notas crédito une cada NC con su factura original por `credit_note_original_invoice` (no por `original_consultation`), clasifica consulta / venta de mostrador / NC de NC y busca el claim por el número de la original. Las originales de venta se leen una a una (`GET /invoice/{id}/`, tope 10). Una NC de venta sale «inválida» hasta V8.4. Gates: `tsc`, `vitest` (6520 ✔), `next build`. Siguiente: **V8.4 (Opus, `/code-review high`)**.
### Plan V · V8.2 ✅ (2026-11-20)
- `provetInvoiceRawSchema` exige `credit_note_original_invoice` en una NC (falla en voz alta si falta); opcional en facturas ordinarias. Tests y fixtures de NC actualizados. Gates: `tsc`, `vitest` (6478 ✔), `next build`. Siguiente: V8.3 (Opus).
### Plan V · V8.1 ✅ (2026-11-20)
- `scripts/medir-mostrador.ts` (446 → 566 líneas; es script, fuera del límite de 150) gana la sección **V8.1** bajo `--nc`: (a) de las NC de venta de mostrador, por cada parcial: filas de la NC (`GET /invoice/{id}/` → `invoice_row`), cuántas traen `credited_invoicerow` y cuántas apuntan a una fila de la original; (b) las NC cuya original es otra NC (estado, fecha, signo, enlaces, `original_consultation`); (c) con `--siigo`, cruce heurístico con `GET /v1/credit-notes` (mismo importe al centavo y fecha ≤ 15 d, uno a uno; «sin par» = sin par probable). Solo GET; no imprime nombres, documentos ni importes. Presupuesto +40 llamadas a Provet.
- Comando (PowerShell, credenciales de producción de Provet y Siigo en `.env.local`): `npx tsx --env-file=.env.local scripts/medir-mostrador.ts --dias=1 --nc --nc-dias=365 --siigo | Out-File -Encoding utf8 medicion-mostrador-v81.txt` (la salida queda fuera de git). Luego pegar la salida a Claude.
- **Medido por Jean (producción, solo lectura, 102 llamadas, 0 × 429)** — detalle en H-17 del plan: (a) las 4 parciales de venta (NC 18383, 19760, 22379, 25977) devuelven `invoice_row` de 0 filas en la NC y en la original ⇒ `credited_invoicerow` **inconcluso**; (b) las 5 NC de NC son del mismo día que la NC que revierten (positiva sobre negativa), 4 sobre NC de consulta y 1 sobre una de venta; (c) 26/70 NC con par probable en Siigo: ventas 10/23, NC de NC 0/5. Salida cruda fuera de git.
- **Ampliación:** el script ahora lee las filas de las 4 parciales y de sus originales por `/invoicerow/?invoice__in=` (la vía que sí trae filas en M9), y dice si la NC es de total menor que la original (sin imprimir importes). Corrida: la misma de arriba; la parte (a) es la que cambia. Presupuesto de V8.1: 60.
- **2.ª corrida (110 llamadas, 0 × 429):** por `/invoicerow/?invoice__in=<NC>` las 4 parciales traen 1 fila con `credited_invoicerow` (URL, 4/4) y cantidad negativa (4/4); `sum_total` negativo en 3/4 (NC 22379 no). `invoice_row` embebido de `GET /invoice/{id}/` sale vacío en las NC. No verificado: que la URL apunte a una fila de la original.
- Consecuencias: V8.4 usa `credited_invoicerow` leyendo por `/invoicerow/` (no por `invoice_row` embebido; el signo de `sum_total` no sirve); V8.5 debe decidir si el bloqueo es neto (una NC-de-NC revive la factura); V8.7 sin cambios (manual). Gates: `tsc`, `vitest` (6468 ✔), `next build`.
### Plan V · V1.6 ✅ (2026-11-20) — no mergear hasta V8.4/V1.5
- La cola muestra bajo el número de factura el tipo «Consulta» / «Venta de mostrador» (icono de tienda) y el ojo (resumen de solo lectura) lo dice en su cabecera; el paciente «—» de una venta no se repite. Gates: `tsc`, `vitest` (6468 ✔, 198 `.pg` omitidos), `next build`. Siguiente: **V1.5 (Opus, tras V8.5)**; en orden: V8.1–V8.5.
### Plan V · V1.4 ✅ (2026-11-20) — no mergear hasta V8.4/V1.5
- `GET /api/consultations` junta consultas y ventas de mostrador (`fetchCounterSales` + `buildCounterSaleQueue`, mismo caché de 30 s; fallo de la lectura de ventas ⇒ 502). Corte, estado y coincidencia con Siigo corren sobre la lista unida; refresco: poller de 20 s y `queue-state`. Gates: `tsc`, `vitest` (6465 ✔), `next build`. Siguiente: **V1.5 (Opus, tras V8.5)**; en orden: V8.1–V8.5.
### Plan V · V1.3 ✅ (2026-11-20) — no mergear hasta V8.4
- `buildCounterSaleQueue` (`src/mappers/counterSaleToQueue.ts`, nuevo, 124 líneas): venta de mostrador → fila de cola con el número de factura como id, `sum_total` verbatim (ninguna fila descartada), `total_with_vat`, `detectTotalMismatch`, `finalizedAt = invoice_date` y paciente «—». `hasCreditNote` queda en V8.5. Montos de las 6 ventas reales aún pendientes (V1.7). Gates: `tsc`, `vitest` (6459 ✔), `next build`. Siguiente: **V1.4 (Sonnet)**.
### Plan V · V1.2 ✅ (2026-11-20)
- `fetchCounterSales` (`src/services/provetCounterSales.ts`, nuevo, 87 líneas): lee ventas de mostrador (Finalized por `invoice_date__gte`, borradores por `modified__gte`, ambos con `countersale__is=true` y re-filtrados en el cliente) más clientes, teléfonos y filas por lotes. Truncado o lote fallido ⇒ error, nunca lista parcial; solo lectura. Gates: `tsc`, `vitest` (6436 ✔), `next build`. Siguiente: **V1.3 (Opus)**.
### Plan V · V1.1 ✅ (2026-11-20)
- `countersale` booleano obligatorio en `provetInvoiceRawSchema` (falta o no booleano ⇒ falla); 40 fixtures de test ganan `countersale: false`. Gates: `tsc`, `vitest` (6426 ✔), `next build`. Fixtures de las 6 ventas reales pendientes (se toman en V1.3/V1.7). Siguiente: **V1.2 (Sonnet)**.
### Plan V · V2.7 ✅ (2026-11-20) — no mergear hasta V8.4
- El historial muestra una venta de mostrador emitida con paciente «—» y la anula con la clave de la factura (el camino ya estaba abierto desde V2.3; 5 tests lo fijan). Gates: `tsc`, `vitest` (6418 ✔), `next build`. Siguiente: V3.1 (Opus) o V1.1 según el orden global.
### Plan V · V2.6 ✅ (2026-11-20) — no mergear hasta V8.4
- Los paneles «Emisiones bloqueadas», «Pendientes antiguos» y el detector de anulaciones hablan de «factura <número>» en cabeceras, confirmación de desbloqueo y errores; la ayuda dice «número de factura». Pendiente de Jean: revisar 2 frases de ayuda. Siguiente: V2.7.
### Plan V · V2.5 ✅ (2026-11-20) — no mergear hasta V8.4
- La cola, el cajón «Facturar», la vista de solo lectura, el historial y la auditoría muestran el **número de factura de Provet** (sin «#»; «Cola de facturas», columna «Factura»); el buscador encuentra por número (también pegado con «#» o puntos) y el historial busca por el número de Provet. Gates: `tsc`, `vitest` (6604 ✔, con `.pg`), `next build`. Siguiente: **V2.6 (Sonnet)**.
### Plan V · V2.4 ✅ (2026-11-20) — no mergear hasta V8.4
- La búsqueda por marca en Siigo (`FEV:<Idempotency-Key>`) y el reconciliador **no dependen del id de consulta**; F-14 compara contra la clave del claim (número de factura). Sin cambio de código; 10 tests nuevos lo fijan (validados por mutación). Prefijo «Consulta Provet #» sin cambiar (Jean). Gates: `tsc`, `vitest` (6387 ✔), `next build`. Siguiente: **V2.5 (Sonnet)**.
### Plan V · V2.3 ✅ (2026-11-20) — no mergear hasta V8.4
- «Facturar» envía el **número de factura de Provet** (`documentKey`) + `invoiceId` + `consultationId`; el servidor comprueba los tres contra la lectura fresca de Provet (409 en español si no cuadran, antes del claim y de Siigo). Claim, historial, auditoría y marca en Siigo usan el número. Lo que V2.2 dejó roto («Facturar» fallaba) queda resuelto. **Abierto:** las NC de Provet sobre facturas de la app quedan bloqueadas (en voz alta) hasta V8.4. Gates: `tsc`, `vitest` (6377 ✔), `next build`, `.pg` 197 ✔ en Postgres real. Siguiente: **V2.4 (Opus)**.
### Plan V · V2.2 ✅ (2026-11-20) — no mergear hasta V2.3
- La fila de consulta de la cola usa el **número de factura de Provet** como `id` (`queueRowKey.ts`); `consultationId` e `invoiceId` van aparte. Sin factura finalizada: `borrador-<id>` o `consulta-<id>` (solo visual). Dos Finalized para una consulta ⇒ error en voz alta con los dos números. **Hasta V2.3 «Facturar» falla** (el servidor aún busca por consulta): no mergear. Gates: `tsc`, `vitest` (6338 ✔), `next build`. Siguiente: **V2.3 (Opus, `/code-review high`)**.
### Plan V · V2.1 ✅ (2026-11-20)
- Script `scripts/medir-mostrador.ts` (400 → 446 líneas) con M11 (`--dobles`). **Medido por Jean en producción** (5 d + NC de 365 d, solo lectura, 118 llamadas, 0 × 429): (a) 117 consultas con factura Finalized en la muestra, **0** con 2+; (b) 70 NC leídas, 46 con `original_consultation`, 42 consultas distintas, **42/42 con exactamente 1 Finalized no-NC**, 0 con 2+. **Conclusión: no hay evidencia de refacturación sobre la misma consulta**; V2.2 no programa el bloqueo «dos Finalized» (evidence gate 3); si aparece una, la clave debe fallar en voz alta.
- Hallazgos de paso (misma corrida): 165 Finalized = 117 consultas + 47 mostrador + 1 NC; `invoice_number` 11 dígitos, 0 repetidos; 51 borradores sin número; M10: de 70 NC, original = consulta ×42, mostrador ×23 (0 con `original_consultation`), **otra NC ×5** (insumo de V8.7); parciales 39, totales 31. En M8, 33 de 117 consultas salieron «sin filas» por el lote de `/invoicerow/` (1 lote con error/truncado), pero `GET /invoice/{id}/` trae `invoice_row` con 68–149 filas: es truncamiento del lote, no facturas vacías. Salida cruda fuera de git. Gates: `tsc`, `vitest` (6309 ✔), `next build`. Siguiente: **V2.2 (Opus)** sin el bloqueo, o V2.3 (Opus).

### Plan V · V0.3 ✅ (2026-11-20)
- Mockup `24-cola-ventas.html` aprobado por Jean con M-1…M-4 (Listas por facturar; sin ojo en Listas; tipo en las dos clases; «Cola de facturas»). Solo documentación. Siguiente en el orden del plan: **V2.1 (Sonnet)** script de medición (lo corre Jean); en paralelo posible **V2.3 (Opus)**, que solo depende de V0.1.
### Plan V · V0.1 ✅ (2026-11-20)
- Clave de documento (`src/mappers/documentKey.ts`): número de factura de Provet de 11 dígitos o `borrador-<id>`; un id de consulta o un borrador no pasan a claims. 39 tests. Arreglo de 1 línea en `scripts/medir-frecuencia-nc.ts` (rompía `tsc` en la base). Gates: `tsc`, `vitest` (6309 ✔), `next build`. Siguiente: **V0.3 (Sonnet)** mockup `24-cola-ventas.html`, o **V2.1 (Sonnet)** script de medición; V2.3 (Opus) ya solo depende de V0.1. Detalle en «Resolved — Plan V».
### Reunión 2026-11-20: ventas de mostrador, número de factura, cliente nuevo — entendimiento, sin código ✅ (2026-11-20)
- Pedidos de la clínica (aún **sin plan ni código**): (1) la cola solo trae consultas; faltan las **ventas de mostrador**; (2) usar el **número de factura de Provet** (11 dígitos) en vez del id de consulta, en toda la app; (3) botón para quitar de «Listas» una factura ya hecha en Siigo + acortar «Posible factura en Siigo»; (4) cliente nuevo; (5) «CONTROL Y CORTE DE PUNTOS» solo no se factura. Decisiones de Jean: la app **no escribe nada en Provet**; el cliente nuevo se crea en Provet y la app lo lee y lo manda a Siigo (que crea el tercero); consumidor final `222222222222` como hoy (Facturar / Revisar y facturar) + opción explícita en el cajón; «Sin finalizar» pasa a «Otras» (barra Listas | Falta mapear | Todas | Otras), sin columnas Finalizada/Estado ni botones, solo el ojo; la línea $0 de «CONTROL Y CORTE DE PUNTOS» se puede omitir en facturas mixtas.
- **Medido en producción** (`scripts/medir-mostrador.ts`, 5 d, solo lectura): 159 facturas Finalized = 111 consultas + 47 ventas de mostrador + 1 NC; `countersale` es **booleano**; `countersale__is=true` filtra bien (47/47); `invoice_number` = 11 dígitos, prefijo vacío, departamento 1, 0 repetidos; los borradores (55) no tienen número; 99–100 % de los clientes traen documento; «CONTROL Y CORTE DE PUNTOS» (item 504) siempre `sum_total` 0 (3 facturas solo con él, total $0, 1 mixta). Salida cruda fuera de git (`medicion-mostrador.txt`).
- **Abierto:** filas de las ventas de mostrador (M9, en un lote aparte); caso B de Siigo (tercero nuevo) sin medir, marcado en `docs/apis/EVIDENCIA_APIS.md §1.14`; la app **no ha facturado nada en producción**, así que no hay claims que migrar al cambiar la clave de consulta a factura (confirmar que la base de producción no tiene filas en `invoice_claims`).
### Cola: el ojo solo en filas sin acciones ✅ (2026-11-20)
- Jean: el ojo «Ver consulta» no tiene sentido en la cola de facturar (esas filas ya tienen «Facturar» / «Revisar y facturar», que abre el cajón). Ahora el ojo sale **solo** en las filas sin botones: «Anterior al inicio de la app» y «Ya facturada en Siigo» (`rowHasActions`, `queueFilters.ts`). La celda de acción del resto de filas vuelve a ser, carácter por carácter, la del golden original de `QueueRowActions.test.ts` (se quitó el ajuste que le hice al golden). Gates: `tsc`, `vitest` (6270 ✔), `next build`.
### Opciones de hosting: datos anotados ✅ (2026-11-20)
- Jean pidió revisar a fondo las alternativas a Vercel y dejar los datos escritos: `docs/OPCIONES_HOSTING.md` (precios, límites, términos y lo que no se pudo confirmar, con fuentes; clase B, **vigencia hasta 2026-12-20**). **No cambia ninguna decisión**: sigue vigente Vercel Pro (2026-10-14) y Render Starter como alternativa condicionada (§21). Lo nuevo: Render cobra además una cuota por *workspace* (Hobby $0 / Pro $25), Hetzner en EE. UU. ronda $20,49 (el «$5» es solo Europa), Cloudflare Workers sigue bloqueado por los 128 MB por isolate (scrypt 2^17) y App Runner de AWS cerró a clientes nuevos. **Riesgo que sigue abierto:** el proyecto está en Vercel **Hobby** (no comercial, puede cerrarse sin aviso) y T-3 sigue sin pagar; es decisión de la dueña. Solo documentación: los gates no cambian.
### Cola: ojo «Ver consulta» en cada fila ✅ (2026-11-20)
- Cada fila de la tabla (también las «Anterior al inicio de la app», que tenían la última columna vacía) trae un ojo que abre el cajón de solo lectura que ya existía para el celular (`ConsultationReadOnlySummary`): cliente, documento, pago, total y las líneas de Provet. Sin peticiones nuevas y sin emitir. En escritorio el cajón no lleva el aviso «abra en un computador». **No muestra la factura de Siigo** (FV, CUFE, PDF): las hechas a mano no las guarda la app. Refresco: el cajón lee la fila que la cola ya tiene (sondeo de la cola, `useConsultationQueue`). Golden de `QueueRowActions.test.ts`: ignora solo el ojo y su envoltorio; el resto de la celda sigue fijado. Gates: `tsc`, `vitest` (6269 ✔), `next build`. Falta (Jean): verlo en pantalla.
### «Posible factura en Siigo»: texto de pares consultas/FV ✅ (2026-11-20)
- Jean preguntó si se puede filtrar por mascota: **no**. Medido por Jean en Siigo (FV-3-20841/20842/20802/20832): las FV manuales **no llevan la mascota** ni en observaciones ni en el ítem, así que no hay con qué desempatar (el listado no trae ese campo). Cambio solo de **texto**: las filas «Posible…» con el mismo conjunto de FV se cuentan contra esas FV (`externalPairNotes`): 2 consultas y 2 FV iguales ⇒ «probablemente ya facturadas»; más consultas que FV ⇒ «puede faltar facturar alguna»; 1 consulta y 2 FV ⇒ «para esta consulta · revise antes de emitir». El aviso, el botón y la comprobación en vivo al emitir **no cambian**. Evidence gate: 1) la regla de coincidencia es la de F.5; 2) no hay campo nativo de mascota en el listado; 3) los pares salen en datos reales (#17219/#17220); 4) radio mínimo: solo texto. Gates: `tsc`, `vitest` (6266 ✔), `next build`.
### Corrección: «Elegir contraseña» ya no obliga a cambiarla ✅ (2026-11-20)
- Jean probó el panel en producción: la cuenta con la clave elegida por el administrador pedía crear otra al entrar. Era una decisión mía mal tomada: la clave que elige el administrador queda **definitiva** (`must_change_password = false`; sesiones abiertas cerradas, auditoría `staff.password_reset`). Solo «Restablecer» (clave aleatoria temporal) sigue obligando a cambiarla. `resetStaffPassword(..., { mustChange })`; el script no cambia. Gates: `tsc`, `vitest`, `next build`.
### Usuarios: el administrador elige la contraseña ✅ (2026-11-20)
- Nueva acción **«Elegir contraseña»** en Ajustes → Usuarios (`PATCH /api/settings/users/[id]` con `action: "setPassword"`): el administrador escribe la clave (mismas reglas que «Cambiar contraseña»: 10–128 caracteres, sin espacios en los bordes, dos campos que deben coincidir). Reutiliza `resetStaffPassword` (hash scrypt, `must_change_password`, sesiones cerradas, auditoría `staff.password_reset`); la clave no se devuelve ni se registra. La persona sigue cambiándola en su primer ingreso (`/settings/password`) por una que solo ella conozca; «Restablecer» (clave aleatoria) se conserva. Evidence gate: 1) mecanismo ya documentado y construido (U1/U2); 2) campos nativos `password_hash`, `must_change_password`, `session_epoch`; 3) posible: 2 admins, 1 recepción; 4) radio bajo, no toca emisión. Gates: `tsc`, `vitest` (6260 ✔), `next build`. Falta (Jean): probarlo con una cuenta de prueba; la ayuda `usuarios` no se tocó (decide Jean su texto).
### Revisión de la base y los workers ✅ (2026-11-20)
- Revisión de solo lectura de Supabase `fact-elect-vet` y de los workers: reconciliación horaria (1081 corridas, últimas 10 `success`) y respaldo nocturno (últimas 20 `success`) sanos; esquema vivo = `docs/sql`. Aplicado a mano por Jean/Claude y registrado en `docs/sql/SQL_HARDENING.sql`: `REVOKE` de `anon`/`authenticated` en 6 tablas y `DROP INDEX idx_invoices_consultation` (duplicado). Falta: simulacro de restauración real (T-4) y decisión de la dueña sobre el plan Pro. Detalle en «Resolved — Revisión de la base y los workers».
### El modo de emisión se actualiza solo en pantalla ✅ (2026-11-20)
- El chip de la barra y el cajón de emisión releen el modo al guardarlo en Credenciales, al volver a la pestaña y cada minuto; ya no hace falta F5. Una relectura fallida conserva el último modo confirmado. Falta (Jean): probarlo en un entorno de pruebas (cambiar el modo en un PC y mirar la barra en otro). Detalle en «Resolved — El modo de emisión se actualiza solo».
### Cambio de modo sin llaves de Siigo ✅ (2026-11-19)
- El formulario de Credenciales ya no exige las llaves para guardar el modo (el servidor nunca las usó); solo «Probar conexión» las pide. Falta (Jean): revisar el texto de ayuda y probarlo en un entorno de pruebas.
### Plan MD · MD4 ✅ (2026-11-19) — cierre del plan MD
- Playwright en Chromium real: los 3 estados en 1366/820/390 px, Credenciales con diálogo y teclado OK; docs al día. Falta (Jean): ver el preview y probar el cambio de modo **en un entorno de pruebas**; luego «mergea». Observación: a 390 px el chip «sin confirmar» no es corto (ver «Resolved — Plan MD»).
### Plan MD · MD3 ✅ (2026-11-19)
- Credenciales: tarjetas de modo («¿Llega a la DIAN?» Sí/No, «Modo actual», radios «Usar Pruebas/Producción») y resumen origen → destino del diálogo; `CredentialsForm.tsx` 240 → 179. Confirmación, `onSave` y textos intactos. Falta (Jean): probar el cambio de modo en un entorno de pruebas. Siguiente: **MD4 (Sonnet)** cierre con Playwright. `/clear` y `/subtarea MD4`.
### Plan MD · MD2 ✅ (2026-11-19)
- Chip por estado, franja con etiqueta y **Recargar**, borde superior de la barra y nombre «Pruebas · sin DIAN» (barra y pie del cajón). Falta (Jean): ver la barra en Pruebas y Producción en el preview. Siguiente: **MD3 (Sonnet, `/code-review high`)** Credenciales. `/clear` y `/subtarea MD3`.
### Plan MD · MD0/MD1 ✅ (2026-11-19)
- Plan **`docs/PLAN_MODOS_VISUAL.md` (MD0…MD4)** aprobado por Jean: dirección del mockup `23-modos.html` y nombre «Pruebas · sin DIAN». Solo UI (emisión, APIs y lógica del modo intactas). Prefijo `MD` registrado en la skill y en `docs/README.md`. Siguiente: **MD2 (Sonnet)** chip, franja, barra y pie del cajón; luego **MD3 (Sonnet, `/code-review high`)** Credenciales; **MD4** cierre con Playwright. `/clear` y `/subtarea MD2`.
### Plan AJ · AJ5 ✅ (2026-11-19) — cierre del plan AJ
- Playwright en navegador real (admin, recepción, contraseña temporal; 1366/820/767/390 px; teclado): menú, secciones activas, redirecciones y foco OK. Ayuda: «Ajustes → Herramientas» en la rutina de administración; la pantalla «paneles» pasa a `porRevisar` hasta el «sí» de Jean. README, `MANTENIMIENTO.md` e `INVENTARIO.md` al día. Falta: revisión de Jean del menú y su «sí» al texto; luego «mergea». Detalle en «Resolved — Plan AJ».
### Plan AJ · AJ4 ✅ (2026-11-19)
- Los seis paneles pasan a `/settings/tools` (admin, regla en `proxy.ts` + redirección en la página); `/settings` queda en Conexiones. Siguiente: **AJ5 (Sonnet)**. Detalle en «Resolved — Plan AJ».
### Plan AJ · AJ3 ✅ (2026-11-19)
- Marco compartido de `/settings/*`: un `NavBar`, menú lateral por rol y contenido; password y sesión `mcp` sin marco. Las 5 páginas pierden su marco y botón «Inicio»/«Ajustes». Siguiente: **AJ4 (Sonnet, `/code-review high`)**. Detalle en «Resolved — Plan AJ».
### Plan AJ · AJ1 ✅ (2026-11-19)
- Plan AJ · AJ2 ✅ (2026-11-19): mapper `settingsNav.ts` (menú por rol, sección activa). Siguiente: **AJ3 (Sonnet, `/code-review high`)**.
- Mockup `21-ajustes.html` aprobado por Jean (A-01…A-05). Solo documentación. Siguiente: **AJ2 (Sonnet)**. Detalle en «Resolved — Plan AJ».
### Plan AJ · AJ0 ✅ (2026-11-19)
- Registro del plan AJ (`docs/PLAN_AJUSTES_REDISENO.md`, aprobado por Jean) en la skill `subtarea`, en `docs/README.md` y en este estado. Solo documentación: sin código ni DDL. Gates verdes (tsc OK, vitest 255 archivos / 6181 tests OK, `.pg` omitidos, `next build` OK). Siguiente: **AJ1** (mockup `docs/ui/mockups/21-ajustes.html`, Sonnet). AJ2…AJ5 no empiezan sin el «sí» de Jean al mockup. Detalle en el plan, §Estado de ejecución.
### Plan EM · EM3 ✅ (2026-11-19) — cierre del plan EM
- Chapa de iniciales de quién emitió/anuló, en Historial y cajón (EM1 mockup aprobado, EM2 código). EM3 solo documentación: README sin cambios (no cita la columna), ayuda sin cambios. Gates verdes (tsc, vitest 6181, next build). Siguiente: **plan AJ, AJ1** (mockup `21-ajustes.html`, Sonnet). AJ2…AJ5 no empiezan sin el «sí» de Jean al mockup. Detalle en «Resolved — Plan EM».
### Plan EM · EM2 ✅ (2026-11-19)
- Chapa de iniciales en Historial («Emitida por», «Anulada por», notas «Emitió:/Anuló:» bajo 1280 px) y cajón de detalle. `staffBadge.ts` (mapper puro) + `StaffBadge.tsx` (`StaffName`). Siguiente: EM3 (Haiku). Detalle en «Resolved — Plan EM».
### Plan EM escrito (2026-11-19)
- **`docs/PLAN_EMISOR_AVATAR.md` (EM0…EM3)** y mockup `docs/ui/mockups/22-emisor.html`: chapa cuadrada de iniciales con 6 tonos fríos (contraste ≥ 4,5:1, sin colores de estado) junto al nombre de quien emitió/anuló, en Historial y cajón; color por nombre, sin tocar el servidor. **Aprobado por Jean (2026-11-19):** plan, mockup y defaults P-EM1…P-EM3. Siguiente: EM2 (Sonnet). Solo documentación. Va antes del plan AJ.
### Plan UP · UP5 ✅ (2026-11-19)
- **Plan UP completo en código y docs.** Ayuda de Usuarios (quitar bloqueo, editar nombre, ocultar desactivadas) entra como `porRevisar` hasta el «sí» de Jean; README §Cuentas y §7.6 actualizados; P-U4 revisada; H-8 (no borrar usuarios) queda como decisión. Siguiente: plan AJ (**AJ0**, luego AJ1 mockup `21-ajustes.html`, que necesita el «sí» de Jean). Detalle en «Resolved — Plan UP».

### Plan UP · UP4 ✅ (2026-11-19)
- **Pantalla de Usuarios:** «Quitar bloqueo» (solo filas bloqueadas, insignia «Bloqueada hasta HH:mm»), «Editar nombre» (diálogo, solo cuentas activas) y casilla «Ocultar desactivadas · N ocultas» (activa por defecto, filtro local). Todo por `staffAdminClient`; emisión y servidor intactos. Siguiente: **UP5 (Haiku)**. Detalle en «Resolved — Plan UP».
### Plan UP · UP3 ✅ (2026-11-19)
- **Mockup** (adenda a `docs/ui/mockups/20-usuarios.html`): U-06 fila «Bloqueada hasta 14:32» con «Quitar bloqueo», U-07 diálogo «Editar nombre» (aclara que la barra del usuario se actualiza al reentrar, H-9), U-08 «Ocultar desactivadas» con contador. Solo HTML/docs; `vitest` 6150 verdes. **Aprobado por Jean («sí a todos», 2026-11-19).** Siguiente: UP4 (Sonnet).
### Plan UP · UP2 ✅ (2026-11-19)
- **API de «Quitar bloqueo» y «Editar nombre».** `PATCH /api/settings/users/[id]` suma `unlock` y `rename` (solo administración); `reset` también limpia el bloqueo del correo, best-effort (`lockoutCleared`). `GET` suma `lockedUntil` (ISO o `null`) por fila; si leer los bloqueos falla, 503 (no una lista que los oculte). **H-9 medido:** el nombre de la barra es la cookie `vet_name`, que solo se escribe al iniciar sesión y al cambiar la clave; renombrar no la toca, así que la persona ve el nombre viejo hasta volver a entrar (el Historial y el perfil ya muestran el nuevo, ≤ 60 s). UP5 debe decirlo en la ayuda. Siguiente: **UP3 (mockup, Sonnet)**, luego UP4. Detalle en «Resolved — Plan UP».
### Plan UP · UP1 ✅ (2026-11-19)
- **Servicio de «Quitar bloqueo» y «Editar nombre».** Borra solo la fila de correo del freno de login (nunca la de IP, la de toda la clínica), con auditoría `staff.lockout_cleared`; cambia solo `display_name` con `staff.name_changed` (sin nombre ni correo); lee «Bloqueada hasta…» para el listado. Probado contra Postgres real con el login real concurrente: sin deadlock, espera acotada a 5 s. Sin DDL, sin tocar emisión. Siguiente: **UP2 (Sonnet)**, la API. Detalle en «Resolved — Plan UP».

### Planes UP y AJ escritos (2026-11-19)
- **`docs/PLAN_USUARIOS_PULIDO.md` (UP0…UP5)** y **`docs/PLAN_AJUSTES_REDISENO.md` (AJ0…AJ5)**, **pendientes de aprobación de Jean**, prefijos registrados en la skill `subtarea` y en `docs/README.md`. Primero UP (quitar bloqueo del login, editar solo el nombre de pantalla, ocultar desactivadas; sin eliminar usuarios), después AJ (menú lateral en Ajustes; mockup `21-ajustes.html` primero). Hallazgo clave: **restablecer contraseña no limpia el bloqueo de login** (UP1/UP2). Solo documentación; nada de código tocado. Siguiente: aprobar UP y `/clear` + `/subtarea UP1` (Opus).

### Plan U · U4 ✅ (2026-11-19)
- **Cierre del plan U.** README y requisitos: las cuentas se gestionan en **Ajustes → Usuarios**; el script queda como respaldo de emergencia. Ayuda `usuarios` aprobada por Jean (2026-11-19). Falta: probar el panel con una cuenta de prueba y su «mergea». Detalle en «Resolved — Plan U».

### Plan U · U3 ✅ (2026-11-19)
- **Pantalla de usuarios.** `/settings/users` (solo administración) con tabla, cajón «Crear usuario», diálogo de contraseña temporal (una sola vez, «Copiar»), confirmación de desactivar y los mensajes de las guardas en español, con esqueleto de carga. Todo va por `staffAdminClient`; ningún componente llama a la API. Enlace «Usuarios» en Ajustes. Sin tocar emisión ni DDL. Falta probarla con una cuenta de prueba (Jean). Siguiente: **U4 (Haiku)**, el cierre: el script queda como respaldo de emergencia y los textos de ayuda entran como `porRevisar`. Detalle en «Resolved — Plan U».

### Plan U · U2 ✅ (2026-11-19)
- **API de usuarios.** `GET/POST /api/settings/users` y `PATCH /api/settings/users/[id]` (`reset`, `deactivate`, `reactivate`, `revoke`), solo administración (`ADMIN_ONLY_RULES` + `requireAdmin`). La contraseña temporal sale una vez, con `no-store`. Desactivarse a sí mismo o dejar 0 admins ⇒ 409 en español. Auditoría `staff.*` con el admin de la sesión en `actor_user_id`, escrita por el servicio en la misma transacción (H-4: sin `withAudit`). Siguiente: **U3 (Sonnet)**, la pantalla. Detalle en «Resolved — Plan U».

### Plan U · U1 ✅ (2026-11-19)
- **Servicio compartido.** Lo que el script `scripts/usuarios.ts` hacía en la BD ahora vive en `src/services/staffAdmin.ts` (`createStaffUser`, `resetStaffPassword`, `setStaffActive`, `revokeStaffSessions`, `listStaffUsers`). El script llama a ese servicio con actor `system`; sus textos, códigos de salida y la negativa a imprimir sin terminal no cambian. Las guardas («último admin activo» y la nueva «no desactivarse a sí mismo») están **solo** en `deactivationVerdict` (`src/mappers/staffAdminRules.ts`). Para U2: el actor `admin` escribe la auditoría con `actor_role = 'admin'` y `actor_user_id` (H-4). U2 debe validar el id con Zod y llamar a `invalidateStaffUser`. Detalle en «Resolved — Plan U».

### Plan U · U0 ✅ (2026-11-19)
- Plan de **usuarios y contraseñas desde la app** (sin terminal): `docs/PLAN_USUARIOS_PANEL.md`, **aprobado por Jean (2026-11-19)** junto con el mockup `docs/ui/mockups/20-usuarios.html` (U-01…U-05) y los defaults de §4. Prefijo `U` registrado en la skill `subtarea` y en `docs/README.md`. Siguiente: **U1 (Opus, `/code-review high`)**: extraer del script el servicio compartido y las guardas; `/clear` y `/subtarea U1`. Nada de código tocado.

### Plan PC · PC11 ✅ (2026-11-19)
- **H-5 y cierre del plan PC.** `AUDIT_REPORT.md` (§9.2-C y la tabla §9.2-F) ya no dice que dos pestañas del mismo navegador son un solo puesto: desde M.7 el bloqueo usa `getTabId` (una por carga de página) y se avisan entre sí; `fact_vet.deviceId` solo alimenta `X-Puesto` (PC8). `README.md` §3.7 avisa que en **sandbox** Siigo da 10 req/min por empresa, compartidos por todos los PCs (tres PCs a la vez pueden dar 429). Detalle en el bloque «Plan PC · PC11» más abajo. Plan PC sin código pendiente; falta la lectura del log de PC10 y su «mergea».

### Plan PC · PC10 ✅ (2026-11-19)
- Los logs `provet_queue_poll` y `siigo_index_read` traen `instance`: 6 hex aleatorios por proceso (`INSTANCE_ID`). Solo medición: ninguna petición ni respuesta cambia, sin dato de cliente. **Jean:** leer el log `provet_queue_poll` antes de 1 h (retención Hobby), en horario de uso con 3 PCs, y anotar cuántos `instance` distintos hay por minuto (§3 del plan). La medición de `AUDIT_REPORT.md:1424` sigue **abierta** hasta esa lectura. Detalle en el bloque «Plan PC · PC10» más abajo.

### Plan PC · PC9 ⛔ no aplica (2026-11-19)
- Jean respondió P-PC1 = **No**: cada cuenta es individual (una por persona), así que el límite de login (5 fallos/15 min por email) no bloquea a otros puestos. `loginRateLimit.ts` no cambia; sin código ni tests. Siguiente: PC10.

### Plan PC · PC8 ✅ (2026-11-19)
- La auditoría de emisión, NC parcial, anulación y toma de bloqueo guarda `detail.puesto` (8 primeros caracteres del id persistente del navegador). Falta o formato inválido ⇒ el evento se escribe igual sin él; la respuesta de la ruta no cambia. Sin IP ni dato personal, sin DDL. Detalle en el bloque «Plan PC · PC8» más abajo.

### Plan PC · PC7 ✅ (2026-11-19)
- La cola y el panel de edición dicen «**Usted** la tiene abierta en otro puesto» cuando el otro puesto es la misma persona (`sameUser`). En proceso dice «Emitiendo · usted» / «Anulando · usted», **sin** «otro puesto» (el claim no guarda el puesto; desvío deliberado de la fila del plan, que pedía «desde otro puesto»). El texto de ayuda nuevo queda `porRevisar`: **Jean debe aprobarlo** (`usted-otro-puesto`). Detalle en el bloque «Plan PC · PC7» más abajo.

### Plan PC · PC6 ✅ (2026-11-19)
- La cola y el bloqueo de edición dicen si la persona de la sesión es la misma que la del bloqueo o del intento en curso (`sameUser`, `attemptSameUser`). Se calcula en el mismo SELECT; nunca sale un id. **Ojo para PC7:** el claim no guarda el puesto, así que `attemptSameUser` es verdadero también en el mismo PC; no se puede escribir «desde otro puesto» a partir de él. Detalle en el bloque «Plan PC · PC6» más abajo.

### Plan PC · PC5 ✅ (2026-11-19)
- El formulario de Credenciales manda `expectedMode` = el modo que **leyó del servidor** al abrir (`null` si el GET devolvió el valor por defecto de 1970 = sin fila); nunca la copia de `localStorage`. Un 409 muestra el mensaje del servidor y recarga el modo vigente; sin lectura del servidor (503, red, respuesta ilegible) «Guardar» queda deshabilitado. Con esto ya se puede desplegar PC4. Detalle en el bloque «Plan PC · PC5» más abajo.

### Plan PC · PC4 ✅ (2026-11-19)
- `PUT /api/emission-mode` exige `expectedMode` y compara bajo `SELECT … FOR UPDATE`. Si el modo guardado no coincide responde 409 `emission_mode_conflict` con `currentMode` y no escribe nada. `updated_at` lo pone el reloj del servidor. La auditoría guarda `from`/`to`. **No desplegar sin PC5:** el formulario actual no manda `expectedMode` y recibe 400. Detalle en el bloque «Plan PC · PC4» más abajo.

### Plan PC · PC3 ✅ (2026-11-19)
- El cliente traduce `emission_setting_mismatch` y `missing_emission_setting` (409/503 antes del claim): aviso `warning`, `retryable: true`, acción rápida nueva «Recargar» (`QuickAction` `reload`), sin retener la consulta. Texto de ayuda aprobado. Detalle en el bloque «Plan PC · PC3» más abajo.

### Plan PC · PC2 ✅ (2026-11-19)
- `POST /api/invoices` compara el comprobante y el vendedor del payload con `catalog_mapping`, en la misma consulta del mapeo y antes del claim y de autenticar en Siigo. Si difieren ⇒ 409 `emission_setting_mismatch`; si la fila falta o los valores son ilegibles ⇒ 503 `missing_emission_setting`. En ambos casos no se crea claim ni se hace POST, y queda auditado `blocked`. Aplica al cajón y a «Facturar directo». `.pg` corrido en Postgres real. Detalle en el bloque «Plan PC · PC2» más abajo.

### Plan PC · PC1 ✅ (2026-11-19)
- Guard puro `checkPayloadDocumentSeller` (`src/mappers/payloadSettingsGuard.ts`, 55 líneas, 23 tests): comprobante y vendedor del payload contra `catalog_mapping`. Inerte hasta PC2. Detalle en el bloque «Plan PC · PC1» más abajo.

### Esqueletos en todas las listas que cargan (2026-11-18)
- **Ya tenían esqueleto:** cola de consultas, historial, notas crédito, catálogo (`TableSkeleton`) y estado del sistema.
- **Solo giro + texto, ahora esqueleto:** Emisiones bloqueadas (y su sección de notas crédito parciales bloqueadas, que no mostraba nada al cargar), Estado DIAN, Facturas revertidas en Provet, Reparar historial, Auditoría y Pendientes antiguos. Componente nuevo `src/components/ui/PanelSkeleton.tsx` (4 tests nuevos entre él y `AdminPanels.test.ts`): barras del mismo estilo que `TableSkeleton`, `aria-busy`, y el texto de la espera sigue visible (algunas búsquedas tardan un minuto).
- **No se tocó (no son listas):** fecha de inicio, modo de emisión y estado de guardado del catálogo.
- **Gates:** `tsc` limpio · `vitest` 238 archivos / 5873 pasan · `next build` OK. `wc -l` de los seis paneles: −1 cada uno (Δ ≤ 0).

### Cola · esqueleto mientras llega el veredicto del servidor (2026-11-18)
- **Síntoma (Jean):** al volver del catálogo al menú se veía unos segundos la cola «vieja» y luego la cola con la fecha de corte aplicada.
- **Causa:** `readQueueCache()` repone las filas de `sessionStorage` sin `queueState` (a propósito: un estado guardado no habla por el servidor). Sin veredicto no se aplica `FUERA_DE_CORTE`, y las filas anteriores al inicio aparecían en «Por facturar» hasta que la consulta viva respondía. No es la regla aplicándose tarde: es que la regla vive en el servidor.
- **Arreglo:** `awaitingLiveVerdict` (`src/mappers/queueAwaitingVerdict.ts`, 4 tests): con filas guardadas, sin veredicto y consulta en vuelo, `page.tsx` muestra el esqueleto y desactiva acciones. Con error de red (sin consulta en vuelo) siguen las filas guardadas con su aviso.
- **Gates:** `tsc` limpio · `vitest` 237 archivos / 5869 pasan · `next build` OK.

### Plan NC · NC10 ✅ (2026-11-18)
- **H-7:** `QueueEmpty` sale de `ConsultationQueue.tsx` a `src/components/QueueEmptyState.tsx` (nuevo, 106 líneas). Con «Por facturar» vacío y `counts.outside` > 0, el texto dice «No hay consultas finalizadas después del inicio de la app. N anteriores al inicio se facturan en Siigo Nube.» en lugar de «Todo lo finalizado en Provet ya está facturado» (que se mantiene con `outside` = 0). Los demás filtros, la búsqueda y el error de conexión, intactos.
- **Texto aprobado por Jean** (2026-11-18, en sesión).
- **Tests:** `QueueEmptyState.test.ts` (6); RED confirmado (módulo inexistente) → GREEN. Los de `ConsultationQueue.test.ts` sin editar.
- **Gates:** `tsc` limpio · `vitest` 236 archivos / 5865 pruebas pasan, 166 omitidas · `next build` OK.
- **`wc -l`:** `ConsultationQueue.tsx` 502 → 404 (Δ < 0); `QueueEmptyState.tsx` 106.

### Plan NC · NC9 ✅ (2026-11-18)
- **H-6:** `SIIGO_DOWNLOAD_TIMEOUT_MS` 30 s → 45 s en `src/services/siigoApi.ts` (relaja un límite; ningún guard nuevo). La ruta de descarga sigue usando `min(timeout, restante)` con presupuesto de 55 s y `maxDuration` 60, así que el total no pasa de 55 s.
- **Tests:** `maxDuration.test.ts` (+1): la constante es 45 000 y ≤ `DOWNLOAD_BUDGET_MS`; RED confirmado (era 30 000). `[format]/route.test.ts`: el tope pinado en 30 000 pasa a 45 000 (razón en el comentario) y se agrega `timeoutMs ≤ remainingMs()`.
- **Gates:** `tsc` limpio · `vitest` 235 archivos / 5859 pruebas pasan, 166 omitidas · `next build` OK.
- **`wc -l`:** `siigoApi.ts` 380 → 380 (Δ 0).

### Plan NC · NC8 ✅ (2026-11-18)
- **H-5:** `src/services/browserDownload.ts` (nuevo, 14 líneas): `saveBlob(blob, nombre)` agrega el enlace al DOM, hace clic, lo quita y **difiere** `URL.revokeObjectURL` (`REVOKE_DELAY_MS` = 10 s). `handleDownload` en `src/app/page.tsx` solo llama a `saveBlob` (sin lógica nueva; mensajes y errores intactos).
- **Tests:** `browserDownload.test.ts` (2): orden append→click→remove sin revoke en el mismo turno; revoke solo tras el reloj falso. RED confirmado (módulo inexistente) → GREEN. Con `jsdom` (devDependency nueva, `^31.0.1`) vía `@vitest-environment jsdom`.
- **Gates:** `tsc` limpio · `vitest` 235 archivos / 5858 pruebas pasan, 166 omitidas · `next build` OK.
- **`wc -l`:** `page.tsx` 649 → 645 (src/app fuera del límite); `browserDownload.ts` 14.

### Plan NC · Mediciones de NC y decisiones de Jean (2026-11-18)
- **NC5 ⏸** (sin acceso al sandbox; no se prueba en producción: la NC se timbra y no se borra). Script `probar-nc-parcial-sandbox.ts` listo. **NC6** por su rama por defecto («primera NC parcial real con el contador»). **NC7 no se hace.**
- **P-NC2 decidida:** motivos 5/6 pendientes hasta la primera NC parcial real; sin NC parcial desde la app hasta entonces; descuentos comerciales y NC parciales, si hace falta, en Siigo Nube.
- **Frecuencia (EVIDENCIA §1.23, Provet, 12 meses, `medir-frecuencia-nc.ts`):** 66 NC / 12.881 facturas (≈ 0,5 %), ≈ 5 al mes; 27 totales, **39 parciales (≈ 3 al mes)**. Total/parcial por importe.
- **Motivos (§1.24, Siigo, `medir-motivos-nc-siigo.ts`):** 44 NC en 12 meses, solo motivo **1 (23)** y **2 (21)**; nunca 3–7. H-3 no afecta la práctica.
- **Cruce Provet↔Siigo (`cruzar-nc-provet-siigo.ts`): no concluyente** (24 pares; la heurística por importe falla, hay devoluciones partidas en varias NC de Provet). No se sabe si hay NC sin emitir ante la DIAN: tema para el contador.
- **Abierto:** H-2 (`taxed_price` en NC parcial, solo se cierra con una NC real). **Pendientes de código independientes:** NC8, NC9, NC10.
- Scripts nuevos (solo lectura, sin salida en git): `medir-frecuencia-nc.ts`, `medir-motivos-nc-siigo.ts`, `cruzar-nc-provet-siigo.ts`.

### Plan NC · NC5 ⏸ script listo, sin correr: sin acceso al sandbox (2026-11-18)
- `scripts/probar-nc-parcial-sandbox.ts` (nuevo, solo SANDBOX): pregunta **a** (¿`POST /v1/credit-notes` acepta `items.taxed_price`?) y **b** (¿qué responde `reason: 7`?), una petición de escritura por pregunta (cupo 2 = `/auth` + 1) y `--catalogos` (2, solo lectura). Guardas antes de la primera petición: `SIIGO_SANDBOX_MODE=true`, usuario `@siigoapi.com`, base exacta `https://api.siigo.com`, cupo en código, sin reintentos, clave nueva por POST, `stamp.send: true` (NC, Res. 000042) y `mail.send: false`. Cada pregunta cambia una sola cosa respecto a lo documentado. Veredicto literal: ACEPTÓ / RECHAZÓ NOMBRANDO EL CAMPO / NO CONCLUYENTE (el `invalid_document` de la DIAN tapa los campos en sandbox).
- Tests: `src/test/probarNcParcialSandbox.test.ts` (21: guarda de destino, argumentos, payload a/b, flags, cupo, sin reintento ante 500, sin secretos, veredicto). Gates: `tsc` 0 errores · `vitest` 234 archivos / 5856 pasan (11 / 166 omitidos) · `next build` OK.
- **NO está ✅:** el criterio exige el resultado literal en `EVIDENCIA_APIS.md` §1.22 y cada corrida requiere el «sí» de Jean (P-NC3). §1.22 queda `PENDIENTE`. Sin ejecutar nada contra Siigo.
- `wc -l`: sin archivos de §1.3 tocados.
- **Decisión de Jean (2026-11-18):** no tiene acceso al sandbox y no se prueba en producción (la NC se timbra ante la DIAN y no se borra). NC5 queda ⏸; NC6 irá por su rama por defecto («primera NC parcial real con el contador presente»). Si recupera el sandbox: «sí» por pregunta; FV de sandbox (GUID) y ids con `probar-t10-redondeo.ts --catalogos` y `--catalogos` de esta sonda. NC6 depende del resultado.

### Plan NC · NC4 ✅ (2026-11-18)
- Ayuda de **Notas crédito** (H-1): «Falta la factura» ahora aclara «consulta posterior al inicio de la app»; paso nuevo «**Hacer en Siigo Nube**: la factura es anterior al inicio… No la emita aquí» (los pasos 4 y 5 viejos se fundieron: tope de 5). Término nuevo `hacer-en-siigo` en el glosario y en `terminos` de la pantalla. Mismo cambio en `docs/ayuda/TEXTOS.md` y `MANTENIMIENTO.md`.
- **Aprobado por Jean (2026-11-18):** la pantalla `notas` y el término `hacer-en-siigo` pasan a `aprobado`; `pendientesDeRevision()` vuelve a `[]`.
- Tests: `ayuda.test.ts` +1 (RED→GREEN) y la lista de `pendientesDeRevision()` vuelve a `[]` tras la aprobación. Gates: `tsc` 0 errores · `vitest` 233 archivos / 5834 pasan (11 / 166 omitidos) · `next build` OK.
- `wc -l`: sin archivos de §1.3 tocados (`ayuda.ts` 411 → 414, fuera del límite de 150: `src/content` no está en su alcance).
- Siguiente: NC5 (script de medición sandbox).

### Plan NC · NC3 ✅ (2026-11-18)
- Pantalla de la cola de NC (H-1): el estado `outside_app` ya se pintaba correctamente por la presentación adelantada en NC1 (etiqueta «Hacer en Siigo Nube», tono neutro, mensaje bajo la insignia, y ningún botón: el panel solo ofrece «Ir a la cola» a `needs_invoice`). NC3 no cambia código de producción; añade el test de render que lo fija.
- Test: `CreditNoteQueuePanel.test.ts` +1 (etiqueta, mensaje, aviso «vencida» conservado, sin «Falta la factura», sin «Ir a la cola»/«Ir a la factura»/«Emitir», sin botón en la tabla aunque se pasen `onGoToQueue` y `onGoToInvoice`). Sin RED posible (el código ya existía); validado por mutación: tratar `outside_app` como `needs_invoice` en el botón lo hace fallar; revertida.
- Gates: `tsc` 0 errores · `vitest` 233 archivos / 5833 pasan (11 / 166 omitidos) · `next build` OK.
- `wc -l`: `CreditNoteQueuePanel.tsx` 207 → 207; `creditNoteQueueView.ts` 133 → 133 (Δ 0).
- Siguiente: NC4 (ayuda; sus textos entran `porRevisar`).

### Plan NC · NC2 ✅ (2026-11-18)
- `GET /api/credit-note-queue` lee `readBillingStart()` y pasa `billingStart` a `buildCreditNoteQueue` (H-1): ahora `outside_app` sale de verdad. Inicio `null` ⇒ sin cambio. Lectura rota ⇒ el 503 existente `storage_unavailable` con mensaje en español que nombra la fecha de inicio (nunca se interpreta como «sin inicio»; el texto crudo del error queda en el log).
- Contrato: el `z.enum` y la etiqueta ya estaban desde NC1; NC2 añade el test de contrato del esquema del cliente (`outside_app` aceptado, estado inventado ⇒ `null`; presentación neutra, sin acción).
- Tests RED→GREEN: `route.test.ts` +4 (outside_app, sin inicio, con claim sigue `ready`, lectura rota ⇒ 503) y `creditNoteQueueView.test.ts` +2. Gates: `tsc` 0 errores · `vitest` 233 archivos / 5832 pasan (11 / 166 omitidos) · `next build` OK.
- `wc -l`: `creditNoteQueueView.ts` 133 → 133 (sin cambio); `route.ts` 106 (src/app, fuera del límite).
- NC1 + NC2 ya van juntos: el estado queda activo. Siguiente: NC3.

### Plan NC · NC1 ✅ (2026-11-18)
- Nuevo estado `outside_app` en la cola de notas crédito (H-1): sin `invoice_claims` y con todas las facturas ordinarias de la consulta **finalizadas (status 3) antes de `billing_start_at`** ⇒ «La factura de la consulta #X es anterior al inicio de la app… Haga la nota crédito allí.» Fail closed: inicio `null`/ausente, fecha ilegible o solo-fecha, borrador, o cualquier factura posterior ⇒ `needs_invoice` como hoy. Conserva el aviso de vencida.
- Archivos: `creditNoteOutsideApp.ts` (34, nuevo) + test; `creditNoteBusinessDays.ts` (25, nuevo; `businessDaysElapsed` extraído, re-exportado); `creditNoteQueue.ts` 253 → 237 (Δ < 0); `creditNoteQueueView.ts` 132 → 133 (solo `z.enum` y etiqueta «Hacer en Siigo Nube», adelantado de NC2/NC3 porque `tsc` lo exige).
- Inerte hasta NC2: la ruta aún no pasa `billingStart`. No mergear NC1 sin NC2.
- Evidence gate: (1) documentado: `billingCutoff.ts`/AUDIT §19; (2) campo nativo `invoice_date`; (3) posible: facturación a mano previa (Fase F); (4) radio bajo: solo cambia texto y quita un botón que no podía emitir.
- Gates: `tsc` limpio · `vitest` 5826 pasan, 166 omitidos (233 archivos) · `next build` OK. `/code-review high`: 7 hallazgos; corregidos 2 (reuso de `ordinary`, prueba de frontera), el resto omitidos o sin cambio.

### Plan NC · NC0 ✅ (2026-11-18)
- Revisión de lectura de notas crédito, anulación y descargas: sin errores que emitan mal; siete hallazgos (H-1…H-7) y diez tareas en `docs/PLAN_NOTAS_CREDITO_PRIMER_USO.md`, **pendiente de aprobación de Jean** (prefijo `NC`, registrado en la skill `subtarea`). Lo más relevante: la cola de NC no conoce la fecha de inicio (H-1) y la NC parcial usa `taxed_price` sin verificar contra Siigo (H-2). Nada de código tocado.

### Plan PC · PC0 ✅ (2026-11-19)
- Auditoría de lectura de varios PCs emitiendo a la vez y una cuenta en 3 PCs: la emisión concurrente es sólida (claim atómico, escrituras protegidas por intento, reconciliador con piso de 10 min); cinco hallazgos (H-1…H-5) y doce tareas en `docs/PLAN_PUESTOS_CONCURRENTES.md`, **aprobado por Jean (2026-11-19)** (prefijo `PC`, registrado en la skill `subtarea`). Lo más relevante: el servidor no compara `document.id` ni `seller` de la factura con `catalog_mapping` (H-1) y `PUT /api/emission-mode` es «el último gana» (H-2). Nada de código tocado.

### Plan PC · PC1 ✅ (2026-11-19)
- **H-1, mapper puro:** `src/mappers/payloadSettingsGuard.ts` (nuevo, 55 líneas). `checkPayloadDocumentSeller(payload, saved)`: `ok` si `payload.document.id === documentTypeId` y `payload.seller === sellerId` (estricto: `"27"` ≠ `27`); si difiere ⇒ `emission_setting_mismatch` («El comprobante o el vendedor de Ajustes cambió. Recargue la página y vuelva a emitir. No se envió nada a Siigo y la consulta no quedó bloqueada.»); fila ausente o valor guardado NULL/ausente/no entero positivo ⇒ `missing_emission_setting` con el mensaje de `MissingEmissionSettingError` (se revisa antes que la diferencia). Valida con `catalogMappingSchema.shape.documentTypeId/sellerId`. Inerte hasta PC2 (la ruta aún no lo llama).
- **Tests:** `payloadSettingsGuard.test.ts` (23); RED confirmado (módulo inexistente) → GREEN.
- **Evidence gate:** (1) documentado: precedente de la NC (`credit-notes/route.ts:62`) y AUDIT D16; ningún mecanismo de Siigo lo cubre; (2) sin campo nativo: `catalog_mapping` es de la app; (3) posible: un admin cambia Ajustes › Mapeo y otro PC timbra con el mapeo de ≤ 60 s; (4) radio bajo: en PC2 responde 409 antes del claim y del POST, sin bloqueo; un mapeo ilegible bloquea con 503 como ya pasa con pagos e ítems.
- **Gates:** `tsc` limpio · `vitest` 239 archivos pasan, 11 omitidos / 5896 pruebas pasan, 166 omitidas · `next build` OK. `/code-review high`: 4 hallazgos; corregido 1 (precedencia faltante/diferencia sin test); 3 omitidos (un solo campo por `MissingEmissionSettingError`; el texto de faltante lo traduce PC3; firma camelCase fijada por el plan).
- **`wc -l`:** `payloadSettingsGuard.ts` — → 55 (nuevo); ningún archivo existente tocado.

### Plan PC · PC2 ✅ (2026-11-19)
- **H-1, ruta:** `readCatalogMapping` (`src/app/api/invoices/route.ts`) añade `document_type_id, seller_id` a **la misma** `SELECT` (sigue habiendo una sola lectura de `catalog_mapping`) y devuelve los valores sin parsear (`null` si no hay fila). `emitInvoice` llama a `checkPayloadDocumentSeller` justo después del interruptor de «Facturar directo» (si está apagado, sigue respondiendo primero el 409 de E.2) y antes del modo de pago, del claim y de `getSiigoAccessToken`. Diferencia ⇒ **409** `emission_setting_mismatch`; fila ausente, NULL, columna ausente, texto, decimal o 0 ⇒ **503** `missing_emission_setting`. Las dos salidas se registran con `console.error`. Vale para `origin: "drawer"` y `"direct"`. El payload de contado no cambia (golden `CONTADO_BODY_BEFORE_T6` intacto).
- **Auditoría** (`src/mappers/auditEvent.ts`): fila nueva `emission_setting_mismatch` 409 ⇒ `blocked`. `missing_emission_setting` responde `blocked` a 409 (T6, forma de crédito) y a 503 (PC2); con cualquier otro estado da `uncertain`.
- **Tests:** `route.test.ts` +17 (bloque «PC2»: coincide ⇒ 200 en cajón y directo; difiere el comprobante, el vendedor o ambos ⇒ 409 con 0 claim, 0 autenticación, 0 POST y auditoría `blocked`; directo igual; con el interruptor apagado responde primero el 409 de E.2; ocho formas de mapeo ilegible ⇒ 503; con modo de pago y vendedor desactualizados a la vez gana PC2; una sola consulta a `catalog_mapping`). `auditEvent.test.ts` +4. `route.concurrency.pg.test.ts` +6: dos PCs, uno con el comprobante o el vendedor viejo, en los dos órdenes de envío y en cajón y directo ⇒ 1 POST y el desactualizado 409 sin fila de claim; NULL ⇒ 503 en ambos. La tabla del harness no tiene esas columnas de producción: el `.pg` las añade con `ALTER TABLE`, igual que `catalog-mapping/route.pg.test.ts`. RED confirmado (15 unitarias y 6 `.pg`) → GREEN.
- **Evidence gate** (plan §2): (1) documentado: precedente de la NC (`credit-notes/route.ts:62`) y AUDIT D16; Siigo no tiene un mecanismo para esto. (2) Sin campo nativo: `catalog_mapping` es de la app. (3) Posible en la clínica: un admin cambia Ajustes › Mapeo y otro PC sigue con el mapeo de hasta 60 s. (4) Radio de daño bajo: 409 antes del claim y del POST, sin bloquear la consulta, y basta recargar. Un mapeo ilegible bloquea con 503, como ya ocurre con la forma de pago. Tipos: `GET /api/catalog-mapping` ya exige `z.number()` en esas columnas en producción, así que no llegan como `bigint` en texto.
- **Gates:** `tsc` limpio · `vitest` 239 archivos y 5918 pruebas pasan (11 archivos y 172 pruebas omitidos: los `.pg`) · `.pg` contra **Postgres 16 real**: 11 archivos y 172 pruebas pasan · `next build` OK. `/code-review high`: 5 hallazgos. **Corregidos 2**: el 409 ahora también se registra en el log, y hay test de la precedencia frente al modo de pago. **Omitidos 2**: el caso especial de dos estados en `invoiceEmitOutcome` y el estado derivado del código, porque rediseñar `CodeRule` choca con Δ ≤ 0. **Descartado 1**: el tipo de columna, ya cubierto por el `GET`.
- **`wc -l`:** `auditEvent.ts` 829 → 829 (Δ 0) · `payloadSettingsGuard.ts` 55 (sin tocar) · `route.ts` 1129 → 1154 (`src/app`, fuera del límite).
- **Siguiente:** PC3 (Sonnet), que traduce los dos códigos en el cliente. Hasta que se haga, `translateSiigoError` aplica `DEFAULT_TRANSLATION` a los dos códigos: el mensaje genérico, con el texto del servidor como `detail`. No retiene la consulta (`holdsEmission` = false) ni reintenta (`isRetryable` = false). **No conviene desplegar PC2 a producción sin PC3.**

### Plan PC · PC3 ✅ (2026-11-19)
- **H-1, cliente:** `src/services/emissionSettingErrors.ts` (nuevo, 23 líneas): `translateEmissionSettingError` devuelve el mensaje del servidor (o su texto en español si llega vacío), severidad `warning`, `retryable: true`, `quickAction: "reload"`. `translateSiigoError` lo consulta primero dentro de la rama `SiigoApiError`. Ninguno de los dos códigos está en `EMISSION_HOLD_CODES`: `holdsEmission` es `false` (no hay claim).
- **Acción «Recargar»:** `QuickAction` gana `"reload"`; `ErrorBanner` y el cajón (`QuickEditDrawer`, `QUICK_FIX` con `field: ""`, que no enfoca ningún campo) muestran el botón; `page.tsx` `handleQuickAction` recarga la página.
- **Ayuda:** término de glosario `comprobante-cambio` («Recargar») con `estado: "aprobado"` (sí de Jean, 2026-11-19), listado en la cola. Fila nueva en `docs/ayuda/TEXTOS.md`. `pendientesDeRevision()` vuelve a `[]`.
- **Tests (RED→GREEN, 6 fallaban):** `emissionSettingErrors.test.ts` (nuevo, 4), `ErrorBanner.test.ts` +1, `ayuda.test.ts` +1 y el de pendientes actualizado.
- **Gates:** `tsc` limpio · `vitest` 240 archivos y 5924 pruebas pasan (11 archivos y 172 pruebas omitidos: los `.pg`, no tocados) · `next build` OK.
- **`wc -l`:** `errorTranslator.ts` 657 → 654 (Δ −3) · `QuickEditDrawer.tsx` 595 → 595 (Δ 0) · `ErrorBanner.tsx` 94 → 95 · `emissionSettingErrors.ts` 23 (nuevo) · `page.tsx` (`src/app`, fuera del límite).
- **Siguiente:** PC4 (Opus).

### Plan PC · PC4 ✅ (2026-11-19)
- **H-2, servidor:** `writeEmissionMode` (`src/services/emissionModeStore.ts`) corre en una sola transacción: `INSERT … ON CONFLICT (id) DO NOTHING`; si la fila ya existía, `SELECT mode … FOR UPDATE`; compara con `expectedMode`; luego `UPDATE … RETURNING`. Con fila ausente solo vale `null`. Si difiere ⇒ 409 `emission_mode_conflict` («El modo de emisión cambió desde otra pestaña o puesto: ahora está en Producción…») con `currentMode` (`null` = sin fila) y ROLLBACK. Si el `mode` guardado está fuera del enum ⇒ 503 `config_corrupt` y ROLLBACK. `updated_at = date_trunc('milliseconds', now())`. El `updatedAt` del cuerpo se acepta (opcional) y se ignora. El 200 devuelve lo guardado más `previousMode`. Sin DDL. El GET y `readCredentialsConfig` no cambian.
- **Esquema:** `emissionModeWriteSchema` (`src/mappers/credentials.ts`), con `expectedMode` obligatorio y nullable. Sin él ⇒ 400 antes de tocar la base.
- **Auditoría** (`auditEvent.ts`, Δ 0): `config.emission_mode` registra `detail: { from, to }`, donde `from` sale del 200 y nunca de la petición. `emission_mode_conflict` 409 y `config_corrupt` 503 quedan como `blocked`.
- **Tests (RED: fallaban 31 → GREEN):** `route.test.ts`, con una fila simulada detrás de la transacción: coincide, difiere, ausente con `null` o con un modo, fila con `null`, corrupto, sin `expectedMode`, `updatedAt` ignorado, rollback, conexión descartada ante un error y la auditoría de cada caso. `route.pg.test.ts` (nuevo, 12): dos PUT retenidos en el mismo bloqueo de fila ⇒ un 200 y un 409; cinco PUT simultáneos ×3 ⇒ exactamente un 200; dos primeros guardados con la tabla vacía ⇒ un 200 y una sola fila; reloj del servidor; fila intacta tras 409 y 503; el GET lee lo guardado. `auditEvent.test.ts` actualizado.
- **Evidence gate** (plan §2): (1) documentado: el patrón de `writeBillingStart` (valor esperado + `FOR UPDATE`). (2) Sin campo nativo. (3) Posible en la clínica: dos pestañas de admin, o una pestaña vieja. (4) Radio bajo: solo impide guardar el modo, nunca bloquea una emisión; en el peor caso se recarga.
- **Gates:** `tsc` limpio · `vitest` 240 archivos y 5939 pruebas pasan (12 archivos y 184 pruebas omitidos: los `.pg`) · `.pg` contra **Postgres 16 real**: 12 archivos y 184 pruebas pasan · `next build` OK. `/code-review high`: 7 hallazgos. **Corregido 1:** el texto del 409 ya no supone «otro administrador». **Sin cambio 1:** el parseo previo al COMMIT no puede fallar con una entrada ya validada por Zod. **Omitidos 5:** el acople con PC5; la fila ausente (el GET dice `sandbox`, pero el PUT exige `null`); una fila corrupta ya no se arregla desde la UI y el mensaje del GET sigue apuntando ahí (el plan no toca el GET); `configured` sigue siendo «el último gana» (el plan solo compara el modo); la conversión de fila duplicada.
- **Para PC5:** mandar `expectedMode` = `null` cuando el GET devuelve el valor por defecto (`updatedAt` = `1970-01-01T00:00:00.000Z`, que significa sin fila). Ante un 409, usar `currentMode`.
- **`wc -l`:** `emissionModeStore.ts` 47 → 119 · `credentials.ts` 116 → 125 · `auditEvent.ts` 829 → 829 (Δ 0) · `route.ts` 128 → 148 (`src/app`, fuera del límite).
- **Siguiente:** PC5 (Sonnet). **No conviene desplegar PC4 a producción sin PC5.**

### Plan PC · PC11 ✅ (2026-11-19)
- **Texto de PC7 aprobado por Jean (2026-11-19):** `usted-otro-puesto` pasa a `aprobado` y entra en la pantalla «cola» de `ayuda.ts`; tests ajustados (`pendientesDeRevision()` queda vacío). Gates: `tsc` limpio · `vitest` 5993 pasan · `next build` OK.
- Solo documentación (resto). `docs/AUDIT_REPORT.md`: dos reemplazos en el mismo número de líneas (12277 → 12277), así que las citas de línea (`:1424`, etc.) siguen válidas. `README.md` §3.7: fila «Límite» de Siigo (498 → 498 líneas).
- Sin código, sin tests nuevos, sin DDL. Evidence gate: no aplica (no hay guard).
- Gates: `tsc` limpio · `vitest` 5993 pasan, 186 omitidos (244 archivos) · `next build` OK.

### Plan PC · PC10 ✅ (2026-11-19)
- `provetMetrics.ts`: `INSTANCE_ID = randomBytes(3).toString("hex")` y campo `instance` en `summarizePoll`. `siigoInvoiceIndex.ts`: `instance` en el log `siigo_index_read` (import desde `provetMetrics`).
- Tests: `provetMetrics.test.ts` (+2: formato 6 hex y línea con `instance`; módulos recargados dan ids distintos) y `siigoInvoiceIndex.test.ts` (+1: el log trae `instance` y no el documento). RED confirmado antes (2 fallos en `provetMetrics`).
- Evidence gate: no es un guard, no bloquea nada; solo agrega un campo al log.
- `wc -l`: `provetMetrics.ts` 91 → 99; `siigoInvoiceIndex.ts` 232 → 231 (Δ < 0; el import nuevo se compensó juntando 3 líneas de tipos).
- Gates: `tsc` limpio · `vitest` 5993 pasan, 186 omitidos (244 archivos) · `next build` OK.

### Plan PC · PC8 ✅ (2026-11-19)
- **H-3c, puesto en la auditoría:** `apiRequest` manda `X-Puesto` (`puestoFromDeviceId(getDeviceId())`) en toda llamada no GET a `/api/` en navegador (cubre emisión, NC parcial, anulación y bloqueo; sin storage o sin `window` no manda nada). `withAudit` lo pasa por `withPuesto` (`src/mappers/auditPuesto.ts`, nuevo): `^[0-9a-f]{8}$` y solo en `invoice.emit`, `partial_credit_note.emit`, `annulment.emit`, `queue.edit_takeover`; `sanitizeDetail` admite la clave `puesto` solo en esos eventos. Si falta o no cumple, se devuelve el mismo objeto (sin clave `detail` nueva).
- **Evidence gate:** no hay guard sobre la emisión; solo se agrega un campo opcional a `detail` (jsonb, sin DDL). El `X-Puesto` lo declara el navegador (falsificable por un usuario con sesión): es informativo, no prueba.
- **Tests:** `auditPuesto.test.ts` (nuevo), `withAudit.test.ts` (válido ⇒ `detail.puesto`; ausente/inválido ⇒ evento igual y respuesta idéntica), `apiClient.test.ts` (3 nuevas; 2 existentes pasan de `toEqual` a `toMatchObject` porque ahora el POST lleva `X-Puesto`).
- **Gates:** `tsc` limpio · `vitest` 244 archivos y 5990 pruebas pasan (12 omitidos: `.pg`; PC8 no tiene `.pg`) · `next build` OK. `/code-review high`: 4 hallazgos `nit`; aplicados el guard de `window` y el `afterEach`; quedan (aceptados) el import service→hooks, que el plan nombra, y el carácter declarado del puesto.
- **`wc -l`:** `apiClient.ts` 82 → 97 · `withAudit.ts` 132 → 131 · `auditEvent.ts` 829 → 829 · `auditPuesto.ts` nuevo 31 · `deviceIdStorage.ts` 50 (sin cambio).
- **Siguiente:** PC10 (Sonnet).

### Plan PC · PC7 ✅ (2026-11-19)
- **H-3b, textos:** `EditLockNotice.editLockMessage`: con `holder.sameUser` verdadero, «Usted la tiene abierta en otro puesto desde HH:MM» (estado `other`) y «Usted la tomó en otro puesto desde HH:MM» (`lost`); no se muestra el nombre propio en tercera persona. `QueueStateBadge`: `queueStatusView` y `queueStateDetail` dicen «Usted la tiene abierta en otro puesto» con `editing.sameUser`, y «Emitiendo · usted» / «Anulando · usted» con `attemptSameUser` (solo «usted»: el claim no guarda el puesto, PC6). Falso o ausente ⇒ el texto de hoy; estado, tono e icono no dependen del campo. Archivo fuera de la fila del plan, necesario: `hooks/editLockController.ts` (`parseHolder` conserva `sameUser` solo si es el literal `true`; sin él el cliente nunca lo veía). Ayuda: término `usted-otro-puesto` `porRevisar` (`ayuda.ts`, `TEXTOS.md`); no se renderiza hasta que Jean diga «sí».
- **Tests (RED: 7 fallaban → GREEN):** `sameUserText.test.ts` (nuevo, 9: aviso con verdadero/falso/ausente, render, fila en edición, fila en proceso, ayuda `porRevisar` oculta en la cola); `editLockController.test.ts` (`sameUser` solo con `true` literal); `ayuda.test.ts` (`pendientesDeRevision()` = `["termino:usted-otro-puesto"]`).
- **Gates:** `tsc` limpio · `vitest` 243 archivos y 5981 pruebas pasan (12 archivos y 186 omitidos: los `.pg`; PC7 no tiene `.pg`) · `next build` OK. Sin `/code-review high` (la tabla dice No). Sin Playwright.
- **`wc -l`:** `EditLockNotice.tsx` 66 → 75 · `QueueStateBadge.tsx` 126 → 129 (ambos < 150 o ya sobre: `QueueStateBadge` queda en 129) · `ayuda.ts` 417 → 419 · `editLockController.ts` (src/hooks, fuera del límite) 233 → 235.
- **Siguiente:** PC8 (Sonnet, `/code-review high`).

### Plan PC · PC6 ✅ (2026-11-19)
- **H-3b, servidor:** `readQueueState(ids, deviceId, deadline, userId)`; `QUEUE_STATE_SQL` agrega `attempt_same_user` y `lock_same_user` (`COALESCE(x = $3::uuid, false)`, mismo SELECT). Un `userId` que no es uuid (`STAFF_ID_PATTERN`) o nulo ⇒ `$3` NULL ⇒ `false`. `LOCK_EDIT_LOCK_ROW_SQL` y `READ_EDIT_LOCK_HOLDER_SQL` agregan `same_user`; `holder.sameUser` sale en la respuesta de `POST /api/consultations/[id]/editing`. El mapper pone `editing.sameUser` (nunca verdadero si `mine`) y `attemptSameUser` (solo filas en curso). `crossQueueState` recibe `userId`; `consultations` y `queue-state` pasan `sessionUserId(guard.payload)`. `QueueStateWire.editing.sameUser` es opcional (el cliente lo tolera ausente). El claim, el estado fiscal y los archivos de claims no se tocaron.
- **Tests (RED: 29 fallaban → GREEN):** `queueStateSameUser.test.ts` (nuevo, mapper); `queueStateStore.test.ts` (`$3`, uuid inválido ⇒ NULL, solo `true` literal cuenta, el SELECT no devuelve el id); `queueStateCross.test.ts`; `editLockStore.test.ts`; rutas `consultations`, `queue-state` y `editing`; `queueStateStore.pg.test.ts` (2 nuevos en Postgres 16: persona distinta / misma / nula, y el estado fiscal idéntico para quien pregunte; `acquireEditLock` rechazado con titular misma persona). Pruebas antiguas actualizadas a los campos nuevos (`sameUser: false`, `attemptSameUser: false`, `$3` nulo).
- **Gates:** `tsc` limpio · `vitest` 254 archivos y 6157 pruebas, con `.pg` contra Postgres 16 · `next build` OK. `/code-review high`: 5 hallazgos; corregidos 2 (comentario engañoso de `attemptSameUser`, regex de uuid duplicada ⇒ `STAFF_ID_PATTERN`), 2 omitidos (comentarios borrados por el tope de líneas; 6.º parámetro posicional de `crossQueueState`), 1 sin cambio (`$3::uuid` en el bloqueo ya existía en el upsert).
- **`wc -l`:** `queueStateStore.ts` 265 → 263 · `editLockStore.ts` 277 → 276 · `queueState.ts` 286 → 286 · `queueStateCross.ts` 123 → 124 (< 150) · `queueStateWire.ts` 113 → 113.
- **Siguiente:** PC7 (Sonnet).

### Plan PC · PC5 ✅ (2026-11-19)
- **H-2, cliente:** `src/mappers/emissionModeExpected.ts` (nuevo, 50): `readServerExpectation` (respuesta del GET → modo a mostrar y `expectedMode`; `updatedAt` = `NO_ROW_UPDATED_AT` ⇒ `null`; ilegible ⇒ `null` y sin guardado), `buildModePutBody` y `modeSaveResult` (409 ⇒ mensaje del servidor, o uno propio en español, con `conflict: true`; lo demás delega en `modeSaveOutcome`). `page.tsx` (`src/app`) guarda `expectedMode` en estado solo desde el GET con `cache: "no-store"`, lo manda en el PUT, tras 409 vuelve a leer el servidor (modo y llaves configuradas) y no toca `localStorage` con el intento; tras un guardado correcto `expectedMode` pasa al modo guardado. `CredentialsForm` recibe `canSave` (falso ⇒ «Guardar» deshabilitado); el formulario se remonta con `key` `modo:expectedMode`, así el modo mostrado pasa al del servidor. Sin mockup: el 409 reusa el toast de error. `emissionOptionsStorage.ts` sin cambios (la copia local ya no alimenta el PUT).
- **Tests (RED: 8 fallaban → GREEN):** `emissionModeExpected.test.ts` (nuevo, 8): fila `sandbox`/`production`, sin fila ⇒ `null`, ilegible; con la copia local en `production` y el servidor en `sandbox` el cuerpo lleva `sandbox`; `null` viaja como `null`; 409 con y sin mensaje; 200, red y 403 sin cambio. `CredentialsForm.test.ts`: «Guardar» deshabilitado sin lectura del servidor y habilitado con ella.
- **Gates:** `tsc` limpio · `vitest` 241 archivos y 5948 pruebas pasan (12 archivos y 184 omitidos: los `.pg`) · `next build` OK. Sin `.pg` (PC5 es solo cliente). Sin `/code-review high` (la tabla del plan dice No). Sin Playwright: la página no se corrió en el navegador.
- **Límite del cliente:** el sentinela de «sin fila» es el `updatedAt` de 1970 que devuelve el GET (`DEFAULT_CONFIG` de `route.ts`); si alguien cambia ese valor en el GET, hay que cambiar `NO_ROW_UPDATED_AT`. Ningún test lo ata a la ruta.
- **`wc -l`:** `CredentialsForm.tsx` 240 → 240 (Δ 0) · `emissionOptionsStorage.ts` 223 → 223 · `emissionModeExpected.ts` 50 (nuevo) · `page.tsx` (`src/app`, fuera del límite).
- **Siguiente:** PC6 (Sonnet, `/code-review high`).

### Barra: quién tiene la sesión abierta ✅ (2026-11-18)
- La barra superior muestra «Nombre · Recepción/Administración» (y en el menú del celular). Cookie legible `vet_name` (solo presentación; la sesión sigue siendo la cookie HttpOnly). Una sesión abierta antes de este cambio no la tiene: no se pinta nada hasta volver a entrar. Detalle en `### Resolved — Barra: quién tiene la sesión`.

### Plan O · O12 ✅ (2026-11-18)
- El tipo de documento de una persona se sugiere por la forma del número (`identificationGuess.ts`): prefijo `PPT` ⇒ PPT, `PEP` ⇒ PEP, `dígitos-dígito` con DV que cuadra ⇒ NIT; lo demás, CC como antes. Solo sugerencia (el cajón la preselecciona; el esquema estricto no cambia) y el número pasa tal cual. Detalle en `### Resolved — Plan O · O12`.

### Cola: aviso de conexión (429) ya no se borra al reintentar ✅ (2026-11-17)
- Causa (por código, **no medida en navegador**): `revalidate` hacía `setFetchError(null)` al empezar cada consulta; con `PROVET_SYNC_WINDOW_DAYS=15` la consulta tarda y, con la lista vacía, `connectionIssue` pasaba a falso y `QueueEmpty` mostraba «Todo lo finalizado en Provet ya está facturado». `fetchError` sí trae `kind` y la condición de page.tsx era correcta mientras el aviso existía.
- Arreglo: `keepConnectionNotice`/`isConnectionNotice` (`queueConnectionNotice.ts`); el aviso se conserva al empezar el reintento y se limpia solo cuando llega una lista buena. Tests: `queueConnectionNotice.test.ts`, `ConsultationQueue.test.ts`. Sin cambios en emisión ni servidor. Gates verdes.

### Plan O · O10 ✅ (2026-11-17)
- Filtros de la cola: cuatro fijos (Listas para facturar, Sin finalizar en Provet, Falta mapear, Todas) y «Otras (N) ▾» con Ya facturadas en Siigo, Anterior al inicio de la app y Sin cobro (mockup `19-pestanas-cola.html`, P-02 y P-03 aprobados por Jean). Detalle en `### Resolved — Plan O · O10`.

### Plan O · O10 (mockup, 2026-11-17)
- Mockup `docs/ui/mockups/19-pestanas-cola.html` (P-01…P-05) para agrupar los filtros de la cola: cuatro fijos y «Otras (N) ▾» con Ya facturadas en Siigo, Anterior al inicio y Sin cobro. **Pendiente del visto bueno de Jean**; no se tocó código. Las demás páginas del mockup se regeneraron solo por el enlace nuevo del menú.

### Plan O · O9 ✅ (2026-11-17)
- Filtro «Recibos por hacer (N)» en el Historial (mockup `18-recibos.html` R-03/R-04, aprobado): tabla con factura, cliente, paciente, abonar, forma real, emitida y por fila «Abrir Siigo Nube ↗» + «Recibo hecho»; línea con la suma («$… por abonar en N facturas»). Desaparece con 0 salvo seleccionado. Detalle en `### Resolved — Plan O · O9`. Siguiente: O5/O6 siguen en espera de P-O1; el plan O queda sin tareas de código pendientes.

### Plan O · O8 ✅ (2026-11-17)
- El aviso de recibo de abono del Historial dice «Recibo de abono pendiente · FE-… · $ total en <forma>» y trae «Abrir Siigo Nube ↗» (inicio, sin IDs) y «Copiar número»; «Recibo hecho» sigue manual. Detalle en `### Resolved — Plan O · O8`. Siguiente: O9 (Sonnet).

### Plan O · O8: enlace medido (2026-11-17)
- Medido en producción (FV-3-20770): el número del enlace de Siigo Nube (`1147699`) y el del medio (`843`) **no aparecen** en la API (`EVIDENCIA_APIS.md` §1.21). O8 sale con «Copiar número» y «Abrir Siigo Nube ↗» al inicio; mockup `18-recibos.html` ajustado. Jean aprobó (2026-11-17) dejar los dos botones.

### Plan O · O8 y O9 planeadas (2026-11-17)
- Mockup `docs/ui/mockups/18-recibos.html` aprobado por Jean (R-02, R-03): aviso de recibo de abono con datos y atajo (O8) y filtro «Recibos por hacer» en el Historial (O9). Antes de O8 hay que medir el enlace a Siigo Nube: el `id` de la API es UUID y el enlace de Jean usa un número (`docs/PLAN_OPERACION_PRODUCCION.md` §1.1, P-O4). «Recibo hecho» sigue manual.

### Regla para recepción aprobada (2026-11-17)
- Jean aprobó el texto de `docs/CORTE_PRODUCCION.md` §7 (regla de proceso para recepción), con los puntos 1 y 2 actualizados por el modo «crédito» de A2 (anular y nota crédito van por Siigo Nube en ese modo). Falta la lectura de la dueña antes de entregarlo a recepción.

### Plan O · O7 ✅ (2026-11-17)
- Cierre documental: pendientes manuales de Jean en `docs/CORTE_PRODUCCION.md` («Plan O — pendientes manuales») y estado por tarea al día. O1–O4 y O7 hechas; **O5/O6 no se ejecutan** hasta que la contadora responda P-O1 y Jean dé su «sí».

### Plan O · O3 ✅ (2026-11-17)
- Filtro propio «Sin cobro (N)» (opción A, aprobada por Jean con el mockup `17-sin-cobro.html`): las consultas finalizadas con total $ 0, sin nota crédito ni reversión, salen de «Listas para facturar» y van ahí. Detalle en `### Resolved — Plan O · O3`. Siguiente: O7 (Haiku).

### Plan O · O4 ✅ (2026-11-17)
- Tras «Probar conexión» verde, el formulario de credenciales avisa «Funciona. Esto no las guarda: póngalas en Vercel Producción y haga Redeploy». Detalle en `### Resolved — Plan O · O4`. Siguiente: O3 (👤 mockup) u O7.

### Plan O · O2 ✅ (2026-11-17)
- Total $ 0 con motivo visible: el cajón dice «Total $ 0 · nada que facturar» en «Para emitir falta» (sin «Cuadra») y la fila lo explica en su tooltip. Detalle en `### Resolved — Plan O · O2`. Siguiente: O3 (Sonnet; 👤 mockup antes de la UI) u O4.

### Plan O · O1 ✅ (2026-11-17)
- Filas `pending` con un solo motivo («Sin finalizar en Provet»); el cajón sigue bloqueado por D4. Detalle en `### Resolved — Plan O · O1`.

### Hallazgos de operación — primer uso en producción (2026-11-16)
- **Plan armado:** `docs/PLAN_OPERACION_PRODUCCION.md` (O0–O7, aprobado por Jean el 2026-11-16; preguntas P-O1…P-O3 para la contadora; O5/O6 en espera).
- **Avisos engañosos en consultas «Sin finalizar en Provet» (pendiente, tarea de UI):** la app **no lee las líneas** de facturas Draft/Open a propósito (`src/app/api/consultations/route.ts:227-232`, medido 2026-10-14: 42 borradores = 11.668 de 14.893 filas, 429 en `/invoicerow/`). Por eso toda fila `pending` muestra `items: []`, «Líneas: $0», «Los totales de Provet no cuadran» y «Falta el producto de respaldo». Evidencia: respuesta de `/api/consultations` de la #17162 (`provetStatus: "pending"`, `finalizedAt: null`, `items: []`, `total: 214900`, `itemsTotal: 0`). Al finalizarse en Provet, la app lee las líneas y los avisos desaparecen solos. **No** configurar el código de respaldo por estas consultas. Arreglo pendiente: en filas `pending`, mostrar solo «Sin finalizar en Provet» (sin «Líneas», sin «no cuadran», sin motivo de respaldo).
- **Total $ 0 sin explicación en el cajón (pendiente, UI):** con total $ 0 el botón queda apagado por D24 («Total $ 0 · nada que facturar», `emissionEligibility.ts:110`) pero el panel muestra «Cuadra» sin mensaje visible. Debe decirlo junto al botón.
- **Llaves de Siigo:** `/settings/credentials` **no guarda** nada (solo prueba). Las llaves reales viven en Vercel Producción (`SIIGO_USERNAME`, `SIIGO_ACCESS_KEY`, `SIIGO_PARTNER_ID=factElectVet`, `SIIGO_API_BASE_URL`) y requieren Redeploy. Sin ellas el banner «No se pudo leer Siigo» persiste aunque la prueba del formulario salga verde.
- **Código de respaldo (`fallbackItemCode`):** vacío en producción. Solo se usa en facturas **finalizadas** sin líneas (una línea «Línea de respaldo» por el total de Provet). Definirlo con la contadora; sin urgencia.

### Plan D — «Facturar directo» desde la cola (2026-11-16)
- **D0 ✅** (2026-11-16): plan `docs/PLAN_FACTURAR_DIRECTO.md` aprobado por Jean y registrado en el índice; `docs/AUDIT_REPORT.md` §22.9 marca E.3 y E.5–E.9 como sustituidas. Siguiente: D1 (Opus, `/code-review high`).
- **D1 ✅** (2026-11-16): `rowEmitReadiness` (`src/mappers/quickEmitReadiness.ts`) envuelve `directEmissionBlockers`; `withPaymentMode` compartida por cajón y directo (V-3: en crédito una fila completa queda lista; en contado sigue D23). Sin cambio visible. Siguiente: D2 (Opus, `/code-review high`).
- **D2 ✅** (2026-11-16): máquina de estados de la confirmación en línea (`src/mappers/directConfirmState.ts`, pura, una por pestaña). Solo `confirm` con firma igual y fila aún `ready` produce el efecto «emitir»; `emitiendo` inmune al sondeo. Sin cambio visible. Siguiente: D3 (Opus, `/code-review high`).
- **D3 ✅** (2026-11-16): un solo envío para cajón y directo (`src/services/invoiceEmissionClient.ts` + `useInvoiceEmission`). Cuerpo del cajón byte a byte igual; el directo solo añade `origin: "direct"`. `meta.directEmission` leído (ausente = apagado). `page.tsx` 632 → 518. Sin cambio visible. Siguiente: D3b (Opus, `/code-review high`; 👤 SQL `docs/sql/SQL_D_emision_directa.sql` antes del merge).
- **D3b ✅ código** (2026-11-16): interruptor de Ajustes «Facturar directo» (`catalog_mapping.direct_emission_enabled`, `docs/sql/SQL_D_emision_directa.sql`). GET lo devuelve (`false` sin fila); PUT solo admin, auditado (anterior, nuevo, actor); `POST /api/invoices` rechaza `origin: "direct"` con el interruptor apagado o ilegible (409 `direct_emission_disabled`, antes del claim y de Siigo). Cajón intacto. `.pg` corridos en Postgres 16 real. **SQL `docs/sql/SQL_D_emision_directa.sql` corrido en Supabase (`fact-elect-vet`) el 2026-11-16 a pedido de Jean**: columna `boolean NOT NULL DEFAULT false`, fila `id = 1` en `false`. Lista para merge (falta el «mergea» de Jean). Siguiente: D4 (Sonnet; mockup para Jean).
- **D4 ✅** (2026-11-16, aprobado por Jean D-01…D-08c; añadió D-03c: importes grandes sin solaparse, ≤ 13 caracteres en el botón, si no «Sí, emitir» y el importe en la franja): mockup `docs/ui/mockups/16-facturar-directo.html` (fuente `_src/16-facturar-directo.body.html`; `build.mjs` lo registra; `app.css`: `aria-disabled` se ve gris) con D-01 lista, D-02 no lista, D-03/D-03b confirmando (Producción/Pruebas), D-04 emitiendo, D-05 error ⇒ panel, D-06 F.8, D-07 contado, D-08/b/c selector de Ajustes. Gates: tsc limpio, vitest 5672 ok / 166 omitidos, build ok. Siguiente: D5 (Sonnet).
- **D5 ✅** (2026-11-16): celda de acción de la cola (`src/components/QueueRowActions.tsx`) con los 4 aspectos de §4.2 y el aviso de §5, franja de confirmación (§6) y `aria-live` único. `ConsultationQueue` recibe `direct?: QueueDirect` y `onInvoiceClick(id, focus?)`; sin `direct` el marcado es el de antes, carácter por carácter. Aún sin cablear: nada visible hasta D6. Siguiente: D5b (Sonnet).
- **D5b ✅** (2026-11-16): selector «Facturar directo desde la cola» en Ajustes → Mapeo (`src/components/DirectEmissionSetting.tsx`): casilla (encender sin confirmar, apagar con franja en línea), texto fijo del plan, variable de Vercel apagada ⇒ deshabilitada con «No disponible en este servidor». Viaja con el mapeo y se guarda con «Guardar». Visible ya, pero inocuo hasta D6. Siguiente: D6 (Opus, `/code-review high`; Playwright).
- **D6 ✅** (2026-11-16): cableado de «Facturar directo» en `page.tsx` (lecturas por fila, confirmación en línea, cancelaciones, error ⇒ cajón, F.8 con revalidación de firma, retención local de rechazo, foco) y `initialFocus` del cajón (el aviso abre el cajón en el campo). Visible solo con los dos interruptores encendidos (Vercel + Ajustes) y en crédito. Playwright 23/23 en navegador real. Siguiente: D7 (Sonnet; 👤 textos de ayuda).
- **D7 ✅ textos aprobados por Jean (2026-11-16)** — globos `aprobado`, pasos de `cola` y `DIA_RECEPCION` en `ayuda.ts`; sin pendientes de revisión. (Antes: código, textos por aprobar): 2 globos nuevos en `ayuda.ts` (`facturar-directo`, `revisar-y-facturar`) con `estado: "porRevisar"` (no se renderizan); borrador de pasos, rutina y aviso de hábito en `docs/ayuda/TEXTOS.md`. **👤 Falta el «sí» de Jean.** Siguiente: D8 (Haiku).
- **D8 ✅** (2026-11-16): cierre documental; lista de activación publicada (ver `### Resolved — Plan D · D8`). Plan D sin código pendiente; falta el «sí» de D7 y el «mergea» de Jean.
- **Test intermitente ✅** (2026-11-16): `receipt/route.test.ts` no esperaba los eventos de auditoría de `after()`; uno tardío del test anterior caía en el siguiente. `afterEach` los vacía, como los otros 10 archivos. 10 corridas completas en verde.

### Decisión de pagos — Fase P (2026-11-12)
- 👤 La dueña eligió **solo factura electrónica**, con forma de pago **Crédito** y vencimiento el mismo día. El abono lo registra ella en Siigo Nube. Detalle y pendientes en `docs/AUDIT_REPORT.md` §20.12.
- **T1 ✅** (2026-11-12): red de seguridad del payload de contado, byte a byte (`provetToSiigo.contado.golden.test.ts`). Siguiente: T2 (Opus, `/code-review high`; SQL a mano de Jean antes del merge).
- **T2 ✅ código** (2026-11-12): `SQL_P4_modo_pago.sql` + `invoicePaymentMode`/`creditPaymentTypeId` en `catalog_mapping` (GET los lee; PUT con `credito` ⇒ 409 `payment_mode_not_available`). SQL ya corrido en Supabase (2026-11-12). Siguiente: T3 (Opus, `/code-review high`). ⚠️ Tras desplegar T3: segundo relleno (runbook §2.2.1 del plan), requisito del merge de T4.
- **T3 ✅ código** (2026-11-12): `invoices.payment_mode` de punta a punta. Toda factura nueva escribe `'contado'`; NC ⇒ `NULL`; la reparación/reconciliador derivan el modo de Siigo o dejan `NULL`. Desplegado (`ce0b6ed`) y segundo relleno corrido: facturas sin modo = 0. Siguiente: T4 (Opus, `/code-review high`). ⚠️ **T5 no se despliega sin T6** (§12 del plan).
- **T4 ✅ código** (2026-11-12): bloqueo de NC en crédito. Anulación total y NC parcial ⇒ 409 `credit_mode_invoice` / `credit_mode_unknown` (fila `credito`, `NULL` o ausente; o forma de pago de Siigo con vencimiento), sin POST, claim en `emitted`. Requisito de merge (0 facturas sin modo) ya cumplido en T3. Siguiente: T5 (Opus, `/code-review high`). ⚠️ **T5 no se despliega sin T6**.
- **T5 ✅ código** (2026-11-16): rama de crédito en el mapper (`resolveInvoicePayment` en `paymentMode.ts`; `due_date = date` en Bogotá) y `due_date` en el esquema (máximo uno). Contado byte a byte (T1 verde sin editar); `provetToSiigo.ts` 487 → 466. Siguiente: T6 (Opus, `/code-review high`). ⚠️ **T5 no se despliega sin T6**.
- **T6 ✅ código** (2026-11-16): el servidor decide el modo. `POST /api/invoices` lee `invoice_payment_mode`/`credit_payment_type_id` en la misma consulta de `catalog_mapping` y, antes del claim, rechaza el payload que no coincide (409 `payment_mode_changed`), el crédito sin forma configurada (409 `missing_emission_setting`) y las columnas ilegibles (503 `payment_mode_unavailable`). La fila guarda el modo verificado. Cuerpo enviado a Siigo en contado byte a byte. T5+T6 ya se pueden desplegar juntos. Siguiente: T7 (Opus, `/code-review high`).
- **T7 ✅ código** (2026-11-16): `PUT /api/catalog-mapping` ya guarda `credito`, solo con una forma de pago del catálogo de Siigo sincronizado, activa y con `due_date: true` (400 `credit_payment_type_required` / `credit_payment_type_invalid`; catálogo ilegible ⇒ 503 `payment_catalog_unavailable`). Volver a contado siempre guarda; un mapeo sin los campos conserva el modo guardado. Auditoría con modo e ID anterior y nuevo. ⚠️ Desde el despliegue de T7 ya **no** vale el relleno `'contado'` del runbook §2.2.1. Siguiente: T8 (Sonnet).
- **T8 ✅ código** (2026-11-16): `PaymentModeSetting` en Ajustes → Mapeo (radios contado/crédito, select de formas con vencimiento, confirmación en línea, errores en español; crédito sin forma válida deshabilita «Guardar»). `reconcileMapping` conserva los dos campos. Siguiente: T9 (Sonnet; mockup de Jean antes de tocar `QuickEditDrawer`).
- **T9 ✅ código** (2026-11-16): cajón con forma de pago de solo lectura en crédito, aviso persistente de abono, «Anular» y «Emitir nota crédito» apagados con su motivo (crédito o modo desconocido). Contado sin cambios. Siguiente: T10 (Opus, `/code-review high`; sonda S2 solo con el «sí» de Jean) y T11. ⚠️ No activar `credito` en producción antes de la lista de §12.
- **T10 ✅ código** (2026-11-16): sonda S2 `scripts/probar-p4-credito-sandbox.ts` (FV a crédito + 1 recibo por el total; guardas de sandbox, cupo y `stamp`/`mail` en false, probadas). **Sin correr:** sandbox 401 (credenciales inválidas, 2026-11-16).
- **Decisión de Jean (2026-11-16): opción B.** No se piden credenciales de sandbox; S2 deja de bloquear la activación y la reemplaza la **primera factura real a crédito supervisada por la contadora** (plan §12, paso 5, desglosado). Revisión del camino a crédito (mapper, verificación del servidor, esquema) contra `API_SIIGO_REFERENCIA_COMPLETA.md` §3.1: un pago, forma configurada, `value` = total, `due_date` = fecha en Bogotá; sin hallazgos de código. Riesgo no cubierto por código: **qué forma con vencimiento se elige** (`2927`/`9434`/`9435`; no `40987`) ⇒ con la contadora (paso 3). Siguiente: T11 (Haiku).
- **Guía por persona (2026-11-16, parte de T11):** `docs/ayuda/GUIA_CREDITO.md` (recepción, dueña, contadora; borrador). Forma recomendada: Clientes Nacionales (`9434`; 13050501, medio DIAN «Otro»), vista en Siigo Nube por Jean. ⚠️ **Hallazgo:** el aviso «Haga el recibo de abono…» (`InvoiceHistory.tsx:435`) no se apaga nunca (la app no sabe si se hizo el recibo); decisión A/B/C pendiente de Jean en la guía. La ayuda de la app (`src/content/ayuda.ts`, pantalla `pagos`) sigue en «Ayuda pendiente» hasta que Jean apruebe el texto.
- **«Recibo hecho» ✅ código (2026-11-16, decisión B de Jean) + ayuda aprobada.** ⚠️ **Correr `docs/sql/SQL_P4_recibo_abono.sql` en Supabase ANTES del merge**: el listado del Historial lee la columna y sin ella responde 503 (la emisión y las anulaciones no la leen). Detalle en `### Resolved — P4/A2 · Recibo hecho`.
- **T11 ✅** (2026-11-16): cierre documental. Estado por tarea y lista de activación (6 pasos, con la primera factura real supervisada) publicados en `docs/AUDIT_REPORT.md` §20.12; ayuda por persona aprobada (`docs/ayuda/GUIA_CREDITO.md`). **A2 completa en código; sin merge ni activación.** Siguiente: 👤 Jean, lista de activación §12 (con la contadora) y «mergea».
- Opción **A2** (§20.3). Plan aprobado: `docs/PLAN_A2_FACTURA_CREDITO.md` (11 microtareas, T0–T11). **K-P2 respondida: sí.** Pendiente antes de activar: sonda **S2** en sandbox (1 recibo por el total) con el «sí» de Jean. Ejecución: `/subtarea T<n>`.

### Auditoría — segunda pasada: los propuestos, corregidos (2026-11-04)
- F-04, F-05, F-13, F-14 y F-15 (zod 4, vitest, `npm audit fix`): detalle en la tabla «Segunda pasada» de
  `### Resolved — Auditoría integral pre-producción`. **npm audit: 0 vulnerabilidades.**
- 👤 Antes de mergear: confirmar que `DATABASE_URL` en Vercel **no** trae `?sslmode=`/`?ssl=`/`?host=` (F-04: con ellos el
  pool ya no arranca). La regla es la misma que ya exigía `scripts/usuarios.ts`, usado contra producción en T8.
- Gates: `tsc` 0, `vitest` 5.221 ✔ (135 `.pg` saltados), `next build` ✔ (37 rutas).

### Auditoría integral pre-producción (2026-11-04)
- 12 hallazgos corregidos con test (F-01…F-12) y 6 propuestos (F-04, F-05, F-13, F-14, F-15, límite de 150), detalle en
  `### Resolved — Auditoría integral pre-producción, 8 ejes (2026-11-04)`. Lo más grave: **F-03** (doble factura o doble NC
  si Siigo crea el documento y su respuesta no pasa el esquema — el escenario esperado de la primera emisión real, P-1) y
  **F-07** (Next 16.3.4 crítico → 16.4.5).
- 👤 Pendientes de Jean: P-1 (`scripts/medir-t11.ts` tras la primera emisión real), P-2 (captura del 201 de NC), P-3
  (Fluid compute en el dashboard), P-4 (sin script: comparar `metadata.created` de una factura con su hora de emisión),
  F-04 (revisar `sslmode` en `DATABASE_URL`), y el merge con «mergea».
- Gates: `tsc` 0, `vitest` 5.146 ✔ (135 `.pg` saltados), `next build` ✔ con Next 16.4.5.

### README reescrito para mantenimiento; sin atribución a Claude (2026-11-02)
- `README.md` en español, para quien mantiene el código: qué hace, estado actual (foto con fuentes), arquitectura
  (capas, flujo de `POST /api/invoices`, invariantes, tablas, auth, límites de Provet/Siigo), desarrollo local,
  operación, forma de trabajo, mapa de docs y deuda técnica. La tabla de variables conserva el formato; su encabezado
  pasa a `### Variables de entorno` y `src/test/readmeEnv.test.ts` lo busca con ese nombre.
- **Hallado al escribirlo:** no hay DDL de las tablas base (`invoices`, base de `invoice_claims`, `catalog_mapping`,
  `credentials_config`, `login_rate_limits`); quedó anotado en el README §3.5 y §10.
- **Sin atribución a Claude (pedido de Jean):** `.claude/settings.json` con `attribution` vacío (`commit`, `pr`,
  `sessionUrl: false`; doc oficial `code.claude.com/docs/en/settings-reference`) y regla en `.claude/CLAUDE.md`: sin
  trailers `Co-Authored-By`/`Claude-Session`, commits con autor Jean. El historial de `main` (702 commits, 487 con autor
  `Claude`, medido hoy) **no** se reescribió: exige force-push a `main` y lo decide Jean.
- Gates: `tsc` 0, `vitest` 5.073 ✔ (135 `.pg` saltados sin `TEST_PG_URL`), `next build` ✔.
- **Después, el mismo día:** se quitó el pie de Claude de las descripciones de los 54 PR que lo llevaban (#40–#95,
  salvo #50 y #91). Releídos los 95, ninguno conserva atribución. El servidor de GitHub de las sesiones cloud
  agrega `_Generated by [Claude Code](…)_` a cada PR que crea, y no hay ningún ajuste documentado para apagarlo:
  `.claude/CLAUDE.md` ordena editar la descripción justo después de abrir el PR.

### Esquema SQL → `docs/sql/` (2026-11-02)
- Los 12 `SQL_*.sql` de `docs/` pasan a `docs/sql/` con el mismo nombre. Rutas actualizadas en los tests que los
  leen (`src/test/*Schema.test.ts`, `src/test/pgRouteHarness.ts`, tests `.pg`), en `scripts/medir-memoria/schema.ts`,
  `README.md`, `docs/` vivos y comentarios de `src/`. Los archivos históricos conservan la ruta vieja.
- **Corregido después (2026-11-02):** `docs/ui/captura/README.md` seguía corriendo `psql -f docs/$f.sql`; ahora
  `docs/sql/$f.sql`.
- **Al aplicar un SQL a mano en Supabase**, la ruta es ahora `docs/sql/SQL_….sql`. Los pasos de
  `docs/CORTE_PRODUCCION.md` y `docs/RESTAURACION_T3.md` ya la citan.

### Directivas de agente → `.claude/CLAUDE.md`, recortadas (2026-11-02)
- `docs/proyecto/AGENT_DIRECTIVES.md` (antes `.clinerules`) pasa a `.claude/CLAUDE.md`: Claude Code lo carga solo
  en cada sesión. De 195 a 94 líneas (12,3 KB → 7,5 KB). Texto completo anterior: `git show 882c811:docs/proyecto/AGENT_DIRECTIVES.md`.
- **Se conservan íntegras:** las leyes de dominio (Siigo, DIAN, Provet) y el gate de evidencia de 4 preguntas.
- **Cambia:** la lectura obligatoria de los nueve documentos (~600 KB, inviable si se carga en cada sesión) pasa a
  una tabla «cuándo leer qué». `## Current State` de este archivo sigue siendo obligatorio.
- **Se quita:** Plan Mode bloqueante («no editar hasta aprobación»), el formato de salida de chat («archivos
  completos, nunca diffs», bloque de PROJECT_STATE) y la narrativa histórica. Se añaden dos reglas que solo
  vivían en `docs/PROMPTS_SIGUIENTES.md`: merge a `main` = producción, solo con «mergea» de Jean; y leer
  `node_modules/next/dist/docs/` antes de escribir código de Next 16.
- **Corregido, era falso:**
  - «`src/mocks/` lo importa producción»: `src/test/noMocksInProduction.test.ts` lo prohíbe.
  - La regla de `ts-prune`: no está instalado.
  - «17 violaciones del límite de 150 líneas»: medidas **66** el 2026-11-02. El límite no se está cumpliendo;
    decidir si se hace cumplir con un test, se cambia o se retira.
- `docs/proyecto/AGENT_WORKFLOW_RULES.md` queda subordinado a `.claude/CLAUDE.md` en proceso; manda solo en §4 (matriz de modelos).

### Limpieza de la raíz — documentación a `docs/` (2026-11-02)
- La raíz queda con `README.md` y los archivos que el tooling exige ahí (`package*.json`, `tsconfig.json`,
  `next.config.js`, `postcss.config.js`, `tailwind.config.ts`, `vitest.config.ts`, `vercel.json`, `next-env.d.ts`,
  `.env.example`, `.gitignore`). Gobernanza → `docs/proyecto/`, APIs → `docs/apis/`, este archivo → `docs/`.
  Tabla de equivalencias en `## Current State` (arriba) y en `docs/README.md` (índice nuevo).
- Sin cambios de comportamiento: en `src/` y `scripts/` solo cambian comentarios, el texto de un `ProvetApiError`
  y salidas de consola. `docs/sql/SQL_*.sql` no se mueven (los tests y `scripts/medir-memoria/` los leen por ruta).
- Las directivas de agente no las cargaba ningún agente por sí solas (`.clinerules` solo lo lee Cline). Resuelto en
  la entrada siguiente.

### Fase F — facturas hechas fuera de la app: documentación (2026-10-21, microtarea F.9)
- `docs/CORTE_PRODUCCION.md`: **C-10b «Fijar fecha de corte»** antes de C-11; C-11/C-14/C-15 dependen de F.1–F.8 en `main`
  y desplegadas; §7 con la regla de proceso para recepción (**pendiente: Jean aprueba el texto**). Detalle en
  `docs/AUDIT_REPORT.md §19.18`.
- Abiertos de la fase: 👤 correr `docs/sql/SQL_F_fecha_corte.sql` (sin la tabla toda emisión responde 503); 👤 verificar F.4/F.7 en
  navegador; consumidor final sin búsqueda en vivo y clientes con > 300 FV → 503 (`§19.17`, hasta medir el filtro combinado).

### T8 — identidad por persona: documentación de entorno (2026-10-13, microtarea 8.15)
- `.env.example` documenta `LEGACY_SHARED_LOGIN` (solo el literal `off` apaga el login compartido; ausente ⇒ encendido;
  rige tras redesplegar). `README.md` corrige las variables `*_PASSWORD_HASH` (scrypt, ya no SHA-256) y añade
  «Per-person accounts». `docs/proyecto/PROJECT_REQUIREMENTS.md §2` añade la directiva de identidad.
  `docs/DISENO_A3_REVOCACION.md`: adenda — la condición de §6 se cumple; epoch cacheado 60 s implementado.
- **Despliegue (8.17/8.18, a cargo de Jean):** SQL de `docs/sql/SQL_T8_identidad.sql` → desplegar con `LEGACY_SHARED_LOGIN`
  ausente → `usuarios.ts crear` por persona → todas entran y cambian la temporal → `LEGACY_SHARED_LOGIN=off` + redespliegue.

### T8 — cerrada (2026-10-13, microtarea 8.21)
- Identidad por persona en producción: `staff_users`, login por email e IP, actor en tablas fiscales, auditoría y bloqueo de edición; login compartido borrado del código (8.20). Cierre y abiertos (un solo `admin`, scrypt 2^17 sin medir en Vercel, variables de Vercel sin verificar desde aquí) en `docs/AUDIT_REPORT.md §13.6`. Gates: `tsc` 0, 3.895 tests.

### T13 — cerrada con excepciones (2026-10-13, microtarea 13.21)
- Mocks fuera del bundle, descargas de NC por su endpoint con timeout, historial paginado y validado por fila, salud real en sandbox, README reescrito y CSP en enforce. Cierre, evidencia por defecto (B1–B10) y abiertos en `docs/AUDIT_REPORT.md §14.8`. Abiertos: 👤 13.16 (tamaño del sondeo del historial en producción), 13.17 (medición local de CSP) y el XML de factura sin medir contra la DIAN. Gates: `tsc` 0, 4.028 tests.

### Incidente de despliegue del 2026-09-17 — y las tres leyes que dejó

La entrega de A-3 + D1 llegó a producción, pero no a la primera. Se documenta
porque cada tropiezo dejó una regla reutilizable, y porque el patrón — un fallo
que se presenta como otra cosa — es el que más tiempo cuesta.

**1. El separador `$` del hash lo destruye `dotenv-expand`.** Next carga
`.env.local` con dotenv + dotenv-expand, que interpreta `$loQueSea` dentro de un
valor como referencia a variable y la sustituye por vacío. Un hash
`scrypt$16384$8$1$sal$derivada` llegaba a `process.env` como un único segmento
corrupto, **con comillas dobles, con simples y sin comillas por igual**. Medido,
no supuesto. Se cambió el separador a `.`, que no está en el alfabeto base64url.
Y como el fallo se presentaba al usuario como "el correo o la contraseña son
incorrectos", se añadió `describeStoredHash()`: ahora un valor inservible se
reporta como **fallo de despliegue** con la causa nombrada en el log del
servidor, no como contraseña mal escrita. Esa hora se perdió buscando un typo en
una contraseña que era correcta.

**2. Un `git checkout -b` que falla no detiene lo que viene después.** El
`checkout -b sesion17-a3-d1` falló con *"a branch named ... already exists"* (la
rama existía, vacía, de antes). El `git add -A && git commit` siguiente se
ejecutó igual y comiteó todo en **`main` local**. El `git push -u origin
sesion17-a3-d1` posterior reportó *"Everything up-to-date"* — porque empujaba la
rama vacía preexistente, no la que tenía el commit. Resultado: la sesión entera
parecía entregada y no estaba en ninguna parte del remoto.
**Ley: después de un `checkout -b`, confirmar la rama antes de comitear.**
`git rev-parse --abbrev-ref HEAD`. Y leer la salida de `push`: "Everything
up-to-date" justo después de comitear es una contradicción, no una confirmación.

**3. `tsc --noEmit` puede servir errores caducados.** `tsconfig.json` tiene
`"incremental": true`, así que `tsconfig.tsbuildinfo` cachea. Durante el
incidente, `tsc` reportó *"Module has no exported member 'verifySignedToken'"*
sobre un árbol donde el símbolo sí existía.
**Ley: `rm -f tsconfig.tsbuildinfo` antes de confiar en un `tsc --noEmit`** que
contradiga lo que se ve en el archivo.

**4. Un byte NUL literal en un fuente lo vuelve binario para `grep`.** Escribir
`\u0000` como separador y que aterrice como byte real pasó **tres veces** el
mismo día: en `auth.ts` y dos veces al documentar el propio incidente. `grep`
deja de encontrar el archivo y el síntoma no se parece a la causa.
**Ley: tras escribir cualquier archivo, verificar
`tr -d '\000' < f | cmp -s - f`.** En `auth.ts` la clave de caché pasó a ser
`JSON.stringify([secret, role, hash])`, que no necesita separador de control.

**Higiene, sin eufemismo:** durante el incidente se pegaron en el chat el
`JWT_SECRET` real y las dos contraseñas en claro. Se rotó el secreto, se
regeneraron los hashes y **se cambiaron las contraseñas** — regenerar un hash de
la misma contraseña no cambia la contraseña. La regla de no pegar credenciales
en el chat sigue donde estaba; esta vez costó una rotación completa.

- **Date:** 2026-09-17
- **Agent:** Claude Opus 5 High (`prompt_sesion_16.md` → **sesión 17**: A-3 y D1,
  ambos cerrados)
- **Base commit:** `1593031` (HEAD real de `main` al clonar — merge de PR #32,
  `sesion15-h1-h11`). Baseline verificado antes de tocar nada: **53 files / 903
  tests**, `tsc` limpio, build `exit 0` **20 rutas, 4 estáticas**. Nota de
  entorno: contenedor con Node v22.22.2 contra `engines: 24.x` (`EBADENGINE`);
  los tres gates pasan igual, no se tocó `engines`. El contenedor cambió de
  directorio de trabajo a mitad de sesión; se reverificó HEAD, árbol y los tres
  gates antes de continuar, sin pérdida de estado.
- **Documento de diseño nuevo: `docs/DISENO_A3_REVOCACION.md`.** Escrito antes
  de una sola línea de código, con la compuerta de evidencia de
  `docs/proyecto/PROTOCOLO_HALLAZGOS.md §1` respondida por escrito (§2 del diseño). Radio de
  impacto declarado: **este chequeo NO puede bloquear una factura** — vive en la
  frontera de autenticación, no en la ruta de emisión; el peor caso es un
  relogin.
- **La premisa que cambió el problema.** Tres hechos verificados en el código,
  no inferidos: (1) `credentials_config` es config de Siigo/Provet y no toca al
  personal; (2) las credenciales del personal son env vars y **no existe flujo
  de cambio de contraseña en la app**; (3) Vercel, literal: *"Changes to
  environment variables are not applied to previous deployments... You must
  redeploy your project"*. De ahí que el estado de revocación ya esté en la
  frontera sin pagar nada. **Matiz que la nota de sesión 4 subestimaba:** la
  ventana no era "hasta 8h desde la rotación" sino **hasta 8h desde el
  redespliegue**, con el password nuevo ya activo.
- **Completed Task — A-3, implementado y verificado.**
  - `src/services/passwordHash.ts` **(nuevo)** y `src/services/jwt.ts`:
    `verifySessionToken` de `jwt.ts` pasa a llamarse **`verifySignedToken`**
    (firma + `exp`, nada más). El nombre es la barandilla: importarlo fuera de
    `auth.ts` significa saltarse la revocación y debe parecerlo.
  - `src/services/auth.ts`: `credentialFingerprint(role)` + una
    `verifySessionToken` propia que es **la** comprobación de sesión. `auth.ts`
    deja de re-exportar la de `jwt.ts`. Como los cuatro consumidores
    (`proxy.ts`, `routeGuard.ts`, `login/page.tsx`, `profile/page.tsx`) ya
    importaban de `@/services/auth`, **las dos capas de defensa heredaron el
    chequeo sin tocar un solo call-site** — comprobado en vivo: al conectar
    `auth.ts`, `proxy.test.ts` y `routeGuard.test.ts` empezaron a fallar solos.
  - **HMAC bajo `JWT_SECRET`, no `sha256` pelado.** La primera versión del
    diseño publicaba `sha256(PASSWORD_HASH)` dentro del payload del JWT, que es
    base64url y no cifrado: un artefacto crackeable offline en la cookie, la
    debilidad de A-2 otra vez, y **que además sobreviviría a la expiración de la
    sesión**. Corregido antes de implementar.
  - **Fail-closed (decisión 8.1 de Jean, tomada sobre el texto del diseño):** si
    falta el `PASSWORD_HASH` del rol, la sesión se rechaza. No crea una caída
    nueva —sin esa variable `authenticate` ya impide todo login— sino que le
    quita el maquillaje a una que hoy solo revienta cuando alguien intenta
    entrar, posiblemente horas después.
  - **Un token pre-A-3 (sin `cv`) se rechaza:** un relogin forzado al desplegar,
    a propósito. Un periodo de gracia para un claim ausente es un bypass con
    fecha de caducidad.
- **Completed Task — D1, cerrado en la misma entrega.**
  - `src/services/passwordHash.ts`: `scrypt` N=16384/r=8/p=1/keylen=32, sal de
    16 bytes por credencial. Formato **autodescriptivo**
    `scrypt.N.r.p.sal.derivada`: los parámetros viajan con cada hash, así que
    subir el factor de trabajo más adelante es una regeneración de credenciales,
    **no una segunda migración de código**. Test de vector fijado bajo un factor
    distinto (`N=1024`) que lo demuestra.
  - **El formato viejo se RECHAZA, no se acepta como fallback.** `authenticate`
    reporta un hash SHA-256 como `missing_credentials` (fallo de despliegue), no
    como `invalid_credentials`, con el detalle en el log del servidor y el
    mensaje genérico de cara al usuario. Se comprueban **las dos** variables por
    adelantado, así que un entorno a medio migrar sale a la luz en el primer
    login de cualquiera de los dos roles.
  - **Resistencia a enumeración de cuentas, que estuvo a punto de perderse.**
    `scrypt` tarda ~100ms; derivar solo cuando el email coincide habría hecho que
    un correo inexistente respondiera en ~0ms y uno existente en ~100ms — un
    oráculo que el código pre-D1 (que siempre hacía un `sha256`) no tenía. Se
    hace **exactamente una derivación por intento**, coincida o no el email.
    Probado contando llamadas (`src/services/authTiming.test.ts`, nuevo), no
    midiendo tiempo, que sería flaky.
  - `scripts/gen-password-hash.ts` **(nuevo)**: generador del hash, standalone
    sin alias `@/` (convención de `medir-h1.ts`/`smoke-h11.ts`). La contraseña
    entra **por stdin, nunca como argumento** (quedaría en `~/.zsh_history` y en
    `ps`), y el ocultamiento del eco lo hace `read -rs` del shell. Dos intentos
    de suprimir el eco desde Node fallaron y se descartaron: menos código propio
    en el camino de una credencial es mejor código. Valida el mínimo de 8
    caracteres y los espacios al borde contra `loginFormSchema`, para no generar
    credenciales que el formulario de login rechazaría siempre.
- **Decidido NO construir: el botón de "cerrar todas las sesiones" (§6 del
  diseño).** Razones, en orden de peso: (1) no resuelve el incidente que dice
  resolver — el personal comparte credencial por rol, así que si se pierde un
  equipo lo comprometido es la contraseña, no la sesión, y matar sesiones sin
  rotar deja al atacante con una contraseña que funciona; (2) lo único que
  compra son ~90 segundos frente a un redespliegue; (3) costaría un round-trip
  **cross-region** (`cle1` → `us-east-2`; era `iad1` → `us-east-2`) en el único camino del código con cero
  I/O, sobre **7.000–12.000 requests/día** (cola cada 20s × ~4 dispositivos,
  salud cada 60s), con un modo de fallo sin salida limpia; (4) con dos
  identidades, "cerrar todas las sesiones" y "rotar la credencial" son la misma
  acción. **Condición que lo reabriría, documentada en el diseño:** que la dueña
  no sea capaz o no esté dispuesta a operar la rotación en Vercel. En ese caso
  la variante correcta es epoch cacheado por lambda con TTL ~60s, **nunca**
  lectura por request, y **no** en `credentials_config`.
- **En su lugar, decisión 8.3:** bloque de texto en `/settings/profile`
  explicando que el botón existente cierra solo ese dispositivo y que el
  procedimiento real es rotar el hash del rol en Vercel + redesplegar.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 (en cada sub-paso) |
  `npx vitest run` ✅ **55 files / 952 tests** (903 → 952, +49) |
  `env -u NODE_ENV npx next build` ✅ exit 0, **20 rutas, 4 estáticas, sin
  cambio de forma**. Fase roja explícita confirmada antes de cada fix y
  **7 mutaciones manuales, las 7 muertas**: prefijo de rol fuera del mensaje
  HMAC (1 test), cache por rol en vez de por material (2), indultar tokens sin
  `cv` (1), quitar el chequeo de `cv` del token (2 / 7 según alcance), fail-open
  en vez de fail-closed (exactamente los 3 de fail-closed y ninguno más),
  aceptar hashes legacy (2), derivar solo con email coincidente (1, el oráculo
  de enumeración), ignorar la sal al verificar (4). Revertidas con `cp` desde
  copia previa, `diff` limpio tras cada una.
- **Tres defectos propios corregidos sobre la marcha, no arrastrados:**
  1. Un **byte NUL literal** se escribió en `auth.ts` (un `\u0000` que aterrizó
     como byte real); `grep` ya trataba el archivo como binario. Sustituido por
     una clave de cache con `JSON.stringify`.
  2. El parámetro `expectedCv` en `jwt.ts` obligaba a **verificar el token dos
     veces por request** (una para sacar el rol, otra para comparar) o a dejar
     el parámetro muerto en producción. Reestructurado antes de seguir.
  3. Un test propio **afirmaba probar el orden firma→`cv` y no lo probaba**
     (ambos órdenes rechazan ese token, así que ninguna mutación del orden lo
     mata). Renombrado, con el alcance real escrito en el propio test en vez de
     dejar la afirmación falsa ahí. El orden sigue garantizado
     estructuralmente: el payload no se parsea hasta que `crypto.subtle.verify`
     devuelve `true`.
- **`src/proxy.test.ts` migrado a `@/test/sessionRequest`.** Tenía un arnés de
  firma propio anterior al fixture compartido; parchearlo habría duplicado la
  lógica de `cv` (`.claude/CLAUDE.md` §Code).
- **Archivos tocados:** `src/services/passwordHash.ts` (nuevo),
  `src/services/passwordHash.test.ts` (nuevo), `src/services/authTiming.test.ts`
  (nuevo), `scripts/gen-password-hash.ts` (nuevo),
  `docs/DISENO_A3_REVOCACION.md` (nuevo), `src/services/auth.ts`,
  `src/services/auth.test.ts`, `src/services/jwt.ts`,
  `src/services/jwt.test.ts`, `src/services/sessionCookies.ts`,
  `src/services/routeGuard.test.ts`, `src/proxy.test.ts`,
  `src/test/sessionRequest.ts`, `src/app/settings/profile/page.tsx`,
  `.env.example`, `docs/PROJECT_STATE.md`, `docs/CHANGELOG_SESIONES.md`,
  `prompt_sesion_18.md` (nuevo).
- **⚠️ PENDIENTE OPERATIVO — BLOQUEA EL DESPLIEGUE.** Este cambio **no se puede
  desplegar sin regenerar las dos credenciales primero**. Si se despliega con
  las variables actuales (formato SHA-256), **nadie puede entrar**: todo login
  responde "Faltan credenciales de acceso". Procedimiento, en este orden:
  1. La dueña genera los dos hashes nuevos con
     `read -rs "?Contraseña: " PW && printf '%s' "$PW" | npx tsx scripts/gen-password-hash.ts; unset PW`.
  2. Pega ambos en `ADMIN_PASSWORD_HASH` y `EMPLOYEE_PASSWORD_HASH` en Vercel.
  3. Redespliega. En ese momento **todas las sesiones vivas quedan revocadas** y
     el personal entra de nuevo con las contraseñas nuevas.
  Conviene hacerlo en un momento de baja actividad, no a mitad de facturación.
- **Next Pending Task:** **A-3 y D1, ambos cerrados. A-2 queda cerrado de
  hecho** (el comentario falso que documentaba ya no describe el sistema: el
  hash ya no es SHA-256 sin sal). Resto del backlog: **C-19** (diseño escrito,
  bloqueado por las tres decisiones de `docs/DISENO_NOTA_CREDITO.md §8` — Jean
  lo dejó deliberadamente en pausa hasta que A-3 estuviera al 100%; **ya lo
  está**). **Migración a usuarios reales / Supabase Auth** — hallazgo nuevo de
  esta sesión, ver abajo. **Infra** (Supabase/Vercel Pro). **`P-1`…`P-6`** —
  bloqueados por credenciales de producción.
- **Hallazgo nuevo, no resuelto: CERO atribución por persona en documentos
  fiscales.** Salió al evaluar la idea de Jean de migrar a usuarios reales.
  `invoices` no tiene columna de operador, `invoice_claims` tampoco, y
  `payload.email` del JWT se usa en **un solo sitio** — pintar el nombre en
  `/settings/profile`. Nunca se persiste. Con 3-4 personas compartiendo el
  login de `recepción`, la respuesta a *"¿quién emitió la factura #N ante la
  DIAN?"* es **"alguien con el password de recepción"**. Es un argumento para
  usuarios reales más fuerte que A-3, y **no estaba en el backlog**. Se evaluó
  Supabase Auth como camino: cerraría A-2/D1 y la atribución, pero **NO cierra
  A-3** — su propia doc dice que al cerrar sesión el access token sigue válido
  hasta expirar (default **1 hora**) y que revocar de verdad exige comprobar
  `session_id` contra `auth.sessions`, es decir la misma lectura en la frontera,
  con 1h de staleness en vez de 60s. Además el rol tendría que ir en
  `app_metadata`, **nunca** en `user_metadata` (*"editable by the user without
  any checks"* — escalación de privilegios de un `updateUser()`, misma clase que
  A-1/D0), RLS seguiría sin proteger nada (`pg` directo con `BYPASSRLS`), y
  entraría una dependencia de SMTP. **Es un proyecto propio, no un hallazgo**;
  no se abre aquí.

## Previous Update (sesión 15, H-1/H-11)
- **Date:** 2026-09-16
- **Agent:** Claude (`prompt_sesion_15.md` — **sesión 15**: H-1 y H-11, ambos
  cerrados)
- **Base commit:** `4c5699b` (HEAD real de `main` al clonar, coincide con
  `prompt_sesion_15.md`; confirmado que `sesion14-medir-h1` — `scripts/medir-h1.ts`,
  commit local `3b8f554` de Jean — ya estaba mergeada vía PR #30, `f67dc76`,
  así que el pendiente operativo que dejó la sesión 14 ya no aplicaba).
  Baseline verificado antes de tocar nada: **893 tests / 52 files**, `tsc`
  limpio, build `(8/8)` (Turbopack) **20 rutas, 4 estáticas**. Nota de
  entorno: contenedor con Node v22.22.2 contra `engines: 24.x` (`EBADENGINE`);
  los tres gates pasan igual, no se tocó `engines`.
- **Hallazgo de proceso — código de origen desconocido en el working tree.**
  Al leer `provetApi.ts` para empezar H-1, ya existía ahí (y en
  `consultations/route.ts`, `provetApi.test.ts`, y un
  `consultations/route.test.ts` sin trackear) una implementación completa de
  `fetchInvoiceRowsForInvoices` con `MAX_INVOICE_BATCH_IDS = 800`, idéntica en
  espíritu al diseño confirmado con Jean en sesión 14. El agente no la
  escribió en esta sesión. Investigado antes de aceptar nada: sin
  `git stash`, sin hook de `.git/hooks`, sin `postinstall`/`prepare` en
  `package.json`, sin `patches/`, sin mount especial en `/tmp` — y los
  `mtime` de los 4 archivos caen 6-9 minutos DESPUÉS del `git clone` fresco de
  esta misma sesión (19:28-19:31 hora Bogotá, clone a las 19:22), no de una
  sesión anterior. Jean no reconoció la causa tampoco. **Sin explicación
  encontrada.** En vez de confiar en la procedencia o descartar el código sin
  más, se verificó con evidencia real: `git stash -u`, fase roja confirmada
  (11 tests fallan contra `fetchInvoiceRows` viejo con los tests nuevos
  aplicados), `stash pop` (fase verde, 903/903), y 2 mutaciones manuales
  (techo `>`→`>=` rompe 1 test; quitar dedupe/blank-drop rompe 2 tests),
  ambas revertidas con `sed` (no `git checkout`, que se probó primero y borró
  el diff por error — recuperado reconstruyendo el bloque exacto con `Edit`
  antes de continuar). El código se aceptó por lo que demuestra hacer, no por
  quién lo escribió.
- **Completed Task — H-1, implementado y verificado.**
  - `src/services/provetApi.ts`: `fetchInvoiceRows` (whole-table, hasta 50.000
    filas vía `MAX_PAGES`) reemplazada por `fetchInvoiceRowsForInvoices(invoiceIds, token)`.
    Dedupe + drop de ids vacíos antes de construir la query. Lista vacía →
    `[]` sin llamar a Provet (un `invoice__in=` vacío no es lo mismo que
    omitir el filtro, y nada en el código ha medido qué hace eso
    server-side). `MAX_INVOICE_BATCH_IDS = 800` — techo de **diseño**
    conservador confirmado por Jean en sesión 14 (NO un techo medido:
    `medir-h1.ts` llegó a 8000 ids sin encontrar un techo real del servidor;
    "una medición contra el tenant sandbox no fija semántica" —
    `docs/proyecto/PROTOCOLO_HALLAZGOS.md`), falla loud por encima, mismo patrón que
    `MAX_PAGES`. Una sola llamada, sin loop multi-lote — no se encontró techo
    que lo exigiera. Deliberadamente sin `modified__gte` (misma razón que
    `fetchInvoicesForConsultation`/`fetchCreditNotesInProvet`): una fila de
    factura tocada hace meses sigue perteneciendo a una consulta modificada
    hoy.
  - `src/app/api/consultations/route.ts`: `fetchInvoiceRowsForInvoices` sale
    del `Promise.all` de 6 llamadas (antes 7) y se llama secuencialmente
    después de resolver `invoices`, porque el filtro `invoice__in` necesita
    sus ids — una dependencia real, no una serialización accidental. Cambia
    una llamada paralela sin filtro por una secuencial filtrada (8 filas vs
    223 medido en vivo, `docs/apis/EVIDENCIA_APIS.md §2.9`), así que el volumen de red
    neto baja aunque este paso deje de ser concurrente con el resto.
- **Completed Task — H-11, implementado como script, no como test de
  Vitest.** `scripts/smoke-h11.ts` (nuevo, standalone, sin alias `@/` —
  misma convención que `medir-h1.ts`/`migrate-blob-to-postgres.ts`): hace un
  POST real a `/v1/invoices` en el sandbox de Siigo con `stamp.send: true` y
  escribe/borra una fila sintética (`smoke-h11-<timestamp>`) en
  `invoice_claims` real, así que corre en la máquina de Jean — este
  contenedor no tiene salida de red hacia Siigo. Se justifica por lo que la
  sesión 14 confirmó con evidencia directa (navegación en vivo, capturas):
  la habilitación DIAN de la cuenta sandbox está rota a nivel de NIT y
  ningún documento de ningún tester ha logrado un envío exitoso — cero
  riesgo de duplicado fiscal. El script trae catálogo real (tipo de
  documento FV, producto, vendedor, forma de pago activos), construye un
  payload mínimo válido, y clasifica el rechazo con una réplica mínima de
  `provablyCreatedNothing` (`route.ts`): si es un 4xx probatorio, libera el
  claim y confirma que la consulta puede reclamarse de inmediato (cola no
  bloqueada); si es ambiguo (5xx/timeout/`duplicated_document`), lo marca
  `unknown`. Si alguna vez Siigo responde 200 con un `stamp.cufe` real, el
  script lo señala en mayúsculas como alerta — significaría que la premisa
  de seguridad de sesión 14 ya no aplica. **No prueba el camino feliz**: eso
  requiere un sandbox con habilitación funcional o la primera factura real en
  producción, decisión de la dueña, no forzada aquí. Limpieza de la fila
  sintética en un `finally`, sin importar el resultado — repetible.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **53
  files / 903 tests** (893 → 903, +10: 8 nuevos en `provetApi.test.ts`
  para `fetchInvoiceRowsForInvoices` − 1 caso de `fetchInvoiceRows` borrado
  + 3 nuevos en `consultations/route.test.ts`, nuevo) | `env -u NODE_ENV npx
  next build` ✅ exit 0, **20 rutas, 4 estáticas, sin cambio de forma**.
  Fase roja→verde retroactiva y 2 mutaciones manuales en H-1 (ver hallazgo de
  proceso arriba); `scripts/smoke-h11.ts` no tiene test propio ni mutación —
  mismo criterio que `medir-h1.ts`/`medir-c18.ts`: es un script de medición
  contra un sistema externo real, no una función pura de la app.
- **Archivos tocados:** `src/services/provetApi.ts`,
  `src/services/provetApi.test.ts`, `src/app/api/consultations/route.ts`,
  `src/app/api/consultations/route.test.ts` (nuevo), `scripts/smoke-h11.ts`
  (nuevo), `docs/PROJECT_STATE.md`, `docs/CHANGELOG_SESIONES.md`,
  `prompt_sesion_16.md` (nuevo).
- **Next Pending Task:** **H-1 y H-11, ambos cerrados.** Resto del backlog:
  **C-19** (diseño escrito, bloqueado por las tres decisiones de
  `docs/DISENO_NOTA_CREDITO.md §8` — no abrir sin que Jean resuelva alguna).
  **Diseño de A-3** (su propia sesión, Opus High, no re-litigar). **Infra**
  (Supabase/Vercel Pro, decisión pendiente, su propia sesión). **`P-1`…`P-6`**
  — Jean fue explícito: todavía no. Ningún hallazgo queda "listo para
  implementar" sin que Jean priorice o decida algo primero — ver
  `prompt_sesion_16.md`.

## Current State (verified 2026-09-10 — sesión 1, Next 16.3.4 + React 19)

Everything in this section was re-checked against the code in this commit. The
per-task entries below the separator are an append-only changelog: their test
counts describe the suite as it stood on that date and are left untouched.

### Verification gates
| Gate | Command | Result |
| --- | --- | --- |
| Types | `npx tsc --noEmit` | clean, exit 0, no output. Verified **without a `.next/` directory present and with `tsconfig.tsbuildinfo` deleted** — `next-env.d.ts` now references `.next/types/*.d.ts`, and it still resolves clean on a fresh tree. There is no gate ordering dependency |
| Tests | `npx vitest run` | **637 passed (637)** across **45 files** — unchanged by the migration; timezone-independent, verified under `America/Bogota`, `UTC`, `Asia/Tokyo` and `Pacific/Kiritimati` |
| Build | `env -u NODE_ENV npx next build` | clean, exit 0 — needs `DATABASE_URL` set, a placeholder is enough. **The 14.x baseline no longer exists as written**: see the substitutes below |
| Deps | `npm audit` | **0 packages, 0 advisories** — down from 2 / 27. The migration closed every one of them |

### Gate 3 baseline — rewritten for Next 16, measured 2026-09-10
Next 16 builds with **Turbopack by default** and **drops the `size` and
`First Load JS` columns**. The old `ƒ Middleware 40.1 kB` line is gone: it now
prints as `ƒ Proxy (Middleware)` **with no kB**. That number is not comparable to
anything and must not be carried forward. What *is* measurable, and what the next
session compares against:

| Signal | Expected value |
| --- | --- |
| Header line | `▲ Next.js 16.3.4 (Turbopack)` |
| Static page counter | **`✓ Generating static pages using 1 worker (8/8)`** — **8/8, not 9/9.** Turbopack counts the phase differently; **no route changed** |
| Route table | **20 routes**, **4 static `○`**: `/`, `/_not-found`, `/settings/credentials`, `/settings/mapping` — same four as under 14 |
| Middleware line | the literal line **`ƒ Proxy (Middleware)`** is present, with **no kB** |
| `.next/server/middleware-manifest.json` | **`"version": 3`**, **1 matcher**, `originalSource` = `/((?!login\|_next/static\|_next/image\|favicon.ico).*)` |
| ~~Expected warning~~ **ya no aparece** | `⚠ The "middleware" file convention is deprecated...` — **desapareció en la sesión 8 al cerrar A-4.** Si vuelve a aparecer, alguien revirtió `src/proxy.ts` a `src/middleware.ts` |
| Noise that **disappeared** | `⨯ Failed to patch lockfile ... reading 'os'`. If it comes back, something reverted `next` |
| Local-only noise on Jean's machine | `⚠ Next.js ignored package-lock.json in /Users/jean because it is outside the current Git repository`. Turbopack walks up looking for lockfiles to infer the workspace root and finds a **stray `package-lock.json` in the home directory**. It says `ignored`: the build used the correct root and is valid. **Does not appear on Vercel**, which clones only the repo. Fix by deleting the stray file — **never** by adding `turbopack.root` to `next.config.js` |

**`next build` edits two tracked files.** It rewrites `tsconfig.json`
(`jsx: preserve → react-jsx`, and appends `.next/dev/types/**/*.ts` to `include`)
and `next-env.d.ts` (adds two `import` lines to `.next/types/`). Both are
committed in session 1 with the values the build produces, so a clean tree stays
clean after a build. **Do not revert them**: the build will just write them again.

### `npm audit` — closed by the session 1 migration
**Measured 2026-09-10, after the migration: `found 0 vulnerabilities` — 0 packages
and 0 advisories.** The counting rule below is kept because it is the part that is
easy to get wrong again, not because the numbers are still open.

`npm audit` summarises **per package**; the advisories live in `via[]` and are
**per advisory**. Always report both, labelled. State immediately before the
migration, on `next@14.2.35`:

| Count | Value (pre-migration) | Value (post-migration) |
| --- | --- | --- |
| **Per package** (what the `npm audit` summary prints) | **2** — 1 critical (`next`), 1 high (`postcss`) | **0** |
| **Per advisory** (sum of `via[]`) | **27** — 2 critical · 10 high · 13 moderate · 2 low | **0** |

`next` alone carried 23 advisories, `postcss` 4, every one of them fixed only in
`>= 15.5.x`. That was the migration argument and the migration consumed it. The
two paragraphs below are kept as the record of why the two `critical` entries were
accepted while 14.2.35 was still in production — **not as live findings**.

The two `critical` entries, verbatim from the pre-migration `npm audit --json`,
both **were assessed as not applicable to this deployment** (historical record):

| npm `source` | GHSA | Range | Why it does not apply here |
| --- | --- | --- | --- |
| 1193677 | `GHSA-p293-qw3h-jr36` (CVE-2026-75604) | `>=13.4.0 <15.5.24` | Requires Pages Router **and** App Router on a Windows filesystem. Verified: no `pages/` or `src/pages/` exists — App Router only. Vercel runs Linux |
| 1193733 | `GHSA-2xp9-vwfh-vxw4` | `>=10.0.0 <15.5.24` | Requires the Image Optimization API to decode an attacker-supplied AVIF. Zero `next/image` in `src/`, no `images.remotePatterns`, and Vercel disabled AVIF optimisation across its managed service |

Both `source` ids sit far above the rest of the feed (1112593–1139510),
consistent with ingestion after the 2026-08-25 release. If a future audit shows
them missing, that is a feed-ingestion difference, not a fix. |

**Install note:** `npm install` on npm 10.x crashes with
`Cannot read properties of null (reading 'edgesOut')` while resolving vitest's
optional peers — an arborist bug, reproducible in an empty project. Use
`npx npm@12` to change dependencies. `npm ci` on npm 10 works normally against
the committed lockfile — re-verified on 2026-09-10 against the npm 12 lockfile
produced by the Next 16 migration: **196 packages on Linux / npm 10.9.7, 197 on
Jean's macOS / npm 11.12.1**, clean in both. The extra package is `fsevents`, a
macOS-only optional dependency — it also makes the blocked-scripts warning list
**two** packages there instead of one.

**Jean's npm is 11.12.1, not 10.9.7** (measured 2026-09-10). Earlier revisions of
this document said 10.9.7 and that is now stale. The arborist `edgesOut` crash was
only ever reproduced on 10.x; **it was not re-tested on 11.x**, so the rule stands
unchanged out of caution: use `npx npm@12` for any dependency change. `npm ci` on
11.12.1 works normally, verified in 5 s against this lockfile.

**npm 12 blocks install scripts by default.** The install prints
`1 package had install scripts blocked ... esbuild@0.28.2 (postinstall)`. This is
expected noise and **must not be "fixed"** with an `allowScripts` entry: vitest
works regardless, because the esbuild binary arrives through the
`@esbuild/linux-x64`-style optional dependency, not through the postinstall.
Verified: full suite green on an npm 12 install with the script blocked.

### Security headers — corrected
The previous version of this document claimed `vercel.json` carried a CSP. It
does not. What `vercel.json` actually defines, verified line by line:

- `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` ✅
- `X-Frame-Options: DENY` ✅
- `X-Content-Type-Options: nosniff` ✅
- `Referrer-Policy: strict-origin-when-cross-origin` ✅
- `Permissions-Policy: camera=(), microphone=(), geolocation=()` ✅
- `Content-Security-Policy-Report-Only` ✅ **added in chat 6b (phase 1)** —
  `vercel.json` only, never `next.config.js`, never `middleware.ts`. One CSP
  header, not two.

```
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self'
'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src
'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors
'none'; upgrade-insecure-requests
```

- `Content-Security-Policy` (enforcing) ❌ **still absent, deliberately.**
  Phase 2 flips the key once a report-only window comes back clean. **Do not
  flip it without that confirmation.**

All six headers hang off the single existing rule, `"source": "/(.*)"`. That
pattern covers **every** path including `/login`, which is why the policy lives
in `vercel.json` and not in `middleware.ts`: `middleware.ts:84`'s matcher
**excludes `/login`**, the one public page that handles credentials.

`X-Frame-Options: DENY` is **kept alongside** `frame-ancestors 'none'`.
`frame-ancestors` supersedes it in modern browsers, but both deny, there is no
possible conflict, and removing it is pure risk for no gain. Deliberate
redundancy.

**Why not a nonce, measured rather than assumed.** A nonce policy was built and
served on commit `2f29a24`. The response header carried the nonce correctly, but
the prerendered HTML of the `○` pages did not:

| Route | Type | Nonce in header | Nonce in HTML | Inline `<script>` **without** nonce |
| --- | --- | --- | --- | --- |
| `/settings/credentials` | `○` | present | **absent** | **5** |
| `/settings/profile` | `ƒ` | present | present | 0 |
| `/login` | `ƒ` | present | present | 0 |

Static pages are prerendered at build time into a fixed file; a per-request
nonce matches nothing in them. Under `script-src 'self' 'nonce-…'
'strict-dynamic'` those 5 scripts are blocked: CSS loads, hydration never runs.
**All 4 `○` pages die, including `/`, the dashboard.** Build stays green, 637
tests stay green, `next build` still prints them as `○`. CSP2 ignores
`'unsafe-inline'` whenever a nonce is present, so there is no fallback. Making
them dynamic would work but reverts DP2 and costs the prerender. Rejected.

**`global-error.tsx` — finding closed, REFUTED.** Earlier revisions warned that
its 8 inline `style` attributes would be blocked by `style-src`. Measured by
forcing a root-layout throw: Next 14.2.35 serves `<html id="__next_error__">`
with an **empty `<body>`** and a `chunks/app/global-error-*.js` tag. Zero
`style="` attributes in the HTML. The screen is rendered **client-side only**,
and React applies `style={{}}` via CSSOM, which CSP does not govern. Control
that validates the measurement: an ordinary page with `style={{color:"#0052CC"}}`
**does** serialise to `style="color:#0052CC;padding:16px"`, so React's SSR
serialiser behaves as expected — `global-error` simply never reaches it.

The risk moves rather than disappearing, and it moves to a worse place: that
`<body>` is empty, so the error screen depends entirely on its scripts running.
A wrong `script-src` turns it into **a blank page on top of a 500**. The
directive to be careful with is `script-src`, not `style-src`.

**`'unsafe-eval'` is deliberately absent.** All 24 production chunks were
grepped for `eval(` and `new Function(` — zero hits. React needs `'unsafe-eval'`
in development only, and `vercel.json` does not apply to `next dev`. To be
confirmed in the report-only window, not assumed.

### CVE-2026-44581 — accepted risk, with reasoning
`GHSA-ffhc-5mcf-pf4q`, npm `source` 1118944, moderate, CVSS **4.7**
(`AC:H`/`UI:R`), EPSS ~13th percentile. Range `>=13.4.0 <15.5.16`; **14.2.35 is
inside it and its branch never received the patch.**

Next.js reads the **request** header `Content-Security-Policy`, extracts the
`nonce-` token and reflects it into its own `<script>` tags. `getScriptNonceFromHeader`
rejects `&`, `<`, `>` but **not** `"`, and the Flight sink writes
`<script nonce=${JSON.stringify(nonce)}>` — `\` is not an HTML escape, so the
attribute breaks out. **Applications do not opt in: the forwarding is
unconditional.**

Reproduced on `2f29a24` against a local production build:

```
GET /login   Content-Security-Policy: script-src 'nonce-x"src=data:text/javascript,alert(1)//'
→ <script nonce="x\"src=data:text/javascript,alert(1)//">self.__next_f.push(...)
   5 occurrences per response; same on /settings/profile
```

**Accepted, not fixed.** The reasoning, recorded so a later session does not
relitigate it: reflected-only by itself, because browsers never send that header
on their own; escalation to stored XSS needs a shared cache keyed without the
CSP header, and **this deployment has none** — the 4 `○` pages are served as
prerendered files and the `ƒ` pages carry no `s-maxage`.

Two mitigations were considered and **both rejected**:
- A static CSP does **not** help. `vercel.json` writes a *response* header; the
  bug reads the *request* header.
- `routes[].transforms` with `request.headers` / `delete` in `vercel.json` would
  strip it at the CDN and would reach `/login`. Rejected: it is a CDN-layer
  change **invisible to all three gates**, introduced in the very session that
  was isolated because such changes exist, to mitigate a 4.7 that needs a cache
  that was measured not to exist.

**The correct framing is not one CVE.** Thirteen advisories were published on
6–7 May 2026 and 14.2.35 received none of them, because it is EOL. This finding
does not change the design of chat 6b; it changes the **priority of the
migration**, which is now the immediate next session.

### Roadmap phases 1-6
All shipped. That is not the same as "ready for production": the blockers below
are operational and credential-related, not feature gaps.

### Resolved — anti-double-emission session
- **Emission claims.** `invoice_claims` table + `src/services/invoiceClaims.ts`.
  An atomic `INSERT ... ON CONFLICT ... RETURNING` claim is taken *before* the
  Siigo call, so a second device never reaches Siigo. States: `pending`,
  `emitted`, `unknown`, `annulled`.
- **Reconciliation.** `src/services/invoiceReconciliation.ts`. After an
  ambiguous failure (5xx, timeout) the app embeds a marker in `observations`,
  asks Siigo whether the document exists, and retries with a fresh idempotency
  key only when absence is confirmed. Motivated by a measured ~10% HTTP 500
  rate on the Siigo sandbox.
- **Amounts.** Invoice lines come from Provet `invoicerow.sum_total`, never
  from `quantity × price` (measured: the latter was wrong in 19 of 33 sampled
  consultations).
- **Itemised VAT.** `items.taxes` is sent with the mapped product's tax ids
  alongside `taxed_price`; Siigo applies no tax unless explicitly told to.
- **`items` XOR.** Exactly one of `price` or `taxed_price` per line, enforced
  in the schema.
- **Date window.** `modified__gte` is applied only to `/consultation`, never to
  child resources.
- **Admin endpoint.** `GET`/`DELETE /api/invoice-claims`, guarded by
  `ADMIN_ONLY_PREFIXES` in `middleware.ts`.
- **No `UNIQUE` on `invoices.consultation_id`.** Deliberate: the annulment flow
  stores the credit note as a second row under the same `consultation_id`.

### Resolved — structural quality session (this one)
- **Schema test coverage.** New `src/schemas/siigo.test.ts` and
  `src/schemas/provet.test.ts` cover the `stamp` flattening transform, the
  `price`/`taxed_price` XOR rule, decimal bounds, the `observations` 500-char
  limit, optional product `taxes`, and the totals-reconciliation `.refine()`
  (including measured float-drift cases).
- **`stamp` hardened to `.nullish()`.** Verified against the real Siigo
  sandbox: an unstamped invoice omits the `stamp` key entirely rather than
  sending `stamp: null`. Observed root keys: balance, cost_center, customer,
  date, document, id, items, mail, metadata, name, number, observations,
  payments, prefix, public_url, seller, total. `.optional()` already covered
  that; `.nullish()` also covers a null, which costs nothing and avoids the
  worst failure mode — a rejection here happens *after* a successful POST, and
  `POST /api/invoices` reads a post-emission validation failure as ambiguous,
  pinning the claim to `unknown` and wedging a consultation whose invoice
  exists.
- **The stamped `stamp` shape is UNVERIFIED.** No populated `stamp` carrying a
  CUFE has ever been observed on this project. A POST with `stamp.send: true`
  was refused with `{"Code":"document_settings","Message":"The send cannot be
  used, you must verify the document settings","Params":["stamp.send"]}`. The
  `cufe` / `cude` / `status` / `observations` / `errors` fields are modelled
  from Siigo's documentation. Re-verify against a real stamped document.
- **CORRECTED (2026-09-07) — the sandbox is NOT limited to non-electronic
  document types.** Earlier versions of this document, of the
  `siigoInvoiceRawResponseSchema` comment and of `siigo.test.ts` all stated
  that every sandbox document type is `electronic_type: "NoElectronic"` and
  that `stamp.send: true` was therefore impossible to test. **That was false.**
  Measured with a real `GET /v1/document-types`:

  ```
  FV:  72 ElectronicInvoice · 1 ContingencyInvoice · 1 ExportInvoice · 191 NoElectronic
  NC:  19 ElectronicCreditNote · 37 NoElectronic
  ```

  Most are `active: true`. What is known, and what is not:

  - **Confirmed:** electronic document types exist in the Siigo sandbox.
  - **Confirmed:** the sandbox is shared / multi-tenant, so those 74 include
    other companies' types. Existence does not prove this account may emit
    with them.
  - **Unresolved:** which of them, if any, belongs to this account. Suspicious
    candidate: `id=30640, code=312, "prueba fac elec"`, which is
    `NoElectronic`. If that is the mapped `documentTypeId`, the
    `document_settings` error is explained by pointing at a non-electronic
    type, not by a sandbox limitation.
  - **Supporting evidence:** Siigo documents `document_settings` as the generic
    "a parameter you sent is not configured on this voucher" error, listing
    seller-per-item, cost centre, automatic numbering, discounts and decimals
    as causes. It never mentions electronic type. Attributing the error to
    `NoElectronic` was an inference, not a reading.

  **Do not change any `documentTypeId` in the configuration on the strength of
  this.** Emitting against another tenant's document type would consume their
  consecutive number. The clean way to resolve it is to log into Siigo Nube on
  the web with the sandbox credentials and inspect this company's own
  catalogue, without other tenants' noise.
- **Phantom validation removed.** `POST /api/catalogs/sync` validated its
  response with `z.array(z.any())`. It now uses the real catalogue schemas, and
  a malformed catalogue returns **502 `invalid_payload`** rather than 400 —
  a bad catalogue is Siigo's fault, not the caller's.
- **`GET /api/emission-mode` aligned to fail-loudly.** It used to answer 200
  with the sandbox default on any read error. Because
  `useEmissionOptions.fetchServerMode` only discards a response when `!res.ok`,
  that 200 made every device overwrite a correct `production` with `sandbox`,
  and `stampSendFor("sandbox")` is false — real invoices would stop being
  stamped. Now: absent row → 200 default (genuinely unconfigured); corrupt row
  → 503 `config_corrupt`; read failure → 503 `storage_unavailable`.
  `settings/credentials/page.tsx` had already handled 503 since it was written.
- **`GET /api/catalog-mapping` fallback kept, and the reasoning written into
  the file.** It already returns 503 (not a silent 200), the UI warns and
  degrades to a local copy, PUT keeps optimistic concurrency, and a degraded
  mapping cannot produce a wrong invoice — it throws
  `MissingEmissionSettingError` / `UnmappedPaymentMethodError` instead.
- **Non-idempotent sanitised text fields.** Twelve schema fields were written
  as `z.string().trim().min(1).transform(sanitizeText)`. `.min(1)` runs BEFORE
  the transform, so an input made only of quotes or control characters passed
  the length check and came out as `""` — a value the same schema then
  rejected. Two consequences: re-validating an already-parsed value failed on
  data that had just been accepted, and an empty `items.description` or
  `customer.name` could reach a legal DIAN document unremarked. All twelve now
  use the `sanitizedText()` helper in `src/schemas/provet.ts`, which re-checks
  the bound after sanitising. Parsing is idempotent across every catalogue
  schema (verified) and blank-after-sanitising records are rejected at source.
- **Admin UI for stuck claims.** `src/components/InvoiceClaimsPanel.tsx` plus
  the pure `src/mappers/invoiceClaimsAdmin.ts`, mounted on `/settings` for
  admins. Lists open claims, releases one with explicit confirmation, and
  surfaces the 409 `claim_emitted` refusal without offering to force it.
  Replaces hand-written SQL against production, which bypassed that refusal and
  caused a real incident.

### Resolved — dead code and duplication session (2026-09-07)

**Gates after this session:** `tsc --noEmit` clean · **569 passed (569)** across
**40 files** · `next build` clean. Test count moved 565 -> 569: nothing was
deleted, four regression tests were added (see C6 below).

- **C1 — seven confirmed-dead exports removed.** Each verified with `ts-prune`
  plus a `grep -rn` per symbol before deletion; the full suite passed unchanged
  afterwards, which is the proof none was load-bearing.

  | Removed | File |
  | --- | --- |
  | `consultationWebhookSchema` | `src/schemas/provet.ts` |
  | `ConsultationWebhook` (type) | `src/schemas/provet.ts` |
  | `ConsultationItem` (type) | `src/schemas/provet.ts` |
  | `siigoTaxEnum` | `src/schemas/siigo.ts` |
  | `SiigoCreditNoteItem` (type) | `src/mappers/creditNote.ts` |
  | `SiigoCreditNotePayment` (type) | `src/mappers/creditNote.ts` |
  | `mockConsultationWebhook` | `src/mocks/provet.ts` |
  | `mockSiigoErrors` | `src/mocks/siigo.ts` |

- **C1 — three exports were wrongly listed as dead and were KEPT.**
  `clientSchema`, `patientSchema` and `consultationItemSchema` are alive.
  `ts-prune` reports them as `(used in module)` because `provet.ts` consumes
  them on its own `export type X = z.infer<typeof xSchema>` lines: `clientSchema`
  and `patientSchema` feed the `Client` / `Patient` types imported by
  `provetToSiigo.ts`, `consultationQueue.ts` and `customerNormalizer.ts`, and
  `consultationItemSchema` is used by `consultationSchema:107`. Any future dead
  code scan on this repo must account for that indirection.

- **`src/mocks/` is NOT test-only.** Four production files import it:
  `src/app/page.tsx`, `src/hooks/useConsultationQueue.ts`,
  `src/hooks/useEmissionOptions.ts` and `src/app/settings/mapping/page.tsx`
  pull `mockClients` / `mockConsultations` / `mockPatients` /
  `mockSiigoProducts` / `mockSiigoPaymentTypes` as seed state. Deleting that
  directory would break the build, not just the tests.

- **Orphaned exports reported, deliberately NOT removed.** `ts-prune` also
  flags these; they go to a later session with their own verification, since
  they may be `(used in module)` cases like the three above:
  `SiigoDocumentType`, `SiigoContact`, `SiigoInvoiceItem`, `SiigoPayment`
  (`src/schemas/siigo.ts:245-253`), `SessionPayload` (`src/services/auth.ts`),
  `VersionConflictError` (`src/services/db.ts`). Add `SiigoError`
  (`src/schemas/siigo.ts`), newly orphaned by the removal of `mockSiigoErrors`.

- **C2 — `provet.ts` and `provetApi.ts` are NOT duplicate schema families.**
  Earlier framing called them duplicates modelling the same Provet entities.
  They sit at different layers:

  | `src/schemas/provetApi.ts` | `src/schemas/provet.ts` |
  | --- | --- |
  | Transport contract — validates raw Provet JSON | Internal domain model |
  | Live at runtime | Live as the source of `Client`, `Patient`, `Consultation` |

  `provetToSiigo.ts`, `consultationQueue.ts` and `catalogMapping.ts` are all
  typed against `provet.ts`. Deleting that family is not de-duplication, it is
  a rewrite of every mapper signature.

- **C2 — the live path does NOT validate totals reconciliation, and that is a
  deliberate open decision.** `provetApi.ts` contains zero `.refine()` /
  `.superRefine()`. The only integrity rule, `toCents(subtotal + tax_total) ===
  toCents(total)`, lives on `consultationSchema:116` in the domain model.
  Moving it to `provetConsultationRawSchema` was **considered and rejected**:

  1. `total`, `total_vat` and `total_with_vat` all carry `.default(0)`, so a
     response omitting them satisfies the rule vacuously — the same phantom
     validation removed as B2 last session.
  2. The reconciliation the evidence actually supports is
     `sum(invoicerow.sum_total) === invoice.total_with_vat` (see the comment at
     `provetApi.ts:113-124`), not the intra-header relation.
  3. It would turn an invisible rounding drift into a hard emission block in
     production, with the drift never having been measured.

  With production already blocked on credentials, adding something that can
  prevent invoicing is risk without upside. **The correct move, once real data
  exists to calibrate it, is option 2: a `sum(sum_total)` rule.**
  `consultationSchema` and its tests are kept intact meanwhile.

- **C4 — broken references in `.clinerules` fixed.** §1 pointed at
  `02_AGENT_WORKFLOW_RULES.md`; the real file was `2_AGENT_WORKFLOW_RULES.md`,
  without the zero (today `docs/proyecto/AGENT_WORKFLOW_RULES.md`). §1 also told agents to read a `Next Pending Task` block that
  no longer exists as live state — it now points at `## Current State`. The
  `Next Pending Task` lines below the separator are append-only changelog
  entries. `docs/proyecto/PROJECT_REQUIREMENTS.md` and `docs/proyecto/UI_UX_DESIGN_SPEC.md` were
  already correct.

- **C5 — the 150-line rule: analysis only, nothing refactored.**
  `docs/proyecto/AGENT_WORKFLOW_RULES.md` §2 caps every file under `/src` at 150 lines.
  **25 non-test files violate it**, not the nine previously believed (17 under
  the narrower `/services`, `/mappers`, `/components` scope `.claude/CLAUDE.md` uses —
  the two documents disagree on scope, which is itself worth resolving).
  Largest: `app/page.tsx` 361, `app/settings/mapping/page.tsx` 351,
  `services/errorTranslator.ts` 282, `schemas/siigo.ts` 255,
  `hooks/useConsultationQueue.ts` 233, `services/invoiceClaims.ts` 230,
  `components/InvoiceClaimsPanel.tsx` 230.

  **Recommendation: do not raise the number — replace the rule.** A line count
  is a proxy for nothing. `errorTranslator.ts` is long because it is a lookup
  table of Siigo error codes to Spanish messages; splitting it into three
  94-line files adds two imports and an indirection to read the same data.
  `schemas/siigo.ts` is a flat Zod declaration. Conversely the two files where
  size does signal a real problem — `app/page.tsx`, which orchestrates queue,
  emission, credit notes, history and downloads in one component — have a
  responsibility problem, not a length problem. And `invoiceClaims.ts` is the
  anti-double-emission guard: the last file to touch for cosmetics.

  A rule that 100% of the codebase ignores is not a rule, it is noise that
  teaches the next agent to distrust the rest of the document. The replacement
  already exists in §2 as "Strict Layer Decoupling" (components never perform
  raw mapping or HTTP), and that one *is* being honoured. **Decision on whether
  to amend `docs/proyecto/AGENT_WORKFLOW_RULES.md` is the owner's; the file was not
  modified.**

- **C6 — the timezone-dependent test is fixed, and so is the same bug in
  production display code.**
  - Root cause: `src/mappers/provetToSiigo.test.ts:44` derived its expected
    invoice date from `new Date().toISOString().slice(0, 10)` (UTC) while
    `provetToSiigo.ts:17` correctly uses `America/Bogota`. The suite therefore
    failed every night between ~19:00 and midnight COT, making the project's
    verification gate unreliable for a third of the day.
  - The assertion no longer compares two live clocks. Two deterministic
    regression tests freeze the clock with `vi.setSystemTime`, one at
    `2026-09-08T01:43Z` (20:43 COT, the reported failure) and one mid-morning.
    An expected value computed the same way production computes it would agree
    with itself in any timezone and prove nothing.
  - `TZ` was **not** pinned in `vitest.config.ts`: that would hide the problem
    and decouple the test environment from production.
  - **Second occurrence found and fixed:** `src/mappers/consultationQueue.ts:42`
    `formatDate` used `toISOString().slice(0, 10)` — production code, UTC. A
    consultation created at 21:00 COT was displayed to reception under the next
    day's date. Same bug, same day boundary, on the presentation path instead of
    the emission path, and explicitly prohibited by the project's date rule.
    Verified safe before changing: `tableSort.ts:30` orders on `Date.getTime()`
    and `filterInvoiceHistory` never reads a date, so no filter, sort or
    comparison depends on the rendered string — it is display-only.
  - No other time-dependent patterns remain. `invoiceReconciliation.ts:69-71`
    already uses `America/Bogota`; the remaining `new Date()` calls in tests are
    opaque values whose date representation is never asserted.
  - Verified across four timezones, all **569 passed**: `America/Bogota`,
    `UTC`, `Asia/Tokyo` and `Pacific/Kiritimati` (UTC+14, the extreme case).

- **C7 — the false sandbox claim was corrected in four places, not three.** The
  prompt listed the `siigoInvoiceRawResponseSchema` comment, `docs/PROJECT_STATE.md`
  and `docs/apis/EVIDENCIA_APIS.md`. `docs/apis/EVIDENCIA_APIS.md` **does not exist in this repo**
  (it is maintained outside it and must be corrected there separately). Two
  further copies were found and fixed: `src/schemas/siigo.test.ts:45-52` and the
  "Open items" entry below, which recorded the same falsehood in different
  words. Detail of the correction is in the `stamp` entry above.

### Resolved — dependencies and session model session (2026-09-07, chat 4)

**Gates after this session:** `tsc --noEmit` clean · **569 passed (569)** across
**40 files**, verified under `America/Bogota`, `UTC`, `Asia/Tokyo` and
`Pacific/Kiritimati` · `next build` clean (10/10 pages). Test count unchanged:
this session touched no source file.

- **A7 — `vitest` 2.1.9 -> 4.1.11 (pinned exact). Five advisories closed with
  one update.** The whole vulnerable dev subtree hung off a single root:
  `tsx` already carried the patched `esbuild@0.28.2`, and the vulnerable
  `esbuild@0.21.5` reached the tree only through `vite@5.4.21`, which reached it
  only through `vitest@2.1.9`. `vitest@4.1.11` pulls `vite@8.2.2`, which does
  not depend on `esbuild` at all (rolldown/oxc), so `esbuild`, `vite`,
  `vite-node`, `@vitest/mocker` and `vitest` all left the tree together.
  `npm audit` went from 7 vulnerabilities (3 moderate, 3 high, 1 critical) to
  **2 high**, both `next` and both unfixable without migrating Next.

  Lockfile diff reviewed entry by entry: 38 added, 61 removed, 15 changed, all
  inside the vitest/vite subtree. The 61 removals are `@esbuild/*` and
  `@rollup/*` platform binaries plus chai internals and `vite-node`. **Nothing
  touching `next`, `react`, `postcss`, `typescript`, `tsx` or `@types/*` for the
  project moved.**

  `vi.hoisted()` and `vi.setSystemTime` both survive the 2.x -> 4.x jump; the
  chat-3 timezone regression tests still pass in all four zones.

  **`vitest@5.0.0` was deliberately NOT taken.** It was published 2026-09-03,
  four days before this session. 4.1.11 (2026-08-18) is the last of a mature
  line and already clears every advisory.

- **A7 — an npm 10 bug blocks the install, and it is not this repo's lockfile.**
  `npm install --save-exact --save-dev vitest@4.1.11` fails on npm 10.9.7 with
  `TypeError: Cannot read properties of null (reading 'edgesOut')` at
  `@npmcli/arborist/lib/arborist/build-ideal-tree.js:1289` (`#loadPeerSet`),
  while resolving vitest's optional peers. **Reproduced in an empty
  `npm init -y` project**, so it is an arborist bug, not lockfile corruption.

  Resolution: the lockfile was generated with `npx npm@12`. It comes out as
  `lockfileVersion: 3` — the same format as before — and **npm 10 installs it
  with plain `npm ci`, no flags, `found 0 vulnerabilities` in the dev tree.**
  `--legacy-peer-deps` was rejected as an alternative: it would have written a
  lockfile whose peer resolution no longer reflects the declared graph.
  Vercel is unaffected either way, since it installs from the resolved lockfile.

- **A7 — Next stays on 14.2.35. Confirmed there is nowhere to go inside 14.x.**
  `npm view next versions` gives 46 stable 14.x releases ending at **14.2.35
  (2025-12-11)**; the `next-14` dist-tag points there. Next 14 reached EOL on
  **2025-10-26**. Every `next` advisory in `npm audit` has its fix boundary in
  15.5.x or 16.x — **not one has a 14.x patch.**

- **A7 — CORRECTION: the May 2026 App Router middleware bypasses do NOT affect
  14.2.35.** Earlier framing in the session prompt held that this project's
  middleware-only authorization was "exactly the profile the May advisories
  describe as affected". Checked against the advisory ranges:

  | Advisory | Affected range | 14.2.35? |
  | --- | --- | --- |
  | `GHSA-267c-6grr-h53f` segment-prefetch (CVE-2026-44575) | `>=15.2.0 <15.5.16` · `>=16.0.0 <16.2.5` | no |
  | `GHSA-26hh-7cqf-hhc6` follow-up (Turbopack) | same | no |
  | `GHSA-492v-c6pp-mqqv` dynamic route param injection (CVE-2026-44574) | `>=15.4.0 <15.5.16` · `>=16.0.0 <16.2.5` | no |
  | `GHSA-36qx-fr4f-26g5` Pages Router + i18n (CVE-2026-44573) | `>=12.2.0 <15.5.16` | in range, but no Pages Router and no i18n here |

  The bugs were introduced in branches later than 14. The August 2026 criticals
  are likewise inapplicable: `GHSA-2xp9-vwfh-vxw4` (AVIF/libheif RCE) needs the
  Image Optimization API and this repo has **zero `next/image` usage and no
  `remotePatterns`**, plus Vercel disabled AVIF on its managed service;
  `CVE-2026-75604` needs a Windows host with Pages Router.

  **This lowers the urgency, not the obligation.** 14.x is EOL and will receive
  no patch for anything found from here on.

- **A7 — migration target is 16.3.4, not 15.5.25.** Next 15 is Maintenance LTS
  until **2026-10-21**, six weeks from this session. Migrating to 15 would buy
  weeks and then repeat the exercise.

- **A7 — nothing in the Next ecosystem is pinned to 14.** `eslint`,
  `eslint-config-next` and `@next/eslint-plugin-next` are **not installed at
  all** (which is why `npm run lint` is an alias of `tsc --noEmit`). The future
  migration carries no peripheral dependencies with it.

- **A7 — NOT ROUTE-REVALIDATED: no handler under `ADMIN_ONLY_PREFIXES` checks
  the role itself.** Verified by grepping every use of `verifySessionToken`,
  `SESSION_COOKIE_NAME` and `cookies()` across `src/`:

  | Path in `ADMIN_ONLY_PREFIXES` | Revalidates? | Evidence |
  | --- | --- | --- |
  | `/api/emission-mode` | no | no auth import; `GET`/`PUT` go straight to `getPool()` |
  | `/api/invoice-claims` | no | its own comment: "Admin-only enforcement lives in middleware.ts" |
  | `/settings/credentials` | no | `"use client"`, no server gate |
  | `/settings/mapping` | no | `"use client"`, no server gate |

  Wider than the admin surface: **none of the 12 route handlers under
  `src/app/api/` verifies a session at all.** A middleware bypass would not
  land on a second closed door — it reaches `POST /api/invoices` (real DIAN
  emission), `POST /api/credit-notes` and `DELETE /api/invoice-claims`
  unauthenticated. The one page that *does* revalidate — `/settings/page.tsx`,
  `payload.admin === true`, commented as defense-in-depth — is **not** in
  `ADMIN_ONLY_PREFIXES`. The correct pattern already exists in the repo; it was
  simply not applied where it matters. **Goes to the security session (chat 6);
  it is cheaper and more durable than the migration and does not depend on it.**

- **A7 — the swc lockfile patch error is unchanged, and its cause is now
  known.** The lockfile lists 8 of the 9 `@next/swc-*` platform packages at
  `node_modules/@next/…`; `swc-win32-x64-msvc` exists only nested under
  `node_modules/next/node_modules/`. Next 14.2's `patch-incorrect-lockfile.js`
  reads `.os` off the absent top-level entry, hence
  `TypeError: Cannot read properties of undefined (reading 'os')`. It is **not**
  a corrupt lockfile: `next@14.2.35` itself declares its swc binaries at
  `14.2.33`, because 14.2.34/35 shipped without bumping them. Non-blocking
  (`✓ Compiled successfully`, 10/10 pages), preexisting, unchanged by this
  session.

### Resolved — A6 session model: analysed, nothing implemented

- **CORRECTION: the plain-text password regression no longer exists in the
  code.** `src/services/auth.ts` at this commit reads `ADMIN_EMAIL` +
  `ADMIN_PASSWORD_HASH` and `EMPLOYEE_EMAIL` + `EMPLOYEE_PASSWORD_HASH`, hashes
  the submitted password with SHA-256/base64url and compares in constant time.
  **`ADMIN_PASSWORD` / `EMPLOYEE_PASSWORD` do not appear anywhere in `src/`.**
  The plain-text simplification recorded in the 2026-08-28 changelog entry below
  was reverted in `5d66830` ("Login page fixed", 2026-09-02). That entry is
  append-only and stays, but it no longer describes the code. **This item can
  come off the chat-6 scope.**

- **`.env.example` is not in the repo, and is gitignored.**
  `git check-ignore` confirms `.gitignore:8` (`.env*`) matches it. The canonical
  list of required environment variables is therefore unversioned, which is how
  the `ADMIN_PASSWORD` naming drifted through the documentation in the first
  place. Worth an explicit `!.env.example` negation.

- **No legal requirement was found for per-person traceability.** Resolución
  000165 de 2023 and the technical annex v1.9 place the obligation on the
  *obligado a facturar electrónicamente* — the clinic, identified by NIT in
  `AccountingSupplierParty`. The traceability the regulation demands is
  document-level: signed XML, CUFE, `ApplicationResponse`, RADIAN events,
  authorised numbering range. **No UBL field identifies the natural person who
  operated the software.** Siigo's `seller` is a Siigo Nube registered user id,
  and here it is a single global `catalog_mapping.seller_id` chosen once by the
  admin — the same value on every invoice regardless of who pressed emit. It
  satisfies Siigo's schema requirement; it says nothing about the operator.

- **The schema stores no operator identity, not even the role.** `invoices`
  (11 columns) and `invoice_claims` (7 columns) carry no `emitted_by`,
  `user_email` or `role`. `login_rate_limits.email_hash` exists for throttling,
  not audit.

- **Recommendation: do not build individual accounts, and do not add device/IP
  fingerprinting.** With 2-3 fixed receptionists on clinic-owned devices,
  rotating a shared password when someone leaves is a two-minute operation.
  Fingerprinting is disproportionate here and has a real failure mode: a dynamic
  ISP address or a PC changing network would drop a legitimate session
  mid-emission. **What is worth doing instead is one column** —
  `invoices.emitted_by`, fed from the JWT `email` claim, which already exists in
  `SessionPayload` and already distinguishes the two accounts. It gives the
  owner "the admin account did this, the reception account did that" for
  disputes and incident review at near-zero cost, and does not require a user
  table, password management or onboarding flow. **Not implemented — awaiting
  the owner's decision.**

### Resolved — emission-mode gate session (2026-09-08)

**Gates after this session:** `tsc --noEmit` clean · **593 passed (593)** across
**42 files** (569 -> 593, +24, nothing deleted) · `next build` clean 10/10.

- **D-0 (found while auditing, more serious than the finding this session was
  scoped to). `GET /api/emission-mode` was unreachable by the employee role.**
  `middleware.ts` matched `ADMIN_ONLY_PREFIXES` by path prefix only, not by
  method, so an employee session got **403 on every dashboard load**.
  `fetchServerMode` returns null on `!res.ok`, `setMode` was therefore never
  called, and the client fell back to its `"sandbox"` default —
  `stampSendFor("sandbox")` is false, so **every invoice emitted from a
  reception-only device was never stamped at the DIAN**. This was not the 503
  edge case the session was scoped to: it was the permanent everyday state of
  the role that actually invoices. Verified empirically by executing the real
  middleware against signed `NextRequest`s before and after.

  Fix: the admin list is now `ADMIN_ONLY_RULES`, with an optional per-route
  `sessionOnlyMethods` whitelist. `/api/emission-mode` exempts **GET only**;
  `PUT` (which flips the account into DIAN production stamping) stays
  admin-only, as do `/settings/credentials`, `/settings/mapping` and
  `/api/invoice-claims` on every method. The whitelist shape fails closed: an
  unforeseen verb still requires admin. Enforcement stayed in `middleware.ts`
  rather than moving into the handler, because that handler has no
  authentication of its own (chat 6a, D0) and a hand-rolled guard there would
  have opened a window on the production-stamping PUT.

  `src/middleware.test.ts` is new — the repo had **no middleware tests at all**.
  9 tests: employee GET 200 / PUT 403 / POST-DELETE-PATCH 403, admin GET+PUT
  200, no session 401, `/api/invoice-claims` and `/settings/*` still blocked to
  employees, unauthenticated page redirect to `/login`.

  Exposing that GET to an authenticated employee is safe: `credentialsConfigSchema`
  is `{ mode, configured: Record<string, boolean>, updatedAt }`, the handler
  selects only `mode, configured, updated_at`, and `credentials_config` has no
  secret column. A non-boolean in `configured` fails the parse and yields 503
  `config_corrupt` rather than leaking.

- **`isModeReady` split into "finished loading" and "server confirmed".** New
  pure `src/mappers/emissionModeState.ts`:
  - `parseCachedMode(raw)` returns a **discriminated** `CachedModeRead`
    (`cache` / `absent` / `corrupt` / `ssr`). The old `readMode()` answered the
    string `"sandbox"` for SSR, an absent key, a corrupt blob **and** a
    genuinely stored sandbox — four situations the caller could not tell apart,
    three of which were defaults. The asymmetry below is only sound because
    this distinction now exists.
  - `resolveEmissionGate({ settled, serverMode, cached })` returns
    `{ mode, modeConfirmed, canEmit, reason }`. `modeConfirmed` is true only
    when the server answered in this session.
  - `EMISSION_GATE_MESSAGES` holds the Spanish copy; the UI renders it and maps
    nothing.

- **The gate is deliberately asymmetric, and this is the reasoning.** A wrongly
  assumed `sandbox` emits `stamp.send: false`: the invoice looks successful, is
  never stamped, has no legal validity, and per Siigo's own `invalid_document`
  rule an electronic invoice that was never sent to the DIAN **cannot be
  annulled with a credit note** until it is. Silent and expensive. A wrongly
  assumed `production` emits `stamp.send: true` against an account not
  configured for it, which Siigo refuses with `document_settings` before any
  document exists. Loud and free. So: server unreachable + cached `sandbox`
  → **block**; server unreachable + cached `production` → **allow with a visible
  warning**; no usable cache → **block**. Blocking both would stop a clinic
  invoicing to prevent the cheaper of the two failures.

- **Retry now exists.** There was no refresh path before — the `useEffect` ran
  once with `[]` and the only other listener reacted to `storage` events, which
  never re-query the server. `useEmissionOptions` exposes `refreshMode()`,
  wired to a "Reintentar" button in the blocked banner.

- **The gate disables the button.** `modeNotReady` never disabled anything: it
  produced a message *after* the click (`page.tsx:295`), and its text
  ("Intente de nuevo en un momento") could never appear in the 503 case because
  `isModeReady` was already permanently true. `gate.canEmit` is now part of
  `canSubmit` in `QuickEditDrawer`, so the button is genuinely disabled, with
  the reason shown inline. The in-handler check is kept as defense in depth.

- **Credit notes de-coupled from the mode.** `page.tsx:216` used to block
  annulment on `modeNotReady`. That was a false coupling: `creditNote.ts:148`
  sets `stamp: { send: true }` unconditionally (DIAN Resolución 000042),
  `toCreditNotePayload` overwrites the original payload's `stamp` entirely
  rather than inheriting it, and the Siigo base URL comes from
  `siigoAuth.ts:37-38` on the server, not from the client mode. The client
  `mode` affects **only** `stamp.send` on invoices
  (`provetToSiigo.ts:108,160`). The block was stopping a legally required
  annulment for a reason that does not apply to it, and was removed.

- **`useEmissionOptions` split to stay under the file cap.** Browser-storage and
  network access moved verbatim to `src/hooks/emissionOptionsStorage.ts`
  (149 -> 119 + 107). Behaviour is unchanged, including the storage-event path:
  a cross-tab write to `fact_vet.credentialsConfig` re-reads the cache and drops
  the server confirmation, which reproduces the old `setMode(readMode())`
  exactly while correctly reporting the value as unconfirmed. `mode` is now
  derived rather than held in its own state; the four transitions were checked
  for equivalence one by one.

- **`src/mocks/` untouched.** `emissionOptionsStorage.ts` still imports
  `mockSiigoProducts` as seed state, as the hook did.

- **Mutation checks (each new test proven non-decorative).**

  | Mutation | Killed by |
  | --- | --- |
  | Guard ignores the HTTP method (original bug) | employee GET 200 |
  | `PUT` added to the session-only whitelist | employee PUT 403 |
  | Generalised to "any GET is free" | invoice-claims GET + settings GET |
  | `parseCachedMode` treats an absent key as cached sandbox | absent-key test |
  | `resolveEmissionGate` trusts a cached sandbox | cached-sandbox block test |
  | Unconfirmed state reported as confirmed | 4 tests |

- **Untested without jsdom, and left as debt.** That the button renders
  disabled, that `EmissionModeBanner` renders, that the retry button calls
  `refreshMode`, and the hook's `useEffect` sequencing. All are covered by
  `tsc` only. Every decidable rule lives in the pure mapper and is tested.

- **Not done, deliberately.** `vitest.config.ts` -> `.mts` was dropped from this
  session: line 7 uses `__dirname`, so the rename alone would break the `@`
  alias and every one of the 42 test files. It needs
  `fileURLToPath(new URL("./src", import.meta.url))` and a path-resolution
  re-verification — its own session.

### Resolved — route handler authorization session (2026-09-08, chat 6a)

**D0 — session guards on every route handler (defense in depth).**
Authorization lived *only* in `middleware.ts`. Next.js CVE-2025-29927 showed a
middleware check can be skipped with a single HTTP header, and in this system
the route behind it is `POST /api/invoices`, which stamps a legally binding DIAN
document — a bypass is not a data leak, it is a fraudulent invoice.

Two layers, following the `emissionModeState.ts` precedent:

| File | Role | Lines |
| --- | --- | --- |
| `src/mappers/routeAuthz.ts` | Pure mapper. Decides. No I/O, no `next/server`. | 80 |
| `src/services/routeGuard.ts` | `requireSession` / `requireAdmin` over `NextRequest`. | 66 |
| `src/test/sessionRequest.ts` | Shared fixture. Imports nothing from `vitest`. | 115 |

- All **13** handlers under `src/app/api/` now carry a guard. Before: zero. The
  count is 13, not the 12 recorded in earlier notes.
- `middleware.ts` keeps **all** routing policy (`ADMIN_ONLY_RULES`,
  `requiresAdmin`). The guard does **not** re-derive it: it inspects neither the
  path nor the method. Two tests in `routeGuard.test.ts` pin that.
- Constants-only refactor of `middleware.ts`: the literals `"Sesión requerida."`
  and `"Se requiere rol de administrador."` moved into the mapper. Its 9 tests
  pass **without being edited**.
- Handler signatures went from `req: Request` to `req: NextRequest`, so
  `req.cookies.get(...)` is reused instead of hand-parsing the `Cookie` header.
- `/api/health` gained `export const dynamic = "force-dynamic"`; the 13 handlers
  are now homogeneous. This is what moved the build from 10/10 to 9/9.

**Risk the previous test net could not see.** `middleware.test.ts` never
executes the handlers, so mistakenly applying `requireAdmin` to
`GET /api/emission-mode` would have left all 9 of its tests green while every
reception device fell back to the `sandbox` default and emitted invoices that
are never stamped at the DIAN. Both sides of the asymmetry are now asserted from
`emission-mode/route.test.ts`: employee `GET` → 200, employee `PUT` → 403, plus
a check that the refused `PUT` never touches the database.

**Mutation testing** on `routeAuthz.ts` — 4 mutants, 4 killed: session/role
order inverted (2 failures), role gate neutralised (3), shared literal drifted
(4), `status` leaked into the body (5). Note that the literal drift does **not**
break `middleware.test.ts`, whose asserts use
`toMatchObject({ error: { code } })` and never pin the message; the middleware's
message is pinned solely by the mapper test.

**D5 — credit note `description` sanitisation.** Two earlier premises were wrong.
Siigo *does* publish an `invalid_description` error whose character class
excludes the apostrophe and control characters. And the risk was *not*
theoretical: `POST /api/credit-notes` parses `siigoCreditNoteSchema` straight off
the client-supplied request body, so the payload need not come from
`buildCreditNote` and its already-sanitised invoice.
`siigoCreditNoteItemSchema.description` moved from `z.string().trim().min(1)` to
`sanitizedText({ max: 200 })`, in parity with `siigoInvoiceItemSchema`. The
published regex was **not** translated into Zod: it arrives HTML-escaped and
with an ambiguous `@-\\` range.

**D7 — `Idempotency-Key`.** `generateIdempotencyKey()` already stripped hyphens;
the defect was in validation, which accepted `/^[A-Za-z0-9-]+$/`. Worse than
first recorded: `POST /api/invoices` and `POST /api/credit-notes` accept a
client-supplied `X-Idempotency-Key` header, so a hyphenated key reached Siigo and
was rejected — and a Siigo 5xx consumes the key permanently. Hardened to
`/^[A-Za-z0-9]+$/`, keeping the **30**-character bound (Siigo's docs contradict
themselves: 30 on the Idempotency page, 32 in `invalid_idempotency-key`). **Two
existing tests encoded the defect** (`"RETRY-KEY-99"`, `"NC-RETRY-1"`) and were
corrected.

**D6 — `.env.example`.** Created with the **22** variables the code actually
reads, obtained by `grep -rhoE "process\.env\.[A-Z0-9_]+" src/ scripts/ | sort -u`,
not from memory. `NODE_ENV` deliberately excluded: Next.js sets it and declaring
it breaks the build. `.gitignore:8` held `.env*`, which would have swallowed the
template silently — an `!.env.example` negation was added with a comment.
`BLOB_READ_WRITE_TOKEN` is marked legacy: only `scripts/migrate-blob-to-postgres.ts`
uses it.

**Minor fixes.** `settings/page.tsx:54` named `ADMIN_ONLY_PREFIXES`, a symbol
that has not existed since chat 5; corrected to `ADMIN_ONLY_RULES`. Stale
documentation naming a nonexistent symbol is precisely what caused a session
prompt to be mis-framed.

**Decision DP2 — `/settings/credentials` and `/settings/mapping` get no server
guard. Do not "fix" this.** They are `"use client"` components; guarding them
needs a server `layout.tsx` with `await cookies()`, which turns them from
`○ (Static)` to `ƒ (Dynamic)`. They render **no** sensitive server-side data —
everything they show comes from `/api/emission-mode`, `/api/catalog-mapping` and
`/api/credentials/health`, all of which *are* guarded. Middleware already
redirects an employee with 307 (`middleware.test.ts:84-90`), so the only way to
reach them is a middleware bypass, which yields an empty client shell. Paying
prerender to armour an empty shell does not pay off.

**`src/test/sessionRequest.ts` is a known `ts-prune` false positive.** Only
`*.test.ts` files consume it, so a production reachability scan reports it as
dead code. It is not. It is excluded from the suite by `vitest.config.ts`
(`include: ["src/**/*.test.ts"]`) and imports nothing from `vitest`, so it is
inert at build time.

**File-size cap breached, knowingly.** `src/mappers/creditNote.ts` is at **154**
lines against the 150 cap; it sat at exactly 150 before this session, so any
addition broke it. `src/services/siigoApi.ts` went from 193 to **205** and was
already over. Both are queued for a splitting session.

### Resolved — P4/A2 · T0: registro de respuestas y plan (2026-11-12)
- **Qué:** `docs/AUDIT_REPORT.md` §20.6 (K-P2 = sí; K-P4 sin decisión, default aprobado), §20.7 (S2 = 1 recibo por el total), §20.10 (nota: A2 son 11 microtareas, no 3), §20.12 (pendientes actualizados: K-P2 cerrado, S2 pendiente, plan aprobado). `docs/PLAN_A2_FACTURA_CREDITO.md`: estado T0 en la tabla de ejecución.
- **Código:** ninguno. Solo documentación; `src/` sin cambios.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 200 archivos ✔, 5.223 tests ✔ (135 `.pg` saltados) · `next build` ✔.
- **`wc -l`:** no aplica (sin archivos de código tocados).
- **Pendiente 👤:** SQL `docs/sql/SQL_P4_modo_pago.sql` lo corre Jean en Supabase antes del merge de T2; sonda S2 requiere su «sí».

### Resolved — P4/A2 · T1: payload de contado byte a byte (2026-11-12)
- **Qué:** `src/mappers/provetToSiigo.contado.golden.test.ts` (nuevo). Prueba de caracterización: `JSON.stringify` de `provetToSiigoInvoice` contra 4 literales capturados del código actual — consulta normal (CC, 2 líneas con IVA y descuento), obsequio (`price: 0` + `tax_base`), línea de fallback, NIT en producción (`stamp`/`mail` en `true`). Fixtures inline (no `src/mocks`); reloj fijo en `2026-11-12T02:30:00Z` ⇒ fecha Bogotá `2026-11-11`; catálogo de pagos con `due_date: false`, así H-6 se evalúa sin disparar.
- **Validación (sin RED, por diseño):** mutación manual del mapper (`due_date: date` en `payments[0]`) ⇒ 4/4 rojo; revertida, `provetToSiigo.ts` sin cambios en el diff. Los literales **no se editan** en T5/T6: si se ponen rojos, cambió el payload de contado.
- **Código de producción:** ninguno.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 201 archivos ✔ (7 saltados), 5.227 tests ✔ (135 `.pg` saltados) · `next build` ✔.
- **`wc -l` (§1.3 del plan):** sin cambios — `provetToSiigo.ts` 487, `catalogMapping.ts` 568, `invoiceHistory.ts` 470, `invoiceHistoryStore.ts` 390, `invoiceHistoryRead.ts` 239, `invoiceHistoryRepair.ts` 427, `invoiceClaims.ts` 696, `creditNoteClaims.ts` 544, `QuickEditDrawer.tsx` 588. El test nuevo está en 143 líneas (≤ 150).

### Resolved — P4/A2 · T2: configuración y migración (2026-11-12)
- **Qué:** `docs/sql/SQL_P4_modo_pago.sql` (nuevo; una transacción, `lock_timeout`): `catalog_mapping.invoice_payment_mode text NOT NULL DEFAULT 'contado'` + `credit_payment_type_id integer NULL`, con sus CHECK; `invoices.payment_mode text NULL` **sin default** con CHECK; relleno `'contado'` solo en `document_kind = 'invoice'` antes de un instante fijo (`2026-11-12 23:59:59-05`); dos V-consultas (columnas y facturas sin modo por tipo). `catalogMappingSchema`: dos campos `.optional()` (un mapeo viejo serializa igual). `GET /api/catalog-mapping`: lee las dos columnas (lista única `COLUMNS` para GET, RETURNING y lectura del conflicto); un valor fuera del enum o NULL ⇒ 503, nunca «contado» asumido. `PUT`: `credito` o un `creditPaymentTypeId` no nulo ⇒ 409 `payment_mode_not_available` antes de la base (auditado `blocked`: código añadido a `CATALOG_MAPPING_REFUSALS`); el UPDATE **no** escribe las dos columnas hasta T7. `pgRouteHarness.createEmissionSchema` aplica el SQL real (`paymentModeScript`); `scripts/medir-memoria/schema.ts` lo incluye.
- **Tests (RED confirmado, 14 + archivo de forma SQL):** `src/test/paymentModeSchema.test.ts` (nuevo, 83 líneas: CHECK = enum Zod, sin default en `invoices`, relleno acotado, idempotencia); `catalogMapping.test.ts` (+3); `catalog-mapping/route.test.ts` (+8); `auditEvent.test.ts` (lista de rechazos).
- **Verificación extra:** Postgres 16 local — todas las suites `.pg` con el SQL real en el arnés: 8 archivos, 276 tests ✔. Migración corrida dos veces sobre tablas mínimas: idempotente, rellena solo la factura antigua (NC, `document_kind` NULL y factura posterior al instante quedan NULL), el CHECK rechaza `'Credito'`.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 202 archivos ✔ (7 saltados), 5.246 tests ✔ (135 `.pg` saltados sin `TEST_PG_URL`) · `next build` ✔.
- **`/code-review high`:** 5 hallazgos. Corregido: condición simplificada (`!= null`). Para T7: `reconcileMapping` no conserva los dos campos (hoy inocuo: el PUT no los escribe) y el 409 por `creditPaymentTypeId` en contado va más allá de §2.3 (T7 lo reemplaza). Sin cambio: el 200 del PUT devuelve la fila sin parsear (patrón previo; CHECK lo impide).
- **`wc -l` (§1.3):** `catalogMapping.ts` 568 → 572 (+4, lo previsto). Resto sin cambios: `provetToSiigo.ts` 487, `invoiceHistory.ts` 470, `invoiceHistoryStore.ts` 390, `invoiceHistoryRead.ts` 239, `invoiceHistoryRepair.ts` 427, `invoiceClaims.ts` 696, `creditNoteClaims.ts` 544, `QuickEditDrawer.tsx` 588. Fuera de §1.3: `src/mappers/auditEvent.ts` 803 → 804 (+1, la entrada del código de rechazo; sin ella el 409 se audita `uncertain`).
- **Observación para T4:** las facturas con `document_kind` NULL (anteriores a T11 sin evidencia) no se rellenan y su NC quedará bloqueada como «modo desconocido». La segunda V-consulta las cuenta.
- **SQL corrido en Supabase** (`fact-elect-vet`, 2026-11-12, por el agente a pedido de Jean): estado previo sin las columnas, `invoices` con **0 filas**, `catalog_mapping` 1 fila (v39). Tras correrlo: 3 columnas con tipo/nulabilidad/default esperados, 3 CHECK presentes, 0 facturas sin modo, mapeo en `contado`/`null` (versión sin cambio), y el `SELECT` de `GET /api/catalog-mapping` responde.
- **Pendiente (al cerrar T3, tras su despliegue y antes del merge de T4):** segundo relleno. Runbook paso a paso con el SQL exacto: `docs/PLAN_A2_FACTURA_CREDITO.md` §2.2.1.

### Resolved — P4/A2 · T3: modo persistido por factura (2026-11-12)
- **Qué:** `src/mappers/paymentMode.ts` (nuevo, 104 líneas, puro): `INVOICE_PAYMENT_MODES`/`InvoicePaymentMode` derivados del enum de `catalogMappingSchema` (una sola fuente), `CREDIT_PAYMENT_LABEL` («Crédito», solo presentación), `paymentModeFromSiigoPayments` (forma con `due_date: true` o `=== creditPaymentTypeId` ⇒ `credito`; todas en catálogo sin vencimiento ⇒ `contado`; catálogo ilegible, sin pagos, forma desconocida o sin bandera `due_date` ⇒ `null`), `parseRepairPaymentContext`, `repairedPaymentFields`. `invoiceHistory.ts`: campo `paymentMode` (schema `.optional()`, en la lista de opcionales de `sanitizeEntryForStore`); `buildEmissionEntry` lo **exige**. `invoiceHistoryRead.ts`: `payment_mode` en `INVOICE_COLUMNS`/`rowToEntry` (fuera del enum ⇒ ausente = desconocido, no fila descartada). `invoiceHistoryStore.ts`: el `INSERT` envía `payment_mode` ($15); `recordInvoiceEmission` exige `paymentMode`; NC total y parcial ⇒ `NULL` (la anulada conserva el suyo). `invoiceHistoryRepair.ts`: `readPaymentMappings` devuelve `RepairPaymentContext` (`catalog_mapping.payments` + `credit_payment_type_id`, y `siigo_catalog.payment_types` en lectura paralela cuya falla solo deja el modo en `NULL`); en crédito la etiqueta es `CREDIT_PAYMENT_LABEL`.
- **Fuera de la fila de T3 (declarado):** `src/app/api/invoices/route.ts` +2 (`paymentMode: "contado"` explícito; T6 lo sustituye por el modo verificado) y `src/services/claimReconciler.ts` (tipo de `pass.mappings`, 731 → 731). Sin ellos el criterio «toda factura nueva escribe `'contado'`» no se cumple sin tocar la ruta, y el reconciliador no compila.
- **Tests (RED confirmado: 8 fallos + 2 archivos sin módulo):** `paymentMode.test.ts` (nuevo, 17), `invoiceHistory.test.ts` (+5), `invoiceHistoryStore.test.ts` (+4), `invoiceHistoryRepair.test.ts` (+9: las tres ramas de §4, crédito por ID configurado, catálogo ausente/corrupto/tabla inexistente, NC de anulación ⇒ `NULL`), `invoiceHistoryPaymentMode.pg.test.ts` (nuevo, 6, SQL real de P4 y C12 vía el arnés), `invoiceHistoryRead.pg.test.ts` (columna añadida a su tabla).
- **`.pg` contra Postgres 16 local:** 8 archivos, 141 tests ✔.
- **`/code-review high`:** 7 hallazgos. Corregidos: dependencia dura de `siigo_catalog` en la consulta de la reparación (si la tabla faltara, toda reparación fallaba) ⇒ lectura separada con fallo a `NULL`; `rowToEntry` sin validar el modo; espía de `console.error` sin restaurar; lista `invalid` simplificada; runbook §2.2.1 paso 3 (la reparación escribe `NULL` legítimo después de T3). Sin cambio en código: el `'contado'` fijo de la ruta es correcto hasta T6, pero **T5 no se despliega sin T6** (anotado en §12 del plan); el alcance extra está declarado arriba.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 203 archivos ✔ (8 saltados), 5.281 tests ✔ (141 `.pg` saltados sin `TEST_PG_URL`) · `next build` ✔.
- **`wc -l` (§1.3):** `invoiceHistory.ts` 470 → 476 (+6), `invoiceHistoryStore.ts` 390 → 394 (+4), `invoiceHistoryRead.ts` 239 → 244 (+5), `invoiceHistoryRepair.ts` 427 → 437 (+10; la lógica nueva va en `paymentMode.ts`). Sin cambios: `provetToSiigo.ts` 487, `catalogMapping.ts` 572, `invoiceClaims.ts` 696, `creditNoteClaims.ts` 544, `QuickEditDrawer.tsx` 588.
- **Desplegado** (2026-11-12, autorizado por Jean): PR #98 mergeado a `main` (`ce0b6ed`, CI verde: gates + suites `.pg`); deployment de producción `READY` a las 16:32:24Z (11:32:24 Bogotá).
- **Segundo relleno — hecho** (runbook §2.2.1, Supabase `fact-elect-vet`, 2026-11-12, por el agente): instante `<T3>` = `2026-11-12 11:33:00-05`. Paso 1: modo `contado`. Paso 3: 0 filas sin modo, `posteriores_sin_modo` = 0. Paso 4: **0 filas actualizadas** (`invoices` vacía). Paso 5: `count(*)` de facturas sin modo = **0**; filas con `document_kind` NULL = 0. **Requisito del merge de T4 cumplido.**
- Facturas reparadas después con catálogo sin sincronizar quedan en `NULL` (su NC se bloqueará como desconocida) salvo que se rellenen por el paso 3 del runbook.

### Resolved — P4/A2 · T4: bloqueo de NC en crédito (2026-11-12)
- **Qué:** `src/services/creditModeBlock.ts` (nuevo, 87 líneas): `CreditModeInvoiceError(reason: "credit" | "unknown")` con `code` `credit_mode_invoice`/`credit_mode_unknown` y los textos de §5; `assertCreditNoteAllowedByPaymentMode(client, invoiceId)` (señal 2: solo `'contado'` sigue; `'credito'` ⇒ `credit`; `NULL`, fuera del enum o sin fila ⇒ `unknown`; error de base se propaga); `parseSiigoSignalContext` y `assertSiigoSignalAllowsCreditNote` (señal 1: solo un veredicto `credito` de `paymentModeFromSiigoPayments` bloquea). Señal 2 dentro de `acquireAnnulmentClaim` (tras el `FOR UPDATE` y las comprobaciones previas, solo si el claim está `emitted`) y de `acquireCreditNoteClaim` (tras las 3 precondiciones). Señal 1 en `POST /api/credit-notes`, sobre la lectura de Siigo que ya existía, antes del claim: `credit_payment_type_id` sale de la misma consulta de ajustes (inválido ⇒ 503 `credit_note_settings_unavailable`); `siigo_catalog` se lee aparte y su fallo solo deja la señal en la forma configurada (logueado), como la reparación de T3. Ambas rutas responden 409 tipado; `auditEvent.ts` los clasifica `blocked` en `ANNULMENT_EMIT_RULES` y `PARTIAL_CREDIT_NOTE_EMIT_RULES`.
- **Desviación del plan (declarada):** la lectura de `invoices.payment_mode` es un `SELECT` sin `FOR UPDATE` (§4 lo menciona con lock): la columna se escribe una vez (`INSERT … ON CONFLICT DO NOTHING`) y nunca se actualiza; el lock no añade garantía y haría esperar al claim por escrituras ajenas (estado DIAN). `auditEvent.ts` (fuera de la fila, 804 → 809): sin las entradas el 409 se audita `uncertain`.
- **Evidence gate (§3.4):** 1. No documentado por Siigo (NC de factura abonada; S5 sin correr) — es el default de K-P4. 2. Sin campo nativo; se usa la forma de pago (`/v1/payment-types` `due_date`) y la columna propia de T3. 3. Posible desde la activación (T7); hoy toda factura es `contado` (relleno de T3: 0 sin modo). 4. Si dispara mal: una factura de contado no se anula desde la app y se anula en Siigo Nube (camino existente); no quema `Idempotency-Key`. Caso conocido: una factura de contado antigua (anterior a H-6) emitida con una forma con vencimiento se bloquea como crédito por la señal 1 — fail-closed aceptado. Facturas reparadas con catálogo sin sincronizar (`NULL`) quedan bloqueadas como «desconocido».
- **Tests (RED confirmado: 5 fallos + 2 archivos sin módulo):** `creditModeBlock.test.ts` (nuevo, 18: las 5 filas de §5 + fuera de enum, error de base, textos, señal 1, parseo del contexto); `creditModeBlock.pg.test.ts` (nuevo, 9, SQL real de P4 vía arnés: `credito`/`NULL`/sin fila ⇒ error tipado y claim en `emitted`, sin `credit_note_claims`; contado intacto; `annulled` conserva su respuesta); `invoiceClaims.test.ts` (+5) y `creditNoteClaims.test.ts` (+5): orden lock → modo → UPDATE/INSERT, ROLLBACK; `credit-notes/route.test.ts` (+9: fila `credito`/`NULL`/ausente ⇒ 409 y cero POST, señal de Siigo con fila `contado` ⇒ 409, contado ⇒ NC idéntica a `validCreditNote`, `siigo_catalog` caído ⇒ 200, forma inválida ⇒ 503); `partial-credit-notes/route.test.ts` (+4). Ajustados (datos, no aserciones de negocio): fixtures de fila con `payment_mode: 'contado'`, seeds de `claimsConcurrency.pg`, `route.concurrency.pg`, `queueStateStore.pg`; el test 4.4 de «original sin fila» ahora borra la fila tras el chequeo de modo (la huérfana previa al claim se bloquea, por diseño V-5).
- **`.pg` contra Postgres 16 local:** 9 archivos, 150 tests ✔.
- **`/code-review high`:** 5 hallazgos. Corregidos: comentario desactualizado de `readCreditNoteSettings`; doble parseo de `creditPaymentTypeId`. Sin cambio: señal 1 sobre formas con vencimiento previas a H-6 (fail-closed, anotado arriba); lectura secuencial de `siigo_catalog` (una consulta). Preexistente, fuera de alcance: `scripts/verificar-lock-nc.ts` falla igual en la base (esquema viejo sin `attempt_by` ni `invoices`); queda para otra tarea.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 204 archivos ✔ (9 saltados), 5.328 tests ✔ (150 `.pg` saltados sin `TEST_PG_URL`) · `next build` ✔.
- **`wc -l` (§1.3):** `invoiceClaims.ts` 696 → 699 (+3, lo permitido), `creditNoteClaims.ts` 544 → 546 (+2). Sin cambios: `provetToSiigo.ts` 487, `catalogMapping.ts` 572, `invoiceHistory.ts` 476, `invoiceHistoryStore.ts` 394, `invoiceHistoryRead.ts` 244, `invoiceHistoryRepair.ts` 437, `QuickEditDrawer.tsx` 588.
- **Requisito de merge:** segundo relleno y `count(*)` de facturas sin modo = 0 — ya registrados en T3 (2026-11-12, 0 filas).

### Resolved — P4/A2 · T5: rama de crédito en el mapper + `due_date` (2026-11-16)
- **Qué:** `src/schemas/siigo.ts`: `siigoPaymentSchema.due_date` opcional `YYYY-MM-DD` ([DOC] `API_SIIGO_REFERENCIA_COMPLETA.md:406`; antes la clave se descartaba en silencio, V-3) y, en el `superRefine` del payload, como máximo **un** pago con `due_date` (:404, :408). `src/mappers/paymentMode.ts`: `PaymentTypeRequiresDueDateError` (H-6) se muda aquí y `provetToSiigo.ts` la re-exporta; `resolveInvoicePayment(método, mapeo, catálogo, date)`: `contado`/ausente ⇒ `resolvePaymentTypeId` + H-6, igual que antes; `credito` ⇒ `creditPaymentTypeId` con `dueDate = date`, sin consultar el método de Provet; `{ ok: false, reason: "missing" | "stale" }` si falta el ID o el catálogo cargado no lo trae, lo trae inactivo o sin `due_date: true`. Catálogo vacío (no cargado) ⇒ pasa con el ID configurado (lo validan T6 y T7). `provetToSiigo.ts`: `todayInColombia()` se calcula una vez antes de resolver el pago; `MissingEmissionSettingError("creditPaymentTypeId", stale)` con etiqueta «la forma de pago de crédito» (y texto propio cuando está configurada pero vieja); el pago de contado sigue siendo `{ id, value }` sin la clave `due_date`.
- **Desviaciones (declaradas):** forma ausente de un catálogo cargado ⇒ `stale` (el plan §3.1 solo nombra `due_date: false` e inactiva; una forma borrada en Siigo es la misma configuración vieja y Siigo la rechazaría). Bandera `due_date` ausente ⇒ `stale` (no se confirma el vencimiento; T7 exige `due_date: true` al guardar). Texto de H-6: «que esta integración no soporta todavía» ⇒ «que el modo contado no admite».
- **Evidence gate (§3.4, ajuste de H-6):** 1. Documentado: `payments[].due_date` obligatorio si la forma maneja vencimiento; un solo medio con vencimiento. 2. Campo nativo: `due_date` de `/v1/payment-types`. 3. Posible: producción tiene `2927` Crédito con vencimiento [OBS §1.18 Q1]. 4. Radio de daño: ninguno nuevo en `contado` (H-6 intacto); en `credito` (no se puede guardar antes de T7) una configuración vieja bloquea la emisión en el navegador con mensaje en español, sin claim ni `Idempotency-Key`.
- **Tests (RED confirmado: 18 fallos):** `provetToSiigo.credito.test.ts` (nuevo, 19, base `c78c9d4`: forma configurada, valor igual a contado, `due_date === date` con reloj `2026-11-12T02:30:00Z` ⇒ `2026-11-11`, resto del payload idéntico a contado, pasa el esquema, método sin mapear no bloquea, sin ID ⇒ `MissingEmissionSettingError`, forma con `due_date: false`/inactiva/sin bandera/ausente ⇒ error; H-6 y método sin mapear siguen lanzando en contado); `paymentMode.test.ts` (+5, `resolveInvoicePayment`); `siigo.test.ts` (+6: `due_date` válido/inválido, conservado en el payload, dos pagos con `due_date` ⇒ falla). **`provetToSiigo.contado.golden.test.ts` (T1) verde sin tocarlo.**
- **`/code-review high`:** 6 hallazgos. Corregidos: mensaje «Falta configurar» con configuración vieja (⇒ `reason`); forma ausente del catálogo cargado; texto de H-6. Sin cambio: ⚠️ **T5 no se despliega sin T6** (con `due_date` aceptado por el esquema, la ruta aún escribe `'contado'` fijo; §12 del plan); regex de `due_date` sin validar el calendario (mismo criterio que `date`; T6 compara con `payload.date`); ternario de `payments` (deja explícita la forma de contado).
- **Gates:** `tsc --noEmit` 0 · `vitest run` 205 archivos ✔ (9 saltados), 5.358 tests ✔ (150 `.pg` saltados sin `TEST_PG_URL`; T5 no tiene `.pg`) · `next build` ✔.
- **`wc -l` (§1.3):** `provetToSiigo.ts` 487 → 466 (−21, delta ≤ 0 cumplido). Nuevo de la fila: `paymentMode.ts` 104 → 147 (< 150; T6 tendrá que llevar `checkPayloadPaymentMode` a otro sitio o recortar). Sin cambios: `catalogMapping.ts` 572, `invoiceHistory.ts` 476, `invoiceHistoryStore.ts` 394, `invoiceHistoryRead.ts` 244, `invoiceHistoryRepair.ts` 437, `invoiceClaims.ts` 699, `creditNoteClaims.ts` 546, `QuickEditDrawer.tsx` 588.

### Resolved — P4/A2 · T6: verificación del modo en el servidor (2026-11-16)
- **Qué:** `src/mappers/paymentModeCheck.ts` (nuevo, 74 líneas, puro):
  - `parsePaymentModeSetting(fila)`: sin fila ⇒ `contado` (§2.1). Modo NULL, ausente o fuera del enum ⇒ no ok. En `credito`, y solo ahí, un `credit_payment_type_id` que no sea NULL ni entero positivo ⇒ no ok.
  - `checkPayloadPaymentMode(payload, ajuste)`, las filas de §3.3:
    - `contado`: ningún pago con `due_date`. El `id` no se compara con `mapping.payments`.
    - `credito`: exactamente un pago, `id === creditPaymentTypeId`, `due_date === payload.date`.
    - `credito` sin ID ⇒ `missing_emission_setting`, con el texto de `MissingEmissionSettingError`, reutilizado.
  - `PAYMENT_MODE_CHANGED_MESSAGE`, con el texto del plan.
- **Cambios en `src/app/api/invoices/route.ts`:**
  - `readCatalogMapping` añade las dos columnas a la **misma** consulta.
  - Justo después de esa lectura, antes del chequeo de ítems, del claim, de la auth de Siigo y del POST: 503 `payment_mode_unavailable` (logueado) o 409 con el código del chequeo.
  - `paymentMode` del historial = el modo verificado.
  - En crédito, `payment_method` = `CREDIT_PAYMENT_LABEL`, sin consultar `historyPaymentMethod` (§4).
- **Fuera de la fila (declarado):**
  - `src/mappers/auditEvent.ts` (809 → 813): los 3 códigos como `blocked` en `INVOICE_EMIT_CODE_OUTCOMES`. Sin ellos se auditarían `uncertain`, mismo criterio que T4.
  - `checkPayloadPaymentMode` va en un archivo propio y no en `paymentMode.ts` (147 líneas): allí pasaría de 150.
- **Evidence gate (§3.4, `checkPayloadPaymentMode`):**
  1. No es comportamiento del proveedor. Es coherencia navegador/servidor (V-1): el payload se arma en el navegador con un mapeo cacheado hasta 60 s.
  2. Sin campo nativo. Usa las columnas propias de T2 y el `due_date` de `payments[]` ([DOC] `API_SIIGO_REFERENCIA_COMPLETA.md:406`).
  3. Posible desde T7 (cambio de modo con PCs abiertos). Hoy el modo guardado es `contado` y solo un payload armado a mano con `due_date` lo dispara.
  4. Si dispara mal: una emisión rechazada antes del claim, que se resuelve recargando. No quema `Idempotency-Key` ni deja claim. En `contado` el camino actual no cambia (cuerpo byte a byte).
- **Tests (RED confirmado: 13 fallos en la ruta, 3 en `.pg` y el módulo inexistente):**
  - `paymentModeCheck.test.ts` (nuevo, 23).
  - `invoices/route.test.ts` (+14), cada uno con cero claim, cero filas y cero POST:
    - contado con `due_date` ⇒ 409;
    - crédito con payload de contado, otra forma, `due_date` ≠ `date` o sin `due_date` ⇒ 409;
    - crédito sin ID ⇒ 409 `missing_emission_setting`;
    - modo fuera del enum, NULL, ausente, o ID 0 en crédito ⇒ 503;
    - contado: cuerpo recibido por el Siigo falso igual a un literal **capturado antes del cambio** y fila `'contado'`;
    - crédito: fila `'credito'` + «Crédito», y cuerpo igual al de contado salvo `payments`;
    - una sola consulta a `catalog_mapping`;
    - auditoría `blocked` de los 3 códigos.
  - `route.concurrency.pg.test.ts` (+3, Postgres real):
    - 2 PCs, una con el mapeo viejo, en ambos sentidos (crédito guardado / contado guardado) y en ambos órdenes de envío ⇒ 1 FV en el modo guardado, la otra 409, la fila con ese modo, auditoría `ok` + `blocked`;
    - crédito sin ID ⇒ 0 claims, 0 POST.
  - Arreglo de arnés: el bloque nuevo resetea `siigoGet` (la suite F.8 anterior dejaba una FV externa en la búsqueda viva).
- **`.pg` contra Postgres 16 local:** 9 archivos, 153 tests ✔.
- **`/code-review high`, 5 hallazgos:**
  - Corregido: comentario de la lectura de `catalog_mapping` (ahora decide el modo; nunca fail-open).
  - Sin cambio: el modo se lee una vez antes del claim. La fila guarda el que se envió (consistente); misma ventana que la caché de 60 s.
  - Pendiente para T7/T9: ⚠️ `errorTranslator.ts` no lista `payment_mode_changed`, `missing_emission_setting` ni `payment_mode_unavailable`. El cajón muestra el texto genérico «Verifique los datos» y deja «Recargue la página» como detalle. No se produce hasta T7, que es cuando se puede guardar `credito`.
  - Pendiente para T7: el GET de `catalog-mapping` castea `invoice_payment_mode` con `as`; reutilizar `parsePaymentModeSetting` (es de T2).
  - Declarado: `auditEvent.ts` +4.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 206 archivos ✔ (9 saltados), 5.398 tests ✔ (153 `.pg` saltados sin `TEST_PG_URL`) · `next build` ✔.
- **`wc -l` (§1.3):** sin cambios. `provetToSiigo.ts` 466, `catalogMapping.ts` 572, `invoiceHistory.ts` 476, `invoiceHistoryStore.ts` 394, `invoiceHistoryRead.ts` 244, `invoiceHistoryRepair.ts` 437, `invoiceClaims.ts` 699, `creditNoteClaims.ts` 546, `QuickEditDrawer.tsx` 588. Otros: `paymentMode.ts` 147 (sin cambios), `paymentModeCheck.ts` 74 (nuevo), `invoices/route.ts` 1066 → 1104 (`src/app`, fuera del límite).


### Resolved — P4/A2 · T7: permitir guardar `credito` (2026-11-16)
- **Qué (`src/app/api/catalog-mapping/route.ts`):**
  - Sale el 409 fijo `payment_mode_not_available` de T2.
  - `credito` sin `creditPaymentTypeId` ⇒ 400 `credit_payment_type_required`, antes de cualquier consulta.
  - ID ausente de `siigo_catalog.payment_types`, inactivo, sin `due_date: true` o catálogo nunca sincronizado (vacío) ⇒ 400 `credit_payment_type_invalid`. [DOC] `API_SIIGO_REFERENCIA_COMPLETA.md:1003`.
  - Catálogo ilegible (fila ausente, corrupta o error de base, vía `readCatalog`) ⇒ 503 `payment_catalog_unavailable`, logueado, sin UPDATE.
  - El UPDATE escribe `invoice_payment_mode = COALESCE($9, actual)`: un mapeo sin el campo (anterior a A2, o reconstruido por `reconcileMapping`, que hoy lo descarta) **conserva** el modo guardado, nunca lo reinicia a contado en silencio.
  - `credit_payment_type_id` se escribe solo con `credito` (validado). En contado se conserva: volver a contado siempre guarda (paso 6 de la lista de activación) y la señal 1 de T4 sigue reconociendo las facturas a crédito ya emitidas. Un ID enviado con contado se ignora.
  - Pre-imagen para la auditoría con autojoin (`UPDATE … FROM catalog_mapping AS old`): el 200 añade `previousInvoicePaymentMode`/`previousCreditPaymentTypeId`. `catalogMappingSchema` los descarta al parsear o guardar en el navegador.
  - El control de versión no cambia: `c.version = $6`, 409 con `current`.
- **Fuera de la fila (declarado):** `src/mappers/auditEvent.ts` (813 → 826): los 3 códigos nuevos en `CATALOG_MAPPING_REFUSALS` como `blocked` (sale `payment_mode_not_available`). `detail` del evento `config.catalog_mapping` con `paymentModeFrom/To` y `creditPaymentTypeIdFrom/To` solo cuando cambian (el actor ya lo pone `withAudit`).
- **Tests (RED confirmado: 22 fallos):**
  - `catalog-mapping/route.test.ts`: los 2 tests del 409 de T2 se sustituyen por 18 de T7. Cubren crédito válido (SQL, parámetros, evento), ID nulo o ausente, 5 formas inválidas, 3 catálogos ilegibles, contado sin leer el catálogo ni escribir el ID, mapeo sin campos que conserva el modo, guardado sin cambio con detalle igual a antes, y empleado ⇒ 403.
  - Un test previo fijaba el texto `WHERE id = 1 AND version = $6`; pasa a la forma calificada, con el mismo invariante.
  - `auditEvent.test.ts`: +6.
  - `catalog-mapping/route.pg.test.ts` (nuevo, 5): el SQL real del autojoin contra Postgres, con columnas y CHECK del SQL real de P4 y `siigo_catalog` de C12.
- **`.pg` contra Postgres 16 local:** 10 archivos, 158 tests ✔.
- **Evidence gate:**
  1. Documentado: `due_date: true` hace obligatorio `payments[].due_date`.
  2. Campo nativo: `due_date`/`active` de `/v1/payment-types`, ya sincronizados en `siigo_catalog`.
  3. Posible: producción tiene `2927` Crédito con vencimiento [OBS §1.18 Q1].
  4. Radio de daño: solo afecta al guardar en Ajustes (admin). Un rechazo indebido impide activar o editar en crédito con un mensaje en español; volver a contado no se valida nunca y siempre guarda.
- **`/code-review high`:** 6 hallazgos, ninguno corregido. Quedan anotados:
  - Validación y UPDATE no atómicos: una sincronización del catálogo entre ambos podría guardar una forma recién inactivada. Raro (las dos son acciones de admin); la emisión lo rechaza en el navegador (T5 `stale`).
  - En crédito, cada guardado revalida la forma: con un catálogo que la inactivó, editar ítems exige elegir otra forma o volver a contado. Es fail-closed, con mensaje.
  - El ID enviado con contado se ignora, por diseño.
  - `readCatalog` lee el catálogo entero.
  - Claves `previous*` en el estado de la página.
  - Helper `refusal` usado solo por T7.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 206 archivos ✔ (10 saltados), 5.415 tests ✔ (158 `.pg` saltados sin `TEST_PG_URL`) · `next build` ✔.
- **`wc -l` (§1.3):** sin cambios. `provetToSiigo.ts` 466, `catalogMapping.ts` 572, `invoiceHistory.ts` 476, `invoiceHistoryStore.ts` 394, `invoiceHistoryRead.ts` 244, `invoiceHistoryRepair.ts` 437, `invoiceClaims.ts` 699, `creditNoteClaims.ts` 546, `QuickEditDrawer.tsx` 588. `src/app` (fuera del límite): `catalog-mapping/route.ts` 189 → 239.
- **Para T8:** `reconcileMapping` sigue sin conservar `invoicePaymentMode`/`creditPaymentTypeId`. Es inocuo para el modo, que el servidor conserva, pero el selector tiene que enviarlos.
- ⚠️ **Desde que T7 esté desplegado**, el relleno `'contado'` del runbook §2.2.1 deja de ser cierto por construcción.

### Resolved — P4/A2 · T8: selector de forma de pago en Ajustes → Mapeo (2026-11-16)
- **Qué:**
  - `src/components/PaymentModeSetting.tsx` (nuevo, 125 líneas): título «Forma de pago de la factura», dos radios (contado / crédito con abono posterior), y con crédito el `<select>` «Forma de pago de crédito en Siigo» con **solo** formas activas y `due_date: true` (`creditFormOptions`). Catálogo sin esas formas ⇒ «Sincronice el catálogo de Siigo», sin select.
  - Texto fijo del plan bajo «Crédito». Cambiar de modo pide confirmación **en línea** (Alert con «Confirmar cambio» / «Cancelar», sin modal). El error del servidor sale junto al campo con `role="alert"` (`paymentModeErrorMessage`: solo `credit_payment_type_required`, `credit_payment_type_invalid` y `payment_catalog_unavailable`; el resto sigue en el toast).
  - `paymentModeBlocksSave`: crédito sin una forma válida del catálogo deshabilita el «Guardar» de la cabecera.
  - `src/app/settings/mapping/page.tsx`: monta el bloque junto a `EmissionSettings`, estado `paymentModeError`, `handlePaymentModeChange` (marca la página como modificada) y `saveBlocked`. El PUT ya enviaba los dos campos (`snapshotMapping` hace spread).
  - **Solo admin:** la página entera lo es (`src/proxy.ts`: `/settings/mapping`, todos los métodos), así que no hay segunda comprobación de rol; el PUT sigue siendo `requireAdmin`.
- **Fuera de la fila (declarado):** `src/mappers/catalogMapping.ts` (572 → 575, +3): `reconcileMapping` conserva `invoicePaymentMode` y `creditPaymentTypeId` (solo si existen; un mapeo previo a A2 sigue sin las claves). Sin esto, el selector mostraba «Contado» tras recargar un mapeo guardado en crédito (hallazgo de T2/T7).
- **Desviaciones (declaradas):** el test es `.test.ts`, no `.test.tsx` (el `include` de Vitest es `src/**/*.test.ts` y los demás tests de componentes usan `renderToStaticMarkup`). Eso no cubre clics: la confirmación se prueba con la semilla `initialPending`.
- **Tests (RED confirmado: archivo sin módulo + 1 fallo en `catalogMapping.test.ts`):** `PaymentModeSetting.test.ts` (nuevo, 8: solo formas con vencimiento, radios y textos, catálogo vacío, bloqueo de guardar, confirmación en línea, error con `role="alert"`, códigos de error del campo); `catalogMapping.test.ts` (+1).
- **Gates:** `tsc --noEmit` 0 · `vitest run` 207 archivos ✔ (10 saltados), 5.424 tests ✔ (158 `.pg` saltados sin `TEST_PG_URL`; T8 no tiene `.pg`) · `next build` ✔.
- **`wc -l` (§1.3):** `catalogMapping.ts` 572 → 575. Sin cambios: `provetToSiigo.ts` 466, `invoiceHistory.ts` 476, `invoiceHistoryStore.ts` 394, `invoiceHistoryRead.ts` 244, `invoiceHistoryRepair.ts` 437, `invoiceClaims.ts` 699, `creditNoteClaims.ts` 546, `QuickEditDrawer.tsx` 588. `page.tsx` 567 → 589 (`src/app`, fuera del límite).
- **Pendiente para T9:** `errorTranslator.ts` aún no lista `payment_mode_changed`, `missing_emission_setting` ni `payment_mode_unavailable` (anotado en T6). Ya se puede guardar `credito`; no activar en producción antes de T9 y de la lista de §12.

### Resolved — P4/A2 · T9: cajón en crédito, aviso de abono y anular apagado (2026-11-16)
- **Qué** (mockup `docs/ui/mockups/15-credito-a2.html`, aprobado por Jean A2-01…A2-04 el 2026-11-16):
  - `src/mappers/creditModeView.ts` (nuevo, 45 líneas): textos y `creditModeBlockView(mode)`: `contado` ⇒ `null`; `credito` y modo ausente ⇒ bloqueo (fail-closed, como el servidor T4). Textos de anular = los 409 de plan §5 sin «No se envió nada».
  - `src/components/CreditModeParts.tsx` (nuevo, 36): `CreditPaymentField` (solo lectura, «Crédito — abono en Siigo Nube») y `CreditReceiptAlert` (aviso amarillo, `role="status"`, sin cerrar).
  - `QuickEditDrawer`: prop `paymentMode`; en `credito` el campo es de solo lectura y la forma de pago vale «Crédito» (`CREDIT_PAYMENT_LABEL`), así que una forma de Provet vacía no apaga el botón ni rompe el `formSnapshot`. Contado/ausente: sin cambios. `page.tsx` pasa `options.mapping.invoicePaymentMode`.
  - `InvoiceHistory`: «Anular» (botón y menú) apagado con el motivo escrito si `creditModeBlockView` ≠ null; fila de aviso «Haga el recibo de abono a la FE-n en Siigo Nube» para facturas a crédito `Accepted`/`Draft` (no anuladas ni rechazadas). `InvoiceHistoryRow.paymentMode` (+3 líneas en `invoiceHistory.ts`).
  - `CreditNoteQueuePanel`: `context.creditBlock`; «Emitir nota crédito» apagado con estado «Factura a crédito»/«Forma de pago sin confirmar» y motivo. **Solo** si la factura está en el historial cargado; fuera de la página no hay información y decide el servidor.
- **Decisiones de Jean (2026-11-16):** A2-04 apaga también «Emitir nota crédito» (T4 bloquea ambas); «Valor pagado» sigue editable.
- **Desviación del mockup:** el motivo usa el texto de plan §5 (el 409 del servidor), más largo que el del mockup («No se puede anular desde la app: es a crédito…»).
- **Tests (RED confirmado: 4 archivos fallaban):** `creditModeView.test.ts` (5), `QuickEditDrawer.credito.test.ts` (3), `InvoiceHistory.credito.test.ts` (4), `CreditNoteQueuePanel.credito.test.ts` (3).
- **Gates:** `tsc --noEmit` 0 · `vitest run` 211 archivos ✔ (10 saltados), 5.440 tests ✔ (158 `.pg` saltados) · `next build` ✔.
- **`wc -l` (§1.3):** `QuickEditDrawer.tsx` 588 → 594 · `invoiceHistory.ts` 476 → 479. Sin cambios: el resto de la tabla. Fuera de la tabla: `InvoiceHistory.tsx` 522 → 535, `CreditNoteQueuePanel.tsx` 198 → 207 (ya sobre 150; no tocarlos era imposible).
- **Fuera de alcance (no hecho):** `errorTranslator.ts` (657 líneas, fuera de la fila) sigue sin traducir `payment_mode_changed`, `missing_emission_setting`, `payment_mode_unavailable`: salen con el mensaje en español del servidor como detalle bajo el texto genérico. Tampoco hay aviso de abono en las tarjetas del celular (el historial móvil es de solo consulta).
- **Siguiente:** T10 (sonda S2, Opus, `/code-review high`; cada corrida contra Siigo requiere el «sí» de Jean) y T11.

### Resolved — P4/A2 · T10: sonda S2 escrita (2026-11-16)
- **Qué:** `scripts/probar-p4-credito-sandbox.ts` (nuevo). FV a crédito (`due_date` = fecha en Bogotá) + 1 recibo `DebtPayment` por el total + `GET` de `balance`. Modos completa (6 peticiones), `--sin-recibo` (3), `--verificar=<id>` (2), `--catalogos` (4, solo lectura). Registro: `docs/apis/EVIDENCIA_APIS.md` §1.20.
- **Guardas** (todas antes de la 1.ª petición): `SIIGO_SANDBOX_MODE=true` + usuario `@siigoapi.com` + base exacta `https://api.siigo.com`; `stamp.send`/`mail.send` false; cupo por modo; sin reintentos (5xx o timeout en POST ⇒ «puede existir»); `Idempotency-Key` nueva por POST de documento (no en `/auth`, como `siigoAuth.ts`); cuota del RC desde `name` y en acuerdo con `prefix`/`number`, si no, no se envía.
- **Tests (RED confirmado: script inexistente):** `src/test/probarP4CreditoSandbox.test.ts` (25). Desvío del plan: el plan lo ubicaba en `scripts/`, pero Vitest solo incluye `src/**/*.test.ts` (precedente `src/test/medirT9.test.ts`). Mutaciones (host, modo sandbox, cupo, `stamp.send`, `Idempotency-Key`) rompen los tests.
- **`/code-review high`:** 7 hallazgos; 6 corregidos (prefijo de la cuota, aviso en timeout, veredicto en `--verificar`, clave en `/auth`, cast de `Args`, título de test); 1 omitido (helpers duplicados de `probar-t10-redondeo.ts`: los scripts son autónomos). Al corregir apareció otro bug: el registro de informe solo guardaba la 1.ª línea de cada bloque; corregido.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 212 archivos ✔ (10 saltados), 5.465 tests ✔ (158 `.pg` saltados) · `next build` ✔.
- **`wc -l` (§1.3):** sin cambios (`provetToSiigo.ts` 466, `catalogMapping.ts` 575, `invoiceHistory.ts` 479, `invoiceHistoryStore.ts` 394).
- **No hecho:** ninguna corrida contra Siigo (sin credenciales en la sesión y sin «sí» de Jean). El criterio «FV 201, `balance` 0 tras 1 recibo» queda abierto y **bloquea la activación** (plan §12, paso 2), no el código.
- **Siguiente:** 👤 Jean: `--catalogos` y luego la corrida completa (cada una con su «sí»); registrar el resultado en §1.20. T11 (Haiku).
- **Actualización 2026-11-16:** sandbox 401; decisión B de Jean (primera factura real supervisada). Ver `## Last Update`.

### Resolved — P4/A2 · «Recibo hecho» y ayuda de crédito (2026-11-16)
- **Por qué:** el aviso «Haga el recibo de abono…» no se apagaba nunca (la app no sabe si el recibo existe); con ~33 FV/día el Historial quedaba lleno de avisos. Jean eligió la opción B.
- **Qué:**
  - `docs/sql/SQL_P4_recibo_abono.sql` (nuevo, a mano en Supabase): `invoices.receipt_confirmed_at`, `receipt_confirmed_by` → `staff_users`. Registrado en `pgRouteHarness.ts` y `scripts/medir-memoria/schema.ts`.
  - `src/services/creditReceiptStore.ts` (37): una sentencia con `FOR UPDATE`; marca solo `payment_mode = 'credito'` sin marca previa; la primera marca no se pisa.
  - `src/mappers/creditReceipt.ts` (50): 200/404/409 y la auditoría `invoice.receipt_confirmed` (etiqueta «Recibo de abono marcado como hecho»).
  - `POST /api/invoice-history/[invoiceId]/receipt`: cualquier sesión; 503 en español si la base falla.
  - Lectura: la columna va **solo** en el listado (`buildHistoryListSql`), no en `INVOICE_COLUMNS` (emisión/anulación no dependen del SQL nuevo). `applyDianCheckToHistory` conserva la marca.
  - UI: `CreditReceiptAlert` con **Recibo hecho** → «Sí, ya lo hice» / «Cancelar»; marcado, queda «Recibo de abono hecho · fecha». Sin botón en solo lectura (celular).
  - Ayuda aprobada por Jean: pantalla `pagos` escrita, nota del Historial, glosario «Factura a crédito», «Recibo hecho», «Forma de pago sin confirmar». `docs/ayuda/GUIA_CREDITO.md` y `TEXTOS.md` al día.
- **Tests (RED confirmado: 4 archivos + `dianCheck`):** `creditReceipt.test.ts` (8), ruta (5), `creditReceiptSchema.test.ts` (2), `invoiceHistoryRead.test.ts` (+2), `InvoiceHistory.credito.test.ts` (+2), `dianCheck.test.ts` (+1), `creditReceiptStore.pg.test.ts` (4, Postgres 16 local), ayuda (actualizados).
- **`/code-review high`:** 5 hallazgos; 1 corregido (región `status` sin los botones), 1 sin cambio (SQL antes del merge: requisito documentado), 3 omitidos (crecimiento declarado abajo; dos duplicados menores).
- **Gates:** `tsc --noEmit` 0 · `vitest run` 215 archivos ✔ (11 saltados), 5.490 tests ✔ · `.pg` en Postgres 16 local: 11 archivos, 162 tests ✔ · `next build` ✔.
- **`wc -l`:** `invoiceHistory.ts` 479 → 485 · `InvoiceHistory.tsx` 535 → 538 · `auditAdmin.ts` 196 → 197 · `dianCheck.ts` 47 → 48 · `creditModeView.ts` 45 → 54 · `CreditModeParts.tsx` 36 → 63. Sin cambios: `provetToSiigo.ts` 466, `catalogMapping.ts` 575, `invoiceHistoryStore.ts` 394.
- **SQL corrido en Supabase (2026-11-16, por Claude a pedido de Jean):** verificación = 2 filas (`receipt_confirmed_at` timestamptz, `receipt_confirmed_by` uuid). Previo: facturas sin modo = 0, modo de la clínica = `contado`.

### Resolved — P4/A2 · T11: cierre documental (2026-11-16)
- **Qué:** `docs/AUDIT_REPORT.md` §20.12 (S2 sustituida por la opción B; «Recibo hecho»; estado de T0–T11; lista de activación de 6 pasos). `docs/README.md` (guía de crédito aprobada). `docs/PLAN_A2_FACTURA_CREDITO.md` (estado T11). `docs/ayuda/` ya estaba aprobada y al día.
- **No tocado:** `docs/proyecto/PROJECT_REQUIREMENTS.md` §1.2.1 (exige la palabra de Jean). `src/` sin cambios.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 215 archivos ✔ (11 saltados), 5.490 tests ✔ (162 saltados) · `next build` ✔. Solo documentación.
- **`wc -l`:** no aplica (sin código).
- **Pendiente 👤:** lista de activación (§12 del plan) y «mergea».

### Resolved — test intermitente de «Recibo hecho» (2026-11-16)
- **Causa:** en `src/app/api/invoice-history/[invoiceId]/receipt/route.test.ts`, cada petición con sesión agenda su evento de auditoría con `after()` y nadie lo esperaba. El evento del test «id vacío ⇒ 400» (`invalid_invoice_id`) podía llegar tarde, después del `beforeEach` siguiente, y caer en `audit.events` del test «cualquier sesión… queda auditado», que veía 2 eventos. Bajo carga (suite completa) pasó en 2 de 7 corridas.
- **Reproducido a mano:** con un retraso de 50 ms en el `writeAuditEvent` falso, el test falla siempre con el evento `invalid_invoice_id` de más. Con el arreglo y el mismo retraso, pasa; el retraso se quitó.
- **Arreglo:** `afterEach` vacía los eventos pendientes (`await Promise.allSettled(audit.inflight.splice(0))`), la misma forma que usan los otros 10 archivos de rutas con `after()` falso. Ninguna aserción cambió; nada saltado. Código de producción sin cambios.
- **Gates:** `tsc --noEmit` 0 · `vitest run` **10 corridas completas seguidas** en verde, 218 archivos ✔ (11 saltados), 5.647 tests ✔ (162 saltados) · `env -u NODE_ENV npx next build` ✔.

### Resolved — Plan D · D8: cierre documental y activación (2026-11-16)
- **Qué:** estado por tarea del plan al día (D0–D8 ✅; D7 con textos por aprobar). Lista de activación de `docs/PLAN_FACTURAR_DIRECTO.md` §12 publicada abajo. `docs/AUDIT_REPORT.md` §22.9 ya remitía al plan (D0); sin cambio.
- **Código:** ninguno. `src/` sin cambios. Sesión Sonnet (el plan pide Haiku; superior, permitido).
- **Lista de activación (👤 Jean, en este orden):**
  1. Crédito de A2 activo en producción (hoy `contado`, V-11): sin eso el directo no habilita ninguna fila (V-4).
  2. ✅ Textos de D7 aprobados (2026-11-16). Falta que recepción lea la ayuda.
  3. `DIRECT_EMISSION_ENABLED=true` en Vercel Producción (una vez; efecto en el siguiente despliegue). Con el interruptor de Ajustes apagado nada cambia.
  4. El día de la primera factura real a crédito supervisada de A2: encender «Facturar directo desde la cola» en Ajustes → Mapeo (sin semana en Pruebas, P8).
  5. Las 5 primeras facturas directas, supervisadas: comparar en Siigo Nube cliente, documento, correo y total con la franja; revisar `audit_events` por `origin` y 0 duplicadas.
  6. Volver atrás: apagar el interruptor en Ajustes (rechazo inmediato; el botón desaparece en ≤ 60 s). La variable de Vercel queda como apagado de fondo.
- **Pendiente:** merge de D3b y del resto del plan solo con el «mergea» de Jean (un merge a `main` despliega a producción). Plan D sin tareas de código pendientes.

### Resolved — Plan D · D7: ayuda para recepción (2026-11-16)
- **Qué:** globos «Facturar» y «Revisar y facturar» añadidos al glosario como `porRevisar` (2 frases, estilo de `ayuda.test.ts`; el borrador del plan tenía 3 y se unió a 2). Los pasos de `cola`, `DIA_RECEPCION` y el aviso de hábito (R-E1) quedan como borrador en `docs/ayuda/TEXTOS.md`, **no** en `ayuda.ts`: esos campos no tienen estado propio y el texto aprobado de hoy sigue siendo verdad con el interruptor apagado.
- **Tests:** `ayuda.test.ts` (lista de pendientes = los 2 globos; no salen en `terminosVisibles`). RED confirmado antes.
- **Gates:** `tsc` limpio · vitest 5706 ok / 166 omitidos · `next build` ok.
- **wc -l:** `ayuda.ts` 404 → 407 (`src/content`, fuera del límite de 150).
- **Aprobado por Jean el 2026-11-16:** globos a `"aprobado"`; pasos de `cola` y `DIA_RECEPCION` pasados a `ayuda.ts`; lista de pendientes del test = vacía; «Sí, emitir $…» añadido a los no literales del test (importe dinámico). Gates: tsc 0 · vitest 5707 ok / 166 omitidos · build ok. ⚠️ La ayuda ya describe el flujo nuevo: con el interruptor apagado la cola sigue mostrando solo el panel (aviso de hábito R-E1 solo en `TEXTOS.md`, sin campo en `ayuda.ts`).

### Resolved — Plan D · D6: cableado en la página y foco del cajón (2026-11-16)
- **Qué (`src/app/page.tsx`):** con `meta.directEmission` **y** `mapping.directEmissionEnabled` la cola recibe `direct`; sin alguno, la cola de antes. `readings` = `rowEmitReadiness` por fila listada con las mismas entradas del cajón (gate, comprobante, vendedor, producto de respaldo, Ajustes, modo de pago, celular, M.4, rechazo). `findUnmappedItems` una sola vez por fila (alimenta «Falta mapear» y la lectura). Máquina de D2 con `ref` síncrona: el efecto «emitir» envía el `detail`/`values` que comprobó la regla, con `origin: "direct"`, por `submitInvoice` (D3). Cancelan: firma distinta o fila no lista o ausente (cada sondeo), Esc (devuelve el foco a [Facturar]), clic o foco fuera de la celda, otra pestaña, cajón abierto, vista celular, sesión expirada (también si ya regía al empezar la confirmación). Resultado (§6): error, `Rejected` o retención M.4 ⇒ se abre el cajón de esa consulta con el error del hook; F.8 ⇒ el diálogo, y «Emitir de todos modos» relee la fila y solo reenvía si la firma sigue igual y la fila sigue lista; `Rejected` queda retenido en la pestaña (D9 en la fila, E-08 en el cajón aunque se cierre); éxito ⇒ la fila queda en D25 (sin [Facturar]) hasta que el refresco la saca, y el foco pasa a la acción de la fila siguiente (calculada al confirmar) o al buscador, solo si el foco se perdió con la fila.
- **`QuickEditDrawer.tsx`:** prop `initialFocus?: { target; fiscal? }`: errores visibles y bloque de dirección abierto desde el primer render; cursor en el campo tras abrir. La página la pasa solo cuando el cajón se abre desde el aviso gris; se limpia al cerrar.
- **Tests (RED confirmado: 2 rojos, prop inexistente):** `QuickEditDrawer.test.ts` +3 (sin la prop los errores esperan el toque; con `target` el error del correo sale en el primer render; con `fiscal` el bloque abierto y todos los errores visibles). Una premisa del test corregida antes del GREEN: una dirección inválida ya abre el bloque y muestra su error sin la prop (E-01), así que la prueba base usa el correo.
- **Playwright (navegador real, `next dev` con sesión firmada localmente y `/api/*` simulado; 2 corridas, 23/23 cada una):** lista = [Facturar][Revisar y facturar]; no lista = [Facturar] `aria-disabled` con `title` + aviso; **1366 px sin desborde** (tabla 1348 = contenedor; botones sin salto, 28 px de alto; $ 85.000 en el botón; $ 1.234.567.890 ⇒ «Sí, emitir»); foco en [Cancelar]; Enter sobre [Cancelar] no emite; Esc cancela y devuelve el foco a [Facturar]; clic fuera cancela; sondeo con correo cambiado ⇒ «Cambió en Provet o en el estado · revise» y 0 POST; aviso ⇒ cajón con foco en `qe-email` y su error; 400 ⇒ cajón abierto con el error; cuerpo con `origin: "direct"`; 409 F.8 ⇒ diálogo y reenvío directo con `confirmedExternalMatches`; doble clic en «Sí, emitir» ⇒ **1 POST**; éxito ⇒ toast, la fila sale y el foco va a la fila siguiente; 0 errores de página (los únicos `console.error` son el 400 y el 409 forzados). `NOTE_MAX_CHARS` (72) cabe en una línea a 1366 px con dos motivos. El script y las capturas quedan fuera del repo (scratchpad de la sesión).
- **Evidence gate (§10 del plan):** 1) No es comportamiento de proveedor: es el cableado de la regla interna del cajón (`emissionBlockers` vía `rowEmitReadiness`); Siigo no documenta un paso de confirmación. 2) Lo nativo ya se usa (estado de Provet, `consultation.invoice` vía `queueState`, corte, claim); el servidor conserva todos sus guards y rechaza `direct` con cualquiera de los interruptores apagado. 3) Datos posibles en la clínica: notas crédito y `sum_total` negativo medidos en el tenant real; fracción de filas `ready` **No lo sé** (se cuenta al activar). 4) Radio de daño: falso «no lista» ⇒ [Revisar y facturar], un clic; falso «lista» ⇒ sale a la DIAN una factura con datos no revisados (en crédito no se anula desde la app), por eso la franja, el foco en [Cancelar], la revalidación de firma al confirmar y antes del reenvío F.8. La retención de éxito (D25) y de rechazo (D9) son locales y solo **quitan** [Facturar]; nunca bloquean el cajón.
- **`/code-review high`:** 8 hallazgos; 7 corregidos (fila recién emitida con [Facturar] activo hasta el refresco ⇒ D25; foco tras éxito que podía robarse más tarde; caso del aviso sin Playwright; rama muda en `dispatch` ⇒ `console.error` y aviso «gone»; `findUnmappedItems` doble; cancelación que no veía condiciones previas; `ref` escrita en el render ⇒ efecto). 1 sin cambio: el buscador se ubica por su `placeholder` (está en `ConsultationQueue.tsx`, fuera del alcance de D6). Además Playwright encontró una carrera: el «siguiente» se calculaba al terminar y la fila ya podía haber salido ⇒ ahora se calcula al confirmar.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 220 archivos ✔ (11 saltados: `.pg`), 5.705 tests ✔ (166 saltados) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` (antes → después):** `QuickEditDrawer.tsx` 594 → 597 (+3, tope de §1.3: ≤ +6). Fuera del límite (`src/app`): `page.tsx` 518 → 648. Sin tocar: `ConsultationQueue.tsx` 544, `emissionEligibility.ts` 149, `QueueCells.tsx` 94, `paymentMode.ts` 147, `catalogMapping.ts` 578, `auditEvent.ts` 829.
- **No hecho:** el «Ya revisé» no existe (decisión del plan). La confirmación no toma `EN_EDICION` (P3).
- **Pendiente:** ninguno de D6. Siguiente: D7 (Sonnet; 👤 «sí» de Jean a los textos).

### Resolved — Plan D · D5b: selector en Ajustes → Mapeo (2026-11-16)
- **Qué:** `src/components/DirectEmissionSetting.tsx` (nuevo, 77 líneas): casilla «Facturar directo desde la cola» con el texto fijo de §2.2. Encender no pide confirmación; apagar abre una franja en línea («¿Apagar «Facturar directo»?» · «Sí, apagar» / «Cancelar», sin modal). `server: "loading" | "on" | "off" | "unknown"`: solo `on` habilita la casilla; `off` ⇒ deshabilitada y sin marcar con «No disponible en este servidor»; `unknown` (falló la lectura) ⇒ deshabilitada con «No se pudo comprobar el servidor», nunca «encendido». Mapeo anterior (campo ausente) = apagado.
- **`settings/mapping/page.tsx`:** monta el componente bajo `PaymentModeSetting`. La variable de Vercel se lee de `meta.directEmission` de la misma llamada a `/api/consultations` que la página ya hacía (sin llamada ni ruta nuevas, `src/app/api/**` intacto). El cambio va en `mapping.directEmissionEnabled`, marca la página como modificada y se guarda con «Guardar» (PUT solo admin, auditado en D3b). Sin chequeo de rol propio: toda la página es solo admin (`src/proxy.ts`).
- **Tests (RED confirmado: módulo inexistente):** `DirectEmissionSetting.test.ts` (6): admin ve la casilla marcada y el texto fijo; apagado y campo ausente ⇒ sin marcar; variable apagada ⇒ deshabilitada con su texto; `loading`/`unknown` ⇒ deshabilitada y nunca marcada; confirmación en línea solo al apagar, sin `role="dialog"`.
- **Evidence gate:** no aplica (sin guard; solo presenta el interruptor de D3b).
- **Gates:** `tsc --noEmit` 0 · `vitest run` 220 archivos ✔ (11 saltados: `.pg`), 5.702 tests ✔ (166 saltados) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l`:** nuevo `DirectEmissionSetting.tsx` 77. `settings/mapping/page.tsx` 589 → 600 (+11; está en `src/app`, fuera del límite de §1.3).
- **No hecho a propósito:** la línea «Último cambio: <persona> · <hora>» de D-08 no se dibuja: el plan de D5b no la pide y no hay fuente en la pantalla (el actor vive en el evento de auditoría de D3b). Pendiente de decidir si se quiere.
- **Pendiente:** ninguno de D5b. Siguiente: D6 (Opus).

### Resolved — Plan D · D5: celda de acción de la cola (2026-11-16)
- **Qué:** `src/components/QueueRowActions.tsx` (nuevo, 125 líneas): `QueueRowActions` (reposo listo = [Facturar] + [Revisar y facturar]; no lista = [Facturar] gris con `aria-disabled` y `title` = motivos, [Revisar y facturar] activo y el aviso como botón-enlace que abre el cajón con `focus`; contado o fila sin lectura = solo [Revisar y facturar] sin aviso (P1); `hidden` = nada; confirmando = [Sí, emitir $ X] + [Cancelar] con `autoFocus` en Cancelar, `nowrap`, cifras tabulares y `shrink-0`; emitiendo = [⟳ Emitiendo…] `aria-busy` + «Reintentando n de 5»), `DirectConfirmStrip` (§6), `directAnnouncement`, `confirmLabel` (importe en el botón solo si «$ X» ≤ 13 caracteres, P4/D-03c), `reviewDisabled`/`reviewTitle` (el predicado y los títulos de hoy, movidos de `ConsultationQueue`), `UNVERIFIED_ROW_TITLE` (reexportado desde `ConsultationQueue`). Cada celda lleva `data-direct-cell={id}` para que D6 detecte «clic fuera». El aviso «Cambió en Provet o en el estado · revise» sale en la fila invalidada.
- **`ConsultationQueue.tsx`:** prop `direct?: QueueDirect` (ausente = apagado = cola de antes); `onInvoiceClick(id, focus?)`; franja en un `<tr>` bajo la fila confirmada; un `aria-live="polite"` oculto; fila confirmando/emitiendo con `bg-row-hover`.
- **Tests (RED confirmado: módulo inexistente):** `QueueRowActions.test.ts` (21): sin `direct` la celda es igual al literal capturado **antes** del cambio (7 filas + `disableActions`), los 4 aspectos, orden Facturar → Revisar, gris enfocable (no `disabled`), aviso con su `title`, predicado de hoy en Revisar, contado, `hidden`, sin lectura, importes grandes, reintentos, franja (Producción/Pruebas), aviso de cambio, `aria-live`, integración con la cola. `ConsultationQueue.test.ts` verde sin editar.
- **Evidence gate:** no aplica (sin guard nuevo; solo presenta la lectura de D1).
- **Gates:** `tsc --noEmit` 0 · `vitest run` 219 archivos ✔ (11 saltados: `.pg`), 5.696 tests ✔ (166 saltados) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` (antes → después):** `ConsultationQueue.tsx` 575 → 544 (−31, regla de §1.3: delta ≤ 0). Nuevo: `QueueRowActions.tsx` 125. Sin tocar: `QueueCells.tsx` 94, `QuickEditDrawer.tsx` 594, `emissionEligibility.ts` 149.
- **No medido:** «sin desborde a 1366 px» y la calibración de `NOTE_MAX_CHARS` (72) necesitan navegador; no se corrió la app en esta sesión. Lo mide D6 con Playwright. Esc y clic fuera de la celda también son de D6 (DOM).
- **Pendiente:** ninguno de D5. Siguiente: D5b (Sonnet).

### Resolved — Barra: quién tiene la sesión (2026-11-18)
- **Por qué:** la misma cuenta puede estar abierta en varios computadores (sesión sin estado, `DISENO_A3_REVOCACION.md`: no hay store de sesiones, a propósito) y la única forma de saber con qué cuenta estaba una pantalla era entrar a «Mi perfil». Decisión de Jean (2026-11-18): indicador visible en la barra.
- **Qué:** `AuthResult.displayName` (login y cambio de contraseña); cookie `vet_name` (`createNameCookie`/`clearNameCookie`, valor sin codificar porque `cookies().set` de Next ya aplica `encodeURIComponent`, ≤ 60 caracteres, no HttpOnly, TTL de la sesión) puesta en `login/page.tsx` y `settings/password/page.tsx`, borrada en `logoutAction`; `readSessionLabel` (mapper puro) y `SessionUserBadge` en `NavBar`.
- **Tests:** `sessionLabel.test.ts` (4), `SessionUserBadge.test.ts` (2), `sessionCookies.test.ts` (+3), y ajustados `actions.test.ts`, `login/page.test.ts`, `password/page.test.ts` (tres cookies en vez de dos). RED confirmado antes.
- **Gates:** `tsc --noEmit` ✅ · `vitest run` 232 archivos ✔ (11 saltados), 5814 passed / 166 skipped ✅ · `next build` ✅.
- **`wc -l`:** nuevos `sessionLabel.ts` 28, `SessionUserBadge.tsx` 15; `sessionCookies.ts` 80 → 101. `NavBar.tsx` 159 → 167 (ya incumplía el límite de 150 antes; no se reinterpreta la regla).
- **Evidence gate:** no hay guard nuevo: solo presentación, nada fiscal ni de autorización la lee. Radio de daño: si la cookie falta o está dañada, no se pinta el indicador; la sesión y la facturación no cambian. No impide ni detecta una cuenta abierta en varios equipos.
- **Corrección 2026-11-18 (PR siguiente):** la primera versión codificaba el valor y Next lo codificaba otra vez, y la barra mostraba «Recepci%C3%B3n». Los tests miraban el descriptor, no el `Set-Cookie`; ahora hay un test de ida y vuelta con `NextResponse`. Las sesiones iniciadas con la versión errónea se corrigen al volver a entrar.
- **Cuentas de puesto (2026-11-18):** si el nombre ya empieza con el rol («Recepción 1», «Administración»), la barra muestra solo el nombre y el muñeco, sin repetir «· Recepción» (`readSessionLabel`, sin acentos ni mayúsculas). Un nombre de persona sigue llevando el rol.
- **Abierto:** la sesión sigue sin límite por cuenta; un nombre cambiado en `staff_users` se ve distinto hasta el próximo ingreso de esa persona.

### Resolved — Plan O · O12: tipo de documento sugerido por la forma del número (2026-11-18)
- **Por qué:** Provet no trae tipo de documento del cliente (solo `id_number` / `vat_number`; EVIDENCIA §1.x, medido en sandbox). `inferIdentification` proponía CC para toda persona y un `PPT5201128` salía «Documento del cliente inválido» (visto en producción 2026-11-18); `901496663-1` con el cliente como persona, igual.
- **Qué:** `guessIdentificationType(número, "CC")` (`identificationGuess.ts`, nuevo): `^PPT\w+` ⇒ PPT, `^PEP\w+` ⇒ PEP, `\d{3,13}-\d` con DV válido (`parseNitInput`) ⇒ NIT; lo demás y todo lo que ya no es CC, sin tocar. `inferIdentification` la llama solo en la rama de persona. El número **no se modifica** (si Siigo/DIAN piden el PPT sin el prefijo, es un cambio de una línea). Código 48 del PPT: **confirmado** en el Anexo técnico de la factura electrónica de venta v1.9 (Res. DIAN 000165 de 2023, texto que aportó Jean, histórico de cambios, 13.2.1: «Se incluye el código 48 PPT (Permiso Protección Temporal)»). Campo del número (`cbc:CompanyID`, FAK21): 3..30 caracteres, «No se deben colocar 0 a la izquierda», «Los caracteres alfabéticos únicamente para adquirientes extranjeros o en el exterior»; NIT sin DV (el DV va en `@schemeID`). El anexo **no dice** si un PPT lleva o no el prefijo «PPT»; la tabla de tipos de documento vive en un Excel de la Caja de Herramientas DIAN, no en el texto. Ceros a la izquierda: la regla de validación de ese campo (FAK21, tipo «R» = rechazo, p. 376) solo rechaza si el ID **no viene informado** («ID de adquiriente no Informado»); lo de «no se deben colocar 0 a la izquierda» es una observación de la descripción del campo, no una regla de rechazo (revisado solo FAK21, no toda la tabla). La app no quita ceros (`cleanIdChars` solo limpia puntos, guiones y espacios); no se toca nada. Búsquedas web: sin hallazgos sobre rechazos por ceros.
- **Tests:** `identificationGuess.test.ts` (nuevo, 20: formas, no-casos, lo sugerido pasa el esquema estricto) y 1 caso en `provetToQueue.test.ts`. RED confirmado antes.
- **Gates:** `tsc --noEmit` ✅ · `vitest run` 230 archivos ✔ (11 saltados), 5805 passed / 166 skipped ✅ · `next build` ✅.
- **`wc -l` antes → después:** `provetToQueue.ts` 277 → 271. Nuevo: `identificationGuess.ts` 26.
- **Evidence gate:** no aplica (sugerencia, ningún guard nuevo: no bloquea ni habilita nada que el esquema estricto no decidiera ya). Radio de daño: un tipo mal sugerido se corrige en el cajón, como antes.
- **Abierto:** confirmar con la contadora si el PPT va con o sin el prefijo «PPT»; medir en producción cuántos clientes caen en cada caso.

### Resolved — Plan O · O10: filtros de la cola agrupados (2026-11-17)
- **Qué:** `queueFilterGroups.ts` (nuevo, puro: fijos, menú, «Otras (N)» = suma de las tres, nombre del botón si una está elegida, desaparece con 0 salvo seleccionada) y `QueueFilterBar.tsx` (nuevo: barra + menú `role="menu"`; Enter/Espacio abre, flechas mueven, Esc cierra y devuelve el foco, clic fuera cierra). `ConsultationQueue.tsx` solo cambia el bloque del `SegmentedControl` por `<QueueFilterBar>`. `SegmentedControl`: si el valor no está entre sus opciones (la vista elegida está en el menú) ninguna se marca, antes marcaba la primera. **Sin cambios en `queueFilters.ts`, contadores, reglas ni servidor.**
- **Tests:** `queueFilterGroups.test.ts` (nuevo, 7) y `QueueFilterBar.test.ts` (nuevo, 6). RED confirmado antes (módulos inexistentes). Tres tests de `ConsultationQueue.test.ts` afirmaban que «Anterior» y «Ya facturadas» eran botones de la barra: ahora afirman «Otras (N)» (cambio deliberado de diseño).
- **Gates:** `tsc --noEmit` ✅ · `vitest run` 229 archivos ✔ (11 saltados), 5782 passed / 166 skipped ✅ · `next build` ✅.
- **`wc -l` antes → después:** `ConsultationQueue.tsx` 507 → 502. Nuevos: `QueueFilterBar.tsx` 84 · `queueFilterGroups.ts` 40.
- **Evidence gate:** no aplica (solo presentación; ningún guard).
- **No medido:** Playwright no corrido (render estático; el menú abierto y el teclado no se probaron en navegador). Desvío del mockup: «Otras» queda a 4 px de los fijos (botón aparte con su borde), no pegado dentro de la misma tira.

### Resolved — Plan O · O9: filtro «Recibos por hacer» en el Historial (2026-11-17)
- **Decisión de alcance (Jean, 2026-11-17):** el Historial pagina en SQL, así que contar y sumar todos los pendientes exige servidor. Jean eligió «tocar el servidor» (lectura únicamente; Siigo y la escritura de «Recibo hecho» intactas).
- **Qué:** `status=Receipts` en `GET /api/invoice-history` (`historyReceiptsSql.ts`, nuevo: `payment_mode = 'credito' AND receipt_confirmed_at IS NULL AND status IN ('Accepted','Draft') AND (document_kind IS NULL OR document_kind = 'invoice')`, texto fijo, sin parámetros) y `counts.receipts` / `counts.receiptsTotal` (cuenta y suma de `form_snapshot.paidAmount` de TODOS los pendientes, sin depender del filtro ni de la búsqueda; mismo cast protegido que el orden por total). Cliente: `receiptsPending.ts` (nuevo: `isReceiptPending`, etiqueta, visibilidad, suma, textos R-04, fecha en Bogotá, `receiptPaymentMethod`), `ReceiptsPendingTable.tsx` (nuevo), `HistoryFilterBar` (segmento condicional + línea de suma), `InvoiceHistory` (tabla/vacío del filtro; `RejectionReason` movido a `RejectionReason.tsx`). Contrato: `counts` sin los dos contadores nuevos ⇒ `parseHistoryPage` devuelve `null` (no se rellena con 0). Tras «Recibo hecho» la página se relee (`page.tsx`) para que cuenta y suma vengan del servidor.
- **Corrección de O8 de paso:** `buildInvoiceHistory` escribe «Pendiente» como relleno cuando no hay forma de pago; el aviso decía «… en pendiente». `receiptPaymentMethod` lo trata como vacío (aviso y tabla).
- **Tests:** `receiptsPending.test.ts` (nuevo, 14), `InvoiceHistory.recibos.test.ts` (nuevo, 8), SQL/esquema/contrato en `invoiceHistoryRead.test.ts`, `invoiceHistoryQuery.test.ts`, `invoiceHistoryPage.test.ts`, `route.test.ts`. RED confirmado antes (11 fallos). SQL probado en Postgres 16 real con 7 filas (crédito pendiente, borrador sin `document_kind`, ya marcada, contado, anulada, nota crédito, importe ilegible): cuenta 3, suma 227.500.
- **Gates:** `tsc --noEmit` ✅ · `vitest run` 227 archivos ✔ (11 saltados), 5769 passed / 166 skipped ✅ · `next build` ✅.
- **`wc -l` antes → después:** `InvoiceHistory.tsx` 538 → 533 · `invoiceHistoryRead.ts` 247 → 247 · `invoiceHistory.ts` 485 → 485. Nuevos: `receiptsPending.ts` 49 · `ReceiptsPendingTable.tsx` 83 · `RejectionReason.tsx` 18 · `historyReceiptsSql.ts` 17; `HistoryFilterBar.tsx` 69 → 80.
- **Evidence gate:** no aplica (lectura de lo que la app ya guarda; no es un guard de emisión). Radio de daño: si el filtro fallara, el Historial seguiría igual en «Todos»; no se emite ni se anula nada.
- **No medido / límites:** Playwright no corrido (render estático). Una fila a crédito con `paidAmount` ilegible cuenta en el total pero suma 0 en «por abonar». El importe se muestra como `$142.500` (formato `formatCOP` de la app), no `$ 142.500` como en el mockup.

### Resolved — Plan O · O8: aviso de recibo de abono con datos y atajos (2026-11-17)
- **Qué:** `creditReceiptNotice(número, {total, paymentMethod}?)` arma el título y el detalle con el total y la forma real de la fila (vacía ⇒ se omite, no se inventa; sin datos ⇒ el texto de antes). `CreditReceiptAlert` recibe `total`/`paymentMethod` y suma «Abrir Siigo Nube ↗» (`<a target="_blank" rel="noopener noreferrer">` a `SIIGO_NUBE_URL`, constante sin IDs de cuenta) y «Copiar número» (`navigator.clipboard`, «Copiado» al éxito; sin portapapeles no pasa nada: el número está en el título). Ambos atajos también en solo lectura; confirmado ⇒ solo la nota. `InvoiceHistory.tsx` solo pasa dos props que la fila ya tenía. Sin cambios de servidor ni lectura nueva.
- **Tests:** `creditModeView.test.ts` +4 y `CreditModeParts.test.ts` (nuevo, 3). RED confirmado antes (5 fallos). `InvoiceHistory.credito.test.ts`: el título esperado cambia a «Recibo de abono pendiente · FE-1-2190» y los «no contiene» siguen el texto nuevo.
- **Gates:** `tsc --noEmit` ✅ · `vitest run` 225 archivos ✔ (11 saltados), 5743 passed / 166 skipped ✅ · `next build` ✅.
- **`wc -l` antes → después:** `creditModeView.ts` 54 → 71 · `CreditModeParts.tsx` 64 → 78 · `InvoiceHistory.tsx` 538 → 538 (delta 0).
- **Evidence gate:** no aplica (sin guard; solo presentación).
- **No medido:** el botón de copiar en navegador real (Playwright no corrido; el componente se probó con render estático).

### Resolved — Plan O · O3: «Sin cobro» fuera de «Listas para facturar» (2026-11-17)
- **Qué:** `isZeroTotalClosed` (`queueZeroTotal.ts`, nuevo): `closed` + `total === 0` + sin `hasCreditNote` + sin `fullyReversed`. Filtro nuevo `zero` «Sin cobro (N)» entre «Sin finalizar» y «Falta mapear»; solo se muestra con N > 0 (o seleccionado), con línea explicativa y vacío propio. Fuera de corte y «ya facturada a mano en Siigo» siguen en sus filtros. Total negativo no se esconde. Sin cambios en servidor ni en la regla de emisión (D24 sigue bloqueando).
- **Decisión de estructura:** para cumplir «delta ≤ 0» en `ConsultationQueue.tsx`, la lógica de filtros (tipo, opciones, `filterByQueueFilter`, `countByQueueFilter`, `isUnmappedBillable`, `isOutsideCutoff`) se movió tal cual a `src/mappers/queueFilters.ts` (nuevo) y el componente la re-exporta (los imports de `ConsultationQueue.test.ts` no cambian).
- **Tests:** `queueZeroTotal.test.ts` (nuevo, 8: tabla de verdad + «closed + zero = lo que era Listas»). RED confirmado antes (módulos inexistentes). `ConsultationQueue.test.ts`: 4 `toEqual` de contadores ganan `zero: 0`; resto sin editar.
- **Gates:** `tsc --noEmit` ✅ · `vitest run` 224 archivos ✔ (11 saltados), 5736 passed / 166 skipped ✅ · `next build` ✅.
- **`wc -l` antes → después:** `ConsultationQueue.tsx` 544 → 507 (−37). Nuevos: `queueFilters.ts` 67 · `queueZeroTotal.ts` 11.
- **Evidence gate:** no aplica (no es guard de emisión: solo reubica una fila entre filtros de la cola).
- **No medido:** si los $ 0 reales son solo el control de cortesía (código 504) o hay otros; no lo sé. La fila sigue mostrando su badge de siempre («Por facturar» + nota de O2), no «Sin cobro» como en el mockup (`QueueCells.tsx` no está en el alcance de O3).

### Resolved — Plan O · O4: aviso tras prueba de credenciales (2026-11-17)
- **Qué:** `TestResult` (exportado) agrega, solo en el resultado `ok`, el texto «Funciona. Esto no las guarda: póngalas en Vercel Producción y haga Redeploy.» (H-5). `rejected`/`unavailable` y el resto del formulario sin cambio; no se loguean llaves.
- **Tests:** `CredentialsForm.test.ts` +1 (aviso solo con `ok`; ausente en `rejected`, `unavailable` y render inicial). RED confirmado antes (`TestResult` no existía).
- **Gates:** `tsc --noEmit` ✅ · `vitest run` 5728 passed / 166 skipped ✅ · `next build` ✅.
- **`wc -l`:** `CredentialsForm.tsx` 240 → 240 (delta 0, regla de §1.3).
- **Evidence gate:** no aplica (sin guard; solo texto).

### Resolved — Plan O · O2: total $ 0 con motivo visible (2026-11-17)
- **Qué:** en el cajón, una consulta con D24 por total $ 0 (`values.paidAmount <= 0`) muestra «Total $ 0 · nada que facturar» como primera razón de «Para emitir falta» y oculta la franja «Total/Pagado/Cuadra» (y su globo). `reviewTitle` (tooltip de la fila) dice lo mismo para filas con `total <= 0` no revertidas; en modo directo la nota de la fila ya traía D24. Sin cambio de regla: D24 sigue bloqueando; total > 0 idéntico; botón apagado.
- **Tests:** nuevo `components/zeroTotalRows.test.ts` (9; RED confirmado antes: 3 fallos + 1 coincidente). `TODAY_CELLS` de `QueueRowActions.test.ts` (total 1000) intacto.
- **Gates:** `tsc --noEmit` ✅ · `vitest run` 5727 passed / 166 skipped ✅ · `next build` ✅.
- **`wc -l` antes → después:** `QuickEditDrawer.tsx` 596 → 595 · `QueueRowActions.tsx` 125 → 126 (archivo sin tope de delta en §1.3 para O2; ya bajo 150).
- **Evidence gate:** no aplica (sin guard nuevo; solo texto sobre un bloqueo existente).

### Resolved — Plan O · O1: filas `pending` con un solo motivo (2026-11-17)
- **Qué:** una fila `pending` (venta abierta en Provet, sin líneas a propósito, H-1/H-2) ya no muestra «Líneas: $0», «no cuadran», motivo de respaldo ni «+N». `QuickEditDetail.provetPending` (solo presente si `pending`; el detalle `closed` queda idéntico) apaga D11/D13/D14 en `emissionBlockers`; el cajón conserva el bloqueo con D4 «Sin finalizar en Provet» en la regla compartida. `QueueCells` oculta «Líneas: $0»; el cajón oculta alerta de totales, aviso de respaldo, casilla del neto, nota de descuadre y franja «Total/Pagado/Cuadra».
- **Tests:** nuevos `emissionEligibility.pending.test.ts` y `components/pendingRows.test.ts` (RED confirmado antes: 4+2 fallos). `emissionEligibility.test.ts` sin editar.
- **`/code-review high`:** 1 hallazgo (el cajón de una fila `pending` quedaba sin ningún bloqueo al quitar D11/D13/D14 → podía emitirse). Corregido (D4 en la regla compartida) con test.
- **Gates:** `tsc --noEmit` ✅ · `vitest run` 5718 passed / 166 skipped ✅ · `next build` ✅.
- **`wc -l` antes → después:** `emissionEligibility.ts` 149 → 150 · `QuickEditDrawer.tsx` 597 → 596 · `consultationQueue.ts` 599 → 599 · `QueueCells.tsx` 94 → 94 · `QueueRowActions.tsx` 125 (sin cambio: su nota sale de los bloqueadores).
- **Evidence gate (§2):** 1 documentado (`route.ts:227`, no se inventa defensa) · 2 `status` de Provet ya decide · 3 medido en #17162 · 4 si fallara, la fila sigue bloqueada por D4; nada nuevo se habilita.

### Resolved — Plan D · D3b: interruptor de Ajustes para «Facturar directo» (2026-11-16)
- **Qué:** `docs/sql/SQL_D_emision_directa.sql` (nuevo): `catalog_mapping.direct_emission_enabled boolean NOT NULL DEFAULT false`, aditiva e idempotente. `catalogMappingSchema.directEmissionEnabled: z.boolean().optional()` (ausente = apagado; serializa igual que hoy) y `reconcileMapping` lo conserva. `GET /api/catalog-mapping` lo devuelve (`false` sin fila; NULL o no booleano ⇒ 503, nunca «encendido»). `PUT` (solo admin, como hoy): `COALESCE($11::boolean, …)` ⇒ un mapeo sin el campo conserva el valor; la pre-imagen `previousDirectEmissionEnabled` alimenta la auditoría (`config.catalog_mapping` con `directEmissionFrom`/`directEmissionTo`; actor por `withAudit`). `POST /api/invoices`: la misma consulta de `readCatalogMapping` trae la columna; solo `true` literal enciende (no booleano ⇒ `console.error` y apagado). Justo después de esa lectura y antes del claim, de la autenticación de Siigo y de F.8: `origin: "direct"` apagado ⇒ 409 `direct_emission_disabled` (mismo código y texto de E.2, una sola función `directEmissionDisabled()`). La comprobación de E.2 (`DIRECT_EMISSION_ENABLED`) no cambia y sigue primero. El cajón (`origin` ausente o `drawer`) no la lee.
- **Arnés:** `pgRouteHarness.createEmissionSchema` aplica el SQL real (`directEmissionScript`) y **cambia solo el default a `true`** en los esquemas de prueba, para que E.4 (escrito antes del interruptor) siga probando solo la variable de Vercel sin editarse. El default real (`false`, NOT NULL) se prueba aparte sobre una tabla vacía con el mismo script. `scripts/medir-memoria/schema.ts` carga el SQL y devuelve el default a `false`, como en producción.
- **Tests (RED confirmado antes de la lógica):** `catalogMapping.test.ts` +3 (sin el campo ⇒ sin clave y bytes iguales; `true`/`false` aceptados, `null`/`"true"`/`1`/`0` rechazados; `reconcileMapping` lo conserva). `auditEvent.test.ts` +3 (cambio ⇒ from/to; sin cambio o sin pre-imagen ⇒ solo versiones). `catalog-mapping/route.test.ts` +8 (GET sin fila ⇒ `false`; GET `true`/`false`; NULL o texto ⇒ 503; PUT admin ⇒ COALESCE, pre-imagen y evento con actor; PUT sin el campo ⇒ `$11` null; empleado ⇒ 403 sin consulta; no booleano ⇒ 400). `invoices/route.test.ts` +10 (apagado, NULL, ausente, `"true"`, `1` ⇒ 409, 0 claim, 0 autenticación de Siigo, 0 POST, auditado `blocked`; encendido ⇒ igual que E.2; cajón con Ajustes apagado ⇒ 200; una sola consulta a `catalog_mapping`; base ilegible ⇒ 503 para los dos, sin claim). `.pg`: `invoices/route.concurrency.pg.test.ts` bloque nuevo D3b +3 (apagado con 5 directos en Siigo ⇒ esos terminan 200 o 409; los 5 enviados después ⇒ 409 con 0 claim y 0 POST; cajón emite en la misma consulta; script real NOT NULL, default `false`, idempotente) y `catalog-mapping/route.pg.test.ts` +1 (guarda, eco de la pre-imagen, se conserva si se omite). Ajustados (sin cambiar lo que prueban): el mock de `catalog_mapping` de `invoices/route.test.ts` devuelve el interruptor encendido; los A2 de `catalog-mapping/route.test.ts` comparan `params.slice(8, 10)` (llegó `$11`); `EMPTY_MAPPING` del test con `directEmissionEnabled: false`. E.2 (unitario) y E.4 (`.pg`) verdes sin editar sus casos.
- **Evidence gate:** (1) No es comportamiento de proveedor: es configuración propia; ni Siigo ni Provet documentan nada que implementar. (2) Sin campo nativo: el interruptor vive en `catalog_mapping`, como `invoice_payment_mode` de A2. (3) Posible en los datos de la clínica: sí, es un valor que pone un admin; base ilegible o columna NULL es posible en una avería. (4) Radio de daño: solo puede **rechazar** un `origin: "direct"` antes del claim. Si dispara mal (apagado sin querer o base ilegible), [Facturar] da 409 y se usa [Revisar y facturar], el camino de hoy; ninguna factura del cajón se bloquea. Riesgo aceptado (plan §8): un directo que leyó «encendido» antes del apagado puede terminar.
- **`/code-review high`:** 7 hallazgos. 4 corregidos: valor no booleano ahora con `console.error`; una sola función para el 409 de los dos interruptores; el `.pg` espera con `untilInFlight`; estilo de `directEmissionChange`. 2 sin cambio: el 503 del cajón sin la columna (contrato de «SQL antes del merge», igual que A2) y el directo en curso al apagar (criterio del plan). 1 omitido: el default `true` del arnés (necesario para no editar E.4; documentado arriba).
- **Gates:** `tsc --noEmit` 0 · `vitest run` con `TEST_PG_URL` (Postgres 16 local) 229 archivos ✔ (0 saltados), 5.838 tests ✔ (0 saltados) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` (antes → después):** `catalogMapping.ts` 575 → 578 (+3, tope de §1.3) · `auditEvent.ts` 826 → 829 (+3, tope). Sin cambios: `ConsultationQueue.tsx` 575, `QuickEditDrawer.tsx` 594, `emissionEligibility.ts` 149, `QueueCells.tsx` 94, `paymentMode.ts` 147. Fuera del límite (`src/app`): `invoices/route.ts` 1104 → 1129, `catalog-mapping/route.ts` 239 → 250.
- **SQL en producción (2026-11-16, «correlo tu» de Jean):** antes, `catalog_mapping` sin la columna; se corrió el `ALTER` del script (transacción, `lock_timeout` 5 s) en el proyecto Supabase `fact-elect-vet`. V-consulta: `direct_emission_enabled` `boolean`, NOT NULL, default `false`; fila `id = 1` = `false`. Nada se enciende hasta que un admin lo active en Ajustes (D5b) y `DIRECT_EMISSION_ENABLED=true` en Vercel.
- **Pendiente:** ninguno de D3b. Merge solo con «mergea» de Jean. Siguiente: D4 (Sonnet, mockup).

### Resolved — Plan D · D3: un solo envío para cajón y directo (2026-11-16)
- **Qué:** `src/services/invoiceEmissionClient.ts` (nuevo, 126 líneas): `emissionBody`, `gateRefusal`, `submitEmission(deps, target, values, { settings, confirmedExternalMatches })` ⇒ `not_sent` / `accepted` / `pending` / `rejected` / `external_match` / `held` / `failed`, y `emissionToast` (E-13). `deps.request`/`newKey`/`onRetry` inyectables. Movido de `page.tsx` (`handleSubmit`) sin cambiar el armado: mismo `buildInvoicePayloadFromQuickEdit`, mismo cuerpo, una `Idempotency-Key` por envío en los 5 reintentos, `SERVER_RETRIED_CODES`, F.8, M.4. El directo añade `origin: "direct"` al final; el cajón no lleva `origin`. `src/hooks/useInvoiceEmission.ts` (nuevo): `isSubmitting`, `emittingId`, `retryAttempt`, error, F.8 con su `target` (un reenvío directo sigue siendo directo), retenciones M.4 y su avance por `verifiedPollSeq`, `ref` síncrona contra el doble clic (§3). `page.tsx`: `handleSubmit` delega en el hook (el cajón sigue leyendo la selección actual, también en el reenvío F.8). `QueueMeta.directEmission?` + `directEmissionFromMeta` (solo `true` literal enciende); `useConsultationQueue` expone `directEmission` (`false` sin fetch, ausente o tras error). Sin cambio visible: nadie lee aún `directEmission` ni `emittingId`.
- **Tests:** `invoiceEmissionClient.test.ts` (23): cuerpo del cajón = literal capturado **antes** del cambio (con y sin F.8, fecha fija), directo = cajón + `,"origin":"direct"` byte a byte, misma clave en los 5 reintentos y clave nueva por envío, `requests_limit` sin reintento, Accepted/pendiente/Rejected (texto E-08), 409 F.8 ⇒ `external_match`, `consultation_already_claimed`, red y 2xx ilegible ⇒ `held` (`emission_response_lost`), 504 sin JSON ⇒ `held`, 409 `direct_emission_disabled` ⇒ `failed`, gate cerrado / sin detalle / línea sin mapear ⇒ 0 envíos. `consultationQueueCache.test.ts` +3 (`directEmission` ausente o sin meta ⇒ `false`). RED confirmado (módulo y export inexistentes). Tests del cajón, `emissionEligibility.test.ts`, `provetToSiigo.contado.golden.test.ts` y `noCtrlEnter.test.ts` intactos.
- **Evidence gate:** no aplica (sin guard nuevo; mueve el envío existente).
- **`/code-review high`:** 6 hallazgos; 3 corregidos (`onDone` cierra solo el cajón de esa consulta; gate cerrado ya no marca «enviando» un instante; `submit` estable vía `ref`); 3 omitidos: reenvío F.8 directo con detalle de la primera lectura (D6 revalida la firma antes de reenviar), `emittingId` sin lector (lo usa D6, §1.1), tipo `ToastTone` importado desde `components/` (solo tipo).
- **Gates:** `tsc --noEmit` 0 · `vitest run` 218 archivos ✔ (11 saltados), 5.647 tests ✔ (162 saltados) · `env -u NODE_ENV npx next build` ✔. ⚠️ `src/app/api/invoice-history/[invoiceId]/receipt/route.test.ts` (A2, no tocado) falló 2 de 7 corridas completas y pasa solo y en las 3 últimas: intermitente previo, fuera de D3.
- **`wc -l` (antes → después):** `page.tsx` 632 → 518. Sin cambios: `ConsultationQueue.tsx` 575, `QuickEditDrawer.tsx` 594, `emissionEligibility.ts` 149, `QueueCells.tsx` 94, `paymentMode.ts` 147, `catalogMapping.ts` 575, `auditEvent.ts` 826. Nuevos: `invoiceEmissionClient.ts` 126, `useInvoiceEmission.ts` 110 (`src/hooks`, fuera del límite).
- **Pendiente:** ninguno de D3. Siguiente: D3b (Opus; SQL a mano de Jean antes del merge).

### Resolved — Plan D · D2: máquina de estados de la confirmación (2026-11-16)
- **Qué:** `src/mappers/directConfirmState.ts` (nuevo, 87 líneas). Estados `idle{last?}` / `confirming{id, firma}` / `emitting{id, firma}`; acciones `ask(id, lectura)`, `cancel(motivo)`, `rowsChanged(lecturas)`, `confirm(id, lectura)`, `settled`. `stepDirectConfirm` ⇒ `{ state, effect }`; el único efecto es `{ type: "emit", id, firma }`, y solo lo produce `confirm` sobre la fila en confirmación con la misma firma y lectura `ready`. `reduceDirectConfirm` (forma `useReducer`) y `cancelAnnouncement` (textos de §4.1: «Cambió en Provet o en el estado · revise», «Se canceló la confirmación de #id»; `not_ready` sin texto, lo dice el aviso de la fila). La lectura (`kind`, `signature`) viene de `rowEmitReadiness`: ninguna regla de elegibilidad aquí.
- **Decisiones:** una sola fila en `confirmando` (pulsar otra la mueve); `ask` sobre una fila no lista no confirma, y sobre la fila en confirmación ya no lista la cancela en el acto; `emitiendo` ignora `ask`, `cancel` y `rowsChanged`; `settled` no lleva id (una emisión por pestaña, §3) para que un id equivocado no deje la pestaña atascada en `emitiendo`.
- **Tests:** `directConfirmState.test.ts` (31): cada transición de §4.1, cada fila de la tabla de invalidación (firma distinta, no lista, desaparece, pestaña/cajón/celular/sesión/Esc), dos `confirm` seguidos ⇒ 1 efecto, firma vieja ⇒ reposo sin efecto, `emitiendo` inmune. RED confirmado (módulo inexistente). 6 mutaciones a mano, todas detectadas.
- **Evidence gate (§10 del plan):** 1) No es comportamiento de proveedor: es la confirmación interna de la UI; Siigo no documenta un paso así. 2) No hay campo nativo; la cerradura fiscal sigue siendo el claim (`acquireInvoiceClaim`), que esta máquina no sustituye. 3) Sondeos que cambian la fila durante la confirmación: posibles (cola cada 20 s, estado cada 5/10 s); cuántas confirmaciones se invalidarán en la práctica: **No lo sé**. 4) Si dispara mal: invalidación falsa ⇒ la persona vuelve a pulsar [Facturar] (un clic); falta de invalidación ⇒ emitiría datos distintos a los mostrados, por eso `confirm` revalida firma y `ready` en el mismo paso.
- **`/code-review high`:** 6 hallazgos; 2 corregidos (`settled` sin id, `ask` sobre la fila confirmada no lista); 4 omitidos: efecto con `useReducer` (lo resuelve D6 llamando `stepDirectConfirm` en el manejador con `ref`), caducidad de `last` (decisión de presentación de D5/D6), test de «otro objeto» (cubierto en D1), `emitting.signature` (D6 la puede usar al enviar).
- **Gates:** `tsc --noEmit` 0 · `vitest run` 217 archivos ✔ (11 saltados), 5.621 tests ✔ (162 saltados) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` (antes → después):** sin cambios en §1.3: `ConsultationQueue.tsx` 575, `QuickEditDrawer.tsx` 594, `page.tsx` 632, `emissionEligibility.ts` 149, `QueueCells.tsx` 94, `paymentMode.ts` 147, `catalogMapping.ts` 575, `auditEvent.ts` 826. Nuevo: `directConfirmState.ts` 87.
- **Pendiente:** ninguno de D2. Siguiente: D3 (Opus).

### Resolved — Plan D · D1: lectura «¿lista?» y crédito en la regla (2026-11-16)
- **Qué:** `src/mappers/quickEmitReadiness.ts` (nuevo, 88 líneas): `rowEmitReadiness(row, ctx)` ⇒ `kind` (`hidden`/`ready`/`blocked`), `blockers`, `reasons` (título del [Facturar] gris), `noteReasons` + `note` (§5: sin D1–D7/D15, sin « · use Revisar»/« en Revisar», unidos por « · » hasta `NOTE_MAX_CHARS` = 72 contando el «+N»; se calibra en D5), `focus` (primer bloqueador con `target`, `fiscal`), `summary` (total = `sumQuickEditItems`, nombre que lleva la factura, documento, correo, teléfono, etiqueta de crédito, modo), `signature` y el `detail`/`values` que comprobó la regla (D6 los envía sin reconstruirlos). Solo lee bloqueadores; ninguna condición nueva. `emissionEligibility.ts`: `withPaymentMode(values, mode)` exportada, `DirectContext.paymentMode`, `directEmissionBlockers` la aplica (V-3). `QuickEditDrawer.tsx:140` usa `withPaymentMode` (0 neto).
- **Desvío del plan (§1.2):** `blockerNote` **no** cambia a «+N»: su literal («y N más») está en `emissionEligibility.test.ts`, que debe quedar verde sin editar. El «+N» vive en `rowNote` (archivo nuevo).
- **Firma:** además de lo de §4.1 incluye el formulario sin tocar entero (mitades del nombre, dirección y ciudad por defecto de Ajustes, responsabilidad fiscal), comprobante, vendedor y producto de respaldo: cualquier cambio de Ajustes durante la confirmación la invalida.
- **`ReadinessContext.unmappedItems` es obligatorio:** omitirlo no puede leerse como «todo mapeado».
- **Tests:** `quickEmitReadiness.test.ts` (97): tabla compartida de 28 casos × crédito/contado contra el cajón renderizado (`ready` ⇔ cajón sin tocar habilitado y ninguna condición D1–D7/D28), hidden, blocked, nota, foco, resumen, firma. `emissionEligibility.test.ts` +3 al final (`withPaymentMode`, V-3, cajón en crédito), sin editar literales existentes. RED confirmado (módulo inexistente; V-3 2 rojos). 7 mutaciones a mano, todas detectadas.
- **Evidence gate (§10 del plan):** 1) No es comportamiento de proveedor: es la regla interna del cajón (`emissionBlockers`), ya probada; el directo no inventa condiciones. 2) Lo nativo ya se usa (estado de Provet, `consultation.invoice` vía `queueState`, corte F.3, claim); el servidor conserva todos sus guards. 3) Notas crédito y `sum_total` negativo: medidos en el tenant real. Filas sin correo o consumidor final: posibles; frecuencia y fracción de filas `ready`: **No lo sé** (se cuenta en la UI al activar). 4) Falso «no lista»: se usa el cajón (un clic). Falso «lista»: sale a la DIAN una factura con datos no revisados; en crédito no se anula desde la app. Por eso la franja de §6 y el foco en [Cancelar] (D5/D6).
- **`/code-review high`:** 6 hallazgos; 5 corregidos (nombre del resumen, `unmappedItems` obligatorio, firma con Ajustes, `detail`/`values` expuestos, `rowNote` O(n)); 1 omitido (dedup compartido con `blockerNote`: no cabe en `emissionEligibility.ts` ≤ 150).
- **Gates:** `tsc --noEmit` 0 · `vitest run` 216 archivos ✔ (11 saltados), 5.590 tests ✔ (162 saltados) · `env -u NODE_ENV npx next build` ✔.
- **`wc -l` (antes → después):** `emissionEligibility.ts` 145 → 149 · `QuickEditDrawer.tsx` 594 → 594 · `quickEmitReadiness.ts` nuevo 88. Sin tocar: `ConsultationQueue.tsx` 575, `page.tsx` 632, `QueueCells.tsx` 94, `paymentMode.ts` 147, `catalogMapping.ts` 575, `auditEvent.ts` 826.
- **Pendiente:** ninguno de D1. Siguiente: D2 (Opus).

### Resolved — Plan D · D0: registro del plan (2026-11-16)
- **Qué:** `docs/PLAN_FACTURAR_DIRECTO.md` (aprobado por Jean, con sus respuestas P1–P8) queda registrado en `docs/README.md`. `docs/AUDIT_REPORT.md` §22.9: E.3 y E.5–E.9 sustituidas por el plan D; E-01 y E-02 marcadas como reemplazadas; E.1, E.2, E.4 y E.10 reutilizadas. Estado de D0 en la tabla de ejecución del plan.
- **Código:** ninguno. `src/` sin cambios.
- **Gates:** `tsc --noEmit` 0 · `vitest run` 215 archivos ✔ (11 saltados), 5.490 tests ✔ (162 saltados) · `env -u NODE_ENV npx next build` ✔. Solo documentación.
- **`wc -l`:** no aplica (sin código tocado).
- **Pendiente:** ninguno de D0. D1 es la siguiente (Opus).

### Open items

The planned scope of `docs/proyecto/PROJECT_REQUIREMENTS.md`, `docs/proyecto/AGENT_WORKFLOW_RULES.md`
and `docs/proyecto/UI_UX_DESIGN_SPEC.md` is exhausted once chat 6b (CSP) lands. Everything
below is post-plan work, ordered by what blocks it.

**Blocked on production credentials (cannot be closed from the code):**
- The real shape of a populated `stamp` with a CUFE has never been observed. The
  documented shape matches `siigoInvoiceRawResponseSchema`, but it remains
  DOCUMENTED, not OBSERVED.
- Which electronic `documentTypeId` belongs to this account is unknown. The
  earlier claim that the sandbox held no electronic type was **false**: 74
  electronic FV types and 19 electronic NC types exist there. The blocker is
  ownership, not existence.
- Whether the `document_settings` error came from a `NoElectronic` type or from
  permissions is indistinguishable without the production account.
- `stamp.send: true` behaviour cannot be exercised in sandbox.
- `consultationitem` vs `invoicerow` mapping and the dosage / fractional
  quantity rules need production data.
- Provet `/item/` returns 403 with the current integration credentials, so the
  queue still derives mappable items from time-windowed consultations.
- Six `Draft` invoices with an empty `cufe` remain in the database. A cleanup SQL
  script is prepared; it runs on production cutover day.
- Siigo production credentials and the clinic's real Provet Cloud account must be
  requested by the owner.

**Blocked on an operational decision by the owner:**
- **D1 — password hashing.** ✅ **CERRADO 2026-09-17 (sesión 17)**, junto con
  A-3 y en la misma entrega, precisamente porque ambos obligan a regenerar los
  hashes en Vercel y separados habrían hecho pasar a la dueña por ese trámite
  dos veces. `authenticate()` ya no usa SHA-256 sin sal: `src/services/passwordHash.ts`
  implementa `scrypt` con sal por credencial y formato autodescriptivo
  `scrypt.N.r.p.sal.derivada`, así que subir el factor de trabajo más adelante
  es una regeneración de credenciales y no otra migración de código. El formato
  viejo se **rechaza** (reportado como `missing_credentials`, fallo de
  despliegue), no se acepta como fallback. **A-2 queda cerrado de hecho**: el
  comentario falso que documentaba ya no describe el sistema.
  **✅ Desplegado el 2026-09-17.** Los dos hashes se regeneraron con
  `scripts/gen-password-hash.ts`, se rotó `JWT_SECRET` y se cambiaron las
  contraseñas subyacentes. Login verificado en local y en producción. El camino
  hasta ahí no fue limpio: ver **"Incidente de despliegue"** en
  `## Last Update`, que es de donde salen las tres leyes nuevas del
  proyecto.
- **Vercel Hobby → Pro.** Hobby forbids commercial use on two independent
  grounds: being paid to build the site, and the site processing billing. Hobby
  also retains runtime logs for **1 hour**, which is unworkable for a legal
  invoicing system — a 20:00 emission failure is undiagnosable by 08:00.
- **`Partner-Id` regex.** *(Resuelto en T10, 10.5 — ver «Resolved — Tarea 10»; texto histórico.)* `siigoApi.ts:26` accepts hyphens
  (`/^[A-Za-z0-9-]+$/`); Siigo documents it as alphanumeric without special
  characters. **Deliberately not tightened**: doing so blind could invalidate a
  value already configured in production. Verify the real value first.

**Technical sessions, no external blocker:**
- **Chat 6b — Content-Security-Policy. Phase 1 shipped, phase 2 pending.**
  `Content-Security-Policy-Report-Only` is live in `vercel.json`. Phase 2 is a
  one-word key change, `Content-Security-Policy-Report-Only` →
  `Content-Security-Policy`, in a single line of `vercel.json`, **and only after
  a report-only window comes back clean in a preview deployment**. Nothing else
  changes. The `global-error.tsx` inline-style concern that used to sit here was
  **refuted by measurement** and is closed.
- **Next.js migration — NEXT SESSION, elevated above everything else in this
  list.** 14.2.35 is EOL and unpatchable, and carries 27 open advisories
  (2 critical, 10 high) plus the accepted CVE-2026-44581. The target is **the
  latest release of the 16.x branch at migration time**, not a fixed number:
  Next.js has shipped monthly security releases since July 2026, so any version
  written down here expires within weeks. Do not go to 15.x — Maintenance LTS
  ends 2026-10-21. Note that Next 16 renames `middleware.ts` to `proxy.ts` and
  moves it to the **Node** runtime, not configurable; the API surface
  (`NextRequest`, `NextResponse`, `config.matcher`) is unchanged, so the move is
  an `mv` plus a function rename.
- **`vitest.config.ts` → `.mts`.** Deferred since chat 5: line 7 uses
  `__dirname`, and renaming alone breaks the `@` alias.
- **150-line cap remediation:** `creditNote.ts` (154), `siigoApi.ts` (205),
  `invoices/route.ts` (174), `QuickEditDrawer.tsx` (172), `app/page.tsx` (370).
- **Rounding collision on `sum_total`.** Siigo recomputes each item total as
  `Round(Quantity * UnitPrice - Discount, 2)`. Reading Provet's
  `invoicerow.sum_total` verbatim can diverge by one peso and trigger
  `invalid_total_payments`.
- **Catalogue without `GET /item/`.** Two untried routes: `expose_consultation_item`
  on `invoicerow` returns the item `code` and `name` inline, and Provet added
  `POST /item/export/start/` and `GET /item/export/status/` on 2026-08-20 —
  different endpoints, possibly different permissions.
- **Re-verify the Vercel function limits.** `EVIDENCIA §3.1` states functions cut
  the connection between 10 and 60 seconds; Vercel's own documentation states
  **300 s on Hobby**. If true, the 20-second polling design rests on a constraint
  that no longer holds. Related: Siigo recommends waiting **≥120 s** before
  timing out on invoice and credit-note creation, so a function cutting at 10 s
  would abort emissions Siigo does process.
- **Provet pagination review.** Rate limits are per endpoint over a rolling 60 s
  window, and a custom `page_size` consumes requests proportionally: asking for
  500 with a default of 50 counts as 10 requests.
- **Provet financial period lock.** `financial_period_lock_date` on
  `GET /settings/department/<id>/` blocks back-dating invoices, payments and
  credit notes. It appears in no project document.
- **`invoices.emitted_by` proposed, not implemented** — see the A6 analysis
  above. Awaiting the owner's decision.
- **No component tests.** `vitest.config.ts` runs `environment: "node"` over
  `src/**/*.test.ts` only, with no jsdom or Testing Library. Deliberate: keep
  decisions in pure `.ts` mappers and the `.tsx` thin.

**Documentation corrections owed:**
- **Resolución 948 health-sector fields do not apply.** A veterinary clinic is
  not an SGSSS provider, so `healthcare_company`, `operation_type`, CUCON and the
  EPS/ADRES/SOAT/ARL catalogues are out of scope. Remove the "if applicable" from
  `docs/proyecto/PROJECT_REQUIREMENTS.md §1.2.4` so no future agent implements it.
- **Missing from the error table:** `invalid_dian_resolution` (the electronic
  resolution has exceeded its date and/or consecutive range),
  `document_settings`, `blocked_transactions`, `duplicated_document`.
- **Siigo blocks the API user** when errors exceed **80% of total requests over
  7 days**. This collides with a sandbox that returns 500 on roughly 1 in 10
  emissions and with the "fail loudly" architecture.
- **Siigo's own documentation contradicts itself three times** on the credit-note
  `reason` enum: the field table says "1 to 5", the DIAN reason table lists
  1, 2, 3, 4, 6, 7, and the OpenAPI schema says 1–6. **Do not pin a Zod enum from
  the docs.** Annulment is code **2**.

**Infrastructure:**
- **Confirmado en sesión 14 (2026-09-16): Jean está en el tier gratis de
  Supabase ("la más básica").** Deja de ser "pendiente de confirmar" — ya se
  sabe que trae dos riesgos reales para la tabla `invoices` (registros
  fiscales, no datos descartables): (a) el proyecto se pausa solo tras ~1
  semana sin actividad, y la próxima emisión al volver podría fallar hasta
  reactivarlo a mano en el panel; (b) **sin backups automáticos / sin PITR**
  — un borrado o corrupción accidental en `invoices` no tiene forma de
  restaurarse. El tamaño de la tabla NO es el problema: con el volumen de
  esta clínica, incluso a 100 facturas/día durante 5 años son ~300 MB,
  cómodo dentro del límite de 500 MB del tier gratis — el riesgo es pausa +
  falta de backup, no espacio. **Sin decisión tomada todavía** sobre si/cuándo
  subir de tier — Jean lo decide, candidato natural para la misma sesión de
  infraestructura que trate Vercel Pro.
- ~~`vercel.json` pins `"regions": ["iad1"]` (Washington) while Supabase sits in
  `us-east-2` (Ohio).~~ **Resuelto en la Tarea 1.8 (2026-10-02):** `"regions": ["cle1"]`
  (Cleveland, mismo metro que `us-east-2`). Latencia no medida aún.

---

> **Fin del documento.** El changelog por tarea anterior a la sesión 0 y las
> entradas `Previous Update` de la sesión 9 hacia atrás viven en
> `docs/CHANGELOG_SESIONES.md` — archivo histórico, no fuente de verdad.
