import { z } from "zod";
import { getSiigoJson, RateLimitWait } from "@/services/invoiceReconciliation";
import type { Deadline } from "@/services/httpTimeout";
import {
  byNumber,
  documentKeys,
  matchExternalInvoices,
  toIndexedInvoice,
  type ExternalMatchRow,
  type SiigoIndexedInvoice,
} from "@/mappers/siigoExternalMatch";
import { externalInvoiceMatchSchema, type ExternalInvoiceMatch } from "@/schemas/invoiceRequest";

/**
 * F.8 (`docs/AUDIT_REPORT.md` §19.2-B) — the live Siigo search of
 * `POST /api/invoices`, run before the claim and without any cache: has this
 * sale already been invoiced by hand in Siigo Nube? Same rule as the queue's
 * mark (F.5), on a fresh read of THIS customer's FVs.
 *
 * - Only `customer_identification` (EVIDENCIA §1.19 SG2, measured). No date
 *   filter: combined with it is NOT measured (§1.19, §19.6), and the F.5 rule
 *   applies the ±1 day itself. One GET per document variant, in parallel: the
 *   document as the FV would carry it, and a NIT with and without its DV.
 * - ≤ `LIVE_MATCH_MAX_PAGES` pages per variant. A full last page (a customer
 *   with more FVs than that), an FV of this customer that cannot be read or
 *   shown, a document with nothing comparable, or any failed read throw
 *   `ExternalCheckUnavailableError`: never read as «nothing found» (Q4: the
 *   route answers 503 and emits nothing).
 * - FVs to «consumidor final» (`222222222222`) of other customers are NOT
 *   searched live: that listing is not filterable by day with a measured
 *   filter, and an unfiltered one would block every emission. The queue's
 *   5-minute index (F.6/F.7) still marks them «Posible…».
 * - Separate module from `siigoInvoiceIndex.ts` on purpose: the emission route
 *   must not reach the queue's caches (`queueReadCache.test.ts`).
 * - R-F8: documents never leave this function; the result carries only FV number, day and total.
 */
export const LIVE_MATCH_MAX_PAGES = 3;
export const INVOICE_LIST_PAGE_SIZE = 100;

export type ExternalCheckFailure = "read_failed" | "truncated" | "unreadable";

export class ExternalCheckUnavailableError extends Error {
  constructor(
    readonly reason: ExternalCheckFailure,
    options?: { cause?: unknown },
  ) {
    super(
      reason === "truncated"
        ? "Siigo tiene más facturas de este cliente de las que la app puede revisar."
        : reason === "unreadable"
          ? "Siigo devolvió una factura de este cliente que la app no pudo leer."
          : "No se pudo leer Siigo.",
      options,
    );
    this.name = "ExternalCheckUnavailableError";
  }
}

/** A `GET /v1/invoices` page without `results`. Each caller maps it to its own error. */
export class InvalidInvoiceListingError extends Error {
  constructor() {
    super("El listado de facturas de Siigo no tiene el formato esperado.");
    this.name = "InvalidInvoiceListingError";
  }
}

/** GET of one Siigo path → JSON body; injectable for tests. Throws on any failure. */
export type SiigoGet = (path: string) => Promise<unknown>;

const listPageSchema = z.object({ results: z.array(z.unknown()) });

/**
 * Pages of a `GET /v1/invoices` listing, in order, until a short page or
 * `maxPages`. `pathPrefix` ends with `?…&` (or `?`). `complete` is false when
 * the last page read was still full. The one paging rule of the queue index
 * (F.6) and the live search (F.8).
 */
export async function readInvoicePages(
  pathPrefix: string,
  get: SiigoGet,
  maxPages: number,
): Promise<{ invoices: SiigoIndexedInvoice[]; complete: boolean }> {
  const invoices: SiigoIndexedInvoice[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const parsed = listPageSchema.safeParse(await get(`${pathPrefix}page=${page}&page_size=${INVOICE_LIST_PAGE_SIZE}`));
    if (!parsed.success) throw new InvalidInvoiceListingError();
    for (const raw of parsed.data.results) invoices.push(toIndexedInvoice(raw));
    if (parsed.data.results.length < INVOICE_LIST_PAGE_SIZE) return { invoices, complete: true };
  }
  return { invoices, complete: false };
}

export interface LiveMatchQuery {
  /** `payload.customer.identification`: the document the new FV would carry. */
  customerIdentification: string;
  isNit: boolean;
  /** Totals the hand-made FV could carry (Provet's header total and the payload's), deduplicated here. */
  totals: readonly number[];
  /** Provet `invoice_date` (F.2 `finalizedAt`); `null`/unreadable → match by document + total only. */
  finalizedAt: string | null;
}

/** `customer_identification` values to ask for: a NIT's digit variants, any other document as it is sent. */
function queryDocuments(query: LiveMatchQuery): string[] {
  const keys = documentKeys(query.customerIdentification, query.isNit);
  if (keys.length === 0) return [];
  return query.isNit ? keys : [query.customerIdentification.trim()];
}

/**
 * The FVs of Siigo that match this sale (F.5 rule), sorted by number, with
 * their day and total for the 409. Empty = none. Throws
 * `ExternalCheckUnavailableError` when the answer cannot be trusted.
 */
export async function findExternalMatches(query: LiveMatchQuery, get: SiigoGet): Promise<ExternalInvoiceMatch[]> {
  const documents = queryDocuments(query);
  if (documents.length === 0) throw new ExternalCheckUnavailableError("unreadable");
  let pages: { invoices: SiigoIndexedInvoice[]; complete: boolean }[];
  try {
    pages = await Promise.all(
      documents.map((doc) => readInvoicePages(`/v1/invoices?customer_identification=${encodeURIComponent(doc)}&`, get, LIVE_MATCH_MAX_PAGES)),
    );
  } catch (err) {
    throw new ExternalCheckUnavailableError("read_failed", { cause: err });
  }
  if (pages.some((p) => !p.complete)) throw new ExternalCheckUnavailableError("truncated");
  const invoices = pages.flatMap((p) => p.invoices);

  // One row per distinct total: the collision rule of F.5 is irrelevant here, only the union of names is used.
  const totals = [...new Set(query.totals.filter(Number.isFinite).map((t) => Math.round(t * 100)))];
  const rows: ExternalMatchRow[] = totals.map((cents, i) => ({
    id: `t${i}`,
    customerIdentification: query.customerIdentification,
    isNit: query.isNit,
    total: cents / 100,
    finalizedAt: query.finalizedAt,
  }));
  const { byRow, uncertain } = matchExternalInvoices(rows, invoices);
  if (uncertain.size > 0) throw new ExternalCheckUnavailableError("unreadable");

  const names = new Set<string>();
  for (const match of byRow.values()) {
    if (match.kind === "one") names.add(match.name);
    else if (match.kind === "many") match.names.forEach((n) => names.add(n));
  }
  const byName = new Map(invoices.map((fv) => [fv.name.trim(), fv]));
  return [...names].sort(byNumber).map((name) => {
    const fv = byName.get(name) as SiigoIndexedInvoice;
    // What the 409 can carry (F.8a schema): an FV the rule read but the dialog cannot show is not trusted (review #3).
    const shown = externalInvoiceMatchSchema.safeParse({ name, date: fv.date.trim(), total: fv.total });
    if (!shown.success) throw new ExternalCheckUnavailableError("unreadable");
    return shown.data;
  });
}

/** The route's `SiigoGet`: min(30 s, time left) per GET, one 429 wait for the whole search (`wait`). */
export function siigoGet(accessToken: string, partnerId: string, deadline: Deadline, wait: RateLimitWait = new RateLimitWait()): SiigoGet {
  return (path) => getSiigoJson(path, accessToken, partnerId, deadline, "las facturas del cliente en Siigo", wait);
}
