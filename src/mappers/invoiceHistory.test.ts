import { describe, expect, it } from "vitest";
import {
  annulmentToastMessage, applyAnnulmentToHistory, buildAnnulmentHistory, buildEmissionEntry, buildInvoiceHistory, buildPartialCreditNoteEntry, DIAN_ERRORS_MAX_CHARS, DIAN_STATUS_RAW_MAX_CHARS, filterInvoiceHistory,
  historyNotPersistedMessage, historySnapshotSchema, invoiceHistoryEntrySchema, paginateHistory, parseHistoryResult, sanitizeEntryForStore, toInvoiceHistoryEntry,
  type InvoiceHistoryEntry,
} from "./invoiceHistory";
import { buildConsultationQueue } from "@/mappers/consultationQueue";
import { STAMP_ERRORS_MAX_CHARS } from "@/mappers/dianStatus";
import { mockClients, mockConsultations, mockPatients } from "@/mocks/provet";
import { mockSiigoInvoiceResponses } from "@/mocks/siigo";

const queueRows = buildConsultationQueue(mockConsultations, mockClients, mockPatients);
const mk = (i: number, c: string) => toInvoiceHistoryEntry(mockSiigoInvoiceResponses[i], c, new Date(`2026-08-1${i + 5}T09:00:00.000Z`));
const seedEntries: InvoiceHistoryEntry[] = [mk(0, "CON-001"), mk(1, "CON-002"), mk(2, "CON-003")];
const historyRows = buildInvoiceHistory(seedEntries, queueRows);

describe("toInvoiceHistoryEntry", () => {
  it("maps all response fields and preserves observations", () => {
    const e = toInvoiceHistoryEntry(mockSiigoInvoiceResponses[2], "CON-001", new Date("2026-08-15"));
    expect(e.invoiceId).toBe("INV-7753");
    expect(e.status).toBe("Rejected");
    expect(e.observations).toContain("invalid_identification");
    expect(e.consultationId).toBe("CON-001");
  });

  it("stores the Quick-Edit form snapshot verbatim when provided (for the read-only history 'eye' view)", () => {
    const snapshot = { name: "Adam Love", identificationType: "CC" as const, identificationNumber: "9876544331", email: "adam@example.com", phone: "3105550101", paymentMethod: "Tarjeta Crédito", paidAmount: 71.5, netConfirmed: false };
    const e = toInvoiceHistoryEntry(mockSiigoInvoiceResponses[0], "CON-001", new Date("2026-08-15"), "Tarjeta Crédito", snapshot);
    expect(e.formSnapshot).toEqual(snapshot);
    expect(invoiceHistoryEntrySchema.safeParse(e).success).toBe(true);
  });

  it("leaves formSnapshot undefined when not provided, and that still validates (older entries predate this field)", () => {
    const e = toInvoiceHistoryEntry(mockSiigoInvoiceResponses[0], "CON-001", new Date("2026-08-15"));
    expect(e.formSnapshot).toBeUndefined();
    expect(invoiceHistoryEntrySchema.safeParse(e).success).toBe(true);
  });
});

describe("invoiceHistoryEntrySchema", () => {
  it("accepts a valid entry", () => {
    expect(invoiceHistoryEntrySchema.safeParse(mk(0, "CON-001")).success).toBe(true);
  });
  it("rejects an invalid status", () => {
    expect(invoiceHistoryEntrySchema.safeParse({ invoiceId: "X", cufe: "", status: "Bogus", consultationId: "C", emittedAt: new Date() }).success).toBe(false);
  });
  it("accepts the Annulled status", () => {
    expect(invoiceHistoryEntrySchema.safeParse({ invoiceId: "X", cufe: "C", status: "Annulled", consultationId: "C", emittedAt: new Date() }).success).toBe(true);
  });
});

describe("buildInvoiceHistory", () => {
  it("joins entries to consultation rows by consultationId", () => {
    expect(historyRows).toHaveLength(3);
    expect(historyRows[0].clientName).toBe("María García López");
    expect(historyRows[0].invoiceId).toBe("INV-7751");
  });
  it("falls back gracefully for unknown consultations (no snapshot: legacy entries predating formSnapshot)", () => {
    const rows = buildInvoiceHistory([mk(0, "CON-NOPE")], queueRows);
    expect(rows[0].clientName).toBe("Cliente desconocido");
    expect(rows[0].clientDoc).toBe("—");
    expect(rows[0].total).toBe(0);
  });
  it("uses the frozen formSnapshot/patientName instead of 'desconocido' when the source consultation is no longer in the live queue (e.g. aged out of Provet's sync window)", () => {
    const snapshot = { name: "Marge Simpson", identificationType: "CC" as const, identificationNumber: "2112121212", email: "marge@example.com", phone: "3105550101", paymentMethod: "Tarjeta Crédito", paidAmount: 35, netConfirmed: false };
    const entry = toInvoiceHistoryEntry(mockSiigoInvoiceResponses[0], "CON-2021-ANCIENT", new Date("2026-08-15"), "Tarjeta Crédito", snapshot, "Bart Simpson");
    const rows = buildInvoiceHistory([entry], queueRows); // queueRows has no "CON-2021-ANCIENT" — simulates an aged-out consultation
    expect(rows[0].clientName).toBe("Marge Simpson");
    expect(rows[0].clientDoc).toBe("CC 2112121212");
    expect(rows[0].patientName).toBe("Bart Simpson");
    expect(rows[0].total).toBe(35);
  });
});

describe("filterInvoiceHistory", () => {
  it("returns all rows when search empty and status All", () => {
    expect(filterInvoiceHistory(historyRows, { search: "", status: "All" })).toHaveLength(3);
  });
  it("filters by status", () => {
    const acc = filterInvoiceHistory(historyRows, { search: "", status: "Accepted" });
    expect(acc).toHaveLength(1);
    expect(acc[0].status).toBe("Accepted");
  });
  it("matches by client name case-insensitively", () => {
    const r = filterInvoiceHistory(historyRows, { search: "maría", status: "All" });
    expect(r).toHaveLength(1);
    expect(r[0].clientName).toBe("María García López");
  });
  it("matches by NIT / document", () => {
    const r = filterInvoiceHistory(historyRows, { search: "900123456", status: "All" });
    expect(r).toHaveLength(1);
    expect(r[0].clientDoc).toBe("NIT 900123456-1");
  });
  it("matches by invoice id", () => {
    const r = filterInvoiceHistory(historyRows, { search: "INV-7753", status: "All" });
    expect(r).toHaveLength(1);
    expect(r[0].status).toBe("Rejected");
  });
  it("combines status + search", () => {
    const r = filterInvoiceHistory(historyRows, { search: "veterinaria", status: "Draft" });
    expect(r).toHaveLength(1);
    expect(r[0].status).toBe("Draft");
  });
  it("returns empty for no match", () => {
    expect(filterInvoiceHistory(historyRows, { search: "zzz", status: "All" })).toHaveLength(0);
  });
});

describe("paginateHistory", () => {
  it("returns the visible slice and total", () => {
    const { slice, total } = paginateHistory(historyRows, 1, 2);
    expect(slice).toHaveLength(2);
    expect(total).toBe(3);
  });
  it("handles page overflow safely", () => {
    expect(paginateHistory(historyRows, 5, 2).slice).toHaveLength(0);
  });
});
describe("buildAnnulmentHistory (12.5)", () => {
  const target = { consultationId: historyRows[0].consultationId, invoiceId: historyRows[0].invoiceId };
  const original = seedEntries[0];
  const at = new Date("2026-09-01T10:00:00.000Z");

  it("a Draft credit note stays Draft (never promoted to Accepted) and annuls nothing yet (11.9a)", () => {
    const r = buildAnnulmentHistory(target, original, { id: "NC-1", cufe: "", status: "Draft" }, at);
    expect(r.creditNoteEntry.status).toBe("Draft");
    expect(r.annulledOriginal).toBeNull();
  });

  it.each([undefined, "Sent", "Annulled"])("status %s (missing or not Accepted) → original untouched (11.9a)", (status) => {
    const r = buildAnnulmentHistory(target, original, { id: "NC-1", status }, at);
    expect(r.creditNoteEntry.status).not.toBe("Accepted");
    expect(r.annulledOriginal).toBeNull();
  });

  it("only an Accepted credit note annuls the original (11.9a)", () => {
    const r = buildAnnulmentHistory(target, original, { id: "NC-1", status: "Accepted" }, at);
    expect(r.annulledOriginal).toMatchObject({ invoiceId: original.invoiceId, status: "Annulled" });
  });

  it("takes status and cufe from the response", () => {
    const r = buildAnnulmentHistory(target, original, { id: "NC-1", cufe: "CUFE-9", status: "Accepted" }, at);
    expect(r.creditNoteEntry).toMatchObject({ invoiceId: "NC-1", cufe: "CUFE-9", status: "Accepted", consultationId: target.consultationId });
    expect(r.annulledOriginal?.observations).toContain("NC-1");
  });

  it("a Rejected credit note leaves the original untouched", () => {
    const r = buildAnnulmentHistory(target, original, { id: "NC-2", status: "Rejected" }, at);
    expect(r.creditNoteEntry.status).toBe("Rejected");
    expect(r.annulledOriginal).toBeNull();
  });

  it("missing status → Draft; no original entry → nothing to annul", () => {
    const r = buildAnnulmentHistory(target, undefined, { id: "NC-3" }, at);
    expect(r.creditNoteEntry.status).toBe("Draft");
    expect(r.creditNoteEntry.cufe).toBe("");
    expect(r.annulledOriginal).toBeNull();
  });
});

describe("applyAnnulmentToHistory (page.tsx, 11.9a)", () => {
  const original = { ...seedEntries[0], status: "Accepted" as const };
  const target = { consultationId: original.consultationId, invoiceId: original.invoiceId };
  const at = new Date("2026-09-01T10:00:00.000Z");
  const local = (status: string) => buildAnnulmentHistory(target, original, { id: "NC-1", status }, at);

  it("no server rows (older server), NC Draft → the local rule: original untouched, NC appended", () => {
    const { history, creditNoteEntry } = applyAnnulmentToHistory([original], null, local("Draft"));
    expect(history).toEqual([original, creditNoteEntry]);
    expect(creditNoteEntry).toMatchObject({ invoiceId: "NC-1", status: "Draft" });
  });

  it("no server rows, NC Accepted → the local rule annuls the original", () => {
    const { history } = applyAnnulmentToHistory([original], null, local("Accepted"));
    expect(history[0]).toMatchObject({ invoiceId: original.invoiceId, status: "Annulled" });
  });

  it("server rows without annulledOriginal (rolled back / not persisted) → nothing annulled even if the local rule would", () => {
    const { history } = applyAnnulmentToHistory([original], { persisted: false, entry: undefined, annulledOriginal: undefined }, local("Accepted"));
    expect(history[0]).toEqual(original);
    expect(history[1]).toMatchObject({ invoiceId: "NC-1" });
  });

  it("server rows win: its NC row replaces a previous one with the same id, its annulled original replaces the row", () => {
    const serverEntry = { ...local("Accepted").creditNoteEntry, cufe: "SERVER" };
    const serverOriginal = { ...original, status: "Annulled" as const, observations: "servidor" };
    const stale = { ...serverEntry, cufe: "OLD" };
    const { history } = applyAnnulmentToHistory([original, stale], { persisted: true, entry: serverEntry, annulledOriginal: serverOriginal }, local("Draft"));
    expect(history).toEqual([serverOriginal, serverEntry]);
  });
});

describe("annulmentToastMessage (11.9a)", () => {
  it("Accepted → annulled", () => {
    expect(annulmentToastMessage("NC-1", "INV-1", "Accepted")).toBe("Nota crédito NC-1 generada · Factura INV-1 anulada");
  });
  it("Rejected → NOT annulled", () => {
    expect(annulmentToastMessage("NC-1", "INV-1", "Rejected")).toBe("La DIAN rechazó la nota crédito NC-1; la factura INV-1 NO quedó anulada.");
  });
  it("Draft → the invoice stays valid until the DIAN accepts the credit note (never «se marcó anulada»)", () => {
    const msg = annulmentToastMessage("NC-1", "INV-1", "Draft");
    expect(msg).toBe("Nota crédito NC-1 generada con estado Draft; la factura INV-1 sigue vigente hasta que la DIAN acepte la nota crédito.");
    expect(msg).not.toContain("anulada");
  });
});

const snap = { name: "Adam Love", identificationType: "CC" as const, identificationNumber: "9876544331", email: "adam@example.com", phone: "3105550101", paymentMethod: "Efectivo", paidAmount: 1, netConfirmed: false };
const payload = { customer: { identification: "9876544331" }, payments: [{ id: 1, value: 0.1 }, { id: 2, value: 0.2 }, { id: 3, value: 70 }] } as never;
const at0 = new Date("2026-09-01T10:00:00.000Z");

describe("task 11.6 — document kind and target on the built rows", () => {
  const at = new Date("2026-09-01T10:00:00.000Z");
  it("an invoice row is `invoice`, without target and without stampRequested (the store sets it)", () => {
    const e = toInvoiceHistoryEntry(mockSiigoInvoiceResponses[0], "CON-001", at);
    expect(e).toMatchObject({ documentKind: "invoice" });
    expect(e.targetInvoiceId).toBeUndefined();
    expect(e.stampRequested).toBeUndefined();
  });
  it("a full credit note is `credit_note` targeting the annulled invoice; the original keeps its kind", () => {
    const original = { ...seedEntries[0], documentKind: "invoice" as const };
    const r = buildAnnulmentHistory({ consultationId: "C", invoiceId: original.invoiceId }, original, { id: "NC-1", status: "Accepted" }, at);
    expect(r.creditNoteEntry).toMatchObject({ stampRequested: true, documentKind: "credit_note", targetInvoiceId: original.invoiceId });
    expect(r.annulledOriginal).toMatchObject({ documentKind: "invoice" });
    expect(r.annulledOriginal?.targetInvoiceId).toBeUndefined();
  });
  it("a partial credit note without a Siigo invoice id → no target (never the text \"null\")", () => {
    const e = buildPartialCreditNoteEntry({ id: "NC-9" }, { consultationId: "C", provetCreditNoteId: 1, siigoInvoiceId: null }, undefined, at);
    expect(e).toMatchObject({ stampRequested: true, documentKind: "partial_credit_note" });
    expect(e.targetInvoiceId).toBeUndefined();
  });
  it("the schema accepts rows without the T11 fields and rejects an unknown kind", () => {
    expect(invoiceHistoryEntrySchema.safeParse(seedEntries[0]).success).toBe(true);
    expect(invoiceHistoryEntrySchema.safeParse({ ...seedEntries[0], documentKind: "receipt" }).success).toBe(false);
    expect(invoiceHistoryEntrySchema.safeParse({ ...seedEntries[0], dianStatusRaw: "x".repeat(51) }).success).toBe(false);
  });
  it("DIAN text limits count code points like Postgres' char_length (an emoji is one character)", () => {
    expect(DIAN_ERRORS_MAX_CHARS).toBe(STAMP_ERRORS_MAX_CHARS);
    const emojis = "😀".repeat(DIAN_ERRORS_MAX_CHARS); // 4.000 UTF-16 units, 2.000 code points
    expect(invoiceHistoryEntrySchema.safeParse({ ...seedEntries[0], dianErrors: emojis }).success).toBe(true);
    expect(invoiceHistoryEntrySchema.safeParse({ ...seedEntries[0], dianErrors: `${emojis}x` }).success).toBe(false);
    expect(invoiceHistoryEntrySchema.safeParse({ ...seedEntries[0], dianStatusRaw: "😀".repeat(DIAN_STATUS_RAW_MAX_CHARS) }).success).toBe(true);
  });
  it("sanitizeEntryForStore drops an invalid T11 field and keeps the row", () => {
    const r = sanitizeEntryForStore({ ...seedEntries[0], documentKind: "receipt" as never, targetInvoiceId: "  " });
    expect(r).not.toBeNull();
    expect(r?.documentKind).toBeUndefined();
    expect(r?.targetInvoiceId).toBeUndefined();
  });
});

describe("historySnapshotSchema (4.1a)", () => {
  it("accepts an empty object and a valid snapshot; rejects a malformed formSnapshot or a >200 patientName", () => {
    expect(historySnapshotSchema.safeParse({}).success).toBe(true);
    expect(historySnapshotSchema.safeParse({ formSnapshot: snap, patientName: "Bart" }).success).toBe(true);
    expect(historySnapshotSchema.safeParse({ formSnapshot: { ...snap, email: "x" } }).success).toBe(false);
    expect(historySnapshotSchema.safeParse({ patientName: "a".repeat(201) }).success).toBe(false);
  });
});

describe("buildEmissionEntry (4.1b)", () => {
  it("forces paidAmount = Σ payments and identificationNumber = customer.identification", () => {
    const e = buildEmissionEntry(mockSiigoInvoiceResponses[0], "CON-1", at0, payload, { formSnapshot: snap, patientName: "Bart" }, "Efectivo");
    expect(e.formSnapshot?.paidAmount).toBe(70.3);
    expect(e.formSnapshot?.identificationNumber).toBe("9876544331");
    expect(e.formSnapshot?.name).toBe("Adam Love");
    expect(e.paymentMethod).toBe("Efectivo");
    expect(e.patientName).toBe("Bart");
  });
  it('patientName "" or blank → absent; no snapshot → formSnapshot absent', () => {
    expect(buildEmissionEntry(mockSiigoInvoiceResponses[0], "CON-1", at0, payload, { patientName: "" }).patientName).toBeUndefined();
    expect(buildEmissionEntry(mockSiigoInvoiceResponses[0], "CON-1", at0, payload, { patientName: "   " }).patientName).toBeUndefined();
    const e = buildEmissionEntry(mockSiigoInvoiceResponses[0], "CON-1", at0, payload, undefined);
    expect(e.formSnapshot).toBeUndefined();
    expect(e.paymentMethod).toBe("");
  });
});

describe("buildPartialCreditNoteEntry (4.1d)", () => {
  const t = { consultationId: "C9", provetCreditNoteId: "60", siigoInvoiceId: "GUID-50" };
  it("same text as before and copies display fields from the original", () => {
    const orig = { ...seedEntries[0], paymentMethod: "Efectivo", patientName: "Bart", formSnapshot: snap };
    const e = buildPartialCreditNoteEntry({ id: "NC-7", cufe: "CU", status: "Accepted" }, t, orig, at0);
    expect(e).toEqual({
      invoiceId: "NC-7", cufe: "CU", status: "Accepted", consultationId: "C9", paymentMethod: "Efectivo",
      observations: "Nota crédito parcial (NC Provet #60) sobre GUID-50", emittedAt: at0, patientName: "Bart", formSnapshot: snap,
      stampRequested: true, documentKind: "partial_credit_note", targetInvoiceId: "GUID-50",
    });
  });
  it("no original / no status → empty payment method, Draft", () => {
    const e = buildPartialCreditNoteEntry({ id: "NC-8" }, t, undefined, at0);
    expect(e).toMatchObject({ status: "Draft", cufe: "", paymentMethod: "" });
  });
});

describe("sanitizeEntryForStore (4.1e)", () => {
  it("a valid row passes unchanged", () => {
    expect(sanitizeEntryForStore(seedEntries[0])).toEqual(seedEntries[0]);
  });
  it("an invalid snapshot is dropped but the row survives", () => {
    const bad = { ...mk(0, "CON-1"), patientName: "Bart", formSnapshot: { ...snap, email: "nope" } } as InvoiceHistoryEntry;
    const r = sanitizeEntryForStore(bad);
    expect(r).not.toBeNull();
    expect(r?.formSnapshot).toBeUndefined();
    expect(r?.patientName).toBe("Bart");
    expect(invoiceHistoryEntrySchema.safeParse(r).success).toBe(true);
  });
  it("an empty patientName is dropped; an invalid required field → null", () => {
    expect(sanitizeEntryForStore({ ...mk(0, "CON-1"), patientName: "" })?.patientName).toBeUndefined();
    expect(sanitizeEntryForStore({ ...mk(0, "CON-1"), consultationId: "" })).toBeNull();
  });
});

describe("parseHistoryResult (4.5)", () => {
  const wire = { ...seedEntries[0], emittedAt: seedEntries[0].emittedAt.toISOString() };
  it("a response without `history` (older server) → null, the caller builds the row", () => {
    expect(parseHistoryResult({ id: "x" })).toBeNull();
    expect(parseHistoryResult(null)).toBeNull();
    expect(parseHistoryResult("x")).toBeNull();
  });
  it("persisted: true with its entry → entry parsed, date revived", () => {
    const r = parseHistoryResult({ id: "x", history: { persisted: true, entry: wire } });
    expect(r?.persisted).toBe(true);
    expect(r?.entry).toEqual(seedEntries[0]);
    expect(r?.annulledOriginal).toBeUndefined();
  });
  it("persisted: false keeps the entry the server would have written", () => {
    const r = parseHistoryResult({ history: { persisted: false, entry: wire } });
    expect(r?.persisted).toBe(false);
    expect(r?.entry?.invoiceId).toBe(seedEntries[0].invoiceId);
  });
  it("annulledOriginal: null → undefined; a row present is parsed", () => {
    expect(parseHistoryResult({ history: { persisted: true, entry: wire, annulledOriginal: null } })?.annulledOriginal).toBeUndefined();
    expect(parseHistoryResult({ history: { persisted: true, entry: wire, annulledOriginal: { ...wire, status: "Annulled" } } })?.annulledOriginal?.status).toBe("Annulled");
  });
  it("an invalid entry is dropped but `persisted` survives; a malformed block → null", () => {
    const r = parseHistoryResult({ history: { persisted: false, entry: { ...wire, consultationId: "" } } });
    expect(r).toEqual({ persisted: false, entry: undefined, annulledOriginal: undefined });
    expect(parseHistoryResult({ history: { entry: wire } })).toBeNull();
    expect(parseHistoryResult({ history: "x" })).toBeNull();
  });
});

describe("historyNotPersistedMessage (4.5)", () => {
  it("names the document and tells staff not to emit it again", () => {
    const m = historyNotPersistedMessage("Factura 1234");
    expect(m).toContain("Factura 1234");
    expect(m).toContain("NO la vuelva a emitir");
    expect(m).toContain("Reparar historial");
  });
});
