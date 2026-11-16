# Plan D — «Facturar directo» desde la cola «Por facturar»

- **Fecha:** 2026-11-16. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** plan **aprobado por Jean el 2026-11-16**, con las respuestas de «Preguntas abiertas». Ejecución: `/subtarea D<n>`.
- **Pedido (dueña):** emitir enseguida desde la fila, sin pasar por el editor, **sin quitar el editor**.
- **Decisiones de Jean (no se relitigan):** confirmación **en línea** en la fila (estilo «Sí, ya lo hice»); para todo usuario con sesión; solo se manda directo lo que cumple **todo**; fila lista = **[Facturar]** + **[Revisar y facturar]**; fila no lista = **[Facturar] gris** + **[Revisar y facturar]** + aviso no invasivo (P2, Jean 2026-11-16: «Revisar y facturar» siempre disponible; sustituye a «Editar»); contado y crédito por igual. Fuera: lote, celular (T16), payload de contado.
- **Sustituye** las microtareas E.3, E.5–E.9 de `docs/AUDIT_REPORT.md` §22.9. **Reutiliza** lo hecho: E.1 (`emissionEligibility.ts`), E.2 (servidor: `origin`, interruptor), E.4 (`.pg` de concurrencia), E.10 (sin Ctrl+Enter). Las decisiones E-02 (diálogo modal) y E-01 (nombres «Revisar»/«Facturar», «Facturar» gris en fila no lista) quedan reemplazadas por las de arriba.

Etiquetas: **[CÓDIGO]** leído hoy (archivo:línea) · **[DOC]** documento del repo · **No lo sé**.

## 0. Hallazgos de la verificación

### 0.1 Lo que el código dice y cambia el plan

| # | Hallazgo | Consecuencia |
| :--- | :--- | :--- |
| V-1 | **La mitad del trabajo ya existe.** `emissionBlockers` es pura y está en `src/mappers/emissionEligibility.ts:77` (no en el cajón: el cajón solo la llama, `QuickEditDrawer.tsx:216`). `directEmissionBlockers(row, ctx)` (`:123`) ya es «la regla del cajón sobre el formulario sin tocar + D1–D7, D28», y `blockerNote` (`:142`) ya arma «primer motivo y N más». Tests: `emissionEligibility.test.ts` (302 líneas, 31/31 mutaciones detectadas) [CÓDIGO] | No se crea otra regla. El mapper nuevo solo **envuelve** `directEmissionBlockers` (estado de la fila, nota, resumen, firma). Prohibido copiar condiciones |
| V-2 | **El servidor ya está hecho (E.2).** `invoiceRequestSchema.origin` (`"drawer"`/`"direct"`); `route.ts:543-555`, antes de leer nada: `direct` ∧ `netConfirmed` ⇒ 400 `direct_not_eligible`; `direct` con `DIRECT_EMISSION_ENABLED` ≠ `true` ⇒ 409 `direct_emission_disabled`. `GET /api/consultations` ya publica `meta.directEmission` (`consultations/route.ts:152`) [CÓDIGO] | **El servidor no cambia, salvo D3b** (interruptor de administración, §2.2). La UI **no lee** `meta.directEmission`: `QueueMeta` no tiene el campo (`consultationQueueCache.ts:219`). D3 lo añade, ausente = apagado |
| V-3 | **Bug latente en crédito.** `directEmissionBlockers` arma los valores con `initialValues` (`:136`), que pone `paymentMethod: ""`. El cajón, en crédito, sustituye ese campo por `CREDIT_PAYMENT_LABEL` (`QuickEditDrawer.tsx:140`). Hoy, en crédito, el cajón está habilitado y `directEmissionBlockers` dice D23 «Falta la forma de pago» para **todas** las filas [CÓDIGO] | La sustitución sale del cajón a una función pura compartida (`withPaymentMode`) que usan los dos (D1). Sin esto, ninguna fila sería «lista» en crédito |
| V-4 | **En contado ninguna fila puede estar lista.** La fila trae `paymentMethod: "Pendiente"` fijo (`provetToQueue.ts:264`) y el detalle `paymentMethod: ""` (`consultationQueue.ts:428`). La regla fija de §22.2 prohíbe un valor por defecto [CÓDIGO][DOC] | «Contado y crédito por igual» se cumple con **la misma regla**, pero en contado el resultado es siempre «no lista» (D23). Pregunta abierta P1 sobre cómo se ve eso |
| V-5 | **Hipótesis confirmada: no hace falta llamar a Provet por fila.** `buildQuickEditDetailFromQueueRow(row, mapping)` es pura (`consultationQueue.ts:418-437`) y es la única fuente del cajón (`page.tsx:203-206`). Límite: la fila tiene hasta 20 s (lista) y 5/10 s (estado). El servidor revalida contra Provet total, líneas, borrador, corte, nota crédito (C-11, 10.25, F.3, C-18) y F.8 antes del claim; **no** revalida correo, nombre ni dirección contra Provet [CÓDIGO][DOC §22.1 inventario] | Igual que el cajón: el directo no abre un hueco nuevo. Los datos de cliente no revalidados son lo que la confirmación debe mostrar (§6) |
| V-6 | **Ctrl+Enter no existe.** E.10 lo quitó de toda la app; `src/test/noCtrlEnter.test.ts` lo vigila [CÓDIGO] | La premisa «Ctrl+Enter del drawer no cambia» está desactualizada. Regla: **ningún atajo** para el directo; el test sigue verde |
| V-7 | **`W.action` no es un ancho:** es `pr-4` (`ConsultationQueue.tsx:169`). La columna se ajusta al contenido [CÓDIGO] | Dos botones + confirmación necesitan un ancho mínimo declarado; se mide a 1366 px (D5) |
| V-8 | **No hay jsdom** en el repo (`package.json`): los tests de componente son `renderToStaticMarkup` [CÓDIGO][DOC §R E.1] | Teclado, Esc, clic fuera y foco **no** se prueban con eventos DOM en Vitest. La máquina de estados va en un reductor puro (D2) y el cableado DOM se comprueba en navegador real con Playwright (D6) |
| V-9 | `handleSubmit` lee `selectedId`/`selectedDetail` (`page.tsx:462-554`): no puede emitir una fila que no esté abierta en el cajón [CÓDIGO] | D3 lo convierte en `submitEmission(target, values, opts)` fuera de `page.tsx` (§2) |
| V-10 | `detailSignature` solo cubre total y líneas (`drawerRowStatus.ts:104-108`), no correo, documento ni nombre [CÓDIGO] | La confirmación necesita su propia firma (§4), que **incluye** `detailSignature` |
| V-11 | La dueña eligió crédito (A2) en la fase P (`PROJECT_STATE.md` → `## Last Update`). **Medido por Jean el 2026-11-16 en Supabase: `contado`.** | **Con `contado`, el directo no habilita ninguna fila (V-4, P1).** Sirve solo tras activar el crédito de A2 (lista de activación de `PLAN_A2_FACTURA_CREDITO.md` §12, pasos 3 y 5) |

### 0.2 Correcciones a la premisa del encargo

- `emissionBlockers` **no** está en `QuickEditDrawer.tsx:216`: ahí solo se llama. Vive en `emissionEligibility.ts` (V-1). El mapper nuevo no la extrae: ya está extraída.
- Ctrl+Enter ya no existe (V-6). `W.action` no es una celda ancha (V-7).
- `QueueStatusContent` ya muestra «Sin finalizar en Provet», «Falta mapear» y el estado del servidor (EN_EDICION, EN_PROCESO…) (`QueueCells.tsx:60-93`). El aviso nuevo **no** repite esos motivos (§5).
- La decisión 3 decía a la vez «el botón directo sale gris» y «fila no lista: solo [Revisar y facturar]». **Resuelto por Jean (P2, 2026-11-16):** [Facturar] gris cuando falta algo; [Revisar y facturar] en todas las filas, también en las listas (reemplaza a [Editar]).

## 1. Alcance

### 1.1 Archivos nuevos (todos < 150 líneas)

| Archivo | Contenido | Tarea |
| :--- | :--- | :--- |
| `src/mappers/quickEmitReadiness.ts` (+ `.test.ts`) | `rowEmitReadiness(row, ctx)` ⇒ `{ kind: "hidden" \| "ready" \| "blocked", blockers, note, focus?, summary, signature }`. Puro, O(líneas de la fila) | D1 |
| `src/mappers/directConfirmState.ts` (+ `.test.ts`) | Reductor puro de la máquina de estados (§4) | D2 |
| `src/services/invoiceEmissionClient.ts` (+ `.test.ts`) | `submitEmission(deps, target, values, opts)`: cuerpo, `Idempotency-Key`, reintentos y clasificación del resultado, sacados de `page.tsx`. `deps.request` inyectable (tests sin red) | D3 |
| `src/hooks/useInvoiceEmission.ts` | Estado React de la emisión (`isSubmitting`, `emittingId`, `retryAttempt`, error, F.8, retenciones) sobre `submitEmission` | D3 |
| `src/components/QueueRowActions.tsx` (+ `.test.ts`) | Celda de acción: los 4 aspectos de §4 y el aviso de §5 | D5 |
| `docs/ui/mockups/_src/16-facturar-directo.body.html`, `docs/ui/mockups/16-facturar-directo.html` | Mockup (§7) | D4 |
| `docs/sql/SQL_D_emision_directa.sql` | Migración a mano (§2.2): `catalog_mapping.direct_emission_enabled boolean NOT NULL DEFAULT false`. Idempotente y aditiva. Se registra en `src/test/pgRouteHarness.ts` y `scripts/medir-memoria/schema.ts` | D3b |
| `src/components/DirectEmissionSetting.tsx` (+ `.test.ts`) | Selector de Ajustes → Mapeo (§2.2) | D5b |

### 1.2 Archivos a modificar

| Archivo | Tarea | Cambio |
| :--- | :--- | :--- |
| `src/mappers/emissionEligibility.ts` | D1 | `withPaymentMode(values, mode)` exportada; `DirectContext.paymentMode`; `directEmissionBlockers` la aplica (V-3). `blockerNote` con «+N» y tantos motivos como quepan (P5) |
| `src/components/QuickEditDrawer.tsx` | D1, D6 | `:140` llama a `withPaymentMode` (0 neto). D6: prop `initialFocus?: { target; fiscal? }` (§5) |
| `src/hooks/consultationQueueCache.ts`, `src/hooks/useConsultationQueue.ts` | D3 | `QueueMeta.directEmission?: boolean`; el hook lo expone; ausente o error = `false` |
| `src/app/page.tsx` | D3, D6 | `handleSubmit` ⇒ `useInvoiceEmission` (baja de líneas); D6 cablea lectura, confirmación y apertura del cajón tras error |
| `src/components/ConsultationQueue.tsx` | D5 | `:512-553` (botón + `title`) ⇒ `<QueueRowActions …/>`; props nuevas |
| `src/content/ayuda.ts`, `docs/ayuda/TEXTOS.md` | D7 | Textos de §9, `estado: "porRevisar"` hasta el «sí» de Jean |
| `src/mappers/catalogMapping.ts` | D3b | `directEmissionEnabled: z.boolean().optional()` (ausente = `false`) |
| `src/app/api/catalog-mapping/route.ts` (+ test) | D3b | GET lo devuelve; PUT solo admin; cambio auditado |
| `src/mappers/auditEvent.ts` (+ test) | D3b | `describeCatalogMappingChange` registra valor anterior, nuevo y actor |
| `src/app/api/invoices/route.ts` (+ tests y `.pg`) | D3b | Tras `readCatalogMapping()` (`:726`) y **antes del claim** (`:845`): `origin: "direct"` con el interruptor de Ajustes apagado ⇒ 409 `direct_emission_disabled`, el mismo código de E.2 |
| `src/test/pgRouteHarness.ts`, `scripts/medir-memoria/schema.ts` | D3b | Cargar el SQL nuevo |
| `src/app/settings/mapping/page.tsx` | D5b | Montar `DirectEmissionSetting` junto a `PaymentModeSetting` |
| `docs/AUDIT_REPORT.md` §22.9, `docs/PROJECT_STATE.md`, `docs/README.md` | D0, D8 | Sustitución de E.3/E.5–E.9; estado por tarea; fila del SQL nuevo |

### 1.3 Límite de 150 líneas

Hoy (`wc -l`, 2026-11-16). **Ninguno queda conforme; no se reinterpreta la regla.** Lo nuevo va en archivos nuevos.

| Archivo | Líneas hoy | Regla en este plan |
| :--- | :--- | :--- |
| `src/components/ConsultationQueue.tsx` | 575 | **Delta neto ≤ 0**: salen ~40 líneas del botón y su `title`, entran ~10 de props y la celda |
| `src/components/QuickEditDrawer.tsx` | 594 | D1: 0 neto. D6: **≤ +6** (prop + efecto de foco) |
| `src/app/page.tsx` | 632 | Fuera del límite (`src/app`), pero **delta neto < 0**: `handleSubmit` (~93 líneas) sale a `useInvoiceEmission` |
| `src/mappers/emissionEligibility.ts` | 145 | **≤ 150** tras D1 (+3 a +5). Si no cabe, `withPaymentMode` va a un archivo nuevo |
| `src/components/QueueCells.tsx` | 94 | No se toca |
| `src/mappers/paymentMode.ts` | 147 | **No se toca** (no cabe nada) |
| `src/mappers/catalogMapping.ts` | 575 | D3b: **≤ +3** (un campo con comentario). Inevitable: el esquema vive ahí |
| `src/mappers/auditEvent.ts` | 826 | D3b: **≤ +3** |

Cada informe lista `wc -l` antes y después de cada archivo de esta tabla.

### 1.4 No tocar

- `src/app/api/**` y todo `src/services/` salvo el archivo nuevo de D3 y lo que §1.2 asigna a D3b: **el servidor no cambia** (V-2). D3b es la única excepción y toca solo el interruptor.
- `src/mappers/provetToSiigo.ts`, `consultationQueue.ts`, `provetToQueue.ts`; `provetToSiigo.contado.golden.test.ts` (**no se edita**).
- `src/mappers/drawerRowStatus.ts`, `queueStateWire.ts`, `src/services/invoiceClaims.ts`, `editLockStore.ts`, `src/hooks/useEditLock.ts`.
- `src/test/noCtrlEnter.test.ts`, `src/test/noMocksInProduction.test.ts`.
- `src/mocks/`.

## 2. Una sola ruta de emisión

**Regla:** el directo y el cajón llaman a **la misma** `submitEmission` con valores construidos por **el mismo** código. El directo no tiene validación propia más allá de las condiciones de fila ya existentes en `directEmissionBlockers` (D1–D7, D28).

| Pieza | Cajón (hoy) | Directo |
| :--- | :--- | :--- |
| Detalle | `buildQuickEditDetailFromQueueRow(row, mapping)` | **idéntico** (misma llamada, mismo `mapping`) |
| Valores | `withPaymentMode(estado del formulario, paymentMode)` | `withPaymentMode(initialValues(detail, defaults), paymentMode)` = el formulario tal como abre el cajón |
| Regla | `emissionBlockers(…)` vacía | `directEmissionBlockers(row, ctx)` vacía (= la anterior sobre los valores sin tocar + D1–D7, D28) |
| Payload | `buildInvoicePayloadFromQuickEdit(…, { enforceTotalMatch: !values.netConfirmed })` | idéntico (`netConfirmed` siempre `false`) |
| Cuerpo | `{ consultationId, expectedTotal, payload, netConfirmed, history, confirmedExternalMatches? }` | idéntico **+ `origin: "direct"`**. El cajón **no** añade `origin` (ausente = `drawer`): su cuerpo queda byte a byte |
| `Idempotency-Key` | una por `submitEmission`, la misma en los 5 reintentos | idéntico |
| Ruta | `POST /api/invoices` | la misma; sin ruta nueva |

### 2.1 Guardianes del cajón y cómo los cubre el directo

| Guardián del cajón | Dónde está | Directo |
| :--- | :--- | :--- |
| `canSubmit` (cuadra, `isBalanced`) | `emissionBlockers` D13 | Igual (misma función). Descuadre ⇒ no lista |
| Ítems sin mapear | D15 + `findUnmappedItems` (`page.tsx:210-216`) | Igual: `rowEmitReadiness` recibe `findUnmappedItems(row.items, …)` calculado con la misma función y los mismos `mapping`/`siigoProducts`/`fallbackItemCode`. Catálogo sin cargar ⇒ D17 (`gate.canEmit` falso), nunca «lista» por catálogo vacío |
| `providerChanged` (M.5) | D27, firma `detailSignature` | Durante la confirmación: firma propia (§4) que la contiene. Cambio ⇒ la confirmación se invalida (vuelve a reposo con aviso). No hay botón «Ya revisé»: para revisar está el cajón |
| F.8 (`ExternalInvoiceMatchDialog`) | 409 `external_invoice_match` ⇒ diálogo | **El mismo diálogo** sobre la cola (ya aprobado, E-06). «Emitir de todos modos» reenvía con `confirmedExternalMatches` **y** `origin: "direct"`. Es el único modal del flujo: lo dispara el servidor, no el botón |
| `lock` (T5, aviso) | `EditLockNotice`; no bloquea el cajón | D7 ya existente: otro puesto la tiene abierta ⇒ no lista, «La está revisando {nombre}» (§3) |
| `emissionBlocked` (M.4) | D8, `emissionHolds` | Igual: el mapa es por consulta y lo comparten los dos caminos |
| `gate` (modo/catálogo) | D17 | Igual. Además el modo (`Producción`/`Pruebas`) entra en el resumen y en la firma |
| `rowState`/`canBillState` | D2, D6 | Igual (la fila trae `queueState` solo si el servidor lo verificó, `partitionQueueRows`) |
| `totalMismatch`, `hasCreditNote` | D11, D12: exigen confirmar el neto | **Nunca listas** (`netConfirmed` es `false`); el servidor además rechaza `direct`+`netConfirmed` (400) |
| `fullyReversed` | D10 | No lista; «Revisar y facturar» queda **deshabilitado** como hoy el botón (`ConsultationQueue.tsx:531`) |
| `rejected` (E-08) | D9, solo con el cajón abierto | Tras un `Rejected` del directo: retención local D9 en `emissionHolds` (ver §6) |
| `isSubmitting` | D25 | §4: una emisión por pestaña |
| Crédito (A2) | forma de pago fija `CREDIT_PAYMENT_LABEL`; el servidor verifica el modo (A2 T6) | `withPaymentMode` (V-3). El servidor no cambia: un mapeo cacheado viejo da 409 `payment_mode_changed` ⇒ cajón con el error |
| Contado | `paymentMethod` lo elige la persona | Sin fuente ⇒ D23 siempre (V-4) |

### 2.2 Interruptor de administración (D3b, D5b — pedido de Jean, 2026-11-16)

Objetivo: que la dueña o el administrador apaguen [Facturar] **en segundos y desde la app**, sin entrar a Vercel ni esperar un despliegue, y que quede registrado quién lo cambió.

| Pieza | Regla |
| :--- | :--- |
| Dónde se guarda | `catalog_mapping.direct_emission_enabled` (`boolean NOT NULL DEFAULT false`). Mismo patrón que `invoice_payment_mode` de A2 |
| Quién lo cambia | Solo admin (el PUT de `catalog-mapping` ya es solo admin). Evento de auditoría con valor anterior, nuevo y actor |
| Encendido efectivo | `DIRECT_EMISSION_ENABLED === "true"` (Vercel, se pone una vez) **y** `direct_emission_enabled = true` (Ajustes, día a día). Cualquiera apagado ⇒ apagado |
| Servidor | Comprobación de E.2 sin cambios (`route.ts:543-555`) + la nueva tras `readCatalogMapping()` y antes del claim. Apagado ⇒ 409 `direct_emission_disabled`, sin claim ni POST a Siigo. El cajón (`origin` ausente) no se afecta |
| Base ilegible | Se trata como **apagado** (el directo se rechaza; el cajón sigue como hoy). Nunca «asumir encendido». No es fail-open: apagado es el lado seguro |
| UI | [Facturar] se dibuja solo si `meta.directEmission` (variable) **y** `mapping.directEmissionEnabled` (llega con el mapeo que ya carga `useEmissionOptions`, refrescado cada minuto). `GET /api/consultations` no cambia |
| Retraso | Al apagar: el servidor rechaza enseguida; la cola deja de dibujar [Facturar] en ≤ 60 s. Un clic en esa ventana ⇒ 409 ⇒ cajón con el mensaje de E.2 («use Revisar»), sin nada enviado |
| Contado | El interruptor no habilita nada en contado (V-4) |
| Selector (D5b) | Bloque «Facturar directo desde la cola», junto a «Forma de pago de la factura». Casilla + confirmación en línea al cambiar. Texto fijo: «Muestra el botón Facturar en las filas listas. Apagarlo deja solo Revisar y facturar.» Si la variable de Vercel está apagada: «No disponible en este servidor» y casilla deshabilitada. No admin: no lo ve |

## 3. Bloqueo de edición `EN_EDICION` y doble emisión

**Qué garantiza hoy el código (no de memoria):**

- La **única** cerradura fiscal es el claim: `acquireInvoiceClaim` (`invoiceClaims.ts:205-238`) es **un** `INSERT … ON CONFLICT (consultation_id) DO UPDATE … WHERE invoice_claims.status = 'annulled'`. Un solo ganador entre puestos, lambdas y regiones; el perdedor recibe `ConsultationAlreadyClaimedError` ⇒ 409 con `claimConflictMessage` (`:92-122`). La ruta lo toma en `route.ts:845`, **antes** del POST a Siigo.
- `consultation_edit_locks` (T5) es **solo aviso**: ninguna ruta fiscal lo lee (`editLockStore.ts:6-10`, vigilado por `editLockStore.test.ts`). Da `EN_EDICION` en la cola (`queueState.ts:131-145`).
- E.4 ya probó en Postgres real: 2 × directo, directo ∥ cajón y 10 mezclados ⇒ **1 POST a Siigo y 1 fila en `invoice_claims`** (`route.concurrency.pg.test.ts`, bloque «E.4»).

**Decisión para el directo:**

| Caso | Qué hace |
| :--- | :--- |
| Otro puesto tiene la consulta abierta en el cajón (`EN_EDICION`, `!editing.mine`) | **No lista** (D7, ya en `directEmissionBlockers`). Queda [Revisar y facturar] con el aviso de T5 de hoy |
| Esta pestaña confirma en línea | **No toma** `EN_EDICION` (no hay cajón; la confirmación dura segundos). P3 con default |
| Dos puestos confirman y emiten a la vez | El claim decide: 1 FV. El perdedor recibe 409 `consultation_already_claimed` ⇒ `holdsEmission` lo retiene (`errorTranslator.ts:59-66`) y se abre su cajón con el texto del servidor |
| Doble clic en «Sí, emitir» | `ref` síncrona en `useInvoiceEmission` (el `isSubmitting` de React no es síncrono) + botón deshabilitado ⇒ 1 envío. Si salieran 2, el claim da 1 FV |

No se añade guard nuevo: el directo hereda el claim. Criterio de prueba: §8 (D3 doble clic; E.4 sigue verde sin cambios).

## 4. Confirmación en línea y estado «emitiendo»

### 4.1 Máquina de estados (una por pestaña, no por fila)

```
         clic [Facturar] (fila lista)
reposo ───────────────────────────────▶ confirmando{id, firma}
  ▲  ▲                                     │   │
  │  └── Cancelar / Esc / clic fuera ──────┘   │ clic [Sí, emitir $X]
  │  └── invalidar (ver tabla) ────────────────┤ (firma igual y fila aún lista)
  │                                            ▼
  └──────────── respuesta (cualquiera) ◀── emitiendo{id}
```

- **Una sola fila en `confirmando`.** Pulsar [Facturar] en otra fila mueve la confirmación (la primera vuelve a reposo).
- `emitiendo` **ignora** cambios de la fila: el sondeo mostrará `EN_PROCESO` (el propio claim) y eso no cancela nada; la fila muestra «Emitiendo…» por el estado local.
- Reductor puro (`directConfirmState.ts`): acciones `ask(id, firma)`, `cancel(motivo)`, `rowsChanged(lecturas)`, `confirm(firma)`, `settled`. `confirm` solo produce el efecto «emitir» si la firma coincide y la lectura actual es `ready`; si no, pasa a `reposo` con motivo.

**Firma de la confirmación** (`rowEmitReadiness(...).signature`): `detailSignature(detail)` + nombre, tipo y número de documento, correo, teléfono, `queueState.state`, `paymentMode`, `gate.mode`. Es una cadena: un sondeo que trae los mismos datos en otro objeto **no** cambia nada (el problema de `page.tsx:235-239`, botones grises en cada refresco, no vuelve: nada depende de `isRefreshing`).

| Evento con la fila en `confirmando` | Resultado |
| :--- | :--- |
| Firma distinta | `reposo` + aviso en la fila «Cambió en Provet o en el estado · revise» (`aria-live`) |
| La fila deja de estar `ready` (p. ej. otro puesto abre el cajón ⇒ D7) | `reposo` + el aviso normal de la fila no lista |
| La fila desaparece de la página (filtro, orden, página, sale de la lista) | `reposo`; anuncio «Se canceló la confirmación de #id» |
| Cambio de pestaña, cajón abierto, vista celular (T16), sesión expirada | `reposo` |
| Esc (con el cajón cerrado) o clic/foco fuera de la celda de acción | `reposo`; foco vuelve a [Facturar] de esa fila |

### 4.2 Qué ve cada fila

| Estado de esta pestaña | Fila afectada | Demás filas |
| :--- | :--- | :--- |
| reposo | según §5 | — |
| confirmando | [Sí, emitir $ X] [Cancelar] + franja de resumen (§6) | Sin cambio; sus botones siguen activos (pulsarlos mueve la confirmación) |
| emitiendo | [⟳ Emitiendo…] deshabilitado, `aria-busy`; «Reintentando n de 5» si `retryAttempt > 0` | **Todos** los botones de acción deshabilitados (`disableActions` ya incluye `isSubmitting`, `page.tsx:239`). El sondeo del historial sigue pausado (`page.tsx:132`) |
| otro puesto emite | Lo que ya hay: insignia «Emitiendo · {nombre}» (M.6a) y fila no lista (D6) | — |

### 4.3 Foco y accesibilidad

- Entrar en `confirmando`: el foco va a **[Cancelar]** (criterio de E-02, no negociado de nuevo: un Enter accidental no emite). Para emitir con teclado: Shift+Tab a [Sí, emitir $ X] y Enter.
- Orden de Tab: [Facturar] → [Revisar y facturar] ([Facturar] gris es `aria-disabled`, enfocable, para que el teclado llegue a su `title`). En confirmación: [Sí, emitir $ X] → [Cancelar].
- Un solo `aria-live="polite"` (oculto) en la cola anuncia: entrada en confirmación (el resumen de §6), cancelación con motivo, «Emitiendo la factura de #id», resultado (el toast ya es región viva, `ToastRegion`).
- Tras éxito, la fila sale de la lista: el foco va a la acción de la fila siguiente; si no hay, al buscador.
- Sin atajo de teclado (V-6).

## 5. Aviso de «qué falta» en la fila

| Lectura de la fila | Celda de acción |
| :--- | :--- |
| `hidden` (D1 celular, D2 fuera de corte, D3 ya facturada en Siigo) | Nada, como hoy |
| `ready` | **[Facturar]** (primario) **[Revisar y facturar]** (secundario) |
| `blocked` | **[Facturar]** gris (`aria-disabled`, `title` = motivos) + **[Revisar y facturar]** (secundario). Deshabilitado con el mismo predicado y `title` de hoy (`ConsultationQueue.tsx:531-548`: `disableActions`, revertida, sin finalizar, sin estado, estado no facturable). Debajo, el aviso |
| Modo contado (P1) | Solo **[Revisar y facturar]**, sin [Facturar] gris y sin aviso: el motivo es global (no hay forma de pago), no de la fila |
| Interruptor apagado (`meta.directEmission` falso o ausente) | **Exactamente lo de hoy**: un solo [Facturar] que abre el cajón, sin aviso |

**Texto del aviso:** `text-xs text-muted`, una línea, sin icono rojo ni banda: los `rowText` de los bloqueadores que **no** ya muestre `QueueStatusContent`, unidos por « · » mientras quepan en una línea (tope fijo de caracteres, calibrado a 1366 px en D5); el resto como «+N» (P5). No se repiten: D2, D3, D4 («Sin finalizar en Provet»), D5/D6/D7 (insignia de estado), D15 («Falta mapear»). Si no queda ninguno, no hay aviso. Sin el sufijo « · use Revisar» (el botón ya lo dice).

Ejemplos: «Correo del cliente vacío o inválido · Teléfono incompleto» · «Correo del cliente vacío o inválido +2» · «Tiene nota crédito · confirme el neto» · «Consumidor final».

- El aviso es un `<button>` con estilo de enlace: abre el cajón **enfocado en el campo** (`blocker.target`, y `fiscal` abre el bloque de dirección). Para eso el cajón recibe `initialFocus` y hace lo que ya hace `goTo` (`QuickEditDrawer.tsx:241-245`): `attempted`, `fiscalOpen` y foco. Sin `target` (p. ej. D13) abre el cajón sin foco especial.
- `title` del aviso = la lista completa de motivos, separados por « · ».
- En contado: ver P1.

## 6. Qué ve el usuario antes de confirmar · error al emitir

**Franja de confirmación** (bajo la fila, misma tabla, `bg-cool-grey`, borde izquierdo `#0052CC`, sin sombra, `p-2`):

> Emitir factura electrónica de **$ 85.000** a **María Pérez** · CC 1.020.304 · maria@correo.com · **Crédito — abono en Siigo Nube** · Modo **Producción**: va a la DIAN.

- Total = `sumQuickEditItems(detail.items)`, el mismo número del botón del cajón (no la cabecera de Provet).
- Forma de pago: en crédito la etiqueta fija de A2; en contado no aplica (nunca lista).
- Modo `Pruebas`: «Modo **Pruebas**: no va a la DIAN» (texto de `emissionModeState`).
- Por qué estos campos: son los que el servidor **no** revalida contra Provet (V-5) y, en crédito, un error no se anula desde la app (A2 K-P4: «Anúlela en Siigo Nube con la contadora»).

**Resultado:**

| Respuesta | Qué pasa |
| :--- | :--- |
| 200 `Accepted` | Toast E-13 (número, cliente, total); la fila sale al refrescar. En crédito, el aviso de abono de A2 en el historial no cambia |
| 200 esperando a la DIAN | Toast `warn` de hoy |
| 200 `Rejected` | Se abre el cajón de esa consulta con E-08 + retención D9 en `emissionHolds` (no se ofrece reemitir aunque se cierre el cajón) |
| 409 `external_invoice_match` | `ExternalInvoiceMatchDialog` sobre la cola (§2.1) |
| Cualquier otro error (4xx traducido, 409 `payment_mode_changed`, `direct_emission_disabled`, red) | Se abre el cajón con el `translatedError` y su acción rápida (`QUICK_FIX`, regla «Errores en la UI»). El error vive en el hook, no en el cajón, así que sobrevive a su reinicio por `detail.id` (`QuickEditDrawer.tsx:156-165`) |
| Resultado desconocido (`holdsEmission`) | Igual que hoy: retención M.4 en `emissionHolds`, el cajón abierto con `EMISSION_OUTCOME_UNKNOWN_MESSAGE`, refresco de cola e historial |

## 7. UI y mockup

Spec: `docs/proyecto/UI_UX_DESIGN_SPEC.md` (paleta `#F4F6F8`/`#FFFFFF`/`#0052CC`/`#1A202C`, `p-2`–`p-4`, radio ≤ `rounded-md`, sin sombras grandes ni neón, `lucide-react` con significado). Botones `size="sm"` de `@/components/ui/Button`, como hoy.

**Propuesta (ASCII). 👤 Jean aprueba antes de D5** (y D4 lo pasa a `16-facturar-directo.html`):

```
┌────────┬──────────────────┬──────────┬────────────┬──────────────────────────┬───────────────────────────────┐
│Consulta│ Cliente          │ Total    │ Estado     │                          │ Acción                        │
├────────┼──────────────────┼──────────┼────────────┼──────────────────────────┼───────────────────────────────┤
│ #4521  │ María Pérez      │ $ 85.000 │ Por factur.│                          │ [Facturar][Revisar y facturar]│  ← lista
├────────┼──────────────────┼──────────┼────────────┼──────────────────────────┼───────────────────────────────┤
│ #4522  │ Juan Gómez       │ $ 40.000 │ Por factur.│                          │ [Facturar]░[Revisar y factur.]│  ← no lista ([Facturar] gris)
│        │                  │          │            │                          │ Correo del cliente vacío +1 ↗ │    (aviso gris, enlace)
├────────┼──────────────────┼──────────┼────────────┼──────────────────────────┼───────────────────────────────┤
│ #4523  │ Ana Ruiz         │ $ 62.000 │ Por factur.│                          │ [Sí, emitir $ 62.000][Cancelar]│  ← confirmando
│ ┃ Emitir factura electrónica de $ 62.000 a Ana Ruiz · CC 52.111.222 · ana@correo.com ·                       │
│ ┃ Crédito — abono en Siigo Nube · Modo Producción: va a la DIAN.                                             │
├────────┼──────────────────┼──────────┼────────────┼──────────────────────────┼───────────────────────────────┤
│ #4524  │ Luis Mora        │ $ 30.000 │ Por factur.│                          │ [⟳ Emitiendo… ]               │  ← emitiendo
├────────┼──────────────────┼──────────┼────────────┼──────────────────────────┼───────────────────────────────┤
│ #4525  │ Rosa Díaz        │ $ 55.000 │ La revisa  │                          │ [Facturar]░[Revisar y factur.]│  ← EN_EDICION: el estado
│        │                  │          │ Carlos     │                          │                               │    ya lo dice, sin aviso
└────────┴──────────────────┴──────────┴────────────┴──────────────────────────┴───────────────────────────────┘
```

- Ancho mínimo de la celda de acción: el de [Sí, emitir $ 999.999.999][Cancelar]; se mide a **1366 px** y a `lg` (sin desborde ni salto de línea en los botones). **Importes grandes (pedido de Jean, 2026-11-16, mockup D-03c):** botones `nowrap` + cifras tabulares + `flex: none` en [Cancelar], nunca se montan. El importe va en el botón si `$ X` tiene ≤ 13 caracteres; si es más largo el botón dice solo «Sí, emitir» y el importe queda en la franja. Regla pura con test en `QueueRowActions.test.ts`.
- Contado (P1): la celda solo tiene [Revisar y facturar]; el mockup lo muestra aparte.
- Sin iconos rojos en el aviso; `Loader2` animado solo en «Emitiendo…».

## 8. Tests primero

| Tarea | Test que se escribe antes | RED | GREEN confirma |
| :--- | :--- | :--- | :--- |
| D1 | `quickEmitReadiness.test.ts`: (a) **tabla compartida**: para cada caso de `emissionEligibility.test.ts` + crédito/contado, `kind === "ready"` ⇔ el cajón renderizado sin tocar (`renderToStaticMarkup`, `data-testid="emit-button"` sin `disabled`). (b) crédito: fila completa ⇒ `ready`; contado ⇒ `blocked` D23. (c) `hidden` en D1–D3. (d) `totalMismatch`, `hasCreditNote`, `fullyReversed`, EN_EDICION ajeno ⇒ `blocked`; EN_EDICION propio ⇒ `ready`. (e) nota: motivos unidos por « · » hasta el tope de caracteres, resto «+N», sin D2–D7/D15, sin « · use Revisar». (f) `focus` = primer bloqueador con `target`. (g) resumen: total = `sumQuickEditItems`, cliente, documento, correo, forma, modo. (h) firma: cambia con total, línea, correo, documento, nombre, estado, modo de pago, `gate.mode`; **no** cambia con otro objeto de iguales datos. `emissionEligibility.test.ts`: `withPaymentMode` y V-3 | Módulo inexistente; V-3 rojo en (b) | Una sola regla; crédito elegible |
| D2 | `directConfirmState.test.ts`: cada transición de §4.1 y fila de la tabla de invalidación; dos `confirm` seguidos ⇒ 1 efecto «emitir»; `confirm` con firma vieja ⇒ `reposo`; `emitiendo` ignora `rowsChanged`; una sola fila en `confirmando` | Módulo inexistente | — |
| D3 | `invoiceEmissionClient.test.ts` (`deps.request` falso): cuerpo directo = cuerpo cajón + `origin: "direct"` **byte a byte** (`JSON.stringify`, mismo payload); cuerpo cajón **sin** `origin` igual al literal capturado **antes** del cambio; misma `Idempotency-Key` en los 5 reintentos; 409 F.8 ⇒ `external_match`; `holdsEmission` ⇒ `held`; `Rejected` ⇒ `rejected`; 2xx ilegible ⇒ `lostResponseError`. `consultationQueueCache.test.ts`: `meta.directEmission` ausente ⇒ `false` | Módulo inexistente | `page.tsx` usa el hook; tests del cajón intactos |
| D3b | `catalogMapping.test.ts`: fila sin el campo ⇒ `false`, serializa igual que hoy. `catalog-mapping/route.test.ts`: GET lo devuelve; PUT admin guarda y audita (anterior, nuevo, actor); no admin ⇒ 403. `invoices/route.test.ts` (ruta real + Siigo falso): `direct` con Ajustes apagado ⇒ 409 `direct_emission_disabled`, 0 claim, 0 POST; Ajustes encendido ⇒ igual que E.2; columna ilegible ⇒ `direct` rechazado; cajón sin cambios. `.pg`: apagado concurrente con un directo ⇒ ninguna FV directa empezada después del apagado | Columna y rechazo inexistentes | Dos interruptores, fail-closed |
| D4 | — (mockup) | — | 👤 «sí» de Jean |
| D5 | `QueueRowActions.test.ts` (`renderToStaticMarkup`): los 4 aspectos de §4.2 y §5; orden Facturar → Revisar y facturar; [Facturar] gris con `aria-disabled` y `title`; contado ⇒ solo «Revisar y facturar»; aviso como botón con su `title`; «Revisar y facturar» deshabilitado con el predicado de hoy; **cualquiera de los dos interruptores apagado ⇒ marcado igual al de hoy** (literal capturado antes). `ConsultationQueue.test.ts` verde sin editar sus aserciones | Componente inexistente | — |
| D5b | `DirectEmissionSetting.test.ts` (`renderToStaticMarkup`): admin ve la casilla; variable apagada ⇒ deshabilitada con «No disponible en este servidor»; confirmación en línea; textos en español | Componente inexistente | — |
| D6 | `QuickEditDrawer.test.ts`: `initialFocus` con `fiscal` ⇒ bloque de dirección abierto y errores visibles en el primer render. **Playwright** (navegador real, `/run`): Esc y clic fuera cancelan; foco en [Cancelar]; Enter sobre [Cancelar] no emite; firma cambiada (mock del sondeo) invalida; error ⇒ cajón abierto con el error; F.8 ⇒ diálogo; doble clic ⇒ 1 POST | Prop inexistente | Cableado DOM verificado fuera de Vitest (V-8) |
| D7 | `Ayuda.test.ts` (existente): pantallas y globos nuevos con `estado: "porRevisar"` no se renderizan | Textos inexistentes | 👤 «sí» de Jean ⇒ `aprobado` |
| D8 | — | — | — |

Además, en todas: `provetToSiigo.contado.golden.test.ts`, `emissionEligibility.test.ts`, `noCtrlEnter.test.ts` y E.4 (`route.concurrency.pg.test.ts`) **verdes sin editar** sus literales.

## 9. Ayuda de la app (texto para recepción, 👤 lo aprueba Jean)

Borrador para `src/content/ayuda.ts` (pantalla `cola` y `facturar`) y `docs/ayuda/TEXTOS.md`:

- Pasos (`cola`): «Si la fila dice **Facturar**, pulse y luego **Sí, emitir $…**: la factura sale sin abrir el panel. Antes de confirmar, lea el cliente, el correo y el total.» · «Si **Facturar** está gris, falta algo: la nota gris dice qué. Púlsela y el panel se abre en ese campo.» · «**Revisar y facturar** abre el panel siempre, esté lista o no.»
- Globo `facturar-directo`: «Emite enseguida. Pide confirmar en la misma fila. Esc cancela.»
- Globo `revisar-y-facturar`: «Falta un dato o hay algo que revisar. Se corrige y se emite en el panel.»
- `RUTINA_RECEPCION` (`ayuda.ts:56`): «Busque al cliente, pulse **Facturar** y luego **Sí, emitir $…** (o **Revisar y facturar** si quiere revisar).»
- Aviso de cambio de hábito (R-E1 de §22.11): «Facturar» ya no abre el panel en las filas listas.

## 10. Evidence gate

Guard: la lectura «lista para emitir» (`rowEmitReadiness`) decide si una fila puede emitirse sin el cajón. Vive en la UI; el servidor no cambia.

| Pregunta | Respuesta |
| :--- | :--- |
| 1. ¿Documentado? | No es comportamiento de proveedor: es una regla interna de UI. Siigo no documenta un paso de confirmación; no hay mecanismo que implementar. La regla **es** la del cajón (`emissionBlockers`), ya existente y probada; el directo no inventa condiciones |
| 2. ¿Endpoint o campo nativo? | Lo nativo ya se usa: estado de Provet (`provetStatus`, borrador), `consultation.invoice` vía `queueState`, corte (F.3), claim. No hay campo nativo de «datos de cliente revisados». El servidor conserva todos sus guards (claim, F.8, C-11, C-18, 10.12, 10.25, modo, A2 T6, `direct_not_eligible`) |
| 3. ¿Posible en los datos de la clínica? | Sí para notas crédito reales y filas con `sum_total` negativo (medidas en el tenant real, `CLAUDE.md`). Filas sin correo o de consumidor final (`222222222222`): posibles (el cajón ya tiene sus motivos D20/D28), frecuencia real **No lo sé**. Qué fracción de filas reales saldría «lista»: **No lo sé**. Medición: al activar en producción (§12), contar en la UI filas `ready` vs `blocked` por motivo durante las primeras semanas (sin sacar datos de la clínica al repo; `/medicion-*.txt` está ignorado) |
| Interruptor de Ajustes (D3b) | No es comportamiento de proveedor; es configuración propia. Solo puede **rechazar** un `origin: "direct"` antes del claim. Si dispara mal (apagado sin querer, o base ilegible): [Facturar] desaparece y se usa [Revisar y facturar], el camino de hoy. No bloquea ninguna factura del cajón |
| 4. Radio de daño | **Falso «no lista»:** la persona usa el cajón, el camino de hoy; costo, un clic. **Falso «lista»:** sale a la DIAN una factura con datos de Provet que nadie miró (correo o nombre equivocado con formato válido, R-E3). En contado se corrige con NC desde la app; **en crédito la app no emite NC** (A2 K-P4): se anula en Siigo Nube con la contadora. Por eso la franja muestra cliente, documento, correo, forma de pago, total y modo, y el foco empieza en [Cancelar]. Riesgo de habituación aceptado (R-E9): la confirmación para el clic por error, no la desatención |

## 11. Modelo por tarea

Regla: `docs/proyecto/AGENT_WORKFLOW_RULES.md` §4. Ante la duda, el más alto.

| Modelo | Tareas | Por qué |
| :--- | :--- | :--- |
| **Opus** + `/code-review high` | D1, D2, D3, D3b, D6 | D1 y D2 deciden qué sale a la DIAN sin revisión (guard en la ruta de emisión); D3 mueve el envío, la `Idempotency-Key`, los reintentos y las retenciones M.4; D3b es esquema de BD, autorización y un rechazo en la ruta de emisión; D6 cablea qué valores se envían y el camino de error |
| **Sonnet** | D4, D5, D5b, D7 | Mockup, componentes de UI, pantalla de ajustes, textos de ayuda |
| **Haiku** | D0, D8 | Solo documentación |

## 12. Orden y dependencias

```
D0 ─ D1 ─ D2 ─ D3 ─ D3b ─ D4(👤 mockup) ─ D5 ─ D5b ─ D6 ─ D7(👤 textos) ─ D8
 │                    │
 │               SQL a mano (👤 Jean) antes del merge de D3b
 └─ D4 puede ir en paralelo desde D0
```

- D1 antes que todo: sin la lectura pura no hay qué mostrar ni qué confirmar.
- D3 antes de D5/D6: sin `submitEmission(target, …)` no se puede emitir una fila sin abrirla.
- D3b después de D3 y antes de D5: la UI necesita los dos interruptores para decidir si dibuja [Facturar].
- **El SQL de D3b se corre en Supabase antes del merge de D3b** (si no, el `SELECT` de `catalog-mapping` falla). Correrlo antes es inocuo: el código viejo ignora la columna.
- D5 no se empieza sin el «sí» del mockup (D4). El mockup incluye el selector de D5b.
- Nada visible cambia hasta D6 **y** los dos interruptores: con cualquiera apagado la cola es la de hoy (test de D5).

**Activación (👤 Jean, tras D8):**

1. Crédito de A2 activo en producción (hoy `contado`, V-11): sin eso el directo no habilita ninguna fila (V-4).
2. Recepción leyó la ayuda aprobada (D7).
3. `DIRECT_EMISSION_ENABLED=true` en Vercel Producción (una sola vez; efecto en el siguiente despliegue). Con el interruptor de Ajustes apagado, nada cambia todavía.
4. El día de la primera factura real a crédito supervisada de A2 (§12 paso 5 de ese plan): encender «Facturar directo desde la cola» en Ajustes → Mapeo. Sin semana previa en Pruebas (P8): en Pruebas las facturas no van a la DIAN, así que recepción tendría que facturar dos veces para medir.
5. **Las 5 primeras facturas directas, supervisadas** por Jean o la dueña: comparar en Siigo Nube cliente, documento, correo y total con la franja de confirmación. Revisar `audit_events` por `origin` y 0 duplicadas.
6. Volver atrás: apagar el interruptor en Ajustes (rechazo inmediato en el servidor; el botón desaparece en ≤ 60 s). La variable de Vercel queda como apagado de fondo.

**Skill `/subtarea`:** ajustada el 2026-11-16 (opción A de Jean): el prefijo elige el plan (`T*` = A2, `D*` = este). Comprueba la aprobación de la cabecera, el mockup (D5), los textos (D7) y Playwright (D6), y añade las reglas de §1.4.

## 13. Gates

Por tarea, los tres en verde o no hay avance:

1. `npx tsc --noEmit`
2. `npx vitest run`
3. `env -u NODE_ENV npx next build`

Además: `/code-review high` en D1, D2, D3, D3b, D6 antes del push; D3b con sus `.pg` en Postgres real (sin Postgres: «código listo, `.pg` sin correr», no ✅); `wc -l` de §1.3 antes y después; D6 con la sesión de Playwright descrita en el informe (si la app no arranca sin credenciales en esta sesión: **No lo sé**, se mide con `/run` en D5 y, si no arranca, D6 no se cierra); commits semánticos, autor Jean Carlo Herran Rodriguez, sin trailers de IA; merge a `main` solo con «mergea» de Jean.

## Tabla final de microtareas

| # | Qué | Archivos | Modelo | `/code-review high` | Criterio de aceptación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **D0** | Registrar el plan y la sustitución de E.3/E.5–E.9 | `docs/AUDIT_REPORT.md` §22.9 (nota «sustituidas por `PLAN_FACTURAR_DIRECTO.md`»), `docs/PROJECT_STATE.md`, `docs/README.md` | Haiku | No | §22.9 remite a este plan; E-02/E-01 marcadas como reemplazadas |
| **D1** | Lectura pura «¿lista?» + crédito en la regla | `src/mappers/quickEmitReadiness.ts` (nuevo) + test; `src/mappers/emissionEligibility.ts` (`withPaymentMode`, `paymentMode`, «+N») + test; `QuickEditDrawer.tsx:140` | Opus | **Sí** | Tabla compartida verde: `ready` ⇔ cajón sin tocar habilitado; crédito elegible, contado no; firma de §4.1; `emissionEligibility.ts` ≤ 150; cajón 0 neto |
| **D2** | Máquina de estados de la confirmación | `src/mappers/directConfirmState.ts` (nuevo) + test | Opus | **Sí** | Todas las filas de §4.1; firma vieja nunca emite; 1 sola confirmación; `emitiendo` inmune al sondeo |
| **D3** | Un solo envío para cajón y directo | `src/services/invoiceEmissionClient.ts` (nuevo) + test; `src/hooks/useInvoiceEmission.ts` (nuevo); `src/app/page.tsx`; `src/hooks/consultationQueueCache.ts`, `useConsultationQueue.ts` (+ test) | Opus | **Sí** | Cuerpo del cajón byte a byte igual al de antes; directo = cajón + `origin`; misma clave en reintentos; F.8, M.4 y `Rejected` clasificados; `meta.directEmission` ausente = apagado; `page.tsx` baja de 632; sin cambio visible |
| **D3b** | Interruptor de administración: SQL, esquema, PUT auditado y rechazo en la ruta | `docs/sql/SQL_D_emision_directa.sql` (nuevo); `src/mappers/catalogMapping.ts`; `src/app/api/catalog-mapping/route.ts`; `src/mappers/auditEvent.ts`; `src/app/api/invoices/route.ts`; `src/test/pgRouteHarness.ts`; `scripts/medir-memoria/schema.ts` + tests y `.pg` | Opus | **Sí** | SQL corrido por Jean **antes** del merge; GET devuelve `false` por defecto; PUT solo admin (no admin ⇒ 403) y auditado; `direct` con Ajustes apagado ⇒ 409 `direct_emission_disabled`, 0 filas de claim, 0 POST; base ilegible ⇒ directo rechazado, cajón intacto; `origin` ausente idéntico a hoy (tests de E.2 y E.4 verdes sin editar) |
| **D4** | Mockup | `docs/ui/mockups/_src/16-facturar-directo.body.html`, `docs/ui/mockups/16-facturar-directo.html` (`node docs/ui/mockups/_src/build.mjs`) | Sonnet | No | 👤 «sí» de Jean por pantalla: lista, no lista, confirmando, emitiendo, error ⇒ cajón, F.8, contado, selector de Ajustes |
| **D5** | Celda de acción | `src/components/QueueRowActions.tsx` (nuevo) + test; `src/components/ConsultationQueue.tsx` | Sonnet | No | Mockup aprobado; 4 aspectos + aviso de §5; interruptor apagado = marcado de hoy; `ConsultationQueue.tsx` delta ≤ 0; sin desborde a 1366 px |
| **D5b** | Selector en Ajustes → Mapeo | `src/components/DirectEmissionSetting.tsx` (nuevo) + test; `src/app/settings/mapping/page.tsx` | Sonnet | No | Solo admin; confirmación en línea; variable de Vercel apagada ⇒ deshabilitado con su texto; errores en español; < 150 líneas; spec de UI |
| **D6** | Cableado en la página y foco del cajón | `src/app/page.tsx`; `src/components/QuickEditDrawer.tsx` (`initialFocus`, ≤ +6) + test | Opus | **Sí** | Confirmación invalidada por firma/fila/pestaña/cajón/celular; error ⇒ cajón con error y acción rápida; F.8 con `origin: "direct"`; Playwright de §8 en el informe |
| **D7** | Ayuda para recepción | `src/content/ayuda.ts`, `docs/ayuda/TEXTOS.md` + `Ayuda.test.ts` | Sonnet | No | 👤 textos aprobados por Jean ⇒ `estado: "aprobado"` |
| **D8** | Cierre documental y activación | `docs/PROJECT_STATE.md`, `docs/AUDIT_REPORT.md` §22.9, este plan | Haiku | No | Lista de activación de §12 publicada; estado por tarea al día |

## Estado de ejecución

Lo actualiza cada `/subtarea` al cerrar, con los gates en verde.

| # | Modelo | `/code-review high` | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| D0 | Haiku | No | ✅ | 2026-11-16 | este commit |
| D1 | Opus | Sí | ✅ | 2026-11-16 | este commit |
| D2 | Opus | Sí | ✅ | 2026-11-16 | este commit |
| D3 | Opus | Sí | ✅ | 2026-11-16 | este commit |
| D3b | Opus | Sí | ✅ (`.pg` corridos; SQL corrido en Supabase el 2026-11-16) | 2026-11-16 | `fb6d1cc` |
| D4 | Sonnet | No | ✅ (mockup D-01…D-08c y D-03c aprobado por Jean 2026-11-16) | 2026-11-16 | este commit |
| D5 | Sonnet | No | ✅ (sin medir a 1366 px: lo mide D6) | 2026-11-16 | este commit |
| D5b | Sonnet | No | ✅ | 2026-11-16 | este commit |
| D6 | Opus | Sí | ✅ (Playwright 23/23 en navegador real, `/api/*` simulado) | 2026-11-16 | este commit |
| D7 | Sonnet | No | ✅ código (textos `porRevisar`, falta «sí» de Jean) | 2026-11-16 | este commit |
| D8 | Haiku | No | ✅ (sesión Sonnet, superior al modelo del plan; lista de activación en §12) | 2026-11-16 | este commit |

## Preguntas abiertas para Jean

| # | Pregunta | Default propuesto · **Respuesta de Jean (2026-11-16)** |
| :--- | :--- | :--- |
| P1 | En **contado** ninguna fila puede estar lista (V-4: no hay forma de pago sin inventarla). ¿Qué se ve? | La fila se ve **como hoy con el interruptor apagado**: un solo botón, rotulado «Revisar y facturar», **sin** aviso (el motivo es global, no de la fila; la ayuda lo explica). Nunca una forma de pago por defecto · **Aceptado.** |
| P2 | Fila no lista: ¿solo [Revisar y facturar] (diseño explícito) o también [Facturar] gris (frase «sale gris»)? | Solo [Revisar y facturar] + aviso. El mockup muestra las dos variantes · **[Facturar] gris cuando haga falta; [Revisar y facturar] siempre disponible** (también en filas listas, reemplaza a [Editar]). |
| P3 | ¿La confirmación en línea toma `EN_EDICION` para que otro puesto vea «La está revisando»? | **No**: dura segundos y el claim ya garantiza 1 FV (§3). Si se quiere, es una segunda instancia de `useEditLock` en D6 · **Aceptado** (no toma `EN_EDICION`). |
| P4 | ¿El importe va en el botón («Sí, emitir $ 62.000») o solo en la franja? | En el botón y en la franja; si no cabe a 1366 px, solo en la franja · **Aceptado.** |
| P5 | Aviso: «+N» (este encargo) o «y N más» (E-01, hoy en `blockerNote`) | «+N» · **«+N», y más motivos si caben en la línea; si no, «+N».** |
| P6 | Tras emitir en crédito, ¿algún aviso extra en la cola sobre el recibo de abono? | No: el aviso persistente de A2 ya vive en el historial (`CreditReceiptAlert`) · **Aceptado.** |
| P7 | ¿Consumidor final sigue fuera del directo (D28)? | Sí, hasta cerrar el pendiente #4 de F.8 (§19.17) · **Aceptado el propuesto:** [Facturar] gris con «Consumidor final»; se emite desde [Revisar y facturar]. |
| P8 | ¿Cómo se enciende el interruptor? | **Decidido 2026-11-16:** los dos botones quedan siempre; el interruptor solo añade o quita [Facturar] y es el botón de apagado. Se enciende directo en Producción junto con el crédito de A2, con las 5 primeras supervisadas; sin semana en Pruebas (§12) |
