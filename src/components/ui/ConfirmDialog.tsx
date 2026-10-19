import { useId, useRef, type ReactNode } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "./Button";
import { useDialogBehavior } from "./useDialogBehavior";

export type ConfirmTone = "danger" | "primary";

interface ConfirmDialogProps {
  open: boolean;
  /** Nombra la acción exacta: «Anular la factura FE-1-2181». */
  title: ReactNode;
  /** Resumen de lo que se va a afectar (cliente, total…). */
  summary?: ReactNode;
  /** Qué pasa después; en `danger` se pinta como advertencia. */
  consequence?: ReactNode;
  /** Campos propios (p. ej. el motivo). */
  children?: ReactNode;
  /** Error de un intento anterior. */
  error?: ReactNode;
  /** Verbo exacto del botón: «Anular factura», nunca «Aceptar». */
  confirmLabel: string;
  /** Texto del botón mientras se envía: «Anulando…». */
  busyLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  confirmDisabled?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Confirmación de una acción de alto impacto: título con la acción, resumen, consecuencia y un botón con el verbo exacto.
 * Sin atajo de teclado para confirmar; el foco inicial va a «Cancelar». Esc cancela (salvo mientras se envía).
 */
export function ConfirmDialog({
  open,
  title,
  summary,
  consequence,
  children,
  error,
  confirmLabel,
  busyLabel,
  cancelLabel = "Cancelar",
  tone = "danger",
  confirmDisabled = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const bodyId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const ref = useDialogBehavior<HTMLDivElement>({ open, busy, onClose: onCancel, initialFocus: cancelRef });
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        ref={ref}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        className="flex w-[520px] max-w-full flex-col rounded-lg bg-pure-white shadow-[0_20px_48px_rgba(15,23,42,0.28)]"
      >
        <h2 id={titleId} className="px-5 pt-4 text-lg font-semibold text-slate-text">{title}</h2>
        <div id={bodyId} className="flex flex-col gap-3 px-5 py-3 text-sm text-slate-text">
          {summary && <div className="rounded-md border border-grid-line bg-cool-grey px-3 py-2.5">{summary}</div>}
          {children}
          {consequence && (
            <div className={tone === "danger" ? "flex gap-2 rounded-md bg-status-rejected-bg px-2.5 py-2 text-[13px] text-status-rejected-text" : "flex gap-2 rounded-md bg-info-bg px-2.5 py-2 text-[13px] text-info-text"}>
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>{consequence}</div>
            </div>
          )}
          {error && (
            <div role="alert" className="rounded-md border border-status-rejected-border bg-status-rejected-bg px-2.5 py-2 text-[13px] text-status-rejected-text">
              {error}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 px-5 pb-4 pt-1">
          <Button ref={cancelRef} variant="secondary" size="lg" onClick={onCancel} disabled={busy}>{cancelLabel}</Button>
          <Button variant={tone} size="lg" onClick={onConfirm} disabled={busy || confirmDisabled}>
            {busy ? (<><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{busyLabel ?? confirmLabel}</>) : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
