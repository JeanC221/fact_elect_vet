"use client";

import { useState } from "react";
import { CheckCircle2, Clock, Copy, Info } from "lucide-react";
import type { QueueReasonView } from "@/mappers/queueReasonView";

const TONE = {
  warn: { box: "border-status-draft-border bg-status-draft-bg text-status-draft-text", Icon: Clock },
  ok: { box: "border-status-accepted-border bg-status-accepted-bg text-status-accepted-text", Icon: CheckCircle2 },
  neutral: { box: "border-grid-line bg-cool-grey text-slate-text", Icon: Info },
} as const;

/** Copia el número de la FV; si el navegador lo niega, el botón lo dice en vez de fingir que copió. */
function CopyReference({ value }: { value: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("done");
    } catch {
      setState("failed");
    }
  };
  return (
    <button type="button" onClick={copy} aria-label={`Copiar ${value}`} className="mt-1 inline-flex w-fit items-center gap-1 rounded-md border border-current px-2 py-0.5 text-xs font-medium hover:bg-pure-white/50">
      <Copy className="h-3 w-3" aria-hidden="true" />
      {state === "done" ? "Copiado" : state === "failed" ? "No se pudo copiar" : "Copiar"}
    </button>
  );
}

/**
 * Plan V · V5.2b, cajón A (2026-11-21). El veredicto de la fila fuera de «Listas»: ícono y color por tono, el motivo y qué hacer.
 * Presentación sobre `queueReasonView`; las fechas ahora viven en «Cliente y pago» y el botón de restaurar es del pie del cajón.
 */
export function QueueReasonSection({ view }: { view: QueueReasonView }) {
  const { box, Icon } = TONE[view.tone];
  return (
    <section aria-label="Por qué no está en Listas" className={`flex gap-2.5 rounded-md border px-3 py-2.5 text-[13px] ${box}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <b className="text-sm font-semibold">{view.title}</b>
        {view.lines.map((line) => <span key={line}>{line}</span>)}
        {view.reference && <CopyReference value={view.reference} />}
      </div>
    </section>
  );
}
