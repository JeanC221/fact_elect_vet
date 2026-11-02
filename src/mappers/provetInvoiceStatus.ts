import type { ProvetInvoiceRaw } from "@/schemas/provetApi";

/**
 * Corte C (2026-10-14) — Provet's invoice lifecycle (`docs/apis/API_PROVET_CLOUD_GUIAS.md §1.1`, EVIDENCIA §2.8-f):
 * 0 Draft, 1 Sent, 2 Open, 3 Finalized, 4 Invoicing, 99 Voided. Only a Finalized invoice is a closed sale
 * (Jean, 2026-10-14: «es una venta, esa venta se factura»). Production 5904 measured 42 Draft invoices in the
 * 5-day window carrying 11,668 rows — running accounts (hospitalisations) that keep adding charges; emitting
 * one would bill a sale that is not over.
 */
export const PROVET_INVOICE_FINALIZED = "3";

export function isFinalizedProvetInvoice(invoice: Pick<ProvetInvoiceRaw, "status">): boolean {
  return invoice.status.trim() === PROVET_INVOICE_FINALIZED;
}
