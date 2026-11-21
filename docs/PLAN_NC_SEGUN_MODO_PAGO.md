# Encargo: la pestaña «Notas crédito» según la forma de pago (contado / crédito)

- **Fecha:** 2026-11-21. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** **aprobado por Jean el 2026-11-21** («sí a todo
  lo recomendado»: decisiones 1–8 en §10; aún sin código). Prefijo **NP** (NC según forma de Pago). Ejecución: `/subtarea NP<n>`.

Redactado el 2026-11-21 tras la revisión de la pestaña. §1–§8 son el encargo original (problema, regla, configuración,
decisiones). La sesión de planificación del 2026-11-21 añadió §9–§14: hallazgos verificados en el código, decisiones de
Jean, evidence gate, tamaños, tabla de microtareas con modelo y skill, y estado de ejecución.

---

## 1. Por qué existe este encargo

La clínica empieza a emitir desde la app con **Ajustes → Catálogo → Forma de pago de la factura = «Crédito, con abono
posterior en Siigo Nube»** (Plan A2, `docs/PLAN_A2_FACTURA_CREDITO.md`). Con ese ajuste, **toda factura nueva** se guarda con
`invoices.payment_mode = 'credito'` y la app **bloquea su anulación y sus notas crédito** (`creditModeBlock.ts`, 409
`credit_mode_invoice`): se hacen a mano en Siigo Nube.

La pestaña «Notas crédito» se escribió pensando en el modo contado (la app emite la nota). Con el modo crédito activo, casi
todas sus filas quedan en un callejón sin salida. Hallazgos, verificados leyendo el código (**no se observó producción**):

| # | Hallazgo | Dónde |
| :--- | :--- | :--- |
| H1 | Una devolución de una factura a crédito se clasifica `ready` («Lista para emitir»). El bloqueo es **solo de pantalla**: el botón sale apagado con «Factura a crédito». El servidor la rechaza si se intenta. | `creditNoteQueue.ts` (estado), `CreditNoteQueueRow.tsx` (`creditBlock`), `creditModeBlock.ts` |
| H2 | **No hay forma de cerrar esa fila.** La nota se hace en Siigo y la app no se entera (no hay vínculo Siigo ↔ devolución de Provet). La fila queda en la lista, roja pasado el plazo, para siempre. «Ya la hice en Siigo» solo se ofrece en `outside_app`, y el servidor **ignora** marcas sobre otros estados. | `CreditNoteQueueRow.tsx` (`Action`), `creditNoteQueue.ts` (`outsideMarkedIds`) |
| H3 | La pantalla decide el bloqueo con la forma de pago que encuentra en **la página de Historial ya cargada**. Si la factura no está en esa página, la pantalla no sabe nada: deja el botón activo y es el servidor quien rechaza (error 409 al pulsar). La regla depende del tamaño de página. | `page.tsx` (`cnRowContext`: `creditBlock` solo si `inv` está en la página), comentario en `CreditNoteQueuePanel.tsx` |
| H4 | Una devolución **total** de una factura a crédito dice «Anule la factura desde el historial» y ofrece «Ir a la factura», pero ahí «Anular factura» está apagado. Instrucción contradictoria. | `creditNoteQueue.ts` (`full_reversal`), `InvoiceHistory.tsx` |
| H5 | La pestaña y la guía no dicen en qué modo está la clínica. El personal ve filas bloqueadas sin saber que es consecuencia de un ajuste. | — |
| H6 | La marca «Ya la hice en Siigo» (ya en producción desde el PR 125) está pensada solo para `outside_app`. | `docs/PROJECT_STATE.md` («Notas crédito: propuestas 1, 2, 4, 5, 6, 7 y 9») |

---

## 2. Objetivo

Que lo que la pestaña muestra, ofrece y cuenta **dependa de la forma de pago**, con una sola regla, probada, usada igual por
pantalla y servidor, y sin ninguna fila sin salida.

### 2.1 Principio que se propone (a validar con Jean)

Hay **dos** cosas distintas y no se deben mezclar:

1. **El selector de Ajustes** (`catalog_mapping.invoice_payment_mode`) decide cómo se emiten las facturas **de ahora en
   adelante**. Gobierna la configuración, el encuadre de la pestaña (aviso, textos) y lo que ve quien configura.
2. **La forma de pago guardada de cada factura** (`invoices.payment_mode`, escrita una vez al emitir) decide qué se puede
   hacer con **esa** factura. Tras cambiar el selector conviven facturas de contado y de crédito, y las viejas no cambian.

Por eso la regla de cada fila debe salir de **la factura**, no del selector. El selector solo decide el encuadre y la
configuración. (Esto ya es así en `creditModeBlock.ts`; falta llevarlo a la cola y a la pantalla.)

### 2.2 Regla por fila (propuesta de partida; la sesión la afina)

Una función pura única (sugerencia: nuevo mapper, no más de 150 líneas), con tests, que reciba el modo de la factura y el
estado de la cola y responda qué se puede hacer. Pantalla y servidor la comparten.

| Modo guardado de la factura | Estado de la cola | Emitir nota en la app | Anular en la app | «Ya la hice en Siigo» | Texto que acompaña |
| :--- | :--- | :--- | :--- | :--- | :--- |
| contado | lista | **Sí** | Sí | No | — |
| contado | devolución total | No | **Sí** (Historial) | No | «Anule la factura desde el historial» |
| crédito | lista | **No** | No | **Sí** (nuevo) | «A crédito: la nota se hace en Siigo Nube con el área que corresponde» |
| crédito | devolución total | No | No | **Sí** (nuevo) | Texto nuevo; hoy contradice al Historial (H4) |
| desconocido (`NULL` o sin fila) | lista / total | No | No | **Por decidir** | «No se pudo confirmar cómo se emitió…» |
| (sin factura de la app) | `outside_app` | No | No | Sí (ya existe) | «Se facturó antes de usar la app» |
| (sin factura de la app) | `needs_invoice` | No | No | No | «Facture primero…» |
| cualquiera | en curso / incierta / rechazada / bloqueada / inválida | No | No | No | Sin cambios |

Requisito de seguridad para el servidor: **«Ya la hice en Siigo» solo puede aplicarse a una fila para la que la regla diga
que se hace fuera de la app**, y ese dato lo debe derivar el servidor (de `invoices.payment_mode`), nunca el navegador. Una
marca sobre una fila que la app sí podría emitir (contado) debe seguir ignorándose, como hoy. Evidence gate obligatorio
(`.claude/CLAUDE.md` §Evidence gate), incluido el radio de daño: una marca equivocada oculta una devolución que sigue vencida
ante la DIAN.

### 2.3 El modo debe viajar en la cola

Para cerrar H3, la respuesta de `GET /api/credit-note-queue` debería traer, por fila, el modo guardado de su factura
(una lectura de `invoices.payment_mode` por los `siigoInvoiceId` de la cola), en lugar de que la pantalla lo deduzca del
Historial cargado. Si esa lectura falla: 503 en español, nunca «sin dato» tomado como «contado» (misma política que las marcas).

---

## 3. Configuración en cada caso

Pantallas: **Ajustes → Catálogo** (selector y forma de crédito) y **Ajustes → Mapeo** (formas de pago de Provet). Solo
administración. Un cambio de selector queda auditado y los computadores deben recargar (≈ 1 minuto).

### 3.1 Modo CONTADO

| Ajuste | Valor |
| :--- | :--- |
| Forma de pago de la factura | **Contado (forma de pago de Provet)** |
| Forma de pago de crédito en Siigo | No aplica (se ignora; conviene ocultarla o deshabilitarla) |
| Mapeo de formas de pago | **Obligatorio**: cada medio de Provet (efectivo, datáfono, transferencia…) mapeado a una forma de Siigo; sin mapear no se emite |
| Recibos de abono | No hay. «Recibo pendiente/hecho» no aplica |
| Factura emitida | Un pago con la forma real del medio de Provet |
| Notas crédito | La app **emite** la parcial; **anula** la total desde el Historial |
| Pestaña «Notas crédito» | «Emitir nota crédito» activo; «Anular factura» activo; «Ya la hice en Siigo» solo en `outside_app` |
| Riesgo | Es el comportamiento anterior; las facturas viejas emitidas a crédito siguen bloqueadas fila a fila |

### 3.2 Modo CRÉDITO

| Ajuste | Valor |
| :--- | :--- |
| Forma de pago de la factura | **Crédito, con abono posterior en Siigo Nube** |
| Forma de pago de crédito en Siigo | **Obligatoria**: «Clientes Nacionales» (forma con `due_date: true`); el servidor valida que exista, esté activa y sea de crédito |
| Mapeo de formas de pago | No decide la forma de la factura (sale **un** pago, el de crédito, por el total, con vencimiento el mismo día); el medio real queda guardado para el recibo («Forma real del pago») |
| Recibos de abono | Se hacen **a mano en Siigo**; en el Historial, «Recibo pendiente» → «Recibo hecho»; control diario: cartera = 0 |
| Facturas emitidas | `payment_mode = 'credito'` |
| Notas crédito y anulaciones | **Se hacen en Siigo Nube**, no en la app (servidor y pantalla las bloquean) |
| Pestaña «Notas crédito» | Es un **recordatorio con plazo**: sin «Emitir» ni «Anular» (decidir ocultar o apagar), con «Ya la hice en Siigo» (nuevo) para cerrar la fila |
| Riesgo | Si no se cierra la fila (H2) la lista crece sin fin y todo queda en rojo |

### 3.3 Después de cambiar el selector

Conviven los dos tipos de factura. Cada fila se comporta según **su** factura (§2.1). Debe poder verse en la pestaña, de forma
discreta, qué filas son de contado y cuáles de crédito, y en qué modo está configurada la clínica hoy.

---

## 4. Decisiones abiertas (respondidas por Jean el 2026-11-21: ver §10)

1. **Ocultar o apagar** «Emitir nota crédito» y «Anular» en filas a crédito. Hoy se apagan con el motivo escrito.
2. **«Forma de pago sin confirmar»**: ¿se permite «Ya la hice en Siigo»? Sin él, esas filas tampoco salen.
3. **Qué significa marcar** una nota de factura a crédito ya abonada: ¿qué pasa con el recibo? Pregunta **K-P4**, sin
   respuesta de contaduría (`docs/ayuda/GUIA_CREDITO.md` «NO LO SÉ»). La marca no debe afirmar nada sobre el recibo.
4. **Número de la nota en Siigo** al marcar: hoy es opcional (≤ 40). ¿Obligatorio en las de crédito, que sí tienen recibo?
5. **Aviso de modo** en la pestaña («Modo actual: crédito…»): ¿dónde y con qué texto?
6. **Devolución total de una factura a crédito**: texto y botón (H4).
7. **Textos**: los términos «Hacer en Siigo Nube», «Factura a crédito», «Recibo hecho» y «Forma de pago sin confirmar» están
   **aprobados** por Jean en `ayuda.ts` y `TEXTOS.md`; cualquier cambio de texto necesita su «sí». En la app, toda indicación de
   a quién acudir dice **«al área que corresponde»** (decisión del 2026-11-21).

---

## 5. Restricciones del repo que aplican

- `.claude/CLAUDE.md` manda: Evidence gate antes de cualquier guarda, tests primero (confirmar la fase roja), tres gates
  (`npx tsc --noEmit`, `npx vitest run`, `env -u NODE_ENV npx next build`), límite de **150 líneas** por archivo en
  `src/services`, `src/mappers` y `src/components`, mappers puros, **contrato de refresco** de todo dato del servidor en
  pantalla (cola de notas: se lee al abrir, tras escribir y con «Actualizar»; sin sondeo por H-15).
- Si hay cambio de base, el SQL se corre **a mano en Supabase antes del merge** (`docs/sql/`), con un test de forma
  (`src/test/…Schema.test.ts`) y verificación V1–V3 como `SQL_NC_hechas_en_siigo.sql`. Un cambio de servidor que nombre una
  tabla o columna nueva da 503 si el SQL no corrió.
- `stamp.send` de una nota crédito es **siempre `true`**. No se toca la emisión.
- **Un merge a `main` despliega a producción.** Solo con el «mergea» explícito de Jean.
- Actualizar `docs/PROJECT_STATE.md` (`### Resolved` y `## Last Update`) con los gates en verde. Sin atribución a IA en commits y PR.
- Documentos que hay que mantener coherentes: `docs/ayuda/GUIA_NOTAS_CREDITO.html`, `docs/ayuda/GUIA_CREDITO.md`,
  `docs/ayuda/TEXTOS.md`, `src/content/ayuda.ts`.

---

## 6. Criterios de aceptación (observables)

1. Con el selector en **crédito**, ninguna fila de una factura a crédito queda sin una acción que la cierre.
2. Con el selector en **contado**, nada de lo que hoy funciona para facturas de contado cambia.
3. La regla de §2.2 vive en **un** lugar, con tests de la tabla completa, y la usan pantalla y servidor.
4. El servidor **no confía** en el modo que diga el navegador; una marca sobre una fila que la app sí puede emitir se ignora.
5. Una factura que no está en la página de Historial cargada se comporta igual que si lo estuviera (cierra H3).
6. Mensajes en español, sin códigos crudos; ningún estado con instrucciones contradictorias (cierra H4).
7. Cambiar el selector no altera filas de facturas ya emitidas.

## 7. Fuera de alcance

Emitir recibos de caja desde la app (decisión del Plan A2: no), cambiar `stamp.send`, tocar la emisión de facturas, y
cualquier escritura en Provet o Siigo.

---

## 8. Dónde mirar

`src/mappers/creditNoteQueue.ts` · `src/mappers/creditNoteQueueSummary.ts` · `src/components/CreditNoteQueueRow.tsx` ·
`src/components/CreditNoteQueuePanel.tsx` · `src/app/page.tsx` (`cnRowContext`, `creditBlock`) ·
`src/mappers/creditModeView.ts` · `src/services/creditModeBlock.ts` · `src/mappers/paymentMode.ts` ·
`src/components/PaymentModeSetting.tsx` · `src/app/api/credit-note-queue/route.ts` ·
`src/app/api/credit-note-outside-marks/route.ts` · `src/services/creditNoteOutsideMarks.ts` ·
`docs/PLAN_A2_FACTURA_CREDITO.md` (§2 configuración, §5 bloqueo) · `docs/ayuda/GUIA_CREDITO.md`.

---

## 9. Hallazgos verificados en el código (2026-11-21)

Lectura del código en `0906082`. No se observó producción.

| # | ¿Se confirma? | Evidencia |
| :--- | :--- | :--- |
| H1 | Sí | `creditNoteQueue.ts:227` devuelve `ready` sin mirar el modo; la pantalla solo apaga el botón (`CreditNoteQueueRow.tsx:402`); el servidor rechaza en `creditNoteClaims.ts:234` e `invoiceClaims.ts:330` (`assertCreditNoteAllowedByPaymentMode`) |
| H2 | Sí | `creditNoteQueue.ts:211`: `outsideMarked` solo dentro de `outside_app`; `Action` (`CreditNoteQueueRow.tsx:391`) solo lo ofrece ahí. La marca sobre otra fila se guarda y no hace nada |
| H3 | Sí | `page.tsx:189`: `creditBlock: inv ? … : undefined`. Del mismo origen sale `invoiceNumber`, que también falta fuera de la página |
| H4 | Sí | El bloqueo solo se aplica si la fila es `actionable` (`Row:402`): `full_reversal` nunca lo recibe y sigue diciendo «Anule la factura desde el historial», mientras `InvoiceHistory.tsx:445` apaga «Anular factura» |
| H5 | Sí | El panel no recibe el modo; `ayuda.ts:185-186` dice «En las demás, pulse **Emitir nota crédito**» |
| H6 | Sí | Comentarios de `creditNoteQueue.ts:113-117` y de `credit-note-outside-marks/route.ts`; bloque en `PROJECT_STATE.md` «propuestas 1, 2, 4, 5, 6, 7 y 9» |
| H7 (nuevo) | Sí | El chip «N listas para emitir» (`creditNoteQueueSummary.ts:280`) y el aviso «Hay que emitir la nota crédito antes de N días» (`CreditNoteQueuePanel.tsx:553`) cuentan como emitibles las filas `ready` a crédito |
| H8 (nuevo) | Sí | `AnnulmentDetectorPanel.tsx:148` dice «anúlela desde el historial (botón «Anular»)» sin mirar el modo: es la misma contradicción que H4 en otro panel |
| H9 (nuevo) | — | Cerrar la fila de forma automática leyendo `GET /v1/credit-notes` (campo `invoice`) no es fiable: el cruce Provet ↔ Siigo medido salió **no concluyente** (`EVIDENCIA_APIS.md` §1.24) y una factura puede tener varias parciales |

Precisiones al encargo:

- La autoridad de la emisión **sigue siendo** `assertCreditNoteAllowedByPaymentMode`, dentro de la transacción del claim. La
  función de NP1 decide la cola y la pantalla, no la sustituye; un test de contrato obliga a que coincidan (solo `contado`
  emite).
- §2.2, fila contado/lista, «Anular: Sí» no aplica: una fila `ready` es parcial. «Anular» solo tiene sentido en `full_reversal`.
- El `POST` de la marca no se valida contra el modo: solo recibe `provetCreditNoteId` y no conoce la factura. La marca se
  guarda y se aplica **al leer** la cola con el modo que lee el servidor (`invoices.payment_mode`), como hoy en `outside_app`.

## 10. Decisiones de Jean (2026-11-21: «sí a todo lo recomendado»)

| # | Decisión |
| :--- | :--- |
| 1 | **Ocultar** «Emitir nota crédito» y «Anular» en las filas a crédito o sin confirmar; la insignia dice «Factura a crédito» / «Forma de pago sin confirmar» |
| 2 | «Forma de pago sin confirmar» **sí** permite «Ya la hice en Siigo» |
| 3 | La marca **no afirma nada del recibo** (K-P4 sin respuesta). El diálogo dice solo que la nota crédito ya está hecha en Siigo Nube. No se guarda dato del recibo |
| 4 | Número de la nota en Siigo: **opcional** también en crédito, pedido de forma destacada en el diálogo. Sin guarda en el servidor |
| 5 | Aviso de modo en el `Alert` informativo que ya hay sobre la tabla: «Modo actual: crédito. Las notas de facturas a crédito se hacen en Siigo Nube con el área que corresponde; márquelas con «Ya la hice en Siigo».» El modo llega en `meta` de la cola (mismo refresco) |
| 6 | Devolución total de una factura a crédito: insignia «Factura a crédito», nota «A crédito: anúlela en Siigo Nube con el área que corresponde.» (el `annulShort` ya aprobado) y solo el botón «Ya la hice en Siigo» |
| 7 | Textos nuevos solo dos (aviso de 5 y diálogo por motivo de 3); entran como `porRevisar` hasta el «sí» de Jean. El resto reutiliza términos aprobados |
| 8 | H8 entra en el alcance como NP6 |

## 11. Evidence gate — «Ya la hice en Siigo» en filas a crédito o sin confirmar

1. **¿Documentado?** Plan A2 §5: las notas crédito de una factura a crédito se hacen en Siigo Nube; `creditModeBlock.ts` lo
   implementa (default de K-P4). No hay vínculo nativo fiable Siigo ↔ devolución de Provet (H9): la marca manual es la salida.
2. **¿Endpoint o campo nativo?** Provet no tiene campo «nota hecha en Siigo» y escribir en Provet está fuera de alcance (§7).
   Se reutiliza `credit_note_outside_marks` (`docs/sql/SQL_NC_hechas_en_siigo.sql`); no hay tabla nueva.
3. **¿Posible en los datos de la clínica?** Sí. El selector de producción está en crédito (§1): toda factura nueva queda
   `payment_mode = 'credito'`. Medido: ≈ 3 parciales y ≈ 2 totales al mes (`EVIDENCIA_APIS.md` §1.23). `PROTOCOLO_HALLAZGOS.md`
   §3 clasifica la NC de Provet como **Real**, no como artefacto del demo.
4. **Radio de daño.** Una marca falsa oculta una devolución que sigue pendiente ante la DIAN (sobredeclaración). Mitigación:
   lista de marcadas con «Deshacer», auditoría `credit_note.mark_outside` con la persona y número de Siigo opcional. Si la
   política ve contado donde hay crédito, la marca se ignora y la fila sigue visible (fallo seguro; el servidor sigue dando
   409 al emitir). Si no se puede leer el modo: 503, nunca «contado». No toca la emisión ni `stamp.send`.

## 12. Tamaños (`wc -l` el 2026-11-21)

| Archivo | Líneas | Regla |
| :--- | ---: | :--- |
| `src/mappers/creditNoteQueue.ts` | 244 | No crece (Δ ≤ 0) |
| `src/components/CreditNoteQueuePanel.tsx` | 156 | No crece (Δ ≤ 0) |
| `src/mappers/paymentMode.ts` | 158 | No se toca |
| `src/mappers/creditNoteQueueView.ts` | 137 | Hasta 150 |
| `src/mappers/creditNoteQueueSummary.ts` | 92 | Hasta 150 |
| `src/components/CreditNoteQueueRow.tsx` | 88 | Hasta 150 |
| `src/mappers/creditNoteOutsideMark.ts` | 82 | Hasta 150 |
| `src/components/CreditNoteOutsideDialog.tsx` | 46 | Hasta 150 |
| Archivos nuevos (`creditNoteRowPolicy.ts`, `invoicePaymentModes.ts`) | — | < 150 |
| `src/app/**` | — | Fuera del límite |

## 13. Tabla final de microtareas

Sin SQL a mano en ninguna: `invoices.payment_mode` existe desde `SQL_P4_modo_pago.sql` (2.ª corrida 2026-11-12) y la tabla de
marcas no cambia (decisión 3: no se guarda nada nuevo).

| Tarea | Qué | Archivos | Tests primero (RED) | Depende de | Modelo | Skill | `/code-review high` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| NP0 | Registrar el plan (estado, decisiones, tabla) y el prefijo NP en la skill | este plan, `.claude/skills/subtarea/SKILL.md`, `docs/PROJECT_STATE.md` | — | — | Haiku | — | No |
| NP1 | Mapper puro `creditNoteRowPolicy.ts`: (estado, modo de la factura, marca) → emitir / anular / «Ya la hice en Siigo» / etiqueta / nota. Toda la tabla §2.2 con las decisiones de §10 | `src/mappers/creditNoteRowPolicy.ts` (nuevo) | `src/test/creditNoteRowPolicy.test.ts`: tabla §2.2 completa; contrato con `creditModeBlock` (solo `contado` emite) | NP0 | Opus | `/subtarea NP1` | Sí |
| NP2 | Servidor: la cola lee `invoices.payment_mode` en una consulta (`invoice_id = ANY($1)`); si falla, 503 en español. Cada fila lleva `invoicePaymentMode`; la marca se aplica según NP1; `meta` lleva el modo actual del selector; el esquema Zod estricto suma los campos | `src/services/invoicePaymentModes.ts` (nuevo), `src/app/api/credit-note-queue/route.ts`, `creditNoteQueue.ts` (Δ ≤ 0), `creditNoteQueueView.ts` | Marca en crédito/`ready` y crédito/`full_reversal` cierra la fila; marca en contado/`ready` se ignora; modo `NULL` o sin fila permite cerrar (decisión 2); lectura caída ⇒ 503, nunca «contado»; esquema de la respuesta | NP1 | Opus | `/subtarea NP2` | Sí |
| NP3 | Fila: la política sale de `item`, no de `ctx.creditBlock` (se quita de `CreditNoteRowContext` y de `page.tsx`: cierra H3). Ocultar «Emitir»/«Ir a la factura» en crédito o sin confirmar (decisión 1, 6); «Ya la hice en Siigo» en esas filas | `CreditNoteQueueRow.tsx`, `CreditNoteQueuePanel.tsx` (Δ ≤ 0), `src/app/page.tsx` | Presentación sobre el mapper (sin jsdom): acciones y textos por fila | NP2 | Sonnet | `/subtarea NP3` | No |
| NP4 | Chips y aviso de modo (H5, H7): chip «N a crédito: hacer en Siigo Nube», «listas» sin las de crédito, aviso de la decisión 5 desde `meta`. Refresco: el de la cola (al abrir, tras escribir, «Actualizar») | `creditNoteQueueSummary.ts`, `CreditNoteQueuePanel.tsx` (Δ ≤ 0) | `creditNoteQueueSummary`: las filas a crédito no cuentan como «listas»; texto del aviso por modo | NP2 | Sonnet | `/subtarea NP4` | No |
| NP5 | Diálogo «Ya la hice en Siigo» por motivo (`outside_app` / crédito / sin confirmar); nada sobre el recibo (decisión 3); número opcional y destacado (decisión 4) | `CreditNoteOutsideDialog.tsx`, `creditNoteOutsideMark.ts` | Texto por motivo; ninguno menciona el recibo | NP3 | Sonnet | `/subtarea NP5` + `ux-copy` | No |
| NP6 | `AnnulmentDetectorPanel` coherente con el modo (H8) | `AnnulmentDetectorPanel.tsx` (+ el mapper que use) | En crédito o sin confirmar el texto no dice «desde el historial» | NP2 | Sonnet | `/subtarea NP6` | No |
| NP7 | Documentos y ayuda coherentes; textos nuevos como `porRevisar` | `src/content/ayuda.ts`, `docs/ayuda/TEXTOS.md`, `docs/ayuda/GUIA_NOTAS_CREDITO.html`, `docs/ayuda/GUIA_CREDITO.md` | Tests existentes de `ayuda` | NP3, NP4, NP5, NP6 | Sonnet | `/subtarea NP7` | No |

Por qué cada modelo (`AGENT_WORKFLOW_RULES.md` §4): NP1 y NP2 deciden qué devolución puede salir de la alerta ante la DIAN
(autorización) y NP2 cambia el contrato de la API: **Opus**. NP3–NP6 son UI y textos sobre una lógica ya probada: **Sonnet**.
NP7 son más de 1–3 líneas en cuatro documentos con términos aprobados: **Sonnet**, no Haiku. NP0 es solo documentación: **Haiku**.

## 14. Estado de ejecución

| Tarea | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- |
| NP0 | ✅ | 2026-11-21 | `caff5a2` |
| NP1 | ✅ | 2026-11-21 | `b0850ef` |
| NP2 | ✅ | 2026-11-21 | `7a79a4a` |
| NP3 | ✅ | 2026-11-21 | `4cbd943` |
| NP4 | ✅ | 2026-11-21 | `16b6a7d` |
| NP5 | ✅ (textos aprobados por Jean el 2026-11-21) | 2026-11-21 | `6404f52` |
| NP6 | ✅ | 2026-11-21 | `3d0b82a` |
| NP7 | ✅ (textos aprobados por Jean el 2026-11-21) | 2026-11-21 | (pendiente) |
