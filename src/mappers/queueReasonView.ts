import { formatCOP, type ConsultationQueueRow } from "./consultationQueue";
import { isExternallyInvoiced } from "./externalMatchView";
import { isZeroTotalClosed } from "./queueZeroTotal";

/**
 * Plan V · V5.2b (mockup `24-cola-ventas.html` V-06/V-07). Why a row is not in «Listas», for the eye drawer: the
 * words the «Estado» column used to carry in «Otras». Pure presentation over the row the queue already has (the server's
 * `queueState`, the Siigo verdict, Provet's `finalizedAt`); no requests, nothing invented — a missing date says nothing.
 * `null` = the row is in «Listas» (it has buttons, not an eye).
 */
export interface QueueReasonView {
  title: string;
  tone: "neutral" | "warn" | "ok";
  /** Número de la factura de Siigo cuando la app sabe cuál es (para copiarlo); `null` en los demás motivos. */
  reference: string | null;
  /** Detail lines under the title (who/when, the Siigo suspicion, what to do). */
  lines: string[];
  /** «19/11 · 17:48» (Colombia) or `null` when Provet gave no finalization instant. */
  finalizedLabel: string | null;
  /** Only a person's dismissal can be undone from the eye; the other reasons are facts, not decisions. */
  restorable: boolean;
}

/** «18/10 · 10:12» en hora de Colombia (UTC-5). Throws on an invalid instant: a wrong date is worse than none. */
export function formatReasonDate(value: Date | string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new RangeError("Fecha inválida en el motivo de la fila.");
  const parts = new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")}/${get("month")} · ${get("hour")}:${get("minute")}`;
}

/** What the app suspected in Siigo, in the words of the old column («Posible FV en Siigo · FV-3-20841 (+1)»). */
function suspicion(match: ConsultationQueueRow["externalMatch"]): string | null {
  if (!match) return null;
  if (match.kind === "one") return `Ya facturada en Siigo · ${match.name}`;
  if (match.kind === "many") {
    const [first, ...rest] = match.names;
    return `Posible factura en Siigo${first ? ` · ${first}${rest.length ? ` (+${rest.length})` : ""}` : ""}`;
  }
  return null;
}

export function queueReasonView(row: ConsultationQueueRow): QueueReasonView | null {
  const finalizedLabel = row.finalizedAt ? formatReasonDate(row.finalizedAt) : null;
  const state = row.queueState;
  const base = { finalizedLabel, restorable: false, reference: null, tone: "neutral" as const };
  if (state?.state === "FUERA_DE_CORTE") {
    return state.reason === "before_billing_start"
      ? { ...base, title: "Anterior al inicio de la app", lines: ["Se factura en Siigo Nube."] }
      : { ...base, tone: "warn", title: "Sin fecha de finalización en Provet", lines: ["No se puede facturar aquí. Avise a Administración."] };
  }
  if (state?.state === "DESCARTADA") {
    const who = state.message ?? "Descartada";
    const guess = suspicion(row.externalMatch);
    return {
      ...base, restorable: true, title: "Descartada · «Ya está en Siigo»",
      lines: [state.since ? `${who} · ${formatReasonDate(state.since)}` : who, ...(guess ? [`Sospecha de la app: ${guess}`] : [])],
    };
  }
  if (row.provetStatus === "closed" && isExternallyInvoiced(row)) {
    const one = row.externalMatch?.kind === "one" ? row.externalMatch.name : "";
    return { ...base, tone: "ok", reference: one || null, title: `Ya facturada en Siigo · ${one}`, lines: ["Hecha en Siigo Nube · no la emita aquí."] };
  }
  if (isZeroTotalClosed(row)) return { ...base, title: row.total === 0 ? "Sin cobro · total $ 0" : "Sin cobro", lines: row.total === 0 ? ["No hay nada que facturar."] : ["Solo trae ítems que no se facturan (Control y corte de puntos).", `La cabecera de Provet dice ${formatCOP(row.total)}: revise la factura en Provet.`] };
  if (row.provetStatus === "pending") return { ...base, tone: "warn", title: "Borrador en Provet", lines: ["Finalícela en Provet para facturar. Aún no tiene número de factura."] };
  return null;
}
