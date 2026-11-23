import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PaymentModeSetting, creditFormOptions, paymentModeBlocksSave, paymentModeErrorMessage } from "@/components/PaymentModeSetting";
import type { SiigoPaymentType } from "@/schemas/siigo";

// IDs inventados: ningún ID de Siigo vive en código.
const types: SiigoPaymentType[] = [
  { id: 7001, name: "Crédito 30", type: "Crédito", active: true, due_date: true },
  { id: 7002, name: "Efectivo", type: "Efectivo", active: true, due_date: false },
  { id: 7003, name: "Sin bandera", type: "Otro", active: true },
  { id: 7004, name: "Crédito viejo", type: "Crédito", active: false, due_date: true },
];

function html(props: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(
    createElement(PaymentModeSetting, { mode: "contado", creditPaymentTypeId: null, paymentTypes: types, onChange: () => {}, ...props }),
  );
}

describe("PaymentModeSetting (P4/A2 T8)", () => {
  it("creditFormOptions: solo formas activas con due_date true", () => {
    expect(creditFormOptions(types).map((t) => t.id)).toEqual([7001]);
    expect(creditFormOptions([])).toEqual([]);
  });

  it("título y dos radios con el texto del plan; contado marcado por defecto", () => {
    const out = html();
    expect(out).toContain("Forma de pago de la factura");
    expect(out).toContain("Contado (forma de pago de Provet)");
    expect(out).toContain("Crédito, con abono posterior en Siigo Nube");
    expect(out).toMatch(/type="radio"[^>]*value="contado"[^>]*checked|checked[^>]*value="contado"/);
    expect(out).not.toContain("Forma de pago de crédito en Siigo");
  });

  it("crédito: select con solo formas de vencimiento y el texto fijo", () => {
    const out = html({ mode: "credito", creditPaymentTypeId: 7001 });
    expect(out).toContain("Forma de pago de crédito en Siigo");
    expect(out).toContain("Crédito 30");
    expect(out).not.toContain("Efectivo");
    expect(out).not.toContain("Sin bandera");
    expect(out).not.toContain("Crédito viejo");
    expect(out).toContain("La factura sale con vencimiento el mismo día. El recibo de abono se hace en Siigo Nube. Estas facturas no se pueden anular desde la app.");
  });

  it("crédito con catálogo vacío: pide sincronizar y no hay select", () => {
    const out = html({ mode: "credito", paymentTypes: [] });
    expect(out).toContain("Sincronice el catálogo de Siigo");
    expect(out).not.toContain("<select");
  });

  it("paymentModeBlocksSave: crédito sin forma válida bloquea; contado nunca", () => {
    expect(paymentModeBlocksSave("contado", null, [])).toBe(false);
    expect(paymentModeBlocksSave(undefined, null, [])).toBe(false);
    expect(paymentModeBlocksSave("credito", null, types)).toBe(true);
    expect(paymentModeBlocksSave("credito", 7002, types)).toBe(true);
    expect(paymentModeBlocksSave("credito", 7001, [])).toBe(true);
    expect(paymentModeBlocksSave("credito", 7001, types)).toBe(false);
  });

  it("UX10 · CA-03: sin «Confirmar cambio»; crédito avisa y la confirmación es «Guardar»", () => {
    const out = html({ mode: "credito" });
    expect(out).not.toContain("Confirmar cambio");
    expect(out).toContain("Las facturas nuevas saldrán a crédito");
    expect(html({ mode: "contado" })).not.toContain("Las facturas nuevas saldrán a crédito");
    expect(out).not.toContain('role="dialog"');
  });

  it("error del servidor, en español, junto al campo", () => {
    const out = html({ mode: "credito", creditPaymentTypeId: 7001, error: "La forma de pago elegida no está activa." });
    expect(out).toContain("La forma de pago elegida no está activa.");
    expect(out).toContain('role="alert"');
  });

  it("paymentModeErrorMessage: solo los códigos de §2.3; el resto no es del campo", () => {
    const m = "msg";
    for (const code of ["credit_payment_type_required", "credit_payment_type_invalid", "payment_catalog_unavailable"]) {
      expect(paymentModeErrorMessage(code, m)).toBe(m);
    }
    expect(paymentModeErrorMessage("invalid_payload", m)).toBeNull();
    expect(paymentModeErrorMessage(undefined, m)).toBeNull();
  });
});
