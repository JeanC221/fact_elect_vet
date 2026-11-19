"use client";

import { useRef, useState } from "react";
import { Check, Copy, TriangleAlert } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { useDialogBehavior } from "@/components/ui/useDialogBehavior";

interface Props {
  name: string;
  password: string;
  onClose: () => void;
}

/**
 * U3 (U-03) — the temporary password, shown ONCE. Only «Ya la copié» closes it: Esc and a click outside are
 * off, so one stray key cannot lose a password nobody can read again (the way out is «Restablecer»).
 * It never goes to the console, storage or the audit trail; it lives in this render only.
 */
export function TemporaryPasswordDialog({ name, password, onClose }: Props) {
  const ref = useDialogBehavior<HTMLDivElement>({ open: true, busy: true, onClose });
  const done = useRef<HTMLButtonElement>(null);
  const [copy, setCopy] = useState<"idle" | "ok" | "failed">("idle");

  async function copyPassword() {
    try {
      await navigator.clipboard.writeText(password);
      setCopy("ok");
    } catch {
      setCopy("failed");
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="temp-password-title"
        tabIndex={-1}
        className="flex w-[520px] max-w-full flex-col rounded-md bg-pure-white shadow-[0_20px_48px_rgba(15,23,42,0.28)]"
      >
        <h2 id="temp-password-title" className="px-5 pt-4 text-lg font-semibold text-slate-text">
          Contraseña temporal de {name}
        </h2>
        <div className="flex flex-col gap-3 px-5 py-3 text-sm text-slate-text">
          <p
            aria-label="Contraseña temporal"
            className="select-all break-all rounded-md border border-grid-line bg-cool-grey px-3 py-3 text-center font-mono text-xl font-semibold tracking-wide"
          >
            {password}
          </p>
          <Alert tone="warn" icon={<TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="Cópiela ahora: no se vuelve a mostrar">
            {name} deberá cambiarla en su primer ingreso y sus sesiones abiertas se cerraron. Entréguela en persona o por un canal privado.
          </Alert>
          {copy === "failed" && (
            <p role="alert" className="text-[13px] font-semibold text-status-rejected-text">
              No se pudo copiar automáticamente. Seleccione la contraseña (clic triple) y cópiela con Ctrl+C.
            </p>
          )}
          {copy === "ok" && <p role="status" className="text-[13px] font-semibold text-status-accepted-text">Contraseña copiada.</p>}
        </div>
        <div className="flex justify-end gap-2 px-5 pb-4 pt-1">
          <Button variant="secondary" size="lg" onClick={copyPassword}>
            {copy === "ok" ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
            Copiar
          </Button>
          <Button ref={done} variant="primary" size="lg" onClick={onClose}>Ya la copié</Button>
        </div>
      </div>
    </div>
  );
}
