import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import type { NextRequest } from "next/server";

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query: queryMock }) }));

vi.mock("@/services/provetAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetAuth")>("@/services/provetAuth");
  return { ...actual, getProvetAccessToken: vi.fn() };
});

import { GET, maxDuration } from "./route";
import { getProvetAccessToken } from "@/services/provetAuth";
import { REQUEST_BUDGET_MS } from "@/services/httpTimeout";
import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  EMPLOYEE_SESSION,
  issueSessionCookie,
  requestWithCookie,
  anonymousRequest,
} from "@/test/sessionRequest";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

let adminCookie: string;
let employeeCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  adminCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

const URL_ = "http://localhost/api/stale-pending";
const authed = (cookie: string): NextRequest => requestWithCookie(URL_, cookie, {});

const NOW = Date.parse("2026-10-03T12:00:00Z");
const TEN_DAYS_AGO = new Date(NOW - 10 * 86_400_000).toISOString();

const res = (results: unknown[]): Response =>
  ({
    ok: true, status: 200, headers: { get: () => null },
    json: async () => ({ count: results.length, next: null, previous: null, results }),
  }) as unknown as Response;

const consultation = (id: string) => ({
  id, client: null, patients: [], consultation_items: [], invoice: null, status: "3",
  started: null, finished: TEN_DAYS_AGO, ended: null, created: TEN_DAYS_AGO, modified: TEN_DAYS_AGO,
});
const invoice = (consultationId: string) => ({
  id: `INV-${consultationId}`, url: null, status: "3", total: 100, total_vat: 19, total_with_vat: 119,
  consultation: consultationId, credit_note: false, countersale: false, original_consultation: null, client: null, invoice_number: "F-1",
});
const claimRow = (consultationId: string, status: string) => ({
  consultation_id: consultationId, status, invoice_id: null, claimed_at: new Date(NOW - 9 * 86_400_000), last_error: null,
});

/** Routes Provet GETs by path; records every URL asked for. */
function provet(consultations: unknown[], invoices: unknown[]) {
  fetchMock.mockImplementation(async (url: string) =>
    String(url).includes("/consultation/") ? res(consultations) : res(invoices));
}
const calledPaths = () => fetchMock.mock.calls.map((c) => new URL(String(c[0])).pathname);

beforeEach(() => {
  process.env.PROVET_BASE_URL = "https://api.provet.test";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  queryMock.mockReset();
  fetchMock.mockReset();
  vi.mocked(getProvetAccessToken).mockReset().mockResolvedValue("tok");
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.PROVET_BASE_URL;
});

describe("GET /api/stale-pending (task 2.18)", () => {
  it("401 without a session, 403 for a non-admin", async () => {
    expect((await GET(anonymousRequest("/api/stale-pending"))).status).toBe(401);
    expect((await GET(authed(employeeCookie))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a consultation from 10 days ago with no invoice and no claim → listed", async () => {
    provet([consultation("10")], []);
    queryMock.mockResolvedValue({ rows: [] });
    const body = await (await GET(authed(adminCookie))).json();
    expect(body.stale.map((r: { consultationId: string }) => r.consultationId)).toEqual(["10"]);
    expect(body.count).toBe(1);
    expect(body.meta).toMatchObject({ syncWindowDays: 5, rangeDays: 30, provetConsultations: 1 });
  });

  it("a DIAN claim (emitted) hides it; a Provet invoice alone does not", async () => {
    provet([consultation("10"), consultation("11")], [invoice("10"), invoice("11")]);
    queryMock.mockResolvedValue({ rows: [claimRow("10", "emitted")] });
    const body = await (await GET(authed(adminCookie))).json();
    expect(body.stale.map((r: { consultationId: string }) => r.consultationId)).toEqual(["11"]);
    expect(body.stale[0].provetInvoice).toMatchObject({ id: "INV-11" });
  });

  it("an unknown claim → in its own section, not in stale", async () => {
    provet([consultation("10")], []);
    queryMock.mockResolvedValue({ rows: [claimRow("10", "unknown")] });
    const body = await (await GET(authed(adminCookie))).json();
    expect(body.stale).toEqual([]);
    expect(body.openClaims.map((r: { consultationId: string }) => r.consultationId)).toEqual(["10"]);
  });

  it("queue-window consultations (Provet has no __lte) are dropped before any child read or DB query", async () => {
    const recent = { ...consultation("99"), modified: new Date(NOW - 86_400_000).toISOString() };
    provet([recent, consultation("10")], []);
    queryMock.mockResolvedValue({ rows: [] });
    const body = await (await GET(authed(adminCookie))).json();
    const invoiceUrls = fetchMock.mock.calls.map((c) => decodeURIComponent(String(c[0]))).filter((u) => u.includes("consultation__in"));
    expect(invoiceUrls).toHaveLength(1);
    expect(invoiceUrls[0]).toMatch(/consultation__in=10$/);
    expect(queryMock.mock.calls[0][1]).toEqual([["10"]]);
    expect(body.stale.map((r: { consultationId: string }) => r.consultationId)).toEqual(["10"]);
    expect(body.meta.provetConsultations).toBe(1);
  });

  it("an empty range → only the /consultation/ read: 0 calls to children, no DB read", async () => {
    provet([], []);
    const body = await (await GET(authed(adminCookie))).json();
    expect(calledPaths()).toEqual(["/consultation/"]);
    expect(queryMock).not.toHaveBeenCalled();
    expect(body).toMatchObject({ stale: [], openClaims: [], count: 0 });
  });

  it("reads the bounded range and the invoices by consultation__in", async () => {
    provet([consultation("10")], []);
    queryMock.mockResolvedValue({ rows: [] });
    await GET(authed(adminCookie));
    const urls = fetchMock.mock.calls.map((c) => decodeURIComponent(String(c[0])));
    expect(urls[0]).toContain("modified__gte=2026-08-29 12:00+00:00");
    expect(urls[0]).not.toContain("modified__lte");
    const byIds = urls.find((u) => u.includes("consultation__in"))!;
    expect(byIds).toContain("/invoice/?");
    expect(byIds).toContain("consultation__in=10");
    expect(byIds).not.toContain("modified__gte");
    expect(urls.some((u) => u.includes("credit_note__is=true"))).toBe(true);
  });

  it("Provet failure → 502, never an empty list", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, headers: { get: () => null } } as unknown as Response);
    const r = await GET(authed(adminCookie));
    expect(r.status).toBe(502);
    expect((await r.json()).stale).toBeUndefined();
  });

  it("claims DB failure → 503, never an empty list", async () => {
    provet([consultation("10")], []);
    queryMock.mockRejectedValue(new Error("db down"));
    const r = await GET(authed(adminCookie));
    expect(r.status).toBe(503);
    const json = await r.json();
    expect(json.stale).toBeUndefined();
    // F-02 — the raw database text stays in the server log.
    expect(json.error.message).not.toContain("db down");
  });

  it("pins maxDuration = 300 and the budget fits inside it", () => {
    expect(maxDuration).toBe(300);
    expect(REQUEST_BUDGET_MS).toBeLessThan(maxDuration * 1000);
  });
});
