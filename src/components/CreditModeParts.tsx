"use client";

import { useState } from "react";
import { Check, Lock, Receipt } from "lucide-react";
import { alertClasses } from "@/components/ui/Alert";
import { Button, buttonClasses } from "@/components/ui/Button";
import {
  COPIED_LABEL, COPY_NUMBER_LABEL, CREDIT_FIELD_HELP, CREDIT_FIELD_LABEL, OPEN_SIIGO_LABEL, RECEIPT_DONE_BUTTON, SIIGO_NUBE_URL,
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
  return (
    <div className={alertClasses("warn")} data-testid="credit-receipt-notice">
      <Receipt className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {/* Only the text is a live region: the buttons changing state must not re-announce the reminder. */}
      <div className="min-w-0 grow" role="status">
        <div className="font-semibold">{n.title}</div>
        <p className="mt-0.5">{n.detail}</p>
        {onConfirm && step !== "idle" && <p className="mt-1 font-medium">{receiptConfirmQuestion(invoiceNumber)}</p>}
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <a href={SIIGO_NUBE_URL} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: "secondary", size: "sm" })}>{OPEN_SIIGO_LABEL}</a>
          <Button variant="secondary" size="sm" onClick={() => void copy()}>{copied ? COPIED_LABEL : COPY_NUMBER_LABEL}</Button>
        </div>
      </div>
      {onConfirm && (step === "idle" ? (
        <Button variant="secondary" size="sm" onClick={() => setStep("asking")}>{RECEIPT_DONE_BUTTON}</Button>
      ) : (
        <div className="flex shrink-0 gap-1.5">
          <Button variant="primary" size="sm" disabled={step === "saving"} onClick={() => void confirm()}>{step === "saving" ? "Guardando…" : "Sí, ya lo hice"}</Button>
          <Button variant="secondary" size="sm" disabled={step === "saving"} onClick={() => setStep("idle")}>Cancelar</Button>
        </div>
      ))}
    </div>
  );
}
