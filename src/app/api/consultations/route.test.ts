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

/** V1.4 — the queue also reads the counter sales; these tests are about consultations: none. */
vi.mock("@/services/provetCounterSales", () => ({
  fetchCounterSales: vi.fn(async () => ({ finalized: [], drafts: [], clients: [], phones: [], rows: [] })),
}));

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

/**
 * Task 5.5 — the claims cross. Default: what `readQueueState` returns for ids
 * with no claim, no history and no lock (empty ids → no query, `serverNow: null`).
 */
const SERVER_NOW = new Date("2026-10-05T15:00:00.000Z");
vi.mock("@/services/queueStateStore", async () => {
  const actual = await vi.importActual<typeof import("@/services/queueStateStore")>("@/services/queueStateStore");
  return {
    ...actual,
    readQueueState: vi.fn(async (ids: readonly string[]) => ({
      serverNow: ids.length ? new Date("2026-10-05T15:00:00.000Z") : null,
      rows: new Map(ids.map((id) => [id, { claim: null, history: { hasRows: false, claimRowStatus: null }, lock: null }])),
      billingStartAt: null,
    })),
  };
});

vi.mock("@/services/claimReconciler", () => ({
  runClaimReconciliation: vi.fn(async () => ({})),
  readSiigoRequestCap: vi.fn(async () => 12),
}));

/** F.6 — the Siigo index: unavailable unless a test says otherwise; `externalMatchesFor` stays real. */
vi.mock("@/services/siigoInvoiceIndex", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoInvoiceIndex")>("@/services/siigoInvoiceIndex");
  return {
    ...actual,
    siigoInvoiceIndex: { read: vi.fn(async () => ({ state: "unavailable", snapshot: null })), clear: vi.fn() },
  };
});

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
import { readQueueState, QueueStateReadError, type QueueStateRow } from "@/services/queueStateStore";

import { invoiceRowCache } from "@/services/invoiceRowCache";
import { queueCutoffFacts } from "@/services/queueStateCross";
import { queueReadCache, QUEUE_CACHE_TTL_MS } from "@/services/queueReadCache";
import { siigoInvoiceIndex } from "@/services/siigoInvoiceIndex";
import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  issueSessionCookie,
  FIXTURE_STAFF_IDS,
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
  invoiceRowCache.clear();
  resetQueueReconcileThrottle();
  afterQueue.tasks.length = 0;
  // 8.23 — `vi.clearAllMocks()` keeps implementations: 6.10 and 5.5 set `buildQueueFromProvet` /
  // `readQueueState` to return rows, which leaked into any test that ran after them (2.15 and 6.10 assume
  // the defaults) under shuffle. `mockReset` goes back to the factory implementation.
  vi.mocked(buildQueueFromProvet).mockReset(); // `() => []`
  vi.mocked(readQueueState).mockReset(); // no claim, no history, no lock
  vi.mocked(siigoInvoiceIndex.read).mockReset(); // unavailable
  queueCutoffFacts.clear();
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
  countersale: false,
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
    expect(fetchInvoiceRowsForInvoices).toHaveBeenCalledWith(["11", "48"], "tok-123", expect.anything(), expect.any(Function));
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

  it("corte C — no invoices this poll → no /invoicerow/ read at all (never an unfiltered one)", async () => {
    vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
    const res = await GET(authed("http://localhost/api/consultations"));
    expect(res.status).toBe(200);
    expect(fetchInvoiceRowsForInvoices).not.toHaveBeenCalled();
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
    // `buildQueueFromProvet` is mocked to no rows: nothing to cross, so no serverNow.
    expect(a.meta).toEqual({ provetConsultations: 1, syncWindowDays: 30, queueState: "ok", serverNow: null, siigoIndex: { state: "unavailable", complete: null, unreadable: null, readAt: null }, directEmission: false });
    process.env.PROVET_SYNC_WINDOW_DAYS = "5";
    const b = await (await GET(authed("http://localhost/api/consultations"))).json();
    expect(b.meta).toEqual({ provetConsultations: 0, syncWindowDays: 5, queueState: "ok", serverNow: null, siigoIndex: { state: "unavailable", complete: null, unreadable: null, readAt: null }, directEmission: false });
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
    expect(JSON.parse(withPass.body)).toEqual({
      rows: [{ id: "7", queueState: { state: "PENDIENTE", reason: null, message: null }, externalMatch: null }],
      count: 1,
      meta: {
        provetConsultations: 0,
        syncWindowDays: syncWindowDays(),
        queueState: "ok",
        serverNow: SERVER_NOW.toISOString(),
        siigoIndex: { state: "unavailable", complete: null, unreadable: null, readAt: null },
        directEmission: false,
      },
    });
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

describe("GET /api/consultations — 5.5 (per-row billing state from claims, history and soft lock)", () => {
  const DEVICE = "0123456789abcdef0123456789abcdef";
  const NO_CLAIM: QueueStateRow = { claim: null, history: { hasRows: false, claimRowStatus: null }, lock: null };
  const minutesBefore = (min: number) => new Date(SERVER_NOW.getTime() - min * 60_000);
  const snapshotOf = (rows: Record<string, QueueStateRow>) => ({ serverNow: SERVER_NOW, rows: new Map(Object.entries(rows)), billingStartAt: null });
  const savedMinAge = process.env.RECONCILE_MIN_AGE_MINUTES;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok-123");
    vi.mocked(fetchConsultations).mockResolvedValue([]);
    vi.mocked(fetchClientsByIds).mockResolvedValue([]);
    vi.mocked(fetchPatientsByIds).mockResolvedValue([]);
    vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
    vi.mocked(fetchPhoneNumbersByClients).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([]);
    vi.mocked(buildQueueFromProvet).mockReturnValue(
      [{ id: "7" }, { id: "9" }] as unknown as ReturnType<typeof buildQueueFromProvet>,
    );
    vi.mocked(readQueueState).mockReset(); // back to the default snapshot (no claim, no history, no lock)
    delete process.env.RECONCILE_MIN_AGE_MINUTES;
  });
  afterEach(() => {
    if (savedMinAge === undefined) delete process.env.RECONCILE_MIN_AGE_MINUTES;
    else process.env.RECONCILE_MIN_AGE_MINUTES = savedMinAge;
  });

  const getQueue = async (headers: Record<string, string> = {}) => {
    const req = authed("http://localhost/api/consultations");
    for (const [k, v] of Object.entries(headers)) req.headers.set(k, v);
    const res = await GET(req);
    return { status: res.status, json: await res.json() };
  };

  it.each([
    [undefined, false],
    ["", false],
    ["1", false],
    ["TRUE", false],
    ["false", false],
    [" true ", true],
    ["true", true],
  ])("E.2 — DIRECT_EMISSION_ENABLED=%j → meta.directEmission %s, read on every request (never from the cache)", async (value, expected) => {
    const before = process.env.DIRECT_EMISSION_ENABLED;
    try {
      delete process.env.DIRECT_EMISSION_ENABLED;
      const off = await getQueue();
      expect(off.json.meta.directEmission).toBe(false);
      if (value === undefined) delete process.env.DIRECT_EMISSION_ENABLED;
      else process.env.DIRECT_EMISSION_ENABLED = value;
      const { status, json } = await getQueue();
      expect(status).toBe(200);
      expect(json.meta.directEmission).toBe(expected);
    } finally {
      if (before === undefined) delete process.env.DIRECT_EMISSION_ENABLED;
      else process.env.DIRECT_EMISSION_ENABLED = before;
    }
  });

  it("each row carries the state of 5.3, computed with Postgres' clock; meta says ok and serverNow", async () => {
    vi.mocked(readQueueState).mockResolvedValueOnce(
      snapshotOf({
        "7": NO_CLAIM,
        "9": { ...NO_CLAIM, claim: { status: "emitted", invoiceId: "inv-1", lastError: null, attemptStartedAt: minutesBefore(60) }, history: { hasRows: true, claimRowStatus: "Accepted" } },
      }),
    );
    const { status, json } = await getQueue();
    expect(status).toBe(200);
    expect(json.rows).toEqual([
      { id: "7", queueState: { state: "PENDIENTE", reason: null, message: null }, externalMatch: null },
      { id: "9", queueState: { state: "FACTURADO", reason: null, message: null, invoiceId: "inv-1" }, externalMatch: null },
    ]);
    expect(json.count).toBe(2);
    expect(json.meta).toMatchObject({ queueState: "ok", serverNow: "2026-10-05T15:00:00.000Z" });
    expect(readQueueState).toHaveBeenCalledTimes(1);
    expect(vi.mocked(readQueueState).mock.calls[0][0]).toEqual(["7", "9"]);
  });

  it("ages a pending claim against serverNow, never the lambda's clock, with RECONCILE_MIN_AGE_MINUTES (floor 10)", async () => {
    // SERVER_NOW is fixed in the past: by the lambda's clock both attempts would be hours old (ERROR).
    const pending = (min: number): QueueStateRow => ({
      ...NO_CLAIM,
      claim: { status: "pending", invoiceId: null, lastError: null, attemptStartedAt: minutesBefore(min) },
    });
    vi.mocked(readQueueState).mockResolvedValue(snapshotOf({ "7": pending(2), "9": pending(20) }));
    let { json } = await getQueue();
    expect(json.rows.map((r: { queueState: { state: string } }) => r.queueState.state)).toEqual(["EN_PROCESO", "ERROR"]);
    expect(json.rows[1].queueState.reason).toBe("orphan_pending");

    process.env.RECONCILE_MIN_AGE_MINUTES = "30";
    ({ json } = await getQueue());
    expect(json.rows.map((r: { queueState: { state: string } }) => r.queueState.state)).toEqual(["EN_PROCESO", "EN_PROCESO"]);

    process.env.RECONCILE_MIN_AGE_MINUTES = "1"; // below the floor → 10
    ({ json } = await getQueue());
    expect(json.rows.map((r: { queueState: { state: string } }) => r.queueState.state)).toEqual(["EN_PROCESO", "ERROR"]);
  });

  it("a cache hit still runs the cross (1 per request) and asks Provet nothing", async () => {
    await getQueue();
    await getQueue();
    await getQueue();
    expect(fetchConsultations).toHaveBeenCalledTimes(1);
    expect(getProvetAccessToken).toHaveBeenCalledTimes(1);
    expect(readQueueState).toHaveBeenCalledTimes(3);
  });

  it("the cached payload stays frozen and identical: no queueState leaks into it", async () => {
    vi.mocked(readQueueState).mockResolvedValueOnce(
      snapshotOf({ "7": { ...NO_CLAIM, history: { hasRows: true, claimRowStatus: null } }, "9": NO_CLAIM }),
    );
    const first = await getQueue();
    expect(first.json.rows[0].queueState.state).toBe("FACTURADO");
    const cached = await queueReadCache.run(syncWindowDays(), () => Promise.reject(new Error("must be a hit")));
    expect(Object.isFrozen(cached.rows)).toBe(true);
    expect(cached.rows).toEqual([{ id: "7" }, { id: "9" }]);
    // The next request sees its own cross, not the previous one's.
    const second = await getQueue();
    expect(second.json.rows[0].queueState.state).toBe("PENDIENTE");
  });

  it.each([
    ["query_failed", new QueueStateReadError("query_failed", "x")],
    ["timeout", new QueueStateReadError("timeout", "x")],
    ["budget_exhausted", new QueueStateReadError("budget_exhausted", "x")],
    ["an unexpected error", new TypeError("boom")],
  ])("%s → 200 with the Provet rows, queueState null on each and meta unavailable", async (_label, error) => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(readQueueState).mockRejectedValueOnce(error);
    const { status, json } = await getQueue();
    expect(status).toBe(200);
    expect(json.rows).toEqual([{ id: "7", queueState: null, externalMatch: null }, { id: "9", queueState: null, externalMatch: null }]);
    expect(json.meta).toMatchObject({ queueState: "unavailable", serverNow: null });
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it("a row the rule rejects (impossible input) makes the whole cross unavailable, never a 500", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(readQueueState).mockResolvedValueOnce(
      snapshotOf({ "7": NO_CLAIM, "9": { ...NO_CLAIM, claim: { status: "pending", invoiceId: null, lastError: null, attemptStartedAt: new Date(NaN) } } }),
    );
    const { status, json } = await getQueue();
    expect(status).toBe(200);
    expect(json.meta.queueState).toBe("unavailable");
    expect(json.rows.every((r: { queueState: unknown }) => r.queueState === null)).toBe(true);
    errorSpy.mockRestore();
  });

  it("a failed cross still schedules the 6.10 pass after the 200", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(readQueueState).mockRejectedValueOnce(new QueueStateReadError("timeout", "x"));
    expect((await getQueue()).status).toBe(200);
    expect(runClaimReconciliation).not.toHaveBeenCalled();
    expect(afterQueue.tasks).toHaveLength(1);
    await runAfter();
    expect(runClaimReconciliation).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it("Provet 502 and budget 503 never touch the database", async () => {
    vi.mocked(fetchConsultations).mockRejectedValueOnce(new ProvetApiError("provet_error", "x"));
    expect((await getQueue()).status).toBe(502);
    vi.mocked(fetchConsultations).mockRejectedValueOnce(new ProvetApiError("request_budget_exhausted", "x"));
    expect((await getQueue()).status).toBe(503);
    expect(readQueueState).not.toHaveBeenCalled();
  });

  it("no session → 401 without touching the database", async () => {
    expect((await GET(new NextRequest("http://localhost/api/consultations"))).status).toBe(401);
    expect(readQueueState).not.toHaveBeenCalled();
  });

  it("X-Device-Id: a well-formed id reaches the cross; absent or malformed → null, never a 400/500", async () => {
    await getQueue({ "X-Device-Id": DEVICE });
    await getQueue();
    await getQueue({ "X-Device-Id": DEVICE.toUpperCase() });
    await getQueue({ "X-Device-Id": DEVICE.slice(1) });
    await getQueue({ "X-Device-Id": `${DEVICE}0` });
    expect(vi.mocked(readQueueState).mock.calls.map((c) => c[1])).toEqual([DEVICE, null, null, null, null]);
  });

  it("PC6: the cross gets the session's person (admin fixture) as the 4th argument; the row says sameUser, never an id", async () => {
    const lock = { role: "employee" as const, since: minutesBefore(1), until: new Date(SERVER_NOW.getTime() + 60_000), mine: false, sameUser: true };
    vi.mocked(readQueueState).mockResolvedValueOnce(snapshotOf({ "7": { ...NO_CLAIM, lock } }));
    const { json } = await getQueue({ "X-Device-Id": DEVICE });
    expect(vi.mocked(readQueueState).mock.calls[0][3]).toBe(FIXTURE_STAFF_IDS.admin);
    expect(json.rows[0].queueState.editing.sameUser).toBe(true);
    expect(JSON.stringify(json)).not.toContain(FIXTURE_STAFF_IDS.admin);
  });

  it("the soft lock: mine → PENDIENTE with editing.mine; another workstation's → EN_EDICION; the holder's id never leaves", async () => {
    const lock = (mine: boolean) => ({ role: "employee" as const, since: minutesBefore(1), until: new Date(SERVER_NOW.getTime() + 60_000), mine });
    vi.mocked(readQueueState).mockResolvedValueOnce(snapshotOf({ "7": { ...NO_CLAIM, lock: lock(true) }, "9": { ...NO_CLAIM, lock: lock(false) } }));
    const { json } = await getQueue({ "X-Device-Id": DEVICE });
    expect(json.rows[0].queueState).toEqual({
      state: "PENDIENTE", reason: null, message: null,
      editing: { mine: true, role: "employee", until: "2026-10-05T15:01:00.000Z", name: null, sameUser: false },
    });
    expect(json.rows[1].queueState).toMatchObject({ state: "EN_EDICION", reason: "editing_elsewhere", since: "2026-10-05T14:59:00.000Z" });
    expect(JSON.stringify(json)).not.toContain(DEVICE);
  });
});

describe("GET /api/consultations — F.2b (billing cutoff per row)", () => {
  const CUTOFF = new Date("2026-10-05T12:00:00.000Z");
  const NO_CLAIM: QueueStateRow = { claim: null, history: { hasRows: false, claimRowStatus: null }, lock: null };
  const queueRows = [
    { id: "1", provetStatus: "closed", finalizedAt: "2026-10-05T11:59:59.000Z" }, // before
    { id: "2", provetStatus: "closed", finalizedAt: CUTOFF.toISOString() }, // exactly at the cutoff: the app's
    { id: "3", provetStatus: "closed", finalizedAt: null }, // unknown
    { id: "4", provetStatus: "pending", finalizedAt: null }, // not Finalized in Provet: the rule does not apply
    { id: "5", provetStatus: "closed", finalizedAt: "2026-10-01T10:00:00.000Z" }, // before, but invoiced by the app
  ];
  let cutoff: Date | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    cutoff = null;
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok-123");
    vi.mocked(fetchConsultations).mockResolvedValue([]);
    vi.mocked(fetchClientsByIds).mockResolvedValue([]);
    vi.mocked(fetchPatientsByIds).mockResolvedValue([]);
    vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
    vi.mocked(fetchPhoneNumbersByClients).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([]);
    vi.mocked(buildQueueFromProvet).mockReturnValue(queueRows as unknown as ReturnType<typeof buildQueueFromProvet>);
    vi.mocked(readQueueState).mockImplementation(async (ids) => ({
      serverNow: SERVER_NOW,
      rows: new Map(
        ids.map((id) => [
          id,
          id === "5"
            ? { ...NO_CLAIM, claim: { status: "emitted", invoiceId: "inv-5", lastError: null, attemptStartedAt: SERVER_NOW }, history: { hasRows: true, claimRowStatus: "Accepted" } }
            : NO_CLAIM,
        ]),
      ),
      billingStartAt: cutoff,
    }));
  });

  const getQueue = async () => {
    const res = await GET(authed("http://localhost/api/consultations"));
    return { status: res.status, json: await res.json() };
  };
  const stateOf = (json: { rows: { id: string; queueState: { state: string; reason: string | null } | null }[] }, id: string) =>
    json.rows.find((r) => r.id === id)?.queueState ?? null;

  it("no cutoff saved ⇒ every billable row stays PENDIENTE (Pruebas today)", async () => {
    const { json } = await getQueue();
    expect(json.meta.queueState).toBe("ok");
    for (const id of ["1", "2", "3", "4"]) expect(stateOf(json, id)).toMatchObject({ state: "PENDIENTE", reason: null });
    expect(stateOf(json, "5")).toMatchObject({ state: "FACTURADO" });
  });

  it("with a cutoff: before ⇒ FUERA_DE_CORTE, at the cutoff ⇒ PENDIENTE, no date ⇒ unknown, not Finalized and claims untouched", async () => {
    cutoff = CUTOFF;
    const { json } = await getQueue();
    expect(json.meta.queueState).toBe("ok");
    expect(stateOf(json, "1")).toMatchObject({ state: "FUERA_DE_CORTE", reason: "before_billing_start" });
    expect(stateOf(json, "2")).toMatchObject({ state: "PENDIENTE", reason: null });
    expect(stateOf(json, "3")).toMatchObject({ state: "FUERA_DE_CORTE", reason: "finalized_at_unknown" });
    expect(stateOf(json, "4")).toMatchObject({ state: "PENDIENTE", reason: null });
    expect(stateOf(json, "5")).toMatchObject({ state: "FACTURADO", invoiceId: "inv-5" });
  });

  it("the cutoff is read on every request, outside the Provet cache", async () => {
    await getQueue();
    cutoff = CUTOFF;
    const { json } = await getQueue(); // cache hit: Provet is not read again
    expect(buildQueueFromProvet).toHaveBeenCalledTimes(1);
    expect(readQueueState).toHaveBeenCalledTimes(2);
    expect(stateOf(json, "1")).toMatchObject({ state: "FUERA_DE_CORTE" });
  });

  it.each([
    ["no app_settings row", new QueueStateReadError("settings_missing", "x")],
    ["the read fails", new QueueStateReadError("query_failed", "x")],
  ])("%s ⇒ unavailable, every queueState null — never «no cutoff»", async (_label, err) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(readQueueState).mockRejectedValue(err);
    const { status, json } = await getQueue();
    expect(status).toBe(200);
    expect(json.meta.queueState).toBe("unavailable");
    expect(json.rows.every((r: { queueState: unknown }) => r.queueState === null)).toBe(true);
    expect(json.count).toBe(5);
  });

  it("remembers the rows' Provet facts for this instance's light poll", async () => {
    await getQueue();
    expect(queueCutoffFacts.get("1")).toEqual({ provetStatus: "closed", finalizedAt: "2026-10-05T11:59:59.000Z" });
    expect(queueCutoffFacts.get("4")).toEqual({ provetStatus: "pending", finalizedAt: null });
    expect(queueCutoffFacts.get("99")).toBeUndefined();
  });
});

describe("GET /api/consultations — F.6 (Siigo index per row)", () => {
  const queueRows = [
    { id: "16471", provetStatus: "closed", identificationType: "CC", identificationNumber: "1012345678", total: 90000, finalizedAt: "2026-10-20T20:43:38.000Z" },
    { id: "16472", provetStatus: "closed", identificationType: "CC", identificationNumber: "55555", total: 1000, finalizedAt: "2026-10-20T20:00:00.000Z" },
  ];
  const fv = { name: "FV-3-19861", customerIdentification: "1012345678", total: 90000, date: "2026-10-20", observations: "" };
  const READ_AT = Date.parse("2026-10-21T15:00:00.000Z");

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok-123");
    vi.mocked(fetchConsultations).mockResolvedValue([]);
    vi.mocked(fetchClientsByIds).mockResolvedValue([]);
    vi.mocked(fetchPatientsByIds).mockResolvedValue([]);
    vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
    vi.mocked(fetchPhoneNumbersByClients).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([]);
    vi.mocked(buildQueueFromProvet).mockReturnValue(queueRows as unknown as ReturnType<typeof buildQueueFromProvet>);
  });

  const getQueue = async () => {
    const res = await GET(authed("http://localhost/api/consultations"));
    return { status: res.status, json: await res.json() };
  };
  const matchOf = (json: { rows: { id: string; externalMatch: unknown }[] }, id: string) => json.rows.find((r) => r.id === id)?.externalMatch;

  it("a fresh index marks the row and the meta says fresh", async () => {
    vi.mocked(siigoInvoiceIndex.read).mockResolvedValue({
      state: "fresh",
      snapshot: { invoices: [fv], readAt: READ_AT, complete: true, coversFrom: "2026-10-15" },
    });
    const { status, json } = await getQueue();
    expect(status).toBe(200);
    expect(matchOf(json, "16471")).toEqual({ kind: "one", name: "FV-3-19861" });
    expect(matchOf(json, "16472")).toEqual({ kind: "none" });
    expect(json.meta.siigoIndex).toEqual({ state: "fresh", complete: true, unreadable: 0, readAt: new Date(READ_AT).toISOString() });
    expect(siigoInvoiceIndex.read).toHaveBeenCalledWith(syncWindowDays(), expect.anything());
  });

  it("Siigo down, no index ⇒ the whole queue, every row unchecked (null), meta unavailable", async () => {
    const { status, json } = await getQueue();
    expect(status).toBe(200);
    expect(json.count).toBe(2);
    expect(json.rows.map((r: { externalMatch: unknown }) => r.externalMatch)).toEqual([null, null]);
    expect(json.meta.siigoIndex).toEqual({ state: "unavailable", complete: null, unreadable: null, readAt: null });
    expect(json.meta.queueState).toBe("ok");
  });

  it("truncated index ⇒ warning, and a row with nothing found is null, not «none»", async () => {
    vi.mocked(siigoInvoiceIndex.read).mockResolvedValue({
      state: "fresh",
      snapshot: { invoices: [fv], readAt: READ_AT, complete: false, coversFrom: "2026-10-15" },
    });
    const { json } = await getQueue();
    expect(json.meta.siigoIndex.complete).toBe(false);
    expect(matchOf(json, "16472")).toBeNull();
    expect(matchOf(json, "16471")).toEqual({ kind: "many", names: ["FV-3-19861"] });
  });

  it("a Provet failure is still a 502, whatever the index", async () => {
    vi.mocked(fetchConsultations).mockRejectedValue(new ProvetApiError("default", "caído"));
    const res = await GET(authed("http://localhost/api/consultations"));
    expect(res.status).toBe(502);
  });
});
