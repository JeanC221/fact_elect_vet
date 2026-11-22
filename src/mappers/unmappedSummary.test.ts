import { describe, expect, it } from "vitest";
import { groupUnmapped, unmappedGroupsText, unmappedGroupsDetail } from "./unmappedSummary";
import type { UnmappedItem } from "./provetToSiigo";

const item = (name: string, code: string): UnmappedItem => ({ name, code, reason: "no_mapping" });
const twenty: UnmappedItem[] = [
  ...Array.from({ length: 14 }, (_, i) => item("Medicamento Recetado", `M${i}`)),
  ...Array.from({ length: 2 }, (_, i) => item("GASES VENOSOS", `G${i}`)),
  item("Consulta", "C1"),
  item("Vacuna", "V1"),
  item("Consulta", "C1"),
  item("Vacuna", "V1"),
];

describe("unmappedSummary (CP3)", () => {
  it("20 ítems sin producto ⇒ 4 grupos, por orden de aparición, con su cantidad", () => {
    expect(twenty).toHaveLength(20);
    expect(groupUnmapped(twenty).map((g) => [g.name, g.count])).toEqual([["Medicamento Recetado", 14], ["GASES VENOSOS", 2], ["Consulta", 2], ["Vacuna", 2]]);
  });
  it("texto de una línea: «nombre ×N», sin ×1", () => {
    expect(unmappedGroupsText(groupUnmapped(twenty))).toBe("«Medicamento Recetado» ×14, «GASES VENOSOS» ×2, «Consulta» ×2, «Vacuna» ×2");
    expect(unmappedGroupsText(groupUnmapped([item("Consulta", "P1")]))).toBe("«Consulta»");
  });
  it("detalle: un ítem conserva el motivo de siempre; varios, sus códigos distintos", () => {
    expect(unmappedGroupsDetail(groupUnmapped([item("Consulta", "P1")]))).toBe("«Consulta» (código P1 sin mapear)");
    const d = unmappedGroupsDetail(groupUnmapped(twenty));
    expect(d).toContain("«Medicamento Recetado» ×14 (códigos M0, M1, M2, M3, M4 y 9 más)");
    expect(d).toContain("«Consulta» ×2 (código C1 sin mapear)");
  });
});
