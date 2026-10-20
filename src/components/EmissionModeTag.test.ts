import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmissionModeBadge, EmissionModeStrip } from "@/components/EmissionModeTag";
import { emissionModeTag } from "@/mappers/emissionModeState";

const render = (tag: ReturnType<typeof emissionModeTag> | null) => renderToStaticMarkup(createElement(EmissionModeStrip, { tag }));

describe("EmissionModeStrip (Q-09)", () => {
  it("no hay franja en Producción ni mientras el modo no responde", () => {
    expect(render(emissionModeTag("production"))).toBe("");
    expect(render(null)).toBe("");
  });
  it("en Pruebas avisa que nada llega a la DIAN", () => {
    const html = render(emissionModeTag("sandbox"));
    expect(html).toContain("Modo Pruebas:");
    expect(html).toContain("nada de lo que emita llega a la DIAN");
    expect(html).toContain('role="status"');
  });
  it("sin confirmar lo dice", () => {
    expect(render(emissionModeTag(null))).toContain("No se pudo confirmar el modo");
  });
});

describe("EmissionModeBadge (Q-10)", () => {
  it("mismos tonos en toda la app, con ícono y explicación", () => {
    const prod = renderToStaticMarkup(createElement(EmissionModeBadge, { tag: emissionModeTag("production") }));
    const test = renderToStaticMarkup(createElement(EmissionModeBadge, { tag: emissionModeTag("sandbox") }));
    const unk = renderToStaticMarkup(createElement(EmissionModeBadge, { tag: emissionModeTag(null) }));
    expect(prod).toContain("text-status-accepted-text");
    expect(test).toContain("text-status-draft-text");
    expect(unk).toContain("text-status-rejected-text");
    for (const html of [prod, test, unk]) {
      expect(html).toContain("<svg");
      expect(html).toContain('title="');
    }
    expect(test).toContain('data-mode="sandbox"');
  });
});
