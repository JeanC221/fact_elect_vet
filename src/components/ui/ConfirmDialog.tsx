import { useEffect, useId, useRef, type ReactNode } from "react";
import { AlertTriangle, Loader2, X } from "lucide-react";
import { Button } from "./Button";
import { useDialogBehavior } from "./useDialogBehavior";

export type ConfirmTone = "danger" | "primary";

interface ConfirmDialogProps {
  open: boolean;
  /** Nombra la acción exacta: «Anular la factura FE-1-2181». */
  title: ReactNode;
  /** Línea bajo el título («Devolución #7731 registrada en Provet»). */
  subtitle?: ReactNode;
  /** Resumen de lo que se va a afectar (cliente, total…). */
  summary?: ReactNode;
  /** Qué pasa después; en `danger` se pinta como advertencia. */
  consequence?: ReactNode;
  /** Campos propios (p. ej. el motivo). */
  children?: ReactNode;
  /** Error de un intento anterior. */
  error?: ReactNode;
  /** Aviso propio (p. ej. un `Alert`), sin envoltorio, después de la consecuencia. */
  notice?: ReactNode;
  /** Verbo exacto del botón: «Anular factura», nunca «Aceptar». */
  confirmLabel: string;
  /** Texto del botón mientras se envía: «Anulando…». */
  busyLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  confirmDisabled?: boolean;
  /** N-07: selector del campo que recibe el foco al abrir (diálogo no destructivo con un campo); sin él, «Cancelar». */
  focusSelector?: string;
  busy?: boolean;
  /** Botón X en el encabezado (con `cancelLabel` como nombre); se oculta mientras se envía. */
  showClose?: boolean;
  /** 560 px en vez de 520 (tablas de líneas). */
  wide?: boolean;
  /**
   * Solo un botón para cerrar (p. ej. «Entendido, cerrar»): sin verbo de confirmación. Para cuando reintentar sería
   * un error (respuesta perdida, conflicto con otro puesto). Recibe el foco al aparecer.
   */
  acknowledgeLabel?: string;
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
  subtitle,
  summary,
  consequence,
  children,
  error,
  notice,
  confirmLabel,
  busyLabel,
  cancelLabel = "Cancelar",
  tone = "danger",
  confirmDisabled = false,
  busy = false,
  showClose = false,
  wide = false,
  acknowledgeLabel,
  onConfirm,
  onCancel,
  focusSelector,
}: ConfirmDialogProps) {
  const titleId = useId();
  const bodyId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const ref = useDialogBehavior<HTMLDivElement>({ open, busy, onClose: onCancel, initialFocus: focusSelector ? undefined : cancelRef, initialFocusSelectors: focusSelector ? [focusSelector] : undefined });
  const acknowledging = acknowledgeLabel !== undefined;
  // El botón con el foco se deshabilita al enviar o desaparece al pasar a «solo cerrar»: el foco no sale de la ventana.
  useEffect(() => {
    const root = ref.current;
    if (!open || !root) return;
    if (acknowledging) cancelRef.current?.focus();
    else if (!root.contains(document.activeElement)) (busy ? root : cancelRef.current ?? root).focus();
  }, [open, busy, acknowledging, ref]);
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
        className={`flex ${wide ? "w-[560px]" : "w-[520px]"} max-h-[calc(100vh-2rem)] max-w-full flex-col rounded-md bg-pure-white shadow-[0_20px_48px_rgba(15,23,42,0.28)]`}
      >
        <div className="flex items-start gap-2 px-5 pt-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-lg font-semibold text-slate-text">{title}</h2>
            {subtitle && <div className="text-[13px] text-muted">{subtitle}</div>}
          </div>
          {showClose && !busy && !acknowledging && (
            <Button variant="icon" onClick={onCancel} aria-label={cancelLabel} className="-mr-2 -mt-1">
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
        <div id={bodyId} className="scrollbar-thin flex min-h-0 flex-col gap-3 overflow-y-auto px-5 py-3 text-sm text-slate-text">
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
          {notice}
        </div>
        <div className="flex justify-end gap-2 px-5 pb-4 pt-1">
          {acknowledging ? (
            <Button ref={cancelRef} variant="primary" size="lg" onClick={onCancel}>{acknowledgeLabel}</Button>
          ) : (
            <>
              <Button ref={cancelRef} variant="secondary" size="lg" onClick={onCancel} disabled={busy}>{cancelLabel}</Button>
              <Button variant={tone} size="lg" onClick={onConfirm} disabled={busy || confirmDisabled}>
                {busy ? (<><Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />{busyLabel ?? confirmLabel}</>) : confirmLabel}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
