import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import type { QuickEditDetail } from "@/mappers/consultationQueue";

const person = { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "Cra 15 #92-38", city: "Medellín" };
function detail(over: Partial<QuickEditDetail> = {}): QuickEditDetail {
  return {
    id: "C1", clientName: "María José Pérez Gómez", identificationType: "CC", identificationNumber: "123456789",
    email: "a@b.co", phone: "3105550101", patientName: "Firulais", paymentMethod: "",
    paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 85000,
    items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }], createdAt: new Date("2026-10-05T12:00:00Z"),
    totalMismatch: null, fullyReversed: false, customer: person, ...over,
  };
}
const render = (over: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(QuickEditDrawer, {
  detail: detail(), isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1,
  gate: { mode: "production", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit: () => {}, ...over,
}));
const emitDisabled = (out: string) => /<button[^>]*disabled=""[^>]*>(<svg[^>]*>.*?<\/svg>)?Emitir factura de/.test(out);

describe("QuickEditDrawer en modo crédito (A2 · T9)", () => {
  it("la forma de pago pasa a solo lectura: «Crédito — abono en Siigo Nube», sin selector", () => {
    const out = render({ paymentMode: "credito" });
    expect(out).toContain("Crédito — abono en Siigo Nube");
    expect(out).toContain("La factura sale con vencimiento el mismo día");
    expect(out).not.toContain("Elija la forma de pago");
    expect(out).not.toMatch(/<select[^>]*id="qe-paymentMethod"/);
  });

  it("sin forma de pago de Provet el botón no se apaga por eso", () => {
    expect(emitDisabled(render({ paymentMode: "credito" }))).toBe(false);
  });

  it.each([undefined, "contado"] as const)("modo %s: igual que hoy (selector editable y botón apagado sin forma de pago)", (paymentMode) => {
    const out = render({ paymentMode });
    expect(out).toContain("Elija la forma de pago");
    expect(out).not.toContain("Crédito — abono en Siigo Nube");
    expect(emitDisabled(out)).toBe(true);
  });
});
