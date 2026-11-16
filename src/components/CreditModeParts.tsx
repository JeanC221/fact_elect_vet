import { Lock, Receipt } from "lucide-react";
import { alertClasses } from "@/components/ui/Alert";
import { CREDIT_FIELD_HELP, CREDIT_FIELD_LABEL, creditReceiptNotice } from "@/mappers/creditModeView";

/**
 * P4/A2 · T9 — pieces of the credit-invoice UI (`docs/ui/mockups/15-credito-a2.html`).
 * Rendering only: the texts come from `@/mappers/creditModeView`.
 */

/** «Forma de pago» of the Quick-Edit drawer in credit mode: read-only, the mode is the clinic's setting, not a reception choice. */
export function CreditPaymentField({ id, labelClass, boxClass }: { id: string; labelClass: string; boxClass: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span id={`${id}-label`} className={labelClass}>Forma de pago</span>
      <div id={id} role="textbox" aria-readonly="true" aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`} className={`${boxClass} flex items-center justify-between gap-1 bg-cool-grey text-muted`} data-testid="credit-payment-field">
        <span className="min-w-0 truncate">{CREDIT_FIELD_LABEL}</span>
        <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      </div>
      <p id={`${id}-help`} className="text-xs text-muted">{CREDIT_FIELD_HELP}</p>
    </div>
  );
}

/** The persistent reminder under a credit invoice: it never closes by itself (the app cannot make the receipt). */
export function CreditReceiptAlert({ invoiceNumber }: { invoiceNumber: string }) {
  const n = creditReceiptNotice(invoiceNumber);
  return (
    <div className={alertClasses("warn")} role="status" data-testid="credit-receipt-notice">
      <Receipt className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <div className="font-semibold">{n.title}</div>
        <p className="mt-0.5">{n.detail}</p>
      </div>
    </div>
  );
}
