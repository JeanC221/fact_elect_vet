// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueueFilterBar } from "@/components/QueueFilterBar";
import type { QueueFilter } from "@/mappers/queueFilters";
import type { FacetCounts, KindFacet, StateFacet } from "@/mappers/queueFacets";

/** Los menús de la barra: clic afuera y Esc los cierran, solo hay uno abierto, y marcar una casilla no lo cierra. */
const COUNTS: Record<QueueFilter, number> = { closed: 34, pending: 0, zero: 3, unmapped: 0, siigo: 4, outside: 6, discarded: 2, all: 60 };
const FC: FacetCounts = { states: { ready: 20, unmapped: 5, siigoCheck: 2, creditNote: 1, open: 0, editing: 0, emitting: 1 }, kinds: { consulta: 30, venta: 4 } };
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
const calls = { state: [] as StateFacet[], kind: [] as KindFacet[], clear: 0, view: [] as QueueFilter[] };
const bar = (states: StateFacet[] = [], kinds: KindFacet[] = []) => createElement(QueueFilterBar, {
  filter: "closed", counts: COUNTS, withCounts: true, onChange: (f: QueueFilter) => calls.view.push(f),
  facets: { states: new Set(states), kinds: new Set(kinds), counts: FC, onToggleState: (s: StateFacet) => calls.state.push(s), onToggleKind: (k: KindFacet) => calls.kind.push(k), onClear: () => { calls.clear++; } },
});
const trigger = (name: string) => [...host.querySelectorAll<HTMLButtonElement>("button[aria-haspopup]")].find((b) => b.textContent?.startsWith(name))!;
const menus = () => host.querySelectorAll('[role="menu"]').length;
const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
const mousedown = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });

beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); calls.state = []; calls.kind = []; calls.clear = 0; calls.view = []; act(() => root.render(bar())); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe("menús de la barra de la cola", () => {
  it("el botón abre y vuelve a cerrar el menú", () => {
    click(trigger("Estado"));
    expect(menus()).toBe(1);
    expect(trigger("Estado").getAttribute("aria-expanded")).toBe("true");
    click(trigger("Estado"));
    expect(menus()).toBe(0);
  });
  it("clic afuera lo oculta; clic adentro, no", () => {
    click(trigger("Tipo"));
    mousedown(host.querySelector('[role="menu"]')!);
    expect(menus()).toBe(1);
    mousedown(document.body);
    expect(menus()).toBe(0);
  });
  it("Esc lo cierra y devuelve el foco al botón", () => {
    click(trigger("Estado"));
    act(() => { host.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(menus()).toBe(0);
    expect(document.activeElement).toBe(trigger("Estado"));
  });
  it("solo un menú abierto: abrir otro cierra el anterior", () => {
    click(trigger("Estado"));
    mousedown(trigger("Tipo")); click(trigger("Tipo"));
    expect(menus()).toBe(1);
    expect(trigger("Tipo").getAttribute("aria-expanded")).toBe("true");
    expect(trigger("Estado").getAttribute("aria-expanded")).toBe("false");
  });
  it("marcar una casilla avisa y deja el menú abierto; una opción apagada no hace nada", () => {
    click(trigger("Estado"));
    const items = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]')];
    click(items.find((b) => b.textContent?.includes("Revisar en Siigo"))!);
    click(items.find((b) => b.textContent?.includes("En edición"))!);
    expect(calls.state).toEqual(["siigoCheck"]);
    expect(menus()).toBe(1);
  });
  it("elegir una vista de Otras cambia la vista y cierra el menú", () => {
    click(trigger("Otras"));
    click([...host.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.includes("Sin cobro"))!);
    expect(calls.view).toEqual(["zero"]);
    expect(menus()).toBe(0);
  });
  it("«Quitar filtros» limpia y está a la derecha de ambos botones", () => {
    act(() => root.render(bar(["emitting"], ["venta"])));
    const clear = [...host.querySelectorAll("button")].find((b) => b.textContent === "Quitar filtros")!;
    expect(clear.compareDocumentPosition(trigger("Tipo")) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    click(clear);
    expect(calls.clear).toBe(1);
  });
});
