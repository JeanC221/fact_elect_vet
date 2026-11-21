"use client";

import { useId } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { inputClasses } from "@/components/ui/Field";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { creditNoteAmount } from "@/mappers/creditNoteQueueSummary";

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

/** «Ya la hice en Siigo»: confirms a LOCAL note. The app cannot check that the credit note exists in Siigo, and says so. */
export function CreditNoteOutsideDialog({ item, clientPatient, siigoNumber, onSiigoNumberChange, busy, error, onConfirm, onCancel }: Props) {
  const fieldId = useId();
  const amount = item ? creditNoteAmount(item.totalCents) : null;
  return (
    <ConfirmDialog
      open={item !== null}
      tone="primary"
      title="Marcar como hecha en Siigo"
      subtitle={item ? `Devolución #${item.provetCreditNoteId}${amount ? ` · ${amount}` : ""}` : undefined}
      summary={clientPatient ? <span className="font-semibold">{clientPatient}</span> : undefined}
      consequence="Esta devolución dejará de aparecer en la lista. La app no puede comprobar que la nota crédito exista en Siigo: queda guardado quién la marcó y cuándo."
      error={error}
      confirmLabel="Marcar como hecha"
      busyLabel="Guardando…"
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <div className="space-y-1">
        <label htmlFor={fieldId} className="block text-[13px] font-medium text-slate-text">Número de la nota crédito en Siigo <span className="font-normal text-muted">(opcional)</span></label>
        <input id={fieldId} className={inputClasses()} value={siigoNumber} maxLength={40} autoComplete="off" disabled={busy} onChange={(e) => onSiigoNumberChange(e.target.value)} placeholder="Ej. NC-1-123" />
      </div>
    </ConfirmDialog>
  );
}
