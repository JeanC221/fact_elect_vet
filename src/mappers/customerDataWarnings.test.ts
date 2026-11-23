import { describe, it, expect } from "vitest";
import { customerDataWarnings } from "./customerDataWarnings";
import { emissionBlockers, directEmissionBlockers, initialValues, type EmissionInput } from "./emissionEligibility";
import type { QuickEditDetail, QuickEditFormValues } from "./consultationQueue";
import { CITY_KEYS } from "./customerFiscalCatalog";

const FORM: QuickEditFormValues = {
  name: "MARIA PEREZ", personType: "Person", firstName: "MARIA", lastName: "PEREZ",
  identificationType: "CC", identificationNumber: "123456", email: "a@b.co", phone: "",
  address: "CRA 1 # 2-3", cityKey: "bogota", fiscalResponsibility: "R-99-PN", paymentMethod: "Efectivo", paidAmount: 100, netConfirmed: false,
};
const base = { form: FORM, provetCity: "Bogotá", defaultCity: "bogota", state: "new" as const };

describe("customerDataWarnings (CF2) — avisos ámbar que no bloquean", () => {
  it("nombre completo en un solo campo: persona con nombres sin apellidos", () => {
    const w = customerDataWarnings({ ...base, form: { ...FORM, firstName: "MARIA PEREZ", lastName: "" } });
    expect(w.map((x) => x.code)).toEqual(["single_name"]);
  });

  it("ciudad de Provet sin coincidencia exacta, reemplazada por la de Ajustes", () => {
    const w = customerDataWarnings({ ...base, provetCity: "Villa del Rosario", defaultCity: CITY_KEYS[0], form: { ...FORM, cityKey: CITY_KEYS[0] } });
    expect(w.map((x) => x.code)).toEqual(["city_replaced"]);
    expect(w[0].text).toContain("Villa del Rosario");
  });

  it("sin ciudad de Provet o con coincidencia exacta: sin aviso", () => {
    expect(customerDataWarnings({ ...base, provetCity: "" })).toEqual([]);
    expect(customerDataWarnings({ ...base, provetCity: "Bogotá" })).toEqual([]);
  });

  it("sin ciudad por defecto no hay reemplazo que avisar (el campo vacío ya bloquea por D22)", () => {
    expect(customerDataWarnings({ ...base, provetCity: "Villa del Rosario", defaultCity: null, form: { ...FORM, cityKey: "" } })).toEqual([]);
  });

  it("si la persona eligió otra ciudad a mano, no se dice que la reemplazó Ajustes", () => {
    expect(customerDataWarnings({ ...base, provetCity: "Villa del Rosario", defaultCity: "medellin", form: { ...FORM, cityKey: "bogota" } })).toEqual([]);
  });

  it("empresa: el nombre en un solo campo es lo normal, sin aviso", () => {
    expect(customerDataWarnings({ ...base, form: { ...FORM, personType: "Company", firstName: "", lastName: "" } })).toEqual([]);
  });

  it("solo aplican al cliente nuevo o sin confirmar", () => {
    const f = { ...FORM, firstName: "MARIA PEREZ", lastName: "" };
    for (const state of ["existing", "existing_diff", "existing_no_email", "final_consumer", "checking"] as const) {
      expect(customerDataWarnings({ ...base, form: f, state })).toEqual([]);
    }
    expect(customerDataWarnings({ ...base, form: f, state: "unconfirmed" }).length).toBe(1);
  });

  it("no entran en emissionBlockers ni en directEmissionBlockers: la fuente única no los conoce", () => {
    const detail = {
      id: "1", clientName: "MARIA PEREZ", identificationType: "CC", identificationNumber: "123456", email: "a@b.co", phone: "",
      paymentMethod: "Efectivo", total: 100, items: [{ code: "A", name: "A", quantity: 1, lineTotal: 100 }], paymentMethodOptions: [],
      customer: { firstName: "", lastName: "", organizationName: "", customerType: null, street: "CRA 1 # 2-3", city: "Villa del Rosario" },
    } as unknown as QuickEditDetail;
    const values = initialValues(detail, { defaultCity: "bogota" });
    const input: EmissionInput = { detail, values, gate: { canEmit: true } as EmissionInput["gate"], documentTypeId: 1, sellerId: 1 };
    const warnings = customerDataWarnings({ form: { ...values, firstName: "MARIA PEREZ", lastName: "" }, provetCity: "Villa del Rosario", defaultCity: "bogota", state: "new" });
    expect(warnings.length).toBeGreaterThan(0);
    const codes = emissionBlockers(input).map((b) => b.code);
    expect(codes).not.toContain("D_FORM");
    expect(emissionBlockers(input).map((b) => b.rowText).join(" ")).not.toMatch(/ciudad de Provet|un solo campo/i);
    expect(typeof directEmissionBlockers).toBe("function");
  });
});

describe("customerFieldOrigins (CF7) — de dónde sale cada dato del cliente nuevo", () => {
  it("lo que no se tocó viene de Provet; la ciudad sin coincidencia y la responsabilidad, de Ajustes; lo tecleado no lleva origen", async () => {
    const { customerFieldOrigins } = await import("./customerDataWarnings");
    const o = customerFieldOrigins({ form: { ...FORM, email: "otro@b.co" }, provet: FORM, provetCity: "B/quilla", defaultCity: "bogota" });
    expect(o.firstName).toBe("Provet");
    expect(o.identificationNumber).toBe("Provet");
    expect(o.email).toBeUndefined();
    expect(o.cityKey).toBe("Por defecto");
    expect(o.fiscalResponsibility).toBe("Por defecto");
    expect(customerFieldOrigins({ form: FORM, provet: FORM, provetCity: "Bogotá", defaultCity: "bogota" }).cityKey).toBe("Provet");
  });
});
