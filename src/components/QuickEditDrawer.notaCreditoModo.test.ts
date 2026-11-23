import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useSiigoCustomer", () => ({ useSiigoCustomer: () => ({ state: { status: "unavailable" }, retry: () => {} }) }));
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import type { QuickEditDetail } from "@/mappers/consultationQueue";

/**
 * El aviso de «nota crédito parcial en Provet» dice quién hace la nota: en contado la emite la app desde «Notas crédito»;
 * en crédito (`creditModeBlock.ts`: la app no la emite) se hace en Siigo Nube y se marca «Ya la hice en Siigo».
 */
const detail = (): QuickEditDetail => ({
  id: "C1", clientName: "María Pérez", identificationType: "CC", identificationNumber: "123456789", email: "a@b.co", phone: "3105550101", patientName: "Firulais",
  paymentMethod: "Efectivo", paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 1000,
  items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 1000 }], createdAt: new Date("2026-10-05T12:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: true,
});
const html = (paymentMode?: "contado" | "credito"): string => renderToStaticMarkup(createElement(QuickEditDrawer, {
  detail: detail(), isSubmitting: false, errorMessage: null, paymentMode, gate: { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit: () => {},
}));

describe("aviso de nota crédito parcial según la forma de pago", () => {
  it("crédito: la nota se hace en Siigo Nube y se marca; no dice que la app la emite", () => {
    const m = html("credito");
    expect(m).toContain("Esta consulta tiene una nota crédito parcial en Provet");
    expect(m).toContain("Siigo Nube");
    expect(m).toContain("Ya la hice en Siigo");
    expect(m).not.toContain("se emite después, aparte");
    expect(m).not.toContain("(arriba)");
  });
  it("contado: el texto de siempre", () => {
    const m = html("contado");
    expect(m).toContain("la nota crédito se emite después, aparte, desde la pestaña «Notas crédito»");
    expect(m).not.toContain("Notas crédito pendientes");
    expect(m).not.toContain("(arriba)");
    expect(m).not.toContain("Ya la hice en Siigo");
  });
  it("modo sin leer: texto neutro, no afirma quién la emite", () => {
    const m = html(undefined);
    expect(m).toContain("Esta consulta tiene una nota crédito parcial en Provet");
    expect(m).not.toContain("se emite después, aparte");
    expect(m).not.toContain("Ya la hice en Siigo");
    expect(m).not.toContain("(arriba)");
  });
});
