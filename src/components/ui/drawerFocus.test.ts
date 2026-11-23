// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Drawer } from "@/components/ui/Drawer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const open = (focusFirstError: boolean, body: ReturnType<typeof createElement>) =>
  act(() => root.render(createElement(Drawer, { open: true, title: "Facturar", onClose: () => {}, focusFirstError, headerActions: createElement("button", { id: "ayuda" }, "¿Cómo funciona?") }, body)));

describe("Drawer · foco inicial (UX6 · F-01)", () => {
  it("con `focusFirstError` y un campo inválido, el foco va a ese campo", () => {
    open(true, createElement("div", null, createElement("input", { id: "ok" }), createElement("input", { id: "mal", "aria-invalid": true })));
    expect(document.activeElement?.id).toBe("mal");
  });
  it("sin campos con error, el foco va al título y no al botón de ayuda", () => {
    open(true, createElement("input", { id: "ok" }));
    expect(document.activeElement?.tagName).toBe("H2");
  });
  it("sin la opción, todo sigue como antes: el primer enfocable (la ayuda)", () => {
    open(false, createElement("input", { id: "ok" }));
    expect(document.activeElement?.id).toBe("ayuda");
  });
});
