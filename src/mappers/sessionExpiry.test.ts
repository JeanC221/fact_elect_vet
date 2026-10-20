import { describe, expect, it } from "vitest";
import { formatSessionExpiry } from "./sessionExpiry";

// 2026-10-20 18:40 en Colombia (UTC-5) = 23:40 UTC.
const EXP = Date.UTC(2026, 9, 20, 23, 40) / 1000;

describe("formatSessionExpiry", () => {
  it("dice «hoy a las 18:40» si vence el mismo día (hora de Colombia)", () => {
    expect(formatSessionExpiry(EXP, new Date(Date.UTC(2026, 9, 20, 14, 0)))).toBe("hoy a las 18:40");
  });
  it("usa el día de Colombia, no el UTC (00:30 UTC del 21 sigue siendo el 20 allá)", () => {
    const exp = Date.UTC(2026, 9, 21, 0, 30) / 1000;
    expect(formatSessionExpiry(exp, new Date(Date.UTC(2026, 9, 20, 14, 0)))).toBe("hoy a las 19:30");
  });
  it("si vence otro día, da la fecha", () => {
    expect(formatSessionExpiry(EXP, new Date(Date.UTC(2026, 9, 19, 14, 0)))).toMatch(/^el 20 (de )?oct\.? a las 18:40$/);
  });
});
