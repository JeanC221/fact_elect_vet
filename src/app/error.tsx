"use client";

import { useEffect } from "react";
import { OctagonAlert, RefreshCw, Home } from "lucide-react";
import { Button, buttonClasses } from "@/components/ui/Button";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error("Unhandled route error:", error);
  }, [error]);

  return (
    <main className="flex h-screen w-screen items-center justify-center bg-cool-grey p-4">
      <section className="w-full max-w-[440px] space-y-3 rounded-md border border-grid-line bg-pure-white p-6 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-status-rejected-border bg-status-rejected-bg">
            <OctagonAlert className="h-5 w-5 text-danger" aria-hidden />
          </div>
          <h1 className="text-lg font-semibold text-slate-text">Esta pantalla no cargó</h1>
        </div>
        <p className="text-sm text-slate-text">
          Algo falló al mostrar esta pantalla. Las facturas emitidas y el historial están a salvo.
        </p>
        <p className="text-[13px] text-muted">
          Si estaba emitiendo una factura, no la emita otra vez: revise primero la cola o el
          historial.
        </p>
        <div className="flex gap-2 pt-1">
          <Button variant="primary" size="lg" className="flex-1" onClick={() => reset()}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Volver a intentar
          </Button>
          <a href="/" className={`${buttonClasses({ variant: "secondary", size: "lg" })} flex-1`}>
            <Home className="h-3.5 w-3.5" aria-hidden /> Ir a la cola
          </a>
        </div>
        {error.digest && (
          <div className="rounded-md bg-cool-grey px-3 py-2 text-xs">
            <span className="text-muted">Código para soporte:</span>{" "}
            <span className="select-all font-mono font-semibold text-slate-text">{error.digest}</span>
          </div>
        )}
      </section>
    </main>
  );
}
