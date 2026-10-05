import type { RepairOutcome } from "@/services/invoiceHistoryRepair";

/**
 * One table per 4.7 repair outcome, shared by the admin repair route (its error
 * codes), the reconciliation pass (6.12, its `history.repair` audit and backoff)
 * and the settings panel (what it calls «sin reparar»). Pure: the type-only
 * import pulls in no database pool.
 *
 * - `audit`: `history.repair` as the admin route records it
 *   (`describeHistoryRepair`): `ok` for a row written or found, `blocked` for a
 *   refusal that wrote nothing, with the route's own code.
 * - `needsReview`: the refusal repeats on every attempt until someone looks
 *   (wrong document, no confirming claim). It is what the panel reports and
 *   what the pass backs off from. `claim_changed` is a refusal that needs
 *   nobody: the claim moved under the repair on purpose (4.7) and the next pass
 *   retries it.
 *
 * The `Record` makes `tsc` fail when `RepairOutcome` gains an outcome.
 */
export const HISTORY_REPAIR_OUTCOMES: Record<
  RepairOutcome["outcome"],
  { audit: { outcome: "ok" | "blocked"; code: string }; needsReview: boolean }
> = {
  repaired: { audit: { outcome: "ok", code: "repaired" }, needsReview: false },
  already_present: { audit: { outcome: "ok", code: "already_present" }, needsReview: false },
  not_found: { audit: { outcome: "blocked", code: "history_repair_not_found" }, needsReview: true },
  not_repairable: { audit: { outcome: "blocked", code: "history_repair_not_repairable" }, needsReview: true },
  mismatch: { audit: { outcome: "blocked", code: "history_repair_mismatch" }, needsReview: true },
  claim_changed: { audit: { outcome: "blocked", code: "history_repair_claim_changed" }, needsReview: false },
};

/** As the panel reads the wire: anything not in the table (`error`, a future outcome) needs a look. */
export function historyRepairNeedsReview(outcome: string): boolean {
  return Object.prototype.hasOwnProperty.call(HISTORY_REPAIR_OUTCOMES, outcome)
    ? HISTORY_REPAIR_OUTCOMES[outcome as RepairOutcome["outcome"]].needsReview
    : true;
}
