import { getPool, type Queryable } from "@/services/db";
import { invoiceHistoryEntrySchema, type InvoiceHistoryEntry } from "@/mappers/invoiceHistory";
import { INVOICE_PAYMENT_MODES } from "@/mappers/paymentMode";
import type { InvoiceHistoryQuery } from "@/schemas/invoiceHistoryQuery";
import { PAID_AMOUNT_SQL, RECEIPTS_COUNTS_SQL, RECEIPTS_DONE_WHERE, RECEIPTS_PENDING_WHERE } from "@/services/historyReceiptsSql";

/**
 * Task 13.10 — the history READ side (`docs/AUDIT_REPORT.md` §14.3-A, F). Kept
 * apart from `invoiceHistoryStore.ts` so a read never imports the claim stores
 * (§H 4.2). Every row is validated on its own: an invalid one is dropped,
 * counted in `skipped` and logged by `invoice_id`, instead of failing the whole
 * list (D4). Reads run in a `READ ONLY` transaction with a `statement_timeout`
 * (pattern of `auditLog.ts`). Database failures throw: the routes answer 503,
 * never an empty list that would read as "no invoices".
 */

/** Columns of `invoices`, in the order `rowToEntry` expects. */
export const INVOICE_COLUMNS =
  "invoice_id, invoice_number, cufe, status, consultation_id, payment_method, observations, emitted_at, patient_name, form_snapshot, created_at, " +
  "stamp_requested, document_kind, target_invoice_id, dian_status_raw, dian_checked_at, dian_errors, dian_status_changed_at, payment_mode";

export interface InvoiceRow {
  invoice_id: string;
  invoice_number: string | null;
  cufe: string;
  status: string;
  consultation_id: string;
  payment_method: string;
  observations: string | null;
  emitted_at: Date;
  patient_name: string | null;
  form_snapshot: unknown;
  created_at: Date;
  /** T11 columns (task 11.6): NULL on rows written before them. */
  stamp_requested: boolean | null;
  document_kind: string | null;
  target_invoice_id: string | null;
  dian_status_raw: string | null;
  dian_checked_at: Date | null;
  dian_errors: string | null;
  /** Task 11.13 — absent in rows read by callers that predate it (mocks). */
  dian_status_changed_at?: Date | null;
  /** P4/A2 T3 (`SQL_P4_modo_pago.sql`): NULL = unknown, and on every credit note. Absent in mocks that predate it. */
  payment_mode?: string | null;
  /** T8 (8.14): only the history listing selects these (`HISTORY_ACTOR_NAMES_SQL`). */
  emitted_by_name?: string | null;
  annulled_by_name?: string | null;
  /** P4/A2 «Recibo hecho» (`SQL_P4_recibo_abono.sql`): only the history LISTING selects it, never `INVOICE_COLUMNS`. */
  receipt_confirmed_at?: Date | null;
}

/** T8 (8.14): `display_name` of the people behind a row, by subquery (no join: `staff_users` shares column names with `invoices`). */
export const HISTORY_ACTOR_NAMES_SQL =
  "(SELECT s.display_name FROM staff_users s WHERE s.id = invoices.emitted_by) AS emitted_by_name, " +
  "(SELECT s.display_name FROM staff_users s WHERE s.id = invoices.annulled_by) AS annulled_by_name";

export function rowToEntry(row: InvoiceRow): InvoiceHistoryEntry {
  return {
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number ?? undefined,
    cufe: row.cufe,
    status: row.status as InvoiceHistoryEntry["status"],
    consultationId: row.consultation_id,
    paymentMethod: row.payment_method,
    observations: row.observations ?? undefined,
    emittedAt: row.emitted_at,
    patientName: row.patient_name ?? undefined,
    formSnapshot: (row.form_snapshot ?? undefined) as InvoiceHistoryEntry["formSnapshot"],
    stampRequested: row.stamp_requested ?? undefined,
    documentKind: (row.document_kind ?? undefined) as InvoiceHistoryEntry["documentKind"],
    // Blank (never written by the app; a hand edit) → absent, so one row cannot fail the whole history read.
    targetInvoiceId: row.target_invoice_id?.trim() ? row.target_invoice_id : undefined,
    dianStatusRaw: row.dian_status_raw ?? undefined,
    dianCheckedAt: row.dian_checked_at ?? undefined,
    dianErrors: row.dian_errors ?? undefined,
    dianStatusChangedAt: row.dian_status_changed_at ?? undefined,
    // Out of the enum (a hand edit past the CHECK) → absent = unknown (T4 blocks its NC), not a skipped row.
    paymentMode: INVOICE_PAYMENT_MODES.find((m) => m === row.payment_mode),
    emittedByName: row.emitted_by_name?.trim() ? row.emitted_by_name : undefined,
    annulledByName: row.annulled_by_name?.trim() ? row.annulled_by_name : undefined,
    receiptConfirmedAt: row.receipt_confirmed_at ?? undefined,
  };
}

export const HISTORY_READ_TIMEOUT_MS = 5_000;
/** Cap of the DIAN view (`view=dian`); beyond it the answer says `truncated`. */
export const DIAN_VIEW_LIMIT = 500;

/** Fixed SQL per sortable key. Never built from user input: the key is validated against `HISTORY_SORT_KEYS`. */
export const HISTORY_SORT_SQL = {
  invoiceId: "coalesce(invoice_number, invoice_id)",
  clientName: "form_snapshot->>'name'",
  patientName: "patient_name",
  total: PAID_AMOUNT_SQL,
  paymentMode: "payment_mode",
  emittedAt: "emitted_at",
  status: "status",
} as const satisfies Record<InvoiceHistoryQuery["sort"] & string, string>;

/** Tie-break of every order: stable pages even when `created_at` repeats (an annulment writes two rows in one transaction). */
const TIE_BREAK = "created_at DESC, invoice_id DESC";

/** Escapes `\`, `%` and `_` so the user's text matches literally inside `ILIKE`. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export interface HistoryListSql {
  /** Page query: params are `[...filters, limit, offset]`. */
  pageSql: string;
  /** Filtered total plus the unfiltered `Rejected` count; params are the filters only. */
  countSql: string;
  filterParams: unknown[];
  pageParams: unknown[];
}

/** The SQL of one page. Pure: tests compare it with a literal. */
export function buildHistoryListSql(query: InvoiceHistoryQuery): HistoryListSql {
  const where: string[] = [];
  const params: unknown[] = [];
  if (query.status === "Receipts") where.push(RECEIPTS_PENDING_WHERE);
  else if (query.status === "ReceiptsDone") where.push(RECEIPTS_DONE_WHERE);
  else if (query.status !== "All") {
    params.push(query.status);
    where.push(`status = $${params.length}`);
  }
  if (query.q) {
    params.push(`%${escapeLike(query.q)}%`);
    const n = `$${params.length}`;
    where.push(
      `(invoice_id ILIKE ${n} OR invoice_number ILIKE ${n} OR form_snapshot->>'name' ILIKE ${n} OR form_snapshot->>'identificationNumber' ILIKE ${n} OR consultation_id ILIKE ${n})`,
    );
  }
  const whereSql = where.length ? ` WHERE ${where.join(" AND ")}` : "";
  const order = query.sort
    ? `${HISTORY_SORT_SQL[query.sort]} ${query.dir === "asc" ? "ASC" : "DESC"} NULLS LAST, ${TIE_BREAK}`
    : TIE_BREAK;
  const limitN = params.length + 1;
  return {
    pageSql: `SELECT ${INVOICE_COLUMNS}, ${HISTORY_ACTOR_NAMES_SQL}, receipt_confirmed_at FROM invoices${whereSql} ORDER BY ${order} LIMIT $${limitN} OFFSET $${limitN + 1}`,
    countSql: `SELECT count(*) AS total, (SELECT count(*) FROM invoices WHERE status = 'Rejected') AS rejected, ${RECEIPTS_COUNTS_SQL} FROM invoices${whereSql}`,
    filterParams: params,
    pageParams: [...params, query.pageSize, (query.page - 1) * query.pageSize],
  };
}

/** Validates each row on its own: the invalid ones are dropped, counted and logged by id. */
export function validateHistoryRows(rows: InvoiceRow[]): { entries: InvoiceHistoryEntry[]; skipped: number } {
  const entries: InvoiceHistoryEntry[] = [];
  let skipped = 0;
  for (const row of rows) {
    const parsed = invoiceHistoryEntrySchema.safeParse(rowToEntry(row));
    if (parsed.success) {
      entries.push(parsed.data);
    } else {
      skipped += 1;
      console.error(`[history] fila ${row.invoice_id} inválida en la lectura del historial; se omite.`);
    }
  }
  return { entries, skipped };
}

/**
 * Runs `body` in a `READ ONLY` `REPEATABLE READ` transaction (one snapshot for
 * the count and the page) with `statement_timeout`. The connection is dropped
 * only when it may be broken (the ROLLBACK itself fails), not on a query error.
 */
async function readOnly<T>(body: (client: Queryable) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  let result: T;
  try {
    await client.query("BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ");
    await client.query(`SET LOCAL statement_timeout = ${HISTORY_READ_TIMEOUT_MS}`);
    result = await body(client);
    await client.query("COMMIT");
  } catch (err) {
    let broken = false;
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    client.release(broken || undefined);
    throw err;
  }
  client.release();
  return result;
}

export interface InvoiceHistoryPage {
  entries: InvoiceHistoryEntry[];
  total: number;
  page: number;
  pageSize: number;
  counts: { rejected: number; receipts: number; receiptsTotal: number; receiptsDone: number };
  skipped: number;
}

export async function listInvoiceHistory(query: InvoiceHistoryQuery): Promise<InvoiceHistoryPage> {
  const sql = buildHistoryListSql(query);
  const { rows, count } = await readOnly(async (client) => {
    const count = (await client.query<{ total: string; rejected: string; receipts: string; receipts_total: string; receipts_done: string }>(sql.countSql, sql.filterParams)).rows[0];
    const rows = (await client.query<InvoiceRow>(sql.pageSql, sql.pageParams)).rows;
    return { rows, count };
  });
  const { entries, skipped } = validateHistoryRows(rows);
  return {
    entries,
    total: Number(count?.total ?? 0),
    page: query.page,
    pageSize: query.pageSize,
    counts: { rejected: Number(count?.rejected ?? 0), receipts: Number(count?.receipts ?? 0), receiptsTotal: Number(count?.receipts_total ?? 0), receiptsDone: Number(count?.receipts_done ?? 0) },
    skipped,
  };
}

export type InvoiceHistoryLookup =
  | { found: true; entry: InvoiceHistoryEntry }
  | { found: false; reason: "not_found" | "invalid" };

/** One row by id, validated like the list. `invalid` (the row exists but fails validation, logged) is distinct from `not_found`. */
export async function getInvoiceHistoryEntry(invoiceId: string): Promise<InvoiceHistoryLookup> {
  const rows = await readOnly(
    async (client) =>
      (
        await client.query<InvoiceRow>(
          `SELECT ${INVOICE_COLUMNS}, ${HISTORY_ACTOR_NAMES_SQL} FROM invoices WHERE invoice_id = $1`,
          [invoiceId],
        )
      ).rows,
  );
  if (!rows[0]) return { found: false, reason: "not_found" };
  const parsed = invoiceHistoryEntrySchema.safeParse(rowToEntry(rows[0]));
  if (parsed.success) return { found: true, entry: parsed.data };
  console.error(`[history] fila ${invoiceId} inválida; no se entrega para operar sobre ella.`);
  return { found: false, reason: "invalid" };
}

export const DIAN_VIEW_SQL =
  `SELECT ${INVOICE_COLUMNS}, ${HISTORY_ACTOR_NAMES_SQL} FROM invoices WHERE (status = 'Rejected' OR (status = 'Draft' AND stamp_requested IS TRUE)) ` +
  `ORDER BY ${TIE_BREAK} LIMIT ${DIAN_VIEW_LIMIT + 1}`;

/** `view=dian`: `Rejected` rows and `Draft` rows that asked for a stamp (the ones the DIAN panel can show; a Draft without it never waits on the DIAN), capped at `DIAN_VIEW_LIMIT`. */
export async function listDianView(): Promise<{ entries: InvoiceHistoryEntry[]; truncated: boolean; skipped: number }> {
  const rows = await readOnly(async (client) => (await client.query<InvoiceRow>(DIAN_VIEW_SQL)).rows);
  const { entries, skipped } = validateHistoryRows(rows.slice(0, DIAN_VIEW_LIMIT));
  return { entries, truncated: rows.length > DIAN_VIEW_LIMIT, skipped };
}
