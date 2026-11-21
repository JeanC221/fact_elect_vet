# Plan V — Ventas de mostrador, número de factura de Provet y ajustes de la cola

- **Fecha:** 2026-11-20. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** **aprobado por Jean el 2026-11-20** (Q1–Q8 respondidas, §6; aún sin código). **M10 (notas crédito) incorporada: añade P8.** Ejecución: `/subtarea V<n.m>`.
- **Origen:** reunión de la clínica del 2026-11-20 + respuestas de Jean en la sesión de entendimiento.
- **Modelos:** matriz de `docs/proyecto/AGENT_WORKFLOW_RULES.md` §4 (Opus: claims, montos, esquema de BD, mapeadores centrales · Sonnet: código aislado, UI, tests · Haiku: 1–3 líneas y documentación). Si una sesión corre en otro modelo que el declarado, se detiene y lo dice.
- **Etiquetas:** **[CÓDIGO]** leído hoy · **[MEDIDO]** `scripts/medir-mostrador.ts`, producción, 2026-11-20 (5 d, solo lectura) · **[DOC]** documento del repo · **No lo sé**.

## 0. Lo que pidió la clínica (lista de pedidos)

| # | Pedido | Decisión de Jean |
| :-: | :--- | :--- |
| P1 | La cola solo trae consultas; **faltan las ventas de mostrador** | Todo en la misma cola «Listas para facturar» |
| P2 | Usar el **número de factura de Provet** (11 dígitos) como ID, en vez del N.º de consulta, **en todo lado donde iba el viejo** | El número tal cual |
| P3 | **Botón para quitar de «Listas»** una factura ya hecha en Siigo; **acortar** el texto de «Posible factura en Siigo» | Cualquier usuario con sesión puede volver a ponerla en la lista (con auditoría) |
| P4 | **Cliente nuevo**: se crea en Provet; la app lo lee y lo manda a Siigo (Siigo crea el tercero) | **La app no escribe nada en Provet**; opción **explícita «Consumidor final»**; `222222222222` sigue como hoy (Facturar / Revisar y facturar) |
| P5 | Barra **Listas \| Falta mapear \| Todas \| Otras**; «Sin finalizar» pasa a «Otras»; sin columnas Finalizada/Estado ni botones, **solo el ojo** | «Falta mapear» **solo con filas**; el recorte aplica a **todas** las vistas de «Otras»; el motivo, la FV de Siigo y la fecha pasan al ojo |
| P6 | **«CONTROL Y CORTE DE PUNTOS»** solo en la factura ⇒ no se factura; con más ítems con precio ⇒ sí | La línea de $0 **se puede omitir** |
| P7 | *(pregunta de Jean)* ¿Siigo debería **actualizar** al tercero cuando Provet cambia? | Ver §5 |
| P8 | **Anular cualquier factura**, no solo las de consulta | «Cualquiera» (Jean, 2026-11-20): dentro del alcance |

## 1. Hallazgos que fijan el diseño

| # | Hallazgo | Consecuencia |
| :--- | :--- | :--- |
| H-1 | [MEDIDO] 160 facturas Finalized en 5 d: 112 consultas, **47 ventas de mostrador**, 1 NC. Hoy la cola ignora ~30 %. | P1 es volumen real. |
| H-2 | [MEDIDO] `invoice.countersale` es **booleano**; `countersale__is=true` filtra bien (47/47). Una venta de mostrador trae `consultation: null`. | Se detecta por el booleano, no por un enlace. |
| H-3 | [MEDIDO] `invoice_number` = 11 dígitos, `invoice_prefix` vacío, departamento 1, **0 repetidos**; la NC comparte formato. Los **borradores (54) no tienen número**. | El número sirve de ID para lo facturable; un borrador no tiene ID propio. |
| H-4 | [MEDIDO] Las 47 ventas de mostrador traen filas en `/invoicerow/` y **Σ `sum_total` = `total_with_vat` (47/47)**. | `sum_total` verbatim es válido también aquí. |
| H-5 | [CÓDIGO] `buildQueueFromProvet` parte de `/consultation/` (`provetToQueue.ts:84`); `invoiceByConsultation` se queda con **una** factura por consulta (`:110`). | Una venta de mostrador no tiene consulta: necesita su propia fuente. |
| H-6 | [CÓDIGO] `invoice_claims`, `invoices`, `consultation_edit_locks`, `audit_events` y el SQL de `queueStateStore.ts:28` usan `consultation_id` **texto**. | La clave nueva cabe sin cambiar el tipo de columna. |
| H-7 | [MEDIDO] En producción `invoice_claims`, `invoices`, `credit_note_claims`, `consultation_edit_locks`: **0 filas**. | **Cambiar la clave no migra nada.** Debe estar desplegado **antes de la primera factura real**. |
| H-8 | [CÓDIGO] El paciente **no entra** al payload de Siigo (`provetToSiigo.ts:377`, `void patient`). | Una venta sin paciente no bloquea la emisión. |
| H-9 | [CÓDIGO] `POST /api/invoices` re-deriva el total por consulta (`route.ts:620-643`) y sus errores citan «la consulta #…». | La re-derivación y los mensajes deben hablar de factura. |
| H-10 | [DOC] Un tercero **que ya existe** en Siigo **ignora** nombre, dirección y ciudad del cuerpo (`EVIDENCIA_APIS.md §1.14`, rama X). Caso B (tercero nuevo) solo **deducido**. | P7 y el riesgo de la primera factura a un cliente nuevo. |
| H-11 | [MEDIDO] «CONTROL Y CORTE DE PUNTOS» = ítem `504`, `sum_total` **siempre 0** (3 facturas solo con él con total $0; 1 mixta). | La regla de «Sin cobro» ya cubre lo medido (`queueFilters.ts`, `isInZeroFilter`). Solo falta la línea $0 en facturas mixtas. |
| H-12 | [CÓDIGO] Una consulta puede traer hasta **255 filas** de factura (hospitalización); saturan un lote de `invoice__in`. | No se agrega carga de ese tipo con las ventas de mostrador (1–6 filas), pero el lote de filas debe seguir fail-loud. |
| H-14 | [MEDIDO, M10] 70 NC en 365 d: original **consulta 42**, **venta de mostrador 23 (33 %)**, **otra nota crédito 5**. Las 23 de venta de mostrador: **0 con `original_consultation`**, 19 totales y 4 parciales. Las 70 traen `credit_note_original_invoice` (URL). | **Un tercio de las NC no se puede enlazar por consulta**: la cola de devoluciones de hoy no las ve. P8 es obligatorio, no opcional. |
| H-15 | [CÓDIGO] «Anular» desde el historial (`POST /api/credit-notes`) lee la factura en Siigo y reserva el claim por `consultationId` + id de Siigo; **no lee la consulta** (`route.ts:215-400`). | Con la clave nueva (V2.3) anular una venta de mostrador emitida por la app funciona casi igual. |
| H-16 | [CÓDIGO] El bloqueo «tiene una NC real de Provet» usa `original_consultation` (`consultationInvoiceTotal.ts`, `AnnulmentBlockedByCreditNoteError`). | Una venta de mostrador con NC en Provet **no se vería** y se podría emitir de nuevo: el bloqueo por factura (V8.5) es condición de V1.5. |
| H-17 | [MEDIDO, V8.1, 2026-11-20] (a) Las **4 NC parciales de venta** (18383, 19760, 22379, 25977): `GET /invoice/{id}/` trae `invoice_row` vacío en NC y original (no sirve para NC); por **`/invoicerow/?invoice__in=<NC>`** cada NC trae **1 fila**, con `credited_invoicerow` = **URL en 4/4** y cantidad negativa en 4/4; `sum_total` negativo en solo **3/4** (en la NC 22379 no lo es). Las filas de las originales (1–3) traen `credited_invoicerow` null; las filas de venta traen además `first_credited_invoicerow` y `first_credit_invoicerows`. En las 4 el total de la NC es menor que el de la original. **No verificado:** que la URL apunte a una fila de la original (el script comparó contra la vía vacía). (b) Las **5 NC de NC** (15066, 15886, 17333, 20086, 21446): todas del **mismo día** que la NC que revierten, estado 3, la NC-de-NC con total positivo y la original negativo, con enlace propio; 4 de las 5 originales son NC de consulta, 1 (15885) de venta. (c) Siigo: 47 NC leídas; de 70 NC de Provet, **26 con par probable**; ventas de mostrador **10/23**; NC de NC **0/5**. | (a) V8.4 **puede usar `credited_invoicerow`** (4/4) leyendo las filas por `/invoicerow/?invoice__in=`, nunca por `invoice_row` embebido; el signo de `sum_total` no identifica un crédito (22379), solo `credited_invoicerow`. (b) Una NC-de-NC deshace una NC el mismo día: la factura vuelve a estar viva; V8.5 debe decidir si «tiene NC real» es neto (pregunta para Jean). (c) 13 NC de venta sin par probable en Siigo: lo confirma el contador (heurística). |
| H-13 | [CÓDIGO] Los archivos que más se tocan ya pasan de 150 líneas (`provetToQueue.ts` 271, `consultationQueue.ts` 599, `ConsultationQueue.tsx` 406, `invoices/route.ts` 1154). | **No crecer ninguno**: lo nuevo va en archivos nuevos < 150. |

## 2. Decisiones de diseño (a aprobar)

- **D-1 — Clave de la fila y de los claims:** `documentKey` = `invoice_number` (11 dígitos) de la factura **Finalized**. Se guarda en las columnas `consultation_id` **sin renombrarlas** (0 filas permitirían renombrar, pero tocaría ~40 archivos para ganar solo nombre). Un borrador no tiene número: su fila usa `borrador-<id de factura de Provet>`, solo para mostrarse en «Otras», y **nunca** llega a claims ni bloqueos.
- **D-1b — Fila de consulta sin factura finalizada (Jean, 2026-11-20, V2.2):** sin factura viva en Provet (o con 2+ no finalizadas) ⇒ `consulta-<id de consulta>`; una sola no finalizada (Draft/Sent/Open/Invoicing) ⇒ `borrador-<id de factura>`; las Voided (99) y las NC no cuentan. Ambas claves son solo para mostrarse y `assertEmittableKey` las rechaza. Dos Finalized ⇒ `DocumentKeyError` con los dos números (no se elige una). Código: `src/mappers/queueRowKey.ts`.
- **D-2 — La fila conserva** `consultationId` (nulo en ventas de mostrador) e `invoiceId` de Provet, para las lecturas que lo necesitan (cliente, filas, paciente).
- **D-3 — Servidor:** la emisión recibe `documentKey` + `invoiceId`, vuelve a leer `/invoice/{id}/` y verifica `invoice_number == documentKey` y la clase (consulta / venta). **No confía en el cliente.**
- **D-4 — Descartes (P3):** tabla propia en Postgres; **nada se escribe en Provet ni en Siigo**; reversible; con auditoría.
- **D-5 — «Control y corte de puntos»:** se omite la línea **solo si `sum_total == 0`**; si algún día trae precio, se factura normal y se avisa.
- **Código de D-1/D-2 (V0.1):** `src/mappers/documentKey.ts` — `documentKeySchema` (`/^[0-9]{11}$/`, solo texto), `draftKey`/`draftKeySchema` (`borrador-<id>`), `queueRowKeySchema`, `rowKeyFromInvoice` (Finalized ⇒ número o error; borrador ⇒ `borrador-<id>`; otro estado ⇒ error; nunca cae al id de consulta) y `assertEmittableKey` (puerta de claims y emisión: un borrador o un id de consulta lanzan `DocumentKeyError`).
- **D-6 — Anular cualquier factura (P8):** dentro del alcance. Dos caminos, ambos con la clave nueva: (a) «Anular» desde el historial de la app (NC espejo en Siigo, ya existe); (b) NC creada en Provet que la app copia a Siigo (se enlaza por `credit_note_original_invoice`, no por `original_consultation`). La app sigue **sin escribir en Provet**.

### Compuerta de evidencia (`.claude/CLAUDE.md`)

| Guarda | 1 ¿Documentado? | 2 ¿Nativo? | 3 ¿Posible en los datos? | 4 Radio si dispara mal |
| :--- | :--- | :--- | :--- | :--- |
| Omitir solo si `sum_total == 0` (D-5) | Provet fija el precio del servicio en 0 [MEDIDO] | No hay campo nativo «no facturable» | Sí: 4/4 con $0 | Si omite de más, factura de menos: por eso solo con $0 y visible en el cajón |
| Dos facturas Finalized para una consulta (V2.2) | La guía describe «NC y volver a facturar» [DOC] | `credit_note_original_invoice` | **No medido** | Bloquea la consulta hasta revisar; se mide antes de escribirla |
| Venta con NC de Provet ⇒ no emitir (V8.5) | Enlace `credit_note_original_invoice` en las 45 claves de `/invoice/` [MEDIDO §2.15] | Sí: campo nativo | **Sí: 23 de 70 NC** [MEDIDO M10] | Bloquea una venta legítima si el enlace se resuelve mal: mensaje en español y revisión manual |
| Descartada no se emite (V3.3) | Decisión de Jean, no de un proveedor | — | Sí | Factura que no sale: reversible con «Volver a la lista» |

## 3. Plan por pedido

> **Nomenclatura:** P1…P8 son los **pedidos** de §0. Las tareas de cada pedido se llaman **V1.1, V1.2…** (V0 = base común, VZ = cierre). Ejecución: `/subtarea V1.3`.

Orden: **V0 → V2 → V1 (lectura, V1.1–V1.4) → V8.1–V8.5 → V1.5 (emisión) → V3 → V5 → V4 → V6 → V8.6–V8.8 → VZ**. V1.5 **no sale** sin V8.5: una venta con NC en Provet no debe emitirse. Cada tarea: prueba y esquema Zod **primero (RED)**, luego código, luego las tres compuertas (`npx tsc --noEmit`, `npx vitest run`, `env -u NODE_ENV npx next build`). Antes de tocar Next.js: `node_modules/next/dist/docs/`.

### V0 — Base común (antes de todo)

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **V0.1** | Tipo `DocumentKey` (`/^\d{11}$/`) y `borrador-<id>` en archivo nuevo `src/mappers/documentKey.ts` + tests; documentar D-1/D-2 en este plan. | Opus |
| **V0.2** | Decisión de Jean sobre las preguntas abiertas (§6): ✅ 2026-11-20. | Jean |
| **V0.3** | **Mockup** `docs/ui/mockups/24-cola-ventas.html`: barra Listas \| Falta mapear \| Todas \| Otras ▾; vista «Otras» solo con el ojo; botón «Ya está en Siigo»; el ojo con motivo y «Volver a la lista»; etiqueta «Venta de mostrador». **Jean lo aprueba antes de tocar la UI** (V1.6, V3.4, V5.2, V5.2b, V8.6). | Sonnet |

### P1 — Ventas de mostrador en la cola

| Tarea | Qué | Archivos | Modelo |
| :--- | :--- | :--- | :--- |
| **V1.1** | Esquema Zod: `countersale` booleano **obligatorio** en `provetInvoiceRawSchema` (si falta, falla en voz alta); fixtures con las 6 ventas de la clínica (anonimizadas). | `src/schemas/provetApi.ts` | Sonnet |
| **V1.2** | Lectura: facturas con `countersale__is=true` — Finalized por `invoice_date__gte` y borradores (`status__is=0`) por `modified__gte`; clientes, teléfonos y filas por lotes; **truncado ⇒ error**, nunca lista parcial. | `src/services/provetCounterSales.ts` (nuevo) | Sonnet |
| **V1.3** | Mapeador puro factura → fila de cola: ítems con `sum_total` **verbatim**, `total_with_vat`, `detectTotalMismatch`, `finalizedAt = invoice_date`, sin paciente. | `src/mappers/counterSaleToQueue.ts` (nuevo) | **Opus** |
| **V1.4** | `GET /api/consultations` junta consultas y ventas en una lista; corte, estado de cola y coincidencia con Siigo funcionan igual. **Refresco:** el poller actual (20 s) y `queue-state`; ningún proveedor de datos nuevo. | `src/app/api/consultations/route.ts` | Sonnet |
| **V1.5** | Emisión de una venta de mostrador: re-derivación del total, comprobación de NC y de corte **por factura** (D-3), sin depender de la consulta. | `src/app/api/invoices/route.ts` (ya > 150: la lógica nueva va a un archivo nuevo) | **Opus** + `/code-review high` |
| **V1.6** | UI: etiqueta «Venta de mostrador» / «Consulta»; paciente «—»; el ojo abre el resumen de solo lectura de la venta. | `QueueCells.tsx`, `ConsultationReadOnlySummary.tsx` | Sonnet |
| **V1.7** | Prueba de aceptación: las 6 ventas de la clínica ($174.100) aparecen en «Listas» y en la factura de Siigo en mock. | `src/test/` | Sonnet |

### P2 — Número de factura como ID

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **V2.1** | Medir (script ya listo, ampliar): ¿una consulta con **dos** facturas Finalized (NC y refacturación)? Define si V2.2 hace falta. | Sonnet |
| **V2.2** | `provetToQueue`: `row.id` = número de la factura Finalized de la consulta; `consultationId` e `invoiceId` aparte (D-2). Dos Finalized para una consulta ⇒ bloqueo con mensaje en español — **V2.1 NO lo confirmó (M11: 0 casos en 117 + 42 consultas); no se programa el guard sin un caso real** (evidence gate); si aparece, la clave de V2.2 debe fallar en voz alta, no elegir una. | **Opus** |
| **V2.3** | Esquema de la petición (`invoiceRequest.ts`): `documentKey` + `invoiceId`; claims, historial, bloqueos y auditoría reciben la clave nueva **sin cambiar columnas**; los `.pg` siguen pasando. | **Opus** + `/code-review high` |
| **V2.4** | Marca de emisión en Siigo y reconciliador: confirmar que la búsqueda por marca (`buildEmissionMarker`) no depende del ID de consulta; si depende, ajustar. | **Opus** |
| **V2.5** | Mostrar el número donde hoy sale `#id` (cola, cajón «Facturar …», historial, paneles de reclamos, pendientes, devoluciones, detector de anulaciones, auditoría) + **búsqueda por número**. Textos de error con «factura 112600…» en vez de «consulta #…». | Sonnet |
| **V2.6** | Revisar los tres botones y paneles que citan «consulta #» (`StalePendingPanel`, `InvoiceClaimsPanel`, `CreditNoteQueuePanel`, `AnnulmentDetectorPanel`) y los textos de ayuda (`src/content`, `docs/ayuda`). | Sonnet |
| **V2.7** | Historial: una venta de mostrador emitida aparece y se puede anular (la anulación sigue en P8). | Sonnet |

### P3 — Quitar de «Listas» + texto corto

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **V3.1** | SQL `docs/sql/SQL_V_descartes.sql`: tabla `queue_dismissals(document_key, dismissed_by, dismissed_at, restored_at, restored_by)`; idempotente; la corre Jean a mano (convención del repo). | **Opus** |
| **V3.2** | Servicio + `POST`/`DELETE /api/queue-dismissals`; estado «descartada» en el cruce de la cola (`queueStateStore.ts`, `queueStateCross.ts`); evento de auditoría con la persona. | **Opus** |
| **V3.3** | **El servidor rechaza emitir una fila descartada** (409 en español) — un descarte no se salta con otra pestaña. | **Opus** + `/code-review high` |
| **V3.4** | UI: botón «Ya está en Siigo» (confirmación en línea, como «Sí, ya lo hice»). «Volver a la lista» vive **dentro del ojo** de «Otras → Descartadas» (la tabla solo trae el ojo); cualquier usuario con sesión, con auditoría. **Refresco:** evento tras guardar + `queue-state`. | Sonnet |
| **V3.5** | Texto: «Posible factura en Siigo» → corto y profesional, p. ej. «Posible FV en Siigo · FV-3-20841» (`externalMatchView.ts`, `externalPairNotes`); sin cambiar la lógica. Redacción con la skill `ux-research:ux-copy`. | Sonnet |

### P8 — Anular cualquier factura (consulta o venta de mostrador)

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **V8.1** | Medir (script, solo lectura): de las 23 NC de venta, ¿traen `credited_invoicerow` las 4 parciales?; qué son las **5 NC cuya original es otra NC**; cuántas tienen NC en Siigo. | Sonnet (corre Jean) |
| **V8.2** | Esquema Zod: `credit_note_original_invoice` en `provetInvoiceRawSchema`; **en una NC es obligatorio** (si falta, falla en voz alta). | Sonnet |
| **V8.3** | Enlace NC → factura original **del lado del código** (sus filtros `__is|in` se ignoran, medido): `fetchCreditNotes` ya baja las NC sin ventana; unir por URL a la factura y clasificar consulta / venta. La cola de devoluciones deja de depender de `original_consultation`. | **Opus** |
| **V8.4** | `credit_note_claims.original_consultation_id` guarda la **clave de la factura original** (D-1), sin cambiar columnas; NC parcial por líneas (`partialCreditNote.ts`, `findFullReversal`) por factura. | **Opus** |
| **V8.5** | Bloqueo «esta factura tiene una NC real de Provet» **por factura**: lo usan la emisión de una venta (V1.5) y `AnnulmentBlockedByCreditNoteError`. **Condición de V1.5.** | **Opus** + `/code-review high` |
| **V8.6** | UI: «Anular» del historial y la cola de devoluciones muestran el número de factura y «Venta de mostrador»; textos sin «consulta #». | Sonnet |
| **V8.7** | **NC de una NC (5 de 70): manual, fuera de la app** (Jean, Q7). La app **no las emite ni las muestra** en la cola de devoluciones; un test lo documenta (una NC cuya original es otra NC no entra a la cola ni dispara emisión). | **Opus** |
| **V8.8** | Pruebas con las formas medidas (consulta, venta total, venta parcial, NC de NC). | Sonnet |

### P4 — Cliente nuevo y consumidor final

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **V4.1** | Tests de «cliente nuevo» con datos de Provet incompletos (7 % sin correo ni calle en ventas de mostrador [MEDIDO]): qué bloqueos salen y que el cajón deja completarlos. La app **no escribe en Provet** (test que lo vigile). | Sonnet |
| **V4.2** | Acción **«Consumidor final»** en el cajón (documento `222222222222`, nombre y tipo según el tercero que ya existe en Siigo [MEDIDO]). La regla D28 sigue: **Facturar** bloqueado, **Revisar y facturar** activo, como hoy. | Sonnet |
| **V4.3** | Aviso en el cajón cuando el tercero **ya existe** en Siigo con datos distintos a los de Provet (lectura `GET /v1/customers?identification=`; **0 escrituras**). Resuelve que lo tecleado en el cajón se ignora en silencio (H-10). | Sonnet |
| **V4.4** | **Abierto, bloqueado:** botón explícito «Actualizar tercero en Siigo» (`PUT`). No se hace sin sandbox: nunca se ha medido. Ver §5. | Opus (cuando se desbloquee) |
| **V4.5** | Caso B (tercero nuevo): **primera factura real supervisada** (§4). Registrar el resultado en `EVIDENCIA_APIS.md §1.14`. | Jean + Haiku (doc) |

### P5 — Barra y vista «Otras»

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **V5.1** | `queueFilterGroups.ts`: fijos = Listas · Falta mapear (**solo con filas**, como hoy) · Todas; menú «Otras» = **Sin finalizar**, Ya facturadas en Siigo, Anterior al inicio, Sin cobro, **Descartadas**. Pruebas de conteo. | Sonnet |
| **V5.2** | **Todas** las vistas de «Otras»: sin columnas **Finalizada** y **Estado**, sin botones, solo el ojo. Sacar la tabla de `ConsultationQueue.tsx` (406 líneas) a componentes nuevos < 150. | Sonnet |
| **V5.2b** | El ojo (`ConsultationReadOnlySummary`) muestra lo que dejó de verse en la tabla: **motivo** («Ya facturada en Siigo · FV-3-…», «Anterior al inicio de la app», «Sin cobro», «Descartada por … el …»), **fecha de finalización** y, en «Descartadas», «Volver a la lista». | Sonnet |
| **V5.3** | Ayuda y globos que mencionan «Sin finalizar en Provet» como pestaña. | Haiku |

### P6 — «Control y corte de puntos»

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **V6.1** | Lista de ítems no facturables (`["504"]`) en archivo nuevo + prueba; regla D-5. | Sonnet |
| **V6.2** | `provetToSiigo`: omitir la línea de $0 de esos ítems en facturas **mixtas**; si **todas** las líneas son de esos ítems ⇒ la fila va a «Sin cobro» aunque el total no sea 0 (defensa, hoy 0 casos); Σ líneas == total se mantiene. | **Opus** + `/code-review high` |
| **V6.3** | El cajón muestra «No se factura: Control y corte de puntos» (nunca se omite en silencio). | Sonnet |

### VZ — Cierre

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **VZ.1** | Medir el costo de la cola con +47 documentos/5 d (`scripts/medir-cola-produccion.ts`): ≤ 60/min en `/invoice/`. | Sonnet (corre Jean) |
| **VZ.2** | `docs/PROJECT_STATE.md`: bloque `### Resolved` por pedido + `## Last Update`; extender la skill `subtarea` con el plan V. | Haiku |
| **VZ.3** | **Puesta en marcha** (Jean): ver §4. | Jean |

## 4. Puesta en marcha (condiciones)

1. **V0 y V2 desplegados antes de la primera factura real** (H-7: hoy 0 filas; con una sola factura emitida ya habría que migrar).
2. Primera emisión: **cliente que ya exista en Siigo**; luego **un cliente nuevo de monto bajo**, con el contador presente (caso B sin medir).
3. Cada merge a `main` despliega a producción: solo con «mergea» de Jean.

### Pendientes abiertos de V4.2 (2026-11-21)

| # | Pendiente | Quién | Cuándo |
| :-: | :--- | :--- | :--- |
| PV-1 | **Medir por valor** el tercero `222222222222` en Siigo (`id_type.code`, `id_type.name`, `name`, `person_type`); hoy solo se midió por claves (`EVIDENCIA_APIS §1.14`). V4.2 usa el defecto de `AUDIT_REPORT §11.2-E` (CC/13, «Consumidor Final»). Si difiere, cambiar `FINAL_CONSUMER_PATCH` (`QuickEditFinalConsumer.tsx`) y registrar en `EVIDENCIA_APIS §1.14`. | Jean (lectura, salida fuera de git) + contadora | Antes de la primera factura real a consumidor final (VZ.3) |
| PV-2 | **Correo obligatorio** en el formulario también para consumidor final. Decidir si se permite emitir sin correo (`mail.send` sin contacto, `AUDIT_REPORT §11.2-E`). Fuera de V4.2. | Jean / contadora | Antes de VZ.3 |
| PV-3 | Cajón con «Consumidor final» **sin probar en navegador** (solo render estático). Verificarlo con `/run` o en la primera emisión supervisada. | Jean / sesión con `/run` | V4.5 / VZ.3 |

## 5. P7 — ¿Que Siigo se actualice desde Provet?

**Recomendación: no automático.** Razones:
- El tercero de Siigo es el dato fiscal y lo usa la contabilidad (cartera, pagos, otras facturas); Provet no tiene tipo de documento ni responsabilidad fiscal.
- `PUT /v1/customers/{id}` es **[DOC] sin medir** y no hay sandbox: una sobrescritura errónea en producción afecta datos contables.
- Lo que sí es un defecto hoy: lo tecleado en el cajón **se ignora en silencio** para un tercero existente. V4.3 lo hace visible (lectura, sin riesgo).
- **Siguiente paso, solo si Jean lo confirma y hay sandbox:** botón explícito «Actualizar tercero en Siigo» (V4.4), por cliente y por campo, nunca automático.

## 6. Decisiones de Jean (2026-11-20) y preguntas que quedan

| # | Decisión |
| :-: | :--- |
| Q1 | «Falta mapear» **solo con filas**, como hoy. |
| Q2 | Se quitan Finalizada, Estado y botones en **todas** las vistas de «Otras»; el motivo pasa al ojo (V5.2b). |
| Q3 | **Cualquier factura se puede anular** → P8 entra en el alcance. |
| Q4 | `222222222222`: «Facturar» sigue bloqueado (D28), como hoy. |
| Q5 | **Cualquier usuario** con sesión puede volver a poner en la lista un descarte, con auditoría. |
| Q6 | V4.3 (aviso de datos distintos) entra ahora; V4.4 (`PUT`) queda para después, **sujeto a cambios**. |

**Preguntas nuevas (respondidas)**

| # | Pregunta | Por defecto |
| :-: | :--- | :--- |
| Q7 | Las **5 NC cuya original es otra NC** (7 %): **manual, fuera de la app** (Jean, 2026-11-20). | — |
| Q8 | «Anular» una venta de mostrador usa el mismo motivo DIAN 2 que una consulta: **sí** (Jean, 2026-11-20). | — |

**Mockup V0.3 (`24-cola-ventas.html`), respuestas de Jean (2026-11-20)**

| # | Decisión |
| :-: | :--- |
| M-1 | El fijo se llama **«Listas por facturar»** (hoy «Listas para facturar»): etiqueta, ayuda y textos que la citan (V5.1, V5.3). |
| M-2 | «Ya está en Siigo» en **todas** las filas de «Listas». **El ojo no va en «Listas»**: solo en las vistas de «Otras» (V3.4, V5.2). |
| M-3 | Tipo debajo del número en las dos clases: «Consulta» y «Venta de mostrador» (V1.6). |
| M-4 | El panel se titula **«Cola de facturas»** (V2.5). |

## 7. Estado de ejecución

| Tarea | Estado | Fecha | Commit |
| :--- | :-: | :--- | :--- |
| V0.1 | ✅ | 2026-11-20 | `b48a21f` |
| V0.2 | ✅ | 2026-11-20 | (respuestas de Jean, este plan) |
| V0.3 | ✅ (aprobado por Jean) | 2026-11-20 | `0d8d824` |
| V1.1 | ✅ (fixtures de las 6 ventas reales: **pendientes**, no están en el repo; las toma V1.3/V1.7) | 2026-11-20 | (este commit) |
| V1.2 | ✅ | 2026-11-20 | (este commit) |
| V1.3 | ✅ (montos de las 6 ventas reales aún **pendientes**: fixtures con las formas medidas; V1.7 los toma) | 2026-11-20 | (este commit) |
| V1.4 | ✅ (no mergear hasta V8.4/V1.5: la cola ya lista ventas, pero aún no se pueden emitir) | 2026-11-20 | (este commit) |
| V1.5 | ✅ (`/code-review high` hecho; `.pg` corridos en Postgres 16 local; pendiente para mergear: la cola aún lista como «Listas» una venta con NC de Provet, el servidor la rechaza con 409; V1.7 y V8.6) | 2026-11-20 | (este commit) |
| V1.6 | ✅ | 2026-11-20 | (este commit) |
| V1.7 | ✅ (montos de las 6 ventas reales aún **pendientes**: fixtures con las formas medidas y Σ = $174.100; solo cambia `SALES` cuando Jean los pegue) | 2026-11-20 | (este commit) |
| V2.1 | ✅ | 2026-11-20 | `4346b1a` + este commit (medición de Jean: M11 = 0 casos) |
| V2.2 | ✅ (**no mergear hasta V2.3**: el servidor aún busca por consulta) | 2026-11-20 | `8698411` |
| V2.3 | ✅ (`.pg` corridos en Postgres 16 local; **no mergear hasta V8.4**: el flujo de NC de Provet sobre facturas de la app queda bloqueado en voz alta) | 2026-11-20 | `a4c2fe0` |
| V2.4 | ✅ (sin cambio de código: la marca no depende de la consulta; tests que lo fijan) | 2026-11-20 | `db83cbf` |
| V2.5 | ✅ | 2026-11-20 | `4251be4` |
| V2.6 | ✅ | 2026-11-20 | (este commit) |
| V2.7 | ✅ | 2026-11-20 | (este commit) |
| V3.1 | ✅ (aplicada en Supabase producción por Claude a pedido de Jean; V1–V3 verificadas; `.pg` corridos en Postgres 16 local) | 2026-11-20 | `40985f5` |
| V3.2 | ✅ (`.pg` corridos en Postgres 16 local; SQL de V3.1 ya en producción; **no mergear hasta V3.3**: el servidor aún no rechaza emitir una descartada, solo la UI la bloquea) | 2026-11-20 | (este commit) |
| V3.3 | ✅ (`/code-review high` hecho; `.pg` corridos en Postgres 16 local; SQL de V3.1 ya en producción) | 2026-11-21 | (este commit) |
| V3.4 | ✅ (descartada: ojo + «Volver a la lista»; sigue visible en «Listas» hasta V5.1/V5.2) | 2026-11-21 | (este commit) |
| V3.5 | ✅ | 2026-11-21 | (este commit) |
| V4.1 | ✅ (sin cambio de código: tests que fijan D20/D22 y que la app no escribe en Provet, validados por mutación) | 2026-11-21 | (este commit) |
| V4.2 | ✅ (preset CC · 222222222222 · «Consumidor Final»; valor de `id_type` del tercero en Siigo sin medir por valor) | 2026-11-21 | (este commit) |
| V4.3 | ✅ (aviso de tercero distinto en Siigo; `POST /api/siigo-customer`, solo lectura; sin probar en navegador) | 2026-11-21 | (este commit) |
| V4.4 – V4.5 | ⬜ (V4.4 bloqueada: sin sandbox; V4.5 es de Jean) | | |
| V5.1 | ✅ (filtro `discarded`; «Sin finalizar» pasa al menú; «Listas por facturar») | 2026-11-21 | (este commit) |
| V5.2 | ✅ (`ConsultationQueue.tsx` 401→298; **no mergear sin V5.2b**: el motivo de las filas de «Otras» pasa al ojo) | 2026-11-21 | (este commit) |
| V5.2b | ✅ (el ojo: motivo, fechas y «Volver a la lista»; ya se puede mergear V5.2) | 2026-11-21 | (este commit) |
| V5.3 | ✅ (globo «Ya está en Siigo» aprobado por Jean) | 2026-11-21 | (este commit) |
| V6.1 | ✅ | 2026-11-21 | (este commit) |
| V6.2 | ✅ (`/code-review high` hecho; **no mergear sin V6.3**: el cajón aún no dice «No se factura»; abierto: forma de una NC de Provet sobre una factura con la fila `504`, ver `PROJECT_STATE`) | 2026-11-21 | (este commit) |
| V6.3 | ✅ (`QuickEditDrawer.tsx` 590→590; V6.2 ya se puede mergear) | 2026-11-21 | (este commit) |
| V8.1 | ✅ medido por Jean en 2 corridas (H-17) | 2026-11-20 | (este commit) |
| V8.2 | ✅ | 2026-11-20 | (este commit) |
| V8.3 | ✅ (opción A de Jean: lector `GET /invoice/{id}/` para las originales de venta; **no mergear hasta V8.4**: una NC de venta sale «inválida» hasta que el análisis por líneas sea por factura) | 2026-11-20 | (este commit) |
| V8.4 | ✅ (`.pg` corridos en Postgres 16 local; **no mergear hasta V8.5/V1.5**: la emisión de ventas sigue sin salir) | 2026-11-20 | (este commit) |
| V8.5 | ✅ (mapeador listo; lo conecta V1.5; **no mergear hasta V1.5**) | 2026-11-20 | (este commit) |
| V8.6 | ✅ | 2026-11-20 | (este commit) |
| V8.7 | ✅ (sin cambio de código: V8.3/V8.4 ya lo hacían; tests que lo fijan, validados por mutación) | 2026-11-20 | `e524bb5` |
| V8.8 | ✅ (sin cambio de código; hallazgo abierto: NC parcial 22379, ver `PROJECT_STATE`) | 2026-11-20 | (este commit) |
| VZ.1 – VZ.3 | ⬜ | | |

(Al cerrar una tarea, `/subtarea` reemplaza su fila por una propia con ✅, fecha y commit.)

## 8. Tabla final de microtareas (45)

`CR` = `/code-review high` obligatorio. «Tests primero» = lo que se escribe y se ve en RED antes del código.

| ID | Modelo | CR | Depende de | Tests primero (RED) | Archivos (nuevos en **negrita**) |
| :--- | :--- | :-: | :--- | :--- | :--- |
| V0.1 | Opus | | — | `documentKey.test.ts`: 11 dígitos; `borrador-<id>`; rechaza id de consulta | **`src/mappers/documentKey.ts`** |
| V0.2 | Jean | | — | — | este plan (✅) |
| V0.3 | Sonnet | | — | — (mockup) | **`docs/ui/mockups/24-cola-ventas.html`** |
| V1.1 | Sonnet | | V0.1 | `countersale` obligatorio; falta ⇒ falla | `src/schemas/provetApi.ts` |
| V1.2 | Sonnet | | V1.1 | filtros, lotes, truncado ⇒ error | **`src/services/provetCounterSales.ts`** |
| V1.3 | Opus | | V1.1, V0.1 | 6 ventas de la clínica; `sum_total` verbatim; sin paciente | **`src/mappers/counterSaleToQueue.ts`** |
| V1.4 | Sonnet | | V1.2, V1.3, V2.2 | cola mezcla consultas y ventas; corte y estado | `src/app/api/consultations/route.ts` |
| V1.5 | Opus | Sí | V1.4, V2.3, **V8.5** | venta emite; NC por factura bloquea; corte; golden de contado intacto | **`src/services/counterSaleEmission.ts`**, `src/app/api/invoices/route.ts` (no crece) |
| V1.6 | Sonnet | | V1.4, V0.3 | etiqueta «Venta de mostrador»; paciente «—» | `QueueCells.tsx`, `ConsultationReadOnlySummary.tsx` |
| V1.7 | Sonnet | | V1.5, V1.6 | aceptación con las 6 ventas ($174.100) | `src/test/` |
| V2.1 | Sonnet | | — | script de medición (corre Jean) | `scripts/medir-mostrador.ts` |
| V2.2 | Opus | | V0.1, V2.1 | `row.id` = número; dos Finalized ⇒ bloqueo | `src/mappers/provetToQueue.ts` (no crece; lógica en **`src/mappers/queueRowKey.ts`**) |
| V2.3 | Opus | Sí | V0.1 | esquema de la petición; claims, historial y bloqueos con la clave; `.pg` | `src/schemas/invoiceRequest.ts`, `src/services/invoiceClaims.ts` (no crece) |
| V2.4 | Opus | | V2.3 | la marca de emisión no depende de la consulta | `src/services/claimReconciler.ts` (solo si hace falta) |
| V2.5 | Sonnet | | V2.2, V0.3 | número visible; búsqueda por número | cola, cajón, historial, auditoría |
| V2.6 | Sonnet | | V2.5 | textos sin «consulta #» | `StalePendingPanel`, `InvoiceClaimsPanel`, `CreditNoteQueuePanel`, `AnnulmentDetectorPanel`, `src/content` |
| V2.7 | Sonnet | | V2.3 | venta emitida aparece en el historial | `src/mappers/invoiceHistory.ts` (no crece) |
| V3.1 | Opus | | — | DDL idempotente (`.pg`) | **`docs/sql/SQL_V_descartes.sql`** |
| V3.2 | Opus | | V3.1, V2.3 | descarte/restauración; estado en el cruce; auditoría (`.pg`) | **`src/services/queueDismissals.ts`**, `queueStateStore.ts` (no crece) |
| V3.3 | Opus | Sí | V3.2 | emitir una descartada ⇒ 409; concurrencia (`.pg`) | `src/app/api/invoices/route.ts` (no crece), **`src/app/api/queue-dismissals/route.ts`** |
| V3.4 | Sonnet | | V3.2, V0.3 | botón «Ya está en Siigo»; «Volver a la lista» en el ojo | `QueueRowActions.tsx`, **`QueueDismissAction.tsx`** |
| V3.5 | Sonnet | | — | texto corto de «Posible FV en Siigo» | `externalMatchView.ts` |
| V4.1 | Sonnet | | — | la app no escribe en Provet; cliente incompleto | `src/test/` |
| V4.2 | Sonnet | | V0.3 | «Consumidor final» en el cajón; D28 igual | **`QuickEditFinalConsumer.tsx`** |
| V4.3 | Sonnet | | — | aviso si el tercero de Siigo difiere (solo lectura) | **`src/services/siigoCustomerLookup.ts`** |
| V4.4 | Opus | | sandbox | **bloqueada** (no se hace sin sandbox) | — |
| V4.5 | Jean | | V1.5, V2.3 | primera factura real supervisada | `docs/apis/EVIDENCIA_APIS.md` |
| V5.1 | Sonnet | | V3.2 | conteos y menú «Otras» | `queueFilterGroups.ts`, `queueFilters.ts` |
| V5.2 | Sonnet | | V5.1, V0.3 | «Otras»: sin Finalizada, Estado ni botones | `ConsultationQueue.tsx` (delta ≤ 0), **`QueueTable.tsx`** |
| V5.2b | Sonnet | | V5.2 | el ojo muestra motivo, fecha y «Volver a la lista» | `ConsultationReadOnlySummary.tsx` |
| V5.3 | Haiku | | V5.1 | textos de ayuda | `src/content`, `docs/ayuda` |
| V6.1 | Sonnet | | — | ítem `504` | **`src/mappers/nonBillableItems.ts`** |
| V6.2 | Opus | Sí | V6.1 | omitir línea $0 en mixta; solo $0; golden de contado intacto | `src/mappers/provetToSiigo.ts` (no crece) |
| V6.3 | Sonnet | | V6.2, V0.3 | nota «No se factura» en el cajón | `QuickEditDrawer.tsx` (no crece) |
| V8.1 | Sonnet | | — | script de medición (corre Jean) | `scripts/medir-mostrador.ts` |
| V8.2 | Sonnet | | V1.1 | NC sin enlace a la original ⇒ falla | `src/schemas/provetApi.ts` |
| V8.3 | Opus | | V8.2, V0.1 | NC → original; clasifica consulta/venta | `src/mappers/creditNoteQueue.ts` (no crece), **`src/mappers/creditNoteOriginal.ts`** |
| V8.4 | Opus | Sí | V8.3 | claim de NC con la clave; NC parcial (`.pg`) | `creditNoteClaims.ts`, `partialCreditNote.ts` (no crecen) |
| V8.5 | Opus | Sí | V8.3 | «tiene NC de Provet» por factura | `consultationInvoiceTotal.ts` (no crece), **`src/mappers/invoiceCreditNote.ts`** |
| V8.6 | Sonnet | | V8.4, V0.3 | «Anular» y devoluciones con número y «Venta de mostrador» | `CreditNoteQueuePanel.tsx`, `InvoiceHistory` |
| V8.7 | Opus | | V8.3 | NC de NC no entra a la cola ni emite | `creditNoteQueue.ts` |
| V8.8 | Sonnet | | V8.4 | formas medidas (consulta, venta total/parcial, NC de NC) | `src/test/` |
| VZ.1 | Sonnet | | V1.4 | medir carga de la cola (corre Jean) | `scripts/medir-cola-produccion.ts` |
| VZ.2 | Haiku | | todas | `PROJECT_STATE.md`, ayuda | `docs/PROJECT_STATE.md` |
| VZ.3 | Jean | | todas | puesta en marcha (§4) | — |

**Tamaños (`wc -l`, antes de empezar):** `provetToQueue.ts` 271 · `consultationQueue.ts` 599 · `ConsultationQueue.tsx` 406 · `invoices/route.ts` 1154 · `provetToSiigo.ts` 466 · `provetApi.ts` 783 · `invoiceClaims.ts` 699 · `queueStateStore.ts` 263. **Delta ≤ 0 en los que pasan de 150**; lo nuevo va en archivos nuevos < 150.
