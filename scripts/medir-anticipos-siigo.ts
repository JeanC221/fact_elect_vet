/**
 * medir-anticipos-siigo.ts — medición READ-ONLY para la fase P (pagos con anticipos).
 * Contexto: docs/AUDIT_REPORT.md §18 (microtarea P2.0). Decide qué rama de diseño es viable
 * para que la app cruce los recibos de caja (RC) de anticipo que recepción ya hizo en Siigo.
 *
 * NO emite nada, NO escribe en Postgres, NO llama a Provet. Contra Siigo hace solo GET, más el
 * `POST /auth` (obtener el token; no crea ningún documento). Cualquier otro método lanza error.
 *
 * Preguntas que responde (§18.1 del plan):
 *   Q1  ¿El catálogo `/v1/payment-types?document_type=FV` trae una forma de pago de «anticipo» o
 *       «cruce»? (ids, nombre de catálogo, `type`, `due_date`; los nombres de forma de pago son
 *       configuración de la cuenta, no datos personales).
 *   Q2  ¿El tipo FV tiene la marca `advance_payment`? ¿Existe un tipo de comprobante contable (CC)
 *       para la rama del ajuste por comprobante contable?
 *   Q3  ¿Cómo devuelve la API un RC de anticipo conocido: `type`, `balance` (y si baja tras el cruce),
 *       `payment`, `items`, `document.id`? ¿Lo encuentra `GET /v1/vouchers?name=` (o es un documento POS
 *       que no sale por este endpoint)?
 *   Q4  ¿Cómo devuelve la API la factura que cruzó esos RC: `payments` (vacío como en EVIDENCIA §1.13,
 *       o con el RC), `advance_payment`, `balance`, alguna clave que nombre el RC?
 *   Q5  ¿`GET /v1/vouchers` filtra por cliente si se le pasa `customer_identification` (no documentado)
 *       o lo ignora?
 *   Q6  Volumen y forma del listado de 7 días: cuántos RC por `type`, si el listado trae `balance` y
 *       `customer.identification`, cuántos con saldo > 0.
 *
 * PRIVACIDAD: imprime ESTRUCTURA (claves, tipos, presencia), conteos y montos (valores, saldos), que
 * no son datos personales. Nunca imprime nombres de clientes, documentos de identidad, correos,
 * teléfonos, observaciones ni descripciones. Los RC y la FV que se pasan como argumento se muestran
 * como «RC#1», «RC#2», «FV#1». La identificación del cliente del RC#1 se usa en memoria para Q5 y no se
 * imprime. Aun así, revise la salida antes de pegarla.
 *
 * ---------------------------------------------------------------------------
 * PRESUPUESTO DE RATE LIMIT (producción 100 peticiones/min por empresa)
 *
 *   POST /auth                                   1
 *   GET  /v1/payment-types?document_type=FV      1
 *   GET  /v1/document-types?type=FV|RC|CC        3
 *   GET  /v1/vouchers?name=… (+ variante sin -1) ≤ 2 por RC × ≤ 3 RC = ≤ 6
 *   GET  /v1/vouchers/{id}                       ≤ 3
 *   GET  /v1/invoices?name=… + /v1/invoices/{id} ≤ 2
 *   GET  /v1/vouchers?customer_identification=…  1
 *   GET  /v1/vouchers (7 días, ≤ 3 páginas)      ≤ 3
 *   Total                                        ≤ 20 (+ ≤ 2 reintentos de 429; tope duro 22 en código)
 *
 * Salvaguardas: timeout de 30 s por petición; ante un 429 reintenta UNA vez si `Retry-After` ≤ 30 s,
 * si no, lo reporta y no insiste; nunca hay bucles abiertos. El informe termina con el nº real de
 * peticiones.
 * ---------------------------------------------------------------------------
 *
 * Uso, desde la raíz del repo, con `.env.local` con credenciales de PRODUCCIÓN (solo lectura):
 *   npx tsx --env-file=.env.local scripts/medir-anticipos-siigo.ts --rc=RC-1-7941 --rc=RC-1-7946 --fv=FV-3-1234 | Out-File -Encoding utf8 medicion-anticipos.txt
 * `--rc` (hasta 3): RC de anticipo que cruzó la factura `--fv` (los que Siigo Nube muestra en «Medio de
 * pago»). Si el nombre termina en «-1» (la cuota) y no aparece, se prueba también sin ese sufijo.
 * `--fv`: la factura que cruzó esos RC. Ambos son opcionales; sin ellos solo corren Q1, Q2 y Q6.
 *
 * Variables (las mismas de la app): SIIGO_USERNAME, SIIGO_ACCESS_KEY, SIIGO_PARTNER_ID, URL base de
 * Siigo (por defecto https://api.siigo.com).
 *
 * Sin alias `@/`; de `src/` solo importa `siigoApiBaseUrl` (convención de `medir-t12.ts`): el progreso
 * va por stderr, el informe por stdout.
 */

import { siigoApiBaseUrl } from "../src/services/siigoConfig";

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RETRY_AFTER_S = 30;
const MAX_RC = 3;
const LIST_DAYS = 7;
const LIST_PAGE_SIZE = 100;
const LIST_MAX_PAGES = 3;
const REQUEST_BUDGET = 22; // 20 planificadas + margen para los reintentos de 429

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const log = (s: string) => console.error(s);
const out: string[] = [];
const L = (s = "") => out.push(s);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const money = (v: unknown): string => (num(v) === null ? "n/d" : (v as number).toFixed(2));

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

/** « · Código: mensaje» del error de Siigo; nunca incluye credenciales. */
function siigoErrorDetail(body: unknown): string {
  if (typeof body === "string" && body.trim()) return ` · ${body.trim().slice(0, 200)}`;
  if (!isRec(body)) return "";
  const first = Array.isArray(body.Errors) && isRec(body.Errors[0]) ? body.Errors[0] : body;
  const code = first.Code ?? first.code;
  const message = first.Message ?? first.message;
  const parts = [code, message].filter((x): x is string => typeof x === "string" && x.length > 0);
  return parts.length ? ` · ${parts.join(": ").slice(0, 200)}` : "";
}

let requestCount = 0;
let rateLimited = 0;

async function http(method: "GET" | "POST", path: string, headers: Record<string, string>, body?: unknown): Promise<{ status: number; json: unknown }> {
  // Solo lectura: el único POST permitido es /auth (token, no crea documentos).
  if (method !== "GET" && path !== "/auth") throw new Error(`Bloqueado: ${method} ${path} no es de solo lectura.`);
  for (let attempt = 0; ; attempt++) {
    if (requestCount >= REQUEST_BUDGET) throw new Error(`Presupuesto de ${REQUEST_BUDGET} peticiones agotado; se detiene.`);
    requestCount++;
    const res = await fetch(`${siigoApiBaseUrl()}${path}`, {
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
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      /* cuerpo no JSON: el informe lo dirá por el status */
    }
    return { status: res.status, json };
  }
}

// ---------------------------------------------------------------------------
// Forma (estructura sin datos), igual que medir-t12.ts
// ---------------------------------------------------------------------------

interface ShapeEntry {
  types: Set<string>;
  present: number;
}

const typeOf = (v: unknown): string => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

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

function printShape(value: unknown): void {
  const shape = new Map<string, ShapeEntry>();
  collectShape(value, "", shape);
  for (const p of [...shape.keys()].filter((k) => k !== "").sort()) {
    const e = shape.get(p)!;
    L(`  ${p.padEnd(40)} ${[...e.types].sort().join("|").padEnd(18)} ${e.present}`);
  }
}

/** Claves (a cualquier profundidad) cuyo nombre sugiere un vínculo con anticipos o recibos. */
function advanceLikeKeys(value: unknown): string[] {
  const shape = new Map<string, ShapeEntry>();
  collectShape(value, "", shape);
  return [...shape.keys()].filter((p) => /advance|anticip|voucher|receipt|recibo|cross|cruce|prepaid/i.test(p));
}

// ---------------------------------------------------------------------------
// Argumentos
// ---------------------------------------------------------------------------

function parseArgs(argv: string[]): { rcs: string[]; fv: string | null } {
  const rcs = argv.filter((a) => a.startsWith("--rc=")).map((a) => a.slice(5).trim()).filter(Boolean);
  const fv = argv.find((a) => a.startsWith("--fv="))?.slice(5).trim() || null;
  if (rcs.length > MAX_RC) throw new Error(`Máximo ${MAX_RC} --rc (recibió ${rcs.length}).`);
  return { rcs, fv };
}

const resultsOf = (json: unknown): Rec[] => (isRec(json) && Array.isArray(json.results) ? json.results.filter(isRec) : Array.isArray(json) ? json.filter(isRec) : []);

function dateDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Secciones
// ---------------------------------------------------------------------------

async function q1PaymentTypes(h: Record<string, string>): Promise<void> {
  L("## Q1 — Formas de pago para FV (GET /v1/payment-types?document_type=FV)");
  const res = await http("GET", "/v1/payment-types?document_type=FV", h);
  const list = resultsOf(res.json);
  L(`HTTP ${res.status} · ${list.length} formas de pago${res.status !== 200 ? siigoErrorDetail(res.json) : ""}`);
  for (const p of list) {
    const flag = /anticip|advance|cruce|cruzar/i.test(String(p.name ?? "")) ? "  ← nombre sugiere anticipo/cruce" : "";
    L(`  id=${p.id} · type=${p.type} · active=${p.active} · due_date=${p.due_date} · ${String(p.name ?? "").slice(0, 40)}${flag}`);
  }
  if (list[0]) {
    L("Claves del primer elemento:");
    printShape(list[0]);
  }
  L("");
}

async function q2DocumentTypes(h: Record<string, string>): Promise<void> {
  L("## Q2 — Tipos de comprobante (GET /v1/document-types?type=FV|RC|CC)");
  for (const t of ["FV", "RC", "CC"]) {
    const res = await http("GET", `/v1/document-types?type=${t}`, h);
    const list = resultsOf(res.json);
    L(`### ${t}: HTTP ${res.status} · ${list.length} tipos${res.status !== 200 ? siigoErrorDetail(res.json) : ""}`);
    for (const d of list) {
      L(
        `  id=${d.id} · code=${d.code} · active=${d.active} · electronic_type=${d.electronic_type ?? "n/d"} · ` +
          `advance_payment=${d.advance_payment ?? "n/d"} · prefix=${d.prefix ?? "n/d"} · ${String(d.name ?? "").slice(0, 40)}`,
      );
    }
  }
  L("");
}

interface FoundVoucher {
  label: string;
  id: string;
  customerIdentification: string | null;
}

async function q3Vouchers(h: Record<string, string>, rcs: string[]): Promise<FoundVoucher[]> {
  L("## Q3 — RC de anticipo conocidos (GET /v1/vouchers?name= y /v1/vouchers/{id})");
  const found: FoundVoucher[] = [];
  if (rcs.length === 0) L("(sin --rc: se omite)");
  for (const [i, rc] of rcs.entries()) {
    const label = `RC#${i + 1}`;
    const candidates = rc.endsWith("-1") ? [rc, rc.slice(0, -2)] : [rc];
    let hit: Rec | null = null;
    for (const [j, name] of candidates.entries()) {
      const res = await http("GET", `/v1/vouchers?name=${encodeURIComponent(name)}`, h);
      const list = resultsOf(res.json);
      L(`${label} · variante ${j === 0 ? "tal cual" : "sin «-1»"}: HTTP ${res.status} · ${list.length} resultados${res.status !== 200 ? siigoErrorDetail(res.json) : ""}`);
      if (list.length > 0) {
        hit = list[0];
        break;
      }
    }
    if (!hit || !str(hit.id)) {
      L(`${label}: NO encontrado por /v1/vouchers?name= (¿documento POS u otro endpoint? ver §18.1 Q4).`);
      continue;
    }
    const detail = await http("GET", `/v1/vouchers/${encodeURIComponent(hit.id as string)}`, h);
    const v = isRec(detail.json) ? detail.json : hit;
    const customer = isRec(v.customer) ? v.customer : {};
    found.push({ label, id: hit.id as string, customerIdentification: str(customer.identification) });
    const payment = isRec(v.payment) ? v.payment : null;
    const payments = Array.isArray(v.payments) ? v.payments.filter(isRec) : [];
    const items = Array.isArray(v.items) ? v.items : [];
    L(`### ${label}: detalle HTTP ${detail.status}`);
    L(`  type=${v.type ?? "n/d"} · document.id=${isRec(v.document) ? v.document.id : "n/d"} · fecha=${v.date ?? "n/d"}`);
    L(`  balance=${"balance" in v ? money(v.balance) : "AUSENTE"} · items=${items.length}`);
    if (payment) L(`  payment: id=${payment.id} · value=${money(payment.value)} · ${String(payment.name ?? "").slice(0, 40)}`);
    for (const p of payments) L(`  payments[]: id=${p.id} · value=${money(p.value)} · ${String(p.name ?? "").slice(0, 40)}`);
    L(`  claves con aire de anticipo/cruce: ${advanceLikeKeys(v).join(", ") || "(ninguna)"}`);
    L("  Forma completa:");
    printShape(v);
  }
  L("");
  return found;
}

async function q4Invoice(h: Record<string, string>, fv: string | null): Promise<void> {
  L("## Q4 — Factura que cruzó los RC (GET /v1/invoices?name= y /v1/invoices/{id})");
  if (!fv) {
    L("(sin --fv: se omite)");
    L("");
    return;
  }
  const res = await http("GET", `/v1/invoices?name=${encodeURIComponent(fv)}`, h);
  const list = resultsOf(res.json);
  L(`FV#1: listado HTTP ${res.status} · ${list.length} resultados${res.status !== 200 ? siigoErrorDetail(res.json) : ""}`);
  const id = str(list[0]?.id);
  if (!id) {
    L("FV#1: no encontrada.");
    L("");
    return;
  }
  const detail = await http("GET", `/v1/invoices/${encodeURIComponent(id)}`, h);
  const inv = isRec(detail.json) ? detail.json : list[0];
  const payments = Array.isArray(inv.payments) ? inv.payments.filter(isRec) : [];
  const items = Array.isArray(inv.items) ? inv.items.filter(isRec) : [];
  const itemsTotal = items.reduce((s, it) => s + (num(it.total) ?? 0), 0);
  const paymentsTotal = payments.reduce((s, p) => s + (num(p.value) ?? 0), 0);
  L(`FV#1: detalle HTTP ${detail.status} · stamp.status=${isRec(inv.stamp) ? inv.stamp.status : "n/d"} · document.id=${isRec(inv.document) ? inv.document.id : "n/d"}`);
  L(`  total=${money(inv.total)} · balance=${"balance" in inv ? money(inv.balance) : "AUSENTE"} · advance_payment=${"advance_payment" in inv ? money(inv.advance_payment) : "AUSENTE"}`);
  L(`  Σ ítems=${itemsTotal.toFixed(2)} · payments=${payments.length} (Σ ${paymentsTotal.toFixed(2)})`);
  for (const p of payments) L(`  payments[]: id=${p.id} · value=${money(p.value)} · due_date=${p.due_date ?? "n/d"} · ${String(p.name ?? "").slice(0, 40)}`);
  L(`  claves con aire de anticipo/cruce: ${advanceLikeKeys(inv).join(", ") || "(ninguna)"}`);
  L("  Forma completa:");
  printShape(inv);
  L("");
}

async function q5CustomerFilter(h: Record<string, string>, found: FoundVoucher[]): Promise<void> {
  L("## Q5 — ¿/v1/vouchers filtra por cliente? (parámetro NO documentado)");
  const ref = found.find((f) => f.customerIdentification);
  if (!ref?.customerIdentification) {
    L("(sin RC con cliente: se omite)");
    L("");
    return;
  }
  const res = await http("GET", `/v1/vouchers?customer_identification=${encodeURIComponent(ref.customerIdentification)}&page_size=25`, h);
  const list = resultsOf(res.json);
  const same = list.filter((v) => isRec(v.customer) && v.customer.identification === ref.customerIdentification).length;
  const total = isRec(res.json) && isRec(res.json.pagination) ? res.json.pagination.total_results : "n/d";
  L(`HTTP ${res.status} · ${list.length} en la página · total_results=${total} · del mismo cliente que ${ref.label}: ${same}/${list.length}`);
  L(same === list.length && list.length > 0 ? "→ parece FILTRAR (confirmar: total_results debe ser pequeño)." : "→ lo IGNORA o no filtra: listar por cliente no es posible con este parámetro.");
  L("");
}

async function q6List(h: Record<string, string>): Promise<void> {
  L(`## Q6 — Listado de RC de los últimos ${LIST_DAYS} días (GET /v1/vouchers?date_start=…, ≤ ${LIST_MAX_PAGES} páginas de ${LIST_PAGE_SIZE})`);
  const byType = new Map<string, number>();
  let withBalanceKey = 0;
  let withPositiveBalance = 0;
  let withCustomerId = 0;
  let seen = 0;
  let totalResults: unknown = "n/d";
  const customers = new Set<string>();
  for (let page = 1; page <= LIST_MAX_PAGES; page++) {
    const res = await http("GET", `/v1/vouchers?date_start=${dateDaysAgo(LIST_DAYS)}&page=${page}&page_size=${LIST_PAGE_SIZE}`, h);
    const list = resultsOf(res.json);
    if (isRec(res.json) && isRec(res.json.pagination)) totalResults = res.json.pagination.total_results;
    L(`página ${page}: HTTP ${res.status} · ${list.length} RC${res.status !== 200 ? siigoErrorDetail(res.json) : ""}`);
    for (const v of list) {
      seen++;
      const t = String(v.type ?? "n/d");
      byType.set(t, (byType.get(t) ?? 0) + 1);
      if ("balance" in v) withBalanceKey++;
      if ((num(v.balance) ?? 0) > 0) withPositiveBalance++;
      const cid = isRec(v.customer) ? str(v.customer.identification) : null;
      if (cid) {
        withCustomerId++;
        customers.add(cid);
      }
    }
    if (list.length < LIST_PAGE_SIZE) break;
  }
  L(`total_results (7 días) = ${totalResults} · leídos ${seen}`);
  L(`por type: ${[...byType.entries()].map(([k, n]) => `${k}=${n}`).join(" · ") || "(nada)"}`);
  L(`con clave balance: ${withBalanceKey}/${seen} · balance > 0: ${withPositiveBalance}/${seen} · con customer.identification: ${withCustomerId}/${seen} · clientes distintos: ${customers.size}`);
  L("");
}

async function main(): Promise<void> {
  const { rcs, fv } = parseArgs(process.argv.slice(2));
  const partnerId = requireEnv("SIIGO_PARTNER_ID");
  log("Autenticando contra Siigo...");
  const auth = await http("POST", "/auth", { "Partner-Id": partnerId }, { username: requireEnv("SIIGO_USERNAME"), access_key: requireEnv("SIIGO_ACCESS_KEY") });
  const token = isRec(auth.json) ? auth.json.access_token : undefined;
  if (auth.status !== 200 || typeof token !== "string") {
    throw new Error(`POST /auth respondió HTTP ${auth.status}${siigoErrorDetail(auth.json)}; no se pudo obtener el token.`);
  }
  const h = { "Partner-Id": partnerId, Authorization: `Bearer ${token}` };

  L("=".repeat(78));
  L(`Fase P — anticipos en Siigo (solo lectura) · ${new Date().toISOString()}`);
  L(`Base: ${new URL(siigoApiBaseUrl()).host} · RC pedidos: ${rcs.length} · FV pedida: ${fv ? "sí" : "no"}`);
  L("=".repeat(78));
  L("");

  log("Q1..."); await q1PaymentTypes(h);
  log("Q2..."); await q2DocumentTypes(h);
  log("Q3..."); const found = await q3Vouchers(h, rcs);
  log("Q4..."); await q4Invoice(h, fv);
  log("Q5..."); await q5CustomerFilter(h, found);
  log("Q6..."); await q6List(h);

  L("## Consumo");
  L(`Peticiones HTTP: ${requestCount} (presupuesto ≤ ${REQUEST_BUDGET}) · 429 recibidos: ${rateLimited}`);
  L("=".repeat(78));
  console.log(out.join("\n"));
}

main().catch((e: unknown) => {
  // Imprime lo medido hasta el fallo: sirve igual.
  console.log(out.join("\n"));
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

export {};
