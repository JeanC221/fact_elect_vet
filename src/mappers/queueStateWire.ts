import type { QueueRowState, QueueState } from "@/mappers/queueState";

/**
 * Task 5.7 — the client side of `GET /api/consultations`' per-row `queueState`
 * (`docs/AUDIT_REPORT.md` §9.2-B/D). Type-only imports from `queueState.ts`: that
 * module pulls the database layer, which must never reach the browser bundle.
 *
 * JSON turns the server's `Date` fields into ISO strings and drops `undefined`.
 */
export interface QueueStateWire extends Omit<QueueRowState, "since" | "editing"> {
  since?: string;
  /** T8 (8.14): `name` = `display_name` of the OTHER workstation's person; `null` = shared login or lock from before T8. */
  editing?: { mine: boolean; role: "admin" | "employee"; until: string; name?: string | null };
}

/** `meta.queueState`: "unavailable" = the server could not cross the claims, history and locks. */
export type QueueStateStatus = "ok" | "unavailable";

/** §9.2-B last column: «Facturar» enabled for PENDIENTE, and for EN_EDICION (with a warning). */
export function canBillState(state: QueueState): boolean {
  return state === "PENDIENTE" || state === "EN_EDICION";
}

interface PartitionableRow {
  id: string;
  queueState?: QueueStateWire | null;
}

export interface QueuePartition<T extends PartitionableRow> {
  /** What the table lists. Rows keep `queueState` only when the server's verdict is trusted. */
  rows: T[];
  /** FACTURADO rows left out (§9.5-4); 0 when the server state is unavailable. */
  hiddenInvoiced: number;
  /** The server could not verify billing state: the caller shows the persistent warning. */
  unverified: boolean;
}

/**
 * Which rows the queue lists.
 * - Server state `ok`: hide FACTURADO, list everything else with its `queueState`.
 * - Anything else (`unavailable`, no fetch yet, cache or mock rows): the pre-5.7
 *   filter by invoice history, and every row's `queueState` is dropped — a state
 *   that was not just read from the server must never be shown as current.
 * A row the server could not classify (`queueState` null/absent) falls back to
 * the history filter too, so it is never offered as pending when it is invoiced.
 */
export function partitionQueueRows<T extends PartitionableRow>(
  rows: T[],
  status: QueueStateStatus | null,
  invoicedConsultationIds: ReadonlySet<string>,
): QueuePartition<T> {
  const trusted = status === "ok";
  const out: T[] = [];
  let hiddenInvoiced = 0;
  let unverified = !trusted;
  for (const row of rows) {
    const state = trusted ? row.queueState ?? null : null;
    if (!state) {
      if (trusted) unverified = true;
      if (invoicedConsultationIds.has(row.id)) continue;
      out.push({ ...row, queueState: null });
      continue;
    }
    if (state.state === "FACTURADO") {
      hiddenInvoiced += 1;
      continue;
    }
    out.push(row);
  }
  return { rows: out, hiddenInvoiced, unverified };
}

/** HH:MM in the clinic's zone; the server sends no clock times in its messages (§9.2-B). */
export function formatQueueTime(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("es-CO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(d);
}
