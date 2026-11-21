import type { QueueStateStatus, QueueStateWire } from "@/mappers/queueStateWire";

/**
 * M.6b (`docs/AUDIT_REPORT.md` §16.3-C) — the pure half of the light queue-state poll: build the
 * `GET /api/queue-state` URL, read its answer and lay it over the rows the Provet poll loaded.
 * Type-only imports: this runs in the browser bundle.
 */

/** Mirror of the route's `MAX_QUEUE_STATE_IDS`; the route module pulls the database layer, so it cannot be imported here. */
export const QUEUE_STATE_POLL_MAX_IDS = 200;
/** The open panel's row, and the rows the page lists. The Provet poll keeps its own (slower) interval. */
export const OPEN_ROW_POLL_MS = 5_000;
export const PAGE_POLL_MS = 10_000;

const STATES: ReadonlySet<string> = new Set(["PENDIENTE", "EN_EDICION", "EN_PROCESO", "FACTURADO", "ERROR", "FUERA_DE_CORTE", "DESCARTADA"]);

/** Open row first (it is the one that must never be missing), duplicates dropped, at most one server page. */
export function pollIds(openId: string | null, pageIds: readonly string[]): string[] {
  const ids = new Set<string>();
  if (openId) ids.add(openId);
  for (const id of pageIds) {
    if (ids.size >= QUEUE_STATE_POLL_MAX_IDS) break;
    ids.add(id);
  }
  return [...ids];
}

export function queueStatePollUrl(ids: readonly string[]): string {
  return `/api/queue-state?ids=${encodeURIComponent(ids.join(","))}`;
}

export interface QueueStateUpdate {
  status: QueueStateStatus;
  /** Only rows the server classified; a `null` state is «could not tell», never «nothing claimed». */
  states: ReadonlyMap<string, QueueStateWire>;
}

/** `null` = not the shape the route sends (the caller keeps what it has). */
export function parseQueueStateResponse(data: unknown): QueueStateUpdate | null {
  if (typeof data !== "object" || data === null) return null;
  const { rows, meta } = data as { rows?: unknown; meta?: { queueState?: unknown } };
  if (!Array.isArray(rows) || typeof meta !== "object" || meta === null) return null;
  const status: QueueStateStatus = meta.queueState === "ok" ? "ok" : "unavailable";
  const states = new Map<string, QueueStateWire>();
  if (status === "ok") {
    for (const item of rows as unknown[]) {
      if (typeof item !== "object" || item === null) continue;
      const { id, queueState } = item as { id?: unknown; queueState?: unknown };
      if (typeof id !== "string" || typeof queueState !== "object" || queueState === null) continue;
      if (!STATES.has((queueState as { state?: unknown }).state as string)) continue;
      states.set(id, queueState as QueueStateWire);
    }
  }
  return { status, states };
}

interface StatefulRow {
  id: string;
  queueState?: QueueStateWire | null;
}

/**
 * Lays `states` over `rows`. Same array back when nothing changed, so React skips the render and the
 * M.4 holds (which count Provet polls, not these) are untouched. A row without an entry keeps its state.
 */
export function mergeQueueStates<T extends StatefulRow>(rows: readonly T[], states: ReadonlyMap<string, QueueStateWire>): readonly T[] {
  let changed = false;
  const next = rows.map((row) => {
    const incoming = states.get(row.id);
    if (!incoming || JSON.stringify(incoming) === JSON.stringify(row.queueState ?? null)) return row;
    changed = true;
    return { ...row, queueState: incoming };
  });
  return changed ? next : rows;
}

/**
 * A Provet poll that STARTED before a light poll merged a state must not put the older state back
 * (a FACTURADO row would flash as PENDIENTE and re-enable its button until the next poll).
 * `newer` holds the light states merged after that Provet poll began.
 */
export function keepNewerStates<T extends StatefulRow>(rows: readonly T[], newer: ReadonlyMap<string, QueueStateWire>): readonly T[] {
  return newer.size === 0 ? rows : mergeQueueStates(rows, newer);
}
