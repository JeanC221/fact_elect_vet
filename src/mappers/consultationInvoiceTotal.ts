import type { ProvetInvoiceRaw } from "@/schemas/provetApi";
import { extractId } from "@/mappers/provetToQueue";

/** Thrown when Provet reports no non-credit-note invoice for this consultation — nothing to verify the emission against. */
export class NoInvoiceForConsultationError extends Error {
  constructor(readonly consultationId: string) {
    super(
      `Provet no reporta ninguna factura para la consulta #${consultationId}. ` +
        `No se emite: no hay un total independiente contra el cual verificar el payload.`,
    );
    this.name = "NoInvoiceForConsultationError";
  }
}

/** Thrown when Provet reports more than one non-credit-note invoice for the same consultation — C-12 refuses to guess which is authoritative. */
export class AmbiguousConsultationInvoiceError extends Error {
  constructor(
    readonly consultationId: string,
    readonly count: number,
  ) {
    super(
      `Provet reporta ${count} facturas (no nota crédito) para la consulta #${consultationId}. ` +
        `No se emite: revise en Provet Cloud cuál es la correcta antes de reintentar.`,
    );
    this.name = "AmbiguousConsultationInvoiceError";
  }
}

export { PROVET_INVOICE_FINALIZED, isFinalizedProvetInvoice } from "@/mappers/provetInvoiceStatus";

/** Thrown when the consultation's ordinary invoice is not Finalized in Provet: the sale is still open. */
export class InvoiceNotFinalizedError extends Error {
  constructor(
    readonly consultationId: string,
    readonly status: string,
  ) {
    super(
      `La factura de Provet de la consulta #${consultationId} no está finalizada (estado ${status || "desconocido"}). ` +
        `No se emite: la venta sigue abierta en Provet. Finalícela en Provet y vuelva a intentarlo.`,
    );
    this.name = "InvoiceNotFinalizedError";
  }
}

/**
 * Audit 2026-11-04 (F-05) — Provet sent no `total_with_vat` for the invoice
 * being billed. Before the claim and before Siigo; never compared against 0
 * nor against `total`, which is the amount WITHOUT VAT.
 */
export class ProvetTotalMissingError extends Error {
  constructor(readonly consultationId: string) {
    super(
      `La factura de Provet de la consulta #${consultationId} no trae su total con IVA, así que no se puede comprobar ` +
        "que el documento coincida con lo cobrado. Revísela en Provet Cloud. No se envió nada a Siigo y la consulta no quedó bloqueada.",
    );
    this.name = "ProvetTotalMissingError";
  }
}

/** F-05 — the header total the C-11/C-12 checks compare against; `null` throws by name. */
export function provetInvoiceTotal(invoice: ProvetInvoiceRaw, consultationId: string): number {
  if (invoice.total_with_vat === null) throw new ProvetTotalMissingError(consultationId);
  return invoice.total_with_vat;
}

/**
 * C-12 — independently re-derive the Provet header total for `consultationId`
 * from a freshly fetched, server-controlled list of Provet invoices, so the
 * caller's `assertPayloadMatchesProvetTotal` check no longer depends on a
 * client-supplied `expectedTotal` that a crafted request could make agree
 * with a wrong `items` array.
 *
 * Mirrors `invoiceByConsultation` in `provetToQueue.ts` — same field
 * (`total_with_vat`; F-05: never `total`, which excludes VAT), same join key
 * (`extractId(inv.consultation)`).
 * `!inv.credit_note` is defense in depth, not the primary filter: a credit
 * note's `consultation` is always `null` per measured evidence, so it can
 * never match a real consultation id here regardless.
 *
 * Deliberately does NOT replicate `invoiceByConsultation`'s `Map.set`
 * "last one wins" behaviour for duplicates. More than one matching invoice
 * is a fiscal ambiguity — which one is correct is not this code's call.
 */
export function resolveConsultationInvoiceTotal(
  consultationId: string,
  invoices: readonly ProvetInvoiceRaw[],
): number {
  return provetInvoiceTotal(resolveConsultationInvoice(consultationId, invoices), consultationId);
}

/**
 * The one ordinary invoice behind `resolveConsultationInvoiceTotal` — same
 * filter, same refusals. Task 10.25: the emission reads its rows, so the total
 * and the lines are checked against the same invoice.
 */
export function resolveConsultationInvoice(
  consultationId: string,
  invoices: readonly ProvetInvoiceRaw[],
): ProvetInvoiceRaw {
  const matches = invoices.filter(
    (inv) => !inv.credit_note && extractId(inv.consultation) === consultationId,
  );
  if (matches.length === 0) throw new NoInvoiceForConsultationError(consultationId);
  if (matches.length > 1) throw new AmbiguousConsultationInvoiceError(consultationId, matches.length);
  return matches[0];
}

/**
 * C-15, layer D. Independently confirms — server-side, from freshly fetched
 * Provet data, never from anything the client sent — that at least one REAL
 * credit note backs this consultation, before the emission route is allowed
 * to honor a human's `netConfirmed` flag and skip
 * `assertPayloadMatchesProvetTotal`.
 *
 * Deliberately narrow: this answers "does a credit note exist for this
 * consultation", never "what is the correct net total" — the project has
 * already measured that the sign convention is NOT derivable
 * (`### Por qué C-15 NO netea la cabecera`, docs/PROJECT_STATE.md), so this
 * function must not attempt it. `netConfirmed` is what supplies that human
 * judgment; this function only gates WHETHER that judgment call was even
 * possible to make honestly.
 *
 * Same join C-1 already established and `resolveConsultationInvoiceTotal`
 * already reuses one hop of: a credit note's own `consultation` is always
 * null, so the link back to the reversed consultation is `original_consultation`.
 * `credit_note === true` is checked explicitly and separately from the id
 * match — an ordinary invoice that merely happens to carry a matching
 * `original_consultation` (measured: never populated on non-credit-notes,
 * but not re-verified here) must NOT be mistaken for the credit note that
 * justifies the bypass.
 */
export function hasRealCreditNote(
  consultationId: string,
  invoices: readonly ProvetInvoiceRaw[],
): boolean {
  return invoices.some(
    (inv) => inv.credit_note === true && extractId(inv.original_consultation) === consultationId,
  );
}
