import { describe, it, expect } from "vitest";
import { recoveredStampRequested } from "@/mappers/recoveredStamp";

describe("recoveredStampRequested (2026-12-17)", () => {
  it("a stamp in Siigo's read is proof the DIAN send was asked", () => {
    expect(recoveredStampRequested(true, "sandbox")).toBe(true);
    expect(recoveredStampRequested(true, null)).toBe(true);
  });
  it("without a stamp, the stored mode decides", () => {
    expect(recoveredStampRequested(false, "production")).toBe(true);
    expect(recoveredStampRequested(false, "sandbox")).toBe(false);
  });
  it("without a stamp and with an unknown mode it stays unknown", () => {
    expect(recoveredStampRequested(false, null)).toBeUndefined();
  });
});
