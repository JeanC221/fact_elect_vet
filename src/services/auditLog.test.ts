import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query }) }));

import {
  writeAuditEvent, recordLoginFailure, flushLoginFailures, resetLoginFailureAggregator,
  AUDIT_WRITE_TIMEOUT_MS, LOGIN_FAILED_WINDOW_MS,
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
    expect(params).toHaveLength(11);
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
