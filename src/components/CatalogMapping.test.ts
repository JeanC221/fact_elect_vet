import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CatalogMapping } from "@/components/CatalogMapping";
import { buildItemMappingRows, type ItemSuggestion } from "@/mappers/catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";

const products = [
  { id: "A", code: "K1", name: "Ketamina" },
  { id: "B", code: "V1", name: "Vacuna" },
] as SiigoProduct[];

function html(mapping: { provetCode: string; siigoProductId: string | null }[], props: Record<string, unknown> = {}): string {
  const rows = buildItemMappingRows(
    [{ code: "1", itemCode: "K1", name: "x" }, { code: "2", name: "Vacuna" }, { code: "3", name: "Sin par" }],
    products,
    mapping,
  );
  return renderToStaticMarkup(createElement(CatalogMapping, { rows, siigoProducts: products, onSelect: () => {}, onSuggest: () => {}, onDiscardSuggestions: () => {}, ...props }));
}

const applied = new Map<string, ItemSuggestion>([
  ["1", { provetCode: "1", siigoProductId: "A", reason: "code" }],
  ["2", { provetCode: "2", siigoProductId: "B", reason: "name" }],
]);
const appliedMapping = [{ provetCode: "1", siigoProductId: "A" }, { provetCode: "2", siigoProductId: "B" }];

describe("CatalogMapping — sugerencias (C-10)", () => {
  it("sin sugerencias: botón «Sugerir coincidencias» y ninguna etiqueta", () => {
    const out = html([]);
    expect(out).toContain("Sugerir coincidencias");
    expect(out).not.toContain("Sugerido ·");
  });

  it("con sugerencias: etiqueta por fila, resumen, filtro y descartar; sin el botón de sugerir", () => {
    const out = html(appliedMapping, { suggestions: applied, suggestionReview: 1 });
    expect(out).toContain("Sugerido · por código");
    expect(out).toContain("Sugerido · por nombre");
    expect(out).toContain("Sugeridos 2 (1 por código, 1 por nombre) · quedan 1 para revisar a mano");
    expect(out).toContain("Ver solo sugeridas");
    expect(out).toContain("Descartar sugerencias");
    expect(out).not.toContain("Sugerir coincidencias");
  });

  it("una fila cambiada a mano después deja de contar como sugerida", () => {
    const out = html([{ provetCode: "1", siigoProductId: "B" }, { provetCode: "2", siigoProductId: "B" }], { suggestions: applied, suggestionReview: 1 });
    expect(out).not.toContain("Sugerido · por código");
    expect(out).toContain("Sugeridos 1 (0 por código, 1 por nombre)");
  });

  it("cero sugerencias: lo dice como aviso y ofrece cerrar", () => {
    const out = html([], { suggestions: new Map(), suggestionReview: 3 });
    expect(out).toContain("Ninguna coincidencia inequívoca");
    expect(out).toContain("Cerrar");
    expect(out).not.toContain("Ver solo sugeridas");
  });
});

describe("CatalogMapping — exportar sin mapear", () => {
  it("con filas sin producto: botón de descarga y resumen por tipo junto al aviso", () => {
    const out = html([{ provetCode: "1", siigoProductId: "A" }]);
    expect(out).toContain("Descargar sin mapear (CSV)");
    expect(out).toContain("Por tipo: 2 sin dato.");
    expect(out).toContain("Archivados: 0 · ocultos en consultas: 0");
  });

  it("todo mapeado: ni botón ni resumen", () => {
    const out = html([{ provetCode: "1", siigoProductId: "A" }, { provetCode: "2", siigoProductId: "B" }, { provetCode: "3", siigoProductId: "A" }]);
    expect(out).not.toContain("Descargar sin mapear");
    expect(out).not.toContain("Por tipo:");
  });
});
