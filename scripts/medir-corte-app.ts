/**
 * medir-corte-app.ts — medición READ-ONLY para la fecha de corte de la app y la lectura en vivo de Siigo.
 * Contexto: docs/AUDIT_REPORT.md §19 (microtarea F.0). Hallazgo de Jean (2026-10-20): la consulta #16471 sale
 * «Por facturar» en la cola, pero en Siigo Nube ya existe FV-3-19861, hecha a mano por la clínica.
 *
 * NO emite nada, NO escribe en Postgres. Contra Provet: solo GET (más el POST del token OAuth2). Contra Siigo:
 * solo GET (más `POST /auth`). Cualquier otro método lanza error.
 *
 * Preguntas:
 *   PV1  Qué campos de fecha trae la factura de Provet de la consulta pedida (todas las claves con forma de
 *        fecha, con su valor) y la consulta misma. ¿Cuál dice CUÁNDO se finalizó?
 *   PV2  En una muestra de facturas Finalized de la ventana de la cola: presencia de cada campo de fecha y
 *        relación entre ellos (¿`modified` > candidato? ¿`invoice_date` es solo día?). Sin importes ni nombres.
 *   PV3  ¿`/invoice/` filtra de verdad por `invoice_date__gte` (toda fila devuelta lo cumple)?
 *   SG1  Cómo sale la FV pedida en `GET /v1/invoices?name=` (claves del listado: ¿trae `customer.identification`,
 *        `total`, `date`, `metadata.created`?) y si coincide con la cuenta de Provet: documento, total, fecha.
 *        Solo se imprimen igual/distinto y diferencias, nunca el documento.
 *   SG2  ¿`customer_identification` filtra `/v1/invoices`? (en `/v1/vouchers` se ignora, EVIDENCIA §1.18 Q5)
 *   SG3  ¿`date_start`/`date_end` y `created_start`/`created_end` filtran `/v1/invoices`, en `yyyy-MM-dd` y en
 *        RFC3339? (en `/v1/vouchers` `date_start` pareció ignorado, §1.18 Q6). Orden del listado.
 *   SG4  Tamaño de la ventana de la cola en Siigo: facturas de los últimos N días (N = ventana de Provet).
 *
 * PRIVACIDAD: imprime claves, tipos, conteos, fechas y comparaciones (igual/distinto, diferencia en pesos y días).
 * Nunca nombres, documentos, correos, teléfonos ni observaciones. El documento del cliente solo vive en memoria.
 * Revise la salida antes de pegarla.
 *
 * PRESUPUESTO
 *   Provet: 1 token + 1 consulta + 1 factura + 1 cliente + 1 muestra + 1 filtro = 6 (tope 8)
 *   Siigo:  1 /auth + 1 name + 1 cliente + 1 sin filtro + 4 fecha + 2 created + ≤ 3 ventana = ≤ 13 (tope 16;
 *           producción admite 100/min por empresa, EVIDENCIA §1.15)
 *
 * Uso (PowerShell, desde la raíz, con credenciales de PRODUCCIÓN de Provet y Siigo en `.env.local`):
 *   npx tsx --env-file=.env.local scripts/medir-corte-app.ts --consulta=16471 --fv=FV-3-19861 | Out-File -Encoding utf8 medicion-corte-app.txt
 * Después: C-19 (borrar credenciales de producción de `.env.local`).
 *
 * Sin alias `@/`; de `src/` solo importa `siigoApiBaseUrl` (convención de `medir-t12.ts`).
 */

import { siigoApiBaseUrl } from "../src/services/siigoConfig";

const TIMEOUT_MS = 30_000;
const PROVET_BUDGET = 8;
const SIIGO_BUDGET = 16;
const SAMPLE_PAGE_SIZE = 50;
const SIIGO_PAGE_SIZE = 100;
const MAX_WINDOW_PAGES = 3;
const DOCUMENT_NAME = /^[A-Za-z]{1,5}-\d{1,5}-\d{1,10}$/;
const DATE_LIKE = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?(Z|[+-]\d{2}:?\d{2})?$/;
const DAY_MS = 86_400_000;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const out: string[] = [];
const L = (s = "") => out.push(s);
const log = (s: string) => console.error(s);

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

const digits = (v: unknown): string => String(v ?? "").replace(/\D/g, "");
const ymd = (d: Date): string => new Date(d.getTime() - 5 * 3_600_000).toISOString().slice(0, 10); // COT, UTC−5 sin horario de verano
const resultsOf = (json: unknown): Rec[] => (isRec(json) && Array.isArray(json.results) ? json.results.filter(isRec) : []);
const totalResults = (json: unknown): number | null => {
  const p = isRec(json) && isRec(json.pagination) ? json.pagination.total_results : undefined;
  return typeof p === "number" ? p : null;
};

/** Claves de primer nivel cuyo valor tiene forma de fecha, con su valor. Las fechas no son datos personales. */
function dateFields(o: Rec): [string, string][] {
  return Object.entries(o)
    .filter(([, v]) => typeof v === "string" && DATE_LIKE.test(v))
    .map(([k, v]) => [k, v as string]);
}

// ---------------------------------------------------------------------------
// HTTP con presupuesto
// ---------------------------------------------------------------------------

let provetCalls = 0;
let siigoCalls = 0;
let rateLimited = 0;

async function provetGet(url: string, token: string): Promise<{ status: number; json: unknown }> {
  if (provetCalls >= PROVET_BUDGET) throw new Error(`Presupuesto de Provet (${PROVET_BUDGET}) agotado.`);
  provetCalls++;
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

async function siigo(method: "GET" | "POST", path: string, headers: Record<string, string>, body?: unknown): Promise<{ status: number; json: unknown }> {
  // Solo lectura: el único POST permitido es /auth (token, no crea documentos).
  if (method !== "GET" && path !== "/auth") throw new Error(`Bloqueado: ${method} ${path} no es de solo lectura.`);
  if (siigoCalls >= SIIGO_BUDGET) throw new Error(`Presupuesto de Siigo (${SIIGO_BUDGET}) agotado.`);
  siigoCalls++;
  const res = await fetch(`${siigoApiBaseUrl()}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 429) rateLimited++;
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo JSON */
  }
  return { status: res.status, json };
}

// ---------------------------------------------------------------------------
// Provet
// ---------------------------------------------------------------------------

async function provetToken(): Promise<string> {
  provetCalls++;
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

interface ProvetFacts {
  identification: string; // solo en memoria
  total: number | null;
  dates: Map<string, string>;
}

async function provetPart(consultationId: string, windowDays: number): Promise<ProvetFacts | null> {
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const token = await provetToken();

  L("## PV1 — Fechas de la consulta y de su factura");
  const con = await provetGet(`${base}/consultation/${consultationId}/`, token);
  L(`GET /consultation/${consultationId}/ → HTTP ${con.status}`);
  if (isRec(con.json)) for (const [k, v] of dateFields(con.json)) L(`  consulta.${k.padEnd(32)} ${v}`);

  const inv = await provetGet(`${base}/invoice/?consultation__is=${consultationId}&page_size=${SAMPLE_PAGE_SIZE}`, token);
  const invoices = resultsOf(inv.json).filter((i) => relId(i.consultation) === consultationId);
  L(`GET /invoice/?consultation__is=… → HTTP ${inv.status} · ${invoices.length} factura(s) de la consulta`);
  const invoice = invoices.find((i) => String(i.status).trim() === "3") ?? invoices[0];
  if (!invoice) {
    L("  Sin factura: no se puede comparar con Siigo.");
    L("");
    return null;
  }
  L(`  status=${String(invoice.status)} · credit_note=${String(invoice.credit_note)} · ${Object.keys(invoice).length} claves`);
  L(`  Claves (todas): ${Object.keys(invoice).sort().join(", ")}`);
  const dates = new Map(dateFields(invoice));
  for (const [k, v] of dates) L(`  factura.${k.padEnd(32)} ${v}`);
  const finalizeLike = Object.keys(invoice).filter((k) => /final|close|lock|paid|book/i.test(k));
  L(`  Claves con nombre de cierre (final|close|lock|paid|book): ${finalizeLike.length ? finalizeLike.map((k) => `${k}=${JSON.stringify(invoice[k])}`).join(" · ") : "ninguna"}`);

  let identification = "";
  const clientId = relId(invoice.client);
  if (clientId) {
    const cl = await provetGet(`${base}/client/${clientId}/`, token);
    if (isRec(cl.json)) identification = digits(cl.json.id_number) || digits(cl.json.vat_number);
    L(`GET /client/{id}/ → HTTP ${cl.status} · documento ${identification ? `presente (${identification.length} dígitos)` : "AUSENTE"}`);
  }
  const total = typeof invoice.total_with_vat === "number" ? invoice.total_with_vat : Number(invoice.total_with_vat ?? NaN);
  L("");

  L(`## PV2 — Muestra de facturas Finalized de la ventana (${windowDays} d)`);
  const since = new Date(Date.now() - windowDays * DAY_MS).toISOString();
  const sample = await provetGet(`${base}/invoice/?status__is=3&modified__gte=${encodeURIComponent(since)}&page_size=${SAMPLE_PAGE_SIZE}&ordering=-modified`, token);
  const rows = resultsOf(sample.json).filter((i) => String(i.status).trim() === "3" && i.credit_note !== true);
  L(`HTTP ${sample.status} · count=${isRec(sample.json) ? String(sample.json.count) : "n/d"} · ${rows.length} Finalized ordinarias en la página`);
  const presence = new Map<string, number>();
  for (const r of rows) for (const [k] of dateFields(r)) presence.set(k, (presence.get(k) ?? 0) + 1);
  for (const [k, n] of [...presence].sort()) {
    const dayOnly = rows.filter((r) => typeof r[k] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r[k] as string)).length;
    L(`  ${k.padEnd(32)} presente ${n}/${rows.length} · solo día ${dayOnly}`);
  }
  const keys = [...presence.keys()];
  for (const a of keys) {
    for (const b of keys) {
      if (a >= b) continue;
      let lt = 0, eq = 0, gt = 0, sameDay = 0;
      for (const r of rows) {
        const x = Date.parse(String(r[a])), y = Date.parse(String(r[b]));
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if (x < y) lt++; else if (x > y) gt++; else eq++;
        if (String(r[a]).slice(0, 10) === String(r[b]).slice(0, 10)) sameDay++;
      }
      L(`  ${a} vs ${b}: < ${lt} · = ${eq} · > ${gt} · mismo día ${sameDay}`);
    }
  }
  L("");

  L("## PV3 — ¿`invoice_date__gte` filtra `/invoice/`?");
  const cut = ymd(new Date(Date.now() - 2 * DAY_MS));
  const f = await provetGet(`${base}/invoice/?status__is=3&invoice_date__gte=${cut}&page_size=${SAMPLE_PAGE_SIZE}&ordering=-modified`, token);
  const fr = resultsOf(f.json);
  const ok = fr.filter((r) => typeof r.invoice_date === "string" && (r.invoice_date as string).slice(0, 10) >= cut).length;
  L(`invoice_date__gte=${cut} → HTTP ${f.status} · count=${isRec(f.json) ? String(f.json.count) : "n/d"} · ${ok}/${fr.length} cumplen el filtro`);
  L("");

  return { identification, total: Number.isFinite(total) ? total : null, dates };
}

// ---------------------------------------------------------------------------
// Siigo
// ---------------------------------------------------------------------------

async function siigoPart(fvName: string, facts: ProvetFacts | null, windowDays: number): Promise<void> {
  const partnerId = requireEnv("SIIGO_PARTNER_ID");
  const auth = await siigo("POST", "/auth", { "Partner-Id": partnerId }, { username: requireEnv("SIIGO_USERNAME"), access_key: requireEnv("SIIGO_ACCESS_KEY") });
  const token = isRec(auth.json) ? auth.json.access_token : undefined;
  if (auth.status !== 200 || typeof token !== "string") throw new Error(`POST /auth respondió HTTP ${auth.status}.`);
  const h = { "Partner-Id": partnerId, Authorization: `Bearer ${token}` };

  L(`## SG1 — ${fvName} en el listado y cruce con Provet`);
  const byName = await siigo("GET", `/v1/invoices?name=${encodeURIComponent(fvName)}`, h);
  const fv = resultsOf(byName.json)[0];
  L(`GET /v1/invoices?name=… → HTTP ${byName.status} · ${resultsOf(byName.json).length} resultado(s)`);
  let fvIdentification = "";
  if (fv) {
    L(`  Claves raíz: ${Object.keys(fv).sort().join(", ")}`);
    L(`  customer: ${isRec(fv.customer) ? Object.keys(fv.customer).sort().join(", ") : "AUSENTE"}`);
    L(`  date=${String(fv.date)} · metadata.created=${isRec(fv.metadata) ? String(fv.metadata.created) : "n/d"} · observations ${fv.observations ? "presente" : "vacía"}`);
    fvIdentification = isRec(fv.customer) ? digits(fv.customer.identification) : "";
    if (facts) {
      const sameDoc = facts.identification !== "" && fvIdentification !== "" && (fvIdentification === facts.identification || fvIdentification.startsWith(facts.identification) || facts.identification.startsWith(fvIdentification));
      const exactDoc = facts.identification !== "" && fvIdentification === facts.identification;
      L(`  Documento Provet vs Siigo: ${exactDoc ? "IGUAL" : sameDoc ? "igual salvo dígito de verificación" : "DISTINTO o ausente"}`);
      const t = typeof fv.total === "number" ? fv.total : null;
      L(`  Total: ${t === null || facts.total === null ? "n/d" : t === facts.total ? "IGUAL" : `DISTINTO (Siigo − Provet = ${(t - facts.total).toFixed(2)})`}`);
      const sd = typeof fv.date === "string" ? Date.parse(`${fv.date.slice(0, 10)}T00:00:00Z`) : NaN;
      for (const [k, v] of facts.dates) {
        const pd = Date.parse(`${ymd(new Date(v.length > 10 ? v : `${v}T12:00:00Z`))}T00:00:00Z`);
        L(`  Siigo.date − Provet.${k} (días COT): ${Number.isFinite(sd) && Number.isFinite(pd) ? Math.round((sd - pd) / DAY_MS) : "n/d"}`);
      }
    }
  }
  L("");

  L("## SG2 — ¿`customer_identification` filtra `/v1/invoices`?");
  const all = await siigo("GET", `/v1/invoices?page_size=${SIIGO_PAGE_SIZE}`, h);
  const totalAll = totalResults(all.json);
  L(`Sin filtro → HTTP ${all.status} · total_results=${totalAll ?? "n/d"}`);
  const firstDates = resultsOf(all.json).map((r) => String(r.date ?? "")).filter(Boolean);
  L(`  Orden sin filtro: primera date=${firstDates[0] ?? "n/d"} · última de la página=${firstDates[firstDates.length - 1] ?? "n/d"}`);
  if (fvIdentification) {
    const c = await siigo("GET", `/v1/invoices?customer_identification=${fvIdentification}&page_size=${SIIGO_PAGE_SIZE}`, h);
    const cr = resultsOf(c.json);
    const own = cr.filter((r) => isRec(r.customer) && digits(r.customer.identification) === fvIdentification).length;
    L(`customer_identification=<doc de la FV> → HTTP ${c.status} · total_results=${totalResults(c.json) ?? "n/d"} · ${own}/${cr.length} del cliente`);
  } else {
    L("Sin documento en la FV: no se prueba.");
  }
  L("");

  L("## SG3 — Filtros de fecha de `/v1/invoices`");
  const day = ymd(new Date(Date.now() - DAY_MS));
  const next = ymd(new Date(Date.now()));
  const variants: [string, string, "date" | "created"][] = [
    ["date_start/date_end yyyy-MM-dd", `date_start=${day}&date_end=${day}`, "date"],
    ["date_start/date_end RFC3339", `date_start=${day}T00:00:00Z&date_end=${next}T00:00:00Z`, "date"],
    ["date_start solo", `date_start=${day}`, "date"],
    ["date_end solo (ayer)", `date_end=${day}`, "date"],
    ["created_start/created_end yyyy-MM-dd", `created_start=${day}&created_end=${next}`, "created"],
    ["created_start/created_end RFC3339", `created_start=${day}T05:00:00Z&created_end=${next}T05:00:00Z`, "created"],
  ];
  for (const [label, q, kind] of variants) {
    const r = await siigo("GET", `/v1/invoices?${q}&page_size=${SIIGO_PAGE_SIZE}`, h);
    const rr = resultsOf(r.json);
    const inside = rr.filter((x) => {
      const v = kind === "date" ? String(x.date ?? "").slice(0, 10) : isRec(x.metadata) ? ymd(new Date(String(x.metadata.created))) : "";
      return label.includes("solo") ? (label.includes("end") ? v <= day : v >= day) : v >= day && v <= (kind === "date" ? day : next);
    }).length;
    L(`  ${label.padEnd(40)} HTTP ${r.status} · total_results=${totalResults(r.json) ?? "n/d"} · ${inside}/${rr.length} dentro`);
  }
  L("");

  L(`## SG4 — Tamaño de la ventana de la cola en Siigo (${windowDays} d por \`created_start\`)`);
  const start = ymd(new Date(Date.now() - windowDays * DAY_MS));
  const end = ymd(new Date(Date.now() + DAY_MS));
  let seen = 0;
  let total: number | null = null;
  const perDay = new Map<string, number>();
  for (let page = 1; page <= MAX_WINDOW_PAGES; page++) {
    const r = await siigo("GET", `/v1/invoices?created_start=${start}&created_end=${end}&page_size=${SIIGO_PAGE_SIZE}&page=${page}`, h);
    const rr = resultsOf(r.json);
    total = totalResults(r.json);
    seen += rr.length;
    for (const x of rr) perDay.set(String(x.date ?? "n/d").slice(0, 10), (perDay.get(String(x.date ?? "n/d").slice(0, 10)) ?? 0) + 1);
    if (r.status !== 200 || rr.length < SIIGO_PAGE_SIZE || (total !== null && seen >= total)) break;
  }
  L(`total_results=${total ?? "n/d"} · leídas ${seen} · páginas de 100 necesarias: ${total === null ? "n/d" : Math.ceil(total / SIIGO_PAGE_SIZE)}`);
  for (const [d, n] of [...perDay].sort()) L(`  ${d}: ${n}`);
  L("");
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const consultation = args.find((a) => a.startsWith("--consulta="))?.slice(11).trim() ?? "";
  const fv = args.find((a) => a.startsWith("--fv="))?.slice(5).trim() ?? "";
  if (!/^\d{1,10}$/.test(consultation)) throw new Error("Falta --consulta=<id numérico de Provet>, p. ej. --consulta=16471.");
  if (!DOCUMENT_NAME.test(fv)) throw new Error("Falta --fv=<nombre tal como sale en Siigo Nube>, p. ej. --fv=FV-3-19861.");
  const windowDays = Number(process.env.PROVET_SYNC_WINDOW_DAYS) > 0 ? Number(process.env.PROVET_SYNC_WINDOW_DAYS) : 5;

  L("=".repeat(78));
  L(`Fecha de corte + lectura de Siigo (solo lectura) · ${new Date().toISOString()} · ventana ${windowDays} d`);
  L("=".repeat(78));
  L("");
  log("Provet...");
  let facts: ProvetFacts | null = null;
  try {
    facts = await provetPart(consultation, windowDays);
  } catch (e) {
    L(`Provet falló: ${e instanceof Error ? e.message : String(e)}`);
    L("");
  }
  log("Siigo...");
  await siigoPart(fv, facts, windowDays);

  L("## Consumo");
  L(`Provet: ${provetCalls} (tope ${PROVET_BUDGET}) · Siigo: ${siigoCalls} (tope ${SIIGO_BUDGET}) · 429: ${rateLimited}`);
  console.log(out.join("\n"));
}

main().catch((e: unknown) => {
  console.log(out.join("\n"));
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

export {};
