import { AlertTriangle, CheckCircle2, Clock, Loader2, Pencil, ShieldQuestion } from "lucide-react";
import type { QueueState } from "@/mappers/queueState";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { formatQueueTime, type QueueStateWire } from "@/mappers/queueStateWire";

const CONFIG: Record<QueueState, { label: string; tone: BadgeTone; Icon: typeof Clock; spin?: boolean }> = {
  PENDIENTE: { label: "Pendiente", tone: "neutral", Icon: Clock },
  EN_EDICION: { label: "En edición", tone: "warn", Icon: Pencil },
  EN_PROCESO: { label: "En proceso", tone: "info", Icon: Loader2, spin: true },
  FACTURADO: { label: "Facturada", tone: "ok", Icon: CheckCircle2 },
  ERROR: { label: "Error", tone: "err", Icon: AlertTriangle },
};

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
      <Badge tone="neutral" icon={<ShieldQuestion className="h-3 w-3" aria-hidden="true" />} title="No se pudo verificar el estado de facturación de esta consulta.">
        Sin verificar
      </Badge>
    );
  }
  const { label, tone, Icon, spin } = CONFIG[queueState.state];
  const detail = queueStateDetail(queueState);
  return (
    <div className="flex flex-col items-center gap-0.5">
      <Badge tone={tone} icon={<Icon className={`h-3 w-3 ${spin ? "animate-spin" : ""}`} aria-hidden="true" />}>
        {label}
      </Badge>
      {detail && (
        <span className="line-clamp-2 max-w-full break-words text-2xs text-muted" title={detail}>
          {detail}
        </span>
      )}
    </div>
  );
}
