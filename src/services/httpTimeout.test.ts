import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createDeadline, fetchWithTimeout, HttpTimeoutError } from "./httpTimeout";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const hangingFetch = (_url: unknown, init?: RequestInit) =>
  new Promise<Response>((_res, rej) => {
    init?.signal?.addEventListener("abort", () => rej(init.signal!.reason));
  });

describe("createDeadline", () => {
  it("reports remaining time and expires when the budget is spent", () => {
    let t = 1000;
    const d = createDeadline(500, () => t);
    expect(d.remainingMs()).toBe(500);
    expect(d.expired()).toBe(false);
    t += 200;
    expect(d.remainingMs()).toBe(300);
    t += 400;
    expect(d.remainingMs()).toBe(0);
    expect(d.expired()).toBe(true);
  });
});

describe("fetchWithTimeout", () => {
  it("returns the response and passes a signal", async () => {
    const res = { ok: true } as Response;
    fetchMock.mockResolvedValue(res);
    await expect(fetchWithTimeout("https://x.test", { method: "POST" }, 1000)).resolves.toBe(res);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("throws HttpTimeoutError when the request hangs", async () => {
    fetchMock.mockImplementation(hangingFetch);
    const p = fetchWithTimeout("https://x.test", {}, 20);
    await expect(p).rejects.toBeInstanceOf(HttpTimeoutError);
    await expect(p).rejects.toMatchObject({ timeoutMs: 20 });
  });

  it("times out immediately when the deadline is already exhausted", async () => {
    fetchMock.mockImplementation(hangingFetch);
    await expect(fetchWithTimeout("https://x.test", {}, 0)).rejects.toBeInstanceOf(HttpTimeoutError);
  });

  it("propagates an external abort without reporting a timeout", async () => {
    fetchMock.mockImplementation(hangingFetch);
    const ac = new AbortController();
    const p = fetchWithTimeout("https://x.test", { signal: ac.signal }, 10_000);
    ac.abort(new Error("caller cancelled"));
    await expect(p).rejects.toThrow("caller cancelled");
    await expect(p).rejects.not.toBeInstanceOf(HttpTimeoutError);
  });

  it("rethrows network failures as-is", async () => {
    const netErr = new TypeError("fetch failed");
    fetchMock.mockRejectedValue(netErr);
    await expect(fetchWithTimeout("https://x.test", {}, 1000)).rejects.toBe(netErr);
  });
});
