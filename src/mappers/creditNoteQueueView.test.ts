import { describe, it, expect } from "vitest";
import {
  parseCreditNoteQueueResponse,
  creditNoteStatePresentation,
  alertLabel,
  reasonOptionsForPartial,
  buildPartialPayloadFromQueueItem,
  OriginalInvoiceNotInHistoryError,
} from "@/mappers/creditNoteQueueView";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import type { InvoiceHistoryEntry } from "@/mappers/invoiceHistory";
import type { CatalogMapping } from "@/mappers/catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";
import { UnmappedPaymentMethodError } from "@/mappers/catalogMapping";
import { PartialCreditNoteReasonError } from "@/mappers/partialCreditNote";
import { siigoCreditNoteSchema } from "@/mappers/creditNote";

const item = (over: Partial<CreditNoteQueueItem> = {}): CreditNoteQueueItem => ({
  provetCreditNoteId: "60",
  consultationId: "7",
  documentKey: "10000000050",
  originKind: "consultation",
  state: "ready",
  message: "Lista para emitir.",
  siigoInvoiceId: "GUID-50",
  totalCents: 10000,
  lines: [{ provetRowId: "601", creditedRowId: "501", itemCode: "11", name: "Consulta", quantity: 1, lineTotal: 100 }],
  suggestedReason: 1,
  detectedAt: "2026-09-18T15:00:00Z",
  businessDaysPending: 2,
  alert: "pending",
  invoicePaymentMode: "contado",
  ...over,
});

describe("NC2 — outside_app en el esquema del cliente", () => {
  const raw = (state: string) => ({
    items: [{ ...item({ state: state as never, siigoInvoiceId: null, totalCents: null, lines: [] }) }],
    meta: { alertBusinessDays: 3, overdue: 0, currentPaymentMode: "contado" },
  });
  it("acepta outside_app y rechaza un estado desconocido", () => {
    expect(parseCreditNoteQueueResponse(raw("outside_app"))?.items[0].state).toBe("outside_app");
    expect(parseCreditNoteQueueResponse(raw("inventado"))).toBeNull();
  });
  it("lo presenta neutro y sin acción", () => {
    expect(creditNoteStatePresentation("outside_app")).toEqual({ label: "Hacer en Siigo Nube", tone: "neutral", actionable: false });
  });
});

describe("parseCreditNoteQueueResponse", () => {
  it("accepts the route's shape", () => {
    const parsed = parseCreditNoteQueueResponse({ items: [item()], meta: { alertBusinessDays: 3, overdue: 0, currentPaymentMode: "contado" } });
    expect(parsed?.items).toHaveLength(1);
    expect(parsed?.meta.alertBusinessDays).toBe(3);
  });

  it("task 4.10 — accepts a `rejected` item (an unknown state would blank the whole panel)", () => {
    const parsed = parseCreditNoteQueueResponse({ items: [item({ state: "rejected" })], meta: { alertBusinessDays: 3, overdue: 0, currentPaymentMode: "contado" } });
    expect(parsed?.items[0].state).toBe("rejected");
  });

  it("returns null on an unexpected body — never an empty list that reads as 'nothing pending'", () => {
    expect(parseCreditNoteQueueResponse({ items: "nope" })).toBeNull();
    expect(parseCreditNoteQueueResponse(null)).toBeNull();
  });
});

describe("NP2 — el modo de pago en el esquema del cliente", () => {
  const meta = { alertBusinessDays: 3, overdue: 0, currentPaymentMode: "credito" };
  it("acepta contado, credito, unknown y null por fila, y el modo del selector en meta", () => {
    for (const m of ["contado", "credito", "unknown", null] as const) {
      expect(parseCreditNoteQueueResponse({ items: [item({ invoicePaymentMode: m })], meta })?.items[0].invoicePaymentMode).toBe(m);
    }
    expect(parseCreditNoteQueueResponse({ items: [], meta })?.meta.currentPaymentMode).toBe("credito");
  });
  it("sin el modo de la fila o del selector, o con un valor inventado → null (nunca se supone contado)", () => {
    const { invoicePaymentMode: _drop, ...noMode } = item();
    void _drop;
    expect(parseCreditNoteQueueResponse({ items: [noMode], meta })).toBeNull();
    expect(parseCreditNoteQueueResponse({ items: [item({ invoicePaymentMode: "CONTADO" as never })], meta })).toBeNull();
    expect(parseCreditNoteQueueResponse({ items: [], meta: { alertBusinessDays: 3, overdue: 0 } })).toBeNull();
    expect(parseCreditNoteQueueResponse({ items: [], meta: { ...meta, currentPaymentMode: "unknown" } })).toBeNull();
  });
});

describe("presentation", () => {
  it("only 'ready' is actionable from the queue", () => {
    for (const s of ["needs_invoice", "invoice_blocked", "full_reversal", "invalid", "in_progress", "unknown", "rejected"] as const) {
      expect(creditNoteStatePresentation(s).actionable).toBe(false);
    }
    expect(creditNoteStatePresentation("ready").actionable).toBe(true);
  });

  it("alert label: pending counts days; overdue says so; unknown date says so", () => {
    expect(alertLabel(item({ alert: "pending", businessDaysPending: 0 }), 3)).toBe("Quedan 3 días hábiles");
    expect(alertLabel(item({ alert: "pending", businessDaysPending: 2 }), 3)).toBe("Queda 1 día hábil");
    expect(alertLabel(item({ alert: "overdue", businessDaysPending: 3 }), 3)).toBe("Vencida desde hoy");
    expect(alertLabel(item({ alert: "overdue", businessDaysPending: 4 }), 3)).toBe("Vencida hace 1 día hábil");
    expect(alertLabel(item({ alert: "overdue", businessDaysPending: 7 }), 5)).toBe("Vencida hace 2 días hábiles");
    expect(alertLabel(item({ alert: "overdue", businessDaysPending: null }), 3)).toBe("Vencida · fecha desconocida");
    expect(creditNoteStatePresentation("full_reversal").label).toBe("Es devolución total");
  });

  it("reason options: the six DIAN concepts verbatim, 2 disabled for a partial, suggested one first-selected", () => {
    const opts = reasonOptionsForPartial();
    expect(opts.map((o) => o.code)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(opts.find((o) => o.code === 2)?.disabled).toBe(true);
    expect(opts.filter((o) => o.disabled)).toHaveLength(1);
  });
});

describe("buildPartialPayloadFromQueueItem", () => {
  const mapping = {
    items: [{ provetCode: "11", siigoProductId: "P-11" }],
    payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 5 }],
    version: 1, updatedAt: "x", documentTypeId: 1, creditNoteDocumentTypeId: 162, sellerId: 3,
  } as unknown as CatalogMapping;
  const products = [{ id: "P-11", code: "CONS-01", name: "Consulta", taxes: [{ id: 7 }] }] as unknown as SiigoProduct[];
  const history = [{ invoiceId: "GUID-50", consultationId: "7", paymentMethod: "Efectivo", cufe: "", status: "Accepted", emittedAt: new Date() }] as InvoiceHistoryEntry[];
  const ctx = { history, mapping, siigoProducts: products, documentTypeId: 162, reason: 1 };

  it("uses the ORIGINAL invoice's payment method (design §6) and produces a contract-valid payload", () => {
    const p = buildPartialPayloadFromQueueItem(item(), ctx);
    expect(() => siigoCreditNoteSchema.parse(p)).not.toThrow();
    expect(p.payments).toEqual([{ id: 5, value: 100 }]);
    expect(p.invoice).toBe("GUID-50");
  });

  it("refuses when the original invoice is not in the local history — never guesses a payment method", () => {
    expect(() => buildPartialPayloadFromQueueItem(item(), { ...ctx, history: [] })).toThrow(OriginalInvoiceNotInHistoryError);
    // UX5 (G-05): el id de Siigo no llega a la pantalla.
    expect(() => buildPartialPayloadFromQueueItem(item(), { ...ctx, history: [] })).toThrow(/factura original/);
  });

  it("an unmapped payment method throws by name (no silent fallback)", () => {
    const h = [{ ...history[0], paymentMethod: "Nequi" }] as InvoiceHistoryEntry[];
    expect(() => buildPartialPayloadFromQueueItem(item(), { ...ctx, history: h })).toThrow(UnmappedPaymentMethodError);
  });

  it("refuses a non-ready item", () => {
    expect(() => buildPartialPayloadFromQueueItem(item({ state: "needs_invoice", siigoInvoiceId: null }), ctx)).toThrow(/no está lista/);
  });

  it("the reason chosen in the drawer reaches the payload; reason 2 is refused", () => {
    expect(buildPartialPayloadFromQueueItem(item(), { ...ctx, reason: 3 }).reason).toBe(3);
    expect(() => buildPartialPayloadFromQueueItem(item(), { ...ctx, reason: 2 })).toThrow(PartialCreditNoteReasonError);
  });
});
