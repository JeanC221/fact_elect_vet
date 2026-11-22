import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DrawerPaymentLedger } from "@/components/DrawerPaymentLedger";
import { DrawerItemsFold } from "@/components/DrawerItemsFold";
import { DrawerTotal } from "@/components/DrawerTotal";

/** Plan CF · CF5 — pago en formato libro, ítems plegados y un solo precio (decisiones 7 y 10). */
const ledger = (over: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(DrawerPaymentLedger, {
  mode: "contado", paymentMethod: "Efectivo", methodOptions: ["Efectivo", "Tarjeta"], methodError: undefined, total: 329800, paid: 329800, balanced: true,
  editingAmount: false, disabled: false, onMethodChange: () => {}, onPaidChange: () => {}, onEditAmount: () => {}, ...over,
} as never));

describe("DrawerPaymentLedger (CF5)", () => {
  it("contado con medio: «Forma ··· Contado», sin selector y sin «Pagado»", () => {
    const out = ledger();
    expect(out).toContain("Contado");
    expect(out).not.toContain("<select");
    expect(out).not.toContain("Pagado");
    expect(out).not.toContain("Recibo pendiente");
  });

  it("contado sin medio: aparece el selector (id qe-paymentMethod) con su error", () => {
    const out = ledger({ paymentMethod: "", methodError: "Elija la forma de pago" });
    expect(out).toContain('id="qe-paymentMethod"');
    expect(out).toContain("Elija la forma de pago");
  });

  it("crédito: «Forma ··· Crédito», insignia «Recibo pendiente» y la nota del abono en Siigo; nunca selector", () => {
    const out = ledger({ mode: "credito", paymentMethod: "" });
    expect(out).toContain("Crédito");
    expect(out).toContain("Recibo pendiente");
    expect(out).toContain("Después de emitir, registre el abono en Siigo");
    expect(out).not.toContain("<select");
  });

  it("pagado distinto del total: aparece «Pagado», la faja de conciliación y el id qe-paidAmount", () => {
    const out = ledger({ paid: 300000, balanced: false });
    expect(out).toContain("Pagado");
    expect(out).toContain('id="qe-paidAmount"');
    expect(out).toContain("reconciliation-bar");
  });

  it("editando el valor pagado: input numérico aunque cuadre", () => {
    const out = ledger({ editingAmount: true });
    expect(out).toContain('type="number"');
    expect(out).toContain('id="qe-paidAmount"');
  });
});

describe("DrawerItemsFold y DrawerTotal (CF5)", () => {
  const items = [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }, { code: "P2", name: "Hemograma", quantity: 1, lineTotal: 68000 }];
  const fold = (open: boolean) => renderToStaticMarkup(createElement(DrawerItemsFold, { items, open, unmappedCodes: new Set(["P2"]), onToggle: () => {} }));

  it("plegado: cuenta los ítems, sin precios ni nombres", () => {
    const out = fold(false);
    expect(out).toContain("2 ítems");
    expect(out).toContain('aria-expanded="false"');
    expect(out).not.toContain("Hemograma");
    expect(out).not.toContain("85.000");
  });

  it("abierto (CP5): una fila por ítem «nombre ··· cantidad × valor», sin tabla, e insignia sin producto", () => {
    const out = fold(true);
    expect(out).toContain('aria-expanded="true"');
    expect(out).not.toContain("<table");
    expect(out.match(/data-item-row/g)).toHaveLength(2);
    expect(out).toContain("Hemograma");
    expect(out).toContain("1 ×");
    expect(out).toContain("$ 68.000");
    expect(out).toContain("border-dotted");
    expect(out).toContain('title="Hemograma"');
    expect(out).toContain("truncate");
    expect(out.match(/Sin producto en Siigo/g)).toHaveLength(1);
  });

  it("un solo precio: «Total factura» con el monto", () => {
    const out = renderToStaticMarkup(createElement(DrawerTotal, { total: 329800 }));
    expect(out).toContain("Total factura");
    expect(out).toContain("$ 329.800");
  });
});

describe("DrawerPaymentLedger (CF7) — selector que faltaba al abrir", () => {
  it("con `forceSelector` el selector sigue visible tras elegir el medio (se puede corregir la elección)", () => {
    expect(ledger({ paymentMethod: "Efectivo", forceSelector: true })).toContain('id="qe-paymentMethod"');
  });
  it("en crédito `forceSelector` no muestra selector", () => {
    expect(ledger({ mode: "credito", paymentMethod: "", forceSelector: true })).not.toContain("<select");
  });
});
