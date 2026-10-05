import { getPool } from "@/services/db";
import { CANDIDATE, RELIABLE_START } from "@/services/claimReconciliationStore";

/**
 * Task 6.11 — what the admin panel reads about the reconciliation
 * (`docs/AUDIT_REPORT.md` §8.2-H). Read-only; the decisions stay in 6.6/6.7.
 */

export interface ClaimReconcileState {
  consultationId: string;
  checkedAt: Date | null;
  absentCount: number;
  firstAbsentAt: Date | null;
  /** The last pass proved the absence (≥ 2 complete scans ≥ 10 min apart, reliable start): releasing is safe. */
  absentProven: boolean;
}

interface StateRow {
  consultation_id: string;
  reconcile_checked_at: Date | string | null;
  reconcile_absent_count: number;
  reconcile_first_absent_at: Date | string | null;
  absent_proven: boolean | null;
}

const asDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

/**
 * Per open claim. «Proven» is not derivable from the counters alone (the last
 * absent scan's time is not stored; `reconcile_checked_at` also moves on
 * truncated or failed scans), so it is the pass's own verdict: the latest
 * `claim.reconcile` event of the consultation says `absent_proven`, it is not
 * older than the attempt (a re-claim starts a new one), and the streak still
 * stands. A missing event (best-effort audit) reads as «not proven» — the
 * safe direction.
 */
export async function listReconcileState(): Promise<ClaimReconcileState[]> {
  const result = await getPool().query<StateRow>(
    `SELECT c.consultation_id, c.reconcile_checked_at, c.reconcile_absent_count, c.reconcile_first_absent_at,
       (${CANDIDATE("c.")}
        AND c.reconcile_absent_count >= 2
        AND ${RELIABLE_START("c.")}
        AND last.code = 'absent_proven'
        AND last.occurred_at >= c.attempt_started_at) AS absent_proven
     FROM invoice_claims c
     LEFT JOIN LATERAL (
       SELECT e.code, e.occurred_at FROM audit_events e
       WHERE e.event = 'claim.reconcile' AND e.consultation_id = c.consultation_id
       ORDER BY e.id DESC LIMIT 1
     ) AS last ON true
     WHERE c.status <> 'emitted'`,
  );
  return result.rows.map((row) => ({
    consultationId: row.consultation_id,
    checkedAt: row.reconcile_checked_at == null ? null : asDate(row.reconcile_checked_at),
    absentCount: Number(row.reconcile_absent_count),
    firstAbsentAt: row.reconcile_first_absent_at == null ? null : asDate(row.reconcile_first_absent_at),
    absentProven: row.absent_proven === true,
  }));
}

export interface CronHeartbeat {
  lastRunAt: Date;
  outcome: string;
  code: string | null;
}

/**
 * The latest hourly pass (`detail.trigger = 'cron'`). `queue` passes also
 * write `ops.reconcile_run` while someone has the queue open — without this
 * filter a dead cron would never raise the stale-heartbeat warning (§H 6.10).
 */
export async function readCronHeartbeat(): Promise<CronHeartbeat | null> {
  const result = await getPool().query<{ occurred_at: Date | string; outcome: string; code: string | null }>(
    `SELECT occurred_at, outcome, code FROM audit_events
     WHERE event = 'ops.reconcile_run' AND detail->>'trigger' = 'cron'
     ORDER BY id DESC LIMIT 1`,
  );
  const row = result.rows[0];
  return row ? { lastRunAt: asDate(row.occurred_at), outcome: row.outcome, code: row.code } : null;
}
