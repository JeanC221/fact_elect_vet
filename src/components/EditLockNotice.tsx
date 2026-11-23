import { Pencil } from "lucide-react";
import type { EditLockSnapshot } from "@/hooks/editLockController";
import { formatQueueTime } from "@/mappers/queueStateWire";
import { EDIT_LOCK_UNKNOWN_TEXT } from "@/mappers/uxPulido";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";

interface EditLockNoticeProps extends EditLockSnapshot {
  onClose: () => void;
  onTakeover: () => void;
  onDismiss: () => void;
}

/** What the warning says about the other workstation: what happened (`title`) and what it means (`text`). */
export function editLockMessage(status: EditLockSnapshot["status"], holder: EditLockSnapshot["holder"]): { title: string; text: string } | null {
  const roleLabel = holder?.role === "admin" ? "administración" : "recepción";
  const since = holder ? formatQueueTime(holder.since) : null;
  const from = since ? ` desde ${since}` : "";
  const name = holder?.name;
  // PC7: the holder is the caller's own person (PC6 `sameUser`, never true on this very PC): say «Usted», never their name as a third person.
  if (holder?.sameUser === true && (status === "other" || status === "lost")) {
    return {
      title: status === "other" ? `Usted la tiene abierta en otro puesto${from}` : `Usted la tomó en otro puesto${from}`,
      text: status === "other"
        ? "Si la emite desde los dos puestos, solo vale la primera; la segunda queda bloqueada. Cierre una de las dos."
        : "Puede seguir y emitir, pero revise que no la esté emitiendo en el otro puesto.",
    };
  }
  if (status === "other") {
    return {
      title: name ? `${name} tiene abierta esta consulta${from}` : `Esta consulta está abierta en otro puesto (${roleLabel})${from}`,
      text: "Si las dos la emiten, solo vale la primera; la segunda queda bloqueada. Pregúntele antes de seguir.",
    };
  }
  if (status === "lost") {
    return {
      title: name ? `${name} tomó esta consulta${from}` : `Otro puesto (${roleLabel}) tomó esta consulta${from}`,
      text: "Puede seguir y emitir, pero revise que no la estén emitiendo en el otro puesto.",
    };
  }
  if (status === "unknown") {
    return {
      title: "No se pudo comprobar si otro puesto tiene abierta esta consulta",
      text: EDIT_LOCK_UNKNOWN_TEXT,
    };
  }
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
    <Alert
      tone="warn"
      icon={<Pencil className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
      title={message.title}
      actions={
        status === "other" ? (
          <>
            <Button variant="primary" size="sm" onClick={onClose}>Cerrar</Button>
            <Button variant="secondary" size="sm" onClick={onTakeover}>La facturo yo</Button>
          </>
        ) : (
          <Button variant="secondary" size="sm" onClick={onDismiss}>Entendido</Button>
        )
      }
    >
      {message.text}
    </Alert>
  );
}
