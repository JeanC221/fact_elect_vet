import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SessionUserBadge } from "@/components/SessionUserBadge";

describe("SessionUserBadge", () => {
  it("muestra nombre y rol", () => {
    const m = renderToStaticMarkup(createElement(SessionUserBadge, { label: { name: "Ana Pérez", role: "Recepción" } }));
    expect(m).toContain("Ana Pérez");
    expect(m).toContain("Recepción");
    expect(m).toContain('aria-label="Sesión de Ana Pérez, Recepción"');
  });
  it("sin etiqueta no pinta nada", () => {
    expect(renderToStaticMarkup(createElement(SessionUserBadge, { label: null }))).toBe("");
  });
});
