import type { InvoicePaymentMode } from "@/mappers/paymentMode";

/**
 * P4/A2 · T9 (`docs/PLAN_A2_FACTURA_CREDITO.md` §5-§6) — what the UI says about
 * an invoice's payment mode. Presentation only: the control that refuses a
 * credit note of a credit or unknown invoice is the server (`creditModeBlock`).
 * Pure.
 */
export const CREDIT_FIELD_LABEL = "Crédito — abono en Siigo Nube";
export const CREDIT_FIELD_HELP = "La factura sale con vencimiento el mismo día. El abono se registra en Siigo Nube.";

export interface CreditModeBlockView {
  /** Short badge text for the credit-note queue. */
  label: string;
  /** Why «Anular» is off (the 409 text of plan §5, without «No se envió nada»). */
  annul: string;
  /** Why «Emitir nota crédito» is off. */
  creditNote: string;
}

const CREDIT: CreditModeBlockView = {
  label: "Factura a crédito",
  annul: "Esta factura se emitió a crédito y tiene (o tendrá) un recibo de abono en Siigo. Anúlela en Siigo Nube con la contadora.",
  creditNote: "Esta factura se emitió a crédito y tiene (o tendrá) un recibo de abono en Siigo. La nota crédito se hace en Siigo Nube con la contadora.",
};

const UNKNOWN: CreditModeBlockView = {
  label: "Forma de pago sin confirmar",
  annul: "No se pudo confirmar cómo se emitió esta factura. Anúlela en Siigo Nube con la contadora, o pida al administrador reparar el historial.",
  creditNote: "No se pudo confirmar cómo se emitió esta factura. Haga la nota crédito en Siigo Nube con la contadora, o pida al administrador reparar el historial.",
};

/** `null` only for `contado`; `credito` and an absent mode (`undefined`/`null`) block, as the server does (fail-closed). */
export function creditModeBlockView(mode: InvoicePaymentMode | null | undefined): CreditModeBlockView | null {
  if (mode === "contado") return null;
  return mode === "credito" ? CREDIT : UNKNOWN;
}

/** The persistent reminder under a credit invoice (plan §6, `AUDIT_REPORT.md` §20.10). */
export function creditReceiptNotice(invoiceNumber: string): { title: string; detail: string } {
  return {
    title: `Haga el recibo de abono a la ${invoiceNumber} en Siigo Nube`,
    detail: "En Siigo Nube: Recibo de caja → abono a esa factura. Cuando lo haya hecho, pulse «Recibo hecho».",
  };
}

/** P4/A2 «Recibo hecho» — the button, its inline confirmation, and the note left once marked (date in Bogotá). */
export const RECEIPT_DONE_BUTTON = "Recibo hecho";
export const receiptConfirmQuestion = (invoiceNumber: string): string =>
  `¿Ya hizo en Siigo Nube el recibo de abono a la ${invoiceNumber}, por el total?`;
export function receiptDoneNote(at: Date): string {
  const day = new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric" }).format(at);
  return `Recibo de abono hecho · ${day}`;
}
