/**
 * contar-anteriores-corte.ts — cuenta, de SOLO LECTURA, cuántas filas de la cola caen hoy en «Anterior al inicio de la app»
 * (`FUERA_DE_CORTE`: `before_billing_start` y `finalized_at_unknown`) y cuántas salen ya facturadas en Siigo.
 *
 * Reproduce la clasificación de la app: ventana de consultas modificadas (PROVET_SYNC_WINDOW_DAYS, 5 por defecto), su factura
 * de Provet Finalizada (status 3, no nota crédito) y `classifyFinalizedAt(invoice_date, corte)` (`src/mappers/billingCutoff.ts`).
 * Aproximación: no sabe qué filas ya emitió la app ni cuáles hizo a mano en Siigo; las de antes del corte no las emite la app,
 * así que el conteo debe coincidir con la pestaña o diferir en unas pocas (consultas con nota crédito o varias facturas).
 *
 * Solo GET (más el POST del token). No escribe en Provet, Siigo ni Postgres. Imprime SOLO conteos, fechas y los ids de
 * consulta sin fecha de finalización: ningún nombre, documento, correo ni importe. Revise la salida antes de pegarla.
 * Cierre las pestañas de la app antes (el cupo de Provet es compartido). Presupuesto: ≈ 1 token + 1 página por cada 50
 * consultas + 1 llamada por lote de 200 ids; tope de 60 páginas por fase.
 *
 * Uso (PowerShell, desde la raíz, con las credenciales de Provet de PRODUCCIÓN en `.env.local`). La fecha de corte es la de
 * Ajustes → «Inicio de la app», con su desfase horario:
 *   npx tsx --env-file=.env.local scripts/contar-anteriores-corte.ts --corte=2026-10-20T00:00:00-05:00 [--dias=5] | Out-File -Encoding utf8 medicion-anteriores.txt
 * (`/medicion-*.txt` está en .gitignore.)
 */

import { classifyFinalizedAt, parseFinalizedAt } from "../src/mappers/billingCutoff";

const TIMEOUT_MS = 30_000;
const PAGE_SIZE = 50;
const ID_BATCH = 200;
const MAX_PAGES = 60;
const DAY_MS = 86_400_000;
const FINALIZED = "3";

type Rec = Record<string, unknown>;
let calls = 0;

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}
const arg = (name: string): string | undefined => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const relId = (v: unknown): string | null => {
  const s = v == null ? "" : String(v).trim();
  return s ? (s.match(/\/(\d+)\/?$/)?.[1] ?? s) : null;
};

async function getToken(): Promise<string> {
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

/** Recorre `next` en serie, sin reintentos. Cualquier fallo (429 incluido) detiene la medición: un conteo parcial no sirve. */
async function readAll(firstUrl: string, token: string): Promise<Rec[]> {
  const all: Rec[] = [];
  let url: string | null = firstUrl;
  for (let pages = 0; url; pages++) {
    if (pages >= MAX_PAGES) throw new Error(`Tope de ${MAX_PAGES} páginas alcanzado: no se cuenta a medias.`);
    calls++;
    const res = await fetch(url, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status === 429) throw new Error(`429 de Provet (Retry-After: ${res.headers.get("retry-after") ?? "ausente"}). Espere 2 minutos y repita.`);
    if (!res.ok) throw new Error(`HTTP ${res.status} en ${url.split("?")[0]}.`);
    const body = (await res.json()) as { results?: Rec[]; next?: string | null };
    all.push(...(Array.isArray(body.results) ? body.results : []));
    url = body.next ?? null;
  }
  return all;
}

async function main(): Promise<void> {
  const corteRaw = arg("corte");
  if (!corteRaw) throw new Error("Falta --corte=AAAA-MM-DDTHH:MM:SS-05:00 (Ajustes → Inicio de la app).");
  const corte = new Date(corteRaw);
  if (Number.isNaN(corte.getTime()) || !/(Z|[+-]\d{2}:?\d{2})$/.test(corteRaw)) throw new Error("--corte inválido: use fecha y hora con desfase, p. ej. 2026-10-20T00:00:00-05:00.");
  const dias = Number(arg("dias") ?? process.env.PROVET_SYNC_WINDOW_DAYS ?? 5);
  if (!(dias > 0)) throw new Error("--dias inválido.");
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const since = new Date(Math.floor((Date.now() - dias * DAY_MS) / 60_000) * 60_000);
  const p = (n: number) => String(n).padStart(2, "0");
  const sinceParam = `${since.getUTCFullYear()}-${p(since.getUTCMonth() + 1)}-${p(since.getUTCDate())} ${p(since.getUTCHours())}:${p(since.getUTCMinutes())}+00:00`;
  const token = await getToken();

  const consultations = await readAll(`${base}/consultation/?page=1&page_size=${PAGE_SIZE}&ordering=-modified&modified__gte=${encodeURIComponent(sinceParam)}`, token);
  const ids = [...new Set(consultations.map((c) => relId(c.id)).filter((x): x is string => !!x))];
  const invoices: Rec[] = [];
  for (let i = 0; i < ids.length; i += ID_BATCH) {
    const q = encodeURIComponent(ids.slice(i, i + ID_BATCH).join(","));
    invoices.push(...(await readAll(`${base}/invoice/?page=1&page_size=${PAGE_SIZE}&ordering=-modified&consultation__in=${q}`, token)));
  }

  // Una factura Finalizada, que no sea nota crédito, por consulta (la más reciente: ordering=-modified la trae primero).
  const byConsultation = new Map<string, Rec>();
  for (const inv of invoices) {
    const cid = relId(inv.consultation);
    if (!cid || inv.credit_note === true || String(inv.status ?? "").trim() !== FINALIZED || byConsultation.has(cid)) continue;
    byConsultation.set(cid, inv);
  }

  let after = 0;
  const before: string[] = [];
  const unknown: string[] = [];
  for (const [cid, inv] of byConsultation) {
    const cls = classifyFinalizedAt(parseFinalizedAt(inv.invoice_date), corte);
    if (cls === "after") after++;
    else if (cls === "before") before.push(parseFinalizedAt(inv.invoice_date) as string);
    else unknown.push(cid);
  }
  before.sort();

  console.log("# Filas «Anterior al inicio de la app» (solo lectura)");
  console.log(`Fecha: ${new Date().toISOString()} · host: ${new URL(base).host} · ventana: ${dias} d · corte: ${corte.toISOString()} · llamadas: ${calls + 1}`);
  console.log();
  console.log(`- Consultas en la ventana: ${ids.length}`);
  console.log(`- Con factura Finalizada en Provet (cuentan como «closed»): ${byConsultation.size}`);
  console.log(`  - Después del corte (la app las puede facturar): ${after}`);
  console.log(`  - **Antes del corte** (before_billing_start): ${before.length}${before.length ? ` · de ${before[0].slice(0, 10)} a ${before[before.length - 1].slice(0, 10)}` : ""}`);
  console.log(`  - **Sin fecha de finalización utilizable** (finalized_at_unknown): ${unknown.length}`);
  console.log(`- Total que la pestaña debería mostrar (aprox.): ${before.length + unknown.length}`);
  if (unknown.length) console.log(`- Ids de consulta sin fecha: ${unknown.join(", ")}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

export {};
