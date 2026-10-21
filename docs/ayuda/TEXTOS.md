# Ayuda en la app — Paso 2: borrador de textos (2026-10-21)

Español de Colombia, sin jerga (nada de «claim», «409», «idempotencia», «Draft», «CUFE» sin explicar). Se tutea a nadie: se
trata de **usted**, como la app. Estos textos pasarán tal cual a `src/content/ayuda.ts` **solo si Jean los aprueba**.

- **⚑ por revisar** = texto fiscal o contable: lo aprueban Jean y la dueña/contadora **antes de publicarse**.
- **Aviso a:** «administración» (Jean es el administrador y la dueña lo conoce; sin teléfono ni correo, como decidió Jean en T15).
- Límite: para qué sirve = 1 frase · pasos ≤ 5 · «Si algo falla» con a quién avisar.
- **Pagos y formas de pago: pendiente** (no se escribe; ver la última sección).

## Términos que llevan «?» (globo corto, máx. 2 frases)

| Término (dónde) | Globo |
|---|---|
| **Por facturar** (filtro de la cola) | Consultas que Provet ya finalizó y que nadie ha facturado. Son las que puede facturar aquí. |
| **Sin finalizar en Provet** (filtro y fila) | La venta sigue abierta en Provet. Cuando la finalicen allá, pasa sola a «Por facturar». |
| **Ya facturada en Siigo** (filtro y fila) | Alguien ya la facturó a mano en Siigo Nube. No la emita aquí: saldría duplicada. |
| **Anterior al inicio de la app** (filtro y fila) ⚑ | Provet la finalizó antes de la fecha de inicio de la app. Esas se facturan en Siigo Nube. |
| **Resultado sin confirmar** (fila) | No sabemos si la factura quedó creada. No la facture de nuevo; la app lo está comprobando. |
| **Estado en la DIAN** (columna del Historial) ⚑ | Dice si la DIAN ya aceptó el documento. Solo una factura «Aceptada» tiene validez legal. |
| **Esperando respuesta** (Historial) ⚑ | Se envió a la DIAN y aún no contesta. Es normal hasta 1 hora; la app vuelve a preguntar sola. |
| **Plazo** (Notas crédito) ⚑ | Días hábiles que quedan para emitir la nota crédito. Es una alerta interna de la clínica. |
| **Nota crédito** (Historial, Notas crédito) ⚑ | Documento que descuenta o anula una factura ante la DIAN. No se borra una factura: se anula con una nota crédito. |
| **Valor pagado / Cuadra** (panel de emisión) | Lo que pagó el cliente debe ser igual a la suma de las líneas. Si no cuadra, el botón no se activa. |
| **Dirección, ciudad y responsabilidad fiscal** (panel) | Solo se usan si el cliente es nuevo en Siigo. Si ya existe, se usan los datos de Siigo Nube. |
| **Modo Pruebas / Producción** (etiqueta superior) ⚑ | Producción: las facturas van a la DIAN y son reales. Pruebas: no van a la DIAN y no valen; solo para practicar. |
| **Inicio de la app** (Ajustes) ⚑ | Fecha desde la cual las facturas se hacen aquí. Lo anterior se sigue facturando en Siigo Nube. |
| **Código de respaldo** (Catálogo) ⚑ | Producto de Siigo que se usa cuando una consulta llega sin ítems. Debe existir en Siigo con ese código exacto. |
| **Sincronizar catálogos** (Catálogo) | Trae de Siigo los productos, comprobantes y vendedores actuales. No guarda el mapeo: falta «Guardar». |
| **Emisiones bloqueadas** (Ajustes) ⚑ | Consultas que quedaron trabadas porque una emisión falló a medias. Desbloquear mal puede duplicar una factura ante la DIAN. |
| **Puesto** (varios) | Cada computador o persona que usa la app a la vez. |

## Pantallas — recepción

### Cola de consultas (`cola`)
- **Para qué sirve:** muestra las consultas de Provet de los últimos días para que usted elija cuáles facturar.
- **Pasos:** 1. Busque por cliente, paciente o número. 2. Revise que el estado diga «Por facturar». 3. Pulse «Facturar». 4. Complete el panel y emita. 5. La fila sale sola de la lista cuando queda facturada.
- **Qué significa cada estado:** tabla del inventario §2.1 (Por facturar · Sin finalizar en Provet · Ya facturada en Siigo · Anterior al inicio de la app ⚑ · La está revisando · Emitiendo · Facturada · Resultado sin confirmar · Rechazada por la DIAN ⚑ · Anulación sin confirmar · Sin verificar), una frase cada uno con «qué hacer».
- **Si algo falla:** «Este equipo no tiene conexión» → revise el internet. «Provet no responde» o «demasiadas consultas» → espere; la lista se reintenta sola. «Sin verificar» → espere o recargue. Si una fila dice «Resultado sin confirmar» más de 30 minutos, **avise a administración**; no la facture de nuevo.
- **Celular:** solo consulta; para facturar use un computador o una tablet.

### Panel «Facturar consulta» (`emision`)
- **Para qué sirve:** revisar los datos del cliente y del pago y enviar la factura electrónica a Siigo y a la DIAN. ⚑
- **Pasos:** 1. Revise cliente, documento y correo. 2. Elija la forma de pago. 3. Compruebe que dice «Cuadra». 4. Pulse «Emitir factura de $ X» (o Ctrl+Enter). 5. Espere: puede tardar hasta 2 minutos; no cierre ni recargue.
- **Por qué el botón está apagado:** el panel lo dice con «Para emitir falta:» y enlaces a cada campo. Otras causas: producto sin Siigo, totales que no cuadran (marque «Revisé las líneas»), Provet cambió la consulta («Ya revisé los datos»), modo sin confirmar, ya facturada o rechazada.
- **Si otra persona la tiene abierta:** el aviso es solo informativo. Pregúntele antes; si las dos emiten, solo vale la primera.
- **Si algo falla:** datos del cliente → use el botón «Corregir…». «Siigo está ocupado» → la app reintenta sola hasta 5 veces. «No sabemos si la factura se creó» → **no la emita otra vez**; cierre el panel, la fila dirá «Facturada» o volverá a «Por facturar»; a los 30 minutos sin cambio, **avise a administración**. ⚑ «La DIAN rechazó la factura» → no la emita otra vez aquí: se corrige y reenvía desde Siigo Nube. ⚑ «Puede que ya esté facturada en Siigo Nube» → revise Siigo Nube; si está, no emita.
- **Producto sin Siigo / falta configuración:** **avise a administración**; recepción no puede arreglarlo.

### Historial de facturas (`historial`)
- **Para qué sirve:** ver lo que la app emitió, descargar PDF/XML y saber si la DIAN lo aceptó. ⚑
- **Pasos:** 1. Busque por cliente, documento o número. 2. Filtre por estado si lo necesita. 3. Mire la columna «Estado en la DIAN». 4. Use «Ver lo que se envió», «PDF» o «XML». 5. Si el estado es «Esperando respuesta» mucho rato, pulse «Preguntar a la DIAN».
- **Estados:** Aceptada (válida) · Esperando respuesta (normal hasta 1 hora) · Rechazada (tiene validez legal **no**; use «Ver motivo y qué hacer») · Anulada (tiene nota crédito aceptada). ⚑
- **Si algo falla:** «No se pudo cargar el historial» → «Reintentar ahora». «No se pudo registrar en el historial: NO la vuelva a emitir» → **avise a administración** (usa «Reparar historial»). XML apagado: solo existe cuando la DIAN acepta una factura.

### Anular una factura (`anulacion`) ⚑
- **Para qué sirve:** anular una factura aceptada creando una nota crédito por el total ante la DIAN. **No se puede deshacer.**
- **Pasos:** 1. Pulse «Anular» en la fila. 2. Compruebe cliente, valor y fecha. 3. Elija el motivo. 4. Pulse «Anular factura». 5. Espere; no cierre ni recargue.
- **Resultado:** si la DIAN acepta la nota crédito, la factura queda «Anulada» y la consulta vuelve a «Por facturar». Si queda «Esperando», la factura **sigue vigente** hasta que la DIAN acepte. Si la rechaza, la factura **no** quedó anulada.
- **Si algo falla:** «No sabemos si la nota crédito se creó» → cierre, espere 1 minuto; si a los 5 minutos sigue igual, **avise a administración**. Para una devolución parcial no use «Anular»: use la pestaña «Notas crédito».

### Notas crédito (`notasCredito`) ⚑
- **Para qué sirve:** emitir las notas crédito por devoluciones parciales que alguien registró en Provet.
- **Pasos:** 1. Mire las que dicen «Vencida» primero. 2. Si dice «Falta la factura», vaya a la cola y facture la consulta. 3. Pulse «Emitir nota crédito». 4. Confirme el motivo. 5. Confirme: no se puede deshacer.
- **Plazo:** hay que emitirla en 3 días hábiles; es una alerta interna de la clínica (no cuenta festivos). ⚑
- **Estados:** Lista para emitir · Falta la factura · Factura bloqueada · Es devolución total (anule la factura desde el Historial) · Revisar en Provet · Emisión en curso · Resultado incierto · Rechazada por la DIAN.
- **Si algo falla:** «Resultado incierto» o «Emisión en curso» sin avanzar → **avise a administración**. La lista no se actualiza sola: pulse «Actualizar».

### Entrar, contraseña y perfil (`login`, `password`, `perfil`)
- **Para qué sirven:** entrar con su correo, cambiar su contraseña y ver cuándo vence su sesión.
- **Pasos al entrar por primera vez:** 1. Entre con la contraseña temporal que le dio administración. 2. Cree una contraseña nueva (mínimo 10 caracteres; una frase larga sirve). 3. Queda dentro.
- **Si algo falla:** no recuerda la contraseña → pida a administración una temporal (no hay «olvidé mi contraseña»). «Entrada en pausa por seguridad» → espere los minutos que indica; no siga probando. La sesión dura 8 horas; las facturas ya emitidas no se pierden.

## Pantallas — compartidas y administración

### Ajustes (`ajustes`)
- **Para qué sirve:** ver si Provet y Siigo responden, ver desde qué fecha factura la app y acceder a su cuenta; administración además tiene sus herramientas.
- **«Conexiones»:** «Todo funciona» = puede facturar. «DIAN» es lo que Siigo informa, no una consulta directa a la DIAN. Es solo informativo. Si Siigo no responde más de 30 minutos, **avise a administración**.

### Inicio de la app (`inicioApp`) ⚑ (todos ven, administración cambia)
- **Para qué sirve:** marca desde qué fecha y hora se factura en la app; lo anterior sigue en Siigo Nube.
- **Pasos (administración):** 1. Revise en Siigo Nube qué se facturó a mano. 2. Pulse «Fijar fecha de inicio». 3. Elija fecha y hora (de hace 1 día a 7 días adelante). 4. Lea «Qué pasa con esta fecha». 5. Confirme.
- **Cuidado:** sin fecha, **en Producción nadie puede facturar**. Mover la fecha hacia adelante deja fuera de la cola ventas no emitidas. Más de 1 día hacia atrás solo se corrige por base de datos.

### Credenciales y modo de emisión (`credenciales`) ⚑ (administración)
- **Para qué sirve:** elegir si la app emite en Pruebas o en Producción y probar la conexión con Siigo.
- **Pasos:** 1. Escriba las 3 llaves de Siigo (no se guardan: solo validan). 2. Pulse «Probar conexión con Siigo». 3. Elija el modo. 4. Pulse «Guardar modo de emisión». 5. Confirme.
- **Cuidado:** Producción = cada factura y nota crédito va a la DIAN y vale. Cambia para todos los puestos al recargar. Volver a Pruebas solo si un técnico lo pide. Las llaves reales las configura el técnico en el servidor.
- **Si falla:** «Siigo rechazó las llaves» → revise que estén bien copiadas. «No se pudo confirmar el modo» → no lo cambie; recargue en un minuto.

### Catálogo (`catalogo`) ⚑ (administración)
- **Para qué sirve:** decidir con qué producto de Siigo se factura cada ítem de Provet; de ese producto salen los impuestos.
- **Pasos:** 1. Pulse «Sincronizar catálogos». 2. Filtre «Sin mapear». 3. Elija el producto de Siigo en cada fila (o «Sugerir coincidencias» y revise). 4. Pulse «Guardar». 5. Avise a recepción que reabra las consultas pendientes.
- **Cuidado:** un ítem sin producto bloquea la factura de esa consulta. «Sugerir» no guarda nada. En caso de duda sobre IVA, pregunte a la contadora; «Descargar sin mapear (CSV)» sirve para eso.
- **Si falla:** «Otro equipo guardó antes» → vuelva a elegir sus cambios. «Siigo no respondió bien» → un minuto y reintente.
- **Formas de pago:** *pendiente* (ver abajo).

### Paneles de Ajustes (`adminPaneles`) ⚑ (administración)
Un bloque por panel con «Para qué sirve» (reutiliza la frase que ya tiene cada panel), «Cuándo usarlo» y «Cuidado», según §3.5 del inventario. Lo crítico, en palabras de la app:
- **Emisiones bloqueadas:** «Normalmente está vacío. Antes de desbloquear, busque la consulta en Siigo Nube. Si la factura existe y desbloquea, se puede emitir una segunda ante la DIAN y **no se puede deshacer**.»
- **Reparar historial:** agrega documentos ya emitidos que no quedaron en el historial; no emite ni anula nada.
- **Estado DIAN, Facturas revertidas, Pendientes antiguos, Auditoría:** solo consultan; no cambian nada.

### Pagos y formas de pago (`pagos`)
**Pendiente.** Está en decisión (caminos C1/C2, `docs/AUDIT_REPORT.md` §18.9b). No se escribe ayuda hasta que se decida. En la app, el panel de pagos y las formas de pago llevarán el marcador «Ayuda pendiente».

## Guía rápida de `/ayuda`

- **Recepción — 5 pasos del día:** 1. Entre. 2. Mire «Por facturar». 3. Facture con «Facturar». 4. Si algo dice «sin confirmar» o «rechazada», **no repita**: avise. 5. Revise «Notas crédito» una vez al día.
- **Administración — rutina:** 1. «Conexiones» y modo (Pruebas/Producción). 2. «Estado DIAN» a diario. 3. «Emisiones bloqueadas» debe estar vacío. 4. Catálogo: ítems sin mapear. 5. «Auditoría» si hay dudas.
- **Cuando cambie el personal:** contraseña temporal (administración la crea, la persona la cambia al entrar); si una persona sale, administración desactiva su acceso (`scripts/usuarios.ts`).
- **Glosario:** los términos de la tabla de arriba, A–Z.
