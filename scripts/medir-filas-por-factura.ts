/**
 * medir-filas-por-factura.ts — SOLO LECTURA (corte C, 2026-10-14). `medir-cola-produccion.ts` mostró que las 180
 * facturas de la ventana de 5 días tienen > 14.844 filas de `/invoicerow/` (no terminó en 300 páginas), frente a
 * ~12,5 de media histórica. Este script responde por qué:
 *   1. Cuántas filas tiene CADA factura de la ventana (`count` con `page_size=1`, una llamada por factura, a ritmo
 *      ≤ 80/min para no tocar el límite de 100/min) → histograma y las 5 mayores.
 *   2. De las 3 mayores: estado de la factura, si es NC, y sobre sus 2 primeras páginas (100 filas): claves de la
 *      fila, cuántas con cantidad 0 / `sum_total` 0 / precio 0, ítems distintos y cuánto se repite el más repetido,
 *      y cuántas apuntan a otra fila (`credited_invoicerow`).
 *
 * PRIVACIDAD: imprime ids numéricos de factura, recuentos, el `status` de la factura (enumerado) y nombres de
 * campos. NUNCA nombres de ítems, clientes ni importes.
 *
 * Antes de correrlo: cierre todas las pestañas de la app y espere 2 minutos. Tarda ~4–5 min; el avance sale en
 * pantalla y el informe en el archivo.
 *   npx tsx --env-file=.env.local scripts/medir-filas-por-factura.ts | Out-File -Encoding utf8 medicion-filas.txt
 */

const TIMEOUT_MS = 30_000;
const PACE_MS = 750;
const ID_BATCH = 200;

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

type Rec = Record<string, unknown>;
const relId = (v: unknown): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  const m = s.match(/\/(\d+)\/?$/);
  return m ? m[1] : s;
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const STATUS: Record<string, string> = { "0": "Draft", "1": "Sent", "2": "Open", "3": "Finalized", "4": "Invoicing", "99": "Voided" };
const safeEnum = (v: unknown) => {
  const s = typeof v === "number" ? String(v) : typeof v === "string" && /^[A-Za-z0-9_ -]{0,30}$/.test(v) ? v : null;
  return s === null ? `(${typeof v})` : `${s}${STATUS[s] ? ` ${STATUS[s]}` : ""}`;
};

let calls = 0;
class RateLimited extends Error {}

async function getJson(url: string, token: string): Promise<{ results: Rec[]; next: string | null; count: number | null }> {
  await sleep(PACE_MS);
  calls++;
  const res = await fetch(url, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 429) throw new RateLimited(`429 en la llamada ${calls} (Retry-After: ${res.headers.get("retry-after") ?? "ausente"})`);
  if (!res.ok) throw new Error(`HTTP ${res.status} en la llamada ${calls}`);
  const body = (await res.json()) as { results?: Rec[]; next?: string | null; count?: number };
  return { results: Array.isArray(body.results) ? body.results : [], next: body.next ?? null, count: typeof body.count === "number" ? body.count : null };
}

async function readAll(url: string, token: string): Promise<Rec[]> {
  const all: Rec[] = [];
  let next: string | null = url;
  while (next) {
    const page = await getJson(next, token);
    all.push(...page.results);
    next = page.next;
  }
  return all;
}

async function main(): Promise<void> {
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const days = Number(process.env.PROVET_SYNC_WINDOW_DAYS) > 0 ? Number(process.env.PROVET_SYNC_WINDOW_DAYS) : 5;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const tokRes = await fetch(requireEnv("PROVET_TOKEN_URL"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: requireEnv("PROVET_CLIENT_ID"), client_secret: requireEnv("PROVET_CLIENT_SECRET") }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!tokRes.ok) throw new Error(`Token de Provet: HTTP ${tokRes.status}.`);
  const token = ((await tokRes.json()) as { access_token?: string }).access_token;
  if (!token) throw new Error("Sin access_token.");

  const out: string[] = [];
  const L = (s = "") => out.push(s);
  L("# Filas de /invoicerow/ por factura — ventana de la cola (solo lectura)");
  L(`Fecha: ${new Date().toISOString()} · ventana: ${days} d`);
  L();

  console.error("Leyendo consultas y facturas de la ventana…");
  const consultations = await readAll(`${base}/consultation/?page=1&page_size=50&modified__gte=${encodeURIComponent(since)}`, token);
  const consIds = [...new Set(consultations.map((c) => relId(c.id)).filter((x): x is string => !!x))];
  const invoices: Rec[] = [];
  for (let i = 0; i < consIds.length; i += ID_BATCH) {
    invoices.push(...(await readAll(`${base}/invoice/?page=1&page_size=50&consultation__in=${encodeURIComponent(consIds.slice(i, i + ID_BATCH).join(","))}`, token)));
  }
  const byId = new Map<string, Rec>();
  for (const inv of invoices) {
    const id = relId(inv.id);
    if (id) byId.set(id, inv);
  }
  L(`Consultas: ${consIds.length} · facturas: ${byId.size}`);

  const counts: { id: string; n: number }[] = [];
  let stopped: string | null = null;
  let k = 0;
  for (const id of byId.keys()) {
    k++;
    if (k % 20 === 0) console.error(`  contando filas: ${k}/${byId.size}`);
    try {
      const page = await getJson(`${base}/invoicerow/?page=1&page_size=1&invoice__in=${id}`, token);
      counts.push({ id, n: page.count ?? -1 });
    } catch (err) {
      stopped = err instanceof Error ? err.message : String(err);
      break;
    }
  }

  const buckets: [string, (n: number) => boolean][] = [
    ["0", (n) => n === 0],
    ["1–10", (n) => n >= 1 && n <= 10],
    ["11–50", (n) => n >= 11 && n <= 50],
    ["51–200", (n) => n >= 51 && n <= 200],
    ["201–1000", (n) => n >= 201 && n <= 1000],
    ["> 1000", (n) => n > 1000],
  ];
  const total = counts.reduce((a, c) => a + Math.max(c.n, 0), 0);
  L(`Facturas contadas: ${counts.length}${stopped ? ` (se detuvo: ${stopped})` : ""} · filas totales: ${total}`);
  L();
  L("| filas por factura | facturas | filas que suman |");
  L("|---|---|---|");
  for (const [label, f] of buckets) {
    const sel = counts.filter((c) => f(c.n));
    L(`| ${label} | ${sel.length} | ${sel.reduce((a, c) => a + c.n, 0)} |`);
  }
  L();
  const byStatus = new Map<string, { inv: number; rows: number; big: number }>();
  for (const c of counts) {
    const st = safeEnum(byId.get(c.id)!.status);
    const e = byStatus.get(st) ?? { inv: 0, rows: 0, big: 0 };
    e.inv++;
    e.rows += Math.max(c.n, 0);
    if (c.n > 200) e.big++;
    byStatus.set(st, e);
  }
  L("| status de la factura | facturas | filas | facturas con > 200 filas |");
  L("|---|---|---|---|");
  for (const [st, e] of [...byStatus].sort((a, b) => b[1].rows - a[1].rows)) L(`| ${st} | ${e.inv} | ${e.rows} | ${e.big} |`);
  L();
  const top = [...counts].sort((a, b) => b.n - a.n).slice(0, 16);
  L("Las 16 mayores (id de factura · filas · status · NC):");
  for (const t of top) {
    const inv = byId.get(t.id)!;
    L(`- factura ${t.id} · ${t.n} filas · status=${safeEnum(inv.status)} · credit_note=${String(inv.credit_note)} · consulta ${relId(inv.consultation) ?? "—"}`);
  }
  L();

  if (!stopped) {
    for (const t of (process.env.MUESTREO === "1" ? top.slice(0, 3) : [])) {
      console.error(`Muestreando filas de la factura ${t.id}…`);
      try {
        const p1 = await getJson(`${base}/invoicerow/?page=1&page_size=50&invoice__in=${t.id}`, token);
        const p2 = p1.next ? await getJson(p1.next, token) : { results: [] as Rec[] };
        const rows = [...p1.results, ...p2.results];
        const num = (v: unknown) => Number(v);
        const itemCounts = new Map<string, number>();
        for (const r of rows) {
          const it = relId(r.item) ?? "(sin item)";
          itemCounts.set(it, (itemCounts.get(it) ?? 0) + 1);
        }
        const maxRep = Math.max(0, ...itemCounts.values());
        L(`### Factura ${t.id} (${t.n} filas; muestra de ${rows.length})`);
        L(`- claves de la fila: ${rows[0] ? Object.keys(rows[0]).join(", ") : "—"}`);
        L(`- cantidad 0: ${rows.filter((r) => num(r.quantity) === 0).length} · sum_total 0: ${rows.filter((r) => num(r.sum_total) === 0).length} · precio 0: ${rows.filter((r) => num(r.price) === 0).length}`);
        L(`- cantidad negativa: ${rows.filter((r) => num(r.quantity) < 0).length} · con credited_invoicerow: ${rows.filter((r) => r.credited_invoicerow != null).length}`);
        L(`- ítems distintos: ${itemCounts.size} · el ítem más repetido aparece ${maxRep} veces · filas sin item: ${itemCounts.get("(sin item)") ?? 0}`);
        L();
      } catch (err) {
        L(`### Factura ${t.id}: muestreo interrumpido (${err instanceof Error ? err.message : String(err)})`);
        break;
      }
    }
  }
  L(`Llamadas totales: ${calls} (ritmo ≤ ${Math.round(60_000 / PACE_MS)}/min).`);
  console.log(out.join("\n"));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

export {};
