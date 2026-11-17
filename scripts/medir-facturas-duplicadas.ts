/**
 * medir-facturas-duplicadas.ts — medición de SOLO LECTURA: ¿cuántas consultas de la ventana tienen MÁS DE UNA factura en
 * Provet, y de cuáles depende la cola?
 *
 * Por qué: `buildQueueFromProvet` (src/mappers/provetToQueue.ts, `invoiceByConsultation`) guarda UNA factura por
 * consulta, la última de la lista (`Map.set` sin comprobar duplicados), y de ella salen `provetStatus`, `total` y
 * `finalizedAt` (la columna «Finalizada» y el orden por defecto). Si una consulta tiene dos facturas y Provet entrega
 * la lista en otro orden entre sondeos, la fila cambia de fecha/estado y la cola «se desordena» (reporte de Jean,
 * 2026-11-17). Este script mide si eso ocurre en los datos reales; no arregla nada.
 *
 * Reproduce la lectura de la app: `/consultation/` de la ventana y `/invoice/?consultation__in=` por lotes de 200.
 * Luego, por cada consulta con 2+ facturas, imprime id de consulta, y por factura: id, estado (0 Draft, 1 Sent, 2 Open,
 * 3 Finalized, 4 Invoicing, 99 Voided), `credit_note` e `invoice_date`. También repite la lectura `REPETICIONES` veces
 * y cuenta cuántas consultas cambian de «factura ganadora» entre lecturas (la prueba directa de la inestabilidad).
 *
 * SOLO GET (más el POST del token). No escribe en Provet ni en Postgres. Imprime SOLO ids, estados y fechas: ningún
 * nombre, documento, correo ni importe. Aun así la salida es de producción: va a `medicion-*.txt` (ignorado por git).
 *
 * Todo en serie y sin reintentos; ante el primer 429 se detiene y lo dice. Cierre las pestañas de la app antes
 * (el cupo de Provet es por cliente API y se comparte).
 *
 * Uso (PowerShell, desde la raíz, con las credenciales de Provet en `.env.local`):
 *   npx tsx --env-file=.env.local scripts/medir-facturas-duplicadas.ts | Out-File -Encoding utf8 medicion-facturas-duplicadas.txt
 * Variables opcionales: PROVET_SYNC_WINDOW_DAYS (def. 5), MEDIR_REPETICIONES (def. 3, máx. 5).
 */

const TIMEOUT_MS = 30_000;
const PAGE_SIZE = 50;
const ID_BATCH = 200; // igual que ID_BATCH_SIZE de la app
const MAX_PAGES = 300; // tope de seguridad
const STATUS_NAME: Record<string, string> = { "0": "Draft", "1": "Sent", "2": "Open", "3": "Finalized", "4": "Invoicing", "99": "Voided" };

type Rec = Record<string, unknown>;

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

const relId = (v: unknown): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  const m = s.match(/\/(\d+)\/?$/);
  return m ? m[1] : s;
};

async function getToken(): Promise<string> {
  const res = await fetch(requireEnv("PROVET_TOKEN_URL"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: requireEnv("PROVET_CLIENT_ID"),
      client_secret: requireEnv("PROVET_CLIENT_SECRET"),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Token de Provet: HTTP ${res.status}.`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("La respuesta del token no trae access_token.");
  return data.access_token;
}

/** Recorre `next` en serie. Lanza ante el primer fallo: una medición parcial sería engañosa. */
async function readAll(firstUrl: string, token: string): Promise<Rec[]> {
  const all: Rec[] = [];
  let url: string | null = firstUrl;
  let pages = 0;
  while (url) {
    if (++pages > MAX_PAGES) throw new Error(`Tope de ${MAX_PAGES} páginas alcanzado.`);
    const res = await fetch(url, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status === 429) throw new Error(`429 de Provet (Retry-After: ${res.headers.get("retry-after") ?? "ausente"}). Espere y repita.`);
    if (!res.ok) throw new Error(`HTTP ${res.status} en ${new URL(url).pathname}.`);
    const body = (await res.json()) as { results?: Rec[]; next?: string | null };
    all.push(...(Array.isArray(body.results) ? body.results : []));
    url = body.next ?? null;
  }
  return all;
}

interface Inv {
  id: string;
  consultation: string;
  status: string;
  creditNote: boolean;
  date: string;
  position: number; // lugar en la lista tal como la entregó Provet
}

/** Una lectura completa: consultas de la ventana y sus facturas, en el orden en que Provet las entregó. */
async function readOnce(base: string, since: string, token: string): Promise<{ consIds: string[]; invoices: Inv[] }> {
  const consultations = await readAll(`${base}/consultation/?page=1&page_size=${PAGE_SIZE}&ordering=-modified&modified__gte=${encodeURIComponent(since)}`, token);
  const consIds = [...new Set(consultations.map((c) => relId(c.id)).filter((x): x is string => !!x))];
  const invoices: Inv[] = [];
  for (let i = 0; i < consIds.length; i += ID_BATCH) {
    const q = encodeURIComponent(consIds.slice(i, i + ID_BATCH).join(","));
    const page = await readAll(`${base}/invoice/?page=1&page_size=${PAGE_SIZE}&ordering=-modified&consultation__in=${q}`, token);
    for (const r of page) {
      const cid = relId(r.consultation);
      const id = relId(r.id);
      if (!cid || !id) continue;
      invoices.push({ id, consultation: cid, status: String(r.status ?? "").trim(), creditNote: r.credit_note === true, date: String(r.invoice_date ?? ""), position: invoices.length });
    }
  }
  return { consIds, invoices };
}

function groupByConsultation(invoices: Inv[]): Map<string, Inv[]> {
  const m = new Map<string, Inv[]>();
  for (const inv of invoices) m.set(inv.consultation, [...(m.get(inv.consultation) ?? []), inv]);
  return m;
}

/** La factura que hoy elige la app: la última de la lista (`Map.set` sin comprobar duplicados). */
const winner = (list: Inv[]): Inv => list[list.length - 1];

const out: string[] = [];
const L = (s = "") => out.push(s);
const st = (s: string) => `${s}${STATUS_NAME[s] ? ` ${STATUS_NAME[s]}` : ""}`;

async function main(): Promise<void> {
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const days = Number(process.env.PROVET_SYNC_WINDOW_DAYS) > 0 ? Number(process.env.PROVET_SYNC_WINDOW_DAYS) : 5;
  const reps = Math.min(5, Math.max(1, Math.floor(Number(process.env.MEDIR_REPETICIONES) || 3)));
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const token = await getToken();

  L("# Facturas por consulta en Provet (solo lectura, en serie, sin reintentos)");
  L(`Fecha: ${new Date().toISOString()} · ventana: ${days} d · lecturas: ${reps} · base: ${new URL(base).host}`);
  L();

  const reads: Awaited<ReturnType<typeof readOnce>>[] = [];
  for (let i = 0; i < reps; i++) reads.push(await readOnce(base, since, token));
  const first = reads[0];
  const groups = groupByConsultation(first.invoices);
  const multi = [...groups.entries()].filter(([, list]) => list.length > 1);

  L("## Resumen (lectura 1)");
  L(`- Consultas en la ventana: ${first.consIds.length}`);
  L(`- Facturas leídas: ${first.invoices.length} (de ${groups.size} consultas con al menos una)`);
  L(`- Consultas con 2 o más facturas con ese \`consultation\`: **${multi.length}**`);
  const byStatusPair = new Map<string, number>();
  for (const [, list] of multi) {
    const key = list.map((i) => st(i.status) + (i.creditNote ? " (NC)" : "")).sort().join(" + ");
    byStatusPair.set(key, (byStatusPair.get(key) ?? 0) + 1);
  }
  for (const [k, n] of [...byStatusPair.entries()].sort((a, b) => b[1] - a[1])) L(`  - ${n} × ${k}`);
  L();

  L("## Inestabilidad entre lecturas (lo que desordena la cola)");
  const changedWinner: string[] = [];
  const changedStatus: string[] = [];
  const changedDate: string[] = [];
  for (const [cid, list] of multi) {
    const w0 = winner(list);
    for (const r of reads.slice(1)) {
      const w = winner(groupByConsultation(r.invoices).get(cid) ?? []);
      if (!w) continue;
      if (w.id !== w0.id && !changedWinner.includes(cid)) changedWinner.push(cid);
      if (w.status !== w0.status && !changedStatus.includes(cid)) changedStatus.push(cid);
      if (w.date !== w0.date && !changedDate.includes(cid)) changedDate.push(cid);
    }
  }
  if (reps === 1) L("- (solo 1 lectura: ponga MEDIR_REPETICIONES=3 para medir esto)");
  else {
    L(`- Consultas cuya factura ganadora cambió de id entre lecturas: **${changedWinner.length}**`);
    L(`- …de las cuales cambió el ESTADO (Finalizada ↔ otra): **${changedStatus.length}** (la fila salta de «Listas para facturar»)`);
    L(`- …de las cuales cambió \`invoice_date\` (la fecha «Finalizada»): **${changedDate.length}** (la fila salta de lugar en el orden)`);
  }
  L();

  L("## Detalle de consultas con 2+ facturas (lectura 1; «←» = la que elige la app hoy)");
  L("| consulta | factura | estado | NC | invoice_date | posición en la lista |");
  L("|---|---|---|---|---|---|");
  for (const [cid, list] of multi.slice(0, 100)) {
    const w = winner(list);
    for (const i of list) L(`| ${cid} | ${i.id}${i === w ? " ←" : ""} | ${st(i.status)} | ${i.creditNote ? "sí" : "no"} | ${i.date || "—"} | ${i.position} |`);
  }
  if (multi.length > 100) L(`… y ${multi.length - 100} consultas más (tope de 100 en el detalle).`);
  L();
  L("Lectura: 0 consultas con 2+ facturas ⇒ la hipótesis es falsa y el desorden está en otra parte.");
  L("Con 2+ y «ganadora cambió» > 0 ⇒ confirmada: hay que elegir la factura por regla (p. ej. la Finalizada), no por posición.");
  console.log(out.join("\n"));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

export {};
