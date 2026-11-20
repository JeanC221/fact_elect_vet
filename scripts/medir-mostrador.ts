/**
 * medir-mostrador.ts — medición READ-ONLY de las ventas de mostrador de Provet y del número de factura.
 * Contexto: reunión del 2026-11-20 (cola «Listas para facturar» solo muestra consultas; la clínica quiere ver
 * también las ventas de mostrador y usar el número de factura de Provet, 11 dígitos, como identificador).
 *
 * NO emite nada, NO escribe en Postgres, NO llama a Siigo. Contra Provet: solo GET (más el POST del token OAuth2).
 *
 * Preguntas:
 *   M1  Clasificación de las facturas Finalized de la ventana: consulta / venta de mostrador / nota crédito /
 *       otra sin consulta. Forma del campo `countersale` (null, booleano, número, URL).
 *   M2  `countersale__is=true` ¿filtra de verdad? (toda fila devuelta debe ser venta de mostrador) y forma de
 *       `GET /countersale/` (claves, estados).
 *   M3  `invoice_number` / `invoice_prefix`: formato por clase, longitud, ¿el número de 11 dígitos es
 *       `invoice_number` solo o prefijo + número?, departamentos, duplicados entre facturas.
 *   M4  Borradores (status 0) sin consulta: ¿traen número? ¿cuántos hay?
 *   M5  Los números que se pasen con --numero=: a qué factura corresponden y por qué campo.
 *   M6  Clientes de la ventana: porcentaje con documento (`id_number`/`vat_number`) y con correo, por clase.
 *   M7  Ítem «CONTROL Y CORTE DE PUNTOS»: ¿hay facturas que traen solo eso? ¿con qué `sum_total`?
 *   M8  Cobertura de filas (`/invoicerow/?invoice__in`) por clase y diagnóstico de las facturas sin filas:
 *       ¿no tienen filas de verdad (`GET /invoice/{id}/` → `invoice_row`) o el filtro no las devolvió?
 *   M10 (solo con --nc) Notas crédito de Provet: ¿de qué clase es su factura original (consulta / venta de mostrador)?
 *       ¿traen `original_consultation`? ¿totales o parciales? Lee cada original con `GET /invoice/{id}/` (≤ 100).
 *   V8.1 (con --nc) NC de venta de mostrador: ¿las parciales traen `credited_invoicerow` en sus filas y apuntan a filas
 *       de la original? ¿Qué son las NC cuya original es otra NC (estado, signo, enlaces)? Con --siigo además: ¿cuántas
 *       tienen NC en Siigo? (solo GET /v1/credit-notes; cruce heurístico por importe y fecha).
 *   M9  Solo ventas de mostrador, en un lote aparte (sin las facturas de hospitalización de 50–255 filas que
 *       saturan el lote de M8): cobertura de filas y ¿Σ sum_total = total_with_vat?
 *
 * PRIVACIDAD: imprime claves, tipos, conteos, formatos y fechas. Nunca nombres, documentos, correos ni teléfonos.
 * Los números de factura solo se imprimen los que usted pasa con --numero y los duplicados. Revise la salida.
 *
 * PRESUPUESTO: tope de 60 llamadas a Provet (límite de /invoice/: 60/min; la medición espacia las páginas).
 *
 * Uso (PowerShell, desde la raíz, con credenciales de PRODUCCIÓN de Provet en `.env.local`):
 *   npx tsx --env-file=.env.local scripts/medir-mostrador.ts --dias=5 --numero=11260011689,11260011698 [--nc --nc-dias=365 [--siigo]] [--dobles] | Out-File -Encoding utf8 medicion-mostrador.txt
 * `medicion-*.txt` está en .gitignore. Después: borrar las credenciales de producción de `.env.local`.
 */

export {}; // módulo: sin esto sus constantes chocan con las de otros scripts (tsconfig incluye scripts/)

const TIMEOUT_MS = 30_000;
const BUDGET = 60;
const NC_BUDGET = 130; // solo con --nc
const DOBLES_BUDGET = 40; // solo con --dobles
const V81_BUDGET = 60; // V8.1: ≤ 4 parciales × 2 lecturas + margen (se suma al de --nc)
const DOBLES_MAX_CONSULTATIONS = 400;
const NC_MAX_ORIGINALS = 100;
const PAGE = 50;
const MAX_INVOICE_PAGES = 4;
const MAX_ROW_BATCHES = 4;
const MAX_ROW_PAGES = 10;
const NO_ROW_PROBES = 5;
const DAY_MS = 86_400_000;
const SPACING_MS = 1_100;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const out: string[] = [];
const L = (s = "") => out.push(s);
const log = (s: string) => console.error(s);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

const relId = (v: unknown): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  const m = s.match(/\/(\d+)\/?$/);
  return m ? m[1] : s || null;
};
const resultsOf = (json: unknown): Rec[] => (isRec(json) && Array.isArray(json.results) ? json.results.filter(isRec) : []);
const str = (v: unknown): string => (v == null ? "" : String(v).trim());
const pattern = (s: string): string => s.replace(/\d/g, "9").replace(/[A-Za-z]/g, "A") || "(vacío)";
const tally = (items: string[]): string =>
  [...items.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>())]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ×${n}`)
    .join(" · ") || "(ninguno)";
const pct = (n: number, d: number): string => (d === 0 ? "n/d" : `${n}/${d} (${Math.round((100 * n) / d)} %)`);

function shapeOf(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return `booleano:${v}`;
  if (typeof v === "number") return "número";
  if (typeof v === "string") return /^https?:\/\//.test(v) ? "URL" : /^\d+$/.test(v) ? "id numérico (texto)" : "texto";
  return Array.isArray(v) ? "lista" : "objeto";
}

// ---------------------------------------------------------------------------
// HTTP con presupuesto (solo GET)
// ---------------------------------------------------------------------------

let calls = 0;
let budget = BUDGET;
let rateLimited = 0;

async function get(url: string, token: string): Promise<{ status: number; json: unknown }> {
  if (calls >= budget) throw new Error(`Presupuesto de Provet (${budget}) agotado.`);
  calls++;
  await sleep(SPACING_MS);
  const res = await fetch(url, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 429) rateLimited++;
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo JSON */
  }
  return { status: res.status, json };
}

async function getToken(): Promise<string> {
  calls++;
  const res = await fetch(requireEnv("PROVET_TOKEN_URL"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: requireEnv("PROVET_CLIENT_ID"), client_secret: requireEnv("PROVET_CLIENT_SECRET") }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Token de Provet: HTTP ${res.status}.`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("La respuesta del token no trae access_token.");
  return data.access_token;
}

async function getAll(url: string, token: string, maxPages: number): Promise<{ rows: Rec[]; count: number | null; truncated: boolean; status: number }> {
  const rows: Rec[] = [];
  let next: string | null = url;
  let pages = 0;
  let count: number | null = null;
  let status = 0;
  while (next && pages < maxPages) {
    const r: { status: number; json: unknown } = await get(next, token);
    status = r.status;
    if (r.status !== 200) break;
    if (pages === 0 && isRec(r.json) && typeof r.json.count === "number") count = r.json.count;
    rows.push(...resultsOf(r.json));
    next = isRec(r.json) && typeof r.json.next === "string" ? r.json.next : null;
    pages++;
  }
  return { rows, count, truncated: next !== null, status };
}

// ---------------------------------------------------------------------------
// Clasificación
// ---------------------------------------------------------------------------

type Klass = "consulta" | "venta de mostrador" | "nota crédito" | "otra sin consulta";
const KLASSES: Klass[] = ["consulta", "venta de mostrador", "nota crédito", "otra sin consulta"];

function classify(inv: Rec): Klass {
  if (inv.credit_note === true) return "nota crédito";
  if (relId(inv.consultation) !== null) return "consulta";
  const cs = inv.countersale;
  return cs !== null && cs !== undefined && cs !== false ? "venta de mostrador" : "otra sin consulta";
}

const numberFields = (inv: Rec): { number: string; prefix: string; joined: string; dashed: string } => {
  const number = str(inv.invoice_number);
  const prefix = str(inv.invoice_prefix);
  return { number, prefix, joined: `${prefix}${number}`, dashed: prefix ? `${prefix}-${number}` : number };
};

// ---------------------------------------------------------------------------
// V8.1 — detalle de las NC de venta de mostrador y de las NC de NC (con --nc; Siigo solo con --siigo)
// ---------------------------------------------------------------------------

interface NcRow {
  note: Rec;
  orig: Rec | null;
  klass: string;
  hasOrigConsultation: boolean;
  partial: boolean | null;
}

const cents = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Math.abs(Number(v)) * 100));
const day = (v: unknown): string => str(v).slice(0, 10);

/** Filas de una factura: `invoice_row` embebido en `GET /invoice/{id}/` (el lote de /invoicerow/ se trunca, medido en M8). */
async function rowsOfInvoice(base: string, token: string, id: string): Promise<{ status: number; rows: Rec[] | null }> {
  const r = await get(`${base}/invoice/${id}/`, token);
  const embedded = isRec(r.json) ? r.json.invoice_row : undefined;
  return { status: r.status, rows: Array.isArray(embedded) ? embedded.filter(isRec) : null };
}

async function siigoNcs(sinceIso: string): Promise<{ ref: string; date: string; cents: number }[]> {
  const { siigoApiBaseUrl } = await import("../src/services/siigoConfig");
  const env = (n: string): string => requireEnv(n);
  const partnerId = env("SIIGO_PARTNER_ID");
  const auth = await fetch(`${siigoApiBaseUrl()}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Partner-Id": partnerId },
    body: JSON.stringify({ username: env("SIIGO_USERNAME"), access_key: env("SIIGO_ACCESS_KEY") }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const token = auth.ok ? ((await auth.json()) as { access_token?: string }).access_token : undefined;
  if (!token) throw new Error(`POST /auth de Siigo: HTTP ${auth.status}.`);
  const found: { ref: string; date: string; cents: number }[] = [];
  const end = new Date(Date.now() + DAY_MS).toISOString().slice(0, 10);
  for (let page = 1; page <= 40; page++) {
    if (page > 1) await sleep(1_000);
    const res = await fetch(`${siigoApiBaseUrl()}/v1/credit-notes?created_start=${sinceIso.slice(0, 10)}&created_end=${end}&page=${page}&page_size=100`, {
      headers: { Accept: "application/json", "Partner-Id": partnerId, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status !== 200) throw new Error(`Siigo GET /v1/credit-notes página ${page}: HTTP ${res.status}.`);
    const body: unknown = await res.json();
    const results = isRec(body) && Array.isArray(body.results) ? body.results.filter(isRec) : [];
    for (const n of results) {
      const c = cents(n.total);
      if (c !== null) found.push({ ref: str(n.name ?? n.id), date: day(n.date), cents: c });
    }
    if (results.length < 100) break;
  }
  return found;
}

async function v81(base: string, token: string, rows: NcRow[], withSiigo: boolean, ncDays: number): Promise<void> {
  budget += V81_BUDGET;
  const sales = rows.filter((r) => r.klass === "venta de mostrador");
  const ncOfNc = rows.filter((r) => r.klass === "nota crédito");
  L("## V8.1 — NC de venta de mostrador, NC de NC y NC en Siigo");

  L(`  (a) NC de venta de mostrador: ${sales.length} (${sales.filter((r) => r.partial === true).length} parciales, ${sales.filter((r) => r.partial === false).length} totales)`);
  for (const r of sales.filter((x) => x.partial === true)) {
    const nid = str(r.note.id);
    const got = await rowsOfInvoice(base, token, nid);
    const credited = got.rows?.filter((x) => relId(x.credited_invoicerow) !== null).length ?? 0;
    const origRows = r.orig ? relId(r.orig.id) : null;
    const orig = origRows ? await rowsOfInvoice(base, token, origRows) : { status: 0, rows: null };
    const origIds = new Set((orig.rows ?? []).map((x) => str(x.id)).concat((orig.rows ?? []).map((x) => relId(x.url) ?? "")));
    const pointing = (got.rows ?? []).filter((x) => origIds.has(relId(x.credited_invoicerow) ?? "∅")).length;
    // Segunda vía: /invoicerow/?invoice__in= (la que sí trae filas en M9; `invoice_row` embebido salió vacío en la 1.ª corrida).
    const probe = async (label: string, id: string | null): Promise<void> => {
      if (!id) {
        L(`      ${label}: sin id`);
        return;
      }
      const rr = await getAll(`${base}/invoicerow/?invoice__in=${id}&page_size=${PAGE}`, token, 3);
      const credRows = rr.rows.filter((x) => relId(x.credited_invoicerow) !== null);
      L(`      ${label} (${id}): HTTP ${rr.status} · filas ${rr.rows.length}${rr.truncated ? " (TRUNCADO)" : ""} · con credited_invoicerow ${credRows.length} · forma ${tally(rr.rows.map((x) => shapeOf(x.credited_invoicerow)))} · claves extra de crédito: ${Object.keys(rr.rows[0] ?? {}).filter((k) => /credit/i.test(k)).join(", ") || "(ninguna)"} · cantidades negativas ${rr.rows.filter((x) => Number(x.quantity) < 0).length} · sum_total negativos ${rr.rows.filter((x) => Number(x.sum_total) < 0).length}`);
      if (label === "filas de la NC") {
        const target = credRows.map((x) => relId(x.credited_invoicerow));
        L(`      · filas acreditadas distintas ${new Set(target).size}/${credRows.length}`);
      }
    };
    L(`    NC ${nid} · ${day(r.note.invoice_date)} · total NC ${r.orig && Math.abs(Number(r.note.total_with_vat)) < Math.abs(Number(r.orig.total_with_vat)) ? "MENOR" : "no menor"} que la original (no se imprimen importes)`);
    await probe("filas de la NC", nid);
    await probe("filas de la original", origRows);
    L(`    NC ${nid} · ${day(r.note.invoice_date)} · HTTP ${got.status} · filas ${got.rows?.length ?? "n/d"} · con credited_invoicerow ${credited} · apuntan a una fila de la original ${pointing} · original: HTTP ${orig.status}, filas ${orig.rows?.length ?? "n/d"}`);
  }
  const totals = sales.filter((r) => r.partial === false);
  L(`    (las ${totals.length} totales no se leen fila a fila: la anulación total no depende de credited_invoicerow)`);

  L(`  (b) NC cuya original es otra NC: ${ncOfNc.length}`);
  for (const r of ncOfNc) {
    const o = r.orig!;
    const oOrigClass = relId(o.credit_note_original_invoice) ? "con enlace propio" : "sin enlace";
    L(`    NC ${str(r.note.id)} (${day(r.note.invoice_date)}, estado ${str(r.note.status)}) → original NC ${str(o.id)} (${day(o.invoice_date)}, estado ${str(o.status)}, ${oOrigClass}) · total NC/original ${str(r.note.total_with_vat) === "" ? "n/d" : Math.sign(Number(r.note.total_with_vat))}/${Math.sign(Number(o.total_with_vat))} (signo) · original_consultation propia ${relId(r.note.original_consultation) !== null ? "sí" : "no"}, de la original ${relId(o.original_consultation) !== null ? "sí" : "no"}`);
  }

  L("  (c) NC de Provet con NC en Siigo (heurística: mismo importe al centavo y fecha a ≤ 15 d, uno a uno; «sin par» = sin par probable)");
  if (!withSiigo) {
    L("    No corrido: agregue --siigo (necesita SIIGO_* de producción; solo GET /v1/credit-notes).");
    L("");
    return;
  }
  const since = new Date(Date.now() - (ncDays + 15) * DAY_MS).toISOString();
  const siigo = await siigoNcs(since);
  const free = new Set(siigo.keys());
  const paired = new Map<Rec, string>();
  for (const r of [...rows].sort((a, b) => day(a.note.invoice_date).localeCompare(day(b.note.invoice_date)))) {
    const c = cents(r.note.total_with_vat);
    let best = -1;
    let bestGap = Infinity;
    for (const k of free) {
      const gap = Math.abs(Date.parse(siigo[k].date) - Date.parse(day(r.note.invoice_date))) / DAY_MS;
      if (c !== null && siigo[k].cents === c && gap <= 15 && gap < bestGap) [best, bestGap] = [k, gap];
    }
    if (best >= 0) {
      free.delete(best);
      paired.set(r.note, siigo[best].ref);
    }
  }
  L(`    NC en Siigo leídas: ${siigo.length} · NC de Provet analizadas: ${rows.length} · con par probable: ${paired.size}`);
  for (const [label, group] of [["venta de mostrador", sales], ["NC de NC", ncOfNc]] as const) {
    L(`    ${label}: ${group.filter((r) => paired.has(r.note)).length}/${group.length} con par probable en Siigo`);
    for (const r of group.filter((x) => !paired.has(x.note))) L(`      sin par: NC ${str(r.note.id)} · ${day(r.note.invoice_date)}`);
  }
  L("");
}

// ---------------------------------------------------------------------------
// Medición
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const arg = (name: string): string | undefined => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const days = Number(arg("dias") ?? "5");
  const withNc = args.includes("--nc");
  const withDobles = args.includes("--dobles");
  const withSiigo = args.includes("--siigo");
  let ncNotes: Rec[] | null = null;
  const ncDays = Number(arg("nc-dias") ?? "365");
  const wanted = (arg("numero") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!Number.isFinite(days) || days < 1 || days > 30) throw new Error("--dias debe estar entre 1 y 30.");

  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const token = await getToken();
  const since = new Date(Date.now() - days * DAY_MS).toISOString();
  L(`# medir-mostrador — ventana ${days} d (desde ${since})`);
  L("");

  // M1 / M3 — facturas Finalized de la ventana
  const fin = await getAll(`${base}/invoice/?status__is=3&invoice_date__gte=${encodeURIComponent(since)}&page_size=${PAGE}&ordering=-invoice_date`, token, MAX_INVOICE_PAGES);
  const invoices = fin.rows;
  L("## M1 — Clasificación de las facturas Finalized");
  L(`GET /invoice/?status__is=3&invoice_date__gte=… → HTTP ${fin.status} · count=${fin.count ?? "n/d"} · leídas ${invoices.length}${fin.truncated ? " (TRUNCADO: hay más páginas)" : ""}`);
  const byClass = new Map<Klass, Rec[]>(KLASSES.map((k) => [k, []]));
  for (const inv of invoices) byClass.get(classify(inv))!.push(inv);
  for (const k of KLASSES) L(`  ${k.padEnd(20)} ${byClass.get(k)!.length}`);
  L(`  Forma de \`countersale\` por clase:`);
  for (const k of KLASSES) L(`    ${k.padEnd(20)} ${tally(byClass.get(k)!.map((i) => shapeOf(i.countersale)))}`);
  L(`  Claves que solo aparecen en ventas de mostrador (vs consultas):`);
  const keysOf = (rows: Rec[]) => new Set(rows.flatMap((r) => Object.keys(r)));
  const csKeys = keysOf(byClass.get("venta de mostrador")!);
  const conKeys = keysOf(byClass.get("consulta")!);
  L(`    ${[...csKeys].filter((k) => !conKeys.has(k)).sort().join(", ") || "(ninguna)"}`);
  L(`  Ventas de mostrador: client presente ${pct(byClass.get("venta de mostrador")!.filter((i) => relId(i.client) !== null).length, byClass.get("venta de mostrador")!.length)}`);
  L("");

  L("## M3 — invoice_number / invoice_prefix");
  for (const k of KLASSES) {
    const rows = byClass.get(k)!;
    if (rows.length === 0) continue;
    const f = rows.map(numberFields);
    L(`  ${k}:`);
    L(`    formato de invoice_number : ${tally(f.map((x) => pattern(x.number)))}`);
    L(`    prefijo (valores)         : ${tally(f.map((x) => x.prefix || "(vacío)"))}`);
    L(`    número solo = 11 dígitos  : ${pct(f.filter((x) => /^\d{11}$/.test(x.number)).length, f.length)}`);
    L(`    prefijo+número = 11 díg.  : ${pct(f.filter((x) => /^\d{11}$/.test(x.joined)).length, f.length)}`);
    L(`    departamento              : ${tally(rows.map((i) => relId(i.department) ?? "(null)"))}`);
  }
  const seen = new Map<string, Rec[]>();
  for (const inv of invoices) {
    const f = numberFields(inv);
    if (!f.number) continue;
    const key = f.joined;
    seen.set(key, [...(seen.get(key) ?? []), inv]);
  }
  const dupes = [...seen].filter(([, rows]) => rows.length > 1);
  L(`  Números repetidos entre facturas de la muestra: ${dupes.length}`);
  for (const [num, rows] of dupes.slice(0, 10)) L(`    ${num} → ${rows.map((r) => `${classify(r)}/dep ${relId(r.department) ?? "?"}/id ${str(r.id)}`).join(" · ")}`);
  L("");

  // M2 — filtro countersale__is y recurso /countersale/
  L("## M2 — Filtro `countersale__is` y recurso /countersale/");
  const probe = await get(`${base}/invoice/?countersale__is=true&status__is=3&invoice_date__gte=${encodeURIComponent(since)}&page_size=${PAGE}`, token);
  const probeRows = resultsOf(probe.json);
  const probeCs = probeRows.filter((r) => classify(r) === "venta de mostrador").length;
  L(`GET /invoice/?countersale__is=true&… → HTTP ${probe.status} · count=${isRec(probe.json) ? String(probe.json.count) : "n/d"} · ${probeRows.length} filas · ${probeCs} son venta de mostrador`);
  L(`  Clases devueltas: ${tally(probeRows.map(classify))}`);
  L(`  Ventas de mostrador de la muestra M1 que el filtro devolvió: ${byClass.get("venta de mostrador")!.filter((i) => probeRows.some((p) => str(p.id) === str(i.id))).length}/${byClass.get("venta de mostrador")!.length}`);
  const csList = await get(`${base}/countersale/?page_size=5`, token);
  L(`GET /countersale/?page_size=5 → HTTP ${csList.status}`);
  const csFirst = resultsOf(csList.json)[0];
  if (csFirst) {
    L(`  Claves: ${Object.keys(csFirst).sort().join(", ")}`);
    L(`  Estados (status) de las 5: ${tally(resultsOf(csList.json).map((r) => str(r.status)))}`);
    L(`  Forma de client / invoice: ${shapeOf(csFirst.client)} / ${shapeOf(csFirst.invoice)}`);
  }
  L("");

  // M4 — borradores sin consulta
  L("## M4 — Borradores (status 0) de la ventana");
  const drafts = await getAll(`${base}/invoice/?status__is=0&modified__gte=${encodeURIComponent(since)}&page_size=${PAGE}`, token, 2);
  L(`HTTP ${drafts.status} · count=${drafts.count ?? "n/d"} · leídos ${drafts.rows.length}${drafts.truncated ? " (TRUNCADO)" : ""}`);
  for (const k of KLASSES) {
    const rows = drafts.rows.filter((r) => classify(r) === k);
    if (rows.length === 0) continue;
    L(`  ${k.padEnd(20)} ${rows.length} · invoice_number ${tally(rows.map((r) => (str(r.invoice_number) ? "con número" : "SIN número")))}`);
  }
  L("");

  // M5 — números pedidos
  L("## M5 — Números pedidos con --numero");
  if (wanted.length === 0) L("  (ninguno: use --numero=11260011689,…)");
  for (const w of wanted) {
    const hit = invoices.find((i) => {
      const f = numberFields(i);
      return f.number === w || f.joined === w || f.dashed === w;
    });
    if (!hit) {
      L(`  ${w}: NO está en la muestra (¿fuera de la ventana o no Finalized?)`);
      continue;
    }
    const f = numberFields(hit);
    const field = f.number === w ? "invoice_number" : f.joined === w ? "invoice_prefix + invoice_number" : "prefijo-número";
    L(`  ${w}: ${classify(hit)} · coincide por ${field} · id ${str(hit.id)} · consulta ${relId(hit.consultation) ?? "null"} · total_with_vat ${str(hit.total_with_vat)} · fecha ${str(hit.invoice_date)}`);
  }
  L("");

  // M6 — clientes
  L("## M6 — Documento y correo de los clientes de la ventana");
  const clientIds = [...new Set(invoices.map((i) => relId(i.client)).filter((v): v is string => v !== null))];
  const clients = new Map<string, Rec>();
  for (let i = 0; i < clientIds.length; i += PAGE) {
    const r = await get(`${base}/client/?id__in=${clientIds.slice(i, i + PAGE).join(",")}&page_size=${PAGE}`, token);
    for (const c of resultsOf(r.json)) clients.set(str(c.id), c);
  }
  L(`  Clientes distintos ${clientIds.length} · devueltos ${clients.size}`);
  for (const k of ["consulta", "venta de mostrador"] as Klass[]) {
    const ids = [...new Set(byClass.get(k)!.map((i) => relId(i.client)).filter((v): v is string => v !== null))];
    const cs = ids.map((id) => clients.get(id)).filter((c): c is Rec => c !== undefined);
    L(`  ${k}: ${cs.length} clientes · con documento ${pct(cs.filter((c) => str(c.id_number) || str(c.vat_number)).length, cs.length)} · con correo ${pct(cs.filter((c) => str(c.email)).length, cs.length)} · con calle ${pct(cs.filter((c) => str(c.street_address)).length, cs.length)}`);
  }
  L("");

  // M7 / M8 — filas de factura
  const candidates = invoices.filter((i) => classify(i) !== "nota crédito");
  const rowsByInvoice = new Map<string, Rec[]>();
  let batches = 0;
  let truncatedBatches = 0;
  for (let i = 0; i < candidates.length && batches < MAX_ROW_BATCHES; i += PAGE, batches++) {
    const ids = candidates.slice(i, i + PAGE).map((c) => str(c.id));
    const r = await getAll(`${base}/invoicerow/?invoice__in=${ids.join(",")}&page_size=${PAGE}`, token, MAX_ROW_PAGES);
    if (r.truncated || r.status !== 200) truncatedBatches++;
    for (const row of r.rows) {
      const id = relId(row.invoice);
      if (id) rowsByInvoice.set(id, [...(rowsByInvoice.get(id) ?? []), row]);
    }
  }
  const covered = candidates.slice(0, batches * PAGE);
  const rowsOf = (inv: Rec): Rec[] => rowsByInvoice.get(str(inv.id)) ?? [];
  const isPoints = (row: Rec) => /corte\s+de\s+puntos/i.test(str(row.name));
  L("## M7 — Ítem «CONTROL Y CORTE DE PUNTOS»");
  const withPoints = covered.filter((inv) => rowsOf(inv).some(isPoints));
  const onlyPoints = withPoints.filter((inv) => rowsOf(inv).every(isPoints));
  L(`  Facturas cubiertas: ${covered.length}/${candidates.length} · lotes truncados o con error: ${truncatedBatches}`);
  L(`  Con el ítem: ${withPoints.length} · SOLO con el ítem: ${onlyPoints.length} · mixtas: ${withPoints.length - onlyPoints.length}`);
  L(`  sum_total del ítem: ${tally(withPoints.flatMap((inv) => rowsOf(inv).filter(isPoints).map((r) => str(r.sum_total))))}`);
  L(`  Forma de \`item\` en esas filas: ${tally(withPoints.flatMap((inv) => rowsOf(inv).filter(isPoints).map((r) => `item=${relId(r.item) ?? "null"}`)))}`);
  L(`  Total (total_with_vat) de las facturas SOLO-ítem: ${tally(onlyPoints.map((inv) => str(inv.total_with_vat)))}`);
  L("");

  L("## M8 — Cobertura de filas por clase");
  for (const k of ["consulta", "venta de mostrador"] as Klass[]) {
    const rows = covered.filter((inv) => classify(inv) === k);
    const withRows = rows.filter((inv) => rowsOf(inv).length > 0);
    const noRows = rows.filter((inv) => rowsOf(inv).length === 0);
    L(`  ${k}: con filas ${pct(withRows.length, rows.length)} · sin filas ${noRows.length} (de ellas total $0: ${noRows.filter((inv) => Number(inv.total_with_vat) === 0).length})`);
    L(`    filas por factura (con filas): ${tally(withRows.map((inv) => String(rowsOf(inv).length)))}`);
  }
  const probes = covered.filter((inv) => rowsOf(inv).length === 0 && Number(inv.total_with_vat) !== 0).slice(0, NO_ROW_PROBES);
  L(`  Diagnóstico de ${probes.length} facturas sin filas y con total ≠ 0 (GET /invoice/{id}/):`);
  for (const inv of probes) {
    const one = await get(`${base}/invoice/${str(inv.id)}/`, token);
    const full = isRec(one.json) ? one.json : {};
    const embedded = full.invoice_row;
    L(`    ${classify(inv)} · HTTP ${one.status} · invoice_row = ${Array.isArray(embedded) ? `lista de ${embedded.length}` : shapeOf(embedded)} · total_with_vat ${str(full.total_with_vat)}`);
  }
  L("");
  L("## M9 — Ventas de mostrador: filas en un lote aparte");
  const counter = covered.filter((inv) => classify(inv) === "venta de mostrador");
  const counterRows = new Map<string, Rec[]>();
  let counterTruncated = 0;
  for (let i = 0; i < counter.length; i += PAGE) {
    const ids = counter.slice(i, i + PAGE).map((c) => str(c.id));
    const r = await getAll(`${base}/invoicerow/?invoice__in=${ids.join(",")}&page_size=${PAGE}`, token, MAX_ROW_PAGES);
    if (r.truncated || r.status !== 200) counterTruncated++;
    for (const row of r.rows) {
      const id = relId(row.invoice);
      if (id) counterRows.set(id, [...(counterRows.get(id) ?? []), row]);
    }
  }
  const withR = counter.filter((inv) => (counterRows.get(str(inv.id)) ?? []).length > 0);
  const withoutR = counter.filter((inv) => (counterRows.get(str(inv.id)) ?? []).length === 0);
  L(`  Ventas de mostrador: ${counter.length} · con filas ${pct(withR.length, counter.length)} · lotes truncados o con error: ${counterTruncated}`);
  const deltas = withR.map((inv) => (counterRows.get(str(inv.id)) ?? []).reduce((a, r) => a + Number(r.sum_total ?? 0), 0) - Number(inv.total_with_vat));
  L(`  Σ sum_total − total_with_vat: iguales ${deltas.filter((d) => Math.abs(d) < 0.005).length}/${deltas.length} · mayor diferencia absoluta ${deltas.length ? Math.max(...deltas.map(Math.abs)) : "n/d"}`);
  L(`  Ítems (name) más repetidos: ${tally(withR.flatMap((inv) => (counterRows.get(str(inv.id)) ?? []).map((r) => str(r.name)))).split(" · ").slice(0, 5).join(" · ")}`);
  L(`  Sin filas tras el lote aparte: ${withoutR.length}`);
  for (const inv of withoutR.slice(0, NO_ROW_PROBES)) {
    const one = await get(`${base}/invoice/${str(inv.id)}/`, token);
    const embedded = isRec(one.json) ? one.json.invoice_row : undefined;
    L(`    HTTP ${one.status} · invoice_row = ${Array.isArray(embedded) ? `lista de ${embedded.length}` : shapeOf(embedded)} · total_with_vat ${isRec(one.json) ? str(one.json.total_with_vat) : "n/d"}`);
  }
  L("");
  if (withNc) {
    budget += NC_BUDGET;
    L("## M10 — Notas crédito de Provet y la clase de su factura original");
    const ncSince = new Date(Date.now() - ncDays * DAY_MS).toISOString();
    const ncList = await getAll(`${base}/invoice/?credit_note__is=true&invoice_date__gte=${encodeURIComponent(ncSince)}&page_size=${PAGE}`, token, 8);
    const notes = ncList.rows.filter((i) => i.credit_note === true);
    ncNotes = notes;
    L(`  Ventana ${ncDays} d · HTTP ${ncList.status} · NC leídas ${notes.length}${ncList.truncated ? " (TRUNCADO)" : ""} · estados: ${tally(notes.map((n) => str(n.status)))}`);
    L(`  Forma de credit_note_original_invoice: ${tally(notes.map((n) => shapeOf(n.credit_note_original_invoice)))}`);
    L(`  NC con consultation propia: ${notes.filter((n) => relId(n.consultation) !== null).length} · con original_consultation: ${pct(notes.filter((n) => relId(n.original_consultation) !== null).length, notes.length)}`);
    const originals = new Map<string, Rec | null>();
    for (const n of notes.slice(0, NC_MAX_ORIGINALS)) {
      const oid = relId(n.credit_note_original_invoice);
      if (!oid || originals.has(oid)) continue;
      const r = await get(`${base}/invoice/${oid}/`, token);
      originals.set(oid, r.status === 200 && isRec(r.json) ? r.json : null);
    }
    const rowsOut: { note: Rec; orig: Rec | null; klass: string; hasOrigConsultation: boolean; partial: boolean | null }[] = notes.slice(0, NC_MAX_ORIGINALS).map((n) => {
      const oid = relId(n.credit_note_original_invoice);
      const orig = oid ? originals.get(oid) ?? null : null;
      const total = Math.abs(Number(n.total_with_vat));
      const origTotal = orig ? Math.abs(Number(orig.total_with_vat)) : NaN;
      return {
        note: n,
        orig,
        klass: !oid ? "sin enlace a la original" : orig === null ? "original no legible" : classify(orig),
        hasOrigConsultation: relId(n.original_consultation) !== null,
        partial: Number.isFinite(total) && Number.isFinite(origTotal) ? total !== origTotal : null,
      };
    });
    L(`  Clase de la factura original: ${tally(rowsOut.map((r) => r.klass))}`);
    for (const k of new Set(rowsOut.map((r) => r.klass))) {
      const of = rowsOut.filter((r) => r.klass === k);
      L(`    ${k}: ${of.length} NC · con original_consultation ${of.filter((r) => r.hasOrigConsultation).length} · parciales ${of.filter((r) => r.partial === true).length} · totales ${of.filter((r) => r.partial === false).length}`);
    }
    L("");
    await v81(base, token, rowsOut, withSiigo, ncDays);
  }

  if (withDobles) {
    budget += DOBLES_BUDGET;
    L("## M11 — ¿Consultas con dos o más facturas Finalized (no NC)?");
    const byConsultation = (rows: Rec[]): Map<string, Rec[]> => {
      const m = new Map<string, Rec[]>();
      for (const inv of rows) {
        const c = relId(inv.consultation);
        if (inv.credit_note === true || c === null) continue;
        m.set(c, [...(m.get(c) ?? []), inv]);
      }
      return m;
    };
    const sample = byConsultation(invoices);
    const sampleDup = [...sample].filter(([, r]) => r.length > 1);
    L(`  (a) Muestra de M1: ${sample.size} consultas con factura Finalized · con 2 o más: ${sampleDup.length}`);
    for (const [c, r] of sampleDup.slice(0, 10)) L(`      consulta ${c} → ${r.length} facturas · totales ${r.map((x) => str(x.total_with_vat)).join(" / ")} · fechas ${r.map((x) => str(x.invoice_date).slice(0, 10)).join(" / ")}`);
    if (ncNotes === null) {
      const ncSince = new Date(Date.now() - ncDays * DAY_MS).toISOString();
      const l = await getAll(`${base}/invoice/?credit_note__is=true&invoice_date__gte=${encodeURIComponent(ncSince)}&page_size=${PAGE}`, token, 8);
      ncNotes = l.rows.filter((i) => i.credit_note === true);
      L(`  NC leídas (${ncDays} d): ${ncNotes.length}${l.truncated ? " (TRUNCADO)" : ""} · HTTP ${l.status}`);
    }
    const consIds = [...new Set(ncNotes.map((n) => relId(n.original_consultation)).filter((v): v is string => v !== null))].slice(0, DOBLES_MAX_CONSULTATIONS);
    L(`  (b) NC con original_consultation: ${pct(ncNotes.filter((n) => relId(n.original_consultation) !== null).length, ncNotes.length)} · consultas distintas ${consIds.length}`);
    const fromNc: Rec[] = [];
    let ncBatchProblems = 0;
    for (let i = 0; i < consIds.length; i += PAGE) {
      const r = await getAll(`${base}/invoice/?consultation__in=${consIds.slice(i, i + PAGE).join(",")}&status__is=3&page_size=${PAGE}`, token, 3);
      if (r.truncated || r.status !== 200) ncBatchProblems++;
      fromNc.push(...r.rows);
    }
    const grouped = byConsultation(fromNc);
    const dup = [...grouped].filter(([, r]) => r.length > 1);
    const dist = tally([...grouped.values()].map((r) => String(r.length)));
    L(`      consultas con factura Finalized: ${grouped.size}/${consIds.length} · facturas por consulta: ${dist} · lotes truncados o con error: ${ncBatchProblems}`);
    L(`      consultas con 2 o más Finalized (no NC): ${dup.length}`);
    for (const [c, r] of dup.slice(0, 10)) L(`        consulta ${c} → ${r.length} facturas · fechas ${r.map((x) => str(x.invoice_date).slice(0, 10)).join(" / ")} · totales ${r.map((x) => str(x.total_with_vat)).join(" / ")} · números ${r.map((x) => str(x.invoice_number)).join(" / ")}`);
    L(`  Veredicto: ${sampleDup.length + dup.length > 0 ? "EXISTEN consultas con 2+ Finalized: V2.2 necesita el bloqueo en español." : "0 casos en las dos fuentes: sin evidencia para V2.2; el bloqueo queda como defensa documentada (Evidence gate), no se programa un guard sin caso."}`);
    L("");
  }

  L(`Llamadas a Provet: ${calls} (tope ${BUDGET}) · 429: ${rateLimited}`);
}

main()
  .then(() => console.log(out.join("\n")))
  .catch((e: unknown) => {
    console.log(out.join("\n"));
    log(`ERROR: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  });
