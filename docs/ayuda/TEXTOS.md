# Ayuda en la app — textos (v3, tono recepción) · 2026-10-21

Cada pantalla tiene solo tres partes: **Para qué sirve** (1 línea), **Cómo se usa** (3-5 pasos), **Si algo sale mal** (1-3 viñetas).
Todo lo demás (significado de cada estado) va al **glosario**, que sale en los «?» con globo.
Botones y estados: texto exacto de pantalla, verificado en `src/` (ver `INVENTARIO.md`).

- **⚑** = texto fiscal o contable: queda oculto («Texto en revisión») hasta que Jean lo apruebe.
- **Avisar a:** siempre «administración». Para fallas técnicas: «soporte técnico».
- **Pagos y formas de pago:** factura a crédito (A2), texto aprobado el 2026-11-16 en `docs/ayuda/GUIA_CREDITO.md`.

---

# PARTE 1 · GUÍA DE RECEPCIÓN (~2 minutos)

## Su día en 4 pasos
1. Entre con su correo y contraseña.
2. En **Por facturar**, deje el filtro en **Listas por facturar**.
3. Busque al cliente, pulse **Facturar** y luego **Emitir factura**.
4. Una vez al día, mire la pestaña **Notas crédito**.

**Regla de oro:** si ve **Resultado sin confirmar** o **Rechazada por la DIAN**, no repita la factura. Avise al área que corresponde.

---

## Cola
**Para qué sirve:** aquí aparecen las consultas y ventas que ya se cerraron en Provet y están listas para facturar.

**Cómo se usa**
1. Busque por cliente, paciente o número de factura.
2. Deje el filtro en **Listas por facturar**. La columna **Estado** debe decir **Lista**.
3. Pulse **Facturar**.

**Si algo sale mal**
- Una fila no está en **Listas por facturar**: búsquela en **Otras** o en **Todas** y pulse el ojo para ver el motivo.
- En **Ya facturadas en Siigo**: no la emita, ya existe en Siigo Nube. En **Sin finalizar en Provet**: pida que la finalicen; pasa sola a **Listas por facturar**.
- Dice **Resultado sin confirmar** y pasan 30 minutos: no la facture de nuevo. Avise al área que corresponde.

*Celular: solo se puede mirar. Para facturar, use un computador.*

---

## Facturar consulta (panel)
**Para qué sirve:** revisar los datos del cliente y enviar la factura. ⚑

> **Aprobado por Jean el 2026-11-22** (Plan CF · CF8): reemplaza al texto anterior del panel rediseñado (opción B).

**Cómo se usa**
1. Mire la insignia del cliente: **✓ Cliente existente**, **Cliente nuevo** u otra.
2. Si es **Cliente nuevo**, corrija lo que esté en rojo. Esos datos solo van a Siigo.
3. En contado, elija la forma de pago si falta.
4. Pulse **Emitir factura**. Si el cliente es nuevo, el botón dice **Crear cliente y emitir**.
5. Espere a que termine.

**Si algo sale mal**
- El botón está apagado: lea **Para emitir falta:** y pulse lo que indica.
- Dice «No sabemos si la factura se creó»: no la emita otra vez. Cierre el panel y avise al área que corresponde.
- Ve **Sin producto en Siigo**: avise al área que corresponde. Recepción no puede arreglarlo.

---

## Historial
**Para qué sirve:** ver lo ya facturado, bajar el PDF y saber si la DIAN lo aceptó. ⚑

**Cómo se usa**
1. Busque por cliente, documento o número.
2. Mire **Estado en la DIAN**.
3. Pulse **Descargar PDF** o **Ver lo que se envió**.
4. Si sigue en **Esperando respuesta**, espere: la app vuelve a preguntar sola.

**Si algo sale mal**
- Dice **Rechazada**: pulse **Ver motivo y qué hacer**. Después avise al área que corresponde.
- Lleva más de 1 hora en **Esperando respuesta**: avise al área que corresponde.
- Dice «No se pudo registrar en el historial»: no la emita de nuevo. Avise al área que corresponde.

---

## Anular una factura ⚑
**Para qué sirve:** cancelar entera una factura aceptada. No se puede deshacer.

**Cómo se usa**
1. En el **Historial**, pulse **Anular** en la fila.
2. Revise cliente y valor.
3. Elija el motivo.
4. Pulse **Anular factura**.

**Si algo sale mal**
- Dice «No sabemos si la nota crédito se creó»: cierre y espere 1 minuto. A los 5 minutos, avise al área que corresponde.
- Mientras la DIAN no acepte la nota crédito, la factura **sigue vigente**.
- Si la DIAN la rechaza, la factura **no** quedó anulada. Avise al área que corresponde.

*Para devolver solo una parte, no use Anular: use la pestaña **Notas crédito**.*

---

## Notas crédito ⚑ *(NC4, aprobado por Jean 2026-11-18; paso 4 y términos de NP7, aprobados 2026-11-21)*
**Para qué sirve:** aquí aparecen las devoluciones de Provet que faltan por descontar de la factura.

**Cómo se usa**
1. Pulse **Actualizar**. La lista no se actualiza sola.
2. Empiece por las que dicen **Vencida**.
3. Si dice **Falta la factura** (consulta posterior al inicio de la app), pulse **Ir a la cola** y facture primero.
4. Si dice **Hacer en Siigo Nube** (factura anterior al inicio), **Factura a crédito** o **Forma de pago sin confirmar**: la nota crédito se hace en Siigo Nube con el área que corresponde. No la emita aquí; luego pulse **Ya la hice en Siigo**.
5. En las demás, pulse **Emitir nota crédito**, revise el motivo y confirme.

**Si algo sale mal**
- Dice **Es devolución total**: anule la factura desde el **Historial**.
- Dice **Resultado incierto** o **Emisión en curso** y no avanza: avise al área que corresponde.
- Dice **Rechazada por la DIAN**: avise al área que corresponde.

---

## Entrar a la app
**Para qué sirve:** entrar con su correo, cambiar su contraseña y salir.

**Cómo se usa**
1. Escriba su correo y contraseña.
2. La primera vez, cree una contraseña nueva de mínimo 10 caracteres.
3. Al terminar, pulse **Cerrar sesión**.

**Si algo sale mal**
- No recuerda la contraseña: pida una temporal al área que corresponde. No existe «olvidé mi contraseña».
- Dice **Entrada en pausa por seguridad**: espere el tiempo indicado. No siga probando.
- La sesión dura 8 horas. Si termina, pulse **Iniciar sesión**. Las facturas ya emitidas no se pierden.

---

# PARTE 2 · GUÍA DE ADMINISTRACIÓN (aparte, más corta)

## Su rutina
1. En **Ajustes → Conexiones**, mire que diga «Todo funciona».
2. Confirme el modo: **Pruebas** o **Producción**.
3. Mire **Estado DIAN**.
4. **Emisiones bloqueadas** debe estar vacío.
5. Use **Auditoría** si hay dudas.

*Personal nuevo, contraseña olvidada o salida de alguien: lo hace soporte técnico con `scripts/usuarios.ts` (crear, resetear, desactivar).*

---

## Conexiones
**Para qué sirve:** mostrar si Provet y Siigo responden.

**Cómo se usa**
1. Abra **Ajustes**.
2. Lea el cuadro **Conexiones**.
3. «Todo funciona» quiere decir que ambos responden.

**Si algo sale mal**
- Provet o Siigo dicen «No responde»: avise al área que corresponde.
- «DIAN» es lo que Siigo informa, no una consulta directa a la DIAN.

---

## Inicio de la app ⚑
**Para qué sirve:** marca desde qué fecha se factura en la app. Lo anterior se factura en Siigo Nube.

**Cómo se usa**
1. Revise en Siigo Nube qué se facturó a mano.
2. Pulse **Fijar fecha de inicio**.
3. Elija fecha y hora (de hace 1 día a 7 días adelante).
4. Lea **Qué pasa con esta fecha**.
5. Confirme.

**Si algo sale mal**
- Sin fecha, en **Producción** nadie puede facturar.
- Mover la fecha hacia adelante deja ventas sin emitir fuera de la cola.
- Para fijarla más de 1 día atrás, avise al área que corresponde.

---

## Credenciales y modo ⚑
**Para qué sirve:** elegir si se factura en **Pruebas** (facturas sin valor; las notas crédito sí van a la DIAN) o **Producción** (todo va a la DIAN).

**Cómo se usa**
1. Escriba las 3 llaves de Siigo. No se guardan; solo se validan.
2. Pulse **Probar conexión con Siigo**.
3. Elija el modo.
4. Pulse **Guardar modo de emisión** y confirme.

**Si algo sale mal**
- «Siigo rechazó las llaves»: revise que estén bien copiadas.
- «No se pudo confirmar el modo»: no lo cambie. Recargue y pruebe de nuevo.

---

## Catálogo ⚑
**Para qué sirve:** decidir con qué producto de Siigo se factura cada ítem de Provet. De ahí salen los impuestos.

**Cómo se usa**
1. Pulse **Sincronizar catálogos**.
2. Filtre **Sin mapear**.
3. Elija el producto de Siigo en cada fila, o pulse **Sugerir coincidencias** y revise.
4. Pulse **Guardar**. Sin eso, no queda nada.

**Si algo sale mal**
- Un ítem sin producto bloquea esa consulta.
- Dice «Otro equipo guardó antes»: vuelva a elegir sus cambios.
- **Código de respaldo** ⚑: producto para consultas sin ítems. Debe existir en Siigo con ese código exacto.

*Formas de pago: **pendiente** (no se escribe hasta decidir C1/C2).*

---

## Paneles de Ajustes (solo administración)

| Panel | Para qué sirve | Cuidado |
|---|---|---|
| **Estado DIAN** | Ver rechazados y documentos sin respuesta. | Solo consulta. |
| **Emisiones bloqueadas** ⚑ | Rescatar una consulta trabada por una emisión que falló a medias. | **Peligro.** Primero busque la factura en Siigo Nube. Si existe y desbloquea, sale duplicada ante la DIAN. No se deshace. |
| **Reparar historial** | Agregar al historial un documento ya emitido que no aparece. | No emite ni anula nada. |
| **Facturas revertidas en Provet y vigentes aquí** | Avisar devoluciones totales cuya factura sigue vigente. | Solo consulta. Si es de contado, anule desde el **Historial**; si no, en Siigo Nube con el área que corresponde *(NP7, aprobado 2026-11-21)*. |
| **Pendientes antiguos** | Buscar emisiones sin confirmar y consultas nunca facturadas. | Solo consulta. |
| **Auditoría** | Ver quién emitió, anuló o cambió algo, y cuándo. | Solo consulta. |

---

## Pagos y formas de pago
Aprobado por Jean el 2026-11-16 (A2, factura a crédito). Fuente: `docs/ayuda/GUIA_CREDITO.md`; texto exacto de la app en
`src/content/ayuda.ts` (pantalla `pagos`, nota del Historial y glosario «Factura a crédito», «Recibo hecho», «Forma de
pago sin confirmar»).

---

# APROBADO · Notas crédito según la forma de pago (Plan NP) — «sí» de Jean, 2026-11-21

Plan `docs/PLAN_NC_SEGUN_MODO_PAGO.md`. La regla de cada fila sale de la forma de pago guardada de **su** factura
(`creditNoteRowPolicy.ts`); el selector de Ajustes solo decide el aviso. Términos reutilizados, ya aprobados: «Factura a
crédito», «Forma de pago sin confirmar», «Hacer en Siigo Nube», `annulShort` y `creditNote` de `creditModeView.ts`.

**Retirados el 2026-11-23, a pedido de Jean:** el aviso azul sobre la tabla («…Modo actual: crédito…») y los chips de conteo del encabezado (incluido «N a crédito: hacer en Siigo Nube»). El resumen por estado y por forma de pago está ahora en los menús «Estado» y «Pago» de la pestaña, con el conteo de cada opción.

**Diálogo «Ya la hice en Siigo» por motivo** (NP5, `outsideMarkDialogCopy`; aprobado por Jean el 2026-11-21):

| Motivo | Texto |
|---|---|
| Antes de la app (`outside_app`) | Esta devolución dejará de aparecer en la lista. La app no puede comprobar que la nota crédito exista en Siigo: queda guardado quién la marcó y cuándo. *(sin cambios)* |
| Factura a crédito | La factura se emitió a crédito: confirme que la nota crédito de esta devolución ya está hecha en Siigo Nube. Esta devolución dejará de aparecer en la lista. La app no puede comprobarlo: queda guardado quién la marcó y cuándo. |
| Forma de pago sin confirmar | No se pudo confirmar cómo se emitió esta factura: confirme que la nota crédito de esta devolución ya está hecha en Siigo Nube. Esta devolución dejará de aparecer en la lista. La app no puede comprobarlo: queda guardado quién la marcó y cuándo. |
| Pista del número (crédito y sin confirmar) | Anótelo si lo tiene a mano: así se encuentra la nota en Siigo si hay que revisarla. |

Ningún texto menciona el recibo de abono (decisión 3, K-P4 sin respuesta).

---

# APROBADO · Facturar directo (Plan D · D7) — «sí» de Jean, 2026-11-16

Pasado a `src/content/ayuda.ts` el 2026-11-16: 2 globos `aprobado`, pasos de `cola` y `DIA_RECEPCION`. El aviso de hábito (R-E1) no tiene campo en `ayuda.ts` y queda solo aquí. Ojo: hasta encender el interruptor (§12 del plan), la cola sigue mostrando solo el panel; la ayuda ya describe el flujo nuevo.

**Cola → Cómo se usa (reemplaza el paso 3)**
- Si la fila dice **Facturar**, pulse y luego **Sí, emitir $…**: la factura sale sin abrir el panel. Antes de confirmar, lea el cliente, el correo y el total.
- Si **Facturar** está gris, falta algo: la nota amarilla de abajo dice qué (por ejemplo, cuántos productos faltan por mapear). Púlsela y el panel se abre en ese campo.
- **Revisar y facturar** abre el panel siempre, esté lista o no.

**Su día en 4 pasos → paso 3**
- Busque al cliente, pulse **Facturar** y luego **Sí, emitir $…** (o **Revisar y facturar** si quiere revisar).

**Aviso de cambio de hábito (R-E1):** **Facturar** ya no abre el panel en las filas listas.

**Nota para contado (P1):** en contado la fila muestra solo **Revisar y facturar**; no hay forma de pago por defecto.

**Globos (en `ayuda.ts`, `aprobado`)**

| Término | Globo |
|---|---|
| **Facturar** ⚑ | Emite enseguida y pide confirmar en la misma fila. Esc cancela. |
| **Revisar y facturar** ⚑ | Falta un dato o hay algo que revisar. Se corrige y se emite en el panel. |

---

# UX3 · «Facturar» según la emisión directa (Plan UX, C-01 y Y-03) — 2026-11-23, aprobado por Jean el 2026-11-23

Reemplaza los textos del bloque «Facturar directo» de arriba en `src/content/ayuda.ts`. Motivo: con la emisión directa apagada
(lo normal en este servidor) la fila dice **Facturar** y abre el panel; nunca aparece **Sí, emitir $…**. El botón no cambia (P-UX1, default).

- **Su día en 4 pasos → paso 3:** Busque al cliente y pulse **Facturar** o **Revisar y facturar**, el que muestre la fila. Si la fila pide **Sí, emitir $…**, lea el cliente, el correo y el total y confirme. Si se abre el panel, revise y emita desde allí.
- **Cola → Cómo se usa → paso 3:** Pulse **Facturar** (o **Revisar y facturar**, si es el único botón). Si la fila cambia a **Sí, emitir $…**, lea el cliente, el correo y el total y confirme: la factura sale sin abrir el panel. Si se abre el panel, revise y emita desde allí.
- **Cola → Cómo se usa → paso 5:** **Revisar y facturar** abre el panel, esté lista o no. Si está gris, esa fila no se puede facturar ahora.
- Globo **Facturar** ⚑: Si la fila cambia a **Sí, emitir $…**, emite al confirmar; Esc cancela. Si se abre el panel, revise y emita allí; si está gris, pulse la nota amarilla.
- Globo **Revisar y facturar** ⚑: Abre el panel para revisar y emitir.
- Ajustes → «Facturar directo desde la cola» (texto fijo, no es ayuda): «Encendido y con la forma de pago a crédito, Facturar emite tras confirmar en la misma fila; en contado la fila muestra solo Revisar y facturar. Apagado, Facturar abre el panel para revisar y emitir.» Avisos «No disponible…» / «No se pudo comprobar…»: «Mientras tanto, Facturar abre el panel para revisar y emitir.» Confirmación al apagar: «En menos de un minuto, Facturar vuelve a abrir el panel en vez de emitir en la fila.»

---

# GLOSARIO · globos de los «?» (máx. 2 frases)

| Término | Globo |
|---|---|
| **Por facturar** | Consulta cerrada en Provet que nadie ha facturado. Pulse **Facturar**. |
| **Sin finalizar en Provet** | La venta sigue abierta en Provet. Al finalizarla allá, pasa sola a **Listas por facturar**. |
| **Ya está en Siigo** *(aprobado 2026-11-21)* | Úselo si ya la facturaron a mano en Siigo Nube: sale de **Listas por facturar** y queda en **Descartadas**. Desde el ojo se puede **Volver a la lista**. |
| **Ya facturada en Siigo** | Alguien la facturó a mano en Siigo Nube. No la emita aquí: saldría repetida. |
| **Anterior al inicio de la app** ⚑ | Se cerró en Provet antes de la fecha de inicio. Esas se facturan en Siigo Nube. |
| **La está revisando** | Otra persona tiene abierta esta consulta. Pregúntele antes de emitir. |
| **Emitiendo** | La factura se está enviando ahora. Espere. |
| **Facturada** | La consulta ya tiene factura. No hay nada más que hacer. |
| **Resultado sin confirmar** | No sabemos si la factura quedó creada. No la repita; la app lo revisa sola. |
| **Sin verificar** | La app no pudo revisar esta fila. Espere o recargue la página. |
| **Rechazada por la DIAN** ⚑ | La DIAN no aceptó el documento. No lo emita de nuevo aquí; avise al área que corresponde. |
| **Estado en la DIAN** ⚑ | Dice si la DIAN ya aceptó el documento. Solo una factura **Aceptada** vale. |
| **Aceptada** ⚑ | La DIAN la aceptó. Es válida. |
| **Esperando respuesta** ⚑ | La DIAN aún no contesta. La app vuelve a preguntar sola. |
| **Anulada** ⚑ | Se canceló con una nota crédito. |
| **CUFE** ⚑ | El código que la DIAN da a cada factura. |
| **Nota crédito** ⚑ | Documento que descuenta o cancela una factura. Una factura no se borra: se anula con una nota crédito. |
| **Vencida** ⚑ | Ya pasó el plazo de 3 días hábiles para emitir la nota crédito. Es una alerta interna de la clínica. |
| **Cuadra** | Lo pagado es igual a la suma de las líneas. Si no cuadra, el botón no se activa. |
| **Dirección, ciudad y responsabilidad fiscal** | Solo cuentan si el cliente es nuevo en Siigo. Si ya existe, se usan los datos de Siigo Nube. |
| **Pruebas / Producción** ⚑ | **Producción**: las facturas van a la DIAN y valen. **Pruebas**: las facturas no van a la DIAN y no valen, pero **las notas crédito sí se envían a la DIAN**. |
| **Inicio de la app** ⚑ | Fecha desde la cual se factura aquí. Lo anterior sigue en Siigo Nube. |
| **Código de respaldo** ⚑ | Producto de Siigo para consultas sin ítems. Debe existir en Siigo con ese código. |
| **Sincronizar catálogos** | Trae de Siigo los productos actuales. No guarda: falta pulsar **Guardar**. |
| **Emisiones bloqueadas** ⚑ | Consultas trabadas por una emisión que falló a medias. Desbloquear mal puede duplicar una factura. |
| **Puesto** | Cada computador que usa la app a la vez. |
| **Hacer en Siigo Nube** ⚑ *(NC4, aprobado)* | La factura es anterior al inicio de la app: se hizo en Siigo Nube. La nota crédito se hace allí con el área que corresponde; no la emita aquí. |
| **Recargar** ⚑ *(PC3, aprobado)* | Administración cambió Ajustes mientras usted tenía abierta la consulta. Pulse Recargar y vuelva a emitir: no se envió nada y la consulta sigue libre. |
| **Usted la tiene abierta** *(PC7, por revisar)* | Es su propia sesión, abierta en otro computador. Ciérrela allá o siga aquí: si emite desde los dos, solo vale la primera. |

---

# NO LO SÉ (no se escribió)
- Cuánto tarda una emisión: el código no fija un máximo, por eso la guía solo dice «Espere a que termine».
- Por qué umbral de tiempo conviene avisar al área que corresponde cuando Provet o Siigo «No responde»: no hay regla en el código.
- Si conviene volver a **Pruebas** tras un cambio de modo: no hay regla en el código.
- Si el trabajo horario de revisión de bloqueos corre en producción.
- Base legal del plazo de 3 días hábiles (por eso se llama alerta interna).
- Texto exacto del aviso «Contraseña cambiada».
- Si el panel de emisión bloquea por falta del comprobante de nota crédito.

---

# APROBADO · Usuarios, segunda parte (Plan UP · UP5) — «sí» de Jean, 2026-11-19

Glosario en `src/content/ayuda.ts` con `estado: "porRevisar"` (no se muestra al personal hasta que Jean lo apruebe); la
pantalla `usuarios` los cita en `terminos`.

- **Quitar bloqueo:** «Tras 5 claves malas la cuenta se bloquea 15 minutos y se libera sola. Este botón la libera ya; si nadie entra desde ese computador, espere los 15 minutos.»
- **Editar nombre:** «Cambia solo el nombre que se ve en pantalla, no el correo. La persona lo ve nuevo al volver a entrar.» (H-9: la barra usa la cookie `vet_name`, que solo se escribe al iniciar sesión.)
- **Ocultar desactivadas:** «Esconde las cuentas desactivadas para ver solo al personal activo. Desmárquela para verlas y reactivarlas.»

---

# APROBADO · «Cliente existente · nombre distinto» (Plan CF) — «sí» de Jean, 2026-11-22

Glosario en `src/content/ayuda.ts` (`nombre-distinto`, `estado: "aprobado"`); la pantalla `facturar` lo cita en `terminos`. ⚑ Texto fiscal.

**Globo (máx. 2 frases):** «El documento ya existe en Siigo con otro nombre. La factura sale a nombre del tercero de Siigo, no del de Provet.»

**Detalle para explicarle al personal** (guía; no sale en pantalla)

*Qué significa.* El documento del cliente ya existe en Siigo Nube, pero con otro nombre que el de la ficha de Provet.
No es un error de digitación (eso sería «LISETH» contra «LIZETH»): cambian los nombres propios, así que puede ser otra persona.

*Qué pasa si emito.*
1. El botón se habilita al completar los campos que pide el panel. Eso no confirma que los datos estén bien.
2. Siigo ignora lo que se escribe en el panel cuando el documento ya existe: factura a su propio tercero.
3. La factura sale a nombre del de Siigo, aunque en Provet el cliente sea otro.
4. La dirección que se escribe no cambia la factura de un cliente que ya existe.
5. Una factura aceptada por la DIAN no se edita: si sale al nombre equivocado, se anula con una nota crédito y se emite otra.

*Qué hacer antes de emitir.*
1. Confirmar el documento con el cliente: pedir la cédula y compararla con las dos fichas.
2. Si es la misma persona: se puede emitir. Para corregir el nombre de Siigo, se hace en Siigo Nube.
3. Si es otra persona: no emitir. Corregir el documento con el lápiz ✎ del panel o en la ficha de Provet.
4. Si no se puede confirmar: avisar a administración antes de emitir.

*Dónde se corrige cada dato.* Nombre en Provet: en Provet (el panel nunca escribe en Provet). Nombre en Siigo: en Siigo Nube.
Documento equivocado: en Provet, o con el lápiz ✎ solo para esta factura.

*Cuándo sale el aviso.* Sale cuando el nombre es de verdad distinto (posible documento equivocado). No sale cuando solo cambia un
segundo nombre, una tilde, el orden, un apodo entre paréntesis o un error de una o dos letras. En la medición con datos reales
(2026-11-22) salió en 11 de 423 clientes que ya existen en Siigo (2,6 %).

---

# APROBADO · «Solo con su documento» (Plan CE · CE7) — «sí» de Jean, 2026-11-22 ⚑

Glosario en `src/content/ayuda.ts` (`solo-documento`, `estado: "aprobado"`);
la pantalla `facturar` lo cita en `terminos`. Solo sale en pantalla con la bandera `CUSTOMER_ID_ONLY_ENABLED` encendida (CE8).

**Globo (máx. 2 frases):** «Siigo ya tiene a este cliente: la factura se envía solo con su documento y Siigo usa su nombre y su correo. El panel no pide dirección.»

**Detalle para explicarle al personal** (guía; no sale en pantalla)

*Qué significa.* El documento del cliente ya existe en Siigo Nube y Siigo tiene su nombre y su correo. El panel deja de pedir dirección,
ciudad y responsabilidad fiscal: Siigo ya las tiene.

*Qué pasa si emito.* La factura sale al tercero de Siigo, con el nombre de Siigo, y Siigo la envía al correo que tiene de ese cliente.
Lo que se vea en la ficha de Provet no cambia la factura.

*Cuándo no aplica.* Cliente nuevo, sin confirmar en Siigo, existente **sin correo** en Siigo y consumidor final: el panel pide los datos de siempre.
