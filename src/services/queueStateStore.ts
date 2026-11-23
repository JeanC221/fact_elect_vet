import { getPool } from "@/services/db";
import type { Deadline } from "@/services/httpTimeout";
import type { CredentialRole } from "@/services/auth";
import { DEVICE_ID_PATTERN } from "@/mappers/deviceId";
import { STAFF_ID_PATTERN } from "@/schemas/staffUser";
import type { QueueClaimInput, QueueHistoryInput, QueueLockInput } from "@/mappers/queueState";
import type { QueueDismissalInput } from "@/mappers/queueDismissal";
import { QUEUE_STATE_SQL } from "@/services/queueStateSql";

/**
 * Task 5.4 — the claims × history × soft-lock cross for one queue poll
 * (`docs/AUDIT_REPORT.md` §9.2-D). Read-only, ONE SELECT for N ids, outside the
 * queue cache: raw typed rows plus Postgres' `now()` (one clock for every
 * workstation and lambda); the state itself is `queueRowState` (5.3).
 */

/** §9.2-D: the cross never holds a poll longer than this, nor past the request deadline. */
export const QUEUE_STATE_TIMEOUT_MS = 5_000;

export { QUEUE_STATE_SQL };

/** `settings_missing` (F.2b): no `app_settings` row — the billing cutoff cannot be known. */
export type QueueStateReadErrorCode = "budget_exhausted" | "timeout" | "query_failed" | "invalid_row" | "settings_missing";

/** Every failure of the cross: the route (5.5) answers 200 `unavailable`; log `code` only. */
export class QueueStateReadError extends Error {
  readonly code: QueueStateReadErrorCode;
  constructor(code: QueueStateReadErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "QueueStateReadError";
    this.code = code;
  }
}

/** The inputs of `queueRowState` for one consultation, minus `now`/`minAgeMinutes`. */
export interface QueueStateRow {
  claim: QueueClaimInput | null;
  history: QueueHistoryInput;
  lock: QueueLockInput | null;
  /** V3.2 — the active «Ya está en Siigo»; absent = none (absent, not null, so the row shape before V3.2 is unchanged). */
  dismissal?: QueueDismissalInput | null;
}

export interface QueueStateSnapshot {
  /** Postgres `now()` of the statement; `null` when there was nothing to read (no ids → no query). */
  serverNow: Date | null;
  rows: Map<string, QueueStateRow>;
  /**
   * F.2b — `app_settings.billing_start_at`; `null` = no cutoff saved. Also `null`
   * when there was nothing to read: with no rows there is nothing to classify.
   */
  billingStartAt: Date | null;
}

interface RawRow {
  id: string;
  server_now: Date | string;
  has_claim: boolean;
  status: string | null;
  invoice_id: string | null;
  last_error: string | null;
  attempt_started_at: Date | string | null;
  attempt_name?: string | null;
  attempt_same_user?: boolean | null;
  lock_same_user?: boolean | null;
  has_rows: boolean;
  claim_row_status: string | null;
  claim_row_stamp_requested: boolean | null;
  editing_role: string | null;
  editing_since: Date | string | null;
  editing_until: Date | string | null;
  mine: boolean;
  editing_name?: string | null;
  dismissed_at?: Date | string | null;
  dismissed_name?: string | null;
  has_settings: boolean;
  billing_start_at: Date | string | null;
}

function invalid(message: string): QueueStateReadError {
  return new QueueStateReadError("invalid_row", message);
}

function toDate(value: Date | string | null, what: string): Date {
  const date = value instanceof Date ? value : value == null ? null : new Date(value);
  if (!date || Number.isNaN(date.getTime())) throw invalid(`${what} inválido en el estado de la cola.`);
  return date;
}

const ROLES: Record<CredentialRole, true> = { admin: true, employee: true, mapper: true };

function isRole(value: string | null): value is CredentialRole {
  return value !== null && Object.prototype.hasOwnProperty.call(ROLES, value);
}

function toRow(raw: RawRow): QueueStateRow {
  let claim: QueueClaimInput | null = null;
  if (raw.has_claim) {
    if (raw.status === null) throw invalid("Claim sin estado en el estado de la cola.");
    claim = {
      status: raw.status,
      invoiceId: raw.invoice_id,
      lastError: raw.last_error,
      attemptStartedAt: toDate(raw.attempt_started_at, "Inicio del intento"),
      attemptName: typeof raw.attempt_name === "string" ? raw.attempt_name : null,
      attemptSameUser: raw.attempt_same_user === true,
    };
  }

  let lock: QueueLockInput | null = null;
  if (raw.editing_until !== null) {
      if (!isRole(raw.editing_role)) throw invalid("Rol de bloqueo no reconocido en el estado de la cola.");
    lock = {
      role: raw.editing_role,
      since: toDate(raw.editing_since, "Inicio del bloqueo"),
      until: toDate(raw.editing_until, "Vencimiento del bloqueo"),
      mine: raw.mine === true,
      name: typeof raw.editing_name === "string" ? raw.editing_name : null,
      sameUser: raw.lock_same_user === true,
    };
  }

  return {
    claim,
    history: {
      hasRows: raw.has_rows === true,
      claimRowStatus: raw.claim_row_status,
      // Only a literal `true` counts as «stamp asked»; NULL/unknown stays null.
      claimRowStampRequested: raw.claim_row_stamp_requested === true ? true : raw.claim_row_stamp_requested === false ? false : null,
    },
    lock,
    ...(raw.dismissed_at == null ? {} : { dismissal: { at: toDate(raw.dismissed_at, "Fecha de descarte"), name: typeof raw.dismissed_name === "string" ? raw.dismissed_name : null } }),
  };
}

/** Postgres' `query_canceled`: our `statement_timeout` fired. */
const STATEMENT_TIMEOUT_SQLSTATE = "57014";

/**
 * The cross under a hard bound on both sides. Client: a race that also covers
 * the wait for a pool connection (up to `POOL_CONNECTION_TIMEOUT_MS`, longer
 * than this bound); a connection obtained after the race was lost goes back
 * unused. Server: `SET LOCAL statement_timeout` in a read-only transaction, so
 * an abandoned statement does not keep running on one of the pool's 5
 * connections the fiscal routes need (same pattern as `listAuditEvents`).
 */
async function runCross(ids: string[], deviceId: string | null, userId: string | null, timeoutMs: number): Promise<RawRow[]> {
  const startedAt = Date.now();
  let abandoned = false;
  const work = (async (): Promise<RawRow[]> => {
    const client = await getPool().connect();
    if (abandoned) {
      client.release();
      return [];
    }
    try {
      const left = Math.max(1, timeoutMs - (Date.now() - startedAt));
      await client.query(`BEGIN READ ONLY; SET LOCAL statement_timeout = ${left}`);
      const { rows } = await client.query<RawRow>(QUEUE_STATE_SQL, [ids, deviceId, userId]);
      await client.query("COMMIT");
      client.release();
      return rows;
    } catch (err) {
      // A cancelled statement leaves a usable connection once rolled back; anything else may not.
      const rolledBack = await client.query("ROLLBACK").then(() => true, () => false);
      client.release(rolledBack ? undefined : true);
      throw err;
    }
  })();
  work.catch(() => undefined); // a late rejection after the timeout must not go unhandled

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    const rows = await Promise.race([work, timeout]);
    if (rows === null) {
      abandoned = true;
      throw new QueueStateReadError("timeout", `El estado de la cola no respondió en ${timeoutMs} ms.`);
    }
    return rows;
  } catch (err) {
    if (err instanceof QueueStateReadError) throw err;
    if ((err as { code?: unknown } | null)?.code === STATEMENT_TIMEOUT_SQLSTATE) {
      throw new QueueStateReadError("timeout", `El estado de la cola no respondió en ${timeoutMs} ms.`, { cause: err });
    }
    throw new QueueStateReadError("query_failed", "No se pudo leer el estado de la cola.", { cause: err });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * One poll's cross. Throws `QueueStateReadError` on every failure; `RangeError` only for a caller
 * bug (malformed `deviceId`, non-string id): the route (5.5) passes `null` when `X-Device-Id` is absent.
 * `userId` (PC6): the session's person; anything but a uuid reads as «no person».
 */
export async function readQueueState(
  ids: readonly string[],
  deviceId: string | null,
  deadline: Deadline,
  userId: string | null = null,
): Promise<QueueStateSnapshot> {
  if (deviceId !== null && !DEVICE_ID_PATTERN.test(deviceId)) {
    throw new RangeError("Identificador de puesto inválido.");
  }
  for (const id of ids) {
    if (typeof id !== "string" || id === "") throw new RangeError("Identificador de consulta inválido.");
  }
  const unique = [...new Set(ids)];
  if (unique.length === 0) return { serverNow: null, rows: new Map(), billingStartAt: null };

  const timeoutMs = Math.min(QUEUE_STATE_TIMEOUT_MS, deadline.remainingMs());
  if (timeoutMs <= 0) {
    throw new QueueStateReadError("budget_exhausted", "Sin tiempo para leer el estado de la cola.");
  }

  const rawRows = await runCross(unique, deviceId, userId !== null && STAFF_ID_PATTERN.test(userId) ? userId : null, timeoutMs);

  const rows = new Map<string, QueueStateRow>();
  let serverNow: Date | null = null;
  for (const raw of rawRows) {
    if (rows.has(raw.id)) throw invalid("Consulta repetida en el estado de la cola.");
    serverNow ??= toDate(raw.server_now, "Hora del servidor");
    rows.set(raw.id, toRow(raw));
  }
  // Every row carries the same subquery; the first one speaks for all.
  const first = rawRows[0];
  if (first && first.has_settings !== true) {
    throw new QueueStateReadError("settings_missing", "Falta la fila de app_settings: corra docs/sql/SQL_F_fecha_corte.sql en Supabase.");
  }
  const billingStartAt = first && first.billing_start_at !== null ? toDate(first.billing_start_at, "Fecha de corte") : null;
  // `unnest` yields exactly one row per id; a gap means the joins are no longer 1:1.
  if (rows.size !== unique.length || unique.some((id) => !rows.has(id))) {
    throw invalid("Faltan consultas en el estado de la cola.");
  }
  return { serverNow, rows, billingStartAt };
}
