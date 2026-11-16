import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DirectEmissionSetting } from "@/components/DirectEmissionSetting";

function html(props: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(
    createElement(DirectEmissionSetting, { enabled: true, server: "on", onChange: () => {}, ...props }),
  );
}

const HELP = "Muestra el botón Facturar en las filas listas. Apagarlo deja solo Revisar y facturar.";

describe("DirectEmissionSetting (Plan D · D5b)", () => {
  it("admin: título, casilla marcada y el texto fijo", () => {
    const out = html();
    expect(out).toContain("Facturar directo desde la cola");
    expect(out).toMatch(/type="checkbox"[^>]*checked/);
    expect(out).not.toMatch(/type="checkbox"[^>]*disabled/);
    expect(out).toContain(HELP);
    expect(out).not.toContain("No disponible en este servidor");
  });

  it("apagado en Ajustes: casilla sin marcar y habilitada", () => {
    const out = html({ enabled: false });
    expect(out).not.toMatch(/type="checkbox"[^>]*checked/);
    expect(out).not.toMatch(/type="checkbox"[^>]*disabled/);
  });

  it("mapeo anterior (sin el campo) = apagado", () => {
    expect(html({ enabled: undefined })).not.toMatch(/type="checkbox"[^>]*checked/);
  });

  it("variable de Vercel apagada: casilla deshabilitada, sin marcar y con su texto", () => {
    const out = html({ server: "off", enabled: true });
    expect(out).toMatch(/type="checkbox"[^>]*disabled/);
    expect(out).not.toMatch(/type="checkbox"[^>]*checked/);
    expect(out).toContain("No disponible en este servidor");
    expect(out).toContain("Pídale a quien administra el sistema que lo habilite. Mientras tanto la cola usa solo Revisar y facturar.");
    expect(out).toContain(HELP);
  });

  it("servidor sin comprobar: deshabilitada y nunca «encendido» por omisión", () => {
    for (const server of ["loading", "unknown"]) {
      const out = html({ server });
      expect(out).toMatch(/type="checkbox"[^>]*disabled/);
      expect(out).not.toMatch(/type="checkbox"[^>]*checked/);
      expect(out).not.toContain("No disponible en este servidor");
    }
    expect(html({ server: "unknown" })).toContain("No se pudo comprobar el servidor");
    expect(html({ server: "unknown" })).toContain("Recargue la página");
  });

  it("confirmación en línea solo al apagar (sin modal)", () => {
    const out = html({ initialPending: true });
    expect(out).toContain("¿Apagar «Facturar directo»?");
    expect(out).toContain("La cola deja de mostrar Facturar en menos de un minuto.");
    expect(out).toContain("Sí, apagar");
    expect(out).toContain("Cancelar");
    expect(out).not.toContain('role="dialog"');
    expect(html()).not.toContain("Sí, apagar");
  });
});
