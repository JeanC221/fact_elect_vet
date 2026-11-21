import type { ProvetInvoiceRaw, ProvetInvoiceRowRaw } from "@/schemas/provetApi";
import { toCents } from "@/schemas/provet";
import { extractId } from "@/mappers/provetToQueue";
import { invoiceIdOf, originalInvoiceIdOf } from "@/mappers/creditNoteOriginal";
import { analyzeProvetCreditNote } from "@/mappers/partialCreditNote";

export { invoiceIdOf };

/**
 * §8.2 (decided by Jean 2026-09-22, pending the owner's confirmation): an
 * invoice reversed ENTIRELY before this app emits it was a typing error, not a
 * sale — nothing is emitted, no invoice and no credit note.
 *
 * C-16 (`detectFullReversal`, Σ items == 0) only sees a reversal whose
 * negative lines sit INSIDE the ordinary invoice; a NATIVE Provet credit note's
 * rows never reach `items` (C-18(a)) — measured 2026-09-22: consulta #10
 * (24.11 + NC −24.11) would have been emitted gross. This closes that.
 *
 * Reversed = one valid credit note classified `full`, OR valid partial credit
 * notes whose sum reaches the invoice total. Invalid credit notes never count
 * (shown as invalid, never guessed into a reversal). Pure.
 */
function reversalOf(
  original: ProvetInvoiceRaw,
  creditNotes: readonly ProvetInvoiceRaw[],
  rows: readonly ProvetInvoiceRowRaw[],
): { provetCreditNoteIds: string[] } | null {
  if (original.credit_note || creditNotes.length === 0) return null;
  const partialIds: string[] = [];
  let partialCents = 0;
  for (const creditNote of creditNotes) {
    const a = analyzeProvetCreditNote({ creditNote, creditNoteRows: rows, originalInvoice: original, originalRows: rows });
    if (a.kind === "full") return { provetCreditNoteIds: [a.provetCreditNoteId] };
    if (a.kind === "partial") {
      partialIds.push(a.provetCreditNoteId);
      partialCents += a.totalCents;
    }
  }
  // F-05 — no total, no full reversal: `analyzeProvetCreditNote` already refused every note of it.
  if (original.total_with_vat === null) return null;
  const invoiceCents = toCents(original.total_with_vat);
  return invoiceCents > 0 && partialCents >= invoiceCents ? { provetCreditNoteIds: partialIds } : null;
}

/**
 * V8.4 — §8.2 per INVOICE (consultation or counter sale): the credit notes are
 * those whose `credit_note_original_invoice` names `original` (70/70 NC carry
 * it, H-14). An NC of an NC links to the NC, so it never counts here (Q7).
 */
export function findFullReversalOfInvoice(
  original: ProvetInvoiceRaw,
  invoices: readonly ProvetInvoiceRaw[],
  rows: readonly ProvetInvoiceRowRaw[],
): { provetCreditNoteIds: string[] } | null {
  const id = invoiceIdOf(original);
  return reversalOf(original, invoices.filter((i) => i.credit_note && originalInvoiceIdOf(i) === id), rows);
}

/**
 * The consultation queue's and the invoice route's entry, contract unchanged:
 * exactly one ordinary invoice of the consultation (else `null` — the C-12
 * ambiguity guard owns that case) and the NC whose `original_consultation` is it.
 */
export function findFullReversal(
  consultationId: string,
  invoices: readonly ProvetInvoiceRaw[],
  rows: readonly ProvetInvoiceRowRaw[],
): { provetCreditNoteIds: string[] } | null {
  const ordinary = invoices.filter((i) => !i.credit_note && extractId(i.consultation) === consultationId);
  if (ordinary.length !== 1) return null;
  return reversalOf(ordinary[0], invoices.filter((i) => i.credit_note && extractId(i.original_consultation) === consultationId), rows);
}
