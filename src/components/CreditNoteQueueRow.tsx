"use client";

import { AlertTriangle, CheckCircle2, Clock, ExternalLink, Info, OctagonAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { alertLabel, creditNoteStatePresentation } from "@/mappers/creditNoteQueueView";
import { creditNoteAmount, creditNoteDueLabel, creditNoteStateNote, SIIGO_NUBE_URL } from "@/mappers/creditNoteQueueSummary";
import { CreditNoteOriginCell } from "@/components/CreditNoteOriginCell";
import type { CreditNoteRowContext } from "@/components/CreditNoteQueuePanel";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";

const TD = "px-2.5 py-1.5 align-middle";
/** T16 (R-07): bajo 1024 px «Consulta» y «Cliente · paciente» dejan de ser columnas y bajan como nota bajo «Devolución». */
const LG_ONLY = "hidden lg:table-cell";
const ICON = "h-3 w-3";
const STATE_TONE: Record<ReturnType<typeof creditNoteStatePresentation>["tone"], BadgeTone> = { ok: "ok", warning: "warn", danger: "err", neutral: "neutral" };

function stateIcon(tone: BadgeTone): ReactNode {
  if (tone === "ok") return <CheckCircle2 className={ICON} aria-hidden="true" />;
  if (tone === "err") return <OctagonAlert className={ICON} aria-hidden="true" />;
  if (tone === "warn") return <AlertTriangle className={ICON} aria-hidden="true" />;
  return <Info className={ICON} aria-hidden="true" />;
}

/** Tone of the «Estado» badge: a full reversal is not a problem, it is a pointer to «Anular» (H-11). */
export function creditNoteBadgeTone(item: Pick<CreditNoteQueueItem, "state">): BadgeTone {
  if (item.state === "full_reversal") return "info";
  return STATE_TONE[creditNoteStatePresentation(item.state).tone];
}

interface Props {
  item: CreditNoteQueueItem;
  threshold: number;
  now: Date;
  ctx: CreditNoteRowContext;
  onEmit: (item: CreditNoteQueueItem) => void;
  onGoToInvoice?: (item: CreditNoteQueueItem) => void;
  onGoToQueue?: () => void;
  /** «Ya la hice en Siigo»: only offered on a row the app can never emit (`outside_app`). */
  onMarkOutside?: (item: CreditNoteQueueItem) => void;
}

function Action({ item, block, onEmit, onGoToInvoice, onGoToQueue, onMarkOutside, invoiceNumber }: Pick<Props, "item" | "onEmit" | "onGoToInvoice" | "onGoToQueue" | "onMarkOutside"> & { block: boolean; invoiceNumber?: string }) {
  const p = creditNoteStatePresentation(item.state);
  if (p.actionable) return <Button variant="primary" size="sm" className="max-lg:h-9" disabled={block} onClick={() => onEmit(item)}>Emitir nota crédito</Button>;
  if (item.state === "outside_app") {
    return (
      <div className="flex flex-col items-end gap-1">
        <a href={SIIGO_NUBE_URL} target="_blank" rel="noopener noreferrer" className={`${buttonClasses({ variant: "primary", size: "sm" })} max-lg:h-9`}>
          Abrir en Siigo Nube <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
        {onMarkOutside && <Button variant="ghost" size="sm" className="max-lg:h-9" onClick={() => onMarkOutside(item)}>Ya la hice en Siigo</Button>}
      </div>
    );
  }
  if (item.state === "full_reversal" && onGoToInvoice) return <Button variant="ghost" size="sm" className="max-lg:h-9" onClick={() => onGoToInvoice(item)}>{invoiceNumber ? `Ir a ${invoiceNumber}` : "Ir a la factura"}</Button>;
  if (item.state === "needs_invoice" && onGoToQueue) return <Button variant="ghost" size="sm" className="max-lg:h-9" onClick={onGoToQueue}>Ir a la cola</Button>;
  return null;
}

export function CreditNoteQueueRow({ item, threshold, now, ctx, onEmit, onGoToInvoice, onGoToQueue, onMarkOutside }: Props) {
  const p = creditNoteStatePresentation(item.state);
  // P4/A2 · T9 — a «ready» credit note whose invoice is on credit / unknown mode is not issued from the app.
  const block = p.actionable ? ctx.creditBlock ?? null : null;
  const tone: BadgeTone = block ? "warn" : creditNoteBadgeTone(item);
  const amount = creditNoteAmount(item.totalCents);
  const clientPatient = [ctx.client, ctx.patient].filter(Boolean).join(" · ");
  const note = block ? block.creditNote : creditNoteStateNote(item);
  const due = creditNoteDueLabel(item, threshold, now);
  const late = item.alert === "overdue";
  return (
    <tr className={`border-b border-grid-line ${late ? "bg-status-rejected-bg/40 hover:bg-status-rejected-bg/60" : "hover:bg-cool-grey"}`}>
      <td className={`${TD} whitespace-nowrap font-semibold text-slate-text ${late ? "shadow-[inset_3px_0_0_theme(colors.danger.DEFAULT)]" : ""}`}>Devolución #{item.provetCreditNoteId}
        <span className="mt-0.5 block max-w-[230px] whitespace-normal text-xs font-normal text-muted lg:hidden">
          <CreditNoteOriginCell item={item} siigoNumber={ctx.invoiceNumber} />{clientPatient && <> · {clientPatient}</>}
        </span>
      </td>
      <td className={`${TD} ${LG_ONLY} whitespace-nowrap text-slate-text`}><CreditNoteOriginCell item={item} siigoNumber={ctx.invoiceNumber} /></td>
      <td className={`${TD} ${LG_ONLY} text-slate-text`}>{clientPatient ? clientPatient : <span className="text-muted">—</span>}</td>
      <td className={`${TD} whitespace-nowrap text-right tabular-nums text-slate-text`}>{amount ?? <span className="text-muted">—</span>}</td>
      <td className={`${TD} max-lg:max-w-[150px] lg:whitespace-nowrap`}>
        <Badge tone={late ? "err" : "neutral"} icon={<Clock className={ICON} aria-hidden="true" />}>{alertLabel(item, threshold)}</Badge>
        {due && <span className="mt-0.5 block text-xs text-muted">{due}</span>}
      </td>
      <td className={`${TD} min-w-[180px] max-w-[200px] lg:max-w-[22rem]`}>
        <Badge tone={tone} icon={stateIcon(tone)}>{block ? block.label : p.label}</Badge>
        {note && <span className="mt-0.5 block whitespace-normal text-xs text-muted">{note}</span>}
      </td>
      <td className={`${TD} whitespace-nowrap text-right`}>
        <Action item={item} block={block !== null} onEmit={onEmit} onGoToInvoice={onGoToInvoice} onGoToQueue={onGoToQueue} onMarkOutside={onMarkOutside} invoiceNumber={ctx.invoiceNumber} />
      </td>
    </tr>
  );
}
