/**
 * medir-h1.ts — medición READ-ONLY para H-1 (rediseño del fetch de Provet).
 *
 * NO emite nada, NO escribe en Postgres, NO llama a Siigo. Solo hace GET
 * contra Provet Cloud y escribe un informe en stdout.
 *
 * Responde las dos preguntas que `docs/PROJECT_STATE.md` (fila H-1) y
 * `docs/apis/EVIDENCIA_APIS.md §2.9` dejan pendientes y que el diseño necesita antes de
 * tocar `provetApi.ts`:
 *
 *   Q1. ¿Cuántos ids caben en un `invoice__in=` antes de reventar (límite de
 *       longitud de URL, o un límite propio del servidor)? "El tamaño del
 *       lote se mide, no se elige" — docs/apis/EVIDENCIA_APIS.md §2.9.
 *   Q2. `/consultationitem/` acepta `type_code` como parámetro — ¿lo respeta
 *       de verdad (narrows server-side) o es "aceptado e ignorado", el mismo
 *       patrón medido para `consultation=` en el mismo endpoint?
 *       (docs/apis/API_PROVET_CLOUD_GUIAS.md §3.3, docs/apis/EVIDENCIA_APIS.md §2.9 "matizada")
 *
 * Q1 crece el batch con ids REALES del tenant, repetidos si hace falta para
 * alcanzar longitudes grandes — duplicar un id no cambia si el servidor
 * acepta o rechaza la URL, que es lo único que esta pregunta mide. Se detiene
 * en el primer status != 200 o al pasar un techo de seguridad de 8000
 * caracteres de querystring.
 *
 * Presupuesto de rate limit (EVIDENCIA §2.4/§2.10): peso =
 * ceil(page_size_pedido / 50), ventana de 60s, 60 peticiones/min por
 * endpoint. Este script pide siempre page_size=50 (peso 1) salvo el fetch
 * inicial de ids, así que el barrido de Q1 (hasta ~12 llamadas) no se acerca
 * al límite. La barra final de la ruta es obligatoria (`/invoice/`, no
 * `/invoice`: sin ella, 301).
 *
 * Uso, desde la raíz del repo, con `.env.local` ya relleno:
 *   npx tsx --env-file=.env.local scripts/medir-h1.ts
 *
 * Variables que necesita (las mismas de la app, ya en `.env.example`):
 *   PROVET_BASE_URL, PROVET_TOKEN_URL, PROVET_CLIENT_ID, PROVET_CLIENT_SECRET
 *
 * Ninguna credencial se imprime ni se persiste.
 */

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

function extractId(ref: unknown): string | null {
  if (typeof ref === "number") return String(ref);
  if (typeof ref !== "string" || ref.length === 0) return null;
  const parts = ref.split("/").filter(Boolean);
  const last = parts[parts.length - 1];
  return last && /^\d+$/.test(last) ? last : null;
}

async function getToken(): Promise<string> {
  const res = await fetch(requireEnv("PROVET_TOKEN_URL"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: requireEnv("PROVET_CLIENT_ID"),
      client_secret: requireEnv("PROVET_CLIENT_SECRET"),
    }),
  });
  if (!res.ok) throw new Error(`Auth de Provet falló (HTTP ${res.status}).`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("La respuesta de auth no trae access_token.");
  return data.access_token;
}

interface GetResult {
  status: number;
  elapsedMs: number;
  count: number | null;
  urlLength: number;
}

async function timedGet(url: string, token: string): Promise<GetResult> {
  const start = Date.now();
  const res = await fetch(url, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
  });
  const elapsedMs = Date.now() - start;
  let count: number | null = null;
  if (res.ok) {
    try {
      const json = (await res.json()) as { results?: unknown[] };
      count = Array.isArray(json.results) ? json.results.length : null;
    } catch {
      count = null;
    }
  }
  return { status: res.status, elapsedMs, count, urlLength: url.length };
}

/** Fetch one page of ids from a collection — enough to build the Q1 batches. */
async function fetchIds(path: string, token: string, pageSize: number): Promise<string[]> {
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const url = `${base}${path}?page=1&page_size=${pageSize}`;
  const res = await fetch(url, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`GET ${path} falló (HTTP ${res.status}).`);
  const json = (await res.json()) as { results?: Record<string, unknown>[] };
  const ids: string[] = [];
  for (const item of json.results ?? []) {
    const id = extractId(item.url) ?? extractId(item.id);
    if (id) ids.push(id);
  }
  return ids;
}

/** Repeats `ids` cyclically until it has `count` entries. Duplicates are fine for Q1. */
function padTo(ids: string[], count: number): string[] {
  if (ids.length === 0) throw new Error("No hay ids reales para construir el batch — el tenant no tiene invoices.");
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(ids[i % ids.length]);
  return out;
}

const URL_SAFETY_CEILING = 8000;
const BATCH_SIZES = [10, 50, 100, 200, 500, 1000, 2000, 4000, 8000];

async function main(): Promise<void> {
  const L = (s = "") => console.log(s);
  console.error("Autenticando contra Provet...");
  const token = await getToken();
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");

  L("=".repeat(78));
  L(`H-1 — medición del tamaño de lote de invoice__in · ${new Date().toISOString()}`);
  L("=".repeat(78));

  // ---- Q1: tamaño de lote de invoice__in ----------------------------------
  console.error("Trayendo ids reales de /invoice/ para construir los lotes...");
  const invoiceIds = await fetchIds("/invoice/", token, 50);
  L("");
  L("## Q1 — ¿cuántos ids caben en invoice__in?");
  L("");
  L(`ids reales disponibles en la primera página: ${invoiceIds.length} (se repiten cíclicamente para lotes más grandes — un id duplicado no cambia si el servidor acepta o rechaza la URL)`);
  L("");
  L("| tamaño de lote | longitud de URL | HTTP | filas | tiempo (ms) |");
  L("|---|---|---|---|---|");
  let lastOk = 0;
  let firstFailure: number | null = null;
  for (const size of BATCH_SIZES) {
    const batch = padTo(invoiceIds, size).join(",");
    const url = `${base}/invoicerow/?page=1&page_size=50&invoice__in=${encodeURIComponent(batch)}`;
    if (url.length > URL_SAFETY_CEILING) {
      L(`| ${size} | ${url.length} | (no probado — pasa el techo de seguridad de ${URL_SAFETY_CEILING} caracteres) | — | — |`);
      break;
    }
    const result = await timedGet(url, token);
    L(`| ${size} | ${result.urlLength} | ${result.status} | ${result.count ?? "—"} | ${result.elapsedMs} |`);
    if (result.status === 200) {
      lastOk = size;
    } else if (firstFailure === null) {
      firstFailure = size;
      L("");
      L(`**Veredicto Q1:** el lote falla en ${size} ids. El último tamaño confirmado OK fue **${lastOk}**.`);
      L(`Diseñar el loteo de \`invoice__in\` con un techo seguro por debajo de ${lastOk} ids por llamada.`);
      break;
    }
  }
  if (firstFailure === null) {
    L("");
    L(`**Veredicto Q1:** los ${BATCH_SIZES.join(", ")} probados devolvieron 200. No se encontró el techo dentro`);
    L(`del rango probado — si el tenant real tiene más facturas que el mayor lote aquí probado, ampliar`);
    L(`\`BATCH_SIZES\` y repetir antes de fijar un tamaño de lote en el diseño.`);
  }

  // ---- Q2: ¿type_code en /consultationitem/ narrows server-side? ----------
  L("");
  L("## Q2 — ¿type_code en /consultationitem/ filtra de verdad, o es aceptado e ignorado?");
  L("");
  console.error("Comparando /consultationitem/ sin filtro vs por cada type_code...");
  const fullUrl = `${base}/consultationitem/?page=1&page_size=1`;
  const fullRes = await fetch(fullUrl, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` } });
  if (!fullRes.ok) throw new Error(`GET /consultationitem/ falló (HTTP ${fullRes.status}).`);
  const fullJson = (await fullRes.json()) as { count?: number };
  const fullCount = fullJson.count ?? null;
  L(`Total sin filtro (\`count\` de la respuesta paginada): **${fullCount ?? "no reportado"}**`);
  L("");
  L("| type_code | significado | count reportado | Σ manual esperable |");
  L("|---|---|---|---|");
  const TYPE_CODES: Record<number, string> = {
    1: "procedimiento", 2: "medicina", 3: "insumo", 4: "alimento", 5: "análisis", 6: "panel",
  };
  let sumByType = 0;
  for (const [code, label] of Object.entries(TYPE_CODES)) {
    const url = `${base}/consultationitem/?page=1&page_size=1&type_code=${code}`;
    const res = await fetch(url, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      L(`| ${code} | ${label} | HTTP ${res.status} | — |`);
      continue;
    }
    const json = (await res.json()) as { count?: number };
    const c = json.count ?? null;
    if (c !== null) sumByType += c;
    L(`| ${code} | ${label} | ${c ?? "no reportado"} | — |`);
  }
  L("");
  if (fullCount !== null && sumByType > 0) {
    const matches = sumByType === fullCount;
    L(`**Veredicto Q2:** Σ(count por type_code) = **${sumByType}** vs total sin filtro = **${fullCount}**.`);
    L(
      matches
        ? "**Coinciden — `type_code` SÍ filtra server-side.** Es un camino real para acotar el fetch, no solo `modified__gte` del padre."
        : "**NO coinciden.** O `type_code` no filtra de verdad (mismo patrón que `consultation=`, \"aceptado e ignorado\"), o hay items sin `type_code` reconocido, o `count` no es fiable en este endpoint. No asumir cuál sin inspeccionar filas crudas.",
    );
  } else {
    L("**Veredicto Q2:** no se pudo comparar — algún `count` no vino en la respuesta. Revisar filas crudas a mano.");
  }

  L("");
  L("=".repeat(78));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

// Fuerza a TypeScript a tratar este archivo como módulo (no como script
// global): sin esto, sus declaraciones de nivel superior (extractId,
// getToken, main, ...) colisionan con las de scripts/medir-c18.ts, que
// declara los mismos nombres sin exportar nada.
export {};
