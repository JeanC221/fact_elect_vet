# Auditoría UX — 2026-11-23

> Solo lectura. No se editó código ni se hizo commit. `docs/audits/` **no es fuente de verdad**: cada hallazgo cita
> archivo:línea para que quien lo corrija lo verifique antes de tocar nada. Los textos de `src/content/ayuda.ts`
> están «aprobados por Jean»: cambiarlos requiere su visto bueno (cabecera de ese archivo).
>
> Fuera de alcance (ya definido): colores, paleta, radios, sombras y tipografía. Ya corregido y no reportado:
> insignia/chips duplicados de «Cliente nuevo» y avisos repetidos en «Para emitir falta» del cajón.
> Ningún arreglo propuesto añade guardas en la ruta de emisión.

## 1. Resumen ejecutivo

79 hallazgos verificados en código (y, donde se pudo, en pantalla).

| Severidad | N.º |
| :--- | ---: |
| Bloqueante | 1 |
| Alta | 3 |
| Media | 28 |
| Baja | 47 |

| Categoría | N.º |
| :--- | ---: |
| Lenguaje (claridad, términos, jerga, contradicciones) | 36 |
| Visualización (estados vacío/error/carga, datos crudos, responsive) | 10 |
| Ortografía y gramática | 8 |
| Flujo | 8 |
| Duplicado | 7 |
| Accesibilidad (a11y) | 6 |
| Campos de entrada | 4 |

**Lo más importante:**

1. **G-06 (bloqueante).** La franja de Pruebas, la tarjeta de Credenciales y la ayuda dicen que en Pruebas «nada de lo que
   emita llega a la DIAN». Es falso para notas crédito: siempre llevan `stamp.send: true` (Resolución 000042) y la ruta de
   anulación no mira el modo. Alguien que «practica» una anulación en Pruebas anula de verdad, y no se puede deshacer.
2. **A-01 (alta).** El modal de anulación muestra «…anula esta factura. **Laconsulta** vuelve a la cola…». Se comprobó
   renderizando el componente.
3. **C-01 (alta).** «Facturar» abre el panel con la emisión directa apagada (que es lo normal en este servidor). Con la
   emisión directa encendida, emite tras confirmar en la fila. La ayuda («pulse Facturar y luego Sí, emitir $…») y el ajuste
   («Apagarlo deja solo Revisar y facturar») solo describen el segundo caso.
4. **U-01 (alta).** «Restablecer contraseña» y «Cerrar sesiones» actúan con un solo clic y sin confirmación, también
   sobre la propia cuenta.
5. **Inconsistencias que se repiten en toda la app:** a quién avisar («el área que corresponde», unas 85 veces); cómo se
   llama cada cosa (consulta/venta/factura/atención; forma/medio/método de pago; «Mapeo de Catálogo» por «Catálogo»);
   y GUID de Siigo mostrados en lugar del número.

## 2. Cobertura

**Método.** Primero se leyó cada componente y página. Además:

- Se extrajeron con el compilador de TypeScript los **2962 literales y textos JSX** de 398 archivos de `src/` (sin tests
  ni mocks), con archivo:línea. Sobre ellos se buscaron tildes, signos, concordancia y términos.
- Un escáner de AST buscó texto JSX pegado a una expresión por salto de línea. De ahí salió A-01.
- Se levantó la app con `next build` + `next start` contra un Postgres 16 local con TLS y usuarios ficticios. Las rutas
  `/api/*` se interceptaron con el arnés `docs/ui/captura` (copiado al scratchpad, sin tocar el repo).
- Con Playwright/Chromium se capturaron todas las pantallas a **1280, 768 y 375 px**. En cada una se volcó el texto
  visible y se buscaron controles sin nombre accesible e inputs sin etiqueta.
- Interacciones probadas: abrir el cajón (foco inicial, orden de Tab, Esc), el enlace de la ayuda y los estados de error
  de la cola (503, sin red y 500 sin JSON).
- `CreditNoteModal` se renderizó con `react-dom/server` para confirmar A-01.

| Área | Revisado | Cómo |
| :--- | :--- | :--- |
| `/` Por facturar (cola), filtros, menú ⋯, ojo, estados vacíos/error | Sí | Código + pantalla 1280/768/375 + errores simulados |
| Cajón «Facturar» (`QuickEditDrawer` y `Drawer*`) | Sí | Código + pantalla 1280/768 (foco, Tab, Esc) |
| Facturar directo (`QueueRowActions`, confirmación en fila) | Sí | Código (el servidor de prueba lo tiene «No disponible») |
| Historial, menú «Más acciones», recibos, «Lo que se envió» | Sí | Código + pantalla (estado de error) |
| Anulación (`CreditNoteModal`) | Sí | Código + render SSR |
| Notas crédito (pestaña, filtros, parcial, «Ya la hice en Siigo», marcadas) | Sí | Código + pantalla (estado de error) |
| Ajustes → Conexiones / Inicio de la app | Sí | Código + pantalla |
| Credenciales y modo | Sí | Código + pantalla 1280/375 |
| Catálogo (ítems, pagos, comprobantes, forma de pago, facturar directo, valores por defecto) | Sí | Código + pantalla 1280/375 |
| Usuarios (tabla, crear, elegir/restablecer contraseña, renombrar, temporal) | Sí | Código + pantalla 1280/375 |
| Herramientas (6 paneles) | Sí | Código (todos los textos) + pantalla 1280/768 |
| Mi perfil, Cambiar contraseña (normal y forzada) | Sí | Código + pantalla |
| Login, sesión expirada, error.tsx, global-error, 404 | Sí | Código + pantalla (login, 404) |
| `/ayuda` y globos `?` (`ayuda.ts`, `AyudaGlobo`, `AyudaBoton`) | Sí | Código + pantalla + enlace probado |
| Mensajes de `src/services/errorTranslator.ts`, mappers que producen texto y rutas `src/app/api/**` | Sí | Inventario de literales + lectura de los que llegan a la UI |

**No cubierto, o cubierto solo por código, y por qué:**

- **Emisión con éxito de punta a punta en pantalla, la anulación en pantalla y el diálogo F.8 «Puede que ya esté
  facturada».** Las fixtures del arnés (`docs/ui/captura/fixtures.cjs`) se quedaron atrás del esquema actual: el
  historial y la cola de notas crédito no pasan el parseo y salen como error. Se auditó por código, y A-01 por render SSR.
  Conviene actualizar esas fixtures; queda fuera del alcance de esta auditoría.
- **Datos reales de la clínica.** No se usaron credenciales ni datos de producción.
- **Contraste y lector de pantalla real (NVDA/VoiceOver).** Solo se revisaron roles, `aria-*`, etiquetas, foco y teclado
  en código y DOM. El contraste queda fuera porque la paleta está fuera de alcance.
- **`src/app/api/**` completo.** Se leyeron solo los mensajes que llegan a la UI (`error.message`), no los `console.*`.

## 3. Hallazgos por pantalla

Columnas: ID · Sev. (B bloqueante, A alta, M media, b baja) · Categoría · Archivo:línea · Evidencia (texto exacto) ·
Problema · Corrección propuesta (texto exacto si es copy).

### 3.1 Transversal (toda la app)

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| G-06 | **B** | lenguaje | `src/components/EmissionModeTag.tsx:98`; `src/content/ayuda.ts:380`; `src/components/EmissionModeCards.tsx:30`; `src/components/CredentialsForm.tsx:173` | «Modo Pruebas: nada de lo que emita llega a la DIAN ni tiene validez legal.»; «Pruebas: no van a la DIAN y no valen.»; «Desde ahora, cada factura y nota crédito que se emita va a la DIAN» | Las notas crédito siempre van con `stamp.send: true` (`src/mappers/creditNote.ts:238`, `src/mappers/partialCreditNote.ts:320`), y `src/app/page.tsx:446-449` documenta que el modo no aplica a anulaciones. En Pruebas, una anulación o una NC parcial sobre una factura real llega a la DIAN y no se deshace. El texto invita a «practicar». | Franja: «**Modo Pruebas:** las facturas nuevas no llegan a la DIAN. **Las anulaciones y notas crédito sí llegan a la DIAN y tienen validez legal.**» Glosario: «**Producción**: las facturas van a la DIAN y valen. **Pruebas**: las facturas no van a la DIAN; las notas crédito sí.» Tarjeta Pruebas: «Las facturas quedan en Siigo sin DIAN. Las notas crédito sí van a la DIAN.» En el modal de anulación y en la NC parcial, con modo Pruebas, añadir a la consecuencia: «Aunque la app está en Pruebas, esta nota crédito va a la DIAN.» Cambiar `ayuda.ts` requiere el visto bueno de Jean. |
| G-01 | M | lenguaje | ≈85 apariciones en `src/` (p. ej. `src/content/ayuda.ts:51,89,127`; `src/components/QueueStateBadge.tsx:45`; `src/app/login/page.tsx:104`); alternan con «un administrador» (10, p. ej. `src/components/creditNoteErrorView.ts:61`, `src/mappers/invoiceHistoryPage.ts:76`), «Contacte soporte» (`src/app/api/catalog-mapping/route.ts:230`) y «quien administra el sistema» (`src/components/DirectEmissionSetting.tsx:52`) | «Avise al área que corresponde» | Recepción no sabe a quién avisar, y el texto se le muestra también a Administración (que es quien debería resolver). El mismo destinatario recibe cuatro nombres distintos. | Dos constantes compartidas. Para recepción: «Avise a Administración». Para administración: «Avise a soporte técnico». Usarlas en todas las cadenas. La ayuda requiere el visto bueno de Jean. |
| G-02 | M | lenguaje | `src/app/page.tsx:73`; `src/components/ConsultationQueue.tsx:165`; `src/mappers/queueFilters.ts:8`; `src/mappers/queueFacets.ts:17`; `src/components/QueueStateBadge.tsx:60`; `src/hooks/queueConnectionNotice.ts:28`; `src/hooks/consultationQueueCache.ts:274`; `src/components/QueueTable.tsx` (encabezado «Factura»); `src/components/InvoiceHistory.tsx:415` («Documento») | Pestaña «Por facturar», título «Cola de facturas», vista «Listas por facturar», faceta «Lista», insignia «Por facturar», «atenciones», «cola de facturación», «Factura» (número de Provet) y «Documento» (número de Siigo) | Hay un solo objeto (la venta de Provet que se va a facturar) con 6 nombres, y la palabra «factura» designa dos números distintos (Provet y Siigo). | Glosario fijo: el objeto de la cola es la «venta» (consulta o venta de mostrador). Título «Ventas por facturar». Columna de la cola «N.º Provet». En el Historial, «Factura / NC». Usar «Lista» solo como insignia. Retirar «atenciones» y «cola de facturación». |
| G-03 | M | lenguaje | `src/components/DrawerDataAlerts.tsx:45`; `src/services/errorTranslator.ts:159,371,387`; `src/mappers/provetToSiigo.ts:52,78,241`; `src/mappers/customerAddress.ts:16`; `src/mappers/catalogMapping.ts:398`; `src/mappers/payloadItemGuard.ts:30,111`; `src/mappers/payloadLineBinding.ts:109`; `src/mappers/creditNote.ts:62` | «Ajustes → Mapeo de Catálogo» / «Ajustes → Mapeo de catálogos» / «Ajustes › Credenciales» | La sección se llama «Catálogo» (`src/components/NavBar.tsx:24`, `src/mappers/settingsNav.ts:33`). Hay 13 mensajes con un nombre que no existe, con mayúsculas variables y dos separadores. | «Ajustes → Catálogo» en todas. Un solo separador «→». |
| G-04 | M | lenguaje | `src/mappers/creditNoteQueue.ts:196,205`; `src/mappers/invoiceHistory.ts:448`; `src/services/errorTranslator.ts:313`; `src/mappers/creditNoteQueue.ts:201` | «avise al área que corresponde (Ajustes → Emisiones bloqueadas)»; «un administrador debe usar «Reparar historial» en Ajustes»; «Emisiones Bloqueadas» | La ruta real es Ajustes → Herramientas. Además, «Emisiones Bloqueadas» aparece con mayúscula aleatoria. | «(Ajustes → Herramientas → Emisiones bloqueadas)» y «…usar «Reparar historial» en Ajustes → Herramientas». Siempre «Emisiones bloqueadas». |
| G-05 | M | visualización | `src/app/page.tsx:479,531,533`; `src/components/InvoiceHistory.tsx:395,450,485`; `src/components/ReceiptsPendingTable.tsx` (`r.invoiceNumber ?? r.invoiceId`); `src/mappers/dianStatusPanel.ts:95,105`; `src/mappers/creditNoteQueueView.ts:105`; `src/mappers/creditNoteQueue.ts:201`; `src/app/api/credit-notes/route.ts:157`; Herramientas (captura: «Bloqueada hace 5 h · Factura 2bda40c7-4b7d-4c1e-9a0f-000000002039», «$38.000 sobre la factura ca11ba78-…») | Toast «Nota crédito ${data.id} emitida (NC Provet #…)»; aviso «Nota crédito ${response.id}» | Se muestra el GUID interno de Siigo. M-24 lo corrigió solo en el toast de anulación (`src/app/page.tsx:481`). | Usar siempre el número (FV-…/NC-…). Si aún no hay número: «sin número todavía (ver en Siigo Nube)». Toast de NC parcial: «Nota crédito ${numero} emitida para la devolución #${id}». |
| G-07 | b | lenguaje | `src/app/page.tsx:533`; `src/app/api/partial-credit-notes/route.ts:168,178`; `src/mappers/partialCreditNote.ts:157`; `src/mappers/creditNoteOriginal.ts:37` frente a `src/mappers/creditNoteLabel.ts:11` | «NC Provet #7729» frente a «Devolución #7729» | El mismo objeto tiene dos nombres, y «NC» es jerga. | «Devolución #N» en todos los textos visibles. |
| G-08 | b | lenguaje | `src/mappers/creditNoteQueueView.ts:78`; `src/content/ayuda.ts:191` frente a `src/components/QueueStateBadge.tsx:90` | «Resultado incierto» frente a «Resultado sin confirmar» | El mismo estado se nombra distinto en facturas y en notas crédito. | «Resultado sin confirmar» en las dos. |
| G-09 | b | lenguaje | `src/content/ayuda.ts:343,399`; `src/app/settings/credentials/page.tsx:137`; `src/components/CredentialsForm.tsx:81` | «Si olvidó su clave…»; «Tras 5 claves malas…»; «las claves de Siigo» frente a «llaves» | Se alterna clave/contraseña (personas) y clave/llave (Siigo). | «contraseña» para personas y «llaves de Siigo» para la API. |
| G-10 | b | lenguaje | `src/app/settings/profile/page.tsx:16` | Rol: «Administrador» | El resto de la app dice «Administración» (`src/mappers/staffUsersView.ts:31`, `src/mappers/sessionLabel.ts:30`). | Usar `roleLabel()` de `staffUsersView`. |
| G-11 | b | duplicado | `src/components/NavBar.tsx:20-27` + `src/components/SettingsShell.tsx` (menú lateral) | En /settings/*: barra superior con Ajustes, Credenciales, Catálogo y Mi perfil, y menú lateral con Conexiones, Credenciales, Catálogo, Usuarios, Herramientas, Mi perfil y Cambiar contraseña | Hay dos menús con enlaces repetidos, y en la barra superior faltan Usuarios y Herramientas. | En la barra superior dejar solo Inicio, Ajustes y Ayuda. El menú lateral manda dentro de Ajustes. |
| G-12 | b | lenguaje | `src/components/SessionExpiredDialog.tsx:32,35`; `src/components/ui/AdminPanel.tsx:126`; `src/mappers/creditNoteOutsideMark.ts:80`; `src/mappers/queueDismissClient.ts:26`; `src/mappers/auth.ts:97` | «Su sesión terminó. Por seguridad, la sesión dura 8 horas.» / «Su sesión venció» / «Ingrese de nuevo» / «Vuelva a entrar» | Un 401 también llega al desactivar a alguien o restablecer su contraseña, y el diálogo siempre culpa a las 8 horas. Además hay cuatro formulaciones distintas. | Diálogo: «Su sesión se cerró. Pasa a las 8 horas o cuando Administración cambia su cuenta. Inicie sesión otra vez.» Un único verbo: «Inicie sesión de nuevo». |
| G-13 | b | ortografía | `src/hooks/useStaffUsers.ts:30-31` | «${n} quedó desactivada…», «${n} quedó activa de nuevo.» | Concordancia con el nombre de la persona («Juan quedó desactivada»). | «La cuenta de ${n} quedó desactivada y sus sesiones se cerraron.» / «La cuenta de ${n} quedó activa de nuevo.» |

### 3.2 Por facturar (cola)

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| C-01 | **A** | flujo | `src/components/QueueRowActions.tsx:107,109,141-142`; `src/components/DirectEmissionSetting.tsx:20`; `src/content/ayuda.ts:56,82,390` | Botón «Facturar» (abre el panel); ajuste: «Muestra el botón Facturar en las filas listas. Apagarlo deja solo Revisar y facturar.»; ayuda: «pulse **Facturar** y luego **Sí, emitir $…**»; glosario: «Facturar: Emite enseguida y pide confirmar en la misma fila.» | Con la emisión directa apagada (este servidor: «No disponible en este servidor»), «Facturar» abre el panel y nunca aparece «Sí, emitir $…». Encendida y en contado, solo hay «Revisar y facturar». Encendida y a crédito, «Facturar» emite tras confirmar. La rutina diaria de la ayuda y el texto del ajuste no corresponden a lo que se ve, y la misma palabra significa dos acciones distintas. | Con `direct` ausente, rotular el botón «Revisar y facturar» (igual que en contado). «Facturar» queda reservado para la emisión directa. Ajuste: «Muestra **Facturar** (emite tras confirmar en la fila) en las ventas listas. Sin esto, cada venta se emite desde **Revisar y facturar**.» Ayuda paso 3: «Busque al cliente y pulse **Revisar y facturar**. Si su clínica usa **Facturar**, confirme con **Sí, emitir $…**.» Glosario: «Pide confirmar en la misma fila y emite. Esc cancela.» |
| C-02 | M | visualización | `src/components/ConsultationQueue.tsx:105,173,203-208`; `src/components/QueueFilterBar.tsx` (contadores) | Con Provet caído o sin red (capturas `cola-503`, `cola-offline`, `cola-500raw`): banner «Provet no responde» + subtítulo «**0 por facturar**» + «Listas por facturar (0) · Todas (0)» + aviso «No se pudo verificar el estado de facturación. Se muestra la lista según el historial; revise antes de facturar.» + vacío «No se pudo traer la lista de consultas» | Cuatro mensajes, y dos son falsos: no hay 0 por facturar, y no se muestra ninguna lista «según el historial». | Con aviso de conexión y sin filas: subtítulo «Sin datos de Provet», contadores sin número (`withCounts=false`) y sin el aviso de `stateUnverified`. |
| C-03 | M | duplicado | `src/mappers/queueFilters.ts:9,11` frente a `src/mappers/queueFacets.ts:17-18`; `src/components/QueueFilterBar.tsx` | Vista «Sin finalizar en Provet» y faceta Estado «Sin finalizar en Provet»; vista «Falta mapear» y faceta «Falta mapear»; vista «Listas por facturar» y faceta «Lista» | Hay dos mecanismos para el mismo filtro, y sus combinaciones dejan la tabla vacía («Ninguna consulta con esos filtros»). | Dejar esos estados solo en las vistas, o solo en Estado. Recomendación: Estado ▾ solo con «Revisar en Siigo», «Nota crédito», «En edición» y «Emitiendo». |
| C-04 | M | lenguaje | `src/components/QueueStateBadge.tsx:84`; `src/components/QueueDismissAction.tsx:39,42` frente a `src/mappers/queueFilters.ts:12`, `src/mappers/externalMatchView.ts:30` | «Ya está en Siigo» (descartada a mano) frente a «Ya facturada(s) en Siigo» (detectada por la app) | Dos estados distintos con casi la misma frase. El glosario necesita dos entradas para explicarlos. | Insignia de la descartada: «Descartada · ya en Siigo». La acción del menú puede seguir diciendo «Ya está en Siigo». |
| C-05 | M | visualización | `src/components/ConsultationQueue.tsx:164-266` (vista `readOnly`) | A 375×740 px (captura `cola-375`): título, subtítulo, enlace, botones, aviso «Solo consulta», vistas, Estado/Tipo, Ordenar y Buscar ocupan hasta y≈470 px. Se ven ~1,5 tarjetas | En el celular, la lista (lo único útil) ocupa un tercio de la pantalla. | En `max-sm`: juntar Vistas, Estado, Tipo y Ordenar en un botón «Filtros (n)», dejar «Actualizar desde Provet» solo como icono y poner «Solo consulta» en una línea. |
| C-06 | b | ortografía | `src/components/ConsultationQueue.tsx:222` | «La venta sigue abierta en Provet. Cuando la finalicen allá, pasan solas a «Listas por facturar».» | Concordancia singular/plural. | «Las ventas siguen abiertas en Provet. Cuando las finalicen allá, pasan solas a «Listas por facturar».» |
| C-07 | b | ortografía | `src/app/page.tsx:230` | «${r.count} consultas sincronizadas desde Provet» | «1 consultas». Además, la lista incluye ventas de mostrador. | «${n} ${n === 1 ? "venta leída" : "ventas leídas"} de Provet» |
| C-08 | b | ortografía | `src/mappers/rowBlockNote.ts:4`; `src/components/QueueCells.tsx:81` | «Faltan mapear 3 productos»; «3 ítems no tienen producto en Siigo. Avise al área que corresponde para mapearlo» | Con infinitivo el verbo va en singular («Falta mapear»). «mapearlo» no concuerda con el plural. «mapear» es jerga para recepción. | «3 productos sin conectar a Siigo» / «Faltan 3 productos de Siigo». Título: «…Avise a Administración para conectarlos antes de facturar.» |
| C-09 | b | lenguaje | `src/components/QueueEmptyState.tsx:15` | «Revise el nombre o el número de consulta, o borre la búsqueda.» | El buscador pide «n.º de factura» (`src/components/ConsultationQueue.tsx:262`). | «Revise el nombre o el n.º de factura de Provet, o borre la búsqueda.» |
| C-10 | b | lenguaje | `src/hooks/queueConnectionNotice.ts:59,28` | «Provet está recibiendo demasiadas consultas»; «No se pudieron consultar las atenciones en Provet.» | En una clínica «consultas» se lee como consultas veterinarias, y «atenciones» es un sinónimo nuevo. | «Provet está recibiendo demasiadas solicitudes»; «No se pudieron leer las ventas de Provet.» |
| C-11 | b | lenguaje | `src/mappers/externalMatchView.ts:58`; `src/mappers/queueReasonView.ts:39` | «3 consultas y solo 2 FV del mismo valor»; «Posible FV en Siigo» | «FV» es jerga contable. | «…y solo 2 facturas de Siigo del mismo valor»; «Posible factura en Siigo» |
| C-12 | b | visualización | `src/mappers/queueReasonView.ts:65` | «La cabecera de Provet dice $ ${row.total.toFixed(2)}…» → «$ 50000.00» | Formato monetario distinto del resto (`formatCOP`: «$ 50.000»). | Usar `formatCOP(row.total)`. |
| C-13 | b | lenguaje | `src/hooks/consultationQueueCache.ts:275` | «Revise que tengan cliente y paciente asociados en Provet.» | Una venta de mostrador no tiene paciente. | «Revise en Provet que tengan cliente (y paciente, si son consultas).» |
| C-14 | b | a11y | `src/components/QueueRowActions.tsx:103,140` | Motivos de «Revisar y facturar» deshabilitado y de «Facturar» gris solo en `title` | En tableta (táctil) y con lector de pantalla no se ve por qué el botón no funciona. La nota gris solo existe en el modo directo. | Mostrar `reviewTitle(row)` como línea `text-xs` bajo el botón cuando esté deshabilitado. |
| C-15 | b | duplicado | `src/components/ConsultationReadOnlySummary.tsx:59,68-69,76,96` | Panel del ojo: «Total» arriba y «Total» al pie de «Líneas»; fecha de creación en el subtítulo y en «Creada» | Se repite el mismo dato dos veces en un mismo panel pequeño. | Quitar el `tfoot` «Total» (o el bloque de arriba) y la fecha del subtítulo. |

### 3.3 Cajón «Facturar»

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| F-01 | M | a11y | `src/components/QuickEditDrawer.tsx:96-101`; `src/components/ui/useDialogBehavior.ts` (primer enfocable) | Al abrir, el foco cae en «¿Cómo funciona?» (verificado a 1280 y 768 px) | Al abrir el panel, el lector anuncia el botón de ayuda y la primera tecla de la persona activa la ayuda. Lo útil es el primer campo con error o el botón de emitir. | Pasar `initialFocus` al `Drawer`: primer campo con error; si no hay, el título (`tabIndex=-1`). |
| F-02 | M | a11y | `src/components/DrawerPaymentLedger.tsx:71` | `<input id="qe-paidAmount" type="number" …>` sin `<label>` ni `aria-label` | El lector anuncia «editar número» sin decir qué número es. | `aria-label="Valor pagado"`. |
| F-03 | M | lenguaje | `src/components/DrawerPaymentLedger.tsx:50,57,60,62`; `src/components/QuickEditDrawer.tsx:67`; `src/mappers/emissionEligibility.ts:106`; `src/components/PaymentMapping.tsx:22,98`; `src/content/ayuda.ts:121` | «Forma: Contado» · «Medio: Efectivo» · selector «Forma de pago» que lista Efectivo y Transferencia · «Métodos de pago» | Contado/Crédito es la forma; Efectivo/Transferencia es el medio. El selector y los errores usan «forma» para el medio, y Catálogo usa «método». | Para Efectivo/Transferencia, «Medio de pago» en todo: etiqueta, «Elija el medio de pago…», «Falta el medio de pago». «Forma de pago» solo para Contado/Crédito. |
| F-04 | M | input | `src/components/DrawerCustomerFields.tsx:33`; `src/mappers/consultationQueue.ts:310` | Cualquier correo inválido: «Revise el correo: le falta algo después de la arroba» | «ana.gmail.com» (sin @) o «ana @x.co» reciben una pista equivocada. | Según el caso: sin «@» → «Falta la arroba (@)»; con espacios → «Quite los espacios del correo»; sin dominio → «Revise el correo: le falta algo después de la arroba». |
| F-05 | M | flujo | `src/components/ui/Drawer.tsx` (clic en fondo / Esc / X); `src/hooks/useQuickEditForm.ts:30-41` | Esc, un clic fuera o la X cierran el panel; al reabrir, el formulario se reinicia | Un clic fuera del panel borra sin aviso el documento, el correo, la dirección o el valor corregidos. | Si hay campos tocados (`touched.size>0`), preguntar «¿Descartar los cambios de esta factura?» con «Seguir editando» / «Descartar». No es una guarda de emisión. |
| F-06 | b | lenguaje | `src/components/DrawerFooter.tsx:59` | «Emitiendo la factura a la DIAN…» | En Pruebas no va a la DIAN. | «Enviando la factura a Siigo…» (y en Producción, «…a Siigo y la DIAN…»). |
| F-07 | b | lenguaje | `src/components/DrawerDataAlerts.tsx:45,68` | «Falta configurar el tipo de documento y el vendedor de Siigo en Ajustes → Mapeo de Catálogo» | En Catálogo se llama «Comprobante de factura» (`src/components/EmissionSettings.tsx:94`), y «Tipo de documento» ya nombra un campo del cliente en el mismo panel. | «Falta elegir el comprobante de factura y el vendedor en Ajustes → Catálogo antes de emitir.» |
| F-08 | b | lenguaje | `src/components/QuickEditDrawer.tsx:95` + `src/mappers/documentNumberView.ts:23`; `src/content/ayuda.ts:113` | «Facturar factura 11260004512»; título de la ayuda «Facturar consulta» | Redundante, y no coincide con la ayuda. | «Emitir factura · Provet 11260004512» y el mismo título en la ayuda. |
| F-09 | b | input | `src/components/DrawerCustomerFields.tsx` (teléfono, número de documento) | Sin `inputMode` | En tableta se abre el teclado alfabético para el teléfono. | Teléfono: `inputMode="tel"` y `autoComplete="off"`. Número de documento: `inputMode="numeric"` solo para CC/TI/NIT. |
| F-10 | b | lenguaje | `src/components/EditLockNotice.tsx:43` | «Puede seguir; si ve dudas, pregunte en recepción.» | «ver dudas» no es idiomático, y se le dice a recepción que pregunte en recepción. | «Puede seguir; si tiene dudas, pregunte a sus compañeros antes de emitir.» |
| F-11 | b | a11y | `src/components/ui/Drawer.tsx`, `QuickEditDrawer.tsx` (no hay `ctrlKey`/`metaKey` en `src/`) | — | `docs/proyecto/UI_UX_DESIGN_SPEC.md` §5.2 pide Ctrl/Cmd+Enter para emitir, y no está implementado. | Implementarlo o retirarlo de la especificación. Si se implementa, respetar `canSubmit` como el botón. |
| F-12 | b | lenguaje | `src/components/DrawerCustomerFields.tsx:44` (origen junto a la etiqueta) | Etiqueta pequeña «Ajustes» junto a «Responsabilidad fiscal» (captura `drawer-1280`) | No se entiende que es un valor por defecto. | «Por defecto» en vez de «Ajustes». |

### 3.4 Historial y «Lo que se envió»

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| H-01 | M | visualización | `src/components/InvoiceHistory.tsx:341`; `src/components/Pagination.tsx` | Con error de carga (captura `historial-1280`): «**0 documentos**» + «No se pudo cargar el historial» + «Mostrando 0 de 0» | Afirma que no hay documentos justo cuando no los pudo leer. | Si `loadError` y no hay filas: subtítulo «Sin datos» y paginación oculta. |
| H-02 | b | lenguaje | `src/hooks/useInvoiceHistoryPage.ts:24,55` | «Es un problema de conexión con el servidor…» también cuando la respuesta no se pudo leer (`!parsed`) | Diagnóstico falso: no fue la conexión. | Para `!parsed`: «El servidor respondió algo inesperado. No se muestra el historial para no confundir. Reintente en un minuto.» |
| H-03 | M | lenguaje | `src/content/ayuda.ts:142,161` frente a `src/components/InvoiceHistory.tsx:176-183,445` | Ayuda: «Pulse **Descargar PDF** o **Ver lo que se envió**»; «pulse **Anular** en la fila» | En pantalla hay un ojo sin texto, un botón «PDF», y «Anular factura» está dentro de «⋯ Más acciones». | «Pulse **PDF** o el ojo (**Ver lo que se envió**).» / «En el **Historial**, abra **⋯** en la fila y elija **Anular factura**.» Requiere el visto bueno de Jean. |
| H-04 | b | visualización | `src/components/InvoiceHistory.tsx:129,464` | Total de una NC parcial: «—», con la explicación solo en `title` | En tableta no se ve por qué falta el valor. | «Ver en Siigo» en gris, en lugar del guion. |
| H-05 | b | lenguaje | `src/components/InvoiceSnapshotDrawer.tsx:59` | «Estos datos ya están en la DIAN y no se pueden cambiar.» | Es falso para documentos rechazados, en espera o de Pruebas. | Según el estado: aceptada → texto actual; rechazada → «La DIAN no la aceptó: se corrige en Siigo Nube.»; en espera → «Enviada; la DIAN aún no responde.» |
| H-06 | b | lenguaje | `src/app/page.tsx:73`; `src/components/HistoryFilterBar.tsx:48` | «Historial de facturas» | También lista notas crédito, y la pestaña del navegador dice «Historial». | «Historial» (pestaña y título). |
| H-07 | b | a11y | `src/components/InvoiceHistory.tsx:488` | Motivo de «Anular factura» deshabilitado (factura a crédito) en `hidden lg:block` | Por debajo de 1024 px (tableta vertical) solo queda el `title`. | Mostrarlo en todos los anchos de tableta (`sm:block`). |

### 3.5 Anulación

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| A-01 | **A** | ortografía | `src/components/CreditNoteModal.tsx:108-109` | Render real: «…que va a la DIAN y anula esta factura. **Laconsulta** vuelve a la cola para facturarla otra vez si hace falta.» | JSX elimina el salto de línea entre «La» y `{kind…}`. Aparece en todas las anulaciones, en la confirmación de una acción irreversible. | `… anula esta factura. La{" "}{kind === "Venta de mostrador" ? "venta" : "consulta"} vuelve…` |

### 3.6 Notas crédito

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| N-01 | M | lenguaje | `src/components/CreditNoteQueuePanel.tsx:94,102`; `src/app/page.tsx:146,152,159`; `src/app/api/credit-note-queue/route.ts:84` | Título fijo «No se pudo consultar Provet» + «No sabemos si hay devoluciones… revise en Provet» + detalle «No se pudo leer la base de datos…» | Culpa a Provet aunque falle la base o la red, y repite la idea tres veces (título, cuerpo y detalle). | Título: «No se pudo cargar la lista de notas crédito». Cuerpo: «No sabemos si hay devoluciones por emitir. No se perdió nada; pulse Reintentar en un minuto.» El detalle queda solo para administración. |
| N-02 | M | visualización | `src/app/page.tsx:184-190` (`cnRowContext`) | «Cliente · paciente» y «Ir a FV-…» salen de la página del Historial ya cargada y de la cola | Una devolución cuya factura no está en la página visible del Historial muestra «—» y «Ir a la factura». Lo que se ve depende de qué página del Historial abrió la persona. | Que `/api/credit-note-queue` devuelva el cliente, el paciente y el número de la factura (ya los tiene en `invoices`). |
| N-03 | M | lenguaje | `src/mappers/creditNoteQueue.ts:196,205,223` | «…avise al área que corresponde (Ajustes → Emisiones bloqueadas)»; «Resultado incierto del último intento (${claim.lastError})»; «La factura de … está en estado «${invoiceClaim.status}».» | Ruta equivocada (ver G-04) en un texto para recepción, que no tiene acceso a esa ruta. Además muestra el error crudo de Siigo y el enum interno («pending»). | «Avise a Administración (Ajustes → Herramientas → Emisiones bloqueadas).» El `lastError` va al detalle plegado de administración, y el estado se traduce («en emisión», «sin confirmar»…). |
| N-05 | b | input | `src/components/PartialCreditNoteDrawer.tsx` (textarea `nc-obs`) | `e.target.value.slice(0, 400)` | Corta el texto en silencio a 400 caracteres. | `maxLength={400}` y un contador «n/400». |
| N-07 | b | a11y | `src/components/CreditNoteOutsideDialog.tsx` (via `ConfirmDialog`) | El foco inicial va a «Cancelar» | El único campo es «Número de la nota crédito en Siigo». | En este diálogo (no destructivo, tono `primary`), el foco inicial debe ir al campo. |

### 3.7 Ajustes → Conexiones / Inicio de la app

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| AJ-01 | M | visualización | `src/components/HealthCheckStatus.tsx:29-52`; `src/content/ayuda.ts:221` | Con la DIAN en «No responde» y Siigo y Provet bien, el resumen dice «**Todo funciona: puede facturar**». Ayuda: ««Todo funciona» quiere decir que ambos responden.» | `summarizeHealth` no evalúa la DIAN, así que el resumen contradice la fila roja de abajo. | Añadir el caso: «La DIAN no responde (según Siigo): puede emitir, pero las facturas quedarán en «Esperando respuesta».» Ayuda: «…que Provet, Siigo y la DIAN responden.» |
| AJ-02 | b | duplicado | `src/app/settings/page.tsx` (cabecera) + `src/components/BillingStartCard.tsx:252` | Dos botones «¿Cómo funciona?» en la misma pantalla | Ayuda duplicada; cada uno abre un texto distinto con el mismo rótulo. | Dejar solo el de la cabecera, con las dos secciones, o rotular el de la tarjeta «¿Qué es la fecha de inicio?». |
| AJ-03 | b | ortografía | `src/components/HealthCheckStatus.tsx:139`; `src/components/StalePendingPanel.tsx:59,78`; `src/mappers/stalePendingAdmin.ts:92`; `src/app/api/credit-note-claims/route.ts:28` | «No se pudo revisar las conexiones»; «No se pudo buscar los pendientes antiguos»; «No se pudo consultar las notas crédito bloqueadas» | La pasiva refleja concuerda con el plural. | «No se pudieron revisar las conexiones», «No se pudieron buscar los pendientes antiguos», «No se pudieron consultar…». |
| AJ-04 | b | lenguaje | `src/components/BillingStartCard.tsx:179` | «Para atrasarla más, se corrige en la base de datos tras revisar Siigo Nube.» | Jerga, y no dice a quién pedirlo. | «Para atrasarla más de 1 día, pídalo a soporte técnico después de revisar Siigo Nube.» |

### 3.8 Ajustes → Credenciales

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| CR-02 | b | ortografía | `src/components/CredentialsForm.tsx:99` | «Nombre del software (Partner-Id)… **Configurada** en el servidor»; «Usuario de Siigo… Configurada» | Concordancia: «nombre» y «usuario» son masculinos. | «Ya está en el servidor» (vale para los tres). |
| CR-03 | M | lenguaje | `src/components/CredentialsForm.tsx:31` frente a `:81` | «Funciona. Esto no las guarda: póngalas en Vercel Producción y haga Redeploy.» | Jerga de despliegue que contradice el aviso de arriba («las configura el área que corresponde en el servidor»). | «Las llaves funcionan. Esta pantalla no las guarda: si son nuevas, envíelas a soporte técnico para cargarlas en el servidor.» |
| CR-04 | b | input | `src/components/CredentialsForm.tsx` (`<form onSubmit>`) | Pulsar Enter en una llave envía «Guardar modo de emisión» | Los campos existen solo para «Probar conexión», y Enter hace otra cosa. | Mover las llaves y «Probar conexión» a un `<form>` propio. Así Enter prueba la conexión. |
| CR-05 | M | lenguaje | `src/services/errorTranslator.ts:448,403,419,250` | «Verifique las credenciales en Configuración…»; «…para corregir SIIGO_PARTNER_ID»; «(SIIGO_API_BASE_URL y SIIGO_BASE_URL difieren)»; «contacte a soporteapi@siigo.com» | No existe una pantalla «Configuración», Credenciales no cambia las llaves, se muestran nombres de variables de entorno y se manda a recepción al soporte de la API de Siigo. | «Siigo no aceptó las llaves del servidor. Avise a soporte técnico; no se envió nada.» Los nombres de variables van solo al detalle de administración. |

### 3.9 Ajustes → Catálogo

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| CA-01 | M | lenguaje | `src/components/CatalogMapping.tsx:130-136,417` | `TAX_LABELS = { IVA_19, IVA_5, EXCLUIDO, EXENTO, INC }`; pantalla: «Excluded» | Las claves vienen de `src/mocks/siigo.ts:15-31`, pero Siigo devuelve `Taxed`, `Exempt` o `Excluded` (`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md:856`). En producción la columna «Impuesto» sale en inglés. | `{ Taxed: "Gravado", Exempt: "Exento", Excluded: "Excluido" }` (y conservar los de mock para pruebas). |
| CA-02 | M | flujo | `src/app/settings/mapping/page.tsx:449-478` (un solo «Guardar»); no hay `beforeunload` en `src/` | «3 cambios sin guardar» | Salir por el menú, recargar o vencer la sesión borra los cambios sin aviso. | Con `dirty`, aviso `beforeunload` y confirmación al navegar desde el menú: «Tiene 3 cambios sin guardar. ¿Salir sin guardar?». |
| CA-03 | b | flujo | `src/components/PaymentModeSetting.tsx:79-96`; ayuda `src/content/ayuda.ts:318-319` | Elegir la radio → «Confirmar cambio» → elegir la forma de crédito → «Guardar» (arriba) | Doble confirmación. Además, la radio no queda marcada hasta pulsar «Confirmar cambio». | Marcar la radio al elegir y quitar «Confirmar cambio». El aviso «Las facturas nuevas saldrán a crédito» se queda como texto, y la confirmación pasa a «Guardar». |
| CA-04 | b | duplicado | `src/components/DirectEmissionSetting.tsx:35,47` | Título «Facturar directo desde la cola» y casilla «Facturar directo desde la cola» | Rótulo repetido. | Casilla: «Mostrar **Facturar** en las ventas listas». |
| CA-05 | b | ortografía | `src/components/PaymentMapping.tsx:146-147` | «Inactivo en Siigo» / «Está inactiva en Siigo Nube: emitir con ella fallará.» | Concordancia: el tipo de pago es masculino. | «Está inactivo en Siigo Nube: emitir con él fallará.» |
| CA-06 | b | lenguaje | `src/components/PaymentMapping.tsx:22,30,98` | «Método de pago de la app»; categoría «Cartera/Proveedor (venta y compra)» | El valor sale de Provet, no de la app. «Cartera/Proveedor» es jerga contable sin explicación. | «Medio de pago en Provet» (ver F-03). La categoría, con un `?` (AyudaGlobo) o retirada si no se usa para decidir. |

### 3.10 Ajustes → Usuarios

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| U-01 | **A** | flujo | `src/components/UsersPanel.tsx:39-44`; `src/mappers/staffUsersView.ts:104-112` | «Restablecer contraseña» y «Cerrar sesiones» llaman a `s.act` directamente. «Cerrar sesiones» también aparece en la propia fila | Con un clic se saca a una recepcionista a mitad de una emisión, o se invalida su contraseña, sin confirmación. En la propia fila, uno se expulsa a sí mismo. | `ConfirmDialog` para las dos: «¿Restablecer la contraseña de Camila? La actual deja de servir y se cierran sus sesiones.» / «¿Cerrar las sesiones de Camila? Si está emitiendo, se interrumpe.» En la propia fila, «Cerrar mis otras sesiones» o retirarlo. |
| U-02 | M | lenguaje | `src/mappers/staffUsersView.ts:106`; `src/content/ayuda.ts:343` | «Elegir contraseña» junto a «Restablecer contraseña» | No se distingue qué hace cada una, y la ayuda solo menciona una. | «Escribir contraseña…» y «Generar contraseña temporal». |
| U-03 | b | duplicado | `src/app/settings/users/page.tsx` + `src/components/UsersPanel.tsx:52` | h1 «Usuarios» + tarjeta «Usuarios»; «…sin terminal.» | Título repetido y jerga técnica. | Quitar el título de la tarjeta (dejar el conteo y «Crear usuario»). Subtítulo: «Cree cuentas, restablezca contraseñas y desactive o reactive al equipo.» |
| U-04 | b | visualización | `src/components/UsersTable.tsx` | A 375 px (captura `usuarios-375`) Estado y Acciones quedan fuera de la pantalla, con scroll horizontal interno y filas de ~120 px | No se puede usar en el celular, y a diferencia de Credenciales y Catálogo no hay aviso «desde un computador». | Tarjetas por persona en `max-sm`, o `DesktopOnlyNotice` como en Credenciales. |

### 3.11 Ajustes → Herramientas

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| T-02 | b | lenguaje | `src/mappers/invoiceClaimsAdmin.ts:452,362-363`; `src/mappers/dianStatusPanel.ts:77`; `src/mappers/dianAnomalies.ts:29-30,60` | «Reservado; ningún flujo lo produce hoy.»; «Consulta ${consultationId} desbloqueada»; «estado en historial: Accepted»; «la NC parcial» | Nota de desarrollo visible, identificador crudo (en otras líneas se usa `documentRefText`), estado en inglés y abreviatura «NC». | Retirar la línea «Reservado…». Usar `documentRefTitle(consultationId)` y traducir el estado. «nota crédito parcial». |
| T-03 | b | visualización | `src/app/settings/tools/page.tsx` | Seis paneles apilados en una sola columna larga | No hay índice: cuesta llegar a «Auditoría» o «Pendientes antiguos». | Fila de anclas arriba (Estado DIAN · Emisiones bloqueadas · Reparar · Revertidas · Pendientes · Auditoría). |

### 3.12 Mi perfil / Cambiar contraseña

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| P-01 | b | flujo | `src/components/SettingsShell.tsx` (`activeSection === "password"` → sin marco); `src/app/settings/password/page.tsx` | El cambio voluntario de contraseña se abre sin barra, sin menú y sin franja de modo (captura `password-1280`). «Ajustes» lleva a /settings aunque se llegó desde «Mi perfil». Gran botón «Cerrar sesión» bajo el principal | La pantalla cambia de marco respecto al resto de Ajustes y el botón «volver» no devuelve al origen. | Pintar el marco cuando `!session.mcp`. Dejar el formato pelado solo para la contraseña temporal. |

### 3.13 Login y sesión

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| L-01 | b | duplicado | `src/components/LoginForm.tsx:59`; `src/app/login/page.tsx:104`; `src/mappers/auth.ts:86` | «¿Olvidó la contraseña? Pídale al área que corresponde una contraseña temporal.» y, debajo, «¿No puede entrar? Hable con el área que corresponde.»; «Verifique sus credenciales» | Dos avisos casi iguales en la misma pantalla, y «credenciales» es jerga. | Dejar solo el pie. Error: «El correo o la contraseña no coinciden. Revíselos e intente de nuevo.» |
| L-02 | b | flujo | `src/components/SessionExpiredDialog.tsx` (`/login`); `src/app/login/page.tsx` (siempre `redirect("/")`) | Tras expirar la sesión en Catálogo o Herramientas, al entrar se vuelve a la cola | Se pierde el lugar, y el login no dice por qué se pidió entrar. | `/login?motivo=expirada&volver=/settings/mapping`. Mostrar «Su sesión se cerró; entre de nuevo» y redirigir a `volver` (solo rutas internas). |

### 3.14 Ayuda (`/ayuda`, panel y globos)

| ID | Sev. | Cat. | Archivo:línea | Evidencia | Problema | Corrección propuesta |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| Y-01 | M | flujo | `src/components/AyudaBoton.tsx:34` | «Ver la guía completa» → `/ayuda` siempre (probado desde Catálogo) | Desde una pantalla de administración lleva a la guía de recepción, al principio. | `href={p.audiencia === "admin" ? `/ayuda?guia=admin#${p.id}` : `/ayuda#${p.id}`}` |
| Y-02 | M | lenguaje | `src/content/ayuda.ts:284` | Nota visible en la guía de administración: «Formas de pago: pendiente (no se escribe hasta decidir C1/C2).» | Nota interna de trabajo en un texto de usuario. Además, la tabla «Métodos de pago» ya existe. | Quitar la nota, o: «Métodos de pago: conecte cada medio de pago de Provet con su tipo de pago en Siigo y pulse **Guardar**.» Requiere el visto bueno de Jean. |
| Y-03 | M | lenguaje | `src/content/ayuda.ts:84` frente a `:391`; `:390`; `:301`; `:87` | «**Revisar y facturar** abre el panel siempre, esté lista o no» frente a «Revisar y facturar: Falta un dato o hay algo que revisar»; «Emite enseguida y pide confirmar»; «**Pendientes antiguos** … (emisiones sin confirmar…)»; «búsquela en **Otras**» | La ayuda se contradice entre sí y con la pantalla. Pendientes antiguos busca ventas nunca facturadas (`src/components/StalePendingPanel.tsx:94`). El menú «Otras» solo aparece si tiene filas. | :391 «Abre el panel para revisar y emitir.»; :390 ver C-01; :301 «**Pendientes antiguos**: ventas viejas que nunca se facturaron aquí. **Auditoría**: quién hizo qué y cuándo. Ambos solo consultan.»; :87 «…búsquela en **Todas** (o en **Otras**, si aparece) y pulse el ojo». Requiere el visto bueno de Jean. |

## 4. Orden de ejecución sugerido (lotes pequeños)

Cada lote cabe en una sesión: tests primero y los tres gates en verde. Lo que toca `src/content/ayuda.ts` necesita el
visto bueno de Jean antes de mezclarse.

1. **Lote 1 — Legal y erratas visibles (1–2 h).** G-06 (franja, glosario, tarjeta Pruebas y aviso en anulación y NC
   parcial), A-01 y CA-01. Para A-01 y CA-01 basta un test de render o de mapeo.
2. **Lote 2 — Acciones destructivas sin confirmar.** U-01, U-02 y F-05.
3. **Lote 3 — «Facturar» con un solo significado.** C-01 (botón, texto del ajuste, ayuda y glosario) y Y-03 (:390, :391).
4. **Lote 4 — Estados de error que mienten.** C-02, H-01, H-02, N-01 y AJ-01.
5. **Lote 5 — GUID y rutas.** G-05, G-04, G-03, N-03, T-02 y CR-05. Es sobre todo reemplazo de cadenas: un test por
   mapper.
6. **Lote 6 — Cajón: accesibilidad y entradas.** F-01, F-02, F-04, F-09, F-12 y C-14.
7. **Lote 7 — Glosario único.** G-01 (constante de escalado), G-02, F-03, F-07, G-07, G-08, G-09, G-10, C-04, C-10,
   C-11 y CA-06. Conviene acordarlo antes con Jean: son textos aprobados.
8. **Lote 8 — Ayuda.** Y-01, Y-02, Y-03 (resto), H-03 y AJ-01 (texto de ayuda).
9. **Lote 9 — Ortografía.** G-13, C-06, C-07, C-08, AJ-03, CR-02 y CA-05.
10. **Lote 10 — Duplicados y pulido.** G-11, C-03, C-15, AJ-02, CA-03, CA-04, U-03, L-01, F-06, F-08, F-10, H-04,
    H-05, H-06, H-07, N-05, N-07, AJ-04, CR-03, CR-04, G-12 y C-12, C-13.
11. **Lote 11 — Móvil y navegación.** C-05, U-04, P-01, T-03, L-02, CA-02, F-11 (decidir si va en la especificación) y C-09.

## 5. Notas para quien corrija

- **Archivos ya grandes.** Varios de los afectados superan 150 líneas (`InvoiceHistory.tsx`, `InvoiceClaimsPanel.tsx`,
  `CatalogMapping.tsx`, `ConsultationQueue.tsx`, `BillingStartCard.tsx`). Un cambio de texto no debe hacerlos crecer;
  preferir mover las cadenas a un mapper.
- **El arnés de capturas está desfasado.** `docs/ui/captura/lib.cjs` apunta a `chromium-1194` (hoy es `chromium-1243`) y a
  `node_modules/playwright-core` (no está instalado). Las fixtures del historial y de la cola de notas crédito ya no pasan el
  parseo. Actualizarlas permitiría verificar en pantalla H-03, A-01, N-02 y la emisión de punta a punta.
