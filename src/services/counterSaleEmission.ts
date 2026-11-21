import type { ProvetInvoiceRaw, ProvetInvoiceRowRaw } from "@/schemas/provetApi";
import type { DocumentKey } from "@/mappers/documentKey";
import { assertCounterSaleDocument, EmissionDocumentMismatchError, emissionSubject } from "@/mappers/emissionDocument";
import { isFinalizedProvetInvoice } from "@/mappers/provetInvoiceStatus";
import { assertNoCreditNoteOfInvoice, CreditNoteAsOriginalError, InvoiceHasCreditNoteError } from "@/mappers/invoiceCreditNote";
import { invoiceIdOf } from "@/mappers/creditNoteOriginal";
import { extractId } from "@/mappers/provetToQueue";
import { fetchCreditNotes, fetchInvoiceRowsForInvoices } from "./provetApi";
import { fetchInvoicesByIdOneByOne } from "./provetInvoiceDetail";
import type { Deadline } from "./httpTimeout";

/**
 * Plan V · V1.5 (`docs/PLAN_VENTAS_MOSTRADOR.md` §2, D-3) — the Provet side of emitting a counter sale
 * (venta de mostrador). A sale has no consultation (H-2), so nothing here reads Provet by consultation:
 *
 * 1. `readCounterSaleInvoice` — `GET /invoice/{id}/` of the id the request names (`fetchInvoicesByIdOneByOne`,
 *    V8.3: the read V8.1 measured on production). The record must be that invoice, by id AND number, and a
 *    counter sale (`assertCounterSaleDocument`), and Finalized (Corte C). The route then applies the billing
 *    cutoff on its `invoice_date`, the same rule as a consultation.
 * 2. `readCounterSaleAmounts` — after the cutoff: every Provet credit note (`fetchCreditNotes`, unwindowed, as
 *    the consultation path) and this sale's `/invoicerow/` rows, in parallel. An NC linked to the sale by
 *    `credit_note_original_invoice` blocks the emission outright (V8.5, by invoice; NC de NC does not net it,
 *    Q7) — there is no `netConfirmed` path for a sale. The total is `total_with_vat` (F-05); rows are kept
 *    whole (`sum_total` verbatim, none dropped; the route binds the payload lines to them, 10.25).
 *
 * Every refusal is before the claim and before Siigo: nothing held, nothing sent. A Provet read failure
 * propagates as `ProvetApiError` (fail loud; the route answers it as for a consultation).
 */

/** A refusal of the sale path, answered by the route with its own code and 409. */
export class CounterSaleEmissionError extends Error {
  constructor(
    readonly code: "provet_invoice_not_finalized" | "provet_total_missing" | "counter_sale_has_credit_note",
    message: string,
  ) {
    super(message);
    this.name = "CounterSaleEmissionError";
  }
}

export interface CounterSaleRequest {
  documentKey: DocumentKey;
  invoiceId: string;
}

const NOTHING_HELD = "No se envió nada a Siigo y la factura no quedó bloqueada.";

export async function readCounterSaleInvoice(request: CounterSaleRequest, token: string, deadline?: Deadline): Promise<ProvetInvoiceRaw> {
  // A non-numeric id can name no Provet invoice: the same «reload» 409, never a 502 «Provet» error.
  if (!/^[0-9]+$/.test(request.invoiceId)) throw new EmissionDocumentMismatchError(request.documentKey, "esta venta de mostrador");
  const [fresh] = await fetchInvoicesByIdOneByOne([request.invoiceId], token, deadline);
  // A 404: the sale the queue showed is gone from Provet — reload, never a guessed document.
  if (!fresh) throw new EmissionDocumentMismatchError(request.documentKey, "esta venta de mostrador");
  assertCounterSaleDocument(fresh, request);
  if (!isFinalizedProvetInvoice(fresh)) {
    throw new CounterSaleEmissionError(
      "provet_invoice_not_finalized",
      `La factura de Provet de ${emissionSubject(request.documentKey, null)} no está finalizada (estado ${fresh.status || "desconocido"}). ` +
        `No se emite: la venta sigue abierta en Provet. Finalícela en Provet y vuelva a intentarlo. ${NOTHING_HELD}`,
    );
  }
  return fresh;
}

export interface CounterSaleAmounts {
  /** `total_with_vat` of the sale: what the payload must add up to. */
  provetTotal: number;
  /** The sale's own `/invoicerow/` rows (a Provet that ignores `invoice__in` returns more). */
  rows: ProvetInvoiceRowRaw[];
}

export async function readCounterSaleAmounts(sale: ProvetInvoiceRaw, token: string, deadline?: Deadline): Promise<CounterSaleAmounts> {
  const saleId = invoiceIdOf(sale);
  const key = sale.invoice_number ?? `Provet #${saleId}`;
  const subject = emissionSubject(key, null);
  const [creditNotes, rows] = await Promise.all([
    fetchCreditNotes(token, deadline),
    fetchInvoiceRowsForInvoices([saleId], token, deadline).then((all) => all.filter((r) => extractId(r.invoice) === saleId)),
  ]);
  try {
    assertNoCreditNoteOfInvoice(sale, creditNotes);
  } catch (err) {
    if (err instanceof InvoiceHasCreditNoteError) throw new CounterSaleEmissionError("counter_sale_has_credit_note", err.message);
    // `readCounterSaleInvoice` already refused a credit note; reaching this is a caller bug, never a pass.
    if (err instanceof CreditNoteAsOriginalError) throw new EmissionDocumentMismatchError(key, "esta venta de mostrador");
    throw err;
  }
  if (sale.total_with_vat === null) {
    throw new CounterSaleEmissionError(
      "provet_total_missing",
      `La factura de Provet de ${subject} no trae su total con IVA, así que no se puede comprobar ` +
        `que el documento coincida con lo cobrado. Revísela en Provet Cloud. ${NOTHING_HELD}`,
    );
  }
  return { provetTotal: sale.total_with_vat, rows };
}
