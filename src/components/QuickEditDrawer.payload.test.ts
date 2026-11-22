// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";
import { buildInvoicePayloadFromQuickEdit, type QuickEditDetail, type QuickEditFormValues } from "@/mappers/consultationQueue";

/**
 * Plan CF · CF7 — the payload the drawer submits, captured with the drawer BEFORE the option-B redesign and fixed in
 * `__snapshots__`. The redesign changes what is shown, never what is sent: the three forms (existing customer, new
 * customer, «Consumidor final») must keep producing the same `POST /v1/invoices` body byte for byte.
 */
let siigo: SiigoCustomerState = { status: "idle" };
vi.mock("@/hooks/useSiigoCustomer", () => ({ useSiigoCustomer: () => ({ state: siigo, retry: () => {} }) }));
const { QuickEditDrawer } = await import("@/components/QuickEditDrawer");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const detail: QuickEditDetail = {
  id: "11260004512", clientName: "María José Pérez Gómez", identificationType: "CC", identificationNumber: "123456789",
  email: "a@b.co", phone: "3105550101", patientName: "Firulais", paymentMethod: "Efectivo",
  paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }], total: 85000,
  items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }], createdAt: new Date("2026-10-05T12:00:00Z"),
  totalMismatch: null, fullyReversed: false,
  customer: { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "Cra 15 #92-38", city: "Medellín" },
};
const options = { mapping: { items: [{ provetCode: "P1", siigoProductId: "ID-P1" }], payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }], version: 1, updatedAt: "2026-10-07T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 1 }, siigoProducts: [{ id: "ID-P1", code: "P1", name: "Consulta" }], mode: "sandbox" as const, documentTypeId: 1, sellerId: 1 };

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-22T15:00:00Z"));
  (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

function submitted(state: SiigoCustomerState, before: () => void = () => {}): QuickEditFormValues {
  siigo = state;
  const onSubmit = vi.fn();
  act(() => root.render(createElement(QuickEditDrawer, {
    detail, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1, defaultCity: "barranquilla", defaultFiscalResponsibility: "R-99-PN",
    gate: { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit,
  })));
  act(before);
  act(() => { document.body.querySelector<HTMLButtonElement>('[data-testid="emit-button"]')!.click(); });
  expect(onSubmit).toHaveBeenCalledTimes(1);
  return onSubmit.mock.calls[0][0] as QuickEditFormValues;
}
const payload = (v: QuickEditFormValues) => buildInvoicePayloadFromQuickEdit([], [], [], detail.id, v, options, detail);
/** The «Consumidor final» control: a button before the redesign, an option of the selector after it. */
const pickFinalConsumer = () => {
  const el = [...document.body.querySelectorAll<HTMLElement>("button, label")].find((e) => e.textContent?.trim() === "Consumidor final")!;
  el.click();
};

describe("CF7 · el payload del cajón no cambia", () => {
  it("cliente existente en Siigo", () => {
    expect(payload(submitted({ status: "found", name: "María José Pérez Gómez", emails: ["a@b.co"] }))).toMatchSnapshot();
  });
  it("cliente nuevo en Siigo", () => {
    expect(payload(submitted({ status: "not_found" }))).toMatchSnapshot();
  });
  it("consumidor final", () => {
    const values = submitted({ status: "not_found" }, pickFinalConsumer);
    expect(values.identificationNumber).toBe("222222222222");
    expect(payload(values)).toMatchSnapshot();
  });
});
