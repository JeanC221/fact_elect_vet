import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PanelSkeleton } from "@/components/ui/PanelSkeleton";

describe("PanelSkeleton · carga de listas que no son tabla", () => {
  it("pinta N filas de relleno, ocupado para lectores de pantalla y con el texto de la espera", () => {
    const html = renderToStaticMarkup(createElement(PanelSkeleton, { rows: 3, label: "Consultando…" }));
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('role="status"');
    expect(html).toContain("Consultando…");
    expect(html.match(/data-skeleton-row/g)).toHaveLength(3);
  });
  it("las barras pulsan solo si el usuario no pidió menos movimiento", () => {
    const html = renderToStaticMarkup(createElement(PanelSkeleton, { label: "x" }));
    expect(html).toContain("motion-safe:animate-pulse");
    expect(html).not.toMatch(/(^|\s)animate-pulse/);
  });
  it("por defecto 4 filas", () => {
    expect(renderToStaticMarkup(createElement(PanelSkeleton, { label: "x" })).match(/data-skeleton-row/g)).toHaveLength(4);
  });
});
