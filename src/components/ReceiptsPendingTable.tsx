"use client";

import { useState } from "react";
import { buttonClasses, Button } from "@/components/ui/Button";
import { OPEN_SIIGO_LABEL, RECEIPT_DONE_BUTTON, SIIGO_NUBE_URL, receiptConfirmQuestion } from "@/mappers/creditModeView";
import { formatCOP } from "@/mappers/consultationQueue";
import type { InvoiceHistoryRow } from "@/mappers/invoiceHistory";
import { formatReceiptIssued, receiptPaymentMethod } from "@/mappers/receiptsPending";
import { TH_CLASS, THEAD_CLASS, THEAD_ROW_CLASS } from "./tableHeadStyle";

/**
 * Plan O · O9 (mockup `18-recibos.html` R-03) — the «Recibos por hacer» table of the Historial. Rendering only: the rows are
 * already the pending ones (`isReceiptPending`), the texts come from `@/mappers/receiptsPending` and `creditModeView`.
 * «Recibo hecho» keeps its two steps; without `onConfirm` (phone, read-only) there is no such button.
 */
const TD = "px-2.5 py-1.5 align-middle";
const NOTE = "mt-0.5 max-w-[190px] truncate text-xs font-normal text-muted";

function ReceiptActions({ r, onConfirm }: { r: InvoiceHistoryRow; onConfirm?: (invoiceId: string) => Promise<boolean> }) {
  const [step, setStep] = useState<"idle" | "asking" | "saving">("idle");
  const number = r.invoiceNumber ?? r.invoiceId;
  const confirm = async () => {
    setStep("saving");
    if (!(await onConfirm?.(r.invoiceId))) setStep("asking");
  };
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {step !== "idle" && <span className="text-xs font-medium text-slate-text" role="status">{receiptConfirmQuestion(number)}</span>}
      <a href={SIIGO_NUBE_URL} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: "secondary", size: "sm" })}>{OPEN_SIIGO_LABEL}</a>
      {onConfirm && (step === "idle" ? (
        <Button variant="primary" size="sm" onClick={() => setStep("asking")}>{RECEIPT_DONE_BUTTON}</Button>
      ) : (
        <>
          <Button variant="primary" size="sm" disabled={step === "saving"} onClick={() => void confirm()}>{step === "saving" ? "Guardando…" : "Sí, ya lo hice"}</Button>
          <Button variant="secondary" size="sm" disabled={step === "saving"} onClick={() => setStep("idle")}>Cancelar</Button>
        </>
      ))}
    </div>
  );
}

export function ReceiptsPendingTable({ rows, onConfirm, busy = false }: { rows: InvoiceHistoryRow[]; onConfirm?: (invoiceId: string) => Promise<boolean>; busy?: boolean }) {
  return (
    <table className="w-full border-collapse text-[13px]" aria-busy={busy}>
      <thead className={THEAD_CLASS}>
        <tr className={THEAD_ROW_CLASS}>
          <th className={TH_CLASS}>Factura</th>
          <th className={TH_CLASS}>Cliente</th>
          <th className={TH_CLASS}>Paciente</th>
          <th className={`${TH_CLASS} text-right`}>Abonar</th>
          <th className={TH_CLASS}>Forma real del pago</th>
          <th className={TH_CLASS}>Emitida</th>
          <th className={`${TH_CLASS} text-right`}><span className="sr-only">Acciones</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const method = receiptPaymentMethod(r);
          return (
            <tr key={r.invoiceId} className="h-11 border-b border-grid-line hover:bg-cool-grey">
              <td className={`${TD} whitespace-nowrap font-semibold text-slate-text`} title={r.invoiceId}>
                {r.invoiceNumber ?? r.invoiceId}
                <div className={NOTE}>Factura · a crédito</div>
              </td>
              <td className={TD}>
                <div className="max-w-[190px] truncate text-slate-text" title={r.clientName}>{r.clientName}</div>
                <div className={NOTE} title={r.clientDoc}>{r.clientDoc}</div>
              </td>
              <td className={`${TD} text-slate-text`}>{r.patientName}</td>
              <td className={`${TD} whitespace-nowrap text-right font-medium tabular-nums text-slate-text`}>{formatCOP(r.total)}</td>
              <td className={`${TD} text-slate-text`}>
                {method || <span className="text-muted">—</span>}
                {method && <div className={NOTE}>pago en Provet</div>}
              </td>
              <td className={`${TD} whitespace-nowrap text-slate-text`}>{formatReceiptIssued(r.emittedAt)}</td>
              <td className={`${TD} text-right`}><ReceiptActions r={r} onConfirm={onConfirm} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
