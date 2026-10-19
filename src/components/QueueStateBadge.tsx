import { AlertTriangle, CheckCircle2, Clock, Loader2, Pencil, ShieldQuestion } from "lucide-react";
import type { QueueState } from "@/mappers/queueState";
import { formatQueueTime, type QueueStateWire } from "@/mappers/queueStateWire";

const CONFIG: Record<QueueState, { label: string; text: string; bg: string; border: string; Icon: typeof Clock; spin?: boolean }> = {
  PENDIENTE: { label: "Pendiente", text: "text-muted", bg: "bg-cool-grey", border: "border-grid-line", Icon: Clock },
  EN_EDICION: { label: "En edición", text: "text-status-draft-text", bg: "bg-status-draft-bg", border: "border-status-draft-border", Icon: Pencil },
  EN_PROCESO: { label: "En proceso", text: "text-status-draft-text", bg: "bg-status-draft-bg", border: "border-status-draft-border", Icon: Loader2, spin: true },
  FACTURADO: { label: "Facturada", text: "text-status-accepted-text", bg: "bg-status-accepted-bg", border: "border-status-accepted-border", Icon: CheckCircle2 },
  ERROR: { label: "Error", text: "text-status-rejected-text", bg: "bg-status-rejected-bg", border: "border-status-rejected-border", Icon: AlertTriangle },
};

const BADGE = "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold";

/** The detail line under the badge: the server's message, plus «desde HH:MM» where it gives a `since`. */
export function queueStateDetail(queueState: QueueStateWire): string | null {
  // T8 (8.14): with a name, «En edición por <nombre>» replaces the role-only message; without one, as before.
  const editor = queueState.reason === "editing_elsewhere" ? queueState.editing?.name?.trim() : undefined;
  // M.6b: «Emitiendo · Andrea · desde 10:42»; without a name the server's message stands.
  const doing = queueState.state === "EN_PROCESO" && queueState.attemptName ? ({ emitting: "Emitiendo", annulling: "Anulando" } as Record<string, string>)[queueState.reason ?? ""] : undefined;
  const base = editor ? `En edición por ${editor}` : doing ? `${doing} · ${queueState.attemptName}` : queueState.message;
  if (!base) return null;
  if (doing) {
    const at = formatQueueTime(queueState.since);
    return at ? `${base} · desde ${at}` : base;
  }
  const time = formatQueueTime(queueState.since);
  return time ? `${base} desde ${time}` : base;
}

/**
 * Task 5.7 — presentational badge for the server's billing state of one queue row.
 * `null` = the server did not (or could not) classify the row: say so, never
 * invent a state.
 */
export function QueueStateBadge({ queueState }: { queueState: QueueStateWire | null | undefined }) {
  if (!queueState) {
    return (
      <span className={`${BADGE} border-grid-line bg-cool-grey text-muted`} title="No se pudo verificar el estado de facturación de esta consulta.">
        <ShieldQuestion className="h-3 w-3" aria-hidden="true" />
        Sin verificar
      </span>
    );
  }
  const { label, text, bg, border, Icon, spin } = CONFIG[queueState.state];
  const detail = queueStateDetail(queueState);
  return (
    <div className="flex flex-col items-center gap-0.5">
      <span className={`${BADGE} ${bg} ${text} ${border}`}>
        <Icon className={`h-3 w-3 ${spin ? "animate-spin" : ""}`} aria-hidden="true" />
        {label}
      </span>
      {detail && (
        <span className="line-clamp-2 max-w-full break-words text-2xs text-muted" title={detail}>
          {detail}
        </span>
      )}
    </div>
  );
}
