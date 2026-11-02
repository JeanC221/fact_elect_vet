# Fase P — Pagos reales: pago dividido, anticipos, crédito (diseño)

> **Revisado el 2026-10-20 por `docs/AUDIT_REPORT.md` §18:** la clínica cobra todas las ventas con recibo de caja de
> anticipo; las secciones sobre anticipos (casos 2–3, P-04/P-06, P.7/P.8) quedan reemplazadas por §18.

Planificación del 2026-10-20 (Opus, sesión de solo planificación, rama `claude/great-ride-8ekqyr`, base `f01e46f`).
**No se tocó `src/`.** Microtareas en `docs/AUDIT_REPORT.md` §17. Mockup: `docs/ui/mockups/10-pagos.html`
(fuente `_src/10-pagos.body.html`), **pendiente de aprobación de Jean antes de implementar cualquier UI**.

Etiquetas de evidencia (igual que `docs/apis/EVIDENCIA_APIS.md`): **[DOC]** leído en la documentación oficial hoy ·
**[OBS]** medido con una llamada real · **[CÓDIGO]** leído en el repo · **NO LO SÉ** = sin evidencia fiable.

---

## 0. Resumen en 10 líneas

| # | Caso | ¿La API de Siigo lo permite? | Recomendación v1 |
|---|---|---|---|
| 1 | Pago dividido (efectivo + tarjeta + transferencia) | **Sí [DOC]**: `payments[]` con varios medios, Σ = total | **Construir** (P.2–P.5) tras probarlo en sandbox (P.0b) |
| 2 | Pagada con anticipos (RC ya hechos en Siigo) | **NO LO SÉ.** La API no documenta cómo cruzar un RC concreto en la factura; solo existe `advance_payment` (un número, sin RC) | **No emitir desde la app.** Detectar anticipos y mandar a Siigo Nube (P.7) + registrar la factura manual (P.1) |
| 3 | Anticipos + saldo con otra forma | Igual que 2 | Igual que 2 |
| 4 | Venta a crédito con vencimiento | **Sí [DOC]**: `payments[].due_date` `yyyy-MM-dd`; la doc se contradice sobre mezclarlo con otras formas | **Condicional**: solo con la palabra de la dueña (cambio fiscal) → P.6 |
| 5 | «Efectivo» → CAJA RECEPCION (Cartera/Proveedor) | **Sí según la doc [DOC]**: «Cartera/Proveedor» = sirve en ventas y compras; el catálogo ya viene filtrado por `document_type=FV` [CÓDIGO] | El aviso «puede fallar» **no tiene sustento documental**; se cierra con la 1.ª emisión real en efectivo (C-14) → P.9 |

**Hallazgo nuevo, más urgente que los cinco casos:** hoy una consulta facturada **a mano en Siigo Nube** sigue
«Por facturar» en la cola de todos los PCs. Con 4–5 PCs, eso es un duplicado fiscal esperando ocurrir. Todos los casos
que la app no soporte terminan en Siigo Nube, así que **P.1 («Facturada en Siigo Nube») bloquea C-18** (primer día
normal de facturación). Ver §5.

---

## 1. Hallazgos con evidencia

### 1.1 Siigo — factura de venta (`POST /v1/invoices`)

Fuente: `https://developers.siigo.com/docs/siigoapi/invoice/1-create-invoice/` (leída hoy por lector externo; el
proxy de la sesión no resuelve `developers.siigo.com`, igual que el 2026-10-07).

| Hecho | Texto de la doc (literal) | Estado |
|---|---|---|
| Varios medios de pago | `payments.id` «Campo obligatorio… Solo se permite un medio con vencimiento (`due_date: true`)» — el campo es un arreglo | [DOC] |
| Σ pagos = total | `invalid_total_payments`: «El sistema valida que el valor total pagado (suma de payments[i].value) coincida con el total de la factura (suma de los totales de los ítems)» (`/manejo-de-errores/`) | [DOC]; la app ya cumple con 1 pago [OBS §1.16] |
| `due_date` | «Campo obligatorio si el medio de pago maneja vencimiento. Formato: `yyyy-MM-dd`» | [DOC] |
| **Contradicción** | Edición (`/invoice/2-update-invoice`): «**No puedes colocar más de una forma de pago cuando al menos una tenga vencimiento**». Creación: «solo se permite un medio con vencimiento» | **NO LO SÉ** cuál aplica al crear. P.0b caso S4 |
| `advance_payment` | «Valor de anticipo o copago. Campo opcional. Numérico, máximo 2 decimales. Debe ser positivo y no superar el valor total de la factura» | [DOC] |
| `advance_payment` requiere configuración | Edición: «debe tener la marcación en la configuración de la factura para enviarlo». `GET /document-types?type=FV` devuelve `"advance_payment": false/true` | [DOC] |
| **Contradicción** | `invalid_amount`: «El valor de `advance_payment` debe ser **mayor** al subtotal de la factura» vs. «no superar el valor total» | **NO LO SÉ** |
| ¿`advance_payment` cruza un RC? | La doc no lo relaciona con ningún recibo: no hay id de RC, ni número, ni tercero. Ejemplo oficial: «an advance payment of 33.3 dollars for a product of 40 dollars» | **NO LO SÉ**. Hipótesis sin verificar: es el «anticipo/copago» informativo del XML DIAN (sector salud), no el cruce de cartera |
| ¿Cruce de anticipo por `payments` con un tipo especial? | Nada en la doc. `GET /payment-types` documenta solo `id, name, type (Cartera / proveedor / cartera-proveedor), active, due_date` | **NO LO SÉ** → P.0a lista el catálogo real |
| Editar después | «No se podrán editar facturas… aceptadas (que tenga CUFE), tampoco facturas que tengan relacionados otros documentos (Notas crédito, … Recibos de caja, Ajustes de cartera)» | [DOC] |

### 1.2 Siigo — anticipos y recibos de caja

| Hecho | Fuente | Estado |
|---|---|---|
| En **Siigo Nube** (la UI) el cruce se hace al elaborar la factura: «En Formas de pago selecciona la opción **Cruzar anticipo**… se verá reflejado únicamente si ya realizaste el recibo de caja por anticipo… si el valor del anticipo es menor… selecciona la forma de pago correspondiente hasta que completes el valor total» | `siigonube.portaldeclientes.siigo.com/cruzar-anticipos-en-factura-de-venta/` | [DOC, manual de usuario] |
| Soporte de Siigo (comentarios del mismo artículo): «los anticipos **solo se pueden cruzar al generar la factura**»; si no se cruzó: «ajuste de cartera por el concepto "Cruza deuda por cobrar"» o comprobante contable; si se cruzó mal: «anular la factura por medio de una nota crédito… o ajustar por comprobante contable» | mismo URL | [DOC, respuestas de soporte, no contrato] |
| Pregunta literal de un usuario: «¿cómo se cruza un recibo de caja a una factura de venta con la API?» → respuesta de Siigo: «es necesario que la factura ya se encuentre contabilizada» (habla de un RC **nuevo** tipo abono, no de cruzar un anticipo existente) | mismo URL | [DOC]. **No responde la pregunta** |
| Al anular con NC una factura sin relacionar la forma de pago, «el valor de la factura quedó como anticipo» (saldo a favor del cliente) | mismo URL, comentario 11 | [DOC, soporte] — relevante para NC (§4.5) |
| `POST /v1/vouchers`: tipos `DebtPayment` (abono a deuda, con `items[].due` = prefijo/consecutivo/cuota de la factura) y `AdvancePayment` (anticipo, sin `items`); `payment` **singular** | `/docs/siigoapi/voucher/1-create-voucher` | [DOC] |
| `GET /v1/vouchers` filtra por `name`, `created_*`, `updated_*`, `date_*`, `page`, `page_size`. **No documenta filtro por cliente ni por tipo** | `/docs/siigoapi/voucher/5-get-vouchers` | [DOC]; si `customer_identification` se acepta e ignora (como `/phonenumber/?id__in` en Provet, EVIDENCIA §2.14) → P.0a lo mide |
| `GET /v1/vouchers/{id}` lista `balance` = «Saldo del recibo de caja» y `type` | `/docs/siigoapi/voucher/4-get-voucher` | [DOC] en la tabla; el ejemplo JSON **no trae `balance`**. Si baja al cruzar: **NO LO SÉ** |
| Caso real visto por Jean: factura de $2.005.800, «Contado», medio de pago = 3 RC (RC-1-7946-1, -8044-1, -8093-1) que suman el total | Siigo Nube (captura de Jean, no en el repo) | [OBS en UI]. **Cómo se ve ese documento por API: NO LO SÉ** → P.0a |
| Las 3 facturas de producción leídas en T12 vinieron con **`payments` vacío** y `balance` presente | `docs/apis/EVIDENCIA_APIS.md` §1.13 | [OBS]. ¿Eran a crédito o con anticipos cruzados? **NO LO SÉ** — P.0a lo cruza |

**Conclusión 1.2:** con la documentación pública **no existe** una forma documentada de que la API aplique un RC de
anticipo concreto a una factura. Se puede (a) que exista un tipo de pago especial en el catálogo real, (b) que
`advance_payment` haga el cruce contra el saldo a favor del tercero, o (c) que no se pueda. Las tres son hipótesis;
P.0a (solo lectura, producción) y P.0b (escritura, sandbox, con permiso de Jean) las separan.

### 1.3 Siigo — crédito

| Hecho | Estado |
|---|---|
| Tipo de pago con `due_date: true` ⇒ `payments[].due_date` obligatorio [DOC]. La app lo bloquea hoy a propósito (`PaymentTypeRequiresDueDateError`, `provetToSiigo.ts:94-103,404-405`) | [DOC] + [CÓDIGO] |
| El cobro posterior es un RC `DebtPayment` que nombra la cuota (`FV-1`, consecutivo, `quote`) | [DOC] |
| Mezclar crédito con contado al crear: contradicción §1.1 | **NO LO SÉ** |
| La NC total copia `payments` de la factura solo con `{id, value}` (`creditNoteFromSiigo.ts:178`) [CÓDIGO]. Si el tipo maneja vencimiento, la NC sin `due_date` sería `parameter_required` | Inferencia desde [DOC] + [CÓDIGO]; sin medir |

### 1.4 Siigo — «Cartera/Proveedor» (caso 5)

| Hecho | Fuente | Estado |
|---|---|---|
| `type`: «Tipo de forma de pago: Puede ser de **Cartera, proveedor o cartera/proveedor**» | `/docs/siigoapi/catalog/7-get-payment-methods` | [DOC] |
| `invalid_array` · Payments: «debes consultar las formas de pago válidas y verificar si son de tipo cartera: si ingresa dinero, o proveedor: en caso de compras» | `/manejo-de-errores/` | [DOC] |
| La app pide el catálogo con `GET /v1/payment-types?document_type=FV` | `src/services/siigoCatalogs.ts:122-128` | [CÓDIGO] |
| El aviso «Puede fallar en facturas de venta» sale para `type === "CarteraProveedor"` | `src/components/PaymentMapping.tsx:119-125` | [CÓDIGO]; entró en `bcdac28` sin evidencia citada |

**Conclusión:** «Cartera/Proveedor» es la marca de un medio que sirve **en ambos lados**; y Siigo lo devolvió al pedir
formas de pago **para FV**. No hay ningún texto de Siigo que diga que falla en ventas. **El aviso no tiene sustento**;
pasa a OBSERVADO con la primera factura real pagada en «Efectivo» (C-14/C-16). Recomendación: hacer que C-14 sea en
efectivo y, con esa evidencia, cambiar el aviso (P.9). Pregunta contable aparte (K1): si CAJA RECEPCION es la cuenta
correcta para el efectivo de recepción — eso lo decide la contadora, no la API.

### 1.5 Provet

| Hecho | Fuente | Estado |
|---|---|---|
| `GET /invoicepayment/` respondió **200** en sandbox (33 pagos; `payment_type` 0, 1, 8, 12 y 16 — el 16 fuera del enum publicado; el 8 = prepago) | `docs/apis/EVIDENCIA_APIS.md` §2.11-quinquies | [OBS sandbox, clase A′]. **Producción 5904: sin medir** |
| `GET /paymentmethod/` → **403** (pide `Settings: Settings page`) | idem | [OBS] |
| `/unallocatedpayment/` (prepagos/depósitos; `unused_amount` baja al aplicarse) pide `Financial: Invoices`, el mismo permiso que `/invoicepayment/` | `docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md:1276-1289`, `docs/apis/API_PROVET_CLOUD_GUIAS.md` §1.7 | [DOC]. Legible con los permisos actuales: **probable, NO medido** |
| `POST /appointment/{id}/create_advance_payment/` existe (cobrar anticipo en la cita) | Referencia :640 | [DOC] |
| La app no lee ningún pago de Provet: la cola pone `paymentMethod: "Pendiente"` y la recepcionista elige | `provetToQueue.ts:258`; `docs/proyecto/PROJECT_REQUIREMENTS.md` §1.2.1 (decisión 2026-10-12: «la recepcionista sigue siendo la fuente») | [CÓDIGO] |
| Si la clínica registra los abonos de hospitalización en Provet, en Siigo o en ambos | — | **NO LO SÉ** → J2 + P.0c |

### 1.6 Lo que dice hoy el código (para el diseño)

| Punto | Dónde |
|---|---|
| Un solo pago: `payments: [{ id: paymentTypeId, value: paymentValue }]`, valor = Σ líneas redondeadas | `provetToSiigo.ts:385-387, 483` |
| El esquema de salida ya admite varios: `payments: z.array(siigoPaymentSchema).min(1)` | `schemas/siigo.ts:286-289, 328` |
| La etiqueta del historial sale de `payments[0].id` | `api/invoices/route.ts:617` (`historyPaymentMethod`) |
| Auditoría: `invoice.emit` con `amount_cents` = Σ pagos; `detail` ≤ 2 KB, sin datos personales | `auditEvent.ts:279-304`, `SQL_T3_auditoria.sql` |
| Claim por **consulta** (`invoice_claims.consultation_id` PK), atómico, cercado por intento (M.2a) | `invoiceClaims.ts:4-53, 204` |
| NC total: copia `payments` del `GET`, exige `min(1)` y Σ ítems = Σ pagos = total, o falla cerrada | `creditNoteFromSiigo.ts:60, 158-163, 178` |
| NC parcial: un pago, por el valor de la NC, con **el método (etiqueta) de la factura original** | `creditNoteQueueView.ts:119`; `DISENO_NOTA_CREDITO.md` §6 |
| No hay forma de marcar una consulta como «facturada fuera de la app» | grep en `src/` (sin resultados) |

---

## 2. Modelo de datos del pago

### 2.1 Tipo (mapper, sin I/O)

```ts
type PaymentLine =
  | { kind: "method";  method: ProvetPaymentMethod; siigoPaymentTypeId: number; valueCents: number }
  | { kind: "credit";  siigoPaymentTypeId: number; valueCents: number; dueDate: string /* yyyy-MM-dd */ }   // P.6, condicional
  | { kind: "advance"; voucherId: string /* uuid Siigo */; voucherName: string /* RC-1-501-1 */; valueCents: number }; // P.8, condicional

interface PaymentPlan { lines: PaymentLine[] }   // orden = el de la UI
```

- **Centavos enteros** en todo el cálculo; a pesos con 2 decimales solo al armar el payload.
- `ProvetPaymentMethod` = el vocabulario de `PROVET_PAYMENT_METHODS` (sin cambios en v1).
- `credit` y `advance` **no existen** en v1: se agregan solo si su microtarea se aprueba.

### 2.2 Reglas de validación (`validatePaymentPlan(plan, totalCents)` → `ok | { reason, diffCents }`)

| # | Regla | Motivo |
|---|---|---|
| V1 | `1 ≤ lines.length ≤ 3` (J6) | UI legible; un 4.º medio no se vio nunca |
| V2 | Cada `valueCents > 0` | Siigo: valores positivos |
| V3 | **Σ `valueCents` = `totalCents` exacto** (total = `sumLineTotals`, la misma cifra que hoy) | `invalid_total_payments`; no hay vueltas en la factura |
| V4 | Un mismo `method` no se repite | Dos filas «Efectivo» son un error de digitación |
| V5 | Cada `method` tiene `siigoPaymentTypeId` mapeado y su tipo **no** tiene `due_date` | Hoy `resolvePaymentTypeId` + guardia H-6 |
| V6 | (P.6) A lo sumo una línea `credit`, y **va sola** hasta que P.0b pruebe la mezcla | Contradicción §1.1: se elige la regla estricta |
| V7 | (P.6) `dueDate` > fecha de la factura y ≤ fecha + N días (N a decidir, J4) | Evita vencimientos absurdos |
| V8 | (P.8) Un `voucherId` aparece una sola vez y `valueCents` ≤ saldo leído del RC | Anticipo no reutilizable |
| V9 | El servidor **repite** V1–V8 con el mapeo y el total recalculados desde Provet; nunca confía en el navegador | Igual que hoy con los ítems |

### 2.3 Persistencia y auditoría

- `invoices.payments jsonb` (nuevo, `NULL` en filas viejas): `[{ kind, method?, siigo_payment_type_id, value_cents, due_date?, voucher? }]`. Sin datos personales.
- `payment_method` (texto actual del historial) se mantiene: «Efectivo» o «Efectivo + Tarjeta débito» (solo display).
- `audit_events` `invoice.emit`: `amount_cents` igual que hoy; `detail.payments` = `[{k:"m",id,c}]` compacto (≤ 3 líneas, cabe en 2 KB).
- Evento nuevo `invoice.external` (P.1) con `document_id` = FV de Siigo, `related_id` = número `FV-…`, `outcome ok/blocked`.

---

## 3. Cambios de UI (resumen; detalle en el mockup)

| ID | Estado | Microtarea | Condición |
|---|---|---|---|
| P-01 | Contado con una forma: **igual que hoy**, más enlace «Dividir el pago» | P.4 | v1 |
| P-02 | Pago dividido (≤ 3 filas, la nueva fila se llena con lo que falta) | P.4 | v1, tras P.0b |
| P-03 | Pago dividido que no cuadra («Faltan $ X», botón para completar) | P.4 | v1 |
| P-04 | Cliente con anticipos en Siigo → «Ya la facturé en Siigo Nube» | P.7 + P.1 | v1 si P.0a puede leer los RC; si no, **P-04B**: casilla «¿El cliente dejó anticipos o abonos?» que lleva al mismo camino |
| P-05 | Registrar factura hecha en Siigo Nube (número verificado contra Siigo) | P.1 | **v1, urgente** |
| P-06 | Cruzar anticipos desde la app | P.8 | **Condicional** (rama A) — no recomendado para v1 |
| P-07 | Crédito con vencimiento (va solo) | P.6 | **Condicional** (palabra de la dueña) |
| P-08 | Cola/historial: «Efectivo + Tarjeta débito», «Facturada en Siigo Nube · FV-…» | P.3 + P.4 | v1 |

Nada se implementa antes del «sí» de Jean por ID.

---

## 4. Riesgos de diseño y cómo se cubren

### 4.1 Doble conteo con anticipos (caso 2)

Si recepción emite desde la app una cuenta ya pagada con RC de anticipo, Siigo registra **otro** ingreso (efectivo o
tarjeta) y el anticipo queda como saldo a favor sin cruzar: caja inflada y cliente con saldo a favor falso. Una vez
aceptada por la DIAN, la factura no se edita (§1.1); se arregla con ajuste de cartera o NC + refacturar (§1.2).
**Cobertura v1:** P.7 detecta anticipos (o pregunta, P-04B) y bloquea la emisión para recepción.

### 4.2 Duplicado por facturación manual (nuevo)

Ver §0. Sin P.1, cada caso que va a Siigo Nube deja la consulta «Por facturar» en todos los PCs.

### 4.3 Multi-PC y concurrencia (fase M, AUDIT §16)

| Escenario | v1 (sin cruce de anticipos en la app) | Rama A (P.8) |
|---|---|---|
| Dos PCs emiten la misma consulta con pagos distintos | El claim por consulta ya da 1 ganador (S1, §16.1). Sin cambios | Igual |
| PC1 registra «Facturada en Siigo Nube» mientras PC2 emite | P.1 toma **el mismo** `invoice_claims` (`INSERT … ON CONFLICT`): uno gana, el otro ve «ya facturada» | Igual |
| Dos PCs aplican **el mismo RC** a dos consultas distintas | No aplica (la app no cruza RC) | Los claims cubren la consulta, **no el RC**: hace falta `advance_applications` con índice único parcial `(voucher_id) WHERE status IN ('pending','applied')`, tomado en la **misma transacción** que el claim de la consulta, cercado por intento como M.2a, liberado solo con 4xx probado o reconciliación |
| Alguien cruza el mismo RC a mano en Siigo Nube mientras la app emite | No aplica | **La app no lo puede impedir** (no hay bloqueo en Siigo). Depende de si Siigo rechaza un cruce mayor al saldo: **NO LO SÉ**. Riesgo residual que no se cierra con código: motivo principal para no recomendar la rama A |
| Pago dividido + reintento con Idempotency-Key nueva | Igual que hoy: el payload completo (con todos los pagos) es el que se reconcilia por la marca `FEV:` | Igual |

### 4.4 Redondeo

V3 compara contra el mismo total que hoy (`sumLineTotals`). El reparto entre medios lo digita recepción en pesos
enteros (COP sin centavos en la práctica); la última fila absorbe lo que falta. No se introduce un segundo camino de
redondeo (lección de §1.7/§1.16 de la evidencia).

### 4.5 Notas crédito (T12 y NC parcial C-19)

| Factura original | NC total (anulación, T12) | NC parcial |
|---|---|---|
| Un pago (hoy) | Sin cambios | Sin cambios |
| **Pago dividido** | Copia los mismos `payments` del `GET` (ya es así, `creditNoteFromSiigo.ts:178`). Pendiente de observar que el `GET` los devuelva todos: **P.0b caso S7** | Hoy usa «el método de la factura original» (una etiqueta). Con varios: **regla nueva** (K5). Recomendación: recepción elige el medio de devolución entre los de la factura, con valor ≤ lo pagado por ese medio; por defecto el de mayor valor |
| **Crédito** | La NC copia `{id, value}` sin `due_date` → probable `parameter_required`. **Bloquear desde la app** («anúlela en Siigo Nube») hasta medir; o copiar `due_date` si el `GET` lo trae (P.6) | Igual: bloqueada |
| **Con anticipos (hecha en Siigo Nube)** | Su `GET` puede venir con `payments` vacío (§1.13) → `min(1)` falla cerrada: la app **ya** no la anula, con mensaje «Emita la nota crédito manualmente en Siigo Nube». Correcto. Qué pasa con el anticipo (vuelve como saldo a favor o se devuelve en efectivo): decisión contable **K4**, se hace en Siigo Nube | Igual: manual |
| **Registrada como «Facturada en Siigo Nube» (P.1)** | La app no la anula: no la emitió. Botón «Anular» oculto; texto «Anúlela en Siigo Nube y luego desmárquela (admin)» | Igual |

---

## 5. Relación con el corte C (`docs/CORTE_PRODUCCION.md`)

### 5.1 Qué se puede emitir ya en producción desde la app

| Caso | ¿Desde la app? | Condición |
|---|---|---|
| Contado, **una** forma de pago (Efectivo, Transferencia, Tarjeta crédito, Tarjeta débito), sin anticipos | **Sí** | La de hoy. C-14 recomendada **en efectivo** para cerrar el caso 5 |
| Pago dividido | **No** → Siigo Nube | Hasta P.0b + P.2–P.5 |
| Cuenta con anticipos/abonos (hospitalización) | **No** → Siigo Nube, **Cruzar anticipo** | Siempre en v1 |
| Venta a crédito | **No** → Siigo Nube | Hasta P.6 (si se aprueba) |
| Factura con valor distinto al de Provet | No (ya bloqueado) | Sin cambios |

### 5.2 Qué hace recepción mientras tanto (texto para el aviso de C-12/C-14)

1. **Antes de facturar, preguntar:** «¿Pagó todo de una sola forma? ¿Dejó anticipos o abonos? ¿Es a crédito?».
2. Una sola forma, sin anticipos, de contado → **app**.
3. Cualquier otra cosa → **Siigo Nube**: elaborar la factura; si hay anticipos, en *Formas de pago* elegir **Cruzar
   anticipo** y completar el saldo con la forma que corresponda.
4. **Hasta que exista P.1:** anotar en el grupo de recepción «Consulta #NNNN facturada en Siigo Nube con FV-…» y
   **no abrirla en la app**. Es un control humano y frágil: por eso P.1 bloquea C-18.
5. Si se emitió desde la app algo que tenía anticipos: **no** volver a emitir ni anular por cuenta propia; avisar a
   administración/contadora (ajuste de cartera vs. NC, K3).

### 5.3 Cambio propuesto al checklist del corte (no aplicado; lo aprueba Jean)

- C-14: «una sola forma de pago» → «una sola forma de pago, **Efectivo** (cierra el aviso Cartera/Proveedor)».
- C-17: añadir P.0a (solo lectura) a la medición con credenciales de producción.
- C-18: precondición nueva «P.1 en producción, o recepción con el procedimiento §5.2-4 por escrito».

---

## 6. Preguntas

### 6.1 Para Jean (con recomendación)

| # | Pregunta | Recomendación |
|---|---|---|
| J1 | ¿Cuántas facturas al mes son pago dividido, con anticipos, a crédito? (estimado de recepción) | Estimar con recepción y medir con P.0c. Si anticipos < ~10/mes, **no** construir la rama A |
| J2 | ¿Recepción registra los pagos en Provet (pagos de la factura, depósitos de hospitalización), en Siigo, o en ambos? | Seguir con «la recepcionista es la fuente» (decisión 2026-10-12). Provet solo como **sugerencia** precargada si P.0c muestra datos fiables |
| J3 | Anticipos en v1: ¿detectar y mandar a Siigo Nube (P-04 + P-05) en vez de cruzarlos desde la app? | **Sí** |
| J4 | ¿La clínica vende a crédito? ¿A quién (empresas, convenios), a qué plazo? Agregar «Crédito» es un cambio fiscal: necesita la palabra de la dueña | Si es raro, **no** construir P.6; va a Siigo Nube con P.1 |
| J5 | ¿Quién puede marcar «Facturada en Siigo Nube»: cualquier usuario o solo admin? ¿Quién deshace? | Cualquier usuario, solo con FV verificada en Siigo y documento del cliente igual; deshacer: **solo admin** con motivo |
| J6 | Máximo de formas de pago por factura | **3** |
| J7 | Autorización de escrituras en el **sandbox** de Siigo para P.0b (≤ 8 POST de factura + 1 NC, `stamp.send: false`) | Autorizar el cupo exacto; cada corrida la confirma Jean |
| J8 | ¿Hacer la C-14 en efectivo para cerrar el aviso «Cartera/Proveedor»? | **Sí** |
| J9 | ¿Aprueba el mockup por ID (P-01…P-08)? | P-01, P-02, P-03, P-04, P-05, P-08 sí; P-06 no; P-07 según J4 |
| J10 | ¿P.1 bloquea C-18 (primer día normal de facturación)? | **Sí** |

### 6.2 Para la contadora (exactas, para copiar)

| # | Pregunta | Por qué la necesitamos |
|---|---|---|
| K1 | Para cada forma de pago de recepción, ¿qué forma de pago de Siigo y qué cuenta usa? Efectivo → «CAJA RECEPCION» ¿es correcta? Transferencia (Nequi/Bancolombia) → ¿qué banco? Tarjeta crédito y débito → ¿cuenta del banco o cuenta puente del datáfono? | Mapeo de C-10 y P.9 |
| K2 | Los anticipos de hospitalización: ¿siempre se registran como **recibo de caja tipo Anticipo** en Siigo? ¿Y siempre se cruzan en la factura («Cruzar anticipo»), o a veces con ajuste de cartera después? | Decide P.7/P.8 |
| K3 | Si por error se emite una factura sin cruzar un anticipo que ya existía, ¿cómo prefiere corregirlo: ajuste de cartera «Cruza deuda por cobrar», o nota crédito + factura nueva? | Procedimiento de §5.2-5 |
| K4 | Si se anula (nota crédito total) una factura que se pagó con anticipos, ¿el dinero vuelve como saldo a favor del cliente (anticipo) o se le devuelve? ¿Qué forma de pago lleva la nota crédito? | §4.5 |
| K5 | Nota crédito **parcial** de una factura pagada en dos formas (p. ej. efectivo + tarjeta): ¿por cuál forma se registra la devolución? | Regla de P.5 |
| K6 | Ventas a crédito: ¿existen? ¿Forma de pago «Crédito» con vencimiento en Siigo? ¿Plazo típico? ¿Quién registra luego el recibo de caja (abono a deuda)? | P.6 |
| K7 | ¿El tipo de factura electrónica de la clínica tiene activada la opción de **anticipo** (`advance_payment`)? ¿La usa? | Interpreta P.0a/P.0b |
| K8 | ¿Algún medio de pago debe ir a crédito por obligación (p. ej. convenios con aseguradora)? | Alcance de P.6 |

---

## 7. Fuentes

- Siigo API, Crear factura: https://developers.siigo.com/docs/siigoapi/invoice/1-create-invoice/
- Siigo API, Edición de facturas: https://developers.siigo.com/docs/siigoapi/invoice/2-update-invoice
- Siigo API, Listar facturas: https://developers.siigo.com/docs/siigoapi/invoice/3-get-invoices
- Siigo API, Crear nota crédito: https://developers.siigo.com/docs/siigoapi/credit-note/1-create-credit-note/
- Siigo API, Crear recibo de caja: https://developers.siigo.com/docs/siigoapi/voucher/1-create-voucher
- Siigo API, Consultar recibo de caja: https://developers.siigo.com/docs/siigoapi/voucher/4-get-voucher
- Siigo API, Listar recibos de caja: https://developers.siigo.com/docs/siigoapi/voucher/5-get-vouchers
- Siigo API, Formas de pago: https://developers.siigo.com/docs/siigoapi/catalog/7-get-payment-methods
- Siigo API, Tipos de comprobante: https://developers.siigo.com/docs/siigoapi/catalog/6-ge-types-of-receipt/
- Siigo API, Manejo de errores: https://developers.siigo.com/docs/siigoapi/manejo-de-errores/
- Siigo API, Novedades (ajustes en recibos de caja): https://developers.siigo.com/docs/siigoapi/novedades/
- Siigo Nube, Cruzar anticipos en factura de venta: https://siigonube.portaldeclientes.siigo.com/cruzar-anticipos-en-factura-de-venta/
- Siigo Nube, Registrar anticipo de clientes: https://siigonube.portaldeclientes.siigo.com/registrar-anticipo-de-clientes/
- Repo: `docs/apis/EVIDENCIA_APIS.md` §1.13, §1.15, §1.16, §2.11-quinquies; `docs/apis/API_PROVET_CLOUD_GUIAS.md` §1.6–1.7;
  `docs/proyecto/PROJECT_REQUIREMENTS.md` §1.2.1.
