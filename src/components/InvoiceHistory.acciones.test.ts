// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvoiceHistory } from "@/components/InvoiceHistory";
import type { InvoiceHistoryEntry } from "@/mappers/invoiceHistory";

/** H-05 (Jean, 2026-11-21): «Ver» y «PDF» a la vista; XML y «Anular» en «⋯»; sin «Preguntar a la DIAN». H-07: vacío con «Ir a Por facturar». */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const entry = (id: string, extra: Partial<InvoiceHistoryEntry> = {}): InvoiceHistoryEntry => ({
  invoiceId: id, cufe: "abc", status: "Accepted", consultationId: `c-${id}`, paymentMethod: "Efectivo", emittedAt: new Date("2026-10-06T10:00:00Z"), patientName: "Firulais", ...extra,
});
const PAGE = { page: 1, pageSize: 15 as const, status: "All" as const, search: "", sort: null, onPageChange: () => {}, onPageSizeChange: () => {}, onStatusChange: () => {}, onSearchChange: () => {}, onSort: () => {} };

let host: HTMLDivElement, root: Root;
const render = (entries: InvoiceHistoryEntry[], props: Record<string, unknown> = {}) =>
  act(() => root.render(createElement(InvoiceHistory, { ...PAGE, entries, rows: [], total: entries.length, onAnnul: vi.fn(), onDownload: vi.fn(), onViewSnapshot: vi.fn(), ...props } as never)));
beforeEach(() => {
  (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const row = (id: string) => host.querySelector(`tr:has(td[title="${id}"])`)!;
const labels = (el: Element) => [...el.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim());
const openMenu = (id: string) => act(() => { row(id).querySelector<HTMLButtonElement>('[aria-label="Más acciones"]')!.click(); });
const menuItems = () => [...document.body.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent?.trim());

describe("InvoiceHistory — acciones (H-05)", () => {
  it("una factura aceptada muestra solo Ver, PDF y «⋯» en la fila", () => {
    render([entry("F", { documentKind: "invoice" })]);
    expect(labels(row("F"))).toEqual(["Ver lo que se envió", "Descargar PDF", "Más acciones"]);
    expect(row("F").textContent).not.toContain("Anular");
  });
  it("«⋯» trae «Descargar XML» y, al final, «Anular factura»; nada de «Preguntar a la DIAN»", () => {
    render([entry("F", { documentKind: "invoice", stampRequested: true })]);
    openMenu("F");
    expect(menuItems()).toEqual(["Descargar XML", "Anular factura"]);
  });
  it("una nota crédito no tiene XML ni anular: sin «⋯»", () => {
    render([entry("N", { documentKind: "credit_note" })]);
    expect(labels(row("N"))).toEqual(["Ver lo que se envió", "Descargar PDF"]);
  });
  it("una factura en espera o rechazada con envío pedido ya no ofrece consultar a la DIAN", () => {
    render([entry("D", { status: "Draft", stampRequested: true, documentKind: "invoice" }), entry("R", { status: "Rejected", stampRequested: true, documentKind: "invoice", dianErrors: "x" })]);
    expect(host.textContent).not.toContain("Preguntar a la DIAN");
    expect(labels(row("D"))).toEqual(["Ver lo que se envió", "Descargar PDF"]);
  });
  it("«Anular factura» llama al manejador de la fila", () => {
    const onAnnul = vi.fn();
    render([entry("F", { documentKind: "invoice", paymentMode: "contado" })], { onAnnul });
    openMenu("F");
    act(() => { [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].at(-1)!.click(); });
    expect(onAnnul).toHaveBeenCalledWith("F");
  });
});

describe("InvoiceHistory — «Anular factura» según el modo de pago (A2 · T9)", () => {
  const annulItem = () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent === "Anular factura")!;
  it.each([["crédito", { paymentMode: "credito" as const }, true], ["modo desconocido", {}, true], ["contado", { paymentMode: "contado" as const }, false]])("%s: apagado = %s", (_n, extra, disabled) => {
    render([entry("F", { documentKind: "invoice", ...extra })]);
    openMenu("F");
    expect(annulItem().disabled).toBe(disabled);
  });
});

describe("InvoiceHistory — vacío (H-07)", () => {
  it("explica qué entra y ofrece «Ir a «Por facturar»»", () => {
    const go = vi.fn();
    render([], { onGoToQueue: go });
    expect(host.textContent).toContain("queda aquí, con su estado en la DIAN y su PDF");
    expect(host.textContent).toContain("no aparece en este historial");
    const b = [...host.querySelectorAll("button")].find((x) => x.textContent === "Ir a «Por facturar»")!;
    act(() => b.click());
    expect(go).toHaveBeenCalledTimes(1);
  });
  it("con búsqueda sin resultados sigue siendo «Ningún documento coincide», sin el botón", () => {
    render([], { search: "zzz", onGoToQueue: () => {} });
    expect(host.textContent).toContain("Ningún documento coincide");
    expect(host.textContent).not.toContain("Ir a «Por facturar»");
  });
});

describe("InvoiceHistory — estado de la DIAN (H-04)", () => {
  const stateOf = (id: string) => row(id).textContent ?? "";
  const rejected = (id: string) => entry(id, { status: "Rejected", stampRequested: true, documentKind: "invoice", dianErrors: "Rechazo FAJ21: NIT inválido\nVerifique." });
  it("«Esperando respuesta» dice si ya se consultó y que la app vuelve a preguntar", () => {
    const now = new Date("2026-10-06T10:20:00Z");
    render([entry("W", { status: "Draft", stampRequested: true, documentKind: "invoice", dianCheckedAt: new Date("2026-10-06T10:16:00Z") })], { now });
    expect(stateOf("W")).toContain("Consultada hace 4 min · la app vuelve a preguntar sola");
  });
  it("más de 72 h: dice que la app dejó de preguntar y qué hacer", () => {
    render([entry("W", { status: "Draft", stampRequested: true, documentKind: "invoice", emittedAt: new Date("2026-10-01T10:00:00Z") })], { now: new Date("2026-10-06T10:00:00Z") });
    expect(stateOf("W")).toContain("La app dejó de preguntar: revise la factura en Siigo Nube con la contadora");
  });
  it("«Rechazada»: abierta no repite el mensaje en la línea; al ocultarla queda el principio del mensaje", () => {
    render([rejected("R")]);
    const rowText = () => host.querySelector(`tr:has(td[title="R"])`)!.textContent!;
    expect(rowText()).not.toContain("Rechazo FAJ21: NIT inválido…");
    const hide = [...host.querySelectorAll("button")].find((b) => b.textContent === "Ocultar motivo")!;
    act(() => hide.click());
    expect(host.textContent).not.toContain("Mensaje de la DIAN (textual)");
    expect(rowText()).toContain("Rechazo FAJ21: NIT inválido");
    expect(rowText()).toContain("Ver motivo y qué hacer");
  });
  it("«Rechazada» sin mensaje de la DIAN: lo dice, sin inventar causa", () => {
    render([entry("R", { status: "Rejected", stampRequested: true, documentKind: "invoice" })]);
    expect(stateOf("R")).toContain("La DIAN no dio un motivo. Revise la factura en Siigo Nube.");
  });
});

describe("InvoiceHistory — aviso de recibo pendiente (compacto, se oculta como el motivo)", () => {
  const credit = (id: string, extra: Partial<InvoiceHistoryEntry> = {}) => entry(id, { documentKind: "invoice", paymentMode: "credito", invoiceNumber: `FV-${id}`, ...extra });
  const notice = () => host.querySelector('[data-testid="credit-receipt-notice"]');
  it("sale abierto, de una línea: título, «Copiar número» y «Recibo hecho»; sin instrucciones ni «Abrir Siigo Nube»", () => {
    render([credit("1")], { onConfirmReceipt: async () => true });
    expect(notice()).not.toBeNull();
    expect(notice()!.textContent).toContain("Recibo de abono pendiente · FV-1");
    expect(notice()!.textContent).not.toContain("Recibo de caja");
    expect(notice()!.textContent).not.toContain("Abrir Siigo Nube");
    expect([...notice()!.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Copiar número", "Recibo hecho"]);
  });
  it("«Ocultar recibo pendiente» lo esconde y «Ver recibo pendiente» lo vuelve a mostrar", () => {
    render([credit("1")]);
    const toggle = () => [...host.querySelectorAll("button")].find((b) => /recibo pendiente$/.test(b.textContent ?? ""))!;
    expect(toggle().textContent).toBe("Ocultar recibo pendiente");
    act(() => toggle().click());
    expect(notice()).toBeNull();
    expect(toggle().textContent).toBe("Ver recibo pendiente");
    act(() => toggle().click());
    expect(notice()).not.toBeNull();
  });
  it("con el recibo hecho queda la nota fija y ya no hay botón de ocultar", () => {
    render([credit("1", { receiptConfirmedAt: new Date("2026-10-06T15:00:00Z") })]);
    expect(host.textContent).toContain("Recibo de abono hecho");
    expect(host.textContent).not.toContain("recibo pendiente");
  });
  it("«Recibo hecho» pregunta en la misma línea", () => {
    render([credit("1")], { onConfirmReceipt: async () => true });
    act(() => [...notice()!.querySelectorAll("button")].find((b) => b.textContent === "Recibo hecho")!.click());
    expect(notice()!.textContent).toContain("¿Ya hizo en Siigo Nube el recibo de abono a la FV-1, por el total?");
    expect([...notice()!.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Sí, ya lo hice", "Cancelar"]);
  });
});
