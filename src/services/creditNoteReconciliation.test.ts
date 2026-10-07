import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  findCreditNoteByInvoice,
  fetchCreditNoteDetail,
  reconcileCreditNote,
  ReconciliationBudgetExhaustedError,
} from "./creditNoteReconciliation";
import { createDeadline } from "./httpTimeout";
import { AmbiguousReconciliationError, RateLimitWait, ReconciliationTruncatedError } from "./invoiceReconciliation";
import { SiigoApiError } from "./siigoApi";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => fetchMock.mockReset());
afterEach(() => fetchMock.mockReset());

const res = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

const listOf = (rows: { id: string; invoice?: { id: string } }[]) => ({
  results: rows,
  pagination: { total_results: rows.length },
});

describe("findCreditNoteByInvoice", () => {
  it("returns the credit note whose `invoice.id` matches, with NO marker needed", async () => {
    fetchMock.mockResolvedValue(
      res(listOf([
        { id: "OTHER-NC", invoice: { id: "OTHER-INV" } },
        { id: "MY-NC", invoice: { id: "MY-INV" } },
      ])),
    );
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1")).resolves.toEqual({ id: "MY-NC" });
  });

  it("returns null when no credit note references this invoice — the retry is then safe", async () => {
    fetchMock.mockResolvedValue(res(listOf([{ id: "OTHER-NC", invoice: { id: "OTHER-INV" } }])));
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1")).resolves.toBeNull();
  });

  it("tolerates credit notes with no `invoice` echoed at all", async () => {
    fetchMock.mockResolvedValue(res(listOf([{ id: "A" }])));
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1")).resolves.toBeNull();
  });

  it("THROWS when more than one credit note references the same invoice — never guesses which", async () => {
    fetchMock.mockResolvedValue(
      res(listOf([{ id: "A", invoice: { id: "MY-INV" } }, { id: "B", invoice: { id: "MY-INV" } }])),
    );
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1")).rejects.toBeInstanceOf(AmbiguousReconciliationError);
  });

  it("pages until a short page, so a match on page 2 is still found", async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ id: `P1-${i}`, invoice: { id: "OTHER" } }));
    fetchMock
      .mockResolvedValueOnce(res(listOf(full)))
      .mockResolvedValueOnce(res(listOf([{ id: "HIT", invoice: { id: "MY-INV" } }])));
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1")).resolves.toEqual({ id: "HIT" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("THROWS instead of returning null when the search is truncated with the invoice not yet found", async () => {
    const fullPage = Array.from({ length: 100 }, (_, i) => ({ id: `P-${i}`, invoice: { id: "OTHER" } }));
    fetchMock.mockResolvedValue(res(listOf(fullPage)));
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1")).rejects.toBeInstanceOf(ReconciliationTruncatedError);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("THROWS rather than returning null when the lookup itself fails", async () => {
    fetchMock.mockResolvedValue(res({ error: "boom" }, 503));
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1")).rejects.toBeInstanceOf(SiigoApiError);
  });

  it("THROWS on a network failure during the lookup", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1")).rejects.toMatchObject({ code: "service_unavailable" });
  });

  it("sends the Siigo auth headers", async () => {
    fetchMock.mockResolvedValue(res(listOf([])));
    await findCreditNoteByInvoice("MY-INV", "tok-123", "PARTNER");
    const init = fetchMock.mock.calls[0][1] as { headers: Record<string, string> };
    expect(init.headers["Partner-Id"]).toBe("PARTNER");
    expect(init.headers.Authorization).toBe("Bearer tok-123");
  });

  it("queries GET /v1/credit-notes, not /v1/invoices", async () => {
    fetchMock.mockResolvedValue(res(listOf([])));
    await findCreditNoteByInvoice("MY-INV", "tok", "P1");
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("/v1/credit-notes?");
  });
});

describe("findCreditNoteByInvoice — window and excludeIds (task 6.4)", () => {
  const DAY = 86_400_000;
  const cot = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date(t));

  it("searches the explicit window when given one", async () => {
    fetchMock.mockResolvedValue(res(listOf([])));
    await findCreditNoteByInvoice("MY-INV", "tok", "P1", undefined, { window: { start: "2026-09-24", end: "2026-09-27" } });
    expect(fetchMock.mock.calls[0][0] as string).toContain("created_start=2026-09-24&created_end=2026-09-27&page=1&page_size=100");
  });

  it("without options the window is yesterday → tomorrow, exactly as before", async () => {
    fetchMock.mockResolvedValue(res(listOf([])));
    await findCreditNoteByInvoice("MY-INV", "tok", "P1");
    expect(fetchMock.mock.calls[0][0] as string).toContain(`created_start=${cot(Date.now() - DAY)}&created_end=${cot(Date.now() + DAY)}&`);
  });

  it("an inverted window throws before any GET", async () => {
    const err = await findCreditNoteByInvoice("MY-INV", "tok", "P1", undefined, { window: { start: "2026-09-27", end: "2026-09-24" } })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("excluded ids (known partial credit notes) never count: 2 raw matches − 1 excluded → the other one", async () => {
    fetchMock.mockResolvedValue(
      res(listOf([{ id: "PARTIAL", invoice: { id: "MY-INV" } }, { id: "FULL", invoice: { id: "MY-INV" } }])),
    );
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1", undefined, { excludeIds: ["PARTIAL"] }))
      .resolves.toEqual({ id: "FULL" });
  });

  it("only excluded matches → null (complete listing)", async () => {
    fetchMock.mockResolvedValue(res(listOf([{ id: "PARTIAL", invoice: { id: "MY-INV" } }])));
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1", undefined, { excludeIds: ["PARTIAL"] })).resolves.toBeNull();
  });

  it("still ambiguous when > 1 remain after excluding", async () => {
    fetchMock.mockResolvedValue(
      res(listOf([
        { id: "PARTIAL", invoice: { id: "MY-INV" } },
        { id: "A", invoice: { id: "MY-INV" } },
        { id: "B", invoice: { id: "MY-INV" } },
      ])),
    );
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1", undefined, { excludeIds: ["PARTIAL"] }))
      .rejects.toBeInstanceOf(AmbiguousReconciliationError);
  });

  it("an excluded id does not hide truncation: full last page with only excluded matches still throws", async () => {
    const fullPage = [{ id: "PARTIAL", invoice: { id: "MY-INV" } }, ...Array.from({ length: 99 }, (_, i) => ({ id: `P-${i}`, invoice: { id: "OTHER" } }))];
    fetchMock.mockResolvedValue(res(listOf(fullPage)));
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1", undefined, { excludeIds: ["PARTIAL"] }))
      .rejects.toBeInstanceOf(ReconciliationTruncatedError);
  });
});

describe("findCreditNoteByInvoice — maxPages and onRequest (task 6.7)", () => {
  const full = Array.from({ length: 100 }, (_, i) => ({ id: `X-${i}`, invoice: { id: "OTHER" } }));

  it("stops at maxPages and reports truncation with that page count", async () => {
    fetchMock.mockResolvedValue(res(listOf(full)));
    const err = await findCreditNoteByInvoice("MY-INV", "tok", "P1", undefined, { maxPages: 2 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReconciliationTruncatedError);
    expect((err as ReconciliationTruncatedError).pagesSearched).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("onRequest is called once per GET sent, also for the one that fails", async () => {
    fetchMock.mockResolvedValueOnce(res(listOf(full))).mockResolvedValueOnce(res({}, 429));
    const onRequest = vi.fn();
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1", undefined, { onRequest })).rejects.toBeInstanceOf(SiigoApiError);
    expect(onRequest).toHaveBeenCalledTimes(2);
  });

  it("excludePartialMarks skips this app's partial credit notes; without it they still match (callers unchanged)", async () => {
    fetchMock.mockResolvedValue(res(listOf([{ id: "NC-P", invoice: { id: "MY-INV" }, observations: "NC Provet #12 · nota" } as never])));
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1", undefined, { excludePartialMarks: true })).resolves.toBeNull();
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1")).resolves.toEqual({ id: "NC-P" });
  });

  it("excludePartialMarks keeps a full annulment (Motivo: …)", async () => {
    fetchMock.mockResolvedValue(res(listOf([{ id: "NC-F", invoice: { id: "MY-INV" }, observations: "Motivo: Error en la factura" } as never])));
    await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1", undefined, { excludePartialMarks: true })).resolves.toEqual({ id: "NC-F" });
  });

  it("an out-of-range maxPages throws before any GET", async () => {
    for (const maxPages of [0, 6, 1.5]) {
      await expect(findCreditNoteByInvoice("MY-INV", "tok", "P1", undefined, { maxPages })).rejects.toThrow(/páginas/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("fetchCreditNoteDetail", () => {
  it("parses a detail response with a populated stamp", async () => {
    fetchMock.mockResolvedValue(res({ id: "NC-1", stamp: { cufe: "C1", status: "Accepted" } }));
    const detail = await fetchCreditNoteDetail("NC-1", "tok", "P1");
    expect(detail.cufe).toBe("C1");
    expect(detail.status).toBe("Accepted");
  });

  it("THROWS on a non-ok response", async () => {
    fetchMock.mockResolvedValue(res({}, 404));
    await expect(fetchCreditNoteDetail("NC-1", "tok", "P1")).rejects.toBeInstanceOf(SiigoApiError);
  });
});

describe("reconcileCreditNote", () => {
  it("returns null without a detail fetch when nothing matches", async () => {
    fetchMock.mockResolvedValue(res(listOf([])));
    await expect(reconcileCreditNote("MY-INV", "tok", "P1")).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1); // list only, no detail call
  });

  it("fetches full detail for a matched credit note", async () => {
    fetchMock
      .mockResolvedValueOnce(res(listOf([{ id: "NC-1", invoice: { id: "MY-INV" } }])))
      .mockResolvedValueOnce(res({ id: "NC-1", stamp: { cufe: "C1", status: "Accepted" } }));
    const result = await reconcileCreditNote("MY-INV", "tok", "P1");
    expect(result?.cufe).toBe("C1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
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
    const err = await withHungFetch(() => findCreditNoteByInvoice("inv-1", "tok", "P1"));
    expect(err).toBeInstanceOf(SiigoApiError);
    expect((err as SiigoApiError).code).toBe("request_timeout");
    expect((err as SiigoApiError).status).toBeUndefined();
  });

  it("a hung detail GET throws request_timeout with no HTTP status", async () => {
    const err = await withHungFetch(() => fetchCreditNoteDetail("cn-1", "tok", "P1"));
    expect((err as SiigoApiError).code).toBe("request_timeout");
    expect((err as SiigoApiError).status).toBeUndefined();
  });
});

describe("reconciliation under a request deadline (task 1.6)", () => {
  afterEach(() => vi.restoreAllMocks());

  /** Fake clock for the deadline only; fetchWithTimeout's real timer is spied, not run. */
  const clockAt = (start: number) => {
    let t = start;
    return { now: () => t, advance: (ms: number) => { t += ms; } };
  };

  it("each lookup gets min(30 s, time left): own ceiling when plenty is left, the remainder when not", async () => {
    const clock = clockAt(0);
    const deadline = createDeadline(40_000, clock.now);
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    fetchMock
      .mockImplementationOnce(async () => { clock.advance(25_000); return res(listOf([{ id: "NC-1", invoice: { id: "MY-INV" } }])); })
      .mockResolvedValueOnce(res({ id: "NC-1", stamp: { cufe: "C1", status: "Accepted" } }));

    await expect(reconcileCreditNote("MY-INV", "tok", "P1", deadline)).resolves.toMatchObject({ id: "NC-1" });
    expect(timeoutSpy.mock.calls.map((c) => c[0])).toEqual([30_000, 15_000]);
  });

  it("without a deadline every lookup keeps its own 30 s (unchanged for other callers)", async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockResolvedValue(res(listOf([])));
    await findCreditNoteByInvoice("MY-INV", "tok", "P1");
    expect(timeoutSpy).toHaveBeenCalledWith(30_000);
  });

  it("a spent deadline throws ReconciliationBudgetExhaustedError WITHOUT calling Siigo — status-less, never 'absent'", async () => {
    const clock = clockAt(0);
    const deadline = createDeadline(1_000, clock.now);
    clock.advance(1_000);
    const err = await reconcileCreditNote("MY-INV", "tok", "P1", deadline).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect(err).toBeInstanceOf(SiigoApiError);
    expect((err as SiigoApiError).code).toBe("request_timeout");
    expect((err as SiigoApiError).status).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a deadline spent between the list and the detail GET throws instead of reporting the match as absent", async () => {
    const clock = clockAt(0);
    const deadline = createDeadline(10_000, clock.now);
    fetchMock.mockImplementationOnce(async () => { clock.advance(10_000); return res(listOf([{ id: "NC-1", invoice: { id: "MY-INV" } }])); });
    const err = await reconcileCreditNote("MY-INV", "tok", "P1", deadline).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a hung lookup cut by the deadline (not by its own 30 s) is a ReconciliationBudgetExhaustedError", async () => {
    const deadline = createDeadline(5_000, clockAt(0).now);
    const err = await withHungFetch(() => findCreditNoteByInvoice("inv-1", "tok", "P1", deadline));
    expect(err).toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect((err as SiigoApiError).status).toBeUndefined();
  });

  it("a hung lookup at its own 30 s ceiling stays a plain request_timeout", async () => {
    const deadline = createDeadline(200_000, clockAt(0).now);
    const err = await withHungFetch(() => findCreditNoteByInvoice("inv-1", "tok", "P1", deadline));
    expect(err).toBeInstanceOf(SiigoApiError);
    expect(err).not.toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect((err as SiigoApiError).code).toBe("request_timeout");
  });

  it.each([
    ["list page", () => findCreditNoteByInvoice("inv-1", "tok", "P1")],
    ["detail GET", () => fetchCreditNoteDetail("cn-1", "tok", "P1")],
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
});

describe("one wait on a 429 under the deadline (task 10.8)", () => {
  const tooMany = (): Response =>
    ({ ok: false, status: 429, headers: new Headers({ "Retry-After": "0" }), json: async () => ({}) }) as Response;
  const listed = () => res(listOf([{ id: "NC-1", invoice: { id: "INV-1" } }]));
  const detail = () => res({ id: "NC-1", stamp: { cufe: "C1", status: "Accepted" } });
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it("429 then 200 → the credit note", async () => {
    fetchMock.mockResolvedValueOnce(tooMany()).mockResolvedValueOnce(listed()).mockResolvedValueOnce(detail());
    await expect(reconcileCreditNote("INV-1", "tok", "P1", createDeadline(60_000), new RateLimitWait())).resolves.toMatchObject({ id: "NC-1" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("429 then 429 → the 429 is thrown as today; one wait for the listing and the detail together", async () => {
    fetchMock.mockResolvedValueOnce(tooMany()).mockResolvedValueOnce(tooMany());
    await expect(reconcileCreditNote("INV-1", "tok", "P1", createDeadline(60_000), new RateLimitWait())).rejects.toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockReset().mockResolvedValueOnce(tooMany()).mockResolvedValueOnce(listed()).mockResolvedValueOnce(tooMany());
    await expect(reconcileCreditNote("INV-1", "tok", "P1", createDeadline(60_000), new RateLimitWait())).rejects.toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("the detail GET alone: 429 then 200 → parsed", async () => {
    fetchMock.mockResolvedValueOnce(tooMany()).mockResolvedValueOnce(detail());
    await expect(fetchCreditNoteDetail("NC-1", "tok", "P1", createDeadline(60_000), new RateLimitWait())).resolves.toMatchObject({ cufe: "C1" });
  });

  it("no time for the wait plus a read → thrown with no second GET; without a RateLimitWait → as today", async () => {
    fetchMock.mockResolvedValue(tooMany());
    await expect(reconcileCreditNote("INV-1", "tok", "P1", createDeadline(9_999), new RateLimitWait())).rejects.toMatchObject({ status: 429 });
    await expect(reconcileCreditNote("INV-1", "tok", "P1", createDeadline(60_000))).rejects.toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("onRequest counts the retried GET too", async () => {
    const onRequest = vi.fn();
    fetchMock.mockResolvedValueOnce(tooMany()).mockResolvedValueOnce(listed());
    await expect(
      findCreditNoteByInvoice("INV-1", "tok", "P1", createDeadline(60_000), { onRequest, rateLimitWait: new RateLimitWait() }),
    ).resolves.toEqual({ id: "NC-1" });
    expect(onRequest).toHaveBeenCalledTimes(2);
  });
});
