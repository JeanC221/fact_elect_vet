# Ayuda en la app — textos (v2, tono recepción) · 2026-10-21

Reescrito con el estilo pedido por Jean: sin jerga, frases cortas, imperativo, nombres exactos de pantalla.
Verificado contra `docs/ayuda/INVENTARIO.md` y los textos reales del código (botones y estados). Lo no verificable queda como «no lo sé».

- **⚑** = texto fiscal/contable: lo aprueban Jean y la contadora antes de publicarse.
- **Avisar a:** siempre «administración» (sin teléfono ni correo).
- **Pagos y formas de pago: pendiente** (decisión C1/C2). No se escribe.
- Los textos pasan tal cual a `src/content/ayuda.ts` **solo con visto bueno de Jean**.

---

# PARTE 1 · GUÍA DE RECEPCIÓN (se lee en ~2 minutos)

## Su día en 5 pasos
1. Entre con su correo y contraseña.
2. En **Cola**, deje el filtro en **Por facturar**.
3. Busque al cliente y pulse **Facturar**.
4. Revise los datos y pulse **Emitir factura de $…**.
5. Una vez al día, mire la pestaña **Notas crédito**.

**Regla de oro:** si ve «Resultado sin confirmar» o «Rechazada por la DIAN», no repita la factura. Avise a administración.

---

## Cola
**Para qué sirve:** aquí aparecen las consultas que ya se cerraron en Provet y están listas para facturar.

**Cómo se usa**
1. Busque por cliente, paciente o número de consulta.
2. Mire la columna **Estado**. Debe decir **Por facturar**.
3. Pulse **Facturar**.
4. Revise los datos y pulse **Emitir**.

**Si algo sale mal**
- Dice **Ya facturada en Siigo**: no la emita. Ya existe en Siigo Nube.
- Dice **Sin finalizar en Provet**: pida que la finalicen en Provet. Pasa sola a **Por facturar**.
- Dice **Resultado sin confirmar** más de 30 minutos: no la facture de nuevo. Avise a administración.

**Estados, uno por uno**

| Dice | Qué significa | Qué hacer |
|---|---|---|
| **Por facturar** | Lista para facturar. | Pulse **Facturar**. |
| **Sin finalizar en Provet** | La venta sigue abierta en Provet. | Pida que la finalicen allá. |
| **Ya facturada en Siigo** | Alguien la facturó a mano. | No la emita. |
| **Anterior al inicio de la app** ⚑ | Es anterior a la fecha de inicio de la app. | Se factura en Siigo Nube. |
| **La está revisando** + nombre | Otra persona la tiene abierta. | Pregúntele antes de emitir. |
| **Emitiendo** | Se está enviando ahora. | Espere. |
| **Facturada** | Ya tiene factura. | Nada. |
| **Resultado sin confirmar** | No sabemos si la factura quedó creada. | No la repita. Espere; a los 30 minutos, avise. |
| **Rechazada por la DIAN** ⚑ | La DIAN no aceptó la factura. | No la emita aquí. Avise a administración. |
| **Sin verificar** | La app no pudo revisar esta fila. | Espere o recargue la página. |

Los filtros **Ya facturadas en Siigo** y **Anterior al inicio de la app** solo salen si hay filas de ese tipo.

**Celular:** solo se puede consultar. Para facturar, use un computador.

---

## Facturar una consulta (panel «Facturar consulta»)
**Para qué sirve:** revisar los datos del cliente y enviar la factura electrónica. ⚑

**Cómo se usa**
1. Revise nombre, documento y correo del cliente.
2. Elija la forma de pago.
3. Mire que diga **Cuadra** (lo pagado es igual a las líneas).
4. Pulse **Emitir factura de $…** (o Ctrl+Enter).
5. Espere. Puede tardar un par de minutos. No cierre ni recargue.

**Si algo sale mal**
- El botón está apagado: lea **Para emitir falta:** y pulse el campo que indica.
- Dice «No sabemos si la factura se creó»: no la emita otra vez. Cierre el panel. A los 30 minutos sin cambio, avise a administración.
- Ve «Sin producto en Siigo» (o un aviso de falta de configuración): avise a administración. Recepción no puede arreglarlo.

**Avisos que verá**
- **Puede que ya esté facturada en Siigo Nube** ⚑: busque en Siigo Nube. Si está, pulse **No emitir**.
- **La facturo yo**: otra persona la tiene abierta. Pregúntele antes.
- **Revisé las líneas** / **Ya revisé los datos**: marque la casilla solo después de revisar de verdad.
- **Dirección, ciudad y responsabilidad fiscal**: solo cuentan si el cliente es nuevo en Siigo.

---

## Historial
**Para qué sirve:** ver lo que ya se facturó, descargar el PDF y saber si la DIAN lo aceptó. ⚑

**Cómo se usa**
1. Busque por cliente, documento o número.
2. Filtre por estado si lo necesita.
3. Mire **Estado en la DIAN**.
4. Pulse **Ver lo que se envió** o **Descargar PDF**.
5. Si sigue en **Esperando respuesta**, pulse **Preguntar a la DIAN**.

**Si algo sale mal**
- Dice **Rechazada**: pulse **Ver motivo y qué hacer**. Después avise a administración.
- Lleva más de 1 hora en **Esperando respuesta**: avise a administración.
- «No se pudo registrar en el historial»: no la emita de nuevo. Avise a administración.

| Estado | Qué significa ⚑ |
|---|---|
| **Aceptada** | La DIAN la aceptó. Es válida. |
| **Esperando respuesta** | La DIAN aún no contesta. La app pregunta sola. |
| **Rechazada** | La DIAN no la aceptó. No vale. |
| **Anulada** | Se canceló con una nota crédito. |

**Descargar XML** solo funciona con facturas **Aceptada**.

---

## Anular una factura ⚑
**Para qué sirve:** cancelar una factura aceptada, entera. **No se puede deshacer.**

**Cómo se usa**
1. En el **Historial**, pulse **Anular** en la fila.
2. Revise cliente y valor.
3. Elija el motivo.
4. Pulse **Anular factura**.
5. Espere. No cierre ni recargue.

**Si algo sale mal**
- Dice «No sabemos si la nota crédito se creó»: cierre y espere 1 minuto. Si a los 5 minutos sigue igual, avise a administración.
- Si la DIAN aún no acepta la nota crédito, la factura **sigue vigente**.
- Si la DIAN la rechaza, la factura **no** quedó anulada. Avise a administración.

Para una devolución de solo una parte, no use **Anular**. Use la pestaña **Notas crédito**.

---

## Notas crédito ⚑
**Para qué sirve:** aquí aparecen las devoluciones que se registraron en Provet y faltan por descontar de la factura.

**Cómo se usa**
1. Pulse **Actualizar** (la lista no se actualiza sola).
2. Empiece por las que dicen **Vencida**.
3. Si dice **Falta la factura**, pulse **Ir a la cola** y facture primero.
4. Pulse **Emitir nota crédito**.
5. Confirme el motivo y envíe. No se puede deshacer.

**Si algo sale mal**
- Dice **Es devolución total**: anule la factura desde el **Historial**.
- Dice **Resultado incierto** o **Emisión en curso** sin avanzar: avise a administración.
- Dice **Rechazada por la DIAN**: avise a administración.

El plazo es de 3 días hábiles. Es una alerta interna de la clínica ⚑ (no cuenta festivos).

---

## Entrar a la app
**Para qué sirve:** entrar con su correo, cambiar su contraseña y cerrar sesión.

**Cómo se usa**
1. Escriba su correo y contraseña.
2. La primera vez, la app le pide crear una contraseña nueva.
3. Use mínimo 10 caracteres. Una frase larga sirve.
4. Al terminar, pulse **Cerrar sesión**.

**Si algo sale mal**
- No recuerda la contraseña: pida a administración una temporal. No existe «olvidé mi contraseña».
- Dice **Entrada en pausa por seguridad**: espere el tiempo que indica. No siga probando.
- La sesión dura 8 horas. Si termina, pulse **Iniciar sesión**. Las facturas ya emitidas no se pierden.

---

# PARTE 2 · GUÍA DE ADMINISTRACIÓN (aparte)

## Rutina
1. En **Ajustes → Conexiones**, mire que diga «Todo funciona».
2. Confirme el modo: **Pruebas** o **Producción**.
3. Mire **Estado DIAN** a diario.
4. **Emisiones bloqueadas** debe estar vacío.
5. En **Catálogo**, revise lo **Sin mapear**.
6. Use **Auditoría** si hay dudas.

**Personal nuevo:** cree una contraseña temporal. La persona la cambia al entrar. Si alguien sale, desactive su acceso (`scripts/usuarios.ts`).

---

## Ajustes → Conexiones
**Para qué sirve:** mostrar si Provet y Siigo están respondiendo.

**Cómo se usa**
1. Abra **Ajustes**.
2. Lea el cuadro **Conexiones**.
3. «Todo funciona» significa que se puede facturar.

**Si algo sale mal**
- «DIAN» es lo que Siigo informa. No es una consulta directa a la DIAN.
- Siigo o Provet «No responde» más de 30 minutos: avise al técnico.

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
- Para fijarla más de 1 día atrás, avise al técnico.

---

## Credenciales y modo ⚑
**Para qué sirve:** elegir si se factura en **Pruebas** (no vale) o **Producción** (va a la DIAN y vale).

**Cómo se usa**
1. Escriba las 3 llaves de Siigo. No se guardan; solo se validan.
2. Pulse **Probar conexión con Siigo**.
3. Elija el modo.
4. Pulse **Guardar modo de emisión**.
5. Confirme. Cambia para todos al recargar.

**Si algo sale mal**
- «Siigo rechazó las llaves»: revise que estén bien copiadas.
- «No se pudo confirmar el modo»: no lo cambie. Recargue en 1 minuto.
- Volver a **Pruebas** solo si el técnico lo pide.

---

## Catálogo ⚑
**Para qué sirve:** decidir con qué producto de Siigo se factura cada ítem de Provet. De ahí salen los impuestos.

**Cómo se usa**
1. Pulse **Sincronizar catálogos**.
2. Filtre **Sin mapear**.
3. Elija el producto de Siigo en cada fila, o pulse **Sugerir coincidencias** y revise.
4. Pulse **Guardar**. Sin esto, no queda nada.
5. Avise a recepción que reabra las consultas pendientes.

**Si algo sale mal**
- Un ítem sin producto bloquea esa consulta.
- «Otro equipo guardó antes»: vuelva a elegir sus cambios.
- Duda de IVA: pregunte a la contadora. **Descargar sin mapear (CSV)** le sirve para eso.

**Código de respaldo** ⚑: producto de Siigo para consultas que llegan sin ítems. Debe existir en Siigo con ese código exacto.
**Formas de pago:** *pendiente* (no se escribe hasta decidir C1/C2).

---

## Paneles de Ajustes (solo administración)

| Panel | Para qué sirve | Cuidado |
|---|---|---|
| **Estado DIAN** | Ver rechazados y documentos sin respuesta. | Solo consulta. |
| **Emisiones bloqueadas** ⚑ | Rescatar una consulta trabada por una emisión que falló a medias. | **Peligro.** Primero busque la consulta en Siigo Nube. Si la factura existe y desbloquea, puede salir duplicada ante la DIAN. No se deshace. |
| **Reparar historial** | Agregar al historial un documento ya emitido que no aparece. | No emite ni anula nada. |
| **Facturas revertidas en Provet y vigentes aquí** | Avisar devoluciones totales cuya factura sigue vigente. | Solo consulta. Anule desde el **Historial**. |
| **Pendientes antiguos** | Buscar emisiones sin confirmar y consultas nunca facturadas. | Solo consulta. |
| **Auditoría** | Ver quién emitió, anuló o cambió algo, y cuándo. | Solo consulta. |

---

## Pagos y formas de pago
**Pendiente.** No se escribe hasta decidir C1/C2 (`docs/AUDIT_REPORT.md` §18.9b). En la app saldrá «Ayuda pendiente».

---

# GLOSARIO · textos de los «?» (globo corto, máx. 2 frases)

| Término | Globo |
|---|---|
| **Por facturar** | Consultas que Provet ya cerró y nadie ha facturado. Son las que puede facturar aquí. |
| **Sin finalizar en Provet** | La venta sigue abierta en Provet. Al finalizarla allá, pasa sola a **Por facturar**. |
| **Ya facturada en Siigo** | Alguien la facturó a mano en Siigo Nube. No la emita aquí: saldría repetida. |
| **Anterior al inicio de la app** ⚑ | Se cerró en Provet antes de la fecha de inicio. Esas se facturan en Siigo Nube. |
| **Resultado sin confirmar** | No sabemos si la factura quedó creada. No la repita; la app lo está revisando. |
| **Estado en la DIAN** ⚑ | Dice si la DIAN ya aceptó el documento. Solo una factura **Aceptada** vale. |
| **Esperando respuesta** ⚑ | La DIAN aún no contesta. La app vuelve a preguntar sola. |
| **CUFE** ⚑ | El código que la DIAN da a cada factura. |
| **Nota crédito** ⚑ | Documento que descuenta o cancela una factura. Una factura no se borra: se anula con una nota crédito. |
| **Plazo** ⚑ | Días hábiles para emitir la nota crédito. Es una alerta interna de la clínica. |
| **Cuadra** | Lo pagado debe ser igual a la suma de las líneas. Si no cuadra, el botón no se activa. |
| **Dirección, ciudad y responsabilidad fiscal** | Solo cuentan si el cliente es nuevo en Siigo. Si ya existe, se usan los datos de Siigo Nube. |
| **Pruebas / Producción** ⚑ | **Producción**: las facturas van a la DIAN y valen. **Pruebas**: no van a la DIAN y no valen. |
| **Inicio de la app** ⚑ | Fecha desde la cual se factura aquí. Lo anterior sigue en Siigo Nube. |
| **Código de respaldo** ⚑ | Producto de Siigo para consultas sin ítems. Debe existir en Siigo con ese código. |
| **Sincronizar catálogos** | Trae de Siigo los productos actuales. No guarda: falta pulsar **Guardar**. |
| **Emisiones bloqueadas** ⚑ | Consultas trabadas por una emisión que falló a medias. Desbloquear mal puede duplicar una factura. |
| **Puesto** | Cada computador o persona que usa la app a la vez. |

---

# NO LO SÉ (no verificado; no se escribió)
- Texto exacto del error «Siigo ocupado» (no aparece con esa frase en `errorTranslator.ts`). La guía no lo cita.
- Cuánto tarda hoy una emisión: la guía dice «un par de minutos»; el código no fija el máximo.
- Si el trabajo horario de revisión de bloqueos corre en producción.
- Base legal del plazo de 3 días hábiles de las notas crédito (por eso va como alerta interna).
- Texto exacto del aviso «Contraseña cambiada».
