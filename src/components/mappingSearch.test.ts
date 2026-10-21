import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CatalogMapping } from "@/components/CatalogMapping";
import { PaymentMapping } from "@/components/PaymentMapping";
import {
  NO_ITEM_FILTER,
  filterItemRows,
  indexOptions,
  isFiltering,
  itemHaystack,
  matchesTerms,
  moveActiveIndex,
  presentTypeCodes,
  resultCountText,
  searchOptions,
  searchTerms,
  type ComboboxOption,
} from "@/components/mappingSearch";
import { buildItemMappingRows, buildPaymentMappingRows, type ItemMappingRow } from "@/mappers/catalogMapping";
import type { SiigoPaymentType, SiigoProduct } from "@/schemas/siigo";

const products = [
  { id: "A", code: "K1", name: "Ketamina 10 ml" },
  { id: "B", code: "V1", name: "Vacuna Triple Felina" },
  { id: "C", code: "C1", name: "Consulta médica" },
] as SiigoProduct[];

const rows = buildItemMappingRows(
  [
    { code: "1", itemCode: "KET-10", name: "Ketamina", typeCode: 2 },
    { code: "2", name: "Vacuna triple", typeCode: 1 },
    { code: "3", name: "Consulta general", typeCode: 1 },
    { code: "4", name: "Ecografía abdominal" },
  ],
  products,
  [
    { provetCode: "1", siigoProductId: "A" },
    { provetCode: "2", siigoProductId: "C" }, // nombres sin palabras en común → dudoso
  ],
);
const hay = rows.map(itemHaystack);
const codes = (f: Partial<typeof NO_ITEM_FILTER>) => filterItemRows(rows, hay, { ...NO_ITEM_FILTER, ...f }).map((r) => r.provetCode);

describe("búsqueda de ítems", () => {
  it("normaliza tildes, mayúsculas y espacios; varias palabras = todas", () => {
    expect(searchTerms("  ECOGRAFÍA   abdo ")).toEqual(["ecografia", "abdo"]);
    expect(searchTerms("   ")).toEqual([]);
    expect(matchesTerms("ecografia abdominal", ["ecografia", "abdo"])).toBe(true);
    expect(matchesTerms("ecografia abdominal", ["ecografia", "torax"])).toBe(false);
  });

  it("busca por código de la fila, código de Provet y nombre, sin tildes", () => {
    expect(codes({ query: "ECOGRAFIA" })).toEqual(["4"]);
    expect(codes({ query: "ket-10" })).toEqual(["1"]);
    expect(codes({ query: "3" })).toEqual(["3"]);
    expect(codes({ query: "triple vacuna" })).toEqual(["2"]);
    expect(codes({ query: "vacuna zzz" })).toEqual([]);
  });

  it("filtra por estado conservando el orden", () => {
    expect(codes({ status: "unmapped" })).toEqual(["3", "4"]);
    expect(codes({ status: "mapped" })).toEqual(["1", "2"]);
    expect(codes({ status: "doubtful" })).toEqual(["2"]);
    expect(codes({ status: "all" })).toEqual(["1", "2", "3", "4"]);
  });

  it("filtra por tipo de Provet; las filas sin el dato no entran en un tipo concreto", () => {
    expect(presentTypeCodes(rows)).toEqual([1, 2]);
    expect(codes({ typeCode: 1 })).toEqual(["2", "3"]);
    expect(codes({ typeCode: 1, status: "unmapped", query: "consulta" })).toEqual(["3"]);
    expect(presentTypeCodes([{ provetTypeCode: null }])).toEqual([]);
  });

  it("no cambia lo que es «mapeado»: la búsqueda solo lee las filas", () => {
    const before = JSON.stringify(rows);
    codes({ query: "k", status: "mapped" });
    expect(JSON.stringify(rows)).toBe(before);
  });

  it("cuenta y estado de filtros", () => {
    expect(isFiltering(NO_ITEM_FILTER)).toBe(false);
    expect(isFiltering({ ...NO_ITEM_FILTER, query: " " })).toBe(false);
    expect(isFiltering({ ...NO_ITEM_FILTER, typeCode: 2 })).toBe(true);
    expect(resultCountText(2, 340, true)).toBe("2 de 340 ítems");
    expect(resultCountText(340, 340, false)).toBe("340 ítems");
    expect(resultCountText(1, 1, false)).toBe("1 ítem");
  });
});

describe("búsqueda del combobox", () => {
  const options: ComboboxOption[] = Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, label: `SKU-${String(i).padStart(3, "0")} · Producto ${i % 2 ? "Único" : "Par"} · Unidad` }));
  const index = indexOptions(options);

  it("sin texto: las primeras 20, en el orden recibido (la mejor sugerida primero)", () => {
    const r = searchOptions(options, index, "");
    expect(r.items.map((o) => o.id)).toEqual(options.slice(0, 20).map((o) => o.id));
    expect(r.total).toBe(50);
  });

  it("con texto: coincide por código o nombre, sin tildes, y respeta el orden y el tope", () => {
    expect(searchOptions(options, index, "unico").total).toBe(25);
    expect(searchOptions(options, index, "unico").items).toHaveLength(20);
    expect(searchOptions(options, index, "sku-007").items.map((o) => o.id)).toEqual(["p7"]);
    const both = searchOptions(options, index, "par 4").items;
    expect(both.length).toBeGreaterThan(0);
    expect(both.every((o) => /par/i.test(o.label) && o.label.includes("4"))).toBe(true);
    expect(both.map((o) => Number(o.id.slice(1)))).toEqual([...both.map((o) => Number(o.id.slice(1)))].sort((x, y) => x - y));
    expect(searchOptions(options, index, "inexistente")).toEqual({ items: [], total: 0 });
  });

  it("teclado: flechas se detienen en los extremos, Inicio/Fin saltan, otras teclas no navegan", () => {
    expect(moveActiveIndex(0, 5, "ArrowDown")).toBe(1);
    expect(moveActiveIndex(4, 5, "ArrowDown")).toBe(4);
    expect(moveActiveIndex(0, 5, "ArrowUp")).toBe(0);
    expect(moveActiveIndex(3, 5, "Home")).toBe(0);
    expect(moveActiveIndex(1, 5, "End")).toBe(4);
    expect(moveActiveIndex(1, 5, "a")).toBeNull();
    expect(moveActiveIndex(0, 0, "ArrowDown")).toBeNull();
  });
});

describe("pantallas de mapeo", () => {
  const html = (props: Record<string, unknown> = {}, r: ItemMappingRow[] = rows) =>
    renderToStaticMarkup(createElement(CatalogMapping, { rows: r, siigoProducts: products, onSelect: () => {}, ...props }));

  it("ítems: buscador, filtros de estado, tipo y cuenta; el producto es un combobox cerrado", () => {
    const out = html();
    expect(out).toContain("Buscar ítem por código o nombre");
    for (const label of ["Todos", "Sin mapear", "Mapeados", "Dudosos"]) expect(out).toContain(label);
    expect(out).toContain("procedimiento");
    expect(out).toContain("medicamento");
    expect(out).toContain("4 ítems");
    expect(out).not.toContain("Limpiar");
    expect(out).not.toContain("<select aria-label=\"Producto Siigo");
    expect(out).toContain('role="combobox"');
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain('aria-autocomplete="list"');
    expect(out).toContain('aria-label="Producto Siigo para 1"');
    expect(out).toContain("K1 · Ketamina 10 ml · sin unidad"); // elegido, visible cerrado
    expect(out).not.toContain('role="listbox"'); // cerrado: no se pinta el catálogo
    expect(out).not.toContain("Vacuna Triple Felina"); // ni una sola opción de producto
  });

  it("ítems: sin filas no hay barra de búsqueda; cargando tampoco", () => {
    expect(html({}, [])).not.toContain("Buscar ítem");
    expect(html({ loading: true })).not.toContain("Buscar ítem");
  });

  it("ítems: no pinta más opciones por tener más productos (costo constante al cerrar)", () => {
    const many = Array.from({ length: 2000 }, (_, i) => ({ id: `x${i}`, code: `C${i}`, name: `Producto ${i}` })) as SiigoProduct[];
    expect(html({ siigoProducts: many }).length).toBeLessThan(html().length + 400);
  });

  it("pagos: combobox con el tipo elegido, el inactivo marcado y deshabilitado sin catálogo", () => {
    const types = [
      { id: 1, name: "Efectivo", type: "Cartera", active: true },
      { id: 2, name: "Crédito 30", type: "Cartera", active: false },
    ] as SiigoPaymentType[];
    const prows = buildPaymentMappingRows(["Efectivo", "Fiado"], types, [
      { provetMethod: "Efectivo", siigoPaymentTypeId: 1 },
      { provetMethod: "Fiado", siigoPaymentTypeId: 2 },
    ]);
    const out = renderToStaticMarkup(createElement(PaymentMapping, { rows: prows, siigoPaymentTypes: types, onSelect: () => {} }));
    expect(out).toContain('aria-label="Tipo de pago Siigo para Efectivo"');
    expect(out).toContain('role="combobox"');
    expect(out).toContain("Crédito 30 (inactivo)");
    expect(out).toContain("Inactivo en Siigo");
    const off = renderToStaticMarkup(createElement(PaymentMapping, { rows: prows, siigoPaymentTypes: [], onSelect: () => {}, disabled: true }));
    expect(off).toContain("disabled");
  });
});
