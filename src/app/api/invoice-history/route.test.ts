import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

/** Fake pool: every read goes through `connect()` (READ ONLY transaction of `invoiceHistoryRead.ts`). */
const { fake } = vi.hoisted(() => ({
  fake: {
    log: [] as { sql: string; params?: unknown[] }[],
    rows: [] as Record<string, unknown>[],
    total: 0,
    rejected: 0,
    fail: false,
    poolQuery: vi.fn(),
  },
}));
vi.mock("@/services/db", () => ({
  getPool: () => ({
    query: fake.poolQuery,
    connect: async () => {
      if (fake.fail) throw new Error("network blip");
      return {
        query: async (sql: string, params?: unknown[]) => {
          fake.log.push({ sql, params });
          if (/count\(\*\) AS total/.test(sql)) return { rows: [{ total: String(fake.total), rejected: String(fake.rejected) }] };
          if (/^SELECT invoice_id/.test(sql)) return { rows: fake.rows };
          return { rows: [] };
        },
        release: () => {},
      };
    },
  }),
}));

import * as route from "./route";
import { DIAN_VIEW_LIMIT, DIAN_VIEW_SQL, LEGACY_HISTORY_SQL } from "@/services/invoiceHistoryRead";
import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  EMPLOYEE_SESSION,
  anonymousRequest,
  issueSessionCookie,
  requestWithCookie,
} from "@/test/sessionRequest";

const { GET } = route;

let adminCookie: string;
let employeeCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  adminCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

const authed = (url: string) => requestWithCookie(url, employeeCookie);

const entryA = {
  invoiceId: "INV-7751", invoiceNumber: "1234", cufe: "CUFE-abc123",
  status: "Accepted" as const, consultationId: "CON-001", paymentMethod: "Efectivo",
  emittedAt: "2026-08-31T00:00:00.000Z",
};
const entryB = {
  invoiceId: "INV-9002", invoiceNumber: "1235", cufe: "CUFE-def456",
  status: "Accepted" as const, consultationId: "CON-002", paymentMethod: "Davivienda",
  emittedAt: "2026-08-31T01:00:00.000Z",
};

/** A pg row as the SELECT returns it. */
function rowOf(entry: typeof entryA, over: Record<string, unknown> = {}) {
  return {
    invoice_id: entry.invoiceId,
    invoice_number: entry.invoiceNumber,
    cufe: entry.cufe,
    status: entry.status,
    consultation_id: entry.consultationId,
    payment_method: entry.paymentMethod,
    observations: null,
    emitted_at: new Date(entry.emittedAt),
    patient_name: null,
    form_snapshot: null,
    created_at: new Date(entry.emittedAt),
    stamp_requested: null,
    document_kind: null,
    target_invoice_id: null,
    dian_status_raw: null,
    dian_checked_at: null,
    dian_errors: null,
    ...over,
  };
}

const dataQueries = () => fake.log.filter((q) => /^SELECT/.test(q.sql));

beforeEach(() => {
  fake.log = [];
  fake.rows = [];
  fake.total = 0;
  fake.rejected = 0;
  fake.fail = false;
  fake.poolQuery.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/invoice-history — session", () => {
  it("without a session ⇒ 401 and no read", async () => {
    const res = await GET(anonymousRequest("/api/invoice-history?page=1"));
    expect(res.status).toBe(401);
    expect(fake.log).toEqual([]);
  });

  it("an employee session is enough (the dashboard reads it)", async () => {
    const res = await GET(authed("http://localhost/api/invoice-history?page=1"));
    expect(res.status).toBe(200);
  });
});

describe("GET /api/invoice-history — transition contract (no parameters)", () => {
  it("returns an empty array when no rows exist yet", async () => {
    const res = await GET(authed("http://localhost/api/invoice-history"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it("returns the whole history as an array, with the legacy SQL (created_at ASC)", async () => {
    fake.rows = [rowOf(entryA), rowOf(entryB)];
    const res = await GET(authed("http://localhost/api/invoice-history"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([entryA, entryB]);
    expect(dataQueries().map((q) => q.sql)).toEqual([LEGACY_HISTORY_SQL]);
  });

  it("the legacy SELECT reads the T11 columns, oldest first, with no LIMIT (literal check, not the constant)", () => {
    for (const col of ["stamp_requested", "document_kind", "target_invoice_id", "dian_status_raw", "dian_checked_at", "dian_errors", "dian_status_changed_at"]) {
      expect(LEGACY_HISTORY_SQL).toContain(col);
    }
    expect(LEGACY_HISTORY_SQL).toMatch(/ FROM invoices ORDER BY created_at ASC$/);
  });

  it("an invalid row is dropped; the rest still comes out (D4)", async () => {
    fake.rows = [rowOf(entryA, { status: "Bogus" }), rowOf(entryB)];
    const res = await GET(authed("http://localhost/api/invoice-history"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([entryB]);
  });

  it("a T11 row returns stamp requested, kind, target and the DIAN fields", async () => {
    fake.rows = [
      rowOf(entryB, {
        stamp_requested: true, document_kind: "credit_note", target_invoice_id: "INV-7751",
        dian_status_raw: "Rejected", dian_checked_at: new Date("2026-10-05T00:00:00.000Z"), dian_errors: "Regla FAK24",
      }),
    ];
    const res = await GET(authed("http://localhost/api/invoice-history"));
    expect(await res.json()).toEqual([
      {
        ...entryB,
        stampRequested: true, documentKind: "credit_note", targetInvoiceId: "INV-7751",
        dianStatusRaw: "Rejected", dianCheckedAt: "2026-10-05T00:00:00.000Z", dianErrors: "Regla FAK24",
      },
    ]);
  });

  it("an unknown parameter alone keeps the transition contract", async () => {
    fake.rows = [rowOf(entryA)];
    const res = await GET(authed("http://localhost/api/invoice-history?_=123"));
    expect(await res.json()).toEqual([entryA]);
  });

  it("a database failure ⇒ 503 with the same `[]` body as before (never 200)", async () => {
    fake.fail = true;
    const res = await GET(authed("http://localhost/api/invoice-history"));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual([]);
  });
});

describe("GET /api/invoice-history — paginated contract", () => {
  it("returns the page with total, counts and skipped", async () => {
    fake.rows = [rowOf(entryB), rowOf(entryA, { status: "Bogus" })];
    fake.total = 17;
    fake.rejected = 2;
    const res = await GET(authed("http://localhost/api/invoice-history?page=2&pageSize=15"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      entries: [entryB], total: 17, page: 2, pageSize: 15, counts: { rejected: 2 }, skipped: 1,
    });
    const page = dataQueries().find((q) => /LIMIT/.test(q.sql));
    expect(page?.params).toEqual([15, 15]);
  });

  it("filters, search and sort travel to SQL as parameters / whitelist", async () => {
    await GET(authed("http://localhost/api/invoice-history?status=Rejected&q=50%25&sort=total&dir=asc&pageSize=25"));
    const page = dataQueries().find((q) => /LIMIT/.test(q.sql));
    expect(page?.params).toEqual(["Rejected", "%50\\%%", 25, 0]);
    expect(page?.sql).toContain("ORDER BY (CASE WHEN form_snapshot->>'paidAmount'");
    expect(page?.sql).not.toContain("50");
  });

  it("any known parameter, even blank, selects the paginated contract with its defaults", async () => {
    const res = await GET(authed("http://localhost/api/invoice-history?q="));
    expect(await res.json()).toMatchObject({ page: 1, pageSize: 15, entries: [] });
  });

  it.each([
    "page=0",
    "page=abc",
    "page=1.5",
    "pageSize=20",
    "pageSize=100",
    "status=Pending",
    "sort=cufe",
    "sort=created_at;DROP TABLE invoices",
    "dir=up",
    `q=${"x".repeat(101)}`,
  ])("400 on %s, without touching the database", async (qs) => {
    const res = await GET(authed(`http://localhost/api/invoice-history?${qs}`));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_query");
    expect(fake.log).toEqual([]);
  });

  it("the 400 names the invalid fields", async () => {
    const res = await GET(authed("http://localhost/api/invoice-history?page=0&dir=up"));
    expect((await res.json()).error.message).toBe("Parámetros del historial inválidos: page, dir.");
  });

  it("a database failure ⇒ 503 database_unavailable, never an empty page", async () => {
    fake.fail = true;
    const res = await GET(authed("http://localhost/api/invoice-history?page=1"));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("database_unavailable");
  });
});

describe("GET /api/invoice-history?view=dian", () => {
  it("returns the non-accepted documents with `truncated`", async () => {
    fake.rows = [rowOf(entryA, { status: "Rejected" })];
    const res = await GET(authed("http://localhost/api/invoice-history?view=dian"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ entries: [{ ...entryA, status: "Rejected" }], truncated: false, skipped: 0 });
    expect(dataQueries().map((q) => q.sql)).toEqual([DIAN_VIEW_SQL]);
    expect(DIAN_VIEW_SQL).toContain("WHERE (status = 'Rejected' OR (status = 'Draft' AND stamp_requested IS TRUE))");
    expect(DIAN_VIEW_SQL).toMatch(/ORDER BY created_at DESC, invoice_id DESC LIMIT 501$/);
  });

  it("more rows than the cap ⇒ truncated", async () => {
    fake.rows = Array.from({ length: DIAN_VIEW_LIMIT + 1 }, (_, i) =>
      rowOf({ ...entryA, invoiceId: `INV-${i}` }, { status: "Rejected" }),
    );
    const json = await (await GET(authed("http://localhost/api/invoice-history?view=dian"))).json();
    expect(json.truncated).toBe(true);
    expect(json.entries).toHaveLength(DIAN_VIEW_LIMIT);
  });

  it.each(["view=all", "view=", "view=dian&page=2", "view=dian&status=Draft"])("400 on %s", async (qs) => {
    const res = await GET(authed(`http://localhost/api/invoice-history?${qs}`));
    expect(res.status).toBe(400);
    expect(fake.log).toEqual([]);
  });

  it("a database failure ⇒ 503", async () => {
    fake.fail = true;
    const res = await GET(authed("http://localhost/api/invoice-history?view=dian"));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("database_unavailable");
  });
});

describe("other methods", () => {
  // Without an exported handler, Next.js answers 405 to every role.
  it("only GET is exported and nothing touches the pool directly", async () => {
    expect(Object.keys(route).filter((k) => /^[A-Z]+$/.test(k))).toEqual(["GET"]);
    await GET(requestWithCookie("http://localhost/api/invoice-history?page=1", adminCookie));
    expect(fake.poolQuery).not.toHaveBeenCalled();
  });
});
