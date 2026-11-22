// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AyudaGlobo } from "@/components/AyudaGlobo";
import { useDialogBehavior } from "@/components/ui/useDialogBehavior";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A drawer-like host: `useDialogBehavior` listens to Esc on `document` (capture) from the moment it opens, BEFORE the «?» does. */
const onClose = vi.fn();
function Host() {
  const ref = useDialogBehavior<HTMLDivElement>({ open: true, onClose });
  return createElement("div", { ref, tabIndex: -1 }, createElement(AyudaGlobo, { term: "nombre-distinto" }));
}

let host: HTMLDivElement, root: Root;
beforeEach(() => { onClose.mockClear(); host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const esc = () => act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
const globo = () => document.body.querySelector('[role="dialog"][aria-label="Cliente existente · nombre distinto"]');

describe("AyudaGlobo dentro de un cajón (Esc)", () => {
  it("el primer Esc cierra solo el globo; el segundo cierra el cajón", () => {
    act(() => root.render(createElement(Host)));
    const btn = document.body.querySelector<HTMLButtonElement>('button[aria-label="Qué es: Cliente existente · nombre distinto"]')!;
    act(() => { btn.focus(); btn.click(); });
    expect(globo()).not.toBeNull();
    esc();
    expect(globo()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    esc();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
