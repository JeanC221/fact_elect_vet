import { schedule } from "@/services/withAudit";
import { readSiigoRequestCap, runClaimReconciliation } from "@/services/claimReconciler";
import { getSiigoAccessToken } from "@/services/siigoAuth";
import { createDeadline } from "@/services/httpTimeout";

/**
 * Task 6.10 — opportunistic orphan-claim reconciliation after a queue poll
 * (`docs/AUDIT_REPORT.md` §8.2-G). The hourly cron is the guarantee; this only
 * shortens the wait while someone has the queue open.
 *
 * - Runs in `after()`, once the queue's response is out, and outside
 *   `queueReadCache` (rule T5): the queue answer is the same with or without it.
 * - At most one pass per instance every 5 minutes. The slot is taken when the
 *   pass is scheduled, so polls that arrive while it runs do not start another;
 *   a failed pass keeps the slot (a database that is down is not hammered).
 *   Across instances and against the cron, the 5-minute lease (§8.2-B) keeps a
 *   claim from being scanned twice; this pass does not use the cron/admin start
 *   slot (`reconcileThrottle.ts`). With 1 claim a pass sends at most 6 Siigo
 *   GETs (≤ 5 listing pages + 1 detail), whatever the cap.
 * - One claim, 40 s. The default 70 s "minimum to start a claim" and 30 s write
 *   reserve are sized for the 280 s / 10-claim cron pass and would never let
 *   this one start (§H 6.7): here Siigo gets everything but 10 s (one claim
 *   write + its event + `ops.reconcile_run`) and a claim or listing starts with
 *   ≥ 20 s left, i.e. ≥ 10 s for Siigo.
 * - The 40 s end at the latest 10 s before the route's `maxDuration` (after()
 *   work counts against it), as an absolute time: a late after() gets less, not
 *   more. With < 20 s left nothing runs (no lease, no event) and the slot is
 *   given back for the next poll.
 * - Never throws and never touches the response: any failure is logged.
 */

export const QUEUE_RECONCILE_INTERVAL_MS = 5 * 60_000;
export const QUEUE_RECONCILE_BUDGET_MS = 40_000;
export const QUEUE_RECONCILE_MIN_CLAIM_BUDGET_MS = 20_000;
export const QUEUE_RECONCILE_WRITE_RESERVE_MS = 10_000;
/** Kept between the end of the pass and the function's `maxDuration`. */
const LIFETIME_MARGIN_MS = 10_000;

let lastStartedAt: number | null = null;

/** Tests only: forget the per-instance slot. */
export function resetQueueReconcileThrottle(): void {
  lastStartedAt = null;
}

/**
 * `requestStartedAt` and `maxDurationMs` locate the end of the function's
 * life; `now` is injectable for tests.
 */
export function scheduleQueueReconciliation(
  requestStartedAt: number,
  maxDurationMs: number,
  now: () => number = Date.now,
): void {
  try {
    const at = now();
    if (lastStartedAt !== null && at - lastStartedAt < QUEUE_RECONCILE_INTERVAL_MS) return;
    const endsAt = Math.min(at + QUEUE_RECONCILE_BUDGET_MS, requestStartedAt + maxDurationMs - LIFETIME_MARGIN_MS);
    if (endsAt - at < QUEUE_RECONCILE_MIN_CLAIM_BUDGET_MS) return;
    lastStartedAt = at;
    schedule(() => runQueuePass(at, endsAt, now));
  } catch (err) {
    console.error("[reconcile] no se pudo programar la pasada de la cola:", err);
  }
}

async function runQueuePass(slot: number, endsAt: number, now: () => number): Promise<void> {
  try {
    const maxSiigoRequests = await readSiigoRequestCap();
    if (endsAt - now() < QUEUE_RECONCILE_MIN_CLAIM_BUDGET_MS) {
      if (lastStartedAt === slot) lastStartedAt = null;
      return;
    }
    const deadline = createDeadline(endsAt - now(), now);
    await runClaimReconciliation(
      {
        trigger: "queue",
        maxSiigoRequests,
        maxClaims: 1,
        minClaimBudgetMs: QUEUE_RECONCILE_MIN_CLAIM_BUDGET_MS,
        writeReserveMs: QUEUE_RECONCILE_WRITE_RESERVE_MS,
        // Task 6.12: history repairs stay in the cron/admin passes (the queue's 40 s and quota are for one claim).
        maxHistoryRepairs: 0,
      },
      { getSiigo: () => getSiigoAccessToken(undefined, deadline), deadline },
    );
  } catch (err) {
    console.error("[reconcile] la pasada de la cola falló:", err);
  }
}
