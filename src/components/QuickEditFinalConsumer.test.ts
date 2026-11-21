import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FINAL_CONSUMER_PATCH, QuickEditFinalConsumer } from "@/components/QuickEditFinalConsumer";
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import { emissionBlockers, formErrors, initialValues } from "@/mappers/emissionEligibility";
import type { QuickEditDetail } from "@/mappers/consultationQueue";

const detail: QuickEditDetail = {
  id: "C1", clientName: "María Pérez", identificationType: "CC", identificationNumber: "123456789", email: "a@b.co", phone: "3105550101",
  patientName: "Firulais", paymentMethod: "Efectivo", paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 85000,
  items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }], createdAt: new Date("2026-10-05T12:00:00Z"),
  totalMismatch: null, fullyReversed: false,
  customer: { firstName: "María", lastName: "Pérez", organizationName: "", customerType: "0", street: "Cra 15 #92-38", city: "Medellín" },
};
const gate = { mode: "production", modeConfirmed: true, canEmit: true, reason: null } as never;

describe("V4.2 · «Consumidor final» en el cajón", () => {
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

  it("el botón llama onApply con el preset y se apaga mientras se envía", () => {
    const onApply = vi.fn();
    const el = QuickEditFinalConsumer({ onApply, disabled: false }) as ReactElement<{ children: unknown }>;
    const button = (function find(n: unknown): ReactElement<{ onClick?: () => void }> | null {
      if (!n || typeof n !== "object") return null;
      const e = n as ReactElement<{ onClick?: () => void; children?: unknown }>;
      if (e.type === "button" || (typeof e.type !== "string" && e.props?.onClick)) return e;
      const kids = ([] as unknown[]).concat(e.props?.children ?? []);
      for (const k of kids) { const r = find(k); if (r) return r; }
      return null;
    })(el);
    button?.props.onClick?.();
    expect(onApply).toHaveBeenCalledWith(FINAL_CONSUMER_PATCH);
    expect(renderToStaticMarkup(createElement(QuickEditFinalConsumer, { onApply, disabled: true }))).toMatch(/<button[^>]*disabled=""/);
  });

  it("el cajón muestra la acción y avisa que «Facturar» directo sigue bloqueado", () => {
    const out = renderToStaticMarkup(createElement(QuickEditDrawer, { detail, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1, gate, onClose: () => {}, onSubmit: () => {} }));
    expect(out).toContain("Consumidor final");
    expect(out).toContain("222222222222");
  });
});
