import { AlertTriangle } from "lucide-react";
import type { EditLockSnapshot } from "@/hooks/editLockController";
import { formatQueueTime } from "@/mappers/queueStateWire";

interface EditLockNoticeProps extends EditLockSnapshot {
  onClose: () => void;
  onTakeover: () => void;
  onDismiss: () => void;
}

const BOX = "flex flex-col gap-2 rounded-md border border-status-draft-border bg-status-draft-bg px-2 py-2 text-xs text-status-draft-text";
const BTN = "rounded-md border border-grid-line bg-pure-white px-2 py-1 text-xs font-semibold text-slate-text hover:bg-cool-grey";

/** What the warning says about the other workstation. */
export function editLockMessage(status: EditLockSnapshot["status"], holder: EditLockSnapshot["holder"]): string | null {
  const roleLabel = holder?.role === "admin" ? "administración" : "recepción";
  const since = holder ? formatQueueTime(holder.since) : null;
  const from = since ? ` desde ${since}` : "";
  const name = holder?.name;
  if (status === "other") {
    return name
      ? `${name} tiene abierta esta consulta${from}. Si ambos la emiten, solo se acepta la primera.`
      : `Esta consulta está abierta en otro puesto (${roleLabel})${from}. Si ambos la editan, el primero en emitir gana.`;
  }
  if (status === "lost") {
    return name
      ? `${name} tomó esta consulta${from}. Puede seguir y emitir, pero revise que no la estén emitiendo en el otro puesto.`
      : `Otro puesto (${roleLabel}) tomó esta consulta${from}. Puede seguir y emitir, pero revise que no la estén emitiendo en el otro puesto.`;
  }
  if (status === "unknown") return "No se pudo comprobar si otro puesto tiene abierta esta consulta.";
  return null;
}

/**
 * Task 5.8 — soft-lock warning at the top of the quick-edit drawer. Purely
 * informative: it renders buttons of its own and never touches the emit button.
 */
export function EditLockNotice({ status, holder, onClose, onTakeover, onDismiss }: EditLockNoticeProps) {
  const message = editLockMessage(status, holder);
  if (message === null) return null;
  return (
    <div role="alert" className={BOX}>
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </div>
      <div className="flex justify-end gap-2">
        {status === "other" ? (
          <>
            <button type="button" onClick={onClose} className={BTN}>Cerrar</button>
            <button type="button" onClick={onTakeover} className={BTN}>Continuar de todos modos</button>
          </>
        ) : (
          <button type="button" onClick={onDismiss} className={BTN}>Entendido</button>
        )}
      </div>
    </div>
  );
}
