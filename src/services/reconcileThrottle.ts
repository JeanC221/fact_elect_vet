import { getPool } from "@/services/db";
import type { ReconcileTrigger } from "@/mappers/auditEvent";

/**
 * Task 6.8 — global throttle of `POST /api/claims/reconcile` (§8.2-E): at most
 * one cron/admin pass every 2 minutes, whoever holds the secret.
 *
 * Why a start slot and not "the last `ops.reconcile_run`": that row is written
 * when a pass ENDS (up to ~280 s later) and by a best-effort writer, so N
 * requests sent while a pass runs would all see no recent run. Here the check
 * and the claim are one short transaction serialized by a transaction-scoped
 * advisory lock (valid behind Supabase's transaction-mode pooler; released at
 * COMMIT/ROLLBACK): the first request inserts `ops.reconcile_start` and every
 * other one within the window sees it. If the INSERT fails the transaction
 * rolls back and the caller gets an error, never a pass.
 *
 * A start whose pass then failed (a later `ops.reconcile_run` with outcome
 * `failed`: the lease could not run, nothing was touched) does not count, so
 * the "Reintente" of a 503 is not answered "throttled".
 *
 * Queue-triggered passes (§8.2-G) do not go through here and are not counted:
 * they are throttled per instance and would otherwise starve the hourly cron.
 */

export const RECONCILE_THROTTLE_MS = 120_000;
/** Arbitrary constant key of the advisory lock (no other lock in the project). */
export const RECONCILE_SLOT_LOCK_KEY = 680_001;
/** The transaction holds a pool connection: never longer than this. */
export const RECONCILE_SLOT_TIMEOUT_MS = 5_000;

const RECENT_START_SQL = `SELECT EXISTS (
  SELECT 1 FROM audit_events s
  WHERE s.event = 'ops.reconcile_start'
    AND s.occurred_at > now() - make_interval(secs => $1)
    AND NOT EXISTS (
      SELECT 1 FROM audit_events f
      WHERE f.event = 'ops.reconcile_run'
        AND f.outcome = 'failed'
        AND f.occurred_at >= s.occurred_at
        AND f.id > s.id
    )
) AS recent`;

const INSERT_START_SQL = `INSERT INTO audit_events (event, outcome, actor_role, detail)
  VALUES ('ops.reconcile_start', 'ok', $1, jsonb_build_object('trigger', $2::text))`;

/**
 * True = this caller got the slot and may run a pass (its `ops.reconcile_start`
 * is committed). False = another cron/admin pass started less than 2 minutes
 * ago. Throws on a database failure.
 */
export async function claimReconcileSlot(
  trigger: Exclude<ReconcileTrigger, "queue">,
  windowMs: number = RECONCILE_THROTTLE_MS,
): Promise<boolean> {
  const client = await getPool().connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL statement_timeout = ${RECONCILE_SLOT_TIMEOUT_MS}`);
    await client.query("SELECT pg_advisory_xact_lock($1)", [RECONCILE_SLOT_LOCK_KEY]);
    const recent = (await client.query<{ recent: boolean }>(RECENT_START_SQL, [windowMs / 1000])).rows[0]?.recent === true;
    if (!recent) await client.query(INSERT_START_SQL, [trigger === "admin" ? "admin" : "system", trigger]);
    await client.query("COMMIT");
    return !recent;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    throw err;
  } finally {
    client.release(broken || undefined);
  }
}
