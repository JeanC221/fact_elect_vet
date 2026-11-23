"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ANNULMENT_REASONS, type AnnulmentReason } from "@/mappers/creditNote";
import type { InvoiceHistoryRow } from "@/mappers/invoiceHistory";
import { formatCOP } from "@/mappers/consultationQueue";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Alert } from "@/components/ui/Alert";
import { CreditNoteErrorNotice } from "@/components/CreditNoteErrorNotice";
import { creditNoteErrorBlocksRetry, type CreditNoteErrorView } from "@/components/creditNoteErrorView";
import { SandboxCreditNoteNote } from "@/components/SandboxCreditNoteNote";
import type { CreditNoteModeNote } from "@/mappers/emissionModeCopy";

interface CreditNoteModalProps {
  row: InvoiceHistoryRow | null;
  isSubmitting: boolean;
  error: CreditNoteErrorView | null;
  /** Reintento automático en curso (0 = primer intento). */
  retryAttempt?: number;
  maxRetries?: number;
  /** V8.6 — tipo de la factura (de la cola en vivo); sin dato no se afirma ninguno. */
  kind?: "Consulta" | "Venta de mostrador" | null;
  /** UX1a — in Pruebas (or with the mode unconfirmed) credit notes still go to the DIAN, so the dialog says so. */
  modeNote?: CreditNoteModeNote;
  onClose: () => void;
  onConfirm: (reason: AnnulmentReason) => void;
}

/** «17/10/2026» en hora de Colombia. */
export function formatAnnulmentDate(value: Date): string {
  return new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Bogota" }).format(new Date(value));
}

/** Número legible de la factura; el código interno de Siigo solo si Siigo no devolvió número. */
export function annulmentInvoiceLabel(row: Pick<InvoiceHistoryRow, "invoiceNumber" | "invoiceId">): string {
  return row.invoiceNumber ?? row.invoiceId;
}

const LABEL = "mb-1 block text-[13px] font-semibold text-slate-text";
const SELECT =
  "h-9 w-full rounded-md border border-input-border bg-pure-white px-2 text-sm text-slate-text focus:border-clinical-blue disabled:opacity-50";

const KV = "grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-[13px]";

/**
 * T14 14.12 (H-07…H-09, M-22, M-23) — anular una factura aceptada. Irreversible: el motivo empieza vacío y hay que
 * elegirlo, botón rojo con el verbo exacto, sin atajo de teclado para confirmar (ConfirmDialog). Tras una respuesta
 * perdida o un conflicto solo queda «Entendido, cerrar» (la protección real sigue en el servidor).
 */
export function CreditNoteModal({ row, isSubmitting, error, retryAttempt = 0, maxRetries = 5, kind = null, modeNote = null, onClose, onConfirm }: CreditNoteModalProps) {
  const [reason, setReason] = useState<AnnulmentReason | "">("");

  useEffect(() => {
    if (row) setReason("");
  }, [row?.invoiceId]);

  if (row === null) return null;
  const label = annulmentInvoiceLabel(row);
  const total = formatCOP(row.total);
  const blocked = creditNoteErrorBlocksRetry(error);
  const reasonLabel = ANNULMENT_REASONS.find((r) => r.value === reason)?.label;

  if (blocked && error) {
    return (
      <ConfirmDialog open title={`Anular la factura ${label}`} confirmLabel="Anular factura" acknowledgeLabel="Entendido, cerrar" notice={<CreditNoteErrorNotice view={error} />} onConfirm={() => {}} onCancel={onClose} />
    );
  }

  if (isSubmitting) {
    return (
      <ConfirmDialog
        open
        busy
        title={`Anulando la factura ${label}`}
        summary={
          <dl className={KV}>
            <dt className="text-muted">Cliente</dt><dd className="font-semibold">{row.clientName}</dd>
            <dt className="text-muted">Total</dt><dd className="font-semibold tabular-nums">{total}</dd>
            {reasonLabel && (<><dt className="text-muted">Motivo</dt><dd>{reasonLabel}</dd></>)}
          </dl>
        }
        notice={
          <Alert tone="info" icon={<Loader2 className="mt-0.5 h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />} title={retryAttempt > 0 ? `Enviando la nota crédito a Siigo… intento ${retryAttempt} de ${maxRetries}` : "Enviando la nota crédito a Siigo…"}>
            {retryAttempt > 0 ? "Siigo está lento. Puede tardar hasta 2 minutos. " : ""}No cierre esta ventana ni recargue la página.
          </Alert>
        }
        confirmLabel="Anular factura"
        busyLabel="Anulando…"
        onConfirm={() => {}}
        onCancel={onClose}
      />
    );
  }

  return (
    <ConfirmDialog
      open
      showClose
      title={`Anular la factura ${label}`}
      summary={
        <dl className={KV}>
          <dt className="text-muted">Cliente</dt>
          <dd><b>{row.clientName}</b>{/\d/.test(row.clientDoc) ? ` · ${row.clientDoc}` : ""}</dd>
          <dt className="text-muted">Paciente</dt><dd>{row.patientName}</dd>
          <dt className="text-muted">Emitida</dt><dd>{formatAnnulmentDate(row.emittedAt)}{row.emittedByName ? ` · por ${row.emittedByName}` : ""}</dd>
          <dt className="text-muted">Total</dt><dd className="font-semibold tabular-nums">{total}</dd>
        </dl>
      }
      consequence={
        <>
          <SandboxCreditNoteNote mode={modeNote} />
          <b>Esto no se puede deshacer.</b> Se crea una nota crédito por {total} que va a la DIAN y anula esta factura. La{" "}
          {kind === "Venta de mostrador" ? "venta" : "consulta"} vuelve a la cola para facturarla otra vez si hace falta.
        </>
      }
      notice={error ? <CreditNoteErrorNotice view={error} /> : undefined}
      confirmLabel="Anular factura"
      confirmDisabled={reason === ""}
      onConfirm={() => { if (reason !== "") onConfirm(reason); }}
      onCancel={onClose}
    >
      <div>
        <label htmlFor="annul-reason" className={LABEL}>Motivo de la anulación</label>
        <select id="annul-reason" value={reason} onChange={(e) => setReason(e.target.value as AnnulmentReason)} className={SELECT} required aria-required="true">
          <option value="" disabled>Elija un motivo…</option>
          {ANNULMENT_REASONS.map((r) => (
            <option key={r.value} value={r.value}>{r.label}</option>
          ))}
        </select>
      </div>
    </ConfirmDialog>
  );
}
