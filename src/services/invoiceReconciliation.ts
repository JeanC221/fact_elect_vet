import { z } from "zod";
import { SiigoApiError } from "@/services/siigoApi";
import { siigoApiBaseUrl } from "@/services/siigoConfig";
import { fetchWithTimeout, HttpTimeoutError, type Deadline } from "@/services/httpTimeout";
import { RATE_LIMIT_READ_RESERVE_MS, rateLimitWaitMs } from "@/services/siigoRateLimit";
import { siigoInvoiceResponseSchema, type SiigoInvoiceResponse } from "@/schemas/siigo";
import { formatColombiaDate } from "@/schemas/provet";
import { buildEmissionMarker, EMISSION_MARKER, MARKER_TOKENS } from "@/mappers/emissionMarker";

/**
 * Reconciliation — how the app answers "did Siigo actually create that
 * document?" after a request fails ambiguously.
 *
 * A 5xx, a timeout or a dropped socket proves nothing: the invoice may have
 * been stamped and only the response lost. Retrying blindly risks a duplicate
 * DIAN document; blocking the consultation forever punishes the receptionist
 * for someone else's outage. The industry answer is neither — it is to ASK the
 * provider.
 *
 * Siigo exposes no lookup by our own consultation id, so the app writes a
 * marker into `observations` on every invoice and searches for it afterwards.
 * Verified against the live Siigo API: `observations` round-trips through
 * POST /v1/invoices and is returned by GET /v1/invoices.
 *
 * Measured on the Siigo sandbox: POST /v1/invoices returns HTTP 500
 * `unhandled_error` on roughly 1 request in 10, with an identical payload,
 * for both `price` and `taxed_price`. Without reconciliation that is a 10%
 * rate of consultations wedged into manual unblocking.
 */

// The marker itself lives in a pure module (F.5 excludes app-made FVs with it).
export { buildEmissionMarker, isEmissionMarker } from "@/mappers/emissionMarker";

/** Staff-facing note stored on the Siigo document. */
export function buildObservations(consultationId: string, emissionKey: string): string {
  return `${CONSULTATION_PREFIX}${consultationId} · ${buildEmissionMarker(emissionKey)}`;
}

/** How every app invoice's `observations` starts (`buildObservations`). */
const CONSULTATION_PREFIX = "Consulta Provet #";

/**
 * Audit 2026-11-04 (F-14) — the marker comes from the client's
 * `X-Idempotency-Key`, so a reused key makes another consultation's invoice
 * carry this claim's marker. A document whose observations NAME another
 * consultation is not this claim's. One that names none (staff edited it in
 * Siigo Nube) still counts: a missing prefix is not proof it is foreign.
 */
function namesAnotherConsultation(observations: string | undefined, consultationId: string): boolean {
  const obs = observations ?? "";
  return obs.startsWith(CONSULTATION_PREFIX) && !obs.startsWith(`${CONSULTATION_PREFIX}${consultationId} · `);
}

const listedInvoiceSchema = z
  .object({
    id: z.string(),
    number: z.number().optional(),
    observations: z.string().nullable().optional(),
  })
  .passthrough();

const listResponseSchema = z.object({
  results: z.array(listedInvoiceSchema).default([]),
  pagination: z.object({ total_results: z.number().optional() }).partial().optional(),
});

export interface ReconciledInvoice {
  id: string;
  number?: number;
}

/** Thrown when a credit-note lookup matches more than one document — never guess which. */
export class AmbiguousReconciliationError extends Error {
  constructor(public readonly matches: number) {
    super(`La verificación encontró ${matches} facturas con la misma marca de emisión.`);
    this.name = "AmbiguousReconciliationError";
  }
}

/**
 * C-7 — thrown when the search exhausts `MAX_RECONCILE_PAGES` and the LAST
 * page fetched was still full (100 results): Siigo may hold more documents
 * beyond the window this function looked at, so finding nothing here does
 * NOT mean the marker is absent — it means the search gave up too early.
 *
 * Without this, `findInvoiceByMarker` returns `null` for "I stopped looking"
 * exactly as it would for "I looked everywhere and it isn't there", and the
 * caller (which treats `null` as license to retry) emits a SECOND,
 * DIAN-stamped invoice for a consultation that may already have one sitting
 * on page 6.
 *
 * Deliberately does NOT fire when at least one match was already found: at
 * that point the marker's existence is already confirmed, and refusing to
 * report a hit the code actually saw would trade one false negative for a
 * useless one.
 */
export class ReconciliationTruncatedError extends Error {
  constructor(public readonly pagesSearched: number) {
    super(
      `La verificación en Siigo se detuvo tras revisar ${pagesSearched} páginas ` +
        `(${pagesSearched * 100} documentos) sin llegar al final del listado. No se puede confirmar si la factura ` +
        `existe o no — reintentar la emisión a ciegas podría duplicarla. Revise manualmente en Siigo Nube antes de reintentar.`,
    );
    this.name = "ReconciliationTruncatedError";
  }
}

const DAY_MS = 86_400_000;

/** YYYY-MM-DD in Colombia time, offset by `daysAgo` (negative moves into the future — used by C-4 to reach tomorrow). */
function colombiaDate(daysAgo = 0): string {
  const d = new Date(Date.now() - daysAgo * DAY_MS);
  return formatColombiaDate(d);
}

/** Task 6.4 — `created_start`/`created_end` of a list lookup, `YYYY-MM-DD` in Colombia time. */
export interface ReconcileWindow {
  start: string;
  end: string;
}

/**
 * Task 6.4 (P5, docs/AUDIT_REPORT.md §8.1-G) — the window anchored to the
 * ATTEMPT, not to now: `[date(start) − 1 d, date(start) + 2 d]`. A claim
 * reconciled days later still searches the days its POST ran; one extra day
 * on each side covers the unmeasured time zone of `metadata.created`, and the
 * end sits one day further because Siigo reads a bare date as `T00:00:00` (C-4).
 */
export function reconcileWindow(attemptStartedAt: Date): ReconcileWindow {
  const t = attemptStartedAt.getTime();
  if (!Number.isFinite(t)) throw new Error("Ventana de verificación inválida: inicio del intento sin fecha.");
  return { start: formatColombiaDate(new Date(t - DAY_MS)), end: formatColombiaDate(new Date(t + 2 * DAY_MS)) };
}

/** `YYYY-MM-DD` that names a real day (2026-02-30 would be shifted by whoever parses it). */
function isCalendarDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Query string of a list lookup. Without `window`, yesterday → tomorrow (C-4,
 * unchanged for the in-request callers). The values go into the URL: a
 * malformed or inverted window throws (unresolved), never searches other days.
 */
export function windowQuery(window?: ReconcileWindow): string {
  const w = window ?? { start: colombiaDate(1), end: colombiaDate(-1) };
  if (!isCalendarDate(w.start) || !isCalendarDate(w.end) || w.start >= w.end) {
    throw new Error(`Ventana de verificación inválida: ${w.start} → ${w.end}.`);
  }
  return `created_start=${w.start}&created_end=${w.end}`;
}

/** Most list pages one lookup reads (C-7); also the cap of `scanInvoiceMarkers`/`findCreditNoteByInvoice`. */
export const MAX_RECONCILE_PAGES = 5;

/**
 * Per-request ceiling for a Siigo reconciliation lookup (one list page or one
 * detail GET). Design value from docs/AUDIT_REPORT.md §3.3 (task 1.3), not a
 * measured Siigo limit: generous for a read-only GET while keeping one hung
 * socket from eating the serverless budget (up to 5 pages + 1 detail per
 * reconciliation). A timeout is thrown as an error WITHOUT an HTTP status, so
 * callers read it as "could not check" — never as "document does not exist".
 */
const SIIGO_RECONCILE_TIMEOUT_MS = 30_000;

/**
 * Task 1.10 — the lookup was cut short by the caller's REQUEST deadline, not
 * by Siigo's own 30 s ceiling. Still a status-less `request_timeout` (the
 * route keeps reading it as "could not check", never as "absent", so the claim
 * is parked in `unknown`); the subclass only lets the route report "se agotó
 * el tiempo de la petición" honestly. Same shape as the credit-note twin in
 * `creditNoteReconciliation.ts` (task 1.6).
 *
 * `foundInvoice` is set when the list lookup already SAW the marker and only
 * the detail GET (CUFE) ran out of time: the claim still stays `unknown` (no
 * CUFE to report), but the id must reach whoever releases it, or "unverified"
 * reads like licence to re-emit an invoice that exists.
 */
export class ReconciliationBudgetExhaustedError extends SiigoApiError {
  constructor(what: string, readonly foundInvoice?: ReconciledInvoice) {
    super(
      "request_timeout",
      `No quedó tiempo en la petición para ${what} en Siigo` +
        (foundInvoice ? ` (la factura sí existe: id ${foundInvoice.id}${foundInvoice.number !== undefined ? `, número ${foundInvoice.number}` : ""}).` : "."),
    );
    this.name = "ReconciliationBudgetExhaustedError";
  }
}

/**
 * Task 6.3 — the list lookup SAW the marker but the detail GET (CUFE) failed
 * for a reason other than the request deadline (4xx, 5xx, own timeout,
 * unreadable body). Not a `SiigoApiError` and without a status, like the
 * budget twin above: the id must reach whoever releases the claim.
 */
export class InvoiceDetailUnreadableError extends Error {
  constructor(
    readonly foundInvoice: ReconciledInvoice,
    readonly detailError: unknown,
  ) {
    super(
      `La factura sí existe en Siigo (id ${foundInvoice.id}${foundInvoice.number !== undefined ? `, número ${foundInvoice.number}` : ""}), ` +
        `pero no se pudo leer su detalle: ${detailError instanceof Error ? detailError.message : String(detailError)}`,
    );
    this.name = "InvoiceDetailUnreadableError";
  }
}

/** Task 1.10 — each lookup gets min(30 s, time left in the request). */
export function lookupTimeoutMs(deadline?: Deadline): number {
  return deadline ? Math.min(SIIGO_RECONCILE_TIMEOUT_MS, deadline.remainingMs()) : SIIGO_RECONCILE_TIMEOUT_MS;
}

/** A timeout shorter than our own ceiling can only come from the request deadline. */
export function lookupTimeoutError(timeoutMs: number, what: string): SiigoApiError {
  if (timeoutMs < SIIGO_RECONCILE_TIMEOUT_MS) return new ReconciliationBudgetExhaustedError(what);
  return new SiigoApiError("request_timeout", `Siigo no respondió en ${timeoutMs / 1000} s al ${what}.`);
}

/**
 * The timeout signal stays armed while the body streams (fetchWithTimeout), so
 * `res.json()` can reject with a raw TimeoutError. Mapped to the same
 * status-less `request_timeout` as a hung request: unresolved, never "absent".
 */
export async function readJson(res: Response, timeoutMs: number, what: string): Promise<unknown> {
  try {
    return await res.json();
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw lookupTimeoutError(timeoutMs, what);
    }
    throw err;
  }
}

/** `Retry-After` of a 429, kept raw on the `SiigoApiError` for `rateLimitWaitMs`. */
export function retryAfterOf(res: Response): string | undefined {
  return res.status === 429 ? (res.headers?.get?.("Retry-After") ?? undefined) : undefined;
}

/**
 * Task 10.8 (§12.2-C, lecturas) — at most ONE wait before re-sending a read
 * Siigo answered 429, shared by every GET of the operation that holds it (a
 * reconciliation's pages and its detail GET: one wait in total). Opt-in: only
 * where a person waits for the answer. The background passes do not pass one —
 * their first Siigo failure ends the pass (§8.2-C.7) and the next pass reads
 * again. `allow` is asked right before the wait: a caller with a per-pass cap
 * of Siigo GETs counts the extra GET there, or refuses it (false).
 */
export class RateLimitWait {
  private waited = false;

  constructor(
    readonly reserveMs: number = RATE_LIMIT_READ_RESERVE_MS,
    private readonly allow: () => boolean = () => true,
  ) {}

  /** Milliseconds to sleep, or null: already waited, no `Retry-After`/backoff fits before `reserveMs`, or refused. */
  take(retryAfter: string | undefined, remainingMs: number): number | null {
    if (this.waited) return null;
    const ms = rateLimitWaitMs({ attempt: 0, retryAfter, remainingMs, reserveMs: this.reserveMs });
    if (ms === null || !this.allow()) return null;
    this.waited = true;
    return ms;
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * `send` again after one wait when it failed with a 429 and `wait` allows it
 * inside `deadline`; anything else — or a second 429 — is thrown as before.
 * No deadline, no wait: an unbounded read never sleeps.
 */
export async function withRateLimitWait<T>(
  send: () => Promise<T>,
  deadline: Deadline | undefined,
  wait: RateLimitWait | undefined,
  what: string,
): Promise<T> {
  try {
    return await send();
  } catch (err) {
    if (!wait || !deadline || !(err instanceof SiigoApiError) || err.status !== 429) throw err;
    const ms = wait.take(err.retryAfter, deadline.remainingMs());
    if (ms === null) throw err;
    console.warn(`[siigo] 429 al ${what}; espera ${ms} ms y un reintento.`);
    await sleep(ms);
    return send();
  }
}

/** One list page of GET /v1/invoices, capped at min(30 s, time left in the request). */
async function fetchListPage(
  url: string,
  accessToken: string,
  partnerId: string,
  deadline: Deadline | undefined,
  what: string,
  wait?: RateLimitWait,
): Promise<z.infer<typeof listedInvoiceSchema>[]> {
  const send = async () => {
    const timeoutMs = lookupTimeoutMs(deadline);
    if (timeoutMs <= 0) throw new ReconciliationBudgetExhaustedError(what);
    let res: Response;
    try {
      res = await fetchWithTimeout(
        url,
        { headers: { "Partner-Id": partnerId, Authorization: `Bearer ${accessToken}` } },
        timeoutMs,
      );
    } catch (err) {
      if (err instanceof HttpTimeoutError) throw lookupTimeoutError(timeoutMs, what);
      throw new SiigoApiError("service_unavailable", "No se pudo verificar el estado de la factura en Siigo.");
    }
    if (!res.ok) {
      throw new SiigoApiError("default", `La verificación en Siigo falló (HTTP ${res.status}).`, res.status, retryAfterOf(res));
    }
    return { res, timeoutMs };
  };
  const { res, timeoutMs } = await withRateLimitWait(send, deadline, wait, what);
  const parsed = listResponseSchema.safeParse(await readJson(res, timeoutMs, what));
  if (!parsed.success) {
    throw new SiigoApiError("invalid_payload", "La respuesta de verificación de Siigo no tiene el formato esperado.");
  }
  return parsed.data.results;
}

/**
 * Look for an invoice carrying `marker`. Returns null when none exists.
 *
 * The window starts yesterday, not today: an emission at 23:59 COT that is
 * reconciled a few seconds later would otherwise search the wrong day.
 *
 * C-4 — the window ENDS tomorrow, not today. Siigo documents `created_start`/
 * `created_end` as RFC3339 `date-time` but accepts a bare `yyyy-MM-dd`, which
 * it then reads as `T00:00:00`: `created_end=<hoy>` silently excludes
 * everything created today after midnight (`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md`,
 * "Trampa de fechas sin hora" — Siigo's own recommendation is exactly this,
 * extend `created_end` to tomorrow). Reconciliation runs moments after
 * emitting, so the invoice being searched for is almost always "created
 * today" — with `created_end=hoy` this always returns null, which the caller
 * reads as "Siigo never created it" and emits a SECOND, DIAN-stamped invoice
 * for the same consultation.
 *
 * Errors are NOT swallowed. If the lookup itself fails, the caller must treat
 * the outcome as unresolved and block — a failed check is not evidence of
 * absence, and silently returning null here would turn it into one.
 *
 * `deadline` (task 1.10) caps each page at the time left in the request. Out
 * of time before any match → `ReconciliationBudgetExhaustedError`; out of time
 * AFTER a match → the match is returned, as C-7 does at MAX_RECONCILE_PAGES.
 * `window` (task 6.4) replaces yesterday → tomorrow; see `reconcileWindow`.
 */
export async function findInvoiceByMarker(
  marker: string,
  consultationId: string,
  accessToken: string,
  partnerId: string,
  deadline?: Deadline,
  window?: ReconcileWindow,
  wait?: RateLimitWait,
): Promise<ReconciledInvoice | null> {
  const scan = await scanListing([marker], windowQuery(window), accessToken, partnerId, deadline, MAX_RECONCILE_PAGES, wait);
  return resolveMarker(scan, marker, consultationId);
}

/** Task 6.4 — one pass over the invoice listing for several markers at once. */
export interface MarkerScan {
  /** Every marker scanned → the listed invoices carrying it (empty = not seen). */
  matches: Map<string, ReconciledInvoice[]>;
  /** F-14 — each matched document's `observations`, by id, for `resolveMarker`'s consultation check. */
  observations: Map<string, string>;
  /** Why the listing was NOT read to its end; undefined = complete (P5), so an empty match list proves absence. */
  incomplete?: ReconciliationTruncatedError | ReconciliationBudgetExhaustedError;
  /** Pages attempted — an upper bound of the GETs sent, for the caller's per-pass Siigo cap. */
  requests: number;
}

/**
 * Task 6.4 — scan the listing in `window` ONCE for every marker (§8.2-C.4):
 * N orphan claims cost the pages of one listing, not N listings. Same rules
 * as `findInvoiceByMarker`, applied per marker by `resolveMarker`: truncation
 * and an exhausted deadline are recorded for the whole pass (`incomplete`),
 * so a marker already seen keeps its match (rule 1.10) and an unseen one stays
 * unresolved. Any other failure (non-2xx, network, malformed page) throws:
 * no partial verdict — and no `requests` count, so a caller enforcing a cap
 * counts `maxPages` as spent. `maxPages` (≤ 5) lets it fit that cap.
 */
export async function scanInvoiceMarkers(
  markers: readonly string[],
  window: ReconcileWindow,
  accessToken: string,
  partnerId: string,
  deadline?: Deadline,
  maxPages = MAX_RECONCILE_PAGES,
): Promise<MarkerScan> {
  return scanListing(markers, windowQuery(window), accessToken, partnerId, deadline, maxPages);
}

async function scanListing(
  markers: readonly string[],
  query: string,
  accessToken: string,
  partnerId: string,
  deadline: Deadline | undefined,
  maxPages: number,
  wait?: RateLimitWait,
): Promise<MarkerScan> {
  // A marker outside the `buildEmissionMarker` shape could never be extracted
  // below and would read as "absent"; 0 pages would read as a complete listing.
  const bad = markers.find((m) => !EMISSION_MARKER.test(m));
  if (bad !== undefined) throw new Error(`Marca de emisión inválida: «${bad}».`);
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_RECONCILE_PAGES) {
    throw new Error(`Número de páginas de verificación inválido: ${maxPages}.`);
  }
  const matches = new Map(markers.map((m) => [m, [] as ReconciledInvoice[]]));
  const observations = new Map<string, string>();
  if (matches.size === 0) return { matches, observations, requests: 0 };
  let requests = 0;
  for (let page = 1; page <= maxPages; page++) {
    const url = `${siigoApiBaseUrl()}/v1/invoices?${query}&page=${page}&page_size=100`;
    let results: z.infer<typeof listedInvoiceSchema>[];
    requests++;
    try {
      results = await fetchListPage(url, accessToken, partnerId, deadline, "verificar el estado de la factura", wait);
    } catch (err) {
      // A marker already seen on an earlier page is proof the invoice exists;
      // running out of request time on a LATER page must not demote it to
      // "unverified" — same reasoning as C-7 (ReconciliationTruncatedError).
      if (err instanceof ReconciliationBudgetExhaustedError) return { matches, observations, incomplete: err, requests };
      throw err;
    }
    for (const inv of results) {
      // Whole tokens, not substrings: client keys are 1–30 alphanumerics
      // (`idempotencyKeyHeaderSchema`), so `FEV:abc` is a prefix of `FEV:abcdef`.
      for (const token of new Set((inv.observations ?? "").match(MARKER_TOKENS) ?? [])) {
        const hits = matches.get(token);
        if (!hits) continue;
        hits.push({ id: inv.id, number: inv.number });
        observations.set(inv.id, inv.observations ?? "");
      }
    }
    if (results.length < 100) return { matches, observations, requests };
  }
  // C-7. The last page examined was still full: there may be more documents
  // past `maxPages` that were never looked at.
  return { matches, observations, incomplete: new ReconciliationTruncatedError(maxPages), requests };
}

/**
 * One marker's verdict from a scan: its single match; null ONLY when the
 * listing was complete; otherwise throws (> 1 → ambiguous, never picks one;
 * 0 with an incomplete listing → why it is incomplete). A confirmed hit needs
 * no completeness caveat — see ReconciliationTruncatedError.
 * F-14 — `consultationId` is the claim's: a hit naming another consultation
 * is left out (logged), never this claim's document.
 */
export function resolveMarker(scan: MarkerScan, marker: string, consultationId: string): ReconciledInvoice | null {
  const seen = scan.matches.get(marker);
  if (!seen) throw new Error(`La marca ${marker} no se buscó en esta verificación.`);
  const found = seen.filter((hit) => !namesAnotherConsultation(scan.observations.get(hit.id), consultationId));
  if (found.length < seen.length) {
    console.warn(`[reconcile] la marca ${marker} aparece en ${seen.length - found.length} documento(s) de otra consulta; no se toman como de la consulta ${consultationId}.`);
  }
  if (found.length > 1) throw new AmbiguousReconciliationError(found.length);
  if (found.length === 1) return found[0];
  if (scan.incomplete) throw scan.incomplete;
  return null;
}

/**
 * Full document record for an id found by reconciliation.
 *
 * GET /v1/invoices (the list endpoint) does NOT return the `stamp` block, so
 * it carries no CUFE and no DIAN status — the two things the history row needs
 * most. A second call to the detail endpoint is the only way to get them.
 */
export async function fetchInvoiceDetail(
  invoiceId: string,
  accessToken: string,
  partnerId: string,
  deadline?: Deadline,
  wait?: RateLimitWait,
): Promise<SiigoInvoiceResponse> {
  const body = await getInvoiceBody(invoiceId, accessToken, partnerId, deadline, "la factura verificada", wait);
  const parsed = siigoInvoiceResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new SiigoApiError("invalid_payload", "La factura verificada en Siigo no tiene el formato esperado.");
  }
  return parsed.data;
}

/**
 * Task 12.4 — the stamped invoice a full credit note mirrors, as Siigo
 * returned it. Unparsed on purpose: its shape is validated (and refused,
 * fail-closed) by `creditNoteFromSiigoInvoice`, which owns the fields it uses.
 * Same transport rules as `fetchInvoiceDetail`: min(30 s, time left), a
 * timeout is a status-less `request_timeout`, never "absent".
 */
export async function fetchInvoiceSource(
  invoiceId: string,
  accessToken: string,
  partnerId: string,
  deadline?: Deadline,
  wait?: RateLimitWait,
): Promise<unknown> {
  return getInvoiceBody(invoiceId, accessToken, partnerId, deadline, "la factura a anular", wait);
}

/** GET /v1/invoices/{id} → JSON body. `subject` names the document in the Spanish errors. */
export async function getInvoiceBody(
  invoiceId: string,
  accessToken: string,
  partnerId: string,
  deadline: Deadline | undefined,
  subject: string,
  wait?: RateLimitWait,
): Promise<unknown> {
  return getSiigoJson(`/v1/invoices/${encodeURIComponent(invoiceId)}`, accessToken, partnerId, deadline, subject, wait);
}

/**
 * GET {path} → JSON body: min(30 s, time left), a timeout is a status-less
 * `request_timeout` (never "absent"), a non-2xx keeps its status, and a 429
 * gets the one wait of `wait` (task 10.8). `subject` names the document in
 * the Spanish errors.
 */
export async function getSiigoJson(
  path: string,
  accessToken: string,
  partnerId: string,
  deadline: Deadline | undefined,
  subject: string,
  wait?: RateLimitWait,
): Promise<unknown> {
  const what = `leer ${subject}`;
  const send = async () => {
    const timeoutMs = lookupTimeoutMs(deadline);
    if (timeoutMs <= 0) throw new ReconciliationBudgetExhaustedError(what);
    let res: Response;
    try {
      res = await fetchWithTimeout(
        `${siigoApiBaseUrl()}${path}`,
        { headers: { "Partner-Id": partnerId, Authorization: `Bearer ${accessToken}` } },
        timeoutMs,
      );
    } catch (err) {
      if (err instanceof HttpTimeoutError) throw lookupTimeoutError(timeoutMs, what);
      throw new SiigoApiError("service_unavailable", `No se pudo leer ${subject} en Siigo.`);
    }
    if (!res.ok) {
      throw new SiigoApiError("default", `No se pudo leer ${subject} (HTTP ${res.status}).`, res.status, retryAfterOf(res));
    }
    return { res, timeoutMs };
  };
  const { res, timeoutMs } = await withRateLimitWait(send, deadline, wait, what);
  return readJson(res, timeoutMs, what);
}

/**
 * Full reconciliation: does a document with this marker exist, and if so, what
 * is it? Returns null only when Siigo answered and the document is genuinely
 * absent — every failure to answer throws, so the caller can never mistake
 * "could not check" for "does not exist". `deadline` (task 1.10) caps every
 * lookup at the time left in the request; running out throws
 * `ReconciliationBudgetExhaustedError`. `wait` (task 10.8): one wait on a 429
 * for the whole reconciliation — listing and detail share it.
 */
export async function reconcileInvoice(
  marker: string,
  consultationId: string,
  accessToken: string,
  partnerId: string,
  deadline?: Deadline,
  wait?: RateLimitWait,
): Promise<SiigoInvoiceResponse | null> {
  const hit = await findInvoiceByMarker(marker, consultationId, accessToken, partnerId, deadline, undefined, wait);
  if (!hit) return null;
  try {
    return await fetchInvoiceDetail(hit.id, accessToken, partnerId, deadline, wait);
  } catch (err) {
    if (err instanceof ReconciliationBudgetExhaustedError) {
      throw new ReconciliationBudgetExhaustedError("leer la factura verificada", hit);
    }
    throw new InvoiceDetailUnreadableError(hit, err);
  }
}
