/**
 * Ayuda de la app: TODOS los textos en un solo archivo (fuente: docs/ayuda/TEXTOS.md, aprobado por Jean 2026-10-21).
 *
 * - `estado: "aprobado"` se muestra; `"porRevisar"` NO se renderiza (el panel dice «Texto en revisión»).
 *   Aprueba solo Jean. Para ocultar un texto basta con cambiar su estado.
 * - `**negrita**` marca el nombre EXACTO de un botón o estado tal como sale en pantalla.
 * - Qué cambio de la app obliga a editar qué texto: docs/ayuda/MANTENIMIENTO.md.
 */

export type EstadoAyuda = "aprobado" | "porRevisar";
export type Audiencia = "recepcion" | "admin";

export interface AyudaPantalla {
  id: string;
  audiencia: Audiencia;
  /** Título de la pantalla (también el del panel y el de la guía). */
  titulo: string;
  estado: EstadoAyuda;
  /** Texto fiscal o contable (⚑ en TEXTOS.md): solo informativo para quien mantiene la ayuda. */
  fiscal: boolean;
  /** Una línea. */
  paraQue: string;
  /** 3 a 5 pasos. */
  pasos: string[];
  /** Si no son pasos en orden sino una lista (p. ej. los paneles de Ajustes): título y viñetas en vez de números. */
  listaEnVezDePasos?: string;
  /** 1 a 3 viñetas: qué hacer y a quién avisar. */
  fallas: string[];
  /** Nota corta al pie (opcional). */
  nota?: string;
  /** Términos del glosario que se explican en esta pantalla (se listan en el panel). */
  terminos?: string[];
  /** Si no hay texto porque la decisión sigue abierta. */
  pendienteMotivo?: string;
}

export interface AyudaTermino {
  id: string;
  /** Nombre exacto, como sale en pantalla. */
  termino: string;
  /** Globo del «?»: máximo 2 frases. */
  globo: string;
  estado: EstadoAyuda;
  fiscal: boolean;
}

export const TEXTO_EN_REVISION = "Texto en revisión";
export const AYUDA_PENDIENTE = "Ayuda pendiente";

export const REGLA_DE_ORO =
  "Si ve **Resultado sin confirmar** o **Rechazada por la DIAN**, no repita la factura. Avise al área que corresponde.";

export const DIA_RECEPCION: string[] = [
  "Entre con su correo y contraseña.",
  "En **Por facturar**, deje el filtro en **Listas por facturar**.",
  "Busque al cliente y pulse **Facturar** o **Revisar y facturar**, el que muestre la fila. Si la fila pide **Sí, emitir $…**, lea el cliente, el correo y el total y confirme. Si se abre el panel, revise y emita desde allí.",
  "Una vez al día, mire la pestaña **Notas crédito**.",
];

export const RUTINA_ADMIN: string[] = [
  "En **Ajustes → Conexiones**, mire que diga «Todo funciona».",
  "Confirme el modo: **Pruebas** o **Producción**.",
  "En **Ajustes → Herramientas**, mire **Estado DIAN**.",
  "**Emisiones bloqueadas** debe estar vacío.",
  "Use **Auditoría** si hay dudas.",
];

export const NOTA_PERSONAL_ADMIN =
  "Personal nuevo, contraseña olvidada o salida de alguien: se hace en Ajustes → Usuarios (crear, restablecer contraseña, desactivar).";

export const PANTALLAS: AyudaPantalla[] = [
  {
    id: "cola",
    audiencia: "recepcion",
    titulo: "Cola",
    estado: "aprobado",
    fiscal: false,
    paraQue: "Aquí aparecen las consultas y ventas que ya se cerraron en Provet y están listas para facturar.",
    pasos: [
      "Busque por cliente, paciente o número de factura.",
      "Deje el filtro en **Listas por facturar**. La columna **Estado** debe decir **Lista**.",
      "Pulse **Facturar** (o **Revisar y facturar**, si es el único botón). Si la fila cambia a **Sí, emitir $…**, lea el cliente, el correo y el total y confirme: la factura sale sin abrir el panel. Si se abre el panel, revise y emita desde allí.",
      "Si **Facturar** está gris, falta algo: la nota amarilla de abajo dice qué (por ejemplo, cuántos productos faltan por mapear). Púlsela y el panel se abre en ese campo.",
      "**Revisar y facturar** abre el panel, esté lista o no. Si está gris, esa fila no se puede facturar ahora.",
    ],
    fallas: [
      "Una fila no está en **Listas por facturar**: búsquela en **Todas** (o en **Otras**, si aparece) y pulse el ojo para ver el motivo.",
      "En **Ya facturadas en Siigo**: no la emita, ya existe en Siigo Nube. En **Sin finalizar en Provet**: pida que la finalicen; pasa sola a **Listas por facturar**.",
      "Dice **Resultado sin confirmar** y pasan 30 minutos: no la facture de nuevo. Avise al área que corresponde.",
    ],
    nota: "Celular: solo se puede mirar. Para facturar, use un computador.",
    terminos: [
      "facturar-directo",
      "revisar-y-facturar",
      "comprobante-cambio",
      "usted-otro-puesto",
      "por-facturar",
      "sin-finalizar",
      "ya-facturada-siigo",
      "ya-esta-en-siigo",
      "anterior-inicio",
      "revisando",
      "emitiendo",
      "facturada",
      "sin-confirmar",
      "sin-verificar",
      "rechazada-dian",
    ],
  },
  {
    id: "facturar",
    audiencia: "recepcion",
    titulo: "Emitir factura",
    // Plan CF · CF7: el cajón cambió (opción B). Aprobado por Jean el 2026-11-22.
    estado: "aprobado",
    fiscal: true,
    paraQue: "Revisar los datos del cliente y enviar la factura.",
    pasos: [
      "Mire la insignia del cliente: **✓ Cliente existente**, **Cliente nuevo** u otra.",
      "Si es **Cliente nuevo**, corrija lo que esté en rojo. Esos datos solo van a Siigo.",
      "En contado, elija la forma de pago si falta.",
      "Pulse **Emitir factura**. Si el cliente es nuevo, el botón dice **Crear cliente y emitir**.",
      "Espere a que termine.",
    ],
    fallas: [
      "El botón está apagado: lea **Para emitir falta:** y pulse lo que indica.",
      "Dice «No sabemos si la factura se creó»: no la emita otra vez. Cierre el panel y avise al área que corresponde.",
      "Ve **Sin producto en Siigo**: avise al área que corresponde. Recepción no puede arreglarlo.",
    ],
    terminos: ["cuadra", "nombre-distinto", "solo-documento"],
  },
  {
    id: "historial",
    audiencia: "recepcion",
    titulo: "Historial",
    estado: "aprobado",
    fiscal: true,
    paraQue: "Ver lo ya facturado, bajar el PDF y saber si la DIAN lo aceptó.",
    pasos: [
      "Busque por cliente, documento o número.",
      "Mire **Estado en la DIAN**.",
      "Pulse **PDF** o el ojo (**Ver lo que se envió**).",
      "Si sigue en **Esperando respuesta**, espere: la app vuelve a preguntar sola.",
    ],
    fallas: [
      "Dice **Rechazada**: pulse **Ver motivo y qué hacer**. Después avise al área que corresponde.",
      "Lleva más de 1 hora en **Esperando respuesta**: avise al área que corresponde.",
      "Dice «No se pudo registrar en el historial»: no la emita de nuevo. Avise al área que corresponde.",
    ],
    nota: "Factura a crédito: la insignia amarilla **Recibo pendiente** pasa a **Recibo hecho** (azul) cuando pulsa **Recibo hecho**, con el recibo de abono ya en Siigo Nube. El filtro **Recibos hechos** las junta.",
    terminos: ["estado-dian", "aceptada", "esperando-respuesta", "anulada", "cufe", "factura-credito", "recibo-hecho", "forma-sin-confirmar"],
  },
  {
    id: "anular",
    audiencia: "recepcion",
    titulo: "Anular una factura",
    estado: "aprobado",
    fiscal: true,
    paraQue: "Cancelar entera una factura aceptada. No se puede deshacer.",
    pasos: [
      "En el **Historial**, abra **⋯** en la fila y elija **Anular factura**.",
      "Revise cliente y valor.",
      "Elija el motivo.",
      "Pulse **Anular factura**.",
    ],
    fallas: [
      "Dice «No sabemos si la nota crédito se creó»: cierre y espere 1 minuto. A los 5 minutos, avise al área que corresponde.",
      "Mientras la DIAN no acepte la nota crédito, la factura **sigue vigente**.",
      "Si la DIAN la rechaza, la factura **no** quedó anulada. Avise al área que corresponde.",
    ],
    nota: "Para devolver solo una parte, no use Anular: use la pestaña **Notas crédito**.",
    terminos: ["nota-credito"],
  },
  {
    id: "notas",
    audiencia: "recepcion",
    titulo: "Notas crédito",
    // NC4: aprobado por Jean el 2026-11-18. NP7: paso 4 y términos según la forma de pago, aprobados por Jean el 2026-11-21.
    estado: "aprobado",
    fiscal: true,
    paraQue: "Aquí aparecen las devoluciones de Provet que faltan por descontar de la factura.",
    pasos: [
      "Pulse **Actualizar**. La lista no se actualiza sola.",
      "Empiece por las que dicen **Vencida**.",
      "Si dice **Falta la factura** (consulta posterior al inicio de la app), pulse **Ir a la cola** y facture primero.",
      "Si dice **Hacer en Siigo Nube** (factura anterior al inicio), **Factura a crédito** o **Forma de pago sin confirmar**: la nota crédito se hace en Siigo Nube con el área que corresponde. No la emita aquí; luego pulse **Ya la hice en Siigo**.",
      "En las demás, pulse **Emitir nota crédito**, revise el motivo y confirme.",
    ],
    fallas: [
      "Dice **Es devolución total**: anule la factura desde el **Historial**.",
      "Dice **Resultado incierto** o **Emisión en curso** y no avanza: avise al área que corresponde.",
      "Dice **Rechazada por la DIAN**: avise al área que corresponde.",
    ],
    terminos: ["nota-credito", "vencida", "hacer-en-siigo", "factura-credito", "forma-sin-confirmar"],
  },
  {
    id: "entrar",
    audiencia: "recepcion",
    titulo: "Entrar a la app",
    estado: "aprobado",
    fiscal: false,
    paraQue: "Entrar con su correo, cambiar su contraseña y salir.",
    pasos: [
      "Escriba su correo y contraseña.",
      "Puede cambiar su contraseña cuando quiera (mínimo 10 caracteres).",
      "Al terminar, pulse **Cerrar sesión**.",
    ],
    fallas: [
      "No recuerda la contraseña: pida una nueva a Administración. No existe «olvidé mi contraseña».",
      "Dice **Entrada en pausa por seguridad**: espere el tiempo indicado. No siga probando.",
      "La sesión dura 8 horas. Si termina, pulse **Iniciar sesión**. Las facturas ya emitidas no se pierden.",
    ],
  },
  {
    id: "conexiones",
    audiencia: "admin",
    titulo: "Conexiones",
    estado: "aprobado",
    fiscal: false,
    paraQue: "Mostrar si Provet y Siigo responden.",
    pasos: ["Abra **Ajustes**.", "Lea el cuadro **Conexiones**.", "«Todo funciona» quiere decir que Provet, Siigo y la DIAN responden."],
    fallas: [
      "Provet o Siigo dicen «No responde»: avise al área que corresponde.",
      "«DIAN» es lo que Siigo informa, no una consulta directa a la DIAN.",
    ],
  },
  {
    id: "inicio",
    audiencia: "admin",
    titulo: "Inicio de la app",
    estado: "aprobado",
    fiscal: true,
    paraQue: "Marca desde qué fecha se factura en la app. Lo anterior se factura en Siigo Nube.",
    pasos: [
      "Revise en Siigo Nube qué se facturó a mano.",
      "Pulse **Fijar fecha de inicio**.",
      "Elija fecha y hora (de hace 1 día a 7 días adelante).",
      "Lea **Qué pasa con esta fecha**.",
      "Confirme.",
    ],
    fallas: [
      "Sin fecha, en **Producción** nadie puede facturar.",
      "Mover la fecha hacia adelante deja ventas sin emitir fuera de la cola.",
      "Para fijarla más de 1 día atrás, avise al área que corresponde.",
    ],
    terminos: ["inicio-app", "anterior-inicio"],
  },
  {
    id: "credenciales",
    audiencia: "admin",
    titulo: "Credenciales y modo",
    estado: "aprobado",
    fiscal: true,
    paraQue: "Elegir si se factura en **Pruebas** (facturas sin valor; las notas crédito sí van a la DIAN) o **Producción** (todo va a la DIAN).",
    pasos: [
      "Elija el modo. Para cambiarlo no hace falta escribir las llaves de Siigo.",
      "Si quiere probar la conexión, escriba las 3 llaves (no se guardan) y pulse **Probar conexión con Siigo**.",
      "Pulse **Guardar modo de emisión** y confirme.",
    ],
    fallas: [
      "«Siigo rechazó las llaves»: revise que estén bien copiadas.",
      "«No se pudo confirmar el modo»: no lo cambie. Recargue y pruebe de nuevo.",
    ],
    terminos: ["modo"],
  },
  {
    id: "catalogo",
    audiencia: "admin",
    titulo: "Catálogo",
    estado: "aprobado",
    fiscal: true,
    paraQue: "Decidir con qué producto de Siigo se factura cada ítem de Provet. De ahí salen los impuestos.",
    pasos: [
      "Pulse **Sincronizar catálogos**.",
      "Filtre **Sin mapear**.",
      "Elija el producto de Siigo en cada fila, o pulse **Sugerir coincidencias** y revise.",
      "Pulse **Guardar**. Sin eso, no queda nada.",
    ],
    fallas: [
      "Un ítem sin producto bloquea esa consulta.",
      "Dice «Otro equipo guardó antes»: vuelva a elegir sus cambios.",
      "**Código de respaldo**: producto para consultas sin ítems. Debe existir en Siigo con ese código exacto.",
    ],
    nota: "Métodos de pago: conecte cada medio de pago de Provet con su tipo de pago en Siigo y pulse **Guardar**.",
    terminos: ["sincronizar", "codigo-respaldo"],
  },
  {
    id: "paneles",
    audiencia: "admin",
    titulo: "Paneles de Ajustes",
    // AJ5 (ruta Ajustes → Herramientas) y NP7 (revertidas según la forma de pago): aprobados por Jean el 2026-11-21.
    estado: "aprobado",
    fiscal: true,
    paraQue: "Seis paneles de solo administración, en **Ajustes → Herramientas**, con su cuidado cada uno.",
    listaEnVezDePasos: "Los paneles",
    pasos: [
      "**Estado DIAN**: ver rechazados y documentos sin respuesta. Solo consulta.",
      "**Emisiones bloqueadas**: rescatar una consulta trabada por una emisión que falló a medias.",
      "**Reparar historial**: agregar al historial un documento ya emitido que no aparece. No emite ni anula nada.",
      "**Facturas revertidas en Provet y vigentes aquí**: avisar devoluciones totales cuya factura sigue vigente. Si es de contado, anule desde el **Historial**; si no, en Siigo Nube con el área que corresponde.",
      "**Pendientes antiguos**: ventas viejas que nunca se facturaron aquí. **Auditoría**: quién hizo qué y cuándo. Ambos solo consultan.",
    ],
    fallas: [
      "Peligro. En **Emisiones bloqueadas**, busque primero la factura en Siigo Nube. Si existe y desbloquea, sale duplicada ante la DIAN. No se deshace.",
    ],
    terminos: ["emisiones-bloqueadas"],
  },
  {
    // P4/A2 — texto aprobado por Jean el 2026-11-16 (docs/ayuda/GUIA_CREDITO.md).
    id: "pagos",
    audiencia: "admin",
    titulo: "Pagos y formas de pago",
    estado: "aprobado",
    fiscal: true,
    paraQue: "Elegir si las facturas salen de contado o a crédito, con recibo de abono en Siigo Nube.",
    pasos: [
      "En **Ajustes**, abra **Catálogo** y pulse **Sincronizar catálogos**.",
      "En **Forma de pago de la factura**, elija **Crédito, con abono posterior en Siigo Nube**.",
      "En **Forma de pago de crédito en Siigo**, elija «Clientes Nacionales» y pulse **Guardar**.",
      "Pida que recarguen la app en todos los computadores.",
      "Cada día, haga en Siigo Nube un recibo de abono por factura. Luego pulse **Recibo hecho** en el **Historial**.",
    ],
    fallas: [
      "La cartera del cliente no queda en 0: falta un recibo. Busque las facturas que aún piden **Recibo hecho**.",
      "Una factura a crédito mal hecha no se anula aquí. La anula el área que corresponde en Siigo Nube.",
      "Para volver atrás: elija **Contado (forma de pago de Provet)** y pulse **Guardar**.",
    ],
    nota: "No elija «Anticipo de clientes» ni «Clientes Extranjero»: van a otras cuentas contables.",
    terminos: ["factura-credito", "recibo-hecho"],
  },
  {
    // U4 — texto aprobado por Jean el 2026-11-19 (Plan U).
    id: "usuarios",
    audiencia: "admin",
    titulo: "Usuarios",
    estado: "aprobado",
    fiscal: false,
    paraQue: "Crear cuentas, cambiar contraseñas y desactivar personal sin pedir ayuda al área que corresponde.",
    pasos: [
      "En **Ajustes**, abra **Usuarios**.",
      "Para una persona nueva, pulse **Crear usuario**, escriba su nombre y su usuario (la app agrega @38plus.com), su contraseña, y elija el rol.",
      "Entréguele el usuario completo (por ejemplo ana@38plus.com) y la contraseña en persona: esa contraseña es la definitiva, no se le pide cambiarla.",
      "Si olvidó su clave, pulse **Escribir contraseña…** en su fila y escriba una nueva.",
      "Si alguien se va, pulse **Desactivar**. Sus facturas y la auditoría se conservan.",
    ],
    fallas: [
      "No se puede desactivar la propia cuenta ni a la última persona de Administración: cree otra primero.",
      "Si la persona olvidó su contraseña, pulse **Escribir contraseña…**: la anterior ya no sirve y se cierran sus sesiones.",
      "Si nadie de Administración puede entrar, avise al área que corresponde: tiene un respaldo de emergencia.",
    ],
    terminos: ["quitar-bloqueo", "editar-nombre", "ocultar-desactivadas"],
  },
];

export const GLOSARIO: AyudaTermino[] = [
  { id: "por-facturar", termino: "Por facturar", globo: "Consulta cerrada en Provet que nadie ha facturado. Pulse **Facturar**.", estado: "aprobado", fiscal: false },
  { id: "sin-finalizar", termino: "Sin finalizar en Provet", globo: "La venta sigue abierta en Provet. Al finalizarla allá, pasa sola a **Listas por facturar**.", estado: "aprobado", fiscal: false },
  { id: "ya-facturada-siigo", termino: "Ya facturada en Siigo", globo: "Alguien la facturó a mano en Siigo Nube. No la emita aquí: saldría repetida.", estado: "aprobado", fiscal: false },
  // Plan V · V5.3 — aprobado por Jean el 2026-11-21 (docs/ayuda/TEXTOS.md).
  { id: "ya-esta-en-siigo", termino: "Ya está en Siigo", globo: "Úselo si ya la facturaron a mano en Siigo Nube: sale de **Listas por facturar** y queda en **Descartadas**. Desde el ojo se puede **Volver a la lista**.", estado: "aprobado", fiscal: false },
  { id: "anterior-inicio", termino: "Anterior al inicio de la app", globo: "Se cerró en Provet antes de la fecha de inicio. Esas se facturan en Siigo Nube.", estado: "aprobado", fiscal: true },
  { id: "revisando", termino: "La está revisando", globo: "Otra persona tiene abierta esta consulta. Pregúntele antes de emitir.", estado: "aprobado", fiscal: false },
  { id: "emitiendo", termino: "Emitiendo", globo: "La factura se está enviando ahora. Espere.", estado: "aprobado", fiscal: false },
  { id: "facturada", termino: "Facturada", globo: "La consulta ya tiene factura. No hay nada más que hacer.", estado: "aprobado", fiscal: false },
  { id: "sin-confirmar", termino: "Resultado sin confirmar", globo: "No sabemos si la factura quedó creada. No la repita; la app lo revisa sola.", estado: "aprobado", fiscal: false },
  { id: "sin-verificar", termino: "Sin verificar", globo: "La app no pudo revisar esta fila. Espere o recargue la página.", estado: "aprobado", fiscal: false },
  { id: "rechazada-dian", termino: "Rechazada por la DIAN", globo: "La DIAN no aceptó el documento. No lo emita de nuevo aquí; avise al área que corresponde.", estado: "aprobado", fiscal: true },
  { id: "estado-dian", termino: "Estado en la DIAN", globo: "Dice si la DIAN ya aceptó el documento. Solo una factura **Aceptada** vale.", estado: "aprobado", fiscal: true },
  { id: "aceptada", termino: "Aceptada", globo: "La DIAN la aceptó. Es válida.", estado: "aprobado", fiscal: true },
  { id: "esperando-respuesta", termino: "Esperando respuesta", globo: "La DIAN aún no contesta. La app vuelve a preguntar sola.", estado: "aprobado", fiscal: true },
  { id: "anulada", termino: "Anulada", globo: "Se canceló con una nota crédito.", estado: "aprobado", fiscal: true },
  { id: "cufe", termino: "CUFE", globo: "El código que la DIAN da a cada factura.", estado: "aprobado", fiscal: true },
  { id: "nota-credito", termino: "Nota crédito", globo: "Documento que descuenta o cancela una factura. Una factura no se borra: se anula con una nota crédito.", estado: "aprobado", fiscal: true },
  { id: "vencida", termino: "Vencida", globo: "Ya pasó el plazo de 3 días hábiles para emitir la nota crédito. Es una alerta interna de la clínica.", estado: "aprobado", fiscal: true },
  // Detalle en `docs/ayuda/TEXTOS.md` («Cliente existente · nombre distinto»). Aprobado por Jean el 2026-11-22.
  { id: "nombre-distinto", termino: "Cliente existente · nombre distinto", globo: "El documento ya existe en Siigo con otro nombre. La factura sale a nombre del tercero de Siigo, no del de Provet.", estado: "aprobado", fiscal: true },
  // Plan CE · CE7 — aprobado por Jean el 2026-11-22 (docs/ayuda/TEXTOS.md).
  { id: "solo-documento", termino: "La factura sale con los datos de Siigo", globo: "Siigo ya tiene a este cliente: la factura se envía solo con su documento y Siigo usa su nombre y su correo. El panel no pide dirección.", estado: "aprobado", fiscal: true },
  { id: "cuadra", termino: "Cuadra", globo: "Lo pagado es igual a la suma de las líneas. Si no cuadra, el botón no se activa.", estado: "aprobado", fiscal: false },
  { id: "modo", termino: "Pruebas / Producción", globo: "**Producción**: las facturas van a la DIAN y valen. **Pruebas**: las facturas no van a la DIAN y no valen, pero **las notas crédito sí se envían a la DIAN**.", estado: "aprobado", fiscal: true },
  { id: "inicio-app", termino: "Inicio de la app", globo: "Fecha desde la cual se factura aquí. Lo anterior sigue en Siigo Nube.", estado: "aprobado", fiscal: true },
  { id: "codigo-respaldo", termino: "Código de respaldo", globo: "Producto de Siigo para consultas sin ítems. Debe existir en Siigo con ese código.", estado: "aprobado", fiscal: true },
  { id: "sincronizar", termino: "Sincronizar catálogos", globo: "Trae de Siigo los productos actuales. No guarda: falta pulsar **Guardar**.", estado: "aprobado", fiscal: false },
  { id: "emisiones-bloqueadas", termino: "Emisiones bloqueadas", globo: "Consultas trabadas por una emisión que falló a medias. Desbloquear mal puede duplicar una factura.", estado: "aprobado", fiscal: true },
  // P4/A2 — aprobados por Jean el 2026-11-16 (docs/ayuda/GUIA_CREDITO.md).
  { id: "factura-credito", termino: "Factura a crédito", globo: "El cliente paga como siempre; la factura sale «a crédito» con vencimiento ese mismo día. El pago se registra después con un recibo de abono en Siigo Nube.", estado: "aprobado", fiscal: true },
  { id: "recibo-hecho", termino: "Recibo hecho", globo: "Púlselo cuando el recibo de abono ya esté en Siigo Nube. Cambia la insignia a «Recibo hecho» y no cambia nada en Siigo.", estado: "aprobado", fiscal: true },
  { id: "forma-sin-confirmar", termino: "Forma de pago sin confirmar", globo: "La app no sabe si esa factura salió de contado o a crédito. Por eso no se anula aquí: avise al área que corresponde.", estado: "aprobado", fiscal: true },
  // Plan D · D7 — docs/PLAN_FACTURAR_DIRECTO.md §9. Aprobado por Jean el 2026-11-16. Plan UX · UX3 (C-01, Y-03): reescritos y aprobados por Jean el 2026-11-23.
  { id: "facturar-directo", termino: "Facturar", globo: "Si la fila cambia a **Sí, emitir $…**, emite al confirmar; Esc cancela. Si se abre el panel, revise y emita allí; si está gris, pulse la nota amarilla.", estado: "aprobado", fiscal: true },
  { id: "revisar-y-facturar", termino: "Revisar y facturar", globo: "Abre el panel para revisar y emitir.", estado: "aprobado", fiscal: true },
  { id: "puesto", termino: "Puesto", globo: "Cada computador que usa la app a la vez.", estado: "aprobado", fiscal: false },
  // Plan NC · NC4 — docs/PLAN_NOTAS_CREDITO_PRIMER_USO.md. Aprobado por Jean el 2026-11-18.
  // Plan PC · PC3 — aprobado por Jean el 2026-11-19.
  { id: "comprobante-cambio", termino: "Recargar", globo: "Administración cambió Ajustes mientras usted tenía abierta la consulta. Pulse Recargar y vuelva a emitir: no se envió nada y la consulta sigue libre.", estado: "aprobado", fiscal: true },
  // Plan PC · PC7 — por revisar: Jean lo aprueba en la sesión (docs/ayuda/TEXTOS.md). No se renderiza hasta entonces.
  { id: "usted-otro-puesto", termino: "Usted la tiene abierta", globo: "Es su propia sesión, abierta en otro computador. Ciérrela allá o siga aquí: si emite desde los dos, solo vale la primera.", estado: "aprobado", fiscal: false },
  // Plan UP · UP5 — aprobados por Jean el 2026-11-19 (docs/ayuda/TEXTOS.md).
  { id: "quitar-bloqueo", termino: "Quitar bloqueo", globo: "Tras 5 claves malas la cuenta se bloquea 15 minutos y se libera sola. Este botón la libera ya; si nadie entra desde ese computador, espere los 15 minutos.", estado: "aprobado", fiscal: false },
  { id: "editar-nombre", termino: "Editar nombre", globo: "Cambia solo el nombre que se ve en pantalla, no el correo. La persona lo ve nuevo al volver a entrar.", estado: "aprobado", fiscal: false },
  { id: "ocultar-desactivadas", termino: "Ocultar desactivadas", globo: "Esconde las cuentas desactivadas para ver solo al personal activo. Desmárquela para verlas y reactivarlas.", estado: "aprobado", fiscal: false },
  { id: "hacer-en-siigo", termino: "Hacer en Siigo Nube", globo: "La factura es anterior al inicio de la app: se hizo en Siigo Nube. La nota crédito se hace allí con el área que corresponde; no la emita aquí.", estado: "aprobado", fiscal: true },
];

// ── Consulta (todo lo que la interfaz muestra pasa por aquí: los «porRevisar» nunca salen) ──────────────────────

export const esAprobado = (e: { estado: EstadoAyuda }): boolean => e.estado === "aprobado";

export function pantallaPorId(id: string, lista: AyudaPantalla[] = PANTALLAS): AyudaPantalla | undefined {
  return lista.find((p) => p.id === id);
}

export function terminoPorId(id: string, lista: AyudaTermino[] = GLOSARIO): AyudaTermino | undefined {
  return lista.find((t) => t.id === id);
}

/** Pantallas de una guía (recepción o administración), en orden. */
export function pantallasDe(audiencia: Audiencia, lista: AyudaPantalla[] = PANTALLAS): AyudaPantalla[] {
  return lista.filter((p) => p.audiencia === audiencia);
}

/** Términos aprobados de una pantalla (los «porRevisar» se omiten). */
export function terminosVisibles(p: AyudaPantalla, glosario: AyudaTermino[] = GLOSARIO): AyudaTermino[] {
  return (p.terminos ?? []).flatMap((id) => {
    const t = terminoPorId(id, glosario);
    return t && esAprobado(t) ? [t] : [];
  });
}

/** Lista de textos que esperan el visto bueno de Jean: pantallas y términos con estado «porRevisar». */
export function pendientesDeRevision(pantallas: AyudaPantalla[] = PANTALLAS, glosario: AyudaTermino[] = GLOSARIO): string[] {
  return [
    ...pantallas.filter((p) => !esAprobado(p)).map((p) => `pantalla:${p.id}`),
    ...glosario.filter((t) => !esAprobado(t)).map((t) => `termino:${t.id}`),
  ];
}

// ── `**negrita**` ───────────────────────────────────────────────────────────────────────────────────────────────

export interface TrozoTexto {
  texto: string;
  negrita: boolean;
}

/** Parte un texto en trozos normales y en negrita. Un `**` sin pareja queda como texto (no se pierde nada). */
export function trozosDeTexto(s: string): TrozoTexto[] {
  const partes = s.split("**");
  if (partes.length % 2 === 0) return [{ texto: s, negrita: false }];
  return partes.flatMap((texto, i) => (texto === "" ? [] : [{ texto, negrita: i % 2 === 1 }]));
}

/** Texto plano (sin marcas), para `aria-label` y pruebas. */
export const textoPlano = (s: string): string => s.replaceAll("**", "");

/** Y-01: «Ver la guía completa» abre la guía de la audiencia de la pantalla, en su sección. */
export function guiaHref(p: AyudaPantalla): string {
  return p.audiencia === "admin" ? `/ayuda?guia=admin#${p.id}` : `/ayuda#${p.id}`;
}
