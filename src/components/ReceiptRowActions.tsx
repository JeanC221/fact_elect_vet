"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { COPIED_LABEL, COPY_FAILED_LABEL, COPY_NUMBER_LABEL, RECEIPT_DONE_BUTTON, receiptConfirmQuestion } from "@/mappers/creditModeView";

/**
 * The receipt buttons of an accepted credit invoice's row (Jean, 2026-11-21): «Copiar número» and «Recibo hecho» sit beside «Ver»
 * and «PDF». «Recibo hecho» keeps its two steps, and while it asks, the question takes the whole cell. Without `onConfirm`
 * (phone, read-only) only «Copiar número» shows. `onConfirm` resolves `true` when the server saved the mark (the caller refreshes the row).
 */
export function ReceiptRowActions({ invoiceNumber, onConfirm, children }: { invoiceNumber: string; onConfirm?: () => Promise<boolean>; children: ReactNode }) {
  const [step, setStep] = useState<"idle" | "asking" | "saving">("idle");
  const [copied, setCopied] = useState<"idle" | "ok" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invoiceNumber);
      setCopied("ok");
    } catch {
      setCopied("failed"); // no clipboard (insecure context / denied): say so; the number is on screen in the row
    }
  };
  const confirm = async () => {
    setStep("saving");
    if (!(await onConfirm?.())) setStep("asking"); // not saved: ask again, the row keeps its «pendiente»
  };
  if (step === "idle") {
    return (
      <div className="flex items-center justify-end gap-1">
        <Button variant="secondary" size="sm" onClick={() => void copy()}>{copied === "ok" ? COPIED_LABEL : copied === "failed" ? COPY_FAILED_LABEL : COPY_NUMBER_LABEL}</Button>
        {onConfirm && <Button variant="secondary" size="sm" onClick={() => setStep("asking")}>{RECEIPT_DONE_BUTTON}</Button>}
        {children}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-end gap-1 whitespace-normal">
      <span role="status" className="max-w-[300px] text-right text-xs text-slate-text">{receiptConfirmQuestion(invoiceNumber)}</span>
      <span className="flex items-center gap-1">
        <Button size="sm" variant="primary" disabled={step === "saving"} onClick={() => void confirm()}>{step === "saving" ? "Guardando…" : "Sí, ya lo hice"}</Button>
        <Button size="sm" variant="secondary" autoFocus disabled={step === "saving"} onClick={() => setStep("idle")}>Cancelar</Button>
      </span>
    </div>
  );
}
