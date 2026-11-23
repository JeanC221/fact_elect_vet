import { describe, expect, it } from "vitest";
import { crossCheckVat } from "@/mappers/vatCrossCheck";

// Fixtures follow 20925 (medicine 0%, goods/services 19%): VAT = total − total/1.19.
const row = (sum_vat: number | null) => ({ sum_vat });
const line = (...taxes: number[]) => ({ taxes: taxes.map((value) => ({ id: 1, percentage: 19, value })) });

describe("crossCheckVat — IVA de Provet contra el que devolvió Siigo", () => {
  it("coincide: Σ sum_vat de Provet = Σ taxes.value de Siigo", () => {
    const r = crossCheckVat([row(3289.07), row(39117.65), row(0)], { items: [line(3289.07), line(39117.65), line()] });
    expect(r).toEqual({ status: "match", provetCents: 4240672, siigoCents: 4240672 });
  });

  it("tolera un centavo por línea (cada sistema redondea por su lado)", () => {
    const r = crossCheckVat([row(10.01), row(20.02)], { items: [line(10.0), line(20.03)] });
    expect(r.status).toBe("match");
  });

  it("descuadre: Provet cobró 19% y Siigo declaró 0 (producto mapeado como excluido)", () => {
    const r = crossCheckVat([row(15200)], { items: [line()] });
    expect(r).toEqual({ status: "mismatch", provetCents: 1520000, siigoCents: 0 });
  });

  it("descuadre en el otro sentido: Siigo declaró IVA que Provet no cobró", () => {
    expect(crossCheckVat([row(0)], { items: [line(19)] }).status).toBe("mismatch");
  });

  it("sin comprobar: una fila de Provet sin sum_vat (null) — nunca se inventa 0", () => {
    const r = crossCheckVat([row(100), row(null)], { items: [line(100), line()] });
    expect(r).toEqual({ status: "unverified", reason: "provet_vat_missing" });
  });

  it("sin comprobar: la respuesta de Siigo no trae items o no trae taxes", () => {
    expect(crossCheckVat([row(0)], {})).toEqual({ status: "unverified", reason: "siigo_taxes_missing" });
    expect(crossCheckVat([row(0)], { items: [{}] })).toEqual({ status: "unverified", reason: "siigo_taxes_missing" });
    expect(crossCheckVat([row(0)], null)).toEqual({ status: "unverified", reason: "siigo_taxes_missing" });
  });

  it("sin comprobar: valor de impuesto que no es número", () => {
    expect(crossCheckVat([row(0)], { items: [{ taxes: [{ value: "19" }] }] }).status).toBe("unverified");
  });

  it("sin filas de Provet (consulta sin ítems, línea de respaldo): no hay con qué comparar", () => {
    expect(crossCheckVat([], { items: [line(5)] })).toEqual({ status: "unverified", reason: "no_provet_rows" });
  });
});
