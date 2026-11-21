import { describe, expect, it } from "vitest";
import { CREDIT_FIELD_LABEL, creditModeBlockView, creditReceiptNotice } from "@/mappers/creditModeView";
import { formatCOP } from "@/mappers/consultationQueue";

describe("creditModeView (P4/A2 · T9)", () => {
  it("contado no bloquea nada", () => {
    expect(creditModeBlockView("contado")).toBeNull();
  });

  it("crédito: etiqueta y textos de anular y de nota crédito, en español", () => {
    const b = creditModeBlockView("credito");
    expect(b?.label).toBe("Factura a crédito");
    expect(b?.annulShort).toBe("A crédito: anúlela en Siigo Nube con el área que corresponde.");
    expect(b?.annul).toContain("se emitió a crédito");
    expect(b?.annul).toContain("Anúlela en Siigo Nube con el área que corresponde");
    expect(b?.creditNote).toContain("Siigo Nube");
  });

  it.each([undefined, null])("modo desconocido (%s): bloquea y manda a Siigo Nube", (mode) => {
    const b = creditModeBlockView(mode);
    expect(b?.label).toBe("Forma de pago sin confirmar");
    expect(b?.annulShort).toBe("Forma de pago sin confirmar: anúlela en Siigo Nube con el área que corresponde.");
    expect(b?.annul).toContain("No se pudo confirmar cómo se emitió");
    expect(b?.annul).toContain("Siigo Nube");
  });

  it("el campo del panel y el aviso de abono usan los textos del plan", () => {
    expect(CREDIT_FIELD_LABEL).toBe("Crédito — abono en Siigo Nube");
    expect(creditReceiptNotice("FE-1-2190").title).toBe("Haga el recibo de abono a la FE-1-2190 en Siigo Nube");
  });

  describe("aviso de abono con datos (Plan O · O8, mockup R-02)", () => {
    it("título con número, total y forma real en minúscula", () => {
      const n = creditReceiptNotice("FE-1-2190", { total: 142500, paymentMethod: "Efectivo" });
      expect(n.title).toBe(`Recibo de abono pendiente · FE-1-2190 · ${formatCOP(142500)} en efectivo`);
      expect(n).toEqual({ title: n.title }); // sin párrafo de instrucciones (Jean, 2026-11-21)
    });

    it("sin forma de pago en la fila: no la inventa", () => {
      const n = creditReceiptNotice("FE-1-2190", { total: 142500, paymentMethod: "  " });
      expect(n.title).toBe(`Recibo de abono pendiente · FE-1-2190 · ${formatCOP(142500)}`);
      expect(n.title).not.toContain("en  ");
    });

    it("sin datos: el texto de siempre", () => {
      expect(creditReceiptNotice("FE-1-2190").title).toBe("Haga el recibo de abono a la FE-1-2190 en Siigo Nube");
    });
  });
});
