import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

vi.mock("@/services/provetAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetAuth")>("@/services/provetAuth");
  return { ...actual, getProvetAccessToken: vi.fn() };
});

vi.mock("@/services/provetApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetApi")>("@/services/provetApi");
  return {
    ...actual,
    fetchConsultations: vi.fn(),
    fetchClientsByIds: vi.fn(),
    fetchPatientsByIds: vi.fn(),
    fetchQueueInvoices: vi.fn(),
    fetchPhoneNumbersByClients: vi.fn(),
    fetchInvoiceRowsForInvoices: vi.fn(),
  };
});

vi.mock("@/mappers/provetToQueue", async () => {
  const actual = await vi.importActual<typeof import("@/mappers/provetToQueue")>("@/mappers/provetToQueue");
  return { ...actual, buildQueueFromProvet: vi.fn(() => []) };
});

import { GET } from "./route";
import { getProvetAccessToken } from "@/services/provetAuth";
import {
  fetchConsultations,
  fetchClientsByIds,
  fetchPatientsByIds,
  fetchQueueInvoices,
  fetchPhoneNumbersByClients,
  fetchInvoiceRowsForInvoices,
  ProvetApiError,
} from "@/services/provetApi";

import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  issueSessionCookie,
  requestWithCookie,
} from "@/test/sessionRequest";

let sessionCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  sessionCookie = await issueSessionCookie(ADMIN_SESSION);
});

function authed(url: string) {
  return requestWithCookie(url, sessionCookie);
}

const rawInvoice = (id: string) => ({
  id,
  url: null,
  client: null,
  status: "3",
  total: 100,
  total_vat: 0,
  total_with_vat: 100,
  consultation: null,
  original_consultation: null,
  invoice_number: null,
  credit_note: false,
});

describe("GET /api/consultations — H-1 (fetchInvoiceRowsForInvoices wiring)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok-123");
    vi.mocked(fetchConsultations).mockResolvedValue([]);
    vi.mocked(fetchClientsByIds).mockResolvedValue([]);
    vi.mocked(fetchPatientsByIds).mockResolvedValue([]);
    vi.mocked(fetchPhoneNumbersByClients).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([]);
  });

  it("calls fetchInvoiceRowsForInvoices with the ids of the fetched invoices, AFTER invoices resolve — never the old whole-table fetchInvoiceRows", async () => {
    vi.mocked(fetchQueueInvoices).mockResolvedValue([rawInvoice("11"), rawInvoice("48")]);
    const res = await GET(authed("http://localhost/api/consultations"));
    expect(res.status).toBe(200);
    expect(fetchInvoiceRowsForInvoices).toHaveBeenCalledTimes(1);
    expect(fetchInvoiceRowsForInvoices).toHaveBeenCalledWith(["11", "48"], "tok-123", expect.anything());
  });

  it("2.10 — /invoice/ is scoped to the window: fetchQueueInvoices gets the window's consultation ids", async () => {
    vi.mocked(fetchConsultations).mockResolvedValue(
      [{ id: "7", client: "https://p/client/1/", patients: ["https://p/patient/2/"] }, { id: "9", client: "https://p/client/1/", patients: [] }] as unknown as Awaited<ReturnType<typeof fetchConsultations>>,
    );
    vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
    const res = await GET(authed("http://localhost/api/consultations"));
    expect(res.status).toBe(200);
    expect(fetchQueueInvoices).toHaveBeenCalledWith(["7", "9"], "tok-123", expect.anything());
  });

  it("2.11 — clients, patients and phones get the ids the window's consultations reference", async () => {
    vi.mocked(fetchConsultations).mockResolvedValue(
      [
        { id: "7", client: "https://p/client/1/", patients: ["https://p/patient/2/", "https://p/patient/3/"] },
        { id: "9", client: "https://p/client/4/", patients: [] },
      ] as unknown as Awaited<ReturnType<typeof fetchConsultations>>,
    );
    vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
    const res = await GET(authed("http://localhost/api/consultations"));
    expect(res.status).toBe(200);
    expect(fetchClientsByIds).toHaveBeenCalledWith(["1", "4"], "tok-123", expect.anything());
    expect(fetchPatientsByIds).toHaveBeenCalledWith(["2", "3"], "tok-123", expect.anything());
    expect(fetchPhoneNumbersByClients).toHaveBeenCalledWith(["1", "4"], "tok-123", expect.anything());
  });

  it("passes an empty id array through when there are no invoices this poll, rather than skipping the call or fetching unfiltered", async () => {
    vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
    const res = await GET(authed("http://localhost/api/consultations"));
    expect(res.status).toBe(200);
    expect(fetchInvoiceRowsForInvoices).toHaveBeenCalledWith([], "tok-123", expect.anything());
  });

  it("fails loudly (502) when the invoice__in batch exceeds H-1's safety ceiling, instead of swallowing the error", async () => {
    vi.mocked(fetchQueueInvoices).mockResolvedValue([rawInvoice("11")]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockRejectedValue(
      new ProvetApiError("invoice_batch_too_large", "techo excedido"),
    );
    const res = await GET(authed("http://localhost/api/consultations"));
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.error.code).toBe("invoice_batch_too_large");
    expect(json.rows).toEqual([]);
  });
});

describe("GET /api/consultations — 2.2 (no consultationitem download)", () => {
  it("never requests /consultationitem/", async () => {
    vi.clearAllMocks();
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok-123");
    vi.mocked(fetchConsultations).mockResolvedValue([]);
    vi.mocked(fetchClientsByIds).mockResolvedValue([]);
    vi.mocked(fetchPatientsByIds).mockResolvedValue([]);
    vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
    vi.mocked(fetchPhoneNumbersByClients).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([]);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const res = await GET(authed("http://localhost/api/consultations"));
    expect(res.status).toBe(200);
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("/consultationitem/"))).toBe(false);
    expect("fetchConsultationItems" in (await import("@/services/provetApi"))).toBe(false);
    fetchSpy.mockRestore();
  });
});

describe("GET /api/consultations — 2.7 (budget and single-flight)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok-123");
    vi.mocked(fetchClientsByIds).mockResolvedValue([]);
    vi.mocked(fetchPatientsByIds).mockResolvedValue([]);
    vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
    vi.mocked(fetchPhoneNumbersByClients).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([]);
  });

  it("3 concurrent GETs share one fan-out (one call per collection)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.mocked(fetchConsultations).mockImplementation(async () => {
      await gate;
      return [];
    });
    const polls = [1, 2, 3].map(() => GET(authed("http://localhost/api/consultations")));
    await new Promise((r) => setTimeout(r, 20));
    release();
    const res = await Promise.all(polls);
    expect(res.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(fetchConsultations).toHaveBeenCalledTimes(1);
    expect(fetchClientsByIds).toHaveBeenCalledTimes(1);
    expect(fetchPatientsByIds).toHaveBeenCalledTimes(1);
    expect(fetchQueueInvoices).toHaveBeenCalledTimes(1);
    expect(fetchPhoneNumbersByClients).toHaveBeenCalledTimes(1);
  });

  it("a rejected flight is not cached: the next poll retries", async () => {
    vi.mocked(fetchConsultations).mockRejectedValueOnce(new ProvetApiError("provet_error", "x"));
    const first = await GET(authed("http://localhost/api/consultations"));
    expect(first.status).toBe(502);
    vi.mocked(fetchConsultations).mockResolvedValue([]);
    const second = await GET(authed("http://localhost/api/consultations"));
    expect(second.status).toBe(200);
    expect(fetchConsultations).toHaveBeenCalledTimes(2);
  });

  it("budget exhausted → 503 JSON queue_time_budget_exhausted, not 502", async () => {
    vi.mocked(fetchConsultations).mockRejectedValue(
      new ProvetApiError("request_budget_exhausted", "sin tiempo"),
    );
    const res = await GET(authed("http://localhost/api/consultations"));
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.error.code).toBe("queue_time_budget_exhausted");
    expect(json.error.message).toMatch(/próximo sondeo/);
    expect(json.rows).toEqual([]);
  });
});
