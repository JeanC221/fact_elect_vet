/**
 * medir-t12.ts — medición READ-ONLY para la Tarea 12 (nota crédito completa
 * segura). Contexto: docs/AUDIT_REPORT.md §5 (diagnóstico D1–D5) y microtarea
 * 12.1. La microtarea 12.4 (reconstruir en el servidor los ítems de la nota
 * crédito desde la factura de Siigo) está BLOQUEADA por lo que este informe diga.
 *
 * NO emite nada, NO escribe en Postgres, NO llama a Provet. Contra Siigo hace
 * solo GET, más el `POST /auth` (obtener el token; no crea ningún documento).
 *
 * Pregunta que responde: ¿qué forma tiene de verdad `GET /v1/invoices/{id}` de
 * una factura emitida por la app? 12.4 necesita saber, línea a línea:
 *   - qué campos trae cada ítem (`code`, `description`, `quantity`, `price` y/o
 *     `taxed_price`, `discount`, `taxes[]`, `total`) y de qué tipo;
 *   - si `price` de la respuesta es precio NETO (sin IVA) y si `taxes[].value` /
 *     `taxes[].base_value` salen de `cantidad × precio − descuento`;
 *   - qué fórmula cuadra con el `total` del ítem;
 *   - si Σ(ítems) = Σ(pagos) = `total`;
 *   - qué claves trae `stamp` (o si está ausente: sin timbrar, §1.1 de
 *     docs/apis/EVIDENCIA_APIS.md).
 *
 * PRIVACIDAD: el informe imprime ESTRUCTURA (claves, tipos, presencia), no
 * datos. Nunca imprime nombres, documentos, correos, teléfonos, descripciones,
 * códigos de producto ni importes. Solo valores de catálogo o enumerados (ids de
 * impuesto y de medio de pago, `taxes[].type`/`percentage`, `stamp.status`,
 * `document.id`, `currency.code`, `prefix`) y diferencias de cuadre en centavos
 * (0 si cuadra). Aun así, revise la salida antes de pegarla.
 *
 * ---------------------------------------------------------------------------
 * PRESUPUESTO DE RATE LIMIT (docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md §1.4: producción
 * 100 peticiones/min por empresa; sandbox 10/min)
 *
 *   POST /auth               1
 *   GET  /v1/invoices?…      1   (una página, hasta 100 facturas)
 *   GET  /v1/invoices/{id}  ≤ 3
 *   Total                   ≤ 5  (50 % del límite de sandbox; 5 % del de producción)
 *
 * Salvaguardas: timeout de 30 s por petición; ante un 429 reintenta UNA vez si
 * `Retry-After` ≤ 30 s, si no, lo reporta y no insiste; nunca hay bucles.
 * El informe termina con el nº real de peticiones.
 * ---------------------------------------------------------------------------
 *
 * Elección de facturas: del listado, las que llevan la marca de emisión de la
 * app (`FEV:` en `observations`, ver `buildEmissionMarker`). Si el listado
 * trae `items`, prefiere variedad (una con impuestos y una sin). Si no hay
 * ninguna con marca, usa las primeras del listado y lo dice.
 *
 * Uso, desde la raíz del repo, con `.env.local` ya relleno (credenciales de
 * SANDBOX):
 *   npx tsx --env-file=.env.local scripts/medir-t12.ts | Out-File -Encoding utf8 medicion-t12.txt
 * (en PowerShell 5 `>` escribe UTF-16; `Out-File -Encoding utf8` evita el
 * mojibake que tuvo docs/evidencia/mediciones/medicion-t2.txt).
 *
 * Variables (las mismas de la app, ya en `.env.example`):
 *   SIIGO_USERNAME, SIIGO_ACCESS_KEY, SIIGO_PARTNER_ID,
 *   la URL base de Siigo (ver .env.example; por defecto https://api.siigo.com).
 *
 * Sin alias `@/` y sin importar nada de `src/` (convención de `medir-h1.ts` y
 * `medir-t2.ts`): el progreso va por stderr, el informe por stdout.
 */

import { siigoApiBaseUrl } from "../src/services/siigoConfig";
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RETRY_AFTER_S = 30;
const MAX_DETAILS = 3;
const LOOKBACK_DAYS = 90;
const EMISSION_MARKER_PREFIX = "FEV:";

type Json = unknown;
type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const log = (s: string) => console.error(s);
const out: string[] = [];
const L = (s = "") => out.push(s);

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

/** « · Código: mensaje» del error de Siigo (`{Errors:[{Code,Message}]}`, `{code,message}` o texto); nunca incluye credenciales. */
function siigoErrorDetail(body: unknown): string {
  if (typeof body === "string" && body.trim()) return ` · ${body.trim().slice(0, 200)}`;
  if (!isRec(body)) return "";
  const first = Array.isArray(body.Errors) && isRec(body.Errors[0]) ? body.Errors[0] : body;
  const code = first.Code ?? first.code;
  const message = first.Message ?? first.message;
  const parts = [code, message].filter((x): x is string => typeof x === "string" && x.length > 0);
  return parts.length ? ` · ${parts.join(": ").slice(0, 200)}` : "";
}

function baseUrl(): string {
  return siigoApiBaseUrl();
}

let requestCount = 0;
let rateLimited = 0;

async function http(method: "GET" | "POST", path: string, headers: Record<string, string>, body?: unknown): Promise<{ status: number; json: Json }> {
  for (let attempt = 0; ; attempt++) {
    requestCount++;
    const res = await fetch(`${baseUrl()}${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.status === 429) {
      rateLimited++;
      const retryAfter = Number(res.headers.get("retry-after"));
      if (attempt === 0 && Number.isFinite(retryAfter) && retryAfter >= 0 && retryAfter <= MAX_RETRY_AFTER_S) {
        await sleep(retryAfter * 1000);
        continue;
      }
    }
    let json: Json = null;
    try {
      json = await res.json();
    } catch {
      /* cuerpo no JSON: el informe lo dirá por el status */
    }
    return { status: res.status, json };
  }
}

// ---------------------------------------------------------------------------
// Forma (estructura sin datos)
// ---------------------------------------------------------------------------

interface ShapeEntry {
  types: Set<string>;
  present: number;
}

const typeOf = (v: unknown): string => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

/** Recorre `value` acumulando, por ruta, los tipos vistos y en cuántas instancias aparece. */
function collectShape(value: unknown, path: string, into: Map<string, ShapeEntry>): void {
  const entry = into.get(path) ?? { types: new Set<string>(), present: 0 };
  entry.types.add(typeOf(value));
  entry.present++;
  into.set(path, entry);
  if (Array.isArray(value)) {
    for (const el of value) collectShape(el, `${path}[]`, into);
  } else if (isRec(value)) {
    for (const [k, v] of Object.entries(value)) collectShape(v, path ? `${path}.${k}` : k, into);
  }
}

/** Nº de instancias del contenedor de `path` (para escribir «k/n»). */
function containerCount(path: string, shape: Map<string, ShapeEntry>): number {
  const dot = path.lastIndexOf(".");
  const parent = dot === -1 ? "" : path.slice(0, dot);
  return shape.get(parent)?.present ?? 1;
}

function printShape(shape: Map<string, ShapeEntry>): void {
  const paths = [...shape.keys()].filter((p) => p !== "").sort();
  for (const p of paths) {
    const e = shape.get(p)!;
    // `x[]` es el elemento de un array: `present` es cuántos elementos hay, no una presencia k/n.
    const presence = p.endsWith("[]") ? `${e.present} elementos` : `${e.present}/${containerCount(p, shape)}`;
    L(`  ${p.padEnd(34)} ${[...e.types].sort().join("|").padEnd(18)} ${presence}`);
  }
}

// ---------------------------------------------------------------------------
// Cuadre: fórmula documentada de Siigo (docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md §3.1)
// ---------------------------------------------------------------------------

const toCents = (n: number): number => Math.round((n + Number.EPSILON) * 100);
const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** El descuento llega como número o como `{ percentage, value }`. */
function discountValue(d: unknown): { value: number; kind: string } {
  if (num(d) !== null) return { value: d as number, kind: "number" };
  if (isRec(d) && num(d.value) !== null) return { value: d.value as number, kind: "object.value" };
  return { value: 0, kind: d === undefined ? "ausente" : typeof d };
}

interface ItemCheck {
  hasTotal: boolean;
  formulaTotal: number | null;
  /** ¿`total` del ítem == fórmula documentada (base + IVA)? */
  totalMatchesFormula: boolean | null;
  /** ¿`taxes[].base_value` == cantidad × precio − descuento? (precio de la respuesta = neto) */
  baseValueIsNet: boolean | null;
  /** ¿`taxes[].value` == round2(base × % / 100)? */
  taxValueMatches: boolean | null;
  discountKind: string;
}

function checkItem(item: Rec): ItemCheck {
  const qty = num(item.quantity);
  const price = num(item.price);
  const { value: disc, kind } = discountValue(item.discount);
  const taxes = Array.isArray(item.taxes) ? item.taxes.filter(isRec) : [];
  let formulaTotal: number | null = null;
  let baseValueIsNet: boolean | null = null;
  let taxValueMatches: boolean | null = null;
  if (qty !== null && price !== null) {
    const base = round2(qty * price - disc);
    const taxSum = taxes.reduce((s, t) => s + round2((base * (num(t.percentage) ?? 0)) / 100), 0);
    formulaTotal = round2(base + taxSum);
    const withBase = taxes.filter((t) => num(t.base_value) !== null);
    if (withBase.length) baseValueIsNet = withBase.every((t) => toCents(t.base_value as number) === toCents(base));
    const withValue = taxes.filter((t) => num(t.value) !== null && num(t.percentage) !== null);
    if (withValue.length) {
      taxValueMatches = withValue.every((t) => toCents(t.value as number) === toCents(round2((base * (t.percentage as number)) / 100)));
    }
  }
  const total = num(item.total);
  return {
    hasTotal: total !== null,
    formulaTotal,
    totalMatchesFormula: total !== null && formulaTotal !== null ? toCents(total) === toCents(formulaTotal) : null,
    baseValueIsNet,
    taxValueMatches,
    discountKind: kind,
  };
}

const yn = (b: boolean | null): string => (b === null ? "n/d" : b ? "SÍ" : "NO");

function describeInvoice(inv: Rec, index: number): void {
  const shape = new Map<string, ShapeEntry>();
  collectShape(inv, "", shape);
  L(`### Factura ${index}`);
  L("");
  L("Claves raíz: " + Object.keys(inv).sort().join(", "));
  L("");
  L("Forma (ruta · tipos · presencia k/n):");
  printShape(shape);
  L("");

  // Valores permitidos: catálogo / enumerados.
  const doc = isRec(inv.document) ? inv.document : {};
  const cur = isRec(inv.currency) ? inv.currency : {};
  L(`Valores de catálogo: document.id=${String(doc.id)} · prefix=${String(inv.prefix)} · currency.code=${cur.code === undefined ? "ausente" : String(cur.code)}`);

  const stamp = inv.stamp;
  if (stamp === undefined) L("stamp: AUSENTE (factura sin timbrar; coincide con docs/apis/EVIDENCIA_APIS.md §1.1)");
  else if (isRec(stamp)) L(`stamp: presente · claves=${Object.keys(stamp).sort().join(",")} · status=${String(stamp.status)} · cufe presente=${typeof stamp.cufe === "string" && stamp.cufe.length > 0 ? "SÍ" : "NO"}`);
  else L(`stamp: ${typeOf(stamp)}`);
  L("");

  const items = Array.isArray(inv.items) ? inv.items.filter(isRec) : [];
  const payments = Array.isArray(inv.payments) ? inv.payments.filter(isRec) : [];
  L(`Ítems: ${items.length} · pagos: ${payments.length}`);
  L(`taxed_price en la respuesta: ${items.filter((i) => "taxed_price" in i).length}/${items.length} ítems · price: ${items.filter((i) => num(i.price) !== null).length}/${items.length}`);
  L(`Ítems con impuestos: ${items.filter((i) => Array.isArray(i.taxes) && i.taxes.length > 0).length}/${items.length}`);
  L(`Pagos (id de medio de pago): ${payments.map((p) => String(p.id)).join(", ") || "—"}`);
  const taxDesc = new Set<string>();
  for (const it of items) {
    for (const t of Array.isArray(it.taxes) ? it.taxes.filter(isRec) : []) taxDesc.add(`id=${String(t.id)} type=${String(t.type)} %=${String(t.percentage)}`);
  }
  L(`Impuestos vistos: ${[...taxDesc].join(" · ") || "—"}`);
  L("");

  const checks = items.map(checkItem);
  const count = (f: (c: ItemCheck) => boolean) => checks.filter(f).length;
  L("Cuadre por ítem (n = " + items.length + "):");
  L(`  ítems con \`total\` propio:                         ${count((c) => c.hasTotal)}/${items.length}`);
  L(`  \`total\` == round2(base + IVA) (fórmula Siigo):      ${count((c) => c.totalMatchesFormula === true)}/${count((c) => c.totalMatchesFormula !== null)} comprobables`);
  L(`  taxes[].base_value == cantidad×price−descuento:     ${count((c) => c.baseValueIsNet === true)}/${count((c) => c.baseValueIsNet !== null)} comprobables  → \`price\` de la respuesta es NETO: ${yn(checks.some((c) => c.baseValueIsNet !== null) ? checks.every((c) => c.baseValueIsNet !== false) : null)}`);
  L(`  taxes[].value == round2(base×%/100):                ${count((c) => c.taxValueMatches === true)}/${count((c) => c.taxValueMatches !== null)} comprobables`);
  L(`  forma de \`discount\`: ${[...new Set(checks.map((c) => c.discountKind))].join(", ") || "—"}`);

  const itemTotals = items.map((it, i) => num(it.total) ?? checks[i].formulaTotal);
  const sumItems = itemTotals.every((t) => t !== null) ? itemTotals.reduce((s, t) => s + (t as number), 0) : null;
  const usedOwnTotal = items.length > 0 && items.every((i) => num(i.total) !== null);
  const sumPay = payments.every((p) => num(p.value) !== null) ? payments.reduce((s, p) => s + (p.value as number), 0) : null;
  const total = num(inv.total);
  L("");
  L(`Σ(ítems) calculado con: ${usedOwnTotal ? "`items[].total` de la respuesta" : "la fórmula de Siigo (algún ítem no trae `total`)"}`);
  const delta = (a: number | null, b: number | null): string => (a === null || b === null ? "n/d" : String(toCents(a) - toCents(b)));
  L(`Σ(ítems) − Σ(pagos), en centavos: ${delta(sumItems, sumPay)}`);
  L(`Σ(pagos) − total,     en centavos: ${delta(sumPay, total)}`);
  L(`Σ(ítems) − total,     en centavos: ${delta(sumItems, total)}`);
  const ok = sumItems !== null && sumPay !== null && total !== null && toCents(sumItems) === toCents(sumPay) && toCents(sumPay) === toCents(total);
  L(`Σ(ítems) = Σ(pagos) = total: ${yn(sumItems === null || sumPay === null || total === null ? null : ok)}`);
  L("");
}

// ---------------------------------------------------------------------------
// Selección
// ---------------------------------------------------------------------------

function hasTaxes(inv: Rec): boolean | null {
  if (!Array.isArray(inv.items)) return null;
  return inv.items.some((i) => isRec(i) && Array.isArray(i.taxes) && i.taxes.length > 0);
}

/** Hasta `max` facturas; con variedad (con/sin impuestos) cuando el listado trae ítems. */
function pickCandidates(list: Rec[], max: number): Rec[] {
  const picked: Rec[] = [];
  const seen = new Set<string>();
  for (const inv of list) {
    const sig = String(hasTaxes(inv));
    if (!seen.has(sig) && picked.length < max) {
      seen.add(sig);
      picked.push(inv);
    }
  }
  for (const inv of list) if (picked.length < max && !picked.includes(inv)) picked.push(inv);
  return picked;
}

function dateDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

async function main(): Promise<void> {
  const partnerId = requireEnv("SIIGO_PARTNER_ID");
  log("Autenticando contra Siigo...");
  const auth = await http("POST", "/auth", { "Partner-Id": partnerId }, { username: requireEnv("SIIGO_USERNAME"), access_key: requireEnv("SIIGO_ACCESS_KEY") });
  const token = isRec(auth.json) ? auth.json.access_token : undefined;
  if (auth.status !== 200 || typeof token !== "string") {
    throw new Error(
      `POST /auth respondió HTTP ${auth.status}${siigoErrorDetail(auth.json)}; no se pudo obtener el token. ` +
        `Revise SIIGO_USERNAME / SIIGO_ACCESS_KEY / SIIGO_PARTNER_ID y que ${new URL(baseUrl()).host} sea el entorno de esas credenciales.`,
    );
  }
  const headers = { "Partner-Id": partnerId, Authorization: `Bearer ${token}` };

  L("=".repeat(78));
  L(`T12 — forma real de GET /v1/invoices/{id} (Siigo) · ${new Date().toISOString()}`);
  L(`Base: ${new URL(baseUrl()).host}`);
  L("=".repeat(78));
  L("");

  log("Listando facturas...");
  const listPath = `/v1/invoices?created_start=${dateDaysAgo(LOOKBACK_DAYS)}&page=1&page_size=100`;
  const list = await http("GET", listPath, headers);
  const results = isRec(list.json) && Array.isArray(list.json.results) ? list.json.results.filter(isRec) : [];
  L(`## Listado (últimos ${LOOKBACK_DAYS} días, 1 página): HTTP ${list.status} · ${results.length} facturas`);
  if (list.status !== 200) {
    L("El listado falló; no hay nada que medir.");
    flush();
    return;
  }

  const fromApp = results.filter((r) => typeof r.observations === "string" && r.observations.includes(EMISSION_MARKER_PREFIX));
  L(`   con la marca de emisión de la app (\`${EMISSION_MARKER_PREFIX}\`): ${fromApp.length}`);
  const pool = fromApp.length > 0 ? fromApp : results;
  if (fromApp.length === 0) L("   ⚠ NINGUNA lleva la marca: se miden las primeras del listado, que pueden NO ser de la app.");
  L("");
  const chosen = pickCandidates(pool, MAX_DETAILS);
  if (chosen.length === 0) {
    L("No hay facturas que medir en la ventana. Emita una en el sandbox y repita.");
    flush();
    return;
  }

  let n = 0;
  for (const c of chosen) {
    const id = c.id;
    if (typeof id !== "string" || id.length === 0) continue;
    n++;
    log(`Detalle ${n}/${chosen.length}...`);
    const res = await http("GET", `/v1/invoices/${encodeURIComponent(id)}`, headers);
    if (res.status !== 200 || !isRec(res.json)) {
      L(`### Factura ${n}: HTTP ${res.status} (sin cuerpo utilizable)`);
      L("");
      continue;
    }
    describeInvoice(res.json, n);
  }

  L("## Consumo");
  L(`Peticiones HTTP: ${requestCount} (presupuesto ≤ 5) · 429 recibidos: ${rateLimited}`);
  L("");
  L("=".repeat(78));
  flush();
}

function flush(): void {
  console.log(out.join("\n"));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

// Fuerza a TypeScript a tratar este archivo como módulo (ver `medir-t2.ts`).
export {};
