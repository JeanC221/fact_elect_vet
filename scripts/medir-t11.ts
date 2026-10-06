/**
 * medir-t11.ts — medición READ-ONLY para la Tarea 11 (seguimiento del estado
 * DIAN). Contexto: docs/AUDIT_REPORT.md §10 y microtarea 11.3 (P-1). 11.4/11.5/
 * 11.8 dependen de lo que este informe diga sobre la forma real del `stamp`.
 *
 * NO emite nada, NO escribe en Postgres, NO llama a Provet. Contra Siigo hace
 * solo GET, más el `POST /auth` (obtener el token; no crea ningún documento).
 *
 * Preguntas que responde:
 *   - ¿qué claves/tipos trae `stamp` en `GET /v1/invoices/{id}` y
 *     `GET /v1/credit-notes/{id}` (`status`, `cufe`/`cude`, errores)?
 *   - ¿qué valores toma `stamp.status` (enumerado)?
 *   - ¿qué forma tiene `GET /v1/invoices/{id}/stamp/errors` (sobre todo en un
 *     documento rechazado)?
 *
 * PRIVACIDAD: imprime ESTRUCTURA (claves, tipos, longitudes de array, presencia
 * de CUFE/CUDE), nunca valores personales. Solo se imprime el valor de
 * `stamp.status` (enumerado). Nunca imprime el CUFE/CUDE ni el texto de los
 * errores (pueden traer datos del cliente). Aun así, revise la salida antes de
 * pegarla en EVIDENCIA_APIS.md §1.3.
 *
 * ---------------------------------------------------------------------------
 * PRESUPUESTO DE RATE LIMIT (producción 100 peticiones/min por empresa;
 * sandbox 10/min)
 *
 *   POST /auth                        1
 *   por --invoice:  GET factura + GET /stamp/errors     2
 *   por --credit-note: GET nota crédito                 1
 *   por --name (resolver el id): GET /v1/invoices?name= 1 (+ lo de --invoice)
 *   Total ≤ 1 + 4·N, con N ≤ 3 documentos (≤ 13)
 *
 * Salvaguardas: timeout de 30 s por petición; ante un 429 reintenta UNA vez si
 * `Retry-After` ≤ 30 s, si no, lo reporta y no insiste; nunca hay bucles.
 *
 * Uso, desde la raíz del repo, con `.env.local` con las credenciales del
 * entorno a medir (producción, tras la primera emisión real):
 *   npx tsx --env-file=.env.local scripts/medir-t11.ts \
 *     --invoice=<id> [--invoice=<id>] [--credit-note=<id>] > medicion-t11.txt
 *
 * Si solo se tiene el NOMBRE del documento tal como lo muestra Siigo Nube
 * (prefijo-número, p. ej. FV-003-457; `name` está documentado en §3.3 del
 * catálogo), se puede pasar `--name=FV-003-457` en lugar de `--invoice=<id>`:
 * el script resuelve el id con `GET /v1/invoices?name=` y exige UNA sola
 * coincidencia exacta. No sirve para notas crédito (usar --credit-note=<id>).
 * Sin ids o sin credenciales sale con un mensaje claro y 0 peticiones.
 *
 * Variables: SIIGO_USERNAME, SIIGO_ACCESS_KEY, SIIGO_PARTNER_ID,
 * SIIGO_API_BASE_URL (o SIIGO_BASE_URL; por defecto https://api.siigo.com).
 *
 * Sin alias `@/` y sin importar nada de `src/` (convención de `medir-t12.ts`):
 * el progreso va por stderr, el informe por stdout.
 */

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RETRY_AFTER_S = 30;
const MAX_DOCS = 3;
const USAGE =
  "Uso: npx tsx --env-file=.env.local scripts/medir-t11.ts --invoice=<id> [--invoice=<id>] [--name=<FV-003-457>] [--credit-note=<id>]  (máx. 3 documentos en total)";

type Json = unknown;
type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const log = (s: string) => console.error(s);
const out: string[] = [];
const L = (s = "") => out.push(s);

function baseUrl(): string {
  return (process.env.SIIGO_API_BASE_URL ?? process.env.SIIGO_BASE_URL ?? "https://api.siigo.com").replace(/\/$/, "");
}

/** « · Código: mensaje» del error de Siigo; nunca incluye credenciales. */
function siigoErrorDetail(body: unknown): string {
  if (typeof body === "string" && body.trim()) return ` · ${body.trim().slice(0, 200)}`;
  if (!isRec(body)) return "";
  const first = Array.isArray(body.Errors) && isRec(body.Errors[0]) ? body.Errors[0] : body;
  const parts = [first.Code ?? first.code, first.Message ?? first.message].filter((x): x is string => typeof x === "string" && x.length > 0);
  return parts.length ? ` · ${parts.join(": ").slice(0, 200)}` : "";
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

const typeOf = (v: unknown): string => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

/** Imprime ruta · tipo (· longitud si es array) de `value`, sin ningún valor escalar. */
function printShape(value: unknown, path: string, depth = 0): void {
  if (depth > 6) return;
  if (path) L(`  ${path.padEnd(34)} ${typeOf(value)}${Array.isArray(value) ? ` (${value.length} elementos)` : ""}`);
  if (Array.isArray(value)) {
    value.slice(0, 3).forEach((el, i) => printShape(el, `${path}[${i}]`, depth + 1));
  } else if (isRec(value)) {
    for (const k of Object.keys(value).sort()) printShape(value[k], path ? `${path}.${k}` : k, depth + 1);
  }
}

const nonEmptyString = (v: unknown): boolean => typeof v === "string" && v.length > 0;

function describeDocument(kind: "invoice" | "credit-note", n: number, status: number, doc: unknown): void {
  L(`### ${kind === "invoice" ? "Factura" : "Nota crédito"} ${n}: HTTP ${status}`);
  if (status !== 200 || !isRec(doc)) {
    L("  (sin cuerpo utilizable)");
    L("");
    return;
  }
  L("Claves raíz: " + Object.keys(doc).sort().join(", "));
  const stamp = doc.stamp;
  if (stamp === undefined) {
    L("stamp: AUSENTE (documento sin timbrar o sin envío pedido a la DIAN)");
  } else if (isRec(stamp)) {
    L(`stamp: presente · claves=${Object.keys(stamp).sort().join(",")}`);
    L(`  stamp.status = ${typeof stamp.status === "string" ? JSON.stringify(stamp.status) : typeOf(stamp.status)}`);
    L(`  CUFE presente: ${nonEmptyString(stamp.cufe) ? "SÍ" : "NO"} · CUDE presente: ${nonEmptyString(stamp.cude) ? "SÍ" : "NO"}`);
    L("Forma de `stamp`:");
    printShape(stamp, "stamp");
  } else {
    L(`stamp: ${typeOf(stamp)}`);
  }
  L("");
}

function describeStampErrors(n: number, status: number, body: unknown): void {
  L(`### /stamp/errors de la factura ${n}: HTTP ${status}`);
  if (body === null || body === undefined) {
    L("  (cuerpo vacío o no JSON)");
  } else {
    L(`Forma (solo estructura; el texto de los errores NO se imprime):`);
    printShape(body, "$");
  }
  L("");
}

// ---------------------------------------------------------------------------

interface Args {
  invoices: string[];
  names: string[];
  creditNotes: string[];
}

function parseArgs(argv: string[]): Args {
  const invoices: string[] = [];
  const names: string[] = [];
  const creditNotes: string[] = [];
  for (const a of argv) {
    const m = /^--(invoice|credit-note|name)=(.+)$/.exec(a);
    if (!m) throw new Error(`Argumento no reconocido: ${a}\n${USAGE}`);
    (m[1] === "invoice" ? invoices : m[1] === "name" ? names : creditNotes).push(m[2].trim());
  }
  const total = invoices.length + names.length + creditNotes.length;
  if (total === 0) throw new Error(`No se pasó ningún id; no se hizo ninguna petición.\n${USAGE}`);
  if (total > MAX_DOCS) throw new Error(`Máximo ${MAX_DOCS} ids en total (presupuesto de peticiones); se pasaron ${total}.`);
  return { invoices, names, creditNotes };
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}; no se hizo ninguna petición. Use --env-file=.env.local con credenciales de Siigo.`);
  return v;
}

/** Resuelve `name` → id con el listado; falla si no hay exactamente una coincidencia exacta. */
async function resolveInvoiceId(name: string, headers: Record<string, string>): Promise<string> {
  const res = await http("GET", `/v1/invoices?name=${encodeURIComponent(name)}&page=1&page_size=25`, headers);
  const results = isRec(res.json) && Array.isArray(res.json.results) ? res.json.results : [];
  const hits = results.filter((r): r is Rec => isRec(r) && r.name === name && typeof r.id === "string");
  if (res.status !== 200 || hits.length !== 1) {
    throw new Error(
      `No se pudo resolver «${name}»: HTTP ${res.status}, ${hits.length} coincidencias exactas (se exige 1). ` +
        `Revise el nombre tal como lo muestra Siigo Nube (p. ej. FV-003-457) y que las credenciales sean de ese entorno.`,
    );
  }
  return hits[0].id as string;
}

async function main(): Promise<void> {
  const { invoices: invoiceIds, names, creditNotes } = parseArgs(process.argv.slice(2));
  const partnerId = requireEnv("SIIGO_PARTNER_ID");
  const username = requireEnv("SIIGO_USERNAME");
  const accessKey = requireEnv("SIIGO_ACCESS_KEY");

  log("Autenticando contra Siigo...");
  const auth = await http("POST", "/auth", { "Partner-Id": partnerId }, { username, access_key: accessKey });
  const token = isRec(auth.json) ? auth.json.access_token : undefined;
  if (auth.status !== 200 || typeof token !== "string") {
    throw new Error(
      `POST /auth respondió HTTP ${auth.status}${siigoErrorDetail(auth.json)}; no se pudo obtener el token. ` +
        `Revise las credenciales y que ${new URL(baseUrl()).host} sea el entorno de esas credenciales.`,
    );
  }
  const headers = { "Partner-Id": partnerId, Authorization: `Bearer ${token}` };
  const invoices = [...invoiceIds];
  for (const name of names) invoices.push(await resolveInvoiceId(name, headers));

  L("=".repeat(78));
  L(`T11 — forma real de \`stamp\` y /stamp/errors (Siigo) · ${new Date().toISOString()}`);
  L(`Base: ${new URL(baseUrl()).host}`);
  L("=".repeat(78));
  L("");

  let n = 0;
  for (const id of invoices) {
    n++;
    log(`Factura ${n}...`);
    const inv = await http("GET", `/v1/invoices/${encodeURIComponent(id)}`, headers);
    describeDocument("invoice", n, inv.status, inv.json);
    const errs = await http("GET", `/v1/invoices/${encodeURIComponent(id)}/stamp/errors`, headers);
    describeStampErrors(n, errs.status, errs.json);
  }
  for (const id of creditNotes) {
    n++;
    log(`Nota crédito ${n}...`);
    const nc = await http("GET", `/v1/credit-notes/${encodeURIComponent(id)}`, headers);
    describeDocument("credit-note", n, nc.status, nc.json);
  }

  L("## Consumo");
  L(`Peticiones HTTP: ${requestCount} (presupuesto ≤ ${1 + 3 * n + names.length}) · 429 recibidos: ${rateLimited}`);
  L("");
  L("=".repeat(78));
  console.log(out.join("\n"));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

// Fuerza a TypeScript a tratar este archivo como módulo (ver `medir-t12.ts`).
export {};
