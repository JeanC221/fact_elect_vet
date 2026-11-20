import { z } from "zod";
import {
  provetConsultationRawSchema,
  provetClientRawSchema,
  provetPatientRawSchema,
  provetInvoiceRawSchema,
  provetPaginatedSchema,
  provetPhoneNumberRawSchema,
  provetInvoiceRowRawSchema,
  provetCatalogItemRawSchema,
} from "@/schemas/provetApi";
import { fetchWithTimeout, HttpTimeoutError, isTimeoutError, type Deadline } from "./httpTimeout";
import { hasRealCreditNote } from "@/mappers/consultationInvoiceTotal";
import { extractId } from "@/mappers/provetToQueue";
import { recordProvetCall } from "./provetMetrics";

/** Custom error class wrapping Provet REST API failures. */
export class ProvetApiError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = "ProvetApiError";
  }
}

function requireBaseUrl(): string {
  const value = process.env.PROVET_BASE_URL;
  if (!value) {
    throw new ProvetApiError(
      "missing_config",
      "Variable de entorno PROVET_BASE_URL no configurada.",
    );
  }
  return value;
}

/**
 * Default sync window (task 2.16): 5 days, down from 30. The clinic bills at the
 * moment of sale (Decreto 1625 de 2016, art. 1.6.1.4.1 num. 5 — pending
 * confirmation with the accountant), so an unbilled consultation older than a
 * long weekend (Fri → Tue) is an anomaly, not queue work; those are task 2.18's
 * job. The window sets how many `/invoice/` calls one queue read costs
 * (≈ 6 at 5 d vs ≈ 31 at 30 d for ~50 consultations/day). `PROVET_SYNC_WINDOW_DAYS`
 * still overrides it.
 */
export const DEFAULT_SYNC_WINDOW_DAYS = 5;

/** Days of history the queue is scoped to. Exported so the API can report it. */
export function syncWindowDays(): number {
  const raw = process.env.PROVET_SYNC_WINDOW_DAYS;
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_SYNC_WINDOW_DAYS;
}

/** Format a Date as Provet's documented filter format: `YYYY-MM-DD hh:mm+00:00` (UTC). */
export function toProvetDateParam(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}+00:00`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Start of the sync window, truncated to the minute exactly as
 * `toProvetDateParam` sends it. Task 2.18: the ONE source of the boundary
 * shared by the queue (`modified__gte`) and `staleRange` (its `to`), so the
 * two reads abut and never leave a gap between them.
 */
export function windowStart(now: number = Date.now()): Date {
  return new Date(Math.floor((now - syncWindowDays() * DAY_MS) / 60_000) * 60_000);
}

function modifiedSinceParam(): string {
  return toProvetDateParam(windowStart());
}

/**
 * Ceiling in RECORDS, not pages (task 2.12): it was 50 pages × 1000 = 50,000
 * records; with the 50-row default page a page ceiling would silently drop to
 * 2,500. Pages allowed = ceil(MAX_RECORDS / page_size).
 */
const MAX_RECORDS = 50_000;
const MAX_429_RETRIES = 4;
const BACKOFF_BASE_MS = 500;

/**
 * Per-request ceiling for a Provet page. Design value from docs/AUDIT_REPORT.md
 * §3.3 (task 1.2), not a measured Provet limit: far above the slowest observed
 * page (H-15: queue polls up to 44 s in total across many requests) while
 * keeping one hung socket from consuming the serverless budget.
 */
const PROVET_REQUEST_TIMEOUT_MS = 30_000;

/**
 * Longest `Retry-After` we are willing to sleep through. Design value from
 * docs/AUDIT_REPORT.md §3.3 (task 1.2): the route budget is 280 s, so a
 * 120 s wait would starve the rest of the request. Above this, fail fast with
 * `requests_limit` instead of sleeping.
 */
export const MAX_RETRY_AFTER_MS = 10_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Per-request timeout: the fixed ceiling, capped by what is left of the deadline. */
function requestTimeoutMs(path: string, deadline?: Deadline): number {
  if (!deadline) return PROVET_REQUEST_TIMEOUT_MS;
  const remaining = deadline.remainingMs();
  if (remaining <= 0) throw budgetExhausted(path);
  return Math.min(PROVET_REQUEST_TIMEOUT_MS, remaining);
}

function budgetExhausted(path: string): ProvetApiError {
  return new ProvetApiError(
    "request_budget_exhausted",
    `Se agotó el tiempo disponible de la petición antes de terminar la lectura de Provet (${path}).`,
  );
}

function retryDelayMs(res: Response, attempt: number): number {
  const header = res.headers?.get?.("Retry-After") ?? res.headers?.get?.("retry-after");
  const seconds = header ? Number(header) : NaN;
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  return BACKOFF_BASE_MS * 2 ** attempt;
}

/**
 * Task 2.12 (H-15) — the page size each endpoint is asked for: its own
 * `default_page_size`, so every request weighs 1 (Provet charges
 * `ceil(page_size / default_page_size)`; the old 1000 cost 20 per page against
 * limits of 60–900/min).
 *
 * Origin of each value (`docs/evidencia/mediciones/medicion-t2.txt`, `docs/apis/EVIDENCIA_APIS.md §2.14`):
 *  - MEDIDO = 50: `/invoice/`, `/invoicerow/`, `/consultationitem/`.
 *  - NO MEDIDO (tenant demo smaller than one page, inconclusive): the 50 is the
 *    documented value for `/consultation/`, `/client/`, `/patient/` and
 *    `/phonenumber/`. If one of them has another default the weight is not 1;
 *    the real weight only closes by capturing a 429 (Provet exposes no
 *    rate-limit headers).
 * An unlisted path falls back to 50 as well.
 */
const ENDPOINT_PAGE_SIZE: Readonly<Record<string, number>> = {
  "/invoice/": 50,
  "/invoicerow/": 50,
  "/consultationitem/": 50,
  "/consultation/": 50,
  "/client/": 50,
  "/patient/": 50,
  "/phonenumber/": 50,
};
const FALLBACK_PAGE_SIZE = 50;

const defaultPageSize = (path: string) => ENDPOINT_PAGE_SIZE[path] ?? FALLBACK_PAGE_SIZE;

/**
 * H-16 uses this instead. 176 catalog rows fit in two pages, and at the
 * documented weight each page costs 2 requests rather than 20.
 */
const CATALOG_PAGE_SIZE = 100;

async function fetchProvetPage<S extends z.ZodTypeAny>(
  path: string,
  token: string,
  schema: S,
  pageUrl: string | null,
  windowed: boolean,
  extraQuery = "",
  pageSize = defaultPageSize(path),
  deadline?: Deadline,
): Promise<{ results: z.infer<S>[]; next: string | null }> {
  const url =
    pageUrl ??
    `${requireBaseUrl()}${path}?page=1&page_size=${pageSize}&ordering=-modified` +
      (windowed ? `&modified__gte=${encodeURIComponent(modifiedSinceParam())}` : "") +
      extraQuery;
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    const timeoutMs = requestTimeoutMs(path, deadline);
    const startedAt = Date.now();
    try {
      res = await fetchWithTimeout(
        url,
        { headers: { Accept: "application/json", Authorization: `Bearer ${token}` } },
        timeoutMs,
      );
      recordProvetCall(
        path,
        Date.now() - startedAt,
        res.status,
        res.headers?.get?.("Retry-After") ?? res.headers?.get?.("retry-after"),
      );
    } catch (err) {
      recordProvetCall(path, Date.now() - startedAt, null);
      if (err instanceof HttpTimeoutError) {
        // Corte C — a timeout CAPPED by the deadline is the request budget
        // running out, not Provet hanging: it used to read «no respondió en
        // 0.125 s». Named as such, the route answers its budget message even
        // to a request that joined another one's flight (its own deadline is
        // not the one that ran out, so `deadline.expired()` there is false).
        if (timeoutMs < PROVET_REQUEST_TIMEOUT_MS) throw budgetExhausted(path);
        throw new ProvetApiError(
          "request_timeout",
          `La API de Provet (${path}) no respondió en ${timeoutMs / 1000} s.`,
        );
      }
      throw new ProvetApiError(
        "service_unavailable",
        `No se pudo contactar la API de Provet (${path}).`,
      );
    }
    if (res.status === 429 && attempt < MAX_429_RETRIES) {
      const delay = retryDelayMs(res, attempt);
      if (delay > MAX_RETRY_AFTER_MS) break; // falls through to "requests_limit"
      if (deadline && delay >= deadline.remainingMs()) throw budgetExhausted(path);
      await sleep(delay);
      continue;
    }
    break;
  }
  if (!res.ok) {
    throw new ProvetApiError(
      res.status === 401 ? "auth_failed" : res.status === 429 ? "requests_limit" : "request_failed",
      `Provet ${path} falló (HTTP ${res.status}).`,
    );
  }
  let parsedJson: unknown;
  try {
    parsedJson = await res.json();
  } catch (err) {
    if (isTimeoutError(err)) {
      throw new ProvetApiError(
        "request_timeout",
        `La API de Provet (${path}) no terminó de enviar la respuesta a tiempo.`,
      );
    }
    throw err;
  }
  const parsed = provetPaginatedSchema(schema).safeParse(parsedJson);
  if (!parsed.success) {
    throw new ProvetApiError("parse_failed", `Respuesta de Provet ${path} con formato inesperado.`);
  }
  return { results: parsed.data.results, next: parsed.data.next };
}

/**
 * Audit 2026-11-04 (F-06) — the `next` link comes from the response body and
 * the next request carries `Authorization: Bearer <token>`. Provet documents it
 * as an absolute https URL on the API's own host; any other origin (another
 * host, port, or plain http) would hand the OAuth token to whoever answers
 * there, so it is refused before any request — loudly, never truncated.
 */
function sameOriginNext(next: string, path: string): string {
  let origin: string | null = null;
  try {
    origin = new URL(next).origin;
  } catch {
    /* unparseable: refused below */
  }
  if (origin === null || origin !== new URL(requireBaseUrl()).origin) {
    throw new ProvetApiError(
      "invalid_next_link",
      `Provet ${path} devolvió un enlace de paginación a otro origen; no se siguió para no enviar el token fuera de la API.`,
    );
  }
  return next;
}

/**
 * Fetch every page of a Provet collection.
 *
 * `windowed` controls the `modified__gte` date filter, and it belongs to
 * exactly ONE resource: `consultation`. That is what the queue is scoped by —
 * "show me recent consultations" is a real requirement.
 *
 * Applying the same filter to the child resources is a silent under-billing
 * bug. A consultation edited yesterday can have invoice lines, a client record
 * or a patient record last modified months earlier. Filtering those by their
 * OWN `modified` date drops them, and the consultation then renders in the
 * queue with an incomplete item list (billed short) or an unresolved client
 * ("Cliente desconocido") — with nothing on screen indicating anything is
 * missing. Measured against the live tenant: a 2000-day window returned 178
 * of 223 invoicerows and 166 of 199 consultationitems.
 *
 * `/consultationitem/` offers no usable parent filter (`?consultation=38` is
 * silently ignored and returns the full set — docs/apis/EVIDENCIA_APIS.md §2.9), so it
 * is still fetched whole and joined in memory. `/invoicerow/`, by contrast,
 * DOES declare a real parent filter (`invoice__in`, measured: 8 rows for
 * `invoice__in=11,48` vs 223 unfiltered) — see `fetchInvoiceRowsForInvoices`
 * below, which replaced the old unfiltered `fetchInvoiceRows` (H-1). The
 * MAX_RECORDS ceiling below caps whole-table fetches at 50,000 records and
 * throws when exceeded — loudly, rather than returning a truncated set that
 * would look like valid data.
 */
export async function firstPage<S extends z.ZodTypeAny>(
  path: string,
  token: string,
  schema: S,
  windowed = false,
  extraQuery = "",
  pageSize = defaultPageSize(path),
  deadline?: Deadline,
): Promise<z.infer<S>[]> {
  const all: z.infer<S>[] = [];
  let pageUrl: string | null = null;
  const maxPages = Math.ceil(MAX_RECORDS / pageSize);
  for (let i = 0; i < maxPages; i++) {
    const { results, next }: { results: z.infer<S>[]; next: string | null } = await fetchProvetPage(
      path,
      token,
      schema,
      pageUrl,
      windowed,
      extraQuery,
      pageSize,
      deadline,
    );
    all.push(...results);
    if (!next) return all;
    pageUrl = sameOriginNext(next, path);
  }
  throw new ProvetApiError(
    "too_many_pages",
    `Provet ${path} superó ${maxPages} páginas (${MAX_RECORDS} registros) sin terminar — posible cadena "next" inválida.`,
  );
}

export const fetchConsultations = (token: string, deadline?: Deadline) =>
  firstPage("/consultation/", token, provetConsultationRawSchema, true, "", undefined, deadline);

/**
 * Task 2.18 — width of the stale-pending range, in days, BEFORE the sync
 * window: `[windowStart − 30 d, windowStart]`. This is the ceiling the task
 * sets — never the whole history. A consultation last modified before it is
 * out of reach of both the queue and this view.
 */
export const STALE_RANGE_DAYS = 30;

/** Task 2.18 — bounds of the stale-pending range; `to` IS the queue's `modified__gte`. */
export function staleRange(now: number = Date.now()): { from: Date; to: Date } {
  const to = windowStart(now);
  return { from: new Date(to.getTime() - STALE_RANGE_DAYS * DAY_MS), to };
}

/**
 * Task 2.18 — consultations modified since `from` (OBSERVADO on
 * `/consultation/`, 2.1), for the stale-pending view. Deliberately NO
 * `modified__lte`: it is neither declared nor measured, and with it a row
 * edited mid-read LEAVES the set under `ordering=-modified`, shifting the
 * later pages up and skipping one row at a page boundary (a silent false
 * negative). Without it an edited row moves to page 1 (already read): the
 * later pages shift down and repeat a row, which the caller dedupes. The cost
 * is the queue window's pages too; `staleConsultationsInRange` drops them
 * before any child read.
 */
export const fetchConsultationsModifiedSince = (from: Date, token: string, deadline?: Deadline) =>
  firstPage(
    "/consultation/",
    token,
    provetConsultationRawSchema,
    false,
    `&modified__gte=${encodeURIComponent(toProvetDateParam(from))}`,
    undefined,
    deadline,
  );

/**
 * H-16 — Provet's master item catalog.
 *
 * `windowed` is FALSE, and that is the whole point rather than a default left
 * alone. Filtering a catalog by `modified__gte` would reproduce, one layer
 * down, the exact defect H-16 exists to remove: an item nobody has edited in
 * the last N days would drop out of `provetItems`, and `reconcileMapping`
 * would then delete its saved mapping without a word. The queue is scoped by
 * time because "recent consultations" is a real requirement; a catalog is not.
 *
 * One call, not seven: `/item/` is the polymorphic base of the six type
 * endpoints — measured 2026-09-18, identical id sets. See
 * `docs/DISENO_H16_CATALOGO.md` §2.
 */
export const fetchCatalogItems = (token: string, deadline?: Deadline) =>
  firstPage("/item/", token, provetCatalogItemRawSchema, false, "", CATALOG_PAGE_SIZE, deadline);

/**
 * Task 2.17 — ids per request. `scripts/medir-h1.ts` measured 1–1,000 real
 * (repeated) ids against the live tenant, all HTTP 200, URL ≤ 4,926 characters;
 * 200 ids leaves a wide margin under that. Above it, `fetchByIds` reads in
 * SERIAL batches of at most this many ids (never in parallel: the rate limit
 * counts calls, not time).
 */
const ID_BATCH_SIZE = 200;

/**
 * Task 2.17 — hard ceiling in BATCHES (20 × 200 = 4,000 ids), replacing the
 * old 800-id ceiling that failed the whole read. A real clinic is never
 * expected to reach it inside one sync window, so hitting it is itself a signal
 * something else is wrong (e.g. a misconfigured `PROVET_SYNC_WINDOW_DAYS`).
 * Same fail-loud pattern as `MAX_RECORDS` above — never truncate silently,
 * which would under-bill a consultation with nothing on screen to show it.
 */
const MAX_ID_BATCHES = 20;

/**
 * Corte C (2026-10-14, 🔴 bloqueo de la cola) — the id ceiling the batching
 * above enforces, in IDS. `fetchByIds` keeps it whatever batch size a caller
 * picks, so a smaller batch never lowers the fail-loud ceiling.
 */
const MAX_BATCHED_IDS = MAX_ID_BATCHES * ID_BATCH_SIZE;

/** How a `fetchByIds` caller splits and schedules its batches. */
interface BatchPlan {
  /** Ids per request (default `ID_BATCH_SIZE`). */
  batchSize: number;
  /** Batches in flight at once (default 1 = serial). */
  concurrency: number;
}

/**
 * Called once per batch that completed, with the ids it asked for and the
 * records it got (before `keep`). Lets a caller keep the batches that DID
 * finish when the read as a whole fails (e.g. a 429 in another batch).
 */
export type BatchListener<T> = (ids: string[], records: T[]) => void;
const SERIAL_PLAN: BatchPlan = { batchSize: ID_BATCH_SIZE, concurrency: 1 };

/**
 * Corte C (2026-10-14) — `/invoicerow/` only. Measured on production 5904
 * (`docs/apis/EVIDENCIA_APIS.md §2.11`): ~12,5 rows per invoice, ~150 window invoices
 * ⇒ ~1.900 rows ⇒ ~38 pages of 50 that, in ONE serial `next` chain after the
 * rest of the fan-out (0,6–1,5 s each), spent the 60 s `QUEUE_BUDGET_MS`.
 * 20 invoices ≈ 250 rows ≈ 5 pages per chain; 4 chains at once ⇒ ~10 page
 * latencies for that window instead of ~38. The WEIGHT is unchanged (same
 * pages, plus at most one partial page per batch): parallelism moves the burst
 * inside Provet's 60-s sliding window, it does not add calls. Ceiling: still
 * `MAX_BATCHED_IDS`, and a failed batch still fails the whole read.
 */
const INVOICE_ROW_PLAN: BatchPlan = { batchSize: 20, concurrency: 4 };

/**
 * Task 2.11 — the one place that builds an `<filter>=<id,id,…>` read: ids
 * trimmed, blanks dropped, deduped; an EMPTY set returns `[]` without calling
 * Provet (an empty value was never measured). Task 2.17: above `ID_BATCH_SIZE`
 * unique ids the read goes in serial batches sharing the same deadline, results
 * concatenated; more than `MAX_ID_BATCHES` batches throws `errorCode` — never a
 * truncated read. A batch that fails fails the whole read (never partial data).
 * Calls per endpoint = batches × pages.
 * `fetchInvoiceRowsForInvoices`, `fetchInvoicesForConsultations` and the
 * client/patient/phone fetchers below all go through it, so the dedupe and the
 * ceiling are not copied. Unwindowed on purpose (no `modified__gte`: trap #1).
 * `keep` is the optional client-side filter for a filter Provet may ignore.
 */
async function fetchByIds<S extends z.ZodTypeAny>(
  path: string,
  filterName: string,
  ids: ReadonlyArray<string | null | undefined>,
  schema: S,
  errorCode: string,
  token: string,
  deadline?: Deadline,
  keep?: (record: z.infer<S>, wanted: Set<string>) => boolean,
  plan: BatchPlan = SERIAL_PLAN,
  onBatch?: BatchListener<z.infer<S>>,
): Promise<z.infer<S>[]> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => (id ?? "").trim()).filter((id) => id.length > 0)),
  );
  if (uniqueIds.length === 0) return [];
  if (uniqueIds.length > MAX_BATCHED_IDS) {
    throw new ProvetApiError(
      errorCode,
      `El lote de ${filterName} (${uniqueIds.length} ids) superó el techo de seguridad de ${MAX_BATCHED_IDS} (${MAX_ID_BATCHES} lotes de ${ID_BATCH_SIZE}) — ver H-1 en docs/PROJECT_STATE.md.`,
    );
  }
  const batches: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += plan.batchSize) batches.push(uniqueIds.slice(i, i + plan.batchSize));
  // Results land by batch index, so the concatenation is the same as the
  // serial read whatever order the batches finish in. `next` is shared by the
  // workers; JS runs each check-and-increment without interleaving.
  const results: z.infer<S>[][] = new Array(batches.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < batches.length) {
      const index = next++;
      if (deadline && deadline.remainingMs() <= 0) throw budgetExhausted(path);
      results[index] = await firstPage(
        path,
        token,
        schema,
        false,
        `&${filterName}=${encodeURIComponent(batches[index].join(","))}`,
        undefined,
        deadline,
      );
      onBatch?.(batches[index], results[index]);
    }
  };
  const workers = Array.from({ length: Math.min(plan.concurrency, batches.length) }, () =>
    worker().catch((err: unknown) => {
      // The first failure stops the other workers from starting new batches.
      failed = true;
      throw err;
    }),
  );
  await Promise.all(workers);
  const records = results.flat();
  if (!keep) return records;
  const wanted = new Set(uniqueIds);
  return records.filter((r) => keep(r, wanted));
}

/**
 * H-1 — filtered fetch of invoice lines, replacing the old unfiltered
 * `fetchInvoiceRows` (which pulled `/invoicerow/` whole — up to 50,000 rows
 * per the MAX_RECORDS ceiling above — every poll). `invoice__in` is a
 * DOCUMENTADO **and** OBSERVADO Provet filter for this collection
 * (docs/apis/EVIDENCIA_APIS.md §2.9: `invoice__in=11,48` → 8 rows vs 223 unfiltered),
 * unlike `consultationitem?consultation=` on the sibling collection, which is
 * accepted and silently ignored.
 *
 * Design (sesión 14, `medir-h1.ts` data): one call per poll for a normal
 * window; task 2.17 batches above 200 ids in series. See `ID_BATCH_SIZE` and
 * `MAX_ID_BATCHES` for the batching and the fail-loud ceiling.
 *
 * Deliberately unwindowed (no `modified__gte`), same reasoning as
 * `fetchInvoicesForConsultation`/`fetchCreditNotesInProvet`: an invoice row
 * last touched months ago still belongs to a consultation modified today.
 *
 * `invoiceIds` is deduped and blank entries are dropped before building the
 * query. An EMPTY id list returns `[]` without ever calling Provet — sending
 * `invoice__in=` with no value is not the same request as omitting the
 * filter, but nothing in this codebase has measured what an empty value
 * actually does server-side, and guessing here is exactly the class of
 * mistake H-1 exists to remove. A caller with no invoices for this poll has
 * no invoice rows to join either way.
 */
export async function fetchInvoiceRowsForInvoices(
  invoiceIds: string[],
  token: string,
  deadline?: Deadline,
  onBatch?: BatchListener<z.infer<typeof provetInvoiceRowRawSchema>>,
): Promise<z.infer<typeof provetInvoiceRowRawSchema>[]> {
  return fetchByIds(
    "/invoicerow/",
    "invoice__in",
    invoiceIds,
    provetInvoiceRowRawSchema,
    "invoice_batch_too_large",
    token,
    deadline,
    undefined,
    INVOICE_ROW_PLAN,
    onBatch,
  );
}

/**
 * C-12 — filtered fetch for the server-side re-derivation of a single
 * consultation's Provet total inside `POST /api/invoices`, so that check
 * cannot be evaded by a client-controlled `expectedTotal`.
 *
 * `consultation__is` is DOCUMENTADO (declared in the OpenAPI schema,
 * `docs/apis/EVIDENCIA_APIS.md` §2.9) but not OBSERVADO — nobody has measured it
 * against a live response (its sibling `consultation__in` is: 3 of 52,
 * §2.14). This function does NOT assume the filter narrowed the result.
 *
 * Task 2.9 — it now filters client-side itself, by `consultation` → this id
 * (§H 2.8): if Provet ignores the filter, this pays bytes and returns the same
 * set, never a different one. A credit note always carries
 * `consultation: null` (C-1), so this set is DISJOINT from the
 * `credit_note__is` fetchers below: no caller has to dedupe their union.
 * Callers that need the total still filter again
 * (`resolveConsultationInvoiceTotal`); that is harmless.
 */
export async function fetchInvoicesForConsultation(
  consultationId: string,
  token: string,
  deadline?: Deadline,
): Promise<z.infer<typeof provetInvoiceRawSchema>[]> {
  const invoices = await firstPage(
    "/invoice/",
    token,
    provetInvoiceRawSchema,
    false,
    `&consultation__is=${encodeURIComponent(consultationId)}`,
    undefined,
    deadline,
  );
  return invoices.filter((inv) => extractId(inv.consultation) === consultationId);
}

/**
 * Task 2.9 (C-19) — the invoices of a SET of consultations, for the
 * credit-note queue (the ordinaries its credit notes reverse). Task 2.10
 * reuses it for the sync window (`fetchQueueInvoices`).
 *
 * `consultation__in` is DOCUMENTADO and OBSERVADO (`docs/apis/EVIDENCIA_APIS.md §2.14`,
 * 3 of 52). Same shape as `fetchInvoiceRowsForInvoices`: ids deduped and
 * blank ones dropped; an EMPTY set returns `[]` without calling Provet (an
 * empty `consultation__in=` was never measured); more than
 * `MAX_ID_BATCHES` batches throws — never a truncated batch. The
 * client-side filter by `consultation` always runs, so a Provet that ignores
 * the filter costs bytes, not a different answer.
 */
export async function fetchInvoicesForConsultations(
  consultationIds: string[],
  token: string,
  deadline?: Deadline,
): Promise<z.infer<typeof provetInvoiceRawSchema>[]> {
  return fetchByIds(
    "/invoice/",
    "consultation__in",
    consultationIds,
    provetInvoiceRawSchema,
    "consultation_batch_too_large",
    token,
    deadline,
    (inv, wanted) => wanted.has(extractId(inv.consultation) ?? ""),
  );
}

/**
 * Task 2.10 — every `/invoice/` record the consultation queue joins for the
 * consultations of the sync window, replacing the whole-table `fetchInvoices`
 * whose ids made H-1's `invoice__in` ceiling count the clinic's ENTIRE
 * history (> 800 invoices ever → every poll 502).
 *
 * `buildQueueFromProvet` reads two kinds of record per consultation C:
 *  - `consultation` → C: the header (`total`), the ordinary side of
 *    `findFullReversal`, and the rows mapped by `consultation`;
 *  - `credit_note` with `original_consultation` → C: `hasCreditNote`, the
 *    credit-note side of `findFullReversal` (which needs their ROWS too).
 * The first set comes from `fetchInvoicesForConsultations`; the second from
 * `fetchCreditNotes` (unwindowed, like 2.8: a credit note last modified
 * before the window still reverses a consultation inside it) narrowed here.
 *
 * The union must be DISJOINT: `findFullReversal` requires exactly one
 * ordinary and SUMS partial credit notes, so a record seen twice changes the
 * verdict (the 2.8 test: −40.000 × 2 blocking a legitimate 80.000 invoice).
 * A credit note always carries `consultation: null` (C-1), but rather than
 * rely on that, a credit note whose `consultation` is already in the window is
 * left to the first set — disjoint by construction, no id key needed.
 *
 * Not covered, same as the measured invariant the mapper already relies on
 * (C-1, 52 of 52): an ORDINARY invoice carrying `original_consultation`.
 *
 * Empty window → `[]` without calling Provet. Over `MAX_ID_BATCHES` batches of
 * consultations → `consultation_batch_too_large` (fail-loud, never
 * truncated); the ceiling now means what its comment says — a window, not
 * the clinic's history.
 */
export async function fetchQueueInvoices(
  consultationIds: string[],
  token: string,
  deadline?: Deadline,
): Promise<z.infer<typeof provetInvoiceRawSchema>[]> {
  const inWindow = new Set(consultationIds.map((id) => id.trim()).filter((id) => id.length > 0));
  if (inWindow.size === 0) return [];
  const [ordinary, creditNotes] = await Promise.all([
    fetchInvoicesForConsultations([...inWindow], token, deadline),
    fetchCreditNotes(token, deadline),
  ]);
  // `hasRealCreditNote` called, not copied (same reason as
  // `fetchCreditNotesForConsultation`): the queue keeps exactly the credit
  // notes the emission gate would count for a window consultation.
  const windowCreditNotes = creditNotes.filter((inv) => {
    const cid = extractId(inv.original_consultation);
    return (
      cid !== null &&
      inWindow.has(cid) &&
      hasRealCreditNote(cid, [inv]) &&
      !inWindow.has(extractId(inv.consultation) ?? "")
    );
  });
  return [...ordinary, ...windowCreditNotes];
}

/**
 * Task 2.11 — the queue's children, by id instead of whole tables.
 * `/client/?id__in`, `/patient/?id__in` and `/phonenumber/?client__in` are
 * OBSERVADOS (2.1); `/phonenumber/?id__in` is NOT (never use it). No
 * `modified__gte` on any of them (trap #1: a client untouched for months still
 * owns today's consultation). A client or patient missing from the answer
 * shows as «Cliente desconocido» / «Paciente desconocido» on screen, so a
 * filter Provet ignored costs bytes only: the mapper looks records up by id.
 * Callers pass `extractId(...)` of the consultations' relations; `null`s and
 * blanks are dropped by `fetchByIds`.
 */
export const fetchClientsByIds = (ids: ReadonlyArray<string | null>, token: string, deadline?: Deadline) =>
  fetchByIds("/client/", "id__in", ids, provetClientRawSchema, "client_batch_too_large", token, deadline);
export const fetchPatientsByIds = (ids: ReadonlyArray<string | null>, token: string, deadline?: Deadline) =>
  fetchByIds("/patient/", "id__in", ids, provetPatientRawSchema, "patient_batch_too_large", token, deadline);
export const fetchPhoneNumbersByClients = (clientIds: ReadonlyArray<string | null>, token: string, deadline?: Deadline) =>
  fetchByIds(
    "/phonenumber/",
    "client__in",
    clientIds,
    provetPhoneNumberRawSchema,
    "phone_batch_too_large",
    token,
    deadline,
    (ph, wanted) => wanted.has(extractId(ph.client) ?? ""),
  );

/**
 * H-14 — credit notes recorded in Provet within the sync window, for the
 * annulment detector (`@/mappers/annulmentDetector`).
 *
 * `credit_note__is` is a DOCUMENTADO Provet filter (`docs/apis/API_PROVET_CLOUD_GUIAS.md`,
 * `docs/apis/EVIDENCIA_APIS.md §2.9`), so this asks Provet directly instead of fetching
 * every invoice and filtering `credit_note` client-side.
 *
 * `windowed = true` here scopes `/invoice/` by ITS OWN `modified`, not a
 * child resource inheriting a parent's window (the under-billing trap
 * documented on `firstPage` above does not apply: nothing is joined against a
 * consultation-scoped set here). Reuses the same `PROVET_SYNC_WINDOW_DAYS`
 * convention as the rest of the app rather than inventing a second window.
 */
export const fetchCreditNotesInProvet = (token: string, deadline?: Deadline) =>
  firstPage(
    "/invoice/",
    token,
    provetInvoiceRawSchema,
    true,
    "&credit_note__is=true",
    undefined,
    deadline,
  );
/**
 * Task 2.9 (C-19) — EVERY credit note in Provet, unwindowed: the base of
 * `fetchCreditNotesForConsultation` (emission), the partial credit note's
 * re-derivation and the credit-note queue.
 *
 * `credit_note__is=true` is the only working narrowing (OBSERVADO, 8 of 52,
 * `docs/apis/EVIDENCIA_APIS.md §2.14`), so this grows with the tenant's credit notes,
 * never with its invoices. Deliberately UNWINDOWED, unlike
 * `fetchCreditNotesInProvet`: a credit note last modified before the sync
 * window can still reverse an invoice this app emitted (C-18) or still be
 * pending in the queue — dropping it is the silent over-declaration C-19
 * exists to prevent.
 *
 * Filtered client-side by `credit_note === true` ALWAYS: if Provet ever
 * ignores the filter, this pays bytes and returns the same set.
 */
export async function fetchCreditNotes(
  token: string,
  deadline?: Deadline,
): Promise<z.infer<typeof provetInvoiceRawSchema>[]> {
  const creditNotes = await firstPage(
    "/invoice/",
    token,
    provetInvoiceRawSchema,
    false,
    "&credit_note__is=true",
    undefined,
    deadline,
  );
  return creditNotes.filter((inv) => inv.credit_note === true);
}

/**
 * Task 2.8 (C-18/C-19) — the credit notes that reverse ONE consultation, for
 * the emission route's `hasRealCreditNote` + `findFullReversal`, replacing the
 * unfiltered `fetchInvoices` that cost 20 · ceil(N / 1000) of `/invoice/`'s
 * weight per emission.
 *
 * Provet has no server-side filter for "credit notes of this consultation":
 * the link is `original_consultation` (a credit note's own `consultation` is
 * always null, C-1), and both `original_consultation__is|in` and
 * `credit_note_original_invoice__is|in` are accepted and IGNORED — measured
 * 2026-10-02, `docs/apis/EVIDENCIA_APIS.md §2.14`. So this is `fetchCreditNotes` (all
 * of them, unwindowed: missing one here is a C-18 false negative — the gross
 * invoice emitted with no human confirmation) narrowed client-side.
 *
 * The client-side filter IS `hasRealCreditNote`'s predicate, called per row
 * rather than copied (`credit_note === true` AND `original_consultation` →
 * this id): the fetcher can never drop a credit note the gate would count.
 */
export async function fetchCreditNotesForConsultation(
  consultationId: string,
  token: string,
  deadline?: Deadline,
): Promise<z.infer<typeof provetInvoiceRawSchema>[]> {
  const creditNotes = await fetchCreditNotes(token, deadline);
  return creditNotes.filter((inv) => hasRealCreditNote(consultationId, [inv]));
}
