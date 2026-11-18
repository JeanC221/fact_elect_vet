/**
 * probar-nc-parcial-sandbox.ts — sonda de ESCRITURA, SOLO SANDBOX (plan NC, `docs/PLAN_NOTAS_CREDITO_PRIMER_USO.md`
 * NC5; registro en `docs/apis/EVIDENCIA_APIS.md` §1.22).
 *
 * Preguntas sobre `POST /v1/credit-notes` (H-2 y H-3):
 *   a) ¿acepta `items.taxed_price` (lo que envía la NC parcial hoy) o responde con un error que nombre el campo?
 *   b) con `reason: 7` (la tabla de Siigo lista 1,2,3,4,6,7; el esquema dice 1–6), ¿qué responde?
 *
 * AVISO: el sandbox no timbra y Siigo exige la factura enviada a la DIAN para aplicarle una NC (`invalid_document`).
 * Si ese error tapa la validación de campos el resultado es «NO CONCLUYENTE» y se anota así; no se reintenta.
 *
 * GUARDAS (probadas en `src/test/probarNcParcialSandbox.test.ts`), todas antes de la primera petición:
 *   - `SIIGO_SANDBOX_MODE=true` y usuario `@siigoapi.com` (el sandbox comparte host con producción).
 *   - Base exacta `https://api.siigo.com`.
 *   - Cupo por modo en código: lanza antes de la petición que lo excede. SIN reintentos (un 5xx consume la
 *     `Idempotency-Key` y puede haber creado el documento). Pausa de 6,5 s (sandbox: 10/min).
 *   - `Idempotency-Key` alfanumérica, ≤ 30, nueva por cada POST.
 *   - `stamp.send: true` (NC, DIAN Res. 000042: siempre) y `mail.send: false` (datos inventados, nada de correo).
 *
 * CADA CORRIDA REQUIERE EL «SÍ» EXPLÍCITO DE JEAN (P-NC3: una por pregunta). Escribe en el sandbox COMPARTIDO.
 *
 *   npx tsx --env-file=.env.sandbox scripts/probar-nc-parcial-sandbox.ts --catalogos
 *   npx tsx --env-file=.env.sandbox scripts/probar-nc-parcial-sandbox.ts --pregunta=a|b \
 *     --invoice=<GUID de una FV del sandbox> --document-type=<NC> --payment-type=<forma> --product=<código> --tax19=<id IVA 19 %>
 *
 * Imprime importes de prueba, ids y errores literales: ni token ni credenciales. Sin alias `@/` (corre con tsx).
 */

const SIIGO_HOST = "api.siigo.com";
const SANDBOX_USER = /@siigoapi\.com$/i;
const TIMEOUT_MS = 30_000;
const PAUSE_MS = 6_500;
const NET = 10_000;
const TOTAL = 11_900; // 10.000 + 19 %

export const QUOTA = { a: 2, b: 2, catalogos: 2 } as const; // /auth + 1 petición
export type Mode = keyof typeof QUOTA;
type Rec = Record<string, unknown>;
type Env = Record<string, string | undefined>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

export class ProbeRefused extends Error {
  constructor(message: string) {
    super(`${message}; no se hizo ninguna petición.`);
    this.name = "ProbeRefused";
  }
}

export function assertSandboxTarget(env: Env, baseUrl: string) {
  const username = env.SIIGO_USERNAME ?? "";
  const accessKey = env.SIIGO_ACCESS_KEY ?? "";
  const partnerId = env.SIIGO_PARTNER_ID ?? "";
  if (!username || !accessKey || !partnerId) throw new ProbeRefused("Faltan SIIGO_USERNAME, SIIGO_ACCESS_KEY o SIIGO_PARTNER_ID (use --env-file=.env.sandbox)");
  if (env.SIIGO_SANDBOX_MODE !== "true" || !SANDBOX_USER.test(username)) throw new ProbeRefused("Negado: solo sandbox (SIIGO_SANDBOX_MODE=true y usuario @siigoapi.com)");
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new ProbeRefused("Base de Siigo ilegible");
  }
  if (url.protocol !== "https:" || url.host !== SIIGO_HOST) throw new ProbeRefused(`Negado: la base debe ser https://${SIIGO_HOST}`);
  return { username, accessKey, partnerId };
}

export interface NcArgs {
  mode: "a" | "b";
  invoice: string;
  documentType: number;
  paymentType: number;
  product: string;
  tax19: number;
}
export type Args = { mode: "catalogos" } | NcArgs;

export function parseArgs(argv: readonly string[]): Args {
  const get = (name: string, pattern: RegExp): string => {
    const v = argv.find((x) => x.startsWith(`--${name}=`))?.slice(name.length + 3);
    if (!v || !pattern.test(v)) throw new ProbeRefused(`Falta o no es válido --${name}=…`);
    return v;
  };
  if (argv.includes("--catalogos")) return { mode: "catalogos" };
  const q = get("pregunta", /^[ab]$/) as "a" | "b";
  return {
    mode: q,
    invoice: get("invoice", /^[A-Za-z0-9-]{1,64}$/),
    documentType: Number(get("document-type", /^\d{1,10}$/)),
    paymentType: Number(get("payment-type", /^\d{1,10}$/)),
    product: get("product", /^[\w.-]{1,30}$/),
    tax19: Number(get("tax19", /^\d{1,10}$/)),
  };
}

export function bogotaDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Misma forma que `generateIdempotencyKey` de `src/services/siigoApi.ts` (no se importa: usa alias `@/`). */
export function newIdempotencyKey(): string {
  return crypto.randomUUID().replace(/-/g, "").substring(0, 30);
}

/**
 * a) como la NC parcial de hoy: `taxed_price`, motivo 1. b) como la anulación total: `price` (documentado), motivo 7.
 * Cada pregunta cambia UNA sola cosa respecto a lo documentado, para que el error sea atribuible.
 */
export function buildCreditNotePayload(a: NcArgs, date: string) {
  const line = { code: a.product, description: "Prueba NC parcial", quantity: 1, taxes: [{ id: a.tax19 }] };
  return {
    document: { id: a.documentType },
    invoice: a.invoice,
    date,
    reason: a.mode === "b" ? 7 : 1,
    observations: `NC5 sonda ${a.mode} (sandbox, datos inventados)`,
    items: [a.mode === "a" ? { ...line, taxed_price: TOTAL } : { ...line, price: NET }],
    payments: [{ id: a.paymentType, value: TOTAL }],
    stamp: { send: true },
    mail: { send: false },
  };
}

export function assertFlags(p: { stamp: { send: boolean }; mail: { send: boolean } }): void {
  if (p.stamp.send !== true) throw new ProbeRefused("Negado: stamp.send debe ser true en una nota crédito (DIAN Res. 000042)");
  if (p.mail.send !== false) throw new ProbeRefused("Negado: mail.send debe ser false");
}

export interface Deps {
  fetch: typeof fetch;
  baseUrl: string;
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

export function createClient(d: Deps & { max: number }) {
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const pause = d.pauseMs ?? PAUSE_MS;
  let count = 0;
  let lastAt = 0;
  return {
    get count() {
      return count;
    },
    async call(method: "GET" | "POST", path: string, headers: Record<string, string>, body?: unknown) {
      if (count >= d.max) throw new Error(`Cupo agotado (${d.max} peticiones); no se envía ${method} ${path.split("?")[0]}.`);
      const wait = lastAt + pause - Date.now();
      if (wait > 0) await sleep(wait);
      count++;
      lastAt = Date.now();
      const h = { "Content-Type": "application/json", ...headers, ...(method === "POST" && path !== "/auth" ? { "Idempotency-Key": newIdempotencyKey() } : {}) };
      let res: Response;
      try {
        res = await d.fetch(`${d.baseUrl}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        throw new Error(method === "POST" && path !== "/auth" ? `${method} ${path} sin respuesta (${why}): el documento PUEDE existir. NO se reintenta; revise el sandbox.` : `${method} ${path.split("?")[0]} sin respuesta (${why}).`);
      }
      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        /* sin JSON */
      }
      return { status: res.status, json };
    },
  };
}

export function errorsOf(json: unknown): string {
  const list = isRec(json) ? (Array.isArray(json.Errors) ? json.Errors : Array.isArray(json.errors) ? json.errors : [json]) : [];
  const parts = list.filter(isRec).map((e) => `${String(e.Code ?? e.code ?? "?")}: ${String(e.Message ?? e.message ?? "")}${Array.isArray(e.Params) ? ` [${e.Params.join(", ")}]` : ""}`);
  return parts.length ? parts.join(" | ").slice(0, 800) : "(sin detalle)";
}

/** Veredicto literal de la pregunta; ante la duda, «no concluyente» (no se infiere nada que Siigo no dijo). */
export function verdict(mode: "a" | "b", status: number, json: unknown): string {
  const campo = mode === "a" ? "taxed_price" : "reason";
  if (status === 200 || status === 201) return `ACEPTÓ (HTTP ${status}): Siigo admite ${mode === "a" ? "items.taxed_price" : "reason: 7"} en esta NC.`;
  const text = errorsOf(json);
  if (status >= 500) return `NO CONCLUYENTE (HTTP ${status}): error de servidor; la NC PUEDE existir, no se reintenta.`;
  if (/invalid_document|dian|electr[oó]nic/i.test(text)) return `NO CONCLUYENTE (HTTP ${status}): la precondición de la DIAN tapa la validación de campos · ${text}`;
  if (text.toLowerCase().includes(campo) || (mode === "a" && /\bprice\b/i.test(text))) return `RECHAZÓ NOMBRANDO EL CAMPO (HTTP ${status}) · ${text}`;
  return `NO CONCLUYENTE (HTTP ${status}): el error no nombra el campo · ${text}`;
}

const list = (j: unknown): Rec[] => (Array.isArray(j) ? j : isRec(j) && Array.isArray(j.results) ? j.results : []).filter(isRec);

export async function run(argv: readonly string[], env: Env, d: Deps, out: string[] = []): Promise<string> {
  const L = (s = "") => out.push(s);
  const a = parseArgs(argv);
  const cred = assertSandboxTarget(env, d.baseUrl);
  const client = createClient({ ...d, max: QUOTA[a.mode] });
  const date = bogotaDate((d.now ?? (() => new Date()))());
  const payload = a.mode === "catalogos" ? null : buildCreditNotePayload(a, date);
  if (payload) assertFlags(payload);

  const auth = await client.call("POST", "/auth", { "Partner-Id": cred.partnerId }, { username: cred.username, access_key: cred.accessKey });
  const token = isRec(auth.json) ? auth.json.access_token : undefined;
  if (auth.status !== 200 || typeof token !== "string") throw new Error(`POST /auth respondió HTTP ${auth.status}: ${errorsOf(auth.json)}`);
  const h = { "Partner-Id": cred.partnerId, Authorization: `Bearer ${token}` };

  L("=".repeat(78));
  L(`NC5 — sonda de nota crédito en sandbox · modo ${a.mode} · fecha Bogotá ${date} · cupo ${QUOTA[a.mode]}`);
  L("=".repeat(78));
  if (a.mode === "catalogos") {
    const r = await client.call("GET", "/v1/document-types?type=NC", h);
    L(`\n## GET /v1/document-types?type=NC → HTTP ${r.status}`);
    for (const x of list(r.json)) L(`  id=${String(x.id)} · ${String(x.code ?? "")} ${String(x.name)} · active=${String(x.active)}`);
  } else {
    L(`\nPregunta ${a.mode}: ${a.mode === "a" ? "items.taxed_price" : "reason 7"} · invoice=${a.invoice} · total=${TOTAL}`);
    L(`Payload (sin credenciales): ${JSON.stringify(payload)}`);
    const r = await client.call("POST", "/v1/credit-notes", h, payload);
    L(`\n## POST /v1/credit-notes → HTTP ${r.status}`);
    L(`  RESPUESTA LITERAL: ${JSON.stringify(r.json).slice(0, 1500)}`);
    L(`  VEREDICTO: ${verdict(a.mode, r.status, r.json)}`);
  }
  L(`\nPeticiones HTTP: ${client.count}/${QUOTA[a.mode]}. Lo creado queda en el sandbox compartido; no se anula desde aquí.`);
  return out.join("\n");
}

async function main(): Promise<void> {
  const { siigoApiBaseUrl } = await import("../src/services/siigoConfig");
  const out: string[] = [];
  try {
    console.log(await run(process.argv.slice(2), process.env, { fetch, baseUrl: siigoApiBaseUrl() }, out));
  } catch (e) {
    if (out.length) console.log(out.join("\n"));
    throw e;
  }
}

if (!process.env.VITEST) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
