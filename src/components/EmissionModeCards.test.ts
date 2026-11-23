import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmissionModeCards } from "@/components/EmissionModeCards";
import { ModeChangeSummary } from "@/components/ModeChangeSummary";

const cards = (mode: "sandbox" | "production", initialMode: "sandbox" | "production") =>
  renderToStaticMarkup(createElement(EmissionModeCards, { mode, initialMode, disabled: false, onChange: () => undefined }));

describe("EmissionModeCards (MD3)", () => {
  it("dos radios con nombre accesible «Usar Pruebas» / «Usar Producción»", () => {
    const html = cards("production", "production");
    expect(html.match(/type="radio"/g)).toHaveLength(2);
    expect(html).toContain('aria-labelledby="emission-mode-sandbox"');
    expect(html).toContain('id="emission-mode-sandbox">Usar Pruebas');
    expect(html).toContain('id="emission-mode-production">Usar Producción');
    expect(html).toMatch(/<label[^>]*>(?:(?!<\/label>)[\s\S])*Usar Pruebas<\/span><\/span><\/label>/);
    expect(html).toMatch(/<label[^>]*>(?:(?!<\/label>)[\s\S])*Usar Producción<\/span><\/span><\/label>/);
  });

  it("«Modo actual» solo en el modo guardado (initialMode), no en el seleccionado", () => {
    const sel = cards("production", "sandbox");
    expect(sel.match(/Modo actual/g)).toHaveLength(1);
    expect(sel.indexOf("Modo actual")).toBeLessThan(sel.indexOf("Usar Pruebas"));
    expect(sel.indexOf("Modo actual")).toBeLessThan(sel.indexOf("Producción"));
    expect(cards("sandbox", "production").indexOf("Modo actual")).toBeGreaterThan(cards("sandbox", "production").indexOf("Pruebas"));
  });

  it("responde «¿Las facturas llegan a la DIAN?» y «¿Las facturas tienen validez legal?» con Sí/No, sin depender del color (UX1a)", () => {
    const html = cards("sandbox", "sandbox");
    expect(html.match(/¿Las facturas llegan a la DIAN\?/g)).toHaveLength(2);
    expect(html.match(/¿Las facturas tienen validez legal\?/g)).toHaveLength(2);
    expect(html.match(/>No</g)).toHaveLength(2);
    expect(html.match(/>Sí</g)).toHaveLength(2);
    expect(html).not.toContain("status-rejected");
  });

  it("el radio marcado sigue al modo elegido y el foco visible está en la tarjeta", () => {
    expect(cards("production", "sandbox")).toMatch(/value="production"[^>]*checked|checked[^>]*value="production"/);
    expect(cards("production", "sandbox")).not.toMatch(/value="sandbox"[^>]*checked/);
    expect(cards("sandbox", "sandbox")).toContain("has-[:focus-visible]");
  });
});

describe("ModeChangeSummary (MD3)", () => {
  it("pasar a Producción: Pruebas (tenue) → Producción, con validez legal", () => {
    const html = renderToStaticMarkup(createElement(ModeChangeSummary, { toProduction: true }));
    expect(html.indexOf("Pruebas")).toBeLessThan(html.indexOf("Producción"));
    expect(html).toContain("Sin DIAN");
    expect(html).toContain("Con validez legal");
  });

  it("volver a Pruebas: Producción → Pruebas", () => {
    const html = renderToStaticMarkup(createElement(ModeChangeSummary, { toProduction: false }));
    expect(html.indexOf("Producción")).toBeLessThan(html.indexOf("Pruebas"));
  });
});
