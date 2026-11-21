import type { ProvetInvoiceRaw } from "@/schemas/provetApi";
import { invoiceIdOf, originalInvoiceIdOf } from "@/mappers/creditNoteOriginal";

/**
 * V8.5 — «esta factura tiene una NC real de Provet», POR FACTURA (consulta o
 * venta de mostrador). The NC of an invoice are the documents with
 * `credit_note === true` whose `credit_note_original_invoice` names it: the
 * native link (70/70 NC, H-14; required on an NC since V8.2). Never
 * `original_consultation` (0 of 23 counter-sale NC carry it, H-16) and never
 * the sign of a total (H-17a: NC 22379). Pure, O(n).
 *
 * NC de NC (H-17b, Q7 «manual, fuera de la app»): it links to the NC, so it is
 * never an NC of the invoice; and it does NOT net the invoice's NC away — the
 * invoice still «has an NC» and is handled by hand. It is reported apart so
 * the message can say so. The NC's `status` is not read, as in `hasRealCreditNote`:
 * a voided NC has not been measured (no lo sé) and blocking is the safe side.
 * `hasRealCreditNote` (consultationInvoiceTotal.ts)
 * keeps the consultation join for the consultation emission path, unchanged.
 */

export interface InvoiceCreditNotes {
  /** Provet ids of the NC whose link names the invoice, deduped, in input order. */
  creditNoteIds: string[];
  /** Provet ids of the NC whose link names one of `creditNoteIds` (NC de NC). */
  creditNotesOfCreditNotesIds: string[];
}

/** V8.7 — an NC is never the original of an emission or an annulment: caller bug, named so a route answers 409. */
export class CreditNoteAsOriginalError extends Error {
  constructor(readonly provetInvoiceId: string) {
    super(`El documento Provet #${provetInvoiceId} es una nota crédito, no una factura: no se emite ni se anula desde la app.`);
    this.name = "CreditNoteAsOriginalError";
  }
}

export function invoiceCreditNotes(original: ProvetInvoiceRaw, invoices: readonly ProvetInvoiceRaw[]): InvoiceCreditNotes {
  const originalId = invoiceIdOf(original);
  if (original.credit_note) throw new CreditNoteAsOriginalError(originalId);
  const creditNotes = invoices.filter((i) => i.credit_note === true);
  const seen = new Set<string>([originalId]);
  const linkedTo = (ids: ReadonlySet<string>): string[] => {
    const out: string[] = [];
    for (const i of creditNotes) {
      const id = invoiceIdOf(i);
      if (!seen.has(id) && ids.has(originalInvoiceIdOf(i) ?? "")) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  };
  const creditNoteIds = linkedTo(new Set([originalId]));
  // The chain of NC de NC, followed to its end; `seen` stops a cycle.
  const ofCreditNotes: string[] = [];
  for (let level = linkedTo(new Set(creditNoteIds)); level.length; level = linkedTo(new Set(level))) ofCreditNotes.push(...level);
  return { creditNoteIds, creditNotesOfCreditNotesIds: ofCreditNotes };
}

export function hasRealCreditNoteOfInvoice(original: ProvetInvoiceRaw, invoices: readonly ProvetInvoiceRaw[]): boolean {
  return invoiceCreditNotes(original, invoices).creditNoteIds.length > 0;
}

/**
 * V1.5 — a counter sale with a Provet NC is not emitted (plan V §2, guard
 * «Venta con NC de Provet ⇒ no emitir»). Thrown before the claim and before Siigo.
 */
export class InvoiceHasCreditNoteError extends Error {
  constructor(
    readonly documentKey: string,
    readonly provetCreditNoteIds: string[],
    readonly creditNotesOfCreditNotesIds: string[],
  ) {
    const list = (ids: string[]) => ids.map((id) => `#${id}`).join(", ");
    super(
      `La factura ${documentKey} tiene nota(s) crédito en Provet (${list(provetCreditNoteIds)}). ` +
        "No se emite desde la app: revise en Provet qué quedó vendido y factúrelo a mano en Siigo Nube si corresponde." +
        (creditNotesOfCreditNotesIds.length
          ? ` Además, la nota crédito fue revertida por otra (${list(creditNotesOfCreditNotesIds)}); ese caso se resuelve a mano, fuera de la app.`
          : "") +
        " No se envió nada a Siigo y la factura no quedó bloqueada.",
    );
    this.name = "InvoiceHasCreditNoteError";
  }
}

export function assertNoCreditNoteOfInvoice(original: ProvetInvoiceRaw, invoices: readonly ProvetInvoiceRaw[]): void {
  const found = invoiceCreditNotes(original, invoices);
  if (found.creditNoteIds.length === 0) return;
  const documentKey = original.invoice_number?.trim() || `Provet #${invoiceIdOf(original)}`;
  throw new InvoiceHasCreditNoteError(documentKey, found.creditNoteIds, found.creditNotesOfCreditNotesIds);
}
