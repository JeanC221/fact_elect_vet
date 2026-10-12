import { describe, expect, it } from "vitest";
import { siigoLineTotal } from "./siigoRounding";

describe("siigoLineTotal — documented Siigo formula", () => {
  it("matches the official example (10 × 100 − 50, 19 %)", () => {
    expect(siigoLineTotal(10, 100, 50, 19)).toEqual({ base: 950, iva: 180.5, total: 1130.5 });
  });

  it("clean case: taxed_price 119 at 19 % ⇒ 100 + 19 = 119", () => {
    expect(siigoLineTotal(1, 119 / 1.19, 0, 19)).toEqual({ base: 100, iva: 19, total: 119 });
  });

  it("35.000 at 19 % (net rounded to 2) ⇒ 34.999,99, one cent short (B8)", () => {
    expect(siigoLineTotal(1, 29411.76, 0, 19)).toEqual({ base: 29411.76, iva: 5588.23, total: 34999.99 });
  });

  it("35.000 at 19 % with the 6-decimal net (29.411,764706) rounds the base to the same cents", () => {
    expect(siigoLineTotal(1, 35000 / 1.19, 0, 19)).toEqual({ base: 29411.76, iva: 5588.23, total: 34999.99 });
  });

  it("58.000 at 5 % (net rounded to 2) ⇒ 58.000,01, one cent over (B8)", () => {
    expect(siigoLineTotal(1, 55238.1, 0, 5)).toEqual({ base: 55238.1, iva: 2761.91, total: 58000.01 });
  });

  it("gift line (price 0) totals 0", () => {
    expect(siigoLineTotal(1, 0, 0, 19)).toEqual({ base: 0, iva: 0, total: 0 });
  });

  it("applies the discount to the base before tax", () => {
    expect(siigoLineTotal(2, 50, 10, 19)).toEqual({ base: 90, iva: 17.1, total: 107.1 });
  });
});
