"use client";

import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { alertLabel, creditNoteStatePresentation, type CreditNoteQueueResponse } from "@/mappers/creditNoteQueueView";
import { formatCOP } from "@/mappers/consultationQueue";

/**
 * C-19 — "Notas crédito pendientes": every Provet credit note that still needs
 * its DIAN document, as its own queue item (design §3), with the expiry alert
 * that is non-negotiable (prompt §8.3): visible from day 0, red once it passes
 * the business-day threshold. Rendering only; decisions live in
 * `@/mappers/creditNoteQueue` and `@/mappers/creditNoteQueueView`.
 *
 * An unreadable or failed load is shown as an error, never as an empty list:
 * "no hay pendientes" must only ever mean there are none.
 */
interface Props {
  data: CreditNoteQueueResponse | null;
  isLoading: boolean;
  loadError: string | null;
  onRefresh: () => void;
  onEmit: (item: CreditNoteQueueItem) => void;
}

const TONE: Record<"ok" | "warning" | "danger" | "neutral", string> = {
  ok: "border-status-accepted-border bg-status-accepted-bg text-status-accepted-text",
  warning: "border-status-draft-border bg-status-draft-bg text-status-draft-text",
  danger: "border-status-rejected-border bg-status-rejected-bg text-status-rejected-text",
  neutral: "border-grid-line bg-cool-grey text-muted",
};

export function CreditNoteQueuePanel({ data, isLoading, loadError, onRefresh, onEmit }: Props) {
  const items = data?.items ?? [];
  const overdue = data?.meta.overdue ?? 0;
  if (!loadError && data !== null && items.length === 0) return null;

  return (
    <section className={`flex flex-col gap-2 rounded-md border bg-pure-white p-2 ${overdue > 0 ? "border-status-rejected-border" : "border-grid-line"}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-text">
          Notas crédito pendientes
          {items.length > 0 && <span className="rounded-md border border-grid-line px-1.5 text-2xs text-muted">{items.length}</span>}
          {overdue > 0 && (
            <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 text-2xs font-semibold ${TONE.danger}`}>
              <AlertTriangle className="h-3 w-3" /> {overdue} vencida{overdue === 1 ? "" : "s"}
            </span>
          )}
        </h2>
        <button type="button" onClick={onRefresh} disabled={isLoading} className="inline-flex items-center gap-1 rounded-md border border-grid-line px-2 py-1 text-[11px] font-semibold text-slate-text hover:bg-cool-grey disabled:opacity-50" aria-label="Actualizar notas crédito pendientes">
          <RefreshCw className={`h-3 w-3 ${isLoading ? "animate-spin" : ""}`} /> Actualizar
        </button>
      </div>

      {loadError && (
        <div className={`flex items-start gap-2 rounded-md border p-2 text-xs ${TONE.danger}`} role="alert">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}
      {isLoading && data === null && !loadError && (
        <div className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3 w-3 animate-spin" /> Consultando notas crédito…</div>
      )}

      {items.length > 0 && (
        <ul className="flex flex-col gap-1">
          {items.map((item) => {
            const p = creditNoteStatePresentation(item.state);
            return (
              <li key={item.provetCreditNoteId} className="flex flex-wrap items-center gap-2 rounded-md border border-grid-line px-2 py-1.5 text-xs">
                <span className="font-semibold text-slate-text">NC Provet #{item.provetCreditNoteId}</span>
                <span className="text-muted">Consulta #{item.consultationId}</span>
                {item.totalCents !== null && <span className="font-medium text-slate-text">{formatCOP(item.totalCents / 100)}</span>}
                <span className={`rounded-md border px-1.5 py-0.5 text-2xs font-semibold ${TONE[p.tone]}`}>{p.label}</span>
                <span className={`rounded-md border px-1.5 py-0.5 text-2xs font-semibold ${item.alert === "overdue" ? TONE.danger : TONE.neutral}`}>
                  {alertLabel(item, data?.meta.alertBusinessDays ?? 3)}
                </span>
                <span className="basis-full text-2xs text-muted">{item.message}</span>
                {p.actionable && (
                  <button type="button" onClick={() => onEmit(item)} className="rounded-md bg-clinical-blue px-2 py-1 text-[11px] font-semibold text-white hover:bg-clinical-blue-hover">
                    Emitir nota crédito
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
