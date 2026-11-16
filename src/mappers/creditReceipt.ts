import { UNHANDLED_EXCEPTION_CODE, type AuditDescriber } from "@/mappers/auditEvent";

/**
 * P4/A2 «Recibo hecho» (decisión B de Jean, 2026-11-16; `docs/ayuda/GUIA_CREDITO.md`).
 * Someone confirms that the cash receipt («recibo de caja de abono») of a credit
 * invoice was made in Siigo Nube; the History reminder then goes away. It never
 * touches Siigo or the DIAN: it is a note in `invoices`. Pure.
 */

/** What `confirmCreditReceipt` reads back: the mode, the mark before, and the new mark (null = nothing written). */
export interface ReceiptConfirmRow {
  payment_mode: string | null;
  before: Date | null;
  after: Date | null;
}

export interface ReceiptConfirmOutcome {
  status: 200 | 404 | 409;
  body: Record<string, unknown>;
}

export const NOT_CREDIT_INVOICE_MESSAGE =
  "Solo una factura emitida a crédito lleva recibo de abono. Esta no se marcó.";

/** `undefined` = no row. Already marked ⇒ 200 with the ORIGINAL date (idempotent, the first mark is kept). */
export function receiptConfirmOutcome(row: ReceiptConfirmRow | undefined): ReceiptConfirmOutcome {
  if (!row) {
    return { status: 404, body: { error: { code: "invoice_not_found", message: "Ese documento no está en el historial." } } };
  }
  if (row.payment_mode !== "credito") {
    return { status: 409, body: { error: { code: "not_credit_invoice", message: NOT_CREDIT_INVOICE_MESSAGE } } };
  }
  const at = row.before ?? row.after;
  // Fail loudly: a credit row the UPDATE did not mark and that had no mark cannot happen (same snapshot).
  if (!at) throw new Error("recibo de abono: la fila a crédito no quedó marcada");
  return { status: 200, body: { receiptConfirmedAt: at.toISOString(), alreadyConfirmed: row.before !== null } };
}

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Audit of `POST /api/invoice-history/[invoiceId]/receipt` (no `detail`: the id goes in `document_id`). */
export const describeCreditReceiptConfirm: AuditDescriber = ({ status, response }) => {
  const base = { event: "invoice.receipt_confirmed", http_status: status };
  if (status === null) return { ...base, outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  const documentId = typeof body.invoiceId === "string" ? body.invoiceId : null;
  if (status === 200) return { ...base, outcome: "ok", code: body.alreadyConfirmed === true ? "already_confirmed" : "confirmed", document_id: documentId };
  const code = asRecord(body.error).code;
  return { ...base, outcome: status === 409 || status === 404 || status === 400 ? "blocked" : "failed", code: typeof code === "string" ? code : null };
};
