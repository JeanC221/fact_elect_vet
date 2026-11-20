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
 * A counter sale (`consultation: null`) never reaches this path until V1.5 gives it its own.
 */

export const EMISSION_DOCUMENT_MISMATCH_CODE = "provet_document_mismatch";

export class EmissionDocumentMismatchError extends Error {
  readonly code = EMISSION_DOCUMENT_MISMATCH_CODE;
  constructor(documentKey: string) {
    super(
      `La factura ${documentKey} de Provet ya no es la que la cola tenía para esta consulta (cambió el número ` +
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
