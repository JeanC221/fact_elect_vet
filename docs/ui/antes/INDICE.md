# Capturas «antes» (T14)

Capturas de la app actual (`next start` + Postgres 16 local con TLS, APIs de Provet y Siigo interceptadas, datos
ficticios; ningún dato real). 1366×768 salvo los archivos `-1920`. Generadas el 2026-10-19 sobre `main` sin cambios en `src/`.
Cada tarjeta de `docs/ui/mockups/` enlaza las suyas en la pestaña «Antes (captura real)».

| Archivo | Pantalla | Estado | Cómo se forzó |
|---|---|---|---|
| `01-login-bloqueo-intentos-1366.png` | Login | Bloqueo por intentos fallidos | 6 intentos fallidos seguidos con un correo ficticio (límite real: 5 en 15 min) |
| `01-login-cambio-contrasena-actual-incorrecta-1366.png` | Cambio de contraseña obligatorio | Contraseña actual incorrecta (error del servidor) | Clave actual errónea enviada al server action real |
| `01-login-cambio-contrasena-errores-1366.png` | Cambio de contraseña obligatorio | Errores de validación | Clave nueva corta + confirmación distinta (validación del cliente, no se envía) |
| `01-login-cambio-contrasena-obligatorio-1366.png` | Cambio de contraseña obligatorio | Redirección tras login de usuario nuevo | Login real de nueva.prueba (must_change_password) → /settings/password |
| `01-login-cambio-contrasena-obligatorio-1920.png` | Cambio de contraseña obligatorio | Redirección tras login de usuario nuevo (1920×1080) | Login real de nueva.prueba (must_change_password) → /settings/password |
| `01-login-cambio-obligatorio-intenta-panel-1366.png` | Cambio de contraseña obligatorio | Intento de ir al panel sin cambiar la clave | Navegar a / con sesión mcp → el proxy redirige |
| `01-login-credenciales-incorrectas-1366.png` | Login | Credenciales incorrectas | Correo ficticio inexistente + clave errónea contra el servidor real |
| `01-login-vacio-1366.png` | Login | Formulario vacío | Navegación a /login sin sesión |
| `01-login-vacio-1920.png` | Login | Formulario vacío (1920×1080) | Navegación a /login sin sesión |
| `01-login-validacion-campos-1366.png` | Login | Validación de campos vacíos | Enviar el formulario sin datos |
| `02-cola-boton-deshabilitado-hover-1366.png` | Cola de Consultas | «Facturar» deshabilitado (solo explicado con title) | Hover sobre la fila emitiéndose en otro puesto |
| `02-cola-busqueda-sin-resultados-1366.png` | Cola de Consultas | Búsqueda sin resultados | Texto «zzzz-no-existe» en el buscador |
| `02-cola-cargando-1366.png` | Cola de Consultas | Carga inicial | GET /api/consultations retrasado 25 s, sin caché local |
| `02-cola-estado-no-verificado-1366.png` | Cola de Consultas | Estado de facturación no verificable (BD de claims caída) | meta.queueState="unavailable" y queueState=null en cada fila |
| `02-cola-filtro-en-curso-1366.png` | Cola de Consultas | Filtro «En curso en Provet» | Clic en el segmento |
| `02-cola-filtro-todas-1366.png` | Cola de Consultas | Filtro «Todas» | Clic en el segmento |
| `02-cola-lista-por-facturar-1366.png` | Cola de Consultas | Lista con datos (filtro «Por facturar») | Fixture de 33 consultas (24 finalizadas, 6 en curso, 3 facturadas ocultas) con todos los estados de cola |
| `02-cola-lista-por-facturar-1920.png` | Cola de Consultas | Lista con datos (filtro «Por facturar») (1920×1080) | Fixture de 33 consultas (24 finalizadas, 6 en curso, 3 facturadas ocultas) con todos los estados de cola |
| `02-cola-pagina-2-1366.png` | Cola de Consultas | Segunda página de «Por facturar» | Clic en la flecha de paginación |
| `02-cola-provet-429-1366.png` | Cola de Consultas | Provet limita peticiones (429) | 502 con el cuerpo real que produce el route ante un 429 de Provet |
| `02-cola-provet-caido-real-1366.png` | Cola de Consultas | Provet caído (error real del servidor) | Sin interceptar /api/consultations: el servidor real responde con Provet inalcanzable |
| `02-cola-provet-tiempo-agotado-1366.png` | Cola de Consultas | Provet lento (503 queue_time_budget_exhausted) | 503 interceptado |
| `02-cola-refresco-toast-1366.png` | Cola de Consultas | Toast tras «Refrescar Atenciones» | Clic en Refrescar (respuesta fixture) |
| `02-cola-sesion-expirada-401-1366.png` | Cola de Consultas | Sesión expirada (401 en todas las API) | Todas las llamadas /api/* responden 401 «Sesión requerida.» |
| `02-cola-sesion-expirada-401-historial-1366.png` | Historial de Facturas | Sesión expirada (401) vista en Historial | Igual que el anterior, cambiando de pestaña |
| `02-cola-sin-conexion-1366.png` | Cola de Consultas | Sin conexión (fetch abortado) | route.abort() en todas las API de la pantalla |
| `02-cola-vacia-por-facturar-1366.png` | Cola de Consultas | «Por facturar» vacío (solo hay en curso) | Fixture solo con consultas no finalizadas en Provet |
| `02-cola-vacia-provet-sin-datos-1366.png` | Cola de Consultas | Provet no devolvió consultas | rows=[] y meta.provetConsultations=0 |
| `03-drawer-abierto-1366.png` | Edición rápida (QuickEditDrawer) | Abierto, datos completos, sin medio de pago elegido | Clic en «Facturar» de la consulta 48213 |
| `03-drawer-abierto-1920.png` | Edición rápida (QuickEditDrawer) | Abierto, datos completos, sin medio de pago elegido (1920×1080) | Clic en «Facturar» de la consulta 48213 |
| `03-drawer-bloqueado-otro-puesto-1366.png` | Edición rápida | Abierta en otro puesto (EditLockNotice) | POST /editing responde held=false con holder «Camila Ficticia» |
| `03-drawer-bloqueo-no-verificable-1366.png` | Edición rápida | No se pudo comprobar el bloqueo (503) | POST /editing responde 503 |
| `03-drawer-emitiendo-1366.png` | Edición rápida | Emitiendo (overlay de espera) | POST /api/invoices interceptado (ver capture.js) |
| `03-drawer-emitiendo-otro-puesto-1366.png` | Edición rápida | Otro puesto está emitiendo esta consulta | GET /api/queue-state devuelve EN_PROCESO (emitting, Camila Ficticia) |
| `03-drawer-error-autenticacion-siigo-1366.png` | Edición rápida | Autenticación con Siigo falló | POST /api/invoices interceptado (ver capture.js) |
| `03-drawer-error-conflicto-409-1366.png` | Edición rápida | Conflicto de claim (409, otro puesto) | POST /api/invoices interceptado (ver capture.js) |
| `03-drawer-error-datos-invalidos-1366.png` | Edición rápida | Error de validación de Siigo (invalid_identification) | POST /api/invoices interceptado (ver capture.js) |
| `03-drawer-error-dian-rechazo-1366.png` | Edición rápida | DIAN rechaza la factura | POST /api/invoices interceptado (ver capture.js) |
| `03-drawer-error-generico-500-1366.png` | Edición rápida | Error 500 sin código conocido | POST /api/invoices interceptado (ver capture.js) |
| `03-drawer-error-no-verificada-1366.png` | Edición rápida | Emisión sin verificar (502 emission_unverified) | POST /api/invoices interceptado (ver capture.js) |
| `03-drawer-error-respuesta-perdida-1366.png` | Edición rápida | Respuesta perdida (resultado desconocido) | POST /api/invoices interceptado (ver capture.js) |
| `03-drawer-error-siigo-429-1366.png` | Edición rápida | Siigo limita peticiones (429) | POST /api/invoices interceptado (ver capture.js) |
| `03-drawer-error-siigo-caido-cola-1366.png` | Cola de Consultas | Banner de error que queda en la cola tras cerrar el panel | Escape tras el error de Siigo caído |
| `03-drawer-error-siigo-caido-final-1366.png` | Edición rápida | Siigo caído: mensaje final tras 5 reintentos | 503 service_unavailable en todos los intentos |
| `03-drawer-error-siigo-caido-reintentando-1366.png` | Edición rápida | Siigo caído: reintentos automáticos | POST /api/invoices interceptado (ver capture.js) |
| `03-drawer-exito-toast-1366.png` | Edición rápida | Factura emitida: toast de éxito | POST /api/invoices responde Accepted |
| `03-drawer-facturada-otro-puesto-1366.png` | Edición rápida | Facturada desde otro puesto | GET /api/queue-state devuelve FACTURADO |
| `03-drawer-items-sin-mapear-1366.png` | Edición rápida | Ítem sin producto Siigo | Consulta 48223 con «Ecografía abdominal» (código Provet 1999 sin mapeo) |
| `03-drawer-listo-para-emitir-1366.png` | Edición rápida | Listo para emitir (medio de pago elegido, scroll al final) | Seleccionar «Efectivo» y desplazar el panel |
| `03-drawer-modo-cache-produccion-1366.png` | Edición rápida + etiqueta de modo en la barra | Modo sin confirmar, caché producción (advierte) | GET /api/emission-mode interceptado + caché local «production» |
| `03-drawer-modo-cache-sandbox-1366.png` | Edición rápida + etiqueta de modo en la barra | Modo sin confirmar, caché sandbox (bloquea) | GET /api/emission-mode interceptado + caché local «sandbox» |
| `03-drawer-modo-produccion-1366.png` | Edición rápida + etiqueta de modo en la barra | Modo producción confirmado | GET /api/emission-mode interceptado |
| `03-drawer-modo-sandbox-1366.png` | Edición rápida + etiqueta de modo en la barra | Modo sandbox confirmado | GET /api/emission-mode interceptado |
| `03-drawer-modo-sin-confirmar-1366.png` | Edición rápida + etiqueta de modo en la barra | Modo sin confirmar, sin caché (bloquea) | GET /api/emission-mode interceptado |
| `03-drawer-modo-verificando-1366.png` | Edición rápida + etiqueta de modo en la barra | Verificando modo (carga) | GET /api/emission-mode interceptado |
| `03-drawer-nota-credito-asociada-1366.png` | Edición rápida | Consulta con nota crédito parcial en Provet | Consulta 48221 con hasCreditNote |
| `03-drawer-pago-descuadrado-1366.png` | Edición rápida | Monto pagado no cuadra (ReconciliationBar) | Editar monto pagado a 80.000 frente a 85.000 |
| `03-drawer-provet-cambio-datos-1366.png` | Edición rápida | Provet cambió la consulta con el panel abierto | Segunda respuesta de /api/consultations con una línea más (refresco forzado con evento focus) |
| `03-drawer-respuesta-perdida-reabierto-1366.png` | Edición rápida | Reabierto tras respuesta perdida (emisión retenida) | Cerrar y volver a abrir la misma consulta |
| `03-drawer-totales-no-cuadran-1366.png` | Edición rápida | Totales de Provet no cuadran (C-11) | Consulta 48220 con totalMismatch |
| `03-drawer-validacion-correo-nit-1366.png` | Edición rápida | Falta correo, NIT sin dígito de verificación, sin dirección | Consulta 48224 (empresa con NIT 900123456 y correo vacío) |
| `03-drawer-validacion-pie-1366.png` | Edición rápida | Validación: parte inferior y botón deshabilitado | Mismo caso, panel desplazado |
| `04-historial-anular-enviando-1366.png` | Anular factura | Confirmado, anulando… | POST /api/credit-notes retrasado 60 s |
| `04-historial-anular-error-1366.png` | Anular factura | Error de Siigo al anular | POST /api/credit-notes interceptado |
| `04-historial-anular-error-409-1366.png` | Anular factura | Conflicto 409 al anular (otro puesto) | POST /api/credit-notes interceptado |
| `04-historial-anular-exito-1366.png` | Anular factura | Nota crédito generada (toast) | POST /api/credit-notes interceptado |
| `04-historial-anular-modal-1366.png` | Anular factura (CreditNoteModal) | Abierto | Clic en el ícono de anular de FV-1-2061 |
| `04-historial-anular-respuesta-perdida-1366.png` | Anular factura | Respuesta perdida al anular | POST /api/credit-notes interceptado |
| `04-historial-busqueda-sin-resultados-1366.png` | Historial de Facturas | Búsqueda sin resultados | Texto «zzzz» |
| `04-historial-cargando-1366.png` | Historial de Facturas | Cargando | GET /api/invoice-history retrasado 30 s |
| `04-historial-consulta-dian-limitada-1366.png` | Historial de Facturas | Consulta DIAN repetida antes de 1 min | dian-status responde result=throttled |
| `04-historial-consulta-dian-toast-1366.png` | Historial de Facturas | Consulta DIAN: aceptada (toast) | POST /api/invoices/{id}/dian-status → outcome accepted |
| `04-historial-descarga-pdf-toast-1366.png` | Historial de Facturas | Descarga de PDF (toast) | GET /api/invoices/{id}/pdf con PDF ficticio |
| `04-historial-detalle-rechazo-1366.png` | Historial de Facturas | Detalle del rechazo DIAN desplegado | Clic en «Ver detalle del rechazo» |
| `04-historial-error-1366.png` | Historial de Facturas | Error al cargar | GET /api/invoice-history 500 |
| `04-historial-filtro-aceptadas-1366.png` | Historial de Facturas | Filtro «Aceptadas» | Clic en el filtro (filtrado por el fixture del servidor) |
| `04-historial-filtro-anuladas-1366.png` | Historial de Facturas | Filtro «Anuladas» | Clic en el filtro (filtrado por el fixture del servidor) |
| `04-historial-filtro-borradores-1366.png` | Historial de Facturas | Filtro «Borradores» | Clic en el filtro (filtrado por el fixture del servidor) |
| `04-historial-filtro-rechazadas-1366.png` | Historial de Facturas | Filtro «Rechazadas» | Clic en el filtro (filtrado por el fixture del servidor) |
| `04-historial-lista-1366.png` | Historial de Facturas | Lista con aceptadas, borradores, rechazada, anuladas y notas crédito | Fixture de 14 documentos |
| `04-historial-lista-1920.png` | Historial de Facturas | Lista con aceptadas, borradores, rechazada, anuladas y notas crédito (1920×1080) | Fixture de 14 documentos |
| `04-historial-snapshot-drawer-1366.png` | Datos enviados (InvoiceSnapshotDrawer) | Abierto | Clic en el ojo de la primera factura |
| `04-historial-vacio-1366.png` | Historial de Facturas | Sin facturas | Página vacía (total 0) |
| `05-notas-credito-cargando-1366.png` | Notas crédito pendientes | Cargando | Respuesta retrasada 30 s |
| `05-notas-credito-drawer-parcial-1366.png` | Nota crédito parcial (PartialCreditNoteDrawer) | Abierto | Clic en «Emitir nota crédito» de NC Provet #7731 |
| `05-notas-credito-drawer-parcial-emitiendo-1366.png` | Nota crédito parcial | Emitiendo… | Interceptación de /api/invoice-history/{id} o /api/partial-credit-notes |
| `05-notas-credito-drawer-parcial-error-409-1366.png` | Nota crédito parcial | Error 409 al emitir (ya reclamada) | Interceptación de /api/invoice-history/{id} o /api/partial-credit-notes |
| `05-notas-credito-drawer-parcial-error-502-1366.png` | Nota crédito parcial | Respuesta 502 sin cuerpo (resultado desconocido) | Interceptación de /api/invoice-history/{id} o /api/partial-credit-notes |
| `05-notas-credito-drawer-parcial-exito-1366.png` | Nota crédito parcial | Emitida (toast) | Interceptación de /api/invoice-history/{id} o /api/partial-credit-notes |
| `05-notas-credito-drawer-parcial-sin-factura-original-1366.png` | Nota crédito parcial | Validación: factura original no está en el historial | Interceptación de /api/invoice-history/{id} o /api/partial-credit-notes |
| `05-notas-credito-error-1366.png` | Notas crédito pendientes | Error al cargar | 502 con mensaje real de Provet 429 |
| `05-notas-credito-error-badge-en-cola-1366.png` | Cola de Consultas | Badge «!» en la pestaña Notas crédito | Mismo error, vista desde la cola |
| `05-notas-credito-lista-con-vencidas-1366.png` | Notas crédito pendientes | Lista con vencidas, listas, sin factura, inciertas | Fixture de 5 notas crédito de Provet |
| `05-notas-credito-lista-con-vencidas-1920.png` | Notas crédito pendientes | Lista con vencidas, listas, sin factura, inciertas (1920×1080) | Fixture de 5 notas crédito de Provet |
| `05-notas-credito-vacia-1366.png` | Notas crédito pendientes | Sin pendientes | items=[] |
| `06-ajustes-admin-inicio-1366.png` | Configuración (admin) | Semáforo con servicios online/degradado/caído | GET /api/health interceptado |
| `06-ajustes-admin-inicio-1920.png` | Configuración (admin) | Semáforo con servicios online/degradado/caído (1920×1080) | GET /api/health interceptado |
| `06-ajustes-empleado-1366.png` | Configuración (recepción) | Vista de empleado | Sesión de recepcion.prueba |
| `06-ajustes-empleado-1920.png` | Configuración (recepción) | Vista de empleado (1920×1080) | Sesión de recepcion.prueba |
| `06-ajustes-empleado-intenta-credenciales-1366.png` | Credenciales (recepción) | Empleado navega a /settings/credentials | URL directa con sesión de empleado |
| `06-ajustes-empleado-panel-1366.png` | Cola de Consultas (recepción) | Barra de navegación de empleado | Sesión de recepcion.prueba con fixture de cola |
| `06-ajustes-panel-anulaciones-datos-1366.png` | Configuración › Anulaciones sin reconciliar | Con datos | Fixture del endpoint del panel (y «Buscar» en los paneles bajo demanda) |
| `06-ajustes-panel-anulaciones-error-1366.png` | Configuración › Anulaciones sin reconciliar | Error | Endpoint del panel 500 con mensaje técnico |
| `06-ajustes-panel-anulaciones-vacio-1366.png` | Configuración › Anulaciones sin reconciliar | Vacío | Endpoint del panel con lista vacía |
| `06-ajustes-panel-auditoria-datos-1366.png` | Configuración › Auditoría | Con datos | Fixture del endpoint del panel (y «Buscar» en los paneles bajo demanda) |
| `06-ajustes-panel-auditoria-error-1366.png` | Configuración › Auditoría | Error | Endpoint del panel 500 con mensaje técnico |
| `06-ajustes-panel-auditoria-vacio-1366.png` | Configuración › Auditoría | Vacío | Endpoint del panel con lista vacía |
| `06-ajustes-panel-emisiones-bloqueadas-datos-1366.png` | Configuración › Emisiones bloqueadas | Con datos | Fixture del endpoint del panel (y «Buscar» en los paneles bajo demanda) |
| `06-ajustes-panel-emisiones-bloqueadas-error-1366.png` | Configuración › Emisiones bloqueadas | Error | Endpoint del panel 500 con mensaje técnico |
| `06-ajustes-panel-emisiones-bloqueadas-vacio-1366.png` | Configuración › Emisiones bloqueadas | Vacío | Endpoint del panel con lista vacía |
| `06-ajustes-panel-emisiones-confirmar-desbloqueo-1366.png` | Configuración › Emisiones bloqueadas | Confirmación de desbloqueo | Clic en «Desbloquear» de la consulta 48177 |
| `06-ajustes-panel-emisiones-desbloqueado-1366.png` | Configuración › Emisiones bloqueadas | Desbloqueo hecho (banner) | DELETE /api/invoice-claims 200 |
| `06-ajustes-panel-emisiones-reconciliado-1366.png` | Configuración › Emisiones bloqueadas | Resultado de «Reconciliar ahora» | POST /api/claims/reconcile 200 |
| `06-ajustes-panel-estado-dian-datos-1366.png` | Configuración › Estado DIAN | Con datos | Fixture del endpoint del panel (y «Buscar» en los paneles bajo demanda) |
| `06-ajustes-panel-estado-dian-error-1366.png` | Configuración › Estado DIAN | Error | Endpoint del panel 500 con mensaje técnico |
| `06-ajustes-panel-estado-dian-vacio-1366.png` | Configuración › Estado DIAN | Vacío | Endpoint del panel con lista vacía |
| `06-ajustes-panel-nc-confirmar-desbloqueo-1366.png` | Configuración › Emisiones bloqueadas (notas crédito) | Confirmación de desbloqueo de NC | Clic en «Desbloquear» de la NC Provet #7729 |
| `06-ajustes-panel-pendientes-antiguos-datos-1366.png` | Configuración › Pendientes antiguos | Con datos | Fixture del endpoint del panel (y «Buscar» en los paneles bajo demanda) |
| `06-ajustes-panel-pendientes-antiguos-error-1366.png` | Configuración › Pendientes antiguos | Error | Endpoint del panel 500 con mensaje técnico |
| `06-ajustes-panel-pendientes-antiguos-vacio-1366.png` | Configuración › Pendientes antiguos | Vacío | Endpoint del panel con lista vacía |
| `06-ajustes-panel-reparar-hecho-1366.png` | Configuración › Reparar historial | Reparación realizada | POST /api/invoice-history/repair → repaired |
| `06-ajustes-panel-reparar-historial-datos-1366.png` | Configuración › Reparar historial | Con datos | Fixture del endpoint del panel (y «Buscar» en los paneles bajo demanda) |
| `06-ajustes-panel-reparar-historial-error-1366.png` | Configuración › Reparar historial | Error | Endpoint del panel 500 con mensaje técnico |
| `06-ajustes-panel-reparar-historial-vacio-1366.png` | Configuración › Reparar historial | Vacío | Endpoint del panel con lista vacía |
| `06-ajustes-salud-cargando-1366.png` | Configuración | Semáforo cargando | GET /api/health retrasado 30 s |
| `06-ajustes-salud-error-1366.png` | Configuración | Semáforo: error al consultar /api/health | GET /api/health 500 |
| `07-credenciales-cambio-a-produccion-1366.png` | Credenciales y modo de emisión | Cambio a Producción antes de guardar | Campos ficticios + clic en «Producción» |
| `07-credenciales-guardado-error-1366.png` | Credenciales y modo de emisión | Error al guardar (toast) | PUT /api/emission-mode 500 |
| `07-credenciales-guardado-ok-1366.png` | Credenciales y modo de emisión | Guardado con éxito (toast) | PUT /api/emission-mode 200 |
| `07-credenciales-lectura-no-disponible-1366.png` | Credenciales y modo de emisión | Servidor no pudo leer el modo (503) | GET /api/emission-mode 503 |
| `07-credenciales-probar-conexion-falla-1366.png` | Credenciales y modo de emisión | Probar conexión: falla | POST /api/credentials/health → ok=false |
| `07-credenciales-probar-conexion-ok-1366.png` | Credenciales y modo de emisión | Probar conexión: OK | POST /api/credentials/health → ok |
| `07-credenciales-produccion-1366.png` | Credenciales y modo de emisión | Modo Producción cargado | GET /api/emission-mode → production |
| `07-credenciales-produccion-1920.png` | Credenciales y modo de emisión | Modo Producción cargado (1920×1080) | GET /api/emission-mode → production |
| `07-credenciales-sandbox-1366.png` | Credenciales y modo de emisión | Modo Sandbox (Pruebas) cargado | GET /api/emission-mode → sandbox |
| `07-credenciales-validacion-1366.png` | Credenciales y modo de emisión | Errores de validación | Guardar con campos vacíos |
| `08-mapeo-cargado-1366.png` | Mapeo de catálogo | Cargado (configuración de emisión arriba) | Mapeo del servidor + catálogos Siigo en localStorage |
| `08-mapeo-cargado-1920.png` | Mapeo de catálogo | Cargado (configuración de emisión arriba) (1920×1080) | Mapeo del servidor + catálogos Siigo en localStorage |
| `08-mapeo-guardado-ok-1366.png` | Mapeo de catálogo | Guardado (toast) | PUT /api/catalog-mapping 200 |
| `08-mapeo-guardar-conflicto-1366.png` | Mapeo de catálogo | Error al guardar: conflicto de versión (toast) | PUT /api/catalog-mapping 409 |
| `08-mapeo-items-1366.png` | Mapeo de catálogo › Ítems | Tabla de ítems mapeados | Scroll interno hasta «Ítems / Servicios» |
| `08-mapeo-items-sin-mapear-1366.png` | Mapeo de catálogo › Ítems | Ítems sin mapear | Mapeo parcial (4 de 9 ítems) |
| `08-mapeo-lectura-no-disponible-1366.png` | Mapeo de catálogo | Mapeo del servidor no disponible (503) + catálogo Provet caído | GET /api/catalog-mapping 503 y /api/provet-catalog 502 |
| `08-mapeo-pagos-1366.png` | Mapeo de catálogo › Métodos de pago | Mapeo de pagos | Scroll interno hasta «Métodos de Pago» |
| `08-mapeo-pagos-sin-mapear-1366.png` | Mapeo de catálogo › Métodos de pago | Pagos sin mapear / tipo inactivo | Mapeo parcial de pagos |
| `08-mapeo-sin-catalogos-siigo-1366.png` | Mapeo de catálogo | Equipo sin catálogos de Siigo sincronizados | localStorage vacío |
| `08-mapeo-sin-vendedor-1366.png` | Mapeo de catálogo | Sin vendedor configurado | Mapeo parcial (sellerId null) |
| `08-mapeo-sincronizando-1366.png` | Mapeo de catálogo | Sincronizando catálogos | POST /api/catalogs/sync retrasado 30 s |
| `08-mapeo-sincronizar-error-1366.png` | Mapeo de catálogo | Error al sincronizar (toast) | POST /api/catalogs/sync 502 con mensaje técnico de Siigo |
| `09-perfil-admin-1366.png` | Perfil | Perfil del administrador | Sesión real de admin.prueba (datos de staff_users) |
| `09-perfil-admin-1920.png` | Perfil | Perfil del administrador (1920×1080) | Sesión real de admin.prueba (datos de staff_users) |
| `09-perfil-empleado-1366.png` | Perfil | Perfil de recepción | Sesión real de recepcion.prueba |
| `10-contrasena-misma-clave-1366.png` | Cambiar contraseña | Validación: la nueva es igual a la actual | Mismos valores en los tres campos (validación del cliente) |
| `10-contrasena-voluntaria-1366.png` | Cambiar contraseña | Cambio voluntario (admin) | Navegación a /settings/password con sesión normal |
| `10-contrasena-voluntaria-1920.png` | Cambiar contraseña | Cambio voluntario (admin) (1920×1080) | Navegación a /settings/password con sesión normal |
| `11-no-encontrada-pagina-1366.png` | Página no encontrada | Ruta inexistente | Navegación a /pagina-que-no-existe |
| `11-no-encontrada-pagina-1920.png` | Página no encontrada | Ruta inexistente (1920×1080) | Navegación a /pagina-que-no-existe |
| `12-error-pagina-error-1366.png` | Página de error (error.tsx) | Error no controlado al renderizar | Una fila con createdAt inválido hace lanzar RangeError a formatDate |
| `12-error-pagina-error-1920.png` | Página de error (error.tsx) | Error no controlado al renderizar (1920×1080) | Una fila con createdAt inválido hace lanzar RangeError a formatDate |
