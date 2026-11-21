import { describe, it, expect } from "vitest";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema, type ProvetInvoiceRaw, type ProvetInvoiceRowRaw } from "@/schemas/provetApi";
import { findFullReversalOfInvoice } from "@/mappers/creditNoteReversal";
import { findFullReversal } from "@/mappers/creditNoteReversal";

/**
 * V8.4 — §8.2 «no sale» per INVOICE: the credit notes are the ones whose
 * `credit_note_original_invoice` names the original (70/70 NC carry it, H-14),
 * so a counter sale (0 of 23 with `original_consultation`) is covered too.
 */
const B = "https://provet.example/api/0.1";
const inv = (over: Record<string, unknown>): ProvetInvoiceRaw => provetInvoiceRawSchema.parse({ status: 3, credit_note: false, countersale: false, ...over });
const row = (over: Record<string, unknown>): ProvetInvoiceRowRaw => provetInvoiceRowRawSchema.parse({ name: "Ítem", quantity: 1, ...over });

const SALE = inv({ id: 51, url: `${B}/invoice/51/`, consultation: null, countersale: true, invoice_number: "10000000051", total_with_vat: 40 });
const SALE_ROWS = [
  row({ url: `${B}/invoicerow/511/`, invoice: `${B}/invoice/51/`, item: `${B}/item/11/`, sum_total: 25 }),
  row({ url: `${B}/invoicerow/512/`, invoice: `${B}/invoice/51/`, item: `${B}/item/12/`, sum_total: 15 }),
];
const nc = (id: number, total: number, original = 51) =>
  inv({ id, url: `${B}/invoice/${id}/`, credit_note: true, consultation: null, original_consultation: null, credit_note_original_invoice: `${B}/invoice/${original}/`, total_with_vat: total });
const ncRow = (nc: number, id: number, credited: number | null, sum: number) =>
  row({ url: `${B}/invoicerow/${id}/`, invoice: `${B}/invoice/${nc}/`, quantity: -1, sum_total: sum, ...(credited ? { credited_invoicerow: `${B}/invoicerow/${credited}/` } : {}) });

const FULL_ROWS = [...SALE_ROWS, ncRow(70, 701, 511, -25), ncRow(70, 702, 512, -15)];

describe("findFullReversalOfInvoice", () => {
  it("one NC reversing every row of the sale for its total → reversed", () => {
    expect(findFullReversalOfInvoice(SALE, [SALE, nc(70, -40)], FULL_ROWS)).toEqual({ provetCreditNoteIds: ["70"] });
  });

  it("partial NC that together reach the total → reversed; one partial alone → null", () => {
    const rows = [...SALE_ROWS, ncRow(70, 701, 511, -25), ncRow(72, 721, 512, -15)];
    expect(findFullReversalOfInvoice(SALE, [SALE, nc(70, -25), nc(72, -15)], rows)?.provetCreditNoteIds.sort()).toEqual(["70", "72"]);
    expect(findFullReversalOfInvoice(SALE, [SALE, nc(70, -25)], rows)).toBeNull();
  });

  it("NC linked to ANOTHER invoice, or to another NC (NC de NC, Q7), never count", () => {
    expect(findFullReversalOfInvoice(SALE, [SALE, nc(70, -40, 99)], FULL_ROWS)).toBeNull();
    const ncOfNc = nc(71, 40, 70);
    expect(findFullReversalOfInvoice(SALE, [SALE, ncOfNc], [...FULL_ROWS, ncRow(71, 711, 701, 25)])).toBeNull();
  });

  it("an INVALID NC never counts (missing credited_invoicerow)", () => {
    expect(findFullReversalOfInvoice(SALE, [SALE, nc(70, -40)], [...SALE_ROWS, ncRow(70, 701, null, -25), ncRow(70, 702, 512, -15)])).toBeNull();
  });

  it("a credit note as «original», or an original without total, is never a reversal", () => {
    expect(findFullReversalOfInvoice(nc(70, -40), [nc(70, -40)], FULL_ROWS)).toBeNull();
    const noTotal = inv({ ...SALE, total_with_vat: null });
    expect(findFullReversalOfInvoice(noTotal, [noTotal, nc(70, -40)], FULL_ROWS)).toBeNull();
  });

  it("the consultation wrapper keeps its contract (exactly one ordinary invoice; NC by original_consultation)", () => {
    const original = inv({ id: 50, url: `${B}/invoice/50/`, consultation: `${B}/consultation/7/`, total_with_vat: 40 });
    const consultNc = inv({ ...nc(60, -40, 50), original_consultation: `${B}/consultation/7/` });
    const rows = [
      row({ url: `${B}/invoicerow/501/`, invoice: `${B}/invoice/50/`, sum_total: 40 }),
      ncRow(60, 601, 501, -40),
    ];
    expect(findFullReversal("7", [original, consultNc], rows)).toEqual({ provetCreditNoteIds: ["60"] });
    expect(findFullReversal("8", [original, consultNc], rows)).toBeNull();
  });
});
