import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuickEditIdentityAids } from "@/components/QuickEditIdentityAids";
import { initialValues } from "@/mappers/emissionEligibility";
import type { QuickEditDetail } from "@/mappers/consultationQueue";

const detail: QuickEditDetail = {
  id: "C1", clientName: "María Pérez", identificationType: "CC", identificationNumber: "123456789", email: "a@b.co", phone: "3105550101",
  patientName: "Firulais", paymentMethod: "Efectivo", paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 85000,
  items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }], createdAt: new Date("2026-10-05T12:00:00Z"),
  totalMismatch: null, fullyReversed: false,
};

describe("V4.3 · ayudas de identidad del cajón", () => {
  it("al abrir (sin lectura de Siigo aún) conserva «Consumidor final» y no muestra aviso", () => {
    const html = renderToStaticMarkup(createElement(QuickEditIdentityAids, { values: initialValues(detail), onApply: () => {} }));
    expect(html).toContain("Consumidor final");
    expect(html).not.toContain("siigo-customer-notice");
  });
});
