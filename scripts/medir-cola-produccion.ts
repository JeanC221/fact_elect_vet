/**
 * medir-cola-produccion.ts — medición de SOLO LECTURA de la carga REAL de la cola de consultas contra Provet
 * (corte C, 2026-10-14). Reproduce en serie lo que hace `GET /api/consultations` en frío y cuenta llamadas,
 * páginas, tiempos y el primer 429 (con su `Retry-After`), para decidir el arreglo con datos y no a ciegas.
 *
 * SOLO GET (más el POST del token). No escribe en Provet ni en Postgres. Imprime SOLO recuentos, tiempos y
 * cabeceras de rate limit: ningún nombre, documento, correo ni importe.
 *
 * Diferencias deliberadas con la app: todo en serie (sin paralelismo) y SIN reintentos; ante el primer 429 se
 * detiene esa fase, imprime `Retry-After` y sigue con lo demás. Así mide el volumen sin martillar a Provet.
 *
 * Antes de correrlo: cierre TODAS las pestañas de la app y espere 2 minutos (el cupo de Provet es por cliente
 * API y la app comparte el mismo; si la app sigue sondeando, la medición sale contaminada).
 *
 * Uso (PowerShell, desde la raíz, con las credenciales de Provet de producción en `.env.local`):
 *   npx tsx --env-file=.env.local scripts/medir-cola-produccion.ts | Out-File -Encoding utf8 medicion-cola.txt
 */

const TIMEOUT_MS = 30_000;
const PAGE_SIZE = 50;
const ID_BATCH = 200; // igual que ID_BATCH_SIZE de la app
const ROW_BATCH = 20; // igual que INVOICE_ROW_PLAN.batchSize
const MAX_PAGES_PER_PHASE = 300; // tope de seguridad: nunca recorre una colección entera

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

interface PhaseStats {
  calls: number;
  pages: number;
  records: number;
  ms: number;
  maxPageMs: number;
  stoppedBy: string | null;
}

const out: string[] = [];
const L = (s = "") => out.push(s);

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

/** Recorre `next` en serie. Devuelve los registros leídos hasta el primer fallo (que queda en `stoppedBy`). */
async function readAll(firstUrl: string, token: string, stats: PhaseStats): Promise<Rec[]> {
  const all: Rec[] = [];
  let url: string | null = firstUrl;
  while (url && stats.pages < MAX_PAGES_PER_PHASE) {
    const t0 = performance.now();
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      stats.calls++;
      stats.stoppedBy = `fallo de red/timeout (${err instanceof Error ? err.name : "error"})`;
      return all;
    }
    const ms = performance.now() - t0;
    stats.calls++;
    stats.ms += ms;
    stats.maxPageMs = Math.max(stats.maxPageMs, ms);
    if (res.status === 429) {
      const ra = res.headers.get("retry-after");
      stats.stoppedBy = `429 en la llamada ${stats.calls} (Retry-After: ${ra ?? "ausente"})`;
      return all;
    }
    if (!res.ok) {
      stats.stoppedBy = `HTTP ${res.status}`;
      return all;
    }
    const body = (await res.json()) as { results?: Rec[]; next?: string | null };
    const results = Array.isArray(body.results) ? body.results : [];
    stats.pages++;
    stats.records += results.length;
    all.push(...results);
    url = body.next ?? null;
  }
  if (url) stats.stoppedBy = `tope de ${MAX_PAGES_PER_PHASE} páginas alcanzado`;
  return all;
}

const newStats = (): PhaseStats => ({ calls: 0, pages: 0, records: 0, ms: 0, maxPageMs: 0, stoppedBy: null });

async function byIds(base: string, path: string, filter: string, ids: string[], batch: number, token: string, stats: PhaseStats): Promise<Rec[]> {
  const all: Rec[] = [];
  for (let i = 0; i < ids.length; i += batch) {
    const q = encodeURIComponent(ids.slice(i, i + batch).join(","));
    all.push(...(await readAll(`${base}${path}?page=1&page_size=${PAGE_SIZE}&ordering=-modified&${filter}=${q}`, token, stats)));
    if (stats.stoppedBy) break;
  }
  return all;
}

function row(name: string, s: PhaseStats, extra = ""): string {
  const avg = s.calls ? Math.round(s.ms / s.calls) : 0;
  return `| ${name} | ${s.calls} | ${s.pages} | ${s.records} | ${Math.round(s.ms / 1000)} s | ${avg} ms | ${Math.round(s.maxPageMs)} ms | ${s.stoppedBy ?? "—"} | ${extra} |`;
}

async function main(): Promise<void> {
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const days = Number(process.env.PROVET_SYNC_WINDOW_DAYS) > 0 ? Number(process.env.PROVET_SYNC_WINDOW_DAYS) : 5;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const token = await getToken();
  const started = performance.now();

  L("# Medición de la cola contra Provet (solo lectura, en serie, sin reintentos)");
  L(`Fecha: ${new Date().toISOString()} · ventana: ${days} d · base: ${new URL(base).host}`);
  L();

  const sCons = newStats();
  const consultations = await readAll(
    `${base}/consultation/?page=1&page_size=${PAGE_SIZE}&ordering=-modified&modified__gte=${encodeURIComponent(since)}`,
    token,
    sCons,
  );
  const consIds = [...new Set(consultations.map((c) => relId(c.id)).filter((x): x is string => !!x))];
  const clientIds = [...new Set(consultations.map((c) => relId(c.client)).filter((x): x is string => !!x))];
  const patientIds = [
    ...new Set(consultations.flatMap((c) => (Array.isArray(c.patients) ? c.patients : []).map(relId)).filter((x): x is string => !!x)),
  ];

  const sCli = newStats();
  await byIds(base, "/client/", "id__in", clientIds, ID_BATCH, token, sCli);
  const sPat = newStats();
  await byIds(base, "/patient/", "id__in", patientIds, ID_BATCH, token, sPat);
  const sPhone = newStats();
  await byIds(base, "/phonenumber/", "client__in", clientIds, ID_BATCH, token, sPhone);
  const sInv = newStats();
  const invoices = await byIds(base, "/invoice/", "consultation__in", consIds, ID_BATCH, token, sInv);
  const sNc = newStats();
  await readAll(`${base}/invoice/?page=1&page_size=${PAGE_SIZE}&ordering=-modified&credit_note__is=true`, token, sNc);

  const invIds = [...new Set(invoices.map((i) => relId(i.id)).filter((x): x is string => !!x))];
  const sRows = newStats();
  const rows = await byIds(base, "/invoicerow/", "invoice__in", invIds, ROW_BATCH, token, sRows);
  const outside = rows.filter((r) => !invIds.includes(relId(r.invoice) ?? "")).length;

  L("| fase | llamadas | páginas | registros | tiempo total | media/llamada | página más lenta | se detuvo por | nota |");
  L("|---|---|---|---|---|---|---|---|---|");
  L(row("/consultation/ (ventana)", sCons, `${consIds.length} consultas`));
  L(row("/client/ id__in", sCli, `${clientIds.length} ids`));
  L(row("/patient/ id__in", sPat, `${patientIds.length} ids`));
  L(row("/phonenumber/ client__in", sPhone));
  L(row("/invoice/ consultation__in", sInv, `${invIds.length} facturas`));
  L(row("/invoice/ credit_note__is=true", sNc));
  L(row("/invoicerow/ invoice__in (lotes de 20)", sRows, `${outside} filas de facturas no pedidas`));
  L();
  L(`Tiempo total en serie: ${Math.round((performance.now() - started) / 1000)} s (la app tiene 60 s y paraleliza parte).`);
  L(`Filas por factura: ${invIds.length ? (rows.length / invIds.length).toFixed(1) : "—"} · lotes de /invoicerow/: ${Math.ceil(invIds.length / ROW_BATCH)}`);
  L("«filas de facturas no pedidas» > 0 ⇒ `invoice__in` NO filtra en producción (sería la causa del 429).");
  console.log(out.join("\n"));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

export {};
