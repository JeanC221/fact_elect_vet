/**
 * cruzar-nc-provet-siigo.ts — cruce de SOLO LECTURA entre las notas crédito de Provet y las de Siigo (Plan NC).
 * Pregunta: ¿cuáles de las NC de Provet (66 en 12 meses, EVIDENCIA §1.23) no tienen NC en Siigo (44, §1.24)?
 *
 * No hay un enlace documentado entre una NC de Provet y una de Siigo hecha a mano, así que el cruce es una HEURÍSTICA:
 * mismo importe absoluto al centavo y fecha a ≤ DIAS_TOL días, uno a uno (la más cercana primero). «Sin par» significa
 * «sin par probable», no «sin emitir»: confírmelo con el contador antes de actuar.
 *
 * Solo GET (más los POST de token). Serie, sin reintentos, `/invoice/` a ≈ 55 por minuto. Corta ante el primer 429.
 * PRIVACIDAD: imprime ids (Provet), nombres de documento (Siigo) y fechas. NUNCA importes, nombres ni documentos.
 *
 *   npx tsx --env-file=.env.local scripts/cruzar-nc-provet-siigo.ts [--dias=365] | Out-File -Encoding utf8 medicion-cruce-nc.txt
 * Necesita credenciales de PRODUCCIÓN de Provet y de Siigo en `.env.local`.
 */

import { siigoApiBaseUrl } from "../src/services/siigoConfig";

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const env = (n: string): string => {
  const v = process.env[n];
  if (!v) throw new Error(`Falta la variable de entorno ${n}.`);
  return v;
};
const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const cents = (v: unknown): number | null => (num(v) === null ? null : Math.round(Math.abs(num(v)!) * 100));
const DAY = 86_400_000;
const DIAS_TOL = 15;
const PAGE = 50;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const idOf = (v: unknown): string => String(v ?? "").match(/\/(\d+)\/?$/)?.[1] ?? String(v ?? "?");

async function get(url: string, headers: Record<string, string>) {
  const res = await fetch(url, { headers: { Accept: "application/json", ...headers }, signal: AbortSignal.timeout(30_000) });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* sin JSON */
  }
  return { status: res.status, body, retryAfter: res.headers.get("retry-after") };
}

async function provetToken(): Promise<string> {
  const res = await fetch(env("PROVET_TOKEN_URL"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: env("PROVET_CLIENT_ID"), client_secret: env("PROVET_CLIENT_SECRET") }),
    signal: AbortSignal.timeout(30_000),
  });
  const t = res.ok ? ((await res.json()) as { access_token?: string }).access_token : undefined;
  if (!t) throw new Error(`Token de Provet: HTTP ${res.status}.`);
  return t;
}

async function siigoToken(): Promise<{ partnerId: string; token: string }> {
  const partnerId = env("SIIGO_PARTNER_ID");
  const res = await fetch(`${siigoApiBaseUrl()}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Partner-Id": partnerId },
    body: JSON.stringify({ username: env("SIIGO_USERNAME"), access_key: env("SIIGO_ACCESS_KEY") }),
    signal: AbortSignal.timeout(30_000),
  });
  const t = res.ok ? ((await res.json()) as { access_token?: string }).access_token : undefined;
  if (!t) throw new Error(`POST /auth de Siigo: HTTP ${res.status}.`);
  return { partnerId, token: t };
}

function monthWindows(from: string, to: string): [string, string][] {
  const out: [string, string][] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    out.push([key === from.slice(0, 7) ? from : `${key}-01`, key === to.slice(0, 7) ? to : `${key}-${new Date(Date.UTC(y, m, 0)).getUTCDate()}`]);
    if (key === to.slice(0, 7)) return out;
    m === 12 ? ((y += 1), (m = 1)) : (m += 1);
  }
}

interface Nc {
  ref: string;
  date: string;
  cents: number;
}

async function main(): Promise<void> {
  const days = Number(process.argv.find((a) => a.startsWith("--dias="))?.slice(7)) || 365;
  const since = new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  let stoppedBy: string | null = null;

  // 1. Provet: NC de `/invoice/` (no hay filtro `credit_note`: se leen las facturas y se filtra aquí).
  const pBase = env("PROVET_BASE_URL").replace(/\/$/, "");
  const pAuth = { Authorization: `Bearer ${await provetToken()}` };
  const provet: Nc[] = [];
  let calls = 0;
  for (const [from, to] of monthWindows(since, today)) {
    let url: string | null = `${pBase}/invoice/?page=1&page_size=${PAGE}&ordering=-invoice_date&invoice_date__gte=${from}&invoice_date__lte=${to}`;
    for (let n = 0; url && n < 60 && !stoppedBy; n++) {
      if (calls++) await sleep(1_100);
      const r = await get(url, pAuth);
      if (r.status !== 200) {
        stoppedBy = `Provet ${r.status === 429 ? `429 (Retry-After: ${r.retryAfter ?? "ausente"})` : `HTTP ${r.status}`} en ${from}`;
        break;
      }
      const b = r.body as { results?: Rec[]; next?: string | null };
      for (const i of Array.isArray(b.results) ? b.results : []) {
        const c = cents(i.total_with_vat);
        if (i.credit_note === true && c !== null) provet.push({ ref: `Provet #${idOf(i.url ?? i.id)}`, date: String(i.invoice_date ?? "").slice(0, 10), cents: c });
      }
      url = b.next ?? null;
    }
    if (stoppedBy) break;
  }

  // 2. Siigo: NC de la ventana.
  const { partnerId, token } = await siigoToken();
  const sAuth = { "Partner-Id": partnerId, Authorization: `Bearer ${token}` };
  const siigo: Nc[] = [];
  for (let page = 1; page <= 40 && !stoppedBy; page++) {
    if (page > 1) await sleep(1_000);
    const r = await get(`${siigoApiBaseUrl()}/v1/credit-notes?created_start=${since}&created_end=${new Date(Date.now() + DAY).toISOString().slice(0, 10)}&page=${page}&page_size=100`, sAuth);
    if (r.status !== 200) {
      stoppedBy = `Siigo HTTP ${r.status} en la página ${page}`;
      break;
    }
    const results = isRec(r.body) && Array.isArray(r.body.results) ? r.body.results.filter(isRec) : [];
    for (const n of results) {
      const c = cents(n.total);
      if (c !== null) siigo.push({ ref: String(n.name ?? n.id), date: String(n.date ?? "").slice(0, 10), cents: c });
    }
    if (results.length < 100) break;
  }

  // 3. Emparejar uno a uno: mismo importe, fecha más cercana dentro de la tolerancia.
  const free = new Set(siigo.keys());
  const pairs: [Nc, Nc][] = [];
  const sinPar: Nc[] = [];
  for (const p of provet.sort((a, b) => a.date.localeCompare(b.date))) {
    let best = -1;
    let bestGap = Infinity;
    for (const k of free) {
      const gap = Math.abs(Date.parse(siigo[k].date) - Date.parse(p.date)) / DAY;
      if (siigo[k].cents === p.cents && gap <= DIAS_TOL && gap < bestGap) [best, bestGap] = [k, gap];
    }
    if (best >= 0) {
      free.delete(best);
      pairs.push([p, siigo[best]]);
    } else sinPar.push(p);
  }

  console.log("# Cruce de NC Provet ↔ Siigo (solo lectura; heurística: mismo importe y fecha a ≤ " + DIAS_TOL + " días)");
  console.log(`Fecha: ${new Date().toISOString()} · desde ${since} · NC Provet: ${provet.length} · NC Siigo: ${siigo.length}`);
  console.log(`Detenida por: ${stoppedBy ?? "—"}`);
  console.log(`Con par probable: ${pairs.length} · Provet sin par: ${sinPar.length} · Siigo sin par: ${free.size}`);
  console.log("\n## NC de Provet sin par probable en Siigo (id · fecha)");
  for (const p of sinPar) console.log(`- ${p.ref} · ${p.date}`);
  console.log("\n## NC de Siigo sin par probable en Provet (documento · fecha)");
  for (const k of [...free].sort()) console.log(`- ${siigo[k].ref} · ${siigo[k].date}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
