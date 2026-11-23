# Evidencia observada de las APIs — Siigo Nube y Provet Cloud

> **Regla de uso para cualquier agente que lea esto.** Este documento clasifica lo
> que el proyecto cree saber de Siigo y Provet en tres estados, y **hay dos clases
> de evidencia con reglas distintas**:
>
> **Clase A — contratos de API.** Formas de request y response, códigos de error.
> Son estables durante años. Aquí **OBSERVADO gana siempre** a la documentación
> oficial.
>
> **Clase A′ — SEMÁNTICA (enmienda del 2026-09-16, ver más abajo por qué).**
> Enums, convenciones de signo, ciclos de vida, significado de un campo. Aquí
> **gana la DOCUMENTACIÓN**, salvo medición contra datos **reales de la
> clínica**. Una medición contra el tenant sandbox **no basta** para fijar
> semántica.
>
> **Por qué existe A′.** La regla original ("observado gana siempre") se aplicó
> durante once sesiones contra la demo US de Provet de 2021 (ver
> `docs/PROJECT_STATE.md → ### El tenant medido NO es el de la clínica`: IVA 12.4%,
> `TEST CLIENT`, Colorado Springs). "Observado" pasó a significar "lo que
> alguien tecleó a mano hace cinco años", y esa regla **desincentivaba
> activamente volver a leer la doc**. Coste medido: §2.1(e) y §2.8(f) de este
> mismo documento quedaron falsificados, y el pendiente de permisos se pidió
> mal. Ver `docs/apis/API_PROVET_CLOUD_GUIAS.md`.
>
> El shape sigue siendo territorio de la medición: la doc omite campos, miente
> sobre nulabilidad y no dice qué llega de verdad. Eso no cambia.
>
> **Clase B — límites de plataforma.** Timeouts, tamaños de página, cuotas,
> retención, planes. **Caducan.** Aquí OBSERVADO gana **solo dentro de su ventana
> de vigencia**; pasada esa fecha se reverifica contra la doc antes de usarlo para
> decidir nada.
>
> Esta distinción existe porque no tenerla ya costó un hallazgo ALTO: §3.1 declaraba
> un límite de Vercel de 2025 como OBSERVADO, ese dato ganaba a la documentación por
> la regla anterior, y todo el diagnóstico del presupuesto de ejecución de la emisión
> se construyó sobre un número caducado.
>
> **Estados:** **OBSERVADO** (capturado de una llamada real) · **DOCUMENTADO**
> (viene de la doc oficial y nadie lo ha visto en una respuesta — hipótesis, no
> contrato) · **SIN EVIDENCIA** (afirmado en el código sin nada que lo respalde).
>
> Si escribes código contra algo **DOCUMENTADO**, dilo explícitamente en el
> comentario del código y en tu reporte de sesión.
>
> **Última actualización:** 2026-09-16 (sesión 11).
> **Cambios de esta revisión — lectura completa de las guías de Provet:** se
> añade la **clase A′** (semántica) arriba · **§2.1(e) FALSIFICADA** por
> medición propia · **§2.8(f) FALSIFICADA** por la doc: el estado 99 sí existe
> y sí es "Voided" · §2.9 matizada (existen sub-recursos por tipo de ítem) ·
> §2.11 ampliada con las **claves exactas** de los permisos que faltan ·
> §2.12 matizada (`mark_sent`/`external_sent` sí existe en `/consultation/`) ·
> §2.13 nueva (notas crédito: endpoints nativos y convención de signo).
>
> **Cambios de la revisión anterior (2026-09-15, sesión 8):** §1.12 nueva —
> cierra N25 (cap de `observations` en nota crédito) con evidencia del portal de
> ayuda al cliente de Siigo, fuente distinta de la doc de API ya citada en
> H-5/§1.8. Pendiente de confirmación empírica en P-2.
>
> **Cambios de la revisión anterior (2026-09-10):** §3.1 corregida y reclasificada
> (era el dato caducado que originó N11) · §1.8 pasa de "sin verificar" a
> DOCUMENTADO con la tabla oficial · §1.9 pasa de SIN EVIDENCIA a DOCUMENTADO ·
> §2.3 y §2.4 ampliadas · §2.6 nueva.

**Documentos hermanos, en la raíz del repo:** `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md`,
`docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md` y **`docs/apis/API_PROVET_CLOUD_GUIAS.md`**
(nuevo, 2026-09-16). Los dos primeros contienen la doc oficial capturada endpoint
por endpoint (esquema OpenAPI); el tercero captura las **guías de uso** de
`developers.provetcloud.com`, donde viven los enums de negocio, las convenciones y
los flujos. **Este documento no los duplica**: cuando algo está resuelto allí, aquí
queda un puntero y el estado de verificación, nada más.

> **No confundir** `docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md` (OpenAPI: endpoints y
> tipos) con `docs/apis/API_PROVET_CLOUD_GUIAS.md` (guías: enums, convenciones, flujos).
> Nombres parecidos, contenidos complementarios. El segundo existe porque el
> primero capturó solo la mitad que menos ayudaba, y eso costó once sesiones.

---

## 1. Siigo Nube

### 1.1 OBSERVADO (clase A) — Respuesta de `POST /v1/invoices` en factura SIN timbrar

La clave `stamp` **no llega**. No llega como `null`: la clave está **ausente** del objeto.

Claves raíz presentes en la respuesta:

```
balance, cost_center, customer, date, document, id, items, mail, metadata,
name, number, observations, payments, prefix, public_url, seller, total
```

**Implicación en el código:** `siigoInvoiceRawResponseSchema` (`src/schemas/siigo.ts`)
usa `.nullish()` en `stamp` y sus campos internos. `.optional()` habría bastado para
el caso observado; `.nullable()` solo habría fallado. Se eligió `.nullish()` porque un
rechazo aquí ocurre **después** de un POST exitoso, y `POST /api/invoices` clasifica un
fallo de validación post-emisión como ambiguo, fijando el claim en `unknown` y
bloqueando una consulta cuya factura sí existe.

### 1.2 OBSERVADO (clase A) — El sandbox SÍ tiene tipos de documento electrónicos

**Versiones anteriores de este documento afirmaban que todos los tipos del sandbox eran
`NoElectronic`. Era falso.** Medido con `GET /v1/document-types` (2026-09-06):

```
FV:  72 ElectronicInvoice · 1 ContingencyInvoice · 1 ExportInvoice · 191 NoElectronic
NC:  19 ElectronicCreditNote · 37 NoElectronic
```

74 tipos electrónicos de FV y 19 de NC, la mayoría con `active: true`.

**Lo que sigue siendo cierto:** un `POST` con `stamp.send: true` devolvió en su momento:

```json
{
  "Code": "document_settings",
  "Message": "The send cannot be used, you must verify the document settings",
  "Params": ["stamp.send"]
}
```

**Lo que NO se ha determinado:** si ese error vino de apuntar a un tipo `NoElectronic`
o de un problema de permisos.

El sandbox de Siigo es **compartido / multi-tenant**: `GET /v1/document-types` devuelve
el catálogo global, con tipos de otras empresas (se ven nombres como "Nota Credito
Saludtools", "PRUEBA SANTIAGO NOTA CREDITO"). Que un tipo electrónico exista y esté
activo **no prueba que esta cuenta pueda emitir con él**.

**Candidato sospechoso:** `id=30640, code=312, "prueba fac elec",
electronic_type: NoElectronic, active: true`. El nombre sugiere configuración propia de
pruebas. Si es el `documentTypeId` mapeado en `catalog_mapping`, el error
`document_settings` se explica solo y **el sandbox nunca estuvo bloqueado**.

**Pendiente:** determinar cuál de los 74 pertenece a esta cuenta. Vía más limpia: entrar
a Siigo Nube por web con las credenciales de sandbox y mirar el catálogo de la propia
empresa, sin el ruido de otros tenants. **No cambiar el `documentTypeId` a uno de la
lista global** — emitir contra el tipo de otro tenant gastaría su consecutivo.

### 1.3 NO VERIFICADO (clase A) — Forma de un `stamp` poblado con CUFE

**Nadie en este proyecto ha visto jamás un `stamp` con CUFE.** Los campos `cufe`,
`cude`, `status`, `observations` y `errors` están modelados **según la documentación**,
no según una respuesta inspeccionada.

Riesgo concreto: si Siigo nombra esos campos de otra forma en producción, el
`.transform()` de `siigoInvoiceResponseSchema` devuelve `cufe: ""` y `status: "Draft"`
para una factura realmente aceptada — **sin lanzar y sin avisar**. La UI mostraría
"Borrador" para un documento timbrado ante la DIAN.

**Contrato de tolerancia que aplica aquí, y que es una decisión de diseño cerrada:**
el esquema tolera campos extra (`.passthrough()`), la lógica **nunca** tolera campos
ausentes. Un `transform` con defaults sobre un `stamp` incompleto está **prohibido**.
Si el campo no está, se lanza. El día que llegue la credencial real: o funciona, o
grita. Nunca miente.

Condiciones para verificarlo: credenciales de producción + `documentTypeId` **60345**
(FV-3, confirmado en la cuenta Siigo real; verificado que **no existe** en el catálogo
del sandbox). **Posible atajo:** si alguno de los 74 tipos electrónicos del sandbox
resulta ser de esta cuenta (ver §1.2), podría verificarse sin esperar a producción.

**Tarea pendiente:** en la primera emisión real, capturar el JSON crudo y actualizar
esta sección.

### 1.4 OBSERVADO (clase A) — El endpoint de listado no devuelve `stamp`

`GET /v1/invoices` (listado) **no incluye el bloque `stamp`**. Además, `observations`
llega como **nullable**: `src/services/invoiceReconciliation.ts:46` ya lo modela como
`z.string().nullable().optional()`.

Esto es precedente de que Siigo **sí envía `null`** en al menos un endpoint.

**Añadido 2026-09-10, DOCUMENTADO:** los parámetros `created_start` y `created_end` de
ese listado son `date-time` RFC3339. Se acepta `yyyy-MM-dd`, pero **una fecha sin hora
se interpreta como `T00:00:00`**, así que una factura creada hoy a las 10:00 queda fuera
de `created_end = hoy`. Es la causa de N17. Verificar en vivo si `metadata.created`
viene en COT o en UTC.

### 1.5 OBSERVADO (clase A) — HTTP 500 no determinista, ~10% de las emisiones

El sandbox devuelve HTTP 500 en aproximadamente **1 de cada 10** emisiones, de forma no
determinista.

Dos consecuencias medidas:
- Es necesario **reconciliar antes de reintentar**
  (`src/services/invoiceReconciliation.ts`): consultar si el documento existe usando un
  marcador en `observations`, y reintentar solo si se confirma su ausencia.
- Tras un 500, **la `Idempotency-Key` queda consumida permanentemente**. Un reintento
  debe generar una clave nueva; reusarla falla.

**Aplica igual a `POST /v1/credit-notes`**, que está en la misma lista de idempotencia.
Hoy esa ruta no tiene claim ni reconciliación (N13). **Anular por duplicado ante la DIAN
es peor que emitir por duplicado.**

### 1.6 OBSERVADO (clase A) — El sandbox es compartido / multi-tenant

Se ven datos de otras empresas. No asumir que los catálogos, consecutivos o documentos
listados pertenecen a esta clínica.

### 1.7 OBSERVADO (clase A) — Patrón correcto de IVA

`items.taxed_price` junto con `items.taxes` (con los ids del producto mapeado) es el
patrón correcto. Siigo deriva la base gravable sin inflar el total.

`siigoInvoiceItemSchema` impone una regla **XOR**: exactamente uno de `price` o
`taxed_price`, nunca ambos, nunca ninguno.

**Añadido 2026-09-10, DOCUMENTADO — colisión no resuelta.** El error
`invalid_total_payments` documenta el algoritmo que Siigo aplica:

```
ValorBase = Redondear(Cantidad × ValorUnitario − Descuento, 2)
IVA       = Redondear(ValorBase × %IVA / 100, 2)
TotalItem = Redondear(ValorBase + IVA, 2)
```

Provet entrega `sum_total` ya calculado (§2.1) y Siigo **recalcula desde `quantity` y
`price`**. Ambas reglas son correctas por separado y **pueden discrepar por redondeo**.
Nada en el código reconcilia las dos antes del POST. Se manifestará en la primera línea
con descuento o con un IVA que no redondee limpio, y el síntoma será
`invalid_total_payments` — que la capa de traducción presenta como un problema de datos
del cliente, mandando a la recepcionista a corregir un NIT que está bien.

### 1.8 DOCUMENTADO (clase A) — Nota crédito: el contrato ya no es desconocido

**Cambio de estado respecto a la revisión anterior.** Este bloque decía "sin verificar".
La documentación oficial se recuperó completa y está en
`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md`: tabla de campos, ejemplo cURL y respuesta 201.

Lo que eso reveló: **el mapper actual está construido contra un contrato inventado**
(hallazgo N8, CRÍTICO). Resumen de las divergencias, para que ninguna sesión futura
las reintroduzca:

| Campo | Doc oficial | Qué hace el código hoy |
|---|---|---|
| `invoice` | string, **GUID de la factura**; obligatorio si es electrónica | No existe; envía `base_document: {id, cufe}` |
| `date` | **Obligatorio** | Ausente del payload |
| `reason` | **entero 1-6**, motivo DIAN | `z.enum([...])` de strings |
| `items.price` | Obligatorio, **positivo** | Negado |
| `payments.value` | Obligatorio, **positivo** | Negado |
| `total` | **No es campo de request** | Se envía en la raíz |
| `customer`, `seller` | Solo si la factura NO existe en Siigo Nube | Se envían siempre |
| **Respuesta 201** | `cufe`, `cude`, `status` **bajo `stamp`** | Los espera en la raíz |

`reason: 2` = *Anulación de factura electrónica* es el único que corresponde al flujo
real de esta app.

**Contradicción interna de la doc, sin resolver:** la tabla de campos lista los motivos
`1,2,3,4,6,7`; el esquema del request declara `Value in: 1|2|3|4|5|6`. No coinciden.
Se resuelve con un POST real usando `reason: 7`.

**Sigue NO VERIFICADO:** la forma real del 201 y la restricción de año fiscal. Aplica el
contrato de tolerancia de §1.3.

**`stamp.send` debe ser `true` siempre en notas crédito**, por Resolución DIAN 000042.
Esto es una excepción a la regla de sandbox de `.claude/CLAUDE.md §Domain laws`, que no la menciona.

**Precondición legal, DOCUMENTADO:** el error `invalid_document` establece que si el
comprobante tiene marcación electrónica, **debe haberse enviado a la DIAN para poder
aplicarle nota crédito**. No es falta de datos: es una condición del flujo.

### 1.9 DOCUMENTADO (clase A) — El saneado de comillas, resuelto sin experimento

**Cambio de estado: era SIN EVIDENCIA.** El catálogo de errores lo responde:

- `invalid_code`: regex `^[^'\s]+$` → el **código** no admite comilla simple ni espacios.
- `invalid_description` / `invalid_name`: el conjunto permitido **excluye `'`** pero
  **incluye `"`**.

Conclusión: la comilla simple sí se rechaza; la doble parece admitida. `sanitizeText()`
es **sobre-restrictivo pero seguro**, y la justificación escrita en el código ("Siigo
rechaza comillas") es **imprecisa, no falsa**. No hay que aflojarlo.

**La inconsistencia sí es un bug:** las líneas de factura sanean, las de nota crédito
(`src/mappers/creditNote.ts:44`) no.

### 1.10 DOCUMENTADO (clase A) — Ambigüedades de la doc y la decisión tomada

La doc de Siigo se contradice a sí misma en dos puntos. **En ambos se elige
deliberadamente el límite más restrictivo, porque la fuente es ambigua, no porque sea
el único valor posible.** Registrado aquí para que nadie lo lea como arbitrario:

| Punto | Contradicción | Decisión |
|---|---|---|
| Longitud de `Idempotency-Key` | La sección de Idempotencia dice **30**; el error `invalid_idempotency-key` dice **32** | **30** |
| Fecha de la factura | La tabla dice que no puede ser anterior a hoy; `invalid_date` habla de un margen de **±10 días** y a renglón seguido repite que no se admite fecha anterior a hoy | **Hoy en `America/Bogota`** |

**`Partner-Id`, DOCUMENTADO:** entre 3 y 100 caracteres **alfanuméricos**, sin espacios
ni caracteres especiales. El guion **es** carácter especial (N1).

### 1.11 DOCUMENTADO (clase A) — Errores que la capa de traducción no conoce

Faltan en la tabla de `docs/proyecto/PROJECT_REQUIREMENTS.md §3` y la recepción no puede
diagnosticarlos hoy:

- `invalid_dian_resolution` — resolución agotada por rango de fecha o consecutivo.
  **Parada dura en producción.**
- `customer_settings` — el tercero debe tener **contactos creados** en Siigo o la
  creación del documento falla.
- `blocked_transactions` — bloqueo por fecha configurado en Siigo Nube.

**Riesgo operativo, DOCUMENTADO:** Siigo bloquea temporalmente el usuario API si durante
7 días la proporción de errores supera el **80%** de las peticiones. Con el sandbox
devolviendo 500 en ~10% y sesiones largas de scripts de prueba, es alcanzable.

### 1.12 DOCUMENTADO (clase A) — Nota crédito: límite de `observations`, fuente distinta de la doc de API

**No es el mismo hallazgo que H-5, ni la misma fuente.** El límite de `observations`
de **factura** (500 → 4.000 caracteres, ya corregido en H-5) sale de
`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` §3.1 — la doc de API para desarrolladores
(`developers.siigo.com`). Para **nota crédito**, esa misma doc de API (§4.1, tabla
de campos) no da un número: solo dice "Comentarios adicionales", sin cifra.

El número sí existe, pero en una fuente **distinta y no capturada hasta ahora en el
repo**: el **portal de ayuda al cliente** de Siigo (manuales de uso de la interfaz
web — `siigonube.portaldeclientes.siigo.com`, `posweb.portaldeclientes.siigo.com`
—, no documentación de API para integradores). Cinco páginas independientes de ese
portal (nota crédito sin referencia, con cargos y descuentos, con orden de compra y
entrega, en POS, y la nota débito hermana) repiten el mismo texto literal:
*"Observaciones: puedes incluir comentarios adicionales... Es posible ingresar
máximo 500 caracteres."*

**Conclusión:** el cap de 500 que ya tenía `creditNote.ts`
(`siigoCreditNoteSchema.observations: z.string().max(500)`) coincide con esta
fuente. No se tocó código — no hay nada que corregir.

**Sigue siendo más débil que OBSERVADO, y más débil que la doc de API citada en
H-5.** Es documentación oficial de Siigo, pero del manual de la interfaz web, no de
la API — el formulario y el endpoint podrían divergir; no hay garantía de que
compartan la misma validación de backend. Un POST real con más de 500 caracteres en
`observations` de nota crédito (dentro de **P-2**, cuando haya credenciales de
producción) es lo único que lo sube a OBSERVADO. Hasta entonces, DOCUMENTADO con
esta salvedad explícita, y **pendiente de confirmación empírica**.


### 1.13 OBSERVADO (clase A) — Forma real de `GET /v1/invoices/{id}` en PRODUCCIÓN (medición T12, 2026-10-06)

Medición de solo lectura con `scripts/medir-t12.ts` contra `api.siigo.com` (5 peticiones: 1 `POST /auth`,
1 listado de 90 días con 100 facturas y 3 detalles; 0 respuestas 429). **Ninguna de las 100 facturas lleva la marca
`FEV:`**: no son de la app (la app nunca ha emitido en producción), así que se midieron facturas de la propia
cuenta. Qué es y qué no es extrapolable:

- **OBSERVADO en las 3 (todas `stamp.status = Accepted`, con `cufe`):** claves raíz `balance, customer, date,
  document, id, items, mail, metadata, name, number, observations, payments, prefix, public_url, seller, stamp,
  total`. Cada ítem: `code, description, id, price, quantity, taxes[], total`; cada impuesto: `id, name, percentage,
  type, value`.
- **Ausentes en todos los ítems:** `taxed_price`, `discount`, `taxes[].base_value` y `currency`.
- **`price` es NETO:** en los ítems con IVA 5 % y 19 % el `total` del ítem cuadra con
  `round2(cantidad × price + IVA)` (2 de 3 ítems comprobables en la factura de 3 líneas; 1 de 1 en las otras). No pude
  comprobar `base_value` porque no viene.
- **Σ(ítems) − `total` = 0 centavos en las 3.**
- **Ids de IVA vistos (catálogo de esta cuenta):** `18969` = 0 %, `6836` = 5 %, `6835` = 19 %. Documento
  `document.id = 60345`, prefijo `PHV`.
- **`payments` vino VACÍO en las 3** (`balance` presente), por lo que Σ(pagos) = 0 y el cuadre
  «Σ(ítems) = Σ(pagos) = total» salió NO. **No se puede extrapolar a facturas de la app**: estas no las emitió la
  app y no sé si se emitieron a crédito o si el `GET` omite los pagos. `src/mappers/creditNoteFromSiigo.ts` exige
  `payments.min(1)`: si el `GET` de una factura de la app también viniera sin pagos, la anulación total fallaría
  cerrada (nunca emitiría una NC incorrecta, pero bloquearía la anulación).
- **Sin explicar:** 1 ítem de la factura de 3 líneas no fue comprobable por el script (no imprime importes).
- **Pendiente para subir a OBSERVADO lo de la app:** repetir la medición sobre una factura emitida por la app con
  pagos (primer emisión real, o sandbox cuando Siigo devuelva el acceso) y comprobar `payments`.

### 1.14 OBSERVADO (clase A) — Bloque `customer` de la factura: un tercero existente ignora el cuerpo; catálogos 404 (T9, 2026-10-07)

Dos mediciones de Jean, insumo de la microtarea 9.2 de `docs/AUDIT_REPORT.md` §11.3.

**a) Producción, solo lectura (`scripts/medir-t9.ts`, `api.siigo.com`):**
- `GET /v1/id-types`, `GET /v1/fiscal-responsibilities` y `GET /v1/cities` → **HTTP 404**. El origen
  [TER] de `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` (MCP de terceros) era falso para esta cuenta: no hay catálogos de
  Siigo para ciudades, responsabilidades ni tipos de documento; la app usa listas propias.
- El tercero de consumidor final `222222222222` (12 caracteres) **existe**: claves raíz `active, address,
  branch_office, check_digit, contacts, fiscal_responsibilities, id, id_type, identification, metadata, name,
  person_type, type, vat_responsible`; `id_type` llega como **objeto `{code, name}`** (en el `POST` es texto);
  `check_digit` de 1 carácter; `address.city` objeto **sin claves**; 1 responsabilidad fiscal; 1 contacto.
- Segunda ejecución (`01:02:54Z`): dos identificaciones de 9 y 10 caracteres → `HTTP 200` con **0 coincidencias**
  (no existen en Siigo). La primera ejecución usó los marcadores `CC1`/`CC2` y no cuenta.
- Provet: 2 ids pedidos, **0 devueltos** ⇒ en esta ejecución no se midió nada de Provet (los ids no existen en
  la cuenta consultada). Lo único medido de Provet es la primera ejecución contra el sandbox 9174 (5 clientes,
  `customer_type` = 0 en todos, 0 con `organization_name`/`id_number`/`vat_number`, 5/5 con `city` y
  `street_address`).

- **Dónde guarda Provet la cédula** (`scripts/buscar-cedula-provet.ts`, sandbox `awstest.provetcloud.com`,
  2026-10-07T02:36Z, los 11 clientes del sandbox): `id_number` con valor en **1/11** (solo dígitos, 11 caracteres;
  cliente id 7), `vat_number` 0/11, `organization_name` 0/11, `customer_type` 11/11. **Ningún otro campo** tiene
  forma de documento salvo `zip_code` (7/11, código postal). Campos de texto libre sin revisar por dentro:
  `critical_notes` 6/11, `remarks` 1/11 (el script solo mira si el campo **entero** parece un documento). Conclusión:
  la app lee el campo correcto; en el sandbox casi ningún cliente tiene la cédula cargada. Producción: sin medir.

Salida de la segunda ejecución, sin editar salvo la codificación (la consola de Windows mostró el UTF-8 como CP850;
se re-decodificó, no se cambió ningún dato):

```
==============================================================================
T9 — cliente DIAN: Siigo y Provet (solo lectura) · 2026-10-07T01:02:54.260Z
==============================================================================
Siigo: api.siigo.com

## Siigo — catálogos [TER]

### /v1/id-types: HTTP 404
  (sin cuerpo utilizable)

### /v1/fiscal-responsibilities: HTTP 404
  (sin cuerpo utilizable)

### /v1/cities: HTTP 404
  (sin cuerpo utilizable)

## Siigo — terceros existentes

### Tercero 1 (identificación de 9 caracteres): HTTP 200
Coincidencias: 0 → el tercero NO existe en Siigo

### Tercero 2 (identificación de 10 caracteres): HTTP 200
Coincidencias: 0 → el tercero NO existe en Siigo

### Tercero 3 (identificación de 12 caracteres): HTTP 200
Coincidencias: 1
Claves raíz: active, address, branch_office, check_digit, contacts, fiscal_responsibilities, id, id_type, identification, metadata, name, person_type, type, vat_responsible
  id_type                    object
  check_digit                string
  person_type                string
  address                    object
  address.city               object
  fiscal_responsibilities    array
  id_type claves: code, name
  check_digit longitud: 1
  address.city claves: 
  fiscal_responsibilities: 1 elemento(s)
  contacts: 1 elemento(s)

## Provet — clientes

### Clientes de Provet: HTTP 200
Pedidos: 2 · devueltos: 0
customer_type: (sin filas)
  organization_name    con valor: 0/0
  city                 con valor: 0/0
  street_address       con valor: 0/0
  id_number            con valor: 0/0
  vat_number           con valor: 0/0

## Consumo
Peticiones HTTP: 9 · 429 recibidos: 0

==============================================================================
```

**b) Sandbox, escritura (`scripts/probar-t9-sandbox.ts`, `stamp.send:false`, `mail.send:false`, datos inventados,
sandbox compartido §1.6):**

| Caso | Cuerpo `customer` | Resultado |
|---|---|---|
| A | tercero nuevo **sin** `address` ni `fiscal_responsibilities` | **no reportado** |
| B | tercero nuevo **con** `address.city {Co, 11, 11001}` + `R-99-PN` | 200/201 y tercero creado (**deducido**: el script solo corre C en ese caso) |
| C | el tercero de B con otro `name`, otra dirección y otra ciudad `{Co, 05, 05001}` (factura distinta para no dar 409) | **HTTP 201**; el tercero **no cambia** |

Conclusión: **un tercero existente ignora todo el bloque `customer`** salvo lo que lo identifica
(`identification` + `branch_office`); `name`, `address`, `city` y `fiscal_responsibilities` solo sirven al crearlo.
Rama X de `AUDIT_REPORT.md` §11.2-F. `country_code: "Co"` fue aceptado en B (la doc escribe `"CO"`; no se probó si
alguno se rechaza).

**Pendiente:**
- Pegar la salida cruda de `probar-t9-sandbox.ts` (la de `medir-t9.ts` está arriba; la primera ejecución, con
  `CC1`/`CC2` y el sandbox de Provet, no se conserva).
- Caso A: ¿falla o crea un tercero incompleto sin dirección? Sin dato.
- **ABIERTO, marcado el 2026-11-20 — caso B nunca visto en bruto.** Jean no tiene sandbox de Siigo y la app **aún no ha facturado
  nada en producción**: que una factura con un tercero **nuevo** (con `address.city` + `fiscal_responsibilities`) lo cree está solo
  **deducido** (ver arriba), no medido ni en sandbox ni en producción. Volver a esto si la primera factura a un cliente nuevo falla,
  o antes si se consigue sandbox: `scripts/probar-t9-sandbox.ts` (`.env.sandbox`, usuario `@siigoapi.com`, `SIIGO_SANDBOX_MODE=true`).
- Ciudad de la clínica: Barranquilla = DIVIPOLA del DANE **`08001`** (departamento Atlántico `08`), verificado contra
  el DANE. Que Siigo acepte `{Co, 08, 08001}` **no está observado** (solo es coherente con los ejemplos `11/11001` y
  `05/05001` de la doc). Se sube a OBSERVADO con la primera factura a un tercero nuevo con esa ciudad.

---

### 1.15 DOCUMENTADO (clase A) — Contrato vigente de Siigo: `Partner-Id`, límites y pagos (leído 2026-10-07)

Insumo de la microtarea 10.1 de `docs/AUDIT_REPORT.md` §12. **Nada de esto es OBSERVADO**: es lo que dice la documentación el 2026-10-07 y ninguna llamada real lo ha confirmado. `developers.siigo.com` bloqueó el proxy de la sesión (`EGRESS_BLOCKED`); se leyó por un lector web externo. Detalle y tablas en `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` §1.1, §1.2 y §1.4 (aquí solo punteros y estado).

| Hecho | Fuente | Estado |
|---|---|---|
| `Partner-Id` también va en `POST /auth` (la página de Autenticación lo declara; su `curl` no lo lleva) | `developers.siigo.com/docs/siigoapi/autenticacion/autenticacion` | [DOC] 2026-10-07; efecto de omitirlo en `/auth`: sin medir |
| El valor es el nombre del software en camelCase, igual para todas las empresas; no es una credencial ni lo emite Siigo (corrige `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` §1.1) | Portal de clientes de Siigo, «Campo obligatorio para Siigo API Partner-id» (URL exacta no registrada) | [DOC, manual] 2026-10-07 |
| Sandbox: 10 peticiones/min; producción: 100/min por empresa; HTTP 429 `requests_limit`; retirada exponencial recomendada | `developers.siigo.com/docs/siigoapi/manejo-de-errores/`, `…/codigos-de-estado-http/` | [DOC] 2026-10-07; 0 × 429 capturados |
| `Retry-After` en el 429 | — | **No documentado / no hay información confiable** |
| `payments[]` admite varios medios; solo uno con `due_date`; Σ pagos = total | `developers.siigo.com/docs/siigoapi/invoice/1-create-invoice` | [DOC] 2026-10-07; sin emisión mixta observada |

Vigencia: clase A (contrato); reverificar si Siigo cambia la doc o aparece un 429 real.

### 1.16 OBSERVADO en sandbox (clase A) — Redondeo de línea de Siigo: el total = `taxed_price` (T10, 2026-10-12)

Insumo de la microtarea 10.16 de `docs/AUDIT_REPORT.md` §12.3 (rama R1/R2/R3 de §12.2-F.3). **Nada medido todavía:**
la sesión que escribió la sonda no tenía credenciales de Siigo (ni `.env.local` ni `SIIGO_*`), así que no hizo
ninguna petición. Mientras no corra, la rama es **R3** y B8 sigue abierto.

**Sonda:** `scripts/probar-t10-redondeo.ts`, solo sandbox (guarda `SIIGO_SANDBOX_MODE=true` + usuario
`@siigoapi.com`), `stamp.send: false`, `mail.send: false`, cupo autorizado por Jean el 2026-10-07 impuesto en código
(≤ 1 `/auth` + 4 POST + 4 GET, sin reintentos ni GET de catálogos; los ids van por argumentos). Probada contra un
`fetch` simulado: respeta el cupo y no imprime token ni datos del tercero.

```
npx tsx --env-file=.env.sandbox scripts/probar-t10-redondeo.ts --document-type=<id> --seller=<id> \
  --payment-type=<id> --product=<código> --tax19=<id IVA 19 %> --tax5=<id IVA 5 %> > prueba-t10.txt
```

| Caso | Línea enviada (`quantity: 1`) | `payments` | Fórmula §1.7 predice |
|---|---|---|---|
| A1 | `taxed_price` 35.000, IVA 19 % (lo que hace la app) | 35.000 | 34.999,99 ⇒ `invalid_total_payments` |
| A2 | `price` 29.411,764706, IVA 19 % | 35.000 | 34.999,99 (si Siigo calcula el IVA sobre la base sin redondear: 35.000,00) |
| B1 | `taxed_price` 58.000, IVA 5 % | 58.000 | 58.000,01 ⇒ `invalid_total_payments` |
| B2 | `price` 55.238,095238, IVA 5 % | 58.000 | 58.000,01 (sin redondear la base: 58.000,00) |

Lectura (la imprime el script): **R1** = A1 y B1 cuadran ⇒ la app no cambia y B8 se cierra. **R2** = A1 o B1 no
cuadra ⇒ 10.17: si A2 y B2 cuadran, enviar `price` neto de 6 decimales; si no, tolerancia de ±1 centavo por línea
frente a Provet (decisión 4a de Jean). **R3** = sin dato concluyente.

**Ejecución 1 (Jean, 2026-10-12T15:12Z) — sin dato de redondeo [OBS]:** `--document-type=27860 --seller=10929
--payment-type=8147 --product=AUTO10439 --tax19=1270 --tax5=1271`. Los 4 POST → **HTTP 400
`already_exists: The number already exists: -1 [number]`**; 5/9 peticiones, sin `id` en ninguna respuesta (sin GET).
Lectura: el tipo de documento 27860 del sandbox compartido tiene el consecutivo roto (número −1); el error es del
comprobante, **no** del importe ⇒ A1–B2 INDETERMINADO, rama sigue **R3**.

**Hallazgo colateral:** `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md:1171` trata `already_exists` como prueba de que el documento
**sí** existe. Aquí `already_exists` llegó sin documento creado (el `number` −1 es del comprobante). Si un comprobante
de producción se desconfigura así, la app tomaría el 400 como «ya creado». Revisar en 10.21 / §H.

**Ejecución 2 (Jean, 2026-10-12T15:17Z, autorizada tras la 1) — RESULTADO [OBS]:** `--document-type=26562`, resto
igual. 9/9 peticiones, 0 respuestas ≥ 400, 4 × HTTP 201 y 4 × GET 200 con los mismos importes:

| Caso | Enviado | Siigo guarda `price` | IVA | `total` | `payments`/`balance` |
|---|---|---|---|---|---|
| A1 | `taxed_price` 35.000, IVA 19 % (id 1270) | 29.411,764706 | 5.588,24 | **35.000** | 35.000 / 0 |
| A2 | `price` 29.411,764706, IVA 19 % | 29.411,764706 | 5.588,24 | **35.000** | 35.000 / 0 |
| B1 | `taxed_price` 58.000, IVA 5 % (id 1271) | 55.238,095238 | 2.761,90 | **58.000** | 58.000 / 0 |
| B2 | `price` 55.238,095238, IVA 5 % | 55.238,095238 | 2.761,90 | **58.000** | 58.000 / 0 |

Lectura:
- **Siigo convierte `taxed_price` en `price` neto con 6 decimales** (35.000 / 1,19 = 29.411,764706) y calcula el IVA
  sobre esa base **sin redondearla** (29.411,764706 × 19 % = 5.588,235 → 5.588,24); total = base redondeada + IVA =
  35.000,00. En la respuesta `taxed_price` vuelve `null`.
- **La fórmula documentada de §1.7/§3.1 (cada paso a 2 decimales) NO es la que aplica Siigo:** predecía 34.999,99 y
  58.000,01. `src/mappers/siigoRounding.ts` (10.15, borrado en 10.26) codificaba esa fórmula documentada, no la observada.
- ⇒ **Rama R1:** lo que la app envía hoy (`taxed_price` + `payments` = total de Provet) cuadra al centavo; enviar
  `price` neto de 6 decimales da lo mismo. B8 cerrado en sandbox.
- **No probado aquí:** el motor de producción (se asume igual al del sandbox; lo confirma la primera emisión real, P-1).
  Las 4 facturas quedan en el sandbox compartido sin timbrar (`stamp.send: false`). Cantidad, descuento y varias líneas:
  ver «Ejecución 3».

**Ejecución 3 — sonda ampliada `--ampliada` (Jean, 2026-10-12T19:39Z, microtarea 10.27) [OBS]:** `--document-type=26562`, mismos
ids. 6/7 peticiones, 1 respuesta ≥ 400, sin reintentos; facturas sin timbrar en el sandbox compartido.

| Caso | Enviado | Resultado de Siigo |
|---|---|---|
| C1 | `quantity` 3 × `taxed_price` 11.999, IVA 19 %; `payments` 35.997 | 201; `price` 10.083,193277, IVA 5.747,42, `total` **35.997** ✅ |
| C2 | `taxed_price` 35.000, **`discount` 10**, IVA 19 %; `payments` 31.500 | **400 `invalid_total_payments`: «The total invoice calculated is 34988.1»** |
| C3 | 2 líneas (35.000 al 19 % + 58.000 al 5 %), 1 pago de 93.000 | 201; líneas 35.000 y 58.000, `total` **93.000** ✅ |

Lectura:
- **C1 y C3 cuadran al centavo:** la cantidad > 1 y varias líneas no rompen el cuadre (`price` neto de 6 decimales, IVA por línea).
- **C2 revela cómo trata Siigo `discount`:** 34.988,10 = (35.000 / 1,19 − **10**) × 1,19. Es decir, el descuento es un **valor en
  pesos restado de la base neta ANTES del IVA** (no un porcentaje: como porcentaje daría 31.500,00). Un `discount` de 10 en
  `items[]` rebaja solo 11,90 del total, no 10 % del precio.
- **La app NO usa el campo `discount` de Siigo:** `provetToSiigo.ts` calcula `taxed_price = round2(unit_price × (1 + t) −
  discount / quantity)` (descuento de Provet restado del precio **con IVA**) y no envía `discount` (`discount: 0` solo en la
  línea de respaldo, interno). Por eso C2 no es un caso de la app y **B8 queda cerrado** para cantidad, varias líneas y
  descuento tal como la app lo envía. **Sin probar:** `taxed_price` ya descontado con descuento en la línea de la app (es
  `taxed_price` normal, cubierto por A1/B1/C1), y que el descuento de Provet esté **con IVA incluido** (supuesto del mapper).
- **Si algún día se enviara `discount` a Siigo**, es valor sobre base neta, no sobre el precio con IVA.

### 1.17 DOCUMENTADO (clase A) — Pagos: varios medios, crédito, `advance_payment` y recibos de caja (leído 2026-10-20)

Insumo de la fase P (`docs/AUDIT_REPORT.md` §17, `docs/DISENO_PAGOS.md` §1). **Nada OBSERVADO**: el contenedor no
tenía credenciales. `developers.siigo.com` no resuelve desde el proxy de la sesión; se leyó con un lector externo.

| Hecho | Fuente | Estado |
|---|---|---|
| `payments[]` admite varios medios; Σ `value` = Σ totales de ítem (`invalid_total_payments`) | `/invoice/1-create-invoice/`, `/manejo-de-errores/` | [DOC] (reconfirma §1.15) |
| Crear: «solo se permite un medio con vencimiento». Editar: «no puedes colocar más de una forma de pago cuando al menos una tenga vencimiento» | `/invoice/1-create-invoice/` vs `/invoice/2-update-invoice` | [DOC] **contradictorio** → P.0b S4 |
| `advance_payment` («Valor de anticipo o copago») exige la marca `advance_payment` del tipo FV (`/document-types`) y **no nombra ningún RC**; `invalid_amount` dice «mayor al subtotal», la tabla dice «no superar el total» | `/invoice/*`, `/catalog/6-ge-types-of-receipt/`, `/manejo-de-errores/` | [DOC] contradictorio; si cruza anticipos: **no lo sé** |
| Recibos de caja: `DebtPayment` (con `items[].due`) y `AdvancePayment` (sin `items`), `payment` singular; `Detailed` eliminado | `/voucher/1-create-voucher`, `/novedades/` | [DOC] |
| `GET /v1/vouchers`: filtros `name`, `created_*`, `updated_*`, `date_*`, `page`, `page_size`; **sin filtro por cliente ni tipo** | `/voucher/5-get-vouchers` | [DOC] |
| `GET /v1/vouchers/{id}`: `type` y `balance` («saldo del recibo») en la tabla; el ejemplo JSON no trae `balance` | `/voucher/4-get-voucher` | [DOC] parcial |
| Formas de pago: `type` = «Cartera, proveedor o cartera/proveedor» | `/catalog/7-get-payment-methods` | [DOC] — «Cartera/Proveedor» sirve en ambos lados; nada dice que falle en FV |
| Siigo Nube cruza anticipos en la factura («Formas de pago → Cruzar anticipo») y, según soporte, «solo al generar la factura» | `siigonube.portaldeclientes.siigo.com/cruzar-anticipos-en-factura-de-venta/` | [DOC, manual y soporte] |

Pendiente para OBSERVADO: P.0a (lectura en producción) y P.0b (sandbox, con permiso de Jean por corrida).
Vigencia: clase A; reverificar si Siigo cambia la doc.

### 1.18 OBSERVADO (clase A) — Anticipos en Siigo de producción (P2.0, 1.ª corrida, 2026-10-20T20:46Z)

`scripts/medir-anticipos-siigo.ts` contra `api.siigo.com`, corrido por Jean: 12 peticiones (1 `/auth` + 11 `GET`),
0 respuestas 429. 1 RC de anticipo conocido; la FV no se midió (ver Q4). Insumo de `docs/AUDIT_REPORT.md` §18.9.

| # | Observado | Consecuencia |
|---|---|---|
| Q1 | `/v1/payment-types?document_type=FV`: 10 formas. Entre ellas **`40987` «ANTICIPO DE CLIENTES», `type=Cartera`, `due_date=true`**; `40876` CAJA RECEPCION y `20691` CAJA GENERAL `CarteraProveedor` sin vencimiento; `40989` DATAFONO TRANSITORIO y `2928` Bancolombia `Cartera` sin vencimiento; `2927` Crédito, `9434`/`9435` Clientes Nacionales/Extranjero con vencimiento | Existe una forma de pago de anticipo usable en `payments[]` (rama A′ de §18.9). Por tener `due_date=true` exige `payments[].due_date` y solo puede ir **una** línea así por FV [DOC §1.17] |
| Q2 | FV: `28190` (código 2) y **`60345` (código 3, la FV-3 de la clínica)** electrónicas y activas; `12707` no electrónica inactiva. **`advance_payment=false` en las 3** | El campo `advance_payment` queda fuera sin cambiar la configuración de la FV |
| Q2 | RC: **`12706` código 1 «Recibo» (= `RC-1`)**, `61248` código 2 «OTROS RC», `61597` código 999 | `RC-1` es un recibo normal, no un documento POS aparte |
| Q2 | CC: 28 tipos; entre ellos **`49862` código 777 «Ajustes contables de cartera»**, `49495` código 16 «RC CLIENTES», `12728` código 1 «Ajustes contables» | Candidatos para el comprobante de cruce (K-A2/K-A8) |
| Q3 | El RC se encuentra con `GET /v1/vouchers?name=` (nombre tal cual). Detalle: `type=AdvancePayment`, `document.id=12706`, `payment` {id `40989` DATAFONO TRANSITORIO, value}, **`items[1].due {prefix, consecutive, quote, date}` + `items[].value`**, `metadata.created`. **`balance` AUSENTE** | H2 de §18.1 Q4 (RC invisible por ser POS) **descartada**. El RC lleva su propio vencimiento (lo que un CC necesita referenciar). **La API no da el saldo pendiente del RC**, contra la tabla de la doc |
| Q4 | `GET /v1/invoices?name=FV-3-<n>` → **400 `invalid_type: name`**: llegó el marcador, no un número real | No medido. El script ahora rechaza nombres mal formados |
| Q5 | `GET /v1/vouchers?customer_identification=…&page_size=25` → `total_results=8142`, 0/25 del cliente | **Parámetro ignorado** (igual que §2.14 de Provet). No hay listado por cliente |
| Q6 | `date_start=<7 días>` (formato `yyyy-MM-dd`) → **`total_results=8142`, igual que sin filtro**; 300 leídos, **300/300 `AdvancePayment`**, 0/300 con `balance`, 300/300 con `customer.identification`, 176 clientes distintos | Con ese formato `date_start` **parece ignorado** (2.ª corrida prueba 4 variantes). La clínica solo usa anticipos (ningún `DebtPayment` en 300). 8142 RC en total ⇒ el espejo inicial son ~82 páginas |

**2.ª corrida (2026-10-20T21:01Z, producción, corrida por Jean, registrada el 2026-10-26):** 19 peticiones, 0 × 429.
2 RC + 1 FV pasados por argumento.

| # | Observado | Consecuencia |
|---|---|---|
| Q3 | Los 2 RC: `AdvancePayment`, `document.id=12706`, forma `40989` DATAFONO TRANSITORIO, valores 1.090.900 y 1.155.700, fecha 2026-10-16. `items[].due` = **el propio RC** (`prefix=RC-1`, `consecutive` = número del RC, `quote=1`, `date` = fecha del RC, `value` = valor del RC). `balance` ausente. Ninguna clave de cruce | Confirmado: cada RC es su propio vencimiento en 28050501 |
| Q4 | La FV: `stamp.status=Accepted`, `document.id=60345`, **total 94.350 · `balance` 0 · `payments` vacío (0 líneas)**, `advance_payment` ausente; ninguna clave nombra un RC | El cruce hecho en Siigo Nube **no aparece en la API**. Los RC suman 2.246.600 frente a 94.350: o no son los que cruzó esa FV, o se usaron en parte. **No se puede concluir el emparejamiento** |
| Q5 | `customer_identification` en `/v1/vouchers`: `total_results=8144`, 0/25 del cliente | Ignorado (confirma la 1.ª corrida) |
| Q6 | `date_start` (dos formatos) → 8144 = sin filtro (**ignorado**). **`created_start` (dos formatos) → 346** en 7 días (≈ 49 RC/día). Página 1 sin filtro: 100/100 `AdvancePayment`, `metadata.created` en orden **descendente**, `date` sin orden, 0/100 con `balance` | **`created_start` sí filtra en `/v1/vouchers`.** Encontrar un RC tras una respuesta perdida cuesta 1–2 GET por día de ventana |
| Q7 | FV de los últimos 3 días: 121; leídas 100, todas tipo `60345`. **`payments` vacío en 100/100, `balance` 0 en 100/100; `40987` en 0/100** | **Hipótesis A′ de `AUDIT_REPORT.md` §18.9.2 refutada como descripción de lo que hace Siigo Nube:** «Cruzar anticipo» **no** guarda la forma `40987` en `payments`. La FV cruzada sale de la API sin ningún pago. Que una FV de la API con `40987` cruce el RC sigue **sin probar** (sandbox S4), y ahora con evidencia en contra |

3.ª corrida (2026-10-26, `--fv=FV-3-20035`): `POST /auth` → **401**. Credenciales de producción ausentes o cambiadas
en `.env.local`. Sin datos.

### 1.19 OBSERVADO (clase A) — `GET /v1/invoices`: filtros, forma del listado y cruce con Provet (F.0, 2026-10-20T21:26Z)

`scripts/medir-corte-app.ts` contra `api.siigo.com`, corrido por Jean: 1 `/auth` + 11 `GET`, 0 × 429. Insumo de
`docs/AUDIT_REPORT.md` §19 (fase F). Caso: FV-3-19861, hecha a mano en Siigo Nube para la consulta Provet #16471.

| # | Observado | Consecuencia |
|---|---|---|
| SG1 | `?name=FV-3-19861` → 1 resultado. Claves raíz del **listado**: `balance, customer, date, document, id, items, mail, metadata, name, number, observations, payments, prefix, public_url, seller, stamp, total`. `customer` = `{branch_office, id, identification}`. `date` = solo día (`2026-10-20`); `metadata.created` = `2026-10-20T15:55:38.22` **sin zona**; `observations` vacía | El listado trae lo necesario para casar (documento, total, fecha). **`stamp` aparece como clave del listado**, contra §1.4 (no se imprimió su contenido: §1.4 sigue vigente para el CUFE hasta medirlo) |
| SG1 | `metadata.created` 15:55:38 es **12 min después** de que la consulta terminó en Provet (15:43:38 −05:00). Si fuera UTC sería 10:55 COT, antes de que existiera la venta | **`metadata.created` está en hora de Colombia** (cierra la pregunta abierta de §1.4), sin offset en el texto |
| SG1 | Documento Siigo = documento Provet (`id_number`, 10 dígitos): **igual**. Total = `total_with_vat`: **igual**. `date` − `invoice_date` Provet = **0 días** | La regla de coincidencia de §19.2-B **habría detectado** este caso |
| SG2 | Sin filtro: `total_results = 19848`. `customer_identification=<doc>` → **4 resultados, 4/4 del cliente** | **En `/v1/invoices` el filtro por cliente SÍ funciona** (en `/v1/vouchers` se ignora, §1.18 Q5). La búsqueda en vivo por consulta cuesta 1 GET |
| SG2 | Página 1 sin filtro: primera `date` 2026-10-18, última 2026-10-20 | Orden **no** es por `date` descendente estricto. No se usa: los filtros sirven |
| SG3 | `date_start=D&date_end=D` (`yyyy-MM-dd`, mismo día) → **0**. `date_start=D` solo → 69, 69/69 dentro. `date_end=D` solo → 19779 = 19848 − 69: **excluye D**. `date_start=DT00:00:00Z&date_end=(D+1)T00:00:00Z` → 25/25. `created_start=D&created_end=D+1` (`yyyy-MM-dd` y RFC3339) → 25/25 | Los dos filtros funcionan. **El extremo final es exclusivo** (medianoche): siempre `*_end = día siguiente` (confirma la trampa de `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` §3.3) |
| SG4 | `created_start = hoy − 5 d`, `created_end = mañana` → **195 facturas**, 2 páginas de 100. Por día: 33, 40, 34, 19, 25, 44 | Índice de la cola = **2 GET por refresco**. ≈ 33 FV/día (Jean estimó ≈ 40) |

No medido: si `customer_identification` + `date_start` combinados filtran a la vez; contenido de `stamp` en el listado.

### 1.20 PENDIENTE (clase A) — Sonda S2: FV a crédito en sandbox y 1 recibo por el total (P4/A2 T10, 2026-11-16)

Insumo de `docs/PLAN_A2_FACTURA_CREDITO.md` §9 y `docs/AUDIT_REPORT.md` §20.7. **No medido.** 2026-11-16, corrida de Jean,
`--catalogos`: `POST /auth` → **401 `not_authorized` «Incorrect username or password»** con el usuario
`sandbox@siigoapi.com` (forma de las variables correcta). 0 peticiones más; nada creado. **Decisión de Jean
(2026-11-16, opción B):** no se piden credenciales nuevas; S2 deja de bloquear la activación y la reemplaza la primera
factura real supervisada por la contadora (`docs/PLAN_A2_FACTURA_CREDITO.md` §12, paso 5). Lo que S2 habría
detectado sin coste (un rechazo de contrato de Siigo) en producción es un 4xx sin documento; lo que no habría
detectado (cartera, cuenta contable, XML) solo lo ve la contadora en la cuenta real.

**Sonda:** `scripts/probar-p4-credito-sandbox.ts`. Guardas probadas en `src/test/probarP4CreditoSandbox.test.ts`
(contra un `fetch` simulado, con mutaciones que las rompen): `SIIGO_SANDBOX_MODE=true` + usuario `@siigoapi.com` +
base exacta `https://api.siigo.com` (el sandbox comparte host con producción: separa la credencial); `stamp.send:
false` y `mail.send: false`; cupo por modo en código; sin reintentos (un 5xx o un timeout en un POST se informa como
«puede existir»); `Idempotency-Key` nueva por POST de documento; fecha en `America/Bogota`. El payload de la FV pasa
`siigoInvoicePayloadSchema`.

| Modo | Peticiones | Qué mide |
|---|---|---|
| completa | 1 `/auth` + POST FV + GET FV + POST RC + GET FV + GET RC = **6** | FV 201 con la forma de crédito y `due_date` = fecha; forma de `payments[]` en el `GET` (¿trae `due_date`?); `balance` antes y después de **1** RC `DebtPayment` por el total; tiempo de cada POST |
| `--sin-recibo` | **3** | Igual sin RC: Jean lo hace a mano en Siigo Nube sandbox |
| `--verificar=<id FV>` | **2** | `balance` tras el recibo a mano, con veredicto |
| `--catalogos` | **4**, solo lectura | Formas de pago FV/RC (`due_date`) y tipos RC |

Línea única de `price` 10.000 neto + IVA 19 % ⇒ total 11.900 exacto (sin el redondeo de §1.16). La cuota del RC
(`items[].due.prefix`/`consecutive`) sale de `name` de la FV y debe coincidir con `prefix`/`number`; sin acuerdo no se
envía el RC.

```
npx tsx --env-file=.env.sandbox scripts/probar-p4-credito-sandbox.ts --catalogos > catalogos-p4.txt
npx tsx --env-file=.env.sandbox scripts/probar-p4-credito-sandbox.ts --document-type=<FV> --seller=<id> \
  --credit-payment-type=<forma con due_date=true> --product=<código> --tax19=<id IVA 19 %> \
  --voucher-document-type=<RC> --cash-payment-type=<forma SIN vencimiento> > prueba-p4.txt
```

Criterio (plan §9): FV 201 **y** `balance` 0 tras 1 recibo ⇒ verde. Si Siigo rechaza la FV o `balance` no baja a 0:
A2 no se activa y se vuelve a `AUDIT_REPORT.md` §20.8. Lo semántico (cartera, XML) lo confirma la contadora en la
primera factura real: el sandbox no es la cuenta de la clínica.

### 1.21 El número interno de Siigo Nube no sale por la API (clase A, 2026-11-17, Plan O · O8)

Medido por Jean con `scripts/medir-enlace-siigo.ts` (solo lectura, 3 peticiones, producción) sobre la factura FV-3-20770, cuyo enlace en Siigo Nube es `https://siigonube.siigo.com/#/invoice/843/1147699`.

| Pregunta | Resultado |
| :--- | :--- |
| ¿`1147699` aparece en `GET /v1/invoices?name=FV-3-20770`? | **No** |
| ¿Aparece en `GET /v1/invoices/{id}`? | **No** |
| ¿`843` (el número del medio del enlace) aparece en alguno? | **No** |
| Tipo del `id` de la API | UUID |

Consecuencia: la app **no puede armar** el enlace directo a una factura de Siigo Nube. No hay campo del que derivarlo. El enlace de reporte `#/reports/3000/5394?…` lleva números propios de la cuenta y tampoco se hardcodea. Para O8: «Copiar número» y un enlace a la entrada de Siigo Nube (`https://siigonube.siigo.com/`, URL pública del producto, no un ID de cuenta). `public_url` abre la factura pública, no la pantalla del recibo.


### 1.22 PENDIENTE (clase A) — Sonda NC parcial en sandbox: `taxed_price` y `reason: 7` (Plan NC · NC5, 2026-11-18)

Sin corrida todavía. `scripts/probar-nc-parcial-sandbox.ts` está listo y probado en sus guardas; cada corrida contra el sandbox requiere el «sí» de Jean (P-NC3).

| Pregunta | Resultado |
| :--- | :--- |
| a) ¿`POST /v1/credit-notes` acepta `items.taxed_price`? | **Sin medir** |
| b) con `reason: 7`, ¿qué responde? | **Sin medir** |

Aviso: el sandbox no timbra y Siigo exige la factura enviada a la DIAN (`invalid_document`); si ese error tapa la validación de campos el resultado es «no concluyente» y se anota así.


### 1.23 OBSERVADO (clase B, validez: la clínica en 2025-11 a 2026-11) — Frecuencia de notas crédito en Provet producción (2026-11-18)

Medido por Jean con `scripts/medir-frecuencia-nc.ts --dias=365` (solo lectura, ventanas mensuales, 267 páginas de `/invoice/`, 12.947 documentos, sin tope alcanzado, sin 429). Sustituye la primera corrida (90 días, truncada), cuyo 5/8 no era representativo.

| Mes | Facturas | NC total | NC parcial |
| :--- | ---: | ---: | ---: |
| 2025-11 (desde el 18) | 427 | 3 | 5 |
| 2025-12 | 1258 | 3 | 7 |
| 2026-01 | 1104 | 4 | 4 |
| 2026-02 | 1010 | 1 | 2 |
| 2026-03 | 1150 | 2 | 3 |
| 2026-04 | 1050 | 3 | 1 |
| 2026-05 | 980 | 1 | 2 |
| 2026-06 | 989 | 3 | 3 |
| 2026-07 | 1133 | 0 | 2 |
| 2026-08 | 1152 | 4 | 6 |
| 2026-09 | 1004 | 1 | 2 |
| 2026-10 | 1022 | 2 | 1 |
| 2026-11 (hasta el 18) | 602 | 0 | 1 |
| **Total** | 12881 | **27** | **39** |

Lectura: 66 NC frente a 12.881 facturas ordinarias (≈ 0,5 %), ≈ 5 al mes; **las parciales son la mayoría (39 de 66, ≈ 59 %), ≈ 3 al mes**, y las totales ≈ 2 al mes. «Sin dato»: 0 (4 originales leídas fuera de la ventana). Limitaciones: total/parcial es aproximación por importe, no por líneas (`partialCreditNote.ts`); son NC creadas en Provet, no necesariamente emitidas en Siigo; **el motivo DIAN (1, 3, 4, 5, 6) no se midió: No lo sé**.


### 1.24 OBSERVADO (clase A/B) — Motivos de las NC existentes en Siigo producción (2026-11-18)

Medido por Jean con `scripts/medir-motivos-nc-siigo.ts --dias=365` (solo lectura, 1 página, 44 NC, sin tope ni 429; `created_start=2025-11-18`).

- **El listado `GET /v1/credit-notes` SÍ trae `reason`** (44 de 44). Campos del listado: `customer, date, document, id, invoice, invoice_data, items, mail, metadata, name, number, observations, payments, reason, seller, stamp, total`.
- **Motivos usados en 12 meses: solo 1 (23 NC) y 2 (21 NC).** Ninguna con 3, 4, 5, 6 ni 7.
- Por mes: de 1 a 7 NC, siempre solo motivos 1 y 2 (detalle en la salida de Jean; no se copia aquí).

Lectura: 44 NC en Siigo frente a 66 en Provet (§1.23): ≈ 22 NC de Provet no tienen NC en Siigo en esa ventana (no investigado: pueden ser NC sin emitir, de otra ventana de fechas, o de facturas anteriores). Las NC de Siigo las hizo el contador a mano: la app nunca ha emitido una. **Cruce Provet ↔ Siigo (2026-11-18, `scripts/cruzar-nc-provet-siigo.ts`, heurística: mismo importe al centavo y fecha a ≤ 15 días): NO CONCLUYENTE.** 24 pares; 42 NC de Provet y 20 de Siigo sin par. Que 20 de las 44 NC de Siigo tampoco tengan par prueba que la heurística falla: hay NC de Provet con ids consecutivos y misma fecha (p. ej. 3 a 5 el mismo día) que parecen una sola devolución partida en varias NC, frente a una NC de Siigo por el total. «Sin par» **no** significa «sin emitir ante la DIAN». Una NC de Siigo tiene numeración `NC-1-1` (2026-08-19) distinta de la serie `NC-2-*`: no investigado. Sin lista de ids en este documento.

**Los motivos 5, 6 y 7 no se usaron nunca**: la contradicción de §1.8 (¿6 y 7, o 5 y 6?) no afecta la práctica de la clínica. Lo que **sigue sin saberse**: si Siigo acepta `items.taxed_price` en una NC (el listado devuelve lo guardado, no prueba qué acepta el `POST`).


### 1.25 OBSERVADO (clase A/B, validez: facturas de la clínica hasta 2026-11-22) — Bloque `mail` de la factura y correo del tercero en Siigo producción (2026-11-22)

Medido por Jean con `scripts/medir-correo-tercero.ts --solo-siigo --n=40` (solo lectura; listado `GET /v1/invoices`
desde 2026-08-24, 1000 facturas en 10 páginas, tope alcanzado ⇒ las 40 «más recientes» lo son dentro de esas 1000;
36 terceros distintos; sin 429). La tabla `invoices` de la app estaba vacía: la app aún no había emitido, así que
**todas son facturas hechas a mano en Siigo Nube**.

- **Clase A — forma.** El bloque `mail` trae solo `status` y `observations`. Valores de `status` vistos:
  `not_sent` (36), `read` (3), `sent` (1).
- **`mail.observations` nunca nombra un correo** (40 de 40). La API no dice a qué dirección se envió una factura:
  la pregunta «¿Siigo usa el correo del cuerpo o el guardado, para un tercero existente?» **no se puede medir por
  la API**. Queda para la primera factura real emitida por la app (revisar el destinatario en Siigo Nube).
- **Clase B — datos de la clínica.** 5 de 40 facturas (12,5 %) son de terceros **sin correo en Siigo**; 35 con correo.
  Los 40 terceros ya existían antes de su factura.
- **Relación con un riesgo abierto** (`src/schemas/siigo.ts`, `CREDIT_NOTE_CUSTOMER_HAS_CONTACT`; AUDIT_REPORT §H):
  la app decide `mail.send` con el contacto del **cuerpo** (`mailSendFor`), pero Siigo ignora el cuerpo de un tercero
  existente (§1.14). Un tercero existente sin contactos puede devolver `customer_settings` (4xx, nada creado;
  documentado, §1.11). Esta medición da la frecuencia posible en la clínica: ≈ 1 de cada 8 facturas. Sin medir: si
  `customer_settings` salta en ese caso.

## 2. Provet Cloud

### 2.1 OBSERVADO (clase A) — `invoicerow.sum_total` se lee literal

Los importes de línea **deben leerse tal cual** de `invoicerow.sum_total`. **Nunca**
recalcularse como `quantity × price_with_vat`.

Medido: antes de corregirlo, **19 de 33 consultas facturaban un importe incorrecto**.

**Corolario que el código incumple (N5):** que se lea literal **no autoriza a
descartar** las filas cuyo `sum_total` sea `<= 0`. Una fila de descuento o de ajuste es
un negativo normal. Filtrarlas hace que la suma cuadre consigo misma y que la DIAN
timbre el importe sin descuento. Filtrar solo `!Number.isFinite`.

### 2.2 OBSERVADO (clase A) — `modified__gte` en recursos hijos provoca subfacturación

Aplicar el filtro `modified__gte` a recursos hijos (`invoicerow`, `consultationitem`)
**descarta líneas modificadas antes de la ventana**, facturando de menos sin ningún
error. Se aplica **solo a `/consultation`**, jamás a los hijos.

### 2.3 OBSERVADO (clase A) — `/item/` devuelve 403

> **SUPERADO el 2026-09-18 — `/item/` ya responde 200.** Ver **§2.11-bis** para la
> medición. Lo que NO cambió: **el código sigue derivando los ítems de las
> consultas**, porque nadie ha escrito el consumidor del catálogo. El permiso está
> concedido; la pantalla de mapeo sigue viendo solo lo facturado dentro de
> `PROVET_SYNC_WINDOW_DAYS`. Son dos cosas distintas y solo se resolvió la primera.
>
> Consecuencia visible: el sandbox tiene **176 ítems** en `/item/`, y la pantalla
> de mapeo enseña únicamente los que aparecieron en `data.rows[].items` de
> `/api/consultations` dentro de la ventana.

El endpoint de catálogo `/item/` responde **403** con las credenciales actuales. Por eso
la cola deriva los ítems mapeables de las consultas dentro de la ventana temporal, en
lugar del catálogo atemporal.

**Añadido 2026-09-10, DOCUMENTADO — el 403 puede tener salida.** El release del
2026-09-03 añadió `price_with_vat` a `/item/`, `/medicine/`, `/procedure/`, `/supply/`,
`/food/`, `/laboratoryanalysis/` y `/laboratoryanalysispanel/`. **Los catálogos por tipo
son endpoints distintos de `/item/`** y pueden no compartir el mismo permiso. Cuesta
cinco minutos con el token actual y, si alguno responde 200, el bloqueante desaparece
sin esperar a que Provet habilite nada.

Los endpoints de exportación `POST /item/export/start/` y `GET /item/export/status/`
(añadidos el 2026-08-20) cuelgan del mismo recurso `/item/` y **probablemente comparten
el 403**. Probar los de tipo primero.

### 2.4 OBSERVADO (clase A) + DOCUMENTADO — Autenticación y rate limiting

- Cabecera `Authorization: Bearer`.
- Responde **429 con `Retry-After`**; el cliente lo respeta.
- Paginación necesaria en `/consultation`.

**Añadido 2026-09-10, DOCUMENTADO — el detalle que cambia el diseño (N10).** Los límites
son **por endpoint**, en ventana deslizante de 60 segundos. `GET /invoice/` admite **60
peticiones por minuto**. Y el coste de una petición **no es uno**: el peso es
`ceil(page_size_solicitado / page_size_por_defecto)`. Con un default de 50, pedir
`page_size=1000` cuenta como **20 peticiones**. La doc recomienda literalmente preferir
páginas pequeñas combinadas con filtrado por `modified__gte` antes que pedir el máximo
en cada llamada, y usar `id__gt=` en lugar de paginar por encima de 10.000 registros de
desplazamiento.

Un `page_size` grande **no ahorra presupuesto de rate limit**: lo gasta igual.

**Añadido 2026-10-02 (§2.14):** Provet no devuelve cabeceras de rate limit; el peso sigue siendo DOCUMENTADO.

**Añadido 2026-09-17 — OBSERVADO (clase A): degradación progresiva de latencia en
`/api/consultations`.** En una sesión de `npm run dev` con la cola abierta, la
latencia de `/api/consultations` creció de forma monótona de **3,8 s a 44 s** sin
que cambiara la consulta ni el volumen de datos. La cola se refresca cada 20 s
(`NEXT_PUBLIC_QUEUE_POLL_MS`) y cada refresco dispara llamadas a **siete**
endpoints (`/consultation/`, `/client/`, `/patient/`, `/invoice/`,
`/phonenumber/`, `/consultationitem/`, `/invoicerow/`), todas con
`page_size=1000` (`provetApi.ts`).

Lo **medido** es la latencia. Lo que sigue es **hipótesis, no medición**: con el
peso documentado arriba (`page_size=1000` ÷ default 50 = **20 peticiones** por
llamada), un refresco consume del orden de 140 unidades de presupuesto contra un
límite de 60/min por endpoint, y el backoff exponencial ante 429 degradaría en
cascada exactamente con esta forma.

**No confirmado:** no se capturaron los 429 ni las cabeceras de rate limit
durante esa sesión. **Antes de tocar `page_size` hay que medir el
`default_page_size` real de cada endpoint** — el 50 es el valor documentado, no
uno medido por endpoint — y registrar las cabeceras. Sin eso, cambiar el
`page_size` es adivinar. Ver el ítem de backlog correspondiente.

### 2.5 NO VERIFICADO (clase A) — `consultationitem` vs `invoicerow`

El mapeo correcto entre ambos recursos, y las reglas de dosificación y cantidades
fraccionarias, **requieren datos de producción**. Es el hallazgo H6 de la auditoría de
Provet, el único de aquella tanda que sigue abierto.

### 2.6 DOCUMENTADO (clase A) — Lo que Provet expone y el código no lee

Sección nueva. Todo verificado como ausente en `src/` por grep:

- **`credited_invoicerow`** — marca una línea **ya abonada** en Provet. Facturarla igual
  es **sobrefacturación**. Cero apariciones en el código.
- **`invoicable_quantity`** — no es necesariamente igual a `quantity`. Cero apariciones.
- **`total_vat` / `total_with_vat`** — el invoice sí los expone y el esquema **sí los
  lee**, pero se usan como fuente **distinta** de las líneas: el total mostrado sale de
  `total_with_vat` y las líneas de `sum_total`, **sin ninguna comparación entre ambos en
  todo el código**. Ese assert es el control de mayor retorno del backlog.
- **`financial_period_lock_date`** — `GET /api/0.1/settings/department/<id>/` expone la
  fecha más temprana permitida para cualquier factura, pago o nota de crédito nueva, más
  un indicador de avance automático mensual. Es el gemelo del `blocked_transactions` de
  Siigo. Se manifiesta en la frontera de mes. Cero apariciones.
- **`external_info`** (`external_id` + `metadata`) — mecanismo nativo de write-back para
  marcar registros ya procesados. Si existe en `invoice`, es un ancla de idempotencia más
  robusta que la tabla `invoice_claims`, porque vive en el sistema origen. **Registrado
  como alternativa, no como tarea:** `invoice_claims` funciona y está probado.
- **El disparador entrante de anulación.** El ciclo de vida de la factura en Provet
  incluye el estado **99 (anulada)**, y las notas de crédito son **registros de factura
  nuevos marcados con `credit_note=true`**. Existen además los triggers 23 (línea
  borrada) y 60 (cargo extra tras la finalización). **Nada de eso llega a la
  integración**: se pollean `/consultation`, `/consultationitem` e `/invoicerow`, y cero
  apariciones de `credit_note` o `status__is`. Una factura timbrada ante la DIAN cuya
  anulación ocurrió solo en Provet deja un documento con validez fiscal vigente por una
  operación que la clínica considera revertida.

### 2.7 Confirmaciones — no cambiar nada

- El trigger **45 es "Consultation finalized"**. `docs/proyecto/PROJECT_REQUIREMENTS.md §1.2.1` es
  correcto.
- Enum autoritativo para el mapeo de pagos, `invoicepayment.payment_type`: 0 tarjeta,
  1 efectivo, 2 transferencia, 3 redondeo, 4 cheque, 5 vale, 6 factura consolidada,
  7 pago móvil, 9 tarjeta regalo, 10 financiera, 11 otro, 12 factura de crédito,
  15 reclamación de seguro. El **8 (prepago) no se acepta** en ese endpoint.
- `developers.provetcloud.com` **es accesible y recuperable por completo**, con
  changelog vía RSS y una página de cambios incompatibles anunciados. No hay ninguno
  planeado a fecha de hoy.
- `developers.siigolatam.com` **no es alcanzable**. El contenido vivo está en
  **`developers.siigo.com/docs/siigoapi/`**.

---

### 2.8 OBSERVADO (clase A) — Notas de crédito de Provet: forma, join y signo

**Medido el 2026-09-10** contra el tenant `awstest.provetcloud.com/9174` con las
credenciales de sandbox. Siete `GET`, ninguna escritura. Todo lo de esta sección
es **contrato del software de Provet**, no datos del tenant, salvo donde se diga.

**a) Una nota de crédito es un registro de factura nuevo, sin consulta.**

```
id=5   credit_note=False  consultation=.../consultation/4/  total_with_vat=1699.04  status=3
id=6   credit_note=True   consultation=None                 total_with_vat=125.00   status=3
id=10  credit_note=False  consultation=None                 total_with_vat=-29.22   status=3
id=13  credit_note=True   consultation=None                 total_with_vat=29.22    status=3
```

`consultation` es **`null` en toda nota de crédito**. El vínculo con el documento
original va por `credit_note_original_invoice`, que es una **URI absoluta**, no un
id: hay que extraer el id del path. A nivel de línea el vínculo es
`invoicerow.credited_invoicerow`, también URI.

**b) El signo NO identifica un abono.** Contraejemplos medidos, ambos:

| Documento | `credit_note` | `total_with_vat` | `quantity` de su línea |
|---|---|---|---|
| id=13 | **true** | **+29.22** | **−1.0** |
| id=6 | **true** | **+125.00** | **+2.0** |
| id=10 | false | **−29.22** | +1.0 |

Un abono puede llegar con importe positivo y cantidad positiva. Una factura
ordinaria puede llegar con importe negativo. **Los únicos marcadores fiables son
`invoice.credit_note` y `invoicerow.credited_invoicerow`.** Cualquier heurística
por signo es incorrecta.

**c) Un abono puede exceder la línea que abona.** `invoicerow/3` (factura 5) vale
62.50 con `qty 1.0`; la línea de abono de la factura 6 vale 125.00 con `qty 2.0`.
Ninguna reconciliación debe asumir `abono <= línea`.

**d) Existen filas con `sum_total` negativo.** `invoicerow/37`: `sum_total=-29.22`,
`qty=1.0`. Esto es lo que hace real —no teórico— el descarte silencioso de
`provetToQueue.ts:117`.

**e) FALSIFICADA el 2026-09-16 — `discount_amount` NO está a cero.** La versión
anterior de este punto decía *"`discount_amount` existe pero está a cero en todo
el tenant (`0.0` y `-0.0`)"* y dejaba el mecanismo del descuento como NO
VERIFICADO. **Las dos cosas son falsas.**

Medido en vivo el 2026-09-16 sobre las 223 filas del tenant, sin filtro de
ventana (`scripts/medir-c18.ts`, sección P5): **26 filas de 223** traen
`discount_amount` distinto de cero, **todas negativas**, y el importe del
descuento convive con un `sum_total` **positivo** en la misma fila:

| row | `discount_amount` | `sum_total` | `quantity` |
|---|---|---|---|
| #95 | −25 | 100 | 1 |
| #97 | −100 | 150 | 1 |
| #151 | **−800** | **1200** | 1 |
| #150 | −2.32 | 9.26 | 0.028 |

**El mecanismo queda VERIFICADO: Provet aplica el descuento DENTRO de la fila,
no como fila negativa aparte.** Respaldo documental: existe el permiso
`settings-discounts` ("Discount settings"), ver `docs/apis/API_PROVET_CLOUD_GUIAS.md §7`.

**Consecuencia para C-18:** una fila negativa **no** es el mecanismo de
descuento de Provet. Las filas negativas son otra cosa — ver §2.13.

**El código no lee `discount_amount`.** `provetInvoiceRowRawSchema` no lo
declara; sobrevive solo por `.passthrough()`. No es urgente mientras
`sum_total` se lea literal (que ya incluye el descuento), pero **cualquier
código que intente reconstruir el bruto necesita este campo**.

Trampa que se conserva: `-0.0` en JSON se parsea como `-0` en JS, y `-0 <= 0`
es `true`.

**f) FALSIFICADA el 2026-09-16 — el enum SÍ está publicado y el 99 SÍ existe.**
La versión anterior decía *"sin enum publicado… no hay evidencia del 'estado 99
= anulada' que se citó en auditorías previas. No usar `status` como marcador de
anulación"*. **La auditoría previa tenía razón.** Se la retiró midiendo cuatro
filas del tenant demo en vez de leer la guía.

Ciclo de vida publicado (`docs/apis/API_PROVET_CLOUD_GUIAS.md §1.1`):

| Valor | Estado |
|---|---|
| 0 | Draft |
| 1 | Sent |
| 2 | Open |
| 3 | **Finalized** |
| 4 | Invoicing |
| **99** | **Voided** |

Los pagos solo se registran contra facturas en estado `3`; sobre una Draft o
Voided da error de validación.

Que las cuatro filas medidas trajeran `3` no era evidencia de ausencia del 99:
era evidencia de que el tenant demo no tiene facturas anuladas. **`status` SÍ
sirve como marcador de anulación, y `status__is` es un filtro válido de
`/invoice/`.**

Esta entrada es el caso de estudio que motivó la **clase A′** de la cabecera: la
medición no puede falsificar un enum que la doc publica; solo puede mostrar qué
valores aparecen en un tenant concreto.

### 2.9 OBSERVADO (clase A) — `/invoicerow/` SÍ se puede filtrar por su factura padre

**Medido el 2026-09-10.**

```
GET /invoicerow/?invoice__in=11,48  ->  8 filas
GET /invoicerow/                    ->  223 filas
```

El filtro **funciona**; no es el caso de "aceptado e ignorado". Esto corrige la
causa raíz escrita en `provetApi.ts:100-130`, que generalizó desde un único caso
medido (`consultationitem?consultation=`) a las seis colecciones.

El esquema OpenAPI explica la diferencia: **`/consultationitem/` no declara ningún
filtro por consulta — cero —** mientras que `/invoicerow/` declara `invoice__is`,
`invoice__in`, `invoice__is_not`, `invoice__is_null`, `invoice__not_in`.
`/invoice/` declara además `consultation__is`, `consultation__in`, `_status__is`,
`credit_note__is`, `modified__gte` e `id__gt`.

**Consecuencia:** `/invoicerow/` deja de traerse entera. `/consultationitem/`
se queda como está — para esa colección la causa raíz escrita era correcta.

**Matizado el 2026-09-16.** Sigue siendo cierto que la colección plana
`/consultationitem/` no declara filtro por consulta, pero **sí existen
sub-recursos anidados**: `GET /consultation/<id>/medicines/`, `/procedures/`,
`/supplies/`, `/foods/`, `/analyses/`. Y la colección plana acepta `type_code`
(1 procedimiento · 2 medicina · 3 insumo · 4 alimento · 5 análisis · 6 panel).
Ver `docs/apis/API_PROVET_CLOUD_GUIAS.md §3.3`. Relevante para **H-1**: hay más de un
camino para acotar el fetch, y el elegido debe medirse, no suponerse.

**También del 2026-09-16, y más importante para el join:** la respuesta de
`/consultation/` incluye el campo **`invoice`** — la URI de su factura. El
enlace directo consulta→factura existe. `provetToQueue.ts` hace el join al
revés (`invoice.consultation`, con fallback a `original_consultation`). Ver
`docs/apis/API_PROVET_CLOUD_GUIAS.md §3.2`.

**Pendiente de medir:** cuántos ids caben en un `invoice__in` antes de reventar el
límite de longitud de URL. Hay que lotear; el tamaño del lote se mide, no se elige.

### 2.10 OBSERVADO (clase A) — `page_size` por defecto = 50, y la barra final importa

**Medido el 2026-09-10.** El esquema no publica el `page_size` por defecto.
Llamando sin el parámetro, las colecciones con volumen suficiente devuelven **50**
(`/invoice/`, `/invoicerow/`, `/consultationitem/`). `/consultation/` 39,
`/client/` 11 y `/patient/` 16 **no son defaults**: son el total de registros del
tenant, menor que la página. **El default es 50.**

Con eso el peso del rate limit deja de ser estimación:

| `page_size` | Peso `ceil(pedido/50)` | Páginas hasta agotar 60 req/min |
|---|---|---|
| **1000 (hoy)** | **20** | **3** |
| 200 | 4 | 15 |
| 50 | 1 | 60 |

**Barra final:** `provetApi.ts:71` compone `${base}/invoice?page=1...`, sin barra.

```
GET /invoice   ->  301
GET /invoice/  ->  200
```

**Añadido 2026-10-02 (§2.14):** el default 50 se confirmó en `/invoice/`, `/invoicerow/` y `/consultationitem/`; en las otras cuatro colecciones sigue sin medirse.

Cada página de la sincronización son **dos viajes de red**. Si Provet contabiliza
el `301` contra el presupuesto, el peso real es el doble del de la tabla. **No
verificado**: se comprueba mirando la cabecera de rate limit antes y después de
una llamada redirigida.

### 2.11 OBSERVADO (clase A) — El 403 de catálogo cubre TODOS los tipos

> **RESUELTO el 2026-09-18.** Provet concedió los permisos y los 403 de esta
> sección ya no se reproducen. **La sección se conserva entera** porque su
> contenido sigue siendo la única evidencia de qué estaba bloqueado, con qué
> clave exacta se desbloquea cada cosa, y de una hipótesis falsificada que no
> hay que volver a proponer. La medición del estado actual está en **§2.11-bis**.

**Medido el 2026-09-10.** Los siete devuelven **403** con el token actual:
`/item/`, `/medicine/`, `/procedure/`, `/supply/`, `/food/`,
`/laboratoryanalysis/`, `/laboratoryanalysispanel/`.

**La hipótesis de que los catálogos por tipo esquivaran el permiso de `/item/` es
falsa.** El bloqueante no desaparece.

`GET /settings/department/<id>/` también devuelve **403**, así que
**`financial_period_lock_date` no es verificable** con estas credenciales.

> **CORREGIDO el 2026-09-18 — los departamentos son el 1 y el 3, no el 1 y el 2.**
> Esta línea decía "para los departamentos 1 y 2". El listado real
> (`GET /settings/department/`, medido el 2026-09-18) devuelve `count=2` con
> ids **1** y **3**. El id 2 no existe en este tenant. Que el 403 se midiera
> sobre un id inexistente no invalida el 403 — un id inexistente habría dado
> 404, no 403 — pero la cifra estaba mal y quien la leyera buscaría un
> departamento 2 que no está.

El esquema OpenAPI nombra la familia de permisos como **`Settings: Items`**, distinta
de `General: Consultations` y `Financial: Invoices`. Eso es evidencia del esquema,
no una respuesta de la API: Provet devuelve `403` a secas.

**CORREGIDO el 2026-09-16 — NO son la misma petición.** La versión anterior de
esta sección cerraba diciendo *"los dos 403 son la misma petición de permisos a la
clínica, no dos"*. Es falso. La lista oficial de permisos
(`developers.provetcloud.com/restapi/permissions.html`, capturada en
`docs/apis/API_PROVET_CLOUD_GUIAS.md §7`) los publica con **claves distintas**:

| Qué se desbloquea | Nombre del permiso | **Clave exacta** |
|---|---|---|
| `GET /item/` y los seis catálogos por tipo | Items | **`settings-items`** |
| `GET /settings/department/<id>/` | Department settings | **`settings-department`** |
| `financial_period_lock_date` y demás campos financieros de departamento | Department finance settings | **`settings-department-finance`** |

**La petición a la clínica son dos o tres permisos con nombre exacto, no una
genérica de "Settings".** Pedirla mal es probablemente parte de por qué sigue
sin resolverse.

Los permisos se gestionan por **plantilla de permisos**, que hay que solicitar a
soporte de Provet para la plantilla de la integración; sin plantilla, la
integración hereda los del grupo **Users**. La gestión manual está en vías de
retirarse.

### 2.11-bis OBSERVADO (clase A′) — Los permisos de catálogo y de departamento están CONCEDIDOS

**Medido el 2026-09-18** contra el tenant **sandbox** (Provet Cloud ID 9174) con
`scripts/verificar-permisos-provet.ts` y `scripts/verificar-lock-date.ts`. Ambos
son solo `GET`; no escriben nada en Provet.

| Endpoint | Antes (2026-09-10) | Ahora (2026-09-18) |
|---|---|---|
| `GET /item/` | 403 | **200** — `count=176` |
| `GET /medicine/` | 403 | **200** — `count=53` |
| `GET /procedure/` | 403 | **200** — `count=82` |
| `GET /supply/` | 403 | **200** — `count=36` |
| `GET /food/` | 403 | **200** — `count=3` |
| `GET /laboratoryanalysis/` | 403 | **200** — `count=2` |
| `GET /laboratoryanalysispanel/` | 403 | **200** — `count=0` |
| `GET /settings/department/` | 403 | **200** — `count=2` (ids 1 y 3) |
| `GET /settings/department/<id>/` | 403 | **200** en ambos ids |
| `GET /consultation/` (control) | 200 | **200** — `count=39` |

El endpoint de control confirma que un 200 no se debe a un cambio de
credenciales o de red: ya respondía antes y sigue respondiendo igual.

**`financial_period_lock_date` está presente y es legible**, tanto en el listado
como en el detalle. Su valor es **`null`** en los dos departamentos.

`settings-items`, `settings-department` y `settings-department-finance` están por
tanto los tres activos en la plantilla del sandbox. La petición de §2.11 está
atendida.

#### Lo que esto NO fija

- **Es clase A′, no A.** Una medición contra el sandbox no fija la semántica del
  tenant real de la clínica (`docs/proyecto/PROTOCOLO_HALLAZGOS.md`). `financial_period_lock_date`
  vale `null` **aquí**; en producción puede traer fecha. El código tiene que
  manejar los dos casos, y `null` no significa "no hay bloqueo de periodo" como
  hecho general — significa que este tenant de pruebas no lo tiene puesto.
- **Producción (Provet Cloud ID 5904) sigue sin medir.** No hay credenciales de
  producción todavía. Que la plantilla del sandbox esté bien no implica que la de
  producción lo esté; es otra plantilla.
- **Actualización 2026-10-07 (respuesta escrita de soporte de Provet, Peter, correo a Jean; DOCUMENTADO):**
  (1) Producción 5904 **aún no está habilitada**: soporte se corrigió a sí mismo y avisará cuando
  lo esté, con los pasos de activación; hasta entonces no hay credenciales ni medición de producción.
  (2) `partial_refund` **no es un permiso aparte**: es una acción de `/invoice/{id}/partial_refund/`
  cubierta por el permiso de facturas y exige **escritura** de facturas, que permite crear y cambiar
  facturas en Provet. La solicitud original no pedía escritura y no se añadió. La app **no la
  necesita**: solo lee de Provet (el único `POST` a Provet en `src/` es la autenticación,
  `provetAuth.ts`), y las notas crédito se leen de Provet y se emiten en Siigo. **No pedir escritura**
  (mínimo privilegio). Cuando 5904 esté listo, repetir `scripts/verificar-permisos-provet.ts` y la
  parte Provet de `scripts/medir-t9.ts` contra producción.
- **Actualización 2026-10-14 — PRODUCCIÓN 5904 MEDIDA (clase A, Jean, solo GET):** `PROVET_BASE_URL`
  `https://provetcloud.com/5904/api/0.1` + token de `https://provetcloud.com/5904/oauth2/token/`.
  `scripts/verificar-permisos-provet.ts`: **200 en los 9** — `/item/` 2358, `/medicine/` 575, `/procedure/` 892,
  `/supply/` 274, `/food/` 249, `/laboratoryanalysis/` 324, `/laboratoryanalysispanel/` 44,
  `/settings/department/` 1, `/consultation/` 15759. `scripts/verificar-lock-date.ts`: departamento 1,
  `financial_period_lock_date` = **`null`** en lista y detalle (ahora sí es el tenant real). `automatic_financial_period_lock_*`
  siguen sin inspeccionar (el script no imprime su valor). El sandbox `awstest.provetcloud.com/5904` da 404 incluso sin
  token: ya no sirve. Pendiente: la parte Provet de `scripts/medir-t9.ts` contra producción (sesión de corte).
- **Actualización 2026-10-14 — `scripts/medir-t2.ts` contra PRODUCCIÓN 5904 (clase A, Jean, solo GET, 35 llamadas, 0 × 429):**
  totales `/consultation/` 15759 (ventana 30 d `modified__gte`: **753** ⇒ ~25/día ⇒ ventana de 5 d ≈ 125), `/client/` 7648,
  `/patient/` 6776, `/invoice/` 25942 (NC `credit_note__is=true`: **208**), `/phonenumber/` 7901, `/consultationitem/` 536051,
  `/invoicerow/` **323229** (≈ 12,5 filas por factura). `page_size` por defecto **50 medido en los 7** (cierra lo «NO MEDIDO»
  de `ENDPOINT_PAGE_SIZE`). Filtros en producción: FUNCIONAN `client id__in`, `patient id__in`, `phonenumber client__in`,
  `invoice consultation__in`, `consultation__is`, `credit_note__is`; NO FILTRAN `phonenumber id__in`, `original_consultation__is/__in`,
  `credit_note_original_invoice__is/__in` (la app no usa ninguno de los que no filtran). Sin cabeceras de rate limit.
  Latencia `/patient/`: `page_size=1` 255–520 ms, `50` 646 ms, `1000` 1566 ms. **Nota:** las líneas del informe sobre
  `page_size=1000` y «la cola pasa TODAS las facturas a `invoice__in` ⇒ `invoice_batch_too_large`» describen el código
  anterior a 2.10/2.12; hoy la cola acota las facturas a la ventana.
- **Mide ACCESO, no consumo.** Ningún archivo de `src/` llama a los siete
  endpoints de catálogo (verificado por `grep` el 2026-09-17). El permiso está
  concedido y el consumidor no existe. Ver el ítem de backlog correspondiente.
- **`partial_refund` sigue sin verificar y no se verificó a propósito.** Es una
  acción `POST` sobre una factura: probarla crearía una reversión real en el
  tenant. **Confirmado por escrito por soporte de Provet el 2026-10-07** (ver la
  actualización de arriba): exige escritura de facturas y no se pide.

### 2.11-ter OBSERVADO (clase A′) — El bloqueo de periodo puede ser AUTOMÁTICO y mensual

**Medido el 2026-09-18**, en la misma respuesta de `GET /settings/department/`.

**Esto NO es un hallazgo nuevo: `docs/apis/API_PROVET_CLOUD_GUIAS.md §2.4` ya publicaba los
tres campos** a partir de la documentación de Provet. Lo nuevo es que ahora están
**confirmados en la respuesta real de la API**, que era exactamente lo que el 403
impedía. Pasa de DOCUMENTADO a OBSERVADO.

```
id, department, name, phone, email, alternative_emails,
invoice_street_address, invoice_street_address_2, invoice_zip_code,
invoice_city, invoice_country, invoice_state, invoice_country_region,
navbar_color, timezone, financial_period_lock_date,
automatic_financial_period_lock_enabled,
automatic_financial_period_lock_monthday
```

Los tres campos de bloqueo, ya legibles:

| Campo | Qué implica | Valor medido |
|---|---|---|
| `financial_period_lock_date` | Fecha más temprana permitida | **`null`** en ambos deptos |
| `automatic_financial_period_lock_enabled` | Si está activo, el bloqueo **se mueve solo** | no inspeccionado |
| `automatic_financial_period_lock_monthday` | El día del mes en que avanza | no inspeccionado |

**Los dos últimos se vieron en la lista de campos, no en su valor.** El script
imprimió las claves del objeto y solo desempaquetó `financial_period_lock_date`.
Decir qué traen es trabajo de una medición que todavía no se hizo.

**Consecuencia de diseño:** leer `financial_period_lock_date` una sola vez y
cachearla es incorrecto si el bloqueo automático está activo — la fecha caduca
por sí sola cada mes. Cualquier lógica de nota crédito que dependa del bloqueo
tiene que releer el valor, o leer los tres campos y derivar la fecha efectiva.

**No verificado:** qué valor traen esos dos campos en el tenant real, y si Provet
recalcula `financial_period_lock_date` en la propia respuesta o deja que el
consumidor lo derive del `monthday`. Se mide cuando haya credenciales de
producción. **No asumir ninguna de las dos.**

### 2.11-quater OBSERVADO (clase A′) — `/item/` es la unión exacta de los seis catálogos por tipo

**Medido el 2026-09-18** con `scripts/medir-catalogo-item.ts`, sandbox 9174.

| | por `id` | por `name` normalizado |
|---|---|---|
| En `/item/` y no en los tipos | **0** | **0** |
| En los tipos y no en `/item/` | **0** | **0** |

176 registros en `/item/`; 53 + 82 + 36 + 3 + 2 + 0 = 176 entre los tipos. **No
son conjuntos equivalentes: son las mismas filas.** Los siete endpoints exponen
`polymorphic_ctype` y `type_code` — herencia polimórfica, con `/item/` como tabla
base y los tipos como subclases sobre el mismo espacio de ids. Consecuencia: **una
llamada a `/item/` cubre el catálogo** y `type_code` clasifica cada fila sin
llamar a los otros seis. Es lo que usa H-16.

**No fija:**

- **`/laboratoryanalysispanel/` tenía 0 registros.** La unión está medida para
  cinco de los seis tipos; que los paneles vivan en `/item/` es inferencia desde
  `polymorphic_ctype`. Se comprueba en producción comparando el conteo de
  `/item/` con la suma de los tipos.
- **`/item/` no trae los campos de subclase** (`active_substance`,
  `is_antibiotic`, `dispense_fee`, `unit`, `manufacturer`,
  `minimum_dosage_units`…). Para mapear a Siigo no hacen falta.
- Es sandbox: clase A′.

### 2.11-quinquies OBSERVADO (clase A′) — El enum de `payment_type` publicado está INCOMPLETO

**Medido el 2026-09-22** con `scripts/medir-paymentmethod.ts` sobre los 33 pagos
del sandbox (`GET /invoicepayment/`, 200):

| `payment_type` | Enum publicado (`docs/apis/API_PROVET_CLOUD_GUIAS.md §1.6`) | Pagos |
|---|---|---|
| 0 | tarjeta | 8 |
| 1 | efectivo | 16 |
| 12 | factura de crédito | 5 |
| **16** | **no está en el enum** | 2 |
| **8** | **la guía dice que NO se acepta en ese endpoint** | 2 |

Dos contradicciones con la documentación capturada, no una: el `16` no aparece en
la lista publicada, y el `8` (prepago) figura como rechazado por
`POST /invoicepayment/` — pero existen dos pagos con ese valor. Leerlo y
escribirlo no son la misma operación, así que no es imposible; lo que sí es
seguro es que **el enum publicado no basta para interpretar datos existentes**.

**Consecuencia hoy: ninguna.** La app no lee `payment_type` (ver
`docs/proyecto/PROJECT_REQUIREMENTS.md §1.2.1`). Queda anotado para quien alguna vez quiera
derivar de Provet la forma de pago: **no tratar el enum como cerrado, y no
descartar un valor desconocido en silencio.**

**`GET /paymentmethod/` responde 403** en esta cuenta: pide `Settings: Settings
page`, una clave distinta de las tres concedidas el 2026-09-18. No se pide, no
hace falta. `invoicepayment` expone además un campo `payment_method` que apunta a
ese catálogo ilegible; sin el permiso, solo se puede ver su id.

### 2.12 DESCARTADO (clase A) — `external_info` no existe en `/invoice/`

El objeto `external_info` (`external_id` + `metadata`) existe **únicamente** bajo
`/unallocatedpayment/{...}/external_info/`. **No hay `external_info` en `invoice`**,
así que no es una alternativa a la tabla `invoice_claims`. Cerrado, no diferido.

El mecanismo nativo de write-back que sí existe es
**`POST /consultation/{id}/set_integration_status/`** y **`/mark_sent/`**.
Registrado como alternativa; no ejecutado.

**Ampliado el 2026-09-16 con el contrato completo de `mark_sent`.** Sigue siendo
cierto que `external_info` no existe en `/invoice/`, pero el mecanismo de
`/consultation/` está documentado y es más concreto de lo que decía esta entrada:

```
POST /consultation/<id>/mark_sent/
{ "external_sent": "2026-03-20T12:00:00" }
```

Fija el timestamp `external_sent`, y en las corridas siguientes el filtro
`external_sent__is_null=true` salta las consultas ya exportadas. Es un ancla de
idempotencia **en el sistema origen**, más robusta que una tabla propia porque
sobrevive a que se pierda la base de datos de la integración.

**Sigue registrado como alternativa, NO como tarea.** `invoice_claims` funciona,
está probado, y su atomicidad (`INSERT ... ON CONFLICT ... WHERE status =
'annulled'`) no la da `mark_sent`, que no es atómico contra una emisión
concurrente. Cambiar de mecanismo sería un cambio de modelo de datos y necesita
diseño previo y confirmación explícita de Jean.

### 2.13 DOCUMENTADO (clase A′) — Notas crédito: endpoints nativos y signo

**Sección nueva, 2026-09-16.** Esto es lo que resuelve C-18 y lo que faltó durante
once sesiones. Detalle completo en `docs/apis/API_PROVET_CLOUD_GUIAS.md §1.4` y `§1.5`.

**Una NC es una factura nueva con `credit_note=true`.** Se crean con endpoints
nativos, no a mano:

- `POST /invoice/<id>/full_refund/` — devolución total.
- `POST /invoice/<id>/partial_refund/` — recibe la **lista explícita** de
  `invoice_rows` a acreditar.

**El neteo NO se deriva del signo: se deriva del enlace fila-a-fila.** La NC
parcial nombra las filas originales que acredita, y cada fila de NC queda
enlazada a la suya por **`credited_invoicerow`** — campo que §2.6 ya registra
como "cero apariciones en el código". Todo el esfuerzo de inferir una convención
de signo fue innecesario: el dato es explícito.

**Convención de signo, DOCUMENTADA:** el Help Centre de Provet instruye, al
completar una NC parcial, añadir los ítems restantes y **cambiar sus sumas a
negativo**; y al rehacer una NC con fecha equivocada, dice que la nueva **vuelve
a tener total negativo**. La NC va en negativo.

**Medición contra el sandbox (2026-09-16, `scripts/medir-c18.ts`):** de las 6 NC
que alcanzan una consulta, 4 cumplen (`#16 −15.00`, `#17 −187.50`, `#19 −24.11`,
`#31 −831.14`) y **2 no** (`#6 +125.00`, `#12 +158.28`). Bajo la clase A′ esas
dos **no falsifican la convención**: son dos filas de un tenant demo contra una
doc explícita. Quedan como **anomalía sin explicar**, no como refutación.
Hipótesis no verificada: el flujo "Credit and invoice again" (permiso
`credit-note-and-invoice-again`).

**Caso ya explicado, no confundir:** una NC sobre un documento **negativo** sale
positiva. `#13`/`#14` (+29.22) acreditan la factura `#10` (−29.22). Coherente, y
habilitado por el permiso `creat-credit-note-from-credit-note`.

**Las filas negativas en una factura ordinaria son una función soportada.**
Existe el permiso **`invoice-negative-amount`** ("Credit items on invoices"). No
son artefacto de la demo: si la clínica lo activa, ese patrón aparece en
producción. Medido: `invoice #10` y `#32` son ordinarias con filas negativas.
Ninguna de las dos tiene `consultation` ni `original_consultation`, así que hoy
**la integración no las ve** (`provetToQueue.ts` las descarta en `if (!cid)
continue`). `#32` (−2187.50) es el espejo exacto de `#7` (+2187.50, consulta 5):
una reversión que la cola no refleja. Registrado, sin tarea abierta.

**Hay un segundo mecanismo de reversión** que tampoco se lee: cancelar un pago
(`POST /invoicepayment/<id>/cancel_payment/`) **crea un registro de pago
negativo**; el original no se borra.

### 2.14 OBSERVADO (clase A) — Medición T2: qué filtros de Provet funcionan, y que no hay cabeceras de rate limit

**Medido el 2026-10-02** con `scripts/medir-t2.ts` (solo lectura, 35 GET, peso 54, 0 × 429)
contra `awstest.provetcloud.com` (el mismo tenant demo US de §2.1; ver el aviso de A′ sobre
datos). Salida íntegra en `docs/evidencia/mediciones/medicion-t2.txt`. Un filtro que «funciona» es un comportamiento del
servidor, no del volumen de datos: la clase A aplica. Los **conteos** no: describen un tenant
de 39 consultas, no el de la clínica.

**Filtros: declarado ≠ funcional, y aquí coinciden.** «FUNCIONA» = HTTP 200, `count` filtrado
menor que el total y toda fila devuelta cumple el filtro.

| endpoint | filtro | declarado en el OpenAPI | veredicto |
|---|---|---|---|
| `/client/` | `id__in` | sí | **FUNCIONA** (3 de 11) |
| `/patient/` | `id__in` | sí | **FUNCIONA** (3 de 16) |
| `/phonenumber/` | `client__in` | sí | **FUNCIONA** (6 de 13) |
| `/phonenumber/` | `id__in` | **no** | **NO FILTRA** — aceptado e ignorado: devuelve las 13 |
| `/invoice/` | `consultation__in` | sí | **FUNCIONA** (3 de 52) |
| `/invoice/` | `consultation__is` | sí | **FUNCIONA** (1 de 52) — hasta hoy solo DOCUMENTADO; ahora OBSERVADO |
| `/invoice/` | `credit_note__is=true` | sí | **FUNCIONA** (8 de 52) |
| `/invoice/` | `original_consultation__is` / `__in` | **no** | **NO FILTRA** — devuelve las 52 |
| `/invoice/` | `credit_note_original_invoice__is` / `__in` | **no** | **NO FILTRA** — devuelve las 52 |

Consecuencias:

- **No existe filtro por servidor para «las notas crédito de esta consulta».** Una NC lleva
  `consultation: null` (§2.8); su vínculo es `original_consultation`, y ese campo **no es
  filtrable**. Los candidatos (a) y (b) de `docs/AUDIT_REPORT.md §4.2` quedan descartados. El
  único camino es `credit_note__is=true` (funciona) **sin ventana**, más el filtro en el
  cliente por `original_consultation`. Crece con las NC, no con las facturas (8 de 52 aquí).
- Provet **acepta e ignora** parámetros desconocidos (200 con la colección entera), como ya
  pasaba con `consultationitem?consultation=` (§2.9). Un filtro nuevo solo se da por bueno si
  se verifica que **toda fila devuelta lo cumple**; el filtrado en el cliente se mantiene.
- Para teléfonos el filtro útil es `client__in`, no `id__in`.

**Rate limit: Provet no expone cabeceras.** Ninguna de las cabeceras de `/patient/` (antes y
después de `page_size=1000` y de `page_size=50`) casa con `rate|limit|retry|remaining|reset|
quota|throttl`. El peso `ceil(page_size / 50)` de §2.4 **sigue siendo DOCUMENTADO, no medido**:
el script gastó peso 54 sin ningún 429, lo que no lo confirma ni lo refuta (el gasto por
endpoint quedó muy por debajo de su límite). H-15 solo se cierra capturando un 429 real.

**`page_size` por defecto.** 50, **medido** en `/invoice/`, `/invoicerow/` y `/consultationitem/`
(confirma §2.10). **Sigue sin medirse** en `/consultation/`, `/client/`, `/patient/` y
`/phonenumber/`: su total cabe en una página (39, 11, 16, 13) y el resultado es «no
concluyente». No se puede cerrar con este tenant.

**Lo que esta medición NO prueba.**

- **No dimensiona la clínica.** `/consultation/` con ventana de 30 días devuelve **0** (39 en
  total): los datos son de 2021. Ningún total de aquí predice el volumen real.
- **No valida el rendimiento a escala.** Que el nº de peticiones no dependa de la historia se
  prueba con tenant falso en los tests (N = 50 frente a N = 5.000), no con este tenant.

### 2.15 OBSERVADO (clase A) — Fechas de `/invoice/`: `invoice_date` = momento de finalización (F.0, 2026-10-20T21:26Z)

`scripts/medir-corte-app.ts` contra el tenant de producción 5904: 1 token + 5 `GET`, 0 × 429. Insumo de
`docs/AUDIT_REPORT.md` §19 (F.2).

| # | Observado | Consecuencia |
|---|---|---|
| PV1 | Las **45 claves** de `/invoice/`: `additional_reference, client, client_due_sum, consultation, countersale, created, credit_note, credit_note_original_invoice, date_paid, department, due_sum, health_plan_payments, id, internal_remarks, invoice_date, invoice_due_date, invoice_extras, invoice_number, invoice_prefix, invoice_row, modified, original_consultation, payer_*` (13), `remarks, send_date, send_method, status, supervising_veterinarian_id, tags_rel, total, total_vat, total_with_vat, url` | **No hay campo `finalized_*`**. Candidatos: `invoice_date`, `date_paid` |
| PV1 | Consulta #16471: `consultation.created` 14:40:00, `finished` = `ended` = **15:43:38**. Factura: `created` 14:40:00 (borrador al abrir la consulta), **`invoice_date` = `date_paid` = `modified` = 15:43:38** (−05:00), `invoice_due_date` = `2026-11-03` (solo día) | `invoice_date` lleva **fecha y hora** y en este caso es el instante en que se cerró la consulta («Finalizar dispara la creación de la factura», `docs/apis/API_PROVET_CLOUD_GUIAS.md` §3.1). El borrador se crea antes, con otra hora |
| PV2 | Muestra de 50 Finalized ordinarias (ventana 5 d, `count = 167`): `created < invoice_date` **50/50** (40 el mismo día); `invoice_date ≤ modified` **50/50** (= en 36); `date_paid` vs `invoice_date`: = 37, **> 11, < 2**; todas con hora salvo `invoice_due_date` | `invoice_date` nunca es la hora del borrador y nunca es posterior a `modified`: consistente con «se fija al finalizar». `date_paid` **no** sirve (2 casos pagados antes de `invoice_date`, 11 después: registra el pago, no el cierre) |
| PV3 | `/invoice/?status__is=3&invoice_date__gte=2026-10-18` → `count = 86`, **50/50** cumplen | `invoice_date__gte` filtra de verdad |

Lo que esto NO prueba: que nadie pueda **cambiar** `invoice_date` después de finalizar (`POST /invoice/{id}/invoice_date/`
existe, `REFERENCIA` l.1229). Con 1 caso con línea de tiempo completa y 50 consistentes, `invoice_date` es el mejor
campo disponible, no uno garantizado. Riesgo R-F1 de §19.4, rebajado a 🟠.

---

### 2.16 OBSERVADO (clase A) — El número visible de una nota crédito es `invoice_number`, no `id` (2026-11-23)

Medición de solo lectura en producción (`scripts/medir-numero-devolucion.ts`: `GET /invoice/?credit_note__is=true`, 5 páginas, en serie, sin 429; la salida queda fuera de git).

| Dato | Resultado (212 notas crédito) |
| :--- | :--- |
| `invoice_number` | **11 dígitos en las 212** (misma forma que las facturas: `11240000002`…) |
| `invoice_prefix` | vacío en las 212 |
| `reference_number` | vacío en las 212 |
| `status` | `3` (finalizada) en las 212 |
| `id` (clave de la URL) | nunca igual a `invoice_number` (0 de 212): p. ej. `id` 18 ⇒ `invoice_number` 11240000002 |
| Factura original | su `invoice_number` es el de 11 dígitos de la factura; una nota puede acreditar otra nota (p. ej. `id` 29 ⇒ original `id` 28, que también es nota) |

**Consecuencia:** la pestaña «Notas crédito» y sus diálogos muestran `invoice_number` (con `invoice_prefix-` si Provet da prefijo); `id` queda como clave técnica de claims y marcas. Sin número (borrador) la pantalla dice «Devolución sin número (Provet #id)». **Falta confirmar a ojo** que es el número que la clínica ve en la pantalla «Devoluciones» de Provet (en datos, es el único candidato con la forma de número de documento).

Observación aparte, una sola vez: con `ordering=-invoice_date` junto a `credit_note__is=true`, la lista llegó de la más antigua (2024-09) a la más reciente, es decir, el orden pedido no se respetó. No concluyente; nada de la app depende de ese orden.

## 3. Entorno y despliegue — **clase B, todo caduca**

> Nada de esta sección gana a la documentación fuera de su ventana de vigencia.
> Antes de usar cualquier cifra de aquí para decidir algo, comprobar la fecha.

### 3.1 CORREGIDO 2026-09-10 (clase B) — Límites de ejecución de Vercel

**La versión anterior de esta sección decía, marcada como OBSERVADO, que las funciones
cortan la conexión entre 10 y 60 segundos. Ese dato es de 2025 y ya no es válido.**
Como la regla antigua daba prioridad absoluta a lo observado, ese número gobernó el
diseño y produjo el hallazgo N11.

**Estado actual, DOCUMENTADO, vigencia a revisar el 2026-12-01:** con Fluid compute,
Hobby tiene **300 s por defecto y 300 s de máximo**; Pro y Enterprise, 300 s por defecto
y **800 s de máximo**.

**Lo que sigue siendo cierto y no caduca:** las invocaciones **no comparten estado**.
SSE o push real requiere un pub/sub externo. La alternativa implementada — **polling de
20 segundos** más refresco en `focus`/`visibilitychange` — sigue siendo la decisión
correcta, y no depende de la cifra que cambió.

**Lo que hay que medir, y nadie ha medido:** si este proyecto está en Fluid compute o
es un despliegue legacy. Vercel → Project → Settings → Functions. **Hasta que eso se
compruebe, ninguna afirmación sobre el presupuesto de tiempo de la emisión está
respaldada.** El peor caso de una emisión con reintento y reconciliación ronda los
**250 s**: cabe en 300, no cabe en 60.

`vercel.json` **no define** ningún bloque `functions` ni `maxDuration`, y ninguna ruta
lo exporta. Siigo recomienda esperas de **120 s** para la creación de comprobantes.

### 3.2 OBSERVADO (clase A) — TLS de Supabase

El certificado del pooler **no es de confianza por defecto** en el runtime serverless de
Vercel. La verificación TLS está activa y requiere suministrar el CA cert
(`SUPABASE_DB_CA_CERT`). **Nunca revertir a `rejectUnauthorized: false`.**

### 3.3 OBSERVADO (clase A) — Zona horaria

Las fechas de factura se calculan en **`America/Bogota`**. Antes de corregirlo, las
facturas emitidas entre ~19:00 y medianoche salían fechadas al día siguiente.

Deuda conocida: la lógica está **implementada tres veces** (`provetToSiigo.ts`,
`invoiceReconciliation.ts`, `consultationQueue.ts`). Es exactamente la lógica que ya
produjo un bug de producción, ahora triplicada.

### 3.4 OBSERVADO (clase A) — `npm audit fix --force` rompe el build

Subió Next de 14 a 16 en silencio y rompió el build de Vercel. **Nunca ejecutarlo en
este proyecto.** Sigue armado: el audit actual propone `next@16.3.4` como cambio
incompatible.

### 3.5 OBSERVADO (clase A) — Ruido de lockfile en el build, no bloqueante

`next build` emite, en Mac y en CI:

```
⚠ Found lockfile missing swc dependencies, patching...
⨯ Failed to patch lockfile, please try uninstalling and reinstalling next in this workspace
TypeError: Cannot read properties of undefined (reading 'os')
```

**No bloquea**: el build completa con `✓ Compiled successfully` y todas las páginas. Son
entradas de binarios opcionales `@next/swc-*` ausentes del lockfile. Desaparece con la
migración a Next 16. **No intentar arreglarlo con `npm audit fix --force`.**

### 3.6 DOCUMENTADO (clase B) — Retención de logs, vigencia a revisar el 2026-12-01

Runtime logs: **Hobby 1 hora · Pro 1 día · Enterprise 3 días**.

Consecuencia para un sistema fiscal: un fallo de emisión el viernes por la tarde es
indiagnosticable el lunes por la mañana **incluso en Pro**. Subir de plan resuelve el
cumplimiento del ToS, **no** la trazabilidad. Para eso hace falta un log drain externo
u Observability Plus.

Mitigación parcial ya existente: la tabla `invoices` conserva `form_snapshot` y
`observations`, así que el rastro **de negocio** de cada emisión sí persiste. Lo que se
pierde es el rastro **técnico** del fallo.

### 3.7 DOCUMENTADO (clase B) — Plan de Vercel, vigencia a revisar el 2026-12-01

Los equipos Hobby están restringidos a uso **personal no comercial**. La definición de
uso comercial incluye explícitamente cualquier deployment usado para el beneficio
económico de cualquiera implicado en cualquier parte de la producción del proyecto,
mencionando de forma literal a un empleado o consultor pagado que escribe el código, y
lista entre los ejemplos recibir pago por crear, actualizar u hospedar el sitio.

**Este proyecto cumple dos condiciones independientes.** El coste de no corregirlo no es
una multa: Hobby no factura excedentes, **pausa la funcionalidad** hasta que la ventana
de 30 días se reinicia. Para una clínica, eso son días sin poder facturar legalmente.

### 3.8 OBSERVADO (clase A′, local con APIs simuladas) — Memoria de `next start` (2026-10-28)

Medido con `scripts/medir-memoria/`: build de producción, Postgres 16 local con el esquema real, Provet y Siigo
simulados con volumen de producción (250 consultas, 2.000 filas, 200 FV). Detalle y método en
`docs/AUDIT_REPORT.md` §21.3.

| Carga | Sin límite de heap | `--max-old-space-size=320` |
|---|---|---|
| Arranque | 83–94 MB | 84–94 MB |
| 5 PCs (uso real) | máx. 296 MB | máx. 289 MB |
| 25 clientes × 4 (≈ 20× real) | máx. 2.285 MB, no la devuelve | máx. 451 MB, 0 errores |
| `npm exec` delante de `next start` | +78 MB | — |

**Regla:** en un contenedor de 512 MB (Render Starter) hay que fijar `--max-old-space-size=320` y arrancar sin `npm`;
sin el límite, V8 crece hasta provocar un reinicio por falta de memoria. No medido: CPU limitada, emisiones, ejecución
de horas o días, datos reales.

### 3.9 DOCUMENTADO (clase B) — Precios y límites de hosting, vigencia a revisar el 2026-12-01

Leídos el 2026-10-28 en las páginas oficiales (lector externo; el proxy de la sesión no resuelve esos dominios):

| Proveedor | Dato | Fuente |
|---|---|---|
| Vercel Pro | $20/mes con $20 de crédito; CPU activo $0,128/h; memoria $0,0106/GB-h; $0,60/M invocaciones; logs 1 día; Hobby «personal, non-commercial» | https://vercel.com/pricing |
| Vercel | `maxDuration` Pro: 300 s por defecto, 800 s máx. (1800 s beta); memoria máx. 4 GB | https://vercel.com/docs/functions/limitations |
| Railway | Hobby $5 (incluye $5) «personal projects», logs 7 días; Pro $20 (incluye $20) «shipping to production», logs 30 días; $0,00000772/vCPU-s, $0,00000386/GB-s, egress $0,05/GB | https://railway.com/pricing, https://docs.railway.com/reference/pricing/plans |
| Railway | HTTP hasta 15 min si fluyen datos, cierre a los 5 min sin datos; cabecera `X-Real-IP`; regiones California, Virginia, Ámsterdam, Singapur | https://docs.railway.com/networking/public-networking/specs-and-limits, https://docs.railway.com/deployments/regions |
| Render | Instancia 512 MB $7/mes, 2 GB $25/mes; logs Hobby 7 · Pro 14 · Scale 30 días; Free «do not use for production»; regiones Oregón, Ohio, Virginia, Fráncfort, Singapur | https://render.com/pricing, https://render.com/docs/logging, https://render.com/docs/free, https://render.com/docs/regions |

No encontrado en la documentación oficial: límite de tiempo por petición de Render, cabecera de IP del cliente en
Render, y si el espacio de trabajo Hobby de Render (de pago) admite uso comercial.

---

## 4. Cómo actualizar este documento

Cada vez que se capture una respuesta real que contradiga o confirme algo de aquí:

1. Mover el punto de **NO VERIFICADO** o **DOCUMENTADO** a **OBSERVADO**, o corregirlo.
2. Pegar la respuesta cruda, sin resumir y sin datos personales de clientes.
3. Anotar **la fecha y las condiciones** de la captura: sandbox o producción, qué
   `documentTypeId`, qué credenciales.
4. **Declarar la clase.** Si es un límite de plataforma (clase B), ponerle **fecha de
   revisión**. Sin fecha de revisión, un dato de clase B no puede marcarse OBSERVADO.
5. Si el punto queda cubierto por `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` o
   `docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md`, **dejar aquí un puntero, no una copia**.
   Dos fuentes diciendo lo mismo con distinta antigüedad es el fallo que este documento
   existe para evitar.

Un dato observado de clase A gana a la documentación y a lo que asuma un modelo.
Un dato de clase B gana **solo dentro de su vigencia**.
