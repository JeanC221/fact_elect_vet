import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuickEditNonBillableNote } from "@/components/QuickEditNonBillableNote";

const row = (code: string, lineTotal: number) => ({ code, name: "X", quantity: 1, lineTotal });
const html = (items: ReturnType<typeof row>[]) => renderToStaticMarkup(createElement(QuickEditNonBillableNote, { items }));

describe("V6.3 · QuickEditNonBillableNote", () => {
  it("504 a $0: muestra «No se factura: Control y corte de puntos»", () => {
    const h = html([row("P1", 1000), row("504", 0)]);
    expect(h).toContain("No se factura: Control y corte de puntos");
    expect(h).toContain('data-testid="non-billable-note"');
  });
  it("sin 504 no pinta nada", () => { expect(html([row("P1", 1000)])).toBe(""); });
  it("504 con precio: alerta, no «No se factura»", () => {
    const h = html([row("504", 5000)]);
    expect(h).toContain('role="alert"');
    expect(h).not.toContain("No se factura:");
  });
});
