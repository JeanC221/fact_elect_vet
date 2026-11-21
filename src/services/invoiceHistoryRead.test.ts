import { describe, it, expect, vi, beforeEach } from "vitest";
import { HISTORY_SORT_KEYS, type InvoiceHistoryQuery } from "@/schemas/invoiceHistoryQuery";

const { fake } = vi.hoisted(() => ({
  fake: {
    log: [] as { sql: string; params?: unknown[] }[],
    pageRows: [] as Record<string, unknown>[],
    total: 0,
    rejected: 0,
    receipts: 0,
    receiptsTotal: 0,
    receiptsDone: 0,
    failOn: null as RegExp | null,
    released: [] as unknown[],
  },
}));

vi.mock("@/services/db", () => ({
  getPool: () => ({
    connect: async () => ({
      query: async (sql: string, params?: unknown[]) => {
        fake.log.push({ sql, params });
        if (fake.failOn?.test(sql)) throw new Error("boom");
        if (/count\(\*\) AS total/.test(sql)) return { rows: [{ total: String(fake.total), rejected: String(fake.rejected), receipts: String(fake.receipts), receipts_total: String(fake.receiptsTotal), receipts_done: String(fake.receiptsDone) }] };
        if (/^SELECT invoice_id/.test(sql)) return { rows: fake.pageRows };
        return { rows: [] };
      },
      release: (arg?: unknown) => fake.released.push(arg),
    }),
  }),
}));

const { buildHistoryListSql, escapeLike, listInvoiceHistory, listDianView, getInvoiceHistoryEntry, HISTORY_SORT_SQL, DIAN_VIEW_LIMIT } =
  await import("./invoiceHistoryRead");

const { RECEIPTS_COUNTS_SQL, RECEIPTS_DONE_WHERE, RECEIPTS_PENDING_WHERE } = await import("./historyReceiptsSql");

const base: InvoiceHistoryQuery = { page: 1, pageSize: 15, status: "All", q: "", sort: undefined, dir: "desc" };
const TIE = "created_at DESC, invoice_id DESC";

function row(id: string, over: Record<string, unknown> = {}) {
  return {
    invoice_id: id,
    invoice_number: null,
    cufe: "c",
    status: "Draft",
    consultation_id: "1",
    payment_method: "Efectivo",
    observations: null,
    emitted_at: new Date("2026-09-01T10:00:00Z"),
    patient_name: null,
    form_snapshot: null,
    created_at: new Date("2026-09-01T10:00:00Z"),
    stamp_requested: null,
    document_kind: null,
    target_invoice_id: null,
    dian_status_raw: null,
    dian_checked_at: null,
    dian_errors: null,
    ...over,
  };
}

beforeEach(() => {
  fake.log = [];
  fake.pageRows = [];
  fake.total = 0;
  fake.rejected = 0;
  fake.receipts = 0;
  fake.receiptsTotal = 0;
  fake.receiptsDone = 0;
  fake.failOn = null;
  fake.released = [];
});

describe("buildHistoryListSql", () => {
  it("default order is created_at DESC with the tie-break; limit/offset are parameters", () => {
    const sql = buildHistoryListSql({ ...base, page: 3 });
    expect(sql.pageSql).toMatch(new RegExp(`FROM invoices ORDER BY ${TIE} LIMIT \\$1 OFFSET \\$2$`));
    expect(sql.pageParams).toEqual([15, 30]);
    expect(sql.countSql).toBe(
      `SELECT count(*) AS total, (SELECT count(*) FROM invoices WHERE status = 'Rejected') AS rejected, ${RECEIPTS_COUNTS_SQL} FROM invoices`,
    );
  });

  it("status=Receipts (Plan O · O9): crédito sin recibo marcado, factura, Accepted/Draft; sin parámetros; los contadores no dependen del filtro", () => {
    const sql = buildHistoryListSql({ ...base, status: "Receipts" });
    expect(sql.filterParams).toEqual([]);
    expect(sql.pageParams).toEqual([15, 0]);
    expect(sql.pageSql).toContain(` FROM invoices WHERE ${RECEIPTS_PENDING_WHERE} ORDER BY ${TIE} LIMIT $1 OFFSET $2`);
    expect(RECEIPTS_PENDING_WHERE).toBe(
      "(payment_mode = 'credito' AND receipt_confirmed_at IS NULL AND status IN ('Accepted', 'Draft') AND (document_kind IS NULL OR document_kind = 'invoice'))",
    );
    expect(sql.countSql).toBe(
      `SELECT count(*) AS total, (SELECT count(*) FROM invoices WHERE status = 'Rejected') AS rejected, ${RECEIPTS_COUNTS_SQL} FROM invoices WHERE ${RECEIPTS_PENDING_WHERE}`,
    );
    expect(RECEIPTS_COUNTS_SQL).toContain(`(SELECT count(*) FROM invoices WHERE ${RECEIPTS_PENDING_WHERE}) AS receipts`);
    expect(RECEIPTS_COUNTS_SQL).toContain("AS receipts_total");
  });

  it("status=ReceiptsDone: la misma población que «Recibos por hacer» pero con el recibo YA marcado; sin parámetros", () => {
    const sql = buildHistoryListSql({ ...base, status: "ReceiptsDone" });
    expect(sql.filterParams).toEqual([]);
    expect(sql.pageSql).toContain(` FROM invoices WHERE ${RECEIPTS_DONE_WHERE} ORDER BY ${TIE} LIMIT $1 OFFSET $2`);
    expect(RECEIPTS_DONE_WHERE).toBe(
      "(payment_mode = 'credito' AND receipt_confirmed_at IS NOT NULL AND status IN ('Accepted', 'Draft') AND (document_kind IS NULL OR document_kind = 'invoice'))",
    );
    expect(RECEIPTS_COUNTS_SQL).toContain(`(SELECT count(*) FROM invoices WHERE ${RECEIPTS_DONE_WHERE}) AS receipts_done`);
  });

  it("Receipts + búsqueda: el texto sigue viajando como parámetro", () => {
    const sql = buildHistoryListSql({ ...base, status: "Receipts", q: "ana" });
    expect(sql.filterParams).toEqual(["%ana%"]);
    expect(sql.pageSql).toContain(`WHERE ${RECEIPTS_PENDING_WHERE} AND (invoice_id ILIKE $1`);
  });

  it.each(HISTORY_SORT_KEYS)("sort=%s → fixed expression, both directions, always with the tie-break", (key) => {
    for (const dir of ["asc", "desc"] as const) {
      const { pageSql } = buildHistoryListSql({ ...base, sort: key, dir });
      expect(pageSql).toContain(
        ` ORDER BY ${HISTORY_SORT_SQL[key]} ${dir.toUpperCase()} NULLS LAST, ${TIE} LIMIT $1 OFFSET $2`,
      );
    }
  });

  it("literal SQL of the whitelist", () => {
    expect(HISTORY_SORT_SQL.invoiceId).toBe("coalesce(invoice_number, invoice_id)");
    expect(HISTORY_SORT_SQL.clientName).toBe("form_snapshot->>'name'");
    expect(HISTORY_SORT_SQL.patientName).toBe("patient_name");
    expect(HISTORY_SORT_SQL.paymentMode).toBe("payment_mode");
    expect(HISTORY_SORT_SQL.emittedAt).toBe("emitted_at");
    expect(HISTORY_SORT_SQL.status).toBe("status");
    expect(HISTORY_SORT_SQL.total).toContain("(form_snapshot->>'paidAmount')::numeric");
  });

  it("no user value is concatenated: status and q travel as parameters", () => {
    const evil = "x'; DROP TABLE invoices; --";
    const sql = buildHistoryListSql({ ...base, status: "Rejected", q: evil, sort: "status", dir: "asc" });
    expect(sql.pageSql).not.toContain("DROP");
    expect(sql.pageSql).not.toContain("Rejected");
    expect(sql.countSql).not.toContain("DROP");
    expect(sql.filterParams).toEqual(["Rejected", `%${evil}%`]);
    expect(sql.pageParams).toEqual(["Rejected", `%${evil}%`, 15, 0]);
    expect(sql.pageSql).toContain("status = $1");
    expect(sql.pageSql).toContain("invoice_id ILIKE $2 OR invoice_number ILIKE $2 OR form_snapshot->>'name' ILIKE $2 OR form_snapshot->>'identificationNumber' ILIKE $2 OR consultation_id ILIKE $2"); // V2.5: el número de factura de Provet
    expect(sql.pageSql).toMatch(/LIMIT \$3 OFFSET \$4$/);
  });

  it("escapes %, _ and \\ in q", () => {
    expect(escapeLike("50%_off\\")).toBe("50\\%\\_off\\\\");
    expect(buildHistoryListSql({ ...base, q: "a%b_c" }).filterParams).toEqual(["%a\\%b\\_c%"]);
  });
});

describe("listInvoiceHistory", () => {
  it("returns the page, totals and counts in a READ ONLY transaction with a timeout", async () => {
    fake.pageRows = [row("a"), row("b")];
    fake.total = 42;
    fake.rejected = 3;
    fake.receipts = 4;
    fake.receiptsTotal = 537500;
    fake.receiptsDone = 6;
    const res = await listInvoiceHistory({ ...base, page: 2 });
    expect(res).toMatchObject({ total: 42, page: 2, pageSize: 15, counts: { rejected: 3, receipts: 4, receiptsTotal: 537500, receiptsDone: 6 }, skipped: 0 });
    expect(res.entries.map((e) => e.invoiceId)).toEqual(["a", "b"]);
    expect(fake.log[0].sql).toBe("BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ");
    expect(fake.log[1].sql).toMatch(/^SET LOCAL statement_timeout = \d+$/);
    expect(fake.log.at(-1)!.sql).toBe("COMMIT");
    expect(fake.released).toEqual([undefined]);
  });

  it("an invalid row is skipped and counted; the rest comes out", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    fake.pageRows = [row("ok1"), row("bad", { status: "Weird" }), row("ok2")];
    const res = await listInvoiceHistory(base);
    expect(res.skipped).toBe(1);
    expect(res.entries.map((e) => e.invoiceId)).toEqual(["ok1", "ok2"]);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("bad"));
    spy.mockRestore();
  });

  it("a query failure throws and rolls back, keeping a healthy connection", async () => {
    fake.failOn = /^SELECT invoice_id/;
    await expect(listInvoiceHistory(base)).rejects.toThrow("boom");
    expect(fake.log.at(-1)!.sql).toBe("ROLLBACK");
    expect(fake.released).toEqual([undefined]);
  });

  it("drops the connection only when ROLLBACK fails too, and releases once", async () => {
    fake.failOn = /^(SELECT invoice_id|ROLLBACK)/;
    await expect(listInvoiceHistory(base)).rejects.toThrow("boom");
    expect(fake.released).toEqual([true]);
  });
});

describe("single row, DIAN view and legacy read", () => {
  it("getInvoiceHistoryEntry: found, missing and invalid", async () => {
    fake.pageRows = [row("a")];
    expect(await getInvoiceHistoryEntry("a")).toMatchObject({ found: true, entry: { invoiceId: "a" } });
    expect(fake.log.find((l) => /WHERE invoice_id = \$1/.test(l.sql))?.params).toEqual(["a"]);
    fake.pageRows = [];
    expect(await getInvoiceHistoryEntry("zz")).toEqual({ found: false, reason: "not_found" });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fake.pageRows = [row("bad", { status: "Weird" })];
    expect(await getInvoiceHistoryEntry("bad")).toEqual({ found: false, reason: "invalid" });
  });

  it("listDianView: only Draft/Rejected, capped with `truncated`", async () => {
    fake.pageRows = Array.from({ length: DIAN_VIEW_LIMIT + 1 }, (_, i) => row(`r${i}`));
    const res = await listDianView();
    expect(res.entries).toHaveLength(DIAN_VIEW_LIMIT);
    expect(res.truncated).toBe(true);
    expect(fake.log.find((l) => /status = 'Rejected' OR \(status = 'Draft' AND stamp_requested IS TRUE\)/.test(l.sql))?.sql).toContain(`LIMIT ${DIAN_VIEW_LIMIT + 1}`);
    fake.pageRows = [row("a")];
    expect((await listDianView()).truncated).toBe(false);
  });

});

describe("P4/A2 «Recibo hecho» — lectura", () => {
  it("solo el LISTADO lee receipt_confirmed_at; INVOICE_COLUMNS (emisión, anulación) no", async () => {
    const { INVOICE_COLUMNS, buildHistoryListSql } = await import("./invoiceHistoryRead");
    expect(INVOICE_COLUMNS).not.toContain("receipt_confirmed_at");
    const sql = buildHistoryListSql({ page: 1, pageSize: 25, status: "All", q: "" } as InvoiceHistoryQuery);
    expect(sql.pageSql).toContain("receipt_confirmed_at");
  });

  it("rowToEntry lleva la marca al historial; NULL o ausente = sin marcar", async () => {
    const { rowToEntry } = await import("./invoiceHistoryRead");
    const base = { invoice_id: "FV-1", invoice_number: null, cufe: "", status: "Accepted", consultation_id: "c", payment_method: "", observations: null, emitted_at: new Date(), patient_name: null, form_snapshot: null, created_at: new Date(), stamp_requested: null, document_kind: "invoice", target_invoice_id: null, dian_status_raw: null, dian_checked_at: null, dian_errors: null, payment_mode: "credito" };
    const at = new Date("2026-11-16T20:00:00Z");
    expect(rowToEntry({ ...base, receipt_confirmed_at: at }).receiptConfirmedAt).toEqual(at);
    expect(rowToEntry({ ...base, receipt_confirmed_at: null }).receiptConfirmedAt).toBeUndefined();
    expect(rowToEntry(base).receiptConfirmedAt).toBeUndefined();
  });
});

