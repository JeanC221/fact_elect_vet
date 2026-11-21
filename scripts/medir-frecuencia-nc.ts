/**
 * medir-frecuencia-nc.ts — medición de SOLO LECTURA en Provet (producción): ¿cuántas notas crédito hay frente a las
 * facturas, y cuántas son totales o parciales? (Plan NC, decisión de P-NC2.)
 *
 * SOLO GET (más el POST del token). Serie, SIN reintentos; ante el primer 429 se detiene e imprime lo medido.
 * Imprime SOLO recuentos por mes: ningún nombre, documento, correo ni importe.
 *
 * Total vs parcial: la NC cuyo |total_with_vat| es igual al de su factura original (`credit_note_original_invoice`)
 * es TOTAL; cualquier otra es PARCIAL. Es una aproximación por importe (la app mira las líneas, `partialCreditNote.ts`).
 *
 * Una ventana por mes y una pausa de 1,1 s entre llamadas (`/invoice/`: 60/min). Con --dias=365 son ≈ 13 ventanas;
 * a ≈ 1.100 facturas al mes ≈ 22 páginas por mes ≈ 5-6 min en total.
 *
 * Antes de correrlo: cierre las pestañas de la app y espere 2 minutos (el cupo de Provet es compartido).
 *   npx tsx --env-file=.env.local scripts/medir-frecuencia-nc.ts [--dias=90] [--max-paginas=60 por mes] | Out-File -Encoding utf8 medicion-frecuencia-nc.txt
 */

export {}; // módulo: sin esto sus globales (Rec, TIMEOUT_MS, get, main) chocan con otros scripts en `tsc --noEmit`
type Rec = Record<string, unknown>;
const TIMEOUT_MS = 30_000;
const PAGE_SIZE = 50;
const MAX_PAGES = Number(process.argv.find((a) => a.startsWith("--max-paginas="))?.slice(14)) || 60; // por ventana mensual
const MAX_ORIGINALS = 150;
const PAUSE_MS = 1_100; // `/invoice/` admite 60/min: ≈ 55/min, sin acercarse al 429

const env = (n: string): string => {
  const v = process.env[n];
  if (!v) throw new Error(`Falta la variable de entorno ${n}.`);
  return v;
};
const idOf = (v: unknown): string | null => (v == null ? null : (String(v).match(/\/(\d+)\/?$/)?.[1] ?? null));
const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

async function token(): Promise<string> {
  const res = await fetch(env("PROVET_TOKEN_URL"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: env("PROVET_CLIENT_ID"), client_secret: env("PROVET_CLIENT_SECRET") }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Token de Provet: HTTP ${res.status}.`);
  const t = ((await res.json()) as { access_token?: string }).access_token;
  if (!t) throw new Error("La respuesta del token no trae access_token.");
  return t;
}

async function get(url: string, tk: string): Promise<{ status: number; body: unknown; retryAfter: string | null }> {
  const res = await fetch(url, { headers: { Accept: "application/json", Authorization: `Bearer ${tk}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* sin JSON */
  }
  return { status: res.status, body, retryAfter: res.headers.get("retry-after") };
}

/** Ventanas [desde, hasta] por mes calendario entre dos fechas AAAA-MM-DD (las dos incluidas). */
function monthWindows(from: string, to: string): [string, string][] {
  const res: [string, string][] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  const last = to.slice(0, 7);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    const end = new Date(Date.UTC(y, m, 0)).getUTCDate();
    res.push([key === from.slice(0, 7) ? from : `${key}-01`, key === last ? to : `${key}-${end}`]);
    if (key === last) return res;
    m === 12 ? ((y += 1), (m = 1)) : (m += 1);
  }
}

async function main(): Promise<void> {
  const base = env("PROVET_BASE_URL").replace(/\/$/, "");
  const days = Number(process.argv.find((a) => a.startsWith("--dias="))?.slice(7)) || 90;
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const windows = monthWindows(since, new Date().toISOString().slice(0, 10));
  const tk = await token();
  const out: string[] = [];
  let stoppedBy: string | null = null;

  const invoices: Rec[] = [];
  let pages = 0;
  const capped: string[] = [];
  // Una ventana por mes: el tope de páginas aplica a cada mes, así ninguno queda cortado sin avisar.
  for (const [from, to] of windows) {
    let url: string | null = `${base}/invoice/?page=1&page_size=${PAGE_SIZE}&ordering=-invoice_date&invoice_date__gte=${from}&invoice_date__lte=${to}`;
    let n = 0;
    while (url && n < MAX_PAGES && !stoppedBy) {
      if (pages > 0) await new Promise((r) => setTimeout(r, PAUSE_MS));
      const r = await get(url, tk);
      if (r.status !== 200) {
        stoppedBy = r.status === 429 ? `429 en ${from} página ${n + 1} (Retry-After: ${r.retryAfter ?? "ausente"})` : `HTTP ${r.status} en ${from} página ${n + 1}`;
        break;
      }
      const b = r.body as { results?: Rec[]; next?: string | null };
      invoices.push(...(Array.isArray(b.results) ? b.results : []));
      pages++;
      n++;
      url = b.next ?? null;
    }
    if (url && !stoppedBy) capped.push(`${from}…${to}`);
    if (stoppedBy) break;
  }
  if (capped.length) stoppedBy = `tope de ${MAX_PAGES} páginas en: ${capped.join(", ")} (ventanas incompletas)`;

  const byId = new Map(invoices.map((i) => [idOf(i.url) ?? String(i.id), i]));
  const month = (i: Rec) => String(i.invoice_date ?? "").slice(0, 7) || "(sin fecha)";
  const why = { sinEnlace: 0, originalNoLeida: 0, importeAusente: 0 };
  const stats = new Map<string, { ord: number; total: number; parcial: number; sinDato: number }>();
  const slot = (m: string) => stats.get(m) ?? stats.set(m, { ord: 0, total: 0, parcial: 0, sinDato: 0 }).get(m)!;

  let originals = 0;
  for (const inv of invoices) {
    const s = slot(month(inv));
    if (inv.credit_note !== true) {
      s.ord++;
      continue;
    }
    const origId = idOf(inv.credit_note_original_invoice);
    let orig = origId ? byId.get(origId) : undefined;
    if (origId && !orig && !stoppedBy && originals < MAX_ORIGINALS) {
      originals++;
      const r = await get(`${base}/invoice/${origId}/`, tk);
      if (r.status === 200) orig = r.body as Rec;
      else if (r.status === 429) stoppedBy = `429 leyendo facturas originales (Retry-After: ${r.retryAfter ?? "ausente"})`;
    }
    const a = num(inv.total_with_vat);
    const o = orig ? num(orig.total_with_vat) : null;
    if (a === null || o === null) {
      s.sinDato++;
      if (!origId) why.sinEnlace++;
      else if (!orig) why.originalNoLeida++;
      else why.importeAusente++;
    }
    else if (Math.abs(Math.abs(a) - Math.abs(o)) < 0.005) s.total++;
    else s.parcial++;
  }

  out.push("# Frecuencia de notas crédito en Provet (solo lectura, en serie, sin reintentos)");
  out.push(`Fecha: ${new Date().toISOString()} · desde ${since} (${days} d) · base: ${new URL(base).host} · facturas leídas: ${invoices.length} · páginas: ${pages} · originales extra: ${originals}`);
  out.push(`Detenida por: ${stoppedBy ?? "—"}`, "", "| Mes | Facturas | NC total | NC parcial | NC sin dato |", "| :--- | ---: | ---: | ---: | ---: |");
  const sum = { ord: 0, total: 0, parcial: 0, sinDato: 0 };
  for (const [m, s] of [...stats].sort()) {
    out.push(`| ${m} | ${s.ord} | ${s.total} | ${s.parcial} | ${s.sinDato} |`);
    for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += s[k];
  }
  out.push(`| **Total** | ${sum.ord} | ${sum.total} | ${sum.parcial} | ${sum.sinDato} |`);
  out.push("", `Sin dato — sin enlace a la original: ${why.sinEnlace} · original no leída: ${why.originalNoLeida} · importe ausente: ${why.importeAusente}`);
  console.log(out.join("\n"));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
