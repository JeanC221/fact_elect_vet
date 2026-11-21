import { AlertTriangle, Info } from "lucide-react";
import type { QuickEditItem } from "@/mappers/consultationQueue";
import { nonBillableNoticeView } from "@/mappers/nonBillableNotice";

/** V6.3 — aviso del cajón sobre la línea de «Control y corte de puntos» (ver `nonBillableNotice.ts`). Solo lectura. */
export function QuickEditNonBillableNote({ items }: { items: readonly QuickEditItem[] }) {
  const view = nonBillableNoticeView(items);
  if (!view) return null;
  const warn = view.tone === "warn";
  return (
    <div role={warn ? "alert" : "status"} data-testid="non-billable-note" className={`mt-2 flex items-start gap-2 rounded-md border p-2 text-xs ${warn ? "border-status-draft-border bg-status-draft-bg text-status-draft-text" : "border-input-border text-muted"}`}>
      {warn ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      <div className="flex min-w-0 flex-col gap-0.5">
        <b>{view.title}</b>
        {view.lines.map((l) => <span key={l}>{l}</span>)}
      </div>
    </div>
  );
}
