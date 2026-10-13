import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { query, release } = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query, connect: async () => ({ query, release }) }) }));

import {
  writeAuditEvent, recordLoginFailure, flushLoginFailures, resetLoginFailureAggregator,
  AUDIT_WRITE_TIMEOUT_MS, LOGIN_FAILED_WINDOW_MS, listAuditEvents, AUDIT_LIST_MAX_LIMIT,
} from "./auditLog";

const ev = { event: "invoice.emit", outcome: "ok", actor_role: "employee" } as const;

beforeEach(() => {
  query.mockReset();
  query.mockResolvedValue({ rowCount: 1 });
  resetLoginFailureAggregator();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("writeAuditEvent", () => {
  it("never sends a key outside the allow-list to the INSERT", async () => {
    await writeAuditEvent({
      ...ev, document_id: "D1",
      detail: { number: "FV-1", email: "a@b.co", identification: "123", name: "Ana", message: "boom" },
      email: "a@b.co", name: "Ana", identification: "123", message: "boom",
    } as never);
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/^INSERT INTO audit_events/);
    expect(params).toHaveLength(12);
    const text = JSON.stringify(params);
    for (const leaked of ["a@b.co", "123", "Ana", "boom", "email", "identification", "message"]) {
      expect(text).not.toContain(leaked);
    }
    expect(params[9]).toBe(JSON.stringify({ number: "FV-1" }));
  });

  it("does not write when a mandatory field is invalid", async () => {
    await expect(writeAuditEvent({ ...ev, outcome: "nope" } as never)).resolves.toBeUndefined();
    expect(query).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });

  it("resolves undefined and logs only the event name when the DB throws", async () => {
    query.mockRejectedValue(new Error("password=secret"));
    await expect(writeAuditEvent({ ...ev, document_id: "D1" })).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("[audit]"), "invoice.emit");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret");
  });

  it("resolves undefined when getPool itself throws", async () => {
    query.mockImplementation(() => { throw new Error("no pool"); });
    await expect(writeAuditEvent(ev)).resolves.toBeUndefined();
  });

  it("resolves after 3 s when the DB never answers", async () => {
    vi.useFakeTimers();
    query.mockReturnValue(new Promise(() => undefined));
    let done = false;
    const p = writeAuditEvent(ev).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(AUDIT_WRITE_TIMEOUT_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(done).toBe(true);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("[audit]"), "invoice.emit");
  });
});

describe("auth.login_failed aggregation", () => {
  it("turns 100 failures in a minute into 1 INSERT with count 100", async () => {
    vi.useFakeTimers();
    for (let i = 0; i < 100; i++) recordLoginFailure("invalid_credentials");
    expect(query).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(LOGIN_FAILED_WINDOW_MS);
    expect(query).toHaveBeenCalledTimes(1);
    const params = query.mock.calls[0][1];
    expect(params[0]).toBe("auth.login_failed");
    expect(params[2]).toBe("anonymous");
    expect(params[4]).toBe("invalid_credentials");
    expect(JSON.parse(params[9])).toEqual({ count: 100 });
  });

  it("reports locked_out if any failure in the window was a lockout, then starts a new window", async () => {
    vi.useFakeTimers();
    recordLoginFailure("invalid_credentials");
    recordLoginFailure("locked_out");
    await vi.advanceTimersByTimeAsync(LOGIN_FAILED_WINDOW_MS);
    expect(query.mock.calls[0][1][4]).toBe("locked_out");
    recordLoginFailure("invalid_credentials");
    await vi.advanceTimersByTimeAsync(LOGIN_FAILED_WINDOW_MS);
    expect(query).toHaveBeenCalledTimes(2);
    expect(JSON.parse(query.mock.calls[1][1][9])).toEqual({ count: 1 });
  });

  it("a failure after an overdue window (timer never ran) flushes it and returns that write", async () => {
    vi.useFakeTimers();
    await recordLoginFailure("invalid_credentials");
    await recordLoginFailure("invalid_credentials");
    vi.setSystemTime(Date.now() + 2 * LOGIN_FAILED_WINDOW_MS); // frozen instance: clock moves, timer does not
    await recordLoginFailure("locked_out");
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][1][4]).toBe("invalid_credentials");
    expect(JSON.parse(query.mock.calls[0][1][9])).toEqual({ count: 2 });
    await vi.advanceTimersByTimeAsync(LOGIN_FAILED_WINDOW_MS);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1][1][4]).toBe("locked_out");
    expect(JSON.parse(query.mock.calls[1][1][9])).toEqual({ count: 1 });
  });

  it("flushLoginFailures writes early and is a no-op when nothing is pending", async () => {
    await flushLoginFailures();
    expect(query).not.toHaveBeenCalled();
    recordLoginFailure("invalid_credentials");
    await flushLoginFailures();
    expect(query).toHaveBeenCalledTimes(1);
    await flushLoginFailures();
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe("listAuditEvents (task 3.10)", () => {
  const row = (id: string) => ({
    id, occurred_at: new Date("2026-10-04T10:00:00-05:00"), event: "invoice.emit", outcome: "ok", actor_role: "employee",
    http_status: 200, code: "Accepted", consultation_id: "C-1", document_id: "D-1", related_id: null,
    amount_cents: "9007199254740", detail: null, vercel_id: "x", actor_name: null,
  });

  it("caps the page at 200 whatever the caller asks, and reads one extra row for the cursor", async () => {
    query.mockResolvedValue({ rows: [] });
    await listAuditEvents({ limit: 10_000 });
    expect(query.mock.calls[2][1]).toEqual([AUDIT_LIST_MAX_LIMIT + 1]);
    query.mockClear();
    await listAuditEvents({ limit: Number.NaN });
    expect(query.mock.calls[2][1]).toEqual([AUDIT_LIST_MAX_LIMIT + 1]);
  });

  it("maps bigint text and timestamp text into the admin shape, without vercel_id", async () => {
    query.mockResolvedValue({ rows: [row("5")] });
    const { events, nextCursor } = await listAuditEvents({ limit: 1 });
    expect(nextCursor).toBeNull();
    expect(events[0]).toMatchObject({ id: "5", occurredAt: "2026-10-04T15:00:00.000Z", amountCents: 9007199254740 });
    expect(events[0]).not.toHaveProperty("vercelId");
  });

  it("T8 (8.12): joins the actor's display name only; the id and the email never leave", async () => {
    query.mockResolvedValue({ rows: [{ ...row("5"), actor_name: "Ana Pérez", actor_user_id: "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4" }] });
    const { events } = await listAuditEvents({ limit: 1 });
    expect(query.mock.calls[2][0]).toContain("LEFT JOIN staff_users u ON u.id = a.actor_user_id");
    expect(events[0].actorName).toBe("Ana Pérez");
    expect(JSON.stringify(events)).not.toMatch(/0b9f8c1e|actor_user_id|email/);
  });

  it("lets a DB failure throw (the route turns it into 503), never an empty page", async () => {
    query.mockRejectedValue(new Error("down"));
    await expect(listAuditEvents({ limit: 5 })).rejects.toThrow("down");
  });
});
