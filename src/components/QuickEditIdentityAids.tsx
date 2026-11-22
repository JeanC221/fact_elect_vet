"use client";

import { AlertTriangle, Info } from "lucide-react";
import type { QuickEditFormValues } from "@/mappers/consultationQueue";
import { customerNoticeView } from "@/mappers/siigoCustomerNotice";
import { useSiigoCustomer } from "@/hooks/useSiigoCustomer";
import { QuickEditFinalConsumer } from "./QuickEditFinalConsumer";

/**
 * Plan V · V4.2 + V4.3 — the identity helpers of the drawer: the explicit «Consumidor final» action and the notice
 * «este documento ya existe en Siigo con otros datos» (Siigo ignores the typed name/email for an existing third
 * party, `EVIDENCIA_APIS.md §1.14`). The notice is informative only: it never disables the button and writes nothing.
 */
export function QuickEditIdentityAids({ values, onApply, disabled }: { values: QuickEditFormValues; onApply: (patch: Partial<QuickEditFormValues>) => void; disabled?: boolean }) {
  const { state } = useSiigoCustomer(values.identificationNumber, values.identificationType === "NIT", !disabled);
  const view = customerNoticeView(state, { name: values.name, email: values.email });
  const warn = view?.tone === "warn";
  return (
    <>
      <QuickEditFinalConsumer disabled={disabled} onApply={onApply} />
      {view && (
        <div role={warn ? "alert" : "status"} data-testid="siigo-customer-notice" className={`flex items-start gap-2 rounded-md border p-2 text-xs ${warn ? "border-status-draft-border bg-status-draft-bg text-status-draft-text" : "border-input-border text-muted"}`}>
          {warn ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          <div className="flex min-w-0 flex-col gap-0.5">
            <b>{view.title}</b>
            {view.lines.map((l) => <span key={l}>{l}</span>)}
            {view.footer && <span>{view.footer}</span>}
          </div>
        </div>
      )}
    </>
  );
}
