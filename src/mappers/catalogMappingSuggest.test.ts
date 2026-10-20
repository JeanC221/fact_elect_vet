import { describe, it, expect } from "vitest";
import { buildItemMappingRows, normalizeProductName, suggestItemMappings, type ItemMappingRow } from "./catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";

const product = (id: string, code: string, name: string, extra: Partial<SiigoProduct> = {}): SiigoProduct =>
  ({ id, code, name, ...extra }) as SiigoProduct;

type Row = Pick<ItemMappingRow, "provetCode" | "provetName" | "provetItemCode" | "mapped">;
const row = (provetCode: string, provetName: string, provetItemCode: string | null = null, mapped = false): Row =>
  ({ provetCode, provetName, provetItemCode, mapped });

describe("normalizeProductName", () => {
  it("baja a minúsculas, quita tildes y colapsa espacios", () => {
    expect(normalizeProductName("  Vacunación   ANTIRRÁBICA\t Canina ")).toBe("vacunacion antirrabica canina");
  });
  it("no quita la puntuación: «Gel 5%» no es «Gel 5»", () => {
    expect(normalizeProductName("Gel 5%")).not.toBe(normalizeProductName("Gel 5"));
  });
});

describe("suggestItemMappings", () => {
  it("sugiere por código cuando el código de Provet coincide con un solo producto (trim + mayúsculas)", () => {
    const r = suggestItemMappings([row("101", "Otro nombre", "  smh-55 ")], [product("P1", "SMH-55", "Ketamina"), product("P2", "X", "Y")]);
    expect(r).toEqual({ suggestions: [{ provetCode: "101", siigoProductId: "P1", reason: "code" }], review: 0 });
  });

  it("compara el código de Provet, nunca el id con el que se guarda el mapeo", () => {
    // El id «15109» coincide por casualidad con un código de Siigo: no es una coincidencia.
    const r = suggestItemMappings([row("15109", "Consulta", null)], [product("P1", "15109", "Ketamina Inyectable")]);
    expect(r).toEqual({ suggestions: [], review: 1 });
  });

  it("sugiere por nombre igual tras normalizar tildes, mayúsculas y espacios", () => {
    const r = suggestItemMappings([row("7", "Vacunación  antirrábica")], [product("P9", "VAC-1", "VACUNACION ANTIRRABICA")]);
    expect(r).toEqual({ suggestions: [{ provetCode: "7", siigoProductId: "P9", reason: "name" }], review: 0 });
  });

  it("dos productos con el mismo nombre normalizado → sin sugerencia, a revisar", () => {
    const products = [product("A", "15109", "Ketamina Inyectable"), product("B", "SMH-55", "KETAMINA INYECTABLE")];
    expect(suggestItemMappings([row("3", "ketamina inyectable")], products)).toEqual({ suggestions: [], review: 1 });
  });

  it("dos productos con el mismo código → sin sugerencia, y no cae al nombre", () => {
    const products = [product("A", "K1", "Ketamina"), product("B", "k1 ", "Otra cosa"), product("C", "Z", "Ketamina 2")];
    expect(suggestItemMappings([row("3", "Ketamina 2", "K1")], products)).toEqual({ suggestions: [], review: 1 });
  });

  it("código de Provet sin producto en Siigo → intenta el nombre", () => {
    const r = suggestItemMappings([row("3", "Ketamina", "NOEXISTE")], [product("A", "K1", "Ketamina")]);
    expect(r.suggestions).toEqual([{ provetCode: "3", siigoProductId: "A", reason: "name" }]);
  });

  it("el código manda sobre el nombre cuando ambos apuntan a productos distintos", () => {
    const r = suggestItemMappings([row("3", "Ketamina", "K1")], [product("A", "K1", "Anestésico"), product("B", "K2", "Ketamina")]);
    expect(r.suggestions).toEqual([{ provetCode: "3", siigoProductId: "A", reason: "code" }]);
  });

  it("un nombre solo parecido no basta", () => {
    const r = suggestItemMappings([row("3", "Ketamina inyectable 50 ml")], [product("A", "K1", "Ketamina inyectable")]);
    expect(r).toEqual({ suggestions: [], review: 1 });
  });

  it("los ítems ya mapeados no se tocan ni cuentan para revisar", () => {
    const r = suggestItemMappings([row("1", "Ketamina", "K1", true), row("2", "Nada")], [product("A", "K1", "Ketamina")]);
    expect(r).toEqual({ suggestions: [], review: 1 });
  });

  it("ignora productos desactivados en Siigo y sus duplicados", () => {
    const products = [product("A", "K1", "Ketamina", { active: false }), product("B", "K2", "ketamina")];
    expect(suggestItemMappings([row("3", "Ketamina")], products).suggestions).toEqual([{ provetCode: "3", siigoProductId: "B", reason: "name" }]);
  });

  it("cuenta sugeridos y pendientes sobre filas reales de buildItemMappingRows", () => {
    const products = [product("A", "K1", "Ketamina"), product("B", "V1", "Vacuna")];
    const rows = buildItemMappingRows(
      [{ code: "1", itemCode: "K1", name: "x" }, { code: "2", name: "VACUNA" }, { code: "3", name: "Sin par" }, { code: "4", name: "Ketamina" }],
      products,
      [{ provetCode: "4", siigoProductId: "A" }],
    );
    const r = suggestItemMappings(rows, products);
    expect(r.suggestions.map((s) => [s.provetCode, s.reason])).toEqual([["1", "code"], ["2", "name"]]);
    expect(r.review).toBe(1);
  });
});
