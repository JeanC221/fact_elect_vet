import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CreditNoteMarkedList } from "@/components/CreditNoteMarkedList";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";

const item = (id: string): CreditNoteQueueItem => ({
  provetCreditNoteId: id, creditNoteNumber: "11240001234", consultationId: "17150", documentKey: "11260011579", originKind: "consultation", state: "outside_app", message: "x", siigoInvoiceId: null,
  totalCents: 7_280_000, lines: [], suggestedReason: null, detectedAt: "2026-11-16T15:00:00Z", businessDaysPending: 4, alert: "overdue", outsideMarked: true, invoicePaymentMode: null,
});
const html = (props: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(CreditNoteMarkedList, { items: [item("29394")], ctx: () => ({ client: "MARIA", patient: "KIARA" }), onUnmark: () => {}, busyId: null, ...props }));

describe("CreditNoteMarkedList", () => {
  it("sin filas no pinta nada", () => {
    expect(html({ items: [] })).toBe("");
  });
  it("título con el conteo, devolución, factura, cliente, valor y «Deshacer» por fila", () => {
    const m = html();
    for (const t of ["Marcadas como hechas en Siigo (1)", "Devolución 11240001234", "11260011579", "MARIA · KIARA", "− $ 72.800", "Deshacer"]) expect(m).toContain(t);
    expect(m).toContain("<details");
  });
  it("mientras una se deshace, su botón queda apagado", () => {
    expect(html({ busyId: "29394" })).toMatch(/<button[^>]*disabled=""[^>]*>[^<]*Deshaciendo…|<button[^>]*disabled=""/);
    expect(html({ busyId: "otra" })).not.toMatch(/disabled=""/);
  });
  it("sin manejador no ofrece «Deshacer»", () => {
    expect(html({ onUnmark: undefined })).not.toContain("Deshacer");
  });
});
