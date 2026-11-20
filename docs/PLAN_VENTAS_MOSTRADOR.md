# Plan V — Ventas de mostrador, número de factura de Provet y ajustes de la cola

- **Fecha:** 2026-11-20. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** **borrador para aprobación de Jean** (aún sin código). Respuestas de Jean a Q1–Q6 incorporadas (§6); **M10 (notas crédito) incorporada: añade P8**.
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
| H-15 | [CÓDIGO] «Anular» desde el historial (`POST /api/credit-notes`) lee la factura en Siigo y reserva el claim por `consultationId` + id de Siigo; **no lee la consulta** (`route.ts:215-400`). | Con la clave nueva (P2.3) anular una venta de mostrador emitida por la app funciona casi igual. |
| H-16 | [CÓDIGO] El bloqueo «tiene una NC real de Provet» usa `original_consultation` (`consultationInvoiceTotal.ts`, `AnnulmentBlockedByCreditNoteError`). | Una venta de mostrador con NC en Provet **no se vería** y se podría emitir de nuevo: el bloqueo por factura (P8.5) es condición de P1.5. |
| H-13 | [CÓDIGO] Los archivos que más se tocan ya pasan de 150 líneas (`provetToQueue.ts` 271, `consultationQueue.ts` 599, `ConsultationQueue.tsx` 406, `invoices/route.ts` 1154). | **No crecer ninguno**: lo nuevo va en archivos nuevos < 150. |

## 2. Decisiones de diseño (a aprobar)

- **D-1 — Clave de la fila y de los claims:** `documentKey` = `invoice_number` (11 dígitos) de la factura **Finalized**. Se guarda en las columnas `consultation_id` **sin renombrarlas** (0 filas permitirían renombrar, pero tocaría ~40 archivos para ganar solo nombre). Un borrador no tiene número: su fila usa `borrador-<id de factura de Provet>`, solo para mostrarse en «Otras», y **nunca** llega a claims ni bloqueos.
- **D-2 — La fila conserva** `consultationId` (nulo en ventas de mostrador) e `invoiceId` de Provet, para las lecturas que lo necesitan (cliente, filas, paciente).
- **D-3 — Servidor:** la emisión recibe `documentKey` + `invoiceId`, vuelve a leer `/invoice/{id}/` y verifica `invoice_number == documentKey` y la clase (consulta / venta). **No confía en el cliente.**
- **D-4 — Descartes (P3):** tabla propia en Postgres; **nada se escribe en Provet ni en Siigo**; reversible; con auditoría.
- **D-5 — «Control y corte de puntos»:** se omite la línea **solo si `sum_total == 0`**; si algún día trae precio, se factura normal y se avisa.
- **D-6 — Anular cualquier factura (P8):** dentro del alcance. Dos caminos, ambos con la clave nueva: (a) «Anular» desde el historial de la app (NC espejo en Siigo, ya existe); (b) NC creada en Provet que la app copia a Siigo (se enlaza por `credit_note_original_invoice`, no por `original_consultation`). La app sigue **sin escribir en Provet**.

### Compuerta de evidencia (`.claude/CLAUDE.md`)

| Guarda | 1 ¿Documentado? | 2 ¿Nativo? | 3 ¿Posible en los datos? | 4 Radio si dispara mal |
| :--- | :--- | :--- | :--- | :--- |
| Omitir solo si `sum_total == 0` (D-5) | Provet fija el precio del servicio en 0 [MEDIDO] | No hay campo nativo «no facturable» | Sí: 4/4 con $0 | Si omite de más, factura de menos: por eso solo con $0 y visible en el cajón |
| Dos facturas Finalized para una consulta (K1) | La guía describe «NC y volver a facturar» [DOC] | `credit_note_original_invoice` | **No medido** | Bloquea la consulta hasta revisar; se mide antes de escribirla |
| Venta con NC de Provet ⇒ no emitir (P8.5) | Enlace `credit_note_original_invoice` en las 45 claves de `/invoice/` [MEDIDO §2.15] | Sí: campo nativo | **Sí: 23 de 70 NC** [MEDIDO M10] | Bloquea una venta legítima si el enlace se resuelve mal: mensaje en español y revisión manual |
| Descartada no se emite (X2) | Decisión de Jean, no de un proveedor | — | Sí | Factura que no sale: reversible con «Volver a la lista» |

## 3. Plan por pedido

Orden: **K0 → P2 → P1 (lectura, P1.1–P1.4) → P8.1–P8.5 → P1.5 (emisión) → P3 → P5 → P4 → P6 → P8.6–P8.8 → Z**. P1.5 **no sale** sin P8.5: una venta con NC en Provet no debe emitirse. Cada tarea: prueba y esquema Zod **primero (RED)**, luego código, luego las tres compuertas (`npx tsc --noEmit`, `npx vitest run`, `env -u NODE_ENV npx next build`). Antes de tocar Next.js: `node_modules/next/dist/docs/`.

### K0 — Base común (antes de todo)

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **K0.1** | Tipo `DocumentKey` (`/^\d{11}$/`) y `borrador-<id>` en archivo nuevo `src/mappers/documentKey.ts` + tests; documentar D-1/D-2 en este plan. | Opus |
| **K0.2** | Decisión de Jean sobre las preguntas abiertas (§6). | Jean |

### P1 — Ventas de mostrador en la cola

| Tarea | Qué | Archivos | Modelo |
| :--- | :--- | :--- | :--- |
| **P1.1** | Esquema Zod: `countersale` booleano **obligatorio** en `provetInvoiceRawSchema` (si falta, falla en voz alta); fixtures con las 6 ventas de la clínica (anonimizadas). | `src/schemas/provetApi.ts` | Sonnet |
| **P1.2** | Lectura: facturas con `countersale__is=true` — Finalized por `invoice_date__gte` y borradores (`status__is=0`) por `modified__gte`; clientes, teléfonos y filas por lotes; **truncado ⇒ error**, nunca lista parcial. | `src/services/provetCounterSales.ts` (nuevo) | Sonnet |
| **P1.3** | Mapeador puro factura → fila de cola: ítems con `sum_total` **verbatim**, `total_with_vat`, `detectTotalMismatch`, `finalizedAt = invoice_date`, sin paciente. | `src/mappers/counterSaleToQueue.ts` (nuevo) | **Opus** |
| **P1.4** | `GET /api/consultations` junta consultas y ventas en una lista; corte, estado de cola y coincidencia con Siigo funcionan igual. **Refresco:** el poller actual (20 s) y `queue-state`; ningún proveedor de datos nuevo. | `src/app/api/consultations/route.ts` | Sonnet |
| **P1.5** | Emisión de una venta de mostrador: re-derivación del total, comprobación de NC y de corte **por factura** (D-3), sin depender de la consulta. | `src/app/api/invoices/route.ts` (ya > 150: la lógica nueva va a un archivo nuevo) | **Opus** + `/code-review high` |
| **P1.6** | UI: etiqueta «Venta de mostrador» / «Consulta»; paciente «—»; el ojo abre el resumen de solo lectura de la venta. | `QueueCells.tsx`, `ConsultationReadOnlySummary.tsx` | Sonnet |
| **P1.7** | Prueba de aceptación: las 6 ventas de la clínica ($174.100) aparecen en «Listas» y en la factura de Siigo en mock. | `src/test/` | Sonnet |

### P2 — Número de factura como ID

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **P2.1** | Medir (script ya listo, ampliar): ¿una consulta con **dos** facturas Finalized (NC y refacturación)? Define si K1 hace falta. | Sonnet |
| **P2.2** | `provetToQueue`: `row.id` = número de la factura Finalized de la consulta; `consultationId` e `invoiceId` aparte (D-2). Dos Finalized para una consulta ⇒ bloqueo con mensaje en español (si P2.1 lo confirma). | **Opus** |
| **P2.3** | Esquema de la petición (`invoiceRequest.ts`): `documentKey` + `invoiceId`; claims, historial, bloqueos y auditoría reciben la clave nueva **sin cambiar columnas**; los `.pg` siguen pasando. | **Opus** + `/code-review high` |
| **P2.4** | Marca de emisión en Siigo y reconciliador: confirmar que la búsqueda por marca (`buildEmissionMarker`) no depende del ID de consulta; si depende, ajustar. | **Opus** |
| **P2.5** | Mostrar el número donde hoy sale `#id` (cola, cajón «Facturar …», historial, paneles de reclamos, pendientes, devoluciones, detector de anulaciones, auditoría) + **búsqueda por número**. Textos de error con «factura 112600…» en vez de «consulta #…». | Sonnet |
| **P2.6** | Revisar los tres botones y paneles que citan «consulta #» (`StalePendingPanel`, `InvoiceClaimsPanel`, `CreditNoteQueuePanel`, `AnnulmentDetectorPanel`) y los textos de ayuda (`src/content`, `docs/ayuda`). | Sonnet |
| **P2.7** | Historial: una venta de mostrador emitida aparece y se puede anular (la anulación sigue en P8). | Sonnet |

### P3 — Quitar de «Listas» + texto corto

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **P3.1** | SQL `docs/sql/SQL_V_descartes.sql`: tabla `queue_dismissals(document_key, dismissed_by, dismissed_at, restored_at, restored_by)`; idempotente; la corre Jean a mano (convención del repo). | **Opus** |
| **P3.2** | Servicio + `POST`/`DELETE /api/queue-dismissals`; estado «descartada» en el cruce de la cola (`queueStateStore.ts`, `queueStateCross.ts`); evento de auditoría con la persona. | **Opus** |
| **P3.3** | **El servidor rechaza emitir una fila descartada** (409 en español) — un descarte no se salta con otra pestaña. | **Opus** + `/code-review high` |
| **P3.4** | UI: botón «Ya está en Siigo» (confirmación en línea, como «Sí, ya lo hice»). «Volver a la lista» vive **dentro del ojo** de «Otras → Descartadas» (la tabla solo trae el ojo); cualquier usuario con sesión, con auditoría. **Refresco:** evento tras guardar + `queue-state`. | Sonnet |
| **P3.5** | Texto: «Posible factura en Siigo» → corto y profesional, p. ej. «Posible FV en Siigo · FV-3-20841» (`externalMatchView.ts`, `externalPairNotes`); sin cambiar la lógica. Redacción con la skill `ux-research:ux-copy`. | Sonnet |

### P8 — Anular cualquier factura (consulta o venta de mostrador)

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **P8.1** | Medir (script, solo lectura): de las 23 NC de venta, ¿traen `credited_invoicerow` las 4 parciales?; qué son las **5 NC cuya original es otra NC**; cuántas tienen NC en Siigo. | Sonnet (corre Jean) |
| **P8.2** | Esquema Zod: `credit_note_original_invoice` en `provetInvoiceRawSchema`; **en una NC es obligatorio** (si falta, falla en voz alta). | Sonnet |
| **P8.3** | Enlace NC → factura original **del lado del código** (sus filtros `__is|in` se ignoran, medido): `fetchCreditNotes` ya baja las NC sin ventana; unir por URL a la factura y clasificar consulta / venta. La cola de devoluciones deja de depender de `original_consultation`. | **Opus** |
| **P8.4** | `credit_note_claims.original_consultation_id` guarda la **clave de la factura original** (D-1), sin cambiar columnas; NC parcial por líneas (`partialCreditNote.ts`, `findFullReversal`) por factura. | **Opus** |
| **P8.5** | Bloqueo «esta factura tiene una NC real de Provet» **por factura**: lo usan la emisión de una venta (P1.5) y `AnnulmentBlockedByCreditNoteError`. **Condición de P1.5.** | **Opus** + `/code-review high` |
| **P8.6** | UI: «Anular» del historial y la cola de devoluciones muestran el número de factura y «Venta de mostrador»; textos sin «consulta #». | Sonnet |
| **P8.7** | **NC de una NC (5 de 70):** hoy sin diseño. Por defecto no se emite sola: aparece en la cola como «Nota crédito de una nota crédito · revisar en Siigo». Compuerta de evidencia antes de cualquier guarda. | **Opus** |
| **P8.8** | Pruebas con las formas medidas (consulta, venta total, venta parcial, NC de NC). | Sonnet |

### P4 — Cliente nuevo y consumidor final

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **P4.1** | Tests de «cliente nuevo» con datos de Provet incompletos (7 % sin correo ni calle en ventas de mostrador [MEDIDO]): qué bloqueos salen y que el cajón deja completarlos. La app **no escribe en Provet** (test que lo vigile). | Sonnet |
| **P4.2** | Acción **«Consumidor final»** en el cajón (documento `222222222222`, nombre y tipo según el tercero que ya existe en Siigo [MEDIDO]). La regla D28 sigue: **Facturar** bloqueado, **Revisar y facturar** activo, como hoy. | Sonnet |
| **P4.3** | Aviso en el cajón cuando el tercero **ya existe** en Siigo con datos distintos a los de Provet (lectura `GET /v1/customers?identification=`; **0 escrituras**). Resuelve que lo tecleado en el cajón se ignora en silencio (H-10). | Sonnet |
| **P4.4** | **Abierto, bloqueado:** botón explícito «Actualizar tercero en Siigo» (`PUT`). No se hace sin sandbox: nunca se ha medido. Ver §5. | Opus (cuando se desbloquee) |
| **P4.5** | Caso B (tercero nuevo): **primera factura real supervisada** (§4). Registrar el resultado en `EVIDENCIA_APIS.md §1.14`. | Jean + Haiku (doc) |

### P5 — Barra y vista «Otras»

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **P5.1** | `queueFilterGroups.ts`: fijos = Listas · Falta mapear (**solo con filas**, como hoy) · Todas; menú «Otras» = **Sin finalizar**, Ya facturadas en Siigo, Anterior al inicio, Sin cobro, **Descartadas**. Pruebas de conteo. | Sonnet |
| **P5.2** | **Todas** las vistas de «Otras»: sin columnas **Finalizada** y **Estado**, sin botones, solo el ojo. Sacar la tabla de `ConsultationQueue.tsx` (406 líneas) a componentes nuevos < 150. | Sonnet |
| **P5.2b** | El ojo (`ConsultationReadOnlySummary`) muestra lo que dejó de verse en la tabla: **motivo** («Ya facturada en Siigo · FV-3-…», «Anterior al inicio de la app», «Sin cobro», «Descartada por … el …»), **fecha de finalización** y, en «Descartadas», «Volver a la lista». | Sonnet |
| **P5.3** | Ayuda y globos que mencionan «Sin finalizar en Provet» como pestaña. | Haiku |

### P6 — «Control y corte de puntos»

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **P6.1** | Lista de ítems no facturables (`["504"]`) en archivo nuevo + prueba; regla D-5. | Sonnet |
| **P6.2** | `provetToSiigo`: omitir la línea de $0 de esos ítems en facturas **mixtas**; si **todas** las líneas son de esos ítems ⇒ la fila va a «Sin cobro» aunque el total no sea 0 (defensa, hoy 0 casos); Σ líneas == total se mantiene. | **Opus** + `/code-review high` |
| **P6.3** | El cajón muestra «No se factura: Control y corte de puntos» (nunca se omite en silencio). | Sonnet |

### Z — Cierre

| Tarea | Qué | Modelo |
| :--- | :--- | :--- |
| **Z.1** | Medir el costo de la cola con +47 documentos/5 d (`scripts/medir-cola-produccion.ts`): ≤ 60/min en `/invoice/`. | Sonnet (corre Jean) |
| **Z.2** | `docs/PROJECT_STATE.md`: bloque `### Resolved` por pedido + `## Last Update`; extender la skill `subtarea` con el plan V. | Haiku |
| **Z.3** | **Puesta en marcha** (Jean): ver §4. | Jean |

## 4. Puesta en marcha (condiciones)

1. **K0/P2 desplegados antes de la primera factura real** (H-7: hoy 0 filas; con una sola factura emitida ya habría que migrar).
2. Primera emisión: **cliente que ya exista en Siigo**; luego **un cliente nuevo de monto bajo**, con el contador presente (caso B sin medir).
3. Cada merge a `main` despliega a producción: solo con «mergea» de Jean.

## 5. P7 — ¿Que Siigo se actualice desde Provet?

**Recomendación: no automático.** Razones:
- El tercero de Siigo es el dato fiscal y lo usa la contabilidad (cartera, pagos, otras facturas); Provet no tiene tipo de documento ni responsabilidad fiscal.
- `PUT /v1/customers/{id}` es **[DOC] sin medir** y no hay sandbox: una sobrescritura errónea en producción afecta datos contables.
- Lo que sí es un defecto hoy: lo tecleado en el cajón **se ignora en silencio** para un tercero existente. P4.3 lo hace visible (lectura, sin riesgo).
- **Siguiente paso, solo si Jean lo confirma y hay sandbox:** botón explícito «Actualizar tercero en Siigo» (P4.4), por cliente y por campo, nunca automático.

## 6. Decisiones de Jean (2026-11-20) y preguntas que quedan

| # | Decisión |
| :-: | :--- |
| Q1 | «Falta mapear» **solo con filas**, como hoy. |
| Q2 | Se quitan Finalizada, Estado y botones en **todas** las vistas de «Otras»; el motivo pasa al ojo (P5.2b). |
| Q3 | **Cualquier factura se puede anular** → P8 entra en el alcance. |
| Q4 | `222222222222`: «Facturar» sigue bloqueado (D28), como hoy. |
| Q5 | **Cualquier usuario** con sesión puede volver a poner en la lista un descarte, con auditoría. |
| Q6 | P4.3 (aviso de datos distintos) entra ahora; P4.4 (`PUT`) queda para después, **sujeto a cambios**. |

**Preguntas nuevas**

| # | Pregunta | Por defecto |
| :-: | :--- | :--- |
| Q7 | Las **5 NC cuya original es otra NC** (7 %): ¿se emiten solas o se dejan para revisión manual en Siigo? | Revisión manual (P8.7) |
| Q8 | ¿«Anular» una venta de mostrador usa el mismo motivo DIAN 2 (anulación) que una consulta? | Sí |
