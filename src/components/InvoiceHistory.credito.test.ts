import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InvoiceHistory } from "@/components/InvoiceHistory";
import type { InvoiceHistoryEntry } from "@/mappers/invoiceHistory";

const NOW = new Date("2026-11-16T12:00:00Z");
function entry(id: string, extra: Partial<InvoiceHistoryEntry> = {}): InvoiceHistoryEntry {
  return { invoiceId: id, cufe: "C", status: "Accepted", consultationId: `c-${id}`, paymentMethod: "Efectivo", emittedAt: new Date("2026-11-16T10:00:00Z"), patientName: "Luna", documentKind: "invoice", invoiceNumber: `FE-1-${id}`, ...extra } as InvoiceHistoryEntry;
}
const PAGE = { page: 1, pageSize: 15 as const, status: "All" as const, search: "", sort: null, onPageChange: () => {}, onPageSizeChange: () => {}, onStatusChange: () => {}, onSearchChange: () => {}, onSort: () => {} };
const html = (entries: InvoiceHistoryEntry[], extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(InvoiceHistory, { ...PAGE, entries, rows: [], total: entries.length, now: NOW, onAnnul: () => {}, ...extra }));
// «Anular factura» vive en el menú «⋯» (H-05): su estado apagado se prueba en InvoiceHistory.acciones.test.ts.

describe("InvoiceHistory: crédito (A2 · T9)", () => {
  it("crédito: motivo escrito y aviso de abono en la fila", () => {
    const m = html([entry("2190", { paymentMode: "credito" })]);
    expect(m).toContain("se emitió a crédito");
    expect(m).toContain("Recibo de abono pendiente · FE-1-2190");
    expect(m).toContain("Copiar número");
    expect(m).not.toContain("siigonube.siigo.com");
    expect(m).not.toContain("Recibo de caja");
  });

  it("modo desconocido: motivo escrito, sin aviso de abono", () => {
    const m = html([entry("2141")]);
    expect(m).toContain("No se pudo confirmar cómo se emitió");
    expect(m).not.toContain("Recibo de abono pendiente");
  });

  it("contado: sin motivo ni aviso (control)", () => {
    const m = html([entry("2181", { paymentMode: "contado" })]);
    expect(m).not.toContain("se emitió a crédito");
    expect(m).not.toContain("Recibo de abono pendiente");
  });

  it("una factura a crédito anulada o rechazada ya no pide el abono", () => {
    expect(html([entry("1", { paymentMode: "credito", status: "Annulled" })])).not.toContain("Recibo de abono pendiente");
    expect(html([entry("2", { paymentMode: "credito", status: "Rejected" })])).not.toContain("Recibo de abono pendiente");
  });

  it("«Recibo hecho»: el aviso trae el botón si hay acción; sin acción (celular, solo lectura) no", () => {
    const withAction = html([entry("2190", { paymentMode: "credito" })], { onConfirmReceipt: async () => true });
    expect(withAction).toMatch(/<button[^>]*>[^<]*Recibo hecho/);
    expect(html([entry("2190", { paymentMode: "credito" })])).not.toMatch(/<button[^>]*>[^<]*Recibo hecho/);
  });

  it("con el recibo ya marcado el aviso desaparece y queda la constancia", () => {
    const m = html([entry("2190", { paymentMode: "credito", receiptConfirmedAt: new Date("2026-11-16T20:00:00Z") })], { onConfirmReceipt: async () => true });
    expect(m).not.toContain("Recibo de abono pendiente");
    expect(m).toContain("Recibo de abono hecho");
  });
});
