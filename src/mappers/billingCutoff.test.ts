import { describe, it, expect } from "vitest";
import { classifyFinalizedAt, parseFinalizedAt, rowCutoffClass } from "./billingCutoff";

// Cutoff at 08:00 COT = 13:00 UTC.
const CUTOFF = new Date("2026-10-21T13:00:00Z");

describe("parseFinalizedAt — Provet's invoice_date → UTC ISO", () => {
  it("the measured shape (#16471, EVIDENCIA §2.15)", () => {
    expect(parseFinalizedAt("2026-10-20T15:43:38-05:00")).toBe("2026-10-20T20:43:38.000Z");
  });

  it("fractional seconds, Z, compact offset and surrounding blanks", () => {
    expect(parseFinalizedAt("2026-10-20T15:43:38.123456-05:00")).toBe("2026-10-20T20:43:38.123Z");
    expect(parseFinalizedAt("2026-10-20T20:43:38Z")).toBe("2026-10-20T20:43:38.000Z");
    expect(parseFinalizedAt("2026-10-20T15:43:38-0500")).toBe("2026-10-20T20:43:38.000Z");
    expect(parseFinalizedAt(" 2026-10-20T15:43:38-05:00 ")).toBe("2026-10-20T20:43:38.000Z");
  });

  it.each([
    ["absent", undefined],
    ["null", null],
    ["blank", "  "],
    ["date only", "2026-10-20"],
    ["no offset (would be read as UTC on Vercel)", "2026-10-20T15:43:38"],
    ["impossible date", "2026-02-30T10:00:00-05:00"],
    ["garbage", "ayer"],
    ["a number", 1792529018000],
  ])("%s → null", (_label, raw) => {
    expect(parseFinalizedAt(raw)).toBeNull();
  });
});

describe("classifyFinalizedAt — before / after / unknown", () => {
  it("one second before the cutoff → before", () => {
    expect(classifyFinalizedAt("2026-10-21T07:59:59-05:00", CUTOFF)).toBe("before");
  });

  it("exactly at the cutoff → after (inclusive)", () => {
    expect(classifyFinalizedAt("2026-10-21T08:00:00-05:00", CUTOFF)).toBe("after");
    expect(classifyFinalizedAt("2026-10-21T08:00:00.000-05:00", CUTOFF)).toBe("after");
  });

  it("one millisecond before the cutoff is still before", () => {
    expect(classifyFinalizedAt("2026-10-21T07:59:59.999-05:00", CUTOFF)).toBe("before");
  });

  it("F-15 (zod 4) — the same grammar as before: compact offset and minute precision read; calendar and offset still enforced", () => {
    expect(parseFinalizedAt("2026-10-20T15:43-0500")).toBe("2026-10-20T20:43:00.000Z");
    expect(parseFinalizedAt("2024-02-29T10:00:00Z")).toBe("2024-02-29T10:00:00.000Z");
    for (const bad of ["2026-02-29T10:00:00Z", "2026-10-20T15:43:38+00", "2026-10-20T15:43:38", "2026-10-20 15:43:38Z", "2026-10-20T24:00:00Z"]) {
      expect(parseFinalizedAt(bad), bad).toBeNull();
    }
  });

  it("the minute boundary: 07:59 before, 08:00 and 08:01 after", () => {
    expect(classifyFinalizedAt("2026-10-21T07:59-05:00", CUTOFF)).toBe("before");
    expect(classifyFinalizedAt("2026-10-21T08:00-05:00", CUTOFF)).toBe("after");
    expect(classifyFinalizedAt("2026-10-21T08:01-05:00", CUTOFF)).toBe("after");
  });

  it("COT vs UTC: the same wall clock in different zones is not the same instant", () => {
    // 08:30 UTC = 03:30 COT: before an 08:00 COT cutoff, although «08:30» > «08:00».
    expect(classifyFinalizedAt("2026-10-21T08:30:00Z", CUTOFF)).toBe("before");
    // 13:00 UTC is exactly 08:00 COT.
    expect(classifyFinalizedAt("2026-10-21T13:00:00Z", CUTOFF)).toBe("after");
    // Late evening COT is already the next day in UTC: still compared as one instant.
    const nightCutoff = new Date("2026-10-21T23:30:00-05:00");
    expect(classifyFinalizedAt("2026-10-22T04:29:59Z", nightCutoff)).toBe("before");
    expect(classifyFinalizedAt("2026-10-22T04:30:00Z", nightCutoff)).toBe("after");
  });

  it("a normalized value from the row (UTC ISO) classifies the same", () => {
    expect(classifyFinalizedAt("2026-10-21T12:59:59.000Z", CUTOFF)).toBe("before");
  });

  it.each([null, undefined, "", "2026-10-21", "2026-10-21T09:00:00"])("unusable %s → unknown", (raw) => {
    expect(classifyFinalizedAt(raw, CUTOFF)).toBe("unknown");
  });

  it("an invalid cutoff throws instead of classifying", () => {
    expect(() => classifyFinalizedAt("2026-10-21T09:00:00-05:00", new Date("x"))).toThrow(RangeError);
  });
});

describe("rowCutoffClass — which rows the rule applies to", () => {
  const closed = (finalizedAt?: string | null) => ({ provetStatus: "closed" as const, finalizedAt });

  it("no cutoff saved → null (Pruebas: everything as today)", () => {
    expect(rowCutoffClass(closed("2020-01-01T00:00:00Z"), null)).toBeNull();
    expect(rowCutoffClass(closed(null), null)).toBeNull();
  });

  it("Draft/Open/Voided (provetStatus pending) → null, whatever invoice_date says", () => {
    expect(rowCutoffClass({ provetStatus: "pending", finalizedAt: "2020-01-01T00:00:00Z" }, CUTOFF)).toBeNull();
    expect(rowCutoffClass({ provetStatus: "pending", finalizedAt: null }, CUTOFF)).toBeNull();
  });

  it("Finalized rows are classified", () => {
    expect(rowCutoffClass(closed("2026-10-21T12:00:00.000Z"), CUTOFF)).toBe("before");
    expect(rowCutoffClass(closed("2026-10-21T13:00:00.000Z"), CUTOFF)).toBe("after");
    expect(rowCutoffClass(closed(null), CUTOFF)).toBe("unknown");
  });

  it("a Finalized row cached before F.2 (no field) → unknown", () => {
    expect(rowCutoffClass({ provetStatus: "closed" }, CUTOFF)).toBe("unknown");
  });
});
