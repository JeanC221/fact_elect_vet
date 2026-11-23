import { describe, it, expect } from "vitest";
import { buildDianPanel, parseHistoryBody } from "./dianStatusPanel";
import type { InvoiceHistoryEntry } from "./invoiceHistory";
import type { CreditNoteClaimWire, InvoiceClaimWire } from "./invoiceClaimsAdmin";

const NOW = new Date("2026-10-06T12:00:00Z");
const hAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

const entry = (extra: Partial<InvoiceHistoryEntry>): InvoiceHistoryEntry => ({
  invoiceId: "inv",
  cufe: "",
  status: "Draft",
  consultationId: "100",
  paymentMethod: "Efectivo",
  emittedAt: hAgo(2),
  stampRequested: true,
  documentKind: "invoice",
  ...extra,
});

const claim = (extra: Partial<InvoiceClaimWire>): InvoiceClaimWire => ({
  consultationId: "200",
  status: "annulling",
  invoiceId: "orig-1",
  claimedAt: hAgo(100).toISOString(),
  lastError: "La DIAN no aceptó la nota crédito",
  ...extra,
});

const cnClaim = (extra: Partial<CreditNoteClaimWire>): CreditNoteClaimWire => ({
  provetCreditNoteId: "77",
  originalConsultationId: "300",
  siigoInvoiceId: "orig-2",
  status: "rejected",
  siigoCreditNoteId: "ncp-1",
  dianReason: 2,
  amountCents: 1000,
  claimedAt: hAgo(10).toISOString(),
  resolvedAt: null,
  lastError: null,
  ...extra,
});

const build = (history: InvoiceHistoryEntry[], more: Partial<Parameters<typeof buildDianPanel>[0]> = {}) =>
  buildDianPanel({ history, claims: [], creditNoteClaims: [], events: [], now: NOW, ...more });

describe("buildDianPanel — documents", () => {
  it("Rejected rows of any kind are listed newest first with their detail and last check", () => {
    const v = build([
      entry({ invoiceId: "a", status: "Rejected", emittedAt: hAgo(30), dianErrors: "NIT inválido", dianCheckedAt: hAgo(1) }),
      entry({ invoiceId: "b", status: "Rejected", emittedAt: hAgo(5), documentKind: "credit_note", invoiceNumber: "NC-7" }),
      entry({ invoiceId: "c", status: "Accepted" }),
    ]);
    expect(v.rejected.map((r) => r.id)).toEqual(["b", "a"]);
    expect(v.rejected[0].label).toBe("Nota crédito NC-7 · consulta #100");
    expect(v.rejected[1]).toMatchObject({ errors: "NIT inválido", checked: "última consulta hace 1 h", age: "emitida hace 30 h" });
  });

  it("Draft with stamp requested: < 1 h hidden, 1 h–72 h waiting, ≥ 72 h «Sin respuesta DIAN»", () => {
    const v = build([
      entry({ invoiceId: "fresh", emittedAt: hAgo(0.5) }),
      entry({ invoiceId: "hour", emittedAt: hAgo(1) }),
      entry({ invoiceId: "day", emittedAt: hAgo(71.9) }),
      entry({ invoiceId: "gone", emittedAt: hAgo(72) }),
    ]);
    expect(v.draftPending.map((r) => r.id)).toEqual(["hour", "day"]);
    expect(v.noResponse.map((r) => r.id)).toEqual(["gone"]);
  });

  it("a Draft without proof of `stamp.send` (false or unknown) is never «waiting on the DIAN»", () => {
    const v = build([
      entry({ invoiceId: "x", stampRequested: false, emittedAt: hAgo(100) }),
      entry({ invoiceId: "y", stampRequested: undefined, documentKind: undefined, emittedAt: hAgo(5) }),
    ]);
    expect(v.draftPending).toEqual([]);
    expect(v.noResponse).toEqual([]);
  });
});

describe("buildDianPanel — claims a credit note without DIAN acceptance keeps closed", () => {
  it("annulling with a reason: its credit note row by target, flagged out of lease after 72 h as Draft", () => {
    const nc = entry({ invoiceId: "nc-1", invoiceNumber: "NC-1-322", documentKind: "credit_note", targetInvoiceId: "orig-1", emittedAt: hAgo(80) });
    const orig = entry({ invoiceId: "orig-1", invoiceNumber: "FV-1-2061", emittedAt: hAgo(200) });
    const v = build([nc, orig], { claims: [claim({}), claim({ consultationId: "201", lastError: null }), claim({ consultationId: "202", status: "emitted" })] });
    expect(v.blocked).toEqual([
      {
        key: "a:200",
        text: "Anulación de la factura FV-1-2061 (consulta #200) · nota crédito NC-1-322: sin respuesta de la DIAN en 72 h",
        outOfLease: true,
      },
    ]);
  });

  it("Rejected: re-read for 30 days from the rejection (`dianStatusChangedAt`, else emittedAt), then flagged", () => {
    const nc = (extra: Partial<InvoiceHistoryEntry>) =>
      entry({ invoiceId: "nc-1", invoiceNumber: "NC-1-322", status: "Rejected", documentKind: "credit_note", targetInvoiceId: "orig-1", ...extra });
    const flag = (row: InvoiceHistoryEntry) => build([row], { claims: [claim({})] }).blocked[0].outOfLease;
    expect(flag(nc({ emittedAt: hAgo(24 * 40), dianStatusChangedAt: hAgo(24 * 29) }))).toBe(false);
    expect(flag(nc({ emittedAt: hAgo(24 * 40), dianStatusChangedAt: hAgo(24 * 30) }))).toBe(true);
    expect(flag(nc({ emittedAt: hAgo(24 * 31) }))).toBe(true);
    expect(build([nc({})], { claims: [claim({})] }).blocked[0].text).toContain("nota crédito NC-1-322: rechazada por la DIAN");
  });

  it("rows the lease never takes are flagged at once: no stamp proof, legacy kind, Accepted, missing", () => {
    const base = { invoiceId: "nc-1", invoiceNumber: "NC-1-322", targetInvoiceId: "orig-1", emittedAt: hAgo(3) };
    const one = (row: InvoiceHistoryEntry | null) => build(row ? [row] : [], { claims: [claim({})] }).blocked[0];
    expect(one(entry({ ...base, documentKind: "credit_note", stampRequested: undefined }))).toMatchObject({ outOfLease: true });
    // A legacy row (no kind) still matches by target instead of reading as missing.
    expect(one(entry({ ...base, documentKind: undefined }))).toMatchObject({ outOfLease: true, text: expect.stringContaining("nota crédito NC-1-322: en espera") });
    expect(one(entry({ ...base, documentKind: "credit_note", status: "Accepted" }))).toMatchObject({
      outOfLease: true,
      text: expect.stringContaining("nota crédito NC-1-322: aceptada por la DIAN, pero el bloqueo sigue abierto"),
    });
    expect(one(null)).toMatchObject({ outOfLease: true, text: expect.stringContaining("nota crédito sin número todavía (ver en Siigo Nube): documento no encontrado en el historial") });
    // A partial note or an invoice with the same target is not the annulment's credit note.
    expect(one(entry({ ...base, documentKind: "partial_credit_note" })).text).toContain("nota crédito sin número todavía");
  });

  it("UX5 (G-05): no Siigo id on screen when the number is unknown", () => {
    const row = entry({ invoiceId: "2bda40c7-4b7d-4c1e-9a0f-000000002039", documentKind: "partial_credit_note", emittedAt: hAgo(3) });
    const v = build([row], { creditNoteClaims: [cnClaim({ siigoCreditNoteId: row.invoiceId, siigoInvoiceId: "ca11ba78-aaaa" })] });
    expect(v.blocked[0].text).not.toMatch(/2bda40c7|ca11ba78/);
    expect(v.blocked[0].text).toContain("sin número todavía (ver en Siigo Nube)");
  });

  it("UX5 (T-02): an Annulled row reads in Spanish, never «estado en historial: …»", () => {
    const row = entry({ invoiceId: "nc-1", status: "Annulled", documentKind: "credit_note", targetInvoiceId: "orig-1" });
    expect(build([row], { claims: [claim({})] }).blocked[0].text).toContain(": anulada");
  });

  it("the newest credit note of the target is the one shown", () => {
    const old = entry({ invoiceId: "nc-old", status: "Rejected", documentKind: "credit_note", targetInvoiceId: "orig-1", emittedAt: hAgo(50) });
    const fresh = entry({ invoiceId: "nc-new", invoiceNumber: "NC-9", documentKind: "credit_note", targetInvoiceId: "orig-1", emittedAt: hAgo(2) });
    expect(build([old, fresh], { claims: [claim({})] }).blocked[0].text).toContain("nota crédito NC-9: en espera de la DIAN");
  });

  it("partial: `rejected` and `unknown` claims pinned to a Siigo document (4.10/11.9b, not releasable)", () => {
    const row = entry({ invoiceId: "ncp-1", invoiceNumber: "NC-1-400", documentKind: "partial_credit_note", targetInvoiceId: "orig-2", emittedAt: hAgo(3) });
    const orig = entry({ invoiceId: "orig-2", invoiceNumber: "FV-1-3000", emittedAt: hAgo(90) });
    const v = build([row, orig], {
      creditNoteClaims: [
        cnClaim({}),
        cnClaim({ provetCreditNoteId: "78", siigoCreditNoteId: null }),
        cnClaim({ provetCreditNoteId: "79", status: "unknown" }),
        cnClaim({ provetCreditNoteId: "80", status: "resolved" }),
      ],
    });
    expect(v.blocked).toEqual([
      { key: "p:77", text: "Nota crédito parcial NC-1-400 de la factura FV-1-3000 (devolución #77 de Provet): en espera de la DIAN", outOfLease: false },
      { key: "p:79", text: "Nota crédito parcial NC-1-400 de la factura FV-1-3000 (devolución #79 de Provet): en espera de la DIAN", outOfLease: false },
    ]);
  });

  it("unreadable claim lists (null) leave the section empty instead of throwing", () => {
    expect(build([], { claims: null, creditNoteClaims: null, events: null }).blocked).toEqual([]);
  });

  it("anomalies come from the events (grouping tested in dianAnomalies.test.ts)", () => {
    const ev = { id: "1", occurredAt: hAgo(1).toISOString(), event: "dian.refresh", outcome: "uncertain", actorRole: "system", httpStatus: null,
      code: "cap_exceeded", consultationId: null, documentId: "ncp-9", relatedId: null, amountCents: null, detail: null };
    expect(build([], { events: [ev] }).anomalies.map((a) => a.documentId)).toEqual(["ncp-9"]);
  });
});

describe("parseHistoryBody", () => {
  it("coerces the wire's ISO dates; anything malformed is null, never an empty list", () => {
    const parsed = parseHistoryBody([{ ...entry({}), emittedAt: hAgo(2).toISOString() }]);
    expect(parsed?.[0].emittedAt).toEqual(hAgo(2));
    expect(parseHistoryBody({ error: "x" })).toBeNull();
    expect(parseHistoryBody([{ invoiceId: "" }])).toBeNull();
  });
});
