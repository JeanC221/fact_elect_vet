// Capture framework: sessions, API interception, screenshots, manifest.
const fs = require("fs");
const path = require("path");
// Playwright: the repo's own copy if installed, else the container's global one (`/opt/node-tools`, pre-installed).
const loadChromium = () => {
  for (const id of ["/home/user/fact_elect_vet/node_modules/playwright-core", "playwright", "/opt/node-tools/node_modules/playwright"]) {
    try { return require(id).chromium; } catch { /* try the next */ }
  }
  throw new Error("No hay Playwright: instale playwright-core o use el global de /opt/node-tools");
};
const chromium = loadChromium();
/** `CHROMIUM_PATH` wins; otherwise the newest `/opt/pw-browsers/chromium-*` (its folder is `chrome-linux` or `chrome-linux64`). */
const chromiumPath = () => {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const root = "/opt/pw-browsers";
  const dirs = fs.readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => parseInt(b.slice(9), 10) - parseInt(a.slice(9), 10));
  for (const d of dirs) for (const sub of ["chrome-linux64", "chrome-linux"]) { const f = path.join(root, d, sub, "chrome"); if (fs.existsSync(f)) return f; }
  throw new Error("No se encontró Chromium en " + root);
};
const F = require("./fixtures.cjs");

const BASE = process.env.BASE_URL || "http://localhost:3100";
const OUT = process.env.OUT_DIR || "/home/user/fact_elect_vet/docs/ui/antes";
const STATE_DIR = path.join(__dirname, ".state");
const PASSWORD = "Prueba-UI-2026!";
const USERS = {
  admin: "admin.prueba@ejemplo.co",
  employee: "recepcion.prueba@ejemplo.co",
  nueva: "nueva.prueba@ejemplo.co",
};
const VIEW = { width: +(process.env.VIEW_W || 1366), height: +(process.env.VIEW_H || 768) };
const HD = !process.env.VIEW_W; // con VIEW_W/VIEW_H no se hacen las variantes 1920
const VIEW_HD = { width: 1920, height: 1080 };

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(STATE_DIR, { recursive: true });

const manifest = [];
const failures = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let browser;
async function getBrowser() {
  if (!browser) browser = await chromium.launch({ executablePath: chromiumPath(), args: ["--no-sandbox"] });
  return browser;
}

/** Log in through the real form once per role and keep only the cookies. */
const sessions = {};
async function sessionFor(role) {
  if (sessions[role]) return sessions[role];
  const b = await getBrowser();
  const ctx = await b.newContext({ viewport: VIEW });
  const page = await ctx.newPage();
  // Keep the post-login landing page quiet: nothing reaches Provet/Siigo.
  await page.route("**/api/**", (r) => r.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  await page.goto(BASE + "/login");
  await page.fill("input[type=email]", USERS[role]);
  await page.fill("input[type=password]", PASSWORD);
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
  const state = await ctx.storageState();
  await ctx.close();
  sessions[role] = { cookies: state.cookies, origins: [] };
  return sessions[role];
}

// ---------------------------------------------------------------------------
// API router. Handlers: (req, url, body) => spec | undefined
//   spec = { status, json, delay, abort, raw, contentType } or "continue"
function normalize(pathname) {
  return pathname
    .replace(/^\/api\/consultations\/[^/]+\/editing$/, "/api/consultations/*/editing")
    .replace(/^\/api\/invoices\/[^/]+\/dian-status$/, "/api/invoices/*/dian-status")
    .replace(/^\/api\/invoices\/[^/]+\/(pdf|xml)$/, "/api/invoices/*/$1")
    .replace(/^\/api\/invoice-history\/(?!repair$)[^/]+$/, "/api/invoice-history/*");
}

function defaultHandlers() {
  return {
    "GET /api/consultations": () => ({ json: F.queueBody() }),
    "GET /api/queue-state": () => ({ json: { rows: [], meta: { queueState: "ok" } } }),
    "POST /api/consultations/*/editing": () => ({ json: { held: true, heartbeatSeconds: 30 } }),
    "DELETE /api/consultations/*/editing": () => ({ json: { released: true } }),
    "GET /api/emission-mode": () => ({ json: F.EMISSION_MODE("production") }),
    "PUT /api/emission-mode": () => ({ json: { ok: true } }),
    "GET /api/catalog-mapping": () => ({ json: F.MAPPING }),
    "PUT /api/catalog-mapping": (req, url, body) => ({ json: { ...(body || F.MAPPING), version: (F.MAPPING.version || 0) + 1 } }),
    "GET /api/provet-catalog": () => ({ json: { items: F.PROVET_CATALOG } }),
    "POST /api/catalogs/sync": () => ({ json: F.CATALOG_SYNC, delay: 600 }),
    "GET /api/invoice-history": (req, url) => (url.searchParams.get("view") === "dian" ? { json: F.DIAN_VIEW } : { json: F.historyPage(url) }),
    "GET /api/invoice-history/*": (req, url) => ({ json: F.ORIGINAL_FOR_CN(decodeURIComponent(url.pathname.split("/").pop())) }),
    "GET /api/credit-note-queue": () => ({ json: F.CN_QUEUE }),
    "GET /api/health": () => ({ json: F.HEALTH }),
    "GET /api/invoice-claims": () => ({ json: F.CLAIMS }),
    "DELETE /api/invoice-claims": () => ({ json: { released: true } }),
    "POST /api/claims/reconcile": () => ({ json: { throttled: false, candidates: 3, decided: 1, skipped: 2, siigoRequests: 4, stop: null, codes: {}, historyRepairs: {} } }),
    "GET /api/credit-note-claims": () => ({ json: F.CN_CLAIMS }),
    "DELETE /api/credit-note-claims": () => ({ json: { released: true } }),
    "GET /api/invoice-history/repair": () => ({ json: F.ORPHANS }),
    "POST /api/invoice-history/repair": () => ({ json: { outcome: "repaired" } }),
    "GET /api/annulment-detector": () => ({ json: F.ANNUL }),
    "GET /api/stale-pending": () => ({ json: F.STALE }),
    "GET /api/audit-events": () => ({ json: F.AUDIT }),
    "POST /api/credentials/health": () => ({ json: { ok: true } }),
    "POST /api/invoices": () => ({ json: { id: F.guid(2062), number: 2062, name: "FV-1-2062", stamp: { status: "Accepted", cufe: F.cufe(2062) }, history: { persisted: true } }, delay: 800 }),
    "POST /api/credit-notes": () => ({ json: { id: F.guid(93), number: 93, name: "NC-1-93", cufe: F.cufe(93), status: "Accepted", history: { persisted: true } }, delay: 600 }),
    "POST /api/partial-credit-notes": () => ({ json: { id: F.guid(94), cufe: F.cufe(94), status: "Accepted", history: { persisted: true } }, delay: 600 }),
    "POST /api/invoices/*/dian-status": (req, url) => {
      const id = decodeURIComponent(url.pathname.split("/")[3]);
      const e = F.HISTORY.find((x) => x.invoiceId === id) || F.HISTORY[1];
      return { json: { result: "checked", outcome: "accepted", entry: { ...e, status: "Accepted", cufe: F.cufe(2060), dianCheckedAt: F.iso(Date.now()) } } };
    },
    "GET /api/invoices/*/pdf": () => ({ raw: Buffer.from("%PDF-1.4 ficticio"), contentType: "application/pdf" }),
  };
}

function makeApi(overrides = {}) {
  const handlers = { ...defaultHandlers(), ...overrides };
  const calls = [];
  const api = {
    handlers,
    calls,
    set(key, h) { handlers[key] = h; },
    async handle(route) {
      const req = route.request();
      const url = new URL(req.url());
      const key = `${req.method()} ${normalize(url.pathname)}`;
      calls.push(`${req.method()} ${url.pathname}${url.search}`);
      const h = handlers[key];
      if (h === undefined || h === "continue") return route.continue();
      let body = null;
      try { body = req.postDataJSON(); } catch { body = null; }
      const spec = typeof h === "function" ? h(req, url, body) : h;
      if (!spec || spec === "continue") return route.continue();
      if (spec.delay) await sleep(spec.delay);
      if (spec.abort) return route.abort("internetdisconnected").catch(() => {});
      const status = spec.status ?? 200;
      if (spec.raw !== undefined) return route.fulfill({ status, contentType: spec.contentType || "text/plain", body: spec.raw }).catch(() => {});
      return route.fulfill({ status, contentType: "application/json", body: spec.json === undefined ? "" : JSON.stringify(spec.json) }).catch(() => {});
    },
  };
  return api;
}

const err = (status, code, message) => ({ status, json: { error: { code, message } } });

/** Open a page as `role` with the API router and optional localStorage presets. */
async function open(role, { api = {}, storage = { catalogs: true }, viewport = VIEW } = {}) {
  const b = await getBrowser();
  const opts = { viewport, locale: "es-CO", timezoneId: "America/Bogota" };
  if (role) opts.storageState = await sessionFor(role);
  const ctx = await b.newContext(opts);
  const preset = {};
  if (storage && storage.catalogs) {
    preset["fact_vet.siigoProducts"] = JSON.stringify(F.SIIGO_PRODUCTS);
    preset["fact_vet.siigoPaymentTypes"] = JSON.stringify(F.SIIGO_PAYMENT_TYPES);
    preset["fact_vet.siigoDocumentTypes"] = JSON.stringify(F.SIIGO_DOCUMENT_TYPES);
    preset["fact_vet.siigoSellers"] = JSON.stringify(F.SIIGO_SELLERS);
  }
  if (storage && storage.extra) Object.assign(preset, storage.extra);
  await ctx.addInitScript((p) => {
    try {
      if (sessionStorage.getItem("__preset_done")) return;
      for (const [k, v] of Object.entries(p)) localStorage.setItem(k, v);
      sessionStorage.setItem("__preset_done", "1");
    } catch { /* storage blocked */ }
  }, preset);
  const page = await ctx.newPage();
  const router = makeApi(api);
  await page.route("**/api/**", (r) => router.handle(r));
  page.on("pageerror", (e) => console.log("   [pageerror]", e.message.slice(0, 160)));
  return { ctx, page, api: router };
}

/** Screenshot at the current viewport (never full page). */
async function shot(page, group, slug, meta, { hd = false } = {}) {
  const file = `${group}-${slug}-${VIEW.width}.png`;
  await page.screenshot({ path: path.join(OUT, file), fullPage: false });
  manifest.push({ file, ...meta });
  console.log("  ✓", file);
  if (hd && HD) {
    const prev = page.viewportSize();
    await page.setViewportSize(VIEW_HD);
    await sleep(700);
    const fileHd = `${group}-${slug}-1920.png`;
    await page.screenshot({ path: path.join(OUT, fileHd), fullPage: false });
    manifest.push({ file: fileHd, ...meta, estado: meta.estado + " (1920×1080)" });
    console.log("  ✓", fileHd);
    await page.setViewportSize(prev);
    await sleep(400);
  }
}

async function waitText(page, text, timeout = 15000) {
  try {
    await page.getByText(text, { exact: false }).first().waitFor({ state: "visible", timeout });
    return true;
  } catch {
    console.log(`   (no apareció «${text}»)`);
    return false;
  }
}

/** Is the page scrolling at document level? (the app is meant to be one screen) */
async function pageOverflow(page) {
  return page.evaluate(() => ({
    v: document.documentElement.scrollHeight > window.innerHeight + 1,
    h: document.documentElement.scrollWidth > window.innerWidth + 1,
  }));
}

async function run(name, fn) {
  if (process.env.ONLY && !new RegExp(process.env.ONLY, "i").test(name)) return;
  console.log("•", name);
  try {
    await fn();
  } catch (e) {
    console.log("   ✗ FALLÓ:", e.message.split("\n")[0]);
    failures.push({ name, error: e.message.split("\n")[0] });
  }
}

function saveManifest() {
  const file = path.join(__dirname, "manifest.json");
  let prev = [];
  try { prev = JSON.parse(fs.readFileSync(file, "utf8")); } catch { prev = []; }
  const byFile = new Map(prev.map((m) => [m.file, m]));
  for (const m of manifest) byFile.set(m.file, m);
  fs.writeFileSync(file, JSON.stringify([...byFile.values()].sort((a, b) => a.file.localeCompare(b.file)), null, 2));
  fs.writeFileSync(path.join(__dirname, "failures.json"), JSON.stringify(failures, null, 2));
}

async function close() {
  saveManifest();
  if (browser) await browser.close();
}

module.exports = { BASE, OUT, USERS, PASSWORD, VIEW, VIEW_HD, F, sleep, open, shot, waitText, pageOverflow, run, err, close, getBrowser, manifest, failures, sessionFor };
