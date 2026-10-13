import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Task 11.7 — `dianStatusStore` against an in-memory `invoices`. The fake
 * derives the WHERE guards and SET clauses of every write from the SQL text it
 * receives (pattern of `claimReconciliationStore.test.ts`), so dropping a guard
 * in the source makes the fake write where Postgres would. The lease's schedule
 * is SQL only Postgres evaluates: its run against `nextCheckAt` (6.000 rows,
 * frozen `now()`, boundaries ±1 ms) and the concurrent leases are recorded in
 * docs/AUDIT_REPORT.md §10.3 (11.7).
 */

interface Row {
  status: string;
  document_kind: string | null;
  cufe: string;
  dian_status_raw: string | null;
  dian_status_changed: boolean;
  dian_errors: string | null;
}

const { db, queryMock } = vi.hoisted(() => {
  const db = { rows: new Map<string, Row>(), lease: [] as Record<string, unknown>[], calls: [] as { sql: string; params: unknown[] }[] };
  const queryMock = vi.fn(async (sql: string, params: unknown[] = []) => {
    const text = sql.trim();
    db.calls.push({ sql: text, params });
    if (text.startsWith("UPDATE invoices AS i")) return { rowCount: db.lease.length, rows: db.lease };
    if (!text.startsWith("UPDATE invoices SET")) throw new Error(`Unexpected SQL in test: ${text}`);
    const p = (n: string) => params[Number(n) - 1];
    const where = text.slice(text.indexOf("WHERE"));
    const r = db.rows.get(String(params[0]));
    if (!r || !/invoice_id = \$1/.test(where)) return { rowCount: 0, rows: [] };
    const status = where.match(/AND status = \$(\d)/);
    if (status && r.status !== p(status[1])) return { rowCount: 0, rows: [] };
    const kind = where.match(/AND document_kind = \$(\d)/);
    if (kind && r.document_kind !== p(kind[1])) return { rowCount: 0, rows: [] };
    const set = text.slice(text.indexOf("SET"), text.indexOf("WHERE"));
    const next = { ...r };
    const newStatus = set.match(/status = '(\w+)'/);
    if (newStatus) next.status = newStatus[1];
    const cufe = set.match(/cufe = \$(\d)/);
    if (cufe) next.cufe = String(p(cufe[1]));
    const raw = set.match(/dian_status_raw = \$(\d)/);
    if (raw) next.dian_status_raw = p(raw[1]) as string | null;
    if (/dian_status_changed_at = now\(\)/.test(set)) next.dian_status_changed = true;
    if (/dian_errors = NULL/.test(set)) next.dian_errors = null;
    const errors = set.match(/dian_errors = \$(\d)/);
    if (errors) next.dian_errors = String(p(errors[1]));
    db.rows.set(String(params[0]), next);
    return { rowCount: 1, rows: [] };
  });
  return { db, queryMock };
});

vi.mock("@/services/db", () => ({ getPool: () => ({ query: queryMock }) }));

import {
  applyInvoiceStampRead,
  leaseDianCandidates,
  MAX_DIAN_LEASE,
  recordInvoiceStampErrors,
  releaseDianLease,
  statusRawForStore,
  writeStampRead,
} from "@/services/dianStatusStore";
import type { Queryable } from "@/services/db";
import { DRAFT_CHECK_POINTS_MS, DRAFT_GIVE_UP_MS, REJECTED_GIVE_UP_MS, REJECTED_RECHECK_MS } from "@/mappers/dianStatus";

function seed(id: string, row: Partial<Row> & { status: string }) {
  db.rows.set(id, { document_kind: "invoice", cufe: "", dian_status_raw: null, dian_status_changed: false, dian_errors: null, ...row });
}
const read = (statusRaw: string | null, cufe: string | null = null, cude: string | null = null) => ({ statusRaw, cufe, cude });

beforeEach(() => {
  db.rows.clear();
  db.lease = [];
  db.calls = [];
  queryMock.mockClear();
});

describe("leaseDianCandidates", () => {
  it("binds the schedule from the 11.4 constants, never a copy, and caps the limit", async () => {
    await leaseDianCandidates(50);
    const { sql, params } = db.calls[0];
    expect(params).toEqual([DRAFT_GIVE_UP_MS, [...DRAFT_CHECK_POINTS_MS], REJECTED_GIVE_UP_MS, REJECTED_RECHECK_MS, MAX_DIAN_LEASE]);
    expect(sql).not.toMatch(/interval '\d+ (minutes|hours|days)'/);
    expect(sql).toMatch(/LIMIT \$5\s/);
    await leaseDianCandidates(3);
    expect(db.calls[1].params[4]).toBe(3);
  });

  it("stamps the lease in the same statement, skips locked rows and re-checks the picked row", async () => {
    await leaseDianCandidates(5);
    const { sql } = db.calls[0];
    expect(sql).toMatch(/SET dian_checked_at = now\(\), dian_check_count = LEAST\(i\.dian_check_count \+ 1, 32767\)/);
    expect(sql).toMatch(/FOR UPDATE SKIP LOCKED/);
    expect(sql).toMatch(/ORDER BY dian_checked_at ASC NULLS FIRST/);
    // The token is read in µs from Postgres: the replaced stamp in the pick, the new one after the SET.
    expect(sql).toMatch(/SELECT invoice_id, \(extract\(epoch FROM dian_checked_at\) \* 1000000\)::bigint::text AS previous_us/);
    expect(sql).toMatch(/\(extract\(epoch FROM i\.dian_checked_at\) \* 1000000\)::bigint::text AS checked_us, picked\.previous_us/);
    // Same condition inside (pick) and outside (re-check after waiting on a lock).
    // 11.9 — every kind the app writes (a NULL legacy row is never a candidate).
    expect(sql.match(/stamp_requested AND \S*status IN \('Draft', 'Rejected'\)\s+AND \S*document_kind IN \('invoice', 'credit_note', 'partial_credit_note'\)/g)).toHaveLength(2);
    expect(sql).toMatch(/AND i\.stamp_requested AND i\.status IN/);
    // Accepted/Annulled are never named as candidates.
    expect(sql).not.toMatch(/'Accepted'|'Annulled'/);
  });

  it("maps the returned rows with the µs token of this lease and of the check it replaced", async () => {
    db.lease = [
      {
        invoice_id: "F1",
        document_kind: "invoice",
        target_invoice_id: null,
        status: "Rejected",
        emitted_at: "2026-10-01T10:00:00.000Z",
        dian_status_changed_at: "2026-10-02T10:00:00.000Z",
        has_errors: true,
        checked_us: "1791207077352720",
        previous_us: "1791120677352001",
      },
      {
        invoice_id: "NC2",
        document_kind: "partial_credit_note",
        target_invoice_id: "F9",
        status: "Draft",
        emitted_at: new Date("2026-10-06T10:00:00.000Z"),
        dian_status_changed_at: null,
        has_errors: false,
        checked_us: "1791207077352720",
        previous_us: null,
      },
    ];
    expect(await leaseDianCandidates(2)).toEqual([
      {
        invoiceId: "F1",
        kind: "invoice",
        targetInvoiceId: null,
        status: "Rejected",
        emittedAt: new Date("2026-10-01T10:00:00.000Z"),
        statusChangedAt: new Date("2026-10-02T10:00:00.000Z"),
        hasErrors: true,
        token: { checkedUs: "1791207077352720", previousUs: "1791120677352001" },
      },
      {
        invoiceId: "NC2",
        kind: "partial_credit_note",
        targetInvoiceId: "F9",
        status: "Draft",
        emittedAt: new Date("2026-10-06T10:00:00.000Z"),
        statusChangedAt: null,
        hasErrors: false,
        token: { checkedUs: "1791207077352720", previousUs: null },
      },
    ]);
  });

  it.each([0, -1, 1.5, Number.NaN])("refuses limit %s without querying", async (limit) => {
    await expect(leaseDianCandidates(limit)).rejects.toThrow(RangeError);
    expect(queryMock).not.toHaveBeenCalled();
  });
});

describe("applyInvoiceStampRead", () => {
  it("Draft + Accepted with CUFE → Accepted, trimmed CUFE, change stamped, errors cleared", async () => {
    seed("F1", { status: "Draft" });
    const result = await applyInvoiceStampRead({ invoiceId: "F1", previous: "Draft" }, read("Accepted", "  CUFE-1 "));
    expect(result).toEqual({ decision: { write: "accepted", code: "accepted", cufe: "CUFE-1" }, outcome: "accepted" });
    expect(db.rows.get("F1")).toMatchObject({ status: "Accepted", cufe: "CUFE-1", dian_status_raw: "Accepted", dian_status_changed: true });
  });

  it("Rejected (corrected in Siigo Nube) + Accepted → Accepted and the old rejection text goes", async () => {
    seed("F1", { status: "Rejected", dian_errors: "NIT inválido" });
    const result = await applyInvoiceStampRead({ invoiceId: "F1", previous: "Rejected" }, read("Accepted", "CUFE-2"));
    expect(result.outcome).toBe("accepted");
    expect(db.rows.get("F1")).toMatchObject({ status: "Accepted", cufe: "CUFE-2", dian_errors: null });
  });

  it("Draft + Rejected → Rejected with no errors yet (11.8 fetches them), CUFE untouched", async () => {
    seed("F1", { status: "Draft", cufe: "" });
    const result = await applyInvoiceStampRead({ invoiceId: "F1", previous: "Draft" }, read("Rejected"));
    expect(result).toEqual({ decision: { write: "rejected", code: "rejected" }, outcome: "rejected" });
    expect(db.rows.get("F1")).toMatchObject({ status: "Rejected", cufe: "", dian_status_raw: "Rejected", dian_status_changed: true, dian_errors: null });
    expect(db.calls[0].sql).not.toMatch(/cufe =/);
  });

  it.each([
    ["still Draft", "Draft" as const, read("Draft"), "still_draft", "Draft"],
    ["stamp absent", "Draft" as const, "absent" as const, "stamp_absent", "absent"],
    ["unknown status", "Draft" as const, read("accepted", "C"), "unknown_status", "accepted"],
    ["Accepted without CUFE", "Draft" as const, read("Accepted", "  "), "accepted_without_cufe", "Accepted"],
    ["Rejected → Draft", "Rejected" as const, read("Draft"), "still_draft", "Draft"],
    ["already Rejected", "Rejected" as const, read("Rejected"), "already_rejected", "Rejected"],
  ])("%s → only the raw status is recorded", async (_name, previous, stamp, code, raw) => {
    seed("F1", { status: previous, dian_errors: previous === "Rejected" ? "detalle" : null });
    const result = await applyInvoiceStampRead({ invoiceId: "F1", previous }, stamp);
    expect(result.decision.code).toBe(code);
    expect(result.outcome).toBe("recorded");
    expect(db.rows.get("F1")).toMatchObject({ status: previous, dian_status_raw: raw, dian_status_changed: false });
    expect(db.rows.get("F1")?.dian_errors).toBe(previous === "Rejected" ? "detalle" : null);
    expect(db.calls[0].sql).not.toMatch(/status = '|dian_status_changed_at|dian_errors/);
  });

  it("status moved since the read (a pass or the button won) → row_changed, nothing written", async () => {
    seed("F1", { status: "Accepted", cufe: "CUFE-1", dian_status_raw: "Accepted" });
    const result = await applyInvoiceStampRead({ invoiceId: "F1", previous: "Draft" }, read("Rejected"));
    expect(result.outcome).toBe("row_changed");
    expect(db.rows.get("F1")).toMatchObject({ status: "Accepted", cufe: "CUFE-1", dian_status_raw: "Accepted" });
  });

  it("a credit note is never transitioned by the invoice write (11.9: `dianCreditNoteStore` closes its claim)", async () => {
    seed("NC1", { status: "Draft", document_kind: "credit_note" });
    const result = await applyInvoiceStampRead({ invoiceId: "NC1", previous: "Draft" }, read("Accepted", null, "CUDE"));
    expect(result.outcome).toBe("row_changed");
    expect(db.rows.get("NC1")).toMatchObject({ status: "Draft", dian_status_raw: null });
  });

  it("writeStampRead — a credit note is decided with its CUDE and guarded by its own kind", async () => {
    seed("NC1", { status: "Draft", document_kind: "partial_credit_note" });
    const client = { query: queryMock } as unknown as Queryable;
    const wrongKind = await writeStampRead(client, { documentId: "NC1", kind: "credit_note", previous: "Draft" }, read("Accepted", null, "CUDE-1"));
    expect(wrongKind.outcome).toBe("row_changed");
    const result = await writeStampRead(client, { documentId: "NC1", kind: "partial_credit_note", previous: "Draft" }, read("Accepted", null, " CUDE-1 "));
    expect(result).toMatchObject({ outcome: "accepted", decision: { code: "accepted", cufe: "CUDE-1" } });
    expect(db.rows.get("NC1")).toMatchObject({ status: "Accepted", cufe: "CUDE-1", dian_status_changed: true });
  });

  it("missing row → row_changed", async () => {
    expect((await applyInvoiceStampRead({ invoiceId: "nope", previous: "Draft" }, read("Draft"))).outcome).toBe("row_changed");
  });

  it.each(["Accepted", "Annulled", "Borrador"])("previous %s is refused before any query", async (previous) => {
    await expect(applyInvoiceStampRead({ invoiceId: "F1", previous: previous as "Draft" }, read("Accepted", "C"))).rejects.toThrow(RangeError);
    expect(queryMock).not.toHaveBeenCalled();
  });
});

describe("statusRawForStore", () => {
  it("absent → 'absent'; null status → NULL; raw text kept as is", () => {
    expect(statusRawForStore("absent")).toBe("absent");
    expect(statusRawForStore(read(null))).toBeNull();
    expect(statusRawForStore(read(" Accepted "))).toBe(" Accepted ");
  });

  it("cuts at 50 code points (like char_length) and blanks control characters (Postgres refuses NUL)", () => {
    expect(Array.from(statusRawForStore(read("😀".repeat(80))) ?? "")).toHaveLength(50);
    expect(statusRawForStore(read("Acc\u0000ep\nted"))).toBe("Acc ep ted");
  });
});

describe("releaseDianLease", () => {
  const lease = { invoiceId: "F1", token: { checkedUs: "1791207077352720", previousUs: "1791120677352001" } };

  it("restores the replaced stamp only while the row still holds this lease's, and takes the count back", async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [] } as never);
    expect(await releaseDianLease(lease)).toBe("released");
    const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/SET dian_checked_at = 'epoch'::timestamptz \+ \$3::bigint \* interval '1 microsecond'/);
    expect(sql).toMatch(/dian_check_count = GREATEST\(dian_check_count - 1, 0\)/);
    expect(sql).toMatch(/WHERE invoice_id = \$1 AND \(extract\(epoch FROM dian_checked_at\) \* 1000000\)::bigint = \$2::bigint$/);
    expect(params).toEqual(["F1", "1791207077352720", "1791120677352001"]);
  });

  it("a first check goes back to NULL; a stamp that moved → row_changed", async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 0, rows: [] } as never);
    expect(await releaseDianLease({ invoiceId: "F1", token: { checkedUs: "1", previousUs: null } })).toBe("row_changed");
    expect((queryMock.mock.calls[0] as [string, unknown[]])[1][2]).toBeNull();
  });
});

describe("recordInvoiceStampErrors", () => {
  it("writes the text on a Rejected invoice, cut at 2.000 code points", async () => {
    seed("F1", { status: "Rejected" });
    expect(await recordInvoiceStampErrors("F1", "😀".repeat(2100))).toBe("ok");
    expect(Array.from(db.rows.get("F1")?.dian_errors ?? "")).toHaveLength(2000);
  });

  it("blanks NUL (Postgres refuses it) and keeps line breaks", async () => {
    seed("F1", { status: "Rejected" });
    await recordInvoiceStampErrors("F1", "a\u0000b\nc");
    expect(db.rows.get("F1")?.dian_errors).toBe("a b\nc");
  });

  it.each([
    ["no longer Rejected", { status: "Accepted" }],
    ["a credit note", { status: "Rejected", document_kind: "credit_note" }],
  ])("refuses %s", async (_name, row) => {
    seed("F1", row);
    expect(await recordInvoiceStampErrors("F1", "detalle")).toBe("row_changed");
    expect(db.rows.get("F1")?.dian_errors).toBeNull();
  });
});
