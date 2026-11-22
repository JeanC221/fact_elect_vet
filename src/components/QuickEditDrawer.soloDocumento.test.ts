import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";
import type { QuickEditDetail } from "@/mappers/consultationQueue";

/** Plan CE · CE5 — the drawer with the «solo documento» switch: one render per state, Siigo's read mocked. */
let siigo: SiigoCustomerState = { status: "idle" };
vi.mock("@/hooks/useSiigoCustomer", () => ({ useSiigoCustomer: () => ({ state: siigo, retry: () => {} }) }));
const footer = vi.hoisted(() => ({ onSubmit: null as null | (() => void) }));
vi.mock("./DrawerFooter", async (orig) => {
  const actual = await orig<typeof import("./DrawerFooter")>();
  return { ...actual, DrawerFooter: (p: { onSubmit: () => void }) => { footer.onSubmit = p.onSubmit; return null; } };
});
const { QuickEditDrawer } = await import("@/components/QuickEditDrawer");

const person = { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "", city: "" };
const detail = (over: Partial<QuickEditDetail> = {}): QuickEditDetail => ({
  id: "11260004512", clientName: "María José Pérez Gómez", identificationType: "CC", identificationNumber: "123456789",
  email: "", phone: "", patientName: "Firulais", paymentMethod: "Efectivo",
  paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 85000,
  items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }], createdAt: new Date("2026-10-05T12:00:00Z"),
  totalMismatch: null, fullyReversed: false, customer: person, ...over,
});
const render = (state: SiigoCustomerState, over: Record<string, unknown> = {}, d: QuickEditDetail = detail()) => {
  siigo = state;
  footer.onSubmit = null;
  return renderToStaticMarkup(createElement(QuickEditDrawer, {
    detail: d, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1,
    gate: { mode: "production", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit: () => {}, ...over,
  }));
};
// The footer is mocked: the button's state is read from the props it got.
const found: SiigoCustomerState = { status: "found", name: "CARLOS ANDRES CONSUEGRA PRIMO", emails: ["carlos@x.co"] };
const FIELDS = ["qe-firstName", "qe-lastName", "qe-name", "qe-email", "qe-address", "qe-cityKey", "qe-fiscalResponsibility"];

describe("CE5 · cajón con la bandera «solo documento»", () => {
  it("bandera encendida + existente con correo: ningún campo, nota de la variante y sin errores de dirección", () => {
    const out = render(found, { customerIdOnly: true });
    expect(out).toContain('data-state="existing_diff"');
    for (const id of FIELDS) expect(out).not.toContain(`id="${id}"`);
    expect(out).not.toContain("-err");
    expect(out).toContain("La factura sale con los datos de Siigo");
  });

  it("también cuando Provet trae el mismo nombre (estado «existente»)", () => {
    const out = render({ status: "found", name: "María José Pérez Gómez", emails: ["a@b.co"] }, { customerIdOnly: true });
    expect(out).toContain('data-state="existing"');
    for (const id of FIELDS) expect(out).not.toContain(`id="${id}"`);
    expect(out).toContain("La factura sale con los datos de Siigo");
  });

  it("bandera apagada o ausente: el cajón es el de hoy (opción A: pide la dirección que falta)", () => {
    for (const over of [{}, { customerIdOnly: false }]) {
      const out = render(found, over);
      expect(out).toContain('id="qe-address"');
      expect(out).not.toContain("La factura sale con los datos de Siigo");
    }
  });

  it("bandera encendida: el cuerpo se arma igual que el cajón (customerRef llega a onSubmit)", () => {
    const calls: unknown[][] = [];
    render(found, { customerIdOnly: true, onSubmit: (...a: unknown[]) => calls.push(a) });
    footer.onSubmit?.();
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toEqual({ enabled: true, siigo: found });
  });

  it("bandera apagada: onSubmit no recibe customerRef", () => {
    const calls: unknown[][] = [];
    render(found, { onSubmit: (...a: unknown[]) => calls.push(a) });
    footer.onSubmit?.();
    expect(calls[0][1]).toBeNull();
  });

  it("cliente nuevo con la bandera encendida: pide todo, como hoy", () => {
    const out = render({ status: "not_found" }, { customerIdOnly: true });
    expect(out).toContain('id="qe-address"');
    expect(out).not.toContain("La factura sale con los datos de Siigo");
  });

  it("existente SIN correo en Siigo (P-CE2): cuerpo completo, campo de dirección y aviso de hoy", () => {
    const out = render({ status: "found", name: "María José Pérez Gómez", emails: [] }, { customerIdOnly: true });
    expect(out).toContain('data-state="existing_no_email"');
    expect(out).toContain('id="qe-address"');
    expect(out).not.toContain("La factura sale con los datos de Siigo");
  });

  it("sin confirmar con la bandera encendida: todo como hoy", () => {
    const out = render({ status: "unavailable" }, { customerIdOnly: true });
    expect(out).toContain('id="qe-address"');
    expect(out).not.toContain("La factura sale con los datos de Siigo");
  });

  it("consumidor final: sin campos y sin la nota de la variante", () => {
    const out = render(found, { customerIdOnly: true }, detail({ identificationNumber: "222222222222" }));
    expect(out).toContain('data-state="final_consumer"');
    expect(out).not.toContain("La factura sale con los datos de Siigo");
  });

  it("un teléfono inválido de Provet sigue bloqueando y sigue visible (D21)", () => {
    const out = render(found, { customerIdOnly: true }, detail({ phone: "12345" }));
    expect(out).toContain('id="qe-phone"');
    expect(out).toContain('id="qe-phone-err"');
    expect(out).not.toContain('id="qe-address"');
  });
});
