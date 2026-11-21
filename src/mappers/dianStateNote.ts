import { formatDianCheckedAgo, type InvoiceHistoryRow } from "@/mappers/invoiceHistory";

/**
 * H-04 (Jean, 2026-11-21; mockup `docs/ui/mockups/28-historial-estado-dian.html`) — the line under the DIAN badge that says what
 * happened and what comes next. Pure: `now` is passed in. The texts come from facts the row already has; nothing is guessed:
 * «la app pregunta sola» is said only for a row whose stamp was requested (the refresher's own predicate, `dianStatusStore.ts`),
 * and the DIAN's rejection message is cut, never rewritten.
 */
export type NoteTone = "muted" | "warn" | "err";
export interface StateNote { tone: NoteTone; text: string }

const HOUR_MS = 3_600_000;
/** The automatic refresh stops here (`dianStatusStore.ts`: a Draft is read while `now − emitted < 72 h`). */
export const PENDING_STOP_MS = 72 * HOUR_MS;
const PREVIEW_MAX = 80;

type PendingRow = Pick<InvoiceHistoryRow, "status" | "stampRequested" | "emittedAt" | "dianCheckedAt">;

export function dianPendingNote(r: PendingRow, now: Date): StateNote | null {
  if (r.status !== "Draft") return null;
  const checked = r.dianCheckedAt ? formatDianCheckedAgo(r.dianCheckedAt, now) : null;
  // No stamp requested: the refresher never reads this row, so «la app pregunta sola» would be false. Keep the old note.
  if (r.stampRequested !== true) return checked ? { tone: "muted", text: `consultada ${checked}` } : null;
  const age = now.getTime() - new Date(r.emittedAt).getTime();
  if (age >= PENDING_STOP_MS) return { tone: "warn", text: "Más de 72 h sin respuesta. La app dejó de preguntar: revise la factura en Siigo Nube con el área que corresponde." };
  if (age > HOUR_MS) return { tone: "warn", text: "Más de 1 h sin respuesta · avise al área que corresponde" };
  if (checked) return { tone: "muted", text: `Consultada ${checked} · la app vuelve a preguntar sola` };
  return { tone: "muted", text: "Aún sin consultar · la app pregunta sola en pocos minutos" };
}

/** First line of the DIAN's message with text, at most 80 characters («…» when cut). */
export function rejectionPreview(message: string): string {
  const line = message.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return line.length > PREVIEW_MAX ? `${line.slice(0, PREVIEW_MAX).trimEnd()}…` : line;
}

export function rejectionNote(r: Pick<InvoiceHistoryRow, "status" | "dianErrors">, reasonOpen: boolean): StateNote | null {
  if (r.status !== "Rejected") return null;
  const message = r.dianErrors?.trim();
  if (!message) return { tone: "err", text: "La DIAN no dio un motivo. Revise la factura en Siigo Nube." };
  return reasonOpen ? null : { tone: "err", text: rejectionPreview(message) };
}
