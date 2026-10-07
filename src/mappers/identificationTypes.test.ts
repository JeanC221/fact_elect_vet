import { describe, expect, it } from "vitest";
import {
  IDENTIFICATION_TYPES,
  identificationTypes,
  identificationTypeBySiigoCode,
  LEGACY_IDENTIFICATION_TYPES,
  SIIGO_ID_TYPE_CODES,
} from "@/mappers/identificationTypes";
import { mapIdentificationType } from "@/mappers/customerNormalizer";
import { identificationSchema, identificationStoredSchema } from "@/schemas/provet";
import { quickEditFormSchema, quickEditFormStoredSchema } from "@/mappers/consultationQueue";
import { historySnapshotSchema, invoiceHistoryEntrySchema } from "@/mappers/invoiceHistory";

describe("identification-type catalog (task 9.4)", () => {
  it("maps the four legacy types exactly as before (13/22/31/41)", () => {
    expect(LEGACY_IDENTIFICATION_TYPES.map(mapIdentificationType)).toEqual(["13", "22", "31", "41"]);
  });

  it.each([
    ["TI", "12"],
    ["PEP", "47"],
    ["PPT", "48"],
    ["NIT_EXT", "50"],
    ["DIE", "42"],
  ] as const)("maps %s to Siigo id_type %s [DOC]", (key, code) => {
    expect(mapIdentificationType(key)).toBe(code);
    expect(identificationTypeBySiigoCode(code)?.key).toBe(key);
  });

  it("keys match their entries and Siigo codes are unique", () => {
    for (const k of identificationTypes) expect(IDENTIFICATION_TYPES[k].key).toBe(k);
    expect(new Set(SIIGO_ID_TYPE_CODES).size).toBe(identificationTypes.length);
    expect(identificationTypeBySiigoCode("11")).toBeUndefined(); // registro civil: not requested
  });

  it("only NIT, foreign NIT and foreign document allow Company", () => {
    const company = identificationTypes.filter((k) => IDENTIFICATION_TYPES[k].personTypes.includes("Company"));
    expect(company).toEqual(["NIT", "NIT_EXT", "DIE"]);
  });

  it("CC and NIT are numeric 3–13; the rest alphanumeric 1–20 [DOC]", () => {
    for (const k of ["CC", "NIT"] as const) {
      expect(IDENTIFICATION_TYPES[k].pattern.test("123")).toBe(true);
      expect(IDENTIFICATION_TYPES[k].pattern.test("1".repeat(13))).toBe(true);
      expect(IDENTIFICATION_TYPES[k].pattern.test("12")).toBe(false);
      expect(IDENTIFICATION_TYPES[k].pattern.test("1".repeat(14))).toBe(false);
      expect(IDENTIFICATION_TYPES[k].pattern.test("12A")).toBe(false);
    }
    for (const k of ["CE", "PA", "TI", "PEP", "PPT", "NIT_EXT", "DIE"] as const) {
      expect(IDENTIFICATION_TYPES[k].pattern.test("A")).toBe(true);
      expect(IDENTIFICATION_TYPES[k].pattern.test("A1".repeat(10))).toBe(true);
      expect(IDENTIFICATION_TYPES[k].pattern.test("A".repeat(21))).toBe(false);
      expect(IDENTIFICATION_TYPES[k].pattern.test("A-1")).toBe(false);
    }
  });
});

describe("strict entry vs tolerant stored schemas (task 9.4, §11.1-C)", () => {
  const form = { name: "Cliente", identificationType: "NIT", email: "a@b.co", phone: "3001234567", paymentMethod: "Efectivo", paidAmount: 1000 };

  // Every identification shape the pre-T9 code could persist: the server
  // overwrites the snapshot's number with the Siigo `identification` (NIT
  // without DV); older clients sent the typed NIT (wrong DV, DV pasted).
  const legacyShapes = [
    ["NIT", "900123456"],
    ["NIT", "900123456-1"],
    ["NIT", "9001234561"],
    ["CC", "1234567890"],
    ["CE", "CE9876543"],
    ["PA", "PA987654"],
  ] as const;

  it.each(legacyShapes)("a stored %s %s still parses", (type, number) => {
    expect(identificationStoredSchema.safeParse({ type, number }).success).toBe(true);
    const snapshot = { ...form, identificationType: type, identificationNumber: number };
    expect(quickEditFormStoredSchema.safeParse(snapshot).success).toBe(true);
    expect(historySnapshotSchema.safeParse({ formSnapshot: snapshot }).success).toBe(true);
    const row = { invoiceId: "inv-1", cufe: "", status: "Draft", consultationId: "c-1", emittedAt: "2026-09-20T15:00:00.000Z", formSnapshot: snapshot };
    expect(invoiceHistoryEntrySchema.safeParse(row).success).toBe(true);
  });

  it("a legacy row without netConfirmed nor formSnapshot still parses", () => {
    const row = { invoiceId: "inv-1", cufe: "", status: "Draft", consultationId: "c-1", paymentMethod: "Efectivo", emittedAt: "2026-09-20T15:00:00.000Z" };
    expect(invoiceHistoryEntrySchema.safeParse(row).success).toBe(true);
    const snapshot = { ...form, identificationNumber: "900123456" };
    expect(invoiceHistoryEntrySchema.parse({ ...row, formSnapshot: snapshot }).formSnapshot?.netConfirmed).toBe(false);
  });

  it("the same wrong-DV NIT is rejected on entry", () => {
    expect(identificationSchema.safeParse({ type: "NIT", number: "900123456-1" }).success).toBe(false);
    expect(quickEditFormSchema.safeParse({ ...form, identificationNumber: "900123456-1" }).success).toBe(false);
  });

  it("the stored schema still rejects a type outside the catalog and an empty number", () => {
    expect(identificationStoredSchema.safeParse({ type: "RC", number: "123" }).success).toBe(false);
    expect(identificationStoredSchema.safeParse({ type: "CC", number: "  " }).success).toBe(false);
    expect(quickEditFormStoredSchema.safeParse({ ...form, identificationType: "XX", identificationNumber: "1" }).success).toBe(false);
  });

  it("NIT errors carry a specific message on the number field", () => {
    const cases = [
      ["900123456-1", /dígito de verificación no corresponde/],
      ["9001234568", /ambiguo/],
      ["12", /NIT inválido/],
    ] as const;
    for (const [number, message] of cases) {
      const r = identificationSchema.safeParse({ type: "NIT", number });
      expect(r.success).toBe(false);
      if (!r.success) {
        expect(r.error.issues[0].path).toEqual(["number"]);
        expect(r.error.issues[0].message).toMatch(message);
      }
    }
  });
});
