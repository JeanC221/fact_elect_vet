import type { ReactNode } from "react";
import { AlertTriangle, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { canBillState } from "@/mappers/queueStateWire";
import { formatCOP, type ConsultationQueueRow } from "@/mappers/consultationQueue";
import { documentNumberLabel } from "@/mappers/documentNumberView";
import { CREDIT_PAYMENT_LABEL, type InvoicePaymentMode } from "@/mappers/paymentMode";
import { cancelAnnouncement, type DirectConfirmState } from "@/mappers/directConfirmState";
import type { EmitReadiness, EmitSummary } from "@/mappers/quickEmitReadiness";
import { canDismissRow } from "@/mappers/queueDismissClient";
import { blockNote } from "@/mappers/rowBlockNote";
import { DismissAction, useDismissAction } from "./QueueDismissAction";

/**
 * Plan D · D5 (`docs/PLAN_FACTURAR_DIRECTO.md` §4.2, §5, §6). The queue row's action cell: «Facturar» (direct, confirmed
 * in the row) next to «Revisar y facturar» (the drawer). Presentation only: the rule is `rowEmitReadiness`, the
 * state machine is `directConfirmState`, the wiring is D6. Without `direct` it renders exactly what the queue always did.
 */

/** The drawer field a note opens on (`EmitReadiness.focus`). */
export type RowFocus = NonNullable<EmitReadiness["focus"]>;

/** What the page hands the queue when «Facturar directo» is on (both switches). Absent = off = the queue of before. */
export interface QueueDirect {
  paymentMode: InvoicePaymentMode;
  readings: ReadonlyMap<string, EmitReadiness>;
  state: DirectConfirmState;
  retryAttempt: number;
  onFacturar: (id: string) => void;
  onConfirm: (id: string) => void;
  onCancel: () => void;
}

/** M.8 (Q2): a row whose billing state the server did not just confirm cannot be billed; the claim would refuse anyway if the DB is down. */
export const UNVERIFIED_ROW_TITLE = "No se pudo comprobar el estado de esta consulta. No se puede facturar hasta confirmar con el servidor que nadie la facturó.";

// C-15: totalMismatch / hasCreditNote never block opening the drawer (the neto checkbox lives there); fullyReversed does.
export const reviewDisabled = (row: ConsultationQueueRow, disableActions?: boolean): boolean =>
  !!disableActions || row.fullyReversed || row.provetStatus === "pending" || !row.queueState || !canBillState(row.queueState.state);

export function reviewTitle(row: ConsultationQueueRow): string | undefined {
  if (row.provetStatus === "pending") return "La factura de esta consulta no está finalizada en Provet (la venta sigue abierta). Se factura cuando se finalice.";
  if (!row.queueState) return UNVERIFIED_ROW_TITLE;
  if (!canBillState(row.queueState.state)) return row.queueState.message ?? "Esta consulta no se puede facturar en este momento.";
  if (row.queueState.state === "EN_EDICION") return "Otro puesto la tiene abierta. Puede facturar, pero confirme que no la esté editando otra persona.";
  if (row.total <= 0 && !row.fullyReversed) return "Total $ 0 · nada que facturar. Puede abrir el panel para revisarla."; // O2
  if (row.totalMismatch) return "Los totales de Provet no cuadran para esta consulta. Revise las líneas y confirme el neto en el panel antes de emitir.";
  if (row.hasCreditNote) return "Esta consulta tiene una nota crédito real de Provet asociada. Revise y confirme el neto en el panel antes de emitir.";
  if (row.fullyReversed) return "Esta consulta fue facturada y luego revertida por completo (nota crédito por el mismo importe). No hay nada que facturar.";
  return undefined;
}

const money = (n: number): string => formatCOP(n).replace("$", "$ ");
/** P4 / D-03c: the amount rides in the button only while «$ X» fits in 13 characters; longer, it stays in the strip. */
export const confirmLabel = (total: number): string => (money(total).length <= 13 ? `Sí, emitir ${money(total)}` : "Sí, emitir");
const docLabel = (s: EmitSummary): string => `${s.identificationType} ${/^\d+$/.test(s.identificationNumber) ? new Intl.NumberFormat("es-CO").format(Number(s.identificationNumber)) : s.identificationNumber}`;

/** §6: what the person reads before confirming; the fields the server does not revalidate against Provet. */
export function DirectConfirmStrip({ summary: s, colSpan }: { summary: EmitSummary; colSpan: number }) {
  const pay = s.paymentLabel === CREDIT_PAYMENT_LABEL ? `${s.paymentLabel} — abono en Siigo Nube` : s.paymentLabel;
  return (
    <tr>
      <td colSpan={colSpan} className="p-0">
        <div className="border-l-[3px] border-clinical-blue bg-cool-grey p-2 text-[13px] text-slate-text">
          Emitir factura electrónica de <b>{money(s.total)}</b> a <b>{s.clientName}</b> · {docLabel(s)} · {s.email}
          {pay && <> · <b>{pay}</b></>} · Modo <b>{s.mode === "production" ? "Producción" : "Pruebas"}</b>: {s.mode === "production" ? "va a la DIAN" : "no va a la DIAN"}.
        </div>
      </td>
    </tr>
  );
}

/** §4.3: the single `aria-live` text of the queue. */
export function directAnnouncement(state: DirectConfirmState, readings: ReadonlyMap<string, EmitReadiness>): string {
  if (state.phase === "emitting") return `Emitiendo la factura de ${documentNumberLabel(state.id)}`;
  if (state.phase === "confirming") {
    const s = readings.get(state.id)?.summary;
    return s ? `Confirmar factura de ${money(s.total)} a ${s.clientName}, ${docLabel(s)}, ${s.email}. Cancelar tiene el foco.` : "";
  }
  return cancelAnnouncement(state.last) ?? "";
}

/** Mockup 26-A: what needs reviewing, as a warning line (the row has no greyed-out «Facturar» any more). */
const WARN = "inline-flex max-w-full items-start gap-1 break-words text-right text-xs font-semibold text-status-draft-text hover:underline";

export function QueueRowActions({ row, disableActions, onReview, direct, dismiss, menuOpen, dismissStep }: {
  row: ConsultationQueueRow; disableActions?: boolean; onReview: (id: string, focus?: RowFocus) => void; direct?: QueueDirect;
  /** V3.4: offer «Ya está en Siigo» (the queue passes it; absent = the cell of before). */
  dismiss?: boolean;
  /** Tests (static markup): render the row's «⋯» menu open. */
  menuOpen?: boolean;
  /** Tests (static markup): render the cell already asking «¿Ya se facturó en Siigo?». */
  dismissStep?: "asking";
}) {
  const control = useDismissAction(row.id, dismissStep);
  const quit = dismiss && !disableActions && canDismissRow(row) ? <DismissAction id={row.id} menuOpen={menuOpen} control={control} /> : null;
  if (quit && control.step !== "idle") return <div className="flex justify-end">{quit}</div>; // the question replaces the whole cell: no other button, note or menu
  // Mockup 26-A: one solid button per row. «Revisar y facturar» is the solid one when it is the only action; beside «Facturar» it is neutral.
  const review = (label: string, focus?: RowFocus, beside = false) => {
    const off = reviewDisabled(row, disableActions);
    return (
      <Button variant={direct ? (beside || off ? "secondary" : "primary") : "primary"} size="sm" className="max-lg:h-9" onClick={() => onReview(row.id, focus)}
        disabled={off} title={reviewTitle(row)}>{label}</Button>
    );
  };
  const withQuit = (main: ReactNode) => (quit ? <span className="flex flex-nowrap items-center justify-end gap-2 whitespace-nowrap">{main}{quit}</span> : main);
  if (!direct) return withQuit(review("Facturar"));
  const r = direct.readings.get(row.id);
  if (direct.paymentMode !== "credito" || !r) return withQuit(review("Revisar y facturar")); // P1: contado (or unread) never offers «Facturar»
  if (r.kind === "hidden") return null;
  if (r.reviewOnly) return withQuit(review("Revisar y facturar")); // «solo documento»: only D22 blocks, and only the drawer knows if Siigo has the customer
  const mine = direct.state.phase !== "idle" && direct.state.id === row.id ? direct.state.phase : "idle";
  if (mine === "emitting") {
    return (
      <div className="flex flex-col items-end gap-1" data-direct-cell={row.id}>
        <Button size="sm" variant="primary" disabled aria-busy="true"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />Emitiendo…</Button>
        {direct.retryAttempt > 0 && <span className="text-xs text-muted">Reintentando {direct.retryAttempt} de 5</span>}
      </div>
    );
  }
  if (mine === "confirming") {
    return (
      <div className="flex flex-nowrap items-center justify-end gap-1" data-direct-cell={row.id}>
        <Button size="sm" variant="primary" className="whitespace-nowrap tabular-nums" disabled={disableActions} onClick={() => direct.onConfirm(row.id)}>
          <Send className="h-3.5 w-3.5" aria-hidden="true" />{confirmLabel(r.summary.total)}
        </Button>
        {/* §4.3: the focus lands on Cancelar so a stray Enter never emits. */}
        <Button size="sm" variant="secondary" className="shrink-0" autoFocus onClick={direct.onCancel}>Cancelar</Button>
      </div>
    );
  }
  const ready = r.kind === "ready";
  const changed = direct.state.phase === "idle" && direct.state.last?.id === row.id && direct.state.last.reason === "changed" ? cancelAnnouncement(direct.state.last) : null;
  const reasons = r.reasons.join(" · ");
  const note = blockNote(r);
  return (
    <div className="flex flex-col items-end gap-1" data-direct-cell={row.id}>
      <span className="flex flex-nowrap items-center justify-end gap-2 whitespace-nowrap">
        <Button size="sm" variant={ready ? "primary" : "secondary"} className={`max-lg:h-9${ready ? "" : " cursor-not-allowed !border-grid-line !bg-cool-grey !text-muted"}`}
          aria-disabled={ready ? undefined : true} disabled={ready ? !!disableActions : undefined} title={ready ? undefined : reasons || undefined}
          onClick={() => { if (ready) direct.onFacturar(row.id); }}>Facturar</Button>
        {review("Revisar y facturar", undefined, ready)}
        {quit}
      </span>
      {changed && <span className="text-xs text-muted">{changed}</span>}
      {!ready && note && <button type="button" className={WARN} title={reasons} onClick={() => onReview(row.id, r.focus)}><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />{note}</button>}
    </div>
  );
}
