import { describe, it, expect } from "vitest";
import {
  resolveConsultationInvoiceTotal,
  hasRealCreditNote,
  NoInvoiceForConsultationError,
  AmbiguousConsultationInvoiceError,
  ProvetTotalMissingError,
} from "./consultationInvoiceTotal";
import type { ProvetInvoiceRaw } from "@/schemas/provetApi";

/** Minimal valid ProvetInvoiceRaw builder — only the fields this module reads. */
function invoice(overrides: Partial<ProvetInvoiceRaw>): ProvetInvoiceRaw {
  return {
    id: "1",
    url: null,
    status: "3",
    total: 0,
    total_vat: 0,
    total_with_vat: 0,
    consultation: null,
    credit_note: false,
    countersale: false,
    original_consultation: null,
    client: null,
    invoice_number: null,
    ...overrides,
  };
}

describe("resolveConsultationInvoiceTotal — F-05 (audit 2026-11-04)", () => {
  it("a missing total_with_vat throws by name: never 0, never the VAT-EXCLUSIVE `total`", () => {
    const invoices = [invoice({ consultation: "C-9", total_with_vat: null, total: 100 })];
    expect(() => resolveConsultationInvoiceTotal("C-9", invoices)).toThrow(ProvetTotalMissingError);
    expect(() => resolveConsultationInvoiceTotal("C-9", invoices)).toThrow(/C-9/);
  });

  it("a real 0 total is a value, not a missing one", () => {
    expect(resolveConsultationInvoiceTotal("C-9", [invoice({ consultation: "C-9", total_with_vat: 0 })])).toBe(0);
  });
});

describe("resolveConsultationInvoiceTotal — C-12", () => {
  it("returns total_with_vat for the single non-credit-note invoice matching the consultation", () => {
    const invoices = [
      invoice({ id: "5", consultation: "https://api.provet.test/consultation/4/", total_with_vat: 1699.04, credit_note: false }),
    ];
    expect(resolveConsultationInvoiceTotal("4", invoices)).toBe(1699.04);
  });

  it("matches a bare (non-URL) consultation id the same way", () => {
    const invoices = [invoice({ id: "5", consultation: "4", total_with_vat: 1699.04 })];
    expect(resolveConsultationInvoiceTotal("4", invoices)).toBe(1699.04);
  });

  it("excludes credit notes even if one somehow carries a matching consultation id", () => {
    const invoices = [
      invoice({ id: "6", consultation: "4", total_with_vat: 125.0, credit_note: true }),
      invoice({ id: "5", consultation: "4", total_with_vat: 1699.04, credit_note: false }),
    ];
    expect(resolveConsultationInvoiceTotal("4", invoices)).toBe(1699.04);
  });

  it("ignores invoices belonging to a different consultation", () => {
    const invoices = [
      invoice({ id: "9", consultation: "99", total_with_vat: 500 }),
      invoice({ id: "5", consultation: "4", total_with_vat: 1699.04 }),
    ];
    expect(resolveConsultationInvoiceTotal("4", invoices)).toBe(1699.04);
  });

  it("throws NoInvoiceForConsultationError when nothing matches — fail loud, never trust the client's number by default", () => {
    const invoices = [invoice({ id: "9", consultation: "99", total_with_vat: 500 })];
    expect(() => resolveConsultationInvoiceTotal("4", invoices)).toThrow(NoInvoiceForConsultationError);
  });

  it("throws NoInvoiceForConsultationError when Provet reports nothing at all", () => {
    expect(() => resolveConsultationInvoiceTotal("4", [])).toThrow(NoInvoiceForConsultationError);
  });

  it("throws AmbiguousConsultationInvoiceError on more than one non-credit-note match — refuses to guess which is authoritative", () => {
    const invoices = [
      invoice({ id: "5", consultation: "4", total_with_vat: 1699.04 }),
      invoice({ id: "7", consultation: "4", total_with_vat: 200 }),
    ];
    let error: unknown;
    try {
      resolveConsultationInvoiceTotal("4", invoices);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(AmbiguousConsultationInvoiceError);
    expect((error as AmbiguousConsultationInvoiceError).count).toBe(2);
  });
});

describe("hasRealCreditNote — C-15 layer D", () => {
  it("returns true when a credit note's original_consultation matches", () => {
    const invoices = [
      invoice({ id: "19", consultation: null, credit_note: true, original_consultation: "10" }),
    ];
    expect(hasRealCreditNote("10", invoices)).toBe(true);
  });

  it("matches a URL-form original_consultation the same way as a bare id", () => {
    const invoices = [
      invoice({ id: "19", consultation: null, credit_note: true, original_consultation: "https://api.provet.test/consultation/10/" }),
    ];
    expect(hasRealCreditNote("10", invoices)).toBe(true);
  });

  it("returns false when nothing matches", () => {
    const invoices = [
      invoice({ id: "5", consultation: "4", credit_note: false }),
    ];
    expect(hasRealCreditNote("10", invoices)).toBe(false);
  });

  it("returns false for an empty invoice list", () => {
    expect(hasRealCreditNote("10", [])).toBe(false);
  });

  // The bypass this function gates must fire ONLY for a real credit note —
  // never for "some invoice, of any kind, whose original_consultation
  // happens to match". An ordinary (non-credit-note) invoice carrying a
  // matching original_consultation must NOT count, even though nothing in
  // the measured data says that combination occurs today. Both the id match
  // AND credit_note === true are required, independently.
  it("returns false when the id matches but the invoice is NOT a credit note — id match alone is not enough", () => {
    const invoices = [
      invoice({ id: "5", consultation: null, credit_note: false, original_consultation: "10" }),
    ];
    expect(hasRealCreditNote("10", invoices)).toBe(false);
  });

  it("returns false when the invoice IS a credit note but original_consultation points elsewhere", () => {
    const invoices = [
      invoice({ id: "19", consultation: null, credit_note: true, original_consultation: "99" }),
    ];
    expect(hasRealCreditNote("10", invoices)).toBe(false);
  });

  it("finds the real credit note among unrelated ordinary invoices", () => {
    const invoices = [
      invoice({ id: "5", consultation: "10", credit_note: false, total_with_vat: 1699.04 }),
      invoice({ id: "9", consultation: "99", credit_note: false }),
      invoice({ id: "19", consultation: null, credit_note: true, original_consultation: "10" }),
    ];
    expect(hasRealCreditNote("10", invoices)).toBe(true);
  });
});
