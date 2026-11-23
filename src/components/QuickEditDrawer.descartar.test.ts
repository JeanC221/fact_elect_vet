// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";
import type { QuickEditDetail } from "@/mappers/consultationQueue";

/** Plan UX · UX2 (F-05) — closing the drawer with changes not sent asks before discarding them. */
const siigo: SiigoCustomerState = { status: "found", name: "María José Pérez Gómez", emails: ["a@b.co"] };
vi.mock("@/hooks/useSiigoCustomer", () => ({ useSiigoCustomer: () => ({ state: siigo, retry: () => {} }) }));
const { QuickEditDrawer } = await import("@/components/QuickEditDrawer");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const detail: QuickEditDetail = {
  id: "11260004512", clientName: "María José Pérez Gómez", identificationType: "CC", identificationNumber: "123456789",
  email: "a@b.co", phone: "3105550101", patientName: "Firulais", paymentMethod: "Efectivo",
  paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 85000,
  items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }], createdAt: new Date("2026-10-05T12:00:00Z"),
  totalMismatch: null, fullyReversed: false,
  customer: { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "Cra 15 #92-38", city: "Medellín" },
};

let host: HTMLDivElement, root: Root;
const onClose = vi.fn();
const mount = (over: Record<string, unknown> = {}) => act(() => root.render(createElement(QuickEditDrawer, {
  detail, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1, onSubmit: () => {},
  gate: { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: null } as never, onClose, ...over,
})));
beforeEach(() => {
  (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  onClose.mockClear(); host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const q = <T extends Element>(sel: string) => document.body.querySelector<T>(sel);
const byText = (text: string) => [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((e) => e.textContent?.trim() === text)!;
const closeX = () => q<HTMLButtonElement>('aside[role="dialog"] header button[aria-label="Cerrar"]')!;
const editDocument = () => act(() => {
  q<HTMLButtonElement>('[aria-label="Cambiar el documento"]')!.click();
});
const type = (el: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
});

describe("UX2 · F-05 — cajón de facturar", () => {
  it("tal como vino de Provet: la X cierra sin preguntar", () => {
    mount();
    act(() => closeX().click());
    expect(q('[role="alertdialog"]')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("con el documento corregido: la X pregunta; «Seguir editando» conserva lo escrito", () => {
    mount();
    editDocument();
    type(q<HTMLInputElement>("#qe-identificationNumber")!, "900123456");
    act(() => closeX().click());
    expect(q('[role="alertdialog"]')?.textContent).toContain("¿Descartar los cambios de esta factura?");
    expect(onClose).not.toHaveBeenCalled();
    act(() => byText("Seguir editando").click());
    expect(q<HTMLInputElement>("#qe-identificationNumber")!.value).toBe("900123456");
    act(() => closeX().click());
    act(() => byText("Descartar cambios").click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("una lectura nueva de Provet con otro total no cuenta como cambio: la X cierra sin preguntar", () => {
    mount();
    mount({ detail: { ...detail, total: 90000, items: [{ ...detail.items[0], lineTotal: 90000 }] } });
    act(() => closeX().click());
    expect(q('[role="alertdialog"]')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("la ciudad por defecto que llega tarde no cuenta como cambio", () => {
    mount({ detail: { ...detail, customer: { ...detail.customer!, city: "" } } });
    mount({ detail: { ...detail, customer: { ...detail.customer!, city: "" } }, defaultCity: "05001" });
    act(() => closeX().click());
    expect(q('[role="alertdialog"]')).toBeNull();
  });
  it("con la emisión retenida (resultado sin confirmar) cerrar no pregunta", () => {
    mount({ emissionBlocked: true });
    editDocument();
    type(q<HTMLInputElement>("#qe-identificationNumber")!, "900123456");
    act(() => byText("Cerrar el panel").click());
    expect(q('[role="alertdialog"]')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
