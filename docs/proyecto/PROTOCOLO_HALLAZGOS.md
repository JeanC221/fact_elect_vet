# Protocolo de hallazgos — cómo decidir si defenderse o implementar

> **Creado el 2026-09-16 (sesión 11).** Este documento existe porque el proyecto
> acumuló once sesiones de trabajo defensivo contra un **tenant de demostración**,
> mientras el proveedor publicaba la solución en sus guías.
>
> **Leer antes de escribir cualquier guard, validación o rama defensiva.**
> Referenciado desde `docs/proyecto/AGENT_DIRECTIVES.md §1.7` y `§1B`.

---

## 0. El error que este documento previene

La integración se construyó midiendo el tenant sandbox de Provet. Ese tenant es
la **demo de Provet de 2021**: `payer_name: TEST CLIENT`, Colorado Springs,
`payer_country_code: US`, `vat_percentage: 12.4%` — una tasa que **no existe en
Colombia**. Es un entorno donde se probó de todo durante años, no un modelo de
cómo opera una veterinaria.

Al mismo tiempo, `docs/apis/EVIDENCIA_APIS.md` ordenaba que **la evidencia observada gana
siempre a la documentación**. La combinación de las dos cosas produjo el fallo:

- "Observado" pasó a significar *"lo que alguien tecleó a mano hace cinco años"*.
- La regla **desincentivaba activamente** volver a leer la doc.
- `docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md` capturó el esquema OpenAPI y **no**
  las guías en prosa, que es donde viven los enums y las convenciones. Su propia
  línea 2581 lista las URLs de esas guías como recurso pendiente. Nadie las
  abrió.

**Coste medido:** dos entradas de `docs/apis/EVIDENCIA_APIS.md` falsificadas (§2.1(e),
§2.8(f)), el pedido de permisos a la clínica mal formulado durante semanas, y el
hallazgo C-18 planteado sobre la pregunta equivocada.

La regla ya está enmendada (clase A′ en `docs/apis/EVIDENCIA_APIS.md`). Este documento es
la parte operativa.

---

## 1. La compuerta — cuatro preguntas antes de escribir un guard

**Un guard no es gratis.** Cada guard en la ruta de emisión puede bloquear una
factura legítima en producción. Un guard escrito contra una forma que solo
produce el tenant demo es puro riesgo: nunca dispara con datos reales, y sí puede
disparar con datos reales que se le parezcan.

Responder las cuatro **por escrito**, en el reporte de sesión:

### 1. ¿Está documentado el comportamiento?

Mirar **primero** `docs/apis/API_PROVET_CLOUD_GUIAS.md` y `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md`.
Si el proveedor documenta el mecanismo, **implementar el mecanismo documentado —
no inventar una defensa.**

> Caso real: se dedicaron once sesiones a inferir la convención de signo de las
> notas crédito. El proveedor la publica, y además expone `credited_invoicerow`,
> que vuelve la inferencia **innecesaria**: el enlace fila-a-fila es explícito.

### 2. ¿Hay un endpoint o campo nativo para esto?

Provet expone, y el código **no usa**: `full_refund/`, `partial_refund/`,
`credited_invoicerow`, `mark_sent/` + `external_sent`, `status__is`,
`consultation.invoice`, `financial_period_lock_date`, `payer_*`, `due_sum`,
`account_number`, webhooks.

Fabricar un sustituto a mano cuando existe uno nativo es el mismo fallo con otra
cara.

### 3. ¿Esta forma puede existir en los datos de la clínica?

Consultar el **registro de artefactos** (§3). Si la forma está listada como
sospechosa de demo: **se registra, no se defiende.**

### 4. Si dispara mal en producción, ¿qué se rompe?

Un guard en la ruta de emisión **bloquea la facturación**. Declarar el radio de
impacto antes de añadirlo.

> **Si no podés responder la 1 y la 3, no estás listo para escribir el guard.**

---

## 2. Orden de consulta de fuentes

| # | Fuente | Para qué | Dónde |
|---|---|---|---|
| 1 | Guías en prosa de Provet | **Enums, convenciones, ciclos de vida, flujos** | `docs/apis/API_PROVET_CLOUD_GUIAS.md` · live: `developers.provetcloud.com/restapi/` |
| 2 | Help Centre de Provet | Comportamiento de la UI que genera los datos | `support.provet.cloud/hc/en-gb/` |
| 3 | Esquema OpenAPI de Provet | **Solo** endpoints, tipos, filtros declarados | `docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md` · live: `developers.provetcloud.com/restapi/0.1/openapi-schema-01.json` |
| 4 | Doc de Siigo | Contrato de emisión, errores, límites | `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` · live: `developers.siigo.com/docs/siigoapi/` (`developers.siigolatam.com` **está muerto**) |
| 5 | Evidencia medida | **Shape** de respuestas, nunca semántica | `docs/apis/EVIDENCIA_APIS.md` |
| 6 | Medición nueva | Cuando 1-5 no alcanzan | `scripts/medir-c18.ts` como plantilla |

**Regla de desempate (clase A′):** la medición gana para el *shape*; la
documentación gana para el *significado*. Una medición contra el sandbox **no
basta** para fijar semántica.

**Changelog de Provet con RSS:** `developers.provetcloud.com/restapi/changelog.rss`.
A la fecha de captura **no hay cambios incompatibles anunciados**.

---

## 3. Registro de artefactos del tenant demo — NO endurecer contra esto

Medido el 2026-09-16 con `scripts/medir-c18.ts` sobre las 52 facturas y 223 filas
del tenant completo, sin filtro de ventana.

| Forma observada | Veredicto | Razón |
|---|---|---|
| `vat_percentage: 12.4%` | **Artefacto** | No existe en Colombia (19/5/0) |
| `payer_country_code: US`, `TEST CLIENT`, fechas 2021 | **Artefacto** | Demo de Provet |
| NC con cabecera **positiva** contra factura positiva (`#6 +125.00`, `#12 +158.28`) | **Sospechoso, sin explicar** | Contradice la convención documentada (NC va en negativo). Hipótesis no verificada: flujo "Credit and invoice again" |
| Abono que **excede** la línea que abona (`invoicerow/3` vale 62.50 qty 1; el abono vale 125.00 qty 2) | **Sospechoso** | No corresponde a ninguna operación normal |
| `quantity: -4.9` en una fila de NC (`row #121`) | **Sospechoso** | Única en el tenant con esa magnitud; las demás negativas son qty −1 o qty positiva |
| `4.45`/`8.90` embebidos en `sum` vs `sum_total` (`row #48`, `#112`, `#113`) | **Sin explicar** | No bloquea nada mientras `sum_total` se lea literal. Candidato a resolver con `?expose_consultation_item` |

**Qué hacer con un artefacto:** registrarlo aquí, dejar que el guard existente lo
frene si ya lo frena, y **no escribir lógica nueva para representarlo**.

---

## 4. Registro de comportamientos reales y documentados — SÍ implementar

| Comportamiento | Estado | Mecanismo documentado |
|---|---|---|
| Nota crédito = factura nueva con `credit_note=true` | **Real** | `full_refund/` · `partial_refund/` |
| Enlace fila de NC → fila original | **Real** | **`credited_invoicerow`** — no leído por el código. Es la base del diseño de `docs/DISENO_NOTA_CREDITO.md` |
| NC en negativo | **Real, documentado** | Help Centre; 4 de 6 NC del tenant cumplen |
| **Filas negativas dentro de una factura ordinaria** | **Real, es una FUNCIÓN** | Permiso **`invoice-negative-amount`** ("Credit items on invoices"). Si la clínica lo activa, aparece en producción |
| NC sobre una NC | **Real, es una función** | Permiso `creat-credit-note-from-credit-note`. Explica NC positiva sobre documento negativo |
| Descuento **dentro** de la fila (`discount_amount` negativo) | **Real, medido** | 26/223 filas. Permiso `settings-discounts`. **No** es una fila negativa aparte |
| Cancelar un pago crea un **pago negativo** | **Real** | `cancel_payment/`. Segundo mecanismo de reversión, no leído |
| Estado 99 = Voided | **Real, enum publicado** | 0/1/2/3/4/99. `status__is` es filtro válido |
| Bloqueo de periodo financiero | **Real** | `financial_period_lock_date`; una NC con fecha anterior **da error de validación** |
| Snapshot del pagador congelado al facturar | **Real** | `payer_*`. Mejor fuente fiscal que `client`, que sí muta |
| Enlace directo consulta→factura | **Real** | `consultation.invoice` |
| Marca de exportado en origen | **Real** | `mark_sent/` + `external_sent__is_null=true` |
| Cantidades fraccionarias (0.028, 0.1) | **Real** | Dosificación veterinaria; Siigo limita `quantity` a 2 decimales |

---

## 5. Brecha a producción — qué cambia cuando entren las credenciales reales

Objetivo declarado: **que los cambios al conectar producción sean mínimos.** Esto
es lo que hoy separa al proyecto de eso, ordenado por lo que más duele si se
descubre tarde.

### 5.1 Bloqueantes que NO dependen de código

| # | Qué | Acción |
|---|---|---|
| 1 | Permisos de Provet | Pedir a la clínica **tres claves exactas**: `settings-items`, `settings-department`, `settings-department-finance`. **No es una sola petición genérica de "Settings"** |
| 2 | Convención real de la clínica | Preguntar a la dueña: *"cuando devuelven plata o corrigen una factura cerrada, ¿usan la función de nota crédito, editan la factura, o lo anotan de otra forma?"*. Una respuesta colapsa media docena de ambigüedades |
| 3 | ¿Está activo `invoice-negative-amount`? | Decide si las filas negativas en facturas ordinarias van a existir en producción |
| 4 | Credenciales de producción Siigo/Provet | Las gestiona la dueña, no Jean. Confirmar cada vez |
| 5 | Plan de Vercel | Hobby incumple los ToS por dos vías; el modo de aplicación es **pausa del servicio**, no multa |

### 5.2 Lo que sí es código, y no está hecho

| # | Qué | Por qué importa en producción |
|---|---|---|
| 1 | **Procedencia de la fila** | `QuickEditItem` es `{code,name,quantity,lineTotal}`: no lleva de qué factura vino ni si esa factura es NC. Por eso la cabecera (solo ordinaria) y las líneas (ordinaria+NC) no cuadran. Es el bug estructural de C-18 |
| 2 | ✅ **`credited_invoicerow`** — leído desde 2026-09-22 (C-19) | Sin él, el neteo de una NC no es derivable. Con él, es explícito |
| 3 | **Filtro `status__is`** | Hoy no se filtra por estado. Una factura en Draft (0) o Voided (99) puede entrar a la cola |
| 4 | **`financial_period_lock_date`** | En la frontera de mes, Provet rechaza. Hoy no se consulta. Se manifiesta el día 1 y nadie lo espera |
| 5 | **`invoice_date` vs `created`** | La fecha contable es `invoice_date`; `created` **no sirve para contabilidad** según la doc. La cola usa `con.created` |
| 6 | **`payer_*` en vez de `client`** | Para un documento fiscal, el snapshot congelado es la fuente correcta |
| 7 | **Forma del `stamp` con CUFE** | **Nadie la ha visto nunca.** Es el mayor riesgo de sorpresa en la primera emisión real. El contrato de tolerancia ya falla loud si falta el CUFE, que es lo correcto, pero significa que la primera emisión puede fallar hasta ajustar el schema |
| 8 | ✅ **NC parcial** — implementada 2026-09-22 (C-19) | `toCreditNotePayload` está cableado a anulación total: `reason: 2` siempre, e `items` espejo de **toda** la factura. No puede expresar una devolución parcial |
| 9 | **`reason` DIAN** | Provet no trae el motivo. **Son SEIS códigos, no cinco: el Anexo Técnico 1.9 eliminó "Otros".** El concepto 2 exige NC referenciada (regla CBF03a). Resuelto en `docs/DISENO_NOTA_CREDITO.md §5` con dropdown y default sugerido |
| 10 | **Secuenciación factura→NC** | La NC de Siigo exige el **GUID de la factura ya emitida**. **Resuelto en diseño:** la ventana de fallo era artefacto de asumir una sola acción; con la NC como ítem propio y una precondición, `invoice_claims` no se toca. Ver `docs/DISENO_NOTA_CREDITO.md §3/§4`. **Nueva restricción encontrada:** Decreto 1074 art. 2.2.2.53.4 par. 3 — no se puede aplicar NC a factura con evento de aceptación |
| 11 | **Sin tests de render** | `vitest.config.ts` sigue en `environment: "node"`, sin jsdom. Ningún cambio de UI tiene test. Deuda acumulada de C-11/C-16 |
| 12 | **Webhooks** | Eliminarían el polling. Triggers 9 (Invoice), 45 (Consultation finalized), 23 (Invoice row delete), 60 (extra fee tras finalizar) |

### 5.3 Lo que NO hay que hacer al conectar producción

- **No** endurecer contra nada del §3 sin volver a medir contra datos reales.
- **No** asumir que el signo de la NC es ambiguo: la doc dice negativo. Si los
  datos de la clínica lo confirman, la ambigüedad desaparece y §5.2/1-2 se
  vuelven sencillos.
- **No** reintroducir la regla "observado gana siempre".
- **No** emitir en producción sin resolver §5.2/7 primero, o la primera factura
  real falla en el parseo del `stamp`.

---

## 6. Cómo mantener esto vivo

1. Cuando una medición contradiga la doc, **anotarlo aquí en §3 o §4**, no
   reescribir la doc capturada.
2. Cuando entren datos reales de la clínica, **re-correr `scripts/medir-c18.ts`**
   y reclasificar §3: lo que siga apareciendo deja de ser artefacto.
3. Cuando Provet publique un cambio (RSS del changelog), **recapturar las guías**
   desde la lista de URLs de `docs/apis/API_PROVET_CLOUD_GUIAS.md §Índice`, no desde cero.
4. **Ningún documento de gobernanza se duplica en el conocimiento del Project de
   Claude.** El repo es la única fuente. Esa duplicación ya hizo que un agente
   leyera un `.clinerules` viejo (hoy `docs/proyecto/AGENT_DIRECTIVES.md`) durante varias sesiones.
