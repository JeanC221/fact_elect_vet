import { extractId } from "@/mappers/provetToQueue";
import type { DocumentKey } from "@/mappers/documentKey";

/**
 * Plan V · V2.3 (`docs/PLAN_VENTAS_MOSTRADOR.md` §2, D-3) — the server never trusts the row's key.
 *
 * The request names the queue row's key (`documentKey`, Provet's `invoice_number` of the Finalized invoice),
 * the Provet invoice id and the Provet consultation. The route re-reads that consultation's invoices from
 * Provet (`fetchInvoicesForConsultation`, a fresh read of the same `/invoice/` records) and passes the one it
 * resolved here: it must be the invoice the request names, by id AND by number, and belong to that
 * consultation. Otherwise the emission stops before the claim and before Siigo (nothing held, nothing sent):
 * the claim, the history row, the audit and the Siigo marker would otherwise take a key that is not Provet's.
 *
 * Pure. Nothing is trimmed or defaulted: a number with spaces, blank or absent is a mismatch.
 * V1.5 — a counter sale has no consultation: `assertCounterSaleDocument`, on its `GET /invoice/{id}/`.
 */

export const EMISSION_DOCUMENT_MISMATCH_CODE = "provet_document_mismatch";

export class EmissionDocumentMismatchError extends Error {
  readonly code = EMISSION_DOCUMENT_MISMATCH_CODE;
  constructor(documentKey: string, about = "esta consulta") {
    super(
      `La factura ${documentKey} de Provet ya no es la que la cola tenía para ${about} (cambió el número ` +
        "o la factura en Provet). Cierre el panel y recargue la cola antes de facturar. " +
        "No se envió nada a Siigo y la factura no quedó bloqueada.",
    );
    this.name = "EmissionDocumentMismatchError";
  }
}

/** The fields of the freshly read Provet invoice this check needs (`ProvetInvoiceRaw` has them). */
export interface FreshProvetInvoice {
  id: string;
  url?: string | null;
  invoice_number: string | null;
  consultation: string | null;
}

export interface EmissionDocumentRequest {
  documentKey: DocumentKey;
  invoiceId: string;
  consultationId: string;
}

/** Returns the key the claim takes, or throws `EmissionDocumentMismatchError`. */
export function assertEmissionDocument(fresh: FreshProvetInvoice, request: EmissionDocumentRequest): DocumentKey {
  const freshId = extractId(fresh.url ?? null) ?? fresh.id;
  const sameInvoice = freshId === request.invoiceId;
  const sameNumber = fresh.invoice_number === request.documentKey;
  const sameConsultation = extractId(fresh.consultation) === request.consultationId;
  if (!sameInvoice || !sameNumber || !sameConsultation) throw new EmissionDocumentMismatchError(request.documentKey);
  return request.documentKey;
}

/** V1.5 — who an emission message names: the consultation by its Provet id, a counter sale by its invoice number. */
export function emissionSubject(documentKey: string, consultationId: string | null): string {
  return consultationId === null ? `${SALE_SUBJECT}${documentKey}` : `la consulta #${consultationId}`;
}
const SALE_SUBJECT = "la venta de mostrador ";

/** V1.5 — what «no quedó bloqueada» names for an `emissionSubject`: the consultation, or a sale's invoice. */
export function heldNoun(subject: string): "consulta" | "factura" {
  return subject.startsWith(SALE_SUBJECT) ? "factura" : "consulta";
}

/**
 * V1.5 (D-3) — the counter-sale twin: the record `GET /invoice/{id}/` returned must be that invoice (id AND
 * number) and a counter sale (`countersale: true`, not a credit note, no consultation). A consultation's
 * invoice sent with `consultationId: null` is refused here, so a sale's checks never replace a consultation's.
 */
export function assertCounterSaleDocument(
  fresh: FreshProvetInvoice & { countersale: boolean; credit_note: boolean },
  request: Omit<EmissionDocumentRequest, "consultationId">,
): DocumentKey {
  const isSale = fresh.countersale === true && fresh.credit_note === false && fresh.consultation === null;
  const sameInvoice = (extractId(fresh.url ?? null) ?? fresh.id) === request.invoiceId;
  if (!isSale || !sameInvoice || fresh.invoice_number !== request.documentKey) {
    throw new EmissionDocumentMismatchError(request.documentKey, "esta venta de mostrador");
  }
  return request.documentKey;
}
