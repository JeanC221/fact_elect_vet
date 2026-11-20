import { describe, it, expect } from "vitest";
import { provetInvoiceRawSchema, type ProvetInvoiceRaw } from "@/schemas/provetApi";
import {
  CreditNoteAsOriginalError,
  InvoiceHasCreditNoteError,
  assertNoCreditNoteOfInvoice,
  hasRealCreditNoteOfInvoice,
  invoiceCreditNotes,
} from "@/mappers/invoiceCreditNote";

/**
 * V8.5 — «esta factura tiene una NC real de Provet», POR FACTURA: the NC are
 * the ones whose `credit_note_original_invoice` names the invoice (70/70 NC
 * carry it, H-14), never `original_consultation` (0 of 23 sale NC carry it).
 * Shapes from H-17: sale NC with `consultation: null`; NC de NC links to the NC.
 */
const B = "https://provet.example/api/0.1";
const inv = (over: Record<string, unknown>): ProvetInvoiceRaw =>
  provetInvoiceRawSchema.parse({ status: 3, credit_note: false, countersale: false, ...over });

const SALE = inv({ id: 51, url: `${B}/invoice/51/`, consultation: null, countersale: true, invoice_number: "10000000051", total_with_vat: 40 });
const OTHER_SALE = inv({ id: 52, url: `${B}/invoice/52/`, consultation: null, countersale: true, invoice_number: "10000000052", total_with_vat: 9 });
const CONSULT = inv({ id: 50, url: `${B}/invoice/50/`, consultation: `${B}/consultation/7/`, invoice_number: "10000000050", total_with_vat: 30 });
const nc = (id: number, original: number, total = -40, over: Record<string, unknown> = {}) =>
  inv({
    id,
    url: `${B}/invoice/${id}/`,
    credit_note: true,
    consultation: null,
    original_consultation: null,
    credit_note_original_invoice: `${B}/invoice/${original}/`,
    total_with_vat: total,
    ...over,
  });

describe("invoiceCreditNotes / hasRealCreditNoteOfInvoice", () => {
  it("a counter sale with no NC → none", () => {
    expect(invoiceCreditNotes(SALE, [SALE, OTHER_SALE, nc(70, 52)])).toEqual({ creditNoteIds: [], creditNotesOfCreditNotesIds: [] });
    expect(hasRealCreditNoteOfInvoice(SALE, [SALE, nc(70, 52)])).toBe(false);
  });

  it("a counter sale's NC (consultation and original_consultation null, H-14) → found by its link", () => {
    expect(invoiceCreditNotes(SALE, [SALE, nc(70, 51)]).creditNoteIds).toEqual(["70"]);
    expect(hasRealCreditNoteOfInvoice(SALE, [SALE, nc(70, 51)])).toBe(true);
  });

  it("partial NC: several, deduped by id (a union of two reads may repeat one), in order", () => {
    const list = [nc(72, 51, -15), SALE, nc(70, 51, -25), nc(72, 51, -15)];
    expect(invoiceCreditNotes(SALE, list).creditNoteIds).toEqual(["72", "70"]);
  });

  it("the sign never decides (H-17a: NC 22379 with a non-negative sum): credit_note does", () => {
    expect(hasRealCreditNoteOfInvoice(SALE, [nc(70, 51, 0)])).toBe(true);
    expect(hasRealCreditNoteOfInvoice(SALE, [nc(70, 51, 40)])).toBe(true);
    // An ordinary NEGATIVE invoice that merely carries the link is not a credit note.
    const notNc = inv({ id: 80, url: `${B}/invoice/80/`, total_with_vat: -40, credit_note_original_invoice: `${B}/invoice/51/` });
    expect(hasRealCreditNoteOfInvoice(SALE, [notNc])).toBe(false);
  });

  it("a consultation invoice works the same way (by the invoice link, not by original_consultation)", () => {
    expect(hasRealCreditNoteOfInvoice(CONSULT, [nc(60, 50, -30, { original_consultation: `${B}/consultation/7/` })])).toBe(true);
    // original_consultation naming the consultation but linking ANOTHER invoice: not this invoice's NC.
    expect(hasRealCreditNoteOfInvoice(CONSULT, [nc(61, 51, -30, { original_consultation: `${B}/consultation/7/` })])).toBe(false);
  });

  it("link written as a bare id or with no trailing slash still matches (extractId)", () => {
    expect(hasRealCreditNoteOfInvoice(SALE, [nc(70, 51, -40, { credit_note_original_invoice: "51" })])).toBe(true);
    expect(hasRealCreditNoteOfInvoice(SALE, [nc(70, 51, -40, { credit_note_original_invoice: `${B}/invoice/51` })])).toBe(true);
  });

  it("NC de NC (H-17b, Q7): it is NOT an NC of the sale, and it does NOT net the sale's NC away", () => {
    const list = [SALE, nc(70, 51, -40), nc(71, 70, 40)];
    expect(invoiceCreditNotes(SALE, list)).toEqual({ creditNoteIds: ["70"], creditNotesOfCreditNotesIds: ["71"] });
    expect(hasRealCreditNoteOfInvoice(SALE, list)).toBe(true);
    // An NC de NC of ANOTHER invoice's NC is not reported here.
    expect(invoiceCreditNotes(SALE, [SALE, nc(70, 51), nc(73, 52), nc(74, 73, 9)]).creditNotesOfCreditNotesIds).toEqual([]);
  });

  it("a chain of NC de NC is followed to its end (each one reported once)", () => {
    const list = [SALE, nc(70, 51), nc(71, 70, 40), nc(72, 71, -40), nc(72, 71, -40)];
    expect(invoiceCreditNotes(SALE, list)).toEqual({ creditNoteIds: ["70"], creditNotesOfCreditNotesIds: ["71", "72"] });
  });

  it("asking about a credit note as if it were the original fails loudly with a named error (caller bug, V8.7)", () => {
    expect(() => invoiceCreditNotes(nc(70, 51), [nc(71, 70, 40)])).toThrow(CreditNoteAsOriginalError);
    expect(() => invoiceCreditNotes(nc(70, 51), [])).toThrow(/nota crédito/);
  });
});

describe("assertNoCreditNoteOfInvoice (V1.5: a sale with a Provet NC is not emitted)", () => {
  it("no NC → passes", () => {
    expect(() => assertNoCreditNoteOfInvoice(SALE, [SALE, OTHER_SALE, nc(70, 52)])).not.toThrow();
  });

  it("an NC → InvoiceHasCreditNoteError in Spanish, naming the invoice number and the NC ids", () => {
    let err: unknown;
    try {
      assertNoCreditNoteOfInvoice(SALE, [SALE, nc(70, 51, -25), nc(72, 51, -15)]);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(InvoiceHasCreditNoteError);
    const e = err as InvoiceHasCreditNoteError;
    expect(e.documentKey).toBe("10000000051");
    expect(e.provetCreditNoteIds).toEqual(["70", "72"]);
    expect(e.creditNotesOfCreditNotesIds).toEqual([]);
    expect(e.message).toMatch(/10000000051/);
    expect(e.message).toMatch(/#70, #72/);
    expect(e.message).not.toMatch(/consulta #/);
  });

  it("an NC undone by an NC de NC still blocks, and the message sends it to manual handling (Q7)", () => {
    let err: unknown;
    try {
      assertNoCreditNoteOfInvoice(SALE, [SALE, nc(70, 51), nc(71, 70, 40)]);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(InvoiceHasCreditNoteError);
    expect((err as InvoiceHasCreditNoteError).creditNotesOfCreditNotesIds).toEqual(["71"]);
    expect((err as InvoiceHasCreditNoteError).message).toMatch(/#71/);
    expect((err as InvoiceHasCreditNoteError).message).toMatch(/a mano/);
  });

  it("a sale without invoice_number is still named (by its Provet id), never «undefined»", () => {
    const noNumber = inv({ ...SALE, invoice_number: null });
    expect(() => assertNoCreditNoteOfInvoice(noNumber, [nc(70, 51)])).toThrow(/#51/);
  });
});
