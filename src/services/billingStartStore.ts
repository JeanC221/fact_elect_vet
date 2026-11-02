import type { PoolClient } from "pg";
import { getPool, type Queryable } from "@/services/db";

/**
 * F.1 (§19.2-A) — `app_settings` (row id = 1, `docs/sql/SQL_F_fecha_corte.sql`):
 * the billing cutoff. The row is seeded by the script and only ever UPDATEd
 * here, so a missing row is never "not configured": it means the script was
 * not run (or the row was deleted) and every caller fails closed.
 */
export interface BillingStart {
  /** ISO instant; `null` = no cutoff saved yet. */
  billingStartAt: string | null;
  updatedAt: string;
  /** `display_name` of whoever saved it; `null` before the first save or if that person was deleted. */
  updatedByName: string | null;
}

export interface BillingStartChange extends BillingStart {
  previousBillingStartAt: string | null;
}

/**
 * `row_missing` / `conflict` / `query_failed`: nothing was written (rolled
 * back, or never reached the database). `commit_unknown`: the COMMIT failed
 * and may have landed.
 */
export type BillingStartStoreErrorCode = "row_missing" | "conflict" | "query_failed" | "commit_unknown";

export class BillingStartStoreError extends Error {
  /** `conflict` only: the cutoff stored now. */
  readonly current?: string | null;
  constructor(readonly code: BillingStartStoreErrorCode, message: string, options?: { cause?: unknown; current?: string | null }) {
    super(message, options);
    this.name = "BillingStartStoreError";
    if (options && "current" in options) this.current = options.current;
  }
}

interface BillingStartRow {
  billing_start_at: Date | null;
  updated_at: Date;
  updated_by_name: string | null;
}

const SELECT_SQL = `SELECT s.billing_start_at, s.updated_at, u.display_name AS updated_by_name
  FROM app_settings s LEFT JOIN staff_users u ON u.id = s.updated_by
  WHERE s.id = 1`;

function toBillingStart(row: BillingStartRow): BillingStart {
  return {
    billingStartAt: row.billing_start_at ? row.billing_start_at.toISOString() : null,
    updatedAt: row.updated_at.toISOString(),
    updatedByName: row.updated_by_name,
  };
}

const ROW_MISSING = "Falta la fila de app_settings: corra docs/sql/SQL_F_fecha_corte.sql en Supabase.";

async function selectRow(q: Queryable): Promise<BillingStart> {
  const result = await q.query<BillingStartRow>(SELECT_SQL);
  if (result.rowCount === 0) throw new BillingStartStoreError("row_missing", ROW_MISSING);
  return toBillingStart(result.rows[0]);
}

function wrap(err: unknown): BillingStartStoreError {
  if (err instanceof BillingStartStoreError) return err;
  return new BillingStartStoreError("query_failed", "No se pudo leer o guardar la fecha de corte.", { cause: err });
}

export async function readBillingStart(q: Queryable = getPool()): Promise<BillingStart> {
  try {
    return await selectRow(q);
  } catch (err) {
    throw wrap(err);
  }
}

export interface BillingStartWrite {
  at: Date;
  /** The cutoff the admin was looking at (`null` = none). Any other stored value → `conflict`. */
  expected: Date | null;
  staffUserId: string;
}

const sameInstant = (a: Date | null, b: Date | null) => (a === null || b === null ? a === b : a.getTime() === b.getTime());

/**
 * Saves the cutoff and returns it with the value it replaced. The old value is
 * read under `FOR UPDATE` in the same transaction, so two admins saving at
 * once each get the other's value as "previous", and the second one — who saw
 * a value that is no longer there — gets `conflict` instead of overwriting it.
 *
 * Own transaction (not `inTransaction`) because the route must tell apart a
 * failure BEFORE the COMMIT (rolled back: `query_failed`) from one AT the
 * COMMIT (it may have landed: `commit_unknown`).
 */
export async function writeBillingStart({ at, expected, staffUserId }: BillingStartWrite): Promise<BillingStartChange> {
  let client: PoolClient;
  try {
    client = await getPool().connect();
  } catch (err) {
    throw wrap(err);
  }
  let broken = false;
  try {
    await client.query("BEGIN");
    const locked = await client.query<{ billing_start_at: Date | null }>(
      "SELECT billing_start_at FROM app_settings WHERE id = 1 FOR UPDATE",
    );
    if (locked.rowCount === 0) throw new BillingStartStoreError("row_missing", ROW_MISSING);
    const previous = locked.rows[0].billing_start_at;
    if (!sameInstant(previous, expected)) {
      throw new BillingStartStoreError("conflict", "Otro administrador cambió la fecha de corte.", {
        current: previous ? previous.toISOString() : null,
      });
    }
    await client.query(
      "UPDATE app_settings SET billing_start_at = $1, updated_at = now(), updated_by = $2 WHERE id = 1",
      [at.toISOString(), staffUserId],
    );
    const current = await selectRow(client);
    try {
      await client.query("COMMIT");
    } catch (err) {
      broken = true;
      throw new BillingStartStoreError("commit_unknown", "No se pudo confirmar el guardado de la fecha de corte.", { cause: err });
    }
    return { ...current, previousBillingStartAt: previous ? previous.toISOString() : null };
  } catch (err) {
    if (!broken) broken = !(await client.query("ROLLBACK").then(() => true, () => false));
    throw wrap(err);
  } finally {
    client.release(broken || undefined);
  }
}
