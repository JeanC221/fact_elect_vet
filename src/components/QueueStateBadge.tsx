import { Archive, CheckCircle2, CircleHelp, Clock, Loader2, OctagonAlert, Pencil, type LucideIcon } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { formatQueueTime, type QueueStateWire } from "@/mappers/queueStateWire";

/** The detail line under the badge: the server's message, plus «desde HH:MM» where it gives a `since`. */
export function queueStateDetail(queueState: QueueStateWire): string | null {
  // T8 (8.14): with a name, «En edición por <nombre>» replaces the role-only message; without one, as before.
  const editor = queueState.reason === "editing_elsewhere" ? queueState.editing?.name?.trim() : undefined;
  // PC7: the same person on another PC. «En proceso» only says «usted»: the claim does not store the workstation (PC6), so «otro puesto» would be a guess.
  const sameEditor = queueState.reason === "editing_elsewhere" && queueState.editing?.sameUser === true;
  const sameAttempt = queueState.attemptSameUser === true;
  // M.6b: «Emitiendo · Andrea · desde 10:42»; without a name the server's message stands.
  const doing = queueState.state === "EN_PROCESO" && (queueState.attemptName || sameAttempt) ? ({ emitting: "Emitiendo", annulling: "Anulando" } as Record<string, string>)[queueState.reason ?? ""] : undefined;
  const base = sameEditor ? "Usted la tiene abierta en otro puesto" : editor ? `En edición por ${editor}` : doing ? `${doing} · ${sameAttempt ? "usted" : queueState.attemptName}` : queueState.message;
  if (!base) return null;
  if (doing) {
    const at = formatQueueTime(queueState.since);
    return at ? `${base} · desde ${at}` : base;
  }
  const time = formatQueueTime(queueState.since);
  return time ? `${base} desde ${time}` : base;
}

type IconKey = "clock" | "pencil" | "loader" | "check" | "octagon" | "question" | "archive";
const ICONS: Record<IconKey, LucideIcon> = { archive: Archive, clock: Clock, pencil: Pencil, loader: Loader2, check: CheckCircle2, octagon: OctagonAlert, question: CircleHelp };

/** What the «Estado» cell shows for one row (T14 Q-03): badge, one line saying what to do, and — admin only — the raw server text. */
export interface QueueStatusView {
  label: string;
  tone: BadgeTone;
  icon: IconKey;
  spin?: boolean;
  /** 12 px line under the badge: who and what to do. */
  note: string | null;
  /** Server text that may carry internal wording (`last_error`, «registro pendiente de reparar»): shown folded, and only to administration. */
  technical: string | null;
}

/** «desde las 10:42» (the server's `since`, in the clinic's zone). */
function sinceNote(queueState: QueueStateWire): string | null {
  const at = formatQueueTime(queueState.since);
  return at ? `desde las ${at}` : null;
}

const ASK_ADMIN = "Avise a Administración";

/**
 * The words reception reads for a row's billing state. Pure presentation over the server's `state`/`reason`;
 * the server's own messages (queueState.ts) are untouched and, where they could be internal, only go to `technical`.
 * `null` = the server did not (or could not) classify the row: say so, never invent a state.
 */
export function queueStatusView(queueState: QueueStateWire | null | undefined): QueueStatusView {
  if (!queueState) {
    return { label: "Sin verificar", tone: "neutral", icon: "question", note: "No se pudo comprobar · espere o recargue", technical: null };
  }
  const { state, reason, message } = queueState;
  const technical = message;
  switch (state) {
    case "PENDIENTE":
      return { label: "Por facturar", tone: "neutral", icon: "clock", note: reason === "rebill" ? "Factura anulada · puede refacturarse" : null, technical: reason === "rebill" ? message : null };
    case "EN_EDICION": {
      const editor = queueState.editing?.name?.trim();
      const since = sinceNote(queueState);
      return {
        label: queueState.editing?.sameUser === true ? "Usted la tiene abierta en otro puesto" : editor ? `La está revisando ${editor}` : "La está revisando otro puesto",
        tone: "warn",
        icon: "pencil",
        note: [since, "puede abrirla igual"].filter(Boolean).join(" · "),
        technical: null,
      };
    }
    case "EN_PROCESO": {
      const verb = reason === "annulling" ? "Anulando" : "Emitiendo";
      const who = queueState.attemptSameUser === true ? "usted" : queueState.attemptName?.trim();
      return { label: who ? `${verb} · ${who}` : verb, tone: "info", icon: "loader", spin: true, note: sinceNote(queueState), technical: null };
    }
    case "FUERA_DE_CORTE":
      // F.2 — not billable here; F.4 moves these rows to their own section.
      return reason === "before_billing_start"
        ? { label: "Anterior al inicio de la app", tone: "neutral", icon: "archive", note: "Se factura en Siigo Nube", technical: null }
        : { label: "Sin fecha de finalización en Provet", tone: "warn", icon: "question", note: ASK_ADMIN, technical: null };
    case "DESCARTADA":
      // V3.2 — «Ya está en Siigo»: quién y cuándo vienen del servidor (`message`, `since`).
      return { label: "Descartada · ya en Siigo", tone: "neutral", icon: "archive", note: [message, sinceNote(queueState)].filter(Boolean).join(" · ") || null, technical: null };
    case "FACTURADO":
      return { label: "Facturada", tone: "ok", icon: "check", note: reason === "dian_pending" ? message : null, technical: reason === "legacy_history" || reason === "history_missing" ? technical : null };
    case "ERROR":
      switch (reason) {
        case "unknown":
          return { label: "Resultado sin confirmar", tone: "err", icon: "octagon", note: `No la facture de nuevo · ${ASK_ADMIN.toLowerCase()}`, technical };
        case "orphan_pending":
          return { label: "Resultado sin confirmar", tone: "err", icon: "octagon", note: "No la facture de nuevo · la revisión automática está en curso", technical: null };
        case "dian_rejected":
          return { label: "Rechazada por la DIAN", tone: "err", icon: "octagon", note: "Corríjala en Siigo Nube · no la emita de nuevo aquí", technical };
        case "annulment_unconfirmed":
        case "orphan_annulling":
          return { label: "Anulación sin confirmar", tone: "err", icon: "octagon", note: ASK_ADMIN, technical };
        case "unknown_status":
          return { label: "Estado no reconocido", tone: "err", icon: "octagon", note: ASK_ADMIN, technical };
        default:
          return { label: "Error", tone: "err", icon: "octagon", note: message, technical: null };
      }
  }
}

/**
 * Task 5.7 — presentational badge for the server's billing state of one queue row.
 * `null` = the server did not (or could not) classify the row: say so, never
 * invent a state.
 */
export function QueueStateBadge({ queueState, isAdmin = false }: { queueState: QueueStateWire | null | undefined; isAdmin?: boolean }) {
  const v = queueStatusView(queueState);
  const Icon = ICONS[v.icon];
  return (
    <div className="flex flex-col items-start gap-0.5">
      <Badge tone={v.tone} icon={<Icon className={`h-3 w-3 ${v.spin ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />}>
        {v.label}
      </Badge>
      {v.note && (
        <span className="line-clamp-2 max-w-[300px] break-words text-xs text-muted" title={v.note}>
          {v.note}
        </span>
      )}
      {isAdmin && v.technical && (
        <details className="max-w-[300px] text-xs text-muted">
          <summary className="cursor-pointer">Detalle técnico</summary>
          <span className="break-words">{v.technical}</span>
        </details>
      )}
    </div>
  );
}
