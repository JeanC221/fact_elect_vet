import { describe, expect, it } from "vitest";
import {
  buildHistoryPageUrl,
  DEFAULT_HISTORY_QUERY,
  HISTORY_SEARCH_DEBOUNCE_MS,
  historyEntryUrl,
  lastHistoryPage,
  loadOriginalInvoiceEntries,
  parseHistoryPage,
  skippedRowsNotice,
} from "./invoiceHistoryPage";
import { buildPartialPayloadFromQueueItem, type BuildFromQueueContext } from "./creditNoteQueueView";
import type { CreditNoteQueueItem } from "./creditNoteQueue";

describe("buildHistoryPageUrl (13.13)", () => {
  it("asks for one page of the default size and nothing else", () => {
    expect(buildHistoryPageUrl(DEFAULT_HISTORY_QUERY)).toBe("/api/invoice-history?page=1&pageSize=15");
  });
  it("sends status, trimmed search and sort only when set", () => {
    const url = buildHistoryPageUrl({ page: 3, pageSize: 50, status: "Rejected", search: "  García ", sort: { column: "total", direction: "desc" } });
    const p = new URL(url, "http://x").searchParams;
    expect(Object.fromEntries(p)).toEqual({ page: "3", pageSize: "50", status: "Rejected", q: "García", sort: "total", dir: "desc" });
  });
  it("encodes characters that would break the query string", () => {
    const url = buildHistoryPageUrl({ ...DEFAULT_HISTORY_QUERY, search: "a&b=c#d%" });
    expect(new URL(url, "http://x").searchParams.get("q")).toBe("a&b=c#d%");
  });
  it("the search debounce is 300 ms", () => expect(HISTORY_SEARCH_DEBOUNCE_MS).toBe(300));
});

describe("parseHistoryPage", () => {
  const entry = { invoiceId: "I1", cufe: "", status: "Rejected", consultationId: "c1", paymentMethod: "Efectivo", emittedAt: "2026-10-06T10:00:00Z" };
  it("accepts the §14.3-A contract and reads the rejected counter from counts", () => {
    const page = parseHistoryPage({ entries: [entry], total: 40, page: 2, pageSize: 15, counts: { rejected: 7, receipts: 3, receiptsDone: 5, receiptsTotal: 537500 }, skipped: 1 });
    expect(page?.counts.rejected).toBe(7);
    expect(page?.counts.receipts).toBe(3);
    expect(page?.counts.receiptsTotal).toBe(537500);
    expect(page?.counts.receiptsDone).toBe(5);
    expect(page?.entries[0].emittedAt).toBeInstanceOf(Date);
  });
  it("rejects the transition array and malformed bodies", () => {
    expect(parseHistoryPage([entry])).toBeNull();
    expect(parseHistoryPage({ entries: [entry] })).toBeNull();
    expect(parseHistoryPage(null)).toBeNull();
  });
  it("counts sin los contadores de recibos no es el contrato: falla en voz alta, no se rellena con 0", () => {
    expect(parseHistoryPage({ entries: [entry], total: 1, page: 1, pageSize: 15, counts: { rejected: 0 }, skipped: 0 })).toBeNull();
  });
});

describe("page helpers", () => {
  it("lastHistoryPage is at least 1", () => {
    expect(lastHistoryPage(0, 15)).toBe(1);
    expect(lastHistoryPage(30, 15)).toBe(2);
    expect(lastHistoryPage(31, 15)).toBe(3);
  });
  it("skippedRowsNotice only speaks when rows were dropped", () => {
    expect(skippedRowsNotice(0)).toBeNull();
    expect(skippedRowsNotice(1)).toContain("1 registro");
    expect(skippedRowsNotice(3)).toContain("3 registros");
  });
});

describe("loadOriginalInvoiceEntries — partial credit note, original outside the page (13.13)", () => {
  const original = { invoiceId: "inv/1", cufe: "c", status: "Accepted", consultationId: "c1", paymentMethod: "Efectivo", emittedAt: "2026-10-06T10:00:00Z" };
  const item = {
    state: "ready", siigoInvoiceId: "inv/1", totalCents: 1000, provetCreditNoteId: 5,
    lines: [{ description: "Consulta", quantity: 1, unitPriceCents: 1000, productCode: "P1" }],
  } as unknown as CreditNoteQueueItem;
  const ctx = { mapping: { payments: [{ provetMethod: "Efectivo", siigoPaymentId: 77 }], items: [] }, siigoProducts: [], reason: 1 } as unknown as Omit<BuildFromQueueContext, "history">;

  it("reads the single row by encoded id and returns it as the history", async () => {
    let asked = "";
    const list = await loadOriginalInvoiceEntries("inv/1", async (url) => { asked = url; return { ok: true, status: 200, data: { entry: original } }; });
    expect(asked).toBe(historyEntryUrl("inv/1"));
    expect(asked).toBe("/api/invoice-history/inv%2F1");
    expect(list.map((e) => e.invoiceId)).toEqual(["inv/1"]);
    let err: unknown = null;
    try { buildPartialPayloadFromQueueItem(item, { ...ctx, history: list }); } catch (e) { err = e; }
    expect(String(err)).not.toContain("OriginalInvoiceNotInHistoryError");
  });
  it("404 ⇒ empty list, so the builder raises OriginalInvoiceNotInHistoryError as before", async () => {
    const list = await loadOriginalInvoiceEntries("inv/1", async () => ({ ok: false, status: 404, data: null }));
    expect(list).toEqual([]);
    expect(() => buildPartialPayloadFromQueueItem(item, { ...ctx, history: list })).toThrow(/historial/);
  });
  it("503, 500 or a malformed body ⇒ throws; never builds on a guess", async () => {
    for (const res of [{ ok: false, status: 503, data: null }, { ok: false, status: 500, data: null }, { ok: true, status: 200, data: { entry: { nope: 1 } } }]) {
      await expect(loadOriginalInvoiceEntries("inv/1", async () => res)).rejects.toThrow(/factura original/);
    }
  });
  it("no invoice id ⇒ no request", async () => {
    let called = false;
    expect(await loadOriginalInvoiceEntries(null, async () => { called = true; return { ok: true, status: 200, data: null }; })).toEqual([]);
    expect(called).toBe(false);
  });
});
