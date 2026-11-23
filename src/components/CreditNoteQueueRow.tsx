"use client";

import { AlertTriangle, CheckCircle2, Clock, Info, OctagonAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { creditNoteLabel } from "@/mappers/creditNoteLabel";
import { alertLabel, creditNoteStatePresentation } from "@/mappers/creditNoteQueueView";
import { creditNoteAmount, creditNoteDueLabel } from "@/mappers/creditNoteQueueSummary";
import { creditNoteRowPolicy, type CreditNoteRowPolicy } from "@/mappers/creditNoteRowPolicy";
import { paymentColumn } from "@/mappers/creditNoteQueueFilter";
import { CreditNoteOriginCell } from "@/components/CreditNoteOriginCell";
import type { CreditNoteRowContext } from "@/components/CreditNoteQueuePanel";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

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
  /** «Ya la hice en Siigo»: only where `creditNoteRowPolicy` says the row is done outside the app. */
  onMarkOutside?: (item: CreditNoteQueueItem) => void;
}

function Action({ item, policy, onEmit, onGoToInvoice, onGoToQueue, onMarkOutside, invoiceNumber }: Pick<Props, "item" | "onEmit" | "onGoToInvoice" | "onGoToQueue" | "onMarkOutside"> & { policy: CreditNoteRowPolicy; invoiceNumber?: string }) {
  if (policy.emit) return <Button variant="primary" size="sm" className="max-lg:h-9" onClick={() => onEmit(item)}>Emitir nota crédito</Button>;
  if (policy.markOutside) {
    return onMarkOutside ? <Button variant="secondary" size="sm" className="max-lg:h-9" onClick={() => onMarkOutside(item)}>Ya la hice en Siigo</Button> : null;
  }
  if (policy.goToInvoice && onGoToInvoice) return <Button variant="ghost" size="sm" className="max-lg:h-9" onClick={() => onGoToInvoice(item)}>{invoiceNumber ? `Ir a ${invoiceNumber}` : "Ir a la factura"}</Button>;
  if (item.state === "needs_invoice" && onGoToQueue) return <Button variant="ghost" size="sm" className="max-lg:h-9" onClick={onGoToQueue}>Ir a la cola</Button>;
  return null;
}

export function CreditNoteQueueRow({ item, threshold, now, ctx, onEmit, onGoToInvoice, onGoToQueue, onMarkOutside }: Props) {
  // NP3 — the rule comes from the item (its invoice's stored mode, read by the server), never from the loaded history (H3).
  const policy = creditNoteRowPolicy(item);
  const tone: BadgeTone = policy.modeBlock ? "warn" : creditNoteBadgeTone(item);
  const amount = creditNoteAmount(item.totalCents);
  const clientPatient = [ctx.client, ctx.patient].filter(Boolean).join(" · ");
  const note = policy.note;
  const due = creditNoteDueLabel(item, threshold, now);
  const late = item.alert === "overdue";
  const pay = paymentColumn(item);
  return (
    <tr className={`border-b border-grid-line ${late ? "bg-status-rejected-bg/40 hover:bg-status-rejected-bg/60" : "hover:bg-cool-grey"}`}>
      <td className={`${TD} whitespace-nowrap font-semibold text-slate-text ${late ? "shadow-[inset_3px_0_0_theme(colors.danger.DEFAULT)]" : ""}`}>{creditNoteLabel(item)}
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
      <td className={`${TD} ${LG_ONLY} whitespace-nowrap`}>{pay ? <Badge tone={pay.tone}>{pay.label}</Badge> : <span className="text-muted">—</span>}</td>
      <td className={`${TD} min-w-[180px] max-w-[200px] lg:max-w-[22rem]`}>
        <Badge tone={tone} icon={stateIcon(tone)}>{policy.label}</Badge>
        {note && <span className="mt-0.5 block whitespace-normal text-xs text-muted">{note}</span>}
      </td>
      <td className={`${TD} whitespace-nowrap text-right`}>
        <Action item={item} policy={policy} onEmit={onEmit} onGoToInvoice={onGoToInvoice} onGoToQueue={onGoToQueue} onMarkOutside={onMarkOutside} invoiceNumber={ctx.invoiceNumber} />
      </td>
    </tr>
  );
}
