import { z } from "zod";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema, provetClientRawSchema, provetPhoneNumberRawSchema } from "@/schemas/provetApi";
import { extractId } from "@/mappers/provetToQueue";
import {
  firstPage,
  toProvetDateParam,
  windowStart,
  fetchClientsByIds,
  fetchInvoiceRowsForInvoices,
  fetchPhoneNumbersByClients,
} from "./provetApi";
import type { Deadline } from "./httpTimeout";

/**
 * V1.2 (docs/PLAN_VENTAS_MOSTRADOR.md) — read side of the counter sales
 * (ventas de mostrador): invoices with `countersale: true`, which carry
 * `consultation: null` and so never reach the queue through `/consultation/`.
 *
 * Two reads, both scoped by the queue's own window (`windowStart`, the one
 * boundary shared with the consultations):
 *  - Finalized (status 3) by `invoice_date__gte` — the date that matters for
 *    the billing cutoff (EVIDENCIA §2.15, PV3: the filter is honoured).
 *  - Drafts (status 0) by `modified__gte` — a draft has no `invoice_date` and
 *    no number (H-3); they only ever show in «Otras» (D-1).
 * `countersale__is=true` is MEDIDO (47/47, H-2). The filters still run again
 * client-side, so a Provet that ignores one costs bytes, never a different
 * answer; `credit_note` rows never pass (a credit note is not a sale).
 *
 * Fail loud, never partial: a `next` chain that does not end throws
 * `too_many_pages`; more invoices than the batch ceiling throws
 * `invoice_batch_too_large`; a failed child batch fails the whole read.
 * Children go through the same by-id fetchers as the queue (unwindowed: a
 * client or row untouched for months still belongs to today's sale, trap #1).
 * The app only reads here: nothing is written to Provet.
 */
export interface CounterSaleRead {
  finalized: z.infer<typeof provetInvoiceRawSchema>[];
  drafts: z.infer<typeof provetInvoiceRawSchema>[];
  clients: z.infer<typeof provetClientRawSchema>[];
  phones: z.infer<typeof provetPhoneNumberRawSchema>[];
  rows: z.infer<typeof provetInvoiceRowRawSchema>[];
}

type Invoice = z.infer<typeof provetInvoiceRawSchema>;

const PROVET_FINALIZED = "3";
const PROVET_DRAFT = "0";

/** Only counter sales of the wanted status; a credit note is never one. */
const keep = (status: string) => (inv: Invoice) =>
  inv.countersale && !inv.credit_note && inv.status.trim() === status;

/** One invoice per id: `ordering=-modified` shifts pages when a row is edited mid-read. */
function dedupe(invoices: Invoice[]): Invoice[] {
  const seen = new Map<string, Invoice>();
  for (const inv of invoices) if (!seen.has(inv.id)) seen.set(inv.id, inv);
  return [...seen.values()];
}

export async function fetchCounterSales(token: string, deadline?: Deadline): Promise<CounterSaleRead> {
  const since = encodeURIComponent(toProvetDateParam(windowStart()));
  const base = "&countersale__is=true";
  const [finRaw, draftRaw] = await Promise.all([
    firstPage("/invoice/", token, provetInvoiceRawSchema, false, `${base}&status__is=${PROVET_FINALIZED}&invoice_date__gte=${since}`, undefined, deadline),
    firstPage("/invoice/", token, provetInvoiceRawSchema, false, `${base}&status__is=${PROVET_DRAFT}&modified__gte=${since}`, undefined, deadline),
  ]);
  const finalized = dedupe(finRaw).filter(keep(PROVET_FINALIZED));
  const drafts = dedupe(draftRaw).filter(keep(PROVET_DRAFT));
  const sales = [...finalized, ...drafts];
  if (sales.length === 0) return { finalized, drafts, clients: [], phones: [], rows: [] };

  const wanted = new Set(sales.map((s) => s.id));
  const clientIds = sales.map((s) => extractId(s.client));
  const [rows, clients, phones] = await Promise.all([
    fetchInvoiceRowsForInvoices([...wanted], token, deadline),
    fetchClientsByIds(clientIds, token, deadline),
    fetchPhoneNumbersByClients(clientIds, token, deadline),
  ]);
  return {
    finalized,
    drafts,
    clients,
    phones,
    // `invoice__in` is DOCUMENTADO and OBSERVADO; a row of another invoice is dropped, never joined.
    rows: rows.filter((r) => wanted.has(extractId(r.invoice) ?? "")),
  };
}
