import { getPool } from "@/services/db";
import { LEASE_RETURNING, toLease, US, type DianLease, type LeaseRow } from "@/services/dianStatusStore";
import { runDianRefresh, type DianRefreshDeps, type DianRefreshSummary } from "@/services/dianRefresher";
import { INVOICE_COLUMNS, rowToEntry, type InvoiceRow } from "@/services/invoiceHistoryStore";
import type { InvoiceHistoryEntry } from "@/mappers/invoiceHistory";

/**
 * Task 11.12 — one row's «Consultar DIAN» (`docs/AUDIT_REPORT.md` §10.2-G).
 * Lease the row off the schedule (60 s window), then the refresh pass of 11.8
 * over exactly that lease: same reader, decision, writes, `/stamp/errors`,
 * release on a failed read and `dian.refresh` audit (trigger `manual`).
 *
 * Who may read which row (§H «11.1, para 11.12»): any session, a row whose stamp
 * was requested; only an admin forces one whose stamp is not recorded (`NULL`
 * after the backfill, or `false`): each click is a Siigo GET on a document whose
 * `Draft` may be final.
 */

/** Most Siigo GETs of one click: the stamp, then `/stamp/errors` for a new rejection (a GET retried after a 429, task 10.8, is one of them). */
export const MANUAL_DIAN_MAX_REQUESTS = 2;

/** Why nothing was read (the row exists): already settled, a legacy row of unknown kind, or not requested and not an admin. */
export type NotApplicableReason = "settled" | "unknown_kind" | "stamp_not_requested";

export type ManualDianCheckResult =
  | { result: "checked"; summary: DianRefreshSummary; entry: InvoiceHistoryEntry | null }
  | { result: "throttled"; entry: InvoiceHistoryEntry | null }
  | { result: "not_applicable"; reason: NotApplicableReason }
  | { result: "busy" }
  | { result: "not_found" };

export interface ManualDianCheckInput {
  documentId: string;
  actor: "admin" | "employee" | "mapper";
  /** T8 (8.12): the session's `staff_users.id`; `null` = shared login. */
  actorUserId?: string | null;
}

/** A row the button may read: unsettled, of a known kind, stamp requested unless forced ($2), not read in the window ($3). */
const MANUAL = (p: string) => `${p}invoice_id = $1 AND ${p}status IN ('Draft', 'Rejected')
       AND ${p}document_kind IN ('invoice', 'credit_note', 'partial_credit_note')
       AND ($2::boolean OR ${p}stamp_requested IS TRUE)
       AND (${p}dian_checked_at IS NULL OR ${p}dian_checked_at <= now() - $3::bigint * interval '1 millisecond')`;

/** «Consultar DIAN» reads a row at most once per this window (§10.2-G), whoever read it last. */
export const DIAN_MANUAL_THROTTLE_MS = 60_000;

/**
 * Lease ONE document: the same stamp as `leaseDianCandidates` (the pass then
 * skips it; `releaseDianLease` gives it back), gated by the window instead of
 * `nextCheckAt`. `FOR UPDATE` waits for a concurrent lease and re-checks: two
 * clicks never both read Siigo.
 */
export async function leaseDianDocument(documentId: string, force: boolean): Promise<DianLease | null> {
  const result = await getPool().query<LeaseRow>(
    `UPDATE invoices AS i
     SET dian_checked_at = now(), dian_check_count = LEAST(i.dian_check_count + 1, 32767)
     FROM (SELECT invoice_id, ${US("dian_checked_at")}::text AS previous_us FROM invoices WHERE ${MANUAL("")} FOR UPDATE) AS picked
     WHERE i.invoice_id = picked.invoice_id
       AND ${MANUAL("i.")}
     ${LEASE_RETURNING}`,
    [documentId, force, DIAN_MANUAL_THROTTLE_MS],
  );
  return result.rows[0] ? toLease(result.rows[0]) : null;
}

type StateRow = InvoiceRow & { recent: boolean };

/**
 * Why the lease took nothing, from the row as it is now (one read: it also
 * answers the throttled click). Read in the window → throttled; a row that
 * passes every gate yet was not leased moved under the click (a concurrent
 * lease given back) → busy, never reported as «read a minute ago».
 */
async function classify(documentId: string, actor: ManualDianCheckInput["actor"]): Promise<ManualDianCheckResult> {
  const found = await getPool().query<StateRow>(
    `SELECT ${INVOICE_COLUMNS},
       COALESCE(dian_checked_at > now() - $2::bigint * interval '1 millisecond', false) AS recent
     FROM invoices WHERE invoice_id = $1`,
    [documentId, DIAN_MANUAL_THROTTLE_MS],
  );
  const row = found.rows[0];
  if (!row) return { result: "not_found" };
  if (row.status !== "Draft" && row.status !== "Rejected") return { result: "not_applicable", reason: "settled" };
  if (row.document_kind === null) return { result: "not_applicable", reason: "unknown_kind" };
  if (row.stamp_requested !== true && actor !== "admin") return { result: "not_applicable", reason: "stamp_not_requested" };
  return row.recent === true ? { result: "throttled", entry: rowToEntry(row) } : { result: "busy" };
}

/** The row after the click, for the UI; a failed read → null (the next history poll brings it). */
async function readEntry(documentId: string): Promise<InvoiceHistoryEntry | null> {
  try {
    const result = await getPool().query<InvoiceRow>(`SELECT ${INVOICE_COLUMNS} FROM invoices WHERE invoice_id = $1`, [documentId]);
    return result.rows[0] ? rowToEntry(result.rows[0]) : null;
  } catch (err) {
    console.error(`[dian] no se pudo releer ${documentId} tras la consulta manual:`, err);
    return null;
  }
}

/**
 * The pass leases through `deps.lease`, so its own rules hold: no lease without
 * time to read, every unread lease given back. Nothing leased → why (`classify`).
 * Throws only when that classification cannot reach the database.
 */
export async function checkDianDocument(
  input: ManualDianCheckInput,
  deps: Omit<DianRefreshDeps, "lease">,
): Promise<ManualDianCheckResult> {
  let leased: "not_tried" | DianLease | null = "not_tried";
  const summary = await runDianRefresh(
    { trigger: "manual", actor: input.actor, actorUserId: input.actorUserId ?? null, maxSiigoRequests: MANUAL_DIAN_MAX_REQUESTS, maxDocs: 1, rateLimitWait: true },
    {
      ...deps,
      lease: async () => {
        leased = await leaseDianDocument(input.documentId, input.actor === "admin");
        return leased ? [leased] : [];
      },
    },
  );
  if (leased === null) return classify(input.documentId, input.actor);
  return { result: "checked", summary, entry: await readEntry(input.documentId) };
}
