"use client";

import { useId } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { inputClasses } from "@/components/ui/Field";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { creditNoteLabel } from "@/mappers/creditNoteLabel";
import { creditNoteAmount } from "@/mappers/creditNoteQueueSummary";
import { outsideMarkDialogCopy } from "@/mappers/creditNoteOutsideMark";

interface Props {
  item: CreditNoteQueueItem | null;
  /** Client · patient of the row, when the page knows them. */
  clientPatient?: string;
  siigoNumber: string;
  onSiigoNumberChange: (value: string) => void;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * «Ya la hice en Siigo»: confirms a LOCAL note. The app cannot check that the credit note exists in Siigo, and says so.
 * NP5: the text says why the row is done outside the app (before the app / on credit / mode not confirmed).
 */
export function CreditNoteOutsideDialog({ item, clientPatient, siigoNumber, onSiigoNumberChange, busy, error, onConfirm, onCancel }: Props) {
  const fieldId = useId();
  const amount = item ? creditNoteAmount(item.totalCents) : null;
  const copy = item ? outsideMarkDialogCopy(item) : null;
  return (
    <ConfirmDialog
      open={item !== null}
      tone="primary"
      focusSelector="[data-initial-focus]"
      title="Marcar como hecha en Siigo"
      subtitle={item ? `${creditNoteLabel(item)}${amount ? ` · ${amount}` : ""}` : undefined}
      summary={clientPatient ? <span className="font-semibold">{clientPatient}</span> : undefined}
      consequence={copy?.consequence}
      error={error}
      confirmLabel="Marcar como hecha"
      busyLabel="Guardando…"
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <div className="space-y-1">
        <label htmlFor={fieldId} className={`block text-[13px] text-slate-text ${copy?.numberHint ? "font-semibold" : "font-medium"}`}>Número de la nota crédito en Siigo <span className="font-normal text-muted">(opcional)</span></label>
        <input id={fieldId} data-initial-focus className={inputClasses()} value={siigoNumber} maxLength={40} autoComplete="off" disabled={busy} onChange={(e) => onSiigoNumberChange(e.target.value)} placeholder="Ej. NC-1-123" aria-describedby={copy?.numberHint ? `${fieldId}-hint` : undefined} />
        {copy?.numberHint && <p id={`${fieldId}-hint`} className="text-[12px] text-slate-text">{copy.numberHint}</p>}
      </div>
    </ConfirmDialog>
  );
}
