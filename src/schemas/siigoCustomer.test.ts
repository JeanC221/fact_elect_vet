import { describe, expect, it } from "vitest";
import { siigoCustomerSchema } from "./siigo";
import { IDENTIFICATION_TYPES, identificationTypes } from "@/mappers/identificationTypes";

/**
 * Task 9.5 (§11.2-C) — `siigoCustomerSchema` is the server's own check of the
 * buyer's identification: the block is built in the browser (hallazgo D), so
 * a direct POST must not be able to emit an id_type, format or NIT DV the
 * form would have refused.
 */
const person = { person_type: "Person", branch_office: 0, name: ["Ana", "Ruiz"], address: { address: "Calle 1 # 2-3", city: { country_code: "Co", state_code: "08", city_code: "08001" } }, fiscal_responsibilities: [{ code: "R-99-PN" }] } as const;
const company = { person_type: "Company", branch_office: 0, name: ["Veterinaria Los Andes S.A.S."], address: { address: "Calle 1 # 2-3", city: { country_code: "Co", state_code: "08", city_code: "08001" } }, fiscal_responsibilities: [{ code: "R-99-PN" }] } as const;

function parse(customer: Record<string, unknown>) {
  return siigoCustomerSchema.safeParse(customer);
}

function issuePaths(customer: Record<string, unknown>): string[] {
  const r = parse(customer);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
}

describe("siigoCustomerSchema — id_type", () => {
  it("accepts every catalog code with a well-formed number", () => {
    for (const key of identificationTypes) {
      const { siigoCode } = IDENTIFICATION_TYPES[key];
      const customer = siigoCode === "31"
        ? { ...company, id_type: siigoCode, identification: "900123456", check_digit: "8" }
        : { ...person, id_type: siigoCode, identification: "1020304050" };
      expect(parse(customer).success, key).toBe(true);
    }
  });

  it.each(["99", "11", "", "031", "CC"])("rejects id_type %j outside the catalog", (idType) => {
    expect(issuePaths({ ...person, id_type: idType, identification: "1020304050" })).toContain("id_type");
  });
});

describe("siigoCustomerSchema — identification format per type", () => {
  it.each(["12345A678", "123", "1234567890123"])("CC %s: letters rejected, 3–13 digits accepted", (n) => {
    const ok = /^\d{3,13}$/.test(n);
    expect(parse({ ...person, id_type: "13", identification: n }).success).toBe(ok);
  });

  it("rejects a CC of 2 or 14 digits", () => {
    expect(issuePaths({ ...person, id_type: "13", identification: "12" })).toContain("identification");
    expect(issuePaths({ ...person, id_type: "13", identification: "12345678901234" })).toContain("identification");
  });

  it("accepts an alphanumeric passport / CE but not one over 20 characters", () => {
    expect(parse({ ...person, id_type: "41", identification: "AB123456" }).success).toBe(true);
    expect(parse({ ...person, id_type: "22", identification: "CE9876543" }).success).toBe(true);
    expect(issuePaths({ ...person, id_type: "41", identification: "A".repeat(21) })).toContain("identification");
  });

  it("rejects a NIT with letters (and does not then also report the DV)", () => {
    expect(issuePaths({ ...company, id_type: "31", identification: "90012345A", check_digit: "8" })).toEqual(["identification"]);
  });
});

describe("siigoCustomerSchema — NIT check digit", () => {
  it.each([
    ["900123456", "8"],
    ["800197268", "4"], // DIAN
    ["860034313", "7"], // Davivienda
    ["899999034", "1"], // SENA
    ["860000000", "0"], // rest 0
    ["1012345678", "9"], // natural-person NIT, 10 digits
  ])("accepts %s-%s", (identification, dv) => {
    expect(parse({ ...company, id_type: "31", identification, check_digit: dv }).success).toBe(true);
  });

  it("rejects a wrong check_digit", () => {
    expect(issuePaths({ ...company, id_type: "31", identification: "900123456", check_digit: "1" })).toEqual(["check_digit"]);
  });

  it("rejects a NIT without check_digit — the server never computes it on the browser's behalf", () => {
    const r = parse({ ...company, id_type: "31", identification: "900123456" });
    expect(r.success ? [] : r.error.issues.map((i) => [i.path.join("."), i.message])).toEqual([
      ["check_digit", "check_digit is required for a NIT"],
    ]);
  });

  it("does not demand a check_digit for a non-NIT type, and rejects one sent", () => {
    expect(parse({ ...person, id_type: "13", identification: "1020304050" }).success).toBe(true);
    expect(issuePaths({ ...person, id_type: "13", identification: "1020304050", check_digit: "5" })).toEqual(["check_digit"]);
  });

  it("reports a malformed number or DV once, not twice", () => {
    expect(issuePaths({ ...company, id_type: "31", identification: "900-123456", check_digit: "8" })).toEqual(["identification"]);
    expect(issuePaths({ ...company, id_type: "31", identification: "900123456", check_digit: "12" })).toEqual(["check_digit"]);
  });
});

describe("siigoCustomerSchema — name shape", () => {
  it("Company → exactly one element; Person → exactly two", () => {
    expect(parse({ ...company, id_type: "31", identification: "900123456", check_digit: "8" }).success).toBe(true);
    expect(issuePaths({ ...company, name: ["Los Andes", "S.A.S."], id_type: "31", identification: "900123456", check_digit: "8" })).toContain("name");
    expect(issuePaths({ ...person, name: ["Ana"], id_type: "13", identification: "1020304050" })).toContain("name");
  });
});
