import { describe, it, expect } from "vitest";
import { detectUnreconciledAnnulments, type LocalInvoiceStatusLookup } from "./annulmentDetector";
import type { ProvetInvoiceRaw } from "@/schemas/provetApi";

const cn = (over: Partial<ProvetInvoiceRaw> = {}): ProvetInvoiceRaw => ({
  id: "NC-1",
  url: "https://api.provet.test/invoice/NC-1/",
  status: "3",
  total: 125,
  total_vat: 0,
  total_with_vat: 125,
  consultation: null,
  credit_note: true,
  countersale: false,
  original_consultation: "https://api.provet.test/consultation/8/",
  client: null,
  invoice_number: null,
  ...over,
});

const local = (over: Partial<LocalInvoiceStatusLookup> = {}): LocalInvoiceStatusLookup => ({
  consultationId: "8",
  invoiceId: "SIIGO-INV-500",
  status: "Accepted",
  ...over,
});

describe("detectUnreconciledAnnulments", () => {
  it("reports a candidate when Provet has a credit note and the local invoice is not yet Annulled", () => {
    const result = detectUnreconciledAnnulments([cn()], [local()]);
    expect(result).toEqual([
      { consultationId: "8", localInvoiceId: "SIIGO-INV-500", provetCreditNoteId: "NC-1", detectedAt: null },
    ]);
  });

  it("excludes the consultation when the local invoice is already Annulled — Jean's explicit adjustment", () => {
    const result = detectUnreconciledAnnulments([cn()], [local({ status: "Annulled" })]);
    expect(result).toEqual([]);
  });

  it("excludes a consultation with no local invoice at all — nothing to reconcile", () => {
    const result = detectUnreconciledAnnulments([cn()], []);
    expect(result).toEqual([]);
  });

  it("excludes a consultation whose local invoice belongs to a different consultation", () => {
    const result = detectUnreconciledAnnulments([cn()], [local({ consultationId: "99" })]);
    expect(result).toEqual([]);
  });

  it("ignores an ordinary invoice (credit_note: false) even if original_consultation happens to be set", () => {
    const result = detectUnreconciledAnnulments(
      [cn({ credit_note: false })],
      [local()],
    );
    expect(result).toEqual([]);
  });

  it("skips a credit note with no original_consultation (the notes 13/14 pattern — nothing to join to)", () => {
    const result = detectUnreconciledAnnulments([cn({ original_consultation: null })], [local()]);
    expect(result).toEqual([]);
  });

  it("reports every unresolved local invoice for the same consultation, without picking one", () => {
    const locals = [
      local({ invoiceId: "SIIGO-INV-500", status: "Accepted" }),
      local({ invoiceId: "SIIGO-INV-501", status: "Draft" }),
    ];
    const result = detectUnreconciledAnnulments([cn()], locals);
    expect(result.map((c) => c.localInvoiceId).sort()).toEqual(["SIIGO-INV-500", "SIIGO-INV-501"]);
  });

  it("matches a URL-form original_consultation the same way as a bare id", () => {
    const result = detectUnreconciledAnnulments(
      [cn({ original_consultation: "8" })],
      [local({ consultationId: "8" })],
    );
    expect(result).toHaveLength(1);
  });

  it("falls back to `id` for provetCreditNoteId when `url` is absent", () => {
    const result = detectUnreconciledAnnulments([cn({ url: null, id: "NC-9" })], [local()]);
    expect(result[0]?.provetCreditNoteId).toBe("NC-9");
  });

  it("passes through a `modified` value present via passthrough, verbatim and unparsed", () => {
    const result = detectUnreconciledAnnulments(
      [cn({ ...( { modified: "2026-09-14T08:30:00Z" } as Partial<ProvetInvoiceRaw>) })],
      [local()],
    );
    expect(result[0]?.detectedAt).toBe("2026-09-14T08:30:00Z");
  });

  it("returns detectedAt: null when Provet omits `modified` entirely, rather than throwing or fabricating a date", () => {
    const result = detectUnreconciledAnnulments([cn()], [local()]);
    expect(result[0]?.detectedAt).toBeNull();
  });

  it("returns [] for no credit notes at all", () => {
    expect(detectUnreconciledAnnulments([], [local()])).toEqual([]);
  });
});

describe("detectUnreconciledAnnulments — C-19", () => {
  it("excludes a Provet credit note already mirrored (or being mirrored) as a PARTIAL credit note in Siigo", () => {
    // Without this, a partial credit note emitted by C-19 stays listed forever
    // (the local invoice is never `Annulled` by a partial), inviting a full
    // Anular on top of it — the over-credit C-19's shared lock refuses.
    const result = detectUnreconciledAnnulments([cn()], [local()], new Set(["NC-1"]));
    expect(result).toEqual([]);
  });

  it("still reports credit notes not handled by C-19", () => {
    const result = detectUnreconciledAnnulments([cn()], [local()], new Set(["NC-OTHER"]));
    expect(result).toHaveLength(1);
  });
});
