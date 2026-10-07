/**
 * medir-t9.ts — medición READ-ONLY para la Tarea 9 (cliente DIAN completo).
 * Contexto: docs/AUDIT_REPORT.md §11 y microtarea 9.1. 9.9–9.10 (ciudad y
 * responsabilidades fiscales) y la rama X/Y/Z de §11.2-F dependen de este informe.
 *
 * NO emite nada, NO escribe en Postgres. Contra Siigo hace solo GET, más el
 * `POST /auth` (obtener el token; no crea ningún documento). Contra Provet, un
 * `POST` de token y un `GET /client/?id__in=` (solo lectura).
 *
 * Preguntas que responde:
 *   Siigo
 *   - `GET /v1/id-types`, `/v1/fiscal-responsibilities`, `/v1/cities` [TER]: ¿qué
 *     claves y tipos traen, cuántos elementos, hay paginación, trae el
 *     departamento (¿se puede filtrar por él?).
 *   - `GET /v1/customers?identification=<id>&branch_office=0`: ¿qué terceros ya
 *     existen y qué campos traen (`id_type`, `check_digit`, `person_type`,
 *     `address.city.*`, `fiscal_responsibilities`, nº de `contacts`)?
 *   Provet
 *   - `GET /client/?id__in=`: distribución de `customer_type` y cuántos clientes
 *     traen `organization_name`, `city`, `street_address`, `id_number`,
 *     `vat_number`.
 *
 * PRIVACIDAD: imprime ESTRUCTURA (claves, tipos), recuentos y longitudes, nunca
 * un valor de muestra: ni nombres, ni documentos, ni correos, ni direcciones, ni
 * los ids que se pasan por argumento (se numeran «tercero 1», «cliente 1»).
 * Únicas excepciones, ambas valores de catálogo/enumerados y no personales: los
 * `code` de `/v1/id-types` y `/v1/fiscal-responsibilities` (listas cortas, tope
 * 40) y los valores de `customer_type` de Provet (0–9). Aun así, revise la salida
 * antes de pegarla en EVIDENCIA_APIS.md.
 *
 * ---------------------------------------------------------------------------
 * PRESUPUESTO DE RATE LIMIT (producción 100 peticiones/min por empresa;
 * sandbox 10/min)
 *
 *   Siigo:  POST /auth 1 + 3 catálogos + N terceros (--customer, N ≤ 5)  ≤ 9
 *   Provet: 1 token + 1 GET (--provet-client, hasta 25 ids en UNA petición)
 *
 * Salvaguardas: timeout de 30 s por petición; ante un 429 reintenta UNA vez si
 * `Retry-After` ≤ 30 s, si no, lo reporta y no insiste; nunca hay bucles.
 *
 * Uso, desde la raíz del repo, con `.env.local` con las credenciales del entorno
 * a medir (producción):
 *   npx tsx --env-file=.env.local scripts/medir-t9.ts \
 *     --customer=<identificación> [--customer=...] [--customer=222222222222] \
 *     --provet-client=<id> [--provet-client=<id>] > medicion-t9.txt
 *
 * Cada bloque es opcional: sin `--customer` no se llama a Siigo (ni siquiera
 * `/auth`); sin `--provet-client` no se llama a Provet. Los catálogos de Siigo
 * se miden siempre que haya algún `--customer`, o con `--catalogs` solo.
 * Sin argumentos o sin credenciales sale con un mensaje claro y 0 peticiones.
 *
 * Variables: SIIGO_USERNAME, SIIGO_ACCESS_KEY, SIIGO_PARTNER_ID,
 * SIIGO_API_BASE_URL (o SIIGO_BASE_URL; por defecto https://api.siigo.com);
 * PROVET_BASE_URL, PROVET_TOKEN_URL, PROVET_CLIENT_ID, PROVET_CLIENT_SECRET.
 *
 * Sin alias `@/` y sin importar nada de `src/` (convención de `medir-t11.ts`):
 * el progreso va por stderr, el informe por stdout. Las funciones puras de
 * resumen se exportan para el test (`src/test/medirT9.test.ts`).
 */

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RETRY_AFTER_S = 30;
const MAX_CUSTOMERS = 5;
const MAX_PROVET_CLIENTS = 25;
const MAX_CODES_LISTED = 40;
const USAGE =
  "Uso: npx tsx --env-file=.env.local scripts/medir-t9.ts [--catalogs] [--customer=<identificación>]... (máx. 5) [--provet-client=<id>]... (máx. 25)";

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const typeOf = (v: unknown): string => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
const nonEmpty = (v: unknown): boolean => (typeof v === "string" ? v.trim().length > 0 : v !== null && v !== undefined);

// ---------------------------------------------------------------------------
// Resumen puro (sin E/S, sin valores personales)
// ---------------------------------------------------------------------------

/** Ruta · tipo (· longitud si es array) de `value`, sin ningún valor escalar. */
export function shapeLines(value: unknown, path: string, depth = 0): string[] {
  if (depth > 6) return [];
  const lines: string[] = [];
  if (path) lines.push(`  ${path.padEnd(38)} ${typeOf(value)}${Array.isArray(value) ? ` (${value.length} elementos)` : ""}`);
  if (Array.isArray(value)) {
    value.slice(0, 3).forEach((el, i) => lines.push(...shapeLines(el, `${path}[${i}]`, depth + 1)));
  } else if (isRec(value)) {
    for (const k of Object.keys(value).sort()) lines.push(...shapeLines(value[k], path ? `${path}.${k}` : k, depth + 1));
  }
  return lines;
}

/** Elementos de una respuesta de lista: array directo o `results`. */
function listItems(json: unknown): unknown[] {
  if (Array.isArray(json)) return json;
  return isRec(json) && Array.isArray(json.results) ? json.results : [];
}

/** Claves de la raíz que no son la lista: paginación y totales (solo nombre y tipo). */
function envelopeLines(json: unknown): string[] {
  if (!isRec(json)) return [`  raíz: ${typeOf(json)} (sin sobre de paginación)`];
  return Object.keys(json)
    .sort()
    .filter((k) => k !== "results")
    .map((k) => `  ${k.padEnd(38)} ${typeOf(json[k])}`);
}

/** Informe de un catálogo (`id-types`, `fiscal-responsibilities`, `cities`). */
export function describeCatalog(name: string, status: number, json: unknown, listCodes: boolean): string[] {
  const out = [`### ${name}: HTTP ${status}`];
  if (status !== 200) return [...out, "  (sin cuerpo utilizable)", ""];
  const items = listItems(json);
  out.push(`Elementos en esta respuesta: ${items.length} · raíz: ${Array.isArray(json) ? "array directo" : "objeto con results"}`);
  out.push("Sobre / paginación (claves y tipos):", ...envelopeLines(json));
  if (items.length > 0) out.push("Forma del primer elemento:", ...shapeLines(items[0], "$"));
  if (items.length > 0 && !items.some((i) => isRec(i) && ("state_code" in i || "state" in i || "department" in i))) {
    out.push("Departamento en el elemento: NO se ve (no se puede filtrar por departamento con lo medido)");
  } else if (items.length > 0) {
    out.push("Departamento en el elemento: SÍ (state_code/state/department)");
  }
  if (listCodes) {
    const codes = items.flatMap((i) => (isRec(i) && (typeof i.code === "string" || typeof i.code === "number") ? [String(i.code)] : []));
    out.push(`Códigos (${codes.length}): ${codes.slice(0, MAX_CODES_LISTED).join(", ")}${codes.length > MAX_CODES_LISTED ? ", …" : ""}`);
  }
  return [...out, ""];
}

/** Presencia de los campos del tercero que importan a T9; nunca el valor. */
export function describeCustomer(n: number, identificationLength: number, status: number, json: unknown): string[] {
  const out = [`### Tercero ${n} (identificación de ${identificationLength} caracteres): HTTP ${status}`];
  if (status !== 200) return [...out, "  (sin cuerpo utilizable)", ""];
  const items = listItems(json);
  out.push(`Coincidencias: ${items.length}${items.length === 0 ? " → el tercero NO existe en Siigo" : ""}`);
  const c = items.find(isRec);
  if (!c) return [...out, ""];
  out.push("Claves raíz: " + Object.keys(c).sort().join(", "));
  const address = isRec(c.address) ? c.address : undefined;
  const city = address && isRec(address.city) ? address.city : undefined;
  const presence: Array<[string, unknown]> = [
    ["id_type", c.id_type],
    ["check_digit", c.check_digit],
    ["person_type", c.person_type],
    ["address", c.address],
    ["address.city", address?.city],
    ["fiscal_responsibilities", c.fiscal_responsibilities],
  ];
  for (const [label, v] of presence) {
    out.push(`  ${label.padEnd(26)} ${v === undefined ? "AUSENTE" : `${typeOf(v)}${nonEmpty(v) ? "" : " (vacío)"}`}`);
  }
  if (isRec(c.id_type)) out.push(`  id_type claves: ${Object.keys(c.id_type).sort().join(", ")}`);
  if (typeof c.check_digit === "string") out.push(`  check_digit longitud: ${c.check_digit.length}`);
  if (city) out.push(`  address.city claves: ${Object.keys(city).sort().join(", ")}`);
  if (Array.isArray(c.fiscal_responsibilities)) out.push(`  fiscal_responsibilities: ${c.fiscal_responsibilities.length} elemento(s)`);
  out.push(`  contacts: ${Array.isArray(c.contacts) ? `${c.contacts.length} elemento(s)` : c.contacts === undefined ? "AUSENTE" : typeOf(c.contacts)}`);
  return [...out, ""];
}

/** Distribución de `customer_type` y recuentos de campos de los clientes de Provet. */
export function describeProvetClients(status: number, json: unknown, requested: number): string[] {
  const out = [`### Clientes de Provet: HTTP ${status}`];
  if (status !== 200) return [...out, "  (sin cuerpo utilizable)", ""];
  const rows = listItems(json).filter(isRec);
  out.push(`Pedidos: ${requested} · devueltos: ${rows.length}`);
  out.push("Sobre / paginación (claves y tipos):", ...envelopeLines(json));
  const dist = new Map<string, number>();
  for (const r of rows) {
    const t = r.customer_type;
    // Solo un valor enumerado corto se imprime tal cual; cualquier otra cosa, solo su tipo.
    const key = (typeof t === "number" && Number.isInteger(t) && t >= 0 && t <= 9) || (typeof t === "string" && /^\d$/.test(t)) ? String(t) : `(${typeOf(t)})`;
    dist.set(key, (dist.get(key) ?? 0) + 1);
  }
  out.push("customer_type: " + ([...dist.entries()].sort().map(([k, n]) => `${k} → ${n}`).join(" · ") || "(sin filas)"));
  for (const f of ["organization_name", "city", "street_address", "id_number", "vat_number"]) {
    out.push(`  ${f.padEnd(20)} con valor: ${rows.filter((r) => nonEmpty(r[f])).length}/${rows.length}`);
  }
  if (rows.length > 0) out.push("Claves del primer cliente: " + Object.keys(rows[0]).sort().join(", "));
  return [...out, ""];
}

// ---------------------------------------------------------------------------
// Argumentos
// ---------------------------------------------------------------------------

export interface Args {
  catalogs: boolean;
  customers: string[];
  provetClients: string[];
}

export function parseArgs(argv: string[]): Args {
  const customers: string[] = [];
  const provetClients: string[] = [];
  let catalogs = false;
  for (const a of argv) {
    if (a === "--catalogs") {
      catalogs = true;
      continue;
    }
    const m = /^--(customer|provet-client)=(.+)$/.exec(a);
    if (!m) throw new Error(`Argumento no reconocido: ${a.startsWith("--customer") || a.startsWith("--provet") ? "(valor omitido)" : a}\n${USAGE}`);
    const v = m[2].trim();
    if (m[1] === "customer") {
      if (!/^[A-Za-z0-9]{1,30}$/.test(v)) throw new Error(`--customer debe ser alfanumérico de 1 a 30 caracteres.\n${USAGE}`);
      if (!customers.includes(v)) customers.push(v);
    } else {
      if (!/^\d{1,12}$/.test(v)) throw new Error(`--provet-client debe ser un id numérico.\n${USAGE}`);
      if (!provetClients.includes(v)) provetClients.push(v);
    }
  }
  if (customers.length > MAX_CUSTOMERS) throw new Error(`Máximo ${MAX_CUSTOMERS} --customer (presupuesto de peticiones); se pasaron ${customers.length}.`);
  if (provetClients.length > MAX_PROVET_CLIENTS) throw new Error(`Máximo ${MAX_PROVET_CLIENTS} --provet-client; se pasaron ${provetClients.length}.`);
  if (!catalogs && customers.length === 0 && provetClients.length === 0) {
    throw new Error(`No se pidió ninguna medición; no se hizo ninguna petición.\n${USAGE}`);
  }
  return { catalogs: catalogs || customers.length > 0, customers, provetClients };
}

// ---------------------------------------------------------------------------
// E/S
// ---------------------------------------------------------------------------

const log = (s: string) => console.error(s);

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}; no se hizo ninguna petición. Use --env-file=.env.local con las credenciales.`);
  return v;
}

function siigoBase(): string {
  return (process.env.SIIGO_API_BASE_URL ?? process.env.SIIGO_BASE_URL ?? "https://api.siigo.com").replace(/\/$/, "");
}

let requestCount = 0;
let rateLimited = 0;

async function http(
  method: "GET" | "POST",
  url: string,
  headers: Record<string, string>,
  body?: string,
): Promise<{ status: number; json: unknown }> {
  for (let attempt = 0; ; attempt++) {
    requestCount++;
    const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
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

async function measureSiigo(args: Args, out: string[]): Promise<void> {
  const partnerId = requireEnv("SIIGO_PARTNER_ID");
  const username = requireEnv("SIIGO_USERNAME");
  const accessKey = requireEnv("SIIGO_ACCESS_KEY");
  log("Autenticando contra Siigo...");
  const auth = await http("POST", `${siigoBase()}/auth`, { "Content-Type": "application/json", "Partner-Id": partnerId }, JSON.stringify({ username, access_key: accessKey }));
  const token = isRec(auth.json) ? auth.json.access_token : undefined;
  if (auth.status !== 200 || typeof token !== "string") {
    throw new Error(`POST /auth respondió HTTP ${auth.status}; no se pudo obtener el token. Revise las credenciales y que ${new URL(siigoBase()).host} sea el entorno de esas credenciales.`);
  }
  const headers = { "Content-Type": "application/json", "Partner-Id": partnerId, Authorization: `Bearer ${token}` };

  out.push("## Siigo — catálogos [TER]", "");
  for (const [path, code] of [
    ["/v1/id-types", true],
    ["/v1/fiscal-responsibilities", true],
    ["/v1/cities", false],
  ] as const) {
    log(`GET ${path}...`);
    const r = await http("GET", `${siigoBase()}${path}`, headers);
    out.push(...describeCatalog(path, r.status, r.json, code));
  }

  if (args.customers.length > 0) out.push("## Siigo — terceros existentes", "");
  let n = 0;
  for (const id of args.customers) {
    n++;
    log(`Tercero ${n}...`);
    const r = await http("GET", `${siigoBase()}/v1/customers?identification=${encodeURIComponent(id)}&branch_office=0`, headers);
    out.push(...describeCustomer(n, id.length, r.status, r.json));
  }
}

async function measureProvet(args: Args, out: string[]): Promise<void> {
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  log("Autenticando contra Provet...");
  const tokenRes = await http(
    "POST",
    requireEnv("PROVET_TOKEN_URL"),
    { "Content-Type": "application/x-www-form-urlencoded" },
    new URLSearchParams({ grant_type: "client_credentials", client_id: requireEnv("PROVET_CLIENT_ID"), client_secret: requireEnv("PROVET_CLIENT_SECRET") }).toString(),
  );
  const token = isRec(tokenRes.json) ? tokenRes.json.access_token : undefined;
  if (tokenRes.status !== 200 || typeof token !== "string") throw new Error(`Auth de Provet falló (HTTP ${tokenRes.status}).`);
  log("GET /client/...");
  const r = await http(
    "GET",
    `${base}/client/?id__in=${args.provetClients.join(",")}&page_size=${args.provetClients.length}`,
    { Accept: "application/json", Authorization: `Bearer ${token}` },
  );
  out.push("## Provet — clientes", "", ...describeProvetClients(r.status, r.json, args.provetClients.length));
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  // Todas las credenciales antes de la primera petición: falla en seco, sin medir a medias.
  if (args.catalogs) ["SIIGO_PARTNER_ID", "SIIGO_USERNAME", "SIIGO_ACCESS_KEY"].forEach(requireEnv);
  if (args.provetClients.length > 0) ["PROVET_BASE_URL", "PROVET_TOKEN_URL", "PROVET_CLIENT_ID", "PROVET_CLIENT_SECRET"].forEach(requireEnv);
  const out: string[] = ["=".repeat(78), `T9 — cliente DIAN: Siigo y Provet (solo lectura) · ${new Date().toISOString()}`, "=".repeat(78), ""];
  if (args.catalogs) {
    out.splice(3, 0, `Siigo: ${new URL(siigoBase()).host}`);
    await measureSiigo(args, out);
  }
  if (args.provetClients.length > 0) await measureProvet(args, out);
  out.push("## Consumo", `Peticiones HTTP: ${requestCount} · 429 recibidos: ${rateLimited}`, "", "=".repeat(78));
  console.log(out.join("\n"));
}

// El test importa las funciones puras; no debe disparar peticiones.
if (!process.env.VITEST) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
