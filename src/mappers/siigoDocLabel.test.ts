import { describe, expect, it } from "vitest";
import { NO_SIIGO_NUMBER_YET, siigoDocLabel } from "./siigoDocLabel";

describe("siigoDocLabel (UX5, G-05)", () => {
  it("shows the number as is", () => expect(siigoDocLabel("NC-1-322")).toBe("NC-1-322"));
  it("never falls back to an id: says there is no number yet", () => {
    for (const v of [undefined, null, "", "  "]) expect(siigoDocLabel(v)).toBe(NO_SIIGO_NUMBER_YET);
  });
});
