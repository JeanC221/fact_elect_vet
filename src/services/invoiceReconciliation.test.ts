import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  buildEmissionMarker,
  buildObservations,
  findInvoiceByMarker,
  fetchInvoiceDetail,
  fetchInvoiceSource,
  reconcileInvoice,
  reconcileWindow,
  resolveMarker,
  scanInvoiceMarkers,
  AmbiguousReconciliationError,
  InvoiceDetailUnreadableError,
  ReconciliationBudgetExhaustedError,
  ReconciliationTruncatedError,
  RateLimitWait,
} from "./invoiceReconciliation";
import { SiigoApiError } from "./siigoApi";
import { createDeadline } from "./httpTimeout";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => fetchMock.mockReset());
afterEach(() => fetchMock.mockReset());

const res = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

const listOf = (rows: { id: string; observations?: string | null; number?: number }[]) => ({
  results: rows,
  pagination: { total_results: rows.length },
});

describe("emission marker", () => {
  it("is scoped to the emission attempt, not just the consultation", () => {
    // After an annulment the same consultation is billed again. A marker built
    // only from the consultation id would match the OLD invoice and report a
    // false success.
    const first = buildObservations("19", "keyAAA");
    const second = buildObservations("19", "keyBBB");
    expect(first).not.toBe(second);
    expect(first).toContain("Consulta Provet #19");
    expect(buildEmissionMarker("keyAAA")).toBe("FEV:keyAAA");
  });

  it("keeps the consultation readable for clinic staff inside Siigo Nube", () => {
    expect(buildObservations("38", "k1")).toMatch(/^Consulta Provet #38 · FEV:k1$/);
  });
});

describe("findInvoiceByMarker", () => {
  it("returns the invoice whose observations carry the marker", async () => {
    fetchMock.mockResolvedValue(
      res(listOf([
        { id: "OTHER", observations: "Consulta Provet #1 · FEV:zzz" },
        { id: "MINE", number: 7, observations: "Consulta Provet #19 · FEV:abc" },
      ])),
    );
    await expect(findInvoiceByMarker("FEV:abc", "19", "tok", "P1")).resolves.toEqual({ id: "MINE", number: 7 });
  });

  it("returns null when no document carries the marker — the retry is then safe", async () => {
    fetchMock.mockResolvedValue(res(listOf([{ id: "OTHER", observations: "FEV:zzz" }])));
    await expect(findInvoiceByMarker("FEV:abc", "19", "tok", "P1")).resolves.toBeNull();
  });

  it("tolerates documents with null or missing observations", async () => {
    fetchMock.mockResolvedValue(res(listOf([{ id: "A", observations: null }, { id: "B" }])));
    await expect(findInvoiceByMarker("FEV:abc", "19", "tok", "P1")).resolves.toBeNull();
  });

  it("THROWS when the marker matches more than one document instead of picking one", async () => {
    fetchMock.mockResolvedValue(
      res(listOf([{ id: "A", observations: "FEV:abc" }, { id: "B", observations: "FEV:abc" }])),
    );
    await expect(findInvoiceByMarker("FEV:abc", "19", "tok", "P1")).rejects.toBeInstanceOf(AmbiguousReconciliationError);
  });

  it("searches from YESTERDAY, so an emission near midnight is not missed", async () => {
    fetchMock.mockResolvedValue(res(listOf([])));
    await findInvoiceByMarker("FEV:abc", "19", "tok", "P1");
    const url = fetchMock.mock.calls[0][0] as string;
    const start = /created_start=(\d{4}-\d{2}-\d{2})/.exec(url)![1];
    const end = /created_end=(\d{4}-\d{2}-\d{2})/.exec(url)![1];
    expect(new Date(start).getTime()).toBeLessThan(new Date(end).getTime());
  });

  it("C-4: created_end extends to TOMORROW, not today — Siigo treats a date with no time as T00:00:00 and 'created_end=today' silently excludes everything created today after midnight (docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md, Trampa de fechas sin hora)", async () => {
    fetchMock.mockResolvedValue(res(listOf([])));
    await findInvoiceByMarker("FEV:abc", "19", "tok", "P1");
    const url = fetchMock.mock.calls[0][0] as string;
    const end = /created_end=(\d{4}-\d{2}-\d{2})/.exec(url)![1];
    const todayCOT = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());
    const tomorrowCOT = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date(Date.now() + 86_400_000));
    expect(end).not.toBe(todayCOT);
    expect(end).toBe(tomorrowCOT);
  });

  it("pages until a short page, so a match on page 2 is still found", async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ id: `P1-${i}`, observations: "FEV:zzz" }));
    fetchMock
      .mockResolvedValueOnce(res(listOf(full)))
      .mockResolvedValueOnce(res(listOf([{ id: "HIT", observations: "FEV:abc" }])));
    await expect(findInvoiceByMarker("FEV:abc", "19", "tok", "P1")).resolves.toMatchObject({ id: "HIT" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("THROWS rather than returning null when the lookup itself fails — a failed check is not evidence of absence", async () => {
    fetchMock.mockResolvedValue(res({ error: "boom" }, 503));
    await expect(findInvoiceByMarker("FEV:abc", "19", "tok", "P1")).rejects.toBeInstanceOf(SiigoApiError);
  });

  it("THROWS on a network failure during the lookup", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(findInvoiceByMarker("FEV:abc", "19", "tok", "P1")).rejects.toMatchObject({ code: "service_unavailable" });
  });

  it("C-7: THROWS instead of returning null when the search is truncated at MAX_RECONCILE_PAGES with the marker not yet found — 'I stopped looking' must not be reported as 'it does not exist'", async () => {
    const fullPage = Array.from({ length: 100 }, (_, i) => ({ id: `P-${i}`, observations: "FEV:zzz" }));
    fetchMock.mockResolvedValue(res(listOf(fullPage))); // every one of the 5 pages comes back full, marker never seen
    await expect(findInvoiceByMarker("FEV:abc", "19", "tok", "P1")).rejects.toBeInstanceOf(ReconciliationTruncatedError);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("C-7: does NOT throw when the marker is found within the truncated window — a confirmed hit is a confirmed hit", async () => {
    const fullPage = Array.from({ length: 100 }, (_, i) => ({ id: `P-${i}`, observations: "FEV:zzz" }));
    const pageWithHit = [{ id: "HIT", observations: "FEV:abc" }, ...fullPage.slice(1)];
    // 5 full pages (all reach MAX_RECONCILE_PAGES, the last one still full),
    // but the marker sits on page 3 — existence is already confirmed there.
    fetchMock
      .mockResolvedValueOnce(res(listOf(fullPage)))
      .mockResolvedValueOnce(res(listOf(fullPage)))
      .mockResolvedValueOnce(res(listOf(pageWithHit)))
      .mockResolvedValueOnce(res(listOf(fullPage)))
      .mockResolvedValueOnce(res(listOf(fullPage)));
    await expect(findInvoiceByMarker("FEV:abc", "19", "tok", "P1")).resolves.toMatchObject({ id: "HIT" });
  });

  it("sends the Siigo auth headers", async () => {
    fetchMock.mockResolvedValue(res(listOf([])));
    await findInvoiceByMarker("FEV:abc", "19", "tok-123", "PARTNER");
    const init = fetchMock.mock.calls[0][1] as { headers: Record<string, string> };
    expect(init.headers["Partner-Id"]).toBe("PARTNER");
    expect(init.headers.Authorization).toBe("Bearer tok-123");
  });
});

/** AbortSignal.timeout is not driven by fake timers: shorten it instead. */
async function withHungFetch<T>(fn: () => Promise<T>): Promise<unknown> {
  const realTimeout = AbortSignal.timeout.bind(AbortSignal);
  const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => realTimeout(20));
  try {
    fetchMock.mockImplementation(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener("abort", () => rej(init.signal!.reason));
        }),
    );
    return await fn().catch((e: unknown) => e);
  } finally {
    spy.mockRestore();
  }
}

describe("reconciliation timeouts (task 1.3)", () => {
  it("a hung list page throws request_timeout with no HTTP status — unresolved, never 'absent'", async () => {
    const err = await withHungFetch(() => findInvoiceByMarker("FEV:k", "19", "tok", "P1"));
    expect(err).toBeInstanceOf(SiigoApiError);
    expect((err as SiigoApiError).code).toBe("request_timeout");
    // No status → the route's provablyCreatedNothing() is false → claim not released.
    expect((err as SiigoApiError).status).toBeUndefined();
  });

  it("a hung detail GET throws request_timeout with no HTTP status", async () => {
    const err = await withHungFetch(() => fetchInvoiceDetail("inv-1", "tok", "P1"));
    expect((err as SiigoApiError).code).toBe("request_timeout");
    expect((err as SiigoApiError).status).toBeUndefined();
  });
});

describe("reconciliation under a request deadline (task 1.10)", () => {
  afterEach(() => vi.restoreAllMocks());

  /** Fake clock for the deadline only; fetchWithTimeout's real timer is spied, not run. */
  const clockAt = (start: number) => {
    let t = start;
    return { now: () => t, advance: (ms: number) => { t += ms; } };
  };
  const stamped = { id: "INV-1", number: 7, stamp: { cufe: "C1", status: "Accepted" } };

  it("each lookup gets min(30 s, time left): own ceiling when plenty is left, the remainder when not", async () => {
    const clock = clockAt(0);
    const deadline = createDeadline(40_000, clock.now);
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    fetchMock
      .mockImplementationOnce(async () => { clock.advance(25_000); return res(listOf([{ id: "INV-1", observations: "FEV:k" }])); })
      .mockResolvedValueOnce(res(stamped));

    await expect(reconcileInvoice("FEV:k", "19", "tok", "P1", deadline)).resolves.toMatchObject({ id: "INV-1" });
    expect(timeoutSpy.mock.calls.map((c) => c[0])).toEqual([30_000, 15_000]);
  });

  it("clips every list page to the time left, not only the first", async () => {
    const clock = clockAt(0);
    const deadline = createDeadline(50_000, clock.now);
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    const fullPage = listOf(Array.from({ length: 100 }, (_, i) => ({ id: `X${i}`, observations: "otro" })));
    fetchMock
      .mockImplementationOnce(async () => { clock.advance(20_000); return res(fullPage); })
      .mockImplementationOnce(async () => { clock.advance(20_000); return res(fullPage); })
      .mockResolvedValueOnce(res(listOf([])));

    await expect(findInvoiceByMarker("FEV:k", "19", "tok", "P1", deadline)).resolves.toBeNull();
    expect(timeoutSpy.mock.calls.map((c) => c[0])).toEqual([30_000, 30_000, 10_000]);
  });

  it("without a deadline every lookup keeps its own 30 s (unchanged for other callers)", async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockResolvedValue(res(listOf([])));
    await findInvoiceByMarker("FEV:k", "19", "tok", "P1");
    expect(timeoutSpy).toHaveBeenCalledWith(30_000);
  });

  it("a spent deadline throws ReconciliationBudgetExhaustedError WITHOUT calling Siigo — status-less, never 'absent'", async () => {
    const clock = clockAt(0);
    const deadline = createDeadline(1_000, clock.now);
    clock.advance(1_000);
    const err = await reconcileInvoice("FEV:k", "19", "tok", "P1", deadline).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect(err).toBeInstanceOf(SiigoApiError);
    expect((err as SiigoApiError).code).toBe("request_timeout");
    // No status → the route's provablyCreatedNothing() is false → claim not released.
    expect((err as SiigoApiError).status).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a deadline spent between the list and the detail GET throws instead of reporting the match as absent", async () => {
    const clock = clockAt(0);
    const deadline = createDeadline(10_000, clock.now);
    fetchMock.mockImplementationOnce(async () => { clock.advance(10_000); return res(listOf([{ id: "INV-1", observations: "FEV:k" }])); });
    const err = await reconcileInvoice("FEV:k", "19", "tok", "P1", deadline).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a deadline spent between the list and the detail GET keeps the id it FOUND on the error — 'exists, CUFE unread', not 'unverified'", async () => {
    const clock = clockAt(0);
    const deadline = createDeadline(10_000, clock.now);
    fetchMock.mockImplementationOnce(async () => { clock.advance(10_000); return res(listOf([{ id: "INV-1", number: 7, observations: "FEV:k" }])); });
    const err = await reconcileInvoice("FEV:k", "19", "tok", "P1", deadline).catch((e: unknown) => e);
    expect((err as ReconciliationBudgetExhaustedError).foundInvoice).toEqual({ id: "INV-1", number: 7 });
    expect((err as Error).message).toContain("la factura sí existe: id INV-1, número 7");
    expect((err as Error).name).toBe("ReconciliationBudgetExhaustedError");
  });

  it.each([429, 404, 500])("(6.3) the detail GET answers %i after a match → InvoiceDetailUnreadableError with the id, no status", async (status) => {
    fetchMock
      .mockResolvedValueOnce(res(listOf([{ id: "INV-1", number: 7, observations: "FEV:k" }])))
      .mockResolvedValueOnce(res({}, status));
    const err = await reconcileInvoice("FEV:k", "19", "tok", "P1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InvoiceDetailUnreadableError);
    expect(err).not.toBeInstanceOf(SiigoApiError);
    expect((err as InvoiceDetailUnreadableError).foundInvoice).toEqual({ id: "INV-1", number: 7 });
    expect(((err as InvoiceDetailUnreadableError).detailError as SiigoApiError).status).toBe(status);
    expect((err as Error).message).toContain("sí existe en Siigo (id INV-1, número 7)");
  });

  it("(6.3) a detail body that fails the schema after a match keeps the id too", async () => {
    fetchMock
      .mockResolvedValueOnce(res(listOf([{ id: "INV-1", observations: "FEV:k" }])))
      .mockResolvedValueOnce(res({ unexpected: true }));
    const err = await reconcileInvoice("FEV:k", "19", "tok", "P1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InvoiceDetailUnreadableError);
    expect((err as InvoiceDetailUnreadableError).foundInvoice).toEqual({ id: "INV-1" });
  });

  it("a deadline spent before a LATER page does not demote a match already seen: the hit is returned (C-7 reasoning)", async () => {
    const clock = clockAt(0);
    const deadline = createDeadline(10_000, clock.now);
    const fullPage = listOf([
      { id: "MINE", number: 9, observations: "FEV:k" },
      ...Array.from({ length: 99 }, (_, i) => ({ id: `X${i}`, observations: "otro" })),
    ]);
    fetchMock.mockImplementationOnce(async () => { clock.advance(10_000); return res(fullPage); });
    await expect(findInvoiceByMarker("FEV:k", "19", "tok", "P1", deadline)).resolves.toEqual({ id: "MINE", number: 9 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a deadline spent before a later page with NO match yet still throws — absence is unproven", async () => {
    const clock = clockAt(0);
    const deadline = createDeadline(10_000, clock.now);
    const fullPage = listOf(Array.from({ length: 100 }, (_, i) => ({ id: `X${i}`, observations: "otro" })));
    fetchMock.mockImplementationOnce(async () => { clock.advance(10_000); return res(fullPage); });
    const err = await findInvoiceByMarker("FEV:k", "19", "tok", "P1", deadline).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect((err as ReconciliationBudgetExhaustedError).foundInvoice).toBeUndefined();
  });

  it("a hung lookup cut by the deadline (not by its own 30 s) is a ReconciliationBudgetExhaustedError", async () => {
    const deadline = createDeadline(5_000, clockAt(0).now);
    const err = await withHungFetch(() => findInvoiceByMarker("FEV:k", "19", "tok", "P1", deadline));
    expect(err).toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect((err as SiigoApiError).status).toBeUndefined();
  });

  it("a hung detail GET cut by the deadline is a ReconciliationBudgetExhaustedError", async () => {
    const deadline = createDeadline(5_000, clockAt(0).now);
    const err = await withHungFetch(() => fetchInvoiceDetail("inv-1", "tok", "P1", deadline));
    expect(err).toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect((err as SiigoApiError).status).toBeUndefined();
  });

  it("a hung lookup at its own 30 s ceiling stays a plain request_timeout", async () => {
    const deadline = createDeadline(200_000, clockAt(0).now);
    const err = await withHungFetch(() => findInvoiceByMarker("FEV:k", "19", "tok", "P1", deadline));
    expect(err).toBeInstanceOf(SiigoApiError);
    expect(err).not.toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect((err as SiigoApiError).code).toBe("request_timeout");
  });

  it.each([
    ["list page", () => findInvoiceByMarker("FEV:k", "19", "tok", "P1")],
    ["detail GET", () => fetchInvoiceDetail("inv-1", "tok", "P1")],
  ])("a TimeoutError while reading the %s body maps to a status-less request_timeout, not a raw DOMException", async (_label, call) => {
    fetchMock.mockResolvedValue({
      ok: true, status: 200,
      json: async () => { throw new DOMException("timed out", "TimeoutError"); },
    } as unknown as Response);
    const err = await call().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SiigoApiError);
    expect((err as SiigoApiError).code).toBe("request_timeout");
    expect((err as SiigoApiError).status).toBeUndefined();
  });

  it("a TimeoutError while reading the body under a short deadline is a ReconciliationBudgetExhaustedError", async () => {
    const deadline = createDeadline(5_000, clockAt(0).now);
    fetchMock.mockResolvedValue({
      ok: true, status: 200,
      json: async () => { throw new DOMException("timed out", "TimeoutError"); },
    } as unknown as Response);
    const err = await fetchInvoiceDetail("inv-1", "tok", "P1", deadline).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReconciliationBudgetExhaustedError);
  });
});

describe("attempt-anchored window (task 6.4, P5)", () => {
  const DAY = 86_400_000;
  const cot = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date(t));

  it("reconcileWindow = [date(start) − 1 d, date(start) + 2 d] in Colombia time", () => {
    // 2026-09-25 23:30 COT = 2026-09-26 04:30 UTC: the Colombia date is the 25th, not the UTC 26th.
    expect(reconcileWindow(new Date("2026-09-26T04:30:00Z"))).toEqual({ start: "2026-09-24", end: "2026-09-27" });
  });

  it("an invalid start date throws instead of producing a window", () => {
    expect(() => reconcileWindow(new Date("nope"))).toThrow();
  });

  it("a claim from 10 days ago searches ITS window, not today's", async () => {
    const started = Date.now() - 10 * DAY;
    fetchMock.mockResolvedValue(res(listOf([])));
    await findInvoiceByMarker("FEV:k", "19", "tok", "P1", undefined, reconcileWindow(new Date(started)));
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain(`created_start=${cot(started - DAY)}&created_end=${cot(started + 2 * DAY)}`);
    expect(url).not.toContain(`created_end=${cot(Date.now() + DAY)}`);
  });

  it("without a window the URL is yesterday → tomorrow, exactly as before", async () => {
    fetchMock.mockResolvedValue(res(listOf([])));
    await findInvoiceByMarker("FEV:k", "19", "tok", "P1");
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain(`created_start=${cot(Date.now() - DAY)}&created_end=${cot(Date.now() + DAY)}&page=1&page_size=100`);
  });

  it.each([
    [{ start: "2026-09-27", end: "2026-09-24" }],
    [{ start: "2026-09-24", end: "2026-09-24" }],
    [{ start: "2026-09-24T00:00:00Z", end: "2026-09-27" }],
    [{ start: "2026-09-24", end: "2026-09-27&page=9" }],
    [{ start: "2026-02-30", end: "2026-03-02" }],
    [{ start: "2026-09-24", end: "2026-13-01" }],
  ])("a malformed or inverted window %j throws before any GET — never searches the wrong days", async (window) => {
    await expect(findInvoiceByMarker("FEV:k", "19", "tok", "P1", undefined, window)).rejects.toThrow(/Ventana/);
    await expect(scanInvoiceMarkers(["FEV:k"], window, "tok", "P1")).rejects.toThrow(/Ventana/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("scanInvoiceMarkers (task 6.4)", () => {
  afterEach(() => vi.restoreAllMocks());
  const window = { start: "2026-09-24", end: "2026-09-27" };
  const filler = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `X${i}`, observations: "otro" }));

  it("3 markers over 2 pages → 2 GET, each marker mapped to its matches", async () => {
    fetchMock
      .mockResolvedValueOnce(res(listOf([{ id: "A", number: 1, observations: "· FEV:a" }, ...filler(98), { id: "B1", observations: "FEV:b" }])))
      .mockResolvedValueOnce(res(listOf([{ id: "B2", observations: "FEV:b" }])));
    const scan = await scanInvoiceMarkers(["FEV:a", "FEV:b", "FEV:c"], window, "tok", "P1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(scan.requests).toBe(2);
    expect(scan.incomplete).toBeUndefined();
    expect(scan.matches.get("FEV:a")).toEqual([{ id: "A", number: 1 }]);
    expect(scan.matches.get("FEV:b")).toEqual([{ id: "B1" }, { id: "B2" }]);
    expect(scan.matches.get("FEV:c")).toEqual([]);
    expect(resolveMarker(scan, "FEV:a", "19")).toEqual({ id: "A", number: 1 });
    expect(() => resolveMarker(scan, "FEV:b", "19")).toThrow(AmbiguousReconciliationError);
    expect(resolveMarker(scan, "FEV:c", "19")).toBeNull();
    const urls = fetchMock.mock.calls.map((c) => c[0] as string);
    expect(urls[0]).toContain("created_start=2026-09-24&created_end=2026-09-27&page=1&page_size=100");
    expect(urls[1]).toContain("&page=2&");
  });

  it("truncated with no match → the marker resolves to an ERROR, never null", async () => {
    fetchMock.mockResolvedValue(res(listOf(filler(100))));
    const scan = await scanInvoiceMarkers(["FEV:a"], window, "tok", "P1");
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(scan.incomplete).toBeInstanceOf(ReconciliationTruncatedError);
    expect(() => resolveMarker(scan, "FEV:a", "19")).toThrow(ReconciliationTruncatedError);
  });

  it("truncated is per pass: a marker seen inside the truncated listing still resolves to its match", async () => {
    fetchMock.mockResolvedValue(res(listOf(filler(100))));
    fetchMock.mockResolvedValueOnce(res(listOf([{ id: "A", observations: "FEV:a" }, ...filler(99)])));
    const scan = await scanInvoiceMarkers(["FEV:a", "FEV:z"], window, "tok", "P1");
    expect(resolveMarker(scan, "FEV:a", "19")).toEqual({ id: "A" });
    expect(() => resolveMarker(scan, "FEV:z", "19")).toThrow(ReconciliationTruncatedError);
  });

  it("a match already seen + deadline spent on a later page → the match is returned (rule 1.10); unseen markers stay unresolved", async () => {
    let t = 0;
    const deadline = createDeadline(10_000, () => t);
    fetchMock.mockImplementationOnce(async () => { t = 10_000; return res(listOf([{ id: "A", observations: "FEV:a" }, ...filler(99)])); });
    const scan = await scanInvoiceMarkers(["FEV:a", "FEV:z"], window, "tok", "P1", deadline);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(scan.incomplete).toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect(resolveMarker(scan, "FEV:a", "19")).toEqual({ id: "A" });
    expect(() => resolveMarker(scan, "FEV:z", "19")).toThrow(ReconciliationBudgetExhaustedError);
  });

  it("any other failure (non-2xx) throws the whole scan — no partial verdict", async () => {
    fetchMock
      .mockResolvedValueOnce(res(listOf([{ id: "A", observations: "FEV:a" }, ...filler(99)])))
      .mockResolvedValueOnce(res({}, 429));
    const err = await scanInvoiceMarkers(["FEV:a"], window, "tok", "P1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SiigoApiError);
    expect((err as SiigoApiError).status).toBe(429);
  });

  it("maxPages caps the GETs; a full last page then counts as truncated", async () => {
    fetchMock.mockResolvedValue(res(listOf(filler(100))));
    const scan = await scanInvoiceMarkers(["FEV:a"], window, "tok", "P1", undefined, 2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(scan.requests).toBe(2);
    expect(scan.incomplete).toBeInstanceOf(ReconciliationTruncatedError);
  });

  it.each([0, -1, 1.5, 6])("maxPages %s is refused before any GET (0 pages would read as 'complete')", async (maxPages) => {
    await expect(scanInvoiceMarkers(["FEV:a"], window, "tok", "P1", undefined, maxPages)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["", "FEV:", "abc", "FEV:a-b"])("a marker %j outside the FEV:<key> shape is refused before any GET — it could never match", async (bad) => {
    await expect(scanInvoiceMarkers(["FEV:a", bad], window, "tok", "P1")).rejects.toThrow(/Marca/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("matches whole tokens: FEV:abc is NOT found in another attempt's FEV:abcdef (client keys are 1–30 chars)", async () => {
    fetchMock.mockResolvedValue(res(listOf([{ id: "OTHER", observations: "Consulta Provet #2 · FEV:abcdef" }])));
    const scan = await scanInvoiceMarkers(["FEV:abc", "FEV:abcdef"], window, "tok", "P1");
    expect(resolveMarker(scan, "FEV:abc", "19")).toBeNull();
    expect(resolveMarker(scan, "FEV:abcdef", "2")).toEqual({ id: "OTHER" });
    await expect(findInvoiceByMarker("FEV:abc", "19", "tok", "P1")).resolves.toBeNull();
  });

  /**
   * Audit 2026-11-04 (F-14). The marker is built from the client's
   * `X-Idempotency-Key`: a client that reuses another emission's key would make
   * the lookup «find» that OTHER consultation's invoice and pin this claim to it
   * (this consultation unbilled; annulling it would void the other invoice). A
   * document whose observations name ANOTHER consultation is not this claim's.
   */
  it("F-14 — a document carrying the marker but naming ANOTHER consultation is not this claim's (null, not a match)", async () => {
    fetchMock.mockResolvedValue(res(listOf([{ id: "FOREIGN", observations: "Consulta Provet #7 · FEV:abc" }])));
    await expect(findInvoiceByMarker("FEV:abc", "19", "tok", "P1")).resolves.toBeNull();
  });

  it("F-14 — the own document wins over a foreign one with the same marker (no false ambiguity)", async () => {
    fetchMock.mockResolvedValue(res(listOf([
      { id: "FOREIGN", observations: "Consulta Provet #7 · FEV:abc" },
      { id: "MINE", number: 3, observations: "Consulta Provet #19 · FEV:abc" },
    ])));
    await expect(findInvoiceByMarker("FEV:abc", "19", "tok", "P1")).resolves.toEqual({ id: "MINE", number: 3 });
  });

  it("F-14 — consultation 19 does not claim a document of consultation 190 (whole id, not a prefix)", async () => {
    fetchMock.mockResolvedValue(res(listOf([{ id: "C190", observations: "Consulta Provet #190 · FEV:abc" }])));
    const scan = await scanInvoiceMarkers(["FEV:abc"], window, "tok", "P1");
    expect(resolveMarker(scan, "FEV:abc", "19")).toBeNull();
    expect(resolveMarker(scan, "FEV:abc", "190")).toEqual({ id: "C190" });
  });

  it("F-14 — a document whose observations name no consultation (edited by hand) still counts: absence of the prefix is not proof it is foreign", async () => {
    fetchMock.mockResolvedValue(res(listOf([{ id: "EDITED", observations: "nota de Siigo Nube · FEV:abc" }])));
    const scan = await scanInvoiceMarkers(["FEV:abc"], window, "tok", "P1");
    expect(resolveMarker(scan, "FEV:abc", "19")).toEqual({ id: "EDITED" });
  });

  it("the same token twice in one document is one match, not an ambiguity", async () => {
    fetchMock.mockResolvedValue(res(listOf([{ id: "A", observations: "FEV:a · copia FEV:a" }])));
    const scan = await scanInvoiceMarkers(["FEV:a"], window, "tok", "P1");
    expect(resolveMarker(scan, "FEV:a", "19")).toEqual({ id: "A" });
  });

  it("no markers → no GET", async () => {
    const scan = await scanInvoiceMarkers([], window, "tok", "P1");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(scan.requests).toBe(0);
  });

  it("resolveMarker refuses a marker the scan never looked for — 'not scanned' is not 'absent'", async () => {
    fetchMock.mockResolvedValue(res(listOf([])));
    const scan = await scanInvoiceMarkers(["FEV:a"], window, "tok", "P1");
    expect(() => resolveMarker(scan, "FEV:b", "19")).toThrow();
  });
});

/** Task 12.4 — the stamped invoice a full credit note mirrors, read raw. */
describe("fetchInvoiceSource", () => {
  afterEach(() => vi.restoreAllMocks());

  it("GETs /v1/invoices/{id} with Partner-Id + Bearer and returns the body UNPARSED (the mapper owns its shape)", async () => {
    const body = { id: "INV-1", items: "lo que sea", extra: 1 };
    fetchMock.mockResolvedValue(res(body));

    await expect(fetchInvoiceSource("INV 1", "tok", "P1")).resolves.toEqual(body);
    const [url, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(url).toMatch(/\/v1\/invoices\/INV%201$/);
    expect(init.headers).toMatchObject({ "Partner-Id": "P1", Authorization: "Bearer tok" });
  });

  it("an HTTP error keeps its status and names the invoice being annulled", async () => {
    fetchMock.mockResolvedValue(res({ error: "x" }, 404));
    const err = await fetchInvoiceSource("INV-1", "tok", "P1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SiigoApiError);
    expect((err as SiigoApiError).status).toBe(404);
    expect((err as SiigoApiError).message).toContain("la factura a anular");
  });

  it("a hung GET throws a status-less request_timeout", async () => {
    const err = await withHungFetch(() => fetchInvoiceSource("INV-1", "tok", "P1"));
    expect((err as SiigoApiError).code).toBe("request_timeout");
    expect((err as SiigoApiError).status).toBeUndefined();
  });

  it("a spent deadline throws ReconciliationBudgetExhaustedError without calling Siigo", async () => {
    let t = 0;
    const deadline = createDeadline(1_000, () => t);
    t = 1_000;
    const err = await fetchInvoiceSource("INV-1", "tok", "P1", deadline).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("one wait on a 429 under the deadline (task 10.8)", () => {
  const tooMany = (retryAfter?: string): Response =>
    ({
      ok: false,
      status: 429,
      headers: new Headers(retryAfter === undefined ? {} : { "Retry-After": retryAfter }),
      json: async () => ({}),
    }) as Response;
  const hit = () => res(listOf([{ id: "INV-1", number: 7, observations: "FEV:k" }]));
  const stamped = { id: "INV-1", number: 7, stamp: { cufe: "C1", status: "Accepted" } };
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    vi.useRealTimers();
  });

  it("429 then 200 → the result, after waiting the Retry-After", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(tooMany("3")).mockResolvedValueOnce(hit()).mockResolvedValueOnce(res(stamped));
    const deadline = createDeadline(60_000);
    const out = reconcileInvoice("FEV:k", "19", "tok", "P1", deadline, new RateLimitWait());
    await vi.advanceTimersByTimeAsync(2_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(out).resolves.toMatchObject({ id: "INV-1" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(deadline.remainingMs()).toBe(57_000);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("429 then 429 → the second 429 is thrown as today, after exactly one wait", async () => {
    fetchMock.mockResolvedValueOnce(tooMany("0")).mockResolvedValueOnce(tooMany("0"));
    const err = await findInvoiceByMarker("FEV:k", "19", "tok", "P1", createDeadline(60_000), undefined, new RateLimitWait()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SiigoApiError);
    expect(err).toMatchObject({ status: 429, retryAfter: "0" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("one wait for the whole reconciliation: a 429 on the detail after a waited listing is not retried", async () => {
    fetchMock.mockResolvedValueOnce(tooMany("0")).mockResolvedValueOnce(hit()).mockResolvedValueOnce(tooMany("0"));
    const err = await reconcileInvoice("FEV:k", "19", "tok", "P1", createDeadline(60_000), new RateLimitWait()).catch((e: unknown) => e);
    // The listing saw the invoice: the id still reaches whoever releases the claim (6.3).
    expect(err).toBeInstanceOf(InvoiceDetailUnreadableError);
    expect((err as InvoiceDetailUnreadableError).foundInvoice).toEqual({ id: "INV-1", number: 7 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("the detail GET gets the wait too: 429 then 200 → the invoice", async () => {
    fetchMock.mockResolvedValueOnce(hit()).mockResolvedValueOnce(tooMany("0")).mockResolvedValueOnce(res(stamped));
    await expect(reconcileInvoice("FEV:k", "19", "tok", "P1", createDeadline(60_000), new RateLimitWait())).resolves.toMatchObject({ id: "INV-1" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("no wait that ends past the deadline minus the read reserve: the 429 is thrown with no second GET", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(tooMany("1"));
    // 1 s + 10 s reserve > 10.999 s left.
    const err = await fetchInvoiceSource("INV-1", "tok", "P1", createDeadline(10_999), new RateLimitWait()).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Exactly at the limit, it fits.
    fetchMock.mockReset().mockResolvedValueOnce(tooMany("1")).mockResolvedValueOnce(res({ id: "INV-1" }));
    const out = fetchInvoiceSource("INV-1", "tok", "P1", createDeadline(11_000), new RateLimitWait());
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(out).resolves.toEqual({ id: "INV-1" });
  });

  it("a Retry-After over 10 s falls back to the bounded backoff, never sleeps it", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(tooMany("120")).mockResolvedValueOnce(res({ id: "INV-1" }));
    const out = fetchInvoiceDetail("INV-1", "tok", "P1", createDeadline(60_000), new RateLimitWait()).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1_250);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await out;
  });

  it("without a RateLimitWait, or without a deadline, a 429 is thrown at once (today's behavior)", async () => {
    fetchMock.mockResolvedValue(tooMany("0"));
    await expect(fetchInvoiceSource("INV-1", "tok", "P1", createDeadline(60_000))).rejects.toMatchObject({ status: 429 });
    await expect(fetchInvoiceSource("INV-1", "tok", "P1", undefined, new RateLimitWait())).rejects.toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("the caller can refuse the extra GET (`allow` false) — asked only when the wait fits", async () => {
    const allow = vi.fn(() => false);
    fetchMock.mockResolvedValue(tooMany("0"));
    await expect(
      fetchInvoiceSource("INV-1", "tok", "P1", createDeadline(60_000), new RateLimitWait(undefined, allow)),
    ).rejects.toMatchObject({ status: 429 });
    expect(allow).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    allow.mockClear();
    await expect(
      fetchInvoiceSource("INV-1", "tok", "P1", createDeadline(5_000), new RateLimitWait(undefined, allow)),
    ).rejects.toMatchObject({ status: 429 });
    expect(allow).not.toHaveBeenCalled();
  });

  it("only a 429 is waited on: a 500 or a budget error is thrown as before", async () => {
    fetchMock.mockResolvedValue(res({}, 500));
    await expect(fetchInvoiceSource("INV-1", "tok", "P1", createDeadline(60_000), new RateLimitWait())).rejects.toMatchObject({ status: 500 });
    await expect(
      fetchInvoiceSource("INV-1", "tok", "P1", createDeadline(0), new RateLimitWait()),
    ).rejects.toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
