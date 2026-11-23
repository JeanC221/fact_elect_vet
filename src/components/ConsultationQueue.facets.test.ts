// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConsultationQueue } from "@/components/ConsultationQueue";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

/** Estado y Tipo dentro de la cola: se aplican dentro de la vista, las cuentas los siguen y «Quitar filtros» los borra. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mk = (id: string, extra: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow => ({
  id, consultationId: "k", clientId: "c", clientName: `Cliente ${id}`, clientDoc: "1", identificationType: "CC", identificationNumber: "1", email: "", phone: "", items: [],
  patientName: "Toby", total: 1000, paymentMethod: "Efectivo", provetStatus: "closed", createdAt: new Date("2026-10-05T12:00:00Z"), finalizedAt: "2026-10-05T13:00:00Z",
  totalMismatch: null, fullyReversed: false, hasCreditNote: false, queueState: { state: "PENDIENTE", reason: null, message: null }, ...extra,
} as never);
// UX10 (C-03): «Lista», «Falta mapear» y «Sin finalizar» son vistas; el menú Estado solo ofrece Revisar en Siigo, Nota crédito, En edición y Emitiendo.
const ROWS = [mk("R1"), mk("R2", { consultationId: null }), mk("M1"), mk("M2", { consultationId: null }), mk("N1", { hasCreditNote: true }), mk("N2", { hasCreditNote: true, consultationId: null }),
  mk("E1", { provetStatus: "pending", consultationId: null, finalizedAt: null, queueState: { state: "EN_EDICION", reason: null, message: null } as never })];
const UNMAPPED = new Map([["M1", 1], ["M2", 2]]);

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  act(() => root.render(createElement(ConsultationQueue, { rows: ROWS, unmappedByRow: UNMAPPED })));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const btn = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.startsWith(text) && !b.disabled)!;
const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
const shown = () => [...host.querySelectorAll("tbody td[title]")].map((td) => td.getAttribute("title"));
const item = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]')].find((b) => b.textContent?.includes(text))!;
const pick = (menu: string, option: string) => { click(btn(menu)); click(item(option)); };

describe("ConsultationQueue — filtros de Estado y Tipo", () => {
  it("sin filtros: Listas con sus 6 filas y sin «Quitar filtros»", () => {
    expect(shown()).toEqual(["R1", "R2", "M1", "M2", "N1", "N2"]);
    expect(btn("Listas por facturar").textContent).toBe("Listas por facturar (6)");
    expect(btn("Quitar filtros")).toBeUndefined();
  });
  it("un estado filtra dentro de la vista y las cuentas lo siguen", () => {
    pick("Estado", "Nota crédito");
    expect(shown().sort()).toEqual(["N1", "N2"]);
    expect(btn("Listas por facturar").textContent).toBe("Listas por facturar (2)");
    expect(btn("Estado (1)")).toBeDefined();
    expect(btn("Quitar filtros")).toBeDefined();
  });
  it("Tipo se cruza con Estado", () => {
    pick("Estado", "Nota crédito");
    pick("Tipo", "Venta de mostrador");
    expect(shown()).toEqual(["N2"]);
    expect(btn("Listas por facturar").textContent).toBe("Listas por facturar (1)");
  });
  it("«Quitar filtros» borra los dos", () => {
    pick("Estado", "Nota crédito");
    pick("Tipo", "Consulta");
    click(btn("Quitar filtros"));
    expect(shown()).toEqual(["R1", "R2", "M1", "M2", "N1", "N2"]);
    expect(btn("Estado (")).toBeUndefined();
    expect(btn("Quitar filtros")).toBeUndefined();
  });
  it("«En edición» está apagada en Listas y se enciende en Todas", () => {
    click(btn("Estado"));
    expect(item("En edición").disabled).toBe(true);
    click(btn("Todas"));
    click(btn("Estado"));
    expect(item("En edición").disabled).toBe(false);
    click(item("En edición"));
    expect(shown()).toEqual(["E1"]);
  });
  it("sin filas con esos filtros: lo dice y ofrece quitarlos, no «No hay consultas por facturar»", () => {
    click(btn("Todas"));
    pick("Estado", "En edición");
    click(btn("Listas por facturar"));
    expect(shown()).toEqual([]);
    expect(host.textContent).toContain("Ninguna consulta con esos filtros");
    expect(host.textContent).not.toContain("No hay consultas por facturar");
    click([...host.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent === "Quitar filtros").pop()!);
    expect(shown()).toEqual(["R1", "R2", "M1", "M2", "N1", "N2"]);
  });
  it("una opción que daría 0 filas con el otro filtro puesto queda apagada", () => {
    click(btn("Todas"));
    pick("Estado", "En edición");
    click(btn("Tipo"));
    const consulta = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]')].find((b) => b.textContent?.includes("Consulta"))!;
    expect(consulta.disabled).toBe(true);
  });
  it("cambiar de vista conserva los filtros marcados", () => {
    pick("Tipo", "Venta de mostrador");
    click(btn("Todas"));
    expect(shown().sort()).toEqual(["E1", "M2", "N2", "R2"]);
    expect(btn("Tipo (1)")).toBeDefined();
  });
});
