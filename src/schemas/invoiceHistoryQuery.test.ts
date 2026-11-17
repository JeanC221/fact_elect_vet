import { describe, it, expect } from "vitest";
import { parseInvoiceHistoryQuery } from "./invoiceHistoryQuery";

const parse = (qs: string) => parseInvoiceHistoryQuery(new URLSearchParams(qs));

describe("parseInvoiceHistoryQuery", () => {
  it("defaults: page 1, 15 rows, All, no search, newest first", () => {
    expect(parse("")).toMatchObject({ success: true, data: { page: 1, pageSize: 15, status: "All", q: "", sort: undefined, dir: "desc" } });
  });

  it("accepts status=Receipts (Plan O · O9)", () => {
    expect(parse("status=Receipts")).toMatchObject({ success: true, data: { status: "Receipts" } });
  });

  it("accepts every valid value", () => {
    const r = parse("page=3&pageSize=50&status=Rejected&q=%20ana%20&sort=total&dir=asc");
    expect(r.success && r.data).toEqual({ page: 3, pageSize: 50, status: "Rejected", q: "ana", sort: "total", dir: "asc" });
  });

  it.each(["page=0", "page=-1", "page=1.5", "page=x", "page=5001", "pageSize=1.5e1", "pageSize=0x0F", "page=1e2", "pageSize=20", "pageSize=0", "status=Pending", "sort=created_at", "sort=1;DROP TABLE invoices", "dir=up", `q=${"a".repeat(101)}`])(
    "rejects %s",
    (qs) => {
      expect(parse(qs).success).toBe(false);
    },
  );

  it("treats blank values as absent", () => {
    expect(parse("page=&pageSize=&status=&q=&sort=&dir=").success).toBe(true);
  });
});
