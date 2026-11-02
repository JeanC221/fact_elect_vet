/**
 * probar-t9-sandbox.ts — prueba de ESCRITURA, SOLO SANDBOX, para cerrar B7 de la
 * Tarea 9 (docs/AUDIT_REPORT.md §11.1-B7 y §11.2-F, rama X/Y/Z; registro en 9.2).
 *
 * Pregunta: ¿qué hace Siigo con el bloque `customer` de `POST /v1/invoices` cuando
 *   A) el tercero NO existe y el cuerpo no trae `address` ni `fiscal_responsibilities`;
 *   B) el tercero NO existe y el cuerpo sí los trae (`address.city`, responsabilidad);
 *   C) el tercero YA existe (el de B) y el cuerpo trae otros datos: ¿los actualiza?
 *
 * Siempre `stamp.send: false` y `mail.send: false`: no se timbra ante la DIAN ni se
 * envía correo. Aun así CREA facturas (y terceros) de prueba en un sandbox
 * COMPARTIDO (docs/apis/EVIDENCIA_APIS.md §1.6): solo datos inventados, nunca reales.
 *
 * GUARDA DE SEGURIDAD: se niega a correr salvo que SIIGO_SANDBOX_MODE=true y el
 * usuario termine en @siigoapi.com (cuenta pública de sandbox). Con credenciales de
 * producción sale sin hacer ninguna petición. Usar un archivo de entorno aparte:
 *   npx tsx --env-file=.env.sandbox scripts/probar-t9-sandbox.ts > prueba-t9.txt
 * Variables: SIIGO_USERNAME, SIIGO_ACCESS_KEY, SIIGO_PARTNER_ID, SIIGO_SANDBOX_MODE,
 * la URL base de Siigo (ver .env.example; por defecto https://api.siigo.com). Opcional:
 *   --document-type=<id>  tipo de factura a usar (por defecto el primer FV activo)
 *
 * PRESUPUESTO (sandbox: 10 peticiones/min; Siigo bloquea al usuario API si > 80 %
 * de las peticiones de 7 días fallan, EVIDENCIA §1.11): auth 1 + catálogos 4 +
 * 3 POST + 3 GET de tercero = 11, más hasta 2 reintentos por HTTP 5xx. Una pausa de
 * 6,5 s entre peticiones (≈ 9/min). Se detiene en el primer 4xx inesperado de un
 * catálogo y NUNCA reintenta un 4xx. Ahí el informe sigue con lo que haya.
 *
 * Datos de ciudad/responsabilidad: los DOCUMENTADOS (docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md
 * §5.1/§3.2): Bogotá {Co, 11, 11001}, Medellín {Co, 05, 05001}, `R-99-PN`.
 *
 * Sin alias `@/` ni imports de `src/`. Progreso por stderr, informe por stdout.
 */

import { siigoApiBaseUrl } from "../src/services/siigoConfig";
const TIMEOUT_MS = 30_000;
const PAUSE_MS = 6_500;
const MAX_5XX_RETRIES = 2;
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
const base = () => siigoApiBaseUrl();

let requests = 0;
let failures = 0;
let lastAt = 0;

async function call(method: "GET" | "POST", path: string, headers: Record<string, string>, body?: unknown) {
  for (let attempt = 0; ; attempt++) {
    const wait = lastAt + PAUSE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    requests++;
    lastAt = Date.now();
    const res = await fetch(`${base()}${path}`, {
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
    if (res.status >= 500 && attempt < MAX_5XX_RETRIES) {
      log(`HTTP ${res.status} en ${method} ${path.split("?")[0]}; reintento ${attempt + 1}/${MAX_5XX_RETRIES}...`);
      continue;
    }
    return { status: res.status, json };
  }
}

/** Errores de Siigo: Code/Message/Params de cada elemento (sin credenciales). */
function errorsOf(json: unknown): string {
  const errs = isRec(json) && Array.isArray(json.Errors) ? json.Errors : isRec(json) ? [json] : [];
  const parts = errs.filter(isRec).map((e) => `${String(e.Code ?? e.code ?? "?")}: ${String(e.Message ?? e.message ?? "")}${Array.isArray(e.Params) ? ` [${e.Params.join(", ")}]` : ""}`);
  return parts.length ? parts.join(" | ").slice(0, 600) : "(sin detalle)";
}

const list = (j: unknown): unknown[] => (Array.isArray(j) ? j : isRec(j) && Array.isArray(j.results) ? j.results : []);

const CITY = {
  A: { country_code: "Co", state_code: "11", city_code: "11001" },
  C: { country_code: "Co", state_code: "05", city_code: "05001" },
};

async function main(): Promise<void> {
  const docArg = process.argv.slice(2).find((a) => a.startsWith("--document-type="))?.split("=")[1];
  const username = env("SIIGO_USERNAME");
  const accessKey = env("SIIGO_ACCESS_KEY");
  const partnerId = env("SIIGO_PARTNER_ID");
  if (process.env.SIIGO_SANDBOX_MODE !== "true" || !SANDBOX_USER.test(username)) {
    throw new Error("Negado: este script SOLO corre contra el sandbox (SIIGO_SANDBOX_MODE=true y usuario @siigoapi.com). No se hizo ninguna petición.");
  }
  if (docArg !== undefined && !/^\d+$/.test(docArg)) throw new Error("--document-type debe ser numérico.");

  log("Autenticando...");
  const auth = await call("POST", "/auth", { "Partner-Id": partnerId }, { username, access_key: accessKey });
  const token = isRec(auth.json) ? auth.json.access_token : undefined;
  if (auth.status !== 200 || typeof token !== "string") throw new Error(`POST /auth respondió HTTP ${auth.status}; revise las credenciales del sandbox.`);
  const h = { "Partner-Id": partnerId, Authorization: `Bearer ${token}` };

  L("=".repeat(78));
  L(`T9 — prueba de sandbox del bloque customer · ${new Date().toISOString()}`);
  L(`Base: ${new URL(base()).host} · stamp.send=false · mail.send=false`);
  L("=".repeat(78));
  L();

  // --- catálogos mínimos para armar una factura válida ---
  const dts = await call("GET", "/v1/document-types?type=FV", h);
  const dtList = list(dts.json).filter(isRec).filter((d) => d.active === true);
  const dt = docArg ? Number(docArg) : (dtList.find((d) => d.electronic_type === "ElectronicInvoice") ?? dtList[0])?.id;
  const users = await call("GET", "/v1/users", h);
  const seller = list(users.json).filter(isRec).find((u) => u.active !== false)?.id;
  const prods = await call("GET", "/v1/products?page_size=25", h);
  const product = list(prods.json).filter(isRec).find((p) => typeof p.code === "string");
  const pts = await call("GET", `/v1/payment-types?document_type=FV`, h);
  const pt = list(pts.json).filter(isRec).find((p) => p.active !== false && !p.due_date)?.id;
  L(`Catálogos: document-types HTTP ${dts.status} · users ${users.status} · products ${prods.status} · payment-types ${pts.status}`);
  L(`Elegidos: document=${String(dt)} · seller=${String(seller)} · product=${String(product?.code)} · payment=${String(pt)}`);
  L();
  if (dt === undefined || seller === undefined || !product || pt === undefined) {
    L("No se pudo elegir tipo de documento, vendedor, producto y medio de pago: sin ellos no se puede armar la factura. FIN.");
    L(`Errores: ${[dts, users, prods, pts].filter((r) => r.status !== 200).map((r) => errorsOf(r.json)).join(" | ")}`);
    console.log(out.join("\n"));
    return;
  }

  const stamp = Date.now().toString().slice(-8);
  const idn = `99${stamp}`; // 10 dígitos inventados, prefijo 99 para reconocerlos
  const today = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);

  // `price` varies in C: with the same customer, items, date and value Siigo rejects the second POST as a
  // duplicate document (HTTP 409) before it ever looks at the customer block, which measures nothing.
  const invoice = (customer: Rec, variant = false) => ({
    document: { id: dt },
    date: today,
    customer,
    seller,
    items: [{ code: product.code, description: variant ? "Prueba T9 variante C" : "Prueba T9", quantity: variant ? 2 : 1, price: variant ? 2500 : 1000 }],
    payments: [{ id: pt, value: variant ? 5000 : 1000 }],
    stamp: { send: false },
    mail: { send: false },
    observations: variant ? "T9 prueba sandbox C (otra factura, datos inventados)" : "T9 prueba sandbox (datos inventados)",
  });
  const contacts = [{ first_name: "Prueba", last_name: "Tres", email: "t9-prueba@example.com" }];
  const person = { person_type: "Person", id_type: "13", identification: idn, branch_office: 0, contacts };

  // A: tercero nuevo, sin dirección ni responsabilidades.
  const a = await showWith(idn, "A — tercero nuevo SIN address ni fiscal_responsibilities", invoice({ ...person, name: ["Prueba", "Alfa"] }));
  // B: mismo número si A falló (sigue inexistente); si A creó el tercero, se usa otro número para B.
  let bId = idn;
  if (a === 200 || a === 201) {
    bId = `98${stamp}`;
    L(`(A creó el tercero; B usa otro número inventado de ${bId.length} dígitos)`);
    L();
  }
  const personB = { ...person, identification: bId };
  const withData = (city: typeof CITY.A, addr: string, name: string[]) => ({
    ...personB,
    name,
    address: { address: addr, city },
    fiscal_responsibilities: [{ code: "R-99-PN" }],
  });
  const bStatus = await showWith(bId, "B — tercero nuevo CON address.city + fiscal_responsibilities", invoice(withData(CITY.A, "Calle 1 # 2-3 Bogota", ["Prueba", "Beta"])));
  // C: el tercero de B ya existe (la factura de C cambia ítem, cantidad, valor y observaciones: no puede ser un duplicado); se reenvía con otro nombre, otra dirección y otra ciudad.
  if (bStatus === 200 || bStatus === 201) {
    L("(C factura 2 × 2500 = 5000, con otra descripción y otras observaciones que B)");
    L();
    await showWith(bId, "C — tercero EXISTENTE con cuerpo distinto (otro nombre, dirección y ciudad)", invoice(withData(CITY.C, "Carrera 9 # 8-7 Medellin", ["Prueba", "Gamma"]), true));
  } else {
    L("C — omitida: B no creó el tercero, no hay uno existente que actualizar.");
    L();
  }

  L("## Consumo");
  L(`Peticiones HTTP: ${requests} · respuestas ≥ 400: ${failures}`);
  L("Las facturas creadas quedan en el sandbox compartido (stamp.send=false). No se anulan desde aquí.");
  L("=".repeat(78));
  console.log(out.join("\n"));

  async function showWith(customerId: string, label: string, payload: Rec): Promise<number> {
    log(`${label}...`);
    const r = await call("POST", "/v1/invoices", h, payload);
    L(`### ${label}: POST /v1/invoices → HTTP ${r.status}`);
    if (r.status === 200 || r.status === 201) L(`  OK · id=${isRec(r.json) ? String(r.json.id) : "?"}`);
    else L(`  ERROR · ${errorsOf(r.json)}`);
    const c = await call("GET", `/v1/customers?identification=${customerId}&branch_office=0`, h);
    const found = list(c.json).find(isRec);
    if (!found) L(`  Tercero tras la llamada: ${c.status === 200 ? "NO existe" : `GET HTTP ${c.status}`}`);
    else {
      const addr = isRec(found.address) ? found.address : undefined;
      const city = addr && isRec(addr.city) ? addr.city : undefined;
      L(`  Tercero tras la llamada: EXISTE · name=${JSON.stringify(found.name)} · person_type=${String(found.person_type)}`);
      L(`    address=${JSON.stringify(addr?.address ?? null)} · city=${JSON.stringify(city ?? null)} · fiscal_responsibilities=${JSON.stringify(found.fiscal_responsibilities ?? null)} · contacts=${Array.isArray(found.contacts) ? found.contacts.length : "?"}`);
    }
    L();
    return r.status;
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

// Fuerza a TypeScript a tratar este archivo como módulo (ver `medir-t12.ts`).
export {};
