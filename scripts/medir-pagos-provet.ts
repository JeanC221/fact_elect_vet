/**
 * medir-pagos-provet.ts — medición de SOLO LECTURA (fase P, rama «C»: pagos desde Provet).
 * Contexto: docs/AUDIT_REPORT.md §17–§18. Pregunta: ¿los pagos de `GET /invoicepayment/` de Provet de
 * PRODUCCIÓN coinciden (valor y forma) con los recibos de caja de Siigo de consultas ya facturadas a mano?
 *
 * Por cada consulta de `--consultas=<id,id,…>`:
 *   a) `GET /invoice/?consultation__in=<id>` → id, status, credit_note, total_with_vat, date_paid, due_sum, client_due_sum.
 *   b) `GET /invoicepayment/?<filtro>=<id de factura>` → por pago: payment_type (enumerado), payment_method (solo id),
 *      valor, fecha, si es negativo/cancelado.
 *   c) Si `/invoicepayment/` da 403/404: alternativas de LECTURA del índice de la referencia (campos de la propia
 *      factura; `GET /unallocatedpayment/` para prepagos). Nada fuera del índice.
 *
 * FILTRO: la referencia no declara filtros de `/invoicepayment/`. Antes de usarlo se VERIFICA con la 1.ª factura:
 * `count` con y sin filtro + que toda fila devuelta pertenezca a la factura. Si ningún candidato filtra, se dice
 * y NO se pagina la colección entera (solo se piden `count` y 1 fila).
 *
 * SOLO GET (más el POST del token OAuth, que no crea nada). Cualquier otro método lanza error.
 * PRIVACIDAD: imprime ids numéricos de consulta/factura/pago, recuentos, enumerados y valores monetarios ligados
 * a ESOS ids (necesarios para el cruce valor a valor con los RC). Nunca nombres, documentos, correos, teléfonos ni
 * texto libre. Revise la salida antes de pegarla.
 *
 * RITMO: ≤ 60/min (pausa de 1,1 s entre peticiones) y tope duro en código (REQUEST_BUDGET). Ante un 429 se detiene
 * e imprime lo medido hasta ese punto.
 *
 * Sin ids: `--dias=3 --max=12` busca solo las consultas con factura Finalized de los últimos días (para casarlas con Siigo por fecha y total).
 *
 * Uso (credenciales de PRODUCCIÓN solo en .env.local; borrarlas después de medir):
 *   npx tsx --env-file=.env.local scripts/medir-pagos-provet.ts --consultas=16471,16480,16502
 *
 * Variables: PROVET_BASE_URL, PROVET_TOKEN_URL, PROVET_CLIENT_ID, PROVET_CLIENT_SECRET (las de la app).
 */

const TIMEOUT_MS = 30_000;
const PACE_MS = 1_100;
const MAX_CONSULTAS = 15;
const PAYMENT_PAGE_SIZE = 100;
const MAX_PAYMENT_PAGES = 2;
const REQUEST_BUDGET = 120;

/** Enum publicado de `invoicepayment.payment_type` (docs/apis/API_PROVET_CLOUD_GUIAS.md §1.6). 8 = prepago (medido, §2.11-quinquies). */
const ENUM_PAYMENT_TYPE: Record<number, string> = {
  0: "tarjeta",
  1: "efectivo",
  2: "transferencia",
  3: "redondeo",
  4: "cheque",
  5: "vale",
  6: "factura consolidada",
  7: "pago móvil",
  8: "prepago",
  9: "tarjeta regalo",
  10: "financiera",
  11: "otro",
  12: "factura de crédito",
  15: "reclamación de seguro",
};
const PUBLISHED_ENUM = new Set([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 15]);
const INVOICE_STATUS: Record<string, string> = { "0": "Draft", "1": "Sent", "2": "Open", "3": "Finalized", "4": "Invoicing", "99": "Voided" };

/** Candidatos de filtro por factura (ninguno está declarado en la referencia; se verifica antes de usar). */
const FILTER_CANDIDATES = ["invoice__in", "invoice__is", "invoice"];
const INVOICE_LINK_KEYS = ["invoice", "invoice_id"];
const AMOUNT_KEYS = ["paid", "amount", "sum", "payment_sum", "value", "total"];
const DATE_KEYS = ["payment_date", "date", "paid_date", "date_paid", "created"];

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const out: string[] = [];
const L = (s = "") => out.push(s);
const log = (s: string) => console.error(s);

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

/** Id de una referencia (`…/invoice/123/` o 123). */
const relId = (v: unknown): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  const m = s.match(/\/(\d+)\/?$/);
  return m ? m[1] : /^\d+$/.test(s) ? s : null;
};

const numOf = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const cents = (v: unknown): number | null => {
  const n = numOf(v);
  return n === null ? null : Math.round(n * 100);
};
const money = (c: number | null): string => (c === null ? "n/d" : (c / 100).toFixed(2));
/** Solo enumerados cortos y seguros; nunca texto libre. */
const safeEnum = (v: unknown): string => {
  if (typeof v === "number") return String(v);
  return typeof v === "string" && /^[A-Za-z0-9_ -]{0,30}$/.test(v) ? v : `(${typeof v})`;
};

let requestCount = 0;
let rateLimited = false;

class Stop extends Error {}

async function get(url: string, token: string): Promise<{ status: number; body: unknown }> {
  if (requestCount >= REQUEST_BUDGET) throw new Stop(`Presupuesto de ${REQUEST_BUDGET} peticiones agotado.`);
  await sleep(PACE_MS);
  requestCount++;
  const res = await fetch(url, {
    method: "GET",
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 429) {
    rateLimited = true;
    throw new Stop(`429 en la petición ${requestCount} (Retry-After: ${res.headers.get("retry-after") ?? "ausente"}).`);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* cuerpo no JSON: el informe lo dirá por el status */
  }
  return { status: res.status, body };
}

const resultsOf = (b: unknown): Rec[] => (isRec(b) && Array.isArray(b.results) ? b.results.filter(isRec) : []);
const countOf = (b: unknown): number | null => (isRec(b) && typeof b.count === "number" ? b.count : null);
const nextOf = (b: unknown): string | null => (isRec(b) && typeof b.next === "string" ? b.next : null);

async function getToken(): Promise<string> {
  const res = await fetch(requireEnv("PROVET_TOKEN_URL"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: requireEnv("PROVET_CLIENT_ID"), client_secret: requireEnv("PROVET_CLIENT_SECRET") }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Auth de Provet falló (HTTP ${res.status}).`);
  const token = ((await res.json()) as { access_token?: string }).access_token;
  if (!token) throw new Error("La respuesta de auth no trae access_token.");
  return token;
}

/** Modo sin ids: `--dias=N [--max=M]` busca solas las consultas Finalized (10) modificadas en los últimos N días. */
function parseRecent(argv: string[]): { dias: number; max: number } | null {
  const d = argv.find((a) => a.startsWith("--dias="))?.slice("--dias=".length);
  if (d === undefined) return null;
  const dias = Number(d);
  const max = Number(argv.find((a) => a.startsWith("--max="))?.slice("--max=".length) ?? 12);
  if (!Number.isInteger(dias) || dias < 1 || dias > 14) throw new Error("--dias debe ser un entero entre 1 y 14.");
  if (!Number.isInteger(max) || max < 1 || max > MAX_CONSULTAS) throw new Error(`--max debe ser un entero entre 1 y ${MAX_CONSULTAS}.`);
  return { dias, max };
}

/**
 * Consultas con factura Finalized (status 3, no NC) modificadas en los últimos N días. Igual que la cola, "Finalized"
 * es el estado de la FACTURA (provetToQueue.ts), no de la consulta. Orden `-modified`, máx. 2 páginas de consultas
 * (100) + 2 llamadas de facturas (lotes de 50 ids).
 */
async function findRecentFinalized(base: string, token: string, dias: number, max: number): Promise<string[]> {
  const since = new Date(Date.now() - dias * 86_400_000).toISOString();
  const consIds: string[] = [];
  let url: string | null = `${base}/consultation/?page=1&page_size=50&ordering=-modified&modified__gte=${encodeURIComponent(since)}`;
  for (let page = 1; url && page <= 2; page++) {
    const res = await get(url, token);
    if (res.status !== 200) throw new Stop(`/consultation/ respondió HTTP ${res.status}.`);
    for (const c of resultsOf(res.body)) {
      const id = relId(c.id);
      if (id) consIds.push(id);
    }
    url = nextOf(res.body);
  }
  log(`  ${consIds.length} consultas modificadas en la ventana; buscando facturas Finalized...`);
  const withFinal = new Set<string>();
  for (let i = 0; i < consIds.length; i += 50) {
    const res = await get(`${base}/invoice/?page=1&page_size=50&consultation__in=${consIds.slice(i, i + 50).join(",")}`, token);
    if (res.status !== 200) throw new Stop(`/invoice/ respondió HTTP ${res.status}.`);
    for (const inv of resultsOf(res.body)) {
      const cid = relId(inv.consultation);
      if (cid && numOf(inv.status) === 3 && inv.credit_note !== true) withFinal.add(cid);
    }
  }
  log(`  ${withFinal.size} con factura Finalized.`);
  return consIds.filter((id) => withFinal.has(id)).slice(0, max);
}

function parseArgs(argv: string[]): string[] {
  if (parseRecent(argv)) return [];
  const raw = argv.find((a) => a.startsWith("--consultas="))?.slice("--consultas=".length) ?? "";
  const ids = [...new Set(raw.split(",").map((s) => s.trim()).filter(Boolean))];
  if (ids.length === 0) throw new Error("Falta --consultas=<id,id,…> (ids numéricos de consultas Finalized ya facturadas en Siigo).");
  const bad = ids.find((s) => !/^\d{1,12}$/.test(s));
  if (bad !== undefined) throw new Error(`«${bad}» no es un id numérico de consulta.`);
  if (ids.length > MAX_CONSULTAS) throw new Error(`Máximo ${MAX_CONSULTAS} consultas (recibió ${ids.length}).`);
  return ids;
}

/** Primera clave de `keys` presente en la fila. */
const firstKey = (row: Rec, keys: string[]): string | null => keys.find((k) => k in row) ?? null;

interface PaymentFields {
  linkKey: string | null;
  amountKey: string | null;
  dateKey: string | null;
  cancelKeys: string[];
}

function detectFields(row: Rec): PaymentFields {
  return {
    linkKey: firstKey(row, INVOICE_LINK_KEYS),
    amountKey: AMOUNT_KEYS.find((k) => k in row && numOf(row[k]) !== null) ?? null,
    dateKey: firstKey(row, DATE_KEYS),
    cancelKeys: Object.keys(row).filter((k) => /cancel|void|revers/i.test(k)),
  };
}

interface PaymentView {
  id: string;
  type: number | null;
  method: string | null;
  cents: number | null;
  date: string | null;
  cancelled: boolean;
  unalloc: string | null;
}

function viewPayment(row: Rec, f: PaymentFields): PaymentView {
  const c = f.amountKey ? cents(row[f.amountKey]) : null;
  const flagged = f.cancelKeys.some((k) => row[k] === true || (typeof row[k] === "string" && row[k] !== "") || (typeof row[k] === "number" && row[k] !== 0));
  const date = f.dateKey && typeof row[f.dateKey] === "string" ? (row[f.dateKey] as string).slice(0, 10) : null;
  return {
    id: relId(row.id) ?? "?",
    type: numOf(row.payment_type),
    method: relId(row.payment_method),
    cents: c,
    date,
    cancelled: (c !== null && c < 0) || flagged,
    unalloc: relId(row.unallocated_payment),
  };
}

const typeLabel = (t: number | null): string => (t === null ? "n/d" : `${t} ${ENUM_PAYMENT_TYPE[t] ?? "FUERA DEL ENUM"}`);

function shapeLines(row: Rec): string[] {
  return Object.entries(row)
    .map(([k, v]) => `${k}:${v === null ? "null" : Array.isArray(v) ? "array" : typeof v}`)
    .sort();
}

interface FilterVerdict {
  status: number | null;
  param: string | null;
  fields: PaymentFields | null;
  total: number | null;
}

/** Verifica con una factura real qué candidato filtra de verdad. NO pagina la colección entera. */
async function probePaymentFilter(base: string, token: string, invoiceId: string): Promise<FilterVerdict> {
  L("## Filtro de `/invoicepayment/` por factura (verificación)");
  const bare = await get(`${base}/invoicepayment/?page=1&page_size=1`, token);
  if (bare.status !== 200) {
    L(`Sin filtro: HTTP ${bare.status} → no se puede verificar ningún filtro.`);
    L();
    return { status: bare.status, param: null, fields: null, total: null };
  }
  const total = countOf(bare.body);
  const sample = resultsOf(bare.body)[0];
  L(`Sin filtro: HTTP 200 · count=${total ?? "n/d"} (la colección entera NO se pagina).`);
  if (!sample) {
    L("La colección está vacía: no hay forma de verificar el filtro ni de leer pagos.");
    L();
    return { status: 200, param: null, fields: null, total };
  }
  const fields = detectFields(sample);
  L(`Claves de un pago (nombre:tipo): ${shapeLines(sample).join(" · ")}`);
  L(`Campos detectados: vínculo a factura=${fields.linkKey ?? "NO ENCONTRADO"} · importe=${fields.amountKey ?? "NO ENCONTRADO"} · fecha=${fields.dateKey ?? "NO ENCONTRADA"} · marcas de cancelación=${fields.cancelKeys.join(",") || "(ninguna)"}`);
  if (!fields.linkKey) {
    L("Sin campo que apunte a la factura no se puede comprobar que un filtro devuelva SOLO los pagos de esa factura ⇒ no se confía en ningún filtro.");
    L();
    return { status: 200, param: null, fields, total };
  }
  L(`Probando candidatos con la factura #${invoiceId}:`);
  let chosen: string | null = null;
  for (const param of FILTER_CANDIDATES) {
    const res = await get(`${base}/invoicepayment/?page=1&page_size=${PAYMENT_PAGE_SIZE}&${param}=${invoiceId}`, token);
    if (res.status !== 200) {
      L(`  ${param.padEnd(12)} HTTP ${res.status}`);
      continue;
    }
    const rows = resultsOf(res.body);
    const count = countOf(res.body);
    const foreign = rows.filter((r) => relId(r[fields.linkKey as string]) !== invoiceId).length;
    const ignored = total !== null && count === total;
    const works = !ignored && count !== null && foreign === 0 && (total === null || count < total);
    L(`  ${param.padEnd(12)} HTTP 200 · count=${count ?? "n/d"} · filas=${rows.length} · de otra factura=${foreign} · ${ignored ? "IGNORADO (count = total)" : works ? "FUNCIONA" : "NO es fiable"}`);
    if (works && !chosen) chosen = param;
  }
  L(chosen ? `→ Se usa \`${chosen}\`.` : "→ NINGÚN candidato filtra por factura: no se leen pagos por factura (no se pagina la colección entera).");
  L();
  return { status: 200, param: chosen, fields, total };
}

interface InvoiceRow {
  id: string;
  status: string;
  creditNote: boolean;
  totalCents: number | null;
  invoiceDate: string | null;
  datePaid: string | null;
  dueSum: number | null;
  clientDueSum: number | null;
  rec: Rec;
}

function viewInvoice(r: Rec): InvoiceRow {
  return {
    id: relId(r.id) ?? "?",
    status: safeEnum(r.status),
    creditNote: r.credit_note === true,
    totalCents: cents(r.total_with_vat),
    invoiceDate: typeof r.invoice_date === "string" ? r.invoice_date.slice(0, 10) : null,
    datePaid: typeof r.date_paid === "string" ? r.date_paid.slice(0, 10) : null,
    dueSum: cents(r.due_sum),
    clientDueSum: cents(r.client_due_sum),
    rec: r,
  };
}

async function readInvoices(base: string, token: string, consultationId: string): Promise<InvoiceRow[] | { status: number }> {
  const res = await get(`${base}/invoice/?page=1&page_size=50&consultation__in=${consultationId}`, token);
  if (res.status !== 200) return { status: res.status };
  return resultsOf(res.body).map(viewInvoice);
}

async function readPayments(base: string, token: string, v: FilterVerdict, invoiceId: string): Promise<{ rows: PaymentView[]; status: number; complete: boolean; foreign: number }> {
  const fields = v.fields as PaymentFields;
  const rows: PaymentView[] = [];
  let foreign = 0;
  let url: string | null = `${base}/invoicepayment/?page=1&page_size=${PAYMENT_PAGE_SIZE}&${v.param}=${invoiceId}`;
  for (let page = 1; url; page++) {
    const res = await get(url, token);
    if (res.status !== 200) return { rows, status: res.status, complete: false, foreign };
    for (const r of resultsOf(res.body)) {
      if (fields.linkKey && relId(r[fields.linkKey]) !== invoiceId) foreign++;
      else rows.push(viewPayment(r, fields));
    }
    url = nextOf(res.body);
    if (url && page >= MAX_PAYMENT_PAGES) return { rows, status: 200, complete: false, foreign };
  }
  return { rows, status: 200, complete: true, foreign };
}

async function alternatives(base: string, token: string, invoices: InvoiceRow[]): Promise<void> {
  L("## Alternativas de lectura (c) — `/invoicepayment/` no se pudo leer");
  const keyRe = /payment|paid|due|prepay|balance/i;
  const sample = invoices[0]?.rec;
  if (sample) {
    const hits = Object.keys(sample).filter((k) => keyRe.test(k));
    L(`Campos de la propia factura con aire de pago (nombre:tipo): ${hits.map((k) => `${k}:${Array.isArray(sample[k]) ? "array" : typeof sample[k]}`).join(" · ") || "(ninguno)"}`);
  }
  const res = await get(`${base}/unallocatedpayment/?page=1&page_size=1`, token);
  L(`GET /unallocatedpayment/ → HTTP ${res.status}${res.status === 200 ? ` · count=${countOf(res.body) ?? "n/d"}` : ""}`);
  const row = resultsOf(res.body)[0];
  if (row) L(`  Claves (nombre:tipo): ${shapeLines(row).join(" · ")}`);
  L("(Sin pagos por factura no se puede cruzar con los RC. No se prueban rutas fuera del índice de la referencia.)");
  L();
}

interface Tally {
  consultas: number;
  sinFactura: number;
  facturas: number;
  conPago: number;
  sumaIgual: number;
  sumaDistinta: number;
  tiposPorFactura: Map<string, number>;
  tipos: Map<string, number>;
  fueraEnum: Set<number>;
  conPrepago: number;
  mezcla: number;
  conNegativo: number;
  sinTipo: number;
  ajenos: number;
}

const PREPAY_MAX = 40;

/** Sigue `invoicepayment.unallocated_payment` → `GET /unallocatedpayment/{id}/` (índice de la referencia): ¿el prepago de origen trae la forma de pago real? */
async function prepaySection(base: string, token: string, refs: Map<string, { payments: number; invoices: Set<string> }>): Promise<void> {
  if (refs.size === 0) return;
  L("## Prepagos de origen (`unallocated_payment` de cada pago de tipo prepago)");
  const ids = [...refs.keys()].slice(0, PREPAY_MAX);
  if (refs.size > ids.length) L(`(${refs.size} prepagos distintos; se leen ${ids.length})`);
  const rows: string[] = [];
  const types = new Map<string, number>();
  let shapePrinted = false;
  for (const id of ids) {
    const res = await get(`${base}/unallocatedpayment/${id}/`, token);
    const ref = refs.get(id) as { payments: number; invoices: Set<string> };
    if (res.status !== 200 || !isRec(res.body)) {
      rows.push(`| #${id} | HTTP ${res.status} | | | | | | ${ref.payments} pago(s) en ${ref.invoices.size} factura(s) |`);
      continue;
    }
    const b = res.body;
    if (!shapePrinted) {
      shapePrinted = true;
      L(`Claves de un prepago (nombre:tipo): ${shapeLines(b).join(" · ")}`);
      L();
    }
    const t = numOf(b.payment_type);
    const label = typeLabel(t);
    types.set(label, (types.get(label) ?? 0) + 1);
    const date = ["date_added", "created"].map((k) => b[k]).find((v) => typeof v === "string") as string | undefined;
    rows.push(
      `| #${id} | ${label} | método#${relId(b.payment_method) ?? "n/d"} | ${money(cents(b.paid))} | ${money(cents(b.unused_amount))} | ${date ? date.slice(0, 10) : "s/f"} | ${b.status === null || b.status === undefined ? "—" : safeEnum(b.status)} | ${ref.payments} pago(s) en ${ref.invoices.size} factura(s) |`,
    );
  }
  L("| prepago | payment_type | método | paid | unused_amount | fecha | status | usado por |");
  L("|---|---|---|---|---|---|---|---|");
  for (const r of rows) L(r);
  L();
  L(`payment_type de los prepagos: ${[...types.entries()].sort().map(([k, n]) => `${k}: ${n}`).join(" · ") || "(ninguno leído)"}`);
  L();
}

async function main(): Promise<void> {
  const ids = parseArgs(process.argv.slice(2));
  const recent = parseRecent(process.argv.slice(2));
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  log("Autenticando contra Provet...");
  const token = await getToken();
  if (recent) {
    log("Buscando consultas Finalized recientes...");
    ids.push(...(await findRecentFinalized(base, token, recent.dias, recent.max)));
    if (ids.length === 0) throw new Error("No hay consultas con factura Finalized en esa ventana; amplíe --dias.");
  }

  L("# Rama C — pagos desde Provet (solo lectura)");
  L(`Fecha: ${new Date().toISOString()} · host: ${new URL(base).host} · consultas: ${ids.length}${recent ? ` (buscadas: últimos ${recent.dias} d, con factura Finalized, máx ${recent.max}; use fecha y total para casarlas con Siigo)` : ""}`);
  L("Solo GET. Nada se escribe en Provet ni en Siigo.");
  L();

  const t: Tally = {
    consultas: ids.length,
    sinFactura: 0,
    facturas: 0,
    conPago: 0,
    sumaIgual: 0,
    sumaDistinta: 0,
    tiposPorFactura: new Map(),
    tipos: new Map(),
    fueraEnum: new Set(),
    conPrepago: 0,
    mezcla: 0,
    conNegativo: 0,
    sinTipo: 0,
    ajenos: 0,
  };
  let permission = "no medido";
  let verdict: FilterVerdict = { status: null, param: null, fields: null, total: null };
  let probed = false;
  const perInvoice: string[] = [];
  const allInvoices: InvoiceRow[] = [];
  const stopNote: string[] = [];
  const prepayRefs = new Map<string, { payments: number; invoices: Set<string> }>();

  try {
    for (const [i, cid] of ids.entries()) {
      log(`Consulta ${i + 1}/${ids.length} (#${cid})...`);
      const inv = await readInvoices(base, token, cid);
      if (!Array.isArray(inv)) {
        perInvoice.push(`| #${cid} | — | — | — | — | — | — | — | HTTP ${inv.status} en /invoice/ |`);
        continue;
      }
      if (inv.length === 0) {
        t.sinFactura++;
        perInvoice.push(`| #${cid} | — | — | — | — | — | — | — | sin factura |`);
        continue;
      }
      allInvoices.push(...inv);

      if (!probed) {
        probed = true;
        const first = inv.find((x) => !x.creditNote) ?? inv[0];
        verdict = await probePaymentFilter(base, token, first.id);
        permission = verdict.status === 200 ? "concedido (200)" : `NO: HTTP ${verdict.status}`;
      }

      for (const f of inv) {
        t.facturas++;
        const head = `| #${cid} | #${f.id} | ${f.status}${INVOICE_STATUS[f.status] ? ` ${INVOICE_STATUS[f.status]}` : ""}${f.creditNote ? " NC" : ""} | ${money(f.totalCents)} | ${f.invoiceDate ?? "—"} | ${f.datePaid ?? "—"} | ${money(f.clientDueSum)}/${money(f.dueSum)} |`;
        if (!verdict.param || !verdict.fields) {
          perInvoice.push(`${head} n/d | n/d | pagos no leídos |`);
          continue;
        }
        const p = await readPayments(base, token, verdict, f.id);
        if (p.status !== 200) {
          perInvoice.push(`${head} n/d | n/d | HTTP ${p.status} en /invoicepayment/ |`);
          continue;
        }
        t.ajenos += p.foreign;
        if (p.rows.length > 0) t.conPago++;
        const sum = p.rows.reduce((a, r) => a + (r.cents ?? 0), 0);
        const unknownAmount = p.rows.some((r) => r.cents === null);
        const equal = f.totalCents !== null && !unknownAmount && sum === f.totalCents;
        if (p.rows.length > 0) {
          if (equal) t.sumaIgual++;
          else t.sumaDistinta++;
        }
        const kinds = new Set<string>();
        for (const r of p.rows) {
          if (r.unalloc) {
            const ref = prepayRefs.get(r.unalloc) ?? { payments: 0, invoices: new Set<string>() };
            ref.payments++;
            ref.invoices.add(f.id);
            prepayRefs.set(r.unalloc, ref);
          }
          const label = typeLabel(r.type);
          t.tipos.set(label, (t.tipos.get(label) ?? 0) + 1);
          if (r.type === null) t.sinTipo++;
          else {
            kinds.add(String(r.type));
            if (!PUBLISHED_ENUM.has(r.type) && r.type !== 8) t.fueraEnum.add(r.type);
          }
        }
        if (kinds.has("8")) t.conPrepago++;
        if (kinds.size > 1) t.mezcla++;
        if (p.rows.some((r) => r.cancelled)) t.conNegativo++;
        const key = [...kinds].sort((a, b) => Number(a) - Number(b)).join("+") || "—";
        t.tiposPorFactura.set(key, (t.tiposPorFactura.get(key) ?? 0) + 1);
        const detail = p.rows
          .map((r) => `pago#${r.id}: tipo ${typeLabel(r.type)}, método#${r.method ?? "n/d"}, ${money(r.cents)}, ${r.date ?? "s/f"}${r.cancelled ? ", NEGATIVO/CANCELADO" : ""}`)
          .join("; ");
        perInvoice.push(`${head} ${p.rows.length}${p.complete ? "" : "+"} | ${p.rows.length === 0 ? "—" : `${money(sum)} ${equal ? "=" : "≠"} total`} | ${detail || "sin pagos"} |`);
      }
    }
    if (probed && !verdict.param) await alternatives(base, token, allInvoices);
    await prepaySection(base, token, prepayRefs);
  } catch (e) {
    if (e instanceof Stop) stopNote.push(e.message);
    else {
      console.log(out.join("\n"));
      throw e;
    }
  }

  L("## Por factura");
  L("Columnas: consulta · factura · status · total_with_vat · invoice_date · date_paid · client_due_sum/due_sum · nº de pagos (+ = más páginas sin leer) · Σ pagos vs total · detalle.");
  L();
  L("| consulta | factura | status | total | fecha factura | date_paid | pendiente cliente/total | nº pagos | Σ vs total | detalle |");
  L("|---|---|---|---|---|---|---|---|---|---|");
  for (const l of perInvoice) L(l);
  L();

  L("## Resumen");
  L("| Pregunta | Resultado |");
  L("|---|---|");
  L(`| ¿Permiso de lectura concedido? | ${permission} |`);
  L(`| Filtro por factura que funciona | ${verdict.param ?? "ninguno verificado"} |`);
  L(`| Consultas medidas / sin factura | ${t.consultas} / ${t.sinFactura} |`);
  L(`| Facturas leídas | ${t.facturas} |`);
  L(`| Facturas con ≥ 1 pago | ${t.conPago} de ${t.facturas} |`);
  L(`| Σ pagos == total_with_vat | igual: ${t.sumaIgual} · distinta: ${t.sumaDistinta} |`);
  L(`| payment_type (pagos) | ${[...t.tipos.entries()].sort().map(([k, n]) => `${k}: ${n}`).join(" · ") || "(ninguno)"} |`);
  L(`| Combinación de tipos por factura | ${[...t.tiposPorFactura.entries()].sort().map(([k, n]) => `${k}: ${n}`).join(" · ") || "(ninguna)"} |`);
  L(`| Fuera del enum publicado (0–7, 9–12, 15) | ${t.fueraEnum.size ? [...t.fueraEnum].sort((a, b) => a - b).join(", ") : "ninguno"}${t.sinTipo ? ` · pagos sin tipo: ${t.sinTipo}` : ""} |`);
  L(`| Facturas con varias formas de pago | ${t.mezcla} |`);
  L(`| Facturas con prepago (8) | ${t.conPrepago} |`);
  L(`| Facturas con pago negativo/cancelado | ${t.conNegativo} |`);
  L(`| Filas devueltas que NO eran de la factura pedida | ${t.ajenos} |`);
  L();
  if (stopNote.length) {
    L(`**Medición detenida:** ${stopNote.join(" ")} Lo anterior es parcial.`);
    L();
  }
  L("## Consumo");
  L(`Peticiones HTTP: ${requestCount} (tope ${REQUEST_BUDGET}) · ritmo ≤ ${Math.floor(60_000 / PACE_MS)}/min · 429: ${rateLimited ? "sí (se detuvo)" : "0"}`);
  console.log(out.join("\n"));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});

export {};
