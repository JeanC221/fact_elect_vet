import { describe, expect, it } from "vitest";
import { HISTORY_REPAIR_OUTCOMES, historyRepairNeedsReview } from "@/mappers/historyRepairOutcome";
import { HISTORY_REPAIR_REFUSALS } from "@/mappers/auditEvent";

describe("HISTORY_REPAIR_OUTCOMES", () => {
  it("a row written or found is ok and needs nobody; a refusal is blocked", () => {
    for (const [outcome, row] of Object.entries(HISTORY_REPAIR_OUTCOMES)) {
      expect(row.audit.outcome === "ok").toBe(outcome === "repaired" || outcome === "already_present");
      if (row.audit.outcome === "ok") expect(row.needsReview).toBe(false);
    }
  });

  it("refusal codes are the admin route's (`HISTORY_REPAIR_REFUSALS`)", () => {
    for (const row of Object.values(HISTORY_REPAIR_OUTCOMES)) {
      if (row.audit.outcome === "blocked") expect(Object.keys(HISTORY_REPAIR_REFUSALS)).toContain(row.audit.code);
    }
  });
});

describe("historyRepairNeedsReview", () => {
  it("follows the table; error, unknown and prototype names need a look", () => {
    expect(historyRepairNeedsReview("repaired")).toBe(false);
    expect(historyRepairNeedsReview("claim_changed")).toBe(false);
    expect(historyRepairNeedsReview("mismatch")).toBe(true);
    expect(historyRepairNeedsReview("error")).toBe(true);
    expect(historyRepairNeedsReview("something_new")).toBe(true);
    expect(historyRepairNeedsReview("toString")).toBe(true);
  });
});
