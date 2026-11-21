import { describe, it, expect } from "vitest";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema, type ProvetInvoiceRaw, type ProvetInvoiceRowRaw } from "@/schemas/provetApi";
import { buildCreditNoteQueue, creditNoteToAnalyse, type CreditNoteQueueInput } from "@/mappers/creditNoteQueue";
import { indexInvoicesById } from "@/mappers/creditNoteOriginal";
import { findFullReversal, findFullReversalOfInvoice } from "@/mappers/creditNoteReversal";

/**
 * V8.7 (Jean, Q7) — an NC whose original is ANOTHER NC (5 of 70, H-17b) is
 * handled by hand, outside the app: it never enters the returns queue and
 * never counts toward a reversal. Shapes from H-17b: status 3, same day as the
 * NC it undoes, positive total, its own `credit_note_original_invoice` naming
 * that NC; 4 of 5 undo a consultation NC, 1 a counter-sale NC. Whether it also
 * carries `original_consultation` was NOT measured: both shapes are covered.
 * The NC it undoes stays in the queue as itself (never netted away).
 */

const B = "https://provet.example/api/0.1";
const DAY = "2026-09-18T15:00:00Z";
const inv = (over: Record<string, unknown>): ProvetInvoiceRaw => provetInvoiceRawSchema.parse({ status: 3, credit_note: false, countersale: false, ...over });
const row = (over: Record<string, unknown>): ProvetInvoiceRowRaw => provetInvoiceRowRawSchema.parse({ name: "Ítem", quantity: 1, ...over });

const KEY = "10000000050";
const SALE_KEY = "10000000051";
const CONSULT = inv({ id: 50, url: `${B}/invoice/50/`, consultation: `${B}/consultation/7/`, invoice_number: KEY, total_with_vat: 300 });
const SALE = inv({ id: 51, url: `${B}/invoice/51/`, consultation: null, countersale: true, invoice_number: SALE_KEY, total_with_vat: 300 });
const nc = (id: number, originalId: number, total: number, over: Record<string, unknown> = {}) =>
  inv({ id, url: `${B}/invoice/${id}/`, credit_note: true, credit_note_original_invoice: `${B}/invoice/${originalId}/`, consultation: null, original_consultation: null, total_with_vat: total, invoice_date: DAY, ...over });
const r = (id: number, invoiceId: number, credited: number | null, qty: number, sum: number) =>
  row({ url: `${B}/invoicerow/${id}/`, invoice: `${B}/invoice/${invoiceId}/`, item: `${B}/item/11/`, quantity: qty, sum_total: sum, ...(credited ? { credited_invoicerow: `${B}/invoicerow/${credited}/` } : {}) });

const ROWS = [
  r(501, 50, null, 1, 100), r(502, 50, null, 2, 200),
  r(511, 51, null, 1, 100), r(512, 51, null, 2, 200),
  r(601, 60, 501, -1, -100), r(701, 70, 511, -1, -100),
  // The NC de NC's row credits the NC's row, with the opposite sign.
  r(611, 61, 601, 1, 100), r(711, 71, 701, 1, 100), r(621, 62, 611, -1, -100),
];
const WITH_CONSULTATION = { original_consultation: `${B}/consultation/7/` };

function input(invoices: ProvetInvoiceRaw[]): CreditNoteQueueInput {
  return {
    invoices,
    rows: ROWS,
    invoiceClaims: [
      { consultationId: KEY, status: "emitted", invoiceId: "GUID-50" },
      { consultationId: SALE_KEY, status: "emitted", invoiceId: "GUID-51" },
    ],
    creditNoteClaims: [],
    now: new Date("2026-09-22T17:00:00Z"),
    windowStart: new Date("2026-08-23T00:00:00Z"),
    invoicePaymentModes: new Map([["GUID-50", "contado"], ["GUID-51", "contado"]]),
    alertBusinessDays: 3,
  };
}
const claimInputs = (i: CreditNoteQueueInput) => ({ invoiceClaims: i.invoiceClaims, creditNoteClaims: i.creditNoteClaims, windowStart: i.windowStart });

describe("V8.7 — NC de NC never enters the returns queue (Q7)", () => {
  it.each([
    ["without original_consultation", {}],
    ["carrying original_consultation (shape not measured)", WITH_CONSULTATION],
  ])("is dropped by the row-free exclusion, so its rows are never read (%s)", (_label, over) => {
    const first = nc(60, 50, -100, WITH_CONSULTATION);
    const second = nc(61, 60, 100, over);
    const i = input([CONSULT, first, second]);
    expect(creditNoteToAnalyse(second, indexInvoicesById(i.invoices), claimInputs(i))).toBeNull();
    expect(creditNoteToAnalyse(first, indexInvoicesById(i.invoices), claimInputs(i))).not.toBeNull();
  });

  it.each([
    ["consultation", CONSULT, 50, 60, 61, WITH_CONSULTATION],
    ["counter sale", SALE, 51, 70, 71, {}],
  ] as const)("%s: only the original NC is listed, still ready and not netted by the NC de NC", (_label, original, originalId, firstId, secondId, over) => {
    const q = buildCreditNoteQueue(input([original, nc(firstId, originalId, -100, over), nc(secondId, firstId, 100, over)]));
    expect(q.map((x) => x.provetCreditNoteId)).toEqual([String(firstId)]);
    expect(q[0]).toMatchObject({ state: "ready", totalCents: 10000 });
  });

  it("a chain (NC de NC de NC) is not listed either: every link whose original is an NC is manual", () => {
    const q = buildCreditNoteQueue(input([CONSULT, nc(60, 50, -100, WITH_CONSULTATION), nc(61, 60, 100, WITH_CONSULTATION), nc(62, 61, -100, WITH_CONSULTATION)]));
    expect(q.map((x) => x.provetCreditNoteId)).toEqual(["60"]);
  });

  it("an NC de NC whose undone NC is already resolved is not listed (nothing resurfaces)", () => {
    const i = input([CONSULT, nc(60, 50, -100, WITH_CONSULTATION), nc(61, 60, 100, WITH_CONSULTATION)]);
    i.creditNoteClaims = [{ provetCreditNoteId: "60", status: "resolved", lastError: null }];
    expect(buildCreditNoteQueue(i)).toEqual([]);
  });
});

describe("V8.7 — NC de NC never counts toward a reversal", () => {
  const all = [CONSULT, SALE, nc(60, 50, -100, WITH_CONSULTATION), nc(61, 60, 100, WITH_CONSULTATION), nc(70, 51, -100), nc(71, 70, 100)];

  it("by invoice (V8.4): neither original is reversed, and no id of an NC de NC is ever reported", () => {
    expect(findFullReversalOfInvoice(CONSULT, all, ROWS)).toBeNull();
    expect(findFullReversalOfInvoice(SALE, all, ROWS)).toBeNull();
  });

  it("by consultation, even when the NC de NC carries original_consultation", () => {
    expect(findFullReversal("7", all, ROWS)).toBeNull();
  });

  it("a full reversal stays the NC's own, never the NC de NC's", () => {
    const fullRows = [...ROWS, r(602, 60, 502, -2, -200)];
    const reversal = findFullReversalOfInvoice(CONSULT, [CONSULT, nc(60, 50, -300, WITH_CONSULTATION), nc(61, 60, 300, WITH_CONSULTATION)], fullRows);
    expect(reversal?.provetCreditNoteIds).toEqual(["60"]);
  });
});
