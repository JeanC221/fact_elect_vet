import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema, type ProvetInvoiceRaw } from "@/schemas/provetApi";

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query: queryMock }) }));
vi.mock("@/services/provetAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetAuth")>("@/services/provetAuth");
  return { ...actual, getProvetAccessToken: vi.fn() };
});
vi.mock("@/services/creditNoteClaims", async () => {
  const actual = await vi.importActual<typeof import("@/services/creditNoteClaims")>("@/services/creditNoteClaims");
  return { ...actual, listCreditNoteClaims: vi.fn() };
});

vi.mock("@/services/creditNoteOutsideMarks", () => ({ listOutsideMarkedIds: vi.fn() }));
vi.mock("@/services/invoicePaymentModes", async () => {
  const actual = await vi.importActual<typeof import("@/services/invoicePaymentModes")>("@/services/invoicePaymentModes");
  return { ...actual, readInvoicePaymentModes: vi.fn(), readCurrentInvoicePaymentMode: vi.fn() };
});
vi.mock("@/services/billingStartStore", async () => {
  const actual = await vi.importActual<typeof import("@/services/billingStartStore")>("@/services/billingStartStore");
  return { ...actual, readBillingStart: vi.fn() };
});

import { GET } from "./route";
import { readBillingStart, BillingStartStoreError } from "@/services/billingStartStore";
import { alertBusinessDays } from "@/mappers/creditNoteQueue";
import { getProvetAccessToken } from "@/services/provetAuth";
import { listCreditNoteClaims } from "@/services/creditNoteClaims";
import { listOutsideMarkedIds } from "@/services/creditNoteOutsideMarks";
import { readInvoicePaymentModes, readCurrentInvoicePaymentMode, InvoicePaymentModesUnavailableError } from "@/services/invoicePaymentModes";
import { creditNoteQueueCache } from "@/services/creditNoteQueueCache";
import { TEST_JWT_SECRET, EMPLOYEE_SESSION, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

const B = "https://provet.example/api/0.1";
const KEY = "10000000050";
const ORIGINAL = provetInvoiceRawSchema.parse({ id: 50, url: `${B}/invoice/50/`, status: 3, consultation: `${B}/consultation/7/`, invoice_number: KEY, total_with_vat: 300, credit_note: false, countersale: false });
const OTHER = provetInvoiceRawSchema.parse({ id: 80, url: `${B}/invoice/80/`, status: 3, consultation: `${B}/consultation/9/`, invoice_number: "10000000080", total_with_vat: 10, credit_note: false, countersale: false });
const NC = provetInvoiceRawSchema.parse({ id: 60, url: `${B}/invoice/60/`, status: 3, consultation: null, original_consultation: `${B}/consultation/7/`, total_with_vat: -100, credit_note: true, credit_note_original_invoice: `${B}/invoice/50/`, countersale: false, invoice_date: new Date().toISOString() });
const ROWS = [
  provetInvoiceRowRawSchema.parse({ url: `${B}/invoicerow/501/`, invoice: `${B}/invoice/50/`, item: `${B}/item/11/`, name: "C", quantity: 1, sum_total: 100 }),
  provetInvoiceRowRawSchema.parse({ url: `${B}/invoicerow/502/`, invoice: `${B}/invoice/50/`, item: `${B}/item/12/`, name: "V", quantity: 2, sum_total: 200 }),
  provetInvoiceRowRawSchema.parse({ url: `${B}/invoicerow/601/`, invoice: `${B}/invoice/60/`, name: "C", quantity: -1, sum_total: -100, credited_invoicerow: `${B}/invoicerow/501/` }),
];
const lastSegment = (rel: string | null | undefined) => rel?.split("/").filter(Boolean).pop() ?? null;

/**
 * Task 2.9 — a fake Provet behind the global `fetch`: the REAL fetchers run,
 * so what is counted is what would go over the wire. `history` adds ordinaries
 * of other consultations (1 in 100 with a credit note older than the window,
 * whose consultation this app never invoiced → filtered out as pre-app
 * history). `honorFilters: false` = a Provet that accepts and ignores every
 * filter; `status` ≠ 200 = Provet failing on every request.
 */
function fakeTenant(base: ProvetInvoiceRaw[], { history = 0, honorFilters = true, status = 200 } = {}) {
  const invoices = [...base];
  for (let i = 0; i < history; i++) {
    invoices.push(provetInvoiceRawSchema.parse({ id: `H${i}`, url: `${B}/invoice/H${i}/`, status: 3, consultation: `${B}/consultation/old-${i}/`, total_with_vat: 50, credit_note: false, countersale: false }));
    if (i % 200 === 0) {
      invoices.push(provetInvoiceRawSchema.parse({ id: `HNC${i}`, url: `${B}/invoice/HNC${i}/`, status: 3, consultation: null, original_consultation: `${B}/consultation/old-${i}/`, total_with_vat: -50, credit_note: true, credit_note_original_invoice: `${B}/invoice/H${i}/`, countersale: false, invoice_date: "2020-01-01T00:00:00Z" }));
    }
  }
  const calls: URL[] = [];
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = new URL(String(input));
    calls.push(url);
    if (status !== 200) return new Response("{}", { status });
    const q = url.searchParams;
    let results: unknown[];
    const detail = /\/invoice\/([^/]+)\/$/.exec(url.pathname);
    if (detail) {
      // V8.3 — `GET /invoice/{id}/` (the one-by-one read of an original).
      const found = invoices.find((i) => lastSegment(i.url) === detail[1]);
      return found ? new Response(JSON.stringify(found), { status: 200 }) : new Response("{}", { status: 404 });
    }
    if (url.pathname.endsWith("/invoicerow/")) {
      const ids = (q.get("invoice__in") ?? "").split(",");
      results = honorFilters ? ROWS.filter((r) => ids.includes(lastSegment(r.invoice) ?? "")) : ROWS;
    } else {
      const consultations = q.get("consultation__in")?.split(",");
      results = invoices.filter((i) =>
        !honorFilters ||
        ((!consultations || consultations.includes(lastSegment(i.consultation) ?? "")) &&
          (!q.has("credit_note__is") || i.credit_note === (q.get("credit_note__is") === "true"))));
    }
    const pageNo = Number(q.get("page") ?? "1");
    const size = Number(q.get("page_size") ?? "50");
    const slice = results.slice((pageNo - 1) * size, pageNo * size);
    const next = pageNo * size < results.length ? (() => { const n = new URL(url); n.searchParams.set("page", String(pageNo + 1)); return n.toString(); })() : null;
    return new Response(JSON.stringify({ count: results.length, next, previous: null, results: slice }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
  });
  return calls;
}
const invoiceCalls = (calls: URL[]) => calls.filter((u) => u.pathname.endsWith("/invoice/"));
const rowCalls = (calls: URL[]) => calls.filter((u) => u.pathname.endsWith("/invoicerow/"));

const fetchMock = vi.fn();
let cookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cookie = await issueSessionCookie(EMPLOYEE_SESSION);
});
const get = () => GET(requestWithCookie("http://localhost/api/credit-note-queue", cookie));

const savedBaseUrl = process.env.PROVET_BASE_URL;
beforeEach(() => {
  vi.clearAllMocks();
  creditNoteQueueCache.clear();
  vi.stubGlobal("fetch", fetchMock);
  process.env.PROVET_BASE_URL = B;
  queryMock.mockResolvedValue({ rowCount: 1, rows: [{ consultation_id: KEY, status: "emitted", invoice_id: "GUID-50" }] });
  vi.mocked(listCreditNoteClaims).mockResolvedValue([]);
  vi.mocked(listOutsideMarkedIds).mockResolvedValue([]);
  vi.mocked(readInvoicePaymentModes).mockResolvedValue(new Map([["GUID-50", "contado"]]));
  vi.mocked(readCurrentInvoicePaymentMode).mockResolvedValue("contado");
  vi.mocked(readBillingStart).mockResolvedValue({ billingStartAt: null, updatedAt: "2026-01-01T00:00:00.000Z", updatedByName: null });
  vi.mocked(getProvetAccessToken).mockResolvedValue("tok");
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  if (savedBaseUrl === undefined) delete process.env.PROVET_BASE_URL;
  else process.env.PROVET_BASE_URL = savedBaseUrl;
  delete process.env.CREDIT_NOTE_ALERT_BUSINESS_DAYS;
});

describe("GET /api/credit-note-queue — M.13 shared Provet read", () => {
  it("a second load within 30 s makes no Provet call and returns the same queue", async () => {
    const calls = fakeTenant([ORIGINAL, OTHER, NC]);
    const first = await (await get()).json();
    const after = calls.length;
    expect(after).toBeGreaterThan(0);
    const second = await (await get()).json();
    expect(calls).toHaveLength(after);
    expect(second).toEqual(first);
  });

  it("5 simultaneous loads share ONE Provet read", async () => {
    const calls = fakeTenant([ORIGINAL, OTHER, NC]);
    await get(); // measure one cold read
    const single = calls.length;
    creditNoteQueueCache.clear();
    calls.length = 0;
    const res = await Promise.all([get(), get(), get(), get(), get()]);
    expect(res.every((r) => r.status === 200)).toBe(true);
    expect(calls).toHaveLength(single);
  });

  it("claims are NOT cached: a claim written between two loads shows at once", async () => {
    fakeTenant([ORIGINAL, OTHER, NC]);
    const before = await (await get()).json();
    expect(before.items[0].state).toBe("ready");
    vi.mocked(listCreditNoteClaims).mockResolvedValue([
      { provetCreditNoteId: "60", status: "resolved", lastError: null, siigoCreditNoteId: "NC-1" } as never,
    ]);
    const after = await (await get()).json();
    expect(queryMock).toHaveBeenCalledTimes(2);
    expect(after.items).toEqual([]);
  });

  it("a Provet failure is not cached: the next load reads again", async () => {
    fakeTenant([ORIGINAL, OTHER, NC], { status: 503 });
    expect((await get()).status).toBe(502);
    fakeTenant([ORIGINAL, OTHER, NC]);
    expect((await get()).status).toBe(200);
  });
});

describe("GET /api/credit-note-queue", () => {
  it("returns the ready credit note with its lines and the alert threshold", async () => {
    fakeTenant([ORIGINAL, OTHER, NC]);
    const res = await get();
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.items).toHaveLength(1);
    expect(json.items[0]).toMatchObject({ provetCreditNoteId: "60", state: "ready", siigoInvoiceId: "GUID-50" });
    expect(json.meta).toMatchObject({ alertBusinessDays: 3, overdue: 0 });
  });

  it("reads invoice_claims read-only and fetches rows only for credit notes and THEIR consultations' invoices", async () => {
    const calls = fakeTenant([ORIGINAL, OTHER, NC]);
    await get();
    expect(String(queryMock.mock.calls[0][0])).toMatch(/^SELECT consultation_id, status, invoice_id FROM invoice_claims/);
    expect(rowCalls(calls)).toHaveLength(1);
    expect(rowCalls(calls)[0].searchParams.get("invoice__in")!.split(",").sort()).toEqual(["50", "60"]);
  });

  it("no credit notes in Provet → empty queue, no ordinary or row fetch", async () => {
    const calls = fakeTenant([ORIGINAL]);
    const json = await (await get()).json();
    expect(json.items).toEqual([]);
    expect(invoiceCalls(calls)).toHaveLength(1);
    expect(rowCalls(calls)).toHaveLength(0);
  });

  it("storage down → 503, never an empty queue that would read as 'nothing pending'", async () => {
    queryMock.mockRejectedValue(new Error("connection terminated"));
    const res = await get();
    expect(res.status).toBe(503);
    // F-02 — the raw database text stays in the server log.
    expect((await res.json()).error.message).not.toContain("connection terminated");
  });

  it("Provet down → 502, never an empty queue", async () => {
    fakeTenant([ORIGINAL, OTHER, NC], { status: 503 });
    const res = await get();
    expect(res.status).toBe(502);
    expect((await res.json()).error.code).toBe("request_failed");
  });
});

describe("GET /api/credit-note-queue — NP2: el modo de pago lo lee el servidor", () => {
  it("cada fila lleva el modo guardado de su factura y meta el del selector; solo se leen las facturas de la cola", async () => {
    vi.mocked(readCurrentInvoicePaymentMode).mockResolvedValue("credito");
    fakeTenant([ORIGINAL, OTHER, NC]);
    const json = await (await get()).json();
    expect(json.items[0]).toMatchObject({ state: "ready", invoicePaymentMode: "contado" });
    expect(json.meta).toMatchObject({ currentPaymentMode: "credito" });
    expect(vi.mocked(readInvoicePaymentModes).mock.calls).toEqual([[["GUID-50"]]]);
  });

  it("factura a crédito lista y marcada → outsideMarked y fuera de meta.overdue", async () => {
    process.env.CREDIT_NOTE_ALERT_BUSINESS_DAYS = "1";
    const OLD_NC = provetInvoiceRawSchema.parse({ ...NC, invoice_date: new Date(Date.now() - 4 * 24 * 3600 * 1000).toISOString() });
    vi.mocked(readInvoicePaymentModes).mockResolvedValue(new Map([["GUID-50", "credito"]]));
    vi.mocked(listOutsideMarkedIds).mockResolvedValue(["60"]);
    fakeTenant([ORIGINAL, OTHER, OLD_NC]);
    const json = await (await get()).json();
    expect(json.items[0]).toMatchObject({ state: "ready", invoicePaymentMode: "credito", outsideMarked: true, alert: "overdue" });
    expect(json.meta.overdue).toBe(0);
  });

  it("factura de contado lista y marcada → la marca se ignora (lo que diga el navegador no cuenta)", async () => {
    vi.mocked(listOutsideMarkedIds).mockResolvedValue(["60"]);
    fakeTenant([ORIGINAL, OTHER, NC]);
    const item = (await (await get()).json()).items[0];
    expect(item).toMatchObject({ state: "ready", invoicePaymentMode: "contado" });
    expect(item.outsideMarked).toBeUndefined();
  });

  it("sin fila en invoices → «unknown»: la marca cierra (decisión 2), nunca se toma como contado", async () => {
    vi.mocked(readInvoicePaymentModes).mockResolvedValue(new Map());
    vi.mocked(listOutsideMarkedIds).mockResolvedValue(["60"]);
    fakeTenant([ORIGINAL, OTHER, NC]);
    expect((await (await get()).json()).items[0]).toMatchObject({ invoicePaymentMode: "unknown", outsideMarked: true });
  });

  it("lectura de los modos caída → 503 en español, nunca «contado»", async () => {
    vi.mocked(readInvoicePaymentModes).mockRejectedValue(new InvoicePaymentModesUnavailableError(new Error("connection terminated")));
    fakeTenant([ORIGINAL, OTHER, NC]);
    const res = await get();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error.code).toBe("storage_unavailable");
    expect(body.error.message).toMatch(/forma de pago/);
    expect(JSON.stringify(body)).not.toContain("connection terminated");
  });

  it("selector ilegible → 503 antes de leer Provet", async () => {
    vi.mocked(readCurrentInvoicePaymentMode).mockRejectedValue(new InvoicePaymentModesUnavailableError(new Error("null mode")));
    const calls = fakeTenant([ORIGINAL, OTHER, NC]);
    const res = await get();
    expect(res.status).toBe(503);
    expect(calls).toHaveLength(0);
  });
});

describe("GET /api/credit-note-queue — NC2: fecha de inicio (outside_app)", () => {
  // Invoice 50 finalized by hand before the start; the app holds no invoice_claims row for it.
  const BEFORE = provetInvoiceRawSchema.parse({ ...ORIGINAL, invoice_date: "2026-09-05T10:00:00-05:00" });
  const START = "2026-09-10T00:00:00.000Z";
  const saved = (billingStartAt: string | null) => ({ billingStartAt, updatedAt: "2026-09-10T00:00:00.000Z", updatedByName: null });
  const noClaims = () => queryMock.mockResolvedValue({ rowCount: 0, rows: [] });

  it("invoice before the saved start and no claim → state outside_app", async () => {
    noClaims();
    vi.mocked(readBillingStart).mockResolvedValue(saved(START));
    fakeTenant([BEFORE, NC]);
    const json = await (await get()).json();
    expect(json.items[0]).toMatchObject({ provetCreditNoteId: "60", state: "outside_app" });
    expect(json.items[0].message).toContain("Haga la nota crédito allí");
  });

  it("«Ya la hice en Siigo»: una outside_app marcada viaja con outsideMarked y no cuenta en meta.overdue", async () => {
    noClaims();
    vi.mocked(readBillingStart).mockResolvedValue(saved(START));
    vi.mocked(listOutsideMarkedIds).mockResolvedValue(["60"]);
    fakeTenant([BEFORE, NC]);
    const json = await (await get()).json();
    expect(json.items).toHaveLength(1);
    expect(json.items[0]).toMatchObject({ provetCreditNoteId: "60", state: "outside_app", outsideMarked: true });
    expect(json.meta.overdue).toBe(0);
  });

  it("una marca no oculta una fila lista: sigue en la cola", async () => {
    vi.mocked(readBillingStart).mockResolvedValue(saved(START));
    vi.mocked(listOutsideMarkedIds).mockResolvedValue(["60"]);
    fakeTenant([BEFORE, NC]);
    expect((await (await get()).json()).items[0].state).toBe("ready");
  });

  it("tabla de marcas ilegible → 503 en español, nunca «sin marcas»", async () => {
    vi.mocked(listOutsideMarkedIds).mockRejectedValue(new Error('relation "credit_note_outside_marks" does not exist'));
    fakeTenant([BEFORE, NC]);
    const res = await get();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error.code).toBe("storage_unavailable");
    expect(JSON.stringify(body)).not.toContain("does not exist");
  });

  it("no start saved → needs_invoice, as before", async () => {
    noClaims();
    fakeTenant([BEFORE, NC]);
    expect((await (await get()).json()).items[0].state).toBe("needs_invoice");
  });

  it("an invoice_claims row for the consultation keeps it ready even before the start", async () => {
    vi.mocked(readBillingStart).mockResolvedValue(saved(START));
    fakeTenant([BEFORE, NC]);
    expect((await (await get()).json()).items[0].state).toBe("ready");
  });

  it("unreadable start → 503 in Spanish, never read as «no start»", async () => {
    vi.mocked(readBillingStart).mockRejectedValue(new BillingStartStoreError("query_failed", "x", { cause: new Error("connection terminated") }));
    fakeTenant([BEFORE, NC]);
    const res = await get();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error.code).toBe("storage_unavailable");
    expect(body.error.message).toMatch(/fecha de inicio/);
    expect(JSON.stringify(body)).not.toContain("connection terminated");
  });
});

describe("GET /api/credit-note-queue — task 2.9: no whole /invoice/ download", () => {
  it("credit notes by credit_note__is=true WITHOUT the sync window, ordinaries by consultation__in", async () => {
    process.env.PROVET_SYNC_WINDOW_DAYS = "30";
    try {
      const calls = fakeTenant([ORIGINAL, OTHER, NC]);
      await get();
      const [creditNotes, ordinaries] = invoiceCalls(calls);
      expect(invoiceCalls(calls)).toHaveLength(2);
      expect(creditNotes.searchParams.get("credit_note__is")).toBe("true");
      expect(ordinaries.searchParams.get("consultation__in")).toBe("7");
      for (const u of calls) expect(u.searchParams.has("modified__gte")).toBe(false);
    } finally {
      delete process.env.PROVET_SYNC_WINDOW_DAYS;
    }
  });

  it("a pending credit note older than the sync window stays in the queue (the app invoiced its consultation)", async () => {
    // V8.3 — «however old» = after the app start (the app emits nothing finalized before it).
    vi.mocked(readBillingStart).mockResolvedValue({ billingStartAt: "2019-12-01T00:00:00.000Z", updatedAt: "2019-12-01T00:00:00.000Z", updatedByName: null });
    const old = provetInvoiceRawSchema.parse({ ...NC, invoice_date: "2020-01-02T15:00:00Z", modified: "2020-01-02T15:00:00Z" });
    fakeTenant([ORIGINAL, OTHER, old]);
    const json = await (await get()).json();
    expect(json.items).toHaveLength(1);
    expect(json.items[0]).toMatchObject({ provetCreditNoteId: "60", state: "ready", alert: "overdue" });
  });

  it("N = 50 and N = 5,000 historical invoices → same /invoice/ calls, same items", async () => {
    const small = fakeTenant([ORIGINAL, OTHER, NC], { history: 50 });
    const smallItems = (await (await get()).json()).items;
    creditNoteQueueCache.clear();
    const large = fakeTenant([ORIGINAL, OTHER, NC], { history: 5_000 });
    const largeItems = (await (await get()).json()).items;
    expect(invoiceCalls(large)).toHaveLength(invoiceCalls(small).length);
    expect(largeItems).toEqual(smallItems);
  });

  it("corte C — pre-app credit notes out of the window cost no /invoicerow/ id: rows only for consultation 7", async () => {
    // 5,000 historical invoices → 25 old credit notes of consultations this app never invoiced.
    const calls = fakeTenant([ORIGINAL, OTHER, NC], { history: 5_000 });
    const items = (await (await get()).json()).items;
    expect(items.map((i: { provetCreditNoteId: string }) => i.provetCreditNoteId)).toEqual(["60"]);
    expect(rowCalls(calls)).toHaveLength(1);
    expect(rowCalls(calls)[0].searchParams.get("invoice__in")!.split(",").sort()).toEqual(["50", "60"]);
    // Ordinaries only for the consultations still analysed, not the 25 old ones.
    const asked = invoiceCalls(calls).flatMap((u) => u.searchParams.get("consultation__in")?.split(",") ?? []);
    expect(asked).toEqual(["7"]);
  });

  it("a Provet that ignores every filter → same items (the fetchers filter client-side)", async () => {
    fakeTenant([ORIGINAL, OTHER, NC], { history: 50 });
    const honored = (await (await get()).json()).items;
    fakeTenant([ORIGINAL, OTHER, NC], { history: 50, honorFilters: false });
    const ignored = (await (await get()).json()).items;
    expect(ignored).toEqual(honored);
  });
});

describe("GET /api/credit-note-queue — V8.3: NC → original by credit_note_original_invoice", () => {
  const SALE = provetInvoiceRawSchema.parse({ id: 51, url: `${B}/invoice/51/`, status: 3, consultation: null, countersale: true, invoice_number: "10000000051", total_with_vat: 40, credit_note: false });
  const SALE_NC = provetInvoiceRawSchema.parse({ ...NC, id: 70, url: `${B}/invoice/70/`, original_consultation: null, credit_note_original_invoice: `${B}/invoice/51/`, total_with_vat: -40 });
  const detailCalls = (calls: URL[]) => calls.filter((u) => /\/invoice\/[^/]+\/$/.test(u.pathname));

  it("a counter-sale NC (no original_consultation) is listed: its original is read once by id, never by consultation", async () => {
    const calls = fakeTenant([ORIGINAL, OTHER, NC, SALE, SALE_NC]);
    const json = await (await get()).json();
    const sale = json.items.find((i: { provetCreditNoteId: string }) => i.provetCreditNoteId === "70");
    expect(sale).toMatchObject({ originKind: "counter_sale", documentKey: "10000000051", consultationId: null });
    expect(detailCalls(calls).map((u) => u.pathname)).toEqual(["/api/0.1/invoice/51/"]);
    expect(json.items.find((i: { provetCreditNoteId: string }) => i.provetCreditNoteId === "60")).toMatchObject({ originKind: "consultation", documentKey: KEY, state: "ready" });
  });

  it("an original Provet does not have (404) → the NC is shown as invalid, the rest of the queue still answers", async () => {
    fakeTenant([ORIGINAL, OTHER, NC, SALE_NC]);
    const json = await (await get()).json();
    expect(json.items.find((i: { provetCreditNoteId: string }) => i.provetCreditNoteId === "70")).toMatchObject({ state: "invalid", documentKey: null });
    expect(json.items.find((i: { provetCreditNoteId: string }) => i.provetCreditNoteId === "60").state).toBe("ready");
  });

  it("V8.7 — an NC de NC (Q7: manual) is not listed, costs no read by id and no /invoicerow/ id; the NC it undoes stays ready", async () => {
    // H-17b shape: same day, positive total, linked to the NC it undoes (60). original_consultation not measured: carried here.
    const NC_OF_NC = provetInvoiceRawSchema.parse({ ...NC, id: 61, url: `${B}/invoice/61/`, total_with_vat: 100, credit_note_original_invoice: `${B}/invoice/60/` });
    const calls = fakeTenant([ORIGINAL, OTHER, NC, NC_OF_NC]);
    const json = await (await get()).json();
    expect(json.items.map((i: { provetCreditNoteId: string }) => i.provetCreditNoteId)).toEqual(["60"]);
    expect(json.items[0]).toMatchObject({ state: "ready", documentKey: KEY });
    expect(detailCalls(calls)).toEqual([]);
    expect(rowCalls(calls).flatMap((u) => u.searchParams.get("invoice__in")!.split(",")).sort()).toEqual(["50", "60"]);
  });

  it("consultation originals cost no read by id (they come from consultation__in)", async () => {
    const calls = fakeTenant([ORIGINAL, OTHER, NC]);
    await get();
    expect(detailCalls(calls)).toEqual([]);
  });
});

describe("alertBusinessDays", () => {
  it("defaults to 3 (decided 2026-09-22) and accepts a positive integer override", () => {
    expect(alertBusinessDays()).toBe(3);
    process.env.CREDIT_NOTE_ALERT_BUSINESS_DAYS = "5";
    expect(alertBusinessDays()).toBe(5);
  });
  it.each(["0", "-1", "abc", "2.5"])("ignores an invalid override (%s) and keeps 3", (v) => {
    process.env.CREDIT_NOTE_ALERT_BUSINESS_DAYS = v;
    expect(alertBusinessDays()).toBe(3);
  });
});
