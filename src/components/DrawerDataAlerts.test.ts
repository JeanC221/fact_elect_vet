import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DrawerDataAlerts, type DrawerDataAlertsProps } from "./DrawerDataAlerts";
import type { QuickEditDetail } from "@/mappers/consultationQueue";

const detail = { total: 100000, items: [], provetPending: false, totalMismatch: null, fullyReversed: false, hasCreditNote: false } as unknown as QuickEditDetail;
const base: DrawerDataAlertsProps = { detail, isSubmitting: false, isAdmin: false, missingFallback: false, unmappedItems: [], missingSiigoSettings: false, documentTypeId: 1, sellerId: 2, itemsTotal: 100000, netConfirmed: false, onNetConfirmed: () => {} };
const html = (o: Partial<DrawerDataAlertsProps>) => renderToStaticMarkup(createElement(DrawerDataAlerts, { ...base, ...o }));

describe("DrawerDataAlerts", () => {
  it("sin avisos no pinta nada", () => expect(html({})).toBe(""));
  it("nota crédito parcial: aviso y casilla qe-netConfirmed", () => {
    const out = html({ detail: { ...detail, hasCreditNote: true } as QuickEditDetail });
    expect(out).toContain("nota crédito parcial");
    expect(out).toContain('id="qe-netConfirmed"');
  });
  it("revertida por completo: sin casilla", () => {
    const out = html({ detail: { ...detail, hasCreditNote: true, fullyReversed: true } as QuickEditDetail });
    expect(out).toContain("No hay factura que emitir");
    expect(out).not.toContain("qe-netConfirmed");
  });
  it("sin configuración de Siigo: id qe-settings", () => expect(html({ missingSiigoSettings: true })).toContain('id="qe-settings"'));
});
