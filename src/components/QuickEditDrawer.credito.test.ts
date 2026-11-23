import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Plan CF · CF7: these tests predate the Siigo-driven customer block. They run with the read «sin confirmar», the state
// that keeps every customer field open and E-02 (errors after a touch): the drawer as it behaved before. The other
// states are covered by `QuickEditDrawer.estados.test.ts`.
vi.mock("@/hooks/useSiigoCustomer", () => ({ useSiigoCustomer: () => ({ state: { status: "unavailable" }, retry: () => {} }) }));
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
const emitDisabled = (out: string) => /<button[^>]*disabled=""[^>]*>(<svg[^>]*>.*?<\/svg>)?Emitir factura</.test(out); // CF7: no amount

describe("QuickEditDrawer en modo crédito (A2 · T9)", () => {
  // CF7 (decision 10): the ledger «Forma ··· Crédito» with «Recibo pendiente» replaces «Crédito — abono en Siigo Nube».
  it("la forma de pago pasa a solo lectura: «Forma ··· Crédito» y «Recibo pendiente», sin selector", () => {
    const out = render({ paymentMode: "credito" });
    expect(out).toContain("Crédito");
    expect(out).toContain("Recibo pendiente");
    expect(out).toContain("Después de emitir, registre el abono en Siigo");
    expect(out).not.toContain("Elija el medio de pago");
    expect(out).not.toMatch(/<select[^>]*id="qe-paymentMethod"/);
  });

  it("sin forma de pago de Provet el botón no se apaga por eso", () => {
    expect(emitDisabled(render({ paymentMode: "credito" }))).toBe(false);
  });

  it.each([undefined, "contado"] as const)("modo %s: igual que hoy (selector editable y botón apagado sin forma de pago)", (paymentMode) => {
    const out = render({ paymentMode });
    expect(out).toContain("Elija el medio de pago");
    expect(out).not.toContain("Recibo pendiente");
    expect(emitDisabled(out)).toBe(true);
  });
});
