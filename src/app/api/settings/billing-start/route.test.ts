import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";

/**
 * F.1 — `GET/PUT /api/settings/billing-start`. The store is mocked (its SQL is
 * pinned by `billingStartStore.pg.test.ts`); the audit harness is the one of
 * `emission-mode/route.test.ts`: `after()` runs the task now, the writer is a fake.
 */
const store = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }));
vi.mock("@/services/billingStartStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/billingStartStore")>()),
  readBillingStart: store.read,
  writeBillingStart: store.write,
}));

const audit = vi.hoisted(() => ({ events: [] as Record<string, unknown>[], inflight: [] as Promise<unknown>[] }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => {
    audit.inflight.push(task());
  },
}));
vi.mock("@/services/auditLog", () => ({
  writeAuditEvent: vi.fn(async (event: Record<string, unknown>) => {
    audit.events.push(event);
  }),
}));

const { GET, PUT } = await import("./route");
const { BillingStartStoreError } = await import("@/services/billingStartStore");
const { ADMIN_SESSION, EMPLOYEE_SESSION, FIXTURE_STAFF_IDS, TEST_JWT_SECRET, anonymousRequest, issueSessionCookie, requestWithCookie } =
  await import("@/test/sessionRequest");

const URL = "http://localhost/api/settings/billing-start";
let adminCookie: string;
let employeeCookie: string;
beforeAll(() => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
});

const NOW = new Date("2026-10-21T13:00:00.000Z");
beforeEach(async () => {
  // Only `Date`: the range check reads it. Sessions are signed under the same clock.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  adminCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
  store.read.mockReset();
  store.write.mockReset();
  audit.events = [];
});
afterEach(async () => {
  vi.useRealTimers();
  await Promise.allSettled(audit.inflight.splice(0));
});

async function auditedEvents() {
  await Promise.allSettled(audit.inflight.splice(0));
  return audit.events;
}

function put(cookie: string, body: unknown) {
  return requestWithCookie(URL, cookie, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const SAVED = { billingStartAt: "2026-10-21T13:00:00.000Z", updatedAt: "2026-10-21T13:00:01.000Z", updatedByName: "Fixture admin" };

describe("GET /api/settings/billing-start", () => {
  it("is readable by an employee (reception sees the section, F.4)", async () => {
    store.read.mockResolvedValue(SAVED);
    const res = await GET(requestWithCookie(URL, employeeCookie));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(SAVED);
  });

  it("answers null when no cutoff was saved yet (the seeded row)", async () => {
    store.read.mockResolvedValue({ billingStartAt: null, updatedAt: "2026-10-20T00:00:00.000Z", updatedByName: null });
    const res = await GET(requestWithCookie(URL, adminCookie));
    expect((await res.json()).billingStartAt).toBeNull();
  });

  it("requires a session", async () => {
    const res = await GET(anonymousRequest("/api/settings/billing-start"));
    expect(res.status).toBe(401);
    expect(store.read).not.toHaveBeenCalled();
  });

  it("a failed read is 503 storage_unavailable, never a 200 without cutoff", async () => {
    store.read.mockRejectedValue(new BillingStartStoreError("query_failed", "x"));
    const res = await GET(requestWithCookie(URL, adminCookie));
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.error.code).toBe("storage_unavailable");
    expect(json.billingStartAt).toBeUndefined();
  });

  it("a missing row (script not run) is 503 settings_missing", async () => {
    store.read.mockRejectedValue(new BillingStartStoreError("row_missing", "x"));
    const res = await GET(requestWithCookie(URL, adminCookie));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("settings_missing");
  });
});

describe("PUT /api/settings/billing-start", () => {
  it("an admin saves; the store gets the instant and the admin's staff id; audited with before/after", async () => {
    store.write.mockResolvedValue({ ...SAVED, previousBillingStartAt: "2026-10-20T20:00:00.000Z" });
    const res = await PUT(put(adminCookie, { billingStartAt: "2026-10-21T08:00:00-05:00", expectedBillingStartAt: "2026-10-20T15:00:00-05:00" }));
    expect(res.status).toBe(200);
    expect(store.write).toHaveBeenCalledWith({
      at: new Date("2026-10-21T13:00:00.000Z"), expected: new Date("2026-10-20T20:00:00.000Z"), staffUserId: FIXTURE_STAFF_IDS.admin,
    });
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({
        event: "config.billing_start", outcome: "ok", code: "saved", http_status: 200, actor_role: "admin",
        actor_user_id: FIXTURE_STAFF_IDS.admin,
        detail: { from: "2026-10-20T20:00:00.000Z", to: "2026-10-21T13:00:00.000Z" },
      }),
    ]);
  });

  it("the first save audits from = null", async () => {
    store.write.mockResolvedValue({ ...SAVED, previousBillingStartAt: null });
    await PUT(put(adminCookie, { billingStartAt: "2026-10-21T13:00:00Z", expectedBillingStartAt: null }));
    expect(store.write).toHaveBeenCalledWith(expect.objectContaining({ expected: null }));
    expect((await auditedEvents())[0].detail).toEqual({ from: null, to: SAVED.billingStartAt });
  });

  it("an employee → 403, nothing written, audited as blocked", async () => {
    const res = await PUT(put(employeeCookie, { billingStartAt: "2026-10-21T13:00:00Z", expectedBillingStartAt: null }));
    expect(res.status).toBe(403);
    expect(store.write).not.toHaveBeenCalled();
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ event: "config.billing_start", outcome: "blocked", code: "forbidden", actor_role: "employee" }),
    ]);
  });

  it("no session → 401, nothing written", async () => {
    const res = await PUT(anonymousRequest("/api/settings/billing-start", { method: "PUT", body: "{}" }));
    expect(res.status).toBe(401);
    expect(store.write).not.toHaveBeenCalled();
  });

  it.each([
    ["no offset (would be read in the server's zone)", { billingStartAt: "2026-10-21T08:00:00", expectedBillingStartAt: null }],
    ["a date without time", { billingStartAt: "2026-10-21", expectedBillingStartAt: null }],
    ["not a date", { billingStartAt: "mañana", expectedBillingStartAt: null }],
    ["null (clearing is not allowed)", { billingStartAt: null, expectedBillingStartAt: null }],
    ["no expected value (the conflict check cannot be skipped)", { billingStartAt: "2026-10-21T13:00:00Z" }],
    ["an expected value without offset", { billingStartAt: "2026-10-21T13:00:00Z", expectedBillingStartAt: "2026-10-21T08:00:00" }],
    ["an extra key", { billingStartAt: "2026-10-21T13:00:00Z", expectedBillingStartAt: null, mode: "production" }],
    ["an empty body", {}],
    ["invalid JSON", "{"],
  ])("400 invalid_payload: %s", async (_label, body) => {
    const res = await PUT(put(adminCookie, body));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_payload");
    expect(store.write).not.toHaveBeenCalled();
  });

  it.each([
    ["more than a day in the past", "2026-10-20T12:59:59.999Z"],
    ["more than 7 days ahead", "2026-10-28T13:00:00.001Z"],
    ["far future", "2099-01-01T00:00:00Z"],
    ["far past", "2020-01-01T00:00:00Z"],
  ])("400 billing_start_out_of_range: %s", async (_label, billingStartAt) => {
    const res = await PUT(put(adminCookie, { billingStartAt, expectedBillingStartAt: null }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("billing_start_out_of_range");
    expect(store.write).not.toHaveBeenCalled();
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "blocked", code: "billing_start_out_of_range", detail: { to: new Date(billingStartAt).toISOString() } }),
    ]);
  });

  it.each([["exactly one day ago", "2026-10-20T13:00:00.000Z"], ["exactly 7 days ahead", "2026-10-28T13:00:00.000Z"]])(
    "accepts the edge: %s",
    async (_label, billingStartAt) => {
      store.write.mockResolvedValue({ ...SAVED, billingStartAt, previousBillingStartAt: null });
      expect((await PUT(put(adminCookie, { billingStartAt, expectedBillingStartAt: null }))).status).toBe(200);
    },
  );

  const body = { billingStartAt: "2026-10-21T13:00:00Z", expectedBillingStartAt: null };

  it("the refused value is audited in UTC, as a save would store it", async () => {
    await PUT(put(adminCookie, { billingStartAt: "2026-10-28T08:00:00.001-05:00", expectedBillingStartAt: null }));
    expect((await auditedEvents())[0].detail).toEqual({ to: "2026-10-28T13:00:00.001Z" });
  });

  it("another admin changed it meanwhile → 409 billing_start_conflict with the current value, audited as blocked", async () => {
    store.write.mockRejectedValue(new BillingStartStoreError("conflict", "x", { current: "2026-10-21T12:00:00.000Z" }));
    const res = await PUT(put(adminCookie, body));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "billing_start_conflict" }, current: "2026-10-21T12:00:00.000Z" });
    expect((await auditedEvents())[0]).toMatchObject({ outcome: "blocked", code: "billing_start_conflict" });
  });

  it("a missing row → 503 settings_missing, audited as blocked (nothing was written)", async () => {
    store.write.mockRejectedValue(new BillingStartStoreError("row_missing", "x"));
    const res = await PUT(put(adminCookie, body));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("settings_missing");
    expect((await auditedEvents())[0]).toMatchObject({ outcome: "blocked", code: "settings_missing" });
  });

  it("a failure before the COMMIT → 503 storage_unavailable, audited as blocked (rolled back)", async () => {
    store.write.mockRejectedValue(new BillingStartStoreError("query_failed", "x"));
    const res = await PUT(put(adminCookie, body));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("storage_unavailable");
    expect((await auditedEvents())[0]).toMatchObject({ outcome: "blocked", code: "storage_unavailable" });
  });

  it.each([
    ["the COMMIT failed", new BillingStartStoreError("commit_unknown", "x")],
    ["an unexpected error", new Error("boom")],
  ])("%s → 500 storage_error, audited as uncertain (it may have landed)", async (_label, failure) => {
    store.write.mockRejectedValue(failure);
    const res = await PUT(put(adminCookie, body));
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe("storage_error");
    expect((await auditedEvents())[0]).toMatchObject({ outcome: "uncertain", code: "storage_error" });
  });
});
