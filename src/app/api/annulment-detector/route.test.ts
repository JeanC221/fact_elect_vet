import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import type { NextRequest } from "next/server";

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query: queryMock }) }));

vi.mock("@/services/provetAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetAuth")>("@/services/provetAuth");
  return { ...actual, getProvetAccessToken: vi.fn() };
});

vi.mock("@/services/provetApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetApi")>("@/services/provetApi");
  return { ...actual, fetchCreditNotesInProvet: vi.fn() };
});

import { GET } from "./route";
import { getProvetAccessToken, ProvetAuthError } from "@/services/provetAuth";
import { fetchCreditNotesInProvet, ProvetApiError } from "@/services/provetApi";

import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  EMPLOYEE_SESSION,
  issueSessionCookie,
  requestWithCookie,
  anonymousRequest,
} from "@/test/sessionRequest";

let adminCookie: string;
let employeeCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  adminCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

function authed(cookie: string, url = "http://localhost/api/annulment-detector"): NextRequest {
  return requestWithCookie(url, cookie, {});
}

beforeEach(() => {
  queryMock.mockReset();
  vi.mocked(getProvetAccessToken).mockReset();
  vi.mocked(fetchCreditNotesInProvet).mockReset();
});

const creditNote = (consultationId: string, id = "NC-1") => ({
  id,
  url: `https://api.provet.test/invoice/${id}/`,
  status: "3",
  total: 125,
  total_vat: 0,
  total_with_vat: 125,
  consultation: null,
  credit_note: true,
  countersale: false,
  original_consultation: `https://api.provet.test/consultation/${consultationId}/`,
  client: null,
  invoice_number: null,
});

describe("GET /api/annulment-detector", () => {
  it("returns 401 without a session", async () => {
    const res = await GET(anonymousRequest("/api/annulment-detector"));
    expect(res.status).toBe(401);
  });

  it("returns 403 for a non-admin session — this is an admin-only detector", async () => {
    const res = await GET(authed(employeeCookie));
    expect(res.status).toBe(403);
  });

  it("reports a candidate: Provet credit note + non-Annulled local invoice for the same consultation", async () => {
    queryMock.mockResolvedValue({
      rows: [{ consultation_id: "8", invoice_id: "SIIGO-500", status: "Accepted" }],
    });
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok");
    vi.mocked(fetchCreditNotesInProvet).mockResolvedValue([creditNote("8") as never]);

    const res = await GET(authed(adminCookie));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.count).toBe(1);
    expect(json.candidates).toEqual([
      { consultationId: "8", localInvoiceId: "SIIGO-500", provetCreditNoteId: "NC-1", detectedAt: null, invoicePaymentMode: "unknown" },
    ]);
  });

  it("NP6: each candidate carries the payment mode stored on ITS local invoice (same query, never the browser)", async () => {
    queryMock.mockImplementation(async (sql: string) =>
      sql.includes("FROM credit_note_claims")
        ? { rowCount: 0, rows: [] }
        : {
            rows: [
              { consultation_id: "8", invoice_id: "SIIGO-500", status: "Accepted", payment_mode: "contado" },
              { consultation_id: "9", invoice_id: "SIIGO-501", status: "Accepted", payment_mode: "credito" },
              { consultation_id: "10", invoice_id: "SIIGO-502", status: "Accepted", payment_mode: null },
            ],
          },
    );
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok");
    vi.mocked(fetchCreditNotesInProvet).mockResolvedValue([creditNote("8", "NC-1"), creditNote("9", "NC-2"), creditNote("10", "NC-3")] as never);
    const json = await (await GET(authed(adminCookie))).json();
    const modes = Object.fromEntries(json.candidates.map((c: { consultationId: string; invoicePaymentMode: string }) => [c.consultationId, c.invoicePaymentMode]));
    expect(modes).toEqual({ "8": "contado", "9": "credito", "10": "unknown" });
    expect(String(queryMock.mock.calls.find(([sql]) => String(sql).includes("FROM invoices"))?.[0])).toContain("payment_mode");
  });

  it("C-19: omits a Provet credit note that already has a credit_note_claims row (partial flow owns it)", async () => {
    queryMock.mockImplementation(async (sql: string) =>
      sql.includes("FROM credit_note_claims")
        ? { rowCount: 1, rows: [{ provet_credit_note_id: "NC-1", original_consultation_id: "8", siigo_invoice_id: "SIIGO-500", status: "resolved", siigo_credit_note_id: "S-NC", dian_reason: 1, amount_cents: "100", claimed_at: new Date(), resolved_at: new Date(), last_error: null }] }
        : { rowCount: 1, rows: [{ consultation_id: "8", invoice_id: "SIIGO-500", status: "Accepted" }] },
    );
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok");
    vi.mocked(fetchCreditNotesInProvet).mockResolvedValue([creditNote("8") as never]);
    const json = await (await GET(authed(adminCookie))).json();
    expect(json.count).toBe(0);
  });

  it("omits a consultation whose local invoice is already Annulled — Jean's explicit adjustment", async () => {
    queryMock.mockResolvedValue({
      rows: [{ consultation_id: "8", invoice_id: "SIIGO-500", status: "Annulled" }],
    });
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok");
    vi.mocked(fetchCreditNotesInProvet).mockResolvedValue([creditNote("8") as never]);

    const res = await GET(authed(adminCookie));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.candidates).toEqual([]);
    expect(json.count).toBe(0);
  });

  it("returns an empty list, not an error, when Provet reports no credit notes at all", async () => {
    queryMock.mockResolvedValue({ rows: [] });
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok");
    vi.mocked(fetchCreditNotesInProvet).mockResolvedValue([]);

    const res = await GET(authed(adminCookie));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.candidates).toEqual([]);
    expect(json.count).toBe(0);
  });

  it("returns 502 when Provet auth fails, without ever querying the database result as trustworthy", async () => {
    queryMock.mockResolvedValue({ rows: [] });
    vi.mocked(getProvetAccessToken).mockRejectedValue(new ProvetAuthError("auth_failed", "Credenciales de Provet inválidas."));

    const res = await GET(authed(adminCookie));
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.error.code).toBe("auth_failed");
  });

  it("returns 502 when the Provet API call fails", async () => {
    queryMock.mockResolvedValue({ rows: [] });
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok");
    vi.mocked(fetchCreditNotesInProvet).mockRejectedValue(new ProvetApiError("request_failed", "Provet /invoice/ falló."));

    const res = await GET(authed(adminCookie));
    expect(res.status).toBe(502);
  });

  it("returns 503 when the local invoices query fails, without ever calling Provet", async () => {
    queryMock.mockRejectedValue(new Error("connection terminated"));

    const res = await GET(authed(adminCookie));
    expect(res.status).toBe(503);
    expect(getProvetAccessToken).not.toHaveBeenCalled();
    // F-02 — the raw database text stays in the server log.
    expect((await res.json()).error.message).not.toContain("connection terminated");
  });

  it("includes syncWindowDays in meta so the UI can explain an empty list", async () => {
    process.env.PROVET_SYNC_WINDOW_DAYS = "45";
    queryMock.mockResolvedValue({ rows: [] });
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok");
    vi.mocked(fetchCreditNotesInProvet).mockResolvedValue([]);

    const res = await GET(authed(adminCookie));
    const json = await res.json();
    expect(json.meta.syncWindowDays).toBe(45);
    delete process.env.PROVET_SYNC_WINDOW_DAYS;
  });
});
