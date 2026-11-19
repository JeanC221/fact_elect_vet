import { z } from "zod";
import { getPool } from "@/services/db";
import { hmacBase64Url } from "@/services/jwt";
import { normalizeStaffEmail } from "@/schemas/staffUser";
import {
  EMPTY_STATE,
  RATE_LIMIT_POLICIES,
  decideAttempt,
  recordSuccess,
  releaseAttempt,
  type RateLimitKind,
  type RateLimitState,
} from "@/mappers/loginRateLimit";

/**
 * Login rate-limit storage (Postgres), per email AND per client IP — task 8.5
 * (`docs/AUDIT_REPORT.md` §13.2-D, closes B2, B3, B4 of §13.1).
 *
 * - Atomic (B2): `reserveLoginAttempt` counts the attempt inside one
 *   transaction that holds the rows `FOR UPDATE`, BEFORE the password is
 *   derived. Rows are locked in a fixed order (IP, then email) so two logins
 *   never deadlock.
 * - Keys are `HMAC(JWT_SECRET, "rl:<kind>:" + value)`: a bare SHA-256 of an
 *   IPv4 is reversed by brute force, and T3 forbids storing the IP. The kind
 *   is inside the hash, so the column keeps its name `email_hash` and its PK
 *   (8.1 note in §13.2-A): it holds both kinds. Rotating JWT_SECRET resets
 *   every counter.
 * - Purge (B3): every reservation deletes up to 100 rows idle for an hour and
 *   not locked out, skipping rows another login holds (`SKIP LOCKED`).
 * - Fails OPEN, as before, on an immediate storage failure (refused
 *   connection, missing table, no JWT_SECRET): rate limiting is a
 *   defense-in-depth layer, not the primary control (that's the password check
 *   itself). With staff users in the database (8.7) the same outage already
 *   stops the login, so this only covers partial failures.
 * - Fails CLOSED on a TIMEOUT (row lock, statement, waiting for a pooled
 *   client): an attacker produces those at will by flooding one key, and each
 *   one would otherwise be a free, uncounted password guess. Only the flooded
 *   key's logins (or, with the pool saturated, that instance's) wait a minute;
 *   nothing is counted.
 */

const rateLimitStateSchema = z.object({
  attempts: z.array(z.number()),
  lockedUntil: z.number().nullable(),
});

/** Bound of each statement and of each row-lock wait. A login is not worth more. */
export const RATE_LIMIT_STATEMENT_TIMEOUT_MS = 2_000;
/** §13.2-D.7: rows idle this long and not locked out are deleted. */
export const RATE_LIMIT_PURGE_IDLE = "1 hour";
export const RATE_LIMIT_PURGE_BATCH = 100;
/** «Espere 1 minuto» when the store timed out (fail-closed, see above). */
export const RATE_LIMIT_BUSY_RETRY_SECONDS = 60;

/**
 * Creates the row if missing and LOCKS it either way (`DO UPDATE` takes the
 * row lock; a no-op `SET` keeps its data). Unlike `INSERT … DO NOTHING` +
 * `SELECT … FOR UPDATE`, a row the purge deletes in between cannot slip away
 * unlocked: the upsert retries the insert. `ON CONFLICT (email_hash)`: the PK.
 * `attempts` and `locked_until` take their defaults (`'[]'::jsonb`, NULL),
 * read from production's catalog on 2026-10-13.
 */
export const LOCK_RATE_LIMIT_ROW_SQL = `INSERT INTO login_rate_limits AS r (email_hash, kind)
VALUES ($1, $2)
ON CONFLICT (email_hash) DO UPDATE SET kind = r.kind
RETURNING attempts, locked_until`;

export const WRITE_RATE_LIMIT_ROW_SQL = `UPDATE login_rate_limits SET attempts = $2::jsonb, locked_until = $3
WHERE email_hash = $1`;

/** Read for a release: a row the purge already took has nothing left to undo. */
export const READ_RATE_LIMIT_ROW_SQL = `SELECT attempts, locked_until FROM login_rate_limits
WHERE email_hash = $1
FOR UPDATE`;

/**
 * `$1` = now in ms (the clock `locked_until` is written with); `$2` = this
 * login's own keys, never purged under it. Runs BEFORE this login locks its
 * own rows, so it does not lengthen the hold on the clinic's shared IP row;
 * `SKIP LOCKED` never waits, so it cannot deadlock with the fixed order.
 */
export const PURGE_RATE_LIMIT_ROWS_SQL = `DELETE FROM login_rate_limits
WHERE email_hash IN (
  SELECT email_hash FROM login_rate_limits
  WHERE updated_at < now() - interval '${RATE_LIMIT_PURGE_IDLE}'
    AND (locked_until IS NULL OR locked_until <= $1)
    AND email_hash <> ALL($2::text[])
  ORDER BY updated_at
  LIMIT ${RATE_LIMIT_PURGE_BATCH}
  FOR UPDATE SKIP LOCKED
)`;

interface RateLimitKey {
  kind: RateLimitKind;
  hash: string;
}

/** What a granted attempt must hand back to `releaseLoginAttempt`. Opaque to the caller. */
export interface LoginAttemptReservation {
  readonly reservedAt: number;
  readonly keys: readonly RateLimitKey[];
}

export type ReserveLoginAttemptResult =
  | { allowed: false; retryAfterSeconds: number }
  /** `reservation` is `null` when storage failed (fail-open): nothing to release. */
  | { allowed: true; reservation: LoginAttemptReservation | null };

/** How a granted attempt ended. Wrong credentials need no call: the reservation IS the failure. */
export type LoginAttemptOutcome = "success" | "not_checked";

export async function rateLimitKey(kind: RateLimitKind, value: string): Promise<RateLimitKey> {
  return { kind, hash: await hmacBase64Url(`rl:${kind}:${value}`) };
}

/** IP first, then email: the fixed lock order (§13.2-D.3). No IP ⇒ email only. */
async function keysFor(email: string, ip: string | null): Promise<RateLimitKey[]> {
  const keys = ip ? [await rateLimitKey("ip", ip)] : [];
  keys.push(await rateLimitKey("email", normalizeStaffEmail(email)));
  return keys;
}

function parseRow(row: { attempts: unknown; locked_until: unknown } | undefined): RateLimitState {
  if (!row) return EMPTY_STATE;
  const raw = { attempts: row.attempts, lockedUntil: row.locked_until === null ? null : Number(row.locked_until) };
  const parsed = rateLimitStateSchema.safeParse(raw);
  return parsed.success ? parsed.data : EMPTY_STATE;
}

/** One round trip (simple protocol: several statements, no parameters). */
export const BOUND_TRANSACTION_SQL =
  `SET LOCAL statement_timeout = ${RATE_LIMIT_STATEMENT_TIMEOUT_MS}; SET LOCAL lock_timeout = ${RATE_LIMIT_STATEMENT_TIMEOUT_MS}`;

type Query = (sql: string, params: unknown[]) => Promise<{ rows: Array<{ attempts: unknown; locked_until: unknown }> }>;

async function inTransaction<T>(work: (query: Query) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query(BOUND_TRANSACTION_SQL);
    const result = await work((sql, params) => client.query(sql, params));
    await client.query("COMMIT");
    client.release();
    return result;
  } catch (err) {
    const rolledBack = await client.query("ROLLBACK").then(() => true, () => false);
    client.release(rolledBack ? undefined : true);
    throw err;
  }
}

/**
 * pg and pg-pool give their own timeouts no code, only these exact messages
 * (pg-pool `index.js`: waiting for a pooled client, opening a new connection;
 * pg `lib/client.js`: a query read timeout — 8.16, the same list as
 * `staffUserStore.ts`: a missing one failed OPEN). `55P03` = `lock_timeout`,
 * `57014` = `statement_timeout`.
 */
const CLIENT_TIMEOUT_MESSAGES = new Set([
  "timeout exceeded when trying to connect",
  "Connection terminated due to connection timeout",
  "Query read timeout",
]);
const TIMEOUT_SQLSTATES = new Set(["55P03", "57014"]);

function isTimeout(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { code?: unknown }).code;
  return CLIENT_TIMEOUT_MESSAGES.has(err.message) || (typeof code === "string" && TIMEOUT_SQLSTATES.has(code));
}

/** Never the error message: pg's `detail` can quote a key. */
function logStorageFailure(what: string, outcome: string, err: unknown): void {
  const code = (err as { code?: unknown } | null)?.code;
  console.error(`[loginRateLimit] ${what} failed; ${outcome}`, typeof code === "string" ? code : (err as Error)?.name);
}

/**
 * §13.2-D.3/6/7 — decide and count this attempt before any password work.
 * `allowed: false` ⇒ answer «locked out» without checking the password.
 */
export async function reserveLoginAttempt(email: string, ip: string | null, now: number = Date.now()): Promise<ReserveLoginAttemptResult> {
  try {
    const keys = await keysFor(email, ip);
    return await inTransaction(async (query) => {
      await query(PURGE_RATE_LIMIT_ROWS_SQL, [now, keys.map((k) => k.hash)]);
      const states = [];
      for (const key of keys) {
        const { rows } = await query(LOCK_RATE_LIMIT_ROW_SQL, [key.hash, key.kind]);
        states.push({ kind: key.kind, state: parseRow(rows[0]) });
      }
      const decision = decideAttempt(states, now);
      if (!decision.allowed) return decision;
      for (const [i, key] of keys.entries()) {
        const next = decision.next[i];
        await query(WRITE_RATE_LIMIT_ROW_SQL, [key.hash, JSON.stringify(next.attempts), next.lockedUntil]);
      }
      return { allowed: true as const, reservation: Object.freeze({ reservedAt: now, keys: Object.freeze(keys) }) };
    });
  } catch (err) {
    if (isTimeout(err)) {
      logStorageFailure("reserve", "failing closed", err);
      return { allowed: false, retryAfterSeconds: RATE_LIMIT_BUSY_RETRY_SECONDS };
    }
    logStorageFailure("reserve", "failing open", err);
    return { allowed: true, reservation: null };
  }
}

/**
 * §13.2-D.5 — `success`: the email row is cleared, as before 8.5 (the person
 * proved the password; it also drops guesses still in flight for that email,
 * accepted: at most 5 more per success) and only this attempt is taken off
 * the IP row (others' failures from that IP still count).
 * `not_checked` (no password was compared, e.g. a server error): this attempt
 * is taken off every row. Never throws.
 */
export async function releaseLoginAttempt(reservation: LoginAttemptReservation | null, outcome: LoginAttemptOutcome): Promise<void> {
  if (!reservation) return;
  try {
    await inTransaction(async (query) => {
      for (const key of reservation.keys) {
        const { rows } = await query(READ_RATE_LIMIT_ROW_SQL, [key.hash]);
        if (!rows[0]) continue;
        const state = parseRow(rows[0]);
        const next = outcome === "success" && key.kind === "email"
          ? recordSuccess()
          : releaseAttempt(state, reservation.reservedAt, RATE_LIMIT_POLICIES[key.kind]);
        if (next === state) continue;
        await query(WRITE_RATE_LIMIT_ROW_SQL, [key.hash, JSON.stringify(next.attempts), next.lockedUntil]);
      }
    });
  } catch (err) {
    logStorageFailure("release", "nothing released", err);
  }
}
