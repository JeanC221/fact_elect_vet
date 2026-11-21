import { describe, it, expect } from "vitest";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema, type ProvetInvoiceRaw, type ProvetInvoiceRowRaw } from "@/schemas/provetApi";
import { buildCreditNoteQueue, type CreditNoteQueueInput } from "@/mappers/creditNoteQueue";
import { findFullReversalOfInvoice } from "@/mappers/creditNoteReversal";
import { assertNoCreditNoteOfInvoice, hasRealCreditNoteOfInvoice, InvoiceHasCreditNoteError } from "@/mappers/invoiceCreditNote";

/**
 * V8.8 — acceptance with the shapes MEASURED in production (H-17, 2026-11-20),
 * through the whole pure chain: returns queue → per-invoice reversal → "has a
 * real Provet NC" block. Four shapes: consultation NC, counter-sale full NC,
 * counter-sale partial NC (4 of 23, one row, `credited_invoicerow` 4/4, the
 * `sum_total` negative in 3/4; the 4th, 22379, is a $0 NC) and NC de NC (5 of 70, manual).
 * Amounts are fixture values: the real ones were not pasted into the repo.
 */

const B = "https://provet.example/api/0.1";
const inv = (over: Record<string, unknown>): ProvetInvoiceRaw => provetInvoiceRawSchema.parse({ status: 3, credit_note: false, countersale: false, ...over });
const row = (over: Record<string, unknown>): ProvetInvoiceRowRaw => provetInvoiceRowRawSchema.parse({ name: "Ítem", ...over });
const nc = (id: number, originalId: number, total: number, over: Record<string, unknown> = {}) =>
  inv({ id, url: `${B}/invoice/${id}/`, credit_note: true, credit_note_original_invoice: `${B}/invoice/${originalId}/`, consultation: null, total_with_vat: total, invoice_date: "2026-09-18T15:00:00Z", ...over });
const r = (id: number, invoiceId: number, credited: number | null, qty: number, sum: number) =>
  row({ url: `${B}/invoicerow/${id}/`, invoice: `${B}/invoice/${invoiceId}/`, item: `${B}/item/11/`, quantity: qty, sum_total: sum, ...(credited ? { credited_invoicerow: `${B}/invoicerow/${credited}/` } : {}) });

const KEY = { consult: "10000000001", sale: "10000000002" };
const CONSULT = inv({ id: 1, url: `${B}/invoice/1/`, consultation: `${B}/consultation/7/`, invoice_number: KEY.consult, total_with_vat: 300 });
const SALE = inv({ id: 2, url: `${B}/invoice/2/`, consultation: null, countersale: true, invoice_number: KEY.sale, total_with_vat: 300 });
const BASE_ROWS = [r(11, 1, null, 1, 100), r(12, 1, null, 2, 200), r(21, 2, null, 1, 100), r(22, 2, null, 2, 200)];

function queueOf(invoices: ProvetInvoiceRaw[], rows: ProvetInvoiceRowRaw[], emitted: string[]) {
  const input: CreditNoteQueueInput = {
    invoices,
    rows: [...BASE_ROWS, ...rows],
    invoiceClaims: emitted.map((k) => ({ consultationId: k, status: "emitted", invoiceId: `GUID-${k}` })),
    creditNoteClaims: [],
    now: new Date("2026-09-22T17:00:00Z"),
    windowStart: new Date("2026-08-23T00:00:00Z"),
    alertBusinessDays: 3,
    invoicePaymentModes: new Map(emitted.map((k) => [`GUID-${k}`, "contado"])),
  };
  return { input, queue: buildCreditNoteQueue(input) };
}

describe("V8.8 — consultation NC (full)", () => {
  const full = nc(30, 1, -300, { original_consultation: `${B}/consultation/7/` });
  const rows = [r(301, 30, 11, -1, -100), r(302, 30, 12, -2, -200)];

  it("with the invoice emitted by the app: a full reversal, annulled from the history, never a partial", () => {
    const { queue } = queueOf([CONSULT, full], rows, [KEY.consult]);
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ provetCreditNoteId: "30", originKind: "consultation", documentKey: KEY.consult, state: "full_reversal", lines: [] });
  });

  it("without an invoice in the app it is not a queue item (no sale)", () => {
    expect(queueOf([CONSULT, full], rows, []).queue).toEqual([]);
  });
});

describe("V8.8 — counter-sale full NC", () => {
  const full = nc(40, 2, -300);
  const rows = [r(401, 40, 21, -1, -100), r(402, 40, 22, -2, -200)];

  it("with the sale invoiced by the app: full reversal keyed by the invoice number, no consultation", () => {
    const { queue, input } = queueOf([SALE, full], rows, [KEY.sale]);
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ provetCreditNoteId: "40", originKind: "counter_sale", documentKey: KEY.sale, consultationId: null, state: "full_reversal" });
    expect(findFullReversalOfInvoice(SALE, input.invoices, input.rows)).toEqual({ provetCreditNoteIds: ["40"] });
  });

  it("the sale cannot be (re)issued: a real Provet NC names it, even with the claim gone", () => {
    const { input } = queueOf([SALE, full], rows, []);
    expect(hasRealCreditNoteOfInvoice(SALE, input.invoices)).toBe(true);
    expect(() => assertNoCreditNoteOfInvoice(SALE, input.invoices)).toThrow(InvoiceHasCreditNoteError);
  });

  it("without the sale in the app it is not a queue item", () => {
    expect(queueOf([SALE, full], rows, []).queue).toEqual([]);
  });
});

describe("V8.8 — counter-sale partial NC (H-17a: 1 row, credited_invoicerow 4/4, sum_total sign 3/4)", () => {
  it("sum_total negative (3 of 4 measured): ready, one line, credited by link", () => {
    const partial = nc(50, 2, -100);
    const { queue, input } = queueOf([SALE, partial], [r(501, 50, 21, -1, -100)], [KEY.sale]);
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ provetCreditNoteId: "50", originKind: "counter_sale", documentKey: KEY.sale, state: "ready", siigoInvoiceId: `GUID-${KEY.sale}` });
    expect(queue[0].lines).toHaveLength(1);
    expect(findFullReversalOfInvoice(SALE, input.invoices, input.rows)).toBeNull();
  });

  // NC 22379 (medida, medir-nc-parcial): cabecera 0, UNA fila con quantity -1,
  // sum_total 0 y credited_invoicerow válido contra una fila de $135.000 de la
  // original. Es una NC de $0: no acredita nada ante la DIAN. La guarda
  // `zero_line` la rechaza en voz alta y no se emite nada (correcto, no cambia).
  it("NC de $0 (22379): invalid by zero_line, never emitted", () => {
    const { queue } = queueOf([SALE, nc(50, 2, 0)], [r(501, 50, 21, -1, 0)], [KEY.sale]);
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ state: "invalid", lines: [], siigoInvoiceId: null });
    expect(queue[0].message).toContain("importe o cantidad cero");
    expect(queue[0].message).toContain("Corríjala en Provet");
  });

  it("still blocks re-emission of the sale and waits for the invoice when the app has none", () => {
    const partial = nc(50, 2, -100);
    const { queue, input } = queueOf([SALE, partial], [r(501, 50, 21, -1, -100)], []);
    expect(queue.map((x) => x.state)).toEqual(["needs_invoice"]);
    expect(() => assertNoCreditNoteOfInvoice(SALE, input.invoices)).toThrow(InvoiceHasCreditNoteError);
  });

  it("an NC row with no credited_invoicerow is invalid, loudly (no sign guess)", () => {
    const { queue } = queueOf([SALE, nc(50, 2, -100)], [r(501, 50, null, -1, -100)], [KEY.sale]);
    expect(queue.map((x) => x.state)).toEqual(["invalid"]);
  });
});

describe("V8.8 — NC de NC (H-17b, manual per Q7)", () => {
  const first = nc(60, 2, -300);
  const second = nc(61, 60, 300, { invoice_date: "2026-09-18T17:00:00Z" });
  const rows = [r(601, 60, 21, -1, -100), r(602, 60, 22, -2, -200), r(611, 61, 601, 1, 100), r(612, 61, 602, 2, 200)];

  it("is neither listed nor netted: the original NC stays, the NC de NC never appears", () => {
    const { queue, input } = queueOf([SALE, first, second], rows, [KEY.sale]);
    expect(queue.map((x) => x.provetCreditNoteId)).toEqual(["60"]);
    expect(findFullReversalOfInvoice(SALE, input.invoices, input.rows)).toEqual({ provetCreditNoteIds: ["60"] });
  });

  it("the invoice stays blocked for emission (the NC de NC does not make it live again)", () => {
    const { input } = queueOf([SALE, first, second], rows, [KEY.sale]);
    expect(() => assertNoCreditNoteOfInvoice(SALE, input.invoices)).toThrow(InvoiceHasCreditNoteError);
  });
});
