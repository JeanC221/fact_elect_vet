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
    expect(stateOf("W")).toContain("La app dejó de preguntar: revise la factura en Siigo Nube con el área que corresponde");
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

describe("InvoiceHistory — recibo de abono en la fila (botones junto al ojo)", () => {
  const credit = (id: string, extra: Partial<InvoiceHistoryEntry> = {}) => entry(id, { documentKind: "invoice", paymentMode: "credito", invoiceNumber: `FV-${id}`, ...extra });
  const btns = (id: string) => labels(row(id));
  const click = (id: string, text: string) => act(() => { [...row(id).querySelectorAll("button")].find((b) => b.textContent === text)!.click(); });
  it("factura aceptada a crédito sin recibo: «Copiar número» y «Recibo hecho» a la izquierda de «Ver»; sin caja bajo la fila", () => {
    render([credit("1")], { onConfirmReceipt: async () => true });
    expect(btns("1")).toEqual(["Copiar número", "Recibo hecho", "Ver lo que se envió", "Descargar PDF", "Más acciones"]);
    expect(host.querySelector('[data-testid="credit-receipt-notice"]')).toBeNull();
    expect(row("1").textContent).toContain("Recibo pendiente");
    expect(row("1").querySelector('[title^="Recibo de abono pendiente · FV-1"]')).not.toBeNull(); // el detalle, al pasar el cursor
    expect(row("1").textContent).not.toContain("Abrir Siigo Nube");
    expect(row("1").textContent).not.toContain("Recibo de caja");
  });
  it("sin acción de confirmar (celular, solo lectura): solo «Copiar número»", () => {
    render([credit("1")]);
    expect(btns("1").slice(0, 2)).toEqual(["Copiar número", "Ver lo que se envió"]);
  });
  it("esperando respuesta a crédito: «Recibo pendiente» sí, los botones todavía no (salen al aceptarla)", () => {
    render([credit("1", { status: "Draft" })], { onConfirmReceipt: async () => true });
    expect(row("1").textContent).toContain("Recibo pendiente");
    expect(btns("1")).not.toContain("Recibo hecho");
    expect(btns("1")).not.toContain("Copiar número");
  });
  it("contado, nota crédito, anulada o rechazada: nada de recibo", () => {
    render([entry("C", { documentKind: "invoice", paymentMode: "contado" }), credit("N", { documentKind: "credit_note" }), credit("A", { status: "Annulled" }), credit("R", { status: "Rejected" })], { onConfirmReceipt: async () => true });
    for (const id of ["C", "N", "A", "R"]) { expect(btns(id)).not.toContain("Recibo hecho"); expect(row(id).textContent).not.toContain("Recibo de abono"); }
  });
  it("«Recibo hecho» pregunta y ocupa toda la celda; «Cancelar» vuelve", () => {
    render([credit("1")], { onConfirmReceipt: async () => true });
    click("1", "Recibo hecho");
    expect(row("1").textContent).toContain("¿Ya hizo en Siigo Nube el recibo de abono a la FV-1, por el total?");
    expect(btns("1")).toEqual(["Sí, ya lo hice", "Cancelar"]);
    click("1", "Cancelar");
    expect(btns("1")).toContain("Recibo hecho");
  });
  it("«Sí, ya lo hice» llama a la confirmación de esa factura; si el servidor no lo guarda, vuelve a preguntar", async () => {
    const onConfirmReceipt = vi.fn(async () => false);
    render([credit("1")], { onConfirmReceipt });
    click("1", "Recibo hecho");
    await act(async () => { [...row("1").querySelectorAll("button")].find((b) => b.textContent === "Sí, ya lo hice")!.click(); });
    expect(onConfirmReceipt).toHaveBeenCalledWith("1");
    expect(btns("1")).toEqual(["Sí, ya lo hice", "Cancelar"]);
  });
  it("con el recibo hecho: chip azul con la fecha y sin botones de recibo", () => {
    render([credit("1", { receiptConfirmedAt: new Date("2026-10-06T15:00:00Z") })], { onConfirmReceipt: async () => true });
    expect(row("1").textContent).toContain("Recibo hecho · 06/10/26");
    expect(row("1").textContent).not.toContain("Recibo pendiente");
    expect(btns("1")).toEqual(["Ver lo que se envió", "Descargar PDF", "Más acciones"]);
  });
  it("«Copiar número» copia el número de factura y avisa «Copiado»", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render([credit("1")], { onConfirmReceipt: async () => true });
    await act(async () => { [...row("1").querySelectorAll("button")].find((b) => b.textContent === "Copiar número")!.click(); });
    expect(writeText).toHaveBeenCalledWith("FV-1");
    expect(btns("1")[0]).toBe("Copiado");
  });
  it("sin permiso de portapapeles lo dice, no falla en silencio", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => { throw new Error("denied"); }) }, configurable: true });
    render([credit("1")], { onConfirmReceipt: async () => true });
    await act(async () => { [...row("1").querySelectorAll("button")].find((b) => b.textContent === "Copiar número")!.click(); });
    expect(btns("1")[0]).toBe("No se pudo copiar");
  });
});

describe("InvoiceHistory — «Anular» apagado: una línea y el detalle al pasar el cursor", () => {
  it("a crédito: texto corto visible y el texto completo en el título", () => {
    render([entry("F", { documentKind: "invoice", paymentMode: "credito" })]);
    const note = host.querySelector('[data-testid="annul-blocked-note"]')!;
    expect(note.textContent).toBe("A crédito: anúlela en Siigo Nube con el área que corresponde.");
    expect(note.getAttribute("title")).toContain("tiene (o tendrá) un recibo de abono en Siigo");
  });
  it("forma de pago sin confirmar: texto corto propio", () => {
    render([entry("F", { documentKind: "invoice" })]);
    expect(host.querySelector('[data-testid="annul-blocked-note"]')!.textContent).toBe("Forma de pago sin confirmar: anúlela en Siigo Nube con el área que corresponde.");
  });
});

describe("InvoiceHistory — celular (tarjetas): el recibo pendiente se ve", () => {
  it("la tarjeta de una factura a crédito aceptada sin recibo trae «Recibo pendiente» (sin botones de recibo)", () => {
    (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    act(() => root.unmount()); root = createRoot(host);
    render([entry("1", { documentKind: "invoice", paymentMode: "credito", invoiceNumber: "FV-1" })]);
    expect(host.textContent).toContain("Recibo pendiente");
    expect([...host.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("Recibo hecho");
  });
});

describe("InvoiceHistory — columna «Pago»: cómo se emitió (modo guardado en la factura)", () => {
  const cell = (id: string) => [...row(id).querySelectorAll("td")][4].textContent;
  it("a crédito, de contado y sin confirmar; ya no la forma de pago de Provet", () => {
    render([
      entry("C", { documentKind: "invoice", paymentMode: "credito", paymentMethod: "Crédito" }),
      entry("E", { documentKind: "invoice", paymentMode: "contado", paymentMethod: "Efectivo" }),
      entry("U", { documentKind: "invoice", paymentMethod: "Efectivo" }),
    ]);
    expect(cell("C")).toBe("A crédito");
    expect(cell("E")).toBe("De contado");
    expect(cell("U")).toBe("Sin confirmar");
    expect(host.querySelector("table")!.textContent).not.toContain("Efectivo");
  });
  it("una nota crédito no tiene modo de emisión: «—»", () => {
    render([entry("N", { documentKind: "credit_note", paymentMethod: "Efectivo" })]);
    expect(cell("N")).toBe("—");
  });
  it("el encabezado ordena por el modo, no por la forma de pago", () => {
    const onSort = vi.fn();
    render([entry("E", { documentKind: "invoice", paymentMode: "contado" })], { onSort });
    const th = [...host.querySelectorAll("th button")].find((b) => b.textContent?.includes("Pago"))!;
    act(() => (th as HTMLButtonElement).click());
    expect(onSort).toHaveBeenCalledWith("paymentMode");
  });
});

describe("InvoiceHistory — chip del estado del recibo (azul = hecho, ámbar = pendiente)", () => {
  const credit = (id: string, extra: Partial<InvoiceHistoryEntry> = {}) => entry(id, { documentKind: "invoice", paymentMode: "credito", invoiceNumber: `FV-${id}`, ...extra });
  const chip = (id: string) => [...row(id).querySelectorAll("span")].find((s) => /^Recibo (pendiente|hecho)/.test(s.textContent ?? ""))!;
  it("pendiente: ámbar; hecho: azul (info), nunca el verde de «Aceptada»", () => {
    render([credit("P"), credit("H", { receiptConfirmedAt: new Date("2026-10-06T15:00:00Z") })]);
    expect(chip("P").className).toContain("status-draft");
    expect(chip("H").className).toContain("info");
    expect(chip("H").className).not.toContain("status-accepted");
    expect(chip("H").textContent).toBe("Recibo hecho · 06/10/26");
  });
  it("contado, nota crédito, anulada y rechazada no llevan chip de recibo", () => {
    render([entry("C", { documentKind: "invoice", paymentMode: "contado" }), credit("N", { documentKind: "credit_note" }), credit("A", { status: "Annulled" }), credit("R", { status: "Rejected" })]);
    for (const id of ["C", "N", "A", "R"]) expect(row(id).textContent).not.toMatch(/Recibo (pendiente|hecho)/);
  });
});

describe("InvoiceHistory — filtro «Recibos hechos»", () => {
  it("sale con su conteo solo si hay recibos hechos (o si es el elegido), junto a «Recibos por hacer»", () => {
    render([entry("1")], { receipts: { count: 2, total: 1000, done: 5 } });
    const labels = [...host.querySelectorAll("button")].map((b) => b.textContent);
    expect(labels).toContain("Recibos por hacer (2)");
    expect(labels).toContain("Recibos hechos (5)");
    act(() => root.render(createElement(InvoiceHistory, { ...PAGE, entries: [entry("1")], rows: [], total: 1, receipts: { count: 2, total: 1000, done: 0 } } as never)));
    expect([...host.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("Recibos hechos (0)");
  });
  it("al elegirlo se muestra la tabla completa (con sus chips), no la de «Recibos por hacer»", () => {
    render([entry("H", { documentKind: "invoice", paymentMode: "credito", receiptConfirmedAt: new Date("2026-10-06T15:00:00Z") })], { status: "ReceiptsDone", receipts: { count: 0, total: 0, done: 1 } });
    expect(host.textContent).toContain("Estado en la DIAN");
    expect(row("H").textContent).toContain("Recibo hecho · 06/10/26");
  });
  it("sin ninguno: lo dice con sus palabras", () => {
    render([], { status: "ReceiptsDone", receipts: { count: 0, total: 0, done: 0 } });
    expect(host.textContent).toContain("Todavía no hay recibos hechos.");
  });
});
