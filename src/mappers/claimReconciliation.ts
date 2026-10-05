// Value import of a one-line rule (4.9) rather than a copy; `db.ts` opens nothing at import time.
import { creditNoteVoidsInvoice } from "@/services/invoiceClaims";

/**
 * Task 6.6 — the decision table of the orphan-claim reconciliation
 * (`docs/AUDIT_REPORT.md` §8.2-D). Pure: no I/O, no clock. 6.7
 * scans Siigo, asks this module what to do and hands the action to the store
 * (6.5), which re-checks identity and the evidence against the locked row.
 *
 * Releasing is the only dangerous answer: the next attempt emits with a NEW
 * marker and Idempotency-Key, so a document Siigo still holds would become a
 * second DIAN document. It needs (§8.1-G): a complete scan (P5), an attempt old
 * enough (P3), a reliable attempt start (§H 6.1), an earlier absent scan whose
 * first absence is at least `absentGapMin` old (P6 — this scan is the second),
 * and `autoRelease` on. Anything short of that records, never frees. Thresholds
 * are applied exactly as the store's SQL applies them (`clampMinutes`, strict
 * age, inclusive gap), so a decision to release is never one the store refuses.
 */

export type ReconcilableStatus = "pending" | "unknown" | "annulling";

/** §8.2-C.1 — P3: no attempt younger than this is ever decided on, whatever the setting. */
export const MIN_AGE_FLOOR_MINUTES = 10;
/** §8.1-G P6 — the first and the last absent scan are at least this far apart. */
export const MIN_ABSENT_GAP_MINUTES = 10;

/** §8.5-2 — `RECONCILE_MIN_AGE_MINUTES` when unset (the floor is applied by `clampMinutes`). */
export const DEFAULT_MIN_AGE_MINUTES = 15;

/**
 * `RECONCILE_MIN_AGE_MINUTES` as configured; unset or not a number → the
 * default. Shared by the reconciler (T6) and the queue (5.5) so a claim turns
 * ERROR in the queue exactly when the reconciler may start deciding on it.
 */
export function minAgeMinutesSetting(env: Readonly<Record<string, string | undefined>> = process.env): number {
  const raw = env.RECONCILE_MIN_AGE_MINUTES?.trim();
  const minAge = raw ? Number(raw) : DEFAULT_MIN_AGE_MINUTES;
  return Number.isFinite(minAge) ? minAge : DEFAULT_MIN_AGE_MINUTES;
}

/** Minutes setting → whole minutes, never below `floor` (the store passes the same value to SQL). */
export function clampMinutes(value: number, floor: number, what: string): number {
  if (!Number.isFinite(value)) throw new RangeError(`${what} inválido: ${value}`);
  return Math.max(floor, Math.ceil(value));
}

/**
 * `last_error` texts that record Siigo holding the document: the route's «la
 * factura SÍ existe», `InvoiceDetailUnreadableError`/`ReconciliationBudgetExhaustedError`
 * («sí existe»), the route's 409 («N facturas con la misma marca») and
 * `markAmbiguous` («Siigo tiene N facturas con la marca»). A later absent scan
 * contradicts what was seen: the scan is what is wrong, so it never counts.
 */
export const DOCUMENT_SEEN = /s[íi] existe|facturas con la (?:misma )?marca/i;

export interface DecisionClaim {
  status: ReconcilableStatus;
  /** The invoice an `annulling` claim voids (`closeAnnulmentClaim` needs it). */
  invoiceId: string | null;
  /** An `annulling` with a reason is a credit note the DIAN did not accept (T11): not ours. */
  lastError: string | null;
  attemptStartedAt: Date;
  /** §H 6.1 — false = the search window may miss the attempt; an absence proves nothing. */
  attemptStartReliable: boolean;
  /** Absent scans recorded before this one. */
  absentCount: number;
  firstAbsentAt: Date | null;
}

/** What one scan of Siigo said about the claim's document; `found` = the detail GET also succeeded. */
export type ClaimScan =
  | { kind: "invoice_found"; invoiceId: string }
  | { kind: "credit_note_found"; creditNoteId: string; creditNoteStatus: string | undefined }
  | { kind: "ambiguous"; count: number }
  /** Every page 2xx and valid, last page not full: the document is not there. */
  | { kind: "absent" }
  | { kind: "failed"; reason: "truncated" | "timeout" | "http" | "budget" | "claim_changed" };

export interface DecisionOptions {
  /** `RECONCILE_AUTO_RELEASE=on`. */
  autoRelease: boolean;
  minAgeMin: number;
  absentGapMin: number;
}

/** The store call 6.7 makes; `check` = only `reconcile_checked_at` moves. */
export type ClaimAction =
  | { kind: "close_invoice"; invoiceId: string }
  | { kind: "close_annulment"; creditNoteId: string; invoiceId: string; creditNoteStatus: string | undefined }
  | { kind: "mark_ambiguous"; count: number }
  | { kind: "record_absent" }
  | { kind: "release" }
  | { kind: "check" };

/**
 * `code` of `claim.reconcile` (§8.2-H). Beyond the table: `unreliable_start`
 * (§H 6.1, an absence that cannot count), `document_seen` (an absence after
 * Siigo was seen holding the document, `DOCUMENT_SEEN`) and `not_eligible` (a
 * claim the candidate query should never have returned).
 */
export type ReconcileCode =
  | "emitted"
  | "ambiguous"
  | "absent"
  | "released"
  | "absent_proven"
  | "annulled"
  | "annulment_unconfirmed"
  | "annulment_released"
  | "truncated"
  | "error"
  | "claim_changed"
  | "unreliable_start"
  | "document_seen"
  | "not_eligible";

export interface ClaimDecision {
  action: ClaimAction;
  code: ReconcileCode;
}

const MINUTE_MS = 60_000;

/**
 * Strictly older than `minAgeMin` whole minutes, like the lease's
 * `attempt_started_at < now() - minAge`. Shared with the queue (5.3) so the
 * queue never calls a claim orphaned that the reconciler still sees in flight.
 */
export function attemptOlderThan(attemptStartedAt: Date, now: Date, minAgeMin: number): boolean {
  return now.getTime() - attemptStartedAt.getTime() > minAgeMin * MINUTE_MS;
}

const CHECK: ClaimAction = { kind: "check" };
const FAILED_CODE = { truncated: "truncated", timeout: "error", http: "error", budget: "error", claim_changed: "claim_changed" } as const;

function decideAbsent(claim: DecisionClaim, now: Date, autoRelease: boolean, gapMin: number): ClaimDecision {
  if (!claim.attemptStartReliable) return { action: CHECK, code: "unreliable_start" };
  if (claim.lastError !== null && DOCUMENT_SEEN.test(claim.lastError)) return { action: CHECK, code: "document_seen" };
  const first = claim.firstAbsentAt;
  // Inclusive, like the store's `reconcile_first_absent_at <= now() - gap`.
  const proven = claim.absentCount >= 1 && first !== null && now.getTime() - first.getTime() >= gapMin * MINUTE_MS;
  if (!proven) return { action: { kind: "record_absent" }, code: "absent" };
  if (!autoRelease) return { action: { kind: "record_absent" }, code: "absent_proven" };
  return { action: { kind: "release" }, code: claim.status === "annulling" ? "annulment_released" : "released" };
}

/** §8.2-D for one claim and one scan, at `now`. */
export function decideClaim(claim: DecisionClaim, scan: ClaimScan, now: Date, options: DecisionOptions): ClaimDecision {
  const minAge = clampMinutes(options.minAgeMin, MIN_AGE_FLOOR_MINUTES, "Antigüedad mínima");
  const gap = clampMinutes(options.absentGapMin, MIN_ABSENT_GAP_MINUTES, "Separación entre ausencias");
  if (Number.isNaN(now.getTime())) throw new RangeError("Hora de la decisión inválida.");

  const annulling = claim.status === "annulling";
  const oldEnough = attemptOlderThan(claim.attemptStartedAt, now, minAge);
  const notOurs = annulling && (claim.lastError !== null || claim.invoiceId === null);
  if (notOurs || !oldEnough) return { action: CHECK, code: "not_eligible" };

  switch (scan.kind) {
    case "failed":
      return { action: CHECK, code: FAILED_CODE[scan.reason] };
    case "ambiguous":
      if (!Number.isInteger(scan.count) || scan.count < 2) throw new RangeError(`Ambigüedad con ${scan.count} coincidencias.`);
      return { action: { kind: "mark_ambiguous", count: scan.count }, code: "ambiguous" };
    case "absent":
      return decideAbsent(claim, now, options.autoRelease, gap);
    case "invoice_found":
      if (annulling) throw new TypeError("Un claim 'annulling' se reconcilia con su nota crédito, no con una factura.");
      return { action: { kind: "close_invoice", invoiceId: scan.invoiceId }, code: "emitted" };
    case "credit_note_found": {
      const invoiceId = claim.invoiceId;
      if (!annulling || invoiceId === null) throw new TypeError(`Un claim '${claim.status}' se reconcilia con su factura, no con una nota crédito.`);
      const { creditNoteId, creditNoteStatus } = scan;
      return {
        action: { kind: "close_annulment", creditNoteId, invoiceId, creditNoteStatus },
        code: creditNoteVoidsInvoice(creditNoteStatus) ? "annulled" : "annulment_unconfirmed",
      };
    }
  }
}
