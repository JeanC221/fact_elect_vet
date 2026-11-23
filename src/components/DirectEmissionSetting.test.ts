import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DirectEmissionSetting } from "@/components/DirectEmissionSetting";

function html(props: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(
    createElement(DirectEmissionSetting, { enabled: true, server: "on", onChange: () => {}, ...props }),
  );
}

// Plan UX · UX3 (C-01): apagado, la fila dice «Facturar» y abre el panel (celda fijada en `QueueRowActions.test.ts`).
const HELP = "Encendido y con la forma de pago a crédito, Facturar emite tras confirmar en la misma fila; en contado la fila muestra solo Revisar y facturar. Apagado, Facturar abre el panel para revisar y emitir.";
const MEANWHILE = "Mientras tanto, Facturar abre el panel para revisar y emitir.";
/** Lo que el ajuste decía antes de UX3 y no corresponde a la cola. */
const FALSE_CLAIMS = ["Apagarlo deja solo Revisar y facturar", "la cola usa solo Revisar y facturar", "deja de mostrar Facturar"];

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
    expect(out).toContain(`Pídale a quien administra el sistema que lo habilite. ${MEANWHILE}`);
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
    expect(html({ server: "unknown" })).toContain(`Recargue la página para volver a intentarlo. ${MEANWHILE}`);
  });

  it("confirmación en línea solo al apagar (sin modal)", () => {
    const out = html({ initialPending: true });
    expect(out).toContain("¿Apagar «Facturar directo»?");
    expect(out).toContain("En menos de un minuto, Facturar vuelve a abrir el panel en vez de emitir en la fila. Aplica a todos los puestos cuando guarde.");
    expect(out).toContain("Sí, apagar");
    expect(out).toContain("Cancelar");
    expect(out).not.toContain('role="dialog"');
    expect(html()).not.toContain("Sí, apagar");
  });

  it("UX3 · C-01: ningún estado del ajuste dice que la cola deja solo Revisar y facturar", () => {
    for (const props of [{}, { enabled: false }, { server: "off" }, { server: "unknown" }, { initialPending: true }]) {
      const out = html(props);
      for (const claim of FALSE_CLAIMS) expect(out, claim).not.toContain(claim);
    }
  });
});
