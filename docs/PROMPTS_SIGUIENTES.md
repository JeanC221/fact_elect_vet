# Prompts para las siguientes fases (2026-10-14)

Cada prompt va en una sesión nueva (`/clear` antes). Contexto común: `docs/AUDIT_REPORT.md` (§2 roadmap y decisión de
hosting), `PROJECT_STATE.md`, `README.md`. Rama de trabajo: la que asigne la sesión; **merge a `main` = despliegue a
producción y solo con el «mergea» explícito de Jean**. Gates: `npx tsc --noEmit`, `npx vitest run`,
`env -u NODE_ENV npx next build`. Commits semánticos. Nunca pegar secretos en el chat.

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

## T14 — Rediseño visual «igual pero mejor» (planificación Opus, ejecución Sonnet)

```
Modelo: Opus para esta sesión de planificación; las microtareas que salgan se ejecutan con Sonnet (Haiku si son
triviales), una por sesión.

Fase T14 — rediseño visual general de fact_elect_vet. Lo funcional está terminado y auditado (docs/AUDIT_REPORT.md);
esta fase es SOLO visual.

Qué quiere Jean: «lo visual debe quedar igual pero mejor». Es decir:
- MISMA app reconocible: mismas pantallas, mismo flujo, misma ubicación de cada acción, misma identidad
  (03_UI_UX_DESIGN_SPEC.md: «Enterprise Clinical Utility», paleta #F4F6F8 / #FFFFFF / #1A202C / #5A6A85 / #0052CC,
  badges Accepted/Draft/Rejected, alta densidad de información, sin scroll de página, paginación explícita).
  Las recepcionistas ya la usan: nada de re-aprender.
- MEJOR: pulido y consistencia. Espaciados y alineaciones uniformes, jerarquía tipográfica clara, botones/inputs/
  tablas/badges/drawers/modales con un solo estilo, estados vacíos/carga/error coherentes, foco visible y contraste
  WCAG AA, textos de UI claros en español, responsive razonable para los PCs de recepción.

Usuarios: 5 cuentas internas (Jean admin, Andrea dueña con rol recepcion, recepcion1/2/3 por PC). Uso diario en
recepción de una clínica veterinaria en Barranquilla.

Restricciones duras:
- CERO cambios funcionales: no tocar src/mappers, src/services, src/schemas, rutas API, lógica fiscal, textos que
  vienen de la DIAN/Siigo, ni validaciones. Si un cambio visual exige tocar lógica, se para y se pregunta.
- Tests verdes sin debilitarlos (hay tests de componentes: ConsultationQueue, InvoiceHistory, QuickEditDrawer, etc.).
- CSP en modo bloqueo (vercel.json): nada de CDNs, fuentes o scripts externos. Fuentes solo autoalojadas (next/font
  sirve desde el propio dominio).
- Stack actual: Next.js 16, React 19, Tailwind 3.4, lucide-react. Sin librerías de UI nuevas salvo justificación fuerte.
- Merge a main = producción, solo con «mergea» de Jean.

Entregable de esta sesión (planificación):
1. Inventario de pantallas y componentes (src/app/**, src/components/**) con capturas ANTES (Playwright; Chromium ya
   está instalado; para entrar sin producción, ver en §H la lección del E2E del login: Postgres local con TLS +
   next start).
2. Diagnóstico concreto de inconsistencias (con archivo:línea), y una propuesta de sistema visual: tokens en
   tailwind.config.ts (colores del spec, espaciado, radios, sombras, tipografía) y componentes base reutilizables.
3. Desglose en §15 de docs/AUDIT_REPORT.md como T14: microtareas pequeñas (tokens → componentes base → una pantalla
   por microtarea: login, cola de consultas, drawers, historial, notas crédito, ajustes), cada una con Modelo,
   archivos, aceptación (capturas antes/después + gates) y commit. Preguntar a Jean lo que sea de gusto antes de
   ejecutar.
```
