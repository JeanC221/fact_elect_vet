import { describe, it, expect } from "vitest";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema, type ProvetInvoiceRaw, type ProvetInvoiceRowRaw } from "@/schemas/provetApi";
import {
  buildCreditNoteQueue,
  businessDaysElapsed,
  type CreditNoteQueueInput,
} from "@/mappers/creditNoteQueue";

const B = "https://provet.example/api/0.1";
const inv = (over: Record<string, unknown>): ProvetInvoiceRaw => provetInvoiceRawSchema.parse({ status: 3, credit_note: false, countersale: false, ...over });
const row = (over: Record<string, unknown>): ProvetInvoiceRowRaw => provetInvoiceRowRawSchema.parse({ name: "Ítem", quantity: 1, ...over });

const ORIGINAL = inv({ id: 50, url: `${B}/invoice/50/`, consultation: `${B}/consultation/7/`, total_with_vat: 300 });
const ROWS = [
  row({ url: `${B}/invoicerow/501/`, invoice: `${B}/invoice/50/`, item: `${B}/item/11/`, sum_total: 100 }),
  row({ url: `${B}/invoicerow/502/`, invoice: `${B}/invoice/50/`, item: `${B}/item/12/`, quantity: 2, sum_total: 200 }),
];
const NC_DATE = "2026-09-18T15:00:00Z"; // Friday, 10:00 in Bogotá
const nc = (total: number, over: Record<string, unknown> = {}) =>
  inv({ id: 60, url: `${B}/invoice/60/`, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", consultation: null, original_consultation: `${B}/consultation/7/`, total_with_vat: total, invoice_date: NC_DATE, ...over });
const ncRow = (id: number, credited: number | null, sum: number, qty = -1) =>
  row({ url: `${B}/invoicerow/${id}/`, invoice: `${B}/invoice/60/`, item: `${B}/item/99/`, quantity: qty, sum_total: sum, ...(credited ? { credited_invoicerow: `${B}/invoicerow/${credited}/` } : {}) });

const PARTIAL_ROWS = [...ROWS, ncRow(601, 501, -100)];
const FULL_ROWS = [...ROWS, ncRow(601, 501, -100), ncRow(602, 502, -200, -2)];

function input(over: Partial<CreditNoteQueueInput> = {}): CreditNoteQueueInput {
  return {
    invoices: [ORIGINAL, nc(-100)],
    rows: PARTIAL_ROWS,
    invoiceClaims: [{ consultationId: "7", status: "emitted", invoiceId: "GUID-50" }],
    creditNoteClaims: [],
    now: new Date("2026-09-22T17:00:00Z"), // Tuesday
    windowStart: new Date("2026-08-23T00:00:00Z"),
    alertBusinessDays: 3,
    ...over,
  };
}
const only = (i: CreditNoteQueueInput) => {
  const q = buildCreditNoteQueue(i);
  expect(q).toHaveLength(1);
  return q[0];
};

describe("buildCreditNoteQueue — states", () => {
  it("emitted invoice + valid partial credit note → ready, carrying what the drawer needs", () => {
    const item = only(input());
    expect(item).toMatchObject({ provetCreditNoteId: "60", consultationId: "7", state: "ready", siigoInvoiceId: "GUID-50", totalCents: 10000, suggestedReason: 1 });
    expect(item.lines).toHaveLength(1);
  });

  it("a RESOLVED claim removes it from the queue — it is done", () => {
    const q = buildCreditNoteQueue(input({ creditNoteClaims: [{ provetCreditNoteId: "60", status: "resolved", lastError: null }] }));
    expect(q).toEqual([]);
  });

  it("pending claim → in_progress; unknown claim → unknown with its error", () => {
    expect(only(input({ creditNoteClaims: [{ provetCreditNoteId: "60", status: "pending", lastError: null }] })).state).toBe("in_progress");
    const u = only(input({ creditNoteClaims: [{ provetCreditNoteId: "60", status: "unknown", lastError: "timeout Siigo" }] }));
    expect(u.state).toBe("unknown");
    expect(u.message).toMatch(/timeout Siigo/);
    // M-28: recepción no ve el panel; se le manda a administración.
    expect(u.message).toMatch(/avise a administración \(Ajustes → Emisiones bloqueadas\)/);
    expect(u.message).not.toMatch(/resuélvalo en Emisiones Bloqueadas/);
  });

  it("M-28 — in_progress also points to administración, not to a panel recepción cannot open", () => {
    const m = only(input({ creditNoteClaims: [{ provetCreditNoteId: "60", status: "pending", lastError: null }] })).message;
    expect(m).toMatch(/avise a administración \(Ajustes → Emisiones bloqueadas\)/);
    expect(m).not.toMatch(/revise el panel/);
  });

  it("task 4.10 — a REJECTED claim stays in the queue as `rejected` with the DIAN reason, never `ready`", () => {
    const reason = "La DIAN rechazó la nota crédito NC-S-1 sobre la factura GUID-50: no acredita nada. Corríjala y reenvíela en Siigo Nube.";
    const item = only(input({ creditNoteClaims: [{ provetCreditNoteId: "60", status: "rejected", lastError: reason }] }));
    expect(item.state).toBe("rejected");
    expect(item.message).toBe(reason);
    expect(item.lines).toEqual([]);
    const bare = only(input({ creditNoteClaims: [{ provetCreditNoteId: "60", status: "rejected", lastError: null }] }));
    expect(bare.message).toMatch(/La DIAN rechazó la nota crédito\. Corríjala y reenvíela en Siigo Nube/);
  });

  it("task 4.10 — an `unknown` pinned to a Siigo document says it exists and is not to be released", () => {
    const item = only(input({ creditNoteClaims: [{ provetCreditNoteId: "60", status: "unknown", lastError: "Siigo no confirmó…", siigoCreditNoteId: "NC-S-1" }] }));
    expect(item.state).toBe("unknown");
    expect(item.message).toMatch(/^Siigo no confirmó….*No se desbloquea desde Emisiones Bloqueadas: el documento existe en Siigo\.$/);
    expect(item.message).not.toMatch(/resuélvalo en Emisiones Bloqueadas/);
  });

    it("precondition: no invoice emitted by the app yet → needs_invoice ('facture primero la consulta'), not an error", () => {
    const item = only(input({ invoiceClaims: [] }));
    expect(item.state).toBe("needs_invoice");
    expect(item.message).toBe("Facture primero la consulta #7.");
    expect(item.siigoInvoiceId).toBeNull();
  });

  describe("NC1 — outside_app (invoice made by hand before the app's start)", () => {
    const START = new Date("2026-09-10T00:00:00Z");
    const before = inv({ ...ORIGINAL, invoice_date: "2026-09-05T10:00:00-05:00" });
    const after = inv({ ...ORIGINAL, invoice_date: "2026-09-12T10:00:00-05:00" });
    const run = (o: Partial<CreditNoteQueueInput>) => only(input({ invoiceClaims: [], ...o }));

    it("no claim + finalized invoice before the start → outside_app, overdue notice kept", () => {
      const item = run({ invoices: [before, nc(-100)], billingStart: START });
      expect(item.state).toBe("outside_app");
      expect(item.message).toBe("La factura de la consulta #7 es anterior al inicio de la app (se facturó en Siigo Nube). Haga la nota crédito allí.");
      expect(item.siigoInvoiceId).toBeNull();
      expect(item.lines).toEqual([]);
      expect(item.alert).toBe("pending");
      expect(run({ invoices: [before, nc(-100)], billingStart: START, now: new Date("2026-09-30T17:00:00Z") }).alert).toBe("overdue");
    });
    it("after the start, unreadable date, null/absent start → needs_invoice as today", () => {
      expect(run({ invoices: [after, nc(-100)], billingStart: START }).state).toBe("needs_invoice");
      expect(run({ invoices: [inv({ ...ORIGINAL, invoice_date: "2026-09-05" }), nc(-100)], billingStart: START }).state).toBe("needs_invoice");
      expect(run({ invoices: [before, nc(-100)], billingStart: null }).state).toBe("needs_invoice");
      expect(run({ invoices: [before, nc(-100)] }).state).toBe("needs_invoice");
    });
    it("with an invoice_claims row → as today, even if Provet's date is before the start", () => {
      const claimed = { invoiceClaims: [{ consultationId: "7", status: "emitted", invoiceId: "GUID-50" }] };
      expect(run({ invoices: [before, nc(-100)], billingStart: START, ...claimed }).state).toBe("ready");
    });
  });

  it("§8.2: FULL reversal and no invoice emitted → excluded (no sale, nothing to emit)", () => {
    expect(buildCreditNoteQueue(input({ invoiceClaims: [], invoices: [ORIGINAL, nc(-300)], rows: FULL_ROWS }))).toEqual([]);
  });

  it("FULL reversal AFTER the invoice was emitted → full_reversal, routed to Anular (C-10) — never emitted from here", () => {
    const item = only(input({ invoices: [ORIGINAL, nc(-300)], rows: FULL_ROWS }));
    expect(item.state).toBe("full_reversal");
    expect(item.message).toBe("Anule la factura desde el historial.");
    expect(item.lines).toEqual([]);
  });

  it("invoice annulled by C-10 → excluded (the whole invoice is already reversed)", () => {
    expect(buildCreditNoteQueue(input({ invoiceClaims: [{ consultationId: "7", status: "annulled", invoiceId: "NC-X" }] }))).toEqual([]);
  });

  it.each(["pending", "unknown", "annulling"])("invoice claim '%s' → invoice_blocked", (status) => {
    expect(only(input({ invoiceClaims: [{ consultationId: "7", status, invoiceId: null }] })).state).toBe("invoice_blocked");
  });

  it("an invalid credit note is shown as invalid with the guard's own message", () => {
    const item = only(input({ rows: [...ROWS, ncRow(601, null, -100)] }));
    expect(item.state).toBe("invalid");
    expect(item.message).toMatch(/credited_invoicerow/);
  });

  it("pre-app history: never billed by the app AND older than the sync window → excluded", () => {
    expect(buildCreditNoteQueue(input({ invoiceClaims: [], invoices: [ORIGINAL, nc(-100, { invoice_date: "2025-01-10T12:00:00Z" })] }))).toEqual([]);
  });

  it("pre-app history filter never hides a credit note whose invoice the app DID emit, however old", () => {
    expect(only(input({ invoices: [ORIGINAL, nc(-100, { invoice_date: "2025-01-10T12:00:00Z" })] })).state).toBe("ready");
  });

  it("ordinary invoices and credit notes without original_consultation are ignored", () => {
    const orphan = nc(-10, { id: 70, url: `${B}/invoice/70/`, original_consultation: null });
    expect(buildCreditNoteQueue(input({ invoices: [ORIGINAL, orphan] }))).toEqual([]);
  });
});

describe("buildCreditNoteQueue — expiry alert (non-negotiable, prompt §8.3)", () => {
  it("visible from day 0 as 'pending'", () => {
    const item = only(input({ now: new Date("2026-09-18T20:00:00Z") }));
    expect(item.alert).toBe("pending");
    expect(item.businessDaysPending).toBe(0);
  });

  it("Friday → Tuesday = 2 business days (weekend not counted) → still pending", () => {
    const item = only(input());
    expect(item.businessDaysPending).toBe(2);
    expect(item.alert).toBe("pending");
  });

  it("Friday → Wednesday = 3 business days → overdue", () => {
    const item = only(input({ now: new Date("2026-09-23T17:00:00Z") }));
    expect(item.businessDaysPending).toBe(3);
    expect(item.alert).toBe("overdue");
  });

  it("the threshold is configurable", () => {
    expect(only(input({ alertBusinessDays: 1 })).alert).toBe("overdue");
  });

  it("unknown date → overdue (fail-loud: an alert that cannot be computed is shown, never hidden)", () => {
    const item = only(input({ invoices: [ORIGINAL, nc(-100, { invoice_date: null })] }));
    expect(item.businessDaysPending).toBeNull();
    expect(item.alert).toBe("overdue");
  });

  it("falls back to `created`, then `modified`, when invoice_date is absent", () => {
    const item = only(input({ invoices: [ORIGINAL, nc(-100, { invoice_date: undefined, created: "2026-09-21T15:00:00Z" })] }));
    expect(item.detectedAt).toBe("2026-09-21T15:00:00Z");
    expect(item.businessDaysPending).toBe(1);
  });

  it("alerts apply to every unresolved state, not only 'ready'", () => {
    expect(only(input({ invoiceClaims: [], now: new Date("2026-09-25T17:00:00Z") })).alert).toBe("overdue");
  });

  it("overdue items sort first, then oldest first", () => {
    const young = nc(-100, { id: 61, url: `${B}/invoice/61/`, invoice_date: "2026-09-22T15:00:00Z" });
    const youngRow = row({ url: `${B}/invoicerow/611/`, invoice: `${B}/invoice/61/`, quantity: -1, sum_total: -50, credited_invoicerow: `${B}/invoicerow/502/` });
    const q = buildCreditNoteQueue(input({
      invoices: [ORIGINAL, inv({ ...young, total_with_vat: -50 }), nc(-100)],
      rows: [...PARTIAL_ROWS, youngRow],
      now: new Date("2026-09-23T17:00:00Z"),
    }));
    expect(q.map((i) => i.provetCreditNoteId)).toEqual(["60", "61"]);
    expect(q.map((i) => i.alert)).toEqual(["overdue", "pending"]);
  });
});

describe("businessDaysElapsed (Bogotá calendar, Mon–Fri)", () => {
  it("counts weekdays strictly after the start day up to and including today", () => {
    expect(businessDaysElapsed(new Date("2026-09-18T15:00:00Z"), new Date("2026-09-18T23:00:00Z"))).toBe(0);
    expect(businessDaysElapsed(new Date("2026-09-18T15:00:00Z"), new Date("2026-09-21T15:00:00Z"))).toBe(1);
    expect(businessDaysElapsed(new Date("2026-09-18T15:00:00Z"), new Date("2026-09-25T15:00:00Z"))).toBe(5);
  });

  it("uses the Bogotá day, not UTC: 23:00 COT Friday is still Friday", () => {
    // 2026-09-19T04:00Z is Friday 23:00 in Bogotá.
    expect(businessDaysElapsed(new Date("2026-09-19T04:00:00Z"), new Date("2026-09-21T15:00:00Z"))).toBe(1);
    // 2026-09-21T03:00Z is Sunday 22:00 in Bogotá but already Monday in UTC:
    // no business day has passed yet in Bogotá.
    expect(businessDaysElapsed(new Date("2026-09-18T15:00:00Z"), new Date("2026-09-21T03:00:00Z"))).toBe(0);
  });

  it("a date in the future counts as 0, never negative", () => {
    expect(businessDaysElapsed(new Date("2026-10-01T00:00:00Z"), new Date("2026-09-22T00:00:00Z"))).toBe(0);
  });
});
