import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./provetApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./provetApi")>()),
  fetchInvoiceRowsForInvoices: vi.fn(),
}));

import { fetchInvoiceRowsForInvoices, ProvetApiError } from "./provetApi";
import { createInvoiceRowCache, INVOICE_ROW_CACHE_MAX_AGE_MS } from "./invoiceRowCache";

const B = "https://p.test/api";
type Inv = Parameters<ReturnType<typeof createInvoiceRowCache>["rowsFor"]>[0][number];
const inv = (id: string, over: Partial<Inv> = {}): Inv =>
  ({ id, url: `${B}/invoice/${id}/`, status: "3", total: 100, total_vat: 0, total_with_vat: 100, consultation: null, credit_note: false, original_consultation: null, client: null, invoice_number: null, modified: "2026-10-14T10:00:00Z", ...over }) as Inv;
const row = (invoiceId: string, n: number) =>
  ({ url: `${B}/invoicerow/${invoiceId}-${n}/`, invoice: `${B}/invoice/${invoiceId}/`, name: `r${n}`, quantity: 1, sum_total: 1 }) as never;

/** Mock that answers by `invoice__in`, one batch per call, reporting it via onBatch. */
function answerByIds(fail?: (ids: string[]) => boolean) {
  vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(async (ids, _t, _d, onBatch) => {
    const out: never[] = [];
    for (let i = 0; i < ids.length; i += 2) {
      const batch = ids.slice(i, i + 2);
      if (fail?.(batch)) throw new ProvetApiError("requests_limit", "429");
      const rows = batch.flatMap((id) => [row(id, 1), row(id, 2)]);
      onBatch?.(batch, rows);
      out.push(...rows);
    }
    return out;
  });
}
const asked = () => vi.mocked(fetchInvoiceRowsForInvoices).mock.calls.map((c) => c[0]);

describe("invoiceRowCache (corte C)", () => {
  let t = 0;
  let cache: ReturnType<typeof createInvoiceRowCache>;
  beforeEach(() => {
    vi.mocked(fetchInvoiceRowsForInvoices).mockReset();
    t = 0;
    cache = createInvoiceRowCache(() => t);
    answerByIds();
  });

  it("first read asks for every invoice; an identical second read asks Provet nothing and returns the same rows", async () => {
    const first = await cache.rowsFor([inv("1"), inv("2")], "tok");
    const second = await cache.rowsFor([inv("1"), inv("2")], "tok");
    expect(asked()).toEqual([["1", "2"]]);
    expect(second).toEqual(first);
    expect(first).toHaveLength(4);
  });

  it("only new invoices or ones whose header changed (modified, total, status…) are re-read", async () => {
    await cache.rowsFor([inv("1"), inv("2"), inv("3")], "tok");
    await cache.rowsFor([inv("1"), inv("2", { total_with_vat: 150 }), inv("3", { modified: "2026-10-14T11:00:00Z" }), inv("4")], "tok");
    expect(asked()[1]).toEqual(["2", "3", "4"]);
  });

  it("an entry older than the max age is re-read even if the header is identical", async () => {
    await cache.rowsFor([inv("1")], "tok");
    t = INVOICE_ROW_CACHE_MAX_AGE_MS;
    await cache.rowsFor([inv("1")], "tok");
    expect(asked()).toEqual([["1"], ["1"]]);
  });

  it("a 429 in one batch fails the read, but the batches that finished are kept: the next poll asks only for the rest", async () => {
    answerByIds((ids) => ids.includes("3"));
    await expect(cache.rowsFor([inv("1"), inv("2"), inv("3"), inv("4")], "tok")).rejects.toMatchObject({ code: "requests_limit" });
    answerByIds();
    const rows = await cache.rowsFor([inv("1"), inv("2"), inv("3"), inv("4")], "tok");
    expect(asked()[1]).toEqual(["3", "4"]);
    expect(rows.map((r) => r.invoice)).toEqual(
      ["1", "1", "2", "2", "3", "3", "4", "4"].map((id) => `${B}/invoice/${id}/`),
    );
  });

  it("an invoice with no rows is cached as empty, not re-asked; a row of an invoice not asked for is dropped", async () => {
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(async (ids, _t, _d, onBatch) => {
      const rows = [row("1", 1), row("99", 1)];
      onBatch?.(ids, rows);
      return rows;
    });
    const rows = await cache.rowsFor([inv("1"), inv("2")], "tok");
    await cache.rowsFor([inv("1"), inv("2")], "tok");
    expect(asked()).toHaveLength(1);
    expect(rows).toHaveLength(1);
  });

  it("invoices that left the window are evicted", async () => {
    await cache.rowsFor([inv("1"), inv("2")], "tok");
    await cache.rowsFor([inv("2")], "tok");
    expect(cache.size()).toBe(1);
  });

  it("no invoices → [] and no Provet call", async () => {
    await expect(cache.rowsFor([], "tok")).resolves.toEqual([]);
    expect(fetchInvoiceRowsForInvoices).not.toHaveBeenCalled();
  });
});
