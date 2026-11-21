import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CreditNoteQueuePanel } from "@/components/CreditNoteQueuePanel";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { creditModeBlockView } from "@/mappers/creditModeView";

const item = (id: string, extra: Partial<CreditNoteQueueItem> = {}): CreditNoteQueueItem => ({
  provetCreditNoteId: id, consultationId: `4${id}`, documentKey: null, originKind: "consultation", state: "ready", message: "Lista para emitir.", siigoInvoiceId: `inv-${id}`, totalCents: 3_500_000,
  lines: [], suggestedReason: 1, detectedAt: "2026-11-12T10:00:00Z", businessDaysPending: 1, alert: "pending", invoicePaymentMode: "contado", ...extra,
});
const html = (items: CreditNoteQueueItem[], context: (i: CreditNoteQueueItem) => Record<string, unknown>) => renderToStaticMarkup(createElement(CreditNoteQueuePanel, {
  data: { items, meta: { alertBusinessDays: 3, overdue: 0, currentPaymentMode: "contado" } }, isLoading: false, loadError: null, onRefresh: () => {}, onEmit: () => {}, context,
}));
const emitButton = (m: string) => m.match(/<button[^>]*>Emitir nota crédito<\/button>/g) ?? [];

describe("CreditNoteQueuePanel: factura a crédito (A2 · T9)", () => {
  it("crédito: «Emitir nota crédito» apagado, estado «Factura a crédito» y motivo", () => {
    const m = html([item("7752")], () => ({ invoiceNumber: "FE-1-2190", creditBlock: creditModeBlockView("credito") }));
    expect(emitButton(m)[0]).toMatch(/disabled=""/);
    expect(m).toContain("Factura a crédito");
    expect(m).toContain("Siigo Nube");
  });

  it("desconocido: apagado con «Forma de pago sin confirmar»", () => {
    const m = html([item("7753")], () => ({ invoiceNumber: "FE-1-2141", creditBlock: creditModeBlockView(undefined) }));
    expect(emitButton(m)[0]).toMatch(/disabled=""/);
    expect(m).toContain("Forma de pago sin confirmar");
  });

  it("contado, o factura que no está en la página cargada: activo y sin cambios (control)", () => {
    const m = html([item("7740"), item("7741")], (i) => (i.provetCreditNoteId === "7740" ? { creditBlock: creditModeBlockView("contado") } : {}));
    const buttons = emitButton(m);
    expect(buttons).toHaveLength(2);
    for (const b of buttons) expect(b).not.toMatch(/disabled=""/);
    expect(m).toContain("Lista para emitir");
  });
});
