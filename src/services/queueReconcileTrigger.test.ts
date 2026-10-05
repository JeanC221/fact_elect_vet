import { describe, it, expect, vi, beforeEach } from "vitest";

const scheduled = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[] }));
vi.mock("@/services/withAudit", () => ({
  schedule: (task: () => Promise<void>) => {
    scheduled.tasks.push(task);
  },
}));
vi.mock("@/services/claimReconciler", () => ({
  runClaimReconciliation: vi.fn(async () => ({})),
  readSiigoRequestCap: vi.fn(async () => 4),
}));
vi.mock("@/services/siigoAuth", () => ({ getSiigoAccessToken: vi.fn() }));

import {
  QUEUE_RECONCILE_INTERVAL_MS,
  resetQueueReconcileThrottle,
  scheduleQueueReconciliation,
} from "@/services/queueReconcileTrigger";
import { readSiigoRequestCap, runClaimReconciliation } from "@/services/claimReconciler";

const T0 = 1_000_000;
const MAX = 80_000;

async function runScheduled() {
  for (const task of scheduled.tasks.splice(0)) await task();
}

beforeEach(() => {
  resetQueueReconcileThrottle();
  scheduled.tasks.length = 0;
  vi.mocked(runClaimReconciliation).mockClear();
  vi.mocked(readSiigoRequestCap).mockClear();
});

describe("scheduleQueueReconciliation (6.10)", () => {
  it("one pass per instance every 5 min, counted from when it was scheduled", () => {
    scheduleQueueReconciliation(T0, MAX, () => T0);
    scheduleQueueReconciliation(T0 + 1_000, MAX, () => T0 + 1_000);
    scheduleQueueReconciliation(T0 + QUEUE_RECONCILE_INTERVAL_MS - 1, MAX, () => T0 + QUEUE_RECONCILE_INTERVAL_MS - 1);
    expect(scheduled.tasks).toHaveLength(1);
    scheduleQueueReconciliation(T0 + QUEUE_RECONCILE_INTERVAL_MS, MAX, () => T0 + QUEUE_RECONCILE_INTERVAL_MS);
    expect(scheduled.tasks).toHaveLength(2);
  });

  it("the 40 s are cut to what is left of maxDuration (minus a 10 s margin)", async () => {
    // Queue answered 45 s into an 80 s function: 80 − 10 − 45 = 25 s.
    scheduleQueueReconciliation(T0, MAX, () => T0 + 45_000);
    await runScheduled();
    const [options, deps] = vi.mocked(runClaimReconciliation).mock.calls[0];
    expect(options).toMatchObject({ trigger: "queue", maxSiigoRequests: 4, maxClaims: 1, maxHistoryRepairs: 0 });
    expect(deps.deadline.remainingMs()).toBe(25_000);
  });

  it("too little life left (< 20 s) → nothing runs and the slot stays free", () => {
    scheduleQueueReconciliation(T0, MAX, () => T0 + 51_000);
    expect(scheduled.tasks).toHaveLength(0);
    scheduleQueueReconciliation(T0 + 52_000, MAX, () => T0 + 52_000);
    expect(scheduled.tasks).toHaveLength(1);
  });

  it("a late after() gets less time, not more: the end is absolute", async () => {
    let clock = T0 + 30_000;
    scheduleQueueReconciliation(T0, MAX, () => clock); // ends at min(70 s, 40 s + 30 s) = 70 s
    clock = T0 + 38_000; // after() runs 8 s later
    await runScheduled();
    const [, deps] = vi.mocked(runClaimReconciliation).mock.calls[0];
    expect(deps.deadline.remainingMs()).toBe(32_000);
  });

  it("< 20 s left once after() runs → no pass (no lease, no event) and the slot is given back", async () => {
    let clock = T0 + 45_000; // ends at 70 s: 25 s at schedule time
    scheduleQueueReconciliation(T0, MAX, () => clock);
    clock = T0 + 50_001; // 19.999 s left when after() runs
    await runScheduled();
    expect(runClaimReconciliation).not.toHaveBeenCalled();
    scheduleQueueReconciliation(clock, MAX, () => clock);
    expect(scheduled.tasks).toHaveLength(1);
  });

  it("a failing cap read or pass is logged, never thrown", async () => {
    vi.mocked(readSiigoRequestCap).mockRejectedValueOnce(new Error("db down"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    scheduleQueueReconciliation(T0, MAX, () => T0);
    await expect(runScheduled()).resolves.toBeUndefined();
    expect(runClaimReconciliation).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });
});
