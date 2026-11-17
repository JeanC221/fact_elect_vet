import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import { QueueTotalContent } from "@/components/QueueCells";
import type { ConsultationQueueRow, QuickEditDetail } from "@/mappers/consultationQueue";

/** Plan O · O1: an open sale (`pending`) has no lines on purpose; the screens must not read that as a data problem. Closed rows keep every warning. */
const MISMATCH = { expectedTotal: 214900, itemsTotal: 0, deltaCents: 21490000 };
const person = { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "Calle 80", city: "Barranquilla" };

function row(over: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow {
  return {
    id: "C1", clientId: "K1", clientName: "María José Pérez Gómez", clientDoc: "CC 123456789", customer: person, identificationType: "CC", identificationNumber: "123456789",
    email: "a@b.co", phone: "3105550101", items: [], patientName: "Firulais", total: 214900, paymentMethod: "Pendiente", provetStatus: "pending",
    createdAt: new Date("2026-10-30T15:00:00Z"), totalMismatch: MISMATCH, fullyReversed: false, hasCreditNote: false, queueState: null, ...over,
  };
}
function detail(over: Partial<QuickEditDetail> = {}): QuickEditDetail {
  return {
    id: "C1", clientName: "María José Pérez Gómez", identificationType: "CC", identificationNumber: "123456789", email: "a@b.co", phone: "3105550101",
    patientName: "Firulais", paymentMethod: "Efectivo", paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 214900, items: [],
    createdAt: new Date("2026-10-30T15:00:00Z"), totalMismatch: MISMATCH, fullyReversed: false, hasCreditNote: false, customer: person, ...over,
  };
}
const cell = (r: ConsultationQueueRow): string => renderToStaticMarkup(createElement(QueueTotalContent, { row: r }));
const drawer = (d: QuickEditDetail): string => renderToStaticMarkup(createElement(QuickEditDrawer, {
  detail: d, isSubmitting: false, errorMessage: null, gate: { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit: () => {},
}));

describe("O1 — QueueTotalContent", () => {
  it("pending: no «Líneas: $0»", () => expect(cell(row())).not.toContain("Líneas:"));
  it("closed: the warning stays", () => expect(cell(row({ provetStatus: "closed" }))).toContain("Líneas:"));
});

describe("O1 — the drawer of a pending row", () => {
  const out = drawer(detail({ provetPending: true }));
  it("no line alerts", () => {
    expect(out).not.toContain("Los totales de Provet no cuadran");
    expect(out).not.toContain("no tiene ítems registrados");
    expect(out).not.toContain("Revisé las líneas");
    expect(out).not.toContain('data-testid="unbalanced-note"');
    expect(out).not.toContain("no cuadra");
  });
  it("closed: the same detail keeps every alert", () => {
    const closed = drawer(detail());
    expect(closed).toContain("Los totales de Provet no cuadran");
    expect(closed).toContain("no tiene ítems registrados");
    expect(closed).toContain("Revisé las líneas");
  });
});
