import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";

/**
 * Task 6.8 — HTTP contract of `POST /api/claims/reconcile` (§8.2-E). The pass
 * itself is covered by `claimReconciler.test.ts`; here it is mocked to pin the
 * two ways in (Bearer secret / admin session), the fail-closed 503, the global
 * throttle and the counts-only response.
 */

const { svc, slot, auth, dianSvc } = vi.hoisted(() => ({
  svc: { readSiigoRequestCap: vi.fn(), runClaimReconciliation: vi.fn() },
  dianSvc: { runDianRefresh: vi.fn() },
  slot: { claimReconcileSlot: vi.fn() },
  auth: { getSiigoAccessToken: vi.fn() },
}));
vi.mock("@/services/db", () => ({ getPool: vi.fn() }));
vi.mock("@/services/claimReconciler", () => svc);
vi.mock("@/services/reconcileThrottle", () => slot);
vi.mock("@/services/siigoAuth", () => auth);
vi.mock("@/services/dianRefresher", () => dianSvc);

import { POST, maxDuration } from "./route";
import { NextRequest } from "next/server";
import { getPool } from "@/services/db";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";
import { STAFF_ID, staffRowResult, staffSessionToken } from "@/test/staffSession";
import type { ReconcileRunSummary } from "@/services/claimReconciler";
import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  EMPLOYEE_SESSION,
  FIXTURE_STAFF_IDS,
  issueSessionCookie,
} from "@/test/sessionRequest";

const URL_ = "https://app.local/api/claims/reconcile";
const SECRET = "c".repeat(40);

let adminCookie: string;
let employeeCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  adminCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

const SUMMARY: ReconcileRunSummary = {
  trigger: "cron",
  candidates: 3,
  decided: 2,
  skipped: 0,
  siigoRequests: 4,
  stop: null,
  results: [
    { consultationId: "CONS-1", previousStatus: "pending", code: "emitted", persisted: true, documentId: "DOC-SECRET-1" },
    { consultationId: "CONS-2", previousStatus: "unknown", code: "absent", persisted: true, documentId: null },
    { consultationId: "CONS-3", previousStatus: "pending", code: "absent", persisted: true, documentId: null },
  ],
  historyRepairs: [{ documentId: "DOC-SECRET-2", kind: "invoice", outcome: "repaired" }],
  dian: null,
};

const DIAN = { checked: 2, accepted: 1, rejected: 1, unresolved: 0, siigoRequests: 3, stop: null };

beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
  slot.claimReconcileSlot.mockReset().mockResolvedValue(true);
  svc.readSiigoRequestCap.mockReset().mockResolvedValue(12);
  svc.runClaimReconciliation.mockReset().mockImplementation(async (opts: { trigger: string }) => ({ ...SUMMARY, trigger: opts.trigger }));
  auth.getSiigoAccessToken.mockReset().mockResolvedValue({ accessToken: "t" });
  dianSvc.runDianRefresh.mockReset().mockResolvedValue(DIAN);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  delete process.env.CRON_SECRET;
  vi.restoreAllMocks();
});

function post(headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(new URL(URL_), { method: "POST", headers });
}
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

function expectNoPass() {
  expect(slot.claimReconcileSlot).not.toHaveBeenCalled();
  expect(svc.runClaimReconciliation).not.toHaveBeenCalled();
  expect(auth.getSiigoAccessToken).not.toHaveBeenCalled();
}

describe("POST /api/claims/reconcile — who gets in", () => {
  it("no header and no cookie → 401, no pass", async () => {
    const res = await POST(post());
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "unauthorized" } });
    expectNoPass();
  });

  it("wrong Bearer → 401, no pass", async () => {
    const res = await POST(post(bearer("x".repeat(40))));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "unauthorized" } });
    expectNoPass();
  });

  it("CRON_SECRET unset or shorter than 32 → 503 without touching Siigo, even with the matching token", async () => {
    delete process.env.CRON_SECRET;
    let res = await POST(post(bearer(SECRET)));
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "cron_not_configured" } });
    process.env.CRON_SECRET = "short-secret";
    res = await POST(post(bearer("short-secret")));
    expect(res.status).toBe(503);
    expectNoPass();
  });

  it("an admin cookie next to a wrong Bearer is still 401: with the header only the secret counts", async () => {
    const res = await POST(post({ ...bearer("x".repeat(40)), cookie: adminCookie }));
    expect(res.status).toBe(401);
    expectNoPass();
  });

  it("employee session → 403, no pass", async () => {
    const res = await POST(post({ cookie: employeeCookie }));
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "forbidden" } });
    expectNoPass();
  });

  it("admin session → 200, trigger admin", async () => {
    const res = await POST(post({ cookie: adminCookie }));
    expect(res.status).toBe(200);
    expect(svc.runClaimReconciliation).toHaveBeenCalledWith(
      { trigger: "admin", actorUserId: FIXTURE_STAFF_IDS.admin, maxSiigoRequests: 12, dianRefresh: expect.any(Function) },
      expect.objectContaining({ getSiigo: expect.any(Function), deadline: expect.any(Object) }),
    );
    await expect(res.json()).resolves.toMatchObject({ trigger: "admin", throttled: false });
  });

  it("T8 (8.12): an admin PERSON's id reaches the slot, the pass and the DIAN phase; the cron has none", async () => {
    vi.mocked(getPool).mockReturnValue({ query: async () => staffRowResult({ role: "admin" }) } as never);
    svc.runClaimReconciliation.mockImplementation(async (opts: { trigger: string; dianRefresh: (left: unknown) => Promise<unknown> }) => {
      await opts.dianRefresh({ maxSiigoRequests: 8, getSiigo: vi.fn() });
      return { ...SUMMARY, trigger: opts.trigger };
    });
    dianSvc.runDianRefresh.mockResolvedValue(DIAN);
    const res = await POST(post({ cookie: `${SESSION_COOKIE_NAME}=${await staffSessionToken({ role: "admin" })}` }));
    expect(res.status).toBe(200);
    expect(slot.claimReconcileSlot).toHaveBeenCalledWith("admin", undefined, STAFF_ID);
    expect(svc.runClaimReconciliation).toHaveBeenCalledWith(expect.objectContaining({ trigger: "admin", actorUserId: STAFF_ID }), expect.anything());
    expect(dianSvc.runDianRefresh).toHaveBeenCalledWith({ trigger: "admin", actorUserId: STAFF_ID, maxSiigoRequests: 8 }, expect.anything());
  });

  it("correct Bearer → 200, trigger cron, the cap read from the emission mode", async () => {
    svc.readSiigoRequestCap.mockResolvedValue(4);
    const res = await POST(post(bearer(SECRET)));
    expect(res.status).toBe(200);
    expect(svc.runClaimReconciliation).toHaveBeenCalledWith({ trigger: "cron", actorUserId: null, maxSiigoRequests: 4, dianRefresh: expect.any(Function) }, expect.anything());
  });

  it("the Siigo token is requested lazily, under the request deadline", async () => {
    await POST(post(bearer(SECRET)));
    expect(auth.getSiigoAccessToken).not.toHaveBeenCalled();
    const deps = svc.runClaimReconciliation.mock.calls[0][1] as { getSiigo: () => Promise<unknown>; deadline: unknown };
    await deps.getSiigo();
    expect(auth.getSiigoAccessToken).toHaveBeenCalledWith(undefined, deps.deadline);
  });
});

describe("POST /api/claims/reconcile — response and throttle", () => {
  it("answers counts and codes only: no consultation ids, document ids or per-claim rows", async () => {
    const res = await POST(post(bearer(SECRET)));
    const body = await res.json();
    expect(body).toEqual({
      throttled: false,
      trigger: "cron",
      candidates: 3,
      decided: 2,
      skipped: 0,
      siigoRequests: 4,
      stop: null,
      codes: { emitted: 1, absent: 2 },
      historyRepairs: { repaired: 1 },
      dian: null,
    });
    const text = JSON.stringify(body);
    for (const leak of ["CONS-", "DOC-SECRET", "pending", "unknown"]) expect(text).not.toContain(leak);
  });

  it("an early stop is still a 200 carrying the stop code", async () => {
    svc.runClaimReconciliation.mockResolvedValue({ ...SUMMARY, stop: "siigo_error", results: [] });
    const res = await POST(post(bearer(SECRET)));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ stop: "siigo_error", codes: {} });
  });

  it("asks for the slot under its own trigger", async () => {
    await POST(post(bearer(SECRET)));
    await POST(post({ cookie: adminCookie }));
    expect(slot.claimReconcileSlot.mock.calls).toEqual([["cron", undefined, null], ["admin", undefined, FIXTURE_STAFF_IDS.admin]]);
  });

  it("slot taken (a pass less than 2 minutes ago) → 200 throttled, no Siigo, no pass (cron and admin alike)", async () => {
    slot.claimReconcileSlot.mockResolvedValue(false);
    for (const headers of [bearer(SECRET), { cookie: adminCookie }]) {
      const res = await POST(post(headers));
      expect(res.status).toBe(200);
      await expect(res.json()).resolves.toMatchObject({ throttled: true });
    }
    expect(svc.runClaimReconciliation).not.toHaveBeenCalled();
    expect(svc.readSiigoRequestCap).not.toHaveBeenCalled();
    expect(auth.getSiigoAccessToken).not.toHaveBeenCalled();
  });

  it("the slot failing → 503, no pass (never read as 'no recent pass')", async () => {
    slot.claimReconcileSlot.mockRejectedValue(new Error("db down"));
    const res = await POST(post(bearer(SECRET)));
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({ error: { code: "database_unavailable" } });
    expect(svc.runClaimReconciliation).not.toHaveBeenCalled();
  });

  it("the pass throwing → 503 reconcile_failed, without claiming nothing was touched", async () => {
    svc.runClaimReconciliation.mockRejectedValue(new Error("lease failed"));
    const res = await POST(post(bearer(SECRET)));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toMatchObject({ error: { code: "reconcile_failed" } });
    expect(body.error.message).not.toContain("No se tocó");
  });

  it("task 11.8 — the pass gets the DIAN phase; it runs on what the claims left, under the caller's trigger", async () => {
    const shared = vi.fn();
    svc.runClaimReconciliation.mockImplementation(async (opts: { trigger: string; dianRefresh: (left: unknown) => Promise<unknown> }) => {
      const dian = await opts.dianRefresh({ maxSiigoRequests: 8, getSiigo: shared });
      return { ...SUMMARY, trigger: opts.trigger, dian };
    });
    const res = await POST(post({ cookie: adminCookie }));
    await expect(res.json()).resolves.toMatchObject({ trigger: "admin", dian: DIAN });
    expect(dianSvc.runDianRefresh).toHaveBeenCalledWith(
      { trigger: "admin", actorUserId: FIXTURE_STAFF_IDS.admin, maxSiigoRequests: 8 },
      expect.objectContaining({ getSiigo: shared, deadline: expect.any(Object) }),
    );
  });

  it("task 11.8 — the DIAN phase not run (no cap left, pass cut) → dian: null", async () => {
    const res = await POST(post(bearer(SECRET)));
    await expect(res.json()).resolves.toMatchObject({ dian: null });
    expect(dianSvc.runDianRefresh).not.toHaveBeenCalled();
  });

  it("pins maxDuration = 300", () => {
    expect(maxDuration).toBe(300);
  });
});
