import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

/**
 * V1.4 (docs/PLAN_VENTAS_MOSTRADOR.md) — `GET /api/consultations` joins the consultations and the counter
 * sales (ventas de mostrador) in one list. Provet, the claims cross and the Siigo index are mocked, as in
 * `route.test.ts`; `buildCounterSaleQueue` and the cutoff/queue-state cross stay real.
 */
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
vi.mock("@/services/provetCounterSales", () => ({ fetchCounterSales: vi.fn() }));
vi.mock("@/mappers/provetToQueue", async () => {
  const actual = await vi.importActual<typeof import("@/mappers/provetToQueue")>("@/mappers/provetToQueue");
  return { ...actual, buildQueueFromProvet: vi.fn(() => []) };
});
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: vi.fn(),
}));
vi.mock("@/services/queueStateStore", async () => {
  const actual = await vi.importActual<typeof import("@/services/queueStateStore")>("@/services/queueStateStore");
  return {
    ...actual,
    readQueueState: vi.fn(async (ids: readonly string[]) => ({
      serverNow: ids.length ? new Date("2026-11-20T15:00:00.000Z") : null,
      rows: new Map(ids.map((id) => [id, { claim: null, history: { hasRows: false, claimRowStatus: null }, lock: null }])),
      billingStartAt: null,
    })),
  };
});
vi.mock("@/services/claimReconciler", () => ({
  runClaimReconciliation: vi.fn(async () => ({})),
  readSiigoRequestCap: vi.fn(async () => 12),
}));
vi.mock("@/services/siigoInvoiceIndex", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoInvoiceIndex")>("@/services/siigoInvoiceIndex");
  return { ...actual, siigoInvoiceIndex: { read: vi.fn(async () => ({ state: "unavailable", snapshot: null })), clear: vi.fn() } };
});

import { GET } from "./route";
import { getProvetAccessToken } from "@/services/provetAuth";
import { fetchConsultations, fetchClientsByIds, fetchPatientsByIds, fetchQueueInvoices, fetchPhoneNumbersByClients, fetchInvoiceRowsForInvoices, ProvetApiError } from "@/services/provetApi";
import { fetchCounterSales, type CounterSaleRead } from "@/services/provetCounterSales";
import { buildQueueFromProvet } from "@/mappers/provetToQueue";
import { readQueueState } from "@/services/queueStateStore";
import { queueReadCache } from "@/services/queueReadCache";
import { queueCutoffFacts } from "@/services/queueStateCross";
import { invoiceRowCache } from "@/services/invoiceRowCache";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema } from "@/schemas/provetApi";
import { TEST_JWT_SECRET, ADMIN_SESSION, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

let cookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cookie = await issueSessionCookie(ADMIN_SESSION);
});

const sale = provetInvoiceRawSchema.parse({
  id: "9001",
  url: "https://p/invoice/9001/",
  client: "https://p/client/5/",
  status: "3",
  total: 100,
  total_vat: 0,
  total_with_vat: 100,
  consultation: null,
  original_consultation: null,
  invoice_number: "11260000001",
  invoice_date: "2026-11-19",
  credit_note: false,
  countersale: true,
});
const saleRow = provetInvoiceRowRawSchema.parse({
  id: "r1", invoice: "https://p/invoice/9001/", name: "Concentrado", quantity: 1, sum_total: 100,
});
const read = (over: Partial<CounterSaleRead> = {}): CounterSaleRead => ({
  finalized: [sale], drafts: [], clients: [], phones: [], rows: [saleRow], ...over,
});
// A consultation row as `buildQueueFromProvet` returns it; only what the cross reads.
const consultationRow = { id: "11260000002", consultationId: "7", invoiceId: "9002", finalizedAt: null, items: [], total: 0 };

beforeEach(() => {
  queueReadCache.clear();
  invoiceRowCache.clear();
  queueCutoffFacts.clear();
  vi.clearAllMocks();
  vi.mocked(getProvetAccessToken).mockResolvedValue("tok");
  vi.mocked(fetchConsultations).mockResolvedValue([]);
  vi.mocked(fetchClientsByIds).mockResolvedValue([]);
  vi.mocked(fetchPatientsByIds).mockResolvedValue([]);
  vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
  vi.mocked(fetchPhoneNumbersByClients).mockResolvedValue([]);
  vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([]);
  vi.mocked(buildQueueFromProvet).mockReset().mockReturnValue([consultationRow] as never);
  vi.mocked(fetchCounterSales).mockResolvedValue(read());
});

const get = () => GET(requestWithCookie("http://localhost/api/consultations", cookie));

describe("GET /api/consultations — V1.4 (consultas + ventas de mostrador)", () => {
  it("one list: the consultation rows first, then the counter sales; count and meta agree", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.rows.map((r: { id: string }) => r.id)).toEqual(["11260000002", "11260000001"]);
    expect(json.count).toBe(2);
    expect(json.meta.provetConsultations).toBe(0);
    const s = json.rows[1];
    expect(s.consultationId).toBeNull();
    expect(s.invoiceId).toBe("9001");
    expect(s.total).toBe(100);
    expect(s.items).toHaveLength(1);
  });

  it("the sale goes through the same per-request cross: queueState is set and the queue-state facts remember it", async () => {
    const res = await get();
    const json = await res.json();
    expect(json.meta.queueState).toBe("ok");
    expect(vi.mocked(readQueueState).mock.calls[0]?.[0]).toEqual(["11260000002", "11260000001"]);
    expect(json.rows[1].queueState).not.toBeUndefined();
  });

  it("the sales read is cached with the consultations (one fan-out per TTL), never read twice by two polls", async () => {
    await get();
    await get();
    expect(fetchCounterSales).toHaveBeenCalledTimes(1);
    expect(fetchCounterSales).toHaveBeenCalledWith("tok", expect.anything());
  });

  it("only sales, no consultations: the queue still lists them", async () => {
    vi.mocked(buildQueueFromProvet).mockReturnValue([]);
    const json = await (await get()).json();
    expect(json.rows.map((r: { id: string }) => r.id)).toEqual(["11260000001"]);
  });

  it("fails loudly (502, no partial list) when the sales read fails: never a queue without them", async () => {
    vi.mocked(fetchCounterSales).mockRejectedValue(new ProvetApiError("too_many_pages", "demasiadas páginas"));
    const res = await get();
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.error.code).toBe("too_many_pages");
    expect(json.rows).toEqual([]);
  });

  it("a sale with no valid date fails loudly (502), never a row dated «now»", async () => {
    vi.mocked(fetchCounterSales).mockResolvedValue(read({ finalized: [{ ...sale, invoice_date: null, modified: null }] }));
    const res = await get();
    expect(res.status).toBe(502);
  });
});
