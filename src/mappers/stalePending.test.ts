import { describe, it, expect } from "vitest";
import { classifyStalePending, staleConsultationsInRange } from "./stalePending";
import type { ProvetConsultationRaw, ProvetInvoiceRaw } from "@/schemas/provetApi";
import type { InvoiceClaim, InvoiceClaimStatus } from "@/services/invoiceClaims";

const TO = new Date("2026-09-28T12:00:00Z");
const TEN_DAYS_AGO = "2026-09-23T10:00:00Z";

const con = (id: string, modified = TEN_DAYS_AGO, extra: Partial<ProvetConsultationRaw> = {}) =>
  ({
    id, client: null, patients: [], consultation_items: [], invoice: null, status: "3",
    started: null, finished: "2026-09-23T11:00:00Z", ended: null, created: modified, modified, ...extra,
  }) as ProvetConsultationRaw;

const invoice = (consultationId: string | null, extra: Partial<ProvetInvoiceRaw> = {}) =>
  ({
    id: `INV-${consultationId}`, url: null, status: "3", total: 100, total_vat: 19, total_with_vat: 119,
    consultation: consultationId, credit_note: false, original_consultation: null, client: null,
    invoice_number: `F-${consultationId}`, ...extra,
  }) as ProvetInvoiceRaw;

const creditNote = (originalConsultation: string) =>
  invoice(null, { id: `NC-${originalConsultation}`, credit_note: true, original_consultation: originalConsultation, total_with_vat: -119 });

const claim = (consultationId: string, status: InvoiceClaimStatus, lastError: string | null = null): InvoiceClaim => ({
  consultationId, status, invoiceId: null, claimedAt: new Date("2026-09-23T12:00:00Z"), lastError,
});

const ids = (rows: { consultationId: string }[]) => rows.map((r) => r.consultationId);

describe("staleConsultationsInRange (task 2.18)", () => {
  it("drops the queue window (> to), keeps an unparseable modified, dedupes page repeats", () => {
    const inRange = staleConsultationsInRange(
      [con("in"), con("queue", "2026-10-01T00:00:00Z"), con("bad", "not-a-date"), con("in"), con("edge", TO.toISOString())],
      TO,
    );
    expect(inRange.map((c) => c.id)).toEqual(["in", "bad", "edge"]);
  });

  it("an empty read → empty range", () => {
    expect(staleConsultationsInRange([], TO)).toEqual([]);
  });
});

describe("classifyStalePending (task 2.18)", () => {
  it("a consultation from 10 days ago with no DIAN claim and no Provet invoice → stale", () => {
    const r = classifyStalePending([con("10")], [], [], []);
    expect(r.stale).toEqual([
      expect.objectContaining({
        consultationId: "10", provetInvoice: null, claimStatus: null, finished: true,
        multipleProvetInvoices: false, hasCreditNote: false,
      }),
    ]);
    expect(r.openClaims).toEqual([]);
  });

  it("a Provet invoice WITHOUT a DIAN claim stays stale (a Provet invoice is not a DIAN document) and is reported", () => {
    const r = classifyStalePending([con("10")], [invoice("10")], [], []);
    expect(r.stale[0].provetInvoice).toEqual({ id: "INV-10", number: "F-10", total: 119 });
  });

  it("F-05 — a Provet invoice without total_with_vat reports total null, never its VAT-exclusive `total`", () => {
    const r = classifyStalePending([con("10")], [invoice("10", { total_with_vat: null, total: 100 })], [], []);
    expect(r.stale[0].provetInvoice).toEqual({ id: "INV-10", number: "F-10", total: null });
  });

  it("an emitted claim → not listed anywhere", () => {
    const r = classifyStalePending([con("10")], [invoice("10")], [], [claim("10", "emitted")]);
    expect(r).toEqual({ stale: [], openClaims: [] });
  });

  it("an unknown claim → open-claims section, with the error", () => {
    const r = classifyStalePending([con("10")], [], [], [claim("10", "unknown", "timeout")]);
    expect(r.stale).toEqual([]);
    expect(r.openClaims).toEqual([
      expect.objectContaining({ consultationId: "10", claimStatus: "unknown", lastError: "timeout", claimedAt: "2026-09-23T12:00:00.000Z" }),
    ]);
  });

  it.each(["pending", "annulling", "weird"])("a %s claim this old (orphan / unrecognized) → open-claims, never hidden", (status) => {
    const r = classifyStalePending([con("10")], [], [], [claim("10", status as InvoiceClaimStatus)]);
    expect(ids(r.openClaims)).toEqual(["10"]);
    expect(r.stale).toEqual([]);
  });

  it("an annulled claim → stale again (billable), tagged", () => {
    const r = classifyStalePending([con("10")], [], [], [claim("10", "annulled")]);
    expect(r.stale[0].claimStatus).toBe("annulled");
  });

  it("a credit note is never taken as the consultation's Provet invoice; it raises hasCreditNote", () => {
    const r = classifyStalePending([con("10"), con("11")], [creditNote("10")], [creditNote("10")], []);
    const ten = r.stale.find((s) => s.consultationId === "10")!;
    expect(ten.provetInvoice).toBeNull();
    expect(ten.hasCreditNote).toBe(true);
    expect(r.stale.find((s) => s.consultationId === "11")!.hasCreditNote).toBe(false);
  });

  it("two ordinary Provet invoices → flagged, last one shown (same pick as the queue)", () => {
    const r = classifyStalePending([con("10")], [invoice("10", { id: "A" }), invoice("10", { id: "B" })], [], []);
    expect(r.stale[0].multipleProvetInvoices).toBe(true);
    expect(r.stale[0].provetInvoice?.id).toBe("B");
  });

  it("a legitimate total_with_vat of 0 is shown as 0, not replaced by the net total", () => {
    const r = classifyStalePending([con("10")], [invoice("10", { total: 100, total_with_vat: 0 })], [], []);
    expect(r.stale[0].provetInvoice?.total).toBe(0);
  });

  it("sorts oldest first chronologically (mixed offsets), unparseable created last", () => {
    const r = classifyStalePending(
      [
        con("late", TEN_DAYS_AGO, { created: "2026-09-02T01:00:00+00:00" }),
        con("bad", TEN_DAYS_AGO, { created: "???" }),
        con("early", TEN_DAYS_AGO, { created: "2026-09-01T23:00:00-05:00" }), // = 2026-09-02T04:00Z
        con("first", TEN_DAYS_AGO, { created: "2026-09-01T00:00:00Z" }),
      ],
      [], [], [],
    );
    expect(ids(r.stale)).toEqual(["first", "late", "early", "bad"]);
  });

  it("an empty range → empty result", () => {
    expect(classifyStalePending([], [], [], [])).toEqual({ stale: [], openClaims: [] });
  });
});
