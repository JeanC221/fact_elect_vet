import { describe, expect, it, vi } from "vitest";
import { guardClick } from "@/hooks/useUnsavedChangesGuard";

const HERE = "https://app.test/settings/mapping";
const link = (href: string, extra: Record<string, unknown> = {}) => ({ href, target: "", hasAttribute: () => false, ...extra });
const click = (anchor: ReturnType<typeof link> | null, over: Record<string, unknown> = {}) => ({
  defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false,
  target: { closest: () => anchor }, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...over,
});

describe("UX11 · CA-02 guardClick", () => {
  it("con cambios y un enlace a otra pantalla pregunta; si dice «no», frena el clic", () => {
    const confirmFn = vi.fn(() => false);
    const e = click(link("https://app.test/settings/users"));
    expect(guardClick(e as never, HERE, 3, confirmFn)).toBe(true);
    expect(confirmFn).toHaveBeenCalledWith("Tiene 3 cambios sin guardar. ¿Salir sin guardar?");
    expect(e.preventDefault).toHaveBeenCalled();
    expect(e.stopPropagation).toHaveBeenCalled();
  });
  it("si dice «sí», deja pasar", () => {
    const e = click(link("https://app.test/"));
    expect(guardClick(e as never, HERE, 1, () => true)).toBe(false);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });
  it("no pregunta por: ancla de la misma pantalla, otro sitio, pestaña nueva, descarga, clic con tecla o sin enlace", () => {
    const confirmFn = vi.fn(() => false);
    for (const e of [
      click(link("https://app.test/settings/mapping#x")),
      click(link("https://otro.com/")),
      click(link("https://app.test/a", { target: "_blank" })),
      click(link("https://app.test/a", { hasAttribute: (n: string) => n === "download" })),
      click(link("https://app.test/a"), { ctrlKey: true }),
      click(link("https://app.test/a"), { button: 1 }),
      click(null),
    ]) expect(guardClick(e as never, HERE, 2, confirmFn)).toBe(false);
    expect(confirmFn).not.toHaveBeenCalled();
  });
});
