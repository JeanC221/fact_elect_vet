# Prompts para las siguientes fases (2026-10-14)

Cada prompt va en una sesión nueva (`/clear` antes). Contexto común: `docs/AUDIT_REPORT.md` (§2 roadmap y decisión de
hosting), `docs/PROJECT_STATE.md`, `README.md`. Rama de trabajo: la que asigne la sesión; **merge a `main` = despliegue a
producción y solo con el «mergea» explícito de Jean**. Gates: `npx tsc --noEmit`, `npx vitest run`,
`env -u NODE_ENV npx next build`. Commits semánticos. Nunca pegar secretos en el chat.

> **Rutas renombradas el 2026-11-02.** Los prompts de abajo se escribieron antes y pueden citar nombres viejos:
> `.clinerules` → `.claude/CLAUDE.md` · `0X_*.md` → `docs/proyecto/` sin prefijo ·
> `PROTOCOLO_HALLAZGOS.md` → `docs/proyecto/` · `API_*.md` y `EVIDENCIA_APIS.md` → `docs/apis/` ·
> `PROJECT_STATE.md` → `docs/PROJECT_STATE.md` · `docs/SQL_*.sql` → `docs/sql/`. **`AGENTS.md` nunca existió en el repo:** donde un prompt diga
> «Lee AGENTS.md», léase `.claude/CLAUDE.md` (Claude Code lo carga solo); las reglas de Next 16 están en
> `node_modules/next/dist/docs/`. Tabla completa: `docs/README.md`.

---

## C — Corte a producción (Opus)

```
Modelo: Opus. Fase C — corte a producción de fact_elect_vet (Provet Cloud → Siigo Nube → DIAN).

Contexto: todas las tareas funcionales de docs/AUDIT_REPORT.md están cerradas salvo T7 (aviso sonoro, no bloquea) y
8.23 (test intermitente). Producción hoy: app en Vercel (plan Hobby: hay que pasar a Pro antes de facturar en serio,
ver §2 «Decisión de hosting tomada»), base en Supabase (respaldos verificados, T3), pero Provet y Siigo siguen con
credenciales de SANDBOX en Vercel. No existe checklist de corte escrito.

Objetivo:
1. Leer el código y el informe y ESCRIBIR docs/CORTE_PRODUCCION.md: checklist ordenado y verificable, con quién hace
   cada paso (👤 Jean / Claude) y cómo se comprueba. Debe cubrir como mínimo, verificándolo en el código, no de memoria:
   - Vercel Pro (uso comercial) y variables de entorno de producción: PROVET_* y SIIGO_* (incluida SIIGO_API_BASE_URL y
     SIIGO_PARTNER_ID, pendiente de T10), qué se redespliega y en qué orden.
   - Modo de emisión sandbox/producción de la app (src/mappers/credentials.ts, emissionModeState.ts, /settings/credentials):
     cómo se cambia y cómo se confirma que el timbrado a la DIAN queda activo.
   - Todo lo que depende del ambiente de Siigo y hay que rehacer o validar en producción: tipo de documento de factura y
     de nota crédito, mapeo de catálogo (/settings/mapping), formas de pago, impuestos, vendedor, centro de costo, etc.
   - Limpieza de filas Draft y claims de prueba (regla: SOLO el día del corte), con SQL de solo lectura primero.
   - Primera emisión real controlada (una factura de bajo valor) y qué mirar: CUFE, estado DIAN, correo, XML/PDF;
     con eso cerrar T9 (ciudad {Co,08,08001}), T10 (redondeo y 429 en producción) y T11 P-1.
   - Plan de reversa si la primera emisión falla (sin borrar nada en Siigo; notas crédito según T12).
   - Recordatorio: borrar credenciales de producción de .env.local tras cualquier medición local.
2. Revisarlo con Jean y guiarlo paso a paso. Siigo de producción: escrituras SOLO con autorización explícita de Jean
   para cada emisión. Registrar cada paso hecho en el informe.
```

---

## C-UX — Ajustes de la cola (Sonnet, una microtarea por sesión)

```
/clear
Modelo: Sonnet. Ejecuta la microtarea C-UX.2 de docs/AUDIT_REPORT.md (fase C, bloque «C-UX»). Respeta sus reglas: solo
layout/presentación, cero cambios en mappers fiscales, servicios o rutas API; gates (tsc, vitest, next build) y capturas
antes/después con Playwright (Chromium ya instalado). No mergees: deja el commit en la rama y espera mi «mergea».
```
Luego lo mismo con C-UX.1 y C-UX.3.

---

## M — Varios PCs a la vez (planificación: Opus; ejecución: según cada microtarea)

```
Modelo: Opus. Planificación de la fase M — seguridad y usabilidad con varios computadores abiertos a la vez en fact_elect_vet
(Provet Cloud → Siigo Nube → DIAN). SOLO PLANIFICAR: no cambies código en esta sesión.

Contexto: producción tendrá 4–5 PCs de recepción abiertos a la vez (cuentas jean, andrea, recepcion1/2/3 @38plus.com; una
cuenta por PC, pero la misma cuenta puede abrirse en dos pestañas o PCs). Todos ven la misma cola (Provet de producción,
~180 consultas en la ventana de 5 días), sondean cada 20 s y pueden pulsar «Facturar» sobre la misma consulta. Un documento
duplicado ante la DIAN es un incidente fiscal: se corrige con nota crédito y deja rastro. Hay que estar 100 % seguros —con
pruebas, no con lectura— de que dos PCs nunca emiten la misma factura ni la misma nota crédito, y que la UI explica qué pasa.

Ya existe (T5 «cola autoritativa + bloqueo blando», §9; T6 reconciliación, §8; T4 historial, §6; T12 nota crédito, §5):
`invoice_claims` / `credit_note_claims` (claim por consulta antes de llamar a Siigo), `editLockStore` (bloqueo blando
EN_EDICION por dispositivo, `X-Device-Id`), `queueStateStore` (estado PENDIENTE / EN_EDICION / EN_PROCESO / FACTURADO / ERROR),
idempotencia hacia Siigo, reconciliador de claims huérfanos, `queueReadCache` por instancia. NO rehacerlo: AUDITARLO contra
escenarios multi-PC reales y planificar solo lo que falte.

Qué hacer (en este orden):
1. Leer docs/AUDIT_REPORT.md §9 (T5), §8 (T6), §5 (T12) y el código real de: src/app/api/invoices/route.ts,
   src/app/api/credit-notes/route.ts, src/services/invoiceClaims.ts, creditNoteClaims.ts, editLockStore.ts,
   queueStateStore.ts, claimReconciler.ts, src/hooks/useConsultationQueue.ts, useEditLock*, src/app/page.tsx y los SQL de docs/.
   Verificar en Postgres (MCP de Supabase, SOLO lectura) restricciones únicas, índices y estados de claims.
2. Construir una matriz de escenarios y, para cada uno, QUÉ pasa hoy (con archivo:línea) y si hay prueba que lo cubra:
   - Dos PCs pulsan «Facturar» sobre la misma consulta en el mismo segundo / con 2–5 s de diferencia / uno ya con el
     panel abierto 10 min.
   - Mismo usuario en dos pestañas; reintento por doble clic; botón atrás; pestaña dormida que despierta y emite con datos
     viejos (la cola refresca cada 20 s y la caché es por instancia de Vercel: dos PCs pueden ver listas distintas).
   - PC A emite y su respuesta se pierde (red/timeout de 300 s): claim en `unknown`; PC B ve la consulta «pendiente» y
     reintenta. ¿Qué evita el duplicado? (reconciliador, idempotencia, marcador en Siigo).
   - Emisión en curso en A mientras B edita; A anula mientras B abre; dos PCs generan la nota crédito de la misma factura
     (total o parcial); anulación y nota crédito simultáneas.
   - Cambios de Provet entre abrir el panel y emitir (otra persona edita la factura en Provet; pasa de Finalizada a otra
     cosa): el servidor ya relee y valida el total y el estado (PR #55); confirmar que cubre todo.
   - Dos instancias de Vercel y caídas a mitad de emisión; expiración de bloqueos y claims; reloj de los PCs distinto.
   - Límite de Siigo de 100 peticiones/min compartido por TODOS los PCs, y el de Provet (100/min en /invoicerow/ y otros):
     ¿cuántos PCs aguantan sin 429? (medido: cola en frío ≈ 70 llamadas; ver docs/AUDIT_REPORT.md fase C).
3. Probar lo que se pueda SIN tocar Siigo de producción: pruebas de concurrencia reales (Promise.all de N POST contra la
   ruta con Postgres local TLS y Siigo/Provet falsos, como el E2E del login descrito en §H), no solo mocks. Cualquier
   escritura en Siigo sandbox requiere autorización explícita de Jean; en producción, ninguna.
4. Diseñar lo que falte, incluyendo la UI: qué ve el PC B cuando A está emitiendo («Emitiendo desde Recepción 2»), cuando
   A la facturó hace segundos, cuando hay un claim en `unknown` («verificando con Siigo, no reintente»), cuando el bloqueo
   expiró; avisos al refrescar si la fila cambió bajo el panel abierto; qué hace el botón Facturar en cada estado; mensajes
   en español para recepción (no técnicos). Considerar sondeo más rápido de estado (liviano, sin tocar Provet) separado de
   la lectura pesada de Provet.
5. Desglosar en §16 de docs/AUDIT_REPORT.md como fase M: microtareas pequeñas, cada una con Modelo (Opus para claims,
   emisión y dinero; Sonnet para UI y textos), archivos, aceptación (con prueba de concurrencia donde aplique) y commit.
   Marcar riesgos abiertos y preguntas a Jean. Actualizar el roadmap de §2.

Restricciones (las de siempre): nunca pegar secretos en el chat; Data API de Supabase apagada; Siigo de producción solo
lectura; sin reintentos ciegos; no debilitar tests; merge a main = producción y solo con «mergea» de Jean (aprobar en un
contexto no vale para otro); decir «no lo sé» cuando falte un dato. Jean quiere respuestas directas y tablas, sin relleno.
```

---

### M — Ejecución (una microtarea por sesión, `/clear` entre ellas)

```
Modelo: el que declare la microtarea. Ejecuta la microtarea M.<n> de docs/AUDIT_REPORT.md §16.4 (fase M, varios PCs).
Lee §0 (protocolo), §16 completo y los archivos que la microtarea declara. Solo esa microtarea. Pruebas de concurrencia
contra Postgres 16 local con TEST_PG_URL (patrón de invoiceHistoryRead.pg.test.ts); nunca Siigo real. Gates + /code-review
high si el modelo es Opus. Marca [x], hash y recuento de tests en §16.4; commit y push a claude/great-ride-8ekqyr.
Orden: M.1 → M.2a → M.2b → M.3 → resto. Merge solo con «mergea» de Jean.
```

---

## T14 — Pulido de UI/UX con mockups primero (planificación Opus, ejecución Sonnet)

> Actualizado 2026-10-19: ya no es «solo visual». Incluye los **textos y estados** (errores, caídas, bloqueos,
> confirmaciones) y exige **mockups aprobados por Jean antes de tocar `src/`**. Va ANTES del corte C.

```
Modelo: Opus para esta sesión de planificación y de mockups; las microtareas de implementación se ejecutan con
Sonnet (Haiku si son triviales), una por sesión, solo de los diseños que Jean apruebe.

Fase T14 — pulido de UI/UX de fact_elect_vet (app de facturación electrónica de una clínica veterinaria en
Barranquilla: Provet Cloud → Siigo → DIAN). Lo funcional está terminado y auditado (docs/AUDIT_REPORT.md).

QUÉ QUIERE JEAN
- Debe verse como lo que es: una app de facturación para una clínica, del tipo software hospitalario / utilidad
  clínica: sobria, clara, sin adornos ni decoración, información justa y legible. Misma identidad que hoy
  (docs/proyecto/UI_UX_DESIGN_SPEC.md «Enterprise Clinical Utility»: #F4F6F8 / #FFFFFF / #1A202C / #5A6A85 / #0052CC, alta
  densidad, sin scroll de página, paginación explícita). NO es un rediseño: misma estructura, mismas pantallas, misma
  ubicación de cada acción; las recepcionistas no deben re-aprender.
- MÁS AMIGABLE para recepción y para la dueña (Andrea): menos dudas, menos errores humanos, lenguaje claro en
  español de Colombia, sin jerga técnica (nada de «claim», «idempotencia», «409», «DIAN rejected» crudo).
- TODOS los estados cuentan, no solo la pantalla feliz: carga, vacío, éxito, advertencia, error, caída de Provet o
  Siigo, 429, sesión vencida, sin conexión, bloqueo por otro PC («lo está facturando otra persona»), factura sin
  finalizar en Provet, respuesta perdida, rechazo de la DIAN, confirmaciones de acciones irreversibles (emitir,
  anular, nota crédito), tarjetas de modo Pruebas/Producción. Cada mensaje debe decir QUÉ pasó, QUÉ significa para
  la recepcionista y QUÉ hacer ahora.
- TODAS las pantallas: login, cola de consultas (con sus drawers), historial, notas crédito (cola, modal, parcial,
  anulación), paneles de administración (claims, conciliación, auditoría, estado DIAN, pendientes), menú/NavBar,
  ajustes (inicio, credenciales, mapeo de catálogo, mapeo de pagos, modo de emisión), perfil, cambio de contraseña,
  banners de error/modo, estados de salud. Inventariar con `find src/app -name page.tsx` y `src/components/**`; no
  asumir que esta lista está completa.

RESTRICCIONES DURAS
- ANTES de aprobación de Jean: CERO cambios en `src/`. Solo investigación, capturas y mockups.
- Después: CERO cambios funcionales. No tocar `src/mappers`, `src/services`, `src/schemas`, rutas API, lógica fiscal,
  validaciones, ni textos que vienen literalmente de la DIAN/Siigo (se pueden ENVOLVER con una explicación, no
  reemplazar). Si un cambio visual exige tocar lógica, se para y se pregunta. Los mensajes de error viven en
  `src/mappers` (errorTranslator, claimReleaseMessages, etc.): cambiar un texto de ahí es un cambio de código con
  tests; hacerlo solo en una microtarea propia, con los tests de esos textos actualizados a propósito.
- Tests verdes sin debilitarlos (ConsultationQueue, InvoiceHistory, QuickEditDrawer, CreditNoteModal, …).
- CSP en bloqueo (vercel.json): nada de CDNs, fuentes ni scripts externos; fuentes solo autoalojadas (`next/font`).
- Stack: Next.js 16 (leer `node_modules/next/dist/docs/` antes de escribir código: hay cambios), React 19,
  Tailwind 3.4, lucide-react. Sin librerías de UI nuevas salvo justificación fuerte.
- Accesibilidad: contraste WCAG AA, foco visible, objetivos táctiles razonables, no depender solo del color.
- Merge a `main` = producción: solo con «mergea» de Jean. Nadie emite hasta el corte C; los mockups y capturas
  NUNCA usan datos reales de pacientes/clientes (datos ficticios).

PROCESO (en este orden; parar y esperar a Jean donde se indica)
1. INVESTIGAR (web, fuentes confiables; decir «no hay información confiable» si no la hay): convenciones de UI de
   software hospitalario/clínico y de facturación (jerarquía de estados, densidad, lenguaje de errores accionables,
   confirmaciones de acciones irreversibles, estados vacíos y de carga). Resumen corto con fuentes; nada de copiar
   modas decorativas.
2. INVENTARIO Y CAPTURAS «ANTES»: cada pantalla y cada estado (incluidos los de error/bloqueo, forzándolos con
   datos de prueba) con Playwright (Chromium ya está en /opt/pw-browsers; para entrar sin producción ver en §H la
   lección del E2E del login: Postgres local con TLS + `next start`). Guardar en `docs/ui/antes/`.
3. DIAGNÓSTICO: inconsistencias concretas con archivo:línea (espaciados, jerarquía, botones, badges, tablas,
   drawers, modales, estados vacíos/carga/error, textos confusos), y tabla de mensajes de error/bloqueo actuales
   con su propuesta de texto (ver `src/mappers/errorTranslator.ts`, `claimReleaseMessages.ts`, `ErrorBanner.tsx`,
   `EmissionModeBanner.tsx`, etc.).
4. SISTEMA VISUAL mínimo: tokens (tailwind.config.ts) y componentes base reutilizables que salen del diagnóstico.
5. MOCKUPS ANTES DE CÓDIGO: para CADA pantalla y estado, un mockup «antes → propuesta» como HTML estático autónomo
   (sin dependencias externas; sirve como Artifact o archivo en `docs/ui/mockups/`), con datos ficticios, en
   pantalla de recepción real (1366×768 y 1920×1080). Si una pantalla tiene dos direcciones razonables, ofrecer
   A/B (máximo dos). Usar los skills disponibles (impeccable, ui-ux-pro-max, emil-design-eng, frontend-design,
   design:accessibility-review, ux-copy) con la regla: PULIR, no rediseñar; si un skill propone cambiar la
   estructura, se descarta.
6. PARAR. Presentar los mockups a Jean pantalla por pantalla y esperar su elección («esta sí / esta no / cambia X»).
   No implementar nada no aprobado.
7. DESGLOSE en §15 de docs/AUDIT_REPORT.md como T14: microtareas pequeñas SOLO de lo aprobado (tokens → componentes
   base → una pantalla o un grupo de mensajes por microtarea), cada una con Modelo, archivos, aceptación (capturas
   antes/después + gates `npx tsc --noEmit`, `npx vitest run`, `env -u NODE_ENV npx next build`) y commit semántico.
8. Commit del plan y de los mockups; no implementar en esta sesión.

Reglas de la conversación con Jean: respuestas ultra-directas, tablas y viñetas, crítico (si una idea suya empeora
la usabilidad, decirlo), sin relleno, «no lo sé» cuando no se sepa, nunca inventar. Nunca pegar secretos en el chat.
```

### T14 — Ejecución (una microtarea por sesión, `/clear` entre ellas)

Plan aprobado por Jean el 2026-10-19 (§15 de `docs/AUDIT_REPORT.md`). Orden: 14.1 → 14.2 → 14.3a → 14.3b → 14.8 → 14.9 → resto de
pantallas → 14.20a–d → 14.21. El modelo de cada una está en §15.4 (Sonnet salvo 14.12 Opus y 14.19 Haiku). Prompt (cambiar
solo el número):

```
Ejecuta la microtarea 14.N de T14 (§15.4 de docs/AUDIT_REPORT.md), con el modelo que indica.

Lee primero: §15 completo (estado, diagnóstico, sistema visual, decisiones ⚠ resueltas en §15.5), y en
docs/ui/mockups/_src/ las tarjetas de los IDs que cubre esta microtarea (cada tarjeta trae «qué cambia», «por qué» e
«implementación» con archivo:línea). El mockup aprobado es la especificación: igual estructura, igual texto.

Reglas: AGENTS.md (Next.js 16: leer node_modules/next/dist/docs/ antes de escribir código). Cero cambios funcionales;
no tocar src/services, src/schemas, rutas API, validaciones ni textos literales de DIAN/Siigo salvo que la microtarea lo diga
(14.7, 14.20). Tests verdes sin debilitarlos; si un test fija un texto que la microtarea cambia a propósito, actualizarlo
y decirlo. Gates: npx tsc --noEmit · npx vitest run · env -u NODE_ENV npx next build. Capturas «después» con
docs/ui/captura/README.md (OUT_DIR=../despues/14.N) de los estados tocados, y compararlas con docs/ui/antes/. Marcar la
microtarea [x] en §15.4 con commit, tests y gates. Commit semántico en claude/great-ride-8ekqyr y push. Merge a main
solo con «mergea» de Jean. Respuestas ultra-directas, en español, sin relleno; «no lo sé» si no se sabe.
```

## T15 — Tabla de la cola, pestaña del navegador y login (Opus mockups, Sonnet ejecución)

```
Modelo: Opus SOLO para la microtarea 15.1 (mockups); 15.2, 15.3 y 15.4 con Sonnet, una por sesión (/clear entre ellas).

Fase T15 de fact_elect_vet (§15.6 de docs/AUDIT_REPORT.md; viene de T14, ya mergeada en main). Lee §15 completo y
docs/ui/mockups/ (sistema visual y tarjetas) antes de empezar.

Pedido de Jean tras ver el preview de T14:
1. Tabla de la cola (ConsultationQueue.tsx): que se vea CLARA la línea de cada persona con toda su info. Hoy el separador
   `grid-line` #E2E8F0 sobre blanco es 1,23:1 (casi invisible) y las filas de varias líneas (estado + detalle) se confunden
   con la siguiente. Investigación ya hecha: líneas horizontales solas = estándar para cualquier tamaño; cebra DESCARTADA
   (la columna Estado ya usa colores). Propuesta: token `row-line` ≈ 1,6–2:1 (no tocar `grid-line` de otros usos), hover
   claro, foco de fila por teclado, contenido alineado arriba, más aire en filas de varias líneas, sin líneas verticales.
2. Pestaña del navegador: `layout.tsx` con `title.template` «%s · Facturación 38 Plus» y título propio por pantalla (Cola
   de consultas, Historial, Ajustes, Credenciales, Catálogo, Mi perfil, Iniciar sesión); ícono = docs/ui/marca/logo-38plus.png
   (447×447, fondo azul, perro y gato blancos) como `src/app/icon.png` y `apple-icon.png`. «[PRUEBAS]» en el título SOLO si se
   puede sin tocar lógica ni leer el modo en servidor por página; si no, descartarlo y decirlo.
3. Login: logo arriba, nombre «Facturación · 38 Plus», aviso de «Bloq Mayús» en la contraseña, foco inicial en el correo,
   `autocomplete="username"` / `"current-password"`, pie «¿No puede entrar? Hable con administración.» (sin teléfono ni
   correo), más peso visual de la tarjeta sin adornos. NO tocar auth.ts, la server action ni los mensajes de error.

Estilo: igual que hoy (sobrio, clínico, «Enterprise Clinical Utility»; paleta del spec 03), PULIR no rediseñar.

Ejecuta SOLO la microtarea que te indique Jean (15.1, 15.2, 15.3 o 15.4):
- 15.1 (Opus): mockups «antes → propuesta» en docs/ui/mockups/ (tarjetas T-01 tabla, T-02 pestaña/ícono, T-03 login) con la
  captura «antes» real (docs/ui/captura/README.md) a 1366×768 y 1920×1080, datos ficticios. Publicar como Artifact y PARAR:
  no tocar src/ hasta el visto bueno de Jean.
- 15.2/15.3/15.4 (Sonnet): implementar lo aprobado; capturas «después» en docs/ui/despues/15.N con el mismo script.

Reglas: AGENTS.md (Next.js 16: leer node_modules/next/dist/docs/ antes de escribir código; metadata e íconos de archivo
pueden haber cambiado). Cero cambios funcionales; no tocar src/services, src/schemas, rutas API ni validaciones. Tests verdes
sin debilitarlos (si un test fija un texto que cambia a propósito, actualizarlo y decirlo). Gates: npx tsc --noEmit · npx
vitest run · env -u NODE_ENV npx next build. CSP en bloqueo (nada externo). Marcar [x] en §15.6 con commit y gates. Rama
claude/great-ride-8ekqyr (ya reiniciada desde main). Merge a main solo con «mergea» de Jean. Respuestas ultra-directas, en
español, sin relleno; «no lo sé» si no se sabe; nunca pegar secretos.
```

## T16 — Responsive: portátil, tablet y móvil de consulta (Sonnet ejecución, Opus mockups)

```
Modelo: Opus SOLO para 16.2 (mockups); 16.1, 16.3 y 16.4 con Sonnet, una por sesión (/clear entre ellas).

Fase T16 de fact_elect_vet (§15.7 de docs/AUDIT_REPORT.md; viene de T15). Lee §15.7 y docs/ui/mockups/ antes de empezar.

Alcance (Jean): portátil 1024–1279 y tablet 768–1023 COMPLETOS; móvil <640 SOLO CONSULTA (cola, estado de factura,
historial; sin emitir, anular ni notas crédito); Ajustes/Admin solo PC con aviso en pantalla pequeña. Sin app nativa.

Ejecuta SOLO la microtarea que te indique Jean (16.1, 16.2, 16.3 o 16.4):
- 16.1 (Sonnet): capturas a 1024×768, 768×1024 y 390×844 (docs/ui/captura/README.md) y listado de desbordes con
  archivo:línea en docs/ui/. No tocar src/.
- 16.2 (Opus): mockups «antes → propuesta» (cola en tarjetas, cola tablet, drawers a pantalla completa, aviso en
  Ajustes/Admin). Publicar como Artifact y PARAR hasta el visto bueno de Jean.
- 16.3/16.4 (Sonnet): implementar lo aprobado; capturas «después» en docs/ui/despues/16.N.

Reglas: AGENTS.md (Next.js 16: leer node_modules/next/dist/docs/ antes de escribir código). Cero cambios funcionales; no
tocar src/services, src/schemas, rutas API ni validaciones; no duplicar lógica de la cola (reusar celdas). Tests verdes sin
debilitarlos. Gates: npx tsc --noEmit · npx vitest run · env -u NODE_ENV npx next build. CSP en bloqueo. Marcar [x] en
§15.7 con commit y gates. Rama claude/great-ride-8ekqyr. Merge a main solo con «mergea» de Jean. Respuestas
ultra-directas, en español, sin relleno; «no lo sé» si no se sabe; nunca pegar secretos.
```

## C — Corte a producción: EJECUCIÓN (Opus, sesión nueva) — 2026-10-20

> Sustituye al prompt «C» de arriba: el checklist ya existe (`docs/CORTE_PRODUCCION.md`, 2026-10-14). Esta sesión lo
> **revisa contra el código actual y lo ejecuta con Jean paso a paso**.

```
Modelo: Opus. Fase C — EJECUCIÓN del corte a producción de fact_elect_vet (Provet Cloud → Siigo Nube → DIAN).

Estado (2026-10-20): todo lo funcional está cerrado y en main: auditoría (docs/AUDIT_REPORT.md), fase M (varios PCs: claims
con cerca, desbloqueo seguro, caché de la cola NC, medición de cupo), T14/T15/T16 (UI, responsive, textos), cola solo de
facturas FINALIZADAS en Provet, Provet de producción (tenant 5904) ya leído y medido. Nadie ha emitido nada en producción.
Pendientes que NO bloquean: T7 (sonido), 8.23 (test intermitente), §H M.3-1.

Paso 0 — revisar, no confiar: docs/CORTE_PRODUCCION.md se escribió el 2026-10-14, ANTES de la fase M, T14–T16 y el
cambio a «solo Finalized». Léelo completo y contrástalo con el código actual; corrige lo que haya cambiado (p. ej.:
rutas y textos de Ajustes tras T14, el panel «Emisiones bloqueadas», la regla de desbloqueo con prueba de ausencia, la
reconciliación horaria, R-M6 sobre claims de sandbox que chocan con ids de producción). Verifica en el código, no de
memoria; di «no lo sé» si algo no se puede verificar.

Después guía a Jean paso a paso (un paso por mensaje, esperando su confirmación o el resultado que pegue):
1. Requisitos go/no-go (§1): Vercel Pro, Fluid compute, credenciales y resolución DIAN en Siigo, comprobantes FV/NC
   electrónicos creados, permisos de Provet 5904, variables de Preview que no escriban sandbox en la base de producción.
2. Día del corte (§2): respaldo manual verificado, desactivar «Reconcile claims», limpieza de datos de prueba con
   docs/sql/SQL_C_corte.sql (PARTE 1 solo lectura → Jean confirma → PARTE 2), variables de Production + Redeploy,
   Mapeo (tipo FV/NC, vendedor, formas de pago, producto por ítem; revisar impuestos y ciudad {Co,08,08001}), Credenciales y
   modo Producción, limpiar localStorage en cada PC, reactivar y lanzar «Reconcile claims».
3. Riesgos a verificar con datos antes de emitir: (a) facturas Finalized con cientos de líneas (hasta ~673): ¿límite de
   ítems por factura en Siigo? mirar la documentación de Siigo y, si no hay dato fiable, decir «no lo sé» y probar con una
   factura de pocas líneas primero; (b) el pico en frío de /invoicerow/ (~140 llamadas contra 100/min) tras un despliegue:
   ¿aparece un 429 pasajero?; (c) cuántas instancias abre Vercel con 5 PCs.
4. Primera emisión real controlada (§4): UNA factura de bajo valor, con el «sí» explícito de Jean para esa emisión
   concreta. Qué mirar: CUFE, estado DIAN, correo, XML/PDF, ciudad, redondeo, formas de pago. Con eso cerrar T9, T10
   (redondeo y 429) y T11 P-1.
5. Plan de reversa (§5) si falla: nunca borrar en Siigo; corregir con nota crédito (T12) o desde Siigo Nube.
6. Simulacro M.12 (Jean + 2 PCs): con una consulta real lista, los dos pulsan «Emitir Factura» a la vez; comprobar 1 sola
   factura en Siigo, el texto del otro PC y el claim.
7. Cierre: registrar cada paso hecho en §6 de docs/CORTE_PRODUCCION.md y en docs/AUDIT_REPORT.md; recordar a Jean borrar
   las credenciales de producción de .env.local.

Reglas duras: Siigo de producción — toda escritura (factura, nota crédito, correo) solo con un «sí» explícito de Jean para
esa emisión. Nunca pegar secretos en el chat ni en el repo. Merge a main = despliegue a producción: solo con «mergea» de
Jean. Cambios de código solo si el corte los exige, con tests y gates (npx tsc --noEmit · npx vitest run ·
env -u NODE_ENV npx next build); cualquier cambio fiscal con /code-review high. Tono: ultra-directo, tablas y viñetas,
crítico (si algo del plan es riesgoso, dilo), sin relleno, nunca inventar.
```


## P — Pagos: recibo + factura en la app (informe de viabilidad) (Opus, 2026-10-21)

> Contexto en `docs/AUDIT_REPORT.md` §17, §18, §18.9b. La dueña quiere que la app haga TODO (recibo de caja + factura) si es viable.

```
Modelo: Opus. SOLO PLANIFICACIÓN Y MEDICIÓN: no tocar src/. fact_elect_vet (Provet Cloud → Siigo Nube → DIAN).
Lee AGENTS.md y docs/AUDIT_REPORT.md §17, §18 (incluido §18.9b) y §19; docs/apis/EVIDENCIA_APIS.md §1.18 y §1.19.

Decisión de la dueña (2026-10-21): quiere que la app lea lo facturado en Provet y lo pase a Siigo, y que, si es viable,
la app haga también el RECIBO DE CAJA (el que hoy se ve en Siigo Nube) y la factura electrónica, todo en la misma app.
Pide que se le AVISE SI ES VIABLE. Dos caminos válidos: C1 (factura con pago directo, sin recibo) y C2 (la app crea el
recibo y emite la factura cruzándolo).

Datos medidos (Provet producción, 15 consultas, solo lectura): GET /invoicepayment/ concedido, filtro invoice__in sirve,
13/13 facturas con pagos suman el total al centavo; los 21 pagos son tipo 8 (prepago) y la forma real está en el
prepago de origen (unallocated_payment): tipos 17 (13), 16 (4) y 2 transferencia (4); 16 y 17 fuera del enum
publicado; /paymentmethod/ da 403. En Siigo: los RC son type AdvancePayment (comprobante RC-1), con payment.id y value;
la forma de pago 40987 «ANTICIPO DE CLIENTES» existe; las FV hechas a mano salen por la API con payments vacío y
balance 0; /v1/vouchers no filtra por cliente; created_start sí filtra; el RC no trae saldo.

ENTREGABLE (sección nueva «P3 — Informe de viabilidad C1/C2» en docs/AUDIT_REPORT.md):
1. Viabilidad C2, con fuentes (documentación oficial de Siigo API) y mediciones, sin suponer: ¿existe POST /v1/vouchers
   para crear un recibo de caja de anticipo (campos, forma de pago, cliente, fecha, idempotencia)? ¿La FV puede cruzarlo
   por la API y cómo (forma de pago 40987, due_date, u otro)? ¿Qué cuenta mueve cada forma de pago?
2. Sonda de SANDBOX (script nuevo en scripts/, patrón scripts/probar-t10-redondeo.ts: host sandbox, usuario
   @siigoapi.com, stamp.send false, mail.send false, cupo en código). CADA corrida en Siigo SOLO con un «sí» explícito de
   Jean. Casos: crear RC; FV con varios pagos directos; FV cruzando un RC; RC + FV con respuesta perdida entre los dos.
3. Mapeo tipos de prepago de Provet → forma de pago de Siigo: cómo se confirma qué son 16 y 17 (hipótesis NO
   confirmada: 17 datáfono, 16 caja, 2 Bancolombia; se comprueba con RC de consultas ya facturadas).
4. Diseño de C1 y C2: modelo de datos, claims e idempotencia (dos documentos = más estados y reconciliación),
   multi-PC, respuesta perdida, anulaciones/notas crédito, qué cambia en la UI. Riesgos y qué se construye primero.
5. Microtareas con modelo (Opus para lógica fiscal/claims/pagos; Sonnet para UI/lectura), archivos, aceptación,
   tests (incluida concurrencia en Postgres real) y /code-review high en las fiscales.
6. Un texto corto y claro PARA LA DUEÑA (sin jerga): «es viable / no es viable / es viable con estas condiciones», qué
   haría la app, qué dejaría de hacer recepción y qué necesita la contadora aceptar.

Reglas: Siigo de producción SOLO GET. Nunca pegar secretos. Merge solo con «mergea». Tono ultra-directo, tablas,
«no lo sé» si no se puede verificar.
```

## M-UX — Búsqueda y filtros en el mapeo (Sonnet, una sesión)

```
Modelo: Sonnet. fact_elect_vet (Next.js 16: lee node_modules/next/dist/docs/ antes de escribir código). Rama de
trabajo claude/great-ride-8ekqyr; merge solo con «mergea».

Problema (Jean, 2026-10-21): en Ajustes → Catálogo (src/components/CatalogMapping.tsx, PaymentMapping.tsx,
src/app/settings/mapping/page.tsx) cada fila pinta un <select> con todos los productos de Siigo (≈ 1.950 activos):
es lento (ordena y pinta 1.950 opciones por fila en cada render) y no se puede escribir para buscar.

Pedido:
1. Buscador de la lista de ítems de Provet: texto libre sobre código y nombre (sin tildes ni mayúsculas, varias
   palabras = todas deben estar), con filtros «Todos / Sin mapear / Mapeados / Dudosos (nombres muy distintos)» y por
   tipo de ítem de Provet si el dato ya está en pantalla. Cuenta de resultados y «Limpiar».
2. Reemplazar el <select> de producto por un combobox con búsqueda: se escribe y salen como máximo ~20 coincidencias
   (código o nombre), la mejor sugerida primero (rankSiigoProductsFor de src/mappers/catalogMapping.ts), teclado
   completo (flechas, Enter, Esc), accesible (role=combobox/listbox, aria-activedescendant), y muestra código · nombre ·
   unidad. «Sin producto» para vaciar. Sin librerías nuevas ni fuentes/CDNs (CSP en bloqueo).
3. Lo mismo para las formas de pago (pocas filas, pero con buscador por nombre) si no encarece el cambio.
4. Rendimiento: no recalcular el ranking de las 1.950 opciones por fila en cada render (memoizar por ítem; el
   combobox solo calcula cuando se abre o se escribe). Medir antes/después con 50 filas por página.
Restricciones: cero cambios en emisión, rutas fiscales, src/services ni esquema; el mapeo guardado y la lógica de
«mapeado» no cambian. Tests de las funciones puras de búsqueda y de componente. Gates: npx tsc --noEmit · npx vitest
run · env -u NODE_ENV npx next build. Capturas antes/después con docs/ui/captura/README.md. Commit, push y PR.
```

## H — Ayudas y guía de uso en toda la app (Sonnet, mockups primero) — 2026-10-21

```
Modelo: Sonnet. fact_elect_vet (Next.js 16: lee node_modules/next/dist/docs/ antes de escribir código). Rama
claude/great-ride-8ekqyr; merge solo con «mergea». Lee docs/AUDIT_REPORT.md §15 (T14/T15/T16) y docs/ui/captura/README.md.

OBJETIVO (Jean): que cualquier persona nueva (recepción o administración), con solo LEER la ayuda, sepa para qué sirve
cada pantalla y cada botón y cómo usar la app completa. Debe servir aunque cambie el personal.

ESTILO DE LOS TEXTOS (obligatorio, es lo más importante):
- Lo MENOS técnico posible: como se lo explicaría una compañera a otra en recepción. Cero jerga: nada de «claim»,
  «409», «idempotencia», «payload», «API», «Draft», «CUFE» sin explicarlo («el código que la DIAN da a cada factura»).
- Directo: frases de máximo ~15 palabras, verbos en imperativo («Pulse», «Revise»), sin rodeos ni introducciones.
- Cada pantalla: 1 línea de «Para qué sirve», luego «Cómo se usa» en 3 a 5 pasos numerados, y «Si algo sale mal» en
  1 a 3 viñetas con QUÉ HACER y A QUIÉN AVISAR. Nada más.
- Los nombres son LOS QUE SALEN EN PANTALLA (mismas palabras que el botón o el estado), no sinónimos.
- Se debe poder leer toda la guía de recepción en ~2 minutos. Guía aparte, más corta, para administración.
- Ejemplo del tono (cola de consultas): «Aquí aparecen las consultas que ya se cerraron en Provet y están listas para
  facturar. 1) Busque al cliente. 2) Pulse Facturar. 3) Revise los datos y pulse Emitir. Si dice “Ya facturada en
  Siigo”, no la emita: ya existe esa factura.»

PROCESO (en este orden):
1. INVENTARIO leyendo el código y la UI: cada pantalla, botón y estado con lo que HACE de verdad (no de memoria; si no
   se puede verificar, «no lo sé»). Separa lo de RECEPCIÓN de lo de ADMIN.
2. BORRADOR de los textos en un archivo aparte para que Jean los lea y corrija ANTES de tocar la app
   (docs/ayudas/BORRADOR.md). Marca «por revisar» lo contable o fiscal. PARAR y esperar su visto bueno.
3. MOCKUPS (como T14) en docs/ui/mockups/: botón «¿Cómo funciona?», panel de ayuda, ícono «?» con su globo y la página
   /ayuda. PARAR y esperar el visto bueno de Jean por pantalla.
4. IMPLEMENTACIÓN solo de lo aprobado: todos los textos en UN archivo de datos (src/content/ayuda.ts), componente de
   ayuda reutilizable y accesible (teclado, Esc, foco, contraste AA), «?» junto a los términos que confunden, página
   /ayuda con la guía rápida de recepción y la de administración. Sin librerías nuevas ni CDNs (CSP en bloqueo).
5. MANTENIMIENTO: test que falla si una pantalla no tiene su ayuda o un término usado no está definido; sección en
   docs/ayudas/MANTENIMIENTO.md con «qué cambio de la app obliga a editar qué texto».
6. NO escribas la ayuda del panel de pagos ni de formas de pago: están en decisión (C1/C2, docs/AUDIT_REPORT.md §18.9b);
   déjala marcada «pendiente».

Restricciones: cero cambios de lógica fiscal, rutas API o esquema. Gates: npx tsc --noEmit · npx vitest run · env -u
NODE_ENV npx next build. Commits semánticos, push y PR. Tono con Jean: ultra-directo, tablas, crítico, sin relleno.
```

## P2 — Viabilidad A vs B con notas para la dueña: la app solo factura, o factura + recibo (Opus, 2026-10-26)

> Reemplaza y amplía §P (caminos C1/C2). Contexto en `docs/AUDIT_REPORT.md` §17, §18, §18.9b y §19. Decide la dueña; el agente entrega información, notas y un texto sin jerga.
>
> **Hecho 2026-10-26:** resultado en `docs/AUDIT_REPORT.md` §20 (notas §20.3, texto para la dueña §20.9, microtareas
> §20.10). Pendiente: respuestas de la contadora (K-P1…K-P5), P4.1 y las sondas S1–S5 con «sí» de Jean.

```
Modelo: Opus. SOLO INVESTIGACIÓN Y MEDICIÓN: no tocar src/. fact_elect_vet (Provet Cloud → Siigo Nube → DIAN).
Lee AGENTS.md y docs/AUDIT_REPORT.md §17, §18 (incluido §18.9b) y §19; docs/apis/EVIDENCIA_APIS.md §1.18 y §1.19;
docs/PROMPTS_SIGUIENTES.md §P (contexto previo: caminos C1 y C2; lo que sigue lo REEMPLAZA y lo amplía).

CONTEXTO (2026-10-26, hablado con la dueña)
Hoy en la clínica: en Provet se factura (finaliza) la consulta; con esa información hacen a mano en Siigo Nube el RECIBO DE
CAJA y después la FACTURA ELECTRÓNICA. Plan original de la app: leer las consultas finalizadas de Provet y armar y enviar
solo la factura electrónica; el recibo seguiría a mano. La dueña pregunta si es VIABLE y razonablemente ECONÓMICO que la
app haga también el recibo, para que quede igual que hoy trabajan. Decide ELLA al final; tú entregas la información.

OPCIONES A EVALUAR
- A: la app solo factura (lee Provet, emite la FV). El recibo sigue a mano en Siigo, antes o después. Incluye cómo evitar
  duplicados y cómo la FV queda ligada al recibo hecho a mano.
- B: la app hace recibo + factura (variantes C1: pago directo en la FV sin recibo, y C2: crea el RC y lo cruza con la FV).
  Si hay una tercera opción real (p. ej. la app solo lee el RC hecho a mano y lo cruza), inclúyela.

PREGUNTAS A RESPONDER CON FUENTES Y MEDICIONES (nada supuesto)
1. Provet (solo GET): ¿qué entrega la API sobre pagos y formas de pago por factura? ¿Alcanza para decidir el medio de pago de cada
   recibo? Ya medido: /invoicepayment/ legible, todos tipo 8 (prepago), la forma real en unallocated_payment (tipos 17, 16, 2;
   16 y 17 fuera del enum publicado), /paymentmethod/ da 403. ¿Cómo se confirma qué son 16 y 17? ¿Qué NO deja leer Provet?
2. Siigo: ¿hay POST /v1/vouchers (recibo de caja)? Campos, forma de pago, cliente, fecha, idempotencia, cruce con la FV
   (forma de pago 40987 «ANTICIPO DE CLIENTES», due_date u otra), qué cuenta contable mueve cada forma de pago.
3. Riesgo fiscal y contable: ¿qué pasa si el recibo y la factura quedan descuadrados, o se anula una? ¿Qué debe aceptar la
   contadora? Respuesta perdida entre los dos documentos, multi-PC, notas crédito.
4. Costo REAL (la app no usa IA al ejecutarse: «tokens» NO aplica; mide esto): llamadas extra a Provet y Siigo por consulta y
   por refresco de la cola frente a los cupos medidos (Provet /invoice/ 60 por minuto, /invoicerow/ 100, /consultation/ 100),
   tiempo de la función en Vercel, estados y reconciliación nuevos, y horas/microtareas de desarrollo y pruebas.
5. Cambios para recepción: qué deja de hacer a mano y qué pasos nuevos aparecen en la pantalla.

SONDAS
Siigo de producción SOLO GET. Cualquier escritura en SANDBOX (host sandbox, usuario @siigoapi.com, stamp.send false,
mail.send false, cupo en código, script nuevo en scripts/ siguiendo scripts/probar-t10-redondeo.ts) requiere un «sí»
explícito de Jean en CADA corrida. Provet: nunca escribir.

ENTREGABLE
A) Sección «P4 — Viabilidad A vs B, con notas» en docs/AUDIT_REPORT.md. Para cada opción, una NOTA de 1 a 5 (5 = mejor) en
   estos criterios, con una línea de justificación y la fuente o medición: viabilidad técnica con las APIs · riesgo fiscal/
   contable · esfuerzo de desarrollo · costo operativo (llamadas, cupos, mantenimiento) · simplicidad para recepción ·
   facilidad de revertir. Tabla comparativa + qué NO se pudo verificar y qué se necesita para saberlo.
B) Un texto CORTO PARA LA DUEÑA (sin jerga, español de Colombia): qué haría la app en cada opción, qué dejaría de hacer
   recepción, qué debe aceptar la contadora, riesgos en una frase, y las notas en una tabla simple. Cierra con «Decisión:
   elige A o B» y NO recomiendes en ese texto; la recomendación técnica va aparte, en la sección del informe.
C) Si hay más de una variante de B, microtareas con modelo (Opus para fiscal/pagos/claims, Sonnet para UI), archivos,
   aceptación y pruebas (incluida concurrencia en Postgres real). Si A basta, dilo.

Reglas: no implementar nada; commit y PR de los documentos, y merge solo con «mergea» de Jean. Nunca pegar secretos.
Tono ultra-directo, tablas, «no lo sé» si no se puede verificar; no inventar campos de la API.
```

## E — Emisión directa desde la cola: «Revisar» + «Facturar» (planificación: Opus; ejecución: según cada microtarea) — 2026-10-31

> Pedido de la dueña: un botón que emita enseguida, sin abrir el cajón. Propuesta de Jean: dos botones por fila. Bloqueo
> conocido: la forma de pago hoy la elige recepción en el cajón (`QuickEditDrawer.tsx:238`); sin cajón depende de la fase P
> (§20: P4.3 o Crédito). No inventar un valor por defecto.

```
Modelo: Opus. SOLO PLANIFICACIÓN (+ mockup si hace falta): no tocar src/. fact_elect_vet (Provet Cloud → Siigo Nube → DIAN).
Lee AGENTS.md, docs/AUDIT_REPORT.md §19 (fase F: corte, «Ya facturada en Siigo», diálogo F.8) y §20 (P4: formas de pago,
opciones C1/C3/A2), y el código de emisión: src/components/ConsultationQueue.tsx (botón «Facturar», ~l.550),
src/components/QuickEditDrawer.tsx (canSubmit l.238, motivos E-02 l.272-290, valores iniciales l.146),
src/app/page.tsx (cómo se envía la emisión y el diálogo ExternalInvoiceMatchDialog), src/app/api/invoices/route.ts.

PEDIDO DE LA DUEÑA (2026-10-31): un botón que emita la factura enseguida, sin abrir el cajón.
Propuesta de Jean: en cada fila de la cola, dos botones: «Revisar» (abre el cajón de siempre) y «Facturar» (emite directo).

ENTREGABLE: sección nueva en docs/AUDIT_REPORT.md «Fase E — Emisión directa desde la cola (desglose)», con:

1. Reglas de elegibilidad (función pura, repetida en el servidor): «Facturar» directo solo si la fila cumple TODO lo
   que hoy exige canSubmit sin que nadie toque el formulario. Lista exacta, condición por condición, de qué bloquea, con
   su texto para recepción (tooltip o motivo en la fila). Las filas no elegibles: «Facturar» apagado con el motivo, o
   que lleve al cajón (recomienda una).
2. Forma de pago: hoy la elige recepción en el cajón; sin cajón no hay valor. NO inventar un valor por defecto.
   Diseña la emisión directa para cada salida de la fase P (§20): C1 (formas leídas de Provet, P4.3), C3/A2 (Crédito +
   recibo), y para «todavía sin decidir» (entonces el botón directo no se activa, o solo para filas cuya forma de pago
   ya esté resuelta: di cuál). Dependencia explícita de P4.
3. Un solo camino de emisión: el envío directo usa EXACTAMENTE el mismo cuerpo, la misma ruta (POST /api/invoices), el
   mismo claim, la misma Idempotency-Key, el mismo corte (F.3) y la misma búsqueda en vivo en Siigo (F.8) que el
   cajón. Sin rutas nuevas ni atajos en el servidor. Si el servidor responde 409 external_invoice_match, se abre el
   mismo diálogo F.8; cualquier otro rechazo, abre el cajón con el error.
4. Protección contra el clic por error (la factura va a la DIAN y solo se revierte con nota crédito). Compara: sin
   confirmación · confirmación de un clic con total, cliente y forma de pago · franja «Enviando en 5 s — Deshacer» ·
   atajo de teclado. Recomienda una con razones; decide Jean.
5. Multi-PC y estados: doble clic, dos PCs pulsando a la vez, fila que cambia entre la carga y el clic (sondeo de 5–10 s),
   «Ya facturada en Siigo» / «Posible…», Fuera de corte, edición abierta en otro PC (bloqueo blando T5). Qué ve la
   fila mientras emite y al terminar (EN_PROCESO → FACTURADO / ERROR) sin abrir el cajón.
6. Auditoría: el evento invoice.emit marca el origen (cajón vs directo) en detail, ≤ 2 KB, sin datos personales.
7. Móvil: la cola en celular es solo consulta (T16): ninguno de los dos botones ahí.
8. Mockup: docs/ui/mockups/14-emision-directa.html (fila elegible, fila bloqueada con motivo, confirmación elegida,
   emitiendo, error, diálogo F.8). Estilo y build de los mockups existentes (docs/ui/mockups/_src/build.mjs). «Sí» de
   Jean por pantalla antes de implementar.
9. Microtareas, cada una con: modelo (Opus para elegibilidad/servidor/estados/concurrencia; Sonnet para UI y textos),
   archivos, aceptación, pruebas y `/code-review high` en las que toquen emisión. Obligatorias:
   - regla de elegibilidad pura con tests de cada condición (y prueba de que coincide con canSubmit: misma tabla de casos);
   - servidor: la ruta rechaza igual una emisión directa no elegible (la UI no es control);
   - Postgres real (suite .pg como M.10): dos PCs pulsan «Facturar» sobre la misma consulta a la vez ⇒ 1 FV y 1 claim;
     directo vs cajón a la vez ⇒ 1 FV;
   - UI: dos botones, foco y teclado, estados de la fila, sin regresión del cajón (Ctrl+Enter, foco).
10. Preguntas para Jean (con recomendación) y riesgos.

Reglas: no implementar; commit y PR de los documentos; merge solo con «mergea» de Jean. Nunca pegar secretos.
Tono ultra-directo, tablas, «no lo sé» si no se puede verificar. La EJECUCIÓN será por microtarea, una por sesión:
Sonnet para las de UI, Opus para las fiscales/servidor/concurrencia, como diga el plan.
```

### E — Ejecución (una microtarea por sesión, `/clear` entre ellas)

```
Modelo: <el que diga el plan>. Empieza a desarrollar la microtarea E.<n> del plan (docs/AUDIT_REPORT.md, «Fase E»).
Lee AGENTS.md. Cumple su aceptación y pruebas, corre los gates (npx tsc --noEmit · npx vitest run ·
env -u NODE_ENV npx next build) y /code-review high si el plan lo pide. Registra el resultado en el informe.
Commit y PR; merge solo con «mergea».
```
