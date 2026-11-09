import { describe, expect, it } from "vitest";
import { initialDianRecord, stampReadOf, type DianDocumentKind, type DianStampRead } from "./dianIdentifier";
import { decideDianTransition } from "./dianStatus";

/**
 * Audit 2026-11-04 (F-13) — `.claude/CLAUDE.md` «Tolerance contract»: a
 * transform that filled `cufe: ""` let a DIAN-accepted document be recorded
 * without its identifier (and, once `Accepted`, the DIAN refresher never
 * re-reads it), and the credit-note transform discarded the CUDE. What a POST
 * answer may record is now the refresher's own rule from `Draft`.
 */
const KINDS: DianDocumentKind[] = ["invoice", "credit_note", "partial_credit_note"];
const STAMPS: DianStampRead[] = [
  "absent",
  { statusRaw: null, cufe: null, cude: null },
  { statusRaw: "Draft", cufe: null, cude: null },
  { statusRaw: "Accepted", cufe: "CUFE-1", cude: null },
  { statusRaw: "Accepted", cufe: null, cude: "CUDE-1" },
  { statusRaw: "Accepted", cufe: "CUFE-1", cude: "CUDE-1" },
  { statusRaw: "Accepted", cufe: "  ", cude: null },
  { statusRaw: "Accepted", cufe: null, cude: null },
  { statusRaw: "Rejected", cufe: null, cude: null },
  { statusRaw: "EnProceso", cufe: "CUFE-1", cude: null },
  { statusRaw: "Annulled", cufe: "CUFE-1", cude: null },
];

describe("initialDianRecord (F-13)", () => {
  it.each(KINDS.flatMap((k) => STAMPS.map((s) => [k, s] as const)))("%s · %j ≡ decideDianTransition from Draft (one rule)", (kind, stamp) => {
    const d = decideDianTransition({ current: "Draft", kind, stamp });
    const expected =
      d.write === "accepted" ? { status: "Accepted", identifier: d.cufe } : d.write === "rejected" ? { status: "Rejected", identifier: "" } : { status: "Draft", identifier: "" };
    expect(initialDianRecord(kind, stamp)).toEqual(expected);
  });

  it("an invoice Accepted WITHOUT its CUFE is not recorded as Accepted (the refresher must re-read it)", () => {
    expect(initialDianRecord("invoice", { statusRaw: "Accepted", cufe: null, cude: null })).toEqual({ status: "Draft", identifier: "" });
  });

  it("a credit note's identifier is its CUDE (CUFE only if Siigo names it so)", () => {
    expect(initialDianRecord("credit_note", { statusRaw: "Accepted", cufe: "CUFE-X", cude: "CUDE-1" })).toEqual({ status: "Accepted", identifier: "CUDE-1" });
    expect(initialDianRecord("credit_note", { statusRaw: "Accepted", cufe: "CUFE-X", cude: null })).toEqual({ status: "Accepted", identifier: "CUFE-X" });
  });
});

describe("stampReadOf (F-13)", () => {
  it("no stamp block is absent; fields Siigo did not send are null", () => {
    expect(stampReadOf(undefined)).toBe("absent");
    expect(stampReadOf(null)).toBe("absent");
    expect(stampReadOf({ status: "Accepted" })).toEqual({ statusRaw: "Accepted", cufe: null, cude: null });
  });
});
