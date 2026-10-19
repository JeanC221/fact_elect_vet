/**
 * SQL predicates over an `invoice_claims` row, shared by the reconciler (`claimReconciliationStore.ts`), the
 * admin panel (`claimReconcileStatus.ts`) and the admin unblock (`invoiceClaims.ts`). A leaf module on purpose
 * (no imports): `invoiceClaims` → `claimReconciliationStore` → `mappers/claimReconciliation` → `invoiceClaims`
 * is a cycle, and predicates read at module load must not depend on it (M.3 review).
 *
 * `p` is the row's alias prefix ending in "." (or "" for an unaliased single-table statement).
 */

/** `pending`/`unknown`, and `annulling` without a reason (with one it is T11, §8.2-D). */
export const CANDIDATE = (p: string) =>
  `(${p}status IN ('pending', 'unknown') OR (${p}status = 'annulling' AND ${p}last_error IS NULL))`;

/** §H 6.1: emission/re-claim set both columns to the same `now()`; an annulment sets only the start. */
export const RELIABLE_START = (p: string) =>
  `((${p}status IN ('pending', 'unknown') AND ${p}attempt_started_at >= ${p}claimed_at)` +
  ` OR (${p}status = 'annulling' AND ${p}attempt_started_at > ${p}claimed_at))`;

/**
 * «The reconciler proved this attempt's document absent from Siigo» (task 6.11): candidate, ≥ 2 absent scans,
 * reliable start, and the consultation's LATEST `claim.reconcile` event is `absent_proven` and not older than
 * the attempt (a re-claim starts a new one). «Proven» is not derivable from the counters alone (the last absent
 * scan's time is not stored), so it is the pass's own verdict. A missing event (best-effort audit) reads as
 * «not proven» — the safe direction. `p` must be a real alias ("c."): the subquery would otherwise resolve
 * `consultation_id` against `audit_events`.
 */
export const ABSENT_PROVEN = (p: string) =>
  `(${CANDIDATE(p)}
    AND ${p}reconcile_absent_count >= 2
    AND ${RELIABLE_START(p)}
    AND COALESCE((SELECT e.code = 'absent_proven' AND e.occurred_at >= ${p}attempt_started_at
                  FROM audit_events e
                  WHERE e.event = 'claim.reconcile' AND e.consultation_id = ${p}consultation_id
                  ORDER BY e.id DESC LIMIT 1), false))`;

/**
 * `last_error` of an emission Siigo holds several documents for — the route's 409
 * («La verificación encontró N facturas con la misma marca…») and `markAmbiguous` («Siigo tiene N facturas con
 * la marca…»). Same pattern as the reconciler's `KNOWN_AMBIGUOUS` (`claimReconciler.ts`), as SQL.
 */
export const AMBIGUOUS_LAST_ERROR = (p: string) => `${p}last_error ~* 'facturas con la (misma )?marca'`;
