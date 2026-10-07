import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import { quickEditFormSchema, quickEditFormStoredSchema, buildInvoicePayloadFromQuickEdit, type QuickEditDetail, type QuickEditFormValues } from "@/mappers/consultationQueue";
import { IDENTIFICATION_TYPES, identificationTypes } from "@/mappers/identificationTypes";

function detail(over: Partial<QuickEditDetail> = {}): QuickEditDetail {
  return {
    id: "C1", clientName: "María José Pérez Gómez", identificationType: "CC", identificationNumber: "123456789",
    email: "a@b.co", phone: "3105550101", patientName: "Firulais", paymentMethod: "Efectivo",
    paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 1000,
    items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 1000 }], createdAt: new Date("2026-10-05T12:00:00Z"),
    totalMismatch: null, fullyReversed: false, ...over,
  };
}

function html(d: QuickEditDetail): string {
  return renderToStaticMarkup(createElement(QuickEditDrawer, {
    detail: d, isSubmitting: false, errorMessage: null, gate: { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: null } as never,
    onClose: () => {}, onSubmit: () => {},
  }));
}

const options = { mapping: { items: [], payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }], version: 1, updatedAt: "2026-10-07T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 1 }, siigoProducts: [], mode: "sandbox" as const, documentTypeId: 1, sellerId: 1 };
const company = { firstName: "", lastName: "", organizationName: "Veterinaria Los Andes SAS", customerType: "1", street: "", city: "" };
const person = { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "", city: "" };

describe("QuickEditDrawer (9.7)", () => {
  it.each(identificationTypes)("type %s: option with catalog label and its format hint", (t) => {
    const out = html(detail({ identificationType: t, identificationNumber: t === "NIT" ? "900123456" : "123456" }));
    expect(out).toContain(IDENTIFICATION_TYPES[t].label);
    expect(out).toContain(`value="${t}" selected`.replace(" selected", "")); // option present
    expect(out).toMatch(t === "NIT" ? /dígito de verificación/ : new RegExp(`${t}: (3–13 dígitos|1–20 letras o números)`));
  });

  it("NIT shows the computed DV live (900123456-8)", () => {
    const out = html(detail({ identificationType: "NIT", identificationNumber: "900123456" }));
    expect(out).toContain("NIT a emitir: 900123456-<strong>8</strong>");
  });

  it("ambiguous NIT shows the warning instead of the DV", () => {
    const out = html(detail({ identificationType: "NIT", identificationNumber: "9001234568" }));
    expect(out).toContain('data-testid="nit-ambiguous"');
    expect(out).not.toContain("nit-dv");
  });

  it("non-NIT types show no DV line", () => {
    expect(html(detail())).not.toContain("nit-dv");
  });

  it("person from Provet: separate Nombres/Apellidos, verbatim", () => {
    const out = html(detail({ customer: person }));
    expect(out).toContain("Nombres");
    expect(out).toContain('value="María José"');
    expect(out).toContain('value="Pérez Gómez"');
    expect(out).not.toContain("Razón social");
  });

  it("company: razón social field, no name halves", () => {
    const out = html(detail({ clientName: "Veterinaria Los Andes SAS", customer: company }));
    expect(out).toContain("Razón social");
    expect(out).not.toContain("Apellidos");
  });

  it("row without customer (old cache): Person with the name split from the text", () => {
    const out = html(detail({ clientName: "Juan Pérez" }));
    expect(out).toContain('value="Juan"');
    expect(out).toContain('value="Pérez"');
  });
});

const base: QuickEditFormValues = {
  name: "Juan Pérez", identificationType: "CC", identificationNumber: "123456", email: "a@b.co", phone: "3105550101",
  paymentMethod: "Efectivo", paidAmount: 1000, netConfirmed: false,
};

describe("form schema with person/company fields (9.7)", () => {
  it("Person needs both names; Company does not", () => {
    expect(quickEditFormSchema.safeParse({ ...base, personType: "Person", firstName: "Juan", lastName: "" }).success).toBe(false);
    expect(quickEditFormSchema.safeParse({ ...base, personType: "Person", firstName: "Juan", lastName: "Pérez" }).success).toBe(true);
    expect(quickEditFormSchema.safeParse({ ...base, personType: "Company", firstName: "", lastName: "" }).success).toBe(true);
  });

  it("a pre-9.7 formSnapshot (no new fields) still parses with the tolerant schema, and a new one too", () => {
    expect(quickEditFormStoredSchema.safeParse(base).success).toBe(true);
    expect(quickEditFormStoredSchema.safeParse({ ...base, personType: "Company", firstName: "", lastName: "" }).success).toBe(true);
  });

  it("the typed halves reach Siigo as-is; Company goes out as one element", () => {
    const d = detail({ customer: person });
    const personPayload = buildInvoicePayloadFromQuickEdit([], [], [], "C1", { ...base, name: "María José Pérez Gómez", personType: "Person", firstName: "María José", lastName: "Pérez Gómez" }, options, d);
    expect(personPayload?.customer.person_type).toBe("Person");
    expect(personPayload?.customer.name).toEqual(["María José", "Pérez Gómez"]);
    const companyPayload = buildInvoicePayloadFromQuickEdit([], [], [], "C1", { ...base, identificationType: "NIT", identificationNumber: "900123456-8", name: "Veterinaria Los Andes SAS", personType: "Company" }, options, d);
    expect(companyPayload?.customer.person_type).toBe("Company");
    expect(companyPayload?.customer.name).toEqual(["Veterinaria Los Andes SAS"]);
  });

  it("toggle overrides Provet's reading: a person row switched to Company emits Company", () => {
    const p = buildInvoicePayloadFromQuickEdit([], [], [], "C1", { ...base, name: "Clínica X", personType: "Company" }, options, detail({ customer: person }));
    expect(p?.customer.person_type).toBe("Company");
  });
});
