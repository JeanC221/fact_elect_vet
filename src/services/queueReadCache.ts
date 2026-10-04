import type { buildQueueFromProvet } from "@/mappers/provetToQueue";
import { ttlFlight } from "./ttlFlight";

/**
 * Task 2.15 — how long one Provet read of the queue is shared. With a 30 s TTL
 * each instance starts at most 2 fan-outs/min per window, whatever the number
 * of devices polling it. No env var on purpose.
 */
export const QUEUE_CACHE_TTL_MS = 30_000;

/** What `GET /api/consultations` reads from Provet — Provet data ONLY. */
export interface QueuePayload {
  rows: ReturnType<typeof buildQueueFromProvet>;
  provetConsultations: number;
}

/**
 * Shared read of the queue, keyed by sync window (a window change never serves
 * another window's data). Lives in the module scope of ONE serverless
 * instance (Vercel Fluid reuses it across requests): it does not dedupe across
 * instances. Only the queue route may import it — emission routes
 * (`/api/invoices`, `/api/credit-notes`, `/api/partial-credit-notes`,
 * `/api/annulment-detector`) re-read Provet on every request (C-18/C-19), and
 * a test enforces it.
 */
export const queueReadCache = ttlFlight<number, QueuePayload>(QUEUE_CACHE_TTL_MS);

/**
 * Every cache hit hands out the same payload, so it is frozen before it is
 * cached: a per-request step (T5's `invoice_claims` cross) that mutated a row
 * would otherwise leak into every device's queue for the next 30 s. Such a
 * step must build new objects; on a frozen row an assignment throws.
 */
export function freezeDeep<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) freezeDeep(v);
  }
  return value;
}
