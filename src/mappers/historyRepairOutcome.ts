import type { RepairOutcome } from "@/services/invoiceHistoryRepair";

/**
 * One table per 4.7 repair outcome, shared by the reconciliation pass (6.12,
 * its `history.repair` audit) and the settings panel (what it calls «sin
 * reparar»). Pure: the type-only import pulls in no database pool.
 *
 * - `audit`/`code`: `history.repair` as the admin route records it
 *   (`describeHistoryRepair`): `ok` for a row written or found, `blocked` for a
 *   refusal that wrote nothing, with the route's own code.
 * - `needsReview`: whether an admin has to look. `claim_changed` is a refusal
 *   but needs nobody: the claim moved under the repair on purpose (4.7) and the
 *   next pass retries it.
 *
 * The `Record` makes `tsc` fail when `RepairOutcome` gains an outcome.
 */
export const HISTORY_REPAIR_OUTCOMES: Record<
  RepairOutcome["outcome"],
  { audit: "ok" | "blocked"; code: string; needsReview: boolean }
> = {
  repaired: { audit: "ok", code: "repaired", needsReview: false },
  already_present: { audit: "ok", code: "already_present", needsReview: false },
  not_found: { audit: "blocked", code: "history_repair_not_found", needsReview: true },
  not_repairable: { audit: "blocked", code: "history_repair_not_repairable", needsReview: true },
  mismatch: { audit: "blocked", code: "history_repair_mismatch", needsReview: true },
  claim_changed: { audit: "blocked", code: "history_repair_claim_changed", needsReview: false },
};

/** As the panel reads the wire: anything not in the table (`error`, a future outcome) needs a look. */
export function historyRepairNeedsReview(outcome: string): boolean {
  return Object.hasOwn(HISTORY_REPAIR_OUTCOMES, outcome)
    ? HISTORY_REPAIR_OUTCOMES[outcome as RepairOutcome["outcome"]].needsReview
    : true;
}
