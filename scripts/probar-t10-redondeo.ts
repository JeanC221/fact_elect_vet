/**
 * probar-t10-redondeo.ts — sonda de ESCRITURA, SOLO SANDBOX, para decidir la rama
 * R1/R2/R3 del redondeo de Siigo (docs/AUDIT_REPORT.md §12.2-F.2–3, microtarea 10.16;
 * registro en docs/apis/EVIDENCIA_APIS.md §1.16).
 *
 * Pregunta: ¿qué total calcula Siigo para una línea con IVA cuando
 *   A1) se envía `taxed_price` 35.000 con IVA 19 %       (lo que hace la app hoy);
 *   A2) se envía `price` NETO de 6 decimales 29.411,764706 con IVA 19 %;
 *   B1) se envía `taxed_price` 58.000 con IVA 5 %;
 *   B2) se envía `price` NETO de 6 decimales 55.238,095238 con IVA 5 %?
 * En las cuatro `payments` = el total de Provet (35.000 / 58.000). Si Siigo acepta y
 * devuelve ese total ⇒ cuadra; `invalid_total_payments` o un total distinto ⇒ no cuadra.
 * La fórmula documentada (§1.7) predice 34.999,99 y 58.000,01 en las cuatro.
 *
 * Siempre `stamp.send: false` y `mail.send: false`: no se timbra ni se envía correo.
 * Aun así CREA hasta 4 facturas y 4 terceros inventados en el sandbox COMPARTIDO
 * (§1.6). Un tercero distinto por factura: Siigo rechaza con 409 una factura con el
 * mismo cliente, fecha y valor que otra (ver probar-t9-sandbox.ts).
 *
 * GUARDA DE SEGURIDAD: se niega a correr salvo que SIIGO_SANDBOX_MODE=true y el
 * usuario termine en @siigoapi.com. Con credenciales de producción sale sin hacer
 * ninguna petición.
 *   npx tsx --env-file=.env.sandbox scripts/probar-t10-redondeo.ts \
 *     --document-type=<id> --seller=<id> --payment-type=<id> --product=<código> \
 *     --tax19=<id> --tax5=<id>  > prueba-t10.txt
 * Los ids NO se buscan en catálogos (no caben en el cupo): son los de la cuenta del
 * sandbox (tipo FV, vendedor, forma de pago sin vencimiento, un producto y los ids
 * de los impuestos IVA 19 % y IVA 5 %). Para listarlos, antes y aparte (SOLO LECTURA,
 * 1 `/auth` + hasta 7 GET, fuera del cupo de escritura):
 *   npx tsx --env-file=.env.sandbox scripts/probar-t10-redondeo.ts --catalogos > catalogos-t10.txt
 *
 * CUPO AUTORIZADO POR JEAN (2026-10-07, pregunta 3 de §12.5): ≤ 1 `/auth` + 4 POST +
 * 4 GET. El script lo impone: lanza antes de una 10.ª petición. NO reintenta nada —
 * ni un 5xx: un 500 puede haber creado la factura (§1.5) y repetir el POST gastaría
 * el cupo. Pausa de 6,5 s entre peticiones (sandbox: 10/min).
 *
 * MODO `--ampliada` (microtarea 10.27, registro en §1.16): casos C1 (cantidad 3 al 19 % con `taxed_price`
 * no divisible), C2 (descuento de línea al 19 %) y C3 (dos líneas, 19 % y 5 %, un solo pago). Mismos argumentos,
 * mismo límite de cupo, SIN reintentos: ≤ 1 `/auth` + 3 POST + 3 GET = 7. Requiere autorización explícita de Jean.
 * Un `discount` de Siigo es «valor o porcentaje según configuración» (referencia, `items.discount`) y no está medido:
 * C2 envía 10 esperando porcentaje (`payments` 31.500); un total distinto es el dato (no hay cupo para repetirlo).
 *
 * Imprime solo importes de prueba, ids de factura y nombres de claves: ni el token
 * ni las credenciales ni datos del tercero. Sin alias `@/`. Progreso por stderr,
 * informe por stdout.
 */

import { siigoApiBaseUrl } from "../src/services/siigoConfig";
const TIMEOUT_MS = 30_000;
const PAUSE_MS = 6_500;
const EXTENDED = process.argv.includes("--ampliada");
const MAX_REQUESTS = EXTENDED ? 7 : 9; // 1 auth + 3 POST + 3 GET | 1 auth + 4 POST + 4 GET
const SANDBOX_USER = /@siigoapi\.com$/i;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const log = (s: string) => console.error(s);
const out: string[] = [];
const L = (s = "") => out.push(s);

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}; no se hizo ninguna petición. Use --env-file=.env.sandbox.`);
  return v;
}

function arg(name: string, pattern: RegExp): string {
  const v = process.argv.slice(2).find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  if (!v || !pattern.test(v)) throw new Error(`Falta o no es válido --${name}=…; no se hizo ninguna petición.`);
  return v;
}

let requests = 0;
let failures = 0;
let lastAt = 0;

async function call(method: "GET" | "POST", path: string, headers: Record<string, string>, body?: unknown) {
  if (requests >= MAX_REQUESTS) throw new Error(`Cupo agotado (${MAX_REQUESTS} peticiones); no se envía ${method} ${path.split("?")[0]}.`);
  const wait = lastAt + PAUSE_MS - Date.now();
  if (wait > 0) await sleep(wait);
  requests++;
  lastAt = Date.now();
  const res = await fetch(`${siigoApiBaseUrl()}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* no JSON */
  }
  if (res.status >= 400) failures++;
  return { status: res.status, json };
}

/** Errores de Siigo: Code/Message/Params de cada elemento (sin credenciales). */
function errorsOf(json: unknown): string {
  const errs = isRec(json) && Array.isArray(json.Errors) ? json.Errors : isRec(json) ? [json] : [];
  const parts = errs.filter(isRec).map((e) => `${String(e.Code ?? e.code ?? "?")}: ${String(e.Message ?? e.message ?? "")}${Array.isArray(e.Params) ? ` [${e.Params.join(", ")}]` : ""}`);
  return parts.length ? parts.join(" | ").slice(0, 800) : "(sin detalle)";
}

// Fórmula documentada; el módulo src/mappers/siigoRounding.ts se borró en 10.26.
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const documented = (unitNet: number, rate: number) => {
  const base = round2(unitNet);
  const iva = round2((base * rate) / 100);
  return { base, iva, total: round2(base + iva) };
};
const net6 = (gross: number, rate: number) => Math.round((gross / (1 + rate / 100)) * 1e6) / 1e6;

interface Case {
  key: "A1" | "A2" | "B1" | "B2";
  gross: number;
  rate: 19 | 5;
  field: "taxed_price" | "price";
}
const CASES: Case[] = [
  { key: "A1", gross: 35_000, rate: 19, field: "taxed_price" },
  { key: "A2", gross: 35_000, rate: 19, field: "price" },
  { key: "B1", gross: 58_000, rate: 5, field: "taxed_price" },
  { key: "B2", gross: 58_000, rate: 5, field: "price" },
];

/** Casos de `--ampliada` (10.27): varias líneas posibles; `payments` = suma esperada por Jean, no la fórmula de Siigo. */
interface ExtLine {
  quantity: number;
  taxedPrice: number; // por unidad
  rate: 19 | 5;
  discount?: number;
}
interface ExtCase {
  key: "C1" | "C2" | "C3";
  what: string;
  lines: ExtLine[];
  payments: number;
}
const EXT_CASES: ExtCase[] = [
  // 11.999 / 1,19 = 10.083,193277… (el 11.900 del informe da 10.000 exacto: no sirve). 3 × 11.999 = 35.997.
  { key: "C1", what: "quantity 3 · taxed_price 11.999 · IVA 19 %", lines: [{ quantity: 3, taxedPrice: 11_999, rate: 19 }], payments: 35_997 },
  // Si `discount` es porcentaje: 35.000 × 0,9 = 31.500. Si fuera valor: 34.990 y el 400/total lo dirá.
  { key: "C2", what: "taxed_price 35.000 · discount 10 · IVA 19 %", lines: [{ quantity: 1, taxedPrice: 35_000, rate: 19, discount: 10 }], payments: 31_500 },
  {
    key: "C3",
    what: "2 líneas: 35.000 al 19 % + 58.000 al 5 % · 1 pago",
    lines: [
      { quantity: 1, taxedPrice: 35_000, rate: 19 },
      { quantity: 1, taxedPrice: 58_000, rate: 5 },
    ],
    payments: 93_000,
  },
];

interface Outcome {
  status: number;
  total?: number;
  error?: string;
}

/** Importes y claves de una factura de Siigo (POST o GET): nada del tercero. */
function amountsOf(inv: unknown): string[] {
  if (!isRec(inv)) return ["  (cuerpo no es objeto)"];
  const lines = [`  claves raíz: ${Object.keys(inv).sort().join(", ")}`, `  total=${JSON.stringify(inv.total ?? null)}`];
  const items = Array.isArray(inv.items) ? inv.items.filter(isRec) : [];
  for (const [i, it] of items.entries()) {
    const taxes = Array.isArray(it.taxes)
      ? it.taxes.filter(isRec).map((t) => ({ id: t.id, percentage: t.percentage, value: t.value }))
      : null;
    lines.push(
      `  items[${i}]: quantity=${JSON.stringify(it.quantity ?? null)} · price=${JSON.stringify(it.price ?? null)} · ` +
        `taxed_price=${JSON.stringify(it.taxed_price ?? null)} · discount=${JSON.stringify(it.discount ?? null)} · ` +
        `total=${JSON.stringify(it.total ?? null)} · taxes=${JSON.stringify(taxes)}`,
    );
    lines.push(`    claves: ${Object.keys(it).sort().join(", ")}`);
  }
  const pays = Array.isArray(inv.payments) ? inv.payments.filter(isRec).map((p) => p.value) : null;
  lines.push(`  payments.value=${JSON.stringify(pays)} · balance=${JSON.stringify(inv.balance ?? null)}`);
  return lines;
}

/**
 * Diagnóstico de un `/auth` fallido sin revelar secretos: host, error de Siigo y la FORMA
 * de las variables (longitudes, espacios/comillas/BOM sobrantes), nunca su valor.
 */
function authFailure(auth: { status: number; json: unknown }, username: string, accessKey: string, partnerId: string): string {
  const shape = (v: string) =>
    `${v.length} caracteres${v !== v.trim() ? ", CON espacios al borde" : ""}${/^["']|["']$/.test(v) ? ", CON comillas" : ""}${v.includes("\uFEFF") ? ", CON BOM" : ""}`;
  return [
    `POST /auth respondió HTTP ${auth.status} en ${new URL(siigoApiBaseUrl()).host}.`,
    `  Siigo: ${errorsOf(auth.json)} · cuerpo crudo: ${JSON.stringify(auth.json)?.slice(0, 300) ?? "(vacío o no JSON)"}`,
    `  SIIGO_USERNAME: …@${username.split("@")[1] ?? "?"} (${shape(username)})`,
    `  SIIGO_ACCESS_KEY: ${shape(accessKey)}`,
    `  SIIGO_PARTNER_ID: ${shape(partnerId)}`,
  ].join("\n");
}

const list = (j: unknown): Rec[] => (Array.isArray(j) ? j : isRec(j) && Array.isArray(j.results) ? j.results : []).filter(isRec);

/**
 * `--catalogos`: SOLO LECTURA, fuera del cupo de escritura (1 `/auth` + hasta 7 GET). Lista los ids que
 * piden los argumentos de la sonda. Sin nombres de personas: de los usuarios, solo id y estado.
 */
async function catalogs(h: Record<string, string>): Promise<void> {
  L("=".repeat(78));
  L(`T10 — catálogos del sandbox (solo lectura) · ${new Date().toISOString()}`);
  L("=".repeat(78));
  const taxes = await call("GET", "/v1/taxes", h);
  L(`\n## --tax19 / --tax5 — GET /v1/taxes → HTTP ${taxes.status}`);
  for (const t of list(taxes.json)) L(`  id=${String(t.id)} · ${String(t.type)} · ${String(t.percentage)} % · ${String(t.name)} · active=${String(t.active)}`);
  const dts = await call("GET", "/v1/document-types?type=FV", h);
  L(`\n## --document-type — GET /v1/document-types?type=FV → HTTP ${dts.status} (sandbox compartido: use el de la prueba T9 si lo tiene)`);
  for (const d of list(dts.json).filter((d) => d.active === true)) L(`  id=${String(d.id)} · code=${String(d.code)} · ${String(d.electronic_type)} · ${String(d.name)}`);
  const users = await call("GET", "/v1/users", h);
  L(`\n## --seller — GET /v1/users → HTTP ${users.status}`);
  for (const u of list(users.json)) L(`  id=${String(u.id)} · active=${String(u.active)}`);
  const pts = await call("GET", "/v1/payment-types?document_type=FV", h);
  L(`\n## --payment-type — GET /v1/payment-types?document_type=FV → HTTP ${pts.status} (elija uno con due_date=false)`);
  for (const p of list(pts.json)) L(`  id=${String(p.id)} · ${String(p.name)} · due_date=${String(p.due_date)} · active=${String(p.active)}`);
  // Sin filtro `active` en la API (§5.2): hasta 3 páginas de 100 (el sandbox compartido devuelve primero
  // muchos productos inactivos) y se listan solo los ACTIVOS. 1 `/auth` + 4 GET + 3 = 8 ≤ MAX_REQUESTS.
  L(`\n## --product — GET /v1/products?page_size=100 (hasta 3 páginas; solo activos, máx. 25)`);
  let shown = 0;
  for (let page = 1; page <= 3 && shown < 25; page++) {
    const prods = await call("GET", `/v1/products?page_size=100&page=${page}`, h);
    const rows = list(prods.json);
    L(`  (página ${page} → HTTP ${prods.status}, ${rows.length} productos)`);
    for (const p of rows.filter((p) => p.active === true)) {
      if (shown >= 25) break;
      const tx = Array.isArray(p.taxes) ? p.taxes.filter(isRec).map((t) => `${String(t.id)}:${String(t.percentage)}%`).join(",") : "";
      L(`  code=${String(p.code)} · ${String(p.name)} · taxes=[${tx}]`);
      shown++;
    }
    if (rows.length < 100) break;
  }
  if (shown === 0) L("  (ningún producto activo en estas páginas)");
  L(`\nPeticiones HTTP: ${requests} · respuestas ≥ 400: ${failures}`);
  console.log(out.join("\n"));
}

async function main(): Promise<void> {
  if (process.argv.includes("--catalogos")) {
    const username = env("SIIGO_USERNAME");
    const accessKey = env("SIIGO_ACCESS_KEY");
    const partnerId = env("SIIGO_PARTNER_ID");
    if (process.env.SIIGO_SANDBOX_MODE !== "true" || !SANDBOX_USER.test(username)) {
      throw new Error("Negado: este script SOLO corre contra el sandbox (SIIGO_SANDBOX_MODE=true y usuario @siigoapi.com). No se hizo ninguna petición.");
    }
    log("Autenticando...");
    const auth = await call("POST", "/auth", { "Partner-Id": partnerId }, { username, access_key: accessKey });
    const token = isRec(auth.json) ? auth.json.access_token : undefined;
    if (auth.status !== 200 || typeof token !== "string") throw new Error(authFailure(auth, username, accessKey, partnerId));
    return catalogs({ "Partner-Id": partnerId, Authorization: `Bearer ${token}` });
  }
  const documentType = Number(arg("document-type", /^\d+$/));
  const seller = Number(arg("seller", /^\d+$/));
  const paymentType = Number(arg("payment-type", /^\d+$/));
  const product = arg("product", /^[\w.-]{1,30}$/);
  const taxIds = { 19: Number(arg("tax19", /^\d+$/)), 5: Number(arg("tax5", /^\d+$/)) } as const;
  const username = env("SIIGO_USERNAME");
  const accessKey = env("SIIGO_ACCESS_KEY");
  const partnerId = env("SIIGO_PARTNER_ID");
  if (process.env.SIIGO_SANDBOX_MODE !== "true" || !SANDBOX_USER.test(username)) {
    throw new Error("Negado: este script SOLO corre contra el sandbox (SIIGO_SANDBOX_MODE=true y usuario @siigoapi.com). No se hizo ninguna petición.");
  }

  log("Autenticando...");
  const auth = await call("POST", "/auth", { "Partner-Id": partnerId }, { username, access_key: accessKey });
  const token = isRec(auth.json) ? auth.json.access_token : undefined;
  if (auth.status !== 200 || typeof token !== "string") throw new Error(authFailure(auth, username, accessKey, partnerId));
  const h = { "Partner-Id": partnerId, Authorization: `Bearer ${token}` };

  L("=".repeat(78));
  L(`T10 — sonda de redondeo de Siigo · ${new Date().toISOString()}`);
  L(`Base: ${new URL(siigoApiBaseUrl()).host} · stamp.send=false · mail.send=false`);
  L(`document=${documentType} · seller=${seller} · payment=${paymentType} · product=${product} · tax19=${taxIds[19]} · tax5=${taxIds[5]}`);
  L("=".repeat(78));
  L();

  const stamp = Date.now().toString().slice(-8);
  const today = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  interface Run {
    key: string;
    label: string;
    items: Rec[];
    gross: number;
    predicted: string;
    field: string;
    rate: string;
  }
  const runs: Run[] = EXTENDED
    ? EXT_CASES.map((c) => ({
        key: c.key,
        label: `${c.key} — ${c.what} · payments=${c.payments}`,
        items: c.lines.map((l, i) => ({
          code: product,
          description: `Prueba T10 ${c.key}.${i + 1}`,
          quantity: l.quantity,
          taxed_price: l.taxedPrice,
          ...(l.discount === undefined ? {} : { discount: l.discount }),
          taxes: [{ id: taxIds[l.rate] }],
        })),
        gross: c.payments,
        predicted: "sin fórmula documentada para cantidad/descuento: se compara con `payments`",
        field: "taxed_price",
        rate: c.lines.map((l) => l.rate).join("+"),
      }))
    : CASES.map((c) => {
        const unit = c.field === "price" ? net6(c.gross, c.rate) : c.gross;
        const p = documented(c.field === "price" ? unit : c.gross / (1 + c.rate / 100), c.rate);
        return {
          key: c.key,
          label: `${c.key} — ${c.field}=${unit} · IVA ${c.rate} % · payments=${c.gross}`,
          items: [{ code: product, description: `Prueba T10 ${c.key}`, quantity: 1, [c.field]: unit, taxes: [{ id: taxIds[c.rate] }] }],
          gross: c.gross,
          predicted: `fórmula documentada predice: base=${p.base} · iva=${p.iva} · total=${p.total}`,
          field: c.field,
          rate: String(c.rate),
        };
      });
  const results = new Map<string, Outcome>();

  for (const [n, c] of runs.entries()) {
    const label = c.label;
    log(`${label}...`);
    const payload = {
      document: { id: documentType },
      date: today,
      customer: {
        person_type: "Person",
        id_type: "13",
        identification: `9${n + 1}${stamp}`, // 10 dígitos inventados, prefijo 91–94 para reconocerlos
        branch_office: 0,
        name: ["Prueba", `T10 ${c.key}`],
        address: { address: "Calle 1 # 2-3 Bogota", city: { country_code: "Co", state_code: "11", city_code: "11001" } },
        fiscal_responsibilities: [{ code: "R-99-PN" }],
        contacts: [{ first_name: "Prueba", last_name: "Diez", email: "t10-prueba@example.com" }],
      },
      seller,
      items: c.items,
      payments: [{ id: paymentType, value: c.gross }],
      stamp: { send: false },
      mail: { send: false },
      observations: `T10 sonda de redondeo ${c.key} (sandbox, datos inventados)`,
    };
    const r = await call("POST", "/v1/invoices", h, payload);
    L(`### ${label}`);
    L(`  ${c.predicted}`);
    L(`  POST /v1/invoices → HTTP ${r.status}`);
    const id = isRec(r.json) && typeof r.json.id === "string" ? r.json.id : undefined;
    if (r.status === 200 || r.status === 201) {
      for (const line of amountsOf(r.json)) L(line);
      results.set(c.key, { status: r.status, total: isRec(r.json) && typeof r.json.total === "number" ? r.json.total : undefined });
      if (id) {
        const g = await call("GET", `/v1/invoices/${encodeURIComponent(id)}`, h);
        L(`  GET /v1/invoices/{id} → HTTP ${g.status}`);
        if (g.status === 200) for (const line of amountsOf(g.json)) L(line);
        else L(`  ERROR · ${errorsOf(g.json)}`);
      } else L("  (la respuesta no trae id: no se hace el GET)");
    } else {
      const error = errorsOf(r.json);
      L(`  ERROR · ${error}`);
      results.set(c.key, { status: r.status, error });
    }
    L();
  }

  L("## Lectura");
  for (const c of runs) {
    const o = results.get(c.key);
    const verdict = !o
      ? "sin dato"
      : o.total === c.gross
        ? `CUADRA (total ${o.total})`
        : o.total !== undefined
          ? `NO cuadra (total ${o.total} ≠ ${c.gross})`
          : o.error?.includes("invalid_total_payments")
            ? "NO cuadra (invalid_total_payments)"
            : `INDETERMINADO (HTTP ${o.status})`;
    L(`  ${c.key} ${c.field.padEnd(11)} IVA ${c.rate.padStart(2)} %: ${verdict}`);
  }
  if (EXTENDED) {
    L("  Ramas (AUDIT_REPORT 10.27): todos CUADRA ⇒ B8 cerrado también para cantidad > 1, descuento y varias líneas ·");
    L("  algún NO cuadra ⇒ R2 para ese caso: decisión (a) de Jean (±1 centavo) como microtarea nueva · C2 con total");
    L("  distinto de 31.500 puede ser solo que `discount` es valor, no porcentaje: léase el total devuelto.");
  } else {
    L("  Ramas (AUDIT_REPORT §12.2-F.3): R1 = A1 y B1 cuadran (la app no cambia) · R2 = A1 o B1 NO cuadra ⇒ 10.17:");
    L("  si A2 y B2 cuadran, enviar `price` neto de 6 decimales; si no, tolerancia de ±1 centavo por línea (decisión 4a)");
    L("  · R3 = A1 o B1 INDETERMINADO y ninguno NO cuadra.");
  }
  L();
  L("## Consumo");
  L(`Peticiones HTTP: ${requests}/${MAX_REQUESTS} · respuestas ≥ 400: ${failures}`);
  L("Las facturas creadas quedan en el sandbox compartido (stamp.send=false). No se anulan desde aquí.");
  L("=".repeat(78));
  console.log(out.join("\n"));
}

main().catch((e: unknown) => {
  if (out.length) console.log(out.join("\n"));
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

// Fuerza a TypeScript a tratar este archivo como módulo (ver `medir-t12.ts`).
export {};
