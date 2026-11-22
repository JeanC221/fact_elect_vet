import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import { reviewTitle } from "@/components/QueueRowActions";
import type { ConsultationQueueRow, QuickEditDetail } from "@/mappers/consultationQueue";

/** Plan O · O2: a closed consultation with total $ 0 (courtesy control) cannot be billed (D24); the screens must say so instead of «Cuadra». */
const ZERO_TEXT = "Total $ 0 · nada que facturar";
const person = { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "Calle 80", city: "Barranquilla" };

function row(over: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow {
  return {
    id: "C1", clientId: "K1", clientName: "María José Pérez Gómez", clientDoc: "CC 123456789", customer: person, identificationType: "CC", identificationNumber: "123456789",
    email: "a@b.co", phone: "3105550101", items: [], patientName: "Firulais", total: 0, paymentMethod: "Efectivo", provetStatus: "closed",
    createdAt: new Date("2026-10-30T15:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false,
    queueState: { state: "PENDIENTE", reason: null, message: null }, ...over,
  };
}
function detail(over: Partial<QuickEditDetail> = {}): QuickEditDetail {
  return {
    id: "C1", clientName: "María José Pérez Gómez", identificationType: "CC", identificationNumber: "123456789", email: "a@b.co", phone: "3105550101",
    patientName: "Firulais", paymentMethod: "Efectivo", paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 0, items: [],
    createdAt: new Date("2026-10-30T15:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false, customer: person, ...over,
  };
}
const drawer = (d: QuickEditDetail): string => renderToStaticMarkup(createElement(QuickEditDrawer, {
  detail: d, isSubmitting: false, errorMessage: null, gate: { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit: () => {},
}));

describe("O2 — the drawer with total $ 0", () => {
  const out = drawer(detail());
  it("says why, in «Para emitir falta»", () => {
    expect(out).toContain('data-testid="missing-reasons"');
    expect(out).toContain(ZERO_TEXT);
  });
  it("does not say «Cuadra»", () => expect(out).not.toContain("Cuadra"));
  it("the emit button stays off", () => expect(out).toMatch(/data-testid="emit-button"[^>]*disabled=""|disabled=""[^>]*data-testid="emit-button"/));
});

describe("O2 — total > 0 is unchanged", () => {
  const out = drawer(detail({ total: 50000, items: [{ id: "i1", code: "X", name: "Consulta", quantity: 1, unitPrice: 50000, total: 50000 } as never] }));
  it("no zero-total text", () => expect(out).not.toContain(ZERO_TEXT));
  // CF7 (H7, decision 7): a matching payment no longer prints «Cuadra»; the drawer shows its one price instead.
  it("«Total factura» is shown", () => expect(out).toContain('data-testid="drawer-total"'));
});

describe("O2 — the row's tooltip", () => {
  it("total $ 0: explains it", () => expect(reviewTitle(row())).toContain(ZERO_TEXT));
  it("total > 0: no zero-total text", () => expect(reviewTitle(row({ total: 1000 }))).toBeUndefined());
  it("pending keeps its own text", () => expect(reviewTitle(row({ provetStatus: "pending" }))).toContain("no está finalizada"));
  it("fully reversed keeps its own text", () => expect(reviewTitle(row({ fullyReversed: true }))).toContain("revertida por completo"));
});
