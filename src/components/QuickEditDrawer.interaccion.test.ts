// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";
import type { QuickEditDetail, QuickEditFormValues } from "@/mappers/consultationQueue";

/** Plan CF · CF7 — the drawer's own interactions: selector, ✎ on the document and a quick fix that opens a hidden field (H11). */
let siigo: SiigoCustomerState = { status: "found", name: "María José Pérez Gómez", emails: ["a@b.co"] };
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

let host: HTMLDivElement, root: Root, onSubmit: ReturnType<typeof vi.fn<(v: QuickEditFormValues) => void>>;
const mount = (over: Record<string, unknown> = {}) => act(() => root.render(createElement(QuickEditDrawer, {
  detail, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1, onSubmit,
  gate: { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, ...over,
})));
beforeEach(() => {
  (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); onSubmit = vi.fn<(v: QuickEditFormValues) => void>();
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const q = <T extends Element>(sel: string) => document.body.querySelector<T>(sel);
const byText = (sel: string, text: string) => [...document.body.querySelectorAll<HTMLElement>(sel)].find((e) => e.textContent?.trim() === text)!;
const block = () => q<HTMLElement>('[data-testid="customer-block"]')!;
/** React listens to `input` for controlled fields: set the native value, then dispatch. */
const type = (el: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
const emit = (): QuickEditFormValues => { act(() => q<HTMLButtonElement>('[data-testid="emit-button"]')!.click()); return onSubmit.mock.calls.at(-1)![0]; };

describe("CF7 · interacciones del cajón", () => {
  it("Consumidor final y vuelta: el selector aplica el mismo patch y «Facturar a nombre del cliente de Provet» lo deshace", () => {
    mount();
    act(() => byText("label", "Consumidor final").click());
    expect(block().dataset.state).toBe("final_consumer");
    act(() => byText("button", "Facturar a nombre del cliente de Provet").click());
    expect(block().dataset.state).toBe("existing");
    expect(emit()).toMatchObject({ identificationNumber: "123456789", firstName: "María José", lastName: "Pérez Gómez" });
  });

  it("✎ cambia el documento: vacía nombre y correo, marca «Distinto de Provet» y «Volver al de Provet» restaura", () => {
    mount();
    act(() => q<HTMLButtonElement>('[aria-label="Cambiar el documento"]')!.click());
    type(q<HTMLInputElement>("#qe-identificationNumber")!, "900123456");
    expect(block().textContent).toContain("Distinto de Provet (CC 123456789)");
    expect(q<HTMLButtonElement>('[data-testid="emit-button"]')!.disabled).toBe(true); // Zod still demands the name (opción A)
    act(() => byText("button", "Volver al de Provet").click());
    expect(block().textContent).not.toContain("Distinto de Provet");
    expect(emit()).toMatchObject({ identificationNumber: "123456789", name: "María José Pérez Gómez", email: "a@b.co" });
  });

  it("H11: «Corregir el correo» de un error abre el campo oculto del cliente existente", () => {
    mount({ errorMessage: "El correo no es válido", errorQuickAction: "edit_email" });
    expect(q("#qe-email")).toBeNull();
    act(() => byText("button", "Corregir el correo").click());
    expect(q("#qe-email")).not.toBeNull();
  });
});

describe("CF7 · venta de mostrador con el documento genérico en Provet", () => {
  it("elegir «Persona» abre el documento vacío para escribir el del cliente (no vuelve a 222222222222)", () => {
    mount({ detail: { ...detail, identificationNumber: "222222222222", clientName: "Consumidor Final", customer: undefined } });
    expect(block().dataset.state).toBe("final_consumer");
    act(() => byText("label", "Persona").click());
    expect(block().dataset.state).not.toBe("final_consumer");
    const input = q<HTMLInputElement>("#qe-identificationNumber")!;
    expect(input.value).toBe("");
    type(input, "1045789632");
    expect(q<HTMLInputElement>("#qe-identificationNumber")!.value).toBe("1045789632");
  });
});
