import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";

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

/** Task 6.10 — `after()` only queues, as Next does until the response is out; `runAfter()` runs the queue. */
const afterQueue = vi.hoisted(() => ({ tasks: [] as (() => Promise<unknown>)[] }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => {
    afterQueue.tasks.push(task);
  },
}));
async function runAfter() {
  for (const task of afterQueue.tasks.splice(0)) await task();
}

vi.mock("@/services/claimReconciler", () => ({
  runClaimReconciliation: vi.fn(async () => ({})),
  readSiigoRequestCap: vi.fn(async () => 12),
}));

import { NextRequest } from "next/server";
import { GET } from "./route";
import { runClaimReconciliation, readSiigoRequestCap } from "@/services/claimReconciler";
import { resetQueueReconcileThrottle } from "@/services/queueReconcileTrigger";
import { getProvetAccessToken } from "@/services/provetAuth";
import {
  fetchConsultations,
  fetchClientsByIds,
  fetchPatientsByIds,
  fetchQueueInvoices,
  fetchPhoneNumbersByClients,
  fetchInvoiceRowsForInvoices,
  syncWindowDays,
  ProvetApiError,
} from "@/services/provetApi";
import { buildQueueFromProvet } from "@/mappers/provetToQueue";

import { queueReadCache, QUEUE_CACHE_TTL_MS } from "@/services/queueReadCache";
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

// Task 2.15 — the queue read is cached per instance; every test starts cold.
// Task 6.10 — so does the per-instance reconciliation slot.
beforeEach(() => {
  queueReadCache.clear();
  resetQueueReconcileThrottle();
  afterQueue.tasks.length = 0;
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

describe("GET /api/consultations — 2.15 (shared TTL cache of the Provet read)", () => {
  const savedWindow = process.env.PROVET_SYNC_WINDOW_DAYS;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok-123");
    vi.mocked(fetchConsultations).mockResolvedValue([]);
    vi.mocked(fetchClientsByIds).mockResolvedValue([]);
    vi.mocked(fetchPatientsByIds).mockResolvedValue([]);
    vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
    vi.mocked(fetchPhoneNumbersByClients).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([]);
  });
  afterEach(() => {
    vi.useRealTimers();
    if (savedWindow === undefined) delete process.env.PROVET_SYNC_WINDOW_DAYS;
    else process.env.PROVET_SYNC_WINDOW_DAYS = savedWindow;
  });

  it("TTL is 30 s", () => {
    expect(QUEUE_CACHE_TTL_MS).toBe(30_000);
  });

  it("5 sequential GETs within 30 s → 1 fan-out and 1 token; at 31 s, another", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.now();
    for (let i = 0; i < 5; i++) {
      const res = await GET(authed("http://localhost/api/consultations"));
      expect(res.status).toBe(200);
      vi.setSystemTime(Date.now() + 5_000);
    }
    expect(fetchConsultations).toHaveBeenCalledTimes(1);
    expect(fetchQueueInvoices).toHaveBeenCalledTimes(1);
    expect(fetchInvoiceRowsForInvoices).toHaveBeenCalledTimes(1);
    // A hit touches neither Provet nor its token endpoint.
    expect(getProvetAccessToken).toHaveBeenCalledTimes(1);
    vi.setSystemTime(t0 + 31_000);
    expect((await GET(authed("http://localhost/api/consultations"))).status).toBe(200);
    expect(fetchConsultations).toHaveBeenCalledTimes(2);
    expect(getProvetAccessToken).toHaveBeenCalledTimes(2);
  });

  it("a failed read leaves no entry: the next GET retries", async () => {
    vi.mocked(fetchConsultations).mockRejectedValueOnce(new ProvetApiError("provet_error", "x"));
    expect((await GET(authed("http://localhost/api/consultations"))).status).toBe(502);
    expect((await GET(authed("http://localhost/api/consultations"))).status).toBe(200);
    expect((await GET(authed("http://localhost/api/consultations"))).status).toBe(200);
    expect(fetchConsultations).toHaveBeenCalledTimes(2);
  });

  it("a failed token request is not cached either", async () => {
    vi.mocked(getProvetAccessToken).mockRejectedValueOnce(new Error("auth down"));
    expect((await GET(authed("http://localhost/api/consultations"))).status).toBe(502);
    expect((await GET(authed("http://localhost/api/consultations"))).status).toBe(200);
    expect(getProvetAccessToken).toHaveBeenCalledTimes(2);
  });

  it("changing PROVET_SYNC_WINDOW_DAYS never serves the other window's data", async () => {
    process.env.PROVET_SYNC_WINDOW_DAYS = "30";
    vi.mocked(fetchConsultations).mockResolvedValueOnce(
      [{ id: "7", client: "https://p/client/1/", patients: [] }] as unknown as Awaited<ReturnType<typeof fetchConsultations>>,
    );
    const a = await (await GET(authed("http://localhost/api/consultations"))).json();
    expect(a.meta).toEqual({ provetConsultations: 1, syncWindowDays: 30 });
    process.env.PROVET_SYNC_WINDOW_DAYS = "5";
    const b = await (await GET(authed("http://localhost/api/consultations"))).json();
    expect(b.meta).toEqual({ provetConsultations: 0, syncWindowDays: 5 });
    expect(fetchConsultations).toHaveBeenCalledTimes(2);
  });

  it("the cached payload is frozen: a per-request step cannot mutate it for others", async () => {
    vi.mocked(buildQueueFromProvet).mockReturnValueOnce([{ id: "7" }] as unknown as ReturnType<typeof buildQueueFromProvet>);
    expect((await GET(authed("http://localhost/api/consultations"))).status).toBe(200);
    const cached = await queueReadCache.run(syncWindowDays(), () => Promise.reject(new Error("must be a hit")));
    expect(Object.isFrozen(cached)).toBe(true);
    expect(Object.isFrozen(cached.rows[0])).toBe(true);
  });

  it("the session is still checked on a cache hit", async () => {
    expect((await GET(authed("http://localhost/api/consultations"))).status).toBe(200);
    const anon = await GET(new NextRequest("http://localhost/api/consultations"));
    expect(anon.status).toBe(401);
    expect(fetchConsultations).toHaveBeenCalledTimes(1);
  });
});

describe("GET /api/consultations — 6.10 (orphan-claim reconciliation after the queue loads)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok-123");
    vi.mocked(fetchConsultations).mockResolvedValue([]);
    vi.mocked(fetchClientsByIds).mockResolvedValue([]);
    vi.mocked(fetchPatientsByIds).mockResolvedValue([]);
    vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
    vi.mocked(fetchPhoneNumbersByClients).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([]);
    vi.mocked(buildQueueFromProvet).mockReturnValue([{ id: "7" }] as unknown as ReturnType<typeof buildQueueFromProvet>);
    vi.mocked(runClaimReconciliation).mockResolvedValue({} as Awaited<ReturnType<typeof runClaimReconciliation>>);
    vi.mocked(readSiigoRequestCap).mockResolvedValue(12);
  });
  afterEach(() => vi.useRealTimers());

  const snapshot = async (res: Response) => ({ status: res.status, headers: [...res.headers], body: await res.text() });

  it("the pass runs after the response (after()), never before it", async () => {
    const res = await GET(authed("http://localhost/api/consultations"));
    expect(res.status).toBe(200);
    expect(runClaimReconciliation).not.toHaveBeenCalled();
    expect(afterQueue.tasks).toHaveLength(1);
    await runAfter();
    expect(runClaimReconciliation).toHaveBeenCalledTimes(1);
  });

  it("the queue response is identical with and without the pass", async () => {
    const withPass = await snapshot(await GET(authed("http://localhost/api/consultations")));
    expect(afterQueue.tasks).toHaveLength(1);
    await runAfter();
    // Same instance, < 5 min: throttled, no pass scheduled.
    const withoutPass = await snapshot(await GET(authed("http://localhost/api/consultations")));
    expect(afterQueue.tasks).toHaveLength(0);
    expect(withPass).toEqual(withoutPass);
    expect(JSON.parse(withPass.body)).toEqual({ rows: [{ id: "7" }], count: 1, meta: { provetConsultations: 0, syncWindowDays: syncWindowDays() } });
  });

  it("2 polls within 5 min → 1 pass; past 5 min → another", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.now();
    await GET(authed("http://localhost/api/consultations"));
    await runAfter();
    vi.setSystemTime(t0 + 4 * 60_000 + 59_000);
    await GET(authed("http://localhost/api/consultations"));
    expect(afterQueue.tasks).toHaveLength(0);
    expect(runClaimReconciliation).toHaveBeenCalledTimes(1);
    vi.setSystemTime(t0 + 5 * 60_000);
    await GET(authed("http://localhost/api/consultations"));
    await runAfter();
    expect(runClaimReconciliation).toHaveBeenCalledTimes(2);
  });

  it("queue trigger, 1 claim, the queue's own budget (§8.2-G)", async () => {
    await GET(authed("http://localhost/api/consultations"));
    await runAfter();
    const [options, deps] = vi.mocked(runClaimReconciliation).mock.calls[0];
    expect(options).toEqual({ trigger: "queue", maxSiigoRequests: 12, maxClaims: 1, maxHistoryRepairs: 0, minClaimBudgetMs: 20_000, writeReserveMs: 10_000 });
    expect(deps.deadline.remainingMs()).toBeGreaterThan(30_000);
    expect(deps.deadline.remainingMs()).toBeLessThanOrEqual(40_000);
  });

  it("a reconciler that throws does not change the queue's 200 nor escape after()", async () => {
    vi.mocked(runClaimReconciliation).mockRejectedValue(new Error("lease failed"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET(authed("http://localhost/api/consultations"));
    expect(res.status).toBe(200);
    await expect(runAfter()).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledWith("[reconcile] la pasada de la cola falló:", expect.any(Error));
    errorSpy.mockRestore();
  });

  it("a failed queue (502) or no session (401) schedules nothing", async () => {
    vi.mocked(fetchConsultations).mockRejectedValueOnce(new ProvetApiError("provet_error", "x"));
    expect((await GET(authed("http://localhost/api/consultations"))).status).toBe(502);
    expect((await GET(new NextRequest("http://localhost/api/consultations"))).status).toBe(401);
    expect(afterQueue.tasks).toHaveLength(0);
    // The slot was not spent: the next good poll still runs a pass.
    expect((await GET(authed("http://localhost/api/consultations"))).status).toBe(200);
    expect(afterQueue.tasks).toHaveLength(1);
  });
});
