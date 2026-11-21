import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConsultationReadOnlySummary } from "@/components/ConsultationReadOnlySummary";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

/** Plan V · V5.2b: el ojo trae el motivo, la fecha de finalización y, solo en «Descartadas», «Volver a la lista». */
const mk = (state: string, extra: Partial<ConsultationQueueRow> = {}, message: string | null = null): ConsultationQueueRow => ({
  id: "11260004509", clientId: "c", clientName: "Ana", clientDoc: "1", identificationType: "CC", identificationNumber: "1", email: "", phone: "", items: [],
  patientName: "Firulais", total: 1000, paymentMethod: "Efectivo", provetStatus: "closed", createdAt: new Date("2026-11-19T22:40:00Z"),
  finalizedAt: "2026-11-19T22:48:00Z", totalMismatch: null, fullyReversed: false, hasCreditNote: false,
  queueState: { state, reason: state === "FUERA_DE_CORTE" ? "before_billing_start" : null, message, ...(state === "DESCARTADA" ? { since: "2026-11-20T15:42:00Z" } : {}) }, ...extra,
} as never);
const html = (row: ConsultationQueueRow) => renderToStaticMarkup(createElement(ConsultationReadOnlySummary, { row, isAdmin: false, onClose: () => undefined }));

describe("ConsultationReadOnlySummary — motivo (V5.2b)", () => {
  it("Descartada: motivo, quién y cuándo, Finalizada y «Volver a la lista»", () => {
    const m = html(mk("DESCARTADA", {}, "Descartada por Laura Gómez"));
    for (const t of ["Por qué no está en Listas", "Descartada por Laura Gómez · 20/11 · 10:42", "Finalizada", "19/11 · 17:48", "Volver a la lista"]) expect(m).toContain(t);
  });
  it("Anterior al inicio de la app: motivo y fecha, sin «Volver a la lista»", () => {
    const m = html(mk("FUERA_DE_CORTE"));
    expect(m).toContain("Anterior al inicio de la app");
    expect(m).toContain("19/11 · 17:48");
    expect(m).not.toContain("Volver a la lista");
  });
  it("Sin cobro: motivo, sin «Volver a la lista»", () => {
    const m = html(mk("PENDIENTE", { total: 0 }));
    expect(m).toContain("Sin cobro");
    expect(m).not.toContain("Volver a la lista");
  });
  it("Ya facturada en Siigo: la FV en el motivo", () => {
    expect(html(mk("PENDIENTE", { externalMatch: { kind: "one", name: "FV-3-20790" } }))).toContain("Ya facturada en Siigo · FV-3-20790");
  });
  it("una fila de «Listas» (celular) conserva «Estado» y no trae motivo", () => {
    const m = html(mk("PENDIENTE"));
    expect(m).not.toContain("Por qué no está en Listas");
    expect(m).toContain("Estado");
  });
});
