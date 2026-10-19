import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { resolve } from "node:path";

/**
 * Task M.6a — the light state read. The store is mocked (its SQL runs against a
 * real Postgres in `queueStateStore.pg.test.ts`); this covers the HTTP contract:
 * session, the id list, the shape the client parses, `no-store`, the
 * `unavailable` answer, and that nothing here reaches Provet or Siigo.
 */

vi.mock("@/services/queueStateStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/queueStateStore")>();
  return {
    ...actual,
    readQueueState: vi.fn(async (ids: readonly string[]) => ({
      serverNow: new Date("2026-10-19T15:00:00.000Z"),
      rows: new Map([...new Set(ids)].map((id) => [id, { claim: null, history: { hasRows: false, claimRowStatus: null }, lock: null }])),
    })),
  };
});

import { GET, MAX_QUEUE_STATE_IDS } from "./route";
import { readQueueState, QueueStateReadError, type QueueStateRow } from "@/services/queueStateStore";
import { TEST_JWT_SECRET, EMPLOYEE_SESSION, ADMIN_SESSION, issueSessionCookie, requestWithCookie, anonymousRequest } from "@/test/sessionRequest";
import { SRC, reachableFrom } from "@/test/importGraph";

let employee: string;
let admin: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  employee = await issueSessionCookie(EMPLOYEE_SESSION);
  admin = await issueSessionCookie(ADMIN_SESSION);
});
beforeEach(() => {
  vi.mocked(readQueueState).mockClear();
});

const NOW = new Date("2026-10-19T15:00:00.000Z");
const DEVICE = "a".repeat(32);

async function get(query: string, { cookie = employee, device }: { cookie?: string; device?: string } = {}) {
  const headers: Record<string, string> = {};
  if (device !== undefined) headers["x-device-id"] = device;
  const res = await GET(requestWithCookie(`https://app.local/api/queue-state${query}`, cookie, { headers }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: await res.json() };
}

const pending = (name: string | null): QueueStateRow => ({
  claim: { status: "pending", invoiceId: null, lastError: null, attemptStartedAt: new Date(NOW.getTime() - 60_000), attemptName: name },
  history: { hasRows: false, claimRowStatus: null },
  lock: null,
});

describe("GET /api/queue-state — session and ids", () => {
  it("no session ⇒ 401 and no database read", async () => {
    const res = await GET(anonymousRequest("/api/queue-state?ids=1"));
    expect(res.status).toBe(401);
    expect(readQueueState).not.toHaveBeenCalled();
  });

  it("employee and admin are both served", async () => {
    expect((await get("?ids=1")).status).toBe(200);
    expect((await get("?ids=1", { cookie: admin })).status).toBe(200);
  });

  it(`more than ${MAX_QUEUE_STATE_IDS} ids ⇒ 400 too_many_ids, before any read`, async () => {
    const ids = Array.from({ length: MAX_QUEUE_STATE_IDS + 1 }, (_, i) => String(i + 1)).join(",");
    const res = await get(`?ids=${ids}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("too_many_ids");
    expect(readQueueState).not.toHaveBeenCalled();
  });

  it(`exactly ${MAX_QUEUE_STATE_IDS} ids is accepted`, async () => {
    const ids = Array.from({ length: MAX_QUEUE_STATE_IDS }, (_, i) => String(i + 1)).join(",");
    const res = await get(`?ids=${ids}`);
    expect(res.status).toBe(200);
    expect(res.body.rows).toHaveLength(MAX_QUEUE_STATE_IDS);
  });

  it.each([
    ["missing", ""],
    ["empty", "?ids="],
    ["an empty element", "?ids=1,,2"],
    ["a blank element", "?ids=1,%20"],
    ["an id over 100 chars", `?ids=${"9".repeat(101)}`],
    ["the parameter twice", "?ids=1&ids=2"],
  ])("%s ⇒ 400 invalid_ids", async (_label, query) => {
    const res = await get(query);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_ids");
    expect(res.cache).toBe("no-store");
    expect(readQueueState).not.toHaveBeenCalled();
  });

  it("trims and deduplicates, keeping the first order; one read for all", async () => {
    const res = await get("?ids=%2011,7,11,%207");
    expect(readQueueState).toHaveBeenCalledTimes(1);
    expect(vi.mocked(readQueueState).mock.calls[0][0]).toEqual(["11", "7"]);
    expect(res.body.rows.map((r: { id: string }) => r.id)).toEqual(["11", "7"]);
    expect(res.body.count).toBe(2);
  });

  it("`__proto__` is just an id: rows are an array, never an object keyed by it", async () => {
    const res = await get("?ids=__proto__,1");
    expect(res.status).toBe(200);
    expect(res.body.rows[0]).toEqual({ id: "__proto__", queueState: { state: "PENDIENTE", reason: null, message: null } });
  });
});

describe("GET /api/queue-state — the state", () => {
  it("answers the consultations route's shape: rows[].queueState + meta, no-store", async () => {
    const res = await get("?ids=1");
    expect(res.cache).toBe("no-store");
    expect(res.body).toEqual({
      rows: [{ id: "1", queueState: { state: "PENDIENTE", reason: null, message: null } }],
      count: 1,
      meta: { queueState: "ok", serverNow: NOW.toISOString() },
    });
  });

  it("a claim in flight names who started it (attempt_name) and its start", async () => {
    vi.mocked(readQueueState).mockResolvedValueOnce({ serverNow: NOW, rows: new Map([["5", pending("Andrea")]]) });
    const res = await get("?ids=5");
    expect(res.body.rows[0].queueState).toEqual({
      state: "EN_PROCESO",
      reason: "emitting",
      message: "Emitiéndose",
      since: new Date(NOW.getTime() - 60_000).toISOString(),
      attemptName: "Andrea",
    });
  });

  it("no name (shared login, pre-T8) ⇒ attemptName absent, so the desk says «otro puesto»", async () => {
    vi.mocked(readQueueState).mockResolvedValueOnce({ serverNow: NOW, rows: new Map([["5", pending(null)]]) });
    const res = await get("?ids=5");
    expect(res.body.rows[0].queueState.state).toBe("EN_PROCESO");
    expect(res.body.rows[0].queueState).not.toHaveProperty("attemptName");
  });

  it("passes a valid X-Device-Id through and drops a malformed one", async () => {
    await get("?ids=1", { device: DEVICE });
    await get("?ids=1", { device: "not-a-device" });
    await get("?ids=1");
    expect(vi.mocked(readQueueState).mock.calls.map((c) => c[1])).toEqual([DEVICE, null, null]);
  });

  it("gives the read a deadline that leaves it its full 5 s bound", async () => {
    await get("?ids=1");
    const deadline = vi.mocked(readQueueState).mock.calls[0][2];
    expect(deadline.remainingMs()).toBeGreaterThan(5_000);
  });

  it.each([
    ["QueueStateReadError", new QueueStateReadError("timeout", "x")],
    ["any other error", new Error("boom")],
  ])("%s ⇒ 200 unavailable, every queueState null (never «nothing claimed»)", async (_label, err) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(readQueueState).mockRejectedValueOnce(err);
    const res = await get("?ids=1,2");
    expect(res.status).toBe(200);
    expect(res.cache).toBe("no-store");
    expect(res.body).toEqual({
      rows: [{ id: "1", queueState: null }, { id: "2", queueState: null }],
      count: 2,
      meta: { queueState: "unavailable", serverNow: null },
    });
  });
});

describe("GET /api/queue-state — no Provet, no Siigo, no cache", () => {
  it("the route's import graph reaches none of them", () => {
    const reached = reachableFrom(resolve(SRC, "app/api/queue-state/route.ts"));
    for (const mod of [
      "services/provetApi.ts",
      "services/provetAuth.ts",
      "services/siigoApi.ts",
      "services/siigoAuth.ts",
      "services/queueReadCache.ts",
      "services/invoiceRowCache.ts",
      "services/queueReconcileTrigger.ts",
    ]) {
      expect(reached.has(resolve(SRC, mod)), mod).toBe(false);
    }
  });
});
