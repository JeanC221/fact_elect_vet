"use client";

import { useEffect, useState } from "react";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { creditNoteLabel } from "@/mappers/creditNoteLabel";
import type { InvoiceHistoryRow } from "@/mappers/invoiceHistory";
import { DIAN_CREDIT_NOTE_REASONS, PARTIAL_DEFAULT_DIAN_REASON } from "@/mappers/partialCreditNote";
import { reasonOptionsForPartial } from "@/mappers/creditNoteQueueView";
import { formatCOP } from "@/mappers/consultationQueue";
import { creditNoteOriginView } from "@/mappers/creditNoteOriginView";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CreditNoteErrorNotice } from "@/components/CreditNoteErrorNotice";
import { creditNoteErrorBlocksRetry, type CreditNoteErrorView } from "@/components/creditNoteErrorView";
import { annulmentInvoiceLabel, formatAnnulmentDate } from "@/components/CreditNoteModal";
import { SandboxCreditNoteNote } from "@/components/SandboxCreditNoteNote";
import type { CreditNoteModeNote } from "@/mappers/emissionModeCopy";

/**
 * C-19 — confirm a PARTIAL credit note mirrored from Provet. One required
 * field: the DIAN concept (design §5). Provet does not record it and it is
 * not derivable, so it is suggested from the document's shape and a human
 * confirms it — the same pattern as the payment method in the Quick-Edit
 * drawer. Every decision lives in `@/mappers/creditNoteQueueView`.
 *
 * T14 14.12 (H-13, M-26, M-29): ConfirmDialog con resumen (cliente, paciente, factura por su número), el motivo con
 * el texto DIAN primero y el código pequeño, botón rojo con el valor. Las etiquetas DIAN se muestran tal cual.
 */
interface Props {
  item: CreditNoteQueueItem | null;
  /** La factura afectada, si está en el historial cargado (sin pedirla aparte). */
  original?: Pick<InvoiceHistoryRow, "invoiceId" | "invoiceNumber" | "clientName" | "clientDoc" | "patientName" | "total" | "emittedAt"> | null;
  /** Cliente y paciente de la cola, si la factura no está en el historial cargado. */
  fallbackClient?: { clientName: string; patientName: string } | null;
  isSubmitting: boolean;
  error: CreditNoteErrorView | null;
  modeNote?: CreditNoteModeNote; // UX1a
  onClose: () => void;
  onConfirm: (reason: number, observations: string) => void;
}

const LABEL = "mb-1 block text-[13px] font-semibold text-slate-text";
const FIELD =
  "w-full rounded-md border border-input-border bg-pure-white px-2 text-sm text-slate-text focus:border-clinical-blue disabled:opacity-50";
const KV = "grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-[13px]";
const TH = "px-2 py-1.5 text-left text-xs font-semibold text-muted";
const TD = "px-2 py-1.5 text-[13px] text-slate-text";

/**
 * Opciones del selector (códigos y cuáles se permiten: `reasonOptionsForPartial`). El texto es el de la DIAN tal cual,
 * sin el código delante (se muestra aparte); el deshabilitado dice qué hacer.
 */
export function partialReasonOptions(): { code: number; text: string; disabled: boolean }[] {
  return reasonOptionsForPartial().map((o) => ({
    code: o.code,
    text: o.disabled ? "Anulación total: use Anular en el historial" : DIAN_CREDIT_NOTE_REASONS.find((r) => r.code === o.code)?.label ?? o.label,
    disabled: o.disabled,
  }));
}

/** «CC 1012345600» solo si trae número (un formulario sin documento da «CC »). */
export function hasClientDoc(doc: string | undefined): doc is string {
  return !!doc && /\d/.test(doc);
}

export function PartialCreditNoteDrawer({ item, original, fallbackClient, isSubmitting, error, modeNote = null, onClose, onConfirm }: Props) {
  const [reason, setReason] = useState<number>(PARTIAL_DEFAULT_DIAN_REASON);
  const [observations, setObservations] = useState("");

  useEffect(() => {
    if (item) {
      setReason(item.suggestedReason ?? PARTIAL_DEFAULT_DIAN_REASON);
      setObservations("");
    }
  }, [item]);
  if (item === null) return null;
  const total = formatCOP((item.totalCents ?? 0) / 100);
  const invoiceLabel = original ? annulmentInvoiceLabel(original) : null;
  const title = invoiceLabel ? `Nota crédito parcial para ${invoiceLabel}` : `Nota crédito parcial para ${creditNoteOriginView(item).text}`;
  const subtitle = `${creditNoteLabel(item)} registrada en Provet`;
  const client = original ?? fallbackClient ?? null;
  const origin = creditNoteOriginView(item);
  if (creditNoteErrorBlocksRetry(error) && error) {
    return (
      <ConfirmDialog open wide title={title} subtitle={subtitle} confirmLabel="Emitir nota crédito" acknowledgeLabel="Entendido, cerrar" notice={<CreditNoteErrorNotice view={error} />} onConfirm={() => {}} onCancel={onClose} />
    );
  }

  return (
    <ConfirmDialog
      open
      wide
      showClose
      busy={isSubmitting}
      title={title}
      subtitle={subtitle}
      summary={
        <dl className={KV}>
          {client && (
            <>
              <dt className="text-muted">Cliente</dt>
              <dd><b>{client.clientName}</b>{original && hasClientDoc(original.clientDoc) ? ` · ${original.clientDoc}` : ""}</dd>
              <dt className="text-muted">Paciente</dt><dd>{client.patientName}</dd>
            </>
          )}
          <dt className="text-muted">Origen</dt><dd>{origin.kind ? `${origin.kind} · ` : ""}{origin.number}</dd>
          {original && (<><dt className="text-muted">Factura</dt><dd>{invoiceLabel} · {formatCOP(original.total)} · {formatAnnulmentDate(original.emittedAt)}</dd></>)}
        </dl>
      }
      consequence={<><SandboxCreditNoteNote mode={modeNote} /><b>Esto no se puede deshacer.</b> La nota crédito va a la DIAN y descuenta {total} de la factura{invoiceLabel ? ` ${invoiceLabel}` : ""}.</>}
      notice={error ? <CreditNoteErrorNotice view={error} /> : undefined}
      confirmLabel={`Emitir nota crédito de ${total}`}
      busyLabel="Emitiendo…"
      onConfirm={() => onConfirm(reason, observations.trim())}
      onCancel={onClose}
    >
      <table className="w-full border border-grid-line">
        <thead className="bg-cool-grey">
          <tr className="border-b border-grid-line">
            <th className={TH}>Lo que se devuelve</th>
            <th className={`${TH} text-right`}>Cant.</th>
            <th className={`${TH} text-right`}>Valor</th>
          </tr>
        </thead>
        <tbody>
          {item.lines.map((l) => (
            <tr key={l.provetRowId} className="border-b border-grid-line">
              <td className={TD}>{l.name}</td>
              <td className={`${TD} text-right tabular-nums`}>{l.quantity}</td>
              <td className={`${TD} text-right tabular-nums`}>{formatCOP(l.lineTotal)}</td>
            </tr>
          ))}
          <tr>
            <td className={`${TD} font-semibold`} colSpan={2}>Total de la nota crédito</td>
            <td className={`${TD} text-right font-semibold tabular-nums`}>{total}</td>
          </tr>
        </tbody>
      </table>
      <div>
        <label htmlFor="nc-reason" className={LABEL}>Motivo</label>
        <div className="flex items-center gap-2">
          <select id="nc-reason" value={reason} onChange={(e) => setReason(Number(e.target.value))} className={`${FIELD} h-9`} disabled={isSubmitting} aria-describedby="nc-reason-help">
            {partialReasonOptions().map((o) => (
              <option key={o.code} value={o.code} disabled={o.disabled}>{o.text}</option>
            ))}
          </select>
          <span className="shrink-0 text-xs text-muted">código {reason}</span>
        </div>
        <p id="nc-reason-help" className="mt-1 text-xs text-muted">Sugerido según las líneas devueltas. Confírmelo: Provet no guarda el motivo.</p>
      </div>
      <div>
        <label htmlFor="nc-obs" className={LABEL}>Observaciones (opcional) <span className="font-normal text-muted">{observations.length}/400</span></label>
        <textarea id="nc-obs" value={observations} maxLength={400} onChange={(e) => setObservations(e.target.value)} rows={2} className={`${FIELD} py-1.5`} disabled={isSubmitting} />
      </div>
    </ConfirmDialog>
  );
}
