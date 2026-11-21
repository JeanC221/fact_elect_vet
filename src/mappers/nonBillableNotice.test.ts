import { describe, expect, it } from "vitest";
import { nonBillableNoticeView } from "@/mappers/nonBillableNotice";

const it_ = (code: string, lineTotal: number, name = "X") => ({ code, name, quantity: 1, lineTotal });

describe("V6.3 · nota «No se factura» del cajón", () => {
  it("sin ítems listados no hay nota", () => {
    expect(nonBillableNoticeView([it_("P1", 85000)])).toBeNull();
    expect(nonBillableNoticeView([])).toBeNull();
  });
  it("mixta: el 504 a $0 se nombra como omitido y la factura sigue", () => {
    const v = nonBillableNoticeView([it_("P1", 85000), it_("504", 0, "CONTROL Y CORTE DE PUNTOS")]);
    expect(v).toMatchObject({ tone: "info", title: "No se factura: Control y corte de puntos" });
    expect(v?.lines.join(" ")).toContain("$0");
    expect(v?.lines.join(" ")).not.toContain("nada que emitir");
  });
  it("solo 504 a $0: dice que no hay nada que emitir", () => {
    const v = nonBillableNoticeView([it_("504", 0)]);
    expect(v?.title).toBe("No se factura: Control y corte de puntos");
    expect(v?.lines.join(" ")).toContain("nada que emitir");
  });
  it("504 con precio (D-5): avisa que SÍ se factura, nunca «No se factura»", () => {
    const v = nonBillableNoticeView([it_("P1", 1000), it_("504", 5000)]);
    expect(v?.tone).toBe("warn");
    expect(v?.title).not.toMatch(/^No se factura/);
    expect(v?.title).toContain("tiene precio");
  });
  it("504 con importe no finito no se omite: avisa, no afirma $0", () => {
    const v = nonBillableNoticeView([it_("504", Number.NaN)]);
    expect(v?.tone).toBe("warn");
  });
  it("0 negativo cuenta como 0; 504 omitido y con precio a la vez muestran ambos avisos", () => {
    const v = nonBillableNoticeView([it_("504", -0), it_("504", 3000)]);
    expect(v?.tone).toBe("warn");
    expect(v?.lines.length).toBeGreaterThanOrEqual(2);
  });
});
