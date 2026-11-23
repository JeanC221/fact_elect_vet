import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";

/**
 * How a Provet credit note is named on screen. The number the staff sees in Provet's «Devoluciones» is the note's own
 * `invoice_number` (measured 2026-11-23: 212 of 212 notes, 11 digits, no prefix; `id` — the URL's key — never equals it).
 * `id` stays the technical key of claims and marks. Without a number (a draft, or an old answer) the label says so and keeps
 * the internal id between parentheses: it is never passed off as the number. Pure.
 */
export function creditNoteLabel(item: Pick<CreditNoteQueueItem, "provetCreditNoteId" | "creditNoteNumber">): string {
  const number = item.creditNoteNumber?.trim();
  return number ? `Devolución ${number}` : `Devolución sin número (Provet #${item.provetCreditNoteId})`;
}
