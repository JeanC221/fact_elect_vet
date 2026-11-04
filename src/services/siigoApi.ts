import { z } from "zod";
import { siigoErrorSchema, siigoInvoicePayloadSchema, siigoInvoiceResponseSchema } from "@/schemas/siigo";
import type { SiigoInvoicePayload, SiigoInvoiceResponse } from "@/schemas/siigo";
import {
  siigoCreditNoteResponseSchema, siigoCreditNoteSchema, siigoMirroredCreditNoteSchema,
  type SiigoCreditNotePayload, type SiigoCreditNoteResponse,
} from "@/mappers/creditNote";
import { fetchWithTimeout, HttpTimeoutError, isTimeoutError, type Deadline } from "@/services/httpTimeout";
import { siigoApiBaseUrl } from "@/services/siigoConfig";
import { rateLimitWaitMs } from "@/services/siigoRateLimit";

/** Custom error class wrapping Siigo/DIAN error responses. */
export class SiigoApiError extends Error {
  constructor(public code: string, message: string, public status?: number, public retryAfter?: string) {
    super(message);
    this.name = "SiigoApiError";
  }
}

/**
 * Audit 2026-11-04 (F-03) — Siigo answered 2xx to a POST, so the document WAS
 * created, but its body could not be read: it timed out while streaming
 * (`code: "request_timeout"`, kept so the routes' deadline branches still see
 * it) or failed JSON/the response schema (`code: "response_unreadable"`).
 * Status-less on purpose, like every ambiguous failure: no `provablyCreatedNothing`
 * reads it as a refusal. Unlike them it is NOT ambiguous about existence — a
 * route must never re-send or release on it, even when the listing does not
 * show the document yet (that is lag, not absence). The message carries
 * «SÍ existe» for the reconciler's document-seen guard (`DOCUMENT_SEEN`).
 */
export class SiigoResponseUnreadableError extends SiigoApiError {
  constructor(
    code: "request_timeout" | "response_unreadable",
    path: string,
    readonly documentId: string | null,
  ) {
    const what = path.includes("credit-notes") ? "la nota crédito" : "la factura";
    super(
      code,
      `Siigo confirmó la creación (HTTP 2xx) pero ${code === "request_timeout" ? "no terminó de enviar" : "devolvió en un formato inesperado"} ` +
        `la respuesta: ${what} SÍ existe en Siigo${documentId ? ` (id ${documentId})` : ""}. NO la reemita; verifíquela en Siigo Nube.`,
    );
    this.name = "SiigoResponseUnreadableError";
  }
}

/** The `id` of a 2xx body the response schema refused, when it is still readable. */
function documentIdOf(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null) return null;
  const id = (raw as Record<string, unknown>).id;
  return typeof id === "string" && id.trim().length > 0 ? id.trim() : null;
}

export { siigoApiBaseUrl };

/** Unique idempotency key (alphanumeric, max 30 chars) — prevents duplicate documents per Siigo spec. */
export function generateIdempotencyKey(): string {
  return crypto.randomUUID().replace(/-/g, "").substring(0, 30);
}

/** Runtime validation for mandatory Siigo headers (defense-in-depth for non-UI callers). */
export const partnerIdHeaderSchema = z.string().trim().min(3, "Partner-Id requiere 3-100 caracteres").max(100).regex(/^[A-Za-z0-9]+$/, "Partner-Id inválido: solo caracteres alfanuméricos, sin guiones ni espacios.");
/**
 * Strictly alphanumeric. Siigo's Idempotencia page requires "alfanumérico, sin
 * caracteres especiales, sin espacios en blanco, máximo 30 caracteres", and the
 * `invalid_idempotency-key` error repeats "sin caracteres especiales" (while
 * stating 32 — the docs contradict each other on length, so 30 is kept as the
 * conservative bound). A hyphen is a special character under both readings.
 *
 * This matters because the key is not always generated here: `POST /api/invoices`
 * and `POST /api/credit-notes` accept a client-supplied `X-Idempotency-Key`
 * header. Rejecting it locally costs nothing; letting it reach Siigo burns the
 * key, and a Siigo 5xx consumes it permanently.
 */
export const idempotencyKeyHeaderSchema = z.string().trim().min(1, "Idempotency-Key requerido").max(30, "Idempotency-Key max 30 caracteres").regex(/^[A-Za-z0-9]+$/, "Idempotency-Key inválido: solo caracteres alfanuméricos, sin guiones ni espacios.");

/** HTTP status → fallback error code when the body is not a standard Siigo error. */
const STATUS_ERROR_CODES: Record<number, string> = {
  429: "requests_limit",
  503: "service_unavailable",
};

/** Extracted error info from Siigo's alternate error shapes (Errors[] array, plain string). */
interface ExtractedSiigoError {
  code: string | null;
  message: string;
}

function extractSiigoError(body: unknown): ExtractedSiigoError | null {
  if (typeof body === "string" && body.trim().length > 0) return { code: null, message: body.trim() };
  if (body && typeof body === "object") {
    const obj = body as Record<string, unknown>;
    if (Array.isArray(obj.Errors) && obj.Errors.length > 0) {
      const first = obj.Errors[0];
      const firstCode = first && typeof first === "object" ? (first as Record<string, unknown>).Code : undefined;
      const message = obj.Errors.map((e) => {
        if (e && typeof e === "object") {
          const err = e as Record<string, unknown>;
          return [err.Code, err.Message].filter(Boolean).join(": ");
        }
        return String(e);
      }).join(" | ");
      return { code: typeof firstCode === "string" ? firstCode : null, message };
    }
    if (typeof obj.message === "string") return { code: null, message: obj.message };
  }
  return null;
}

/**
 * Build a SiigoApiError from a failed HTTP response. Always surfaces Siigo's
 * raw code + message when present. Tries the legacy flat {code,message}
 * shape first (some Siigo endpoints and most of this file's tests use it),
 * then falls back to Siigo's documented real error envelope
 * {Status, Errors:[{Code,Message}]}. Exported so siigoCatalogs.ts (and any
 * other caller hitting Siigo directly) shares one error-parsing
 * implementation instead of a second one that only understands the flat shape.
 */
export async function toSiigoError(res: Response): Promise<SiigoApiError> {
  const fallback = STATUS_ERROR_CODES[res.status] ?? "default";
  const retryAfter = res.headers?.get?.("Retry-After") ?? undefined;
  let rawBody: unknown;
  try {
    rawBody = await res.json();
  } catch {
    return new SiigoApiError(fallback, `Siigo request failed with HTTP ${res.status}.`, res.status, retryAfter);
  }
  const parsed = siigoErrorSchema.safeParse(rawBody);
  if (parsed.success) {
    return new SiigoApiError(parsed.data.code, parsed.data.message, res.status, retryAfter);
  }
  const extracted = extractSiigoError(rawBody);
  if (extracted) {
    return new SiigoApiError(extracted.code ?? fallback, extracted.message, res.status, retryAfter);
  }
  return new SiigoApiError(
    fallback,
    `Siigo request failed with HTTP ${res.status}. Body: ${JSON.stringify(rawBody).slice(0, 300)}`,
    res.status,
    retryAfter,
  );
}

export const SIIGO_POST_TIMEOUT_MS = 120_000;

async function postToSiigo<B, R>(
  path: string, body: B, bodySchema: z.ZodType<B>, responseSchema: z.ZodType<R, z.ZodTypeDef, unknown>,
  accessToken: string, partnerId: string, idempotencyKey: string,
  timeoutMs: number = SIIGO_POST_TIMEOUT_MS,
): Promise<R> {
  const validBody = bodySchema.parse(body);
  const validPartnerId = partnerIdHeaderSchema.parse(partnerId);
  const validIdempotencyKey = idempotencyKeyHeaderSchema.parse(idempotencyKey);
  console.info(`[Siigo] payload validated against official contract before POST ${path}`);
  const url = `${siigoApiBaseUrl()}${path}`;
  let res: Response;
  try {
    res = await fetchWithTimeout(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Partner-Id": validPartnerId,
        "Idempotency-Key": validIdempotencyKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(validBody),
    }, timeoutMs);
  } catch (err) {
    if (err instanceof HttpTimeoutError) {
      throw new SiigoApiError(
        "request_timeout",
        `Siigo no respondió en ${Math.ceil(timeoutMs / 1000)}s. El documento puede haberse creado igualmente — revise el historial antes de reintentar.`,
      );
    }
    throw new SiigoApiError("service_unavailable", "Network failure while reaching the Siigo API.");
  }
  if (!res.ok) throw await toSiigoError(res);
  // The timeout signal stays armed while the body streams. From here on Siigo
  // has already answered 2xx: whatever goes wrong reading the body, the
  // document exists (F-03) — never a raw DOMException, SyntaxError or ZodError.
  let raw: unknown;
  try {
    raw = await res.json();
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new SiigoResponseUnreadableError(timedOut ? "request_timeout" : "response_unreadable", path, null);
  }
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success) {
    console.error(`[Siigo] respuesta 2xx de POST ${path} fuera del esquema:`, parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | "));
    throw new SiigoResponseUnreadableError("response_unreadable", path, documentIdOf(raw));
  }
  return parsed.data;
}

/**
 * `timeoutMs` lets a caller with a request deadline (POST /api/invoices, task
 * 1.5) shrink the POST below its own 120 s ceiling. A timeout is thrown without
 * an HTTP status, so callers keep reading it as ambiguous — never as "nothing
 * was created".
 */
export function submitInvoice(
  payload: SiigoInvoicePayload, accessToken: string, partnerId: string,
  idempotencyKey: string = generateIdempotencyKey(), timeoutMs: number = SIIGO_POST_TIMEOUT_MS,
): Promise<SiigoInvoiceResponse> {
  return postToSiigo("/v1/invoices", payload, siigoInvoicePayloadSchema, siigoInvoiceResponseSchema, accessToken, partnerId, idempotencyKey, timeoutMs);
}

/** `timeoutMs`: same contract as `submitInvoice` (task 1.6 — credit-note routes pass their request deadline). */
export function submitCreditNote(
  payload: SiigoCreditNotePayload, accessToken: string, partnerId: string,
  idempotencyKey: string = generateIdempotencyKey(), timeoutMs: number = SIIGO_POST_TIMEOUT_MS,
): Promise<SiigoCreditNoteResponse> {
  return postToSiigo("/v1/credit-notes", payload, siigoCreditNoteSchema, siigoCreditNoteResponseSchema, accessToken, partnerId, idempotencyKey, timeoutMs);
}

/**
 * Task 12.4 — the full-annulment credit note built server-side from the
 * stamped invoice (`creditNoteFromSiigoInvoice`). Validated against
 * `siigoMirroredCreditNoteSchema`: the mirror's net `price` + tax-id lines
 * cannot satisfy the client-payload cuadre refine, and the mapper already
 * proved the cuadre against the invoice. Same transport contract as
 * `submitCreditNote`.
 */
export function submitMirroredCreditNote(
  payload: SiigoCreditNotePayload, accessToken: string, partnerId: string,
  idempotencyKey: string = generateIdempotencyKey(), timeoutMs: number = SIIGO_POST_TIMEOUT_MS,
): Promise<SiigoCreditNoteResponse> {
  return postToSiigo("/v1/credit-notes", payload, siigoMirroredCreditNoteSchema, siigoCreditNoteResponseSchema, accessToken, partnerId, idempotencyKey, timeoutMs);
}

export interface RateLimitWaitOptions {
  /** Key of the first POST; every retry after a wait gets a new one. */
  idempotencyKey: string;
  /** Timeout of the first POST (already clamped by the caller). */
  timeoutMs: number;
  deadline: Deadline;
  /** Shared by every POST of the request: at most `RATE_LIMIT_MAX_ATTEMPTS` waits in total. */
  waits: { count: number };
  /** Shortest POST worth sending after a wait; below it the 429 stands. */
  minPostTimeoutMs: number;
  /** Time that must stay free after each POST (sleep + reconciliation); 0 for a route that does not reconcile. */
  afterPostReserveMs: () => number;
  /** Log prefix, e.g. `[invoices] FEV:… `. */
  logLabel: string;
  /** The route's own release rule: only a 429 it also reads as "nothing created" is retried. */
  provablyCreatedNothing: (err: unknown) => boolean;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Task 10.7 (§12.2-C), generalized in 10.24 — a Siigo POST (`submit`) with a
 * bounded wait on Siigo's 429 (`requests_limit`). Each wait happens only if a
 * short POST plus the caller's after-POST reserve still fit afterwards.
 *
 * Inherited assumption, not measured (§1B): a 429 creates nothing — the same
 * rule the caller's `provablyCreatedNothing` applies (passed in, so retry and
 * release cannot drift), which is also why the final 429 releases the claim.
 * Whether Siigo records the Idempotency-Key on a 429 is unknown, so each retry
 * gets a NEW key. If the assumption fails, the invoice (marker) and the full
 * annulment (one credit note per invoice) reconcile the duplicate; the partial
 * credit note does not reconcile, so a duplicate there goes undetected.
 */
export async function submitWithRateLimitWait<R>(
  submit: (idempotencyKey: string, timeoutMs: number) => Promise<R>,
  opts: RateLimitWaitOptions,
): Promise<R> {
  const { deadline, waits, minPostTimeoutMs, afterPostReserveMs } = opts;
  let key = opts.idempotencyKey;
  let timeout = opts.timeoutMs;
  for (;;) {
    try {
      return await submit(key, timeout);
    } catch (err) {
      // Only a 429 the release rule also reads as "nothing created" is retried.
      if (!(err instanceof SiigoApiError) || err.status !== 429 || !opts.provablyCreatedNothing(err)) throw err;
      const waitMs = rateLimitWaitMs({
        attempt: waits.count,
        retryAfter: err.retryAfter,
        remainingMs: deadline.remainingMs(),
        reserveMs: minPostTimeoutMs + afterPostReserveMs(),
      });
      if (waitMs === null) throw err;
      waits.count += 1;
      console.warn(`${opts.logLabel}Siigo 429; espera ${waitMs} ms y reintento ${waits.count} con clave nueva.`);
      await sleep(waitMs);
      // A late timer can eat into the reserve: below the minimum POST, the 429 stands.
      timeout = Math.min(SIIGO_POST_TIMEOUT_MS, deadline.remainingMs() - afterPostReserveMs());
      if (timeout < minPostTimeoutMs) throw err;
      key = generateIdempotencyKey();
    }
  }
}

/** Siigo file-download shape: base64-encoded document. */
const siigoFileResponseSchema = z.object({ id: z.string().trim().min(1), base64: z.string().min(1) });

/** Decode a base64 payload into a Blob. */
function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

/** Document kinds that have a downloadable representation (`invoices.document_kind`). */
export type SiigoDocumentKind = "invoice" | "credit_note" | "partial_credit_note";

export type SiigoFileFormat = "pdf" | "xml";

/** Budget of one download: covers the request AND reading the body. */
export const SIIGO_DOWNLOAD_TIMEOUT_MS = 30_000;

const MIME: Record<SiigoFileFormat, string> = { pdf: "application/pdf", xml: "application/xml" };

/**
 * Download a document file from Siigo. Credit notes live under
 * `/v1/credit-notes/{id}/pdf`; their XML is not exposed (no request is made).
 * The timeout signal stays armed while the body streams, so a cut-off body
 * also maps to `request_timeout`.
 */
export async function fetchDocumentFile(
  id: string, kind: SiigoDocumentKind, format: SiigoFileFormat,
  accessToken: string, partnerId: string, timeoutMs: number = SIIGO_DOWNLOAD_TIMEOUT_MS,
): Promise<Blob> {
  const isNote = kind !== "invoice";
  if (isNote && format === "xml") {
    throw new SiigoApiError(
      "credit_note_xml_unavailable",
      "El XML de la nota crédito no está disponible por API. Descárguelo desde Siigo Nube.",
    );
  }
  const timeoutError = () =>
    new SiigoApiError(
      "request_timeout",
      `Siigo no respondió en ${Math.ceil(timeoutMs / 1000)}s al descargar el ${format.toUpperCase()}.`,
    );
  // Percent-encode the id even though callers are expected to validate it
  // first (see the route handler's invoiceIdSchema). This is the actual URL
  // sink: a raw `/` or `?` here would silently retarget the request at a
  // different Siigo resource. For a well-formed id this encoding is a no-op.
  const resource = isNote ? "credit-notes" : "invoices";
  const url = `${siigoApiBaseUrl()}/v1/${resource}/${encodeURIComponent(id)}/${format}`;
  let res: Response;
  try {
    res = await fetchWithTimeout(url, {
      method: "GET",
      headers: { "Partner-Id": partnerId, Authorization: `Bearer ${accessToken}` },
    }, timeoutMs);
  } catch (err) {
    if (err instanceof HttpTimeoutError) throw timeoutError();
    throw new SiigoApiError("service_unavailable", "Network failure while reaching the Siigo API.");
  }
  if (!res.ok) throw await toSiigoError(res);
  let bytes: ArrayBuffer;
  try {
    bytes = await res.arrayBuffer();
  } catch (err) {
    if (isTimeoutError(err) || (err instanceof Error && err.name === "AbortError")) throw timeoutError();
    throw new SiigoApiError("service_unavailable", "Network failure while reading the Siigo response.");
  }
  try {
    const parsed = siigoFileResponseSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    if (parsed.success) return base64ToBlob(parsed.data.base64, MIME[format]);
  } catch {
    // Non-JSON body — fall through to the raw binary branch.
  }
  return new Blob([bytes], { type: MIME[format] });
}

/** Download the DIAN-stamped PDF representation of an invoice. */
export function fetchInvoicePdf(invoiceId: string, accessToken: string, partnerId: string): Promise<Blob> {
  return fetchDocumentFile(invoiceId, "invoice", "pdf", accessToken, partnerId);
}

/** Download the DIAN XML (UBL) representation of an invoice. */
export function fetchInvoiceXml(invoiceId: string, accessToken: string, partnerId: string): Promise<Blob> {
  return fetchDocumentFile(invoiceId, "invoice", "xml", accessToken, partnerId);
}
