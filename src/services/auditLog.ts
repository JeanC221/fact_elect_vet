import { getPool } from "@/services/db";
import { sanitizeAuditEvent, type AuditEventInput } from "@/mappers/auditEvent";

/**
 * Audit writer (task 3.2, docs/AUDIT_REPORT.md §7.2-A6/A7). One parameterized
 * INSERT, bounded to 3 s, and it NEVER throws: a failure only logs the event
 * name (no data) so an audit problem can never change a fiscal response.
 */

/** Project choice (§7.2-A6): long enough for a pooler round-trip, short enough to free the pool connection. */
export const AUDIT_WRITE_TIMEOUT_MS = 3_000;
/** At most one aggregated `auth.login_failed` row per window per instance (§7.2-A5). */
export const LOGIN_FAILED_WINDOW_MS = 60_000;

const INSERT_SQL = `INSERT INTO audit_events
  (event, outcome, actor_role, http_status, code, consultation_id, document_id, related_id, amount_cents, detail, vercel_id)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`;

function logFailure(event: unknown): void {
  console.error("[audit] no se pudo registrar el evento", typeof event === "string" ? event : "desconocido");
}

/** Resolves `undefined` always: on invalid input, DB error, or after 3 s without an answer. */
export async function writeAuditEvent(input: AuditEventInput): Promise<void> {
  const eventName = (input as { event?: unknown } | null)?.event;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const e = sanitizeAuditEvent(input);
    if (!e) return logFailure(eventName);
    const insert = getPool()
      .query(INSERT_SQL, [
        e.event, e.outcome, e.actor_role, e.http_status, e.code, e.consultation_id, e.document_id,
        e.related_id, e.amount_cents, e.detail === null ? null : JSON.stringify(e.detail), e.vercel_id,
      ])
      .then(() => true as const);
    insert.catch(() => undefined); // a late rejection after the timeout must not go unhandled
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), AUDIT_WRITE_TIMEOUT_MS);
    });
    if (!(await Promise.race([insert, timeout]))) logFailure(e.event);
  } catch {
    logFailure(eventName);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// --- auth.login_failed aggregator (per instance) -------------------------------------------
let pending = 0;
let lockedOut = false;
let flushTimer: ReturnType<typeof setTimeout> | undefined;

/** Write the aggregated row, if any failures are pending. Never throws. */
export async function flushLoginFailures(): Promise<void> {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = undefined;
  if (pending === 0) return;
  const count = pending;
  const code = lockedOut ? "locked_out" : "invalid_credentials";
  pending = 0;
  lockedOut = false;
  await writeAuditEvent({
    event: "auth.login_failed", outcome: "failed", actor_role: "anonymous", code, detail: { count },
  });
}

/**
 * Count one failed login. The row is written when the window closes (timer, or
 * the next failure after it) so 100 failures in a minute become 1 INSERT with
 * `count: 100`. Synchronous and never throws; the timer is unref'd.
 */
export function recordLoginFailure(code: "invalid_credentials" | "locked_out"): void {
  pending += 1;
  if (code === "locked_out") lockedOut = true;
  if (flushTimer) return;
  flushTimer = setTimeout(() => void flushLoginFailures(), LOGIN_FAILED_WINDOW_MS);
  flushTimer.unref?.();
}

/** Test-only: drop aggregator state. */
export function resetLoginFailureAggregator(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = undefined;
  pending = 0;
  lockedOut = false;
}
