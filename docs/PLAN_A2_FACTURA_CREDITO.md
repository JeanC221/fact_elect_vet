# Plan A2 — Factura electrónica a crédito con abono posterior

- **Fecha:** 2026-11-12. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** plan **aprobado por Jean el 2026-11-12**, con los defaults de «Preguntas abiertas». Ejecución: `/subtarea T<n>` (`.claude/skills/subtarea/SKILL.md`).
- **Origen:** `docs/AUDIT_REPORT.md` §20.3, §20.6, §20.7, §20.10 (A2) y §20.12.
- **Fase:** solo A2. No incluye recibos de caja, pagos múltiples (C1/C3) ni anticipos.

## 0. Decisión y hallazgos de la verificación

### 0.1 Decisión (dueña, 2026-11-12)

| Punto | Decisión |
| :--- | :--- |
| Documento | Solo factura electrónica. La app no emite recibo de caja |
| Forma de pago | Crédito, vencimiento el mismo día de la factura |
| Abono | Lo registra la dueña en Siigo Nube, después. Uno por factura, por el total |
| K-P2 (contadora) | **Sí** acepta factura a crédito con recibo de abono |
| K-P4 (anulación) | Sin decisión de la contadora. Default aprobado: la app **no** emite NC de una factura en modo crédito. Texto: «Anúlela en Siigo Nube con la contadora» |

### 0.2 Lo que el código dice y cambia el plan

| # | Hallazgo [CÓDIGO] | Consecuencia |
| :--- | :--- | :--- |
| V-1 | El payload de la factura **se arma en el navegador** (`src/mappers/consultationQueue.ts:586,599` llama a `provetToSiigoInvoice` con el mapeo cacheado en `localStorage`, refrescado cada minuto). `POST /api/invoices` lo recibe ya armado | El guard H-6 y `MissingEmissionSettingError` del mapper **no son control de servidor**. Un PC con el mapeo viejo emitiría en el modo anterior. Hace falta una verificación en la ruta, antes del claim (T6) |
| V-2 | La ruta no revisa la forma de pago del payload: `catalog_mapping.payments` solo se lee para la etiqueta del historial (`route.ts:733`) | La verificación de T6 es nueva, no un ajuste |
| V-3 | `siigoPaymentSchema` es `z.object` sin `.passthrough()`: hoy un `due_date` en el payload se descarta en silencio al parsear | Al declarar `due_date`, un payload de contado con `due_date` pasaría. T5 y T6 lo cierran |
| V-4 | `form_snapshot` lo declara el navegador (`history.formSnapshot` del body) y la reparación de huérfanos **no lo reconstruye** (`invoiceHistoryRepair.ts:259`) | El modo por factura va en **columna**, no en `form_snapshot` (§4) |
| V-5 | La fila de `invoices` puede faltar aunque la factura exista (`recordInvoiceEmission` nunca lanza; queda huérfana hasta la reparación) | El bloqueo de NC no puede depender solo de la fila. «Sin fila» o «modo desconocido» = bloqueado (§5) |
| V-6 | Hay **tres** caminos de NC, no dos: anulación total (`POST /api/credit-notes`), NC parcial (`POST /api/partial-credit-notes`) y su toma de claim (`creditNoteClaims.ts`) | El bloqueo cubre los tres |
| V-7 | `POST /api/credit-notes` ya lee la factura de Siigo **antes** del claim (`fetchInvoiceSource`, `route.ts:266`) y copia sus `payments` a la NC | Esa lectura da una segunda señal, independiente de la base: la forma de pago que Siigo guardó |
| V-8 | El commit `c78c9d4` implementó parte de esto y se revirtió 3 minutos después (`f17284c`). Cubría config, `due_date` y la rama del mapper. No cubría V-1, V-4, V-5, V-6 | Su diff sirve de referencia para T2 y T5 (`git show c78c9d4`). No se restaura con `git revert` |
| V-9 | La sonda S5 (NC de una factura a crédito ya abonada) nunca se corrió | El comportamiento de Siigo ahí es desconocido. Refuerza el default de K-P4 |

### 0.3 Correcciones a la premisa del encargo

- **Tamaños reales** (`wc -l`, hoy): `provetToSiigo.ts` **487** (no 500), `catalogMapping.ts` **568** (no 572), `invoices/route.ts` 1064, `credit-notes/route.ts` 504. Los 500 y 572 eran los del commit revertido.
- **`src/app` está fuera del límite de 150 líneas** (`.claude/CLAUDE.md`). Las dos rutas no son violaciones. Las violaciones que A2 toca están en `src/mappers`, `src/services` y `src/components` (§1.3).
- **§20.7 define S2 con 2 recibos** (uno por forma de pago). La decisión es **1 recibo por el total**. S2 se corre así (§9).
- **§20.10 estima A2 en 2–3 microtareas.** Con V-1, V-5 y V-6 son **11**. La nota de «esfuerzo» de A2 en §20.3 (5) queda optimista; no cambia la decisión.

## 1. Alcance

### 1.1 Archivos nuevos

| Archivo | Contenido |
| :--- | :--- |
| `docs/sql/SQL_P4_modo_pago.sql` | Migración a mano (§2.2). Se registra en `src/test/pgRouteHarness.ts` y en `scripts/medir-memoria/schema.ts`, que leen los SQL por ruta |
| `src/mappers/paymentMode.ts` (+ `.test.ts`) | Tipo `InvoicePaymentMode`, resolución de la forma de pago, guard H-6, `checkPayloadPaymentMode`, `paymentModeFromSiigoPayments`, etiqueta de crédito. Puro, < 150 líneas |
| `src/mappers/provetToSiigo.contado.golden.test.ts` | Payload de contado byte a byte (T1) |
| `src/mappers/provetToSiigo.credito.test.ts` | Rama de crédito (T5) |
| `src/services/creditModeBlock.ts` (+ `.test.ts`, `.pg.test.ts`) | `CreditModeInvoiceError`, lectura de `invoices.payment_mode` dentro de la transacción del claim. < 150 líneas |
| `src/components/PaymentModeSetting.tsx` (+ `.test.tsx`) | Selector de Ajustes (T8). < 150 líneas |
| `scripts/probar-p4-credito-sandbox.ts` (+ `.test.ts`) | Sonda S2 (T10) |

### 1.2 Archivos a modificar

| Archivo | Tarea | Cambio |
| :--- | :--- | :--- |
| `src/mappers/catalogMapping.ts` | T2 | 2 campos en `catalogMappingSchema` |
| `src/app/api/catalog-mapping/route.ts` (+ test) | T2, T7 | Columnas nuevas en GET/PUT; validación del PUT |
| `src/test/pgRouteHarness.ts`, `src/test/*Schema.test.ts`, `scripts/medir-memoria/schema.ts` | T2 | Cargar el SQL nuevo para que los `.pg` vean las columnas |
| `src/mappers/invoiceHistory.ts`, `src/services/invoiceHistoryRead.ts`, `src/services/invoiceHistoryStore.ts`, `src/services/invoiceHistoryRepair.ts` (+ tests) | T3 | Campo `paymentMode` de punta a punta |
| `src/services/invoiceClaims.ts`, `src/services/creditNoteClaims.ts` | T4 | Una llamada a `creditModeBlock` dentro de la transacción |
| `src/app/api/credit-notes/route.ts`, `src/app/api/partial-credit-notes/route.ts` (+ tests) | T4 | Señal de Siigo antes del claim; respuesta 409 tipada |
| `src/schemas/siigo.ts` (+ test) | T5 | `due_date` en `siigoPaymentSchema`; regla «máximo uno» |
| `src/mappers/provetToSiigo.ts` | T5 | Delegar la forma de pago a `paymentMode.ts` |
| `src/app/api/invoices/route.ts` (+ tests) | T6 | Leer modo del servidor, verificar payload, pasar el modo al historial |
| `src/app/settings/mapping/page.tsx` | T8 | Montar el selector |
| `src/components/QuickEditDrawer.tsx`, celda de acciones del historial y de NC pendientes | T9 | Forma de pago de solo lectura en crédito; aviso de abono; anular deshabilitado |
| `docs/PROJECT_STATE.md`, `docs/AUDIT_REPORT.md`, `docs/apis/EVIDENCIA_APIS.md`, `docs/README.md` | T0, T10, T11 | §11 |

### 1.3 Límite de 150 líneas

Archivos sobre el límite que A2 toca. **Ninguno queda conforme con este plan; no se reinterpreta la regla.**

| Archivo | Líneas hoy | Regla en A2 |
| :--- | :--- | :--- |
| `src/mappers/provetToSiigo.ts` | 487 | Delta neto **≤ 0**: el bloque H-6 y su error se mudan a `paymentMode.ts` (re-exportados) |
| `src/mappers/catalogMapping.ts` | 568 | +4 (dos campos con comentario). Inevitable: el esquema vive ahí |
| `src/mappers/invoiceHistory.ts` | 470 | Delta mínimo, declarado en el informe |
| `src/services/invoiceHistoryStore.ts` | 390 | Ídem |
| `src/services/invoiceHistoryRead.ts` | 239 | Ídem |
| `src/services/invoiceHistoryRepair.ts` | 427 | Ídem |
| `src/services/invoiceClaims.ts` | 696 | ≤ +3 (una llamada) |
| `src/services/creditNoteClaims.ts` | 544 | ≤ +3 (una llamada) |
| `src/components/QuickEditDrawer.tsx` | 588 | Delta mínimo; lo nuevo va en componente aparte si pasa de 10 líneas |

Cada informe de sesión lista el `wc -l` antes y después de cada archivo de esta tabla.

### 1.4 No tocar

- `src/mappers/creditNoteFromSiigo.ts`, `src/mappers/partialCreditNote.ts`: la NC en crédito se bloquea, no se adapta.
- `src/mappers/consultationQueue.ts`, `src/mappers/provetToQueue.ts`: la cola no cambia.
- `src/hooks/useEmissionOptions.ts`, `src/hooks/emissionOptionsStorage.ts`: el mapeo ya viaja completo; los campos nuevos llegan solos.
- Estados de `invoice_claims` y `credit_note_claims`, reconciliación, `Idempotency-Key`, `stamp.send`, `mail.send`.
- `docs/proyecto/PROJECT_REQUIREMENTS.md`: solo si Jean lo pide (§1.2.1 describe el pago; revisar en T11).
- `src/mocks/`.

## 2. Configuración

### 2.1 Campos en `catalog_mapping`

| Columna | Tipo | Default | Campo Zod | Regla |
| :--- | :--- | :--- | :--- | :--- |
| `invoice_payment_mode` | `text NOT NULL` | `'contado'` | `invoicePaymentMode: z.enum(["contado","credito"]).optional()` | Ausente = `contado` |
| `credit_payment_type_id` | `integer NULL` | `NULL` | `creditPaymentTypeId: z.number().int().positive().nullable().optional()` | Solo se lee en `credito` |

- `.optional()` y no `.default()`: mismo criterio que `defaultCity` (T9). Los literales y filas viejas siguen cargando, y un `JSON.stringify` del mapeo guardado no cambia.
- El ID sale de `/v1/payment-types?document_type=FV`, ya sincronizado en el catálogo (`siigoCatalogStore`). Ningún ID en código ni en tests de producción (los tests usan un ID inventado, p. ej. `7001`).

### 2.2 Migración `docs/sql/SQL_P4_modo_pago.sql` (a mano, Supabase)

Idempotente, aditiva. Tres bloques:

1. `catalog_mapping`: las dos columnas con `CHECK (invoice_payment_mode IN ('contado','credito'))` y `CHECK (credit_payment_type_id IS NULL OR credit_payment_type_id > 0)`.
2. `invoices`: `ADD COLUMN IF NOT EXISTS payment_mode text NULL` con `CHECK (payment_mode IS NULL OR payment_mode IN ('contado','credito'))`. **Sin default** (§4).
3. Relleno: `UPDATE invoices SET payment_mode = 'contado' WHERE payment_mode IS NULL AND document_kind = 'invoice' AND created_at < '<instante fijo escrito en el archivo>'`. Cierto por construcción: antes de A2 no existía el modo crédito.

**Orden obligatorio:** la migración se corre **antes** de mergear T2 y T3. Si no, el `SELECT` de `catalog-mapping` falla y el `INSERT` de `invoices` cae al fallback (factura huérfana). El código viejo ignora las columnas nuevas, así que correrla antes es inocuo.

El bloque 3 se corre **dos veces**: con la migración y otra vez después de desplegar T3 (cubre las filas escritas entre ambos, que quedan en `NULL`). El instante fijo se actualiza a mano en la segunda corrida. Solo es válido mientras el modo sea `contado`.

#### 2.2.1 Segundo relleno — runbook (✅ corrido 2026-11-12, instante `2026-11-12 11:33:00-05`: 0 filas, 0 sin modo)

Estado: la 1.ª corrida se hizo el **2026-11-12** en Supabase `fact-elect-vet` (`ulnjhviyjcexuvddfepq`) con el instante `2026-11-12 23:59:59-05`. En ese momento `invoices` tenía **0 filas**. La hace el agente por el MCP de Supabase si Jean lo pide, o Jean en el SQL Editor.

Por qué: entre la migración y el despliegue de T3, el código de producción escribe facturas sin `payment_mode` (queda `NULL`). Desde T3, toda factura nueva sale con `'contado'`. Sin este relleno, T4 bloquearía la NC de esas facturas como «modo desconocido».

Cuándo: **después** de que el merge de T3 esté desplegado en producción (Vercel, deployment `READY` de `main`), y **antes** del merge de T4. Nunca después de desplegar T7: desde T7 puede haber facturas a crédito de verdad.

Pasos (todo en el proyecto `fact-elect-vet`):

1. **Precondición: modo `contado`.** Debe devolver `contado`; si devuelve `credito`, **detenerse**: el relleno ya no es cierto por construcción.
   ```sql
   SELECT invoice_payment_mode FROM public.catalog_mapping WHERE id = 1;
   ```
2. **Instante `<T3>`.** El momento en que el deployment de producción con T3 quedó `READY` (Vercel → deployments de `main`, o `mcp__Vercel__list_deployments`), en `America/Bogota` (`-05`), redondeado **hacia arriba** al minuto. Lo que se escribió después ya lleva modo; un instante algo posterior es inocuo mientras no haya T7.
3. **Ver qué se va a tocar** (solo lectura):
   ```sql
   SELECT document_kind, count(*) FROM public.invoices
   WHERE payment_mode IS NULL GROUP BY 1 ORDER BY 1 NULLS FIRST;
   SELECT count(*) AS posteriores_sin_modo FROM public.invoices
   WHERE payment_mode IS NULL AND document_kind = 'invoice' AND created_at >= timestamptz '<T3>';
   ```
   `posteriores_sin_modo` debería ser **0**. Excepción legítima (T3, `/code-review`): la **reparación de huérfanos** y el **reconciliador** escriben `NULL` cuando no pueden derivar el modo de Siigo (catálogo sin sincronizar, forma desconocida, pago ilegible). Distinguirlas con `audit_events` (`history.repair` o `claim.reconcile` con ese `document_id`). Esas sí se pueden rellenar a `'contado'` mientras T7 no esté desplegado (antes de T7 toda factura es de contado). Una factura **emitida por la ruta** después de T3 sin modo sí es un bug de T3: no rellenar; investigar.
4. **Relleno** (igual al bloque 3 del archivo, con el instante nuevo):
   ```sql
   BEGIN;
   SET LOCAL lock_timeout = '5s';
   UPDATE public.invoices SET payment_mode = 'contado'
   WHERE payment_mode IS NULL AND document_kind = 'invoice'
     AND created_at < timestamptz '<T3>';
   COMMIT;
   ```
5. **Verificación (criterio de T4):** debe dar **0**.
   ```sql
   SELECT count(*) FROM public.invoices WHERE payment_mode IS NULL AND document_kind = 'invoice';
   ```
   Las filas con `document_kind` NULL no se rellenan (§2.2, bloque 3); anotar cuántas hay: su NC queda bloqueada como «modo desconocido».
6. **Registrar** en `docs/PROJECT_STATE.md` (`### Resolved — P4/A2 · T3`): instante usado, filas actualizadas, resultado del paso 5. Y en el SQL, el comentario del bloque 3 con la fecha de la 2.ª corrida (el literal del archivo **no** se cambia: su test de forma solo exige un instante fijo).

### 2.3 Validación del PUT (servidor, solo admin)

| Caso | Respuesta |
| :--- | :--- |
| T2–T6: cualquier PUT con `invoicePaymentMode: "credito"` | 409 `payment_mode_not_available`. El modo no se puede guardar hasta T7 |
| T7: `credito` sin `creditPaymentTypeId` | 400 `credit_payment_type_required` |
| T7: ID que no está en el catálogo sincronizado, inactivo o con `due_date: false` | 400 `credit_payment_type_invalid`. [DOC] `API_SIIGO_REFERENCIA_COMPLETA.md:1003`: `due_date: true` es lo que hace obligatorio `payments[].due_date` |
| T7: catálogo ilegible | 503. No se guarda |
| Cambio de modo guardado | Evento de auditoría con modo anterior, nuevo y actor |

## 3. Emisión

### 3.1 Mapper (navegador) — `paymentMode.ts` + `provetToSiigo.ts`

| Modo | `payments[0].id` | `due_date` | H-6 |
| :--- | :--- | :--- | :--- |
| `contado` (o ausente) | `resolvePaymentTypeId(consultation.payment_method, mapping.payments)` | No se emite la clave | Igual que hoy: forma con vencimiento ⇒ `PaymentTypeRequiresDueDateError` |
| `credito` | `mapping.creditPaymentTypeId` | `= date` del payload (`todayInColombia()`, una sola llamada) | No aplica: el vencimiento sí se envía |

- `credito` sin `creditPaymentTypeId` ⇒ `MissingEmissionSettingError("creditPaymentTypeId")`, con etiqueta «la forma de pago de crédito».
- En `credito` no se llama a `resolvePaymentTypeId`: un método de Provet sin mapear no bloquea.
- En `credito`, si el catálogo cargado trae la forma configurada con `due_date: false` o inactiva ⇒ `MissingEmissionSettingError` (la configuración quedó vieja), no un envío a ciegas.
- `payments` sigue siendo de un solo elemento. `value` no cambia (`sumLineTotals`).

### 3.2 Esquema Zod — `src/schemas/siigo.ts`

- `siigoPaymentSchema.due_date`: `z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()`. [DOC] `API_SIIGO_REFERENCIA_COMPLETA.md:406`.
- `siigoInvoicePayloadSchema`: como máximo **un** pago con `due_date` ([DOC] línea 408).
- El esquema no conoce el catálogo, así que no puede exigir `due_date` por forma de pago. Eso lo hace T6.

### 3.3 Verificación en el servidor — `POST /api/invoices` (T6)

Antes del claim, junto a `readCatalogMapping()` (misma consulta, dos columnas más):

| Modo guardado | El payload debe cumplir | Si no |
| :--- | :--- | :--- |
| `contado` | Ningún pago con `due_date` | 409 `payment_mode_changed`, sin claim, sin llamada a Siigo |
| `credito` | Exactamente 1 pago; `id === credit_payment_type_id`; `due_date === payload.date` | 409 `payment_mode_changed` |
| `credito` con `credit_payment_type_id` NULL | — | 409 `missing_emission_setting` |
| Columnas ilegibles o valor fuera del enum | — | 503, sin claim (patrón `CatalogMappingUnavailableError`). Nunca «asumir contado» |

- Mensaje de `payment_mode_changed`: «La forma de pago de la factura cambió en Ajustes. Recargue la página y vuelva a emitir. No se envió nada.»
- Se compara `due_date` con `payload.date`, no con el «hoy» del servidor: evita un falso bloqueo a medianoche y expresa el invariante real (vence el día de la factura).
- En `contado` **no** se compara `id` contra `mapping.payments`: sería un guard nuevo sobre el camino actual, fuera de A2.
- El modo que se persiste (§4) es el que el servidor leyó y verificó, nunca uno declarado por el navegador.

### 3.4 Evidence gate

| Guard | 1. ¿Documentado? | 2. ¿Campo nativo? | 3. ¿Posible en los datos? | 4. Radio de daño si dispara mal |
| :--- | :--- | :--- | :--- | :--- |
| Ajuste de H-6 | Sí: `payments[].due_date` obligatorio si la forma maneja vencimiento | `due_date` de `/v1/payment-types` | Sí: producción tiene `2927` Crédito con vencimiento [OBS §1.18 Q1] | Ninguno nuevo: en `contado` el guard no cambia |
| `checkPayloadPaymentMode` (T6) | No es comportamiento del proveedor; es coherencia interna navegador/servidor (V-1) | — | Sí: el mapeo cacheado dura hasta 60 s | Una emisión rechazada antes del claim; se resuelve recargando. No quema `Idempotency-Key` |
| Bloqueo de NC (T4) | No: Siigo no documenta la NC de una factura abonada, y S5 no se corrió | — | Sí, desde la activación | Una factura de contado mal marcada no se anula desde la app; se anula en Siigo Nube (camino que ya existe). El fallo contrario (no bloquear) deja una NC sobre una factura con recibo: cartera descuadrada |

## 4. Persistencia por factura

**Decisión: columna nueva `invoices.payment_mode`.** No `form_snapshot`.

| Criterio | `form_snapshot` | Columna |
| :--- | :--- | :--- |
| Origen del dato | Lo declara el navegador | Lo escribe el servidor con el modo verificado en T6 |
| Reparación de huérfanos | No se reconstruye | Se deriva de la factura de Siigo |
| Lectura dentro de la transacción del claim | JSON, sin `CHECK` | `SELECT payment_mode … FOR UPDATE`, con `CHECK` |
| Distinguir «contado» de «no se sabe» | No | `NULL` = desconocido |

Reglas:

- **Sin `DEFAULT`.** Un default `'contado'` convertiría un escritor con bug en un «contado» falso, que es justo el caso que el bloqueo debe atrapar.
- Facturas: `'contado'` o `'credito'`, siempre. NC (`credit_note`, `partial_credit_note`): `NULL`.
- **Reparación** (`prepareInvoiceRowFromSiigo`): `paymentModeFromSiigoPayments(payments, catálogo, creditPaymentTypeId)`:
  - algún pago con forma `due_date: true` en el catálogo, o `id === creditPaymentTypeId` ⇒ `'credito'`;
  - todas las formas encontradas en el catálogo y sin vencimiento ⇒ `'contado'`;
  - catálogo ilegible o forma desconocida ⇒ `NULL`.
- `payment_method` (etiqueta) en crédito: constante de presentación `CREDIT_PAYMENT_LABEL` de `paymentMode.ts`. No se consulta `historyPaymentMethod` (evita el `console.error` «sin etiqueta»). La etiqueta no decide nada: decide la columna.

## 5. Bloqueo de NC

**Error:** `CreditModeInvoiceError` (`src/services/creditModeBlock.ts`), con `reason: "credit" | "unknown"`.

| `reason` | Código HTTP 409 | Mensaje |
| :--- | :--- | :--- |
| `credit` | `credit_mode_invoice` | «Esta factura se emitió a crédito y tiene (o tendrá) un recibo de abono en Siigo. Anúlela en Siigo Nube con la contadora. No se envió nada.» |
| `unknown` | `credit_mode_unknown` | «No se pudo confirmar cómo se emitió esta factura. Anúlela en Siigo Nube con la contadora, o pida al administrador reparar el historial. No se envió nada.» |

Señales y dónde se evalúan:

| Camino | Señal 1: Siigo (antes del claim) | Señal 2: `invoices.payment_mode` (dentro de la transacción del claim) |
| :--- | :--- | :--- |
| Anulación total, `POST /api/credit-notes` | `paymentModeFromSiigoPayments(source.payments, …)` sobre la lectura que ya existe. `'credito'` ⇒ bloqueo | En `beginAnnulment` (`invoiceClaims.ts`), antes de pasar a `annulling` |
| NC parcial, `POST /api/partial-credit-notes` | No hay lectura de Siigo en este camino; no se añade (cupo) | En `acquireCreditNoteClaim` (`creditNoteClaims.ts`), tras el `FOR UPDATE` de `invoice_claims` |

Tabla de decisión de la señal 2 (fail-closed):

| `payment_mode` | Resultado |
| :--- | :--- |
| `'contado'` | Sigue |
| `'credito'` | `CreditModeInvoiceError("credit")` |
| `NULL` | `CreditModeInvoiceError("unknown")` |
| Sin fila | `CreditModeInvoiceError("unknown")` |
| Error de base | 503, como hoy; el claim no se toma |

- En la anulación total, **cualquiera** de las dos señales bloquea. La señal 1 cubre la fila huérfana o mal reparada; la 2 cubre un catálogo desactualizado.
- El bloqueo corre **antes** de cualquier POST y deja el claim en `emitted`. No quema `Idempotency-Key`.
- Regresión que el relleno de §2.2 evita: sin él, toda factura anterior quedaría en `NULL` y **ninguna** se podría anular. Por eso T4 no se mergea sin la segunda corrida del bloque 3 y un `count(*) … payment_mode IS NULL AND document_kind = 'invoice'` igual a 0.
- UI (T9): el botón de anular se deshabilita con el mismo texto. La UI no es el control; el control es el servidor.

## 6. UI

Spec: `docs/proyecto/UI_UX_DESIGN_SPEC.md` (paleta `#F4F6F8`/`#FFFFFF`/`#0052CC`/`#1A202C`, `p-2`–`p-4`, radio ≤ `rounded-md`, sin sombras grandes).

**T8 — Ajustes → Mapeo (solo admin), `PaymentModeSetting.tsx`:**

- Bloque junto a `EmissionSettings`: título «Forma de pago de la factura».
- Dos radios: «Contado (forma de pago de Provet)» · «Crédito, con abono posterior en Siigo Nube».
- Con «Crédito»: `<select>` «Forma de pago de crédito en Siigo» con **solo** las formas activas y `due_date: true` del catálogo sincronizado. Vacío ⇒ «Sincronice el catálogo de Siigo» y guardar deshabilitado.
- Texto fijo bajo «Crédito»: «La factura sale con vencimiento el mismo día. El recibo de abono se hace en Siigo Nube. Estas facturas no se pueden anular desde la app.»
- Cambiar de modo pide confirmación en línea (no modal flotante). Los errores 400/409/503 de §2.3 se muestran en español junto al campo.
- Un usuario no admin no ve el bloque; el PUT ya es solo admin (`route.ts:93`).
- Teclado: radios y select alcanzables con Tab; guardar con Enter.

**T9 — Emisión e historial:**

- `QuickEditDrawer`: en crédito, el campo de forma de pago pasa a solo lectura: «Crédito — abono en Siigo Nube». Ctrl+Enter igual.
- Tras emitir en crédito: aviso persistente en la fila «Haga el recibo de abono a la FV-n en Siigo Nube» (§20.10, A2).
- Historial y NC pendientes: anular deshabilitado con el texto de §5 cuando `paymentMode` es `credito` o desconocido.
- Mockup aprobado por Jean antes de tocar el cajón (misma regla que P4.7).

## 7. Tests primero

| Tarea | Test que se escribe antes | RED | GREEN confirma |
| :--- | :--- | :--- | :--- |
| T1 | `provetToSiigo.contado.golden.test.ts`: `JSON.stringify(payload)` de 4 fixtures (normal, obsequio `price: 0`, línea de fallback, NIT) con reloj fijo, contra literales pegados en el test | **No hay RED**: es una prueba de caracterización, verde desde el primer commit. Se valida mutando el mapper a mano (añadir `due_date`) y viéndola fallar | Red de seguridad para T5 |
| T2 | `catalogMapping.test.ts`: fila sin los campos parsea y serializa igual que hoy; `"credito"` parsea; valor fuera del enum falla. `catalog-mapping/route.test.ts`: GET devuelve los campos; PUT con `credito` ⇒ 409 `payment_mode_not_available` | Campos inexistentes | Defaults sin cambio de comportamiento |
| T3 | `invoiceHistory.test.ts`: `buildEmissionEntry` lleva `paymentMode`. `invoiceHistoryStore`: el `INSERT` lo envía; NC ⇒ `NULL`. `invoiceHistoryRepair.test.ts`: las tres ramas de §4. `paymentMode.test.ts`: `paymentModeFromSiigoPayments` | Campo inexistente | El modo llega a la base y la reparación no inventa «contado» |
| T4 | `creditModeBlock.test.ts`: las 5 filas de la tabla de §5. `credit-notes/route.test.ts` y `partial-credit-notes/route.test.ts`: fila `credito` ⇒ 409 y **cero** POST al Siigo falso; fila ausente ⇒ 409 `credit_mode_unknown`; señal de Siigo `credito` con fila `contado` ⇒ 409; fila `contado` ⇒ NC idéntica a hoy. `.pg`: el bloqueo deja el claim en `emitted` | Sin bloqueo, la NC sale | Fail-closed en los tres caminos; contado intacto |
| T5 | `siigo.test.ts`: `due_date` válido/ inválido; dos pagos con `due_date` falla. `provetToSiigo.credito.test.ts` (base: `git show c78c9d4`): forma configurada; `due_date === date` con reloj en `2026-11-12T02:30:00Z` ⇒ `2026-11-11`; sin ID ⇒ `MissingEmissionSettingError`; método de Provet sin mapear no bloquea; forma con `due_date: false` en catálogo ⇒ error. H-6 en contado sigue lanzando | Rama inexistente | Crédito correcto. **T1 sigue verde sin tocar sus literales** |
| T6 | `paymentMode.test.ts`: `checkPayloadPaymentMode`, las 4 filas de §3.3. `invoices/route.test.ts` (ruta real + Siigo falso, patrón M.10): cada desajuste ⇒ 409 sin claim y sin POST; columnas ilegibles ⇒ 503; en contado, el cuerpo que recibe el Siigo falso es **byte a byte** el de antes (literal capturado antes del cambio); en crédito, la fila escrita lleva `payment_mode = 'credito'`. `.pg`: 2 PCs, una con mapeo viejo ⇒ 1 FV, la otra 409 | Sin verificación | El servidor decide el modo |
| T7 | `catalog-mapping/route.test.ts`: las filas T7 de §2.3; evento de auditoría; no admin ⇒ 403 | 409 fijo de T2 | Solo se guarda una configuración emitible |
| T8 | `PaymentModeSetting.test.tsx`: el select solo lista formas con vencimiento; catálogo vacío deshabilita guardar; errores en español | Componente inexistente | — |
| T9 | Tests del cajón y de las celdas: solo lectura en crédito; anular deshabilitado con `credito` y con desconocido | — | — |
| T10 | `probar-p4-credito-sandbox.test.ts`: solo las guardas (host sandbox, usuario `@siigoapi.com`, cupo, `mail.send: false`) | Script inexistente | La sonda no puede tocar producción |

Byte a byte en contado, en dos niveles: mapper (T1) y cuerpo enviado a Siigo desde la ruta (T6). Ambos literales se capturan **antes** de modificar el código.

## 8. Modelo por tarea

Regla: `docs/proyecto/AGENT_WORKFLOW_RULES.md` §4. Ante la duda, el más alto.

| Modelo | Tareas | Por qué |
| :--- | :--- | :--- |
| **Opus** + `/code-review high` | T2, T3, T4, T5, T6, T7, T10 | Esquema de BD, importes y forma de pago del documento DIAN, claims, autorización, script que escribe en Siigo |
| **Opus**, sin `/code-review` | T1 | Solo tests, pero fija el contrato fiscal del payload |
| **Sonnet** | T8, T9 | UI y pantalla de ajustes |
| **Haiku** | T0, T11 | Solo documentación |

## 9. Sondas

| Sonda | Qué | Bloquea |
| :--- | :--- | :--- |
| **S2** (ajustada) | Sandbox: FV con la forma Crédito del sandbox + `due_date` hoy ⇒ 201. `GET` de la FV: forma de `payments[]` (¿devuelve `due_date`?) y `balance`. **1** recibo `DebtPayment` por el total, hecho por Jean en Siigo Nube sandbox o por el script ⇒ `GET`: `balance` 0 | ~~La activación~~ **Ya no bloquea (decisión de Jean, 2026-11-16, opción B).** El sandbox responde 401 `not_authorized` con las credenciales disponibles; se reemplaza por la primera factura real supervisada (§12, paso 5). La sonda queda escrita por si vuelve a haber sandbox |
| S5 | NC total de la FV de S2 ya abonada | Nada en A2: la NC queda bloqueada. Informativa para K-P4 |
| S1, S3, S4 | — | Fuera de A2 |

- S2 se puede correr en cualquier momento desde T10. T1–T9 no dependen de ella.
- Si S2 falla (Siigo rechaza la FV, o `balance` no baja a 0): A2 no se activa y se vuelve a §20.8. El código queda inerte en `contado`.
- Resultado en `docs/apis/EVIDENCIA_APIS.md` §1.20, clase A (forma y códigos). El sandbox de Siigo no es la cuenta de la clínica: lo semántico (cartera, XML) lo confirma la contadora en la primera factura real.
- Guardas: las de `scripts/probar-t10-redondeo.ts` (§20.7). `stamp.send: false` es correcto aquí: es una **factura** en sandbox.

## 10. Gates

Por tarea, los tres en verde o no hay avance:

1. `npx tsc --noEmit`
2. `npx vitest run`
3. `env -u NODE_ENV npx next build`

Además:

- T3, T4, T6: los `.pg` contra Postgres real (`route.concurrency.pg.test.ts` es el patrón). Si la sesión no tiene Postgres, se dice en el informe y la tarea no se da por cerrada.
- Tareas Opus con «sí» en la tabla final: `/code-review high` sobre el diff antes del push.
- `wc -l` de los archivos de §1.3, antes y después.
- Commits semánticos, autor Jean Carlo Herran Rodriguez, sin `Co-Authored-By` ni trailers de IA.
- Merge a `main` solo con «mergea» de Jean (despliega a producción).

## 11. Documentación

| Archivo | Qué | Tarea |
| :--- | :--- | :--- |
| `docs/AUDIT_REPORT.md` §20.6 | Respuestas: K-P2 = sí (2026-11-12); K-P4 = sin decisión, default aprobado | T0 |
| `docs/AUDIT_REPORT.md` §20.7 | S2 pasa a 1 recibo por el total | T0 |
| `docs/AUDIT_REPORT.md` §20.10 | Nota: A2 son 11 microtareas; remite a este plan | T0 |
| `docs/AUDIT_REPORT.md` §20.12 | «Pendiente» 1 (K-P2) cerrado; 3 (plan) ⇒ este archivo y su aprobación; añadir abono único por el total y el default de K-P4. Estado por tarea al cerrar cada una | T0, T11 |
| `docs/PROJECT_STATE.md` | `### Resolved — P4/A2` con una entrada por tarea (qué, tests, gates, `wc -l`) y `## Last Update`. Tras los gates, en el mismo cambio | Cada tarea |
| `docs/apis/EVIDENCIA_APIS.md` §1.20 | Resultado de S2 | T10 |
| `docs/README.md` | Fila de este plan y de `SQL_P4_modo_pago.sql` | T0, T2 |
| `docs/proyecto/PROJECT_REQUIREMENTS.md` §1.2.1 | Solo con la palabra de Jean | T11 |
| `docs/ayuda/` | Texto para recepción: factura a crédito, recibo en Siigo Nube, anulación con la contadora | T11 |

## 12. Orden y dependencias

```
T0 ─ T1 ─ T2 ─ T3 ─ T4 ─ T5 ─ T6 ─ T7 ─ T8 ─ T9 ─ T11
           │                         │
     SQL a mano                 desbloquea «credito»
T10 (S2): en paralelo desde T1; bloquea solo la activación
```

| Tras la tarea | ¿Se puede guardar `credito`? | Sistema en `contado` |
| :--- | :--- | :--- |
| T1–T6 | **No** (409 fijo de T2) | Funcional, payload idéntico |
| T7–T9 | Sí, por API/Ajustes | Funcional |

- El bloqueo de NC (T4) entra **antes** de que exista la rama de emisión (T5) y antes de que el modo se pueda guardar (T7). Así se cumple «no activar `credito` hasta cerrar el bloqueo de NC» por orden de construcción, no por disciplina.
- T3 antes de T4: el bloqueo lee la columna que T3 escribe.
- T6 después de T5: verifica el payload que T5 produce. **T5 no se despliega sin T6** (hallazgo de `/code-review` en T3): hasta T6 la ruta escribe `payment_mode = 'contado'` fijo, y con el `due_date` que T5 deja pasar, un payload de crédito armado a mano quedaría como contado y la NC parcial (solo señal 2) no lo bloquearía.

**Lista de activación en producción (👤 Jean, después de T9):**

1. Migración corrida; segundo relleno corrido; `count(*)` de facturas con `payment_mode IS NULL` = 0.
2. ~~S2 en verde y registrada.~~ Sustituido por el paso 5 (opción B, Jean 2026-11-16: sandbox inaccesible).
3. Catálogo de Siigo sincronizado; forma de crédito elegida en Ajustes **con la contadora**: en producción hay varias formas con vencimiento (`2927` «Crédito», `9434` «Clientes Nacionales», `9435` «Clientes Extranjero», `40987` «Anticipo de clientes»; `EVIDENCIA_APIS.md` §1.18 Q1) y cada una lleva a una cuenta contable distinta. **No usar `40987`.** La app solo valida que la forma tenga vencimiento y esté activa, no que su cuenta sea la correcta. **Visto en Siigo Nube por Jean (2026-11-16, Configuración → Forma de pago):** «Crédito» y «Clientes Nacionales» van ambas a 13050501 Clientes nacionales; difieren en el medio DIAN: «Crédito» = Transferencia Débito Bancaria (falso al emitir), «Clientes Nacionales» = Otro. **Recomendado: Clientes Nacionales (`9434`)**, a confirmar con la contadora; si prefiere «Crédito», cambiar antes su medio DIAN a Otro.
4. Todos los PCs recargados (el mapeo cacheado dura hasta 60 s; T6 rechaza al que no).
5. **Primera factura real a crédito supervisada** (reemplaza S2). Con la contadora presente, una consulta real de valor bajo:
   1. Emitir desde la app. Si Siigo responde con error: no se creó nada; volver a «Contado» (paso 6) y facturar a mano.
   2. En Siigo Nube: la FV muestra la forma elegida y vencimiento = fecha de la factura; la DIAN la aceptó; aparece en cartera del cliente.
   3. La dueña hace **un** recibo de caja de abono a esa FV por el total, con la forma real del pago (caja, datáfono…).
   4. La FV queda con saldo 0 en Siigo Nube; la cartera del cliente queda en 0.
   5. Si algo no cuadra: volver a «Contado» y la contadora anula la FV en Siigo Nube (la app no emite NC de facturas a crédito).
   Solo con los 5 puntos en orden se sigue facturando a crédito.
6. Volver atrás: cambiar a «Contado» en Ajustes. Las facturas ya emitidas a crédito siguen bloqueadas para NC.

## Tabla final de microtareas

| # | Qué | Archivos | Modelo | `/code-review high` | Criterio de aceptación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **T0** | Registrar respuestas y este plan | `docs/AUDIT_REPORT.md` §20.6, §20.7, §20.10, §20.12; `docs/PROJECT_STATE.md`; `docs/README.md` | Haiku | No | §20.12 sin pendientes ya resueltos; S2 con 1 recibo |
| **T1** | Payload de contado byte a byte | `src/mappers/provetToSiigo.contado.golden.test.ts` | Opus | No | 4 literales verdes sobre el código actual; fallan al mutar el mapper |
| **T2** | Configuración y migración | `docs/sql/SQL_P4_modo_pago.sql`; `src/mappers/catalogMapping.ts`; `src/app/api/catalog-mapping/route.ts` + tests | Opus | **Sí** | SQL corrido por Jean **antes** del merge; GET devuelve `contado`/`null`; PUT con `credito` ⇒ 409; mapeo viejo serializa igual |
| **T3** | Modo persistido por factura | `src/mappers/paymentMode.ts` (nuevo); `src/mappers/invoiceHistory.ts`; `src/services/invoiceHistoryStore.ts`, `invoiceHistoryRead.ts`, `invoiceHistoryRepair.ts` + tests | Opus | **Sí** | Toda factura nueva escribe `'contado'`; NC escribe `NULL`; la reparación deriva el modo de Siigo o deja `NULL`; segundo relleno corrido tras desplegar T3 (runbook §2.2.1) |
| **T4** | Bloqueo de NC en crédito | `src/services/creditModeBlock.ts` (nuevo); `src/services/invoiceClaims.ts`, `creditNoteClaims.ts`; `src/app/api/credit-notes/route.ts`, `partial-credit-notes/route.ts` + tests y `.pg` | Opus | **Sí** | `credito`, `NULL` y sin fila ⇒ 409 tipado, cero POST, claim en `emitted`; señal de Siigo bloquea aunque la fila diga `contado`; NC de contado idéntica a hoy; `count(*)` de `NULL` = 0 antes del merge (paso 5 de §2.2.1) |
| **T5** | Rama de crédito en el mapper + `due_date` | `src/schemas/siigo.ts`; `src/mappers/paymentMode.ts`; `src/mappers/provetToSiigo.ts`; `provetToSiigo.credito.test.ts` + tests | Opus | **Sí** | Crédito: forma configurada, `due_date === date` en Bogotá; sin ID ⇒ `MissingEmissionSettingError`; H-6 intacto en contado; **T1 verde sin editar**; `provetToSiigo.ts` no crece |
| **T6** | Verificación del modo en el servidor | `src/app/api/invoices/route.ts`; `src/mappers/paymentMode.ts` + tests y `.pg` | Opus | **Sí** | Desajuste ⇒ 409 sin claim ni POST; ilegible ⇒ 503; cuerpo a Siigo en contado byte a byte; fila con el modo verificado |
| **T7** | Permitir guardar `credito` | `src/app/api/catalog-mapping/route.ts` + test | Opus | **Sí** | Solo admin; ID validado contra el catálogo (`due_date: true`, activo); catálogo ilegible ⇒ 503; evento de auditoría |
| **T8** | Selector en Ajustes → Mapeo | `src/components/PaymentModeSetting.tsx` (nuevo) + test; `src/app/settings/mapping/page.tsx` | Sonnet | No | Solo admin; select solo con formas de vencimiento; errores en español; spec de UI; < 150 líneas |
| **T9** | Cajón, aviso de abono, anular deshabilitado | `src/components/QuickEditDrawer.tsx`; celdas de historial y NC pendientes + tests | Sonnet | No | Mockup aprobado antes; solo lectura en crédito; texto de §5; Ctrl+Enter igual |
| **T10** | Sonda S2 | `scripts/probar-p4-credito-sandbox.ts` + `.test.ts`; `docs/apis/EVIDENCIA_APIS.md` §1.20 | Opus | **Sí** | Guardas probadas; **cada corrida con «sí» de Jean**; FV 201, `balance` 0 tras 1 recibo. **Bloquea la activación, no el código** |
| **T11** | Cierre documental y ayuda | `docs/PROJECT_STATE.md`; `docs/AUDIT_REPORT.md` §20.12; `docs/ayuda/` | Haiku | No | Lista de activación de §12 publicada; estado por tarea al día |

## Estado de ejecución

Lo actualiza cada `/subtarea` al cerrar, con los gates en verde.

| # | Modelo | `/code-review high` | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| T0 | Haiku | No | ✅ | 2026-11-12 | `dce6bf3` |
| T1 | Opus | No | ✅ | 2026-11-12 | `1665389` |
| T2 | Opus | Sí | ✅ (SQL corrido en Supabase 2026-11-12) | 2026-11-12 | `daf8a0b` |
| T3 | Opus | Sí | ✅ (desplegado `ce0b6ed`; segundo relleno corrido, 0 sin modo) | 2026-11-12 | `4a8b702` |
| T4 | Opus | Sí | ✅ (`.pg` corridos en Postgres 16 local; sin merge aún) | 2026-11-12 | `40f2187` |
| T5 | Opus | Sí | ✅ (no desplegar sin T6) | 2026-11-16 | `4f3dc4f` |
| T6 | Opus | Sí | ✅ (`.pg` corridos en Postgres 16 local; sin merge aún) | 2026-11-16 | `c77b183` |
| T7 | Opus | Sí | ✅ (`.pg` corridos en Postgres 16 local; sin merge aún) | 2026-11-16 | `1483f0c` |
| T8 | Sonnet | No | ✅ | 2026-11-16 | `32acaa7` |
| T9 | Sonnet | No | ✅ | 2026-11-16 | `ef3cc6f` |
| T10 | Opus | Sí | ✅ código (sonda sin correr: sandbox 401; por decisión B ya no bloquea la activación) | 2026-11-16 | `04caea3` |
| T11 | Haiku | No | ✅ (sesión Sonnet, superior al modelo declarado) | 2026-11-16 | _ver commit_ |

## Preguntas abiertas para Jean (respondidas 2026-11-12: se aprueban los defaults)

| # | Pregunta | Default si no hay respuesta |
| :--- | :--- | :--- |
| 1 | ¿NC parcial de una factura a crédito también bloqueada? | Sí (V-6): mismo riesgo que la total |
| 2 | Factura con modo desconocido (`NULL` o sin fila): ¿bloquear la NC? | Sí, fail-closed, con mensaje propio (§5) |
| 3 | ¿El aviso «haga el recibo de abono» entra en A2? | Sí, en T9 (§20.10 lo lista) |
| 4 | La lista diaria de FV con `balance` > 0 (§20.10, opcional) | Fuera de A2: exige medir antes si `balance` baja al abonar (S2 lo dirá) |
