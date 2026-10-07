/**
 * DIAN check digit (DV) of a Colombian NIT. Pure, no I/O.
 *
 * Algorithm (DIAN, Orden Administrativa 4/1989): multiply each digit of the
 * base, right to left, by 3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59,
 * 67, 71; take the sum mod 11; rest 0 or 1 → DV = rest, otherwise 11 − rest.
 */
const NIT_WEIGHTS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71] as const;

/** Siigo's format for id_type 31: numeric, 3–13 digits (base without DV). */
const MIN_BASE_LENGTH = 3;
const MAX_BASE_LENGTH = 13;

/**
 * A base at least this long, typed without a hyphen, may carry its DV pasted
 * at the end ("9001234568" = 900123456 + 8). Company NITs are 9 digits, so
 * 9-digit input is always a base.
 */
const AMBIGUOUS_MIN_LENGTH = 10;

export type NitParseError = "bad_dv" | "ambiguous" | "format";

export type NitParseResult =
  | { ok: true; base: string; dv: string }
  | { ok: false; code: NitParseError };

/** DV of a NIT base of 1–15 plain digits. Throws on anything else. */
export function computeNitCheckDigit(base: string): string {
  if (!new RegExp(`^\\d{1,${NIT_WEIGHTS.length}}$`).test(base)) {
    throw new Error("computeNitCheckDigit: base must be 1–15 digits");
  }
  let sum = 0;
  for (let i = 0; i < base.length; i++) {
    sum += Number(base[base.length - 1 - i]) * NIT_WEIGHTS[i];
  }
  const rest = sum % 11;
  return String(rest < 2 ? rest : 11 - rest);
}

function isValidBase(base: string): boolean {
  return new RegExp(`^\\d{${MIN_BASE_LENGTH},${MAX_BASE_LENGTH}}$`).test(base);
}

/**
 * Reads a NIT as a receptionist types it. Dots and spaces are ignored.
 * - "base-dv": the written DV must match the computed one (else `bad_dv`).
 * - "base": the DV is computed — unless the input is ≥ 10 digits and its
 *   last digit equals the DV of the rest, which could be a pasted DV: the
 *   caller must ask for the hyphenated form (`ambiguous`), never guess.
 */
export function parseNitInput(raw: string): NitParseResult {
  const cleaned = raw.replace(/[.\s]/g, "");
  const parts = cleaned.split("-");

  if (parts.length === 2) {
    const [base, dv] = parts;
    if (!isValidBase(base) || !/^\d$/.test(dv)) return { ok: false, code: "format" };
    const expected = computeNitCheckDigit(base);
    return dv === expected ? { ok: true, base, dv } : { ok: false, code: "bad_dv" };
  }

  if (parts.length !== 1 || !isValidBase(cleaned)) return { ok: false, code: "format" };

  if (cleaned.length >= AMBIGUOUS_MIN_LENGTH) {
    const head = cleaned.slice(0, -1);
    if (computeNitCheckDigit(head) === cleaned.slice(-1)) {
      return { ok: false, code: "ambiguous" };
    }
  }
  return { ok: true, base: cleaned, dv: computeNitCheckDigit(cleaned) };
}
