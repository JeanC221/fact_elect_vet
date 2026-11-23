import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmissionModeBadge, EmissionModeStrip, modeBarClass } from "@/components/EmissionModeTag";
import { emissionModeTag } from "@/mappers/emissionModeState";

const render = (tag: ReturnType<typeof emissionModeTag> | null) => renderToStaticMarkup(createElement(EmissionModeStrip, { tag }));

describe("EmissionModeStrip (Q-09)", () => {
  it("no hay franja en Producción ni mientras el modo no responde", () => {
    expect(render(emissionModeTag("production"))).toBe("");
    expect(render(null)).toBe("");
  });
  it("en Pruebas avisa que las facturas no van a la DIAN y que las notas crédito sí (UX1a · G-06)", () => {
    const html = render(emissionModeTag("sandbox"));
    expect(html).toContain("Modo Pruebas:");
    expect(html).toContain("las facturas no van a la DIAN y no valen.");
    expect(html).toContain("Las notas crédito sí se envían a la DIAN");
    expect(html).toContain("tienen efecto real: no las practique aquí");
    expect(html).not.toContain("anulan de verdad");
    expect(html).not.toContain("nada de lo que emita");
    expect(html).toContain('role="status"');
  });
  it("sin confirmar lo dice", () => {
    expect(render(emissionModeTag(null))).toContain("No se pudo confirmar el modo");
  });
});

const badge = (mode: "production" | "sandbox" | null, compact = false) =>
  renderToStaticMarkup(createElement(EmissionModeBadge, { tag: emissionModeTag(mode), compact }));

describe("EmissionModeBadge (MD2)", () => {
  it("Producción: chip blanco discreto con punto, sin ícono de alerta", () => {
    const html = badge("production");
    expect(html).toContain('data-mode="production"');
    expect(html).toContain("Producción");
    expect(html).toContain("bg-pure-white");
    expect(html).toContain("bg-status-accepted-dot");
    expect(html).not.toContain("<svg");
    expect(html).toContain('title="Las facturas se envían a la DIAN');
  });
  it("Pruebas: chip sólido con ícono y el texto «Pruebas»; el tooltip dice que las facturas no llegan a la DIAN y las notas crédito sí", () => {
    const html = badge("sandbox");
    expect(html).toContain('data-mode="sandbox"');
    expect(html).toContain("<svg");
    expect(html).toContain("Pruebas");
    expect(html).not.toContain("sin DIAN");
    expect(html).toContain("bg-mode-test");
    expect(html).toContain("Las facturas NO llegan a la DIAN, pero las notas crédito sí");
  });
  it("sin confirmar: chip rojo sólido con ícono y texto", () => {
    const html = badge(null);
    expect(html).toContain('data-mode="unknown"');
    expect(html).toContain("<svg");
    expect(html).toContain("Modo sin confirmar");
    expect(html).toContain("bg-danger");
  });
  it("compact: en pantallas chicas solo «Pruebas» / «Producción»", () => {
    expect(badge("sandbox", true)).toContain('<span class="xl:hidden">Pruebas</span>');
  });
});

describe("EmissionModeStrip (MD2)", () => {
  it("Pruebas: etiqueta «Pruebas» y texto; sin botón Recargar", () => {
    const html = render(emissionModeTag("sandbox"));
    expect(html).toContain(">Pruebas<");
    expect(html).toContain("data-mode-strip=\"sandbox\"");
    expect(html).not.toContain("Recargar");
  });
  it("sin confirmar: «Emisión bloqueada» y botón Recargar", () => {
    const html = render(emissionModeTag(null));
    expect(html).toContain("Emisión bloqueada");
    expect(html).toContain("data-mode-strip=\"unknown\"");
    expect(html).toContain("<button");
    expect(html).toContain("Recargar");
    expect(html).toContain("La emisión queda bloqueada");
  });
});

describe("modeBarClass (MD2)", () => {
  it("borde superior de la barra según el modo; Producción y sin respuesta, nada", () => {
    expect(modeBarClass(emissionModeTag("production"))).toBe("");
    expect(modeBarClass(null)).toBe("");
    expect(modeBarClass(emissionModeTag("sandbox"))).toBe("mode-bar-sandbox");
    expect(modeBarClass(emissionModeTag(null))).toBe("mode-bar-unknown");
  });
});
