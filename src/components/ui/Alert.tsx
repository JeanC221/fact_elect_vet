import type { ReactNode } from "react";
import { X } from "lucide-react";

export type AlertTone = "err" | "warn" | "info" | "ok";

const TONE: Record<AlertTone, string> = {
  err: "border-status-rejected-border bg-status-rejected-bg text-status-rejected-text",
  warn: "border-status-draft-border bg-status-draft-bg text-status-draft-text",
  info: "border-info-border bg-info-bg text-info-text",
  ok: "border-status-accepted-border bg-status-accepted-bg text-status-accepted-text",
};

/** Error y advertencia se anuncian de inmediato (`alert`); información y éxito, sin interrumpir (`status`). */
export function alertRole(tone: AlertTone): "alert" | "status" {
  return tone === "err" || tone === "warn" ? "alert" : "status";
}

export function alertClasses(tone: AlertTone): string {
  return `flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-[13px] ${TONE[tone]}`;
}

interface AlertProps {
  tone: AlertTone;
  /** Ícono de 16 px (`aria-hidden`). */
  icon?: ReactNode;
  /** Qué pasó, en una línea. */
  title: ReactNode;
  /** Qué significa y qué hacer. */
  children?: ReactNode;
  actions?: ReactNode;
  /** Texto técnico o textual de Siigo/DIAN: plegado. */
  detail?: ReactNode;
  detailLabel?: string;
  onDismiss?: () => void;
  dismissLabel?: string;
}

/** Aviso en línea: título · texto · acciones · detalle plegable. */
export function Alert({ tone, icon, title, children, actions, detail, detailLabel = "Detalle", onDismiss, dismissLabel = "Cerrar" }: AlertProps) {
  return (
    <div role={alertRole(tone)} className={alertClasses(tone)}>
      {icon}
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{title}</div>
        {children && <div className="mt-0.5">{children}</div>}
        {actions && <div className="mt-2 flex flex-wrap gap-2">{actions}</div>}
        {detail && (
          <details className="mt-1.5 text-xs">
            <summary className="cursor-pointer">{detailLabel}</summary>
            {detail}
          </details>
        )}
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label={dismissLabel} className="ml-auto rounded-md p-1 hover:opacity-70">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
