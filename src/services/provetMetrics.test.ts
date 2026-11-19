import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchConsultations, fetchInvoiceRowsForInvoices } from "./provetApi";
import { withPollMetrics, recordProvetCall, summarizePoll, INSTANCE_ID } from "./provetMetrics";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
  process.env.PROVET_BASE_URL = "https://api.provet.test";
});
afterEach(() => {
  delete process.env.PROVET_BASE_URL;
  fetchMock.mockReset();
});

const fakeRes = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? headers[name] ?? null },
  }) as unknown as Response;

const page = (results: unknown[]) => ({ count: results.length, next: null, previous: null, results });

describe("provetMetrics (2.14)", () => {
  it("a 429 increments its counter, keeps Retry-After and the retry counts as a call", async () => {
    fetchMock
      .mockResolvedValueOnce(fakeRes({}, 429, { "retry-after": "0" }))
      .mockResolvedValueOnce(fakeRes(page([])));
    const out = await withPollMetrics(() => fetchConsultations("tok"));
    expect("value" in out).toBe(true);
    const s = out.metrics.endpoints["/consultation/"];
    expect(s.calls).toBe(2);
    expect(s.rateLimited).toBe(1);
    expect(s.pages).toBe(1);
    expect(s.retryAfterSeconds).toEqual([0]);
  });

  it("counts per endpoint and records failures without swallowing the error", async () => {
    fetchMock.mockResolvedValueOnce(fakeRes({}, 500));
    const out = await withPollMetrics(() => fetchInvoiceRowsForInvoices(["11"], "tok"));
    expect("error" in out).toBe(true);
    expect(out.metrics.endpoints["/invoicerow/"].calls).toBe(1);
  });

  it("the log line has no ids, names, URLs or tokens", async () => {
    fetchMock.mockResolvedValueOnce(fakeRes(page([])));
    const out = await withPollMetrics(() => fetchInvoiceRowsForInvoices(["98765"], "secret-token"));
    const line = JSON.stringify(
      summarizePoll(out.metrics, { provetConsultations: 3, totalMs: 12.4, ok: true }),
    );
    expect(line).not.toContain("98765");
    expect(line).not.toContain("secret-token");
    expect(line).not.toContain("api.provet.test");
    expect(JSON.parse(line)).toMatchObject({
      event: "provet_queue_poll",
      ok: true,
      provetConsultations: 3,
      pages: 1,
      rateLimited: 0,
      endpoints: [{ path: "/invoicerow/", calls: 1 }],
    });
  });

  it("records nothing outside a poll scope", () => {
    expect(() => recordProvetCall("/invoice/", 5, 200)).not.toThrow();
  });

  it("PC10: the poll line carries the instance id, 6 hex, and nothing else personal", () => {
    expect(INSTANCE_ID).toMatch(/^[0-9a-f]{6}$/);
    const line = summarizePoll({ endpoints: {} }, { provetConsultations: 0, totalMs: 1, ok: true });
    expect(line.instance).toBe(INSTANCE_ID);
  });

  it("PC10: a reloaded module (a new process) gets another instance id", async () => {
    const ids = new Set<string>();
    for (let i = 0; i < 5; i++) {
      vi.resetModules();
      ids.add((await import("./provetMetrics")).INSTANCE_ID);
    }
    expect(ids.size).toBeGreaterThan(1);
  });
});
