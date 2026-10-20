"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

export type ToastTone = "ok" | "info" | "warn" | "err";

const TONE: Record<ToastTone, string> = {
  ok: "border-status-accepted-border text-status-accepted-text",
  info: "border-info-border text-info-text",
  warn: "border-status-draft-border text-status-draft-text",
  err: "border-status-rejected-border text-status-rejected-text",
};

/** Éxito e información se cierran solos; error y advertencia esperan al usuario (§15.3). */
export const TOAST_AUTO_DISMISS_MS = 5000;
export function toastAutoDismissMs(tone: ToastTone): number | null {
  return tone === "ok" || tone === "info" ? TOAST_AUTO_DISMISS_MS : null;
}

/** Error y advertencia se anuncian de inmediato (`alert`); éxito e información, sin interrumpir (`status`). */
export function toastRole(tone: ToastTone): "alert" | "status" {
  return tone === "err" || tone === "warn" ? "alert" : "status";
}

export function toastClasses(tone: ToastTone): string {
  return `pointer-events-auto flex w-[380px] max-w-full items-start gap-2.5 rounded-md border bg-pure-white px-3.5 py-3 text-[13px] shadow-[0_6px_20px_rgba(26,32,44,0.14)] ${TONE[tone]}`;
}

interface ToastProps {
  tone: ToastTone;
  /** Ícono de 16 px (`aria-hidden`). */
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  onDismiss: () => void;
  dismissLabel?: string;
}

/** Aviso flotante. Con tono ok/info llama a `onDismiss` a los 5 s; err/warn no se cierran solos. */
export function Toast({ tone, icon, title, children, onDismiss, dismissLabel = "Cerrar" }: ToastProps) {
  const ms = toastAutoDismissMs(tone);
  useEffect(() => {
    if (ms === null) return;
    const id = setTimeout(onDismiss, ms);
    return () => clearTimeout(id);
  }, [ms, onDismiss, title]);
  return (
    <div role={toastRole(tone)} className={toastClasses(tone)}>
      {icon}
      <div className="min-w-0 flex-1 break-words">
        <div className="font-semibold">{title}</div>
        {children && <div className="mt-0.5 text-xs text-muted">{children}</div>}
      </div>
      <button type="button" onClick={onDismiss} aria-label={dismissLabel} className="ml-auto rounded-md p-1 text-muted hover:text-slate-text">
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Esquina inferior derecha; apila los avisos sin bloquear clics en el resto de la pantalla. */
export function ToastRegion({ children }: { children?: ReactNode }) {
  return <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2">{children}</div>;
}
