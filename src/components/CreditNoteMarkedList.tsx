"use client";

import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { creditNoteLabel } from "@/mappers/creditNoteLabel";
import { creditNoteAmount } from "@/mappers/creditNoteQueueSummary";
import { creditNoteOriginView } from "@/mappers/creditNoteOriginView";
import type { CreditNoteRowContext } from "@/components/CreditNoteQueuePanel";
import { Button } from "@/components/ui/Button";

interface Props {
  /** Only the rows marked «Ya la hice en Siigo». */
  items: readonly CreditNoteQueueItem[];
  ctx: (item: CreditNoteQueueItem) => CreditNoteRowContext;
  /** Absent = «Deshacer» is not offered. */
  onUnmark?: (item: CreditNoteQueueItem) => void;
  /** The credit note being un-marked right now. */
  busyId: string | null;
}

/** Done rows, folded away so they do not weigh on the queue, with the way back: «Deshacer» puts the row in the list again. */
export function CreditNoteMarkedList({ items, ctx, onUnmark, busyId }: Props) {
  if (items.length === 0) return null;
  return (
    <details className="shrink-0 border-t border-grid-line px-4 py-2 text-[13px]">
      <summary className="cursor-pointer select-none font-semibold text-slate-text">Marcadas como hechas en Siigo ({items.length})</summary>
      <ul className="mt-1.5 divide-y divide-grid-line">
        {items.map((item) => {
          const c = ctx(item);
          const clientPatient = [c.client, c.patient].filter(Boolean).join(" · ");
          return (
            <li key={item.provetCreditNoteId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
              <span className="font-semibold text-slate-text">{creditNoteLabel(item)}</span>
              <span className="text-muted">{creditNoteOriginView(item).number}</span>
              {clientPatient && <span className="min-w-0 text-slate-text">{clientPatient}</span>}
              <span className="tabular-nums text-slate-text">{creditNoteAmount(item.totalCents) ?? "—"}</span>
              <span className="flex-1" />
              {onUnmark && <Button variant="secondary" size="sm" disabled={busyId === item.provetCreditNoteId} onClick={() => onUnmark(item)}>{busyId === item.provetCreditNoteId ? "Deshaciendo…" : "Deshacer"}</Button>}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
