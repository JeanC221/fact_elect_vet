import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

const { queryMock, connectMock, clientQueryMock, clientReleaseMock } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  connectMock: vi.fn(),
  clientQueryMock: vi.fn(),
  clientReleaseMock: vi.fn(),
}));
vi.mock("@/services/db", () => ({
  getPool: () => ({
    query: queryMock,
    connect: connectMock,
  }),
}));

import * as route from "./route";

const { GET } = route;

import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  issueSessionCookie,
  requestWithCookie,
} from "@/test/sessionRequest";

/**
 * D0 added a session guard to every route handler, so these tests now send a
 * genuinely signed cookie. An admin session is used because it satisfies both
 * `requireSession` and `requireAdmin`; the role boundary itself is covered by
 * `proxy.test.ts` and, for the emission-mode asymmetry, by the dedicated
 * employee cases in `src/app/api/emission-mode/route.test.ts`.
 */
let sessionCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  sessionCookie = await issueSessionCookie(ADMIN_SESSION);
});

/** Authenticated request builder — same signature as the plain `new Request`. */
function authed(url: string, init: RequestInit = {}) {
  return requestWithCookie(url, sessionCookie, init);
}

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

/** Build a fake pg row matching what the SELECT query returns. */
function rowOf(entry: typeof entryA | typeof entryB | { invoiceId: string; invoiceNumber?: string; cufe: string; status: "Accepted" | "Draft" | "Rejected" | "Annulled"; consultationId: string; paymentMethod: string; emittedAt: string; observations?: string; patientName?: string }, createdAt: string) {
  return {
    invoice_id: entry.invoiceId,
    invoice_number: entry.invoiceNumber ?? null,
    cufe: entry.cufe,
    status: entry.status,
    consultation_id: entry.consultationId,
    payment_method: entry.paymentMethod,
    observations: "observations" in entry ? (entry as { observations?: string }).observations ?? null : null,
    emitted_at: new Date(entry.emittedAt),
    patient_name: "patientName" in entry ? (entry as { patientName?: string }).patientName ?? null : null,
    form_snapshot: null,
    created_at: new Date(createdAt),
  };
}

beforeEach(() => {
  queryMock.mockReset();
  connectMock.mockReset();
  clientQueryMock.mockReset();
  clientReleaseMock.mockReset();
  connectMock.mockResolvedValue({ query: clientQueryMock, release: clientReleaseMock });
  clientQueryMock.mockResolvedValue({ rowCount: 1, rows: [] }); // default: BEGIN/INSERT/COMMIT all succeed
});

describe("GET /api/invoice-history", () => {
  it("returns an empty array when no rows exist yet", async () => {
    queryMock.mockResolvedValue({ rowCount: 0, rows: [] });
    const res = await GET(authed("http://localhost/api/invoice-history"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toEqual([]);
  });

  it("reads and returns the saved history in insertion order", async () => {
    queryMock.mockResolvedValue({ rowCount: 1, rows: [rowOf(entryA, "2026-08-31T00:00:00.000Z")] });
    const res = await GET(authed("http://localhost/api/invoice-history"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toEqual([entryA]);
  });

  it("task 11.6 — the SELECT reads the T11 columns", async () => {
    queryMock.mockResolvedValue({ rowCount: 0, rows: [] });
    await GET(authed("http://localhost/api/invoice-history"));
    const sql = String(queryMock.mock.calls[0][0]);
    for (const col of ["stamp_requested", "document_kind", "target_invoice_id", "dian_status_raw", "dian_checked_at", "dian_errors"]) {
      expect(sql).toContain(col);
    }
  });

  it("task 11.6 — a pre-T11 row (all T11 columns NULL) still validates, without those fields", async () => {
    const legacy = {
      ...rowOf(entryA, "2026-08-31T00:00:00.000Z"),
      stamp_requested: null, document_kind: null, target_invoice_id: null,
      dian_status_raw: null, dian_checked_at: null, dian_errors: null, dian_check_count: 0,
    };
    queryMock.mockResolvedValue({ rowCount: 1, rows: [legacy] });
    const res = await GET(authed("http://localhost/api/invoice-history"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([entryA]);
  });

  it("task 11.6 — a T11 row returns stamp requested, kind, target and the DIAN fields", async () => {
    const row = {
      ...rowOf(entryB, "2026-08-31T01:00:00.000Z"),
      stamp_requested: true, document_kind: "credit_note", target_invoice_id: "INV-7751",
      dian_status_raw: "Rejected", dian_checked_at: new Date("2026-10-05T00:00:00.000Z"), dian_errors: "Regla FAK24",
    };
    queryMock.mockResolvedValue({ rowCount: 1, rows: [row] });
    const res = await GET(authed("http://localhost/api/invoice-history"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      {
        ...entryB,
        stampRequested: true, documentKind: "credit_note", targetInvoiceId: "INV-7751",
        dianStatusRaw: "Rejected", dianCheckedAt: "2026-10-05T00:00:00.000Z", dianErrors: "Regla FAK24",
      },
    ]);
  });

  it("returns 503 (not a silent 200 empty array) when the read genuinely fails", async () => {
    queryMock.mockRejectedValue(new Error("network blip"));
    const res = await GET(authed("http://localhost/api/invoice-history"));
    const json = await res.json();
    expect(res.status).toBe(503);
    expect(json).toEqual([]);
  });
});

describe("PUT /api/invoice-history", () => {
  // Without an exported PUT handler, Next.js answers 405 to every role.
  it("is not exported (405 for any role) and never touches the database", async () => {
    expect("PUT" in route).toBe(false);
    expect(connectMock).not.toHaveBeenCalled();
    expect(queryMock).not.toHaveBeenCalled();
  });
});
