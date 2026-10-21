"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { formatCOP } from "@/mappers/consultationQueue";
import { externalMatchDialogText, siigoDayLabel } from "@/mappers/externalMatchView";
import type { ExternalInvoiceMatch } from "@/schemas/invoiceRequest";

interface ExternalInvoiceMatchDialogProps {
  /** `null` = closed. The FVs of the 409, as the server named them. */
  matches: readonly ExternalInvoiceMatch[] | null;
  busy: boolean;
  /** Re-send the emission confirming exactly these FV names. */
  onConfirm: (names: string[]) => void;
  onCancel: () => void;
}

/**
 * F.8 (mockup F-09) — «Puede que ya esté facturada en Siigo Nube». The live
 * Siigo search found hand-made FVs of this customer, total and days: nothing
 * was sent. «Emitir de todos modos» stays off until the box is ticked; a new
 * set from the server (an FV made meanwhile) remounts it unticked.
 */
export function ExternalInvoiceMatchDialog({ matches, busy, onConfirm, onCancel }: ExternalInvoiceMatchDialogProps) {
  const names = (matches ?? []).map((m) => m.name);
  return <MatchDialogBody key={names.join("|")} matches={matches} busy={busy} onConfirm={onConfirm} onCancel={onCancel} />;
}

function MatchDialogBody({ matches, busy, onConfirm, onCancel }: ExternalInvoiceMatchDialogProps) {
  const [checked, setChecked] = useState(false);
  const list = matches ?? [];
  const names = list.map((m) => m.name);
  const text = externalMatchDialogText(names);
  return (
    <ConfirmDialog
      open={matches !== null}
      title="Puede que ya esté facturada en Siigo Nube"
      summary={
        <div className="space-y-2">
          <p>{text.lead}</p>
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="text-muted">
                <th className="py-1 pr-3 font-medium">Factura</th>
                <th className="py-1 pr-3 font-medium">Fecha</th>
                <th className="py-1 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {list.map((m) => (
                <tr key={m.name} className="border-t border-grid-line">
                  <td className="py-1 pr-3 font-medium text-slate-text">{m.name}</td>
                  <td className="py-1 pr-3 text-slate-text">{siigoDayLabel(m.date)}</td>
                  <td className="py-1 text-right tabular-nums text-slate-text">{formatCOP(m.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      }
      consequence="Si ya está facturada, no emita: cerrar esta ventana no envía nada a la DIAN."
      confirmLabel="Emitir de todos modos"
      busyLabel="Emitiendo…"
      cancelLabel="No emitir"
      tone="danger"
      busy={busy}
      confirmDisabled={!checked}
      onConfirm={() => onConfirm(names)}
      onCancel={onCancel}
    >
      <label className="flex items-start gap-2 text-[13px] text-slate-text">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0 accent-clinical-blue"
          checked={checked}
          disabled={busy}
          onChange={(e) => setChecked(e.target.checked)}
        />
        <span>{text.check}</span>
      </label>
    </ConfirmDialog>
  );
}
