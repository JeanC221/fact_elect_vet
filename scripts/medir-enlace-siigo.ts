/**
 * medir-enlace-siigo.ts — medición READ-ONLY para el Plan O · O8 (docs/PLAN_OPERACION_PRODUCCION.md §1.1).
 * Pregunta: ¿la API de Siigo devuelve, en algún campo de una factura, el número interno que Siigo Nube usa en su
 * dirección (`#/invoice/843/1147699`)? Si sí, la app puede armar el enlace «Abrir en Siigo Nube».
 *
 * Solo GET (más `POST /auth` para el token). Hasta 3 peticiones. NO escribe nada, NO llama a Provet.
 * PRIVACIDAD: imprime solo la RUTA de los campos donde aparece el número (p. ej. `metadata.x`), nunca valores de
 * texto, nombres, documentos ni correos. Aun así, revise la salida antes de pegarla.
 *
 * Uso, desde la raíz del repo, con `.env.local` con credenciales de PRODUCCIÓN (solo lectura):
 *   npx tsx --env-file=.env.local scripts/medir-enlace-siigo.ts --fv=FV-3-20770 --nube=1147699 --tipo=843
 * `--nube`: el número final del enlace de la factura en Siigo Nube. `--tipo`: el número del medio (opcional).
 */

import { siigoApiBaseUrl } from "../src/services/siigoConfig";

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const DOCUMENT_NAME = /^[A-Za-z]{1,5}-\d{1,5}-\d{1,10}$/;
let requests = 0;

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

async function http(method: "GET" | "POST", path: string, headers: Record<string, string>, body?: unknown): Promise<{ status: number; json: unknown }> {
  if (method !== "GET" && path !== "/auth") throw new Error(`Bloqueado: ${method} ${path} no es de solo lectura.`);
  if (requests >= 3) throw new Error("Presupuesto de 3 peticiones agotado.");
  requests++;
  const res = await fetch(`${siigoApiBaseUrl()}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  let json: unknown = null;
  try { json = await res.json(); } catch { /* no JSON */ }
  return { status: res.status, json };
}

/** Rutas donde el valor (número o texto) contiene `needle`. Solo se devuelve la ruta, no el valor. */
function findPaths(value: unknown, needle: string, path = "", into: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => findPaths(v, needle, `${path}[]`, into));
  else if (isRec(value)) for (const [k, v] of Object.entries(value)) findPaths(v, needle, path ? `${path}.${k}` : k, into);
  else if ((typeof value === "number" || typeof value === "string") && String(value).includes(needle)) into.push(path);
  return into;
}

async function main() {
  const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3).trim() ?? "";
  const fv = arg("fv"); const nube = arg("nube"); const tipo = arg("tipo");
  if (!DOCUMENT_NAME.test(fv) || !/^\d+$/.test(nube)) throw new Error("Uso: --fv=FV-3-20770 --nube=1147699 [--tipo=843]");
  const partnerId = requireEnv("SIIGO_PARTNER_ID");
  const auth = await http("POST", "/auth", { "Partner-Id": partnerId }, { username: requireEnv("SIIGO_USERNAME"), access_key: requireEnv("SIIGO_ACCESS_KEY") });
  const token = isRec(auth.json) && typeof auth.json.access_token === "string" ? auth.json.access_token : null;
  if (auth.status !== 200 || !token) throw new Error(`POST /auth respondió HTTP ${auth.status}; no se pudo obtener el token.`);
  const h = { "Partner-Id": partnerId, Authorization: `Bearer ${token}` };

  const list = await http("GET", `/v1/invoices?name=${encodeURIComponent(fv)}`, h);
  const first = isRec(list.json) && Array.isArray(list.json.results) ? list.json.results.find(isRec) : undefined;
  console.log(`Listado: HTTP ${list.status}, resultados: ${isRec(list.json) && Array.isArray(list.json.results) ? list.json.results.length : "n/d"}`);
  if (!first) throw new Error("Siigo no devolvió la factura; revise el nombre.");
  const id = typeof first.id === "string" ? first.id : null;
  const detail = id ? await http("GET", `/v1/invoices/${encodeURIComponent(id)}`, h) : null;

  const targets = [["número de la factura en Nube", nube], ...(tipo ? [["número del medio del enlace", tipo]] : [])] as const;
  for (const [label, needle] of targets) {
    console.log(`\n${label} (${needle}):`);
    for (const [src, json] of [["listado", list.json], ["detalle", detail?.json ?? null]] as const) {
      const paths = findPaths(json, needle);
      console.log(`  ${src}: ${paths.length ? paths.join(", ") : "NO aparece"}`);
    }
  }
  console.log(`\nPeticiones: ${requests}. Tipo de `+"`id`"+` de la API: ${id ? (/^[0-9a-f-]{30,}$/i.test(id) ? "UUID" : /^\d+$/.test(id) ? "numérico" : "otro") : "n/d"}.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
