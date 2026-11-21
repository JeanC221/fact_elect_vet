/**
 * medir-nc-504.ts — medición READ-ONLY: ¿cómo viene en Provet una NOTA CRÉDITO sobre una factura que trae la fila
 * «CONTROL Y CORTE DE PUNTOS» (ítem 504, `sum_total` 0)? Cierra el pendiente abierto de V6.2 (`PROJECT_STATE`,
 * «Abierto: forma de una NC de Provet sobre una factura con la fila 504»; H-17 midió NC SIN 504).
 *
 * Por qué importa: `analyzeProvetCreditNote` (`partialCreditNote.ts`) devuelve `zero_line` si una fila de la NC tiene
 * importe o cantidad 0. Si Provet copia la fila 504 (en $0) a la NC, esa NC quedaría bloqueada aunque sea legítima;
 * si no la copia, no pasa nada. Esta medición dice cuál de las dos. NO escribe ninguna guarda.
 *
 * NO emite nada, NO escribe en Postgres, NO llama a Siigo. Contra Provet: solo GET (más el POST del token OAuth2).
 *
 * Qué mide (por cada NC de la ventana cuya original trae una fila 504):
 *   A  ¿La NC trae una fila para el 504? (por `credited_invoicerow` apuntando a la fila 504 de la original, y por nombre)
 *   B  De esa fila: `sum_total` (solo signo/cero), `quantity` (signo/cero), forma de `credited_invoicerow`.
 *   C  Filas de la NC vs. filas de la original.
 *   D  Veredicto por NC con la regla de `zero_line` (importe 0 o cantidad 0 en alguna fila de la NC).
 * Si ninguna NC de la ventana toca una factura con 504, lo dice («sin evidencia»: ampliar --nc-dias); no concluye nada.
 *
 * PRIVACIDAD: imprime conteos, formas, signos y fechas. Nunca nombres, documentos, correos, teléfonos ni importes.
 * Los ids de factura/NC son internos de Provet (no son el número fiscal) y se imprimen para poder revisar a mano.
 *
 * PRESUPUESTO: tope de 130 llamadas a Provet; /invoice/ admite 60/min, la medición espacia cada llamada ~1,1 s.
 *
 * Uso (desde la raíz, con credenciales de PRODUCCIÓN de Provet en `.env.local`):
 *   npx tsx --env-file=.env.local scripts/medir-nc-504.ts --nc-dias=365 | Out-File -Encoding utf8 medicion-nc-504.txt
 * `medicion-*.txt` está en .gitignore. Después: borrar las credenciales de producción de `.env.local`.
 */

export {}; // módulo: sin esto sus constantes chocan con las de otros scripts (tsconfig incluye scripts/)

const TIMEOUT_MS = 30_000;
const BUDGET = 130;
const PAGE = 50;
const NC_PAGES = 8;
const ROW_PAGES = 6;
const BATCH = 8; // ids por consulta de /invoicerow/ (facturas grandes truncan el lote, medido en M8)
const MAX_NC = 200;
const SPACING_MS = 1_100;
const DAY_MS = 86_400_000;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const out: string[] = [];
const L = (s = "") => out.push(s);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const str = (v: unknown): string => (v == null ? "" : String(v).trim());
const relId = (v: unknown): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  const m = s.match(/\/(\d+)\/?$/);
  return m ? m[1] : s || null;
};
const resultsOf = (json: unknown): Rec[] => (isRec(json) && Array.isArray(json.results) ? json.results.filter(isRec) : []);
const sign = (v: unknown): string => {
  if (v === null || v === undefined || v === "") return "ausente";
  const n = Number(v);
  return Number.isFinite(n) ? (n === 0 ? "cero" : n < 0 ? "negativo" : "positivo") : "no numérico";
};
const isZero = (v: unknown): boolean => v !== null && v !== undefined && v !== "" && Number(v) === 0;
const tally = (items: string[]): string =>
  [...items.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>())]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ×${n}`)
    .join(" · ") || "(ninguno)";
const shapeOf = (v: unknown): string => {
  if (v === null || v === undefined) return "null";
  if (typeof v === "string") return /^https?:\/\//.test(v) ? "URL" : /^\d+$/.test(v) ? "id numérico (texto)" : "texto";
  return typeof v === "number" ? "número" : "otro";
};
/** Misma pista que `medir-mostrador.ts` (M7): el nombre del servicio. El ítem 504 se confirma además por id si Jean lo pasa. */
const isPointsName = (row: Rec): boolean => /corte\s+de\s+puntos/i.test(str(row.name));

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

let calls = 0;
async function get(url: string, token: string): Promise<{ status: number; json: unknown }> {
  if (calls >= BUDGET) throw new Error(`Presupuesto de Provet (${BUDGET}) agotado.`);
  calls++;
  await sleep(SPACING_MS);
  const res = await fetch(url, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo JSON */
  }
  return { status: res.status, json };
}

async function getToken(): Promise<string> {
  calls++;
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

async function getAll(url: string, token: string, maxPages: number): Promise<{ rows: Rec[]; truncated: boolean; status: number }> {
  const rows: Rec[] = [];
  let next: string | null = url;
  let pages = 0;
  let status = 0;
  while (next && pages < maxPages) {
    const r: { status: number; json: unknown } = await get(next, token);
    status = r.status;
    if (r.status !== 200) break;
    rows.push(...resultsOf(r.json));
    next = isRec(r.json) && typeof r.json.next === "string" ? r.json.next : null;
    pages++;
  }
  return { rows, truncated: next !== null, status };
}

/**
 * Filas de varias facturas por `/invoicerow/?invoice__in=`, agrupadas por factura. Un lote truncado o con error
 * se relee factura por factura (una factura grande, p. ej. hospitalización, satura el lote). `unread` = ids que
 * siguen sin lectura completa: el veredicto NO los cubre y el resumen los cuenta.
 */
async function rowsByInvoice(base: string, token: string, ids: string[]): Promise<{ map: Map<string, Rec[]>; unread: string[]; retried: number }> {
  const map = new Map<string, Rec[]>();
  const unread: string[] = [];
  let retried = 0;
  const add = (rows: Rec[]) => {
    for (const row of rows) {
      const inv = relId(row.invoice);
      if (inv) map.set(inv, [...(map.get(inv) ?? []), row]);
    }
  };
  for (let i = 0; i < ids.length; i += BATCH) {
    const chunk = ids.slice(i, i + BATCH);
    const r = await getAll(`${base}/invoicerow/?invoice__in=${chunk.join(",")}&page_size=${PAGE}`, token, ROW_PAGES);
    if (r.status === 200 && !r.truncated) {
      add(r.rows);
      continue;
    }
    retried++;
    for (const id of chunk) {
      if (calls >= BUDGET) {
        unread.push(id);
        continue;
      }
      const one = await getAll(`${base}/invoicerow/?invoice__in=${id}&page_size=${PAGE}`, token, ROW_PAGES * 2);
      if (one.status === 200 && !one.truncated) add(one.rows);
      else unread.push(id);
    }
  }
  return { map, unread, retried };
}

function arg(name: string): string | undefined {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : undefined;
}

async function main() {
  const ncDias = Number(arg("nc-dias") ?? "365");
  if (!Number.isFinite(ncDias) || ncDias < 1) throw new Error("--nc-dias debe ser un número ≥ 1.");
  const since = new Date(Date.now() - ncDias * DAY_MS).toISOString().slice(0, 10);
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const token = await getToken();

  L("# medir-nc-504 — NC de Provet sobre facturas con la fila «Control y corte de puntos» (solo GET)");
  L(`Ventana de NC: desde ${since} (${ncDias} d)`);
  L("");

  // 1. NC de la ventana → su original.
  const list = await getAll(`${base}/invoice/?credit_note__is=true&invoice_date__gte=${encodeURIComponent(since)}&page_size=${PAGE}`, token, NC_PAGES);
  const notes = list.rows.filter((i) => i.credit_note === true).slice(0, MAX_NC);
  const pairs = notes.flatMap((n) => {
    const o = relId(n.credit_note_original_invoice);
    const id = relId(n.id ?? n.url);
    return o && id ? [{ note: n, ncId: id, origId: o }] : [];
  });
  L(`NC leídas: ${notes.length}${list.truncated ? " (TRUNCADO: hay más páginas)" : ""} · con original enlazada: ${pairs.length} · HTTP ${list.status}`);

  // 2. Filas de las originales (únicas) → ¿cuáles traen 504?
  const origIds = [...new Set(pairs.map((p) => p.origId))];
  const orig = await rowsByInvoice(base, token, origIds);
  const withPoints = pairs.filter((p) => (orig.map.get(p.origId) ?? []).some(isPointsName));
  L(`Originales distintas: ${origIds.length} · lotes releídos factura por factura: ${orig.retried} · originales SIN lectura completa: ${orig.unread.length}${orig.unread.length ? ` (ids ${orig.unread.join(", ")})` : ""}`);
  if (orig.unread.length) L(`  AVISO: el resultado NO cubre esas ${orig.unread.length} originales (no se sabe si traen el 504).`);
  L(`NC cuya original trae la fila 504: ${withPoints.length}`);
  L("");
  if (withPoints.length === 0) {
    L(`RESULTADO: sin evidencia. Ninguna de las ${origIds.length - orig.unread.length} originales leídas completas trae la fila 504${orig.unread.length ? `; faltan ${orig.unread.length} sin leer` : ""}.`);
    L("Qué hacer: ampliar --nc-dias; si sigue vacío, la forma sigue sin medir (no se escribe guarda).");
    return;
  }

  // 3. Filas de esas NC.
  const ncRows = await rowsByInvoice(base, token, [...new Set(withPoints.map((p) => p.ncId))]);
  L(`Filas de las NC: lotes releídos ${ncRows.retried} · NC sin lectura completa: ${ncRows.unread.length}${ncRows.unread.length ? ` (ids ${ncRows.unread.join(", ")})` : ""}`);
  L("");

  const verdicts: string[] = [];
  const pointsRowShapes: string[] = [];
  for (const p of withPoints) {
    const oRows = orig.map.get(p.origId) ?? [];
    const nRows = ncRows.map.get(p.ncId) ?? [];
    const oPoints = oRows.filter(isPointsName);
    const oPointsIds = new Set(oPoints.map((r) => relId(r.url)).filter((x): x is string => x !== null));
    const byLink = nRows.filter((r) => oPointsIds.has(relId(r.credited_invoicerow) ?? "\0"));
    const byName = nRows.filter(isPointsName);
    const pointsInNc = [...new Set([...byLink, ...byName])];
    const zeroLine = nRows.some((r) => isZero(r.sum_total) || isZero(r.quantity));
    const noLink = nRows.filter((r) => relId(r.credited_invoicerow) === null).length;
    verdicts.push(zeroLine ? "zero_line" : nRows.length === 0 ? "NC sin filas leídas" : "sin zero_line");
    for (const r of pointsInNc) pointsRowShapes.push(`sum_total ${sign(r.sum_total)} · cantidad ${sign(r.quantity)} · credited_invoicerow ${shapeOf(r.credited_invoicerow)}`);
    L(`NC ${p.ncId} (${str(p.note.invoice_date).slice(0, 10)}, estado ${str(p.note.status)}) → original ${p.origId}`);
    L(`  Original: ${oRows.length} filas, ${oPoints.length} con el 504 (sum_total del 504: ${oPoints.map((r) => sign(r.sum_total)).join(", ")})`);
    L(`  NC: ${nRows.length} filas · fila(s) del 504 en la NC: ${pointsInNc.length} (por enlace ${byLink.length}, por nombre ${byName.length}) · filas sin credited_invoicerow: ${noLink}`);
    for (const r of pointsInNc) L(`    fila 504 de la NC: sum_total ${sign(r.sum_total)} · cantidad ${sign(r.quantity)} · credited_invoicerow ${shapeOf(r.credited_invoicerow)}`);
    L(`  Alguna fila de la NC con importe o cantidad 0 (regla zero_line): ${zeroLine ? "SÍ" : "no"} · filas con importe 0: ${nRows.filter((r) => isZero(r.sum_total)).length} · con cantidad 0: ${nRows.filter((r) => isZero(r.quantity)).length}`);
    L("");
  }

  L("## Resumen");
  L(`  NC sobre factura con 504: ${withPoints.length} · veredicto por NC: ${tally(verdicts)}`);
  L(`  Fila del 504 dentro de la NC: ${pointsRowShapes.length === 0 ? "ninguna NC la trae" : tally(pointsRowShapes)}`);
  // Solo cuenta como evidencia del caso de V6.2 una NC cuya original trae el 504 en $0 exacto (con precio se factura y no es el caso).
  const atZero = withPoints.filter((p) => (orig.map.get(p.origId) ?? []).filter(isPointsName).some((r) => isZero(r.sum_total)));
  L(`  NC sobre original con el 504 en $0 (el caso de V6.2): ${atZero.length} de ${withPoints.length}`);
  if (atZero.length === 0) {
    L("  CONCLUSIÓN: sin evidencia del caso. Las NC halladas acreditan facturas cuyo 504 tiene precio, no $0. Siguen sin medirse; no se escribe guarda.");
    return;
  }
  const zero = verdicts.filter((v) => v === "zero_line").length;
  L(
    zero > 0
      ? `  CONCLUSIÓN: ${zero}/${withPoints.length} NC traen una fila en $0 o cantidad 0 → hoy quedarían bloqueadas por «zero_line». Llevar el caso a Claude: decidir con evidencia (omitir la fila 504 de la NC, igual que en la factura, D-5).`
      : `  CONCLUSIÓN: ninguna de las ${withPoints.length} NC trae fila en $0: «zero_line» no se dispara sobre facturas con el 504. Sin guarda que escribir.`,
  );
}

main()
  .catch((e: unknown) => {
    L(`ERROR: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(() => {
    L(`Llamadas a Provet: ${calls}/${BUDGET}`);
    console.log(out.join("\n"));
  });
