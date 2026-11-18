import { describe, it, expect, vi } from "vitest";
import { REQUEST_BUDGET_MS, QUEUE_BUDGET_MS, DIAN_CHECK_BUDGET_MS } from "@/services/httpTimeout";
import { ADMIN_RELEASE_IN_FLIGHT_MINUTES } from "@/services/invoiceClaims";
import { QUEUE_STATE_TIMEOUT_MS } from "@/services/queueStateStore";

// Route modules pull in DB/auth services at import time; only exports matter here.
vi.mock("@/services/db", () => ({ getPool: vi.fn(), query: vi.fn() }));

describe("emission routes maxDuration", () => {
  it.each([
    ["invoices", () => import("./invoices/route")],
    ["credit-notes", () => import("./credit-notes/route")],
    ["partial-credit-notes", () => import("./partial-credit-notes/route")],
    // Task 6.8 — not an emission route, but its pass runs under REQUEST_BUDGET_MS too.
    ["claims/reconcile", () => import("./claims/reconcile/route")],
  ])("%s pins maxDuration = 300 and the budget fits inside it", async (_name, load) => {
    const mod = await load();
    expect(mod.maxDuration).toBe(300);
    expect(REQUEST_BUDGET_MS).toBeLessThan(mod.maxDuration * 1000);
    // M.3 — the admin unblock's in-flight window must outlast any attempt (with at least a minute of margin).
    expect(ADMIN_RELEASE_IN_FLIGHT_MINUTES * 60).toBeGreaterThanOrEqual(mod.maxDuration + 60);
  });
});

describe("queue route maxDuration", () => {
  it("pins maxDuration = 80 and the queue budget fits inside it", async () => {
    const mod = await import("./consultations/route");
    expect(mod.maxDuration).toBe(80);
    expect(QUEUE_BUDGET_MS).toBeLessThan(mod.maxDuration * 1000);
  });
});

describe("DIAN status check route maxDuration", () => {
  it("pins maxDuration = 60 and the check budget fits inside it (task 11.12)", async () => {
    const mod = await import("./invoices/[id]/dian-status/route");
    expect(mod.maxDuration).toBe(60);
    expect(DIAN_CHECK_BUDGET_MS).toBeLessThan(mod.maxDuration * 1000);
  });
});

describe("document download route maxDuration", () => {
  it("pins maxDuration = 60 and the download budget fits inside it (task 13.7)", async () => {
    const mod = await import("./invoices/[id]/[format]/route");
    expect(mod.maxDuration).toBe(60);
    expect(mod.DOWNLOAD_BUDGET_MS).toBeLessThan(mod.maxDuration * 1000);
  });

  // NC9 (H-6): a PDF took 19.4 s in one measured run, so 30 s left little margin.
  // The route uses min(timeout, remaining budget), so a larger per-request
  // timeout can never push the total past DOWNLOAD_BUDGET_MS.
  it("NC9 — the per-download timeout is 45 s and never exceeds the route budget", async () => {
    const mod = await import("./invoices/[id]/[format]/route");
    const { SIIGO_DOWNLOAD_TIMEOUT_MS } = await import("@/services/siigoApi");
    expect(SIIGO_DOWNLOAD_TIMEOUT_MS).toBe(45_000);
    expect(SIIGO_DOWNLOAD_TIMEOUT_MS).toBeLessThanOrEqual(mod.DOWNLOAD_BUDGET_MS);
  });
});

describe("light queue-state route maxDuration", () => {
  it("pins maxDuration = 15; the cross's bound fits the route budget, which fits maxDuration (M.6a)", async () => {
    const mod = await import("./queue-state/route");
    expect(mod.maxDuration).toBe(15);
    expect(QUEUE_STATE_TIMEOUT_MS).toBeLessThan(mod.QUEUE_STATE_ROUTE_BUDGET_MS);
    expect(mod.QUEUE_STATE_ROUTE_BUDGET_MS).toBeLessThan(mod.maxDuration * 1000);
  });
});
