"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, X } from "lucide-react";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { reasonOptionsForPartial } from "@/mappers/creditNoteQueueView";
import { PARTIAL_DEFAULT_DIAN_REASON } from "@/mappers/partialCreditNote";
import { formatCOP } from "@/mappers/consultationQueue";

/**
 * C-19 — confirm a PARTIAL credit note mirrored from Provet. One required
 * field: the DIAN concept (design §5). Provet does not record it and it is
 * not derivable, so it is suggested from the document's shape and a human
 * confirms it — the same pattern as the payment method in the Quick-Edit
 * drawer. Every decision lives in `@/mappers/creditNoteQueueView`.
 */
interface Props {
  item: CreditNoteQueueItem | null;
  isSubmitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirm: (reason: number, observations: string) => void;
}

const FIELD = "mt-1 w-full rounded-md border border-grid-line bg-pure-white px-2 py-1 text-sm text-slate-text focus:border-clinical-blue focus:outline-none disabled:opacity-50";

export function PartialCreditNoteDrawer({ item, isSubmitting, errorMessage, onClose, onConfirm }: Props) {
  const [reason, setReason] = useState<number>(PARTIAL_DEFAULT_DIAN_REASON);
  const [observations, setObservations] = useState("");

  useEffect(() => {
    if (item) {
      setReason(item.suggestedReason ?? PARTIAL_DEFAULT_DIAN_REASON);
      setObservations("");
    }
  }, [item]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [isSubmitting, onClose]);

  if (item === null) return null;
  const total = (item.totalCents ?? 0) / 100;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div className="flex w-[480px] max-w-full flex-col rounded-md border border-grid-line bg-pure-white">
        <header className="flex items-center justify-between border-b border-grid-line px-4 py-3">
          <h2 className="text-base font-semibold text-slate-text">Nota crédito parcial · Provet #{item.provetCreditNoteId}</h2>
          <button type="button" onClick={onClose} disabled={isSubmitting} aria-label="Cerrar" className="rounded-md p-1 text-muted hover:bg-cool-grey disabled:opacity-40">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="space-y-3 p-4">
          <div className="rounded-md border border-grid-line bg-cool-grey p-2 text-xs">
            <div className="text-muted">Consulta · Factura en Siigo</div>
            <div className="font-medium text-slate-text">#{item.consultationId} · {item.siigoInvoiceId}</div>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-grid-line text-muted">
                <th className="px-2 py-1 text-left font-medium">Línea acreditada</th>
                <th className="px-2 py-1 text-right font-medium">Cant.</th>
                <th className="px-2 py-1 text-right font-medium">Valor</th>
              </tr>
            </thead>
            <tbody>
              {item.lines.map((l) => (
                <tr key={l.provetRowId} className="border-b border-grid-line last:border-0">
                  <td className="px-2 py-1 text-slate-text">{l.name}</td>
                  <td className="px-2 py-1 text-right text-muted">x{l.quantity}</td>
                  <td className="px-2 py-1 text-right font-medium text-slate-text">{formatCOP(l.lineTotal)}</td>
                </tr>
              ))}
              <tr>
                <td className="px-2 py-1 font-semibold text-slate-text" colSpan={2}>Total nota crédito</td>
                <td className="px-2 py-1 text-right font-semibold text-slate-text">{formatCOP(total)}</td>
              </tr>
            </tbody>
          </table>
          <div>
            <label htmlFor="nc-reason" className="text-xs font-medium text-muted">Motivo DIAN (obligatorio)</label>
            <select id="nc-reason" value={reason} onChange={(e) => setReason(Number(e.target.value))} className={FIELD} disabled={isSubmitting}>
              {reasonOptionsForPartial().map((o) => (
                <option key={o.code} value={o.code} disabled={o.disabled}>
                  {o.label}{o.disabled ? " (use Anular)" : ""}
                </option>
              ))}
            </select>
            <p className="mt-1 text-2xs text-muted">Sugerido por la forma del documento; confírmelo. Provet no registra el motivo.</p>
          </div>
          <div>
            <label htmlFor="nc-obs" className="text-xs font-medium text-muted">Observaciones (opcional)</label>
            <textarea id="nc-obs" value={observations} onChange={(e) => setObservations(e.target.value.slice(0, 400))} rows={2} className={FIELD} disabled={isSubmitting} />
          </div>
          <div className="flex items-start gap-2 rounded-md border border-status-draft-border bg-status-draft-bg px-2 py-2 text-xs text-status-draft-text">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
            <span>Genera una nota crédito en Siigo ante la DIAN por el valor de arriba. No es reversible.</span>
          </div>
          {errorMessage && (
            <div className="flex items-start gap-2 rounded-md border border-status-rejected-border bg-status-rejected-bg px-2 py-2 text-xs text-status-rejected-text" role="alert">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>
        <footer className="flex gap-2 border-t border-grid-line p-3">
          <button type="button" onClick={onClose} disabled={isSubmitting} className="flex-1 rounded-md border border-grid-line px-3 py-2 text-sm font-semibold text-muted hover:bg-cool-grey disabled:opacity-50">Cancelar</button>
          <button type="button" onClick={() => onConfirm(reason, observations.trim())} disabled={isSubmitting} className="inline-flex flex-1 items-center justify-center gap-2 rounded-md bg-clinical-blue px-3 py-2 text-sm font-semibold text-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active disabled:cursor-not-allowed disabled:opacity-50">
            {isSubmitting ? (<><Loader2 className="h-4 w-4 animate-spin" /> Emitiendo...</>) : "Emitir nota crédito"}
          </button>
        </footer>
      </div>
    </div>
  );
}
