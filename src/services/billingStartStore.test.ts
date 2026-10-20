import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * F.1 — the transaction phases of `writeBillingStart` over a fake client (the
 * SQL itself is pinned by `billingStartStore.pg.test.ts`). What the route's
 * 503 vs 500 rests on: a failure before the COMMIT is rolled back
 * (`query_failed`); one AT the COMMIT is `commit_unknown` and the connection is
 * discarded, never rolled back.
 */
const client = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn() }));
const connect = vi.hoisted(() => vi.fn());
vi.mock("@/services/db", () => ({ getPool: () => ({ connect, query: client.query }) }));

const { writeBillingStart } = await import("./billingStartStore");

const ROW = { billing_start_at: new Date("2026-10-21T13:00:00Z"), updated_at: new Date("2026-10-21T13:00:01Z"), updated_by_name: "Jean" };
const INPUT = { at: new Date("2026-10-22T13:00:00Z"), expected: null, staffUserId: "00000000-0000-4000-8000-00000000000b" };

/** Answers by statement; `fail` names the one that throws. */
function script(fail?: "BEGIN" | "SELECT_LOCK" | "UPDATE" | "COMMIT") {
  client.query.mockImplementation(async (sql: string) => {
    const kind = sql === "BEGIN" ? "BEGIN" : sql === "COMMIT" ? "COMMIT" : sql === "ROLLBACK" ? "ROLLBACK"
      : sql.includes("FOR UPDATE") ? "SELECT_LOCK" : sql.startsWith("UPDATE") ? "UPDATE" : "SELECT";
    if (kind === fail) throw new Error(`${kind} failed`);
    if (kind === "SELECT_LOCK") return { rowCount: 1, rows: [{ billing_start_at: null }] };
    if (kind === "SELECT") return { rowCount: 1, rows: [ROW] };
    return { rowCount: 1, rows: [] };
  });
}

const statements = () => client.query.mock.calls.map(([sql]) => (sql as string).split(" ")[0]);

beforeEach(() => {
  client.query.mockReset();
  client.release.mockReset();
  connect.mockReset().mockResolvedValue(client);
});

describe("writeBillingStart — transaction phases", () => {
  it("commits and returns the new value with the previous one", async () => {
    script();
    await expect(writeBillingStart(INPUT)).resolves.toMatchObject({ billingStartAt: "2026-10-21T13:00:00.000Z", previousBillingStartAt: null });
    expect(statements()).toEqual(["BEGIN", "SELECT", "UPDATE", "SELECT", "COMMIT"]);
    expect(client.release).toHaveBeenCalledWith(undefined);
  });

  it.each(["BEGIN", "SELECT_LOCK", "UPDATE"] as const)("%s fails → query_failed, rolled back, connection reused", async (step) => {
    script(step);
    await expect(writeBillingStart(INPUT)).rejects.toMatchObject({ code: "query_failed" });
    expect(statements().at(-1)).toBe("ROLLBACK");
    expect(client.release).toHaveBeenCalledWith(undefined);
  });

  it("COMMIT fails → commit_unknown, no ROLLBACK, connection discarded", async () => {
    script("COMMIT");
    await expect(writeBillingStart(INPUT)).rejects.toMatchObject({ code: "commit_unknown" });
    expect(statements()).not.toContain("ROLLBACK");
    expect(client.release).toHaveBeenCalledWith(true);
  });

  it("ROLLBACK also fails → still query_failed, connection discarded", async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql.startsWith("UPDATE") || sql === "ROLLBACK") throw new Error("down");
      return sql.includes("FOR UPDATE") ? { rowCount: 1, rows: [{ billing_start_at: null }] } : { rowCount: 1, rows: [] };
    });
    await expect(writeBillingStart(INPUT)).rejects.toMatchObject({ code: "query_failed" });
    expect(client.release).toHaveBeenCalledWith(true);
  });

  it("no connection → query_failed, nothing to release", async () => {
    connect.mockRejectedValue(new Error("pool timeout"));
    await expect(writeBillingStart(INPUT)).rejects.toMatchObject({ code: "query_failed" });
    expect(client.release).not.toHaveBeenCalled();
  });
});
