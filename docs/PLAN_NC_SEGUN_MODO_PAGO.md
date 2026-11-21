# Encargo: la pestaña «Notas crédito» según la forma de pago (contado / crédito)

Para una sesión nueva. Redactado el 2026-11-21 tras la revisión de la pestaña. **Este documento no parte el trabajo en
tareas, no asigna modelos y no elige skill: eso lo decide la sesión que lo reciba** (`docs/proyecto/AGENT_WORKFLOW_RULES.md` §4
y `.claude/CLAUDE.md`). Aquí van el problema, la regla que se quiere, la configuración de cada modo y lo que hay que decidir.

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

## 4. Decisiones abiertas (la sesión debe preguntarlas a Jean antes de implementar)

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
