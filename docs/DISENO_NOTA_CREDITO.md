# Diseño — emisión automática de notas crédito

> **Estado: IMPLEMENTADO 2026-09-22 (sesión 19) — ver `docs/PROJECT_STATE.md` →
> `### Resolved — sesión 19, C-19` para lo que cambió respecto de este diseño
> (guards cruzados con C-10, `amount_cents`, cierre de §8.2).** Texto original:
> **Estado: PROPUESTA DE DISEÑO. No implementado. No es fuente de verdad de
> estado.** Escrito el 2026-09-16 (sesión 11) a petición explícita de Jean.
> Requiere su confirmación en las decisiones abiertas de §8 antes de escribir
> código.
>
> **Premisa aceptada de Jean:** *"el flujo que ellos usaban va a cambiar sí o sí
> con esta app"*. Por tanto este diseño **no** se construye sobre cómo la
> clínica registra hoy las reversiones, sino sobre el modelo nativo de Provet,
> que la app impone como único camino soportado.

---

## 1. Corrección previa — los motivos DIAN

Una versión anterior de esta conversación citó cinco motivos, con "Otros" como
el 5. **Está desactualizado.** El **Anexo Técnico 1.9** (Resolución 000165 del
01/11/2023, obligatorio desde el 01/05/2024) **eliminó "Otros"** y añadió dos
descuentos comerciales. Lista vigente, confirmada contra el portal de Siigo:

| Código | Motivo DIAN |
|---|---|
| **1** | Devolución de parte de los bienes; no aceptación de partes del servicio |
| **2** | Anulación de factura electrónica |
| **3** | Rebaja o descuento parcial o total |
| **4** | Ajuste de precio |
| **5** | Descuento comercial por pronto pago |
| **6** | Descuento comercial por volumen de ventas |

**Restricciones duras:**

- **El concepto `2` exige NC referenciada** (tipo de operación 20). Una NC sin
  referencia con concepto 2 se rechaza por regla **CBF03a**. El código ya manda
  `invoice: <GUID>`, así que `ANNULMENT_DIAN_REASON = 2` es coherente — pero
  **ningún camino puede emitir una NC con concepto 2 sin referencia**.
- **Ventana de aceptación.** Siigo advierte que, por el parágrafo tercero del
  artículo 2.2.2.53.4 del Decreto 1074 de 2015, **no se puede aplicar una nota
  crédito a una factura con evento de aceptación expresa o tácita, ni a una en
  proceso de solicitud de aceptación**. Es un error nuevo a manejar fail-loud.
- **Cap de 500 caracteres** en `observations` (ya registrado en
  `EVIDENCIA §1.12`).

---

## 2. Arquitectura elegida: Provet es el origen, la app espeja

Se evaluaron dos formas. **Se elige A.**

| | **A — Provet origen (ELEGIDA)** | **B — App origen** |
|---|---|---|
| El staff crea la NC en | Provet, botón nativo | La app |
| La app escribe en Provet | **No. Sigue read-only** | Sí (`partial_refund/`) |
| Si falla a mitad | Provet queda **correcto**; falta el documento DIAN, y queda **visible** en la cola | Provet queda con una NC **sin contraparte DIAN**: el registro clínico se desalinea |
| Coherencia con el flujo de factura | Idéntica | Facturas en un sentido, NC en el otro |

**Argumento decisivo:** el registro clínico (inventario, historia del paciente,
saldo del cliente) debe estar correcto con independencia de la DIAN. Que la app
escriba en Provet introduce un modo de fallo que hoy no existe y no gana nada
que A no dé.

**Cambio para el staff, mínimo y en la dirección correcta:** dejan de editar
facturas a mano y usan **el botón nativo de nota crédito de Provet**. Eso produce
`credit_note: true`, filas negativas y **`credited_invoicerow`** — todo lo que la
app necesita, sin ambigüedad de signo.

---

## 3. El hallazgo clave: no hay ventana de fallo si la NC es su propio ítem

El borrador anterior asumía emitir factura y NC **en una sola acción**, lo que
abría una ventana donde un fallo dejaba una factura bruta timbrada sin reversión.
**Esa ventana es un artefacto del diseño, no del problema.**

**La NC entra a la cola como un ítem propio, con su propia precondición:**

```
1. Buscar en `invoices` por consultation_id -> ¿existe la factura en Siigo?
2. NO existe  -> BLOQUEAR fail-loud: "emitá primero la factura de esta consulta"
                 (es una PRECONDICIÓN, no un fallo)
3. SÍ existe  -> tomar el GUID de Siigo (`invoice_id`) y seguir
4. Adquirir claim de NC
5. Emitir NC en Siigo
6. Resolver claim
```

**No hay transacción que abarque dos documentos.** La factura se emite por el
flujo actual, ya probado y sin tocar. La NC es una segunda emisión, independiente,
con su propia idempotencia.

**Riesgo residual, aceptado y explícito:** si la factura se emite y la NC nunca,
la clínica sobredeclara. Pero:

- Es **visible** — la NC queda en la cola, no desaparece.
- Es **mejor que hoy**, donde la consulta entera está bloqueada y no se emite nada.
- Es **la representación contable correcta**: al cliente se le cobró el bruto y
  después se le devolvió.
- La ventana de aceptación del Decreto 1074 impone un límite real: no se puede
  postergar indefinidamente. **Debe haber alerta visible.**

---

## 4. Modelo de datos — tabla nueva, `invoice_claims` NO se toca

**Se descarta** extender `invoice_claims` con un discriminador y una PK
compuesta. Esa tabla es el mecanismo anti-duplicado que impide timbrar dos veces
la misma consulta ante la DIAN; su PK `consultation_id` y su
`INSERT ... ON CONFLICT ... WHERE status = 'annulled'` son un guard fiscal
probado. **Cambiar su PK lo debilita sin ganar nada.**

**Las claves naturales son distintas:**

| Documento | Clave natural | Por qué |
|---|---|---|
| Factura | `consultation_id` | Una factura por consulta |
| Nota crédito | **id de la factura-NC de Provet** | Una consulta puede tener más de una NC (hoy medido: 0, pero el modelo lo permite). `consultation` es `null` en una NC; solo trae `original_consultation` |

### SQL a correr a mano en el editor de Supabase

**No existe ningún archivo de migraciones en el repo — Jean lo corre a mano.**

```sql
CREATE TABLE IF NOT EXISTS credit_note_claims (
  provet_credit_note_id text PRIMARY KEY,
  original_consultation_id text NOT NULL,
  siigo_invoice_id        text NOT NULL,
  status                  text NOT NULL DEFAULT 'pending',
  siigo_credit_note_id    text,
  dian_reason             smallint NOT NULL,
  idempotency_key         text NOT NULL,
  -- sesión 19: añadido amount_cents (tope acumulado). SQL vigente:
  -- docs/SQL_C19_credit_note_claims.sql
  claimed_at              timestamptz NOT NULL DEFAULT now(),
  resolved_at             timestamptz,
  last_error              text
);

CREATE INDEX IF NOT EXISTS idx_credit_note_claims_consultation
  ON credit_note_claims (original_consultation_id);
```

`status`: `pending` · `resolved` · `unknown` · `annulled`. **Misma semántica que
`invoice_claims`**, deliberadamente, para que el panel de admin existente
(`/api/invoice-claims`) se extienda en vez de duplicarse.

`dian_reason` es `NOT NULL`: **no se adquiere un claim sin que el staff haya
elegido el motivo.** El motivo no es un detalle de presentación, es parte del
documento fiscal.

---

## 5. El motivo DIAN — dropdown en el patrón que ya existe

Provet **no registra** el concepto DIAN, y no es derivable de sus datos. Cae bajo
la ley del proyecto: *"un valor que Provet no trae nunca se inventa"*.

**No hace falta arquitectura nueva.** La app ya tiene el patrón: el Quick-Edit
drawer, donde el staff confirma cliente y método de pago antes de emitir. **La NC
tiene su propio drawer y un solo campo obligatorio: el motivo.**

**Default sugerido, derivable de la forma del documento, confirmado por un
humano:**

| Forma de la NC en Provet | Default | Por qué es derivable |
|---|---|---|
| Acredita **todas** las filas y su total iguala al de la factura (`full_refund`) | **2** Anulación | La forma lo dice sin ambigüedad |
| Acredita un **subconjunto** (`partial_refund`) | **1** Devolución parcial | Es el caso canónico del endpoint |

El staff puede cambiarlo a 3, 4, 5 o 6. **No se inventa nada:** se sugiere y un
humano confirma, exactamente como hoy con el método de pago.

**El dropdown muestra los seis motivos con el texto de la DIAN, no parafraseado.**

---

## 6. Contrato del mapper — `toPartialCreditNotePayload`

**No reemplaza a `toCreditNotePayload`.** El actual está cableado a anulación
total (`reason: 2` fijo, `items` espejo de **toda** la factura, `payments`
copiados) y su ruta — el botón de anular del historial — **sigue funcionando
igual y no se toca**. El nuevo cubre el caso parcial.

> **Ojo:** `src/mappers/creditNote.ts` va a tener dos funciones de nombre
> parecido y propósito distinto. Documentarlo en la cabecera del archivo.

### Entradas

| Campo | Fuente |
|---|---|
| `document.id` | `catalog_mapping.credit_note_document_type_id`. Si falta → `MissingCreditNoteSettingError` |
| `date` | Hoy en `America/Bogota`. **Nunca `new Date().toISOString()`** |
| `invoice` | `invoices.invoice_id` (GUID de Siigo) de la consulta original |
| `reason` | Del drawer, 1–6. **Sin default en el mapper** |
| `customer` | El mismo de la factura original, desde su `form_snapshot` |
| `items` | **Solo las filas acreditadas**, resueltas por `credited_invoicerow` |
| `payments` | Un pago, por el valor de la NC, con el método de la factura original |
| `stamp.send` | **Siempre `true`** (Resolución DIAN 000042). Excepción a `docs/proyecto/AGENT_DIRECTIVES.md §3` |
| `observations` | Opcional, **cap 500 caracteres** |

### La única transformación de signo permitida

Provet entrega las filas de NC en **negativo**; Siigo exige **positivo**.

```
taxed_price = Math.abs(row.sum_total / row.quantity)   // NO recalcular sum_total
quantity    = Math.abs(row.quantity)
```

**Esto NO viola la ley de "`sum_total` se lee literal".** No se recalcula el
importe: se cambia el signo en la frontera hacia Siigo, porque el contrato de
destino lo exige y el documento de destino ya es, por naturaleza, la reversión.
**Requiere un test dedicado que falle si alguien introduce un recálculo.**

### Guards fail-loud

1. `credited_invoicerow` ausente en una fila de la NC → **lanzar**. Sin el enlace
   no se sabe qué acredita.
2. Signos mezclados dentro de una misma NC → **lanzar**. Bajo el modelo nativo no
   debería ocurrir; si ocurre, es edición manual y no se adivina. *(Medido: las NC
   `#6` y `#12` del tenant demo tienen esta forma — ver
   `docs/proyecto/PROTOCOLO_HALLAZGOS.md §3`.)*
3. Σ(items) ≠ Σ(payments) → **lanzar**. Siigo rechaza el descuadre igual.
4. El valor de la NC excede el de la factura original → **lanzar**. *(Medido en
   el demo: un abono de 125.00 qty 2 contra una línea de 62.50 qty 1.)*
5. La factura original no existe en `invoices` → **bloquear con precondición**,
   no con error.
6. Rechazo de Siigo por evento de aceptación (Decreto 1074) → **traducir a
   mensaje claro**, no propagar el error crudo.

---

## 7. Qué hay que construir, en orden

| # | Tarea | Depende de | Modelo |
|---|---|---|---|
| 1 | **C-18 acotado** — procedencia de fila en `QuickEditItem`. **Prerequisito. No se tira nada de este trabajo** | — | Sonnet Medium |
| 2 | Leer `credited_invoicerow` en `provetInvoiceRowRawSchema` y propagarlo | 1 | Sonnet Medium |
| 3 | `credit_note_claims` — SQL a mano + servicio de claims espejando `acquireInvoiceClaim` | — | Sonnet Medium |
| 4 | `toPartialCreditNotePayload` + sus guards, TDD | 2 | Sonnet Medium |
| 5 | Drawer de NC con el dropdown de seis motivos | 4 | Sonnet Medium |
| 6 | Extender `/api/invoice-claims` para mostrar también las NC atascadas | 3 | Sonnet Medium |
| 7 | Alerta visible de "NC pendiente" en el historial, por la ventana del Decreto 1074 | 5 | Sonnet Medium |

**Ninguna requiere Opus.** El diseño ya resolvió la ambigüedad; lo que queda son
mappers puros, una tabla y UI.

---

## 8. Decisiones — CERRADAS el 2026-09-22 (ver `prompt_sesion_19.md` y `docs/PROJECT_STATE.md`)

> §8.2 lo decidió Jean, **pendiente de confirmar con la dueña**. La reversión total
> **posterior** a la factura va por Anular (C-10); la previa no emite nada, y desde la
> sesión 19 eso se hace cumplir también para NC nativas (`findFullReversal`).

Texto original de la sección:

### 8.1 Configuración de Provet, no "cómo lo hacen hoy"

Van en la **misma petición** que los tres permisos (`settings-items`,
`settings-department`, `settings-department-finance`):

1. **Apagar `invoice-negative-amount`** ("Credit items on invoices"). Si queda
   activo, el staff puede seguir metiendo líneas negativas en facturas
   ordinarias, y eso **no** produce `credit_note: true` ni `credited_invoicerow`:
   se cae fuera del modelo. Apagarlo convierte tres caminos posibles en uno y
   elimina ramas defensivas enteras.
2. **Confirmar que la plantilla de permisos habilita `partial_refund`.**

### 8.2 Decisión de la dueña — reversión total (interacción con C-16)

Hoy una consulta revertida por completo lanza `ReversedConsultationError`: *"no
hay factura que emitir"*. Bajo este diseño se emitiría **la factura completa y
después su NC completa**: dos documentos DIAN por algo que la clínica considera
nunca facturado.

Contablemente es lo correcto y es lo que Provet registró. Pero **es decisión de
la dueña**, no del código. **Sin respuesta, C-16 se queda como está** y este
diseño cubre solo las NC parciales.

### 8.3 Confirmación de Jean

- ¿Se acepta el riesgo residual de §3 (factura emitida, NC pendiente y visible) a
  cambio de desbloquear la emisión?
- ¿Se acepta crear `credit_note_claims` como tabla nueva en vez de tocar
  `invoice_claims`?

---

## 9. Lo que este diseño deliberadamente NO hace

- **No escribe en Provet.** La app sigue read-only contra el sistema clínico.
- **No toca `invoice_claims`** ni su `ON CONFLICT`.
- **No toca la ruta de anulación existente** (`toCreditNotePayload`, botón del
  historial).
- **No adivina el motivo DIAN.** Lo sugiere; lo confirma un humano.
- **No representa una línea negativa dentro de una factura de Siigo.** Siigo no
  tiene esa representación y no se va a inventar una.
- **No se diseña contra las formas del tenant demo** (`docs/proyecto/PROTOCOLO_HALLAZGOS.md
  §3`). Las NC con total positivo (`#6`, `#12`) y el abono que excede su línea
  **se bloquean fail-loud**, no se modelan.
