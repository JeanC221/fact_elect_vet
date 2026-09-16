import { describe, it, expect } from "vitest";
import { parseAnnulmentDetectorResponse, formatDetectedAge } from "./annulmentDetectorAdmin";

const candidate = {
  consultationId: "8",
  localInvoiceId: "SIIGO-500",
  provetCreditNoteId: "NC-1",
  detectedAt: "2026-09-16T10:00:00.000Z",
};

describe("parseAnnulmentDetectorResponse", () => {
  it("returns candidates + syncWindowDays from a well-formed response", () => {
    const parsed = parseAnnulmentDetectorResponse({
      candidates: [candidate],
      count: 1,
      meta: { syncWindowDays: 30 },
    });
    expect(parsed?.candidates).toHaveLength(1);
    expect(parsed?.candidates[0].consultationId).toBe("8");
    expect(parsed?.syncWindowDays).toBe(30);
  });

  it("returns an EMPTY ARRAY for a valid response with no candidates — nothing unreconciled", () => {
    const parsed = parseAnnulmentDetectorResponse({ candidates: [], count: 0, meta: { syncWindowDays: 30 } });
    expect(parsed?.candidates).toEqual([]);
  });

  it("returns NULL — not an empty array — when the response is unreadable, so the panel can't show a false all-clear", () => {
    expect(parseAnnulmentDetectorResponse({ error: { code: "default", message: "boom" } })).toBeNull();
    expect(parseAnnulmentDetectorResponse(null)).toBeNull();
    expect(parseAnnulmentDetectorResponse({ candidates: [candidate], count: 1 })).toBeNull(); // missing meta
  });

  it("accepts a null detectedAt on a candidate", () => {
    const parsed = parseAnnulmentDetectorResponse({
      candidates: [{ ...candidate, detectedAt: null }],
      count: 1,
      meta: { syncWindowDays: 30 },
    });
    expect(parsed?.candidates[0].detectedAt).toBeNull();
  });
});

describe("formatDetectedAge", () => {
  it("returns 'fecha desconocida' when detectedAt is null", () => {
    expect(formatDetectedAge(null)).toBe("fecha desconocida");
  });

  it("formats a recent timestamp in minutes, delegating to formatClaimAge", () => {
    const now = new Date("2026-09-16T10:05:00.000Z");
    expect(formatDetectedAge("2026-09-16T10:00:00.000Z", now)).toBe("hace 5 min");
  });
});
