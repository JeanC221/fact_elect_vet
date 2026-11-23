import { documentKeySchema } from "@/mappers/documentKey";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";
import { canBillState } from "@/mappers/queueStateWire";
import { SESSION_AGAIN_HINT, SESSION_CLOSED_TITLE } from "@/mappers/uxPulido";

/**
 * Plan V · V3.4 (`docs/PLAN_VENTAS_MOSTRADOR.md` P3) — the browser half of «Ya está en Siigo» / «Volver a la lista».
 * Pure; the server rules live in `queueDismissals.ts` (V3.2/V3.3). Refresh contract: the service fires
 * `QUEUE_DISMISSAL_EVENT` after the server confirmed the write, `useQueueStatePoll` reads that row's state at once,
 * and the 10 s `queue-state` poll covers the other desks.
 */
export const QUEUE_DISMISSAL_EVENT = "queue-dismissal-changed";

/** Billable now (verified state), finalized, and keyed by an 11-digit Provet invoice number — a draft or a consultation id has nothing to dismiss. */
export function canDismissRow(row: Pick<ConsultationQueueRow, "id" | "provetStatus" | "queueState">): boolean {
  return row.provetStatus === "closed" && !!row.queueState && canBillState(row.queueState.state) && documentKeySchema.safeParse(row.id).success;
}

export const isDismissedRow = (row: Pick<ConsultationQueueRow, "queueState">): boolean => row.queueState?.state === "DESCARTADA";

/** The server's Spanish message when it sent one; otherwise a human text by status. Never a raw code. */
export function dismissFailureMessage(status: number | null, data: unknown, what: "quitar" | "volver"): string {
  const message = (data as { error?: { message?: unknown } } | null)?.error?.message;
  if (typeof message === "string" && message.trim()) return message;
  const action = what === "quitar" ? "quitar la factura de la lista" : "volver a poner la factura en la lista";
  if (status === null) return `No se pudo ${action}: sin conexión con el servidor. No se cambió nada; reintente.`;
  if (status === 401) return `${SESSION_CLOSED_TITLE}. ${SESSION_AGAIN_HINT}`;
  if (status === 503) return `No se pudo ${action}: la base de datos no respondió. No se cambió nada; reintente.`;
  return `No se pudo ${action}. No se cambió nada; reintente.`;
}

/**
 * The light read after a save has the row's verified state, or not: with a billing cutoff saved, `/api/queue-state`
 * withholds a billable state (a row just sent «Volver a la lista») when its instance holds no fresh Provet facts, so the
 * row stays «Descartada» until the 20 s Provet poll. Then the queue must run that full poll now, not wait for it.
 */
export const needsFullRefresh = (id: string, states: ReadonlyMap<string, unknown> | null): boolean => !states?.has(id);
