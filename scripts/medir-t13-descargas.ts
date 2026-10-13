/**
 * medir-t13-descargas.ts — medición READ-ONLY para la microtarea 13.9 (Tarea 13,
 * descargas PDF/XML). Responde, con tráfico real de SANDBOX:
 *   1. GET /v1/invoices/{id}/pdf      · 2. GET /v1/invoices/{id}/xml
 *   3. GET /v1/credit-notes/{id}/pdf  · 4. GET /v1/credit-notes/{id}/xml
 * De cada una: código HTTP, Content-Type, forma del cuerpo (JSON con base64,
 * binario crudo u otra), tamaño y tiempo. De ellas depende:
 *   - si (4) responde 200 ⇒ microtarea nueva que quita el 409 `credit_note_xml_unavailable`;
 *   - si (2) no existe     ⇒ microtarea nueva que oculta el botón XML de facturas.
 *
 * NO emite nada ni escribe en Postgres. Solo GET, más `POST /auth` (token).
 * Mide con `fetch` directo (no con `fetchDocumentFile`): éste bloquea el XML de NC
 * y no expone status ni Content-Type.
 *
 * PRIVACIDAD: imprime estructura (claves, tipos, tamaños, firma de bytes), nunca
 * el contenido del documento ni datos del cliente.
 *
 * RATE LIMIT (sandbox 10/min): POST /auth 1 + listados ≤ 2 + descargas 4 = ≤ 7.
 * Sin reintentos salvo un 429 con `Retry-After` ≤ 30 s (una vez).
 *
 * Uso, desde la raíz, con `.env.local` de SANDBOX (lo normal: SIN argumentos):
 *   npx tsx --env-file=.env.local scripts/medir-t13-descargas.ts
 * Opcional, con ids reales (sin corchetes): ... medir-t13-descargas.ts <id-factura> <id-nota-credito>
 * Sin argumentos toma el primer id del listado de facturas y de notas crédito
 * (`GET /v1/invoices?page_size=1`, `GET /v1/credit-notes?page_size=1`). Si no hay
 * NC en sandbox, emita una con el flujo de anulación y vuelva a correrlo.
 * En PowerShell 5 redirija con `| Out-File -Encoding utf8 medicion-t13.txt`.
 *
 * Variables: SIIGO_USERNAME, SIIGO_ACCESS_KEY, SIIGO_PARTNER_ID (+ URL base en .env.example).
 */

import { siigoApiBaseUrl } from "../src/services/siigoConfig";

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_RETRY_AFTER_S = 30;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const log = (s: string) => console.error(s);
const out: string[] = [];
const L = (s = "") => out.push(s);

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

async function rawGet(path: string, headers: Record<string, string>): Promise<Raw> {
  for (let attempt = 0; ; attempt++) {
    requestCount++;
    const t0 = performance.now();
    try {
      const res = await fetch(`${siigoApiBaseUrl()}${path}`, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const retryAfter = Number(res.headers.get("retry-after"));
      if (res.status === 429 && attempt === 0 && Number.isFinite(retryAfter) && retryAfter >= 0 && retryAfter <= MAX_RETRY_AFTER_S) {
        await sleep(retryAfter * 1000);
        continue;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      return { status: res.status, contentType: res.headers.get("content-type") ?? "(ausente)", bytes, ms: Math.round(performance.now() - t0) };
    } catch (err) {
      return { status: 0, contentType: "-", bytes: new Uint8Array(), ms: Math.round(performance.now() - t0), error: err instanceof Error ? err.name : "error" };
    }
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

/** Firma de bytes: %PDF, XML (<?xml / <) o ZIP (PK). */
function signature(b: Uint8Array): string {
  const head = decode(b.slice(0, 8));
  if (head.startsWith("%PDF")) return "PDF";
  if (head.startsWith("PK")) return "ZIP";
  if (head.trimStart().startsWith("<?xml") || head.trimStart().startsWith("<")) return "XML";
  return "desconocida";
}

/** Describe la forma del cuerpo sin imprimir contenido. */
function describeBody(r: Raw): string {
  if (r.bytes.length === 0) return "vacío";
  const json = tryJson(r.bytes);
  if (json === undefined) return `binario/texto crudo (firma ${signature(r.bytes)})`;
  if (!isRec(json)) return `JSON ${Array.isArray(json) ? "array" : typeof json}`;
  const keys = Object.entries(json).map(([k, v]) => `${k}:${v === null ? "null" : typeof v}`);
  const b64 = typeof json.base64 === "string" ? json.base64 : typeof json.file === "string" ? json.file : undefined;
  let inner = "";
  if (b64) {
    try {
      inner = ` · base64 decodifica a ${signature(Uint8Array.from(Buffer.from(b64, "base64")))} (${Buffer.from(b64, "base64").length} B)`;
    } catch {
      inner = " · base64 inválido";
    }
  }
  const errs = !r.status || r.status >= 400 ? errorDetail(json) : "";
  return `JSON {${keys.join(", ")}}${inner}${errs}`;
}

function errorDetail(body: Rec): string {
  const list = body.Errors ?? body.errors;
  const first = Array.isArray(list) && isRec(list[0]) ? list[0] : isRec(list) ? list : body;
  const parts = [first.Code ?? first.code, first.Message ?? first.message].filter((x): x is string => typeof x === "string");
  return parts.length ? ` · ${parts.join(": ").slice(0, 200)}` : "";
}

async function firstId(path: string, headers: Record<string, string>): Promise<string | undefined> {
  const r = await rawGet(path, headers);
  const json = tryJson(r.bytes);
  const results = isRec(json) && Array.isArray(json.results) ? json.results : [];
  const first = results[0];
  const id = isRec(first) ? first.id : undefined;
  if (typeof id !== "string") log(`${path} → HTTP ${r.status}, sin resultados.`);
  return typeof id === "string" ? id : undefined;
}

async function main(): Promise<void> {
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
    throw new Error(`POST /auth respondió HTTP ${authRes.status}; no se pudo obtener el token (¿credenciales de sandbox?).`);
  }
  const headers = { "Partner-Id": partnerId, Authorization: `Bearer ${token}` };

  const [argInvoice, argNote] = process.argv.slice(2);
  for (const arg of [argInvoice, argNote]) {
    if (arg !== undefined && !/^[\w-]{8,}$/.test(arg)) {
      throw new Error(`Argumento inválido «${arg}»: pase ids reales de Siigo o no pase argumentos (los corchetes del uso indican «opcional»).`);
    }
  }
  const invoiceId = argInvoice ?? (await firstId("/v1/invoices?page_size=1", headers));
  const noteId = argNote ?? (await firstId("/v1/credit-notes?page_size=1", headers));

  L("# Medición T13 — descargas Siigo (sandbox)");
  L(`Base: ${siigoApiBaseUrl()}`);
  L(`Factura: ${invoiceId ?? "(ninguna)"} · Nota crédito: ${noteId ?? "(ninguna — emita una en sandbox y repita)"}`);
  L();
  L("| # | Endpoint | HTTP | Content-Type | Tamaño (B) | Tiempo (ms) | Forma del cuerpo |");
  L("|---|----------|------|--------------|-----------:|------------:|------------------|");

  const targets: Array<[string, string | undefined, string, string]> = [
    ["1", invoiceId, "invoices", "pdf"],
    ["2", invoiceId, "invoices", "xml"],
    ["3", noteId, "credit-notes", "pdf"],
    ["4", noteId, "credit-notes", "xml"],
  ];
  for (const [n, id, resource, format] of targets) {
    const endpoint = `/v1/${resource}/{id}/${format}`;
    if (!id) {
      L(`| ${n} | ${endpoint} | - | - | - | - | omitida: sin id |`);
      continue;
    }
    log(`GET ${endpoint}…`);
    const r = await rawGet(`/v1/${resource}/${encodeURIComponent(id)}/${format}`, headers);
    L(`| ${n} | ${endpoint} | ${r.status || "red"} | ${r.contentType} | ${r.bytes.length} | ${r.ms} | ${r.error ? `error: ${r.error}` : describeBody(r)} |`);
  }

  L();
  L(`Peticiones totales: ${requestCount} (límite sandbox: 10/min).`);
  L("Decisión: XML de NC con HTTP 200 ⇒ microtarea que quita el 409; XML de factura 404/4xx ⇒ microtarea que oculta ese botón.");
  console.log(out.join("\n"));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
