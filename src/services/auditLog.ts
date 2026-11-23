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
  (event, outcome, actor_role, http_status, code, consultation_id, document_id, related_id, amount_cents, detail, vercel_id, actor_user_id)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`;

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
        e.actor_user_id,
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
let windowStart = 0;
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
 * `count: 100`. Counting is synchronous; the returned promise is the write of
 * an overdue window, if any — a serverless instance frozen after answering may
 * never run the unref'd timer, so the next failure flushes it and the caller
 * awaits it inside `after()` (task 3.9). Never rejects.
 */
export function recordLoginFailure(code: "invalid_credentials" | "locked_out"): Promise<void> {
  const overdue = pending > 0 && Date.now() - windowStart >= LOGIN_FAILED_WINDOW_MS;
  // flushLoginFailures resets the window synchronously, before its first await.
  const flushed = overdue ? flushLoginFailures() : Promise.resolve();
  pending += 1;
  if (code === "locked_out") lockedOut = true;
  if (!flushTimer) {
    windowStart = Date.now();
    flushTimer = setTimeout(() => void flushLoginFailures(), LOGIN_FAILED_WINDOW_MS);
    flushTimer.unref?.();
  }
  return flushed;
}

/** Test-only: drop aggregator state. */
export function resetLoginFailureAggregator(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = undefined;
  pending = 0;
  lockedOut = false;
}

// --- admin read (task 3.10, §7.2-A9) -------------------------------------------------------
/** Hard ceiling of one page; the route validates `limit` against it. */
export const AUDIT_LIST_MAX_LIMIT = 200;
/**
 * Server-side bound of one admin read (`SET LOCAL statement_timeout`). A narrow
 * filter (`event` prefix, a `since` with few matches) walks the primary key
 * backwards row by row; on a large table that must not hold one of the pool's
 * 5 connections the fiscal routes need. Project choice, like the writer's 3 s.
 */
export const AUDIT_READ_TIMEOUT_MS = 5_000;

export interface AuditEventFilters {
  /** Only events at or after this instant. */
  since?: Date;
  /** Event-name prefix, compared literally (`_` is not a wildcard). */
  eventPrefix?: string;
  /** Events whose name starts with this are left out (`NOT starts_with`, literal). */
  excludeEventPrefix?: string;
  consultationId?: string;
  /** Cursor: only ids strictly below this one (digits, bigint as text). */
  beforeId?: string;
  limit: number;
}

/** One stored row as the admin sees it. `id` stays text: it is a bigint. */
export interface AuditEventRow {
  id: string;
  occurredAt: string;
  event: string;
  outcome: string;
  actorRole: string;
  httpStatus: number | null;
  code: string | null;
  consultationId: string | null;
  documentId: string | null;
  relatedId: string | null;
  amountCents: number | null;
  detail: Record<string, unknown> | null;
  /** T8 (8.12): `display_name` of the staff member who acted; `null` = shared login, system or a row before T8. Never their id or email. */
  actorName: string | null;
}

/** As node-postgres returns it: bigint as text, timestamptz as Date. */
interface AuditEventDbRow {
  id: string;
  occurred_at: Date;
  event: string;
  outcome: string;
  actor_role: string;
  http_status: number | null;
  code: string | null;
  consultation_id: string | null;
  document_id: string | null;
  related_id: string | null;
  amount_cents: string | null;
  detail: Record<string, unknown> | null;
  actor_name: string | null;
}

/**
 * Newest first (`id DESC`), one page plus a cursor. Reads `limit + 1` rows to
 * know whether another page exists. Throws on a DB failure: the route answers
 * 503, never an empty list that would read as "nothing happened". `vercel_id`
 * is not returned (an operational id, not needed to read the trail). Runs in a
 * read-only transaction so `statement_timeout` applies to this query only.
 */
export async function listAuditEvents(
  filters: AuditEventFilters,
): Promise<{ events: AuditEventRow[]; nextCursor: string | null }> {
  const limit = Number.isFinite(filters.limit)
    ? Math.min(Math.max(Math.trunc(filters.limit), 1), AUDIT_LIST_MAX_LIMIT)
    : AUDIT_LIST_MAX_LIMIT;
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: (n: string) => string, value: unknown) => {
    params.push(value);
    where.push(sql(`$${params.length}`));
  };
  if (filters.excludeEventPrefix) add((n) => `NOT starts_with(a.event, ${n})`, filters.excludeEventPrefix);
  if (filters.since) add((n) => `a.occurred_at >= ${n}`, filters.since);
  if (filters.eventPrefix) add((n) => `starts_with(a.event, ${n})`, filters.eventPrefix);
  if (filters.consultationId) add((n) => `a.consultation_id = ${n}`, filters.consultationId);
  if (filters.beforeId) add((n) => `a.id < ${n}::bigint`, filters.beforeId);
  params.push(limit + 1);
  // T8 (8.12): the actor's name, by join (no FK on `actor_user_id`: the table is insert-only). Only `display_name` leaves.
  const sql = `SELECT a.id, a.occurred_at, a.event, a.outcome, a.actor_role, a.http_status, a.code, a.consultation_id,
  a.document_id, a.related_id, a.amount_cents, a.detail, u.display_name AS actor_name
  FROM audit_events a
  LEFT JOIN staff_users u ON u.id = a.actor_user_id${where.length ? `\n  WHERE ${where.join(" AND ")}` : ""}
  ORDER BY a.id DESC
  LIMIT $${params.length}`;
  const client = await getPool().connect();
  let rows: AuditEventDbRow[];
  try {
    await client.query("BEGIN READ ONLY");
    await client.query(`SET LOCAL statement_timeout = ${AUDIT_READ_TIMEOUT_MS}`);
    rows = (await client.query<AuditEventDbRow>(sql, params)).rows;
    await client.query("COMMIT");
  } catch (err) {
    // The connection may be broken: drop it instead of returning it to the pool.
    await client.query("ROLLBACK").catch(() => undefined);
    client.release(true);
    throw err;
  }
  client.release();
  const page = rows.slice(0, limit).map(
    (r): AuditEventRow => ({
      id: r.id,
      occurredAt: r.occurred_at.toISOString(),
      event: r.event,
      outcome: r.outcome,
      actorRole: r.actor_role,
      httpStatus: r.http_status,
      code: r.code,
      consultationId: r.consultation_id,
      documentId: r.document_id,
      relatedId: r.related_id,
      amountCents: r.amount_cents === null ? null : Number(r.amount_cents),
      detail: r.detail,
      actorName: r.actor_name,
    }),
  );
  return { events: page, nextCursor: rows.length > limit ? page[page.length - 1].id : null };
}
