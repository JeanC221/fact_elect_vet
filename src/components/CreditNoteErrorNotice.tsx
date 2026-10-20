import { AlertTriangle, OctagonAlert } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import type { CreditNoteErrorView } from "@/components/creditNoteErrorView";

/** T14 14.12 — aviso de error de una anulación o nota crédito parcial (título · texto · qué hacer · detalle plegado). */
export function CreditNoteErrorNotice({ view }: { view: CreditNoteErrorView }) {
  const err = view.kind === "error";
  const Icon = err ? OctagonAlert : AlertTriangle;
  return (
    <Alert
      tone={err ? "err" : "warn"}
      icon={<Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
      title={view.title}
      detail={view.detail ? <p className="mt-1 whitespace-pre-wrap break-words">{view.detail}</p> : undefined}
      detailLabel={view.detailLabel}
    >
      {view.body && <p>{view.body}</p>}
      {view.steps && (
        <p className="mt-1.5">
          <b>Qué hacer ahora:</b> {view.steps}
        </p>
      )}
    </Alert>
  );
}
