import { z } from "zod";
import { SiigoApiError } from "@/services/siigoApi";
import { siigoApiBaseUrl } from "@/services/siigoConfig";
import { fetchWithTimeout, HttpTimeoutError, type Deadline } from "@/services/httpTimeout";
import { siigoCreditNoteResponseSchema, type SiigoCreditNoteResponse } from "@/mappers/creditNote";
import {
  AmbiguousReconciliationError,
  MAX_RECONCILE_PAGES,
  ReconciliationTruncatedError,
  retryAfterOf,
  windowQuery,
  withRateLimitWait,
  type RateLimitWait,
  type ReconcileWindow,
} from "@/services/invoiceReconciliation";

/**
 * Credit-note reconciliation — how the app answers "did Siigo actually
 * create that credit note?" after `POST /v1/credit-notes` fails ambiguously.
 *
 * Unlike invoice reconciliation, this needs NO marker in `observations`:
 * `GET /v1/credit-notes` echoes `invoice: {id, name}` — the GUID of the
 * invoice the credit note reverses — which this app already has before
 * emitting (it is the same GUID sent as `invoice` in the request). That is a
 * STRONGER anchor than the invoice-side marker: it cannot collide across
 * consultations the way a hand-built string could.
 */

/** Same list shape Siigo returns for invoices — reused for credit notes. */
const listedCreditNoteSchema = z
  .object({
    id: z.string(),
    invoice: z.object({ id: z.string() }).optional(),
    observations: z.string().nullable().optional(),
  })
  .passthrough();

const listResponseSchema = z.object({
  results: z.array(listedCreditNoteSchema).default([]),
  pagination: z.object({ total_results: z.number().optional() }).partial().optional(),
});


/**
 * Per-request ceiling for a Siigo reconciliation lookup (one list page or one
 * detail GET). Design value from docs/AUDIT_REPORT.md §3.3 (task 1.3), not a
 * measured Siigo limit: generous for a read-only GET while keeping one hung
 * socket from eating the serverless budget (up to 5 pages + 1 detail per
 * reconciliation). A timeout is thrown as an error WITHOUT an HTTP status, so
 * callers read it as "could not check" — never as "credit note does not exist".
 */
const SIIGO_RECONCILE_TIMEOUT_MS = 30_000;

/**
 * Task 1.6 — the lookup was cut short by the caller's REQUEST deadline, not by
 * Siigo's own 30 s ceiling. Still a status-less `request_timeout` (every caller
 * keeps reading it as "could not check", never as "absent"); the subclass only
 * lets a route report "se agotó el tiempo de la petición" honestly.
 */
export class ReconciliationBudgetExhaustedError extends SiigoApiError {
  constructor(what: string) {
    super("request_timeout", `No quedó tiempo en la petición para ${what} en Siigo.`);
  }
}

/** Task 1.6 — each lookup gets min(30 s, time left in the request). */
function lookupTimeoutMs(deadline?: Deadline): number {
  return deadline ? Math.min(SIIGO_RECONCILE_TIMEOUT_MS, deadline.remainingMs()) : SIIGO_RECONCILE_TIMEOUT_MS;
}

/** A timeout shorter than our own ceiling can only come from the request deadline. */
function lookupTimeoutError(timeoutMs: number, what: string): SiigoApiError {
  if (timeoutMs < SIIGO_RECONCILE_TIMEOUT_MS) return new ReconciliationBudgetExhaustedError(what);
  return new SiigoApiError("request_timeout", `Siigo no respondió en ${timeoutMs / 1000} s al ${what}.`);
}

/**
 * The timeout signal stays armed while the body streams (fetchWithTimeout), so
 * `res.json()` can reject with a raw TimeoutError. Mapped to the same
 * status-less `request_timeout` as a hung request: unresolved, never "absent".
 */
async function readJson(res: Response, timeoutMs: number, what: string): Promise<unknown> {
  try {
    return await res.json();
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw lookupTimeoutError(timeoutMs, what);
    }
    throw err;
  }
}

/** Start of every partial credit note's `observations` (`partialCreditNote.ts`). */
const PARTIAL_MARK = /^\s*NC Provet #/;

export interface CreditNoteLookupOptions {
  /** Task 6.4 — search window (`reconcileWindow`); without it, yesterday → tomorrow as before. */
  window?: ReconcileWindow;
  /**
   * Task 6.4 — credit notes already known NOT to be the one searched for (the
   * invoice's partial credit notes in `credit_note_claims`): never a match.
   * Truncation is still judged on the raw page, so excluding cannot hide it.
   */
  excludeIds?: readonly string[];
  /**
   * Task 6.7 — skip the partial credit notes this app emitted (`observations`
   * starting with `NC Provet #`, `partialCreditNote.ts`): a full annulment
   * never carries that mark, so such a row is never the one searched for,
   * even when its `credit_note_claims` row is gone (admin release) or has no id.
   */
  excludePartialMarks?: boolean;
  /** Task 6.7 — pages to read at most (1–5, default 5), so a caller with a per-pass Siigo cap can fit it. */
  maxPages?: number;
  /** Task 6.7 — called right before each list GET is sent (the caller's per-pass request count), a retried one included. */
  onRequest?: () => void;
  /** Task 10.8 — one wait on a 429 inside `deadline`, shared with whatever else holds it (`reconcileCreditNote`). */
  rateLimitWait?: RateLimitWait;
}

/**
 * Look for a credit note whose `invoice.id` matches `invoiceId`. Returns
 * null only when Siigo answered and none exists — every failure to answer
 * throws (see `invoiceReconciliation.findInvoiceByMarker`, same reasoning).
 */
export async function findCreditNoteByInvoice(
  invoiceId: string,
  accessToken: string,
  partnerId: string,
  deadline?: Deadline,
  {
    window,
    excludeIds = [],
    excludePartialMarks = false,
    maxPages = MAX_RECONCILE_PAGES,
    onRequest,
    rateLimitWait,
  }: CreditNoteLookupOptions = {},
): Promise<{ id: string } | null> {
  const what = "verificar el estado de la nota crédito";
  const query = windowQuery(window);
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_RECONCILE_PAGES) {
    throw new Error(`Número de páginas de verificación inválido: ${maxPages}.`);
  }
  const excluded = new Set(excludeIds);
  const matches: { id: string }[] = [];
  let lastPageWasFull = false;
  for (let page = 1; page <= maxPages; page++) {
    const url = `${siigoApiBaseUrl()}/v1/credit-notes?${query}&page=${page}&page_size=100`;
    const send = async () => {
      const timeoutMs = lookupTimeoutMs(deadline);
      if (timeoutMs <= 0) throw new ReconciliationBudgetExhaustedError(what);
      let res: Response;
      onRequest?.();
      try {
        res = await fetchWithTimeout(
          url,
          { headers: { "Partner-Id": partnerId, Authorization: `Bearer ${accessToken}` } },
          timeoutMs,
        );
      } catch (err) {
        if (err instanceof HttpTimeoutError) throw lookupTimeoutError(timeoutMs, what);
        throw new SiigoApiError("service_unavailable", "No se pudo verificar el estado de la nota crédito en Siigo.");
      }
      if (!res.ok) {
        throw new SiigoApiError(
          "default",
          `La verificación de nota crédito en Siigo falló (HTTP ${res.status}).`,
          res.status,
          retryAfterOf(res),
        );
      }
      return { res, timeoutMs };
    };
    const { res, timeoutMs } = await withRateLimitWait(send, deadline, rateLimitWait, what);
    const parsed = listResponseSchema.safeParse(await readJson(res, timeoutMs, what));
    if (!parsed.success) {
      throw new SiigoApiError("invalid_payload", "La respuesta de verificación de notas crédito no tiene el formato esperado.");
    }
    for (const cn of parsed.data.results) {
      const partial = excludePartialMarks && PARTIAL_MARK.test(cn.observations ?? "");
      if (cn.invoice?.id === invoiceId && !excluded.has(cn.id) && !partial) matches.push({ id: cn.id });
    }
    lastPageWasFull = parsed.data.results.length === 100;
    if (!lastPageWasFull) break;
  }
  if (matches.length > 1) throw new AmbiguousReconciliationError(matches.length);
  if (matches.length === 0 && lastPageWasFull) {
    throw new ReconciliationTruncatedError(maxPages);
  }
  return matches[0] ?? null;
}

/** Full detail for a credit note id found by reconciliation. */
export async function fetchCreditNoteDetail(
  creditNoteId: string,
  accessToken: string,
  partnerId: string,
  deadline?: Deadline,
  wait?: RateLimitWait,
): Promise<SiigoCreditNoteResponse> {
  const what = "leer la nota crédito verificada";
  const send = async () => {
    const timeoutMs = lookupTimeoutMs(deadline);
    if (timeoutMs <= 0) throw new ReconciliationBudgetExhaustedError(what);
    let res: Response;
    try {
      res = await fetchWithTimeout(
        `${siigoApiBaseUrl()}/v1/credit-notes/${encodeURIComponent(creditNoteId)}`,
        { headers: { "Partner-Id": partnerId, Authorization: `Bearer ${accessToken}` } },
        timeoutMs,
      );
    } catch (err) {
      if (err instanceof HttpTimeoutError) throw lookupTimeoutError(timeoutMs, what);
      throw new SiigoApiError("service_unavailable", "No se pudo leer la nota crédito verificada en Siigo.");
    }
    if (!res.ok) {
      throw new SiigoApiError(
        "default",
        `No se pudo leer la nota crédito verificada (HTTP ${res.status}).`,
        res.status,
        retryAfterOf(res),
      );
    }
    return { res, timeoutMs };
  };
  const { res, timeoutMs } = await withRateLimitWait(send, deadline, wait, what);
  const parsed = siigoCreditNoteResponseSchema.safeParse(await readJson(res, timeoutMs, what));
  if (!parsed.success) {
    throw new SiigoApiError("invalid_payload", "La nota crédito verificada en Siigo no tiene el formato esperado.");
  }
  return parsed.data;
}

/**
 * Full reconciliation: does a credit note against `invoiceId` exist, and if
 * so, what is it? Returns null only when Siigo answered and it is genuinely
 * absent. `deadline` (task 1.6) caps every lookup at the time left in the
 * request; running out throws `ReconciliationBudgetExhaustedError`. `wait`
 * (task 10.8): one wait on a 429 for the whole reconciliation.
 */
export async function reconcileCreditNote(
  invoiceId: string,
  accessToken: string,
  partnerId: string,
  deadline?: Deadline,
  wait?: RateLimitWait,
): Promise<SiigoCreditNoteResponse | null> {
  const hit = await findCreditNoteByInvoice(invoiceId, accessToken, partnerId, deadline, { rateLimitWait: wait });
  if (!hit) return null;
  return fetchCreditNoteDetail(hit.id, accessToken, partnerId, deadline, wait);
}
