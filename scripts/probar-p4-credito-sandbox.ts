/**
 * probar-p4-credito-sandbox.ts — sonda S2 de ESCRITURA, SOLO SANDBOX (plan A2 §9,
 * `docs/PLAN_A2_FACTURA_CREDITO.md` T10; `docs/AUDIT_REPORT.md` §20.7; registro en
 * `docs/apis/EVIDENCIA_APIS.md` §1.20).
 *
 * Pregunta: ¿Siigo acepta una FV con la forma de pago a crédito del sandbox y `due_date` = fecha de la factura
 * (201)? ¿Qué devuelve el `GET` en `payments[]` (¿trae `due_date`?) y en `balance`? Tras **un** recibo de caja
 * `DebtPayment` por el total contra la cuota de esa FV, ¿`balance` baja a 0?
 *
 * Una línea de `price` 10.000 neto con IVA 19 % ⇒ total 11.900 exacto: sin redondeo de por medio (§1.16), un
 * `invalid_total_payments` aquí no es ruido de centavos.
 *
 * GUARDAS (probadas en `src/test/probarP4CreditoSandbox.test.ts`), todas antes de la primera petición:
 *   - `SIIGO_SANDBOX_MODE=true` y usuario que termina en `@siigoapi.com`. El sandbox de Siigo comparte host con
 *     producción (`api.siigo.com`): lo que separa uno de otro es la credencial, no la URL.
 *   - Base exacta `https://api.siigo.com`: ningún otro host ni proxy.
 *   - `stamp.send: false` (es una FACTURA en sandbox; regla de `.claude/CLAUDE.md`) y `mail.send: false`.
 *   - Cupo por modo impuesto en código; lanza antes de la petición que lo excede. SIN reintentos: un 500 de Siigo
 *     consume la `Idempotency-Key` y puede haber creado el documento (§1.5). Pausa de 6,5 s (sandbox: 10/min).
 *   - `Idempotency-Key` alfanumérica, ≤ 30, nueva por cada POST.
 *
 * CADA CORRIDA REQUIERE EL «SÍ» EXPLÍCITO DE JEAN. Crea en el sandbox COMPARTIDO 1 tercero inventado, 1 FV y
 * (modo completo) 1 RC. No se anulan desde aquí.
 *
 * Modos y cupo (`QUOTA`):
 *   completa      1 /auth + POST FV + GET FV + POST RC + GET FV + GET RC = 6
 *   --sin-recibo  1 /auth + POST FV + GET FV = 3 (Jean hace el recibo a mano en Siigo Nube sandbox)
 *   --verificar=<id FV>   1 /auth + GET FV = 2 (después del recibo a mano)
 *   --catalogos   1 /auth + 3 GET, solo lectura: formas de pago FV/RC y tipos RC
 *
 *   npx tsx --env-file=.env.sandbox scripts/probar-p4-credito-sandbox.ts --catalogos > catalogos-p4.txt
 *   npx tsx --env-file=.env.sandbox scripts/probar-p4-credito-sandbox.ts \
 *     --document-type=<FV> --seller=<id> --credit-payment-type=<forma con due_date=true> --product=<código> \
 *     --tax19=<id IVA 19 %> --voucher-document-type=<RC> --cash-payment-type=<forma SIN vencimiento> > prueba-p4.txt
 *   (los ids de FV, vendedor, producto e IVA: `scripts/probar-t10-redondeo.ts --catalogos`)
 *
 * Imprime importes de prueba, ids de documento y nombres de claves: ni el token ni las credenciales. Sin alias `@/`.
 */

const SIIGO_HOST = "api.siigo.com";
const SANDBOX_USER = /@siigoapi\.com$/i;
const TIMEOUT_MS = 30_000;
const PAUSE_MS = 6_500;
const NET = 10_000;
const TOTAL = 11_900; // 10.000 + 19 %

export const QUOTA = { completa: 6, "sin-recibo": 3, verificar: 2, catalogos: 4 } as const;
export type Mode = keyof typeof QUOTA;

type Rec = Record<string, unknown>;
type Env = Record<string, string | undefined>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const NO_REQUEST = "no se hizo ninguna petición";

export class ProbeRefused extends Error {
  constructor(message: string) {
    super(`${message}; ${NO_REQUEST}.`);
    this.name = "ProbeRefused";
  }
}

/** Guarda de destino: sandbox por modo, usuario y host exacto. Devuelve las credenciales sin imprimirlas. */
export function assertSandboxTarget(env: Env, baseUrl: string) {
  const username = env.SIIGO_USERNAME ?? "";
  const accessKey = env.SIIGO_ACCESS_KEY ?? "";
  const partnerId = env.SIIGO_PARTNER_ID ?? "";
  if (!username || !accessKey || !partnerId) throw new ProbeRefused("Faltan SIIGO_USERNAME, SIIGO_ACCESS_KEY o SIIGO_PARTNER_ID (use --env-file=.env.sandbox)");
  if (env.SIIGO_SANDBOX_MODE !== "true" || !SANDBOX_USER.test(username)) {
    throw new ProbeRefused("Negado: solo sandbox (SIIGO_SANDBOX_MODE=true y usuario @siigoapi.com)");
  }
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new ProbeRefused(`Base de Siigo ilegible`);
  }
  if (url.protocol !== "https:" || url.host !== SIIGO_HOST) throw new ProbeRefused(`Negado: la base debe ser https://${SIIGO_HOST}`);
  return { username, accessKey, partnerId };
}

export type Args = { mode: "catalogos" } | { mode: "verificar"; verify: string } | EmitArgs;
export interface EmitArgs {
  mode: "completa" | "sin-recibo";
  documentType: number;
  seller: number;
  creditPaymentType: number;
  product: string;
  tax19: number;
  voucherDocumentType: number;
  cashPaymentType: number;
}

export function parseArgs(argv: readonly string[]): Args {
  const get = (name: string, pattern: RegExp): string => {
    const v = argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
    if (!v || !pattern.test(v)) throw new ProbeRefused(`Falta o no es válido --${name}=…`);
    return v;
  };
  const id = (name: string) => Number(get(name, /^\d{1,10}$/));
  if (argv.includes("--catalogos")) return { mode: "catalogos" };
  if (argv.some((a) => a.startsWith("--verificar="))) return { mode: "verificar", verify: get("verificar", /^[A-Za-z0-9-]{1,64}$/) };
  const mode: EmitArgs["mode"] = argv.includes("--sin-recibo") ? "sin-recibo" : "completa";
  return {
    mode,
    documentType: id("document-type"),
    seller: id("seller"),
    creditPaymentType: id("credit-payment-type"),
    product: get("product", /^[\w.-]{1,30}$/),
    tax19: id("tax19"),
    voucherDocumentType: mode === "completa" ? id("voucher-document-type") : 0,
    cashPaymentType: mode === "completa" ? id("cash-payment-type") : 0,
  };
}

/** Fecha de la factura en Colombia, nunca la de UTC (`.claude/CLAUDE.md` §Dates). */
export function bogotaDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Misma forma que `generateIdempotencyKey` de `src/services/siigoApi.ts` (no se importa: usa alias `@/`). */
export function newIdempotencyKey(): string {
  return crypto.randomUUID().replace(/-/g, "").substring(0, 30);
}

export function buildInvoicePayload(a: EmitArgs, date: string, stamp: string) {
  return {
    document: { id: a.documentType },
    date,
    customer: {
      person_type: "Person" as const,
      id_type: "13",
      identification: `9${stamp}`.slice(0, 10).padEnd(10, "0"), // inventado, prefijo 9 para reconocerlo
      branch_office: 0,
      name: ["Prueba", "P4 credito"],
      address: { address: "Calle 1 # 2-3 Bogota", city: { country_code: "Co", state_code: "11", city_code: "11001" } },
      fiscal_responsibilities: [{ code: "R-99-PN" }],
      contacts: [{ first_name: "Prueba", last_name: "Credito", email: "p4-prueba@example.com" }],
    },
    seller: a.seller,
    items: [{ code: a.product, description: "Prueba P4 S2", quantity: 1, price: NET, taxes: [{ id: a.tax19 }] }],
    payments: [{ id: a.creditPaymentType, value: TOTAL, due_date: date }],
    stamp: { send: false },
    mail: { send: false },
    observations: "P4/A2 S2 sonda factura a credito (sandbox, datos inventados)",
  };
}

export function assertNoSendFlags(p: { stamp: { send: boolean }; mail: { send: boolean } }): void {
  if (p.stamp.send !== false) throw new ProbeRefused("Negado: stamp.send debe ser false en una factura de sandbox");
  if (p.mail.send !== false) throw new ProbeRefused("Negado: mail.send debe ser false");
}

export function buildVoucherPayload(a: EmitArgs, date: string, identification: string, due: { prefix: string; consecutive: number }, value: number) {
  return {
    document: { id: a.voucherDocumentType },
    date,
    type: "DebtPayment" as const,
    customer: { identification, branch_office: 0 },
    items: [{ due: { prefix: due.prefix, consecutive: due.consecutive, quote: 1, date }, value }],
    payment: { id: a.cashPaymentType, value },
    observations: "P4/A2 S2 abono unico por el total (sandbox)",
  };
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
      const started = Date.now();
      lastAt = started;
      const h = { "Content-Type": "application/json", ...headers, ...(method === "POST" && path !== "/auth" ? { "Idempotency-Key": newIdempotencyKey() } : {}) };
      let res: Response;
      try {
        res = await d.fetch(`${d.baseUrl}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        throw new Error(method === "POST" && path !== "/auth"
          ? `${method} ${path} sin respuesta (${why}): el documento PUEDE existir en Siigo. NO se reintenta; revise el sandbox en Siigo Nube.`
          : `${method} ${path.split("?")[0]} sin respuesta (${why}).`);
      }
      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        /* sin JSON */
      }
      return { status: res.status, json, ms: Date.now() - started };
    },
  };
}

/** Errores de Siigo: `Errors` en documentos, `errors` en `/auth` (medido 2026-11-16: 401 `not_authorized`). */
export function errorsOf(json: unknown): string {
  const list = isRec(json) ? (Array.isArray(json.Errors) ? json.Errors : Array.isArray(json.errors) ? json.errors : [json]) : [];
  const errs = list;
  const parts = errs.filter(isRec).map((e) => `${String(e.Code ?? e.code ?? "?")}: ${String(e.Message ?? e.message ?? "")}${Array.isArray(e.Params) ? ` [${e.Params.join(", ")}]` : ""}`);
  return parts.length ? parts.join(" | ").slice(0, 800) : "(sin detalle)";
}

/** Lo que S2 pregunta de una FV: forma de `payments[]` y `balance`. Nada del tercero. */
function invoiceFacts(inv: unknown): string[] {
  if (!isRec(inv)) return ["  (cuerpo no es objeto)"];
  const pays = Array.isArray(inv.payments) ? inv.payments.filter(isRec) : null;
  return [
    `  claves raíz: ${Object.keys(inv).sort().join(", ")}`,
    `  name=${JSON.stringify(inv.name ?? null)} · prefix=${JSON.stringify(inv.prefix ?? null)} · number=${JSON.stringify(inv.number ?? null)} · total=${JSON.stringify(inv.total ?? null)} · balance=${JSON.stringify(inv.balance ?? null)}`,
    `  payments: ${pays === null ? "AUSENTE" : `${pays.length} línea(s)`}`,
    ...(pays ?? []).map((p, i) => `    [${i}] claves=${Object.keys(p).sort().join(",")} · id=${JSON.stringify(p.id ?? null)} · value=${JSON.stringify(p.value ?? null)} · due_date=${JSON.stringify(p.due_date ?? null)}`),
  ];
}

/** Veredicto de S2 sobre la FV leída después del recibo (§9: `balance` 0 ⇒ verde). */
export function s2Verdict(inv: unknown): string {
  const bal = isRec(inv) ? inv.balance : undefined;
  return `VEREDICTO S2: ${bal === 0 ? "balance 0 tras 1 recibo ⇒ VERDE" : `balance=${JSON.stringify(bal ?? null)} ⇒ NO verde (A2 no se activa, §9)`}`;
}

/**
 * La cuota que abona el recibo: `name` (`FV-1-7`) partido en prefijo y número, y debe coincidir con `prefix`/`number`
 * si vienen. Sin acuerdo ⇒ null: no se adivina (fallar en voz alta, no gastar un POST del cupo).
 */
export function dueOf(inv: unknown): { prefix: string; consecutive: number } | null {
  if (!isRec(inv) || typeof inv.name !== "string") return null;
  const m = /^(.+)-(\d+)$/.exec(inv.name);
  if (!m) return null;
  const due = { prefix: m[1], consecutive: Number(m[2]) };
  if (inv.number !== undefined && inv.number !== due.consecutive) return null;
  if (inv.prefix !== undefined && inv.prefix !== due.prefix) return null;
  return due;
}

const list = (j: unknown): Rec[] => (Array.isArray(j) ? j : isRec(j) && Array.isArray(j.results) ? j.results : []).filter(isRec);

/** Corre la sonda. Todas las guardas van ANTES de la primera petición. Devuelve el informe. */
export async function run(argv: readonly string[], env: Env, d: Deps, out: string[] = []): Promise<string> {
  const L = (...lines: string[]) => out.push(...(lines.length ? lines : [""]));
  const a = parseArgs(argv);
  const cred = assertSandboxTarget(env, d.baseUrl);
  const client = createClient({ ...d, max: QUOTA[a.mode] });
  const date = bogotaDate((d.now ?? (() => new Date()))());

  const auth = await client.call("POST", "/auth", { "Partner-Id": cred.partnerId }, { username: cred.username, access_key: cred.accessKey });
  const token = isRec(auth.json) ? auth.json.access_token : undefined;
  if (auth.status !== 200 || typeof token !== "string") throw new Error(`POST /auth respondió HTTP ${auth.status}: ${errorsOf(auth.json)}`);
  const h = { "Partner-Id": cred.partnerId, Authorization: `Bearer ${token}` };

  L("=".repeat(78));
  L(`P4/A2 S2 — factura a crédito en sandbox · modo ${a.mode} · ${new Date().toISOString()}`);
  L(`Base: ${SIIGO_HOST} · fecha Bogotá ${date} · stamp.send=false · mail.send=false · cupo ${QUOTA[a.mode]}`);
  L("=".repeat(78));

  if (a.mode === "catalogos") {
    for (const path of ["/v1/payment-types?document_type=FV", "/v1/payment-types?document_type=RC", "/v1/document-types?type=RC"]) {
      const r = await client.call("GET", path, h);
      L(`\n## GET ${path} → HTTP ${r.status}`);
      for (const x of list(r.json)) L(`  id=${String(x.id)} · ${String(x.code ?? "")} ${String(x.name)} · type=${String(x.type ?? "")} · due_date=${String(x.due_date ?? "")} · active=${String(x.active)}`);
    }
  } else if (a.mode === "verificar") {
    const g = await client.call("GET", `/v1/invoices/${encodeURIComponent(a.verify)}`, h);
    L(`\n## GET /v1/invoices/{id} → HTTP ${g.status}`);
    L(...(g.status === 200 ? [...invoiceFacts(g.json), `  ${s2Verdict(g.json)}`] : [`  ERROR · ${errorsOf(g.json)}`]));
  } else {
    const payload = buildInvoicePayload(a, date, Date.now().toString().slice(-9));
    assertNoSendFlags(payload);
    L(`\ndocument=${a.documentType} · seller=${a.seller} · crédito=${a.creditPaymentType} (due_date ${date}) · product=${a.product} · tax19=${a.tax19} · total=${TOTAL}`);
    const fv = await client.call("POST", "/v1/invoices", h, payload);
    L(`\n## 1. POST /v1/invoices → HTTP ${fv.status} · ${fv.ms} ms`);
    const id = isRec(fv.json) && typeof fv.json.id === "string" ? fv.json.id : undefined;
    if (fv.status !== 200 && fv.status !== 201) {
      L(`  ERROR · ${errorsOf(fv.json)}`);
      if (fv.status >= 500) L("  Un 5xx puede haber creado la FV (§1.5). NO se reintenta: revise el sandbox en Siigo Nube.");
    } else if (!id) {
      L("  La respuesta no trae id: se detiene.");
    } else {
      L(...invoiceFacts(fv.json));
      const g1 = await client.call("GET", `/v1/invoices/${encodeURIComponent(id)}`, h);
      L(`\n## 2. GET /v1/invoices/{id} antes del recibo → HTTP ${g1.status}`);
      L(...(g1.status === 200 ? invoiceFacts(g1.json) : [`  ERROR · ${errorsOf(g1.json)}`]));
      if (a.mode === "sin-recibo") {
        L(`\nFV id=${id}. Haga el recibo DebtPayment por ${TOTAL} en Siigo Nube sandbox y corra --verificar=${id}.`);
      } else {
        const due = dueOf(g1.json) ?? dueOf(fv.json);
        if (!due) {
          L("\n## 3. Recibo: `name` de la FV ilegible o en desacuerdo con prefix/number; no se envía el recibo (no se adivina la cuota).");
        } else {
          const v = buildVoucherPayload(a, date, payload.customer.identification, due, TOTAL);
          const rc = await client.call("POST", "/v1/vouchers", h, v);
          L(`\n## 3. POST /v1/vouchers (DebtPayment ${due.prefix}-${due.consecutive}, ${TOTAL}) → HTTP ${rc.status} · ${rc.ms} ms`);
          if (rc.status !== 200 && rc.status !== 201) {
            L(`  ERROR · ${errorsOf(rc.json)}`);
            if (rc.status >= 500) L("  Un 5xx puede haber creado el RC. NO se reintenta.");
          } else {
            const rcId = isRec(rc.json) && typeof rc.json.id === "string" ? rc.json.id : undefined;
            const g2 = await client.call("GET", `/v1/invoices/${encodeURIComponent(id)}`, h);
            L(`\n## 4. GET /v1/invoices/{id} después del recibo → HTTP ${g2.status}`);
            L(...(g2.status === 200 ? invoiceFacts(g2.json) : [`  ERROR · ${errorsOf(g2.json)}`]));
            L(`  ${s2Verdict(g2.json)}`);
            if (rcId) {
              const g3 = await client.call("GET", `/v1/vouchers/${encodeURIComponent(rcId)}`, h);
              L(`\n## 5. GET /v1/vouchers/{id} → HTTP ${g3.status}`);
              if (isRec(g3.json)) L(`  claves raíz: ${Object.keys(g3.json).sort().join(", ")} · type=${JSON.stringify(g3.json.type ?? null)} · balance=${JSON.stringify(g3.json.balance ?? null)}`);
            }
          }
        }
      }
    }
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

// El test importa las funciones puras; no debe disparar peticiones.
if (!process.env.VITEST) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
