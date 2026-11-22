import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";
import type { QuickEditDetail } from "@/mappers/consultationQueue";
import { customerFoldOpen, DrawerCustomerFold } from "@/components/DrawerCustomerFold";
import { drawerCustomerView } from "@/mappers/drawerCustomerView";
import { formErrors, initialValues } from "@/mappers/emissionEligibility";

/** Plan CP · CP4 — «Cliente nuevo» plegable: cerrado con todo en verde, abierto con un campo en rojo; los ids `qe-*` siguen en el DOM. */
let siigo: SiigoCustomerState = { status: "not_found" };
vi.mock("@/hooks/useSiigoCustomer", () => ({ useSiigoCustomer: () => ({ state: siigo, retry: () => {} }) }));
const { QuickEditDrawer } = await import("@/components/QuickEditDrawer");

const person = { firstName: "LUIS", lastName: "ROMAN MOLINA", organizationName: "", customerType: "0", street: "CALLE 5 #20-08", city: "Barranquilla" };
const detail = (street = person.street): QuickEditDetail => ({
  id: "11260011771", clientName: "LUIS ROMAN MOLINA", identificationType: "CC", identificationNumber: "1002183785",
  email: "luis@gmail.com", phone: "", patientName: "Pinina", paymentMethod: "Efectivo",
  paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 85000,
  items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }], createdAt: new Date("2026-11-22T12:00:00Z"),
  totalMismatch: null, fullyReversed: false, customer: { ...person, street }, ...({} as object),
});
const render = (d: QuickEditDetail) => renderToStaticMarkup(createElement(QuickEditDrawer, {
  detail: d, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1, defaultCity: "BARRANQUILLA", defaultFiscalResponsibility: "R-99-PN",
  gate: { mode: "production", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit: () => {},
}));
const view = (errors: Record<string, string>) => {
  const form = initialValues(detail(), { defaultCity: "BARRANQUILLA", defaultFiscalResponsibility: "R-99-PN" });
  return drawerCustomerView({ siigo: { status: "not_found" }, provet: form, form, selector: "Person", errors });
};

describe("CP4 · customerFoldOpen", () => {
  it("todo en verde y sin toque ⇒ cerrado", () => expect(customerFoldOpen(null, view({}))).toBe(false));
  it("un campo en rojo ⇒ abierto aunque la persona lo haya cerrado", () => {
    expect(customerFoldOpen(null, view({ address: "x" }))).toBe(true);
    expect(customerFoldOpen(false, view({ address: "x" }))).toBe(true);
  });
  it("sin error la elección de la persona manda", () => { expect(customerFoldOpen(true, view({}))).toBe(true); expect(customerFoldOpen(false, view({}))).toBe(false); });
});

describe("CP4 · DrawerCustomerFold (markup)", () => {
  const props = { view: view({}), name: "LUIS ROMAN MOLINA", documentLabel: "CC 1002183785", onToggle: () => {} };
  it("cerrado: una línea con nombre, documento y chips; aria-expanded=false", () => {
    const out = renderToStaticMarkup(createElement(DrawerCustomerFold, { ...props, open: false }));
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain("LUIS ROMAN MOLINA");
    expect(out).toContain("CC 1002183785");
    expect(out).toContain("✓ Dirección");
  });
  it("con error el chip dice ✗ y aria-expanded=true", () => {
    const out = renderToStaticMarkup(createElement(DrawerCustomerFold, { ...props, view: view({ address: "x" }), open: true }));
    expect(out).toContain('aria-expanded="true"');
    expect(out).toContain("✗ Dirección");
  });
});

describe("CP4 · en el cajón", () => {
  it("cliente nuevo todo en verde: cuerpo oculto pero los ids qe-* siguen en el DOM", () => {
    siigo = { status: "not_found" };
    const out = render(detail());
    expect(formErrors(initialValues(detail(), { defaultCity: "BARRANQUILLA", defaultFiscalResponsibility: "R-99-PN" })).address).toBeUndefined();
    expect(out).toContain('data-testid="customer-fold"');
    expect(out).toContain('aria-expanded="false"');
    expect(out).toMatch(/data-testid="customer-fold-body" hidden=""/);
    expect(out).toContain('id="qe-address"');
  });
  it("cliente nuevo con la dirección vacía: abierto solo", () => {
    siigo = { status: "not_found" };
    const out = render(detail(""));
    expect(out).toContain('aria-expanded="true"');
    expect(out).not.toMatch(/data-testid="customer-fold-body" hidden=""/);
  });
  it("cliente existente: sin pliegue (el bloque ya es de una línea)", () => {
    siigo = { status: "found", name: "LUIS ROMAN MOLINA", emails: ["luis@gmail.com"] };
    expect(render(detail())).not.toContain("customer-fold");
  });
});
