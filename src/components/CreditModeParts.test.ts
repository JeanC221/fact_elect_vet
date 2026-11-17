import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CreditReceiptAlert } from "@/components/CreditModeParts";

const html = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(CreditReceiptAlert, { invoiceNumber: "FE-1-2190", ...props }));

describe("CreditReceiptAlert (Plan O · O8)", () => {
  it("con datos: título del abono, «Copiar número» y enlace a Siigo Nube en otra pestaña", () => {
    const m = html({ total: 142500, paymentMethod: "Efectivo", onConfirm: async () => true });
    expect(m).toContain("Recibo de abono pendiente · FE-1-2190");
    expect(m).toContain("en efectivo");
    expect(m).toContain("Copiar número");
    const a = m.match(/<a [^>]*>/)?.[0] ?? "";
    expect(a).toContain('href="https://siigonube.siigo.com/"');
    expect(a).toContain('target="_blank"');
    expect(a).toContain('rel="noopener noreferrer"');
    expect(m).toContain("Abrir Siigo Nube");
    expect(m).toContain(">Recibo hecho</button>");
  });

  it("solo lectura (sin onConfirm): atajos sí, «Recibo hecho» no", () => {
    const m = html({ total: 142500, paymentMethod: "Efectivo" });
    expect(m).toContain("Copiar número");
    expect(m).not.toContain(">Recibo hecho</button>");
  });

  it("confirmado: solo la nota, sin atajos", () => {
    const m = html({ total: 142500, paymentMethod: "Efectivo", confirmedAt: new Date("2026-11-17T15:00:00Z") });
    expect(m).toContain("Recibo de abono hecho");
    expect(m).not.toContain("Copiar número");
  });
});
