import { describe, it, expect } from "vitest";
import { provetInvoiceRawSchema, type ProvetInvoiceRaw } from "@/schemas/provetApi";
import {
  creditNoteInScope,
  indexInvoicesById,
  missingOriginalIds,
  originalInvoiceIdOf,
  originLabel,
  outsideAppMessage,
  resolveCreditNoteOriginal,
} from "@/mappers/creditNoteOriginal";

/**
 * V8.3 — the credit note → original invoice link, on the code side: Provet
 * ignores `credit_note_original_invoice__is|in` (EVIDENCIA §2.14), so the join is
 * by the URL's id against invoices already read. Shapes are the measured ones
 * (H-14, H-17): consultation original, counter-sale original (no
 * `original_consultation` on the NC), and an NC whose original is another NC.
 */
const B = "https://provet.example/api/0.1";
const inv = (over: Record<string, unknown>): ProvetInvoiceRaw =>
  provetInvoiceRawSchema.parse({ status: 3, credit_note: false, countersale: false, ...over });

const CONSULT_ORIGINAL = inv({ id: 50, url: `${B}/invoice/50/`, consultation: `${B}/consultation/7/`, invoice_number: "10000000050", total_with_vat: 300 });
const SALE_ORIGINAL = inv({ id: 51, url: `${B}/invoice/51/`, consultation: null, countersale: true, invoice_number: "10000000051", total_with_vat: 40 });
const nc = (id: number, originalId: number | string, over: Record<string, unknown> = {}) =>
  inv({
    id,
    url: `${B}/invoice/${id}/`,
    credit_note: true,
    consultation: null,
    original_consultation: null,
    credit_note_original_invoice: `${B}/invoice/${originalId}/`,
    invoice_number: `200000000${String(id).padStart(2, "0")}`,
    total_with_vat: -10,
    invoice_date: "2026-11-19T15:00:00Z",
    ...over,
  });

describe("originalInvoiceIdOf", () => {
  it("is the id at the end of credit_note_original_invoice", () => {
    expect(originalInvoiceIdOf(nc(60, 50))).toBe("50");
  });
  it("an ordinary invoice has no original", () => {
    expect(originalInvoiceIdOf(CONSULT_ORIGINAL)).toBeNull();
  });
});

describe("resolveCreditNoteOriginal — classification by the ORIGINAL, joined by URL", () => {
  const pool = indexInvoicesById([CONSULT_ORIGINAL, SALE_ORIGINAL]);

  it("consultation original → its invoice number as the key and its consultation id", () => {
    const r = resolveCreditNoteOriginal(nc(60, 50, { original_consultation: `${B}/consultation/7/` }), pool);
    expect(r).toMatchObject({ kind: "consultation", documentKey: "10000000050", consultationId: "7" });
    if (r.kind === "consultation") expect(r.original).toBe(CONSULT_ORIGINAL);
  });

  it("does NOT read original_consultation: the same NC without it still resolves to the consultation", () => {
    expect(resolveCreditNoteOriginal(nc(60, 50), pool)).toMatchObject({ kind: "consultation", consultationId: "7" });
  });

  it("counter-sale original (H-14: 0 of 23 carry original_consultation) → counter_sale with the sale's number", () => {
    expect(resolveCreditNoteOriginal(nc(61, 51), pool)).toMatchObject({ kind: "counter_sale", documentKey: "10000000051", consultationId: null });
  });

  it("an NC whose original is another NC (5 of 70) → credit_note, not a consultation nor a sale", () => {
    const first = nc(62, 50);
    const r = resolveCreditNoteOriginal(nc(63, 62, { total_with_vat: 10 }), indexInvoicesById([CONSULT_ORIGINAL, first]));
    expect(r.kind).toBe("credit_note");
  });

  it("original not among the invoices read → unresolved, naming both ids (never guessed)", () => {
    const r = resolveCreditNoteOriginal(nc(64, 999), pool);
    expect(r.kind).toBe("unresolved");
    if (r.kind === "unresolved") {
      expect(r.originalInvoiceId).toBe("999");
      expect(r.message).toMatch(/#64/);
      expect(r.message).toMatch(/#999/);
    }
  });

  it("original not Finalized → unresolved with the document-key reason", () => {
    const draft = inv({ id: 52, url: `${B}/invoice/52/`, status: 0, consultation: `${B}/consultation/8/` });
    const r = resolveCreditNoteOriginal(nc(65, 52), indexInvoicesById([draft]));
    expect(r.kind).toBe("unresolved");
  });

  it("original Finalized without an 11-digit number → unresolved (no key is made up)", () => {
    const bad = inv({ id: 53, url: `${B}/invoice/53/`, consultation: `${B}/consultation/8/`, invoice_number: "123" });
    const r = resolveCreditNoteOriginal(nc(66, 53), indexInvoicesById([bad]));
    expect(r.kind).toBe("unresolved");
    if (r.kind === "unresolved") expect(r.message).toMatch(/11 dígitos/);
  });

  it("original that is neither a consultation invoice nor a counter sale → unresolved", () => {
    const neither = inv({ id: 54, url: `${B}/invoice/54/`, consultation: null, invoice_number: "10000000054" });
    expect(resolveCreditNoteOriginal(nc(67, 54), indexInvoicesById([neither])).kind).toBe("unresolved");
  });

  it("original that claims to be both a counter sale and a consultation invoice → unresolved", () => {
    const both = inv({ id: 55, url: `${B}/invoice/55/`, consultation: `${B}/consultation/9/`, countersale: true, invoice_number: "10000000055" });
    expect(resolveCreditNoteOriginal(nc(68, 55), indexInvoicesById([both])).kind).toBe("unresolved");
  });

  it("an ordinary invoice is not a credit note → unresolved (callers only pass NCs)", () => {
    expect(resolveCreditNoteOriginal(CONSULT_ORIGINAL, pool).kind).toBe("unresolved");
  });
});

describe("missingOriginalIds — what still has to be read by id", () => {
  it("lists the originals not in the pool, deduped, never an NC already read", () => {
    const first = nc(62, 50);
    const ids = missingOriginalIds([nc(60, 50), nc(61, 51), nc(69, 51), nc(63, 62)], [CONSULT_ORIGINAL, first]);
    expect(ids).toEqual(["51"]);
  });
});

describe("creditNoteInScope — which NCs need their original at all", () => {
  const windowStart = new Date("2026-11-15T00:00:00Z");
  const base = { creditNoteClaims: [], windowStart, billingStart: null as Date | null };

  it("an ordinary invoice is never in scope", () => {
    expect(creditNoteInScope(CONSULT_ORIGINAL, base)).toBe(false);
  });
  it("an NC inside the sync window is in scope", () => {
    expect(creditNoteInScope(nc(60, 50), base)).toBe(true);
  });
  it("an NC with no readable date is in scope (unknown is never dropped)", () => {
    expect(creditNoteInScope(nc(60, 50, { invoice_date: null }), base)).toBe(true);
  });
  it("a RESOLVED NC claim takes it out of scope", () => {
    expect(creditNoteInScope(nc(60, 50), { ...base, creditNoteClaims: [{ provetCreditNoteId: "60", status: "resolved" }] })).toBe(false);
  });
  it("an NC older than the window but after the app start is in scope (its original may be app-emitted)", () => {
    const old = nc(60, 50, { invoice_date: "2026-10-01T12:00:00Z" });
    expect(creditNoteInScope(old, { ...base, billingStart: new Date("2026-09-01T00:00:00Z") })).toBe(true);
  });
  it("an NC older than both the window and the app start is out of scope (its original predates the app)", () => {
    const old = nc(60, 50, { invoice_date: "2026-08-01T12:00:00Z" });
    expect(creditNoteInScope(old, { ...base, billingStart: new Date("2026-09-01T00:00:00Z") })).toBe(false);
  });
  it("with no app start saved, an NC older than the window is out of scope (production emits nothing without a start)", () => {
    expect(creditNoteInScope(nc(60, 50, { invoice_date: "2026-10-01T12:00:00Z" }), base)).toBe(false);
  });
});

describe("originLabel / outsideAppMessage — how the queue names the original", () => {
  const pool = indexInvoicesById([CONSULT_ORIGINAL, SALE_ORIGINAL]);
  const consult = resolveCreditNoteOriginal(nc(60, 50), pool);
  const sale = resolveCreditNoteOriginal(nc(61, 51), pool);

  it("a consultation keeps today's texts byte for byte", () => {
    if (consult.kind !== "consultation") throw new Error("fixture");
    expect(originLabel(consult)).toBe("la consulta #7");
    expect(outsideAppMessage(consult)).toBe("La factura de la consulta #7 es anterior al inicio de la app (se facturó en Siigo Nube). Haga la nota crédito allí.");
  });
  it("a counter sale is named by its invoice number, never «consulta #»", () => {
    if (sale.kind !== "counter_sale") throw new Error("fixture");
    expect(originLabel(sale)).toBe("la venta de mostrador 10000000051");
    expect(outsideAppMessage(sale)).toBe("La venta de mostrador 10000000051 es anterior al inicio de la app (se facturó en Siigo Nube). Haga la nota crédito allí.");
  });
});
