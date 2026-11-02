# Guías de uso de la API de Provet Cloud — captura completa

> **Capturado el 2026-09-16** desde `developers.provetcloud.com/restapi/`, más
> `support.provet.cloud` para el comportamiento de notas crédito en la UI.
>
> **Por qué existe este archivo.** `docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md`
> capturó el **esquema OpenAPI**: endpoints, tipos, filtros declarados. No
> capturó las **guías de uso**, donde viven los enums de negocio, las
> convenciones y los flujos correctos. La consecuencia se pagó durante once
> sesiones: hallazgos tratados como "NO VERIFICADO" que estaban publicados.
> El propio `docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md` lista las URLs de estas
> guías en su línea 2581, como recurso pendiente, y nadie las abrió.
>
> **Clase de evidencia: DOCUMENTADO.** Ver la enmienda a la regla de clases en
> `docs/apis/EVIDENCIA_APIS.md`: la medición gana para el *shape* de una respuesta; la
> documentación gana para el *significado* (enums, convenciones, ciclo de
> vida), salvo medición contra datos reales de la clínica. El tenant sandbox
> es la demo US de 2021 y no es fuente autoritativa de semántica.
>
> **No hay cambios incompatibles anunciados** a la fecha de captura. El
> changelog tiene RSS en `developers.provetcloud.com/restapi/changelog.rss`.

## Índice de páginas capturadas

| Página | URL | Qué aporta |
|---|---|---|
| Billing & Invoicing | `/restapi/howto_billing.html` | Ciclo de vida de factura, pagos, **notas crédito**, prepagos |
| ERP & Accounting | `/restapi/howto_erp_accounting.html` | Numeración, datos del pagador, cuentas contables, **bloqueo de periodo** |
| Consultations | `/restapi/howto_consultations.html` | Ciclo de vida de consulta, sub-recursos de ítems, `mark_sent` |
| Clients & Patients | `/restapi/howto_clients_patients.html` | Filtros, `customer_type`, teléfonos, archivado |
| Query filtering | `/restapi/filtering.html` | Operadores, sintaxis anidada, formato de fecha |
| Paginated results | `/restapi/pagination.html` | `count`/`num_pages`/`next`/`previous`, máximo 1000 |
| Rate limit | `/restapi/ratelimit.html` | Ventana deslizante, peso por `page_size` |
| Expose | `/restapi/expose.html` | Parámetro `expose_<campo>` |
| Webhooks | `/restapi/webhooks.html` | Configuración, reintentos, filtros |
| Webhook triggers | `/restapi/webhook_triggers.html` | Los 68 triggers |
| Permissions | `/restapi/permissions.html` | **Claves exactas de permisos** |
| Help Centre (NC) | `support.provet.cloud/hc/en-gb/` | Convención de signo de las notas crédito |

---

## 1. Facturación

### 1.1 Ciclo de vida de la factura — enum publicado

| Valor | Estado | Descripción |
|---|---|---|
| 0 | Draft | En preparación, no lista para pago |
| 1 | Sent | Enviada al cliente |
| 2 | Open | Abierta, esperando pago |
| 3 | **Finalized** | Completa y lista para pago |
| 4 | Invoicing | Enviada al cliente para pago posterior |
| **99** | **Voided** | **Cancelada** |

Los pagos **solo** se registran contra facturas en estado `3`. Intentarlo
sobre una Draft o Voided devuelve error de validación.

> **Esto falsifica `docs/apis/EVIDENCIA_APIS.md §2.8(f)`**, que dice "no hay evidencia
> del estado 99 = anulada, no usar `status` como marcador de anulación". La
> auditoría anterior tenía razón; se retiró midiendo cuatro filas del tenant
> demo en vez de leer la doc.

### 1.2 Filtros de `/invoice/`

`status__is`, `invoice_date__gte`, `invoice_date__lte`, `modified__gte`,
`date_paid__gte`, `client__is`, `department__is`, `credit_note__is`,
`countersale__is`.

La integración **no usa ninguno** hoy salvo la ventana temporal sobre
`/consultation/`.

### 1.3 Campos de fecha — cuál es la contable

| Campo | Escribible | Para qué |
|---|---|---|
| `invoice_date` | Sí (en borrador) | **Fecha de negocio. Es la fecha de documento contable** |
| `invoice_due_date` | Sí | Vencimiento de pago |
| `created` | No | Creación del registro en base de datos. **No sirve para contabilidad** |
| `modified` | No | Última modificación. Para sincronización delta |
| `date_paid` | No | Automático al pagarse por completo |

> El código usa `con.created` para `createdAt` en la cola. Revisar.

### 1.4 Notas crédito — endpoints nativos

Una nota crédito es **una factura nueva con `credit_note=true`** que
representa el importe acreditado al cliente.

**Devolución total:** `POST /invoice/<id>/full_refund/`
```json
{ "use_original_invoice_date": true }
```
`true` fecha la NC igual que la factura original; `false` usa hoy.

**Devolución parcial:** `POST /invoice/<id>/partial_refund/`
```json
{
  "invoice_rows": [
    {"invoice_row": ".../api/0.1/invoicerow/789/"},
    {"invoice_row": ".../api/0.1/invoicerow/790/"}
  ],
  "use_original_invoice_date": false
}
```

Las filas se listan antes con `GET /invoicerow/?invoice__is=<id>`.

**Consecuencia para C-18:** la NC parcial nombra **explícitamente** las filas
originales que acredita, y cada fila de NC queda enlazada a la suya por
`credited_invoicerow`. **El neteo nunca necesitó derivarse del signo: se
deriva del enlace fila-a-fila.** `credited_invoicerow` tiene cero apariciones
en el código (ya registrado en `EVIDENCIA §2.6`).

Tras crear una NC hay que registrar el desembolso real al cliente: o una
cancelación de pago sobre la factura original, o un reembolso contra un
saldo de prepago.

### 1.5 Convención de signo de las notas crédito — Help Centre

El Help Centre de Provet documenta el flujo manual:

- Al completar una NC parcial a total, hay que añadir los ítems restantes de
  la factura original y **cambiar sus sumas a negativo**.
- Al rehacer una NC con fecha equivocada, la nueva NC **vuelve a tener total
  negativo**, igual que la original.

**La convención documentada es: la NC va en negativo.**

Medido contra el tenant sandbox el 2026-09-16 (ver `docs/evidencia/mediciones/c18.md`): de las 6 NC que
alcanzan una consulta, 4 cumplen (`#16 −15.00`, `#17 −187.50`, `#19 −24.11`,
`#31 −831.14`) y **2 no** (`#6 +125.00`, `#12 +158.28`). Esas dos siguen sin
explicación. Hipótesis no verificada: el flujo "Credit and invoice again"
(permiso `credit-note-and-invoice-again`) o edición manual en la demo.

Caso aparte, ya explicado: una NC sobre un documento **negativo** sale
positiva. `#13`/`#14` (+29.22) acreditan la factura `#10` (−29.22). Coherente,
y habilitado por el permiso `creat-credit-note-from-credit-note`.

### 1.6 Pagos

`POST /invoicepayment/` contra una factura en estado 3.

Enum `payment_type`: 0 tarjeta · 1 efectivo · 2 transferencia · 3 redondeo ·
4 cheque · 5 vale · 6 factura consolidada · 7 pago móvil · 9 tarjeta regalo ·
10 financiera · 11 otro · 12 factura de crédito · 15 reclamación de seguro.
**El 8 (prepago) no se acepta** en ese endpoint.

**Cancelación:** `POST /invoicepayment/<id>/cancel_payment/`, con `info` y
`cancel_date` obligatorios. **Crea un registro de pago negativo** para
revertir el original; el original no se borra. Si el ajuste de departamento
`payment_cancel_set_date` está apagado, la fecha enviada se ignora.

### 1.7 Prepagos (unallocated payments)

`POST /unallocatedpayment/`. `unused_amount` es de solo lectura y baja solo.
Reembolso: registro nuevo con `paid` negativo y `refunds` apuntando al
prepago original; el valor absoluto no puede exceder `unused_amount`.

**`external_info` (`external_id` + `metadata`) SÍ existe aquí**, siempre
incluido, sin parámetro extra. Es write-back nativo.

---

## 2. Integración contable / ERP

### 2.1 Numeración de documento

| Campo | Cuándo se fija | Nota |
|---|---|---|
| `id` | Al crear | PK. Siempre presente, incluso en borradores |
| `invoice_number` | **Al finalizar** | `null` en borradores. **No intentar fijarlo** |
| `invoice_prefix` | Al finalizar | Por departamento. Cadena vacía si no hay |
| `reference_number` | Al finalizar | Referencia de mercado (ej. bancaria finlandesa) |
| `additional_reference` | Al finalizar | Secundaria |

Recomendado: `invoice_prefix + "-" + invoice_number`. Caer a `id` solo en
borradores.

### 2.2 Datos del pagador — snapshot congelado

`payer_name`, `payer_organization_name`, `payer_vat_number`,
`payer_register_number`, `payer_country_code`, `payer_street_address`,
`payer_street_address_2`, `payer_zip_code`, `payer_city`, `payer_state`.

**No se actualizan si el registro del cliente cambia después**, y por eso son
la dirección de facturación autoritativa del documento.

> **Relevante para `customerNormalizer.ts`:** hoy el payload de Siigo se
> construye desde `client`, que sí muta. Para un documento fiscal, `payer_*`
> es mejor fuente.

### 2.3 Cuentas contables

`account_number` en cada `invoicerow` mapea la línea a una cuenta del plan
contable.

- `GET /invoicerow/?invoice__is=<id>&expose_invoicerow_vat_group` añade
  `invoicerow_vat_group` con `title`, `percentage`, `account_number` (cuenta
  del IVA).
- `invoice_row_extra` **siempre presente**: `internal_account_number`,
  `internal_reporting_dimension_1`, `internal_reporting_dimension_2`.
- `reporting_dimension_1..3` en cada fila, string o `null`. La 3 siempre está
  presente; `null` si la función no está activa.

### 2.4 Bloqueo de periodo financiero

`GET /settings/department/<id>/`

| Campo | Qué es |
|---|---|
| `financial_period_lock_date` | Fecha más temprana permitida para cualquier factura, pago o NC nueva. `null` si no hay bloqueo |
| `automatic_financial_period_lock_enabled` | `true` si avanza solo cada mes |
| `automatic_financial_period_lock_monthday` | Día del mes en que avanza (1–31) |

Se puede PATCHear **salvo** que el automático esté activo, en cuyo caso se
rechaza. **Registrar un pago o crear una NC con fecha anterior al bloqueo
también da error de validación.** Es el gemelo del `blocked_transactions` de
Siigo y se manifiesta en la frontera de mes.

### 2.5 Mapeo para documentos ERP

| Concepto | Campo |
|---|---|
| Fecha de documento | `invoice_date` |
| Vencimiento | `invoice_due_date` |
| Fecha de liquidación | `date_paid` |
| Número de documento | `id`, o `invoice_number` si está |
| Neto | `total` |
| IVA | `total_vat` |
| Bruto | `total_with_vat` |
| Saldo pendiente | `due_sum` (incluye porción de seguros) |
| Pendiente del cliente | `client_due_sum` |

`due_sum` y `client_due_sum` no se leen hoy.

### 2.6 Límites de tasa por endpoint (aproximados, doc)

| Endpoint | Acción | Límite / 60s |
|---|---|---|
| `GET /invoice/` | list | 60 |
| `GET /invoice/<id>/` | retrieve | 250 |
| `GET /invoicerow/` | list | varía |
| `GET /unallocatedpayment/` | list | 200 |
| `GET /unallocatedpayment/<id>/` | retrieve | 800 |

---

## 3. Consultas

### 3.1 Ciclo de vida — enum publicado

| Valor | Estado |
|---|---|
| 0 | Admitted |
| 8 | In Progress |
| 5 | Ready for Discharge |
| 6 | Discharged |
| 7 | Invoicing |
| 9 | Invoice Paid |
| **10** | **Finalized** |
| 11 | Draft |

`status` es de solo lectura al crear; se mueve con
`POST /consultation/<id>/update_status/`. **Finalizar dispara la creación de
la factura.**

### 3.2 `consultation.invoice` — el enlace directo

La respuesta de una consulta incluye **`invoice`**: la URI de su factura.

> **Esto importa mucho.** `provetToQueue.ts` hace el join al revés
> (`invoice.consultation`, con fallback a `original_consultation`). El enlace
> directo existe y elimina el caso "factura sin consulta" del lado de la cola.

También trae `consultation_items` (array de URIs),
`reporting_dimension_1`/`_2`, `admitted_time`, `started`, `finished`, `ended`.

### 3.3 Sub-recursos de ítems

`GET|POST /consultation/<id>/medicines/`, `/procedures/`, `/supplies/`,
`/foods/`, `/analyses/`.

> **Matiza `EVIDENCIA §2.9`.** Es cierto que la colección plana
> `/consultationitem/` no declara filtro por consulta, pero **los
> sub-recursos existen**. Y la colección plana sí acepta `type_code`.

Enum `type_code`: 1 procedimiento · 2 medicina · 3 insumo · 4 alimento ·
5 análisis de laboratorio · 6 panel de análisis.

Enum `usage_type` (medicinas): 1 administrado · 2 dispensado · 3 recetado ·
4 entrega a domicilio. Enum `usage_size`: 1 paquete · 2 unidades de dosis.

Enum `type` de consulta: 0 hospitalizado · 1 ambulatorio · 2 visita a
domicilio · 3 visita a finca · 4 pensión · 5 servicio.

Para consultas de hato, `?no_multiplier=true` evita el multiplicador de
tamaño de hato sobre las cantidades.

### 3.4 `mark_sent` / `external_sent` — ancla de idempotencia en origen

`POST /consultation/<id>/mark_sent/` con `{"external_sent": "<timestamp>"}`.
Después, filtrar con `external_sent__is_null=true` salta las ya exportadas.

> **Matiza `EVIDENCIA §2.12`.** Es cierto que `external_info` no existe en
> `/invoice/`, pero **`mark_sent`/`external_sent` en `/consultation/` es el
> mecanismo de write-back que se buscaba**: vive en el sistema origen.
> Registrado como alternativa a `invoice_claims`, **no como tarea**:
> `invoice_claims` funciona y está probado.

### 3.5 Error conocido al crear consulta

`{"client": "Please update communication preferences."}` es un problema del
**registro del cliente**, no de la petición. Depende del ajuste de
departamento `enable_communication_preferences`.

---

## 4. Clientes y pacientes

Enum `customer_type`: 0 persona natural · 1 empresa · 2 empresa UE ·
3 organización benéfica · 4 entidad benéfica UK.

Filtros de cliente: `firstname__icontains`, `lastname__icontains`,
`organization_name__icontains`, `email__is`, `phonenumbers__icontains`,
`archived__is`, `has_alive_patients__is`, `modified__gte`.
**`filter_type=or`** busca en nombre, apellido y razón social con OR.

Filtros de paciente: `client__is`, `name__icontains`, `microchip__is`,
`species__is`, `archived__is`, `deceased__is_null`, `date_of_birth__gte`,
`modified__gte`.

**Teléfonos:** registros aparte (`/phonenumber/?client__is=<id>`), no campos
del cliente. `type_code`: 0 fijo · 1 móvil. Ya implementado.

**Archivado:** los registros **nunca se borran** vía API; `archived` pasa a
`true`. Tratar como borrado lógico.

**Campos personalizados:** `fields_rel` siempre presente en la respuesta;
definiciones en `GET /custom_fields/`.

`country` en ISO 3166-1 alpha-2.

---

## 5. Filtrado, paginación, tasa, expose

### 5.1 Operadores

`is`/`eq`, `is_not`/`not_eq`/`neq`, `lt`, `lte`, `gt`, `gte`, `range`,
`not_in_range`, `contains`, `contains_not`, `icontains`, `icontains_not`,
`in`, `not_in`, `is_null`.

Dos sintaxis: `[campo]__[método]=valor` y **`[campo].[propiedad]__[método]=valor`**
(ej. `client.firstname__is=John`). La segunda no se usa hoy.

**Formato de fecha en filtros:** `YYYY-MM-DD hh:mm+[TZ]hh:mm`, con el `+`
codificado como `%2B`. Revisar `modifiedSinceParam()`.

### 5.2 Paginación

Hasta **1000** resultados por página. La respuesta trae `count`, `num_pages`,
`next`, `previous`, `results`. Por encima de 10.000 de desplazamiento, usar
`id__gt=<último>` o rango de fechas en vez de paginar.

### 5.3 Tasa

Por endpoint, ventana deslizante de 60 segundos. `HTTP 429` con
`Retry-After`. Los límites de dos endpoints distintos **se suman** (100/min +
200/min = 300/min entre ambos).

**Peso por `page_size`:** proporcional al default. Si el default es 50, pedir
500 cuenta como **10 peticiones**. Confirma lo ya medido en `EVIDENCIA §2.10`.

### 5.4 Expose

`?expose_<nombre_campo>` expande el objeto anidado. Ej.
`/invoicerow/1/?expose_consultation_item` trae el `consultationitem` completo
embebido — incluidos `price`, `price_with_vat`, `vat_percentage`,
`type_code`, `is_dispense_fee_item`, `herd_size_multiplier`.

> Candidato para el `4.45`/`8.90` embebido sin explicar de `row #48`/`#112`/
> `#113`: exponer el `consultation_item` puede mostrar de dónde sale.

---

## 6. Webhooks

POST a la URL configurada, con el tipo y el id del objeto
(`consultation_id=123`). Esperan HTTP 200; si no, **hasta 10 reintentos**.
Configurables por departamento o a nivel organización; dejar el departamento
vacío los hace globales. Acciones donde no se puede inferir departamento
(actualizar clientes y pacientes por API) **no disparan** webhooks
departamentales. Hay log de entregas.

Configuración: **Settings > General > Integrations > Webhooks**, o por API.
Permiso `settings-webhook-via-api`. `content_type`: 1 form-urlencoded,
2 JSON.

**Triggers relevantes para esta integración:**

| # | Evento |
|---|---|
| 3 | Consultation created or modified |
| 5 | Consultation item created or modified |
| 9 | **Invoice created or modified** |
| 10 | Invoice draft created or modified |
| 11 | Invoice payment created or modified |
| 23 | **Invoice row delete** |
| 45 | **Consultation finalized** |
| 60 | **Invoice extra fee added after finalization** |
| 63 | Department settings modified |

Confirma `EVIDENCIA §2.7`: **el 45 es "Consultation finalized"**.

Los webhooks aceptan `filters` (opt-in, todos deben pasar; nunca añaden
eventos). Los cuatro publicados son de planes de salud y no aplican acá.

---

## 7. Permisos — claves exactas

**Esto corrige el pendiente de `docs/PROJECT_STATE.md`**, que dice pedir "el
permiso `Settings`" como **una sola** petición. Son claves distintas:

| Qué se necesita | Permiso | Clave | Estado sandbox |
|---|---|---|---|
| `GET /item/` y catálogos por tipo (el 403) | Items | **`settings-items`** | **CONCEDIDO 2026-09-18** |
| `GET /settings/department/<id>/` | Department settings | **`settings-department`** | **CONCEDIDO 2026-09-18** |
| `financial_period_lock_date` y campos financieros | Department finance settings | **`settings-department-finance`** | **CONCEDIDO 2026-09-18** |

**No es una petición, son dos o tres, y ahora tienen nombre exacto.**

**Concedidos el 2026-09-18 en el tenant sandbox (Provet Cloud ID 9174)**, medido
con `scripts/verificar-permisos-provet.ts` y `scripts/verificar-lock-date.ts`.
Evidencia en `docs/apis/EVIDENCIA_APIS.md §2.11-bis`.

**En producción (Provet Cloud ID 5904) NO está medido** — es otra plantilla de
permisos y no hay credenciales de producción todavía. No dar por hecho que los
tres estén activos allí.

Otros permisos relevantes:

| Permiso | Clave | Por qué importa |
|---|---|---|
| **Credit items on invoices** | **`invoice-negative-amount`** | **Las filas negativas dentro de una factura ordinaria son una función soportada**, no basura de demo. Si la clínica lo activa, va a producir ese patrón en producción |
| Create credit note | `credit-note` | — |
| Create credit notes for credit notes | `creat-credit-note-from-credit-note` | Explica NC positivas sobre documentos negativos |
| Use "Credit and invoice again" | `credit-note-and-invoice-again` | Hipótesis para las NC positivas `#6`/`#12` |
| Discount settings | `settings-discounts` | Respalda el `discount_amount` dentro de la fila |
| Invoices | `invoice` | — |
| Cancel payment | `cancel-payment` | — |
| Manage webhooks via API | `settings-webhook-via-api` | — |
| Consultations and its items | `consultations` | — |
| Patients and clients | `patients-clients` | — |

Los permisos se gestionan por **plantilla** (hay que pedírsela a soporte de
Provet para la plantilla de integración); sin plantilla, la integración hereda
los del grupo **Users**. La gestión manual está en vías de retirarse.

---

## 8. Lo que estas guías NO resuelven

- **Por qué las NC `#6` (+125.00) y `#12` (+158.28) son positivas** contra
  facturas positivas. Contradice la convención documentada.
- **El `4.45`/`8.90` embebido** de `row #48`/`#112`/`#113`. Candidato:
  `expose_consultation_item`.
- **Nada del lado de Siigo.** La forma real del `stamp` con CUFE sigue sin
  verse.
- **Si el tenant demo representa a la clínica.** No lo hace: US, 2021, IVA
  12.4%. La pregunta a la dueña sigue abierta y sigue siendo barata: *¿cómo
  registran una devolución o una corrección de factura ya cerrada en Provet?*
