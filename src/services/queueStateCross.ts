import type { Deadline } from "@/services/httpTimeout";
import { readQueueState, QueueStateReadError } from "@/services/queueStateStore";
import { canBill, queueRowState, type QueueRowState } from "@/mappers/queueState";
import { rowCutoffClass, type BillingCutoffClass } from "@/mappers/billingCutoff";
import { applyDismissal } from "@/mappers/queueDismissal";
import { minAgeMinutesSetting } from "@/mappers/claimReconciliation";
import type { ProvetStatus } from "@/mappers/consultationQueue";

/**
 * Task 5.5 / M.6a / F.2b — the per-request cross both queue routes answer with
 * (`GET /api/consultations` and `GET /api/queue-state`): `readQueueState`
 * (claims × history × soft locks × the billing cutoff × V3.2's dismissals, one
 * statement) + `queueRowState` + `applyDismissal` for every id. The routes differ only in where the Provet
 * facts of a row come from (`CutoffLookup`).
 */

export interface QueueStateCross {
  /** `null` = the cross failed: every row goes out with `queueState: null`. */
  states: Map<string, QueueRowState> | null;
  /** Postgres `now()` of the cross (ISO); `null` when it failed or there were no rows to read. */
  serverNow: string | null;
}

/**
 * The cutoff class of one row against a saved cutoff: `null` = the rule does
 * not apply (Provet not Finalized); `undefined` = the caller cannot tell (no
 * Provet facts for it) — a billable state is then withheld (absent from
 * `states`, `queueState: null` on the wire), never offered.
 */
export type CutoffLookup = (id: string, cutoff: Date) => BillingCutoffClass | null | undefined;

/**
 * Any failure (database down, timeout, no `app_settings` row, an impossible
 * row, a bug) answers `unavailable` instead of failing the poll: the client
 * keeps its fallback, and emission is still guarded by the claim (§9.2-D) and,
 * from F.3, by the cutoff on the server. A cutoff that cannot be read is never
 * «no cutoff». No cutoff saved = the rule does not apply (Pruebas today).
 * A `QueueStateReadError` logs its code only; anything else is a bug here and
 * logs the error itself.
 */
export async function crossQueueState(
  ids: readonly string[],
  deviceId: string | null,
  deadline: Deadline,
  cutoffOf: CutoffLookup,
  logTag: string,
  userId: string | null = null,
): Promise<QueueStateCross> {
  try {
    const { serverNow, rows, billingStartAt: cutoff } = await readQueueState(ids, deviceId, deadline, userId);
    // No ids → no query → no clock, and nothing to age.
    if (!serverNow) return { states: new Map(), serverNow: null };
    const minAgeMinutes = minAgeMinutesSetting();
    const states = new Map<string, QueueRowState>();
    for (const [id, { dismissal, ...row }] of rows) {
      const input = { ...row, now: serverNow, minAgeMinutes };
      // V3.2 — a dismissal only replaces a billable state, and before the cutoff: DESCARTADA is never billable.
      const plain = applyDismissal(queueRowState(input), dismissal);
      // The cutoff only ever takes a billable row out of billing (F.2).
      if (cutoff === null || !canBill(plain.state)) {
        states.set(id, plain);
        continue;
      }
      const cls = cutoffOf(id, cutoff);
      if (cls === undefined) continue;
      states.set(id, cls === null || cls === "after" ? plain : queueRowState({ ...input, cutoff: cls }));
    }
    return { states, serverNow: serverNow.toISOString() };
  } catch (err) {
    if (err instanceof QueueStateReadError) console.error(`[${logTag}] estado de facturación no disponible: ${err.code}`);
    else console.error(`[${logTag}] estado de facturación no disponible:`, err);
    return { states: null, serverNow: null };
  }
}

/** The two fields of a queue row the cutoff rule reads. */
export interface QueueCutoffFact {
  provetStatus: ProvetStatus;
  finalizedAt?: string | null;
}

/**
 * How long the light poll trusts the facts of the last full poll on its
 * instance. The full poll runs every 20 s per device (Provet read shared for
 * 30 s), so on an instance the queue is actually served from they are seldom
 * older than that; past this they may describe a Provet invoice that changed
 * since (R-F1), and the light poll withholds the row instead.
 */
export const QUEUE_CUTOFF_FACTS_TTL_MS = 60_000;

/**
 * Per instance (module scope), like `queueReadCache`: the facts of the LAST
 * queue `GET /api/consultations` served here, replaced wholesale on every
 * poll. Only the id → fact pairs are kept, never the payload. Not the cache
 * module itself: the light route must not reach it (`queue-state/route.test.ts`).
 */
let facts = new Map<string, QueueCutoffFact>();
let factsAt = Number.NEGATIVE_INFINITY;

export const queueCutoffFacts = {
  remember(rows: readonly ({ id: string } & QueueCutoffFact)[], now: number = Date.now()): void {
    const next = new Map<string, QueueCutoffFact>();
    for (const row of rows) next.set(row.id, { provetStatus: row.provetStatus, finalizedAt: row.finalizedAt ?? null });
    facts = next;
    factsAt = now;
  },
  /** `undefined` = not held here, or held for longer than `QUEUE_CUTOFF_FACTS_TTL_MS`. */
  get(id: string, now: number = Date.now()): QueueCutoffFact | undefined {
    return now - factsAt < QUEUE_CUTOFF_FACTS_TTL_MS ? facts.get(id) : undefined;
  },
  clear(): void {
    facts = new Map();
    factsAt = Number.NEGATIVE_INFINITY;
  },
};

/**
 * The light poll's lookup: only a fresh fact of a Finalized invoice can be
 * classified. No fact, a stale one, or a fact that says «not Finalized» (it
 * may be Finalized by now, before the cutoff) → `undefined`, so this poll
 * never turns FUERA_DE_CORTE back into PENDIENTE.
 */
export const cutoffFromFacts: CutoffLookup = (id, cutoff) => {
  const fact = queueCutoffFacts.get(id);
  return fact ? (rowCutoffClass(fact, cutoff) ?? undefined) : undefined;
};
