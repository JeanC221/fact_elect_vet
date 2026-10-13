import { describe, expect, it } from "vitest";
import { buildCustomerAddress, MissingCustomerAddressError } from "./customerAddress";
import { initialCityKey, isListedCity } from "./customerFiscalCatalog";
import { buildSiigoCustomer } from "./customerNormalizer";
import { buildInvoicePayloadFromQuickEdit, quickEditFormSchema, quickEditFormStoredSchema, type QuickEditDetail, type QuickEditFormValues } from "./consultationQueue";
import { siigoCustomerSchema } from "@/schemas/siigo";
import type { Client } from "@/schemas/provet";

/**
 * Task 9.10 (§11.2-F, rama X) — address, city and fiscal responsibility go out
 * on every emission (Siigo only reads them when it creates the customer). A
 * city is never invented, a street never made up, and the server accepts only
 * the closed lists of 9.9 (hallazgo D).
 */
const client: Client = {
  id: "CLI-1", identification: { type: "CC", number: "1234567890" }, name: "Ana Ruiz", email: "ana@test.co",
  address: "Calle 1 # 2-3", phone: "3105550101", client_type: "natural", city_key: "barranquilla",
};

describe("buildCustomerAddress", () => {
  it("sends street, the listed city codes and the chosen responsibility", () => {
    expect(buildCustomerAddress({ ...client, fiscal_responsibility: "O-13" })).toEqual({
      address: { address: "Calle 1 # 2-3", city: { country_code: "Co", state_code: "08", city_code: "08001" } },
      fiscal_responsibilities: [{ code: "O-13" }],
    });
  });

  it("without a chosen responsibility sends the documented default R-99-PN", () => {
    expect(buildCustomerAddress(client).fiscal_responsibilities).toEqual([{ code: "R-99-PN" }]);
  });

  it.each([[undefined], [""], ["cali"]])("city key %s → blocks with a message, never a guessed city", (city_key) => {
    const run = () => buildCustomerAddress({ ...client, city_key });
    expect(run).toThrow(MissingCustomerAddressError);
    expect(run).toThrow(/Falta la ciudad/);
  });

  it.each([[""], ["   "], ["—"]])("street %j → blocks with a message (the old placeholder included)", (address) => {
    expect(() => buildCustomerAddress({ ...client, address })).toThrow(/Falta la dirección/);
  });

  it("the built customer block passes the server schema", () => {
    expect(siigoCustomerSchema.safeParse(buildSiigoCustomer(client)).success).toBe(true);
  });
});

describe("initialCityKey / isListedCity", () => {
  it("Provet's city by exact normalized match wins over the default", () => {
    expect(initialCityKey("  MEDELLÍN ", "barranquilla")).toBe("medellin");
  });
  it("no match → the admin default; no default either → empty (the form blocks)", () => {
    expect(initialCityKey("Cali", "barranquilla")).toBe("barranquilla");
    expect(initialCityKey("Cali", null)).toBe("");
    expect(initialCityKey(undefined, "not-a-key")).toBe("");
  });
  it("accepts only an exact triple of the list", () => {
    expect(isListedCity({ country_code: "Co", state_code: "08", city_code: "08001" })).toBe(true);
    expect(isListedCity({ country_code: "Co", state_code: "11", city_code: "05001" })).toBe(false);
    expect(isListedCity({ country_code: "CO", state_code: "08", city_code: "08001" })).toBe(false);
    expect(isListedCity({ country_code: "Co", state_code: "76", city_code: "76001" })).toBe(false);
  });
});

describe("siigoCustomerSchema — address and fiscal responsibilities (server guard)", () => {
  const ok = buildSiigoCustomer(client);
  const paths = (c: Record<string, unknown>) => {
    const r = siigoCustomerSchema.safeParse(c);
    return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
  };

  it("rejects a customer without address or without fiscal_responsibilities", () => {
    const { address, fiscal_responsibilities, ...bare } = ok;
    void address; void fiscal_responsibilities;
    expect(paths(bare)).toEqual(expect.arrayContaining(["address", "fiscal_responsibilities"]));
  });

  it("rejects a city outside the list, an empty street, an unknown or repeated responsibility", () => {
    expect(paths({ ...ok, address: { ...ok.address, city: { country_code: "Co", state_code: "76", city_code: "76001" } } })).toContain("address.city");
    expect(paths({ ...ok, address: { ...ok.address, address: "  " } })).toContain("address.address");
    expect(paths({ ...ok, fiscal_responsibilities: [{ code: "R-99-XX" }] })).toContain("fiscal_responsibilities.0.code");
    expect(paths({ ...ok, fiscal_responsibilities: [] })).toContain("fiscal_responsibilities");
    expect(paths({ ...ok, fiscal_responsibilities: [{ code: "O-13" }, { code: "O-13" }] })).toContain("fiscal_responsibilities");
  });

  it("accepts several distinct listed responsibilities (a company may have more than one)", () => {
    expect(paths({ ...ok, fiscal_responsibilities: [{ code: "O-13" }, { code: "O-15" }] })).toEqual([]);
  });
});

const values: QuickEditFormValues = {
  name: "Ana Ruiz", identificationType: "CC", identificationNumber: "1234567890", email: "ana@test.co", phone: "3105550101",
  paymentMethod: "Efectivo", paidAmount: 1000, netConfirmed: false, address: "Calle 1 # 2-3", cityKey: "medellin", fiscalResponsibility: "O-47",
};

describe("quick-edit form and payload (9.10)", () => {
  it("strict form: street, a listed city and a listed responsibility are required", () => {
    expect(quickEditFormSchema.safeParse(values).success).toBe(true);
    const issues = (v: Partial<QuickEditFormValues>) => {
      const r = quickEditFormSchema.safeParse({ ...values, ...v });
      return r.success ? [] : r.error.issues.map((i) => String(i.path[0]));
    };
    expect(issues({ address: "" })).toEqual(["address"]);
    // The pre-9.10 placeholder fails in the form, not later in the mapper (/code-review of 9.10, #7).
    expect(issues({ address: "—" })).toEqual(["address"]);
    expect(issues({ cityKey: "" })).toEqual(["cityKey"]);
    expect(issues({ cityKey: "cali" })).toEqual(["cityKey"]);
    expect(issues({ fiscalResponsibility: "X" })).toEqual(["fiscalResponsibility"]);
  });

  it("a formSnapshot saved before 9.10 (no address fields) still parses with the tolerant schema", () => {
    const { address, cityKey, fiscalResponsibility, ...old } = values;
    void address; void cityKey; void fiscalResponsibility;
    expect(quickEditFormStoredSchema.safeParse(old).success).toBe(true);
  });

  it("the drawer's street, city and responsibility reach the Siigo customer block (queue-row path)", () => {
    const detail: QuickEditDetail = {
      id: "C1", clientName: "Ana Ruiz", identificationType: "CC", identificationNumber: "1234567890", email: "ana@test.co",
      phone: "3105550101", patientName: "Firulais", paymentMethod: "Efectivo", paymentMethodOptions: [], total: 1000,
      items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 1000 }], createdAt: new Date("2026-10-05T12:00:00Z"),
      totalMismatch: null, fullyReversed: false,
    };
    const options = { mapping: { items: [{ provetCode: "P1", siigoProductId: "ID-P1" }], payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }], version: 1, updatedAt: "2026-10-07T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 1 }, siigoProducts: [{ id: "ID-P1", code: "P1", name: "Consulta" }], mode: "sandbox" as const, documentTypeId: 1, sellerId: 1 };
    const p = buildInvoicePayloadFromQuickEdit([], [], [], "C1", values, options, detail);
    expect(p?.customer.address).toEqual({ address: "Calle 1 # 2-3", city: { country_code: "Co", state_code: "05", city_code: "05001" } });
    expect(p?.customer.fiscal_responsibilities).toEqual([{ code: "O-47" }]);
    expect(() => buildInvoicePayloadFromQuickEdit([], [], [], "C1", { ...values, cityKey: undefined }, options, detail)).toThrow(MissingCustomerAddressError);
  });
});
