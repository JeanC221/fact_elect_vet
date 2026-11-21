import { describe, expect, it } from "vitest";
import { NON_BILLABLE_ITEM_CODES, isNonBillableItem, isOmittableNonBillableLine } from "@/mappers/nonBillableItems";

/** Plan V · V6.1 (H-11, D-5): «Control y corte de puntos» = ítem `504`, su `sum_total` es siempre 0. */
describe("nonBillableItems", () => {
  it("la lista es exactamente el ítem 504", () => {
    expect([...NON_BILLABLE_ITEM_CODES]).toEqual(["504"]);
  });
  it("isNonBillableItem: solo el código listado, comparado como texto exacto", () => {
    expect(isNonBillableItem("504")).toBe(true);
    for (const code of ["5040", "50", "ROW-504", "", " 504", "505"]) expect(isNonBillableItem(code)).toBe(false);
  });
  it("D-5: se omite la línea solo si el ítem es 504 Y su sum_total es exactamente 0", () => {
    expect(isOmittableNonBillableLine({ code: "504", sum_total: 0 })).toBe(true);
    expect(isOmittableNonBillableLine({ code: "504", sum_total: -0 })).toBe(true);
  });
  it("si el 504 trae precio (positivo o negativo) NO se omite: se factura normal", () => {
    expect(isOmittableNonBillableLine({ code: "504", sum_total: 1000 })).toBe(false);
    expect(isOmittableNonBillableLine({ code: "504", sum_total: -500 })).toBe(false);
    expect(isOmittableNonBillableLine({ code: "504", sum_total: 0.01 })).toBe(false);
  });
  it("un ítem cualquiera en $0 NO se omite (solo los listados)", () => {
    expect(isOmittableNonBillableLine({ code: "CONS-01", sum_total: 0 })).toBe(false);
  });
  it("sum_total ausente o no finito: no se omite (nunca se asume 0)", () => {
    for (const v of [undefined, null, NaN, Infinity, "0" as unknown as number]) {
      expect(isOmittableNonBillableLine({ code: "504", sum_total: v as number })).toBe(false);
    }
  });
});
