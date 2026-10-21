#!/usr/bin/env node
// UI capture of every screen/state. Re-runnable: `node capture.js [grupo ...]`
// Grupos: login cola drawer historial notas ajustes credenciales mapeo perfil ayuda otros
// Output: docs/ui/antes (override with OUT_DIR=...). Needs `next start -p 3100` running.
const L = require("./lib.cjs");
const { F, open, shot, waitText, run, err, sleep, BASE } = L;

const ROW = "48213"; // happy-path consultation
const rowBtn = (page, id) => page.locator("tr", { hasText: id }).getByRole("button", { name: "Facturar" });


/** T16: bajo 1024 px XML, «Preguntar a la DIAN» y «Anular» están en el menú «⋯ Más acciones» de la fila. */
async function rowAction(page, doc, name) {
  const row = page.locator("tr", { hasText: doc });
  const inline = row.getByRole("button", { name, exact: true });
  if (await inline.isVisible()) return inline.click();
  await row.getByRole("button", { name: "Más acciones" }).click();
  await page.getByRole("menuitem", { name }).click();
}

async function gotoQueue(page, wait = "48213") {
  await page.goto(BASE + "/");
  if (wait) await waitText(page, wait);
  await sleep(800);
}
async function openDrawer(page, id = ROW) {
  // The row may sit on another filter segment.
  if (!(await page.locator("tr", { hasText: id }).count())) await page.getByRole("radio", { name: /Todas/ }).click();
  await rowBtn(page, id).click();
  await waitText(page, `Facturar consulta #${id}`);
  await sleep(900);
}
async function emit(page) {
  await page.getByRole("button", { name: /Emitir factura de/ }).click();
}
async function choosePayment(page, method = "Efectivo") {
  const sel = page.locator("aside select", { has: page.locator("option", { hasText: "Elija la forma de pago" }) });
  await sel.selectOption(method, { timeout: 3000 }).catch(() => console.log("   (sin opción de pago " + method + ")"));
  await sleep(200);
}

// ============================================================================ LOGIN
async function groupLogin() {
  await run("login vacío", async () => {
    const { page, ctx } = await open(null);
    await page.goto(BASE + "/login");
    await waitText(page, "Acceso restringido");
    await shot(page, "01-login", "vacio", { pantalla: "Login", estado: "Formulario vacío", como: "Navegación a /login sin sesión" }, { hd: true });
    await page.keyboard.press("Enter");
    await page.locator("input[type=password]").focus();
    await page.keyboard.press("Enter");
    await sleep(800);
    await shot(page, "01-login", "validacion-campos", { pantalla: "Login", estado: "Validación de campos vacíos", como: "Enviar el formulario sin datos" });
    await ctx.close();
  });
  await run("login credenciales incorrectas", async () => {
    const { page, ctx } = await open(null);
    await page.goto(BASE + "/login");
    await page.fill("input[type=email]", "no.existe.prueba@ejemplo.co");
    await page.fill("input[type=password]", "Clave-Equivocada-1");
    await page.keyboard.press("Enter");
    await sleep(2500);
    await shot(page, "01-login", "credenciales-incorrectas", { pantalla: "Login", estado: "Credenciales incorrectas", como: "Correo ficticio inexistente + clave errónea contra el servidor real" });
    await ctx.close();
  });
  await run("login cerró sesión", async () => {
    const { page, ctx } = await open(null);
    await page.goto(BASE + "/login?motivo=salida");
    await sleep(600);
    await shot(page, "01-login", "cerro-sesion", { pantalla: "Login", estado: "Aviso «Cerró sesión» (L-06)", como: "Navegación a /login?motivo=salida (lo que hace logoutAction)" });
    await ctx.close();
  });
  await run("login sin conexión", async () => {
    const { page, ctx } = await open(null);
    await page.goto(BASE + "/login");
    await page.fill("input[type=email]", "recepcion.prueba@ejemplo.co");
    await page.fill("input[type=password]", "Prueba-UI-2026!");
    await ctx.setOffline(true);
    await page.keyboard.press("Enter");
    await sleep(1500);
    await shot(page, "01-login", "sin-conexion", { pantalla: "Login", estado: "Sin conexión al entrar (L-05)", como: "Contexto del navegador sin red + Enter" });
    await ctx.close();
  });
  await run("login bloqueo", async () => {
    const { page, ctx } = await open(null);
    await page.goto(BASE + "/login");
    const email = `bloqueo.${Date.now()}@ejemplo.co`;
    for (let i = 0; i < 6; i++) {
      await page.fill("input[type=email]", email);
      await page.fill("input[type=password]", `Clave-Equivocada-${i}`);
      await page.keyboard.press("Enter");
      await sleep(1800);
    }
    await shot(page, "01-login", "bloqueo-intentos", { pantalla: "Login", estado: "Bloqueo por intentos fallidos", como: "6 intentos fallidos seguidos con un correo ficticio (límite real: 5 en 15 min)" });
    await ctx.close();
  });
  await run("login usuario con cambio obligatorio", async () => {
    const { page, ctx } = await open(null);
    await page.goto(BASE + "/login");
    await page.fill("input[type=email]", L.USERS.nueva);
    await page.fill("input[type=password]", L.PASSWORD);
    await page.keyboard.press("Enter");
    await waitText(page, "Cree su contraseña"); // la URL puede quedarse en «/» (redirige el proxy en el fetch RSC)
    await sleep(1000);
    await shot(page, "01-login", "cambio-contrasena-obligatorio", { pantalla: "Cambio de contraseña obligatorio", estado: "Redirección tras login de usuario nuevo", como: "Login real de nueva.prueba (must_change_password) → /settings/password" }, { hd: true });
    // Validation errors (client-side, nothing is submitted to the server)
    const pw = page.locator("input[type=password]");
    await pw.nth(0).fill(L.PASSWORD);
    await pw.nth(1).fill("corta");
    await pw.nth(2).fill("distinta");
    await page.getByRole("button").filter({ hasText: /contraseña|Guardar|Cambiar/i }).last().click();
    await sleep(800);
    await shot(page, "01-login", "cambio-contrasena-errores", { pantalla: "Cambio de contraseña obligatorio", estado: "Errores de validación", como: "Clave nueva corta + confirmación distinta (validación del cliente, no se envía)" });
    await pw.nth(0).fill("Clave-Actual-Equivocada-1");
    await pw.nth(1).fill("Nueva-Clave-Prueba-2026!");
    await pw.nth(2).fill("Nueva-Clave-Prueba-2026!");
    await page.getByRole("button").filter({ hasText: /contraseña|Guardar|Cambiar/i }).last().click();
    await sleep(2500);
    await shot(page, "01-login", "cambio-contrasena-actual-incorrecta", { pantalla: "Cambio de contraseña obligatorio", estado: "Contraseña actual incorrecta (error del servidor)", como: "Clave actual errónea enviada al server action real" });
    // Navigating elsewhere while forced: should bounce back
    await page.goto(BASE + "/");
    await sleep(1500);
    await shot(page, "01-login", "cambio-obligatorio-intenta-panel", { pantalla: "Cambio de contraseña obligatorio", estado: "Intento de ir al panel sin cambiar la clave", como: "Navegar a / con sesión mcp → el proxy redirige" });
    await ctx.close();
  });
}

// ============================================================================ COLA
async function groupCola() {
  await run("cola cargando", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/consultations": () => ({ json: F.queueBody(), delay: 25000 }) } });
    await page.goto(BASE + "/");
    await waitText(page, "Cargando consultas");
    await sleep(600);
    await shot(page, "02-cola", "cargando", { pantalla: "Cola de Consultas", estado: "Carga inicial", como: "GET /api/consultations retrasado 25 s, sin caché local" });
    await ctx.close();
  });
  await run("cola feliz + filtros", async () => {
    const { page, ctx } = await open("admin");
    await gotoQueue(page);
    await shot(page, "02-cola", "lista-por-facturar", { pantalla: "Cola de Consultas", estado: "Lista con datos (filtro «Por facturar»)", como: "Fixture de 33 consultas (24 finalizadas, 6 en curso, 3 facturadas ocultas) con todos los estados de cola" }, { hd: true });
    const ov = await L.pageOverflow(page);
    if (ov.v || ov.h) console.log("   ! desbordamiento de página", ov);
    await page.getByRole("radio", { name: /Sin finalizar en Provet/ }).click();
    await sleep(500);
    await shot(page, "02-cola", "filtro-en-curso", { pantalla: "Cola de Consultas", estado: "Filtro «En curso en Provet»", como: "Clic en el segmento" });
    await page.getByRole("radio", { name: /Todas/ }).click();
    await sleep(500);
    await shot(page, "02-cola", "filtro-todas", { pantalla: "Cola de Consultas", estado: "Filtro «Todas»", como: "Clic en el segmento" });
    await page.getByRole("radio", { name: /Por facturar/ }).click();
    await page.getByRole("button", { name: /Filas|15/ }).first().isVisible().catch(() => {});
    // Foco visible con teclado (14.1): Tab hasta el buscador y hasta un botón de fila
    await page.getByPlaceholder("Cliente, paciente o n.º de consulta").focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await sleep(200);
    await shot(page, "02-cola", "foco-buscador", { pantalla: "Cola de Consultas", estado: "Foco de teclado en el buscador (anillo clinical-blue)", como: "focus() + Tab/Shift+Tab" });
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await sleep(200);
    await shot(page, "02-cola", "foco-tab-controles", { pantalla: "Cola de Consultas", estado: "Foco de teclado recorriendo los controles con Tab", como: "Tab desde el buscador" });
    // Page 2
    const next = page.getByRole("button", { name: /siguiente|Siguiente|›|>/ }).last();
    if (await next.isEnabled().catch(() => false)) { await next.click(); await sleep(400); }
    await shot(page, "02-cola", "pagina-2", { pantalla: "Cola de Consultas", estado: "Segunda página de «Por facturar»", como: "Clic en la flecha de paginación" });
    await page.getByPlaceholder("Cliente, paciente o n.º de consulta").fill("zzzz-no-existe");
    await sleep(500);
    await shot(page, "02-cola", "busqueda-sin-resultados", { pantalla: "Cola de Consultas", estado: "Búsqueda sin resultados", como: "Texto «zzzz-no-existe» en el buscador" });
    await page.getByPlaceholder("Cliente, paciente o n.º de consulta").fill("");
    // Hover a disabled «Facturar» to show the tooltip-only explanation
    await page.locator("tr", { hasText: "48215" }).getByRole("button", { name: "Facturar" }).hover({ force: true });
    await sleep(1500);
    await shot(page, "02-cola", "boton-deshabilitado-hover", { pantalla: "Cola de Consultas", estado: "«Facturar» deshabilitado (solo explicado con title)", como: "Hover sobre la fila emitiéndose en otro puesto" });
    // Manual refresh toast
    await page.getByRole("button", { name: /Actualizar desde Provet/ }).click();
    await sleep(1200);
    await shot(page, "02-cola", "refresco-toast", { pantalla: "Cola de Consultas", estado: "Toast tras «Refrescar Atenciones»", como: "Clic en Refrescar (respuesta fixture)" });
    await ctx.close();
  });
  await run("cola vacía por facturar", async () => {
    const rows = F.ROWS.filter((r) => r.provetStatus === "pending");
    const { page, ctx } = await open("admin", { api: { "GET /api/consultations": () => ({ json: F.queueBody(rows) }) } });
    await gotoQueue(page, "No hay consultas por facturar");
    await shot(page, "02-cola", "vacia-por-facturar", { pantalla: "Cola de Consultas", estado: "«Por facturar» vacío (solo hay en curso)", como: "Fixture solo con consultas no finalizadas en Provet" });
    await ctx.close();
  });
  await run("cola vacía total", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/consultations": () => ({ json: F.queueBody([], { provetConsultations: 0 }) }) } });
    await gotoQueue(page, "Provet no devolvió");
    await shot(page, "02-cola", "vacia-provet-sin-datos", { pantalla: "Cola de Consultas", estado: "Provet no devolvió consultas", como: "rows=[] y meta.provetConsultations=0" });
    await ctx.close();
  });
  await run("cola provet caído real", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/consultations": "continue" } });
    await gotoQueue(page, null);
    await sleep(6000);
    await shot(page, "02-cola", "provet-caido-real", { pantalla: "Cola de Consultas", estado: "Provet caído (error real del servidor)", como: "Sin interceptar /api/consultations: el servidor real responde con Provet inalcanzable" });
    await ctx.close();
  });
  await run("cola 429", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/consultations": () => ({ status: 502, json: { error: { code: "requests_limit", message: "Provet /consultation/ falló (HTTP 429)." }, rows: [], count: 0 } }) } });
    await gotoQueue(page, null);
    await sleep(2000);
    await shot(page, "02-cola", "provet-429", { pantalla: "Cola de Consultas", estado: "Provet limita peticiones (429)", como: "502 con el cuerpo real que produce el route ante un 429 de Provet" });
    await ctx.close();
  });
  await run("cola time budget", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/consultations": () => ({ status: 503, json: { error: { code: "queue_time_budget_exhausted", message: "Provet tardó demasiado en responder. Reintente en un momento." }, rows: [], count: 0 } }) } });
    await gotoQueue(page, null);
    await sleep(2000);
    await shot(page, "02-cola", "provet-tiempo-agotado", { pantalla: "Cola de Consultas", estado: "Provet lento (503 queue_time_budget_exhausted)", como: "503 interceptado" });
    await ctx.close();
  });
  await run("cola sesión expirada", async () => {
    const { page, ctx } = await open("admin", { api: Object.fromEntries(["GET /api/consultations", "GET /api/queue-state", "GET /api/emission-mode", "GET /api/catalog-mapping", "GET /api/invoice-history", "GET /api/credit-note-queue"].map((k) => [k, () => err(401, "unauthorized", "Sesión requerida.")])) });
    await gotoQueue(page, null);
    await sleep(2500);
    await shot(page, "02-cola", "sesion-expirada-401", { pantalla: "Cola de Consultas", estado: "Sesión expirada (401 en todas las API)", como: "Todas las llamadas /api/* responden 401 «Sesión requerida.»" });
    await ctx.close();
  });
  await run("cola sin conexión", async () => {
    const abort = () => ({ abort: true });
    const { page, ctx } = await open("admin", { api: Object.fromEntries(["GET /api/consultations", "GET /api/queue-state", "GET /api/emission-mode", "GET /api/catalog-mapping", "GET /api/invoice-history", "GET /api/credit-note-queue"].map((k) => [k, abort])) });
    await gotoQueue(page, null);
    await sleep(2500);
    await shot(page, "02-cola", "sin-conexion", { pantalla: "Cola de Consultas", estado: "Sin conexión (fetch abortado)", como: "route.abort() en todas las API de la pantalla" });
    await ctx.close();
  });
  await run("cola estado no verificado", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/consultations": () => ({ json: F.queueBody(F.ROWS.map((r) => ({ ...r, queueState: null })), { queueState: "unavailable" }) }) } });
    await gotoQueue(page);
    await shot(page, "02-cola", "estado-no-verificado", { pantalla: "Cola de Consultas", estado: "Estado de facturación no verificable (BD de claims caída)", como: "meta.queueState=\"unavailable\" y queueState=null en cada fila" });
    await ctx.close();
  });
  await run("cola error de render", async () => {
    const rows = F.ROWS.map((r, i) => (i === 0 ? { ...r, createdAt: "fecha-invalida" } : r));
    const { page, ctx } = await open("admin", { api: { "GET /api/consultations": () => ({ json: F.queueBody(rows) }) } });
    await page.goto(BASE + "/");
    await sleep(4000);
    await shot(page, "12-error", "pagina-error", { pantalla: "Página de error (error.tsx)", estado: "Error no controlado al renderizar", como: "Una fila con createdAt inválido hace lanzar RangeError a formatDate" }, { hd: true });
    await ctx.close();
  });
}

// ============================================================================ DRAWER
async function groupDrawer() {
  await run("drawer feliz", async () => {
    const { page, ctx } = await open("admin");
    await gotoQueue(page);
    await openDrawer(page);
    await shot(page, "03-drawer", "abierto", { pantalla: "Edición rápida (QuickEditDrawer)", estado: "Abierto, datos completos, sin medio de pago elegido", como: "Clic en «Facturar» de la consulta 48213" }, { hd: true });
    await choosePayment(page);
    await page.locator("aside").evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await sleep(300);
    await shot(page, "03-drawer", "listo-para-emitir", { pantalla: "Edición rápida", estado: "Listo para emitir (medio de pago elegido, scroll al final)", como: "Seleccionar «Efectivo» y desplazar el panel" });
    // Unbalanced amount
    await page.getByRole("button", { name: "Cambiar" }).click();
    await page.locator("aside input[type=number]").fill("80000");
    await sleep(400);
    await page.locator("aside").evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await shot(page, "03-drawer", "pago-descuadrado", { pantalla: "Edición rápida", estado: "Monto pagado no cuadra (ReconciliationBar)", como: "Editar monto pagado a 80.000 frente a 85.000" });
    await ctx.close();
  });
  await run("drawer validación", async () => {
    const { page, ctx } = await open("admin");
    await gotoQueue(page);
    await openDrawer(page, "48224");
    await shot(page, "03-drawer", "validacion-correo-nit", { pantalla: "Edición rápida", estado: "Falta correo, NIT sin dígito de verificación, sin dirección", como: "Consulta 48224 (empresa con NIT 900123456 y correo vacío)" });
    await page.locator("aside").evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await sleep(300);
    await shot(page, "03-drawer", "validacion-pie", { pantalla: "Edición rápida", estado: "Validación: parte inferior y botón deshabilitado", como: "Mismo caso, panel desplazado" });
    await ctx.close();
  });
  await run("drawer ítems sin mapear", async () => {
    const { page, ctx } = await open("admin");
    await gotoQueue(page);
    await openDrawer(page, "48223");
    await page.locator("aside").evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await sleep(300);
    await shot(page, "03-drawer", "items-sin-mapear", { pantalla: "Edición rápida", estado: "Ítem sin producto Siigo", como: "Consulta 48223 con «Ecografía abdominal» (código Provet 1999 sin mapeo)" });
    await ctx.close();
  });
  await run("drawer descuadre/nota crédito", async () => {
    const { page, ctx } = await open("admin");
    await gotoQueue(page);
    await openDrawer(page, "48220");
    await page.locator("aside").evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await sleep(300);
    await shot(page, "03-drawer", "totales-no-cuadran", { pantalla: "Edición rápida", estado: "Totales de Provet no cuadran (C-11)", como: "Consulta 48220 con totalMismatch" });
    await page.keyboard.press("Escape");
    await sleep(400);
    await openDrawer(page, "48221");
    await page.locator("aside").evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await sleep(300);
    await shot(page, "03-drawer", "nota-credito-asociada", { pantalla: "Edición rápida", estado: "Consulta con nota crédito parcial en Provet", como: "Consulta 48221 con hasCreditNote" });
    await ctx.close();
  });
  await run("drawer bloqueo otro puesto", async () => {
    const { page, ctx } = await open("admin", { api: { "POST /api/consultations/*/editing": () => ({ json: { held: false, holder: { role: "employee", name: "Camila Ficticia", since: F.minsAgo(3), until: F.iso(Date.now() + 80000) } } }) } });
    await gotoQueue(page);
    await openDrawer(page, "48214");
    await shot(page, "03-drawer", "bloqueado-otro-puesto", { pantalla: "Edición rápida", estado: "Abierta en otro puesto (EditLockNotice)", como: "POST /editing responde held=false con holder «Camila Ficticia»" });
    await ctx.close();
  });
  await run("drawer bloqueo desconocido", async () => {
    const { page, ctx } = await open("admin", { api: { "POST /api/consultations/*/editing": () => err(503, "database_unavailable", "Base de datos no disponible") } });
    await gotoQueue(page);
    await openDrawer(page);
    await shot(page, "03-drawer", "bloqueo-no-verificable", { pantalla: "Edición rápida", estado: "No se pudo comprobar el bloqueo (503)", como: "POST /editing responde 503" });
    await ctx.close();
  });
  await run("drawer provet cambió", async () => {
    const { page, ctx, api } = await open("admin");
    await gotoQueue(page);
    await openDrawer(page);
    const changed = F.ROWS.map((r) => (r.id === ROW ? { ...r, total: 113000, items: [...r.items, { code: "1103", name: "Desparasitación interna", quantity: 1, lineTotal: 28000 }] } : r));
    api.set("GET /api/consultations", () => ({ json: F.queueBody(changed) }));
    await page.evaluate(() => { localStorage.removeItem("fact_vet.lastQueuePoll"); window.dispatchEvent(new Event("focus")); });
    await waitText(page, "Provet cambió esta consulta", 30000);
    await sleep(500);
    await shot(page, "03-drawer", "provet-cambio-datos", { pantalla: "Edición rápida", estado: "Provet cambió la consulta con el panel abierto", como: "Segunda respuesta de /api/consultations con una línea más (refresco forzado con evento focus)" });
    await ctx.close();
  });
  await run("drawer estados de fila (poll)", async () => {
    const { page, ctx, api } = await open("admin");
    await gotoQueue(page);
    await openDrawer(page);
    api.set("GET /api/queue-state", () => ({ json: { rows: [{ id: ROW, queueState: { ...F.QS.EMIT } }], meta: { queueState: "ok" } } }));
    await waitText(page, "está emitiendo esta factura", 15000);
    await sleep(300);
    await shot(page, "03-drawer", "emitiendo-otro-puesto", { pantalla: "Edición rápida", estado: "Otro puesto está emitiendo esta consulta", como: "GET /api/queue-state devuelve EN_PROCESO (emitting, Camila Ficticia)" });
    api.set("GET /api/queue-state", () => ({ json: { rows: [{ id: ROW, queueState: F.QS.FACT(2063) }], meta: { queueState: "ok" } } }));
    await waitText(page, "ya fue facturada", 15000);
    await sleep(300);
    await shot(page, "03-drawer", "facturada-otro-puesto", { pantalla: "Edición rápida", estado: "Facturada desde otro puesto", como: "GET /api/queue-state devuelve FACTURADO" });
    await ctx.close();
  });
  const modeCases = [
    ["modo-produccion", "Modo producción confirmado", {}, null],
    ["modo-sandbox", "Modo sandbox confirmado", { "GET /api/emission-mode": () => ({ json: F.EMISSION_MODE("sandbox") }) }, null],
    ["modo-sin-confirmar", "Modo sin confirmar, sin caché (bloquea)", { "GET /api/emission-mode": () => err(503, "database_unavailable", "No disponible") }, null],
    ["modo-cache-sandbox", "Modo sin confirmar, caché sandbox (bloquea)", { "GET /api/emission-mode": () => err(503, "database_unavailable", "No disponible") }, "sandbox"],
    ["modo-cache-produccion", "Modo sin confirmar, caché producción (advierte)", { "GET /api/emission-mode": () => err(503, "database_unavailable", "No disponible") }, "production"],
    ["modo-verificando", "Verificando modo (carga)", { "GET /api/emission-mode": () => ({ json: F.EMISSION_MODE("production"), delay: 30000 }) }, null],
  ];
  for (const [slug, estado, api, cached] of modeCases) {
    await run("drawer " + slug, async () => {
      const extra = cached ? { "fact_vet.credentialsConfig": JSON.stringify(F.EMISSION_MODE(cached)) } : {};
      const { page, ctx } = await open("admin", { api, storage: { catalogs: true, extra } });
      await gotoQueue(page);
      if (["modo-produccion", "modo-sandbox", "modo-sin-confirmar", "modo-verificando"].includes(slug)) {
        await shot(page, "02-cola", `etiqueta-${slug}`, { pantalla: "Cola de Consultas (barra superior)", estado: `Etiqueta de modo: ${estado}`, como: `GET /api/emission-mode interceptado` });
      }
      await openDrawer(page);
      if (slug !== "modo-verificando") await choosePayment(page);
      await page.locator("aside").evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await sleep(500);
      await shot(page, "03-drawer", slug, { pantalla: "Edición rápida + etiqueta de modo en la barra", estado, como: `GET /api/emission-mode interceptado${cached ? ` + caché local «${cached}»` : ""}` });
      await ctx.close();
    });
  }
  const emissions = [
    ["emitiendo", "Emitiendo (overlay de espera)", () => ({ json: {}, delay: 60000 }), 1500],
    ["error-dian-rechazo", "DIAN rechaza la factura", () => ({ json: { id: F.guid(2064), number: 2064, name: "FV-1-2064", stamp: { status: "Rejected", cufe: F.cufe(2064), observations: "Regla FAJ43b: nombre del adquiriente no coincide con el RUT" }, history: { persisted: true } } }), 2500],
    ["error-siigo-caido-reintentando", "Siigo caído: reintentos automáticos", () => err(503, "service_unavailable", "Siigo no respondió (HTTP 503) al crear la factura."), 4000],
    ["error-conflicto-409", "Conflicto de claim (409, otro puesto)", () => err(409, "consultation_already_claimed", "Esta consulta ya tiene una emisión en curso desde otro dispositivo. No se emitió una segunda factura."), 2500],
    ["error-respuesta-perdida", "Respuesta perdida (resultado desconocido)", () => ({ abort: true }), 2500],
    ["error-siigo-429", "Siigo limita peticiones (429)", () => err(429, "requests_limit", "Siigo respondió 429 Too Many Requests."), 2500],
    ["error-no-verificada", "Emisión sin verificar (502 emission_unverified)", () => err(502, "emission_unverified", "Siigo no confirmó la creación de la factura. No sabemos si la factura se creó. No la vuelva a emitir: la cola mostrará el resultado en unos segundos."), 2500],
    ["error-autenticacion-siigo", "Autenticación con Siigo falló", () => err(502, "auth_failed", "Error de autenticacion con Siigo."), 2500],
    ["error-datos-invalidos", "Error de validación de Siigo (invalid_identification)", () => err(400, "invalid_identification", "Siigo: identification: The identification is invalid for the selected id_type"), 2500],
    ["error-generico-500", "Error 500 sin código conocido", () => err(500, "default", "TypeError: Cannot read properties of undefined (reading 'stamp')"), 2500],
    ["exito-toast", "Factura emitida: toast de éxito", null, 2200],
  ];
  for (const [slug, estado, handler, wait] of emissions) {
    await run("drawer " + slug, async () => {
      const api = handler ? { "POST /api/invoices": handler } : {};
      const { page, ctx } = await open("admin", { api });
      await gotoQueue(page);
      await openDrawer(page);
      await choosePayment(page);
      await emit(page);
      await sleep(wait);
      if (slug !== "exito-toast" && slug !== "emitiendo") await page.locator("aside").evaluate((el) => el.scrollTo(0, el.scrollHeight)).catch(() => {});
      await sleep(300);
      await shot(page, "03-drawer", slug, { pantalla: "Edición rápida", estado, como: handler ? "POST /api/invoices interceptado (ver capture.js)" : "POST /api/invoices responde Accepted" });
      if (slug === "error-siigo-caido-reintentando") {
        await sleep(36000);
        await page.locator("aside").evaluate((el) => el.scrollTo(0, el.scrollHeight)).catch(() => {});
        await shot(page, "03-drawer", "error-siigo-caido-final", { pantalla: "Edición rápida", estado: "Siigo caído: mensaje final tras 5 reintentos", como: "503 service_unavailable en todos los intentos" });
        await page.keyboard.press("Escape");
        await sleep(500);
        await shot(page, "03-drawer", "error-siigo-caido-cola", { pantalla: "Cola de Consultas", estado: "Cola tras cerrar el panel con el error de Siigo caído (el aviso desaparece)", como: "Escape tras el error de Siigo caído" });
      }
      if (slug === "error-respuesta-perdida") {
        await page.keyboard.press("Escape");
        await sleep(500);
        await openDrawer(page);
        await page.locator("aside").evaluate((el) => el.scrollTo(0, el.scrollHeight)).catch(() => {});
        await shot(page, "03-drawer", "respuesta-perdida-reabierto", { pantalla: "Edición rápida", estado: "Reabierto tras respuesta perdida (emisión retenida)", como: "Cerrar y volver a abrir la misma consulta" });
      }
      await ctx.close();
    });
  }
}

// ============================================================================ HISTORIAL
async function gotoHistory(page) {
  await page.goto(BASE + "/");
  await sleep(1200);
  await page.getByRole("tab", { name: /Historial de facturas/ }).click();
  await sleep(1200);
}
async function groupHistorial() {
  await run("historial cargando", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/invoice-history": () => ({ json: {}, delay: 30000 }) } });
    await gotoHistory(page);
    await shot(page, "04-historial", "cargando", { pantalla: "Historial de Facturas", estado: "Cargando", como: "GET /api/invoice-history retrasado 30 s" });
    await ctx.close();
  });
  await run("historial lista + acciones", async () => {
    const { page, ctx } = await open("admin");
    await gotoHistory(page);
    await waitText(page, "FV-1-2061");
    await shot(page, "04-historial", "lista", { pantalla: "Historial de Facturas", estado: "Lista con aceptadas, borradores, rechazada, anuladas y notas crédito", como: "Fixture de 14 documentos" }, { hd: true });
    await page.getByRole("button", { name: "Ocultar motivo" }).first().waitFor();
    await sleep(400);
    await shot(page, "04-historial", "detalle-rechazo", { pantalla: "Historial de Facturas", estado: "Detalle del rechazo DIAN desplegado", como: "El motivo del rechazo se abre solo bajo la fila (H-05)" });
    for (const [label, slug] of [["Aceptados", "filtro-aceptadas"], ["Esperando respuesta", "filtro-borradores"], ["Rechazados", "filtro-rechazadas"], ["Anulados", "filtro-anuladas"]]) {
      await page.getByRole("radio", { name: label, exact: true }).click();
      await sleep(900);
      await shot(page, "04-historial", slug, { pantalla: "Historial de Facturas", estado: `Filtro «${label}»`, como: "Clic en el filtro (filtrado por el fixture del servidor)" });
    }
    await page.getByRole("radio", { name: "Todos", exact: true }).click();
    await page.getByPlaceholder("Cliente, documento de identidad o número").fill("zzzz");
    await sleep(1200);
    await shot(page, "04-historial", "busqueda-sin-resultados", { pantalla: "Historial de Facturas", estado: "Búsqueda sin resultados", como: "Texto «zzzz»" });
    await page.getByPlaceholder("Cliente, documento de identidad o número").fill("");
    await sleep(1200);
    await page.getByRole("button", { name: "Ver lo que se envió" }).first().click();
    await sleep(600);
    await shot(page, "04-historial", "snapshot-drawer", { pantalla: "Datos enviados (InvoiceSnapshotDrawer)", estado: "Abierto", como: "Clic en el ojo de la primera factura" });
    await page.keyboard.press("Escape");
    await page.mouse.click(50, 400);
    await sleep(500);
    await rowAction(page, "FV-1-2060", "Preguntar a la DIAN");
    await sleep(1200);
    await shot(page, "04-historial", "consulta-dian-toast", { pantalla: "Historial de Facturas", estado: "Consulta DIAN: aceptada (toast)", como: "POST /api/invoices/{id}/dian-status → outcome accepted" });
    await page.locator("tr", { hasText: "FV-1-2061" }).getByRole("button", { name: "Descargar PDF" }).click();
    await sleep(1200);
    await shot(page, "04-historial", "descarga-pdf-toast", { pantalla: "Historial de Facturas", estado: "Descarga de PDF (toast)", como: "GET /api/invoices/{id}/pdf con PDF ficticio" });
    await ctx.close();
  });
  await run("historial dian throttled", async () => {
    const { page, ctx } = await open("admin", { api: { "POST /api/invoices/*/dian-status": () => ({ json: { result: "throttled", entry: null } }) } });
    await gotoHistory(page);
    await waitText(page, "FV-1-2061");
    await rowAction(page, "FV-1-2059", "Preguntar a la DIAN");
    await sleep(1000);
    await shot(page, "04-historial", "consulta-dian-limitada", { pantalla: "Historial de Facturas", estado: "Consulta DIAN repetida antes de 1 min", como: "dian-status responde result=throttled" });
    await ctx.close();
  });
  await run("historial vacío", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/invoice-history": (r, url) => ({ json: F.historyPage(url, []) }) } });
    await gotoHistory(page);
    await shot(page, "04-historial", "vacio", { pantalla: "Historial de Facturas", estado: "Sin facturas", como: "Página vacía (total 0)" });
    await ctx.close();
  });
  await run("historial error", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/invoice-history": () => err(500, "database_unavailable", "No se pudo leer el historial.") } });
    await gotoHistory(page);
    await shot(page, "04-historial", "error", { pantalla: "Historial de Facturas", estado: "Error al cargar", como: "GET /api/invoice-history 500" });
    await ctx.close();
  });
  await run("anular factura", async () => {
    const { page, ctx, api } = await open("admin", { api: { "POST /api/credit-notes": () => ({ json: {}, delay: 60000 }) } });
    await gotoHistory(page);
    await waitText(page, "FV-1-2061");
    await rowAction(page, "FV-1-2061", "Anular factura");
    await sleep(600);
    await shot(page, "04-historial", "anular-modal", { pantalla: "Anular factura (CreditNoteModal)", estado: "Abierto", como: "Clic en el ícono de anular de FV-1-2061" });
    await page.locator("#annul-reason").selectOption("duplicate_invoice");
    await page.getByRole("alertdialog").getByRole("button", { name: "Anular factura", exact: true }).click();
    await sleep(1200);
    await shot(page, "04-historial", "anular-enviando", { pantalla: "Anular factura", estado: "Confirmado, anulando…", como: "POST /api/credit-notes retrasado 60 s" });
    await ctx.close();
  });
  for (const [slug, estado, handler] of [
    ["anular-error", "Error de Siigo al anular", () => err(502, "credit_note_source_unavailable", "Siigo GET /v1/invoices/… respondió 500")],
    ["anular-error-409", "Conflicto 409 al anular (otro puesto)", () => err(409, "annulment_not_allowed", "Esta factura ya tiene una anulación en curso desde otro dispositivo.")],
    ["anular-respuesta-perdida", "Respuesta perdida al anular", () => ({ abort: true })],
    ["anular-exito", "Nota crédito generada (toast)", null],
  ]) {
    await run(slug, async () => {
      const { page, ctx } = await open("admin", { api: handler ? { "POST /api/credit-notes": handler } : {} });
      await gotoHistory(page);
      await waitText(page, "FV-1-2061");
      await rowAction(page, "FV-1-2061", "Anular factura");
      await sleep(500);
      await page.locator("#annul-reason").selectOption("billing_error");
      await page.getByRole("alertdialog").getByRole("button", { name: "Anular factura", exact: true }).click();
      await sleep(2500);
      await shot(page, "04-historial", slug, { pantalla: "Anular factura", estado, como: "POST /api/credit-notes interceptado" });
      await ctx.close();
    });
  }
}

// ============================================================================ NOTAS CRÉDITO
async function gotoCn(page) {
  await page.goto(BASE + "/");
  await sleep(1200);
  await page.getByRole("tab", { name: /Notas crédito/ }).click();
  await sleep(1000);
}
async function groupNotas() {
  await run("nc lista", async () => {
    const { page, ctx } = await open("admin");
    await gotoCn(page);
    await waitText(page, "Devolución #7731");
    await shot(page, "05-notas-credito", "lista-con-vencidas", { pantalla: "Notas crédito pendientes", estado: "Lista con vencidas, listas, sin factura, inciertas", como: "Fixture de 5 notas crédito de Provet" }, { hd: true });
    await page.getByRole("button", { name: "Emitir nota crédito" }).first().click();
    await sleep(600);
    await shot(page, "05-notas-credito", "drawer-parcial", { pantalla: "Nota crédito parcial (PartialCreditNoteDrawer)", estado: "Abierto", como: "Clic en «Emitir nota crédito» de NC Provet #7731" });
    await page.locator("#nc-reason").click().catch(() => {});
    await sleep(300);
    await page.keyboard.press("Escape").catch(() => {});
    await ctx.close();
  });
  for (const [slug, estado, api] of [
    ["drawer-parcial-sin-factura-original", "Validación: factura original no está en el historial", { "GET /api/invoice-history/*": () => err(404, "not_found", "No existe") }],
    ["drawer-parcial-error-409", "Error 409 al emitir (ya reclamada)", { "POST /api/partial-credit-notes": () => err(409, "credit_note_already_claimed", "Esta nota crédito ya tiene una emisión en curso desde otro dispositivo.") }],
    ["drawer-parcial-error-502", "Respuesta 502 sin cuerpo (resultado desconocido)", { "POST /api/partial-credit-notes": () => ({ status: 502, raw: "<html>Bad Gateway</html>", contentType: "text/html" }) }],
    ["drawer-parcial-emitiendo", "Emitiendo…", { "POST /api/partial-credit-notes": () => ({ json: {}, delay: 60000 }) }],
    ["drawer-parcial-exito", "Emitida (toast)", {}],
  ]) {
    await run("nc " + slug, async () => {
      const { page, ctx } = await open("admin", { api });
      await gotoCn(page);
      await waitText(page, "Devolución #7731");
      await page.getByRole("button", { name: "Emitir nota crédito" }).first().click();
      await sleep(500);
      await page.locator("#nc-obs").fill("Devolución parcial acordada con el cliente (prueba).");
      await page.getByRole("alertdialog").getByRole("button", { name: /^Emitir nota crédito de/ }).click();
      await sleep(2500);
      await shot(page, "05-notas-credito", slug, { pantalla: "Nota crédito parcial", estado, como: "Interceptación de /api/invoice-history/{id} o /api/partial-credit-notes" });
      await ctx.close();
    });
  }
  await run("nc vacía", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/credit-note-queue": () => ({ json: { items: [], meta: { alertBusinessDays: 3, overdue: 0 } } }) } });
    await gotoCn(page);
    await shot(page, "05-notas-credito", "vacia", { pantalla: "Notas crédito pendientes", estado: "Sin pendientes", como: "items=[]" });
    await ctx.close();
  });
  await run("nc error", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/credit-note-queue": () => err(502, "requests_limit", "Provet /invoice/ falló (HTTP 429).") } });
    await gotoCn(page);
    await shot(page, "05-notas-credito", "error", { pantalla: "Notas crédito pendientes", estado: "Error al cargar", como: "502 con mensaje real de Provet 429" });
    await page.getByRole("tab", { name: /Cola de consultas/ }).click();
    await sleep(500);
    await shot(page, "05-notas-credito", "error-badge-en-cola", { pantalla: "Cola de Consultas", estado: "Badge «sin datos» en la pestaña Notas crédito", como: "Mismo error, vista desde la cola" });
    await ctx.close();
  });
  await run("nc cargando", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/credit-note-queue": () => ({ json: F.CN_QUEUE, delay: 30000 }) } });
    await gotoCn(page);
    await shot(page, "05-notas-credito", "cargando", { pantalla: "Notas crédito pendientes", estado: "Cargando", como: "Respuesta retrasada 30 s" });
    await ctx.close();
  });
}

// ============================================================================ AJUSTES
const PANELS = [
  ["Estado DIAN", "panel-estado-dian"],
  ["Emisiones bloqueadas", "panel-emisiones-bloqueadas"],
  ["Reparar historial", "panel-reparar-historial"],
  ["Facturas revertidas en Provet y vigentes aquí", "panel-anulaciones"],
  ["Pendientes antiguos", "panel-pendientes-antiguos"],
  ["Auditoría", "panel-auditoria"],
];
async function scrollToHeading(page, text) {
  const h = page.getByRole("heading", { name: text, exact: true }).first();
  await h.evaluate((el) => el.closest("section").scrollIntoView({ block: "start" }));
  await sleep(400);
}
async function clickBuscar(page, heading) {
  const sec = page.locator("section", { has: page.getByRole("heading", { name: heading, exact: true }) });
  await sec.getByRole("button", { name: /Buscar/ }).first().click();
  await sleep(1200);
}
async function groupAjustes() {
  await run("ajustes admin datos", async () => {
    const { page, ctx } = await open("admin");
    await page.goto(BASE + "/settings");
    await waitText(page, "Conexiones");
    await sleep(1500);
    await shot(page, "06-ajustes", "admin-inicio", { pantalla: "Configuración (admin)", estado: "Semáforo con servicios online/degradado/caído", como: "GET /api/health interceptado" }, { hd: true });
    const ov = await L.pageOverflow(page);
    if (ov.v || ov.h) console.log("   ! desbordamiento de página", ov);
    for (const h of ["Reparar historial", "Pendientes antiguos", "Auditoría"]) await clickBuscar(page, h);
    for (const [h, slug] of PANELS) {
      await scrollToHeading(page, h);
      await shot(page, "06-ajustes", `${slug}-datos`, { pantalla: `Configuración › ${h}`, estado: "Con datos", como: "Fixture del endpoint del panel (y «Buscar» en los paneles bajo demanda)" });
    }
    // Claim release confirmation
    await scrollToHeading(page, "Emisiones bloqueadas");
    await page.getByRole("button", { name: "Desbloquear" }).first().click();
    await sleep(400);
    await shot(page, "06-ajustes", "panel-emisiones-confirmar-desbloqueo", { pantalla: "Configuración › Emisiones bloqueadas", estado: "Confirmación de desbloqueo", como: "Clic en «Desbloquear» de la consulta 48177" });
    // T14 14.18a: el botón rojo no se habilita hasta marcar la casilla «Ya verifiqué en Siigo Nube…»
    await page.getByRole("checkbox", { name: /Ya verifiqué en Siigo Nube/ }).first().check();
    await sleep(200);
    await shot(page, "06-ajustes", "panel-emisiones-confirmar-desbloqueo-marcada", { pantalla: "Configuración › Emisiones bloqueadas", estado: "Confirmación con la casilla marcada (botón rojo habilitado)", como: "Marcar «Ya verifiqué en Siigo Nube…»" });
    await page.getByRole("button", { name: /^Desbloquear consulta #/ }).first().click();
    await sleep(1200);
    await scrollToHeading(page, "Emisiones bloqueadas");
    await shot(page, "06-ajustes", "panel-emisiones-desbloqueado", { pantalla: "Configuración › Emisiones bloqueadas", estado: "Desbloqueo hecho (banner)", como: "DELETE /api/invoice-claims 200" });
    await page.getByRole("button", { name: /Revisar ahora en Siigo/ }).click();
    await sleep(1500);
    await scrollToHeading(page, "Emisiones bloqueadas");
    await shot(page, "06-ajustes", "panel-emisiones-reconciliado", { pantalla: "Configuración › Emisiones bloqueadas", estado: "Resultado de «Revisar ahora en Siigo»", como: "POST /api/claims/reconcile 200" });
    // Credit-note claim confirmation (section inside the claims panel)
    const nc = page.getByRole("button", { name: "Desbloquear" });
    if ((await nc.count()) > 0) {
      await nc.last().scrollIntoViewIfNeeded();
      await nc.last().click();
      await sleep(400);
      await shot(page, "06-ajustes", "panel-nc-confirmar-desbloqueo", { pantalla: "Configuración › Emisiones bloqueadas (notas crédito)", estado: "Confirmación de desbloqueo de NC", como: "Clic en «Desbloquear» de la NC Provet #7729" });
    }
    // History repair action
    await scrollToHeading(page, "Reparar historial");
    const rep = page.getByRole("button", { name: "Agregar al historial" });
    if ((await rep.count()) > 0) {
      await rep.first().click();
      await sleep(1200);
      await shot(page, "06-ajustes", "panel-reparar-hecho", { pantalla: "Configuración › Reparar historial", estado: "Reparación realizada", como: "POST /api/invoice-history/repair → repaired" });
    }
    await ctx.close();
  });
  await run("ajustes admin vacíos", async () => {
    const empty = {
      "GET /api/invoice-claims": () => ({ json: { claims: [], count: 0, heartbeat: { status: "none" } } }),
      "GET /api/credit-note-claims": () => ({ json: { claims: [], count: 0 } }),
      "GET /api/invoice-history/repair": () => ({ json: { orphans: [], count: 0 } }),
      "GET /api/annulment-detector": () => ({ json: { candidates: [], count: 0, meta: { syncWindowDays: 30 } } }),
      "GET /api/stale-pending": () => ({ json: { stale: [], openClaims: [], count: 0, meta: { ...F.STALE.meta } } }),
      "GET /api/audit-events": () => ({ json: { events: [], count: 0, nextCursor: null } }),
      "GET /api/invoice-history": (r, url) => (url.searchParams.get("view") === "dian" ? { json: { entries: [], truncated: false, skipped: 0 } } : { json: F.historyPage(url, []) }),
    };
    const { page, ctx } = await open("admin", { api: empty });
    await page.goto(BASE + "/settings");
    await sleep(3000);
    for (const h of ["Reparar historial", "Pendientes antiguos", "Auditoría"]) await clickBuscar(page, h);
    for (const [h, slug] of PANELS) {
      await scrollToHeading(page, h);
      await shot(page, "06-ajustes", `${slug}-vacio`, { pantalla: `Configuración › ${h}`, estado: "Vacío", como: "Endpoint del panel con lista vacía" });
    }
    await ctx.close();
  });
  await run("ajustes admin errores", async () => {
    const e500 = () => err(500, "database_unavailable", "connect ECONNREFUSED 10.0.0.12:5432");
    const api = Object.fromEntries(["GET /api/invoice-claims", "GET /api/credit-note-claims", "GET /api/invoice-history/repair", "GET /api/annulment-detector", "GET /api/stale-pending", "GET /api/audit-events", "GET /api/invoice-history", "GET /api/health"].map((k) => [k, e500]));
    const { page, ctx } = await open("admin", { api });
    await page.goto(BASE + "/settings");
    await sleep(3000);
    await shot(page, "06-ajustes", "salud-error", { pantalla: "Configuración", estado: "Semáforo: error al consultar /api/health", como: "GET /api/health 500" });
    for (const h of ["Reparar historial", "Pendientes antiguos", "Auditoría"]) await clickBuscar(page, h);
    for (const [h, slug] of PANELS) {
      await scrollToHeading(page, h);
      await shot(page, "06-ajustes", `${slug}-error`, { pantalla: `Configuración › ${h}`, estado: "Error", como: "Endpoint del panel 500 con mensaje técnico" });
    }
    await ctx.close();
  });
  await run("ajustes admin sesión vencida", async () => {
    // T14 14.18a (AD-02/AD-05): 401 → «Su sesión venció»; 403 → «solo para administración»
    const k = (st) => () => ({ status: st, json: { error: { code: st === 401 ? "unauthorized" : "forbidden", message: st === 401 ? "Sesión requerida." : "Se requiere rol de administrador." } } });
    for (const [st, slug] of [[401, "sesion-vencida"], [403, "sin-permiso"]]) {
      const api = Object.fromEntries(["GET /api/invoice-claims", "GET /api/credit-note-claims", "GET /api/invoice-history", "GET /api/audit-events"].map((key) => [key, k(st)]));
      const { page, ctx } = await open("admin", { api });
      await page.goto(BASE + "/settings");
      await sleep(3000);
      for (const [h, name] of [["Estado DIAN", "panel-estado-dian"], ["Emisiones bloqueadas", "panel-emisiones-bloqueadas"]]) {
        await scrollToHeading(page, h);
        await shot(page, "06-ajustes", `${name}-${slug}`, { pantalla: `Configuración › ${h}`, estado: st === 401 ? "Sesión vencida (401)" : "Sin permiso (403)", como: `Endpoints del panel responden ${st}` });
      }
      await ctx.close();
    }
  });
  await run("ajustes salud cargando", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/health": () => ({ json: F.HEALTH, delay: 30000 }) } });
    await page.goto(BASE + "/settings");
    await sleep(1500);
    await shot(page, "06-ajustes", "salud-cargando", { pantalla: "Configuración", estado: "Semáforo cargando", como: "GET /api/health retrasado 30 s" });
    await ctx.close();
  });
  await run("ajustes salud siigo caido", async () => {
    const down = { ...F.HEALTH, overall: "offline", services: [F.HEALTH.services[0], { ...F.HEALTH.services[1], state: "offline", latencyMs: null, detail: "No se pudo contactar el servicio de autenticacion de Siigo." }, { ...F.HEALTH.services[2], state: "offline", latencyMs: null, detail: "No se pudo contactar el servicio de autenticacion de Siigo." }] };
    const { page, ctx } = await open("employee", { api: { "GET /api/health": () => ({ json: down }) } });
    await page.goto(BASE + "/settings");
    await waitText(page, "Siigo no responde");
    await sleep(500);
    await page.locator("summary", { hasText: "Detalle técnico" }).first().click();
    await shot(page, "06-ajustes", "salud-siigo-caido", { pantalla: "Ajustes (recepción)", estado: "Siigo no responde, detalle técnico abierto", como: "GET /api/health con Siigo y DIAN offline" });
    await ctx.close();
  });
  await run("ajustes salud no se pudo revisar", async () => {
    let n = 0;
    const okHealth = { ...F.HEALTH, overall: "online", services: F.HEALTH.services.map((s) => ({ ...s, state: "online", latencyMs: s.latencyMs ?? 400, detail: "Operativo" })) };
    const { page, ctx } = await open("employee", { api: { "GET /api/health": () => (n++ === 0 ? { json: okHealth } : err(500, "health_failed", "x")) } });
    await page.goto(BASE + "/settings");
    await waitText(page, "Todo funciona");
    await page.getByRole("button", { name: "Actualizar" }).click();
    await waitText(page, "No se pudo revisar las conexiones");
    await sleep(500);
    await shot(page, "06-ajustes", "salud-no-se-pudo-revisar", { pantalla: "Ajustes (recepción)", estado: "La revisión falló; se conserva la última", como: "Primer GET /api/health ok, «Actualizar» → 500" });
    await ctx.close();
  });
  await run("ajustes empleado", async () => {
    const okHealth = { ...F.HEALTH, overall: "online", services: F.HEALTH.services.map((s) => ({ ...s, state: "online", latencyMs: s.latencyMs ?? 400, detail: "Operativo" })) };
    const { page, ctx } = await open("employee", { api: { "GET /api/health": () => ({ json: okHealth }) } });
    await page.goto(BASE + "/settings");
    await waitText(page, "Todo funciona");
    await sleep(800);
    await shot(page, "06-ajustes", "empleado", { pantalla: "Ajustes (recepción)", estado: "Vista de empleado, todo funciona", como: "Sesión de recepcion.prueba; GET /api/health con los tres servicios online" }, { hd: true });
    await page.goto(BASE + "/settings/credentials");
    await sleep(1500);
    await shot(page, "06-ajustes", "empleado-intenta-credenciales", { pantalla: "Credenciales (recepción)", estado: "Empleado navega a /settings/credentials", como: "URL directa con sesión de empleado" });
    await page.goto(BASE + "/");
    await sleep(2500);
    await shot(page, "06-ajustes", "empleado-panel", { pantalla: "Cola de Consultas (recepción)", estado: "Barra de navegación de empleado", como: "Sesión de recepcion.prueba con fixture de cola" });
    await ctx.close();
  });
}

// ============================================================================ CREDENCIALES
async function groupCredenciales() {
  await run("credenciales producción", async () => {
    const { page, ctx } = await open("admin");
    await page.goto(BASE + "/settings/credentials");
    await waitText(page, "Guardar modo de emisión");
    await sleep(600);
    await shot(page, "07-credenciales", "produccion", { pantalla: "Credenciales y modo de emisión", estado: "Modo Producción cargado", como: "GET /api/emission-mode → production" }, { hd: true });
    await page.getByRole("button", { name: /Guardar modo de emisión/ }).click();
    await sleep(600);
    await shot(page, "07-credenciales", "validacion", { pantalla: "Credenciales y modo de emisión", estado: "Errores de validación", como: "Guardar con campos vacíos" });
    await ctx.close();
  });
  await run("credenciales sandbox + guardar", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/emission-mode": () => ({ json: F.EMISSION_MODE("sandbox") }) } });
    await page.goto(BASE + "/settings/credentials");
    await waitText(page, "Guardar modo de emisión");
    await sleep(600);
    await shot(page, "07-credenciales", "sandbox", { pantalla: "Credenciales y modo de emisión", estado: "Modo Sandbox (Pruebas) cargado", como: "GET /api/emission-mode → sandbox" });
    const inputs = page.locator("main form input:not([type=hidden])");
    const vals = ["PartnerPrueba01", "usuario.prueba@ejemplo.co", "llave-ficticia-123", "client-id-ficticio", "secreto-ficticio-456"];
    const n = await inputs.count();
    for (let i = 0; i < Math.min(n, vals.length); i++) await inputs.nth(i).fill(vals[i]);
    await page.getByRole("radio", { name: /Producción/ }).check().catch(() => {});
    await sleep(300);
    await shot(page, "07-credenciales", "cambio-a-produccion", { pantalla: "Credenciales y modo de emisión", estado: "Producción elegida antes de guardar", como: "Campos ficticios + «Producción» elegida" });
    await page.getByRole("button", { name: /Probar conexi/ }).click();
    await sleep(1000);
    await shot(page, "07-credenciales", "probar-conexion-ok", { pantalla: "Credenciales y modo de emisión", estado: "Probar conexión: OK", como: "POST /api/credentials/health → ok" });
    await page.getByRole("button", { name: /Guardar modo de emisión/ }).click();
    await sleep(500);
    await shot(page, "07-credenciales", "confirmar-produccion", { pantalla: "Credenciales y modo de emisión", estado: "Confirmar el paso a Producción (A-06)", como: "Guardar con un modo distinto del vigente" });
    await page.getByRole("button", { name: "Pasar a Producción" }).click();
    await sleep(1000);
    await shot(page, "07-credenciales", "guardado-ok", { pantalla: "Credenciales y modo de emisión", estado: "Guardado con éxito (toast)", como: "PUT /api/emission-mode 200" });
    await ctx.close();
  });
  await run("credenciales error guardar", async () => {
    const { page, ctx } = await open("admin", { api: { "PUT /api/emission-mode": () => err(500, "database_unavailable", "x"), "POST /api/credentials/health": () => ({ json: { ok: false } }) } });
    await page.goto(BASE + "/settings/credentials");
    await waitText(page, "Guardar modo de emisión");
    const inputs = page.locator("main form input:not([type=hidden])");
    const vals = ["PartnerPrueba01", "usuario.prueba@ejemplo.co", "llave-ficticia-123", "client-id-ficticio", "secreto-ficticio-456"];
    for (let i = 0; i < vals.length; i++) await inputs.nth(i).fill(vals[i]).catch(() => {});
    await page.getByRole("button", { name: /Probar conexi/ }).click();
    await sleep(1000);
    await shot(page, "07-credenciales", "probar-conexion-falla", { pantalla: "Credenciales y modo de emisión", estado: "Probar conexión: falla", como: "POST /api/credentials/health → ok=false" });
    await page.getByRole("button", { name: /Guardar modo de emisión/ }).click();
    await sleep(1000);
    await shot(page, "07-credenciales", "guardado-error", { pantalla: "Credenciales y modo de emisión", estado: "Error al guardar (toast)", como: "PUT /api/emission-mode 500" });
    await ctx.close();
  });
  await run("credenciales 503", async () => {
    const { page, ctx } = await open("admin", { api: { "GET /api/emission-mode": () => err(503, "storage_unavailable", "x") } });
    await page.goto(BASE + "/settings/credentials");
    await sleep(2000);
    await shot(page, "07-credenciales", "lectura-no-disponible", { pantalla: "Credenciales y modo de emisión", estado: "Servidor no pudo leer el modo (503)", como: "GET /api/emission-mode 503" });
    await ctx.close();
  });
  await run("credenciales volver a pruebas + resultados de la prueba", async () => {
    const { page, ctx } = await open("admin", { api: { "POST /api/credentials/health": () => ({ status: 502, json: { ok: false, error: { code: "auth_failed", message: "x" } } }) } });
    await page.goto(BASE + "/settings/credentials");
    await waitText(page, "Guardar modo de emisión");
    const inputs = page.locator("main form input:not([type=hidden]):not([type=radio])");
    const vals = ["PartnerPrueba01", "usuario.prueba@ejemplo.co", "llave-ficticia-123", "client-id-ficticio", "secreto-ficticio-456"];
    for (let i = 0; i < vals.length; i++) await inputs.nth(i).fill(vals[i]).catch(() => {});
    await page.getByRole("button", { name: /Probar conexi/ }).click();
    await sleep(800);
    await shot(page, "07-credenciales", "probar-conexion-rechazada", { pantalla: "Credenciales y modo de emisión", estado: "Probar conexión: Siigo rechazó las llaves", como: "POST /api/credentials/health 502 auth_failed" });
    await page.getByRole("radio", { name: /Pruebas/ }).check();
    await page.getByRole("button", { name: /Guardar modo de emisión/ }).click();
    await sleep(500);
    await shot(page, "07-credenciales", "confirmar-pruebas", { pantalla: "Credenciales y modo de emisión", estado: "Confirmar el regreso a Pruebas (A-07)", como: "Producción vigente → elegir Pruebas y guardar" });
    await ctx.close();
  });
  await run("credenciales siigo no responde + cargando", async () => {
    const { page, ctx } = await open("admin", { api: { "POST /api/credentials/health": () => ({ status: 502, json: { ok: false, error: { code: "service_unavailable", message: "x" } } }), "GET /api/emission-mode": () => ({ delay: 4000, json: F.EMISSION_MODE("sandbox") }) } });
    await page.goto(BASE + "/settings/credentials");
    await sleep(900);
    await shot(page, "07-credenciales", "cargando", { pantalla: "Credenciales y modo de emisión", estado: "Cargando el modo actual", como: "GET /api/emission-mode con 4 s de retraso" });
    await waitText(page, "Guardar modo de emisión");
    const inputs = page.locator("main form input:not([type=hidden]):not([type=radio])");
    const vals = ["PartnerPrueba01", "usuario.prueba@ejemplo.co", "llave-ficticia-123", "client-id-ficticio", "secreto-ficticio-456"];
    for (let i = 0; i < vals.length; i++) await inputs.nth(i).fill(vals[i]).catch(() => {});
    await page.getByRole("button", { name: /Probar conexi/ }).click();
    await sleep(800);
    await shot(page, "07-credenciales", "probar-conexion-no-responde", { pantalla: "Credenciales y modo de emisión", estado: "Probar conexión: Siigo no responde", como: "POST /api/credentials/health 502 service_unavailable" });
    await ctx.close();
  });
}

// ============================================================================ MAPEO
async function groupMapeo() {
  const scrollMain = async (page, text) => {
    await page.getByRole("heading", { name: text }).first().evaluate((el) => el.scrollIntoView({ block: "start" }));
    await sleep(400);
  };
  await run("mapeo cargado", async () => {
    const { page, ctx } = await open("admin", { storage: { catalogs: true, extra: { "fact_vet.catalogMapping": JSON.stringify(F.MAPPING) } } });
    await page.goto(BASE + "/settings/mapping");
    await waitText(page, "Ítems y servicios");
    await sleep(1500);
    await shot(page, "08-mapeo", "cargado", { pantalla: "Mapeo de catálogo", estado: "Cargado (configuración de emisión arriba)", como: "Mapeo del servidor + catálogos Siigo en localStorage" }, { hd: true });
    await scrollMain(page, "Ítems y servicios");
    await shot(page, "08-mapeo", "items", { pantalla: "Mapeo de catálogo › Ítems", estado: "Tabla de ítems mapeados", como: "Scroll interno hasta «Ítems y servicios»" });
    await scrollMain(page, "Métodos de pago");
    await shot(page, "08-mapeo", "pagos", { pantalla: "Mapeo de catálogo › Métodos de pago", estado: "Mapeo de pagos", como: "Scroll interno hasta «Métodos de pago»" });
    // Dirty + save
    // «Sin producto» (primera entrada de la lista del combobox) vacía la fila.
    await page.getByRole("combobox", { name: /Producto Siigo para 1102/ }).click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await sleep(300);
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await sleep(800);
    await shot(page, "08-mapeo", "guardado-ok", { pantalla: "Mapeo de catálogo", estado: "Guardado (toast)", como: "PUT /api/catalog-mapping 200" });
    await ctx.close();
  });
  await run("mapeo buscador", async () => {
    const withTypes = F.PROVET_CATALOG.map((it, i) => ({ ...it, itemCode: `PV-${it.code}`, typeCode: i % 3 === 0 ? 2 : 1 }));
    const { page, ctx } = await open("admin", {
      storage: { catalogs: true, extra: { "fact_vet.catalogMapping": JSON.stringify(F.MAPPING_PARTIAL) } },
      api: { "GET /api/catalog-mapping": () => ({ json: F.MAPPING_PARTIAL }), "GET /api/provet-catalog": () => ({ json: { items: withTypes } }) },
    });
    await page.goto(BASE + "/settings/mapping");
    await waitText(page, "Ítems y servicios");
    await sleep(1500);
    await page.getByRole("heading", { name: "Ítems y servicios" }).first().evaluate((el) => el.scrollIntoView({ block: "start" }));
    await shot(page, "08-mapeo", "buscador-vacio", { pantalla: "Catálogo › Ítems", estado: "Buscador y filtros (Todos / Sin mapear / Mapeados / Dudosos, tipo) con la cuenta de ítems", como: "Mapeo parcial con typeCode en el catálogo de Provet" });
    await page.getByRole("searchbox").fill("ECOGRAFIA");
    await sleep(500);
    await shot(page, "08-mapeo", "buscador-texto", { pantalla: "Catálogo › Ítems", estado: "Búsqueda «ECOGRAFIA» (sin tildes ni mayúsculas) con cuenta y «Limpiar»", como: "Texto libre en el buscador" });
    await page.getByRole("button", { name: "Limpiar" }).click();
    await page.getByRole("radio", { name: "Sin mapear" }).click();
    await page.getByRole("searchbox").fill("zzz");
    await sleep(500);
    await shot(page, "08-mapeo", "buscador-sin-resultados", { pantalla: "Catálogo › Ítems", estado: "Sin resultados", como: "Filtro «Sin mapear» + texto sin coincidencias" });
    await page.getByRole("button", { name: "Limpiar" }).click();
    await page.getByRole("combobox", { name: /Producto Siigo para 1999/ }).click();
    await page.keyboard.type("serv");
    await page.keyboard.press("ArrowDown");
    await sleep(400);
    await shot(page, "08-mapeo", "combobox-abierto", { pantalla: "Catálogo › Ítems", estado: "Combobox de producto abierto: escribir «serv», flechas, «Sin producto» arriba", como: "Foco en el campo; la lista sale de un portal" });
    await ctx.close();
  });
  await run("mapeo sin mapear", async () => {
    const { page, ctx } = await open("admin", { storage: { catalogs: true, extra: { "fact_vet.catalogMapping": JSON.stringify(F.MAPPING_PARTIAL) } }, api: { "GET /api/catalog-mapping": () => ({ json: F.MAPPING_PARTIAL }) } });
    await page.goto(BASE + "/settings/mapping");
    await waitText(page, "Ítems y servicios");
    await sleep(1500);
    await shot(page, "08-mapeo", "sin-vendedor", { pantalla: "Mapeo de catálogo", estado: "Sin vendedor configurado", como: "Mapeo parcial (sellerId null)" });
    await page.getByRole("heading", { name: "Ítems y servicios" }).first().evaluate((el) => el.scrollIntoView({ block: "start" }));
    await sleep(400);
    await shot(page, "08-mapeo", "items-sin-mapear", { pantalla: "Mapeo de catálogo › Ítems", estado: "Ítems sin mapear", como: "Mapeo parcial (4 de 9 ítems)" });
    await page.getByRole("heading", { name: "Métodos de pago" }).first().evaluate((el) => el.scrollIntoView({ block: "start" }));
    await sleep(400);
    await shot(page, "08-mapeo", "pagos-sin-mapear", { pantalla: "Mapeo de catálogo › Métodos de pago", estado: "Pagos sin mapear / tipo inactivo", como: "Mapeo parcial de pagos" });
    await page.getByRole("heading", { name: "Ítems y servicios" }).first().evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.getByRole("button", { name: /Ver solo/ }).click();
    await sleep(400);
    await shot(page, "08-mapeo", "items-solo-sin-producto", { pantalla: "Catálogo › Ítems", estado: "Filtro «Ver solo esos N» (A-10)", como: "Mapeo parcial + botón del resumen" });
    await ctx.close();
  });
  await run("mapeo sin catálogos locales", async () => {
    const { page, ctx, api } = await open("admin", { storage: { catalogs: false }, api: { "POST /api/catalogs/sync": () => ({ json: F.CATALOG_SYNC, delay: 30000 }) } });
    await page.goto(BASE + "/settings/mapping");
    await waitText(page, "Ítems y servicios");
    await sleep(1500);
    await shot(page, "08-mapeo", "sin-catalogos-siigo", { pantalla: "Mapeo de catálogo", estado: "Equipo sin catálogos de Siigo sincronizados", como: "localStorage vacío" });
    await page.getByRole("button", { name: /Sincronizar catálogos/ }).click();
    await sleep(1200);
    await page.getByRole("heading", { name: "Ítems y servicios" }).first().evaluate((el) => el.scrollIntoView({ block: "start" }));
    await shot(page, "08-mapeo", "sincronizando", { pantalla: "Mapeo de catálogo", estado: "Sincronizando catálogos", como: "POST /api/catalogs/sync retrasado 30 s" });
    await ctx.close();
  });
  await run("mapeo errores", async () => {
    const { page, ctx } = await open("admin", {
      storage: { catalogs: true, extra: { "fact_vet.catalogMapping": JSON.stringify(F.MAPPING) } },
      api: {
        "GET /api/catalog-mapping": () => err(503, "storage_unavailable", "x"),
        "GET /api/provet-catalog": () => err(502, "request_failed", "Provet /item/ falló (HTTP 500)."),
        "POST /api/catalogs/sync": () => err(502, "auth_failed", "Siigo /auth respondió 401: invalid_client"),
        "PUT /api/catalog-mapping": () => ({ status: 409, json: { error: { code: "version_conflict", message: "Otro dispositivo guardó el mapeo (versión 8) después de que usted lo abrió. Recargue la página." }, current: F.MAPPING } }),
      },
    });
    await page.goto(BASE + "/settings/mapping");
    await sleep(3000);
    await shot(page, "08-mapeo", "lectura-no-disponible", { pantalla: "Mapeo de catálogo", estado: "Mapeo del servidor no disponible (503) + catálogo Provet caído", como: "GET /api/catalog-mapping 503 y /api/provet-catalog 502" });
    await page.getByRole("button", { name: /Sincronizar catálogos/ }).click();
    await sleep(1000);
    await shot(page, "08-mapeo", "sincronizar-error", { pantalla: "Mapeo de catálogo", estado: "Error al sincronizar (toast)", como: "POST /api/catalogs/sync 502 con mensaje técnico de Siigo" });
    await sleep(2500);
    await page.locator("input[placeholder='ej. CONS-GEN-01']").fill("CONS-GEN-01");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await sleep(900);
    await shot(page, "08-mapeo", "guardar-conflicto", { pantalla: "Mapeo de catálogo", estado: "Error al guardar: conflicto de versión (toast)", como: "PUT /api/catalog-mapping 409" });
    await ctx.close();
  });
  await run("mapeo cargando y guardando", async () => {
    const { page, ctx } = await open("admin", {
      storage: { catalogs: true, extra: { "fact_vet.catalogMapping": JSON.stringify(F.MAPPING) } },
      api: { "GET /api/provet-catalog": () => ({ json: { items: [] }, delay: 20000 }), "GET /api/consultations": () => ({ json: { rows: [] }, delay: 20000 }), "PUT /api/catalog-mapping": () => ({ json: F.MAPPING, delay: 20000 }) },
    });
    await page.goto(BASE + "/settings/mapping");
    await sleep(1800);
    await shot(page, "08-mapeo", "cargando", { pantalla: "Catálogo", estado: "Cargando los ítems (A-11)", como: "GET /api/provet-catalog y /api/consultations retrasados 20 s" });
    await page.locator("input[placeholder='ej. CONS-GEN-01']").fill("CONS-GEN-02");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await sleep(600);
    await shot(page, "08-mapeo", "guardando", { pantalla: "Catálogo", estado: "Guardando (A-11)", como: "PUT /api/catalog-mapping retrasado 20 s" });
    await ctx.close();
  });
  await run("mapeo error al guardar", async () => {
    const { page, ctx } = await open("admin", {
      storage: { catalogs: true, extra: { "fact_vet.catalogMapping": JSON.stringify(F.MAPPING) } },
      api: { "PUT /api/catalog-mapping": () => ({ abort: true }) },
    });
    await page.goto(BASE + "/settings/mapping");
    await waitText(page, "Ítems y servicios");
    await sleep(1500);
    await page.locator("input[placeholder='ej. CONS-GEN-01']").fill("CONS-GEN-02");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await sleep(900);
    await shot(page, "08-mapeo", "guardar-sin-conexion", { pantalla: "Catálogo", estado: "Error al guardar sin conexión (A-12)", como: "PUT /api/catalog-mapping abortado" });
    await ctx.close();
  });
}

// ============================================================================ PERFIL / CONTRASEÑA / OTROS
async function groupPerfil() {
  await run("perfil", async () => {
    const { page, ctx } = await open("admin");
    await page.goto(BASE + "/settings/profile");
    await sleep(2000);
    await shot(page, "09-perfil", "admin", { pantalla: "Perfil", estado: "Perfil del administrador", como: "Sesión real de admin.prueba (datos de staff_users)" }, { hd: true });
    await ctx.close();
  });
  await run("perfil empleado", async () => {
    const { page, ctx } = await open("employee");
    await page.goto(BASE + "/settings/profile");
    await sleep(2000);
    await shot(page, "09-perfil", "empleado", { pantalla: "Perfil", estado: "Perfil de recepción", como: "Sesión real de recepcion.prueba" });
    await ctx.close();
  });
  await run("contraseña voluntaria", async () => {
    const { page, ctx } = await open("admin");
    await page.goto(BASE + "/settings/password");
    await sleep(1500);
    await shot(page, "10-contrasena", "voluntaria", { pantalla: "Cambiar contraseña", estado: "Cambio voluntario (admin)", como: "Navegación a /settings/password con sesión normal" }, { hd: true });
    const pw = page.locator("input[type=password]");
    await pw.nth(0).fill(L.PASSWORD);
    await pw.nth(1).fill(L.PASSWORD);
    await pw.nth(2).fill(L.PASSWORD);
    await page.getByRole("button").filter({ hasText: /contraseña|Guardar|Cambiar/i }).last().click();
    await sleep(800);
    await shot(page, "10-contrasena", "misma-clave", { pantalla: "Cambiar contraseña", estado: "Validación: la nueva es igual a la actual", como: "Mismos valores en los tres campos (validación del cliente)" });
    await ctx.close();
  });
}
// ============================================================================ AYUDA
async function groupAyuda() {
  const assert = (cond, msg) => { if (!cond) throw new Error("FALLA: " + msg); console.log("   ok:", msg); };
  await run("ayuda cola: botón, panel, Esc y foco", async () => {
    const { page, ctx } = await open("employee");
    await gotoQueue(page);
    await shot(page, "13-ayuda", "boton-cola", { pantalla: "Cola", estado: "Botón «¿Cómo funciona?» en la cabecera", como: "Sesión de recepción" }, { hd: true });
    const btn = page.getByRole("button", { name: "¿Cómo funciona?" });
    await btn.click();
    const dlg = page.getByRole("dialog", { name: /Cómo funciona: Cola/ });
    await dlg.waitFor();
    await sleep(300);
    await shot(page, "13-ayuda", "panel-cola", { pantalla: "Cola", estado: "Panel de ayuda abierto", como: "Clic en «¿Cómo funciona?»" }, { hd: true });
    assert(await dlg.evaluate((el) => el.contains(document.activeElement)), "foco dentro del panel al abrir");
    for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
    assert(await dlg.evaluate((el) => el.contains(document.activeElement)), "foco atrapado tras 12 Tab");
    await page.keyboard.press("Shift+Tab");
    assert(await dlg.evaluate((el) => el.contains(document.activeElement)), "foco atrapado con Shift+Tab");
    await page.keyboard.press("Escape");
    await dlg.waitFor({ state: "detached" });
    assert(await btn.evaluate((el) => el === document.activeElement), "Esc cierra y el foco vuelve al botón");
    await ctx.close();
  });
  await run("ayuda globo (?)", async () => {
    const { page, ctx } = await open("admin");
    await gotoQueue(page);
    const q = page.getByRole("button", { name: "Qué es: Por facturar" });
    await q.focus();
    await page.keyboard.press("Enter");
    const pop = page.getByRole("dialog", { name: "Por facturar" });
    await pop.waitFor();
    assert(await q.getAttribute("aria-expanded") === "true", "Enter abre el globo");
    await shot(page, "13-ayuda", "globo-estado", { pantalla: "Cola", estado: "«?» con globo en la columna Estado", como: "Enter sobre el «?»" });
    await page.keyboard.press("Escape");
    await pop.waitFor({ state: "detached" });
    assert(await q.evaluate((el) => el === document.activeElement), "Esc cierra el globo y devuelve el foco al «?»");
    await q.click();
    await pop.waitFor();
    await page.mouse.click(5, 300);
    await pop.waitFor({ state: "detached" });
    assert(true, "clic fuera cierra el globo");
    await ctx.close();
  });
  await run("ayuda en Facturar consulta (reemplaza el cuerpo)", async () => {
    const { page, ctx } = await open("employee");
    await gotoQueue(page);
    await openDrawer(page);
    await choosePayment(page);
    const nombre = page.locator("aside input[type=email]").first();
    const antes = await nombre.inputValue();
    await nombre.fill("prueba.ayuda@ejemplo.co");
    await page.locator("aside").getByRole("button", { name: "¿Cómo funciona?" }).click();
    await page.getByRole("button", { name: "Volver al formulario" }).first().waitFor();
    await sleep(300);
    await shot(page, "13-ayuda", "panel-facturar", { pantalla: "Facturar consulta", estado: "La ayuda reemplaza el cuerpo del panel", como: "Clic en «¿Cómo funciona?» dentro del panel" }, { hd: true });
    assert(!(await page.getByRole("button", { name: /Emitir factura de/ }).isVisible().catch(() => false)), "el botón Emitir se oculta mientras se lee la ayuda");
    await page.keyboard.press("Control+Enter");
    await sleep(300);
    assert(await page.getByRole("dialog", { name: /Facturar consulta/ }).count() === 1, "Ctrl+Enter no emite desde la ayuda");
    await page.getByRole("button", { name: "Volver al formulario" }).first().click();
    assert(await nombre.inputValue() === "prueba.ayuda@ejemplo.co", "el formulario conserva lo escrito (antes: «" + antes + "»)");
    await page.keyboard.press("Escape");
    await ctx.close();
  });
  await run("ayuda páginas: Historial, Notas, Ajustes, Credenciales, Catálogo, Perfil", async () => {
    const { page, ctx } = await open("admin");
    await gotoQueue(page);
    await page.getByRole("tab", { name: /Historial/ }).click();
    await sleep(900);
    await page.getByRole("button", { name: "¿Cómo funciona?" }).click();
    await page.getByRole("dialog", { name: /Historial/ }).waitFor();
    await sleep(300);
    await shot(page, "13-ayuda", "panel-historial", { pantalla: "Historial", estado: "Panel de ayuda", como: "Pestaña Historial + «¿Cómo funciona?»" });
    await page.keyboard.press("Escape");
    await page.getByRole("tab", { name: /Notas crédito/ }).click();
    await sleep(900);
    await page.getByRole("button", { name: "¿Cómo funciona?" }).click();
    await page.getByRole("dialog", { name: /Notas crédito/ }).waitFor();
    await sleep(300);
    await shot(page, "13-ayuda", "panel-notas", { pantalla: "Notas crédito", estado: "Panel de ayuda", como: "Pestaña Notas crédito + «¿Cómo funciona?»" });
    await page.keyboard.press("Escape");
    for (const [ruta, id, slug] of [["/settings", /Conexiones/, "ajustes"], ["/settings/credentials", /Credenciales y modo/, "credenciales"], ["/settings/mapping", /Catálogo/, "catalogo"], ["/settings/profile", /Entrar a la app/, "perfil"]]) {
      await page.goto(BASE + ruta);
      await sleep(1500);
      await page.getByRole("button", { name: "¿Cómo funciona?" }).first().click();
      await page.getByRole("dialog", { name: id }).waitFor();
      await sleep(300);
      await shot(page, "13-ayuda", "panel-" + slug, { pantalla: slug, estado: "Panel de ayuda", como: "«¿Cómo funciona?» en " + ruta });
      await page.keyboard.press("Escape");
    }
    await ctx.close();
  });
  await run("ayuda /ayuda (recepción y administración)", async () => {
    const { page, ctx } = await open("employee");
    await page.goto(BASE + "/");
    await sleep(1500);
    const link = page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Ayuda" });
    assert(await link.isVisible(), "enlace «Ayuda» en el menú superior");
    await link.click();
    await page.waitForURL(/\/ayuda/);
    await sleep(800);
    await shot(page, "13-ayuda", "pagina-recepcion", { pantalla: "/ayuda", estado: "Guía de recepción", como: "Enlace «Ayuda» del menú" }, { hd: true });
    await page.getByRole("link", { name: "Administración" }).click();
    await page.waitForURL(/guia=admin/);
    await sleep(600);
    assert(await page.getByText("Ayuda pendiente").first().isVisible(), "pagos muestra «Ayuda pendiente»");
    await shot(page, "13-ayuda", "pagina-administracion", { pantalla: "/ayuda", estado: "Guía de administración", como: "Pestaña Administración" }, { hd: true });
    await ctx.close();
  });
  await run("ayuda celular", async () => {
    const { page, ctx } = await open("employee", { viewport: { width: 390, height: 844 } });
    await page.goto(BASE + "/");
    await sleep(2000);
    await page.getByRole("button", { name: "Menú" }).click();
    assert(await page.getByRole("navigation", { name: "Principal (menú)" }).getByRole("link", { name: "Ayuda" }).isVisible(), "«Ayuda» en el menú del celular");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Ayuda" }).first().click();
    await page.getByRole("dialog").waitFor();
    await sleep(300);
    await shot(page, "13-ayuda", "movil-panel", { pantalla: "Cola (celular)", estado: "Botón «Ayuda» y panel a pantalla completa", como: "Viewport 390×844" });
    await ctx.close();
  });
}
async function groupOtros() {
  await run("no encontrada", async () => {
    const { page, ctx } = await open("admin");
    await page.goto(BASE + "/pagina-que-no-existe");
    await sleep(1500);
    await shot(page, "11-no-encontrada", "pagina", { pantalla: "Página no encontrada", estado: "Ruta inexistente", como: "Navegación a /pagina-que-no-existe" }, { hd: true });
    await ctx.close();
  });
}

// ============================================================================ MÓVIL (T16 16.4: solo consulta)
// Solo tiene sentido con VIEW_W < 640: cola y historial en tarjetas, estado de una consulta en solo lectura, sin «Facturar» ni «Anular».
async function groupMovil() {
  await run("movil cola tarjetas + estado", async () => {
    const { page, ctx } = await open("admin");
    await gotoQueue(page);
    await shot(page, "12-movil", "cola-tarjetas", { pantalla: "Cola de Consultas (celular)", estado: "Tarjetas de solo lectura", como: "Fixture normal; viewport < 640" });
    await page.getByRole("radio", { name: /Todas/ }).click();
    await sleep(400);
    await shot(page, "12-movil", "cola-filtro-todas", { pantalla: "Cola de Consultas (celular)", estado: "Filtro «Todas»", como: "Clic en «Todas»" });
    await page.getByRole("button", { name: /48213/ }).first().click();
    await waitText(page, "Para facturar, abra esta consulta");
    await sleep(500);
    await shot(page, "12-movil", "consulta-estado", { pantalla: "Estado de una consulta (celular)", estado: "Resumen de solo lectura a pantalla completa", como: "Toque en una tarjeta" });
    await ctx.close();
  });
  await run("movil historial tarjetas", async () => {
    const { page, ctx } = await open("admin");
    await gotoHistory(page);
    await waitText(page, "FV-1-2061");
    await shot(page, "12-movil", "historial-tarjetas", { pantalla: "Historial (celular)", estado: "Tarjetas con Ver y PDF", como: "Fixture de 14 documentos" });
    await page.getByRole("radio", { name: "Rechazados" }).click();
    await sleep(600);
    await shot(page, "12-movil", "historial-rechazados", { pantalla: "Historial (celular)", estado: "Filtro «Rechazados» con el motivo abierto", como: "Clic en «Rechazados»" });
    await ctx.close();
  });
}

const GROUPS = { login: groupLogin, cola: groupCola, drawer: groupDrawer, historial: groupHistorial, notas: groupNotas, ajustes: groupAjustes, credenciales: groupCredenciales, mapeo: groupMapeo, perfil: groupPerfil, ayuda: groupAyuda, otros: groupOtros, movil: groupMovil };

(async () => {
  const wanted = process.argv.slice(2);
  const order = ["cola", "drawer", "historial", "notas", "ajustes", "credenciales", "mapeo", "perfil", "ayuda", "otros", "login", "movil"];
  // Sessions first: the login group creates failed attempts.
  await L.sessionFor("admin");
  await L.sessionFor("employee");
  const phone = +(process.env.VIEW_W || 9999) < 640;
  for (const g of order) if ((!wanted.length && (g !== "movil" || phone)) || wanted.includes(g)) { console.log(`\n=== ${g}`); await GROUPS[g](); }
  await L.close();
  console.log(`\nCapturas: ${L.manifest.length}. Fallos: ${L.failures.length}`);
  for (const f of L.failures) console.log(" -", f.name, ":", f.error);
})();
