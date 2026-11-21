"use client";

import { useState } from "react";
import { Check, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { QueueRowMenu } from "./QueueRowMenu";
import { requestDismiss, requestRestore, type DismissalResult } from "@/services/queueDismissalClient";

/**
 * Plan V · V3.4 (`docs/PLAN_VENTAS_MOSTRADOR.md` P3, mockup `24-cola-ventas.html` V-03 / V-06). Two inline confirmations, like
 * «Sí, ya lo hice» of the receipts: a click never changes anything by itself. The write is `requestDismiss` / `requestRestore`
 * (the server decides, and refuses with its own Spanish text); on success the service tells the queue to re-read the row.
 */
type Step = "idle" | "asking" | "saving";

function useConfirmedAction(run: (id: string) => Promise<DismissalResult>, id: string, initial: Step = "idle") {
  const [step, setStep] = useState<Step>(initial);
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    setStep("saving");
    setError(null);
    const result = await run(id);
    if (result.ok) setStep("idle");
    else { setError(result.message); setStep("asking"); }
  };
  return { step, error, ask: () => { setError(null); setStep("asking"); }, cancel: () => setStep("idle"), confirm };
}

/** The row's dismissal state, owned by the action cell so that, while asking, the cell shows only the question (`initial`: static-markup tests). */
export function useDismissAction(id: string, initial?: "asking") {
  return useConfirmedAction(requestDismiss, id, initial);
}
export type DismissControl = ReturnType<typeof useDismissAction>;

/** The action cell's «Ya está en Siigo» (every billable row of «Listas», M-2): an item of the row's «⋯» menu (mockup 26-A). */
export function DismissAction({ id, menuOpen, control }: { id: string; menuOpen?: boolean; control?: DismissControl }) {
  const own = useDismissAction(id);
  const a = control ?? own;
  if (a.step === "idle") return <QueueRowMenu label="Más acciones" defaultOpen={menuOpen} items={[{ label: "Ya está en Siigo", onSelect: a.ask }]} />;
  return (
    <div className="flex flex-col items-end gap-1 whitespace-normal">
      <span role="status" className="max-w-[300px] whitespace-normal text-right text-xs text-slate-text">¿Ya se facturó en Siigo? Sale de «Listas» y queda en «Descartadas».</span>
      <span className="flex items-center gap-1">
        <Button size="sm" variant="primary" disabled={a.step === "saving"} onClick={() => void a.confirm()}>
          <Check className="h-3.5 w-3.5" aria-hidden="true" />{a.step === "saving" ? "Guardando…" : "Sí, ya está en Siigo"}
        </Button>
        <Button size="sm" variant="secondary" autoFocus disabled={a.step === "saving"} onClick={a.cancel}>Cancelar</Button>
      </span>
      {a.error && <span role="alert" className="max-w-[300px] whitespace-normal text-right text-xs text-danger">{a.error}</span>}
    </div>
  );
}

/** The eye drawer's footer for a dismissed row (V-06): any signed-in user, audited by the server. */
export function RestoreAction({ id, onDone }: { id: string; onDone?: () => void }) {
  const a = useConfirmedAction(async (key) => { const r = await requestRestore(key); if (r.ok) onDone?.(); return r; }, id);
  if (a.step === "idle") return <Button variant="secondary" onClick={a.ask}><Undo2 className="h-4 w-4" aria-hidden="true" />Volver a la lista</Button>;
  return (
    <div className="flex flex-col gap-1.5">
      <span role="status" className="text-[13px] text-slate-text">¿Volver a «Listas»? Se podrá facturar de nuevo.</span>
      <span className="flex items-center gap-1.5">
        <Button size="sm" variant="primary" disabled={a.step === "saving"} onClick={() => void a.confirm()}>{a.step === "saving" ? "Guardando…" : "Sí, volver a la lista"}</Button>
        <Button size="sm" variant="secondary" autoFocus disabled={a.step === "saving"} onClick={a.cancel}>Cancelar</Button>
      </span>
      {a.error && <span role="alert" className="text-xs text-danger">{a.error}</span>}
    </div>
  );
}
