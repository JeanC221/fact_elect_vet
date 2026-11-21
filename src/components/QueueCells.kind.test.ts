import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueDocLabel, queueRowKind } from "@/components/QueueCells";
import { ConsultationReadOnlySummary } from "@/components/ConsultationReadOnlySummary";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

function row(over: Partial<ConsultationQueueRow>): ConsultationQueueRow {
  return {
    id: "11260004509", consultationId: "77", invoiceId: "9", clientId: "1", clientName: "Paula Henao Díaz", clientDoc: "1020334981",
    identificationType: "13", identificationNumber: "1020334981", email: "", phone: "", items: [], patientName: "Rocky", total: 96000,
    paymentMethod: "Efectivo", provetStatus: "closed", createdAt: new Date("2026-11-19T22:48:00Z"), finalizedAt: null,
    totalMismatch: null, fullyReversed: false, hasCreditNote: false, ...over,
  } as unknown as ConsultationQueueRow;
}

describe("V1.6 · tipo de la fila: «Consulta» / «Venta de mostrador»", () => {
  it("consultationId null ⇒ venta de mostrador; con id o sin el campo (fila en caché) ⇒ consulta", () => {
    expect(queueRowKind(row({ consultationId: null }))).toBe("Venta de mostrador");
    expect(queueRowKind(row({ consultationId: "77" }))).toBe("Consulta");
    expect(queueRowKind(row({ consultationId: undefined }))).toBe("Consulta");
  });

  it("la celda muestra el número y debajo el tipo", () => {
    const sale = renderToStaticMarkup(createElement(QueueDocLabel, { row: row({ consultationId: null }) }));
    expect(sale).toContain("11260004509");
    expect(sale).toContain("Venta de mostrador");
    const cons = renderToStaticMarkup(createElement(QueueDocLabel, { row: row({}) }));
    expect(cons).toContain("Consulta");
    expect(cons).not.toContain("Venta de mostrador");
  });

  it("el resumen de solo lectura (el ojo) dice el tipo y no inventa paciente en una venta", () => {
    const html = (r: ConsultationQueueRow) => renderToStaticMarkup(createElement(ConsultationReadOnlySummary, { row: r, isAdmin: false, onClose: () => {} }));
    const sale = html(row({ consultationId: null, patientName: "—" }));
    expect(sale).toContain("Venta de mostrador");
    expect(sale).toContain("19/11");
    expect(sale).not.toContain("· —");
    expect(html(row({}))).toContain("Rocky");
    expect(html(row({}))).toContain("Consulta");
  });
});
