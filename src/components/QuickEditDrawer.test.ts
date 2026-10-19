import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import { ReconciliationBar } from "@/components/ReconciliationBar";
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

const options = { mapping: { items: [{ provetCode: "P1", siigoProductId: "ID-P1" }], payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }], version: 1, updatedAt: "2026-10-07T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 1 }, siigoProducts: [{ id: "ID-P1", code: "P1", name: "Consulta" }], mode: "sandbox" as const, documentTypeId: 1, sellerId: 1 };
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
  paymentMethod: "Efectivo", paidAmount: 1000, netConfirmed: false, address: "Calle 1 # 2-3", cityKey: "barranquilla", fiscalResponsibility: "R-99-PN",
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

describe("QuickEditDrawer address and city (9.10)", () => {
  const render = (d: QuickEditDetail, defaultCity: string | null = null) => renderToStaticMarkup(createElement(QuickEditDrawer, {
    detail: d, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1, defaultCity,
    gate: { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit: () => {},
  }));
  const selectedCity = (out: string) => out.match(/data-testid="city-select"[^>]*>.*?<option value="([^"]*)" selected=""/)?.[1] ?? "";
  const emitDisabled = (out: string) => /<button[^>]*disabled=""[^>]*>(<svg[^>]*>.*?<\/svg>)?Emitir factura de/.test(out);

  it("Provet's street prefilled and its city preselected by exact match; Provet's text shown", () => {
    const out = render(detail({ customer: { ...person, street: "Cra 15 #92-38", city: "Medellín" } }), "barranquilla");
    expect(out).toContain('value="Cra 15 #92-38"');
    expect(selectedCity(out)).toBe("medellin");
    expect(out).toContain("En Provet: Medellín");
    expect(emitDisabled(out)).toBe(false); // control: the regex sees an enabled button
  });

  it("no match → the admin default city is preselected and visible", () => {
    expect(selectedCity(render(detail({ customer: { ...person, street: "Calle 1", city: "Cali" } }), "barranquilla"))).toBe("barranquilla");
  });

  it("no match and no default → no city selected, a message, and the button stays disabled", () => {
    const out = render(detail({ customer: { ...person, street: "Calle 1", city: "Cali" } }));
    expect(selectedCity(out)).toBe("");
    expect(out).toContain("Seleccione la ciudad");
    expect(emitDisabled(out)).toBe(true);
  });

  it("empty street → message and disabled button", () => {
    const out = render(detail({ customer: { ...person, street: "", city: "Medellín" } }));
    expect(out).toContain("Dirección requerida");
    expect(emitDisabled(out)).toBe(true);
  });

  it("says city and responsibility only apply to a customer Siigo does not have yet (rama X)", () => {
    expect(render(detail({ customer: { ...person, street: "Calle 1", city: "Medellín" } }))).toContain("solo se usan si el cliente aún no existe en Siigo");
  });
});

describe("QuickEditDrawer — unmapped items (10.10)", () => {
  const render = (unmappedItems?: { name: string; code: string; reason: "no_mapping" | "product_not_in_catalog" | "fallback_not_in_catalog" }[]) =>
    renderToStaticMarkup(createElement(QuickEditDrawer, {
      detail: detail({ customer: { ...person, street: "Cra 15 #92-38", city: "Medellín" } }), isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1, unmappedItems,
      gate: { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: null } as never,
      onClose: () => {}, onSubmit: () => {},
    }));
  const submitDisabled = (out: string) => /<button type="button"[^>]*disabled=""[^>]*>(<svg[^>]*>.*?<\/svg>)?Emitir factura de/.test(out);

  it("names each unmapped line and blocks the button before submit", () => {
    const out = render([{ name: "Consulta", code: "P1", reason: "no_mapping" }]);
    expect(out).toContain('data-testid="unmapped-items"');
    expect(out).toContain("«Consulta» (código P1 sin mapear)");
    expect(out).toContain("Ajustes → Mapeo de Catálogo");
    expect(submitDisabled(out)).toBe(true);
  });

  it("with every line mapped, no notice and the button stays enabled", () => {
    const out = render([]);
    expect(out).not.toContain("unmapped-items");
    expect(submitDisabled(out)).toBe(false);
    expect(submitDisabled(render())).toBe(false);
  });
});

describe("QuickEditDrawer — structure (14.8: E-01, E-02, E-03)", () => {
  const render = (d: QuickEditDetail, over: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(QuickEditDrawer, {
    detail: d, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1,
    gate: { mode: "production", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit: () => {}, ...over,
  }));
  const ready = detail({ total: 85000, items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }], customer: { ...person, street: "Cra 15 #92-38", city: "Medellín" } });

  it("E-01: title says who is billed; footer carries the summary, the value on the button and the mode", () => {
    const out = render(ready);
    expect(out).toContain("Facturar consulta #C1");
    expect(out).toContain("María José Pérez Gómez · Firulais");
    expect(out).toContain("Total $ 85.000 · Pagado $ 85.000");
    expect(out).toContain("Cuadra");
    expect(out).toContain("Emitir factura de $ 85.000");
    expect(out).toContain("Producción · facturas reales");
    expect(out).toContain("Ctrl+Enter emite · Esc cierra");
    expect(out).not.toContain("missing-reasons");
  });

  it("E-01: fields are grouped and labelled for their inputs", () => {
    const out = render(ready);
    for (const t of ["Cliente", "Pago", "Lo que se factura", "Tipo de documento", "Número de documento", "Forma de pago", "Valor pagado"]) expect(out).toContain(t);
    expect(out).toMatch(/<label for="qe-email"[^>]*>Correo<\/label><input[^>]*id="qe-email"/);
  });

  it("E-01: address, city and responsibility stay folded when valid, open on their own when not", () => {
    expect(render(ready)).not.toMatch(/<details[^>]*open/);
    expect(render(detail({ customer: { ...person, street: "", city: "Medellín" } }))).toMatch(/<details[^>]*open/);
  });

  it("E-02: a disabled button lists what is missing; the field errors wait for a touch", () => {
    const out = render(detail({ email: "", identificationNumber: "", paymentMethod: "", customer: { ...person, street: "Cra 15 #92-38", city: "Medellín" } }));
    expect(out).toContain('data-testid="missing-reasons"');
    for (const t of ["número de documento", "correo válido", "forma de pago"]) expect(out).toContain(`>${t}</button>`);
    expect(out).not.toContain("Revise el correo");
    expect(out).not.toContain("Escriba el correo");
    expect(emitDisabledAny(out)).toBe(true);
  });

  it("E-03: an unbalanced payment says the gap in words, in formatted pesos", () => {
    const out = render(ready);
    expect(out).not.toContain("reconciliation-bar");
    const short = renderToStaticMarkup(createElement(ReconciliationBar, { consultationTotal: 85000, paidAmount: 80000 }));
    expect(short).toContain("Faltan $ 5.000");
    expect(short).toContain("$ 80.000");
    expect(renderToStaticMarkup(createElement(ReconciliationBar, { consultationTotal: 85000, paidAmount: 90000 }))).toContain("Sobran $ 5.000");
    expect(renderToStaticMarkup(createElement(ReconciliationBar, { consultationTotal: 85000, paidAmount: 85000 }))).toContain("Cuadra");
  });
});

const emitDisabledAny = (out: string) => /<button[^>]*disabled=""[^>]*>(<svg[^>]*>.*?<\/svg>)?Emitir factura de/.test(out);
