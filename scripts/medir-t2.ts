/**
 * medir-t2.ts — medición READ-ONLY para la Tarea 2 (carga de Provet acotada).
 *
 * NO emite nada, NO escribe en Postgres, NO llama a Siigo. Solo hace GET contra
 * Provet Cloud (más un GET al OpenAPI público y el POST de token que ya hace
 * `medir-h1.ts`) y escribe un informe en stdout. Contexto: docs/AUDIT_REPORT.md
 * §4.1 (diagnóstico), §4.2 (diseño) y §4.3 microtarea 2.1. Las microtareas
 * 2.8–2.12 dependen de lo que este informe diga.
 *
 * Mide cuatro cosas (los cuatro puntos de 2.1):
 *
 *   1. TOTALES por colección: `count` de la respuesta paginada con
 *      `page_size=1` en `/consultation/` (ventana de `PROVET_SYNC_WINDOW_DAYS`
 *      y total), `/client/`, `/patient/`, `/invoice/`,
 *      `/invoice/?credit_note__is=true`, `/phonenumber/`, `/consultationitem/`
 *      e `/invoicerow/`. De ahí salen las páginas y el peso por sondeo de hoy
 *      (`page_size=1000` = peso 20) y la distancia al techo de 800 de H-1.
 *   2. FILTROS DECLARADOS en el OpenAPI
 *      (developers.provetcloud.com/restapi/0.1/openapi-schema-01.json):
 *      `id__in` en `/client/` y `/patient/`; `client__in` e `id__in` en
 *      `/phonenumber/`; `consultation__in`, `original_consultation__is/__in` y
 *      `credit_note_original_invoice__is/__in` en `/invoice/` (más
 *      `consultation__is` y `credit_note__is`, que el código ya usa).
 *   3. FILTROS QUE FUNCIONAN («declarado ≠ funcional», caso
 *      `consultationitem?consultation=`): cada filtro se prueba con 1–3 ids
 *      REALES muestreados del tenant; se compara `count` filtrado con el total
 *      sin filtrar y se comprueba que TODA fila devuelta cumple el filtro.
 *      Incluye `consultation__is`, hoy DOCUMENTADO pero no OBSERVADO.
 *   4. `page_size` POR DEFECTO de cada endpoint (llamada sin el parámetro; solo
 *      concluyente si `count` > filas devueltas) y CABECERAS de rate limit
 *      antes/después de una llamada con `page_size=1000` y de otra con
 *      `page_size=50` (H-15). Si Provet no expone cabeceras, el informe lo dice.
 *
 * Los resultados NO se interpretan aquí como decisiones de diseño: el informe
 * da el dato y un veredicto mecánico por filtro. Quien reciba la salida la
 * registra en docs/apis/EVIDENCIA_APIS.md (§2.4/§2.10, clase A).
 *
 * ---------------------------------------------------------------------------
 * PRESUPUESTO DE RATE LIMIT DE ESTE SCRIPT (EVIDENCIA §2.4/§2.10)
 *
 * Peso de una petición = ceil(page_size_pedido / 50); una llamada sin
 * `page_size` pesa 1 (default 50). Este script pide siempre `page_size` 1, 10
 * o 50 (peso 1) salvo UNA única llamada con `page_size=1000` (peso 20), hecha
 * sobre `/patient/` (300/min, el límite más holgado de los endpoints con
 * datos) y no sobre `/invoice/` (60/min), que es el que usa la clínica en
 * cada emisión.
 *
 *   Endpoint            Llamadas  Peso   Límite/min   % del límite (peor caso)
 *   /consultation/         4        4       100            4 %
 *   /client/               3        3       125          2,4 %
 *   /patient/              8       27       300            9 %  (incluye los 20 del page_size=1000)
 *   /invoice/             12       12        60           20 %  (11 + 1 muestreo extra de NC si hace falta)
 *   /phonenumber/          5        5       900          0,6 %
 *   /consultationitem/     2        2       100            2 %
 *   /invoicerow/           2        2       100            2 %
 *   Total                 36       55
 *
 * Peor caso = todo dentro de una misma ventana de 60 s. Aun así ningún
 * endpoint pasa del 20 % de su límite. Salvaguardas del propio script:
 *   - Limitador por endpoint: nunca supera el 50 % del límite documentado en
 *     una ventana deslizante de 60 s; si no cabe, espera (no llega a
 *     dispararse con el presupuesto de arriba).
 *   - Ante un 429 reintenta UNA vez si `Retry-After` ≤ 30 s; si no, devuelve
 *     el 429 al informe y no insiste. Nunca hay bucles de reintento.
 *   - Timeout de 30 s por petición (mismo orden que `PROVET_REQUEST_TIMEOUT_MS`).
 * El informe termina con el consumo REAL por endpoint para contrastarlo con
 * esta tabla. Los límites por endpoint salen de
 * docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md (tabla de operaciones) y de
 * AUDIT_REPORT.md §4.1.1; son DOCUMENTADOS, no medidos.
 * ---------------------------------------------------------------------------
 *
 * La barra final de la ruta es obligatoria (`/invoice/`, no `/invoice`: sin
 * ella, 301). Convención de `medir-h1.ts`: sin alias `@/`, solo GET, informe
 * por stdout (el progreso va por stderr).
 *
 * Uso, desde la raíz del repo, con `.env.local` ya relleno:
 *   npx tsx --env-file=.env.local scripts/medir-t2.ts > medicion-t2.txt
 *
 * Variables que necesita (las mismas de la app, ya en `.env.example`):
 *   PROVET_BASE_URL, PROVET_TOKEN_URL, PROVET_CLIENT_ID, PROVET_CLIENT_SECRET
 * Opcional: PROVET_SYNC_WINDOW_DAYS (por defecto 30, como la app).
 *
 * Ninguna credencial se imprime ni se persiste.
 */

const OPENAPI_URL = "https://developers.provetcloud.com/restapi/0.1/openapi-schema-01.json";
const FETCH_TIMEOUT_MS = 30_000;
const WINDOW_MS = 60_000;
const SELF_CAP_FRACTION = 0.5;
const DOC_DEFAULT_PAGE_SIZE = 50;
const SYNC_PAGE_SIZE = 1000;
const MAX_INVOICE_BATCH_IDS = 800;
const RETRY_AFTER_MAX_S = 30;

/** Límite documentado de GET por minuto y endpoint (AUDIT_REPORT §4.1.1). */
const LIMITS_PER_MIN: Record<string, number> = {
  "/consultation/": 100,
  "/client/": 125,
  "/patient/": 300,
  "/invoice/": 60,
  "/phonenumber/": 900,
  "/consultationitem/": 100,
  "/invoicerow/": 100,
};

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function extractId(ref: unknown): string | null {
  if (typeof ref === "number") return String(ref);
  if (typeof ref !== "string" || ref.length === 0) return null;
  const parts = ref.split("/").filter(Boolean);
  const last = parts[parts.length - 1];
  return last && /^\d+$/.test(last) ? last : null;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Mismo formato que `toProvetDateParam` de `provetApi.ts`: `YYYY-MM-DD hh:mm+00:00` (UTC). */
function toProvetDateParam(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}+00:00`;
}

function syncWindowDays(): number {
  const raw = process.env.PROVET_SYNC_WINDOW_DAYS;
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
}

// ---------------------------------------------------------------------------
// Auth, limitador y GET
// ---------------------------------------------------------------------------

async function getToken(): Promise<string> {
  const res = await fetch(requireEnv("PROVET_TOKEN_URL"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: requireEnv("PROVET_CLIENT_ID"),
      client_secret: requireEnv("PROVET_CLIENT_SECRET"),
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Auth de Provet falló (HTTP ${res.status}).`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("La respuesta de auth no trae access_token.");
  return data.access_token;
}

interface LedgerEntry {
  calls: number;
  weight: number;
  r429: number;
  stamps: { t: number; w: number }[];
}

const ledger = new Map<string, LedgerEntry>();

function ledgerFor(path: string): LedgerEntry {
  let entry = ledger.get(path);
  if (!entry) {
    entry = { calls: 0, weight: 0, r429: 0, stamps: [] };
    ledger.set(path, entry);
  }
  return entry;
}

/** Ventana deslizante de 60 s con tope del 50 % del límite documentado. */
async function acquire(path: string, weight: number): Promise<void> {
  const entry = ledgerFor(path);
  const cap = Math.max(weight, Math.floor((LIMITS_PER_MIN[path] ?? 60) * SELF_CAP_FRACTION));
  for (;;) {
    const now = Date.now();
    entry.stamps = entry.stamps.filter((s) => now - s.t < WINDOW_MS);
    const used = entry.stamps.reduce((acc, s) => acc + s.w, 0);
    if (used + weight <= cap) {
      entry.stamps.push({ t: now, w: weight });
      entry.calls += 1;
      entry.weight += weight;
      return;
    }
    const oldest = entry.stamps[0];
    const waitMs = oldest ? WINDOW_MS - (now - oldest.t) + 100 : 1000;
    console.error(`  (limitador propio: ${path} al ${Math.round((used / cap) * 100)} % de su tope, espero ${Math.ceil(waitMs / 1000)} s)`);
    await sleep(waitMs);
  }
}

interface ApiResult {
  status: number;
  elapsedMs: number;
  headers: Record<string, string>;
  body: unknown;
  text: string;
}

interface ApiOptions {
  /** Sin `pageSize` no se envía `page_size` (default del endpoint, peso 1). */
  pageSize?: number;
  query?: Record<string, string>;
}

async function api(path: string, token: string, opts: ApiOptions = {}): Promise<ApiResult> {
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  let url = `${base}${path}?page=1`;
  if (opts.pageSize !== undefined) url += `&page_size=${opts.pageSize}`;
  for (const [k, v] of Object.entries(opts.query ?? {})) url += `&${k}=${encodeURIComponent(v)}`;
  const weight = opts.pageSize === undefined ? 1 : Math.ceil(opts.pageSize / DOC_DEFAULT_PAGE_SIZE);

  for (let attempt = 0; ; attempt++) {
    await acquire(path, weight);
    const start = Date.now();
    const res = await fetch(url, {
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (res.status === 429) {
      ledgerFor(path).r429 += 1;
      const retryAfter = Number(res.headers.get("retry-after"));
      if (attempt === 0 && Number.isFinite(retryAfter) && retryAfter > 0 && retryAfter <= RETRY_AFTER_MAX_S) {
        console.error(`  429 en ${path}; Retry-After ${retryAfter} s, reintento una vez.`);
        await sleep(retryAfter * 1000 + 250);
        continue;
      }
    }
    const text = await res.text();
    const elapsedMs = Date.now() - start;
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    const headers: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    return { status: res.status, elapsedMs, headers, body, text };
  }
}

function countOf(r: ApiResult): number | null {
  return isRecord(r.body) && typeof r.body.count === "number" ? r.body.count : null;
}

function rowsOf(r: ApiResult): Record<string, unknown>[] {
  if (!isRecord(r.body) || !Array.isArray(r.body.results)) return [];
  return r.body.results.filter(isRecord);
}

function rowId(row: Record<string, unknown>): string | null {
  return extractId(row.id) ?? extractId(row.url);
}

/** Hasta `n` valores distintos y no nulos, en el orden en que aparecen. */
function pick(values: (string | null)[], n = 3): string[] {
  const out: string[] = [];
  for (const v of values) {
    if (v !== null && !out.includes(v)) out.push(v);
    if (out.length === n) break;
  }
  return out;
}

const pct = (n: number, d: number) => `${((n / d) * 100).toFixed(1).replace(".", ",")} %`;

// ---------------------------------------------------------------------------
// Secciones
// ---------------------------------------------------------------------------

const totals: Record<string, number | null> = {};

async function section1Totals(token: string, L: (s?: string) => void): Promise<void> {
  const days = syncWindowDays();
  const since = toProvetDateParam(new Date(Date.now() - days * 24 * 60 * 60 * 1000));
  const probes: { label: string; path: string; query?: Record<string, string>; key?: string }[] = [
    { label: `/consultation/ (ventana ${days} d, \`modified__gte\`)`, path: "/consultation/", query: { modified__gte: since } },
    { label: "/consultation/ (total)", path: "/consultation/", key: "/consultation/" },
    { label: "/client/", path: "/client/", key: "/client/" },
    { label: "/patient/", path: "/patient/", key: "/patient/" },
    { label: "/invoice/ (total, NC incluidas)", path: "/invoice/", key: "/invoice/" },
    { label: "/invoice/?credit_note__is=true", path: "/invoice/", query: { credit_note__is: "true" } },
    { label: "/phonenumber/", path: "/phonenumber/", key: "/phonenumber/" },
    { label: "/consultationitem/", path: "/consultationitem/", key: "/consultationitem/" },
    { label: "/invoicerow/ (total; la cola pide `invoice__in` con todas las facturas)", path: "/invoicerow/", key: "/invoicerow/" },
  ];
  L("## 1 — Totales por colección (`count` con `page_size=1`)");
  L("");
  L(`Hoy cada lista pide \`page_size=${SYNC_PAGE_SIZE}\` (peso ${SYNC_PAGE_SIZE / DOC_DEFAULT_PAGE_SIZE} por página, documentado) y sigue \`next\` hasta 50 páginas.`);
  L("");
  L("| colección | HTTP | count | páginas @1000 | peso por sondeo | límite/min | peso / límite |");
  L("|---|---|---|---|---|---|---|");
  const counts = new Map<string, number | null>();
  for (const p of probes) {
    console.error(`1 · ${p.label}`);
    const r = await api(p.path, token, { pageSize: 1, query: p.query });
    const count = countOf(r);
    if (p.key) totals[p.key] = count;
    counts.set(p.label, count);
    if (r.status !== 200 || count === null) {
      L(`| ${p.label} | ${r.status} | ${count ?? "no reportado"} | — | — | ${LIMITS_PER_MIN[p.path]} | — |`);
      continue;
    }
    const pages = Math.max(1, Math.ceil(count / SYNC_PAGE_SIZE));
    const weight = pages * (SYNC_PAGE_SIZE / DOC_DEFAULT_PAGE_SIZE);
    const limit = LIMITS_PER_MIN[p.path];
    L(`| ${p.label} | ${r.status} | **${count}** | ${pages} | ${weight} | ${limit} | ${pct(weight, limit)} |`);
  }
  L("");
  L("«peso por sondeo» = una pasada completa de esa colección con `page_size=1000`. «peso / límite» es lo que");
  L("consume **un** dispositivo por sondeo; la cola sondea cada 20 s (3 sondeos/min): multiplicar por 3 para el consumo por minuto.");

  const invoiceTotal = totals["/invoice/"];
  const ncLabel = "/invoice/?credit_note__is=true";
  const ncCount = counts.get(ncLabel) ?? null;
  L("");
  if (invoiceTotal !== null && invoiceTotal !== undefined) {
    L(`**Techo de H-1:** la cola pasa los ids de **todas** las facturas a \`invoice__in\`; hoy hay **${invoiceTotal}** (NC incluidas)`);
    L(`frente a \`MAX_INVOICE_BATCH_IDS = ${MAX_INVOICE_BATCH_IDS}\` → ${pct(invoiceTotal, MAX_INVOICE_BATCH_IDS)} del techo; margen: **${MAX_INVOICE_BATCH_IDS - invoiceTotal}** facturas.`);
    if (invoiceTotal > MAX_INVOICE_BATCH_IDS) L("**El techo YA está superado: la cola falla hoy con `invoice_batch_too_large`.**");
  }
  if (invoiceTotal !== null && invoiceTotal !== undefined && ncCount !== null) {
    L(`Notas crédito según \`credit_note__is=true\`: **${ncCount}** (ordinarias = ${invoiceTotal - ncCount}, válido solo si ese filtro funciona: ver §3).`);
  }
}

// --- 2: OpenAPI -----------------------------------------------------------

const FILTER_CHECKS: { path: string; params: string[] }[] = [
  { path: "/client/", params: ["id__in"] },
  { path: "/patient/", params: ["id__in"] },
  { path: "/phonenumber/", params: ["client__in", "id__in"] },
  {
    path: "/invoice/",
    params: [
      "consultation__in",
      "consultation__is",
      "original_consultation__is",
      "original_consultation__in",
      "credit_note_original_invoice__is",
      "credit_note_original_invoice__in",
      "credit_note__is",
    ],
  },
];

/** Nombres de parámetros de query del GET de cada ruta de lista, o `null` si el OpenAPI no se pudo leer. */
async function loadDeclaredParams(): Promise<{ declared: Map<string, Set<string>>; matchedKeys: Map<string, string[]> } | { error: string }> {
  let schema: unknown;
  try {
    const res = await fetch(OPENAPI_URL, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    schema = await res.json();
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  if (!isRecord(schema) || !isRecord(schema.paths)) return { error: "el documento no trae `paths`" };
  const components = isRecord(schema.components) && isRecord(schema.components.parameters) ? schema.components.parameters : {};

  const resolve = (p: unknown): Record<string, unknown> | null => {
    if (!isRecord(p)) return null;
    if (typeof p.$ref === "string") {
      const name = p.$ref.split("/").pop() ?? "";
      const target = components[name];
      return isRecord(target) ? target : null;
    }
    return p;
  };

  const declared = new Map<string, Set<string>>();
  const matchedKeys = new Map<string, string[]>();
  for (const { path } of FILTER_CHECKS) {
    const names = new Set<string>();
    const keys: string[] = [];
    for (const [key, item] of Object.entries(schema.paths)) {
      // Ruta de lista: termina en `path` y no es un sub-recurso (`/x/{id}/client/`).
      if (key.includes("{") || !(key === path || key.endsWith(path)) || !isRecord(item)) continue;
      const op = item.get;
      if (!isRecord(op)) continue;
      keys.push(key);
      const all = [...(Array.isArray(item.parameters) ? item.parameters : []), ...(Array.isArray(op.parameters) ? op.parameters : [])];
      for (const raw of all) {
        const p = resolve(raw);
        if (p && typeof p.name === "string") names.add(p.name);
      }
    }
    declared.set(path, names);
    matchedKeys.set(path, keys);
  }
  return { declared, matchedKeys };
}

async function section2Declared(L: (s?: string) => void): Promise<void> {
  L("## 2 — Filtros declarados en el OpenAPI");
  L("");
  console.error("2 · leyendo el OpenAPI de developers.provetcloud.com...");
  const loaded = await loadDeclaredParams();
  if ("error" in loaded) {
    L(`**No se pudo leer el OpenAPI** (${loaded.error}). Se omite esta sección: §3 mide igualmente si cada filtro funciona.`);
    L(`Ejecutar desde una red con salida a \`developers.provetcloud.com\`, o revisar a mano ${OPENAPI_URL}.`);
    return;
  }
  L(`Fuente: ${OPENAPI_URL}`);
  L("");
  L("| endpoint | filtro | declarado |");
  L("|---|---|---|");
  for (const { path, params } of FILTER_CHECKS) {
    const names = loaded.declared.get(path) ?? new Set<string>();
    const keys = loaded.matchedKeys.get(path) ?? [];
    for (const param of params) {
      L(`| ${path} | \`${param}\` | ${keys.length === 0 ? "ruta no encontrada en el OpenAPI" : names.has(param) ? "**SÍ**" : "**NO**"} |`);
    }
  }
  L("");
  L("Rutas del OpenAPI que casaron y filtros relacionados que declaran (`consultation|original|credit|id`):");
  L("");
  for (const { path } of FILTER_CHECKS) {
    const names = [...(loaded.declared.get(path) ?? [])].filter((n) => /consultation|original|credit|^id/.test(n)).sort();
    L(`- \`${path}\` ← ${(loaded.matchedKeys.get(path) ?? []).join(", ") || "(ninguna)"}: ${names.length ? names.map((n) => `\`${n}\``).join(", ") : "—"}`);
  }
}

// --- 3: filtros que funcionan ---------------------------------------------

interface FilterTest {
  path: string;
  param: string;
  /** Valores enviados (los `__is` envían uno). */
  values: string[];
  /** Campo de la fila que debe estar en `values`; `credit_note` exige `true`. */
  field: "id" | "client" | "consultation" | "original_consultation" | "credit_note_original_invoice" | "credit_note";
}

function rowSatisfies(row: Record<string, unknown>, t: FilterTest): boolean {
  if (t.field === "credit_note") return row.credit_note === true;
  const actual = t.field === "id" ? rowId(row) : extractId(row[t.field]);
  return actual !== null && t.values.includes(actual);
}

function verdict(status: number, count: number | null, rows: number, pass: number, total: number | null): string {
  if (status !== 200) return `**RECHAZADO** (HTTP ${status})`;
  if (rows === 0) return "**0 FILAS** con ids reales (valor mal formado o filtro roto)";
  if (pass < rows) return `**NO FILTRA** (${rows - pass} de ${rows} filas no cumplen)`;
  if (total !== null && count !== null && count < total) return "**FUNCIONA**";
  return "**INCONCLUSO** (devuelve toda la colección: la muestra la cubre o el filtro se ignora)";
}

async function section3Working(token: string, L: (s?: string) => void): Promise<void> {
  L("## 3 — Filtros que funcionan (filtrado vs sin filtrar + toda fila cumple el filtro)");
  L("");
  L("Muestreo con ids reales del tenant (1 página de 50 por colección, sin filtro):");
  L("");

  console.error("3 · muestreando /consultation/, /phonenumber/ e /invoice/...");
  const consultations = rowsOf(await api("/consultation/", token, { pageSize: 50 }));
  const clientIds = pick(consultations.map((r) => extractId(r.client)));
  const patientIds = pick(consultations.flatMap((r) => (Array.isArray(r.patients) ? r.patients : []).map(extractId)));

  const phones = rowsOf(await api("/phonenumber/", token, { pageSize: 50 }));
  const phoneIds = pick(phones.map(rowId));
  const phoneClientIds = pick(phones.map((r) => extractId(r.client)));

  const invoices = rowsOf(await api("/invoice/", token, { pageSize: 50 }));
  const ordinary = invoices.filter((r) => r.credit_note !== true);
  let creditNotes = invoices.filter((r) => r.credit_note === true);
  let ncSource = "la misma página de `/invoice/`";
  if (creditNotes.length === 0) {
    console.error("3 · sin NC en la muestra; muestreando con credit_note__is=true...");
    creditNotes = rowsOf(await api("/invoice/", token, { pageSize: 50, query: { credit_note__is: "true" } })).filter((r) => r.credit_note === true);
    ncSource = "`/invoice/?credit_note__is=true` (la página sin filtro no traía NC)";
  }
  const consultationIds = pick(ordinary.map((r) => extractId(r.consultation)));
  const ocIds = pick(creditNotes.map((r) => extractId(r.original_consultation)));
  const coiIds = pick(creditNotes.map((r) => extractId(r.credit_note_original_invoice)));

  L(`- consultas leídas: ${consultations.length} → clientes ${clientIds.length ? clientIds.join(", ") : "—"} · pacientes ${patientIds.length ? patientIds.join(", ") : "—"}`);
  L(`- teléfonos leídos: ${phones.length} → ids ${phoneIds.join(", ") || "—"} · clientes ${phoneClientIds.join(", ") || "—"}`);
  L(`- facturas leídas: ${invoices.length} (${ordinary.length} ordinarias) → consultas ${consultationIds.join(", ") || "—"}`);
  L(`- notas crédito muestreadas (${creditNotes.length}, de ${ncSource}) → \`original_consultation\` ${ocIds.join(", ") || "—"} · \`credit_note_original_invoice\` ${coiIds.join(", ") || "—"}`);
  L("");

  const tests: FilterTest[] = [
    { path: "/client/", param: "id__in", values: clientIds, field: "id" },
    { path: "/patient/", param: "id__in", values: patientIds, field: "id" },
    { path: "/phonenumber/", param: "client__in", values: phoneClientIds, field: "client" },
    { path: "/phonenumber/", param: "id__in", values: phoneIds, field: "id" },
    { path: "/invoice/", param: "consultation__in", values: consultationIds, field: "consultation" },
    { path: "/invoice/", param: "consultation__is", values: consultationIds.slice(0, 1), field: "consultation" },
    { path: "/invoice/", param: "original_consultation__is", values: ocIds.slice(0, 1), field: "original_consultation" },
    { path: "/invoice/", param: "original_consultation__in", values: ocIds, field: "original_consultation" },
    { path: "/invoice/", param: "credit_note_original_invoice__is", values: coiIds.slice(0, 1), field: "credit_note_original_invoice" },
    { path: "/invoice/", param: "credit_note_original_invoice__in", values: coiIds, field: "credit_note_original_invoice" },
    { path: "/invoice/", param: "credit_note__is", values: ["true"], field: "credit_note" },
  ];

  L("| endpoint | filtro | valores | HTTP | count filtrado | total sin filtro | filas leídas | cumplen | veredicto |");
  L("|---|---|---|---|---|---|---|---|---|");
  for (const t of tests) {
    if (t.values.length === 0) {
      L(`| ${t.path} | \`${t.param}\` | — | — | — | ${totals[t.path] ?? "—"} | — | — | **SIN MUESTRA** (el tenant no tiene un valor real para probarlo) |`);
      continue;
    }
    console.error(`3 · ${t.path}?${t.param}=${t.values.join(",")}`);
    const r = await api(t.path, token, { pageSize: DOC_DEFAULT_PAGE_SIZE, query: { [t.param]: t.values.join(",") } });
    const rows = rowsOf(r);
    const pass = rows.filter((row) => rowSatisfies(row, t)).length;
    const count = countOf(r);
    const total = totals[t.path] ?? null;
    const partial = count !== null && count > rows.length ? " (solo se verifican las 50 primeras)" : "";
    const rejected = r.status !== 200 ? ` — ${r.text.slice(0, 120).replace(/\s+/g, " ")}` : "";
    L(`| ${t.path} | \`${t.param}\` | ${t.values.join(",")} | ${r.status} | ${count ?? "—"} | ${total ?? "—"} | ${rows.length} | ${pass} | ${verdict(r.status, count, rows.length, pass, total)}${partial}${rejected} |`);
  }
  L("");
  L("Veredictos: **FUNCIONA** = HTTP 200, `count` filtrado < total sin filtrar y toda fila devuelta cumple el filtro.");
  L("**NO FILTRA** = alguna fila no lo cumple (el caso `consultationitem?consultation=`: aceptado e ignorado).");
  L("**INCONCLUSO** = el filtrado devuelve toda la colección; repetir con un tenant mayor antes de fiarse.");
}

// --- 4: page_size por defecto y cabeceras ---------------------------------

const RATE_HEADER = /rate|limit|retry|remaining|reset|quota|throttl/i;

function rateHeaders(h: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(h).filter(([k]) => RATE_HEADER.test(k)));
}

async function section4PageSize(token: string, L: (s?: string) => void): Promise<void> {
  L("## 4 — `page_size` por defecto y cabeceras de rate limit");
  L("");
  L("### 4a — `page_size` por defecto (llamada sin el parámetro)");
  L("");
  L("| endpoint | HTTP | filas devueltas | count | `next` | default |");
  L("|---|---|---|---|---|---|");
  for (const path of Object.keys(LIMITS_PER_MIN)) {
    console.error(`4a · ${path} sin page_size`);
    const r = await api(path, token);
    const rows = rowsOf(r).length;
    const count = countOf(r);
    const hasNext = isRecord(r.body) && typeof r.body.next === "string";
    const conclusive = r.status === 200 && count !== null && count > rows;
    L(`| ${path} | ${r.status} | ${rows} | ${count ?? "—"} | ${hasNext ? "sí" : "no"} | ${conclusive ? `**${rows}** (medido)` : "no concluyente (el total cabe en una página)"} |`);
  }
  L("");
  L("Documentado: 50 (EVIDENCIA §2.10, medido en `/invoice/`, `/invoicerow/`, `/consultationitem/`; no medido en el resto).");

  const PROBE_PATH = "/patient/";
  L("");
  L(`### 4b — Cabeceras de rate limit sobre \`${PROBE_PATH}\` (300/min, el límite más holgado; no \`/invoice/\`)`);
  L("");
  const steps: { label: string; pageSize: number }[] = [
    { label: "0 · línea base `page_size=1`", pageSize: 1 },
    { label: "A · `page_size=1000` (peso documentado 20)", pageSize: 1000 },
    { label: "1 · control `page_size=1`", pageSize: 1 },
    { label: "B · `page_size=50` (peso documentado 1)", pageSize: 50 },
    { label: "2 · control `page_size=1`", pageSize: 1 },
  ];
  const results: { label: string; r: ApiResult; rate: Record<string, string> }[] = [];
  for (const s of steps) {
    console.error(`4b · ${s.label}`);
    const r = await api(PROBE_PATH, token, { pageSize: s.pageSize });
    results.push({ label: s.label, r, rate: rateHeaders(r.headers) });
  }
  L("| paso | HTTP | filas | ms | cabeceras de rate limit |");
  L("|---|---|---|---|---|");
  for (const { label, r, rate } of results) {
    const text = Object.entries(rate).map(([k, v]) => `\`${k}: ${v}\``).join(" · ");
    L(`| ${label} | ${r.status} | ${rowsOf(r).length} | ${r.elapsedMs} | ${text || "—"} |`);
  }
  L("");
  const anyRate = results.some((x) => Object.keys(x.rate).length > 0);
  if (!anyRate) {
    L("**Provet NO expone cabeceras de rate limit en esta respuesta** (ninguna cabecera casa con");
    L(`\`${RATE_HEADER.source}\`). Cabeceras recibidas: ${Object.keys(results[0]?.r.headers ?? {}).sort().join(", ") || "—"}.`);
    L("H-15 solo se puede cerrar capturando un 429 (peso real inferido de cuándo aparece), no por cabeceras.");
  } else {
    L("Variación de las cabeceras numéricas entre pasos consecutivos (la ventana de 60 s es deslizante: una");
    L("recuperación entre pasos puede enmascarar parte del consumo; los pasos 0, A, 1, B, 2 van seguidos):");
    L("");
    L("| cabecera | 0→A | A→1 | 1→B | B→2 |");
    L("|---|---|---|---|---|");
    const names = [...new Set(results.flatMap((x) => Object.keys(x.rate)))];
    for (const name of names) {
      const deltas: string[] = [];
      for (let i = 1; i < results.length; i++) {
        const a = Number(results[i - 1]?.rate[name]);
        const b = Number(results[i]?.rate[name]);
        deltas.push(Number.isFinite(a) && Number.isFinite(b) ? String(b - a) : "—");
      }
      L(`| \`${name}\` | ${deltas.join(" | ")} |`);
    }
    L("");
    L("Hipótesis a contrastar (documentada, no medida): en una cabecera tipo `remaining`, A debería restar ≈ 20 y B ≈ 1;");
    L("el control posterior a A resta además su propio peso (1). Si A resta ≈ 1, el peso por `page_size` no se aplica.");
  }
}

// ---------------------------------------------------------------------------

function ledgerReport(L: (s?: string) => void): void {
  L("## Consumo real de este script");
  L("");
  L("| endpoint | llamadas | peso | límite/min | peso / límite | 429 recibidos |");
  L("|---|---|---|---|---|---|");
  let calls = 0;
  let weight = 0;
  for (const path of Object.keys(LIMITS_PER_MIN)) {
    const e = ledgerFor(path);
    calls += e.calls;
    weight += e.weight;
    L(`| ${path} | ${e.calls} | ${e.weight} | ${LIMITS_PER_MIN[path]} | ${pct(e.weight, LIMITS_PER_MIN[path])} | ${e.r429} |`);
  }
  L(`| **total** | ${calls} | ${weight} | | | |`);
  L("");
  L("Presupuesto de la cabecera del script: peor caso 36 llamadas / peso 55 (los reintentos por 429 no cuentan).");
}

async function main(): Promise<void> {
  const L = (s = "") => console.log(s);
  console.error("Autenticando contra Provet...");
  const token = await getToken();

  L("=".repeat(78));
  L(`T2 — medición de carga de Provet · ${new Date().toISOString()}`);
  L(`Tenant: ${new URL(requireEnv("PROVET_BASE_URL")).host} · ventana de sync: ${syncWindowDays()} d`);
  L("=".repeat(78));

  const sections: [string, () => Promise<void>][] = [
    ["1", () => section1Totals(token, L)],
    ["2", () => section2Declared(L)],
    ["3", () => section3Working(token, L)],
    ["4", () => section4PageSize(token, L)],
  ];
  for (const [name, run] of sections) {
    L("");
    try {
      await run();
    } catch (e) {
      // Una sección caída no tira el informe entero: el resto sigue siendo útil.
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`Sección ${name} falló: ${msg}`);
      L(`**La sección ${name} falló y quedó incompleta:** ${msg}`);
    }
  }
  L("");
  ledgerReport(L);
  L("");
  L("=".repeat(78));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

// Fuerza a TypeScript a tratar este archivo como módulo (no como script
// global): sin esto, sus declaraciones de nivel superior (requireEnv,
// extractId, getToken, main, ...) colisionan con las de los otros scripts de
// medición, que declaran los mismos nombres sin exportar nada.
export {};
