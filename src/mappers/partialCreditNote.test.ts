import { describe, it, expect } from "vitest";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema, type ProvetInvoiceRaw, type ProvetInvoiceRowRaw } from "@/schemas/provetApi";
import {
  analyzeProvetCreditNote,
  toPartialCreditNotePayload,
  PartialCreditNoteReasonError,
  CreditNoteBalanceError,
  DIAN_CREDIT_NOTE_REASONS,
  PARTIAL_DEFAULT_DIAN_REASON,
  type PartialCreditNoteAnalysis,
} from "@/mappers/partialCreditNote";
import { MissingCreditNoteSettingError, siigoCreditNoteSchema } from "@/mappers/creditNote";
import { findFullReversal } from "@/mappers/creditNoteReversal";
import type { CatalogMapping } from "@/mappers/catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";

/**
 * C-19 — fixtures follow the DOCUMENTED Provet convention
 * (`docs/apis/API_PROVET_CLOUD_GUIAS.md §1.4/§1.5`): a credit note is a new invoice with
 * `credit_note: true`, `consultation: null`, `original_consultation` set, and
 * NEGATIVE rows, each linked to the row it credits by `credited_invoicerow`.
 * Shapes registered as demo artifacts (`docs/proyecto/PROTOCOLO_HALLAZGOS.md §3`) appear
 * here only as inputs that must be BLOCKED, never modelled.
 */
const BASE = "https://provet.example/api/0.1";

function inv(over: Record<string, unknown>): ProvetInvoiceRaw {
  return provetInvoiceRawSchema.parse({ status: 3, credit_note: false, countersale: false, ...over });
}
function row(over: Record<string, unknown>): ProvetInvoiceRowRaw {
  return provetInvoiceRowRawSchema.parse({ name: "Ítem", quantity: 1, price: 0, ...over });
}

const ORIGINAL = inv({ id: 50, url: `${BASE}/invoice/50/`, consultation: `${BASE}/consultation/7/`, total_with_vat: 300 });
const ORIGINAL_ROWS = [
  row({ url: `${BASE}/invoicerow/501/`, invoice: `${BASE}/invoice/50/`, item: `${BASE}/item/11/`, name: "Consulta", quantity: 1, sum_total: 100 }),
  row({ url: `${BASE}/invoicerow/502/`, invoice: `${BASE}/invoice/50/`, item: `${BASE}/item/12/`, name: "Vacuna", quantity: 2, sum_total: 200 }),
];

function creditNote(total: number, over: Record<string, unknown> = {}) {
  return inv({ id: 60, url: `${BASE}/invoice/60/`, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", consultation: null, original_consultation: `${BASE}/consultation/7/`, total_with_vat: total, ...over });
}
function ncRow(id: number, credited: number | null, sumTotal: number, quantity = -1, over: Record<string, unknown> = {}) {
  return row({
    url: `${BASE}/invoicerow/${id}/`,
    invoice: `${BASE}/invoice/60/`,
    item: `${BASE}/item/99/`,
    name: "Línea NC",
    quantity,
    sum_total: sumTotal,
    ...(credited === null ? {} : { credited_invoicerow: `${BASE}/invoicerow/${credited}/` }),
    ...over,
  });
}

function analyze(nc: ProvetInvoiceRaw, ncRows: ProvetInvoiceRowRaw[], original: ProvetInvoiceRaw | null = ORIGINAL, originalRows = ORIGINAL_ROWS) {
  return analyzeProvetCreditNote({ creditNote: nc, creditNoteRows: ncRows, originalInvoice: original, originalRows });
}

describe("analyzeProvetCreditNote — F-05, missing totals and quantities (audit 2026-11-04)", () => {
  it("a credit note without total_with_vat is refused by name, never read as 0", () => {
    const a = analyze(creditNote(0, { total_with_vat: null }), [ncRow(601, 501, -100)]);
    expect(a).toMatchObject({ kind: "invalid", code: "missing_total" });
  });

  it("an original invoice without total_with_vat is refused by name (the cap cannot be checked)", () => {
    const original = inv({ id: 50, url: `${BASE}/invoice/50/`, consultation: `${BASE}/consultation/7/`, total_with_vat: null });
    const a = analyze(creditNote(-100), [ncRow(601, 501, -100)], original);
    expect(a).toMatchObject({ kind: "invalid", code: "missing_total" });
  });

  it("a credit-note line without quantity is refused: the DIAN line needs it (price = lineTotal / quantity)", () => {
    const a = analyze(creditNote(-100), [ncRow(601, 501, -100, -1, { quantity: null })]);
    expect(a).toMatchObject({ kind: "invalid", code: "missing_quantity" });
  });

  it("findFullReversal never reads a missing original total as a full reversal", () => {
    const original = inv({ id: 50, url: `${BASE}/invoice/50/`, consultation: `${BASE}/consultation/7/`, total_with_vat: null });
    expect(findFullReversal("7", [original, creditNote(-100)], [...ORIGINAL_ROWS, ncRow(601, 501, -100)])).toBeNull();
  });
});

describe("provetInvoiceRowRawSchema — credited_invoicerow (C-19)", () => {
  it("reads the documented link as-is (URI), null when absent", () => {
    expect(ncRow(1, 501, -100).credited_invoicerow).toBe(`${BASE}/invoicerow/501/`);
    expect(ORIGINAL_ROWS[0].credited_invoicerow).toBeNull();
  });
});

describe("analyzeProvetCreditNote — classification", () => {
  it("a subset of rows credited → partial, suggested DIAN reason 1", () => {
    const a = analyze(creditNote(-100), [ncRow(601, 501, -100)]);
    expect(a.kind).toBe("partial");
    if (a.kind !== "partial") return;
    expect(a.consultationId).toBe("7");
    expect(a.provetCreditNoteId).toBe("60");
    expect(a.originalInvoiceId).toBe("50");
    expect(a.totalCents).toBe(10000);
    expect(a.suggestedReason).toBe(PARTIAL_DEFAULT_DIAN_REASON);
    expect(PARTIAL_DEFAULT_DIAN_REASON).toBe(1);
  });

  it("every row credited AND the full amount → full reversal (routes to the existing Anular flow, C-10)", () => {
    const a = analyze(creditNote(-300), [ncRow(601, 501, -100), ncRow(602, 502, -200, -2)]);
    expect(a.kind).toBe("full");
  });

  it("every row credited but LESS than the full amount → still partial (a rebate, not a reversal)", () => {
    const a = analyze(creditNote(-150), [ncRow(601, 501, -50), ncRow(602, 502, -100, -1)]);
    expect(a.kind).toBe("partial");
  });

  it("the line takes the ITEM of the credited row (what was billed), not the credit note's own row item", () => {
    const a = analyze(creditNote(-100), [ncRow(601, 501, -100)]);
    if (a.kind !== "partial") throw new Error(a.kind);
    expect(a.lines[0]).toMatchObject({ itemCode: "11", creditedRowId: "501", provetRowId: "601", quantity: 1, lineTotal: 100 });
  });

  it("sign flips ONLY at the boundary: absolute quantity and absolute sum_total, never recomputed", () => {
    const a = analyze(creditNote(-24.11), [ncRow(601, 502, -24.11, -0.1)]);
    if (a.kind !== "partial") throw new Error(a.kind);
    expect(a.lines[0].quantity).toBe(0.1);
    expect(a.lines[0].lineTotal).toBe(24.11);
  });
});

describe("analyzeProvetCreditNote — fail-loud guards (design §6)", () => {
  const invalid = (a: PartialCreditNoteAnalysis) => {
    if (a.kind !== "invalid") throw new Error(`expected invalid, got ${a.kind}`);
    return a;
  };

  it("guard 1: a row with no credited_invoicerow blocks — without the link nobody knows what it credits", () => {
    const a = invalid(analyze(creditNote(-100), [ncRow(601, null, -100)]));
    expect(a.code).toBe("missing_credited_row");
    expect(a.message).toMatch(/601/);
  });

  it("guard 1b: a credited row that is not on the consultation's invoice blocks", () => {
    expect(invalid(analyze(creditNote(-100), [ncRow(601, 999, -100)])).code).toBe("credits_other_document");
  });

  it("guard 2: mixed signs inside one credit note block (manual editing, not the native button)", () => {
    expect(invalid(analyze(creditNote(-50), [ncRow(601, 501, -100), ncRow(602, 502, 50, 1)])).code).toBe("mixed_signs");
  });

  it("registered demo artifact: a POSITIVE credit note against a positive invoice is blocked, not modelled", () => {
    expect(invalid(analyze(creditNote(125), [ncRow(601, 501, 125, 2)])).code).toBe("positive_credit_note");
  });

  it("a zero-amount credit row blocks (Siigo has no positive price for it)", () => {
    expect(invalid(analyze(creditNote(0), [ncRow(601, 501, 0)])).code).toBe("zero_line");
  });

  it("guard 4 (line): credit exceeding the row it credits blocks — measured demo shape 125.00 vs 62.50", () => {
    const rows = [row({ url: `${BASE}/invoicerow/501/`, invoice: `${BASE}/invoice/50/`, item: `${BASE}/item/11/`, quantity: 1, sum_total: 62.5 })];
    const original = inv({ id: 50, url: `${BASE}/invoice/50/`, consultation: `${BASE}/consultation/7/`, total_with_vat: 1000 });
    expect(invalid(analyze(creditNote(-125), [ncRow(601, 501, -125, -2)], original, rows)).code).toBe("exceeds_line");
  });

  it("guard 4 (line) sums every credit row that points at the same original row", () => {
    expect(invalid(analyze(creditNote(-120), [ncRow(601, 501, -60), ncRow(602, 501, -60)])).code).toBe("exceeds_line");
  });

  it("guard 4 (document): credit exceeding the invoice total blocks", () => {
    const original = inv({ id: 50, url: `${BASE}/invoice/50/`, consultation: `${BASE}/consultation/7/`, total_with_vat: 90 });
    expect(invalid(analyze(creditNote(-100), [ncRow(601, 501, -100)], original)).code).toBe("exceeds_invoice");
  });

  it("header vs rows disagreement blocks (same control as C-11, for the credit note's own document)", () => {
    expect(invalid(analyze(creditNote(-90), [ncRow(601, 501, -100)])).code).toBe("header_mismatch");
  });

  it("no original invoice in Provet for the consultation blocks", () => {
    expect(invalid(analyze(creditNote(-100), [ncRow(601, 501, -100)], null, [])).code).toBe("no_original_invoice");
  });

  it("a document that is not a credit note is rejected", () => {
    expect(invalid(analyze(inv({ id: 60, url: `${BASE}/invoice/60/`, total_with_vat: -100 }), [ncRow(601, 501, -100)])).code).toBe("not_a_credit_note");
  });

  it("V8.4 — a counter-sale NC (no original_consultation, H-14) is analysed against its original: partial, consultation null", () => {
    const sale = inv({ id: 50, url: `${BASE}/invoice/50/`, consultation: null, countersale: true, total_with_vat: 300 });
    const a = analyze(creditNote(-100, { original_consultation: null }), [ncRow(601, 501, -100)], sale);
    expect(a).toMatchObject({ kind: "partial", consultationId: null, provetCreditNoteId: "60", originalInvoiceId: "50", totalCents: 10000 });
  });

  it("V8.4 — the consultation comes from the ORIGINAL invoice, never from the NC's original_consultation hint", () => {
    const a = analyze(creditNote(-100, { original_consultation: `${BASE}/consultation/8/` }), [ncRow(601, 501, -100)]);
    expect(a).toMatchObject({ kind: "partial", consultationId: "7" });
  });

  it("V8.4 — messages name the original invoice, not a consultation", () => {
    expect(invalid(analyze(creditNote(-100), [ncRow(601, 501, -100)], null, [])).message).not.toMatch(/consulta/);
    expect(invalid(analyze(creditNote(-100), [ncRow(601, 999, -100)])).message).toMatch(/fila 999, que no está en la factura #50\.$/);
  });

  it("a credit note with no rows blocks", () => {
    expect(invalid(analyze(creditNote(-100), [])).code).toBe("empty");
  });

  it("only the credit note's OWN rows are considered — rows of other invoices passed in are ignored", () => {
    const foreign = ncRow(700, 501, -100, -1, { invoice: `${BASE}/invoice/77/` });
    expect(analyze(creditNote(-100), [ncRow(601, 501, -100), foreign]).kind).toBe("partial");
  });
});

// ---------------------------------------------------------------------------

const mapping: CatalogMapping = {
  items: [{ provetCode: "11", siigoProductId: "P-11" }] as CatalogMapping["items"],
  payments: [],
  version: 1,
  updatedAt: "2026-09-22T00:00:00.000Z",
  documentTypeId: 1,
  creditNoteDocumentTypeId: 162,
  sellerId: 3,
};
const products = [{ id: "P-11", code: "CONS-01", name: "Consulta", taxes: [{ id: 7 }] }] as unknown as SiigoProduct[];

function partial(ncRows: ProvetInvoiceRowRaw[], total: number) {
  const a = analyze(creditNote(total), ncRows);
  if (a.kind !== "partial") throw new Error(a.kind);
  return a;
}
const ctx = { siigoInvoiceId: "GUID-50", reason: 1, documentTypeId: 162, paymentTypeId: 5, mapping, siigoProducts: products };

describe("toPartialCreditNotePayload", () => {
  it("builds a contract-valid Siigo credit note referencing the invoice GUID", () => {
    const cn = toPartialCreditNotePayload(partial([ncRow(601, 501, -100)], -100), ctx);
    expect(() => siigoCreditNoteSchema.parse(cn)).not.toThrow();
    expect(cn.invoice).toBe("GUID-50");
    expect(cn.reason).toBe(1);
    expect(cn.document).toEqual({ id: 162 });
    expect(cn.stamp).toEqual({ send: true });
    expect(cn.mail).toEqual({ send: true });
    expect(cn.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("maps the item through the catalog mapping and forwards the product's taxes", () => {
    const cn = toPartialCreditNotePayload(partial([ncRow(601, 501, -100)], -100), ctx);
    expect(cn.items[0]).toMatchObject({ code: "CONS-01", quantity: 1, taxed_price: 100, taxes: [{ id: 7 }] });
  });

  it("only the credited rows become items, never a mirror of the whole invoice", () => {
    const cn = toPartialCreditNotePayload(partial([ncRow(601, 501, -100)], -100), ctx);
    expect(cn.items).toHaveLength(1);
    expect(cn.payments).toEqual([{ id: 5, value: 100 }]);
  });

  it("taxed_price = |sum_total / quantity| — sum_total read literally, NEVER price × quantity", () => {
    // price says 999 but Provet charged 95 (discount inside the row). The credit
    // must reverse what was charged: 95, not 999.
    const cn = toPartialCreditNotePayload(partial([ncRow(601, 501, -95, -1, { price: 999, price_with_vat: 999 })], -95), ctx);
    expect(cn.items[0].taxed_price).toBe(95);
    expect(cn.payments[0].value).toBe(95);
  });

  it("fractional quantities keep the literal line total (−24.11 over −0.1 → 241.1 × 0.1)", () => {
    const cn = toPartialCreditNotePayload(partial([ncRow(601, 502, -24.11, -0.1)], -24.11), ctx);
    expect(cn.items[0]).toMatchObject({ quantity: 0.1, taxed_price: 241.1 });
    expect(cn.payments[0].value).toBe(24.11);
  });

  it("has NO default reason: a missing or out-of-range reason throws", () => {
    const a = partial([ncRow(601, 501, -100)], -100);
    for (const bad of [undefined, 0, 7, 1.5, Number.NaN]) {
      expect(() => toPartialCreditNotePayload(a, { ...ctx, reason: bad as unknown as number })).toThrow(PartialCreditNoteReasonError);
    }
  });

  it("refuses reason 2 (Anulación) on a PARTIAL credit note — a full reversal goes through Anular (C-10)", () => {
    expect(() => toPartialCreditNotePayload(partial([ncRow(601, 501, -100)], -100), { ...ctx, reason: 2 })).toThrow(PartialCreditNoteReasonError);
  });

  it("accepts 1, 3, 4, 5, 6", () => {
    const a = partial([ncRow(601, 501, -100)], -100);
    for (const r of [1, 3, 4, 5, 6]) expect(toPartialCreditNotePayload(a, { ...ctx, reason: r }).reason).toBe(r);
  });

  it("throws MissingCreditNoteSettingError when the NC document type is not configured", () => {
    expect(() => toPartialCreditNotePayload(partial([ncRow(601, 501, -100)], -100), { ...ctx, documentTypeId: undefined })).toThrow(MissingCreditNoteSettingError);
  });

  it("observations always carry the Provet credit note id, capped at 500 characters", () => {
    const cn = toPartialCreditNotePayload(partial([ncRow(601, 501, -100)], -100), { ...ctx, observations: "x".repeat(900) });
    expect(cn.observations).toMatch(/^NC Provet #60/);
    expect(cn.observations!.length).toBeLessThanOrEqual(500);
  });

  it("guard 3: Σ items ≠ Σ payments throws by name instead of letting Siigo reject it", () => {
    // Three lines of 33.33 over qty 3 at 6-dp unit price do balance; force an
    // imbalance through an analysis whose total disagrees with its lines.
    const a = partial([ncRow(601, 501, -100)], -100);
    expect(() => toPartialCreditNotePayload({ ...a, totalCents: 9999 }, ctx)).toThrow(CreditNoteBalanceError);
  });
});

describe("DIAN_CREDIT_NOTE_REASONS", () => {
  it("lists the six codes of Anexo Técnico 1.9 with the DIAN text, not paraphrased", () => {
    expect(DIAN_CREDIT_NOTE_REASONS.map((r) => r.code)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(DIAN_CREDIT_NOTE_REASONS[0].label).toBe("Devolución de parte de los bienes; no aceptación de partes del servicio");
    expect(DIAN_CREDIT_NOTE_REASONS[1].label).toBe("Anulación de factura electrónica");
  });
});

// ---------------------------------------------------------------------------
// §8.2 (decided 2026-09-22): a consultation reversed ENTIRELY before its
// invoice is emitted is not a sale — nothing is emitted. After C-18(a) the
// credit note's rows no longer reach `items`, so C-16's Σ-items==0 test cannot
// see a NATIVE credit note; this is the detector that can.

describe("findFullReversal", () => {
  const all = (...extra: ProvetInvoiceRaw[]) => [ORIGINAL, ...extra];

  it("one credit note reversing every row for the full amount → reversed", () => {
    const r = findFullReversal("7", all(creditNote(-300)), [...ORIGINAL_ROWS, ncRow(601, 501, -100), ncRow(602, 502, -200, -2)]);
    expect(r).toEqual({ provetCreditNoteIds: ["60"] });
  });

  it("several partial credit notes that together cover the whole invoice → reversed", () => {
    const nc2 = inv({ id: 61, url: `${BASE}/invoice/61/`, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", consultation: null, original_consultation: `${BASE}/consultation/7/`, total_with_vat: -200 });
    const r2 = row({ url: `${BASE}/invoicerow/611/`, invoice: `${BASE}/invoice/61/`, item: `${BASE}/item/12/`, quantity: -2, sum_total: -200, credited_invoicerow: `${BASE}/invoicerow/502/` });
    const r = findFullReversal("7", all(creditNote(-100), nc2), [...ORIGINAL_ROWS, ncRow(601, 501, -100), r2]);
    expect(r?.provetCreditNoteIds.sort()).toEqual(["60", "61"]);
  });

  it("a genuine partial refund → not reversed (the invoice is emitted, the NC follows)", () => {
    expect(findFullReversal("7", all(creditNote(-100)), [...ORIGINAL_ROWS, ncRow(601, 501, -100)])).toBeNull();
  });

  it("credit notes of another consultation are ignored", () => {
    const other = creditNote(-300, { original_consultation: `${BASE}/consultation/8/` });
    expect(findFullReversal("7", all(other), [...ORIGINAL_ROWS, ncRow(601, 501, -100), ncRow(602, 502, -200, -2)])).toBeNull();
  });

  it("an INVALID credit note never counts toward a reversal (it is flagged elsewhere, never guessed)", () => {
    expect(findFullReversal("7", all(creditNote(-300)), [...ORIGINAL_ROWS, ncRow(601, null, -100), ncRow(602, 502, -200, -2)])).toBeNull();
  });

  it("no ordinary invoice, or more than one, → cannot decide → null (C-12's ambiguity guard owns that case)", () => {
    expect(findFullReversal("7", [creditNote(-300)], [])).toBeNull();
    const dup = inv({ id: 51, url: `${BASE}/invoice/51/`, consultation: `${BASE}/consultation/7/`, total_with_vat: 300 });
    expect(findFullReversal("7", all(dup, creditNote(-300)), [...ORIGINAL_ROWS, ncRow(601, 501, -100), ncRow(602, 502, -200, -2)])).toBeNull();
  });
});
