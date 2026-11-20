import type { z } from "zod";
import type { provetInvoiceRawSchema } from "@/schemas/provetApi";
import { createInvoiceRowCache } from "./invoiceRowCache";
import { ttlFlight } from "./ttlFlight";

type ProvetInvoice = z.infer<typeof provetInvoiceRawSchema>;

/**
 * M.13 — how long one Provet read of the credit-note queue is shared. Measured
 * on production (M.11): a cold read is ~99 calls (91 of `/invoicerow/`) and,
 * uncached, every Dashboard load of every PC paid all of it. With 30 s each
 * instance does at most 2 reads/min per distinct input, whatever the number of
 * devices. No env var on purpose.
 */
export const CREDIT_NOTE_QUEUE_CACHE_TTL_MS = 30_000;

/**
 * Provet data ONLY, per instance (Vercel Fluid), same scope as `queueReadCache`.
 * `invoice_claims` / `credit_note_claims` are NOT cached: the route reads them on
 * every request and crosses them with these values, so a claim written by
 * another PC shows up at once; only the Provet side can be up to 30 s old
 * (rows up to `INVOICE_ROW_CACHE_MAX_AGE_MS`, as in the consultation queue).
 * Emission routes never import this: they re-read Provet on every request.
 *
 * - `creditNotes`: every credit note (unwindowed), key = a constant.
 * - `ordinaries`: the ordinary invoices of the consultations the claims leave to
 *   analyse, key = those ids sorted (a claim change that alters the set reads
 *   afresh instead of serving another set's data).
 * - `originals`: V8.3 — originals read one by one (`fetchInvoicesByIdOneByOne`),
 *   key = those ids sorted, same rule as `ordinaries`.
 * - `rowCache`: its OWN instance — `rowsFor` evicts what it is not asked for, so
 *   sharing the consultation queue's would make both routes evict each other.
 */
export const creditNoteQueueCache = {
  creditNotes: ttlFlight<"all", ProvetInvoice[]>(CREDIT_NOTE_QUEUE_CACHE_TTL_MS),
  ordinaries: ttlFlight<string, ProvetInvoice[]>(CREDIT_NOTE_QUEUE_CACHE_TTL_MS),
  originals: ttlFlight<string, ProvetInvoice[]>(CREDIT_NOTE_QUEUE_CACHE_TTL_MS),
  rowCache: createInvoiceRowCache(),
  clear() {
    this.creditNotes.clear();
    this.ordinaries.clear();
    this.originals.clear();
    this.rowCache.clear();
  },
};
