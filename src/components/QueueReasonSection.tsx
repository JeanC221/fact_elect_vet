import { Clock } from "lucide-react";
import { formatReasonDate, type QueueReasonView } from "@/mappers/queueReasonView";

/**
 * Plan V · V5.2b (mockup 24, V-06/V-07). «Por qué no está en Listas» + the dates the «Otras» table no longer shows
 * (Finalizada). Presentation only over `queueReasonView`; the restore button is the drawer footer's, not this section's.
 */
export function QueueReasonSection({ view, createdAt }: { view: QueueReasonView; createdAt: Date }) {
  const warn = view.tone === "warn";
  return (
    <>
      <section className="flex flex-col gap-1.5" aria-label="Por qué no está en Listas">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Por qué no está en Listas</h3>
        <div className={`flex flex-col gap-0.5 rounded-md border px-3 py-2 text-[13px] ${warn ? "border-status-draft-border bg-status-draft-bg text-status-draft-text" : "border-grid-line bg-cool-grey text-slate-text"}`}>
          <b className="flex items-center gap-1.5 font-semibold">
            {warn && <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            {view.title}
          </b>
          {view.lines.map((line) => <span key={line}>{line}</span>)}
        </div>
      </section>
      <section className="flex flex-col gap-1.5" aria-label="Fechas">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Fechas</h3>
        <dl className="flex flex-col gap-2">
          <div><dt className="text-xs text-muted">Creada</dt><dd className="text-[13px] text-slate-text">{formatReasonDate(createdAt)}</dd></div>
          {view.finalizedLabel && <div><dt className="text-xs text-muted">Finalizada</dt><dd className="text-[13px] text-slate-text">{view.finalizedLabel}</dd></div>}
        </dl>
      </section>
    </>
  );
}
