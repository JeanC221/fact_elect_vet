/**
 * medir-t13-factura-produccion.ts — medición de SOLO LECTURA contra el Siigo de PRODUCCIÓN, sobre
 * UNA factura real ya aceptada por la DIAN (T13, cierra lo que dejó abierto 13.9; `docs/AUDIT_REPORT.md`).
 *
 * Responde dos preguntas que el sandbox no puede contestar (sus documentos no se timbran):
 *   1. ¿`GET /v1/invoices/{id}/xml` devuelve 200 para una factura aceptada por la DIAN? (decide si el botón XML
 *      de la app se queda o se oculta). Forma del cuerpo, tamaño y tiempo.
 *   2. ¿Qué trae el objeto `mail` y `stamp` de una factura real? (estado del correo: «Enviado», «Sin enviar»,
 *      «Fallo de envío» en la nube de Siigo) — insumo para mostrar el estado del correo en el historial.
 *
 * SOLO GET (más `POST /auth`, el token). No emite, no anula, no envía correos, no escribe en Postgres.
 * Peticiones: 1 `/auth` + 1 búsqueda por nombre + 1 detalle + 1 XML = 4 (límite de producción: 100/min). Sin reintentos.
 *
 * PRIVACIDAD: imprime nombres de claves, tipos, el VALOR de `stamp.status` y `mail.status` (listas cortas de
 * estados), tamaños y la firma de bytes. NUNCA nombre, identificación ni correo del cliente, ni el contenido del XML.
 * `mail.observations` y `stamp.errors` pueden citar direcciones: solo se imprime si existen y su longitud.
 *
 * Uso (PowerShell, desde la raíz), con las credenciales de PRODUCCIÓN en `.env.local` — y bórrelas al terminar:
 *   npx tsx --env-file=.env.local scripts/medir-t13-factura-produccion.ts FV-3-19627 | Out-File -Encoding utf8 medicion-t13-prod.txt
 * El argumento es el nombre del comprobante tal como sale en Siigo Nube (columna «Comprobante»), no el id interno.
 *
 * Variables: SIIGO_USERNAME, SIIGO_ACCESS_KEY, SIIGO_PARTNER_ID, y SIIGO_API_BASE_URL solo si no es
 * `https://api.siigo.com`.
 */

import { siigoApiBaseUrl } from "../src/services/siigoConfig";

const REQUEST_TIMEOUT_MS = 30_000;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const out: string[] = [];
const L = (s = "") => out.push(s);
const log = (s: string) => console.error(s);

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

let requestCount = 0;

interface Raw {
  status: number;
  contentType: string;
  bytes: Uint8Array;
  ms: number;
  error?: string;
}

/** Único punto de salida de red de lecturas: GET, sin reintentos, con plazo. */
async function rawGet(path: string, headers: Record<string, string>): Promise<Raw> {
  requestCount++;
  const t0 = performance.now();
  try {
    const res = await fetch(`${siigoApiBaseUrl()}${path}`, { method: "GET", headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const bytes = new Uint8Array(await res.arrayBuffer());
    return { status: res.status, contentType: res.headers.get("content-type") ?? "(ausente)", bytes, ms: Math.round(performance.now() - t0) };
  } catch (err) {
    return { status: 0, contentType: "-", bytes: new Uint8Array(), ms: Math.round(performance.now() - t0), error: err instanceof Error ? err.name : "error" };
  }
}

const decode = (b: Uint8Array) => new TextDecoder().decode(b);
const tryJson = (b: Uint8Array): unknown => {
  try {
    return JSON.parse(decode(b));
  } catch {
    return undefined;
  }
};

/** Firma de bytes: PDF, XML o ZIP. */
function signature(b: Uint8Array): string {
  const head = decode(b.slice(0, 8)).trimStart();
  if (head.startsWith("%PDF")) return "PDF";
  if (head.startsWith("PK")) return "ZIP";
  if (head.startsWith("<")) return "XML";
  return "desconocida";
}

/** Forma del cuerpo sin contenido: claves y tipos; si es JSON con base64, qué decodifica. */
function describeBody(r: Raw): string {
  if (r.bytes.length === 0) return "vacío";
  const json = tryJson(r.bytes);
  if (json === undefined) return `binario/texto crudo (firma ${signature(r.bytes)})`;
  if (!isRec(json)) return `JSON ${Array.isArray(json) ? "array" : typeof json}`;
  const keys = Object.entries(json).map(([k, v]) => `${k}:${v === null ? "null" : typeof v}`);
  const b64 = typeof json.base64 === "string" ? json.base64 : typeof json.file === "string" ? json.file : undefined;
  let inner = "";
  if (b64) {
    const decoded = Uint8Array.from(Buffer.from(b64, "base64"));
    inner = ` · base64 decodifica a ${signature(decoded)} (${decoded.length} B)`;
  }
  const err = r.status >= 400 ? errorCode(json) : "";
  return `JSON {${keys.join(", ")}}${inner}${err}`;
}

/** Código y mensaje del error de Siigo (no incluyen datos del cliente). */
function errorCode(body: Rec): string {
  const list = body.Errors ?? body.errors;
  const first = Array.isArray(list) && isRec(list[0]) ? list[0] : isRec(list) ? list : body;
  const parts = [first.Code ?? first.code, first.Message ?? first.message].filter((x): x is string => typeof x === "string");
  return parts.length ? ` · ${parts.join(": ").slice(0, 160)}` : "";
}

/** Solo estados cortos conocidos del texto de `status`; cualquier otra cosa se reporta como «texto de N caracteres». */
const safeStatus = (v: unknown): string => {
  if (typeof v !== "string") return v === undefined ? "(ausente)" : `(${typeof v})`;
  return /^[A-Za-z_ -]{1,40}$/.test(v) ? v : `(texto de ${v.length} caracteres)`;
};

/** Describe un objeto anidado (`stamp`, `mail`) sin imprimir datos personales. */
function describeBlock(name: string, value: unknown): void {
  if (!isRec(value)) {
    L(`- \`${name}\`: ${value === undefined ? "(ausente)" : `(${typeof value})`}`);
    return;
  }
  const keys = Object.entries(value).map(([k, v]) => `${k}:${v === null ? "null" : Array.isArray(v) ? "array" : typeof v}`);
  L(`- \`${name}\`: {${keys.join(", ")}}`);
  L(`  - \`${name}.status\` = **${safeStatus(value.status)}**`);
  for (const k of ["observations", "errors", "cufe"]) {
    const v = value[k];
    if (v === undefined) continue;
    const size = typeof v === "string" ? `${v.length} caracteres` : Array.isArray(v) ? `${v.length} elementos` : typeof v;
    L(`  - \`${name}.${k}\`: presente (${size}); contenido NO impreso`);
  }
}

async function main(): Promise<void> {
  const name = process.argv[2];
  if (!name || !/^[A-Za-z0-9]{1,10}(-[A-Za-z0-9]{1,10}){0,3}$/.test(name)) {
    throw new Error("Pase UN nombre de comprobante tal como sale en Siigo Nube, p. ej. FV-3-19627 (no un id interno ni varios).");
  }
  const partnerId = requireEnv("SIIGO_PARTNER_ID");
  requestCount++;
  const authRes = await fetch(`${siigoApiBaseUrl()}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Partner-Id": partnerId },
    body: JSON.stringify({ username: requireEnv("SIIGO_USERNAME"), access_key: requireEnv("SIIGO_ACCESS_KEY") }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const authJson: unknown = await authRes.json().catch(() => null);
  const token = isRec(authJson) ? authJson.access_token : undefined;
  if (authRes.status !== 200 || typeof token !== "string") {
    throw new Error(`POST /auth respondió HTTP ${authRes.status}; no se pudo obtener el token.`);
  }
  const headers = { "Partner-Id": partnerId, Authorization: `Bearer ${token}` };

  L("# Medición T13 — factura real de producción (solo lectura)");
  L(`Base: ${siigoApiBaseUrl()} · comprobante: ${name}`);
  L();

  // 1. Nombre → id interno.
  log(`GET /v1/invoices?name=${name}…`);
  const search = await rawGet(`/v1/invoices?name=${encodeURIComponent(name)}&page_size=2`, headers);
  const found = tryJson(search.bytes);
  const results = isRec(found) && Array.isArray(found.results) ? found.results : [];
  L(`1. Búsqueda por nombre: HTTP ${search.status || "red"} · ${results.length} resultado(s) · ${search.ms} ms`);
  const first = results[0];
  const id = isRec(first) && typeof first.id === "string" ? first.id : undefined;
  if (!id) {
    L("   Sin id: el nombre no coincide con ningún comprobante (revise mayúsculas y guiones) o el usuario no tiene acceso.");
    console.log(out.join("\n"));
    return;
  }
  if (results.length > 1) L("   Aviso: más de un resultado; se usa el primero.");
  L(`   Nombre devuelto = nombre pedido: ${isRec(first) && first.name === name ? "sí" : "no"}`);
  L();

  // 2. Detalle: estados de la DIAN y del correo.
  log("GET /v1/invoices/{id}…");
  const detail = await rawGet(`/v1/invoices/${encodeURIComponent(id)}`, headers);
  const body = tryJson(detail.bytes);
  L(`2. Detalle \`GET /v1/invoices/{id}\`: HTTP ${detail.status || "red"} · ${detail.bytes.length} B · ${detail.ms} ms`);
  if (isRec(body)) {
    describeBlock("stamp", body.stamp);
    describeBlock("mail", body.mail);
    L(`- \`public_url\`: ${typeof body.public_url === "string" ? "presente" : "(ausente)"}`);
  } else {
    L(`   Cuerpo: ${describeBody(detail)}`);
  }
  L();

  // 3. XML de una factura aceptada.
  log("GET /v1/invoices/{id}/xml…");
  const xml = await rawGet(`/v1/invoices/${encodeURIComponent(id)}/xml`, headers);
  L("3. XML `GET /v1/invoices/{id}/xml`");
  L("| HTTP | Content-Type | Tamaño (B) | Tiempo (ms) | Forma del cuerpo |");
  L("|------|--------------|-----------:|------------:|------------------|");
  L(`| ${xml.status || "red"} | ${xml.contentType} | ${xml.bytes.length} | ${xml.ms} | ${xml.error ? `error: ${xml.error}` : describeBody(xml)} |`);
  L();
  L(`Peticiones totales: ${requestCount} (límite de producción: 100/min).`);
  L("Decisión: XML con HTTP 200 ⇒ el botón se queda; 4xx con la factura aceptada ⇒ microtarea que oculta el botón XML.");
  console.log(out.join("\n"));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
