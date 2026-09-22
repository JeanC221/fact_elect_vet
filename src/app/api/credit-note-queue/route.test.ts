import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema } from "@/schemas/provetApi";

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query: queryMock }) }));
vi.mock("@/services/provetAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetAuth")>("@/services/provetAuth");
  return { ...actual, getProvetAccessToken: vi.fn() };
});
vi.mock("@/services/provetApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetApi")>("@/services/provetApi");
  return { ...actual, fetchInvoices: vi.fn(), fetchInvoiceRowsForInvoices: vi.fn() };
});
vi.mock("@/services/creditNoteClaims", async () => {
  const actual = await vi.importActual<typeof import("@/services/creditNoteClaims")>("@/services/creditNoteClaims");
  return { ...actual, listCreditNoteClaims: vi.fn() };
});

import { GET } from "./route";
import { alertBusinessDays } from "@/mappers/creditNoteQueue";
import { getProvetAccessToken } from "@/services/provetAuth";
import { fetchInvoices, fetchInvoiceRowsForInvoices, ProvetApiError } from "@/services/provetApi";
import { listCreditNoteClaims } from "@/services/creditNoteClaims";
import { TEST_JWT_SECRET, EMPLOYEE_SESSION, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

const B = "https://provet.example/api/0.1";
const ORIGINAL = provetInvoiceRawSchema.parse({ id: 50, url: `${B}/invoice/50/`, status: 3, consultation: `${B}/consultation/7/`, total_with_vat: 300, credit_note: false });
const OTHER = provetInvoiceRawSchema.parse({ id: 80, url: `${B}/invoice/80/`, status: 3, consultation: `${B}/consultation/9/`, total_with_vat: 10, credit_note: false });
const NC = provetInvoiceRawSchema.parse({ id: 60, url: `${B}/invoice/60/`, status: 3, consultation: null, original_consultation: `${B}/consultation/7/`, total_with_vat: -100, credit_note: true, invoice_date: new Date().toISOString() });
const rows = [
  provetInvoiceRowRawSchema.parse({ url: `${B}/invoicerow/501/`, invoice: `${B}/invoice/50/`, item: `${B}/item/11/`, name: "C", quantity: 1, sum_total: 100 }),
  provetInvoiceRowRawSchema.parse({ url: `${B}/invoicerow/502/`, invoice: `${B}/invoice/50/`, item: `${B}/item/12/`, name: "V", quantity: 2, sum_total: 200 }),
  provetInvoiceRowRawSchema.parse({ url: `${B}/invoicerow/601/`, invoice: `${B}/invoice/60/`, name: "C", quantity: -1, sum_total: -100, credited_invoicerow: `${B}/invoicerow/501/` }),
];

let cookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cookie = await issueSessionCookie(EMPLOYEE_SESSION);
});
const get = () => GET(requestWithCookie("http://localhost/api/credit-note-queue", cookie));

beforeEach(() => {
  vi.clearAllMocks();
  queryMock.mockResolvedValue({ rowCount: 1, rows: [{ consultation_id: "7", status: "emitted", invoice_id: "GUID-50" }] });
  vi.mocked(listCreditNoteClaims).mockResolvedValue([]);
  vi.mocked(getProvetAccessToken).mockResolvedValue("tok");
  vi.mocked(fetchInvoices).mockResolvedValue([ORIGINAL, OTHER, NC]);
  vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue(rows);
});
afterEach(() => {
  delete process.env.CREDIT_NOTE_ALERT_BUSINESS_DAYS;
});

describe("GET /api/credit-note-queue", () => {
  it("returns the ready credit note with its lines and the alert threshold", async () => {
    const res = await get();
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.items).toHaveLength(1);
    expect(json.items[0]).toMatchObject({ provetCreditNoteId: "60", state: "ready", siigoInvoiceId: "GUID-50" });
    expect(json.meta).toMatchObject({ alertBusinessDays: 3, overdue: 0 });
  });

  it("reads invoice_claims read-only and fetches rows only for credit notes and THEIR consultations' invoices", async () => {
    await get();
    expect(String(queryMock.mock.calls[0][0])).toMatch(/^SELECT consultation_id, status, invoice_id FROM invoice_claims/);
    const ids = vi.mocked(fetchInvoiceRowsForInvoices).mock.calls[0][0];
    expect([...ids].sort()).toEqual(["50", "60"]);
  });

  it("no credit notes in Provet → empty queue, no row fetch", async () => {
    vi.mocked(fetchInvoices).mockResolvedValue([ORIGINAL]);
    const json = await (await get()).json();
    expect(json.items).toEqual([]);
    expect(fetchInvoiceRowsForInvoices).not.toHaveBeenCalled();
  });

  it("storage down → 503, never an empty queue that would read as 'nothing pending'", async () => {
    queryMock.mockRejectedValue(new Error("connection terminated"));
    const res = await get();
    expect(res.status).toBe(503);
  });

  it("Provet down → 502, never an empty queue", async () => {
    vi.mocked(fetchInvoices).mockRejectedValue(new ProvetApiError("request_failed", "boom"));
    const res = await get();
    expect(res.status).toBe(502);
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
