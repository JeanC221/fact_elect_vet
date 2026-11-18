# Plan NC — Notas crédito, anulación y descargas: hallazgos de la revisión previa al primer uso

- **Fecha:** 2026-11-18. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** plan **aprobado por Jean** (2026-11-18; defaults de §4). Ejecución: `/subtarea NC<n>`. Prefijo `NC` = *Notas Crédito*; no confundir con los `N*` de las auditorías antiguas.
- **Origen:** revisión de lectura del código de anulación total, nota crédito parcial, bloqueos, cola de notas crédito, descargas y consulta DIAN (2026-11-18, sin ejecutar nada contra Siigo ni Provet). Ningún hallazgo emite un documento mal: dos son de operación y contrato, el resto menores.
- Etiquetas: **[CÓDIGO]** leído en el repo · **[MEDIDO]** visto en una corrida real, con su fuente · **No lo sé**.

## 0. Hallazgos

| # | Hallazgo | Fuente |
| :--- | :--- | :--- |
| H-1 | La cola de notas crédito **no conoce la fecha de inicio de la app**. Una NC de Provet cuya consulta se facturó **a mano en Siigo** (anterior al inicio) sin fila en `invoice_claims` sale como «**Falta la factura** · Facture primero la consulta #X» con botón «Ir a la cola». Esa consulta no se puede facturar aquí (queda «Anterior al inicio de la app»), así que la instrucción no se puede cumplir, y a los 3 días hábiles pasa a «Vencida». La ventana es `PROVET_SYNC_WINDOW_DAYS` (5 por defecto), no el inicio | [CÓDIGO] `creditNoteQueue.ts:150,215-217`, `api/credit-note-queue/route.ts:61`; el texto de ayuda `notas` dice «Falta la factura: pulse Ir a la cola y facture primero». No hay emisión posible: `acquireCreditNoteClaim` exige `invoice_claims` en `emitted` (`creditNoteClaims.ts:226-233`) |
| H-2 | La NC **parcial** envía el precio como `taxed_price`. La tabla de campos de `POST /v1/credit-notes` en la referencia de Siigo solo lista `items.price`; `taxed_price` solo se observó en **facturas** (EVIDENCIA §1.7). La anulación total usa `price` (documentado). Ninguna NC parcial ha sido aceptada por Siigo en ningún ambiente | [CÓDIGO] `partialCreditNote.ts:288-299`; `API_SIIGO_REFERENCIA_COMPLETA.md` §4.1; `EVIDENCIA_APIS.md` §1.8 («nunca se ha emitido una nota crédito real») |
| H-3 | Los motivos 5 y 6 de la app («pronto pago», «volumen») no coinciden con la tabla de motivos de Siigo (que lista 1, 2, 3, 4, **6, 7**), y su propio esquema dice 1–6. La contradicción está registrada y sin resolver | [CÓDIGO] `partialCreditNote.ts:40-53`; `EVIDENCIA_APIS.md` §1.8 («Se resuelve con un POST real usando `reason: 7`») |
| H-4 | NC parcial con **429**: reintenta con clave nueva sin reconciliar; está documentado como riesgo abierto | [CÓDIGO] `partial-credit-notes/route.ts:245-262`; `CORTE_PRODUCCION.md` §H 10.24 |
| H-5 | `handleDownload` llama a `URL.revokeObjectURL` justo después del clic y el enlace no se agrega al DOM: en algunos navegadores puede cortar la descarga | [CÓDIGO] `src/app/page.tsx:388-410` |
| H-6 | Una descarga de PDF de factura tardó **19,4 s** en una corrida (3,1 s en otra) y el timeout de la descarga es **30 s**: poco margen | [MEDIDO] `AUDIT_REPORT.md` §13.9 y B4; [CÓDIGO] `siigoApi.ts:313` |
| H-7 | El mensaje de la cola vacía dice «Todo lo finalizado en Provet ya está facturado» aunque lo finalizado esté **antes del inicio** (se factura en Siigo Nube) | [CÓDIGO] `ConsultationQueue.tsx:172` · [MEDIDO] visto por Jean el 2026-11-18 |

**Medido y sin problema (no requiere tarea):** XML y PDF de factura se descargan en producción de solo lectura (`FV-3-19625/19626/19627`, 2026-10-14: HTTP 200, cuerpo JSON `{id, base64}`, que `fetchDocumentFile` ya entiende); el XML de nota crédito da 400 en sandbox y la app lo tiene deshabilitado. Anulación total: sin hallazgos de lectura.

## 1. Tareas

Todas con la rama y los gates de `.claude/CLAUDE.md`. «Δ ≤ 0» = el archivo, si ya pasa de 150 líneas, no crece (la lógica nueva va a un archivo nuevo < 150).

| # | Qué | Archivos | Modelo | `/code-review high` | Criterio de aceptación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **NC0** | Registrar el plan y registrar el prefijo en la skill | `docs/PLAN_NOTAS_CREDITO_PRIMER_USO.md`, `docs/README.md`, `docs/PROJECT_STATE.md`, `.claude/skills/subtarea/SKILL.md` | Haiku | No | ✅ (este commit) |
| **NC1** | **H-1, mapper.** Nuevo estado `outside_app` en la cola de NC: sin `invoice_claims`, con factura ordinaria de Provet **finalizada antes del inicio** (`classifyFinalizedAt(parseFinalizedAt(invoice_date), inicio) === "before"`). Con `unknown`, `after`, sin inicio guardado o con `invoice_claims`, **no cambia nada** (sigue `needs_invoice`, etc.). Mensaje: «La factura de la consulta #X es anterior al inicio de la app (se facturó en Siigo Nube). Haga la nota crédito allí.» Mantiene el aviso de vencida (la obligación DIAN sigue siendo suya) | `src/mappers/creditNoteOutsideApp.ts` (nuevo, < 150) + test; `src/mappers/creditNoteQueue.ts` (253, **Δ ≤ 0**: entra `billingStart` al input y una llamada; extraer líneas equivalentes) + `creditNoteQueue.test.ts` | Sonnet | **Sí** (§2) | Tests RED→GREEN: antes de inicio ⇒ `outside_app`; después ⇒ `needs_invoice` como hoy; fecha ilegible ⇒ `needs_invoice`; inicio `null` ⇒ como hoy; con `invoice_claims` ⇒ como hoy; `ready` y los demás estados intactos |
| **NC2** | **H-1, ruta.** `credit-note-queue/route.ts` lee `readBillingStart()` y se lo pasa al armado. Si no se puede leer, **falla en voz alta** con el 503 que la ruta ya tiene (nunca se interpreta como «sin inicio»). Contrato de la respuesta: el campo nuevo del estado en el esquema Zod del cliente | `src/app/api/credit-note-queue/route.ts` (src/app fuera del límite) + test; `src/mappers/creditNoteQueueView.ts` (132: solo el `z.enum` y la tabla de etiquetas) | Sonnet | No | La respuesta trae `outside_app` para el caso de NC1; con lectura de inicio rota, 503 con mensaje en español; un test de contrato del esquema del cliente con el estado nuevo. Depende de NC1 |
| **NC3** | **H-1, pantalla.** `CreditNoteQueuePanel`: etiqueta **«Hacer en Siigo Nube»** (tono neutro), sin botón ni acción, con el mensaje de NC1. Sin mockup (reusa fila, etiqueta y mensaje existentes): si Jean quiere ver antes, se hace en esa sesión | `src/components/CreditNoteQueuePanel.tsx` (207, **Δ ≤ 0**), `src/mappers/creditNoteQueueView.ts`, tests de render | Sonnet | No | Render con el estado nuevo: etiqueta, mensaje, sin botón; los otros siete estados intactos (tests existentes sin editar). Depende de NC2 |
| **NC4** | **H-1, ayuda.** Pantalla `notas`: la línea «**Falta la factura**» solo para consultas posteriores al inicio, y una línea nueva «**Hacer en Siigo Nube**: la factura es anterior al inicio; la nota crédito se hace en Siigo con el contador. No la emita aquí». Término nuevo en el glosario. Mismo cambio en `docs/ayuda/TEXTOS.md`. Los textos nuevos entran como `porRevisar` y pasan a `aprobado` **solo con el «sí» de Jean en esa sesión** | `src/content/ayuda.ts`, `docs/ayuda/TEXTOS.md`, `docs/ayuda/MANTENIMIENTO.md` (qué texto depende de qué), test de la ayuda | Sonnet | No | `pendientesDeRevision()` lista los textos nuevos hasta la aprobación; ningún texto aprobado queda contradiciendo la pantalla. Depende de NC3 |
| **NC5** | **H-2 y H-3, medición solo SANDBOX.** Script `scripts/probar-nc-parcial-sandbox.ts` (mismas guardas que `probar-p4-credito-sandbox.ts`: `SIIGO_SANDBOX_MODE=true`, usuario `@siigoapi.com`, base exacta, cupo en código, sin reintentos, clave nueva por POST). Pregunta: (a) ¿`POST /v1/credit-notes` acepta `items.taxed_price` o responde con un error que nombre el campo? (b) con `reason: 7`, ¿qué responde? Cada corrida requiere el «sí» explícito de Jean. **Aviso:** el sandbox no timbra, y Siigo exige factura enviada a la DIAN para la NC (`invalid_document`); si ese error tapa la validación de campos, el resultado es «no concluyente» y se anota así | `scripts/probar-nc-parcial-sandbox.ts` (nuevo), `src/test/probarNcParcialSandbox.test.ts` (guardas, como el de A2), `docs/apis/EVIDENCIA_APIS.md` (§1.22, clase A) | Sonnet | No | Guardas probadas; el script se niega a correr sin sandbox; resultado literal en EVIDENCIA (aceptó / rechazó nombrando el campo / no concluyente) |
| **NC6** | **H-2 y H-3, decisión.** Según NC5. Si Siigo rechaza `taxed_price` en NC ⇒ adaptar `toPartialCreditNotePayload` a la forma que acepte, sin romper el cuadre al centavo (guard 3) ni la regla de `sum_total` literal. Si acepta, o es no concluyente ⇒ se cierra sin cambio de código con la nota «primera NC parcial real con el contador presente». Motivos: si Siigo usa 6 y 7 ⇒ mapear 5→6 y 6→7; si no, dejar | `src/mappers/partialCreditNote.ts` (367, **Δ ≤ 0**) + `partialCreditNote.test.ts`; golden nuevo con el payload aceptado | **Opus** | **Sí** (§2) | Evidence gate respondido; `payload_mismatch` y los guards C-19 intactos; si hay cambio, test con el literal capturado **antes** de tocar el código. Depende de NC5 |
| **NC7** | **H-3, opcional y NO por defecto.** Reducir la lista de motivos del cajón a 1, 3 y 4 hasta que NC5/NC6 decidan 5 y 6 | `PARTIAL_ALLOWED_DIAN_REASONS` y el cajón | Sonnet | Sí | Solo con P-NC2 = «sí». Un motivo comercial legítimo se haría entonces en Siigo Nube |
| **NC8** | **H-5.** Extraer `saveBlob(blob, nombre)` (agrega el enlace al DOM, hace clic y **difiere** el `revokeObjectURL`) y usarlo en `handleDownload` | `src/services/browserDownload.ts` (nuevo, < 50) + test con jsdom y reloj falso; `src/app/page.tsx` (src/app fuera del límite) | Haiku | No | El test verifica que el `revoke` ocurre después del clic y del reloj; `handleDownload` sin otra lógica nueva |
| **NC9** | **H-6.** `SIIGO_DOWNLOAD_TIMEOUT_MS` de 30 s a 45 s (el presupuesto de la ruta sigue siendo 55 s con `maxDuration` 60: la ruta ya usa `min(timeout, tiempo restante)`) | `src/services/siigoApi.ts` (380, **Δ 0**) + tests de la constante | Sonnet | No | Tests que fijaban 30 000 se actualizan con su razón; el total sigue ≤ 55 s con el token; relaja un límite, no agrega guard |
| **NC10** | **H-7, opcional.** Corregir el texto de la cola vacía: si hay consultas «Anterior al inicio» (`counts.outside` > 0), decir que «no hay consultas finalizadas después del inicio de la app» en lugar de «ya está facturado». Extraer `QueueEmpty` a su archivo (`ConsultationQueue.tsx` pasa de 544 líneas: Δ < 0) | `src/components/QueueEmptyState.tsx` (nuevo, < 150), `ConsultationQueue.tsx` (**Δ ≤ 0**) + tests | Sonnet | No | Texto nuevo solo con el «sí» de Jean; la cola con datos y los estados de error intactos |

**Orden:** `NC1 → NC2 → NC3 → NC4` (cadena de H-1) · `NC5 → NC6` (H-2/H-3) · `NC8`, `NC9`, `NC10` independientes entre sí y de lo demás · `NC7` solo con P-NC2 «sí». Lo único que puede ir **antes del viernes** sin riesgo es NC1–NC4; ninguna es necesaria para la prueba en vivo si recepción sabe qué ignorar (§3).

## 2. Evidence gate (NC1 y NC6)

| Pregunta | NC1 | NC6 |
| :--- | :--- | :--- |
| 1. ¿Documentado? | Sí: la fecha de inicio y su clasificación ya existen (`billingCutoff.ts`, `docs/AUDIT_REPORT.md` §19, F.1–F.8). No se inventa defensa: se reutiliza `classifyFinalizedAt` | Parcial: la tabla de §4.1 de Siigo lista `price` y no `taxed_price` para NC; los motivos se contradicen dentro de la propia documentación |
| 2. ¿Endpoint o campo nativo? | La fecha de finalización de la factura de Provet (`invoice_date` completo) | Los campos de Siigo para NC (`price`, `taxes`, `reason`) |
| 3. ¿Posible en los datos de la clínica? | Sí: hay facturación a mano en Siigo anterior al inicio (Fase F, consulta #16471). **Medir cuántas NC de los últimos 5 días caen aquí no se hizo** | **No lo sé** hasta NC5 (y NC5 puede ser no concluyente) |
| 4. Radio de daño si se equivoca | Bajo: el estado solo cambia el texto y quita un botón que de todas formas no podía emitir (la emisión exige `invoice_claims` en `emitted`). Peor caso: una NC de una consulta facturada por la app mostrada como «Hacer en Siigo»: no puede ocurrir, porque el estado exige no tener `invoice_claims` | Alto: una NC parcial mal armada se timbra ante la DIAN y no se borra. Por eso Opus, golden y revisión |

## 3. Pendientes manuales (sin tarea de código)

| Cuándo | Quién | Qué |
| :--- | :--- | :--- |
| **Antes del viernes** | 👤 Jean | Decir a recepción: en **Notas crédito**, un ítem «Falta la factura» de una consulta vieja **se ignora** y se avisa al contador (se hace en Siigo Nube). **No emitir ninguna nota parcial** hasta cerrar NC5/NC6 |
| Siempre | 👤 todos | NC parcial con 429: **no reintentar a mano**; revisar primero en Siigo Nube si se creó (H-4) |
| **Viernes, tras la factura controlada** | 👤 Jean + contador | (1) Descargar **PDF y XML** de esa factura; (2) ver **CUFE** y estado DIAN **Aceptada**; (3) con el «sí» explícito de la dueña y del contador, **anular esa misma factura de bajo valor** con nota crédito total; (4) descargar el PDF de la NC y ver su estado DIAN. Es la primera NC real: se anota el resultado en `EVIDENCIA_APIS.md` (cierra el «nunca se ha emitido una nota crédito real») |
| Cuando haya una devolución parcial real | 👤 Jean + contador | Primera NC **parcial** real, con el contador presente y solo después de NC5/NC6 |

## 4. Preguntas abiertas (con default)

| # | Pregunta | Default |
| :--- | :--- | :--- |
| P-NC1 | Una NC de una consulta facturada a mano en Siigo: ¿se muestra en la pestaña con «Hacer en Siigo Nube» (conserva el aviso de vencida) o se oculta? | Se muestra, con el aviso de vencida: la obligación con la DIAN sigue siendo de la clínica |
| P-NC2 | ¿Se limitan los motivos del cajón a 1, 3 y 4 (NC7) mientras no se resuelva la contradicción de 5/6/7? | No. El default sugerido del cajón ya es 1 y los comerciales (5, 6) son raros |
| **P-NC2 — decisión de Jean (2026-11-18)** | | **Se deja pendiente hasta la primera NC parcial real** (con el contador, motivo 1 primero). NC7 no se hace; NC6 va por su rama por defecto. Mientras tanto, recepción no emite NC parcial y cualquier descuento comercial (5, 6) se hace en Siigo Nube. **Frecuencia medida** (`EVIDENCIA_APIS.md` §1.23): 66 NC en 12 meses ≈ 5 al mes, 39 parciales ≈ 3 al mes. **Motivos medidos en Siigo** (§1.24): en 12 meses solo se usaron el 1 (23) y el 2 (21); **nunca 5, 6 ni 7**, así que H-3 no afecta la práctica y NC7 no hace falta. Queda abierto H-2 (`taxed_price` en NC parcial). La primera NC parcial real llegará en semanas, con el contador y motivo 1 |
| P-NC3 | NC5 escribe en el sandbox compartido de Siigo: ¿cuántas corridas se autorizan? | Una por pregunta, cada una con su «sí» de Jean |

## 5. Modelos

| Modelo | Tareas | Por qué |
| :--- | :--- | :--- |
| **Opus** + `/code-review high` | NC6 | Puede cambiar el payload de una nota crédito que se timbra |
| **Sonnet** (NC1 con `/code-review high`) | NC1–NC5, NC7, NC9, NC10 | Cola y pantalla de NC, ayuda, script de medición |
| **Haiku** | NC0, NC8 | Documentación y un helper de navegador |

## Estado de ejecución

| # | Modelo | `/code-review high` | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| NC0 | Haiku | No | ✅ | 2026-11-18 | este commit |
| NC1 | Sonnet | Sí | ✅ | 2026-11-18 | ver `git log` |
| NC2 | Sonnet | No | ✅ | 2026-11-18 | ver `git log` |
| NC3 | Sonnet | No | ✅ | 2026-11-18 | ver `git log` |
| NC4 | Sonnet | No | ✅ (textos aprobados) | 2026-11-18 | ver `git log` |
| NC5 | Sonnet | No | ⏸ script listo; sin acceso al sandbox, no medible (§1.22 queda PENDIENTE; las NC reales no se prueban en producción) | 2026-11-18 | ver `git log` |
| NC6 | Opus | Sí | | | |
| NC7 | Sonnet | Sí | | | (solo con P-NC2 «sí») |
| NC8 | Haiku | No | ✅ (hecha con Sonnet, modelo superior) | 2026-11-18 | ver `git log` |
| NC9 | Sonnet | No | ✅ | 2026-11-18 | ver `git log` |
| NC10 | Sonnet | No | ✅ (texto pendiente del «sí» de Jean) | 2026-11-18 | ver `git log` |
