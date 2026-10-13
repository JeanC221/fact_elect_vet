import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Task 6.8 — the endpoint's start slot. The SQL itself (advisory lock,
 * concurrent callers, failed passes) was run against a real Postgres 16
 * (`docs/AUDIT_REPORT.md` §8.3, 6.8); here a fake client pins the transaction
 * shape: lock before the check, INSERT only when free, ROLLBACK on error.
 */

const { db } = vi.hoisted(() => ({
  db: {
    calls: [] as { sql: string; params?: unknown[] }[],
    recent: false,
    failOn: null as string | null,
    rollbackFails: false,
    released: [] as unknown[],
  },
}));

vi.mock("@/services/db", () => ({
  getPool: () => ({
    connect: async () => ({
      query: async (sql: string, params?: unknown[]) => {
        db.calls.push({ sql, params });
        if (sql === "ROLLBACK" && db.rollbackFails) throw new Error("connection lost");
        if (db.failOn && sql.includes(db.failOn)) throw new Error(`fail on ${db.failOn}`);
        if (sql.includes("SELECT EXISTS")) return { rows: [{ recent: db.recent }] };
        return { rows: [] };
      },
      release: (broken?: unknown) => db.released.push(broken),
    }),
  }),
}));

import { claimReconcileSlot, RECONCILE_SLOT_LOCK_KEY, RECONCILE_THROTTLE_MS } from "./reconcileThrottle";

beforeEach(() => {
  db.calls = [];
  db.recent = false;
  db.failOn = null;
  db.rollbackFails = false;
  db.released = [];
});

const sqls = () => db.calls.map((c) => c.sql.split("\n")[0].trim());

describe("claimReconcileSlot", () => {
  it("free slot: lock → check → INSERT ops.reconcile_start → COMMIT, returns true", async () => {
    expect(await claimReconcileSlot("cron")).toBe(true);
    expect(sqls()).toEqual([
      "BEGIN",
      "SET LOCAL statement_timeout = 5000",
      "SELECT pg_advisory_xact_lock($1)",
      "SELECT EXISTS (",
      "INSERT INTO audit_events (event, outcome, actor_role, detail, actor_user_id)",
      "COMMIT",
    ]);
    expect(db.calls[2].params).toEqual([RECONCILE_SLOT_LOCK_KEY]);
    expect(db.calls[3].params).toEqual([RECONCILE_THROTTLE_MS / 1000]);
    expect(db.calls[4].params).toEqual(["ops.reconcile_start", "ok", "system", JSON.stringify({ trigger: "cron" }), null]);
    expect(db.released).toEqual([undefined]);
  });

  it("the admin's slot is written with actor admin", async () => {
    await claimReconcileSlot("admin");
    expect(db.calls[4].params).toEqual(["ops.reconcile_start", "ok", "admin", JSON.stringify({ trigger: "admin" }), null]);
  });

  it("T8 (8.12): the admin's id is the slot row's actor; a malformed one is dropped, never stored", async () => {
    const id = "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4";
    await claimReconcileSlot("admin", RECONCILE_THROTTLE_MS, id);
    expect(db.calls[4].params).toEqual(["ops.reconcile_start", "ok", "admin", JSON.stringify({ trigger: "admin" }), id]);
  });

  it("taken slot: no INSERT, COMMIT, returns false", async () => {
    db.recent = true;
    expect(await claimReconcileSlot("cron")).toBe(false);
    expect(sqls()).not.toContain("INSERT INTO audit_events (event, outcome, actor_role, detail)");
    expect(sqls().at(-1)).toBe("COMMIT");
  });

  it("the check counts only cron/admin starts in the window, minus those whose pass failed", async () => {
    await claimReconcileSlot("cron");
    const check = db.calls[3].sql;
    expect(check).toContain("s.event = 'ops.reconcile_start'");
    expect(check).toContain("s.occurred_at > now() - make_interval(secs => $1)");
    expect(check).toContain("f.event = 'ops.reconcile_run'");
    expect(check).toContain("f.outcome = 'failed'");
    expect(check).toContain("f.id > s.id");
    // A failed queue pass must not free a cron/admin slot whose pass is still running.
    expect(check).toContain("f.detail->>'trigger' = s.detail->>'trigger'");
  });

  it.each(["pg_advisory_xact_lock", "SELECT EXISTS", "INSERT INTO"])("a failure on %s → ROLLBACK and throws (never a pass)", async (step) => {
    db.failOn = step;
    await expect(claimReconcileSlot("cron")).rejects.toThrow(`fail on ${step}`);
    expect(sqls().at(-1)).toBe("ROLLBACK");
    expect(sqls()).not.toContain("COMMIT");
    expect(db.released).toEqual([undefined]);
  });

  it("a failed ROLLBACK drops the connection instead of returning it to the pool", async () => {
    db.failOn = "SELECT EXISTS";
    db.rollbackFails = true;
    await expect(claimReconcileSlot("cron")).rejects.toThrow("fail on SELECT EXISTS");
    expect(db.released).toEqual([true]);
  });
});
