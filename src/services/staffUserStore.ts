import type { QueryConfig, QueryResult } from "pg";
import { getPool } from "@/services/db";
import { ttlFlight } from "@/services/ttlFlight";
import {
  PASSWORD_HASH_PATTERN,
  STAFF_EMAIL_MAX_LENGTH,
  STAFF_ID_PATTERN,
  charLength,
  normalizeStaffEmail,
  staffUserRowSchema,
  type StaffUser,
} from "@/schemas/staffUser";

/**
 * Task 8.3 — the `staff_users` store (`docs/AUDIT_REPORT.md` §13.2-C/D).
 *
 * - A database failure is ALWAYS a `StaffUserStoreError`, never `null`: the
 *   caller (8.6) answers 503 `session_store_unavailable`, not 401. `null` only
 *   means «no such user» — including a row that fails `staffUserRowSchema`
 *   (logged by id and field names, never email or hash).
 * - `findById` keeps a per-instance cache of 60 s (§13.2-C, `ttlFlight`: the
 *   TTL counts from when the read STARTED): deactivating a person or changing
 *   their password takes effect in ≤ 60 s on other instances. Every write here
 *   invalidates its id in THIS process at once, and a later read never joins
 *   one that started before the write.
 * - Unlike the login rate limit, nothing here fails open.
 */

/** §13.2-C: how long an instance trusts a row it read. */
export const STAFF_USER_CACHE_TTL_MS = 60_000;
/**
 * Bound of one statement (pg's client-side `query_timeout`; on expiry the pool
 * discards the connection). The pool's own `connectionTimeoutMillis` bounds
 * the wait for a connection.
 */
export const STAFF_USER_QUERY_TIMEOUT_MS = 5_000;

const COLUMNS = `id, email, display_name, role, password_hash, active, must_change_password, session_epoch,
       created_at, updated_at, password_changed_at, last_login_at`;

export const FIND_STAFF_USER_BY_EMAIL_SQL = `SELECT ${COLUMNS}
FROM staff_users
WHERE email = $1`;

export const FIND_STAFF_USER_BY_ID_SQL = `SELECT ${COLUMNS}
FROM staff_users
WHERE id = $1`;

export const RECORD_STAFF_LOGIN_SQL = `UPDATE staff_users SET last_login_at = now()
WHERE id = $1`;

/** Silent upgrade after a login (§13.2-B): only if nobody changed the hash meanwhile. */
export const REHASH_STAFF_PASSWORD_SQL = `UPDATE staff_users SET password_hash = $2
WHERE id = $1 AND password_hash = $3`;

/**
 * The person chose a new password (`/settings/password`, §13.2-E). Only if the
 * hash is still the one the current password was just verified against, the
 * person is still active and the epoch is still the session's: a reset
 * (`usuarios.ts resetear`), a deactivation or «cerrar sesiones» in between
 * wins, and the change is refused (8.16: without the epoch, a session revoked
 * during the two derivations could still set the password).
 */
export const CHANGE_STAFF_PASSWORD_SQL = `UPDATE staff_users
SET password_hash = $2, password_changed_at = now(), must_change_password = false
WHERE id = $1 AND password_hash = $3 AND active AND session_epoch = $4`;

/** «Cerrar sesiones de X» (§13.2-C): every token of that person stops verifying. */
export const BUMP_STAFF_SESSION_EPOCH_SQL = `UPDATE staff_users SET session_epoch = session_epoch + 1
WHERE id = $1
RETURNING session_epoch`;

export type StaffUserStoreErrorCode = "timeout" | "query_failed";

/**
 * Every database failure of this store. After a failed WRITE the change may
 * or may not have been applied (a timed-out statement can still commit).
 */
export class StaffUserStoreError extends Error {
  readonly code: StaffUserStoreErrorCode;
  constructor(code: StaffUserStoreErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "StaffUserStoreError";
    this.code = code;
  }
}

export type { StaffUser };

export type PasswordHashUpdate =
  /** Re-derived with the current `SCRYPT_PARAMS`; `expectedHash` = the hash the login just verified. */
  | { kind: "rehash"; expectedHash: string }
  /**
   * New password chosen by the person: stamps `password_changed_at`, clears
   * `must_change_password`. `expectedHash` = the hash the current password was
   * verified against; the row must also still be active and still have
   * `expectedEpoch` (the epoch the session was checked against).
   */
  | { kind: "change"; expectedHash: string; expectedEpoch: number };

/**
 * The ways a bound fires. pg and pg-pool give their own timeouts no code,
 * only these exact messages (pg 8.23 `lib/client.js`: the query; pg-pool
 * `index.js`: waiting for a pooled client, opening a new connection); `57014`
 * is a server-side `statement_timeout` (none is set today).
 */
const CLIENT_TIMEOUT_MESSAGES = new Set([
  "Query read timeout",
  "timeout exceeded when trying to connect",
  "Connection terminated due to connection timeout",
]);
const STATEMENT_TIMEOUT_SQLSTATE = "57014";

function isTimeout(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return CLIENT_TIMEOUT_MESSAGES.has(err.message) || (err as { code?: unknown }).code === STATEMENT_TIMEOUT_SQLSTATE;
}

async function run(sql: string, params: unknown[]): Promise<QueryResult> {
  // pg 8.23 reads `query_timeout` per query (lib/client.js); @types/pg does not declare it.
  const config: QueryConfig & { query_timeout: number } = {
    text: sql,
    values: params,
    query_timeout: STAFF_USER_QUERY_TIMEOUT_MS,
  };
  try {
    return await getPool().query(config);
  } catch (err) {
    if (isTimeout(err)) {
      throw new StaffUserStoreError("timeout", "La tabla de usuarios no respondió a tiempo.", { cause: err });
    }
    throw new StaffUserStoreError("query_failed", "No se pudo leer o escribir la tabla de usuarios.", { cause: err });
  }
}

/** A row that fails the schema is a user that does not exist (+ one log line without personal data). */
function parseRow(row: unknown): StaffUser | null {
  const parsed = staffUserRowSchema.safeParse(row);
  // Cached objects are shared by every caller for 60 s: nobody may change one.
  if (parsed.success) return Object.freeze(parsed.data);
  const id = (row as { id?: unknown } | null)?.id;
  console.error("[staff-users] fila inválida; se trata como inexistente", {
    id: typeof id === "string" && STAFF_ID_PATTERN.test(id) ? id : "desconocido",
    campos: [...new Set(parsed.error.issues.map((i) => i.path.join(".") || "(fila)"))],
  });
  return null;
}

// ── Per-instance cache of findById ─────────────────────────────────────────

/**
 * Keyed by the lowercase id. Only ids of signed tokens reach it (8.6), so it
 * cannot be flooded; an expired entry is dropped on its next read.
 */
const byId = ttlFlight<string, StaffUser | null>(STAFF_USER_CACHE_TTL_MS);

function cacheKey(id: string): string {
  return id.toLowerCase();
}

/** Forget one id in this process (every write here calls it; 8.6 after its own changes). */
export function invalidateStaffUser(id: string): void {
  if (typeof id === "string") byId.invalidate(cacheKey(id));
}

/** Tests only: start from an empty cache. */
export function clearStaffUserCache(): void {
  byId.clear();
}

// ── Reads ──────────────────────────────────────────────────────────────────

/**
 * The person behind a session (`sub` of the token). Cached 60 s per instance,
 * found or not; concurrent misses share one query. Not a uuid ⇒ `null`
 * without a query. Throws `StaffUserStoreError` on a database failure (never
 * cached).
 */
export async function findStaffUserById(id: string): Promise<StaffUser | null> {
  if (typeof id !== "string" || !STAFF_ID_PATTERN.test(id)) return null;
  const key = cacheKey(id);
  return byId.run(key, async () => {
    const result = await run(FIND_STAFF_USER_BY_ID_SQL, [key]);
    return result.rows.length > 0 ? parseRow(result.rows[0]) : null;
  });
}

/**
 * What the login finds for an email (8.7). `unusable` = a row exists but fails
 * `staffUserRowSchema` (logged): for the login it is NOT «no such person» —
 * treating it as absent would hand that email to the shared env pair.
 */
export type StaffEmailLookup =
  | { kind: "found"; user: StaffUser }
  | { kind: "absent" }
  | { kind: "unusable" };

/**
 * The person trying to log in. Neither served from nor stored in the cache:
 * the login reads the current hash and state, and its own writes
 * (`recordStaffLogin`, rehash) invalidate the id right after anyway. The
 * email is normalized as the table stores it.
 */
export async function lookupStaffUserByEmail(email: string): Promise<StaffEmailLookup> {
  if (typeof email !== "string") return { kind: "absent" };
  const normalized = normalizeStaffEmail(email);
  if (normalized === "" || charLength(normalized) > STAFF_EMAIL_MAX_LENGTH) return { kind: "absent" };
  const result = await run(FIND_STAFF_USER_BY_EMAIL_SQL, [normalized]);
  if (result.rows.length === 0) return { kind: "absent" };
  const user = parseRow(result.rows[0]);
  return user ? { kind: "found", user } : { kind: "unusable" };
}

/** `lookupStaffUserByEmail` where an unusable row counts as no user. */
export async function findStaffUserByEmail(email: string): Promise<StaffUser | null> {
  const found = await lookupStaffUserByEmail(email);
  return found.kind === "found" ? found.user : null;
}

// ── Writes ─────────────────────────────────────────────────────────────────

function checkId(id: string): void {
  if (typeof id !== "string" || !STAFF_ID_PATTERN.test(id)) throw new RangeError("Identificador de usuario inválido.");
}

/** Runs a write and forgets the id afterwards, even if it failed (it may have been applied). */
async function write(id: string, sql: string, params: unknown[]) {
  try {
    return await run(sql, params);
  } finally {
    invalidateStaffUser(id);
  }
}

/** Stamps `last_login_at`. `false` = no such user. */
export async function recordStaffLogin(id: string): Promise<boolean> {
  checkId(id);
  const result = await write(id, RECORD_STAFF_LOGIN_SQL, [id]);
  return (result.rowCount ?? 0) > 0;
}

/**
 * Stores a new scrypt hash. `false` = no such user, or the hash was changed by
 * someone else since it was read (or, for a change, the person was deactivated or their epoch bumped). NOTE: the token's `sv`
 * includes the hash (§13.2-C), so any successful update ends this person's
 * other sessions; 8.6 reissues the current cookie.
 */
export async function updateStaffPasswordHash(id: string, newHash: string, update: PasswordHashUpdate): Promise<boolean> {
  checkId(id);
  if (typeof newHash !== "string" || newHash.length > 512 || !PASSWORD_HASH_PATTERN.test(newHash)) {
    throw new RangeError("Hash de contraseña con formato inválido.");
  }
  const result =
    update.kind === "rehash"
      ? await write(id, REHASH_STAFF_PASSWORD_SQL, [id, newHash, update.expectedHash])
      : await write(id, CHANGE_STAFF_PASSWORD_SQL, [id, newHash, update.expectedHash, update.expectedEpoch]);
  return (result.rowCount ?? 0) > 0;
}

/** `session_epoch + 1`: closes every session of this person. Returns the new epoch, `null` = no such user. */
export async function bumpStaffSessionEpoch(id: string): Promise<number | null> {
  checkId(id);
  const result = await write(id, BUMP_STAFF_SESSION_EPOCH_SQL, [id]);
  const row = result.rows[0] as { session_epoch?: unknown } | undefined;
  if (!row) return null;
  const epoch = row.session_epoch;
  if (typeof epoch !== "number" || !Number.isInteger(epoch)) {
    throw new StaffUserStoreError("query_failed", "La tabla de usuarios devolvió un epoch inválido.");
  }
  return epoch;
}
