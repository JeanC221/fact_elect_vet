import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchConsultationsModifiedSince, staleRange, windowStart, STALE_RANGE_DAYS } from "./provetApi";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const saved = process.env.PROVET_SYNC_WINDOW_DAYS;
beforeEach(() => {
  process.env.PROVET_BASE_URL = "https://api.provet.test";
  delete process.env.PROVET_SYNC_WINDOW_DAYS;
});
afterEach(() => {
  delete process.env.PROVET_BASE_URL;
  if (saved === undefined) delete process.env.PROVET_SYNC_WINDOW_DAYS;
  else process.env.PROVET_SYNC_WINDOW_DAYS = saved;
  fetchMock.mockReset();
});

const fakeRes = (body: unknown): Response =>
  ({ ok: true, status: 200, json: async () => body, headers: { get: () => null } }) as unknown as Response;

describe("staleRange (task 2.18)", () => {
  it("covers the 30 days right before the sync window, minute-truncated so it abuts the queue", () => {
    const now = Date.parse("2026-10-03T12:34:56.789Z");
    const { from, to } = staleRange(now);
    expect(STALE_RANGE_DAYS).toBe(30);
    expect(to.toISOString()).toBe("2026-09-28T12:34:00.000Z"); // now − 5 d
    expect(from.toISOString()).toBe("2026-08-29T12:34:00.000Z"); // to − 30 d
  });

  it("`to` IS the queue's window start (one source, no gap)", () => {
    const now = Date.parse("2026-10-03T12:34:56.789Z");
    expect(staleRange(now).to).toEqual(windowStart(now));
  });

  it("follows PROVET_SYNC_WINDOW_DAYS", () => {
    process.env.PROVET_SYNC_WINDOW_DAYS = "7";
    const { to } = staleRange(Date.parse("2026-10-03T00:00:00Z"));
    expect(to.toISOString()).toBe("2026-09-26T00:00:00.000Z");
  });
});

describe("fetchConsultationsModifiedSince (task 2.18)", () => {
  it("asks /consultation/ for modified__gte only — never the whole history, never the unmeasured __lte", async () => {
    fetchMock.mockResolvedValue(fakeRes({ count: 0, next: null, previous: null, results: [] }));
    await fetchConsultationsModifiedSince(new Date("2026-08-29T12:34:00Z"), "tok");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = decodeURIComponent(String(fetchMock.mock.calls[0][0]));
    expect(url).toContain("/consultation/?");
    expect(url.match(/modified__gte=2026-08-29 12:34\+00:00/g)).toHaveLength(1);
    expect(url).not.toContain("modified__lte");
  });
});
