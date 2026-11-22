# Ayuda en la app — Paso 1: inventario (2026-10-21)

Qué hace de verdad cada pantalla, acción y estado, leído en el código (`src/`), no de memoria. Evidencia = `archivo:línea`
(rutas relativas a `src/`). Todo lo que no se pudo confirmar está en «NO VERIFICADO» (última sección): **no lo sé**.
Alcance: sin cambios de lógica fiscal, rutas API ni esquema. **Pagos y formas de pago: pendiente** (decisión C1/C2, `docs/AUDIT_REPORT.md` §18.9b).

## 1. Quién ve qué

| Pantalla / zona | Recepción (employee) | Administración (admin) |
|---|---|---|
| Login, Mi perfil, Cambiar contraseña | Sí | Sí |
| Inicio: Cola, Historial, Notas crédito (pestañas) | Sí (todo, incluida emitir y anular) | Sí + «Detalle para administración» en avisos (`ErrorBanner.tsx:87`, `QueueStateBadge.tsx` «Detalle técnico») |
| Panel «Facturar consulta» | Sí. Solo cambian 2 avisos (líneas sin producto y falta de configuración de Siigo): recepción ve «avise al área que corresponde»; admin ve el enlace al Catálogo (`QuickEditDrawer.tsx:418-439`) | Sí |
| Ajustes → «Conexiones» | Sí | Sí |
| Ajustes → «Inicio de la app» | Ve la fecha, **no la cambia** (`BillingStartCard.tsx:144-150`) | La cambia |
| Ajustes → Herramientas: 6 paneles (Estado DIAN, Emisiones bloqueadas, Reparar historial, Facturas revertidas…, Pendientes antiguos, Auditoría) | No se montan (`settings/tools/page.tsx`) | Sí (bajo 640 px: solo un aviso) |
| Credenciales, Catálogo | Redirige a «/» (`proxy.ts`); APIs responden 403 | Sí (bajo 640 px: aviso «use un computador») |
| Celular (<640 px o <500 px de alto) | **Solo consulta**: cola e historial en tarjetas; sin emitir, anular, notas crédito (`useIsReadOnlyViewport.ts`) | Igual |
| `/ayuda` (nueva) | Sesión válida, sin regla de admin | Igual (hereda `proxy.ts`, nada que cambiar) |

La sesión dura **8 horas** (`sessionCookies.ts:31`). El rol «admin» de la interfaz sale de la cookie `vet_role` (solo pista visual); el candado real está en `proxy.ts` y `requireAdmin`.

## 2. Recepción

### 2.1 Por facturar (antes «Cola de consultas») (`page.tsx`, `ConsultationQueue.tsx`, `QueueStateBadge.tsx`, `QueueCells.tsx`, `externalMatchView.ts`)

Para qué sirve: lista las consultas que Provet trae de los últimos N días para decidir cuáles se facturan. Se actualiza sola (sondeo 20 s la lista, 5–10 s las filas) y con «Actualizar desde Provet».

| Elemento | Qué hace de verdad |
|---|---|
| Buscador «Cliente, paciente o n.º de consulta» | Filtra en el navegador por nombre, documento, paciente o id (`ConsultationQueue.tsx:~226`) |
| Filtros (con conteo) | Vistas fijas: **Listas por facturar** = finalizada en Provet, no fuera del corte, sin factura hecha a mano · **Todas**. Menú **Otras** (V5.1; sin columnas Finalizada ni Estado, sin botones, solo el ojo, V5.2): **Ya facturadas en Siigo** · **Anterior al inicio de la app** · **Sin cobro** · **Descartadas** (las que alguien marcó «Ya está en Siigo»; el ojo trae «Volver a la lista»). Aparte, dos botones que se aplican **dentro de la vista** (2026-11-21, `QueueFilterBar.tsx`, `queueFacets.ts`): **Estado ▾** (Para facturar: Lista, Falta mapear, Revisar en Siigo, Nota crédito · En curso: Sin finalizar en Provet, En edición, Emitiendo; varios = cualquiera) y **Tipo ▾** (Consulta, Venta de mostrador; se cruza con Estado), más **Quitar filtros**. Las opciones sin filas en la vista salen apagadas con 0 (`ConsultationQueue.tsx`) |
| «N ya facturadas · ver en el Historial» | Cuenta las que la app ya facturó en la ventana de la cola; enlaza al Historial (`hiddenInvoiced`) |
| «Facturar» | Abre el panel de emisión. Se apaga si: cargando/emitiendo, totalmente revertida, venta sin finalizar, sin estado del servidor o estado que no permite facturar (`ConsultationQueue.tsx:~438`, `canBill` en `queueState.ts:75`) |
| Avisos sobre la tabla | «No se pudo verificar el estado de facturación…» · «No se pudo leer Siigo» / «Se leyó solo parte de Siigo» (`siigoIndexNotice`) · avisos de conexión (sin internet, Provet 429, Provet no responde, servidor no responde: `queueConnectionNotice.ts`) |

Estados de la columna «Estado» (precedencia en `queueState.ts`; textos en `QueueStateBadge.tsx:49-103`):

| Insignia | Cuándo | ¿Se puede facturar? | Qué hacer |
|---|---|---|---|
| **Lista** (verde; antes «Por facturar») | Sin bloqueo ni factura, y nada que atender | Sí | Facturar |
| Por facturar + «Factura anulada · puede refacturarse» | La app la facturó y luego se anuló con nota crédito | Sí | Facturar de nuevo si hace falta |
| **Sin finalizar en Provet** | La venta sigue abierta en Provet (`provetStatus="pending"`) | No | Buscarla en «Todas» o con Estado ▾ → Sin finalizar en Provet; finalizarla en Provet, pasa sola a «Listas por facturar» |
| **Ya facturada en Siigo · FV-…** | Coincide con una factura hecha a mano en Siigo Nube (mismo cliente y total; `externalMatchView.ts`) | No (sin «Facturar») | No emitir; está en Siigo Nube |
| **Revisar en Siigo** (antes «Posible FV en Siigo»), con «Mismo valor que FV-3-…» debajo | Coincidencia dudosa (varias) | Sí, con aviso | Revisar Siigo Nube antes de emitir |
| **Nota crédito** (roja; antes un aviso bajo el total) | Provet ya devolvió parte de la consulta (`hasCreditNote`) | Revisar | Revisar antes de emitir la factura ordinaria |
| **Anterior al inicio de la app** | Finalizada en Provet antes de la fecha «Inicio de la app» | No | Se factura en Siigo Nube |
| «Sin fecha de finalización en Provet» | Provet no dice cuándo se finalizó | No | Avisar al área que corresponde |
| La está revisando {nombre} / otro puesto | Otro equipo tiene el panel abierto (aviso suave, 90 s de caducidad) | Sí | Preguntarle antes; si las dos emiten solo vale la primera |
| Emitiendo / Anulando · {nombre} | Hay una emisión o anulación en curso | No | Esperar |
| Facturada | Ya tiene factura | No | — (+ «Facturada · pendiente de la DIAN» si la DIAN no ha respondido) |
| **Resultado sin confirmar** | No se supo si la factura se creó | No | **No facturar de nuevo**; la revisión automática lo resuelve; si pasan 30 min, avisar al área que corresponde |
| **Rechazada por la DIAN** | La DIAN rechazó el documento | No | Corregir y reenviar **desde Siigo Nube**, no aquí |
| Anulación sin confirmar / Estado no reconocido | Anulación a medias o estado desconocido | No | Avisar al área que corresponde |
| Sin verificar | El servidor no pudo clasificar la fila | No | Esperar o recargar |

### 2.2 Panel «Facturar consulta #N» (`QuickEditDrawer.tsx`, `EditLockNotice.tsx`, `EmissionModeBanner.tsx`, `ExternalInvoiceMatchDialog.tsx`, `errorTranslator.ts`)

| Elemento | Qué hace de verdad |
|---|---|
| Campos | Persona/Empresa, nombres/apellidos o razón social, tipo y número de documento (NIT: valida dígito de verificación), correo (obligatorio), teléfono (opcional, ≥7 dígitos), forma de pago (obligatoria), valor pagado («Cambiar») |
| «Dirección, ciudad y responsabilidad fiscal» (plegado) | **Solo se usa si el cliente aún no existe en Siigo**. Si existe, la factura sale con los datos de Siigo Nube (`QuickEditDrawer.tsx:560`) |
| Cuadre | El botón exige que **suma de líneas = valor pagado**. La barra «Total de la consulta / Pagado / Diferencia» compara el total de cabecera de Provet (contradicción conocida, `AUDIT_REPORT.md` §15.5 E-03) |
| «Para emitir falta:» | Lista con enlaces a cada campo que falta |
| «Emitir factura» (CF7: sin monto; «Crear cliente y emitir» si el cliente es nuevo) | `POST /api/invoices` con llave de idempotencia; hasta 5 reintentos automáticos solo si Siigo está ocupado (1 s×2ⁿ). Éxito: «Factura N emitida» + «aceptada por la DIAN»; pendiente: «Factura enviada, esperando a la DIAN. No hay que hacer nada.» |
| Atajos | Ctrl+Enter emite; Esc cierra (no mientras emite) |
| Modo (pie) | «Producción · facturas reales» / «Pruebas · sin DIAN» / «Modo sin verificar». Sin confirmar el modo: **bloqueado** (salvo último modo conocido = Producción: deja con aviso) |
| Avisos que **bloquean** | Líneas sin producto en Siigo · falta tipo de documento o vendedor · totales de Provet no cuadran (pide casilla «Revisé las líneas…») · nota crédito parcial en la consulta (pide casilla) · «Provet cambió esta consulta» («Ya revisé los datos») · catálogo de Siigo sin confirmar · ya facturada / en curso / rechazada / revertida por completo |
| Aviso suave de edición | «{nombre} tiene abierta esta consulta desde {hora}» + «La facturo yo». **Nunca bloquea**; el bloqueo real es el servidor |
| Diálogo «Puede que ya esté facturada en Siigo Nube» | El servidor encontró facturas del mismo cliente y total. No se envió nada. «No emitir» o casilla «Revisé Siigo Nube…» + «Emitir de todos modos» |
| Resultados que exigen acción | Rechazada: «No la vuelva a emitir aquí: corríjala y reenvíela desde Siigo Nube». Sin confirmar: cerrar el panel, esperar, 30 min → administración |

Catálogo completo de mensajes de error traducidos: `services/errorTranslator.ts:130-457` (inventario del agente: ~35 códigos). La ayuda **no los duplica**: explica «qué hacer» por familia (datos del cliente · pago · configuración de Siigo · Siigo ocupado · resultado incierto).

### 2.3 Historial (`InvoiceHistory.tsx`, `HistoryFilterBar.tsx`, `StatusBadge.tsx`, `InvoiceSnapshotDrawer.tsx`, `mappers/invoiceHistory.ts`, `mappers/dianStatus.ts`)

| Elemento | Qué hace de verdad |
|---|---|
| Filtro | Todos · Aceptados · Esperando respuesta · Rechazados · Anulados. Búsqueda en el servidor (300 ms) |
| Estado en la DIAN | **Aceptada** (verde) · **Esperando respuesta** (= «Draft»: enviada, la DIAN no ha contestado; «consultada hace…») · **Rechazada** (rojo, con «Mensaje de la DIAN (textual)» y «Qué hacer») · **Anulada** (gris). Un estado desconocido de Siigo se guarda como «Esperando respuesta» (`invoiceHistory.ts:181`) |
| «Ver lo que se envió» | Cajón de solo lectura con cliente, pago y CUFE. Documentos viejos: sin detalle del formulario |
| PDF / XML | PDF siempre; XML solo si está Aceptada y es factura |
| «Preguntar a la DIAN» | **Retirado de la pantalla el 2026-11-21** (Jean). La ruta `POST /api/invoices/[id]/dian-status` sigue en el servidor. La app pregunta sola a los 5 min, 15 min, 1 h, 6 h, 24 h y 48 h; a las 72 h deja de preguntar sola |
| «Anular» | Solo facturas Aceptadas con CUFE. Abre la anulación (§2.4). No existe en celular |
| Alerta global «N facturas rechazadas por la DIAN» | Cuenta **todo** documento Rechazado, **incluidas notas crédito**, aunque el texto diga «facturas» (`invoiceHistoryRead.ts:132`) |
| Actualización | Cada 20 s si la pestaña está visible |

### 2.4 Anulación (`CreditNoteModal.tsx`, `mappers/creditNote.ts`, `creditNoteErrorView.ts`)

- «Anular la factura N»: crea una **nota crédito por el total** que va a la DIAN; «Esto no se puede deshacer». Motivo obligatorio (Error de facturación, Cancelación del servicio, Factura duplicada, Solicitud del cliente, Otro); siempre se envía el código DIAN 2 y el motivo va en observaciones.
- Se envía **con envío a la DIAN siempre**, aunque el modo sea Pruebas (`page.tsx:327-331`).
- Resultado: NC Aceptada → factura «Anulada», la consulta vuelve a «Por facturar». NC «Esperando» → la factura **sigue vigente** hasta que la DIAN acepte. NC Rechazada → la factura **no** queda anulada.
- Si no se sabe si se creó: «No sabemos si la nota crédito se creó» → cerrar, esperar 1 min; si a los 5 min sigue igual, avisar al área que corresponde.

### 2.5 Notas crédito (`CreditNoteQueuePanel.tsx`, `PartialCreditNoteDrawer.tsx`, `mappers/creditNoteQueue.ts`)

- Lista las **devoluciones registradas en Provet** que falta emitir como nota crédito parcial. Se carga al abrir, tras emitir y con «Actualizar» (no se actualiza sola).
- **Plazo:** 3 días hábiles (lunes–viernes, sin descontar festivos) desde la fecha de la devolución, configurable por `CREDIT_NOTE_ALERT_BUSINESS_DAYS` (`creditNoteQueue.ts:378`). **Es una alerta interna de la clínica, el código no cita norma DIAN** → texto «por revisar» con el área que corresponde.
- Estados: Lista para emitir · Falta la factura (→ «Ir a la cola») · Factura bloqueada · Es devolución total (→ anular desde el Historial) · Revisar en Provet · Emisión en curso · Resultado incierto · Rechazada por la DIAN.
- Nota crédito parcial: un solo intento, sin reintento automático; motivo DIAN sugerido por defecto (1), el 2 está deshabilitado (anulación total). **No marca la factura como Anulada.**
- Pestaña oculta en celular.

### 2.6 Login, perfil, contraseña

- Login (`LoginForm.tsx`, `loginRateLimit.ts`): 5 intentos por correo / 15 min → pausa de 15 min; 30 por IP. Mismo mensaje si el correo no existe o la clave falla. **No hay «olvidé mi contraseña»**: la restablece administración con `scripts/usuarios.ts` y la persona debe cambiarla al entrar.
- Contraseña temporal (`must_change_password`): todo redirige a «Cree su contraseña»; mínimo 10 caracteres. Al cambiarla se cierran las sesiones de otros equipos.
- Mi perfil: solo lectura (nombre, correo, rol, vencimiento de sesión) + cerrar sesión.

### 2.7 Avisos globales (`page.tsx`, `SessionExpiredDialog.tsx`, `Toast.tsx`)

- «Su sesión terminó» (401): ventana sin cierre, botón «Iniciar sesión». Las facturas ya emitidas están a salvo.
- Toasts: verde/azul se cierran a los 5 s; amarillo/rojo **no se cierran solos**.
- «No se pudo registrar en el historial: NO la vuelva a emitir; un administrador debe usar «Reparar historial»».

## 3. Compartido (Ajustes) y administración

### 3.1 Ajustes → «Conexiones» (todos)
Cada 60 s revisa Provet (token + 1 consulta) y Siigo (solo token). **«DIAN» es el estado de Siigo copiado**, no se consulta la DIAN. Solo informa: no bloquea nada. «Lento» = más de 2 s; «No responde» = error o 5 s (`healthCheck.ts`).

### 3.2 «Inicio de la app» (todos ven, admin cambia) — **efecto fiscal**
Fecha y hora de corte. Lo que Provet finalizó **antes** sale de «Por facturar» y se factura en Siigo Nube; desde esa hora se factura en la app. Sin fecha: en Pruebas todo sigue igual; **en Producción nadie puede facturar** (`billing_start_missing`). Rango permitido: de hace 1 día a 7 días adelante; más atrás solo por base de datos. Se audita (`config.billing_start`). Mover hacia adelante deja fuera de la cola ventas no emitidas.

### 3.3 Credenciales y modo Pruebas/Producción — **efecto fiscal**
- Pruebas (por defecto): se crean en Siigo **sin enviar a la DIAN**, sin validez legal. Producción: cada factura y nota crédito va a la DIAN. Misma cuenta Siigo en ambos modos; solo cambia el envío (`stampSendFor`).
- Cambiar modo: elegir + «Guardar modo de emisión» + confirmación («¿Pasar a Producción?» / «¿Volver a Pruebas?»). No exige las llaves de Siigo (el servidor no las recibe). Aplica a todos los puestos al recargar. Se audita.
- «Probar conexión con Siigo»: es lo único que exige las 3 llaves escritas; no guarda.
- Las llaves reales de Siigo y de Provet viven en el servidor (variables de entorno); las configura el área que corresponde.

### 3.4 Catálogo (mapeo) — **efecto fiscal (impuestos del documento)**
- Une cada ítem de Provet con un producto de Siigo; el producto decide código, IVA, cuenta e inventario. Sin producto → no se puede facturar esa consulta.
- «Sincronizar catálogos» (lee Siigo y lo comparte con todos los puestos) → revisar → **«Guardar»** (el mapeo no se guarda hasta entonces). «Sugerir coincidencias»: solo exactas, no guarda. «Descargar sin mapear (CSV)».
- «Código de respaldo»: producto de Siigo que se usa cuando una consulta llega **sin ítems** (una línea «Consulta Veterinaria General»). Debe existir exacto en el catálogo.
- «Configuración de emisión»: comprobante de factura, comprobante de nota crédito, vendedor. «Cliente nuevo en Siigo»: ciudad y responsabilidad fiscal por defecto.
- **Formas de pago (`PaymentMapping`): pendiente** (decisión C1/C2).

### 3.5 Paneles de administración (Ajustes, solo admin)

| Panel | Para qué | Riesgo | Cuándo se usa |
|---|---|---|---|
| Estado DIAN | Solo lectura: rechazados, sin respuesta >1 h/72 h, bloqueos de nota crédito, anomalías | Ninguno | A diario |
| **Emisiones bloqueadas** | Rescatar consultas trabadas por una emisión que falló a medias. Normalmente vacío | **Alto e irreversible** al «Desbloquear»: si la factura sí existía, se puede emitir un segundo documento ante la DIAN | Solo tras buscar la consulta en Siigo Nube y no hallar factura; el botón exige 2 búsquedas automáticas separadas 10 min |
| Reparar historial | Agrega al historial documentos emitidos que no quedaron registrados | Bajo (solo escribe una fila) | Cuando un documento emitido no aparece |
| Facturas revertidas en Provet y vigentes aquí | Avisa devoluciones **totales** en Provet cuya factura sigue vigente | Ninguno | Para anularlas desde el Historial |
| Pendientes antiguos | Busca (30 días) emisiones sin confirmar y consultas nunca facturadas | Ninguno | Revisión periódica |
| Auditoría | Quién emitió, anuló, desbloqueó o cambió configuración y cuándo | Ninguno | Para aclarar dudas |

Revisión automática de bloqueos: la corre un trabajo de GitHub cada hora (`.github/workflows/reconcile-claims.yml`); si no corre, el panel avisa a las 3 h.

## 4. Hallazgos que cambian cómo se escribe la ayuda

1. **«La está revisando otro puesto»** existe en la **cola** (`QueueStateBadge.tsx:60`), no en el panel; el panel dice «{nombre} tiene abierta esta consulta». La ayuda usa ambos textos según dónde esté.
2. El filtro **«Ya facturadas en Siigo»** y **«Anterior al inicio de la app»** solo aparecen cuando tienen filas: la ayuda no debe prometer que siempre se ven.
3. La alerta «facturas rechazadas» **cuenta también notas crédito**. No se corrige (sin cambios de lógica); la ayuda dice «documentos».
4. El plazo de 3 días hábiles **no tiene base legal citada en el código** → «por revisar».
5. La etiqueta «Sin respuesta DIAN (72 h)» es del panel de administración; en el Historial la fila sigue como «Esperando respuesta».
6. Hoy **no existe ningún «?» ni ayuda contextual**: solo `title` en algunos botones y una frase al inicio de cada panel de administración («Para qué sirve:», `AdminPanel.tsx:50`). La ayuda de administración reutiliza esas frases, no las duplica.

## 5. NO VERIFICADO (no lo sé)

- Nombres exactos de las variables de entorno de las llaves de Siigo; valor por defecto de `PROVET_SYNC_WINDOW_DAYS`; si `CREDIT_NOTE_ALERT_BUSINESS_DAYS` está definida en producción.
- Si el trabajo horario `reconcile-claims` corre hoy en producción (solo lo indica el aviso de pulso).
- Base legal del plazo de 3 días hábiles.
- Texto exacto del aviso «Contraseña cambiada» fuera de lo leído en `page.tsx:224`; nombre del CSV de «sin mapear».
- Textos de los errores locales de los mappers (`UnmappedPaymentMethodError`, `MissingCustomerAddressError`…) y de los 409 del servidor (`consultation_already_claimed`…): viven en rutas/mappers que no se releyeron; la ayuda no los cita.
- Si el panel de emisión bloquea por falta del comprobante de nota crédito.
- Cómo decide exactamente el servidor «Ya facturada en Siigo» (la UI dice «mismo cliente y mismo total, de esos días»).
- Comportamiento en dispositivos reales (T16 solo se probó en Chromium).
