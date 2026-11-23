"use client";

import { useId, useRef } from "react";
import { Lock, LogIn } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useDialogBehavior } from "@/components/ui/useDialogBehavior";
import { loginUrl } from "@/mappers/uxMovil";
import { SESSION_CLOSED_TEXT, SESSION_CLOSED_TITLE } from "@/mappers/uxPulido";

/**
 * T14 14.7 (Q-08, M-04) — se muestra cuando una llamada a /api/* responde 401. No se puede cerrar
 * (ni con Esc ni con clic fuera): la única salida es volver a iniciar sesión. Solo UI.
 */
export function SessionExpiredDialog({ open }: { open: boolean }) {
  const titleId = useId();
  const bodyId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  // `busy` bloquea Esc: no hay nada que cerrar, solo iniciar sesión otra vez.
  const ref = useDialogBehavior<HTMLDivElement>({ open, busy: true, onClose: () => {}, initialFocus: buttonRef });
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4">
      <div
        ref={ref}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        className="flex w-[460px] max-w-full flex-col rounded-md bg-pure-white shadow-[0_20px_48px_rgba(15,23,42,0.28)]"
      >
        <div className="flex items-center gap-2 px-5 pt-4">
          <Lock className="h-5 w-5 shrink-0 text-slate-text" aria-hidden="true" />
          <h2 id={titleId} className="text-lg font-semibold text-slate-text">{SESSION_CLOSED_TITLE}</h2>
        </div>
        <div id={bodyId} className="flex flex-col gap-2 px-5 py-3 text-sm text-slate-text">
          <p className="m-0">{SESSION_CLOSED_TEXT}</p>
          <p className="m-0 text-[13px] text-muted">
            Las facturas ya emitidas están a salvo. Si tenía una consulta abierta sin emitir, ábrala de nuevo después de entrar.
          </p>
        </div>
        <div className="flex justify-end px-5 pb-4 pt-1">
          <Button ref={buttonRef} variant="primary" size="lg" onClick={() => window.location.assign(loginUrl(window.location.pathname + window.location.search))}>
            <LogIn className="h-4 w-4" aria-hidden="true" />Iniciar sesión
          </Button>
        </div>
      </div>
    </div>
  );
}
