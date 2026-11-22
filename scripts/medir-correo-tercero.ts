/**
 * medir-correo-tercero.ts — medición M1 de SOLO LECTURA (rediseño del cajón «Facturar», opción B):
 * cuando el tercero YA existe en Siigo, ¿a qué correo envía Siigo la factura? Siigo ignora el bloque `customer`
 * del cuerpo para un tercero existente (EVIDENCIA §1.14), así que el correo que manda la app podría no ser el
 * que usa Siigo. Indicio sin medir: el error `customer_settings` («el tercero no tiene contactos creados»).
 *
 * Preguntas:
 *   (1) ¿Qué trae el bloque `mail` de `GET /v1/invoices/{id}` (claves y valores de `status`)?
 *   (2) ¿`mail.observations` nombra el correo de destino? ¿Coincide con el que mandó la app o con el de Siigo?
 *   (3) ¿En cuántas facturas el correo que mandó la app difiere del contacto guardado en Siigo?
 *   (4) ¿Cuántos terceros de esas facturas no tienen correo en Siigo?
 *
 * Fuentes: tabla `invoices` (Postgres, solo SELECT) y Siigo producción (solo GET más `POST /auth`).
 * En serie, sin reintentos, pausa de 1 s; un 429 detiene la medición. NO escribe en Siigo, Provet ni la base.
 * PRIVACIDAD: imprime recuentos, nombres de campos y valores de `mail.status`; nunca correos, nombres ni
 * documentos. Con --detalle añade el número de factura (FV) de los casos en que los correos difieren, para
 * revisar el destinatario a mano en Siigo Nube (M2). La salida va a /medicion-*.txt, fuera de git.
 *
 * Historial, una de dos:
 *   a) Conexión directa: DATABASE_URL y SUPABASE_DB_CA_CERT en el entorno.
 *   b) Sin la clave de la base: correr HISTORIAL_SQL (abajo) en el SQL Editor de Supabase, descargar el CSV y pasar
 *      --historial=ruta.csv. Columnas: invoice_id, invoice_number, emitted_at, email.
 *
 *   c) --solo-siigo: sin historial de la app. Lee las últimas N facturas de Siigo (también las hechas a mano en
 *      Siigo Nube) de los últimos --dias días. Responde (1), (2) solo frente al correo de Siigo, y (4); no (3).
 *
 *   npx tsx --env-file=.env.local scripts/medir-correo-tercero.ts [--n=40] [--detalle] [--historial=historial.csv]
 *   npx tsx --env-file=.env.local scripts/medir-correo-tercero.ts --solo-siigo [--n=40] [--dias=7]
 */

import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { siigoApiBaseUrl } from "../src/services/siigoConfig";
import { overridingDatabaseUrlParams, overridingParamsMessage } from "../src/mappers/databaseUrl";

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const env = (n: string): string => {
  const v = process.env[n];
  if (!v) throw new Error(`Falta la variable de entorno ${n}.`);
  return v;
};
const PAUSE_MS = 1_000;
/** A third party whose `metadata.created` is this close to the invoice's was created BY that invoice's body. */
const CREATED_BY_INVOICE_MS = 10 * 60_000;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const norm = (e: string) => e.trim().toLowerCase();
const EMAIL_RE = /[^\s<>"',;:()]+@[^\s<>"',;:()]+\.[^\s<>"',;:()]+/g;

/** Same rule as `scripts/usuarios.ts` `sslFor` (not imported: that module runs its own `main` on import). */
function sslFor(databaseUrl: string, ca: string | undefined): false | { rejectUnauthorized: true; ca: string } {
  const overriding = overridingDatabaseUrlParams(databaseUrl);
  if (overriding.length > 0) throw new Error(overridingParamsMessage(overriding, "el script"));
  const url = new URL(databaseUrl);
  if (ca) return { rejectUnauthorized: true, ca };
  if (LOCAL_HOSTS.has(url.hostname)) return false;
  throw new Error("Falta SUPABASE_DB_CA_CERT: la conexión a un host remoto se verifica siempre.");
}

async function http(method: "GET" | "POST", path: string, headers: Record<string, string>, body?: unknown) {
  if (method !== "GET" && path !== "/auth") throw new Error(`Bloqueado: ${method} ${path} no es de solo lectura.`);
  const res = await fetch(`${siigoApiBaseUrl()}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* sin JSON */
  }
  return { status: res.status, json, retryAfter: res.headers.get("retry-after") };
}

interface HistoryRow { invoice_id: string; invoice_number: string | null; email: string | null }

const HISTORIAL_SQL = `SELECT invoice_id, invoice_number, emitted_at, form_snapshot->>'email' AS email
  FROM invoices
 WHERE (document_kind IS NULL OR document_kind = 'invoice') AND stamp_requested IS TRUE
 ORDER BY emitted_at DESC NULLS LAST
 LIMIT $1`;

/** RFC 4180 CSV (quoted fields, doubled quotes, CRLF) → records by header name. */
export function parseCsv(text: string): Record<string, string>[] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f !== "")) out.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== "")) out.push(row);
  const [header, ...body] = out;
  if (!header) return [];
  const names = header.map((h) => h.replace(/^\uFEFF/, "").trim());
  return body.map((r) => Object.fromEntries(names.map((h, i) => [h, r[i] ?? ""])));
}

function historyFromCsv(path: string, n: number): HistoryRow[] {
  const records = parseCsv(readFileSync(path, "utf8"));
  if (records.length > 0 && !("invoice_id" in records[0] && "email" in records[0])) {
    throw new Error("El CSV no tiene las columnas invoice_id y email: use la consulta HISTORIAL_SQL del encabezado del script.");
  }
  return records.slice(0, n).map((r) => ({ invoice_id: r.invoice_id, invoice_number: r.invoice_number || null, email: r.email || null }));
}

async function historyFromDb(n: number): Promise<HistoryRow[]> {
  const dbUrl = env("DATABASE_URL");
  const pool = new Pool({ connectionString: dbUrl, ssl: sslFor(dbUrl, process.env.SUPABASE_DB_CA_CERT), max: 1, connectionTimeoutMillis: 10_000, application_name: "scripts/medir-correo-tercero.ts" });
  try {
    return (await pool.query<HistoryRow>(HISTORIAL_SQL, [n])).rows;
  } finally {
    await pool.end();
  }
}

const count = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
const table = (title: string, m: Map<string, number>) => {
  console.log(`\n| ${title} | Facturas |\n| :--- | ---: |`);
  for (const [k, v] of [...m].sort()) console.log(`| ${k} | ${v} |`);
};

const MAX_LIST_PAGES = 10;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const createdAt = (r: Rec): number => {
  const raw = isRec(r.metadata) && typeof r.metadata.created === "string" ? r.metadata.created : typeof r.date === "string" ? r.date : "";
  const t = Date.parse(raw);
  return Number.isNaN(t) ? 0 : t;
};

/** `--solo-siigo`: the last `n` invoices Siigo holds from the last `days` days, newest first. */
async function listRecentInvoices(h: Record<string, string>, n: number, days: number) {
  const start = ymd(new Date(Date.now() - days * 86_400_000));
  const found: Rec[] = [];
  let pages = 0;
  let stoppedBy: string | null = null;
  let warning: string | null = null;
  for (let page = 1; page <= MAX_LIST_PAGES; page++) {
    if (page > 1) await sleep(PAUSE_MS);
    const r = await http("GET", `/v1/invoices?created_start=${start}&page=${page}&page_size=100`, h);
    if (r.status !== 200) {
      stoppedBy = r.status === 429 ? `429 en el listado, página ${page} (Retry-After: ${r.retryAfter ?? "ausente"})` : `HTTP ${r.status} en el listado, página ${page}`;
      break;
    }
    const results = isRec(r.json) && Array.isArray(r.json.results) ? r.json.results.filter(isRec) : [];
    found.push(...results);
    pages++;
    if (results.length < 100) break;
    if (page === MAX_LIST_PAGES) warning = `tope de ${MAX_LIST_PAGES} páginas: el listado quedó incompleto; baje --dias para que «las más recientes» sean exactas`;
  }
  const invoices = found.filter((f) => typeof f.id === "string").sort((a, b) => createdAt(b) - createdAt(a)).slice(0, n);
  return { invoices, note: `listado desde ${start} (${days} d): ${found.length} facturas en ${pages} página(s)`, stoppedBy, warning };
}

async function main(): Promise<void> {
  const n = Math.min(Number(process.argv.find((a) => a.startsWith("--n="))?.slice(4)) || 40, 200);
  const detail = process.argv.includes("--detalle");
  const soloSiigo = process.argv.includes("--solo-siigo");
  const days = Number(process.argv.find((a) => a.startsWith("--dias="))?.slice(7)) || 7;
  const csv = process.argv.find((a) => a.startsWith("--historial="))?.slice(12);

  const partnerId = env("SIIGO_PARTNER_ID");
  const auth = await http("POST", "/auth", { "Partner-Id": partnerId }, { username: env("SIIGO_USERNAME"), access_key: env("SIIGO_ACCESS_KEY") });
  const token = isRec(auth.json) && typeof auth.json.access_token === "string" ? auth.json.access_token : null;
  if (auth.status !== 200 || !token) throw new Error(`POST /auth respondió HTTP ${auth.status}.`);
  const h = { "Partner-Id": partnerId, Authorization: `Bearer ${token}` };

  const prefetched = new Map<string, Rec>();
  let rows: HistoryRow[];
  let source: string;
  let stoppedBy: string | null = null;
  if (soloSiigo) {
    const list = await listRecentInvoices(h, n, days);
    list.invoices.forEach((inv) => prefetched.set(inv.id as string, inv));
    rows = list.invoices.map((inv) => ({ invoice_id: inv.id as string, invoice_number: typeof inv.name === "string" ? inv.name : null, email: null }));
    source = `Siigo (--solo-siigo), ${list.note}${list.warning ? ` · AVISO: ${list.warning}` : ""}`;
    // A failed listing page still leaves the pages read: analyse them and report why the listing stopped.
    if (list.stoppedBy) source += ` · listado detenido por: ${list.stoppedBy}`;
  } else {
    rows = csv ? historyFromCsv(csv, n) : await historyFromDb(n);
    source = csv ? "historial de la app (CSV)" : "historial de la app (base)";
  }
  if (rows.length === 0) throw new Error(soloSiigo ? "Siigo no devolvió facturas en ese rango: pruebe con más --dias." : "El historial no trajo ninguna factura.");
  const customers = new Map<string, { status: number; results: Rec[] | null }>();

  const mailKeys = new Set<string>();
  const mailStatus = new Map<string, number>();
  const relation = new Map<string, number>(); // app email vs Siigo contacts
  const observed = new Map<string, number>(); // what mail.observations names
  const cross = new Map<string, number>();
  const toReview: string[] = [];
  let read = 0;

  for (const row of rows) {
    if (stoppedBy) break;
    let invoice = prefetched.get(row.invoice_id);
    if (!invoice) {
      if (read > 0) await sleep(PAUSE_MS);
      const inv = await http("GET", `/v1/invoices/${encodeURIComponent(row.invoice_id)}`, h);
      if (inv.status === 429) { stoppedBy = `429 en GET factura (Retry-After: ${inv.retryAfter ?? "ausente"})`; break; }
      if (inv.status !== 200 || !isRec(inv.json)) { count(relation, `factura no legible (HTTP ${inv.status})`); continue; }
      invoice = inv.json;
    }
    const mail = isRec(invoice.mail) ? invoice.mail : null;
    Object.keys(mail ?? {}).forEach((k) => mailKeys.add(k));
    count(mailStatus, mail ? String(mail.status ?? "(sin status)") : "(sin bloque mail)");

    const customer = isRec(invoice.customer) ? invoice.customer : null;
    const identification = customer && typeof customer.identification === "string" ? customer.identification : null;
    if (!identification) { count(relation, "factura sin customer.identification"); continue; }
    let cus = customers.get(identification);
    if (!cus) {
      await sleep(PAUSE_MS);
      const r = await http("GET", `/v1/customers?identification=${encodeURIComponent(identification)}&branch_office=0`, h);
      if (r.status === 429) { stoppedBy = `429 en GET tercero (Retry-After: ${r.retryAfter ?? "ausente"})`; break; }
      cus = { status: r.status, results: isRec(r.json) && Array.isArray(r.json.results) ? r.json.results.filter(isRec) : null };
      customers.set(identification, cus);
    }
    const results = cus.results;
    read++;
    if (cus.status !== 200 || !results) { count(relation, `tercero no legible (HTTP ${cus.status})`); continue; }
    if (results.length !== 1) { count(relation, `tercero con ${results.length} coincidencias`); continue; }
    const third = results[0];
    const siigoEmails = (Array.isArray(third.contacts) ? third.contacts.filter(isRec) : [])
      .map((c) => (typeof c.email === "string" ? norm(c.email) : "")).filter(Boolean);

    // A third party created by this very invoice has the body's email by construction: it says nothing about (2).
    const created = isRec(third.metadata) && typeof third.metadata.created === "string" ? Date.parse(third.metadata.created) : NaN;
    const invCreated = isRec(invoice.metadata) && typeof invoice.metadata.created === "string" ? Date.parse(invoice.metadata.created) : NaN;
    const origin = Number.isNaN(created) || Number.isNaN(invCreated) ? "origen desconocido"
      : Math.abs(invCreated - created) <= CREATED_BY_INVOICE_MS ? "creado por esta factura" : "ya existía";

    const appEmail = row.email ? norm(row.email) : "";
    const rel = soloSiigo ? (siigoEmails.length === 0 ? "Siigo sin correo" : "Siigo con correo")
      : !appEmail ? "app sin correo (snapshot vacío)"
      : siigoEmails.length === 0 ? "Siigo sin correo"
      : siigoEmails.includes(appEmail) ? "igual" : "distinto";
    count(relation, `${origin} · ${rel}`);

    const obsText = mail && typeof mail.observations === "string" ? mail.observations : "";
    const obsEmails = (obsText.match(EMAIL_RE) ?? []).map(norm);
    const obs = obsEmails.length === 0 ? (obsText ? "observations sin correo" : "observations vacío")
      : obsEmails.includes(appEmail) && !siigoEmails.includes(appEmail) ? "nombra el correo de la APP"
      : obsEmails.some((e) => siigoEmails.includes(e)) ? (obsEmails.includes(appEmail) ? "nombra un correo de ambos" : "nombra el correo de SIIGO")
      : "nombra otro correo";
    count(observed, obs);
    count(cross, `${origin} · ${rel} → ${obs}`);
    if (detail && rel === "distinto" && origin === "ya existía") toReview.push(row.invoice_number ?? "(sin número)");
  }

  console.log("# M1 — correo del tercero en facturas emitidas (solo lectura, en serie, sin reintentos)");
  console.log(`Fecha: ${new Date().toISOString()} · fuente: ${source}`);
  console.log(`Facturas a revisar: ${rows.length} (pedidas ${n}) · analizadas: ${read} · terceros distintos consultados: ${customers.size}`);
  console.log(`Detenida por: ${stoppedBy ?? "—"}`);
  console.log(`Claves del bloque mail: ${[...mailKeys].sort().join(", ") || "(ninguna)"}`);
  table("mail.status", mailStatus);
  table("Origen del tercero · correo de la app frente al de Siigo", relation);
  table("Qué nombra mail.observations", observed);
  table("Cruce (origen · relación → observations)", cross);
  if (detail) console.log(`\nFacturas para revisar el destinatario en Siigo Nube (M2): ${toReview.join(", ") || "ninguna"}`);
}

// `main` no corre bajo Vitest (convención de `buscar-cedula-provet.ts`).
if (!process.env.VITEST) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
