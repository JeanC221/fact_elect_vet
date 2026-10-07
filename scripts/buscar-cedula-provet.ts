/**
 * buscar-cedula-provet.ts — medición READ-ONLY: ¿en qué campo guarda Provet la cédula/NIT del cliente?
 * Contexto: docs/AUDIT_REPORT.md §11 (T9). La app lee `id_number`/`vat_number`
 * (`src/mappers/provetToQueue.ts:49-58`); la medición de 9.1 vio 0/5 con valor en el sandbox,
 * pero el sandbox sí tiene cédulas. Este script lo resuelve sin pedir ids: lee UNA página de clientes.
 *
 * Una sola petición de datos: `GET /client/?page_size=<n>` (más el token). No escribe nada.
 *
 * Imprime, sin valores personales:
 *   - por cada campo de texto/número del cliente: cuántos traen valor y cuántos «parecen un documento»
 *     (5–15 dígitos tras quitar puntos, espacios y guiones);
 *   - para `id_number`/`vat_number`: forma de lo escrito (con puntos, guion, letras, espacios; longitudes);
 *   - los ids numéricos de Provet (no son datos personales) de hasta 10 clientes con `id_number` y de
 *     hasta 10 sin él, para reusarlos con `medir-t9.ts --provet-client=<id>`.
 *
 * Uso, desde la raíz del repo, con las credenciales del Provet a medir (sandbox o producción):
 *   npx tsx --env-file=.env.local scripts/buscar-cedula-provet.ts [--page-size=50] > cedula-provet.txt
 * Variables: PROVET_BASE_URL, PROVET_TOKEN_URL, PROVET_CLIENT_ID, PROVET_CLIENT_SECRET.
 *
 * Sin alias `@/` ni imports de `src/` (convención de `medir-t9.ts`). Progreso por stderr, informe por stdout.
 */

const REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const ID_SAMPLE = 10;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

const scalarText = (v: unknown): string | null =>
  typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : null;

/** 5–15 dígitos tras quitar puntos, espacios y guiones: forma de cédula/NIT (también de un teléfono). */
export const looksLikeDocument = (s: string): boolean => /^\d{5,15}$/.test(s.replace(/[.\s-]/g, ""));

/** Forma de lo escrito, sin el valor. */
export function shapeOf(s: string): string[] {
  const tags: string[] = [];
  if (s.includes(".")) tags.push("puntos");
  if (s.includes("-")) tags.push("guion");
  if (/\s/.test(s)) tags.push("espacios");
  if (/[a-z]/i.test(s)) tags.push("letras");
  if (tags.length === 0) tags.push("solo dígitos");
  return tags;
}

export function describeClients(status: number, json: unknown): string[] {
  const out: string[] = [`### GET /client/: HTTP ${status}`];
  const rows = (isRec(json) && Array.isArray(json.results) ? json.results : Array.isArray(json) ? json : []).filter(isRec);
  const total = isRec(json) && typeof json.count === "number" ? ` de ${json.count} en total` : "";
  out.push(`Clientes leídos: ${rows.length}${total}`, "");
  if (rows.length === 0) return out;

  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))].sort();
  out.push("Campo                          con valor   parece documento");
  for (const k of keys) {
    const vals = rows.map((r) => scalarText(r[k])).filter((v): v is string => v !== null && v !== "");
    if (vals.length === 0 && !rows.some((r) => typeof r[k] === "string" || typeof r[k] === "number")) continue;
    const docs = vals.filter(looksLikeDocument).length;
    out.push(`  ${k.padEnd(28)} ${String(vals.length).padStart(4)}/${rows.length}   ${docs > 0 ? `${docs}/${rows.length}` : "—"}`);
  }
  out.push("");

  for (const f of ["id_number", "vat_number"]) {
    const vals = rows.map((r) => scalarText(r[f])).filter((v): v is string => !!v);
    out.push(`${f}: ${vals.length}/${rows.length} con valor`);
    if (vals.length === 0) continue;
    const tagCount = new Map<string, number>();
    for (const v of vals) for (const t of shapeOf(v)) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
    out.push(`  forma: ${[...tagCount].map(([t, n]) => `${t} ${n}`).join(" · ")}`);
    const lens = new Map<number, number>();
    for (const v of vals) lens.set(v.length, (lens.get(v.length) ?? 0) + 1);
    out.push(`  longitudes: ${[...lens].sort((a, b) => a[0] - b[0]).map(([l, n]) => `${l}→${n}`).join(" · ")}`);
  }
  out.push("");

  const idOf = (r: Rec) => (typeof r.id === "number" ? String(r.id) : null);
  const withId = rows.filter((r) => !!scalarText(r.id_number)).map(idOf).filter(Boolean).slice(0, ID_SAMPLE);
  const without = rows.filter((r) => !scalarText(r.id_number)).map(idOf).filter(Boolean).slice(0, ID_SAMPLE);
  out.push(`Ids de Provet CON id_number (hasta ${ID_SAMPLE}): ${withId.join(", ") || "ninguno"}`);
  out.push(`Ids de Provet SIN id_number (hasta ${ID_SAMPLE}): ${without.join(", ") || "ninguno"}`);
  out.push("", "Nota: «parece documento» también cuenta teléfonos (10 dígitos); mire el nombre del campo.");
  return out;
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}; no se hizo ninguna petición. Use --env-file=.env.local.`);
  return v;
}

async function getJson(url: string, init: RequestInit): Promise<{ status: number; json: unknown }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* cuerpo no JSON: el informe lo dirá por el status */
  }
  return { status: res.status, json };
}

async function main(): Promise<void> {
  const arg = process.argv.slice(2).find((a) => a.startsWith("--page-size="))?.split("=")[1];
  const pageSize = arg === undefined ? DEFAULT_PAGE_SIZE : Number(arg);
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) throw new Error(`--page-size debe ser un entero de 1 a ${MAX_PAGE_SIZE}.`);
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const tokenUrl = requireEnv("PROVET_TOKEN_URL");
  const clientId = requireEnv("PROVET_CLIENT_ID");
  const clientSecret = requireEnv("PROVET_CLIENT_SECRET");

  console.error("Autenticando contra Provet...");
  const tok = await getJson(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret }).toString(),
  });
  const token = isRec(tok.json) ? tok.json.access_token : undefined;
  if (tok.status !== 200 || typeof token !== "string") throw new Error(`Auth de Provet falló (HTTP ${tok.status}).`);

  console.error("GET /client/...");
  const r = await getJson(`${base}/client/?page_size=${pageSize}`, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` } });
  const out = [
    "=".repeat(78),
    `T9 — ¿dónde está la cédula en Provet? (solo lectura) · ${new Date().toISOString()}`,
    `Provet: ${new URL(base).host}`,
    "=".repeat(78),
    "",
    ...describeClients(r.status, r.json),
    "",
    "Peticiones HTTP: 2 (token + 1 página)",
    "=".repeat(78),
  ];
  console.log(out.join("\n"));
}

// `main` no corre bajo Vitest (convención de `medir-t9.ts`).
if (!process.env.VITEST) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
