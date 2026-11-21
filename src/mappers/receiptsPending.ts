import { formatCOP } from "@/mappers/consultationQueue";
import type { InvoiceHistoryRow } from "@/mappers/invoiceHistory";
import type { StateNote } from "@/mappers/dianStateNote";
import { creditReceiptNotice, receiptDoneNote } from "@/mappers/creditModeView";

/**
 * Plan O · O9 (mockup `docs/ui/mockups/18-recibos.html`, R-03/R-04) — the «Recibos por hacer» view of the Historial:
 * credit invoices whose receipt of payment («recibo de abono») nobody has marked yet. Presentation only, pure; the server
 * filter is `RECEIPTS_PENDING_WHERE` (`@/services/historyReceiptsSql`) and must keep the same criterion as `isReceiptPending`.
 */

/** Credit invoice, accepted or waiting for the DIAN, with no «Recibo hecho». A credit note (full or partial) never is. */
export function isReceiptPending(
  r: Pick<InvoiceHistoryRow, "paymentMode" | "documentKind" | "status" | "receiptConfirmedAt">,
): boolean {
  return (
    r.paymentMode === "credito" &&
    !r.receiptConfirmedAt &&
    (r.status === "Accepted" || r.status === "Draft") &&
    r.documentKind !== "credit_note" &&
    r.documentKind !== "partial_credit_note"
  );
}

export const RECEIPTS_FILTER_NAME = "Recibos por hacer";
export const receiptsFilterLabel = (count: number): string => `${RECEIPTS_FILTER_NAME} (${count})`;

/** Like «Sin cobro» and «Falta mapear» in the queue: it disappears with nothing pending, unless it is the selected one. */
export const receiptsFilterVisible = (count: number, selected: boolean): boolean => count > 0 || selected;

/** The line next to the filter: how much is left to pay in, in how many invoices. */
export function receiptsSummary(count: number, total: number): string {
  const one = count === 1;
  return `${formatCOP(total)} por abonar en ${count} ${one ? "factura" : "facturas"}. ${one ? "Hágalo en Siigo Nube y márquelo." : "Hágalos en Siigo Nube y marque cada uno."}`;
}

/** The form of payment the row really has: «Pendiente» is the placeholder `buildInvoiceHistory` writes when there is none, not a form of payment. */
export function receiptPaymentMethod(r: Pick<InvoiceHistoryRow, "paymentMethod">): string | undefined {
  const m = r.paymentMethod.trim();
  return m === "" || m === "Pendiente" ? undefined : m;
}

export const RECEIPTS_EMPTY_TITLE = "No hay recibos por hacer";
export const RECEIPTS_EMPTY_BODY = "Todas las facturas a crédito ya tienen su recibo de abono.";

/** «17/11/26 10:42» in Colombia time (UTC-5), never the browser's zone. */
export function formatReceiptIssued(at: Date): string {
  const parts = new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Bogota" }).formatToParts(new Date(at));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}`;
}

/**
 * The receipt line under the DIAN badge of a credit invoice's row: «pendiente» (amber) until someone presses «Recibo hecho», then the
 * dated note. `null` for anything that is not a credit invoice waiting for or holding a receipt (same criterion as `isReceiptPending`).
 */
export function receiptStateNote(r: Pick<InvoiceHistoryRow, "paymentMode" | "documentKind" | "status" | "receiptConfirmedAt" | "paymentMethod" | "total" | "invoiceNumber" | "invoiceId">): StateNote | null {
  const credit = r.paymentMode === "credito" && r.documentKind !== "credit_note" && r.documentKind !== "partial_credit_note" && (r.status === "Accepted" || r.status === "Draft");
  if (!credit) return null;
  if (r.receiptConfirmedAt) return { tone: "muted", text: receiptDoneNote(r.receiptConfirmedAt) };
  return { tone: "warn", text: creditReceiptNotice(r.invoiceNumber ?? r.invoiceId, { total: r.total, paymentMethod: receiptPaymentMethod(r) }).title };
}
