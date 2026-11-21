import type { PoolClient } from "pg";
import { getPool } from "@/services/db";
import type { DismissBlocked, DismissRow, RestoreRow } from "@/mappers/queueDismissal";
import { claimBlocksDismissal, dismissalCheckUnavailableError, dismissedEmissionError } from "@/mappers/dismissalGate";

export { DismissalGateError } from "@/mappers/dismissalGate";

/**
 * Plan V · V3.2 (`docs/PLAN_VENTAS_MOSTRADOR.md` P3, D-4) — the writes behind
 * `/api/queue-dismissals`, on `queue_dismissals` (`docs/sql/SQL_V_descartes.sql`,
 * V3.1): ONE row per Provet invoice, dismissed while `restored_at IS NULL`.
 * Nothing is written to Provet or Siigo. The key is validated by the route
 * (`documentKeySchema`) and again by the table's CHECK. Who did it comes from
 * the session, never the body; the time is Postgres' `now()`.
 *
 * Each call is one short transaction under `statement_timeout`, so a slow
 * database never holds one of the pool's connections the fiscal routes need.
 * Read Committed: the follow-up SELECT is a new snapshot, so it sees a row a
 * concurrent dismissal committed while this one waited on the key.
 */

export const QUEUE_DISMISSAL_TIMEOUT_MS = 5_000;

/**
 * V3.3 — the per-invoice lock a dismissal and an emission's post-claim
 * re-check both take, so «Ya está en Siigo» and «Emitir» on one invoice never
 * both win: the dismissal reads the claim and the emission reads the
 * dismissal, each in a statement AFTER the lock (Read Committed: a fresh
 * snapshot that sees what the other committed while it waited). Transaction
 * scoped (valid behind Supabase's transaction pooler). Two-key form: its own
 * space, never the single-bigint key of `reconcileThrottle.ts`.
 */
const KEY_LOCK_NAMESPACE = 3_303;
const KEY_LOCK_SQL = `SELECT pg_advisory_xact_lock(${KEY_LOCK_NAMESPACE}, hashtext($1))`;

const CLAIM_SQL = `SELECT status FROM invoice_claims WHERE consultation_id = $1`;

/**
 * Writes only when the row is absent or restored (re-dismissal reuses the row
 * and clears `restored_*`); an ACTIVE dismissal is never rewritten, so the
 * first person and time are kept (idempotent). `ON CONFLICT` waits for a
 * concurrent insert of the same key, then re-checks the WHERE on its result.
 */
const DISMISS_SQL = `INSERT INTO queue_dismissals AS d (document_key, dismissed_by) VALUES ($1, $2::uuid)
ON CONFLICT (document_key) DO UPDATE
  SET dismissed_by = EXCLUDED.dismissed_by, dismissed_at = now(), restored_at = NULL, restored_by = NULL
  WHERE d.restored_at IS NOT NULL
RETURNING d.document_key`;

/** The active dismissal and its author's name, after the write. */
const ACTIVE_SQL = `SELECT d.dismissed_at, u.display_name AS dismissed_name
FROM queue_dismissals d LEFT JOIN staff_users u ON u.id = d.dismissed_by
WHERE d.document_key = $1 AND d.restored_at IS NULL`;

/**
 * Restores only an active dismissal. `GREATEST`: `now()` is this transaction's
 * START; a restore that waited on the row lock while a re-dismissal committed
 * would otherwise predate it and break V3.1's `restored_after` CHECK (seen in
 * `queueDismissals.pg.test.ts`, mixed race).
 */
const RESTORE_SQL = `UPDATE queue_dismissals SET restored_at = GREATEST(now(), dismissed_at), restored_by = $2::uuid
WHERE document_key = $1 AND restored_at IS NULL
RETURNING restored_at`;

const RESTORED_SQL = `SELECT restored_at FROM queue_dismissals WHERE document_key = $1 AND restored_at IS NOT NULL`;

async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL statement_timeout = ${QUEUE_DISMISSAL_TIMEOUT_MS}`);
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * «Ya está en Siigo». A claim the app holds on the invoice (`claimBlocksDismissal`)
 * refuses it, under the key's lock, before anything is written (V3.3).
 * `undefined` only if the row vanished between the two statements, which no
 * code path does (there is no DELETE): the mapper throws.
 */
export async function dismissQueueRow(documentKey: string, userId: string): Promise<DismissRow | DismissBlocked | undefined> {
  return inTransaction(async (client) => {
    await client.query(KEY_LOCK_SQL, [documentKey]);
    const claim = (await client.query<{ status: string }>(CLAIM_SQL, [documentKey])).rows[0];
    if (claim && claimBlocksDismissal(claim.status)) return { blockedBy: claim.status };
    const written = await client.query(DISMISS_SQL, [documentKey, userId]);
    const { rows } = await client.query<{ dismissed_at: Date; dismissed_name: string | null }>(ACTIVE_SQL, [documentKey]);
    const row = rows[0];
    return row ? { dismissed_at: row.dismissed_at, dismissed_name: row.dismissed_name, fresh: (written.rowCount ?? 0) > 0 } : undefined;
  });
}

/**
 * «Volver a la lista». Already restored ⇒ the ORIGINAL restore time with
 * `fresh: false`; never dismissed ⇒ `undefined` (404).
 */
export async function restoreQueueRow(documentKey: string, userId: string): Promise<RestoreRow | undefined> {
  return inTransaction(async (client) => {
    const updated = await client.query<{ restored_at: Date }>(RESTORE_SQL, [documentKey, userId]);
    if (updated.rows[0]) return { restored_at: updated.rows[0].restored_at, fresh: true };
    const { rows } = await client.query<{ restored_at: Date }>(RESTORED_SQL, [documentKey]);
    return rows[0] ? { restored_at: rows[0].restored_at, fresh: false } : undefined;
  });
}

/**
 * V3.3 — `POST /api/invoices` calls it twice: before Provet and the claim
 * (nothing read or held for a dismissed invoice), and again once its claim is
 * committed, under the key's lock (closes the race with a dismissal from
 * another PC). Dismissed ⇒ 409 `DismissalGateError`; unreadable ⇒ 503, never
 * «not dismissed».
 */
export async function assertNotDismissed(documentKey: string): Promise<void> {
  const row = await inTransaction(async (client) => {
    await client.query(KEY_LOCK_SQL, [documentKey]);
    return (await client.query<{ dismissed_at: Date; dismissed_name: string | null }>(ACTIVE_SQL, [documentKey])).rows[0];
  }).catch((err: unknown) => {
    console.error("[queue-dismissals] no se pudo leer el descarte antes de emitir:", documentKey, err);
    throw dismissalCheckUnavailableError(err);
  });
  if (row) throw dismissedEmissionError(documentKey, { at: row.dismissed_at, name: row.dismissed_name });
}
