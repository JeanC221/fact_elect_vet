import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueStatusContent, QueueTotalContent } from "@/components/QueueCells";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

/** Estado de la cola, mezcla aprobada 2026-11-21: «Lista» en verde, etiquetas cortas y «Nota crédito» en Estado. */
const mk = (extra: Partial<ConsultationQueueRow> = {}, reason: string | null = null): ConsultationQueueRow => ({
  id: "1", clientId: "c", clientName: "Ana", clientDoc: "1", identificationType: "CC", identificationNumber: "1", email: "", phone: "", items: [],
  patientName: "Toby", total: 1000, paymentMethod: "Pendiente", provetStatus: "closed", createdAt: new Date("2026-11-20T15:00:00Z"),
  finalizedAt: "2026-11-20T16:00:00Z", totalMismatch: null, fullyReversed: false, hasCreditNote: false,
  queueState: { state: "PENDIENTE", reason, message: null }, ...extra,
} as never);
const status = (row: ConsultationQueueRow, props: { unmappedCount?: number; pairNote?: string } = {}) => renderToStaticMarkup(createElement(QueueStatusContent, { row, isAdmin: false, ...props }));

describe("QueueStatusContent — mezcla aprobada", () => {
  it("fila sin nada que atender: «Lista» en verde y no «Por facturar»", () => {
    const m = status(mk());
    expect(m).toContain("Lista");
    expect(m).toContain("status-accepted");
    expect(m).not.toContain("Por facturar");
  });
  it("Falta mapear sola: sin «Lista» al lado", () => {
    const m = status(mk(), { unmappedCount: 1 });
    expect(m).toContain("Falta mapear");
    expect(m).not.toContain("Lista");
  });
  it("Posible FV: «Revisar en Siigo» y la nota corta de la fila", () => {
    const m = status(mk({ externalMatch: { kind: "many", names: ["FV-3-20841", "FV-3-20842"] } }), { pairNote: "Mismo valor que FV-3-20841, 20842" });
    expect(m).toContain("Revisar en Siigo");
    expect(m).toContain("Mismo valor que FV-3-20841, 20842");
    expect(m).not.toContain("Posible FV");
  });
  it("Nota crédito: etiqueta roja en Estado, junto a Falta mapear; ya no cuelga del total", () => {
    const row = mk({ hasCreditNote: true });
    const m = status(row, { unmappedCount: 2 });
    expect(m).toContain("Nota crédito");
    expect(m).toContain("status-rejected");
    expect(m).toContain("Falta mapear");
    expect(m).not.toContain("Lista");
    expect(renderToStaticMarkup(createElement(QueueTotalContent, { row }))).not.toContain("Nota crédito");
  });
  it("los avisos del total que no se mueven siguen bajo el total (línea de revertida)", () => {
    expect(renderToStaticMarkup(createElement(QueueTotalContent, { row: mk({ fullyReversed: true, hasCreditNote: true }) }))).toContain("Revertida (nota crédito)");
  });
  it("Factura anulada (rebill) y los demás estados no se vuelven «Lista»", () => {
    expect(status(mk({}, "rebill"))).toContain("Factura anulada");
    expect(status(mk({ queueState: { state: "ERROR", reason: "dian_rejected", message: "x" } as never }))).toContain("Rechazada por la DIAN");
    expect(status(mk({ queueState: null }))).toContain("Sin verificar");
  });
  it("una venta abierta en Provet sigue diciendo «Sin finalizar en Provet»", () => {
    expect(status(mk({ provetStatus: "pending" }))).toContain("Sin finalizar en Provet");
  });
});
