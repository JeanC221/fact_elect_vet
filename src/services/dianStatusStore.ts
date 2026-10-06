import { getPool, type Queryable } from "@/services/db";
import { decideDianTransition, DRAFT_CHECK_POINTS_MS, DRAFT_GIVE_UP_MS, REJECTED_GIVE_UP_MS, REJECTED_RECHECK_MS } from "@/mappers/dianStatus";
import { STAMP_ERRORS_MAX_CHARS, type DianDecision, type DianDocumentKind, type DianStampRead } from "@/mappers/dianStatus";

/**
 * Task 11.7 — the database side of the DIAN status refresh for invoices
 * (`docs/AUDIT_REPORT.md` §10.2-E). No Siigo: 11.8 reads, 11.4 decides; this
 * module hands out due rows and writes a read back only while the row is still
 * in the status it was read in. The lease hands out every document kind; the
 * writes here are the invoice's (11.9: a credit note's acceptance closes its
 * claim in the same transaction, `dianCreditNoteStore.ts`, through `writeStampRead`).
 *
 * - The schedule is `nextCheckAt`'s, bound from the same constants (never copied
 *   into SQL): stamping `dian_checked_at = now()` makes a row not due, so the
 *   lease is that stamp. `SKIP LOCKED` + the repeated outer condition: two
 *   concurrent passes never get the same row. `dian_check_count` is a metric only.
 */

export type RefreshableStatus = "Draft" | "Rejected";

export interface DianLease {
  /** The document's `invoices.invoice_id` (an invoice or, 11.9, a credit note). */
  invoiceId: string;
  kind: DianDocumentKind;
  /** Credit notes: the invoice they annul or credit (null = unknown). */
  targetInvoiceId: string | null;
  status: RefreshableStatus;
  emittedAt: Date;
  statusChangedAt: Date | null;
  /** 11.8 fetches `/stamp/errors` only for a `Rejected` row without them. */
  hasErrors: boolean;
  /** For `releaseDianLease`: this lease's stamp and the one it replaced (null = never checked), in µs (a `Date` keeps ms). */
  token: { checkedUs: string; previousUs: string | null };
}

/** Most rows one lease hands out: the whole Siigo cap of a pass (§10.1-E). */
export const MAX_DIAN_LEASE = 12;

/** `nextCheckAt` of a `Rejected` row (its «due − base < 30 d» follows from «due ≤ now» and «now − base < 30 d»). */
const REJECTED_DUE = (p: string) =>
  `(GREATEST(${p}dian_checked_at, COALESCE(${p}dian_status_changed_at, ${p}emitted_at)) + $4::bigint * interval '1 millisecond')`;

const DUE = (p: string) => `${p}stamp_requested AND ${p}status IN ('Draft', 'Rejected')
       AND ${p}document_kind IN ('invoice', 'credit_note', 'partial_credit_note')
       AND (
         (${p}status = 'Draft' AND now() - ${p}emitted_at < $1::bigint * interval '1 millisecond'
           AND EXISTS (SELECT 1 FROM unnest($2::bigint[]) AS pt(ms)
                       WHERE ${p}emitted_at + pt.ms * interval '1 millisecond' <= now()
                         AND (${p}dian_checked_at IS NULL OR ${p}emitted_at + pt.ms * interval '1 millisecond' > ${p}dian_checked_at)))
         OR
         (${p}status = 'Rejected'
           AND now() - COALESCE(${p}dian_status_changed_at, ${p}emitted_at) < $3::bigint * interval '1 millisecond'
           AND ${REJECTED_DUE(p)} <= now())
       )`;

type Time = Date | string;
export interface LeaseRow {
  invoice_id: string;
  document_kind: string;
  target_invoice_id: string | null;
  status: string;
  emitted_at: Time;
  dian_status_changed_at: Time | null;
  has_errors: boolean;
  checked_us: string;
  previous_us: string | null;
}

/** µs since the epoch, as text-safe bigint (11.12 shares it with the manual lease). */
export const US = (col: string) => `(extract(epoch FROM ${col}) * 1000000)::bigint`;
const asDate = (v: Time): Date => (v instanceof Date ? v : new Date(v));

/** What every lease returns (`toLease`); `picked.previous_us` is the stamp it replaced. */
export const LEASE_RETURNING = `RETURNING i.invoice_id, i.document_kind, i.target_invoice_id, i.status, i.emitted_at, i.dian_status_changed_at,
       (i.dian_errors IS NOT NULL AND i.dian_errors <> '') AS has_errors, ${US("i.dian_checked_at")}::text AS checked_us, picked.previous_us`;

/** §10.2-E — pick up to `limit` due invoices (oldest check first) and stamp them in the same statement. */
export async function leaseDianCandidates(limit: number): Promise<DianLease[]> {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError(`Límite de candidatos DIAN inválido: ${limit}`);
  const result = await getPool().query<LeaseRow>(
    `UPDATE invoices AS i
     SET dian_checked_at = now(), dian_check_count = LEAST(i.dian_check_count + 1, 32767)
     FROM (
       SELECT invoice_id, ${US("dian_checked_at")}::text AS previous_us FROM invoices
       WHERE ${DUE("")}
       ORDER BY dian_checked_at ASC NULLS FIRST, emitted_at ASC
       LIMIT $5
       FOR UPDATE SKIP LOCKED
     ) AS picked
     WHERE i.invoice_id = picked.invoice_id
       AND ${DUE("i.")}
     ${LEASE_RETURNING}`,
    [DRAFT_GIVE_UP_MS, [...DRAFT_CHECK_POINTS_MS], REJECTED_GIVE_UP_MS, REJECTED_RECHECK_MS, Math.min(limit, MAX_DIAN_LEASE)],
  );
  return result.rows.map(toLease);
}

export const toLease = (row: LeaseRow): DianLease => ({
  invoiceId: row.invoice_id,
  kind: row.document_kind as DianDocumentKind,
  targetInvoiceId: row.target_invoice_id === null || row.target_invoice_id.trim() === "" ? null : row.target_invoice_id,
  status: row.status as RefreshableStatus,
  emittedAt: asDate(row.emitted_at),
  statusChangedAt: row.dian_status_changed_at === null ? null : asDate(row.dian_status_changed_at),
  hasErrors: row.has_errors === true,
  token: { checkedUs: String(row.checked_us), previousUs: row.previous_us === null ? null : String(row.previous_us) },
});

/**
 * Give back a lease never read (11.8 stopped: no time, no quota, a Siigo error):
 * the previous check comes back, so the row keeps the point it was due at (a
 * Draft leased at its last point would reach 72 h unread). Only while the stamp is this lease's.
 */
export async function releaseDianLease(lease: Pick<DianLease, "invoiceId" | "token">): Promise<"released" | "row_changed"> {
  const updated = await getPool().query(
    `UPDATE invoices
     SET dian_checked_at = 'epoch'::timestamptz + $3::bigint * interval '1 microsecond',
         dian_check_count = GREATEST(dian_check_count - 1, 0)
     WHERE invoice_id = $1 AND ${US("dian_checked_at")} = $2::bigint`,
    [lease.invoiceId, lease.token.checkedUs, lease.token.previousUs],
  );
  return updated.rowCount ? "released" : "row_changed";
}

export const DIAN_STATUS_RAW_MAX_CHARS = 50;
/** `dian_status_raw` = the raw `stamp.status`, or `absent` (§10.2-A); cut in code points like `char_length`. */
export function statusRawForStore(stamp: DianStampRead): string | null {
  if (stamp === "absent") return "absent";
  if (stamp.statusRaw === null) return null;
  return Array.from(stamp.statusRaw.replace(/[\u0000-\u001F\u007F]/g, " ")).slice(0, DIAN_STATUS_RAW_MAX_CHARS).join("");
}

export type DianWriteOutcome = "accepted" | "rejected" | "recorded" | "row_changed";

/** Extra SET of each decision; every write records the raw status ($3). */
const CHANGED = "dian_status_changed_at = now(), dian_errors = NULL";
const TRANSITION_SET = { accepted: `, status = 'Accepted', cufe = $5, ${CHANGED}`, rejected: `, status = 'Rejected', ${CHANGED}`, none: "" };
const GUARD = "invoice_id = $1 AND status = $2 AND document_kind = $4";

export interface StampReadTarget {
  documentId: string;
  kind: DianDocumentKind;
  previous: RefreshableStatus;
}

/**
 * Decide (11.4) and write one read of `stamp` for a document read while it was
 * `previous`, on `client` (11.9 runs it inside the credit note's transaction).
 * A transition stamps `dian_status_changed_at` and clears `dian_errors` (a new
 * rejection gets its own); otherwise only the raw status is recorded.
 * 0 rows (status moved, another kind) → `row_changed`, nothing written.
 */
export async function writeStampRead(
  client: Queryable,
  target: StampReadTarget,
  stamp: DianStampRead,
): Promise<{ decision: DianDecision; outcome: DianWriteOutcome }> {
  const { documentId, kind, previous } = target;
  if (previous !== "Draft" && previous !== "Rejected") throw new RangeError(`writeStampRead: estado previo no refrescable: ${String(previous)}`);
  const decision = decideDianTransition({ current: previous, kind, stamp });
  const raw = statusRawForStore(stamp);
  const params = [documentId, previous, raw, kind, ...(decision.write === "accepted" ? [decision.cufe] : [])];
  const updated = await client.query(`UPDATE invoices SET dian_status_raw = $3${TRANSITION_SET[decision.write ?? "none"]} WHERE ${GUARD}`, params);
  if (!updated.rowCount) return { decision, outcome: "row_changed" };
  return { decision, outcome: decision.write ?? "recorded" };
}

/** `writeStampRead` of an invoice, on its own (an invoice's acceptance touches no claim). */
export function applyInvoiceStampRead(
  target: { invoiceId: string; previous: RefreshableStatus },
  stamp: DianStampRead,
): Promise<{ decision: DianDecision; outcome: DianWriteOutcome }> {
  return writeStampRead(getPool(), { documentId: target.invoiceId, kind: "invoice", previous: target.previous }, stamp);
}

/** `/stamp/errors` text (`formatStampErrors`) of a still-`Rejected` invoice; NUL and the CHECK length re-enforced. */
export async function recordInvoiceStampErrors(invoiceId: string, text: string): Promise<"ok" | "row_changed"> {
  const clipped = Array.from(text.replace(/\u0000/g, " ")).slice(0, STAMP_ERRORS_MAX_CHARS).join("");
  const updated = await getPool().query(`UPDATE invoices SET dian_errors = $3 WHERE ${GUARD}`, [invoiceId, "Rejected", clipped, "invoice"]);
  return updated.rowCount ? "ok" : "row_changed";
}
