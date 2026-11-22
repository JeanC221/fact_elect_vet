import { describe, expect, it } from "vitest";
import { FINAL_CONSUMER_PATCH, isFinalConsumerForm } from "@/mappers/documentOverride";
import { emissionBlockers, formErrors, initialValues } from "@/mappers/emissionEligibility";
import type { QuickEditDetail } from "@/mappers/consultationQueue";

/**
 * V4.2 · «Consumidor final». Moved from `QuickEditFinalConsumer.test.ts` by Plan CF · CF7 (H9): the button became the
 * third option of the drawer's selector and the patch moved to `documentOverride.ts`, unchanged. The drawer side is in
 * `QuickEditDrawer.estados.test.ts` / `.interaccion.test.ts`.
 */
const detail: QuickEditDetail = {
  id: "C1", clientName: "María Pérez", identificationType: "CC", identificationNumber: "123456789", email: "a@b.co", phone: "3105550101",
  patientName: "Firulais", paymentMethod: "Efectivo", paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 85000,
  items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }], createdAt: new Date("2026-10-05T12:00:00Z"),
  totalMismatch: null, fullyReversed: false,
  customer: { firstName: "María", lastName: "Pérez", organizationName: "", customerType: "0", street: "Cra 15 #92-38", city: "Medellín" },
};
const gate = { mode: "production", modeConfirmed: true, canEmit: true, reason: null } as never;

describe("V4.2 · «Consumidor final» (patch del selector)", () => {
  it("el preset fija el documento 222222222222 de la DIAN, sin tocar correo, teléfono, monto ni forma de pago", () => {
    expect(FINAL_CONSUMER_PATCH.identificationNumber).toBe("222222222222");
    expect(FINAL_CONSUMER_PATCH.identificationType).toBe("CC");
    expect(FINAL_CONSUMER_PATCH.personType).toBe("Person");
    expect(FINAL_CONSUMER_PATCH.name).toBe("Consumidor Final");
    for (const k of ["email", "phone", "paidAmount", "paymentMethod", "netConfirmed"]) expect(FINAL_CONSUMER_PATCH).not.toHaveProperty(k);
  });

  it("el formulario con el preset pasa el esquema estricto (no reabre la CC laxa)", () => {
    expect(formErrors({ ...initialValues(detail), ...FINAL_CONSUMER_PATCH })).toEqual({});
  });

  it("con el preset aplicado el cajón no queda bloqueado (D28 es solo del «Facturar» directo y sigue en quickEmitReadiness.test)", () => {
    const values = { ...initialValues(detail), ...FINAL_CONSUMER_PATCH };
    const blockers = emissionBlockers({ detail, values, gate, isSubmitting: false, documentTypeId: 1, sellerId: 1 } as never);
    expect(blockers.map((b) => b.code)).not.toContain("D28");
  });

  it("el selector lee «Consumidor final» con la misma prueba de D28 (solo dígitos)", () => {
    expect(isFinalConsumerForm({ identificationNumber: "222222222222" })).toBe(true);
    expect(isFinalConsumerForm({ identificationNumber: "222.222.222.222" })).toBe(true);
    expect(isFinalConsumerForm({ identificationNumber: "123456789" })).toBe(false);
  });
});
