import { describe, expect, it } from "vitest";
import { creditNoteOriginView } from "@/mappers/creditNoteOriginView";

describe("V8.6 — cómo la cola de devoluciones nombra la factura original", () => {
  it("consulta con factura: el número de factura y debajo «Consulta»", () => {
    expect(creditNoteOriginView({ documentKey: "11260004512", consultationId: "4731", originKind: "consultation" }))
      .toEqual({ number: "11260004512", kind: "Consulta", text: "factura 11260004512" });
  });
  it("venta de mostrador (consultationId null): el número y «Venta de mostrador», nunca «consulta #null»", () => {
    const v = creditNoteOriginView({ documentKey: "11260004513", consultationId: null, originKind: "counter_sale" });
    expect(v).toEqual({ number: "11260004513", kind: "Venta de mostrador", text: "factura 11260004513" });
    expect(JSON.stringify(v)).not.toContain("null");
  });
  it("fila vieja sin clave: conserva «consulta #id» (no pasa por número de factura)", () => {
    expect(creditNoteOriginView({ documentKey: null, consultationId: "4731", originKind: null }))
      .toEqual({ number: "#4731", kind: "Consulta", text: "consulta #4731" });
  });
  it("original sin resolver (sin clave ni consulta): guion, sin tipo", () => {
    expect(creditNoteOriginView({ documentKey: null, consultationId: null, originKind: null }))
      .toEqual({ number: "—", kind: null, text: "su factura original" });
  });
});
