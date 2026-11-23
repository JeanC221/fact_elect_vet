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

const KEY = "10000000050";
const ORIGINAL = inv({ id: 50, url: `${B}/invoice/50/`, consultation: `${B}/consultation/7/`, invoice_number: KEY, total_with_vat: 300 });
const ROWS = [
  row({ url: `${B}/invoicerow/501/`, invoice: `${B}/invoice/50/`, item: `${B}/item/11/`, sum_total: 100 }),
  row({ url: `${B}/invoicerow/502/`, invoice: `${B}/invoice/50/`, item: `${B}/item/12/`, quantity: 2, sum_total: 200 }),
];
const NC_DATE = "2026-09-18T15:00:00Z"; // Friday, 10:00 in Bogotá
const nc = (total: number, over: Record<string, unknown> = {}) =>
  inv({ id: 60, url: `${B}/invoice/60/`, credit_note: true, credit_note_original_invoice: `${B}/invoice/50/`, consultation: null, original_consultation: `${B}/consultation/7/`, total_with_vat: total, invoice_date: NC_DATE, ...over });
const ncRow = (id: number, credited: number | null, sum: number, qty = -1) =>
  row({ url: `${B}/invoicerow/${id}/`, invoice: `${B}/invoice/60/`, item: `${B}/item/99/`, quantity: qty, sum_total: sum, ...(credited ? { credited_invoicerow: `${B}/invoicerow/${credited}/` } : {}) });

const PARTIAL_ROWS = [...ROWS, ncRow(601, 501, -100)];
const FULL_ROWS = [...ROWS, ncRow(601, 501, -100), ncRow(602, 502, -200, -2)];

function input(over: Partial<CreditNoteQueueInput> = {}): CreditNoteQueueInput {
  return {
    invoices: [ORIGINAL, nc(-100)],
    rows: PARTIAL_ROWS,
    invoiceClaims: [{ consultationId: KEY, status: "emitted", invoiceId: "GUID-50" }],
    creditNoteClaims: [],
    now: new Date("2026-09-22T17:00:00Z"), // Tuesday
    windowStart: new Date("2026-08-23T00:00:00Z"),
    alertBusinessDays: 3,
    invoicePaymentModes: new Map([["GUID-50", "contado"]]),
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
    // UX5 (N-03): el error crudo de Siigo no llega a recepción.
    expect(u.message).not.toMatch(/timeout Siigo/);
    // M-28: recepción no ve el panel; se le manda a administración, con la ruta real (G-04).
    expect(u.message).toMatch(/avise a Administración \(Ajustes → Herramientas → Emisiones bloqueadas\)/);
    expect(u.message).not.toMatch(/Emisiones Bloqueadas|área que corresponde/);
  });

  it("M-28 — in_progress also points to administración, not to a panel recepción cannot open", () => {
    const m = only(input({ creditNoteClaims: [{ provetCreditNoteId: "60", status: "pending", lastError: null }] })).message;
    expect(m).toMatch(/avise a Administración \(Ajustes → Herramientas → Emisiones bloqueadas\)/);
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
    // UX5 (G-05, N-03): sin el id de Siigo ni el error crudo; «Emisiones bloqueadas» siempre en minúscula.
    expect(item.message).toMatch(/No se desbloquea desde Emisiones bloqueadas: el documento existe en Siigo\./);
    expect(item.message).not.toMatch(/NC-S-1|Siigo no confirmó…|Emisiones Bloqueadas/);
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
      const claimed = { invoiceClaims: [{ consultationId: KEY, status: "emitted", invoiceId: "GUID-50" }] };
      expect(run({ invoices: [before, nc(-100)], billingStart: START, ...claimed }).state).toBe("ready");
    });
  });

  describe("#2 — «Ya la hice en Siigo»: una marca solo saca filas outside_app", () => {
    const START = new Date("2026-09-10T00:00:00Z");
    const before = inv({ ...ORIGINAL, invoice_date: "2026-09-05T10:00:00-05:00" });
    const base = { invoiceClaims: [], billingStart: START };
    it("outside_app marcada → sigue en la respuesta con outsideMarked (para poder deshacer); sin marca o con otra marca → sin la bandera", () => {
      const marked = only(input({ ...base, invoices: [before, nc(-100)], outsideMarkedIds: ["60"] }));
      expect(marked).toMatchObject({ state: "outside_app", outsideMarked: true });
      expect(only(input({ ...base, invoices: [before, nc(-100)], outsideMarkedIds: ["61"] })).outsideMarked).toBeUndefined();
      expect(only(input({ ...base, invoices: [before, nc(-100)] })).outsideMarked).toBeUndefined();
    });
    it("una marca nunca toca una fila que la app sí puede emitir ni una que espera la factura", () => {
      expect(only(input({ outsideMarkedIds: ["60"] }))).toMatchObject({ state: "ready" });
      expect(only(input({ outsideMarkedIds: ["60"] })).outsideMarked).toBeUndefined();
      expect(only(input({ invoiceClaims: [], outsideMarkedIds: ["60"] })).outsideMarked).toBeUndefined();
    });
    it("las marcadas van al final, aunque estén vencidas", () => {
      const nc2 = inv({ ...nc(-100), id: 61, url: `${B}/invoice/61/`, invoice_date: "2026-09-21T15:00:00Z" });
      const q = buildCreditNoteQueue(input({ ...base, invoices: [before, nc(-100), nc2], rows: [...PARTIAL_ROWS, row({ url: `${B}/invoicerow/611/`, invoice: `${B}/invoice/61/`, item: `${B}/item/99/`, quantity: -1, sum_total: -100, credited_invoicerow: `${B}/invoicerow/501/` })], outsideMarkedIds: ["60"], billingStart: new Date("2026-09-10T00:00:00Z") }));
      expect(q.map((i) => [i.provetCreditNoteId, Boolean(i.outsideMarked)])).toEqual([["61", false], ["60", true]]);
    });
  });

  describe("NP2 — el modo guardado de la factura decide si la marca cierra la fila", () => {
    const marked = { outsideMarkedIds: ["60"] };
    const credito = { invoicePaymentModes: new Map<string, unknown>([["GUID-50", "credito"]]) };
    const full = { invoices: [ORIGINAL, nc(-300)], rows: FULL_ROWS };
    it("crédito/ready y crédito/full_reversal marcadas → outsideMarked, con el modo en la fila", () => {
      expect(only(input({ ...credito, ...marked }))).toMatchObject({ state: "ready", invoicePaymentMode: "credito", outsideMarked: true });
      expect(only(input({ ...credito, ...marked, ...full }))).toMatchObject({ state: "full_reversal", invoicePaymentMode: "credito", outsideMarked: true });
    });
    it("crédito sin marca → sigue pendiente", () => {
      expect(only(input(credito)).outsideMarked).toBeUndefined();
    });
    it("contado/ready y contado/full_reversal marcadas → la marca se ignora", () => {
      expect(only(input(marked))).toMatchObject({ state: "ready", invoicePaymentMode: "contado" });
      expect(only(input(marked)).outsideMarked).toBeUndefined();
      expect(only(input({ ...marked, ...full })).outsideMarked).toBeUndefined();
    });
    it("modo NULL, fuera del enum o sin fila en invoices → «unknown» y la marca cierra (decisión 2)", () => {
      for (const modes of [new Map([["GUID-50", null]]), new Map([["GUID-50", "CONTADO"]]), new Map<string, unknown>()]) {
        expect(only(input({ invoicePaymentModes: modes, ...marked }))).toMatchObject({ invoicePaymentMode: "unknown", outsideMarked: true });
      }
    });
    it("una reclamación emitida sin invoice_id → «unknown», nunca contado", () => {
      const claim = { invoiceClaims: [{ consultationId: KEY, status: "emitted", invoiceId: null }] };
      expect(only(input(claim)).invoicePaymentMode).toBe("unknown");
    });
    it("estados donde el modo no aplica → invoicePaymentMode null y la marca se ignora", () => {
      const pending = only(input({ ...credito, ...marked, creditNoteClaims: [{ provetCreditNoteId: "60", status: "pending", lastError: null }] }));
      expect(pending).toMatchObject({ state: "in_progress", invoicePaymentMode: null });
      expect(pending.outsideMarked).toBeUndefined();
      expect(only(input({ ...credito, ...marked, invoiceClaims: [] }))).toMatchObject({ state: "needs_invoice", invoicePaymentMode: null });
    });
  });

  it("#5 — la fecha de la factura original viaja en la fila (instante ISO) o es null si Provet no la da legible", () => {
    const dated = inv({ ...ORIGINAL, invoice_date: "2026-09-05T10:00:00-05:00" });
    expect(only(input({ invoices: [dated, nc(-100)] })).originalDate).toBe("2026-09-05T15:00:00.000Z");
    expect(only(input()).originalDate).toBeNull();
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
    expect(buildCreditNoteQueue(input({ invoiceClaims: [{ consultationId: KEY, status: "annulled", invoiceId: "NC-X" }] }))).toEqual([]);
  });

  it.each([["pending", "en emisión"], ["unknown", "sin confirmar"], ["annulling", "en anulación"]])("UX5 (N-03): invoice claim '%s' reads «%s», not the enum", (status, words) => {
    const m = only(input({ invoiceClaims: [{ consultationId: KEY, status, invoiceId: null }] })).message;
    expect(m).toContain(`está ${words}.`);
    expect(m).not.toContain(`«${status}»`);
  });

  it.each(["pending", "unknown", "annulling"])("invoice claim '%s' → invoice_blocked", (status) => {
    expect(only(input({ invoiceClaims: [{ consultationId: KEY, status, invoiceId: null }] })).state).toBe("invoice_blocked");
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
    // V8.3: «however old» = after the app start (production refuses to emit an invoice before it).
    const billingStart = new Date("2024-12-01T00:00:00Z");
    expect(only(input({ billingStart, invoices: [ORIGINAL, nc(-100, { invoice_date: "2025-01-10T12:00:00Z" })] })).state).toBe("ready");
  });

  it("ordinary invoices are not queue items", () => {
    expect(buildCreditNoteQueue(input({ invoices: [ORIGINAL] }))).toEqual([]);
  });
});

describe("V8.3 — the NC is linked to its original by credit_note_original_invoice, not original_consultation", () => {
  const SALE_KEY = "10000000051";
  const SALE = inv({ id: 51, url: `${B}/invoice/51/`, consultation: null, countersale: true, invoice_number: SALE_KEY, total_with_vat: 40 });
  const saleNc = (over: Record<string, unknown> = {}) =>
    nc(-40, { id: 70, url: `${B}/invoice/70/`, original_consultation: null, credit_note_original_invoice: `${B}/invoice/51/`, ...over });

  it("the invoice claim is matched by the ORIGINAL's invoice number (the key since V2.3), never by consultation id", () => {
    const byConsultationId = only(input({ invoiceClaims: [{ consultationId: "7", status: "emitted", invoiceId: "GUID-50" }] }));
    expect(byConsultationId.state).toBe("needs_invoice");
    const item = only(input());
    expect(item).toMatchObject({ state: "ready", documentKey: KEY, originKind: "consultation", consultationId: "7" });
  });

  it("a consultation NC whose original_consultation disagrees is still joined by its URL link", () => {
    const item = only(input({ invoices: [ORIGINAL, nc(-100, { original_consultation: `${B}/consultation/8/` })] }));
    expect(item.documentKey).toBe(KEY);
  });

  it("a counter-sale NC (no original_consultation) is NOT dropped: it is listed, classified as counter_sale", () => {
    const item = only(input({ invoices: [SALE, saleNc()], invoiceClaims: [{ consultationId: SALE_KEY, status: "emitted", invoiceId: "GUID-51" }] }));
    expect(item).toMatchObject({ provetCreditNoteId: "70", documentKey: SALE_KEY, originKind: "counter_sale", consultationId: null });
  });

  describe("V8.4 — lines and full reversal per invoice, so a counter sale's NC is analysed like a consultation's", () => {
    const SALE_ROWS = [
      row({ url: `${B}/invoicerow/511/`, invoice: `${B}/invoice/51/`, item: `${B}/item/11/`, sum_total: 25 }),
      row({ url: `${B}/invoicerow/512/`, invoice: `${B}/invoice/51/`, item: `${B}/item/12/`, sum_total: 15 }),
    ];
    const saleNcRow = (id: number, credited: number, sum: number) =>
      row({ url: `${B}/invoicerow/${id}/`, invoice: `${B}/invoice/70/`, item: `${B}/item/99/`, quantity: -1, sum_total: sum, credited_invoicerow: `${B}/invoicerow/${credited}/` });
    const claim = [{ consultationId: SALE_KEY, status: "emitted", invoiceId: "GUID-51" }];

    it("emitted sale + partial NC (H-17: 1 row, credited_invoicerow) → ready, with the credited line", () => {
      const item = only(input({ invoices: [SALE, saleNc({ total_with_vat: -25 })], rows: [...SALE_ROWS, saleNcRow(701, 511, -25)], invoiceClaims: claim }));
      expect(item).toMatchObject({ state: "ready", originKind: "counter_sale", documentKey: SALE_KEY, consultationId: null, siigoInvoiceId: "GUID-51", totalCents: 2500 });
      expect(item.lines).toEqual([expect.objectContaining({ creditedRowId: "511", itemCode: "11", lineTotal: 25 })]);
    });

    it("§8.2 per invoice: a full reversal of a sale the app never invoiced is not a queue item", () => {
      const rows = [...SALE_ROWS, saleNcRow(701, 511, -25), saleNcRow(702, 512, -15)];
      expect(buildCreditNoteQueue(input({ invoices: [SALE, saleNc()], rows, invoiceClaims: [] }))).toEqual([]);
      expect(only(input({ invoices: [SALE, saleNc()], rows, invoiceClaims: claim })).state).toBe("full_reversal");
    });

    it("the sum of two partial NC of the same sale reaches its total → §8.2, not a queue item", () => {
      const second = saleNc({ id: 72, url: `${B}/invoice/72/`, total_with_vat: -15 });
      const rows = [...SALE_ROWS, saleNcRow(701, 511, -25), row({ url: `${B}/invoicerow/721/`, invoice: `${B}/invoice/72/`, quantity: -1, sum_total: -15, credited_invoicerow: `${B}/invoicerow/512/` })];
      expect(buildCreditNoteQueue(input({ invoices: [SALE, saleNc({ total_with_vat: -25 }), second], rows, invoiceClaims: [] }))).toEqual([]);
    });

    it("a sale NC crediting a row of ANOTHER invoice stays invalid, loudly (H-17: the URL target was not verified)", () => {
      const item = only(input({ invoices: [SALE, saleNc({ total_with_vat: -100 })], rows: [...SALE_ROWS, ...ROWS, saleNcRow(701, 501, -100)], invoiceClaims: claim }));
      expect(item).toMatchObject({ state: "invalid", originKind: "counter_sale", lines: [] });
      expect(item.message).toMatch(/fila 501.*factura #51/);
    });
  });

  it("an annulled claim on the sale's number excludes its NC, as for a consultation", () => {
    expect(buildCreditNoteQueue(input({ invoices: [SALE, saleNc()], invoiceClaims: [{ consultationId: SALE_KEY, status: "annulled", invoiceId: "NC-X" }] }))).toEqual([]);
  });

  it("an original that was not read is shown as invalid (never dropped, never guessed)", () => {
    const item = only(input({ invoices: [saleNc()] }));
    expect(item).toMatchObject({ state: "invalid", documentKey: null, originKind: null, consultationId: null, siigoInvoiceId: null });
    expect(item.message).toMatch(/#51/);
  });

  it("an NC whose original is another NC (Q7: manual, outside the app) is not a queue item", () => {
    const first = saleNc();
    const second = nc(40, { id: 71, url: `${B}/invoice/71/`, original_consultation: null, credit_note_original_invoice: `${B}/invoice/70/` });
    const q = buildCreditNoteQueue(input({ invoices: [SALE, first, second], invoiceClaims: [] }));
    expect(q.map((i) => i.provetCreditNoteId)).toEqual(["70"]);
  });

  it("an NC older than the window and the app start is pre-app history even if its original was not read", () => {
    const billingStart = new Date("2026-08-01T00:00:00Z");
    expect(buildCreditNoteQueue(input({ billingStart, invoices: [saleNc({ invoice_date: "2026-07-01T12:00:00Z" })] }))).toEqual([]);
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

describe("creditNoteNumber: el número visible de la devolución en Provet", () => {
  const items = (note: ProvetInvoiceRaw) => buildCreditNoteQueue(input({ invoices: [ORIGINAL, note] }));
  it("es invoice_number de la NOTA (no su id ni el de la factura original)", () => {
    const [item] = items(nc(-100, { invoice_number: "11240000134" }));
    expect(item.provetCreditNoteId).toBe("60");
    expect(item.creditNoteNumber).toBe("11240000134");
  });
  it("con prefijo: «prefijo-número»", () => {
    expect(items(nc(-100, { invoice_number: "134", invoice_prefix: "NC" }))[0].creditNoteNumber).toBe("NC-134");
  });
  it("sin número (borrador) ⇒ null; nunca cae al id", () => {
    expect(items(nc(-100, { invoice_number: null }))[0].creditNoteNumber).toBeNull();
  });
});

