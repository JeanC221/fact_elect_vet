import { getPool, type Queryable } from "@/services/db";
import { buildEmissionMarker } from "@/services/invoiceReconciliation";
import { clampMinutes, MIN_ABSENT_GAP_MINUTES, MIN_AGE_FLOOR_MINUTES, type ReconcilableStatus } from "@/mappers/claimReconciliation";

/**
 * Task 6.5 — the database side of the orphan-claim reconciliation
 * (`docs/AUDIT_REPORT.md` §8.2-B/C/D). No Siigo, no decisions: 6.6 decides,
 * 6.7 orchestrates; this module only hands out candidates and writes what was
 * decided, refusing to write when the claim is no longer the one that was read.
 *
 * - Identity of an attempt = (`status`, `idempotency_key`, `invoice_id`,
 *   `attempt_started_at`). `attempt_started_at` is carried as microseconds
 *   computed by Postgres: a `Date` keeps milliseconds, so a round trip through
 *   JS would never compare equal to the stored value.
 * - Every write opens a transaction, re-reads the row `FOR UPDATE` and returns
 *   `claim_changed` without writing when the identity moved (a re-claim, an
 *   annulment, an admin release, the route closing it late).
 * - Evidence that frees a claim (two complete absent scans ≥ 10 min apart, a
 *   reliable attempt start — §8.1-G P6, §H 6.1) is re-checked here against the
 *   locked row, with the database clock, on top of 6.6's decision.
 */

export type { ReconcilableStatus };

export interface ClaimIdentity {
  consultationId: string;
  status: ReconcilableStatus;
  idempotencyKey: string;
  invoiceId: string | null;
  /** `attempt_started_at` in µs since the epoch, as Postgres computed it. */
  attemptStartedUs: string;
}

export interface ReconcileCandidate {
  identity: ClaimIdentity;
  attemptStartedAt: Date;
  claimedAt: Date;
  /**
   * §H 6.1 — `attempt_started_at` really is this attempt's start (compared in
   * SQL at µs precision). False only for rows older than 6.5 whose start the
   * backfill could not know: a found document still closes them, an absence
   * never counts.
   */
  attemptStartReliable: boolean;
  lastError: string | null;
  absentCount: number;
  firstAbsentAt: Date | null;
}

/** §8.2-B — a leased claim is not leased again for this long. */
export const LEASE_MINUTES = 5;
/** §8.2-C.1 — claims per lease. */
export const MAX_LEASE = 10;

const ATTEMPT_US = (p: string) => `(extract(epoch FROM ${p}attempt_started_at) * 1000000)::bigint`;

/** `pending`/`unknown`, and `annulling` without a reason (with one it is T11, §8.2-D). */
export const CANDIDATE = (p: string) =>
  `(${p}status IN ('pending', 'unknown') OR (${p}status = 'annulling' AND ${p}last_error IS NULL))`;

/** §H 6.1: emission/re-claim set both columns to the same `now()`; an annulment sets only the start. */
export const RELIABLE_START = (p: string) =>
  `((${p}status IN ('pending', 'unknown') AND ${p}attempt_started_at >= ${p}claimed_at)` +
  ` OR (${p}status = 'annulling' AND ${p}attempt_started_at > ${p}claimed_at))`;

const ELIGIBLE = (p: string) =>
  `${CANDIDATE(p)}
       AND ${p}attempt_started_at < now() - $1::int * interval '1 minute'
       AND (${p}reconcile_checked_at IS NULL OR ${p}reconcile_checked_at < now() - interval '${LEASE_MINUTES} minutes')`;

interface CandidateRow {
  consultation_id: string;
  status: string;
  idempotency_key: string;
  invoice_id: string | null;
  attempt_started_at: Date | string;
  attempt_us: string;
  claimed_at: Date | string;
  last_error: string | null;
  reconcile_absent_count: number;
  reconcile_first_absent_at: Date | string | null;
  attempt_reliable: boolean;
}

const asDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

/**
 * §8.2-C.1 + §8.2-B — pick up to `limit` claims older than `minAgeMin` that no
 * one checked in the last 5 min, and stamp `reconcile_checked_at` on them in
 * the same statement. `SKIP LOCKED` + the repeated outer condition: two
 * concurrent passes (cron, queue, admin) never get the same claim.
 */
export async function leaseCandidates(minAgeMin: number, limit: number): Promise<ReconcileCandidate[]> {
  const age = clampMinutes(minAgeMin, MIN_AGE_FLOOR_MINUTES, "Antigüedad mínima");
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError(`Límite de candidatos inválido: ${limit}`);
  const result = await getPool().query<CandidateRow>(
    `UPDATE invoice_claims AS c
     SET reconcile_checked_at = now()
     FROM (
       SELECT consultation_id FROM invoice_claims
       WHERE ${ELIGIBLE("")}
       ORDER BY reconcile_checked_at ASC NULLS FIRST, attempt_started_at ASC
       LIMIT $2
       FOR UPDATE SKIP LOCKED
     ) AS picked
     WHERE c.consultation_id = picked.consultation_id
       AND ${ELIGIBLE("c.")}
     RETURNING c.consultation_id, c.status, c.idempotency_key, c.invoice_id, c.attempt_started_at,
       ${ATTEMPT_US("c.")}::text AS attempt_us, c.claimed_at, c.last_error,
       c.reconcile_absent_count, c.reconcile_first_absent_at, ${RELIABLE_START("c.")} AS attempt_reliable`,
    [age, Math.min(limit, MAX_LEASE)],
  );
  return result.rows.map((row) => ({
    identity: {
      consultationId: row.consultation_id,
      status: row.status as ReconcilableStatus,
      idempotencyKey: row.idempotency_key,
      invoiceId: row.invoice_id,
      attemptStartedUs: String(row.attempt_us),
    },
    attemptStartedAt: asDate(row.attempt_started_at),
    claimedAt: asDate(row.claimed_at),
    attemptStartReliable: row.attempt_reliable === true,
    lastError: row.last_error,
    absentCount: Number(row.reconcile_absent_count),
    firstAbsentAt: row.reconcile_first_absent_at === null ? null : asDate(row.reconcile_first_absent_at),
  }));
}

/** What the locked row says beyond its identity. */
export interface LockedClaim {
  absentCount: number;
  /** `reconcile_first_absent_at` is at least the requested gap old (database clock). */
  absentGapElapsed: boolean;
  attemptStartReliable: boolean;
  lastError: string | null;
  /**
   * Task 8.11 — `attempt_by` of the locked attempt: whoever started it (the
   * emission's owner on `pending`/`unknown`, the annulment's on `annulling`),
   * `null` for a shared login or the system. The rows a close writes carry it.
   */
  attemptBy: string | null;
}

interface LockedRow {
  status: string;
  idempotency_key: string;
  invoice_id: string | null;
  attempt_us: string;
  last_error: string | null;
  reconcile_absent_count: number;
  absent_gap_elapsed: boolean | null;
  attempt_reliable: boolean;
  attempt_by: string | null;
}

/**
 * Lock the claim row (inside the caller's transaction) and return it only if
 * it is still the attempt `identity` names; `null` = `claim_changed`. Exported
 * for 6.7, which closes a found credit note with `closeAnnulmentClaim` in the
 * same transaction as its history rows.
 */
export async function lockClaimIdentity(
  client: Queryable,
  identity: ClaimIdentity,
  absentGapMin = MIN_ABSENT_GAP_MINUTES,
): Promise<LockedClaim | null> {
  const gap = clampMinutes(absentGapMin, MIN_ABSENT_GAP_MINUTES, "Separación entre ausencias");
  const result = await client.query<LockedRow>(
    `SELECT status, idempotency_key, invoice_id, ${ATTEMPT_US("")}::text AS attempt_us, last_error,
       reconcile_absent_count, reconcile_first_absent_at <= now() - $2::int * interval '1 minute' AS absent_gap_elapsed,
       ${RELIABLE_START("")} AS attempt_reliable, attempt_by
     FROM invoice_claims WHERE consultation_id = $1 FOR UPDATE`,
    [identity.consultationId, gap],
  );
  const row = result.rows[0];
  if (!row) return null;
  const same =
    row.status === identity.status &&
    row.idempotency_key === identity.idempotencyKey &&
    row.invoice_id === identity.invoiceId &&
    String(row.attempt_us) === identity.attemptStartedUs &&
    // An `annulling` that gained a reason is a credit note the DIAN did not accept (T11), no longer a candidate.
    (row.status !== "annulling" || row.last_error === null);
  if (!same) return null;
  return {
    absentCount: Number(row.reconcile_absent_count),
    absentGapElapsed: row.absent_gap_elapsed === true,
    attemptStartReliable: row.attempt_reliable === true,
    lastError: row.last_error,
    attemptBy: row.attempt_by ?? null,
  };
}

/**
 * WHERE of every write: the same identity again, so a write is atomic with its
 * check even when a caller hands `closeFoundInvoice` a client that is not
 * inside a transaction (the `FOR UPDATE` lock would then end with its statement).
 */
const IDENTITY_WHERE = `consultation_id = $1 AND status = $2 AND idempotency_key = $3
       AND invoice_id IS NOT DISTINCT FROM $4 AND ${ATTEMPT_US("")} = $5::bigint
       AND (status <> 'annulling' OR last_error IS NULL)`;

const identityParams = (i: ClaimIdentity): unknown[] => [i.consultationId, i.status, i.idempotencyKey, i.invoiceId, i.attemptStartedUs];

const RESET_EVIDENCE = "reconcile_checked_at = NULL, reconcile_absent_count = 0, reconcile_first_absent_at = NULL";
const END_STREAK = "reconcile_checked_at = now(), reconcile_absent_count = 0, reconcile_first_absent_at = NULL";

type ClaimChanged = { outcome: "claim_changed" };
const CHANGED: ClaimChanged = { outcome: "claim_changed" };

/** BEGIN → `fn` → COMMIT; ROLLBACK and rethrow on failure. Exported for 6.7 (found document + history row in one transaction). */
export async function inTransaction<T>(fn: (client: Queryable) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    throw err;
  } finally {
    client.release(broken || undefined);
  }
}

function requireStatus(identity: ClaimIdentity, allowed: readonly ReconcilableStatus[], op: string): void {
  if (!allowed.includes(identity.status)) {
    throw new Error(`${op} no aplica a un claim '${identity.status}' (${identity.consultationId}).`);
  }
}

const EMISSION: readonly ReconcilableStatus[] = ["pending", "unknown"];

/** Only the check time moves; false = the row is no longer this attempt. */
async function touch(client: Queryable, identity: ClaimIdentity): Promise<boolean> {
  const updated = await client.query(`UPDATE invoice_claims SET reconcile_checked_at = now() WHERE ${IDENTITY_WHERE}`, identityParams(identity));
  return Boolean(updated.rowCount);
}

/** §8.2-D «cualquiera / sin decisión»: only the check time moves. */
export async function recordCheck(identity: ClaimIdentity): Promise<{ outcome: "ok" } | ClaimChanged> {
  return inTransaction(async (client) => {
    if (!(await lockClaimIdentity(client, identity))) return CHANGED;
    return (await touch(client, identity)) ? { outcome: "ok" } : CHANGED;
  });
}

export type AbsentOutcome = { outcome: "ok"; absentCount: number; firstAbsentAt: Date } | { outcome: "unreliable_start" } | ClaimChanged;

/** One more absent scan on a locked row; refused when the start is not reliable (its window may miss the attempt, §H 6.1). */
async function writeAbsent(client: Queryable, identity: ClaimIdentity, locked: LockedClaim): Promise<AbsentOutcome> {
  if (!locked.attemptStartReliable) {
    return (await touch(client, identity)) ? { outcome: "unreliable_start" } : CHANGED;
  }
  const updated = await client.query<{ reconcile_absent_count: number; reconcile_first_absent_at: Date | string }>(
    `UPDATE invoice_claims
     SET reconcile_checked_at = now(),
         reconcile_absent_count = LEAST(reconcile_absent_count + 1, 32767),
         reconcile_first_absent_at = COALESCE(reconcile_first_absent_at, now())
     WHERE ${IDENTITY_WHERE}
     RETURNING reconcile_absent_count, reconcile_first_absent_at`,
    identityParams(identity),
  );
  const row = updated.rows[0];
  if (!row) return CHANGED;
  return { outcome: "ok", absentCount: Number(row.reconcile_absent_count), firstAbsentAt: asDate(row.reconcile_first_absent_at) };
}

/**
 * §8.2-D «0, completo» with auto-release off: one more complete scan without
 * the document. `unreliable_start` = only the check time moved.
 */
export async function recordAbsent(identity: ClaimIdentity): Promise<AbsentOutcome> {
  return inTransaction(async (client) => {
    const locked = await lockClaimIdentity(client, identity);
    return locked ? writeAbsent(client, identity, locked) : CHANGED;
  });
}

/**
 * §8.2-D «1 coincidencia + detalle OK» — `pending`/`unknown` → `emitted` on the
 * document Siigo holds, inside the CALLER's transaction (6.7 inserts the
 * history row in the same one). Never `markClaimEmitted`: it has no guard (§H 4.2).
 * Task 8.11 — `attemptBy` is the closed attempt's `attempt_by`, read by the
 * same guarded `UPDATE` (`RETURNING`): the history row's `emitted_by`.
 */
export async function closeFoundInvoice(
  client: Queryable,
  identity: ClaimIdentity,
  invoiceId: string,
): Promise<{ outcome: "ok"; attemptBy: string | null } | ClaimChanged> {
  requireStatus(identity, EMISSION, "closeFoundInvoice");
  if (!invoiceId.trim()) throw new Error(`closeFoundInvoice sin id de factura (${identity.consultationId}).`);
  if (!(await lockClaimIdentity(client, identity))) return CHANGED;
  const updated = await client.query<{ attempt_by: string | null }>(
    `UPDATE invoice_claims
     SET status = 'emitted', invoice_id = $6, resolved_at = now(), last_error = NULL, ${RESET_EVIDENCE}
     WHERE ${IDENTITY_WHERE}
     RETURNING attempt_by`,
    [...identityParams(identity), invoiceId],
  );
  const row = updated.rows[0];
  return row ? { outcome: "ok", attemptBy: row.attempt_by ?? null } : CHANGED;
}

export interface ReleaseOptions {
  /** §8.1-G P6, at least `MIN_ABSENT_GAP_MINUTES`. */
  absentGapMin: number;
}

export type ReleaseOutcome = { outcome: "released" } | { outcome: "not_proven"; absentCount: number; firstAbsentAt: Date } | Exclude<AbsentOutcome, { outcome: "ok" }>;

/**
 * P6 + §H 6.1, with THIS scan as the latest absence: an earlier absent scan
 * exists and the first one is at least `gap` old, so two complete absent
 * scans are at least `gap` apart.
 */
const PROOF_WHERE = `reconcile_absent_count >= 1 AND reconcile_first_absent_at <= now() - $6::int * interval '1 minute' AND ${RELIABLE_START("")}`;

/**
 * Shared by both releases: called right AFTER a complete absent scan, in place
 * of `recordAbsent`. Proven → `release` runs; otherwise this scan is recorded
 * as one more absence and nothing else changes.
 */
async function releaseOrRecordAbsent(identity: ClaimIdentity, options: ReleaseOptions, release: string): Promise<ReleaseOutcome> {
  const gap = clampMinutes(options.absentGapMin, MIN_ABSENT_GAP_MINUTES, "Separación entre ausencias");
  return inTransaction(async (client) => {
    const locked = await lockClaimIdentity(client, identity, gap);
    if (!locked) return CHANGED;
    if (locked.attemptStartReliable && locked.absentCount >= 1 && locked.absentGapElapsed) {
      const released = await client.query(`${release} WHERE ${IDENTITY_WHERE} AND ${PROOF_WHERE}`, [...identityParams(identity), gap]);
      if (released.rowCount) return { outcome: "released" };
    }
    const absent = await writeAbsent(client, identity, locked);
    return absent.outcome === "ok" ? { ...absent, outcome: "not_proven" } : absent;
  });
}

/**
 * §8.2-D «0, completo, ≥ 2.ª vez y ≥ 10 min» with auto-release on — the
 * `pending`/`unknown` claim is deleted, so the consultation is billable again
 * (with a NEW marker and Idempotency-Key).
 */
export async function releaseIfProven(identity: ClaimIdentity, options: ReleaseOptions): Promise<ReleaseOutcome> {
  requireStatus(identity, EMISSION, "releaseIfProven");
  return releaseOrRecordAbsent(identity, options, "DELETE FROM invoice_claims");
}

/**
 * §8.2-D «`annulling` sin motivo, 0 probado» with auto-release on — back to
 * `emitted`: no credit note exists, the invoice is still alive (same end
 * state as `releaseAnnulmentClaim` after a 4xx, `attempt_by` cleared included:
 * the annulment overwrote the emission's owner, and an `emitted` claim never
 * names someone who did not emit the invoice — task 8.11).
 */
export async function releaseAnnulmentIfProven(identity: ClaimIdentity, options: ReleaseOptions): Promise<ReleaseOutcome> {
  requireStatus(identity, ["annulling"], "releaseAnnulmentIfProven");
  return releaseOrRecordAbsent(
    identity,
    options,
    `UPDATE invoice_claims SET status = 'emitted', resolved_at = now(), last_error = NULL, attempt_by = NULL, ${RESET_EVIDENCE}`,
  );
}

export const AMBIGUOUS_PREFIX = "Siigo tiene ";

/**
 * M.3 — «the reconciler proved this attempt's document is absent from Siigo», as SQL over an
 * `invoice_claims` row aliased by `p` (`p` ends in "."): candidate, ≥ 2 absent scans, reliable start, and
 * the consultation's LATEST `claim.reconcile` event is `absent_proven` and not older than the attempt (a
 * re-claim starts a new one). Used by the admin unblock (`releaseClaimAsAdmin`, Q1 of §16.6); it is the same
 * rule as `absent_proven` in `listReconcileState` (`claimReconcileStatus.ts`, what the panel shows) — keep
 * them in step. A missing event (best-effort audit) reads as «not proven» — the safe direction.
 */
export const ABSENT_PROVEN = (p: string) =>
  `(${CANDIDATE(p)}
    AND ${p}reconcile_absent_count >= 2
    AND ${RELIABLE_START(p)}
    AND COALESCE((SELECT e.code = 'absent_proven' AND e.occurred_at >= ${p}attempt_started_at
                  FROM audit_events e
                  WHERE e.event = 'claim.reconcile' AND e.consultation_id = ${p}consultation_id
                  ORDER BY e.id DESC LIMIT 1), false))`;
const ORIGINAL_ERROR = " Error original: ";

/**
 * `last_error` of an emission Siigo holds more than one document for (never
 * picks one). The route's own diagnosis, when there was one, is kept after it.
 */
export function ambiguousEmissionMessage(count: number, idempotencyKey: string, previousError: string | null = null): string {
  const original = previousError?.startsWith(AMBIGUOUS_PREFIX)
    ? (previousError.split(ORIGINAL_ERROR)[1] ?? null)
    : previousError;
  return (
    `${AMBIGUOUS_PREFIX}${count} facturas con la marca ${buildEmissionMarker(idempotencyKey)}; no se eligió ninguna. ` +
    "Anule la sobrante en Siigo Nube y luego libere este bloqueo desde el panel." +
    (original ? `${ORIGINAL_ERROR}${original}` : "")
  ).slice(0, 500);
}

/**
 * §8.2-D «> 1» — `pending`/`unknown` → `unknown` with the reason (the first
 * `resolved_at` is kept); `annulling` keeps its state (a reason there would
 * read as a credit note the DIAN did not accept, 4.9). Either way the absent
 * streak ends: something was found.
 */
export async function markAmbiguous(identity: ClaimIdentity, count: number): Promise<{ outcome: "ok" } | ClaimChanged> {
  if (!Number.isInteger(count) || count < 2) throw new RangeError(`markAmbiguous exige ≥ 2 coincidencias, recibió ${count}.`);
  return inTransaction(async (client) => {
    const locked = await lockClaimIdentity(client, identity);
    if (!locked) return CHANGED;
    const updated =
      identity.status === "annulling"
        ? await client.query(`UPDATE invoice_claims SET ${END_STREAK} WHERE ${IDENTITY_WHERE}`, identityParams(identity))
        : await client.query(
            `UPDATE invoice_claims
             SET status = 'unknown', resolved_at = COALESCE(resolved_at, now()), last_error = $6, ${END_STREAK}
             WHERE ${IDENTITY_WHERE}`,
            [...identityParams(identity), ambiguousEmissionMessage(count, identity.idempotencyKey, locked.lastError)],
          );
    return updated.rowCount ? { outcome: "ok" } : CHANGED;
  });
}
