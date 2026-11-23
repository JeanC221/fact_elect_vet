import { getPool } from "@/services/db";
import type { CredentialRole } from "@/services/auth";
import { DEVICE_ID_PATTERN } from "@/mappers/deviceId";

/**
 * Task 5.6 — the soft edit lock (`docs/AUDIT_REPORT.md` §9.2-E). ADVISORY ONLY:
 * it tells a workstation that another one has the consultation open. No fiscal
 * route reads it (`editLockStore.test.ts` walks their imports): the emission
 * claim stays the only real lock, so a lost heartbeat, a takeover or a database
 * failure here can at worst skip a warning, never a guard.
 *
 * Postgres' clock decides validity (`now()`), the same one the queue cross (5.4) filters with.
 * `editing_by` (the workstation id) never leaves this module: a holder is described by role,
 * times, `display_name` (T8) and PC6's `sameUser` (compared in SQL) — never their id or email.
 */

/** §9.2-E / Jean's answer 3: a lock lives 90 s unless renewed. */
export const EDIT_LOCK_TTL_SECONDS = 90;
/** The drawer renews every 30 s while open and visible (3 missed beats = expired). */
export const EDIT_LOCK_HEARTBEAT_SECONDS = 30;
/** Bound of one lock call, client and server side. A heartbeat is not worth more. */
export const EDIT_LOCK_TIMEOUT_MS = 5_000;

/**
 * First statement of an acquisition: the current row, if any, LOCKED until COMMIT. It fixes who
 * held the lock before the upsert (`tookOver` is exact) and, when the upsert refuses, who refused
 * us. A row that does not exist yet is not locked: a concurrent first insert is settled by the
 * upsert's `ON CONFLICT` and the holder read below.
 */
export const LOCK_EDIT_LOCK_ROW_SQL = `SELECT l.editing_by = $2 AS mine, l.editing_until > now() AS live,
       COALESCE(l.editing_user_id = $3::uuid, false) AS same_user,
       l.editing_role, l.editing_since, l.editing_until, u.display_name AS editing_name
FROM consultation_edit_locks l
LEFT JOIN staff_users u ON u.id = l.editing_user_id
WHERE l.consultation_id = $1
FOR UPDATE OF l`;

/**
 * Acquire, renew or take over in ONE statement. The upsert only overwrites a
 * row that is ours, expired, or (`$5`) taken over; otherwise it returns no row.
 *
 * - `pruned`: housekeeping of locks dead for an hour. `SKIP LOCKED`: a row another acquisition holds
 *   is left for later (two heartbeats pruning each other's rows would deadlock); `$1`, which this
 *   statement upserts, is skipped.
 * - `editing_since` survives a renewal of a live lock of ours; a new holder starts now.
 */
export const ACQUIRE_EDIT_LOCK_SQL = `WITH pruned AS (
  DELETE FROM consultation_edit_locks
  WHERE consultation_id IN (
    SELECT consultation_id FROM consultation_edit_locks
    WHERE editing_until < now() - interval '1 hour' AND consultation_id <> $1
    FOR UPDATE SKIP LOCKED
  )
)
INSERT INTO consultation_edit_locks AS l (consultation_id, editing_by, editing_role, editing_until, editing_user_id)
VALUES ($1, $2, $3, now() + make_interval(secs => $4), $6::uuid)
ON CONFLICT (consultation_id) DO UPDATE
  SET editing_by = EXCLUDED.editing_by,
      editing_role = EXCLUDED.editing_role,
      editing_user_id = EXCLUDED.editing_user_id,
      editing_since = CASE WHEN l.editing_by = EXCLUDED.editing_by AND l.editing_until > now()
                           THEN l.editing_since ELSE now() END,
      editing_until = EXCLUDED.editing_until
  WHERE l.editing_by = EXCLUDED.editing_by OR l.editing_until <= now() OR $5
RETURNING l.editing_since, l.editing_until`;

/** Only when the upsert refused a row the first statement did not see (a concurrent first insert). */
export const READ_EDIT_LOCK_HOLDER_SQL = `SELECT l.editing_role, l.editing_since, l.editing_until, u.display_name AS editing_name,
       COALESCE(l.editing_user_id = $2::uuid, false) AS same_user
FROM consultation_edit_locks l
LEFT JOIN staff_users u ON u.id = l.editing_user_id
WHERE l.consultation_id = $1 AND l.editing_until > now()`;

/** Only our own lock: another workstation's `DELETE` never removes it. */
export const RELEASE_EDIT_LOCK_SQL = `DELETE FROM consultation_edit_locks
WHERE consultation_id = $1 AND editing_by = $2`;

export type EditLockErrorCode = "timeout" | "query_failed" | "invalid_row";

/** Every failure of a lock call: the route answers 503, the drawer warns «no se pudo comprobar». */
export class EditLockError extends Error {
  readonly code: EditLockErrorCode;
  constructor(code: EditLockErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "EditLockError";
    this.code = code;
  }
}

export interface EditLockHolder {
  role: CredentialRole;
  /** `display_name` of the person holding it; `null` for the shared login or a lock from before T8. */
  name: string | null;
  since: Date;
  until: Date;
  /** PC6: the holder is the caller's person (another PC), compared in SQL; never an id. */
  sameUser: boolean;
}

export type AcquireEditLockResult =
  | { held: true; since: Date; until: Date; tookOver: boolean }
  | { held: false; holder: EditLockHolder };

export interface AcquireEditLockInput {
  consultationId: string;
  deviceId: string;
  /** From the JWT, never from the client (§9.2-C). */
  role: CredentialRole;
  /** `sessionUserId(session)`: the person's id. */
  userId?: string | null;
  takeover: boolean;
}

const ROLES: Record<CredentialRole, true> = { admin: true, employee: true, mapper: true };

function isRole(value: unknown): value is CredentialRole {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ROLES, value);
}

function toDate(value: unknown, what: string): Date {
  const date = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) throw new EditLockError("invalid_row", `${what} inválido en el bloqueo.`);
  return date;
}

function checkArgs(consultationId: string, deviceId: string): void {
  if (typeof consultationId !== "string" || consultationId === "") {
    throw new RangeError("Identificador de consulta inválido.");
  }
  if (typeof deviceId !== "string" || !DEVICE_ID_PATTERN.test(deviceId)) {
    throw new RangeError("Identificador de puesto inválido.");
  }
}

/** Postgres' `query_canceled`: our `statement_timeout` fired. */
const STATEMENT_TIMEOUT_SQLSTATE = "57014";

/** Runs one statement of a bounded transaction with what is left of its bound. */
type BoundedQuery = <R extends object>(sql: string, params: unknown[]) => Promise<{ rows: R[]; rowCount: number | null }>;

/**
 * `work` inside a transaction bounded on both sides (pattern of `queueStateStore.runCross`): a
 * client-side race that also covers the wait for a pool connection, and a server-side
 * `statement_timeout` re-armed before each statement with what is LEFT of the bound — an abandoned
 * transaction never holds one of the 5 connections the fiscal routes need beyond `EDIT_LOCK_TIMEOUT_MS`.
 */
async function bounded<T>(work: (query: BoundedQuery) => Promise<T>): Promise<T> {
  const startedAt = Date.now();
  let abandoned = false;
  const run = (async (): Promise<T | null> => {
    const client = await getPool().connect();
    if (abandoned) {
      client.release();
      return null;
    }
    const left = () => EDIT_LOCK_TIMEOUT_MS - (Date.now() - startedAt);
    const query: BoundedQuery = async (sql, params) => {
      const ms = left(); // once: a 0 would DISABLE statement_timeout
      if (ms <= 0) throw timedOut();
      await client.query(`SET LOCAL statement_timeout = ${ms}`);
      return client.query(sql, params);
    };
    try {
      await client.query("BEGIN");
      const result = await work(query);
      await client.query("COMMIT");
      client.release();
      return result;
    } catch (err) {
      const rolledBack = await client.query("ROLLBACK").then(() => true, () => false);
      client.release(rolledBack ? undefined : true);
      throw err;
    }
  })();
  run.catch(() => undefined); // a late rejection after the timeout must not go unhandled

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), EDIT_LOCK_TIMEOUT_MS);
  });
  try {
    const result = await Promise.race([run, timeout]);
    if (result === "timeout") {
      abandoned = true;
      throw timedOut();
    }
    return result as T;
  } catch (err) {
    if (err instanceof EditLockError) throw err;
    if ((err as { code?: unknown } | null)?.code === STATEMENT_TIMEOUT_SQLSTATE) {
      throw new EditLockError("timeout", timedOut().message, { cause: err });
    }
    throw new EditLockError("query_failed", "No se pudo leer o escribir el bloqueo.", { cause: err });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function timedOut(): EditLockError {
  return new EditLockError("timeout", `El bloqueo no respondió en ${EDIT_LOCK_TIMEOUT_MS} ms.`);
}

interface CurrentRow {
  mine: unknown;
  live: unknown;
  editing_role: unknown;
  editing_since: unknown;
  editing_until: unknown;
  editing_name: unknown;
  same_user?: unknown;
}

interface AcquiredRow {
  editing_since: unknown;
  editing_until: unknown;
}

interface HolderRow {
  editing_role: unknown;
  editing_since: unknown;
  editing_until: unknown;
  editing_name: unknown;
  same_user?: unknown;
}

/**
 * Acquire or renew the lock of `deviceId` on a consultation, or take it over.
 * `held: false` names the live holder (role and times, never its id). Throws
 * `EditLockError` on any database failure, `RangeError` on a caller bug.
 */
export async function acquireEditLock(input: AcquireEditLockInput): Promise<AcquireEditLockResult> {
  checkArgs(input.consultationId, input.deviceId);
  if (!isRole(input.role)) throw new RangeError("Rol de bloqueo inválido.");
  const userId = input.userId ?? null;
  return bounded(async (query) => {
    const current = (await query<CurrentRow>(LOCK_EDIT_LOCK_ROW_SQL, [input.consultationId, input.deviceId, userId])).rows[0];
    const acquired = await query<AcquiredRow>(ACQUIRE_EDIT_LOCK_SQL, [
      input.consultationId, input.deviceId, input.role, EDIT_LOCK_TTL_SECONDS, input.takeover === true,
      userId,
    ]);
    if (acquired.rows.length > 0) {
      const row = acquired.rows[0];
      return {
        held: true,
        since: toDate(row.editing_since, "Inicio"),
        until: toDate(row.editing_until, "Vencimiento"),
        // Exact: `current` was locked, so it is the row the upsert overwrote.
        tookOver: current !== undefined && current.live === true && current.mine !== true,
      };
    }
    // Refused: the locked `current` is the holder; without it, a concurrent
    // first insert won, and the refused upsert keeps that row locked.
    const row = current ?? (await query<HolderRow>(READ_EDIT_LOCK_HOLDER_SQL, [input.consultationId, userId])).rows[0];
    if (!row) throw new EditLockError("invalid_row", "El bloqueo rechazó la toma sin un titular vigente.");
    if (!isRole(row.editing_role)) throw new EditLockError("invalid_row", "Rol de bloqueo no reconocido.");
    return {
      held: false,
      holder: {
        role: row.editing_role,
        name: typeof row.editing_name === "string" ? row.editing_name : null,
        since: toDate(row.editing_since, "Inicio"),
        until: toDate(row.editing_until, "Vencimiento"),
        sameUser: row.same_user === true,
      },
    };
  });
}

/** Release the lock only if `deviceId` holds it. `released: false` = nothing of ours was there. */
export async function releaseEditLock(consultationId: string, deviceId: string): Promise<{ released: boolean }> {
  checkArgs(consultationId, deviceId);
  return bounded(async (query) => {
    const result = await query(RELEASE_EDIT_LOCK_SQL, [consultationId, deviceId]);
    return { released: (result.rowCount ?? 0) > 0 };
  });
}
