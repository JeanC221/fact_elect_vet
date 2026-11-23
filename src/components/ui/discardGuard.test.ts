// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Drawer } from "@/components/ui/Drawer";
import { useDiscardGuard } from "@/components/ui/useDiscardGuard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const onClose = vi.fn();
function Host({ dirty }: { dirty: boolean }) {
  const guard = useDiscardGuard(dirty, onClose);
  return createElement("div", null,
    createElement(Drawer, { open: true, title: "Facturar", onClose: guard.requestClose }, createElement("input", { id: "campo" })),
    guard.dialog);
}

let host: HTMLDivElement, root: Root;
beforeEach(() => { onClose.mockClear(); host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const esc = () => act(() => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
const confirm = () => document.body.querySelector('[role="alertdialog"]');
const button = (text: string) => Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === text)!;
const closeX = () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Cerrar"]')!;

/** A confirmation that, on confirm, opens another dialog before closing (reset ⇒ temporary password). */
function Chain() {
  const [step, setStep] = useState<"idle" | "confirm" | "both" | "temp">("idle");
  return createElement("div", null,
    createElement("button", { id: "row", onClick: () => setStep("confirm") }, "fila"),
    createElement(ConfirmDialog, { open: step === "confirm" || step === "both", title: "¿Restablecer?", confirmLabel: "Restablecer", onConfirm: () => setStep("both"), onCancel: () => {} }),
    (step === "both" || step === "temp") && createElement(Drawer, { open: true, title: "Temporal", onClose: () => {} }, createElement("input", { id: "temp" })),
    step === "both" && createElement("button", { id: "finish", onClick: () => setStep("temp") }, "fin"));
}

describe("UX2 · foco con dos diálogos", () => {
  it("al cerrarse la confirmación debajo de otro diálogo, el foco se queda en el de arriba", () => {
    act(() => root.render(createElement(Chain)));
    const row = document.querySelector<HTMLButtonElement>("#row")!;
    act(() => { row.focus(); row.click(); });
    act(() => button("Restablecer").click());
    const temp = document.body.querySelector<HTMLElement>('aside[role="dialog"] button[aria-label="Cerrar"]')!;
    expect(document.activeElement).toBe(temp);
    act(() => document.querySelector<HTMLButtonElement>("#finish")!.click());
    expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
    expect(document.activeElement).toBe(temp);
  });
});

describe("UX2 · F-05 — cerrar el cajón con cambios sin guardar", () => {
  it("sin cambios: Esc cierra directo", () => {
    act(() => root.render(createElement(Host, { dirty: false })));
    esc();
    expect(confirm()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("con cambios: Esc pregunta; «Seguir editando» y un segundo Esc vuelven al cajón sin cerrarlo", () => {
    act(() => root.render(createElement(Host, { dirty: true })));
    esc();
    expect(confirm()?.textContent).toContain("¿Descartar los cambios de esta factura?");
    expect(document.activeElement?.textContent).toBe("Seguir editando");
    esc();
    expect(confirm()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    act(() => closeX().click());
    act(() => button("Seguir editando").click());
    expect(confirm()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
  it("con la confirmación abierta, Tab lo atiende ella sola: el cajón de abajo no le quita el foco", () => {
    act(() => root.render(createElement(Host, { dirty: true })));
    esc();
    const first = button("Seguir editando");
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    act(() => { first.dispatchEvent(tab); });
    expect(tab.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(first);
  });
  it("con cambios: la X o un clic fuera preguntan; «Descartar cambios» cierra una vez", () => {
    act(() => root.render(createElement(Host, { dirty: true })));
    const backdrop = document.body.querySelector<HTMLDivElement>(".fixed.inset-0")!;
    act(() => { backdrop.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    expect(confirm()).not.toBeNull();
    act(() => button("Descartar cambios").click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(confirm()).toBeNull();
  });
});
