"use client";

import { useState } from "react";
import { Check, Lock, Receipt } from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  COPIED_LABEL, COPY_NUMBER_LABEL, CREDIT_FIELD_HELP, CREDIT_FIELD_LABEL, RECEIPT_DONE_BUTTON,
  creditReceiptNotice, receiptConfirmQuestion, receiptDoneNote,
} from "@/mappers/creditModeView";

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

/**
 * The reminder under a credit invoice. It stays until someone confirms the receipt («Recibo hecho», two steps);
 * then only a short note remains. Without `onConfirm` (phone, read-only) there is no button.
 * `onConfirm` resolves `true` when the server saved the mark (the caller refreshes the row).
 */
export function CreditReceiptAlert({ invoiceNumber, total, paymentMethod, confirmedAt, onConfirm }: { invoiceNumber: string; total?: number; paymentMethod?: string; confirmedAt?: Date; onConfirm?: () => Promise<boolean> }) {
  const [step, setStep] = useState<"idle" | "asking" | "saving">("idle");
  const [copied, setCopied] = useState(false);
  if (confirmedAt) {
    return <p className="flex items-center gap-1 text-xs text-muted" data-testid="credit-receipt-done"><Check className="h-3.5 w-3.5" aria-hidden="true" />{receiptDoneNote(confirmedAt)}</p>;
  }
  const n = creditReceiptNotice(invoiceNumber, total === undefined ? undefined : { total, paymentMethod });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invoiceNumber);
      setCopied(true);
    } catch {
      setCopied(false); // no clipboard (insecure context / denied): the number is on screen in the title
    }
  };
  const confirm = async () => {
    setStep("saving");
    if (!(await onConfirm?.())) setStep("asking");
  };
  const asking = onConfirm !== undefined && step !== "idle";
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-md border border-status-draft-border bg-status-draft-bg px-3 py-1.5 text-[13px] text-status-draft-text" data-testid="credit-receipt-notice">
      <Receipt className="h-4 w-4 shrink-0" aria-hidden="true" />
      {/* Only the text is a live region: the buttons changing state must not re-announce the reminder. */}
      <div className="min-w-0 grow font-semibold" role="status">{asking ? receiptConfirmQuestion(invoiceNumber) : n.title}</div>
      <div className="flex shrink-0 items-center gap-1.5">
        {!asking && <Button variant="secondary" size="sm" onClick={() => void copy()}>{copied ? COPIED_LABEL : COPY_NUMBER_LABEL}</Button>}
        {onConfirm && (step === "idle" ? (
          <Button variant="secondary" size="sm" onClick={() => setStep("asking")}>{RECEIPT_DONE_BUTTON}</Button>
        ) : (
          <>
            <Button variant="primary" size="sm" disabled={step === "saving"} onClick={() => void confirm()}>{step === "saving" ? "Guardando…" : "Sí, ya lo hice"}</Button>
            <Button variant="secondary" size="sm" disabled={step === "saving"} onClick={() => setStep("idle")}>Cancelar</Button>
          </>
        ))}
      </div>
    </div>
  );
}
