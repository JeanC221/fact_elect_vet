/**
 * medir-cupo-multipc.ts — medición READ-ONLY para M.11 (docs/AUDIT_REPORT.md §16.4, riesgo R-M2).
 *
 * NO emite nada, NO escribe en Postgres, NO llama a Siigo. Solo hace GET contra Provet
 * Cloud de producción, usando las MISMAS funciones de `src/services/provetApi.ts` que
 * usan las rutas (así cuenta las llamadas reales, paginación y reintentos por 429
 * incluidos) envueltas en `withPollMetrics` (T2.14). Informe por stdout, progreso por stderr.
 *
 * Mide, una vez cada uno:
 *   1. `GET /api/consultations` EN FRÍO: el abanico de `fetchQueue` con un `invoiceRowCache`
 *      vacío (instancia recién despertada).
 *   2. `GET /api/consultations` EN CALIENTE: el mismo abanico inmediatamente después, con el
 *      `invoiceRowCache` ya lleno (lo que cuesta cada refresco de la instancia cada ≥ 30 s).
 *   3. `GET /api/credit-note-queue`: lectura EN FRÍO de la ruta (lo que cuesta una carga que no encuentra
 *      la caché de 30 s de M.13, `creditNoteQueueCache`). Antes de M.13 (2026-10-19) cada carga del Dashboard
 *      pagaba esto entero; el informe proyecta AMBOS modelos. Sin `invoice_claims` (el script no abre Postgres) se analizan TODAS las
 *      consultas con nota crédito, o sea una COTA SUPERIOR de lo que cuesta la ruta real
 *      (que descarta las ya conciliadas con un claim).
 * y proyecta llamadas/min por endpoint para N PCs y 1–3 instancias contra los límites
 * documentados (AUDIT_REPORT §4.1.1).
 *
 * Coste en Provet: ≈ 1 sondeo en frío + 1 en caliente + 1 pasada de la cola NC, es decir lo que
 * hacen los PCs de la clínica en un minuto normal. Si Provet contesta 429, `provetApi.ts`
 * reintenta según `Retry-After` como en producción y el informe lo cuenta.
 *
 * Uso, desde la raíz del repo, con `.env.local` de producción ya relleno:
 *   npx tsx --env-file=.env.local scripts/medir-cupo-multipc.ts > medicion-cupo-multipc.txt
 *
 * Variables: las de la app (PROVET_BASE_URL, PROVET_TOKEN_URL, PROVET_CLIENT_ID,
 * PROVET_CLIENT_SECRET, PROVET_SYNC_WINDOW_DAYS). Ninguna credencial se imprime.
 */

import { getProvetAccessToken } from "../src/services/provetAuth";
import {
  fetchConsultations,
  fetchClientsByIds,
  fetchPatientsByIds,
  fetchQueueInvoices,
  fetchPhoneNumbersByClients,
  fetchCreditNotes,
  fetchInvoicesForConsultations,
  syncWindowDays,
} from "../src/services/provetApi";
import { createInvoiceRowCache } from "../src/services/invoiceRowCache";
import { isFinalizedProvetInvoice } from "../src/mappers/provetInvoiceStatus";
import { extractId } from "../src/mappers/provetToQueue";
import { withPollMetrics, type PollMetrics } from "../src/services/provetMetrics";

/** Límite documentado de GET por minuto y endpoint (AUDIT_REPORT §4.1.1; peso 1 = `page_size` por defecto de 50). */
const LIMITS_PER_MIN: Record<string, number> = {
  "/consultation/": 100,
  "/client/": 125,
  "/patient/": 300,
  "/invoice/": 60,
  "/phonenumber/": 900,
  "/consultationitem/": 100,
  "/invoicerow/": 100,
};

/** `QUEUE_CACHE_TTL_MS` (30 s) ⇒ como mucho 2 abanicos de Provet por minuto y por instancia. */
const FANOUTS_PER_MIN_PER_INSTANCE = 2;
const PCS = [3, 5];
const INSTANCES = [1, 2, 3];
/** `CREDIT_NOTE_QUEUE_CACHE_TTL_MS` (30 s) ⇒ como mucho 2 lecturas en frío por minuto y por instancia (M.13). */
const NC_READS_PER_MIN_PER_INSTANCE = 2;
/** `INVOICE_ROW_CACHE_MAX_AGE_MS` (10 min): cada instancia relee las filas enteras como mucho una vez por ventana. */
const ROW_CACHE_MAX_AGE_MIN = 10;
/** Cargas de `/api/credit-note-queue` por PC y minuto: 0,2 = una carga cada 5 min (uso normal); 1 = una por minuto (peor caso). */
const NC_LOADS_PER_PC_PER_MIN = [0.2, 1];

type Counts = Record<string, number>;

function callsOf(metrics: PollMetrics): Counts {
  return Object.fromEntries(Object.entries(metrics.endpoints).map(([p, s]) => [p, s.calls]));
}

function rateLimitedOf(metrics: PollMetrics): number {
  return Object.values(metrics.endpoints).reduce((n, s) => n + s.rateLimited, 0);
}

interface Measured {
  counts: Counts;
  r429: number;
  ms: number;
  value: unknown;
  /** Mensaje si el paso falló (p. ej. 429 final de Provet); los conteos son los de lo que alcanzó a pedir. */
  failed: string | null;
}

async function measure(label: string, fn: () => Promise<unknown>): Promise<Measured> {
  console.error(`· ${label}`);
  const t0 = Date.now();
  const out = await withPollMetrics(fn);
  const ms = Date.now() - t0;
  const counts = callsOf(out.metrics);
  const r429 = rateLimitedOf(out.metrics);
  if ("error" in out) {
    const failed = out.error instanceof Error ? out.error.message : String(out.error);
    console.error(`  FALLÓ: ${failed}`);
    return { counts, r429, ms, value: null, failed };
  }
  return { counts, r429, ms, value: out.value, failed: null };
}

/** Ventana de Provet = 60 s deslizantes: esperar un poco más deja cada paso con la ventana vacía. */
async function coolDown(): Promise<void> {
  console.error("  (espero 65 s para vaciar la ventana de rate limit)");
  await new Promise((r) => setTimeout(r, 65_000));
}

const sum = (c: Counts) => Object.values(c).reduce((a, b) => a + b, 0);
const pct = (n: number, d: number) => `${((n / d) * 100).toFixed(0)} %`;

async function main(): Promise<void> {
  const L = (s = "") => console.log(s);
  const token = await getProvetAccessToken();
  const invoiceRowCache = createInvoiceRowCache();

  // Réplica de `fetchQueue` (src/app/api/consultations/route.ts): mismas funciones, mismo orden.
  const fanout = async () => {
    const consultationsP = fetchConsultations(token);
    const [consultations, , , invoices] = await Promise.all([
      consultationsP,
      consultationsP.then((cs) => fetchClientsByIds(cs.map((c) => extractId(c.client)), token)),
      consultationsP.then((cs) => fetchPatientsByIds(cs.flatMap((c) => c.patients.map((p) => extractId(p))), token)),
      consultationsP.then((cs) => fetchQueueInvoices(cs.map((c) => c.id), token)),
      consultationsP.then((cs) => fetchPhoneNumbersByClients(cs.map((c) => extractId(c.client)), token)),
    ]);
    await invoiceRowCache.rowsFor(invoices.filter((inv) => inv.credit_note || isFinalizedProvetInvoice(inv)), token);
    return consultations.length;
  };

  // Réplica de `GET /api/credit-note-queue` sin claims: cota superior.
  // Como la ruta desde M.13: las filas pasan por su propio `invoiceRowCache`, así que la 2.ª lectura (caché de 30 s
  // vencida) solo vuelve a pedir `/invoice/` y las filas de facturas nuevas o cambiadas.
  const ncRowCache = createInvoiceRowCache();
  const creditNoteQueue = async () => {
    const creditNotes = (await fetchCreditNotes(token)).filter((i) => extractId(i.original_consultation));
    const consultations = Array.from(new Set(creditNotes.map((i) => extractId(i.original_consultation)!)));
    const ordinaries = (await fetchInvoicesForConsultations(consultations, token)).filter((i) => !i.credit_note);
    const invoices = [...creditNotes, ...ordinaries];
    if (invoices.length) await ncRowCache.rowsFor(invoices, token);
    return { creditNotes: creditNotes.length, consultations: consultations.length, invoices: invoices.length };
  };

  const cold = await measure("GET /api/consultations en frío", fanout);
  await coolDown();
  const warm = await measure("GET /api/consultations en caliente", fanout);
  await coolDown();
  const nc = await measure("GET /api/credit-note-queue en frío (cota superior, sin claims)", creditNoteQueue);
  await coolDown();
  const ncWarm = await measure("GET /api/credit-note-queue con filas en caché (30 s vencida)", creditNoteQueue);

  L("=".repeat(78));
  L(`M.11 — medición del cupo de Provet con varios PCs · ${new Date().toISOString()}`);
  L(`Tenant: ${new URL(process.env.PROVET_BASE_URL ?? "https://invalid").host} · ventana: ${syncWindowDays()} d`);
  L("=".repeat(78));
  L("");
  L("## Llamadas HTTP medidas por petición (cada 429 reintentado cuenta como llamada)");
  L("");
  L("| endpoint | límite/min | consultations frío | consultations caliente | NC frío | NC con filas en caché |");
  L("|---|---|---|---|---|---|");
  for (const path of Object.keys(LIMITS_PER_MIN)) {
    L(`| ${path} | ${LIMITS_PER_MIN[path]} | ${cold.counts[path] ?? 0} | ${warm.counts[path] ?? 0} | ${nc.counts[path] ?? 0} | ${ncWarm.counts[path] ?? 0} |`);
  }
  L(`| **total** | | ${sum(cold.counts)} | ${sum(warm.counts)} | ${sum(nc.counts)} | ${sum(ncWarm.counts)} |`);
  L(`| 429 recibidos | | ${cold.r429} | ${warm.r429} | ${nc.r429} | ${ncWarm.r429} |`);
  L(`| duración (ms) | | ${cold.ms} | ${warm.ms} | ${nc.ms} | ${ncWarm.ms} |`);
  for (const [name, m] of [["consultations frío", cold], ["consultations caliente", warm], ["NC frío", nc], ["NC con filas en caché", ncWarm]] as const) {
    if (m.failed) L(`\n**${name} FALLÓ:** ${m.failed}. Sus conteos son parciales (lo que alcanzó a pedir) y subestiman el coste real.`);
  }
  L("");

  L("## Proyección de llamadas/min por endpoint (peor endpoint de cada escenario)");
  L("");
  L("Modelo: cada instancia hace como mucho 2 abanicos/min (TTL 30 s), el primero en frío y el resto en caliente");
  L("(cota: todos en caliente + el frío una vez). Un PC y una instancia cuentan igual para el abanico: lo comparte");
  L("toda la instancia. `credit-note-queue`, dos modelos:");
  L("- **sin caché** (antes de M.13): cada PC paga la lectura en frío entera en cada carga del Dashboard;");
  L("- **con caché de 30 s** (M.13, desplegado): cada instancia hace como mucho 2 lecturas en frío/min, vengan de 1 PC o de 5");
  L("  (cota: min(2, PCs × cargas/PC/min) lecturas por instancia con las filas ya en caché, medidas en «NC con filas en");
  L("  caché», más la lectura en frío amortizada en 10 min por instancia; su PICO —todas las llamadas del frío juntas— no");
  L("  está en la tabla: ver la línea «Pico en frío»).");
  L("");
  L("| PCs | instancias | cargas NC/PC/min | modelo NC | endpoint más cargado | llamadas/min | límite/min | % del límite |");
  L("|---|---|---|---|---|---|---|---|");
  const worst: { cached: boolean; pcs: number; inst: number; loads: number; path: string; perMin: number; pct: number }[] = [];
  for (const pcs of PCS) {
    for (const inst of INSTANCES) {
      for (const loads of NC_LOADS_PER_PC_PER_MIN) {
        for (const cached of [false, true]) {
          // Con caché: cada instancia lee a lo sumo NC_READS_PER_MIN y solo si le llegan cargas.
          const ncReads = cached
            ? inst * Math.min(NC_READS_PER_MIN_PER_INSTANCE, (pcs * loads) / inst)
            : pcs * loads;
          let top = { path: "—", perMin: 0, share: 0 };
          for (const [path, limit] of Object.entries(LIMITS_PER_MIN)) {
            const fan = inst * FANOUTS_PER_MIN_PER_INSTANCE * (warm.counts[path] ?? 0);
            // Con caché: régimen estacionario = lecturas con filas en caché (`ncWarm`) + la lectura en frío AMORTIZADA:
            // cada instancia relee todas las filas a lo sumo cada `INVOICE_ROW_CACHE_MAX_AGE_MS` (10 min), no cada minuto.
            // El pico de esa lectura en frío (no amortizado) se reporta aparte, bajo la tabla.
            const ncCalls = cached
              ? ncReads * (ncWarm.counts[path] ?? 0) + (inst * (nc.counts[path] ?? 0)) / ROW_CACHE_MAX_AGE_MIN
              : ncReads * (nc.counts[path] ?? 0);
            const perMin = fan + ncCalls;
            if (perMin / limit > top.share) top = { path, perMin, share: perMin / limit };
          }
          worst.push({ cached, pcs, inst, loads, path: top.path, perMin: top.perMin, pct: top.share * 100 });
          L(`| ${pcs} | ${inst} | ${loads} | ${cached ? "con caché (M.13)" : "sin caché"} | ${top.path} | ${top.perMin.toFixed(1)} | ${LIMITS_PER_MIN[top.path] ?? "—"} | ${pct(top.perMin, LIMITS_PER_MIN[top.path] ?? 1)} |`);
        }
      }
    }
  }
  L("");
  for (const cached of [false, true]) {
    const over = worst.filter((w) => w.cached === cached && w.pct > 50).sort((a, b) => b.pct - a.pct);
    const label = cached ? "CON caché (M.13)" : "SIN caché";
    L(over.length === 0
      ? `**${label}: todos los escenarios quedan por debajo del 50 % del límite**: el sondeo de 60 s de «Notas crédito» cabe.`
      : `**${label}: ${over.length} escenario(s) pasan del 50 % del límite** (el peor: ${over[0]!.path} al ${over[0]!.pct.toFixed(0)} %): NO conviene sondear «Notas crédito» cada 60 s.`);
  }
  L("");
  L(`Pico en frío de una instancia que despierta: consultations ${sum(cold.counts)} llamadas + NC ${sum(nc.counts)} en ~${Math.round((cold.ms + nc.ms) / 1000)} s; en /invoicerow/ ${(cold.counts["/invoicerow/"] ?? 0) + (nc.counts["/invoicerow/"] ?? 0)} contra un límite de ${LIMITS_PER_MIN["/invoicerow/"]}/min (cada caché de filas es independiente).`);
  L(`Tamaño de la cola NC medida (sin claims): ${JSON.stringify(nc.value)}.`);
  L("=".repeat(78));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

export {};
