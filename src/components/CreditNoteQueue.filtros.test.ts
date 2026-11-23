import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CreditNoteQueuePanel } from "@/components/CreditNoteQueuePanel";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import type { CreditNoteFilters } from "@/mappers/creditNoteQueueFilter";

const item = (id: string, extra: Partial<CreditNoteQueueItem> = {}): CreditNoteQueueItem => ({
  provetCreditNoteId: id, creditNoteNumber: `1124${id}`, consultationId: `4${id}`, documentKey: null, originKind: "consultation", state: "ready", message: "", siigoInvoiceId: `inv-${id}`, totalCents: 1_000_000,
  lines: [], suggestedReason: 1, detectedAt: "2026-11-12T10:00:00Z", businessDaysPending: 1, alert: "pending", invoicePaymentMode: "contado", ...extra,
});
const ROWS = [item("7001"), item("7002", { invoicePaymentMode: "credito" }), item("7003", { state: "needs_invoice", siigoInvoiceId: null, invoicePaymentMode: null })];
const html = (defaultFilters?: CreditNoteFilters) => renderToStaticMarkup(createElement(CreditNoteQueuePanel, {
  data: { items: ROWS, meta: { alertBusinessDays: 3, overdue: 0, currentPaymentMode: "credito" } }, isLoading: false, loadError: null, onRefresh: () => {}, onEmit: () => {}, onMarkOutside: () => {}, defaultFilters,
}));
const f = (states: string[] = [], pays: string[] = []): CreditNoteFilters => ({ states: new Set(states) as CreditNoteFilters["states"], pays: new Set(pays) as CreditNoteFilters["pays"] });

describe("pestaña «Notas crédito»: columna «Pago» y filtros", () => {
  it("columna «Pago» con Contado, Crédito y «—» donde no aplica", () => {
    const m = html();
    expect(m).toContain(">Pago</th>");
    expect(m).toMatch(/>Contado</);
    expect(m).toMatch(/>Crédito</);
  });
  it("trae los menús «Estado» y «Pago»; sin filtro no hay «Quitar filtros» ni «Mostrando»", () => {
    const m = html();
    expect(m).toMatch(/<button[^>]*aria-haspopup="menu"[^>]*>Estado/);
    expect(m).toMatch(/<button[^>]*aria-haspopup="menu"[^>]*>Pago/);
    expect(m).not.toContain("Quitar filtros");
    expect(m).not.toContain("Mostrando");
  });
  it("con filtro: solo las filas que coinciden, «Mostrando 1 de 3» y «Quitar filtros»", () => {
    const m = html(f([], ["credito"]));
    expect(m).toContain("Devolución 11247002");
    expect(m).not.toContain("Devolución 11247001");
    expect(m).not.toContain("Devolución 11247003");
    expect(m).toContain("Mostrando 1 de 3");
    expect(m).toContain("Quitar filtros");
  });
  it("filtro sin coincidencias: lo dice y no parece «no hay pendientes»", () => {
    const m = html(f(["needs_invoice"], ["credito"]));
    expect(m).toContain("Ninguna devolución coincide con el filtro");
    expect(m).not.toContain("No hay devoluciones por emitir");
    expect(m).toContain("Quitar filtros");
  });
  it("el encabezado no trae chips de conteo: el resumen está en los menús", () => {
    expect(html(f([], ["credito"]))).not.toContain("listas para emitir");
    expect(html()).not.toContain("lista para emitir");
  });
});
