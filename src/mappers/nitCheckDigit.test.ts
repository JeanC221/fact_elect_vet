import { describe, expect, it } from "vitest";
import { computeNitCheckDigit, parseNitInput } from "./nitCheckDigit";

/**
 * Known vectors. Public NITs (entity in the comment) were cross-checked
 * against published documents; the synthetic ones were computed by hand
 * (sum of digit × weight, right to left, mod 11) and exist to pin the
 * rest-0 / rest-1 branches and the 10- and 13-digit bases.
 */
const VECTORS: ReadonlyArray<[base: string, dv: string, note: string]> = [
  ["800197268", "4", "DIAN (rest 7)"],
  ["860034313", "7", "Banco Davivienda (rest 4)"],
  ["899999034", "1", "SENA (rest 1 → DV 1)"],
  ["899999068", "1", "Ecopetrol (rest 1 → DV 1)"],
  ["890903938", "8", "Bancolombia (rest 3)"],
  ["890900608", "9", "Almacenes Éxito (rest 2)"],
  ["890904996", "1", "EPM (rest 1 → DV 1)"],
  ["901351524", "1", "NIT from a SECOP II invoice (rest 10)"],
  ["860000000", "0", "synthetic: 6·37 + 8·41 = 550 = 11·50 (rest 0 → DV 0)"],
  ["900123456", "8", "synthetic: the mock NIT, rest 3"],
  ["1012345678", "9", "synthetic: natural-person NIT, 10-digit cédula"],
  ["1234567891234", "1", "synthetic: 13 digits, every weight 1–13 used (rest 10)"],
  ["9876543219876", "5", "synthetic: 13 digits, rest 6 (rest 10 and 1 share DV 1)"],
  ["123", "8", "synthetic: shortest base Siigo accepts"],
];

describe("computeNitCheckDigit", () => {
  it.each(VECTORS)("%s → %s (%s)", (base, dv) => {
    expect(computeNitCheckDigit(base)).toBe(dv);
  });

  it("rejects anything that is not 1–15 plain digits", () => {
    for (const bad of ["", "12a", "900.123.456", "1".repeat(16)]) {
      expect(() => computeNitCheckDigit(bad)).toThrow();
    }
  });
});

/**
 * Mutation guard: the vector set must tell the real algorithm apart from
 * the plausible wrong ones, otherwise passing the table above proves
 * nothing. Each mutant must disagree with at least one vector.
 */
describe("vector set kills algorithm mutants", () => {
  const WEIGHTS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59];

  function dvWith(weights: number[], base: string, leftToRight = false): string {
    const digits = [...base].map(Number);
    const ordered = leftToRight ? digits : digits.reverse();
    const rest = ordered.reduce((acc, d, i) => acc + d * weights[i], 0) % 11;
    return String(rest < 2 ? rest : 11 - rest);
  }

  const killed = (mutant: (base: string) => string) =>
    VECTORS.some(([base, dv]) => mutant(base) !== dv);

  it("the reference implementation agrees with every vector", () => {
    expect(killed((b) => dvWith(WEIGHTS, b))).toBe(false);
  });

  it("reading the digits left to right is caught", () => {
    expect(killed((b) => dvWith(WEIGHTS, b, true))).toBe(true);
  });

  it("changing any single weight (±1) is caught", () => {
    for (let i = 0; i < WEIGHTS.length; i++) {
      for (const delta of [-1, 1]) {
        const mutated = WEIGHTS.map((w, j) => (j === i ? w + delta : w));
        expect(killed((b) => dvWith(mutated, b)), `weight #${i + 1} ${delta}`).toBe(true);
      }
    }
  });

  it("swapping two adjacent weights is caught", () => {
    for (let i = 0; i < WEIGHTS.length - 1; i++) {
      const swapped = [...WEIGHTS];
      [swapped[i], swapped[i + 1]] = [swapped[i + 1], swapped[i]];
      expect(killed((b) => dvWith(swapped, b)), `swap #${i + 1}`).toBe(true);
    }
  });

  it("always using 11 − rest (no rest 0/1 branch) is caught", () => {
    const mutant = (b: string) => {
      const rest = [...b].reverse().reduce((a, d, i) => a + Number(d) * WEIGHTS[i], 0) % 11;
      return String((11 - rest) % 10);
    };
    expect(killed(mutant)).toBe(true);
  });
});

describe("parseNitInput", () => {
  it("accepts the bare base and computes the DV", () => {
    expect(parseNitInput("900123456")).toEqual({ ok: true, base: "900123456", dv: "8" });
  });

  it("accepts a hyphenated NIT whose DV matches", () => {
    expect(parseNitInput("800197268-4")).toEqual({ ok: true, base: "800197268", dv: "4" });
  });

  it("strips dots and spaces, including around the hyphen", () => {
    expect(parseNitInput(" 900.123.456 - 8 ")).toEqual({ ok: true, base: "900123456", dv: "8" });
    expect(parseNitInput("860 034 313")).toEqual({ ok: true, base: "860034313", dv: "7" });
  });

  it("rejects a hyphenated NIT whose DV does not match → bad_dv", () => {
    // The fixture value used across the mocks today: real DV is 8, not 1.
    expect(parseNitInput("900123456-1")).toEqual({ ok: false, code: "bad_dv" });
    expect(parseNitInput("800.197.268-5")).toEqual({ ok: false, code: "bad_dv" });
  });

  it("10 digits whose last digit is the DV of the first 9 → ambiguous", () => {
    // B2: "9001234568" may be base 900123456 + DV 8 pasted, or a 10-digit base.
    expect(parseNitInput("9001234568")).toEqual({ ok: false, code: "ambiguous" });
    expect(parseNitInput("8001972684")).toEqual({ ok: false, code: "ambiguous" });
  });

  it("10 digits whose last digit is not that DV → a 10-digit base", () => {
    // 900123456 has DV 8, so a trailing 1 cannot be a pasted DV.
    expect(parseNitInput("9001234561")).toEqual({ ok: true, base: "9001234561", dv: "7" });
    expect(parseNitInput("1012345678")).toEqual({ ok: true, base: "1012345678", dv: "9" });
  });

  it("a 10-digit natural-person NIT written with its DV is accepted", () => {
    expect(parseNitInput("1012345678-9")).toEqual({ ok: true, base: "1012345678", dv: "9" });
  });

  it("longer bases (11–13 digits) follow the same ambiguity rule", () => {
    // 1012345678 has DV 9 → "10123456789" looks like a pasted DV.
    expect(parseNitInput("10123456789")).toEqual({ ok: false, code: "ambiguous" });
    expect(parseNitInput("1234567891234")).toEqual({ ok: true, base: "1234567891234", dv: "1" });
  });

  it("9 digits are never ambiguous (company NITs are 9 digits)", () => {
    // 9 digits is the company-NIT length: always read as a base, never split.
    expect(parseNitInput("899999068")).toEqual({ ok: true, base: "899999068", dv: "1" });
  });

  it("rejects malformed input → format", () => {
    for (const bad of [
      "",
      "   ",
      "12", // shorter than Siigo's 3
      "12345678901234", // longer than Siigo's 13
      "12-3", // base shorter than 3
      "900123456-", // hyphen without DV
      "900123456-12", // two-digit DV
      "-8",
      "900-123-456", // more than one hyphen
      "90012345A",
      "900123456-X",
      "900,123,456",
    ]) {
      expect(parseNitInput(bad), JSON.stringify(bad)).toEqual({ ok: false, code: "format" });
    }
  });
});
