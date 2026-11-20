import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * V2.6: los paneles de administración que muestran la clave de un claim / del historial hablan de «factura <número>»
 * (vía `documentRefText` / `documentRefTitle`), nunca de «consulta #<clave>». Las dos excepciones son ids reales de
 * consulta de Provet (la devolución y su consulta original), que V8.3 / V8.6 migran.
 */
const read = (f: string) => readFileSync(`src/components/${f}`, "utf8");

describe("paneles de administración sin «consulta #<clave>»", () => {
  for (const file of ["StalePendingPanel.tsx", "AnnulmentDetectorPanel.tsx"]) {
    it(`${file}: la cabecera de la fila usa el número`, () => {
      const src = read(file);
      expect(src).not.toMatch(/[Cc]onsulta #/);
      expect(src).toContain("documentRefTitle(");
    });
  }
  it("InvoiceClaimsPanel: cabecera, confirmación de desbloqueo y errores usan el número", () => {
    const src = read("InvoiceClaimsPanel.tsx");
    const keyed = src.split("\n").filter((l) => /[Cc]onsulta #/.test(l) && !l.includes("originalConsultationId"));
    expect(keyed).toEqual([]);
    expect(src).toContain("documentRefTitle(c.consultationId)");
    expect(src).toContain("documentRefText(");
  });
});
