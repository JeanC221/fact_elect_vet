"use client";

import { AlertTriangle, CheckCircle2, Clock, Info, Loader2, OctagonAlert, RefreshCw } from "lucide-react";
import { TH_CLASS, THEAD_CLASS, THEAD_ROW_CLASS } from "./tableHeadStyle";
import type { ReactNode } from "react";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { alertLabel, creditNoteStatePresentation, type CreditNoteQueueResponse } from "@/mappers/creditNoteQueueView";
import { formatCOP } from "@/mappers/consultationQueue";
import { CreditNoteOriginCell } from "@/components/CreditNoteOriginCell";
import type { CreditModeBlockView } from "@/mappers/creditModeView";
import { Alert } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { AyudaBoton } from "@/components/AyudaBoton";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableSkeleton } from "@/components/ui/TableSkeleton";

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
export interface CreditNoteRowContext {
  client?: string;
  patient?: string;
  /** Number of the affected invoice (FE-…), when it is in the loaded history page. */
  invoiceNumber?: string;
  /**
   * P4/A2 · T9 — set only when the affected invoice is in the loaded history and is on credit or of unknown mode
   * (`creditModeBlockView`). Absent = no information (invoice outside the page, or `contado`): the button stays on
   * and the server decides (T4).
   */
  creditBlock?: CreditModeBlockView | null;
}

interface Props {
  data: CreditNoteQueueResponse | null;
  isLoading: boolean;
  loadError: string | null;
  onRefresh: () => void;
  onEmit: (item: CreditNoteQueueItem) => void;
  /** Client, patient and invoice number of a row, from the history and queue already loaded (no extra request). */
  context?: (item: CreditNoteQueueItem) => CreditNoteRowContext;
  /** «Es devolución total»: takes the user to that invoice in the history. */
  onGoToInvoice?: (item: CreditNoteQueueItem) => void;
  /** «Falta la factura»: takes the user to the queue. */
  onGoToQueue?: () => void;
}

const COLUMNS = 7;
const TH = TH_CLASS;
const TD = "px-2.5 py-1.5 align-middle";
/** T16 (R-07): bajo 1024 px «Consulta» y «Cliente · paciente» dejan de ser columnas y bajan como nota bajo «Devolución». */
const LG_ONLY = "hidden lg:table-cell";

const STATE_TONE: Record<ReturnType<typeof creditNoteStatePresentation>["tone"], BadgeTone> = { ok: "ok", warning: "warn", danger: "err", neutral: "neutral" };
const ICON = "h-3 w-3";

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

/** «− $ 35.000» (the value the credit note takes off the invoice). */
export function creditNoteAmount(totalCents: number | null): string | null {
  return totalCents === null ? null : `− ${formatCOP(totalCents / 100).replace("$", "$ ")}`;
}

export function CreditNoteQueuePanel({ data, isLoading, loadError, onRefresh, onEmit, context, onGoToInvoice, onGoToQueue }: Props) {
  const items = data?.items ?? [];
  const overdue = data?.meta.overdue ?? 0;
  const threshold = data?.meta.alertBusinessDays ?? 3;
  const initialLoading = isLoading && data === null && !loadError;
  const empty = !loadError && data !== null && items.length === 0;

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-md border border-grid-line bg-pure-white">
      <div className="flex shrink-0 items-center gap-3 border-b border-grid-line px-4 py-2.5">
        <h2 className="text-sm font-semibold text-slate-text">Notas crédito pendientes</h2>
        {items.length > 0 && (
          <span className="text-[13px] text-muted">
            {items.length} por emitir
            {overdue > 0 && <> · <b className="font-semibold text-status-rejected-text">{overdue} vencida{overdue === 1 ? "" : "s"}</b></>}
          </span>
        )}
        <span className="flex-1" />
        <AyudaBoton pantalla="notas" />
        <Button variant="secondary" size="sm" className="max-lg:h-9" onClick={onRefresh} disabled={isLoading} aria-label="Actualizar notas crédito pendientes">
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" /> Actualizar
        </Button>
      </div>

      {loadError && (
        <div className="p-3">
          <Alert
            tone="err"
            icon={<OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
            title="No se pudo consultar Provet"
            actions={
              <Button variant="secondary" size="sm" onClick={onRefresh} disabled={isLoading}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Reintentar
              </Button>
            }
            detail={<p className="mt-1 break-words">{loadError}</p>}
          >
            No sabemos si hay devoluciones por emitir. No se perdió nada. Intente de nuevo en un minuto; si sigue igual, revise en Provet.
          </Alert>
        </div>
      )}

      {empty && (
        <EmptyState icon={<CheckCircle2 />} title="No hay devoluciones por emitir">
          Cuando alguien registre una devolución en Provet, aparecerá aquí.
        </EmptyState>
      )}

      {items.length > 0 && (
        <div className="shrink-0 px-3 pt-3">
          <Alert tone="info" icon={<Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="Son devoluciones que alguien registró en Provet.">
            Hay que emitir la nota crédito antes de {threshold} días hábiles.
          </Alert>
        </div>
      )}

      {(initialLoading || items.length > 0) && (
        <div className="scrollbar-thin mt-2 min-h-0 flex-1 overflow-auto">
          <table className="w-full border-collapse text-[13px]" aria-busy={initialLoading}>
            <thead className={THEAD_CLASS}>
              <tr className={THEAD_ROW_CLASS}>
                <th className={TH}>Devolución en Provet</th>
                <th className={`${TH} ${LG_ONLY}`}>Factura original</th>
                <th className={`${TH} ${LG_ONLY}`}>Cliente · paciente</th>
                <th className={`${TH} text-right`}>Valor</th>
                <th className={TH}>Plazo</th>
                <th className={TH}>Estado</th>
                <th className={TH}><span className="sr-only">Acción</span></th>
              </tr>
            </thead>
            {initialLoading ? (
              <TableSkeleton rows={4} columns={COLUMNS} label="Consultando notas crédito…" />
            ) : (
              <tbody>
                {items.map((item) => {
                  const p = creditNoteStatePresentation(item.state);
                  const ctx = context?.(item) ?? {};
                  // P4/A2 · T9 — a «ready» credit note whose invoice is on credit / unknown mode is not issued from the app.
                  const block = p.actionable ? ctx.creditBlock ?? null : null;
                  const tone: BadgeTone = block ? "warn" : creditNoteBadgeTone(item);
                  const amount = creditNoteAmount(item.totalCents);
                  const clientPatient = [ctx.client, ctx.patient].filter(Boolean).join(" · ");
                  return (
                    <tr key={item.provetCreditNoteId} className="border-b border-grid-line hover:bg-cool-grey">
                      <td className={`${TD} whitespace-nowrap font-semibold text-slate-text`}>Devolución #{item.provetCreditNoteId}
                        <span className="mt-0.5 block max-w-[230px] whitespace-normal text-xs font-normal text-muted lg:hidden">
                          <CreditNoteOriginCell item={item} siigoNumber={ctx.invoiceNumber} />{clientPatient && <> · {clientPatient}</>}
                        </span>
                      </td>
                      <td className={`${TD} ${LG_ONLY} whitespace-nowrap text-slate-text`}>
                        <CreditNoteOriginCell item={item} siigoNumber={ctx.invoiceNumber} />
                      </td>
                      <td className={`${TD} ${LG_ONLY} text-slate-text`}>
                        {clientPatient ? clientPatient : <span className="text-muted">—</span>}
                      </td>
                      <td className={`${TD} whitespace-nowrap text-right tabular-nums text-slate-text`}>{amount ?? <span className="text-muted">—</span>}</td>
                      <td className={`${TD} max-lg:max-w-[150px] lg:whitespace-nowrap`}>
                        <Badge tone={item.alert === "overdue" ? "err" : "neutral"} icon={<Clock className={ICON} aria-hidden="true" />}>
                          {alertLabel(item, threshold)}
                        </Badge>
                      </td>
                      <td className={`${TD} min-w-[180px] max-w-[200px] lg:max-w-[22rem]`}>
                        <Badge tone={tone} icon={stateIcon(tone)}>{block ? block.label : p.label}</Badge>
                        {block ? <span className="mt-0.5 block whitespace-normal text-xs text-muted">{block.creditNote}</span> : item.state !== "ready" && <span className="mt-0.5 block text-xs text-muted">{item.message}</span>}
                      </td>
                      <td className={`${TD} whitespace-nowrap text-right`}>
                        {p.actionable ? (
                          <Button variant="primary" size="sm" className="max-lg:h-9" disabled={block !== null} onClick={() => onEmit(item)}>Emitir nota crédito</Button>
                        ) : item.state === "full_reversal" && onGoToInvoice ? (
                          <Button variant="ghost" size="sm" className="max-lg:h-9" onClick={() => onGoToInvoice(item)}>{ctx.invoiceNumber ? `Ir a ${ctx.invoiceNumber}` : "Ir a la factura"}</Button>
                        ) : item.state === "needs_invoice" && onGoToQueue ? (
                          <Button variant="ghost" size="sm" className="max-lg:h-9" onClick={onGoToQueue}>Ir a la cola</Button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            )}
          </table>
        </div>
      )}
      {isLoading && data !== null && <span className="sr-only" role="status"><Loader2 aria-hidden="true" /> Actualizando…</span>}
    </section>
  );
}
