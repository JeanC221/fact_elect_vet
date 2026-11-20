import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchConsultations,
  fetchInvoiceRowsForInvoices,
  fetchClientsByIds,
  fetchPatientsByIds,
  fetchPhoneNumbersByClients,
  fetchInvoicesForConsultation,
  fetchCreditNotesInProvet,
  fetchCreditNotesForConsultation,
  fetchCreditNotes,
  fetchInvoicesForConsultations,
  fetchQueueInvoices,
  syncWindowDays,
  DEFAULT_SYNC_WINDOW_DAYS,
  ProvetApiError,
} from "./provetApi";
import { createDeadline } from "./httpTimeout";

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

describe("syncWindowDays (task 2.16)", () => {
  const saved = process.env.PROVET_SYNC_WINDOW_DAYS;
  afterEach(() => {
    if (saved === undefined) delete process.env.PROVET_SYNC_WINDOW_DAYS;
    else process.env.PROVET_SYNC_WINDOW_DAYS = saved;
    vi.useRealTimers();
  });

  it("defaults to 5 days when the variable is unset", () => {
    delete process.env.PROVET_SYNC_WINDOW_DAYS;
    expect(DEFAULT_SYNC_WINDOW_DAYS).toBe(5);
    expect(syncWindowDays()).toBe(5);
  });

  it("lets PROVET_SYNC_WINDOW_DAYS override the default", () => {
    process.env.PROVET_SYNC_WINDOW_DAYS = "30";
    expect(syncWindowDays()).toBe(30);
    process.env.PROVET_SYNC_WINDOW_DAYS = "7";
    expect(syncWindowDays()).toBe(7);
  });

  it.each(["", "abc", "0", "-3", "NaN"])("falls back to the 5-day default for the unusable value %j", (raw) => {
    process.env.PROVET_SYNC_WINDOW_DAYS = raw;
    expect(syncWindowDays()).toBe(5);
  });

  it("scopes /consultation/ to modified__gte = now - 5 days by default", async () => {
    delete process.env.PROVET_SYNC_WINDOW_DAYS;
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-10T12:00:00Z"));
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchConsultations("tok");
    const url = decodeURIComponent(fetchMock.mock.calls[0][0] as string);
    expect(url).toContain("modified__gte=2026-10-05 12:00+00:00");
  });
});

describe("fetchConsultations", () => {
  it("authenticates via Authorization: Bearer header and returns the most-recent page", async () => {
    fetchMock.mockResolvedValue(
      fakeRes(page([{ id: "C-1", client: "CL-1", patients: ["P-1"], status: "finished", created: "2026-08-20T10:00:00Z", modified: "2026-08-20T11:00:00Z" }])),
    );
    const rows = await fetchConsultations("tok");
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe("C-1");
    const url = fetchMock.mock.calls[0][0] as string;
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(url).toContain("/consultation/?");
    expect(url).not.toContain("access_token=");
    expect(url).toContain("ordering=-modified");
    expect(init.headers).toMatchObject({ Authorization: "Bearer tok" });
  });

  it("filters by modified__gte using the configured sync window and page_size=50", async () => {
    process.env.PROVET_SYNC_WINDOW_DAYS = "30";
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchConsultations("tok");
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("page_size=50");
    expect(url).toMatch(/modified__gte=\d{4}-\d{2}-\d{2}%20\d{2}%3A\d{2}%2B00%3A00/);
    delete process.env.PROVET_SYNC_WINDOW_DAYS;
  });

  it("follows next across pages until it is null, concatenating all results", async () => {
    fetchMock
      .mockResolvedValueOnce(
        fakeRes({ count: 2, next: "https://api.provet.test/consultation?page=2", previous: null, results: [
          { id: "C-1", client: "CL-1", patients: [], status: "finished", created: "2026-08-01T00:00:00Z", modified: "2026-08-01T00:00:00Z" },
        ] }),
      )
      .mockResolvedValueOnce(
        fakeRes(page([{ id: "C-2", client: "CL-2", patients: [], status: "finished", created: "2026-08-02T00:00:00Z", modified: "2026-08-02T00:00:00Z" }])),
      );
    const rows = await fetchConsultations("tok");
    expect(rows.map((r) => r.id)).toEqual(["C-1", "C-2"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondCallUrl = fetchMock.mock.calls[1][0] as string;
    expect(secondCallUrl).toBe("https://api.provet.test/consultation?page=2");
  });

  /**
   * Audit 2026-11-04 (F-06) — `next` comes from the response body and is fetched
   * with `Authorization: Bearer <token>`. Provet documents it as an absolute
   * https URL on the API's own host (API_PROVET_CLOUD_REFERENCIA_COMPLETA.md,
   * paginated envelope). Any other origin — another host, or plain http — would
   * hand the OAuth token to whoever answers there: refused before the request.
   */
  it.each([
    ["another host", "https://evil.example/consultation/?page=2"],
    ["a downgrade to http on the same host", "http://api.provet.test/consultation/?page=2"],
    ["another port", "https://api.provet.test:8443/consultation/?page=2"],
  ])("F-06 — never follows a next link to %s: the token is not sent, the read fails loudly", async (_label, next) => {
    fetchMock.mockResolvedValueOnce(
      fakeRes({ count: 2, next, previous: null, results: [
        { id: "C-1", client: "CL-1", patients: [], status: "finished", created: "2026-08-01T00:00:00Z", modified: "2026-08-01T00:00:00Z" },
      ] }),
    );
    const err = await fetchConsultations("tok").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProvetApiError);
    expect((err as ProvetApiError).code).toBe("invalid_next_link");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a malformed next link fails loudly (invalid_next_link) instead of ending the read early as if it were the last page", async () => {
    fetchMock.mockResolvedValueOnce(
      fakeRes({ count: 2, next: "not a url", previous: null, results: [
        { id: "C-1", client: "CL-1", patients: [], status: "finished", created: "2026-08-01T00:00:00Z", modified: "2026-08-01T00:00:00Z" },
      ] }),
    );
    const err = await fetchConsultations("tok").catch((e: unknown) => e);
    expect((err as ProvetApiError).code).toBe("invalid_next_link");
  });

  it("stops after a safety cap instead of looping forever on a malformed next chain", async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(fakeRes({ count: 1, next: url + "&x=1", previous: null, results: [
        { id: "C-1", client: "CL-1", patients: [], status: "finished", created: "2026-08-01T00:00:00Z", modified: "2026-08-01T00:00:00Z" },
      ] })),
    );
    const err = await fetchConsultations("tok").catch((e: unknown) => e);
    expect((err as ProvetApiError).code).toBe("too_many_pages");
    // Ceiling counts records: 50,000 / 50 per page = 1,000 pages, not 50.
    expect(fetchMock).toHaveBeenCalledTimes(1000);
  });

  it("requests every endpoint at its default page size (weight 1), never 1000", async () => {
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchConsultations("tok");
    await fetchClientsByIds(["1"], "tok");
    await fetchPatientsByIds(["1"], "tok");
    await fetchPhoneNumbersByClients(["1"], "tok");
    await fetchQueueInvoices(["1"], "tok");
    await fetchInvoiceRowsForInvoices(["1"], "tok");
    for (const [u] of fetchMock.mock.calls as [string][]) {
      expect(u).toContain("page_size=50&");
      expect(u).not.toContain("page_size=1000");
    }
  });

  it("follows 1,000 pages of 50 (50,000 records) before hitting the ceiling", async () => {
    let n = 0;
    fetchMock.mockImplementation(() => {
      n++;
      return Promise.resolve(fakeRes({ count: 50000, next: n < 1000 ? `https://api.provet.test/client/?page=${n + 1}` : null, previous: null, results: [] }));
    });
    await expect(fetchConsultations("tok")).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1000);
  });

  it("maps a 401 to ProvetApiError auth_failed", async () => {
    fetchMock.mockResolvedValue(fakeRes({ detail: "Authentication credentials were not provided." }, 401));
    const err = await fetchConsultations("bad").catch((e: unknown) => e);
    expect((err as ProvetApiError).code).toBe("auth_failed");
  });

  it("maps a network failure to service_unavailable", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const err = await fetchConsultations("tok").catch((e: unknown) => e);
    expect((err as ProvetApiError).code).toBe("service_unavailable");
  });

  it("rejects a non-paginated response as parse_failed", async () => {
    fetchMock.mockResolvedValue(fakeRes({ not: "paginated" }));
    const err = await fetchConsultations("tok").catch((e: unknown) => e);
    expect((err as ProvetApiError).code).toBe("parse_failed");
  });

  it("throws missing_config instead of guessing a BASE URL when PROVET_BASE_URL is unset", async () => {
    delete process.env.PROVET_BASE_URL;
    const err = await fetchConsultations("tok").catch((e: unknown) => e);
    expect((err as ProvetApiError).code).toBe("missing_config");
    expect((err as ProvetApiError).message).toContain("PROVET_BASE_URL");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps a hung page to request_timeout", async () => {
    // AbortSignal.timeout is not driven by fake timers: shorten it instead.
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => realTimeout(20));
    try {
      fetchMock.mockImplementation(
        (_url: unknown, init?: RequestInit) =>
          new Promise<Response>((_res, rej) => {
            init?.signal?.addEventListener("abort", () => rej(init.signal!.reason));
          }),
      );
      const pending = fetchConsultations("tok").catch((e: unknown) => e);
      const err = await pending;
      expect((err as ProvetApiError).code).toBe("request_timeout");
    } finally {
      timeoutSpy.mockRestore();
    }
  });

  it("does not sleep through a Retry-After above the cap: requests_limit immediately", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    fetchMock.mockResolvedValue(fakeRes({}, 429, { "retry-after": "120" }));
    const err = await fetchConsultations("tok").catch((e: unknown) => e);
    expect((err as ProvetApiError).code).toBe("requests_limit");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(setTimeoutSpy.mock.calls.some(([, ms]) => (ms as number) >= 120_000)).toBe(false);
    setTimeoutSpy.mockRestore();
  });

  it("retries a 429 after the Retry-After delay and succeeds", async () => {
    fetchMock
      .mockResolvedValueOnce(fakeRes({}, 429, { "retry-after": "0" }))
      .mockResolvedValueOnce(fakeRes(page([{ id: "C-1", client: "CL-1", patients: [], status: "finished", created: "2026-08-01T00:00:00Z", modified: "2026-08-01T00:00:00Z" }])));
    const rows = await fetchConsultations("tok");
    expect(rows).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back to exponential backoff when Retry-After is absent on a 429", async () => {
    fetchMock
      .mockResolvedValueOnce(fakeRes({}, 429))
      .mockResolvedValueOnce(fakeRes(page([{ id: "C-1", client: "CL-1", patients: [], status: "finished", created: "2026-08-01T00:00:00Z", modified: "2026-08-01T00:00:00Z" }])));
    const rows = await fetchConsultations("tok");
    expect(rows).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up after repeated 429s with requests_limit instead of retrying forever", async () => {
    fetchMock.mockResolvedValue(fakeRes({}, 429, { "retry-after": "0" }));
    const err = await fetchConsultations("tok").catch((e: unknown) => e);
    expect((err as ProvetApiError).code).toBe("requests_limit");
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(6);
  });
});

describe("the modified__gte window applies ONLY to consultations", () => {
  const url = () => fetchMock.mock.calls[0][0] as string;

  it("windows consultations — that is the resource the queue is scoped by", async () => {
    process.env.PROVET_SYNC_WINDOW_DAYS = "30";
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchConsultations("tok");
    expect(url()).toContain("modified__gte=");
  });
});

describe("fetchInvoiceRowsForInvoices — H-1", () => {
  it("sends a single invoice__in call with the comma-joined ids, unwindowed, page_size=50", async () => {
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchInvoiceRowsForInvoices(["11", "48"], "tok");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("/invoicerow/?");
    expect(url).toContain(`invoice__in=${encodeURIComponent("11,48")}`);
    expect(url).toContain("page_size=50");
    expect(url).not.toContain("modified__gte");
  });

  it("authenticates via Authorization: Bearer header", async () => {
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchInvoiceRowsForInvoices(["11"], "tok-abc");
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.headers).toMatchObject({ Authorization: "Bearer tok-abc" });
  });

  it("dedupes ids before building the query — a repeated invoice id must not double the querystring", async () => {
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchInvoiceRowsForInvoices(["11", "11", "48"], "tok");
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain(`invoice__in=${encodeURIComponent("11,48")}`);
  });

  it("drops empty/blank ids before building the query", async () => {
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchInvoiceRowsForInvoices(["11", "", "  ", "48"], "tok");
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain(`invoice__in=${encodeURIComponent("11,48")}`);
  });

  it("returns [] WITHOUT calling fetch when given no invoice ids — an empty invoice__in would ask Provet for the whole unfiltered table, which is the exact bug H-1 removes", async () => {
    const rows = await fetchInvoiceRowsForInvoices([], "tok");
    expect(rows).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails loud (no network call) when the ids exceed the 20-batch ceiling (4,000), instead of silently truncating", async () => {
    const manyIds = Array.from({ length: 4001 }, (_, i) => String(i + 1));
    await expect(fetchInvoiceRowsForInvoices(manyIds, "tok")).rejects.toMatchObject({
      code: "invoice_batch_too_large",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts exactly 4,000 unique ids — the ceiling is inclusive and counts ids, not batches", async () => {
    fetchMock.mockResolvedValue(fakeRes(page([])));
    const exactly4000 = Array.from({ length: 4000 }, (_, i) => String(i + 1));
    await expect(fetchInvoiceRowsForInvoices(exactly4000, "tok")).resolves.toEqual([]);
    // Corte C: /invoicerow/ batches 20 invoices per request.
    expect(fetchMock).toHaveBeenCalledTimes(200);
  });

  it("corte C — 20 invoices stay in one request; 1,500 go in batches of 20, at most 4 in flight, rows in batch order", async () => {
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchInvoiceRowsForInvoices(Array.from({ length: 20 }, (_, i) => String(i + 1)), "tok");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset();
    const ids = Array.from({ length: 1500 }, (_, i) => String(i + 1));
    let inFlight = 0;
    let maxInFlight = 0;
    fetchMock.mockImplementation(async (input: unknown) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      const wanted = decodeURIComponent(new URL(String(input)).searchParams.get("invoice__in") ?? "").split(",");
      // Later batches answer first: the concatenation must not depend on it.
      await new Promise((r) => setTimeout(r, Number(wanted[0]) % 7 === 0 ? 0 : 3));
      inFlight--;
      return fakeRes(page(wanted.map((id) => ({ url: null, invoice: id, sum_total: 1 }))));
    });
    const rows = await fetchInvoiceRowsForInvoices(ids, "tok");
    expect(fetchMock).toHaveBeenCalledTimes(75);
    expect(maxInFlight).toBe(4);
    expect(rows.map((r) => String(r.invoice))).toEqual(ids);
  });

  it("corte C — a failed batch stops the others from starting new batches", async () => {
    fetchMock.mockResolvedValueOnce(fakeRes({}, 503)).mockResolvedValue(fakeRes(page([])));
    const ids = Array.from({ length: 1500 }, (_, i) => String(i + 1));
    await expect(fetchInvoiceRowsForInvoices(ids, "tok")).rejects.toMatchObject({ code: "request_failed" });
    // The 4 first-wave batches were already in flight; none after them.
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(8);
  });

  it("a batch that fails fails the whole read — never partial rows", async () => {
    fetchMock
      .mockResolvedValueOnce(fakeRes(page([{ url: null, invoice: "1", sum_total: 1 }])))
      .mockResolvedValue(fakeRes({}, 503));
    const ids = Array.from({ length: 450 }, (_, i) => String(i + 1));
    await expect(fetchInvoiceRowsForInvoices(ids, "tok")).rejects.toMatchObject({ code: "request_failed" });
  });

  it("a deadline spent between batches → request_budget_exhausted, no further batch", async () => {
    let t = 0;
    const deadline = createDeadline(1_000, () => t);
    fetchMock.mockImplementationOnce(async () => {
      t = 1_000;
      return fakeRes(page([]));
    });
    const ids = Array.from({ length: 450 }, (_, i) => String(i + 1));
    await expect(fetchInvoiceRowsForInvoices(ids, "tok", deadline)).rejects.toMatchObject({
      code: "request_budget_exhausted",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns rows verbatim on success", async () => {
    fetchMock.mockResolvedValue(
      fakeRes(page([
        { url: null, invoice: "11", sum_total: 100 },
        { url: null, invoice: "48", sum_total: 50 },
      ])),
    );
    const rows = await fetchInvoiceRowsForInvoices(["11", "48"], "tok");
    expect(rows).toHaveLength(2);
  });
});

describe("fetchInvoicesForConsultation — C-12", () => {
  it("sends consultation__is with the given id, unwindowed", async () => {
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchInvoicesForConsultation("38", "tok");
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("/invoice/?");
    expect(url).toContain("consultation__is=38");
    expect(url).not.toContain("modified__gte");
  });

  it("URL-encodes the consultation id", async () => {
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchInvoicesForConsultation("has space", "tok");
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("consultation__is=has%20space");
  });

  it("task 2.9 — filters client-side by consultation: a Provet that ignores the filter returns the same set, and never a credit note", async () => {
    fetchMock.mockResolvedValue(
      fakeRes(page([
        { id: "5", url: null, status: "3", total: 1699.04, total_vat: 0, total_with_vat: 1699.04, consultation: "https://api.provet.test/consultation/4/", credit_note: false, countersale: false },
        { id: "6", url: null, status: "3", total: 125.0, total_vat: 0, total_with_vat: 125.0, consultation: null, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", countersale: false },
        { id: "7", url: null, status: "3", total: 10, total_vat: 0, total_with_vat: 10, consultation: "https://api.provet.test/consultation/40/", credit_note: false, countersale: false },
        { id: "8", url: null, status: "3", total: 10, total_vat: 0, total_with_vat: 10, consultation: "4", credit_note: false, countersale: false },
      ])),
    );
    const rows = await fetchInvoicesForConsultation("4", "tok");
    expect(rows.map((r) => r.id)).toEqual(["5", "8"]);
  });
});

describe("fetchCreditNotes — task 2.9 (C-19)", () => {
  const inv = (id: string, creditNote: boolean) => ({
    id, url: null, status: "3", total: 0, total_vat: 0, total_with_vat: 0, consultation: null, credit_note: creditNote, ...(creditNote ? { credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/" } : {}), countersale: false, original_consultation: null,
  });

  it("asks for credit_note__is=true, UNWINDOWED, with no other filter", async () => {
    process.env.PROVET_SYNC_WINDOW_DAYS = "30";
    try {
      fetchMock.mockResolvedValue(fakeRes(page([])));
      await fetchCreditNotes("tok");
      const url = fetchMock.mock.calls[0][0] as string;
      expect(url).toContain("/invoice/?");
      expect(url).toContain("credit_note__is=true");
      expect(url).not.toContain("modified__gte");
      expect(url).not.toContain("consultation__");
    } finally {
      delete process.env.PROVET_SYNC_WINDOW_DAYS;
    }
  });

  it("keeps only credit notes, even if Provet ignores the filter", async () => {
    fetchMock.mockResolvedValue(fakeRes(page([inv("1", false), inv("2", true), inv("3", true)])));
    const rows = await fetchCreditNotes("tok");
    expect(rows.map((r) => r.id)).toEqual(["2", "3"]);
  });

  it("a Provet failure propagates — never an empty list", async () => {
    fetchMock.mockResolvedValue(fakeRes({}, 503));
    await expect(fetchCreditNotes("tok")).rejects.toMatchObject({ code: "request_failed" });
  });
});

describe("fetchInvoicesForConsultations — task 2.9", () => {
  const inv = (id: string, consultation: string | null, creditNote = false) => ({
    id, url: null, status: "3", total: 0, total_vat: 0, total_with_vat: 0, consultation, credit_note: creditNote, ...(creditNote ? { credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/" } : {}), countersale: false,
  });

  it("sends consultation__in with the deduped, non-blank ids, unwindowed", async () => {
    process.env.PROVET_SYNC_WINDOW_DAYS = "30";
    try {
      fetchMock.mockResolvedValue(fakeRes(page([])));
      await fetchInvoicesForConsultations(["7", " 9 ", "7", ""], "tok");
      const url = fetchMock.mock.calls[0][0] as string;
      expect(url).toContain("/invoice/?");
      expect(url).toContain(`consultation__in=${encodeURIComponent("7,9")}`);
      expect(url).not.toContain("modified__gte");
    } finally {
      delete process.env.PROVET_SYNC_WINDOW_DAYS;
    }
  });

  it("an empty id set returns [] without calling Provet", async () => {
    expect(await fetchInvoicesForConsultations(["", "  "], "tok")).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("more than 4,000 ids throws instead of truncating, without calling Provet", async () => {
    const ids = Array.from({ length: 4001 }, (_, i) => String(i));
    await expect(fetchInvoicesForConsultations(ids, "tok")).rejects.toMatchObject({ code: "consultation_batch_too_large" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("filters client-side: a Provet that ignores the filter returns the same set", async () => {
    fetchMock.mockResolvedValue(
      fakeRes(page([
        inv("1", "https://api.provet.test/consultation/7/"),
        inv("2", "https://api.provet.test/consultation/70/"),
        inv("3", null, true),
        inv("4", "9"),
      ])),
    );
    const rows = await fetchInvoicesForConsultations(["7", "9"], "tok");
    expect(rows.map((r) => r.id)).toEqual(["1", "4"]);
  });

  it("a Provet failure propagates", async () => {
    fetchMock.mockResolvedValue(fakeRes({}, 503));
    await expect(fetchInvoicesForConsultations(["7"], "tok")).rejects.toMatchObject({ code: "request_failed" });
  });
});

describe("fetchQueueInvoices — task 2.10", () => {
  const B = "https://api.provet.test/api/0.1";
  const inv = (id: string, over: Record<string, unknown>) => ({
    id, url: `${B}/invoice/${id}/`, status: "3", total: 0, total_vat: 0, total_with_vat: 0,
    consultation: null, credit_note: false, countersale: false, original_consultation: null, ...over,
  });
  // The whole `/invoice/`: window consultations 7 and 9, history 70.
  const everything = [
    inv("1", { consultation: `${B}/consultation/7/` }),
    inv("2", { consultation: "9" }),
    inv("3", { consultation: `${B}/consultation/70/` }),
    inv("4", { credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: `${B}/consultation/7/` }),
    inv("5", { credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: `${B}/consultation/70/` }),
    inv("6", { credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: null }),
    // Never measured (C-1: a credit note's `consultation` is null), but if it
    // happened it must come back ONCE: findFullReversal sums credit notes.
    inv("7", { credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", consultation: "9", original_consultation: "9" }),
  ];
  // A Provet that honours `consultation__in` and `credit_note__is`, or not.
  const tenant = (honorFilters: boolean) =>
    fetchMock.mockImplementation(async (input: unknown) => {
      const q = new URL(String(input)).searchParams;
      const ids = q.get("consultation__in")?.split(",");
      const results = !honorFilters
        ? everything
        : everything.filter((i) =>
            ids
              ? ids.includes(String(i.consultation).split("/").filter(Boolean).pop() ?? "")
              : i.credit_note === (q.get("credit_note__is") === "true"));
      return fakeRes(page(results));
    });

  it("an empty window returns [] without calling Provet", async () => {
    expect(await fetchQueueInvoices([" ", ""], "tok")).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks for consultation__in=<window> and credit_note__is=true, both unwindowed — never the whole /invoice/", async () => {
    process.env.PROVET_SYNC_WINDOW_DAYS = "30";
    try {
      tenant(true);
      await fetchQueueInvoices(["7", "9", "7"], "tok");
      const urls = fetchMock.mock.calls.map(([u]) => new URL(String(u)));
      expect(urls).toHaveLength(2);
      expect(urls.map((u) => u.searchParams.get("consultation__in"))).toContain("7,9");
      expect(urls.some((u) => u.searchParams.get("credit_note__is") === "true")).toBe(true);
      for (const u of urls) {
        expect(u.pathname).toMatch(/\/invoice\/$/);
        expect(u.searchParams.has("modified__gte")).toBe(false);
        expect(u.searchParams.has("consultation__in") || u.searchParams.has("credit_note__is")).toBe(true);
      }
    } finally {
      delete process.env.PROVET_SYNC_WINDOW_DAYS;
    }
  });

  it("returns the window's invoices + the credit notes reversing them, each record once", async () => {
    tenant(true);
    const rows = await fetchQueueInvoices(["7", "9"], "tok");
    expect(rows.map((r) => r.id).sort()).toEqual(["1", "2", "4", "7"]);
  });

  it("a Provet that ignores every filter returns the same set", async () => {
    tenant(true);
    const honoured = await fetchQueueInvoices(["7", "9"], "tok");
    fetchMock.mockReset();
    tenant(false);
    const ignored = await fetchQueueInvoices(["7", "9"], "tok");
    expect(ignored.map((r) => r.id).sort()).toEqual(honoured.map((r) => r.id).sort());
  });

  it("more than 4,000 window consultations fail loud — never a truncated batch", async () => {
    tenant(true);
    const ids = Array.from({ length: 4001 }, (_, i) => String(i));
    await expect(fetchQueueInvoices(ids, "tok")).rejects.toMatchObject({ code: "consultation_batch_too_large" });
  });

  it("a Provet failure on either read propagates — never a partial set", async () => {
    fetchMock.mockImplementation(async (input: unknown) =>
      String(input).includes("credit_note__is") ? fakeRes({}, 503) : fakeRes(page([])));
    await expect(fetchQueueInvoices(["7"], "tok")).rejects.toMatchObject({ code: "request_failed" });
  });
});

describe("fetchCreditNotesInProvet — H-14", () => {
  it("sends credit_note__is=true AND the modified__gte window (unlike fetchInvoicesForConsultation, which is unwindowed)", async () => {
    process.env.PROVET_SYNC_WINDOW_DAYS = "30";
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchCreditNotesInProvet("tok");
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("/invoice/?");
    expect(url).toContain("credit_note__is=true");
    expect(url).toMatch(/modified__gte=\d{4}-\d{2}-\d{2}%20\d{2}%3A\d{2}%2B00%3A00/);
    delete process.env.PROVET_SYNC_WINDOW_DAYS;
  });

  it("authenticates via Authorization: Bearer header", async () => {
    fetchMock.mockResolvedValue(fakeRes(page([])));
    await fetchCreditNotesInProvet("tok-abc");
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.headers).toMatchObject({ Authorization: "Bearer tok-abc" });
  });

  it("returns whatever Provet answers verbatim, unfiltered — callers apply their own join logic", async () => {
    fetchMock.mockResolvedValue(
      fakeRes(page([
        { id: "13", url: null, status: "3", total: 29.22, total_vat: 0, total_with_vat: 29.22, consultation: null, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", countersale: false, original_consultation: null },
      ])),
    );
    const rows = await fetchCreditNotesInProvet("tok");
    expect(rows).toHaveLength(1);
  });
});

describe("fetchCreditNotesForConsultation — task 2.8 (C-18/C-19)", () => {
  const B = "https://api.provet.test/api/0.1";
  const inv = (id: string, over: Record<string, unknown>) => ({
    id, url: `${B}/invoice/${id}/`, status: "3", total: 0, total_vat: 0, total_with_vat: 0,
    consultation: null, credit_note: false, countersale: false, original_consultation: null, ...over,
  });
  // What a full `/invoice/` looks like: ordinaries, this consultation's credit
  // notes (URI and bare-id links), another consultation's, an orphan one, and
  // an ordinary carrying `original_consultation` (never measured, but it must
  // not count as a credit note).
  const everything = [
    inv("18", { consultation: `${B}/consultation/38/`, total_with_vat: 100 }),
    inv("19", { credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: `${B}/consultation/38/`, total_with_vat: -100 }),
    inv("20", { credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: "38", total_with_vat: -5 }),
    inv("21", { credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: `${B}/consultation/380/`, total_with_vat: -7 }),
    inv("22", { credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: null, total_with_vat: 29.22 }),
    inv("23", { consultation: `${B}/consultation/40/`, original_consultation: `${B}/consultation/38/` }),
  ];
  const creditNotesOnly = everything.filter((i) => i.credit_note);

  it("asks Provet for credit_note__is=true, unwindowed, with no other filter (the original_consultation filters are ignored by Provet, §2.14)", async () => {
    process.env.PROVET_SYNC_WINDOW_DAYS = "30";
    try {
      fetchMock.mockResolvedValue(fakeRes(page([])));
      await fetchCreditNotesForConsultation("38", "tok");
      const url = fetchMock.mock.calls[0][0] as string;
      expect(url).toContain("/invoice/?");
      expect(url).toContain("credit_note__is=true");
      expect(url).not.toContain("modified__gte");
      expect(url).not.toContain("original_consultation");
      expect(url).not.toContain("consultation__");
    } finally {
      delete process.env.PROVET_SYNC_WINDOW_DAYS;
    }
  });

  it("keeps only this consultation's credit notes — same join as hasRealCreditNote", async () => {
    fetchMock.mockResolvedValue(fakeRes(page(creditNotesOnly)));
    const rows = await fetchCreditNotesForConsultation("38", "tok");
    expect(rows.map((r) => r.id)).toEqual(["19", "20"]);
  });

  it("returns the same set when Provet ignores the filter and answers the whole /invoice/", async () => {
    fetchMock.mockResolvedValueOnce(fakeRes(page(creditNotesOnly)));
    const filtered = await fetchCreditNotesForConsultation("38", "tok");
    fetchMock.mockResolvedValueOnce(fakeRes(page(everything)));
    const ignored = await fetchCreditNotesForConsultation("38", "tok");
    expect(ignored).toEqual(filtered);
  });

  it("follows every page — a credit note on page 2 is not dropped", async () => {
    fetchMock
      .mockResolvedValueOnce(fakeRes({ count: 2, next: `${B}/invoice/?page=2`, previous: null, results: [everything[1]] }))
      .mockResolvedValueOnce(fakeRes(page([everything[2]])));
    const rows = await fetchCreditNotesForConsultation("38", "tok");
    expect(rows.map((r) => r.id)).toEqual(["19", "20"]);
  });

  it("a Provet failure propagates — never an empty \"no credit note\" answer", async () => {
    fetchMock.mockResolvedValue(fakeRes({}, 503));
    await expect(fetchCreditNotesForConsultation("38", "tok")).rejects.toMatchObject({ code: "request_failed" });
  });
});

describe("deadline (task 2.3)", () => {
  const timeoutError = () => Object.assign(new Error("signal timed out"), { name: "TimeoutError" });

  it("(a) caps the per-request timeout at the remaining budget", async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    try {
      fetchMock.mockResolvedValue(fakeRes(page([])));
      let t = 0;
      const deadline = createDeadline(5_000, () => t);
      await fetchConsultations("tok", deadline);
      expect(timeoutSpy).toHaveBeenCalledWith(5_000);
    } finally {
      timeoutSpy.mockRestore();
    }
  });

  it("(b) makes no request when the deadline is already spent", async () => {
    let t = 0;
    const deadline = createDeadline(1_000, () => t);
    t = 1_000;
    const err = await fetchConsultations("tok", deadline).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProvetApiError);
    expect((err as ProvetApiError).code).toBe("request_budget_exhausted");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("(b) stops paginating once the budget runs out between pages", async () => {
    let t = 0;
    const deadline = createDeadline(1_000, () => t);
    fetchMock.mockImplementationOnce(async () => {
      t = 1_000;
      return fakeRes({ count: 2, next: "https://api.provet.test/client?page=2", previous: null, results: [] });
    });
    const err = await fetchConsultations("tok", deadline).catch((e: unknown) => e);
    expect((err as ProvetApiError).code).toBe("request_budget_exhausted");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("(c) does not sleep a Retry-After that does not fit the remaining budget", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    try {
      fetchMock.mockResolvedValue(fakeRes({}, 429, { "retry-after": "8" }));
      const deadline = createDeadline(3_000, () => 0);
      const err = await fetchConsultations("tok", deadline).catch((e: unknown) => e);
      expect((err as ProvetApiError).code).toBe("request_budget_exhausted");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(setTimeoutSpy).not.toHaveBeenCalledWith(expect.any(Function), 8_000);
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it("(d) without a deadline an 8 s Retry-After is still honoured", async () => {
    vi.useFakeTimers();
    try {
      fetchMock
        .mockResolvedValueOnce(fakeRes({}, 429, { "retry-after": "8" }))
        .mockResolvedValueOnce(fakeRes(page([])));
      const pending = fetchConsultations("tok");
      await vi.advanceTimersByTimeAsync(8_000);
      await expect(pending).resolves.toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("corte C — a timeout capped by the deadline is request_budget_exhausted, not «no respondió en 0.125 s»", async () => {
    fetchMock.mockImplementation(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener("abort", () => rej(init.signal!.reason));
        }),
    );
    const deadline = createDeadline(30);
    const err = await fetchConsultations("tok", deadline).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProvetApiError);
    expect((err as ProvetApiError).code).toBe("request_budget_exhausted");
  });

  it("(e) maps a body that times out while being read to request_timeout", async () => {
    fetchMock.mockResolvedValue({
      ...fakeRes({}),
      json: async () => {
        throw timeoutError();
      },
    });
    const err = await fetchConsultations("tok").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProvetApiError);
    expect((err as ProvetApiError).code).toBe("request_timeout");
  });
});

describe("fetchClientsByIds / fetchPatientsByIds / fetchPhoneNumbersByClients — task 2.11", () => {
  const cases = [
    ["client", "id__in", fetchClientsByIds, "client_batch_too_large"],
    ["patient", "id__in", fetchPatientsByIds, "patient_batch_too_large"],
    ["phonenumber", "client__in", fetchPhoneNumbersByClients, "phone_batch_too_large"],
  ] as const;
  const url = () => fetchMock.mock.calls[0][0] as string;
  for (const [label, filter, fn, code] of cases) {
    it(`${label}: one ${filter} call, deduped, blanks and nulls dropped, unwindowed`, async () => {
      process.env.PROVET_SYNC_WINDOW_DAYS = "30";
      fetchMock.mockResolvedValue(fakeRes(page([])));
      await fn(["3", null, " ", "3", "5"], "tok");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(url()).toContain(`/${label}/?`);
      expect(url()).toContain(`${filter}=3%2C5`);
      expect(url()).not.toContain("modified__gte");
    });
    it(`${label}: empty set → [] without calling Provet`, async () => {
      await expect(fn([null, ""], "tok")).resolves.toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();
    });
    it(`${label}: more than 4,000 ids → ${code}, no call`, async () => {
      const many = Array.from({ length: 4001 }, (_, i) => String(i));
      await expect(fn(many, "tok")).rejects.toMatchObject({ code });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  }
  it("clients: 1,500 ids still go in 8 SERIAL batches of 200 (only /invoicerow/ runs batches in parallel)", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    fetchMock.mockImplementation(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      inFlight--;
      return fakeRes(page([]));
    });
    await fetchClientsByIds(Array.from({ length: 1500 }, (_, i) => String(i + 1)), "tok");
    expect(fetchMock).toHaveBeenCalledTimes(8);
    expect(maxInFlight).toBe(1);
  });
  it("phones: a phone of another client (filter ignored) is dropped", async () => {
    fetchMock.mockResolvedValue(fakeRes(page([
      { id: 1, client: "https://p/client/1/", phone_number: "300" },
      { id: 2, client: "https://p/client/9/", phone_number: "301" },
    ])));
    const out = await fetchPhoneNumbersByClients(["1"], "tok");
    expect(out.map((p) => p.id)).toEqual(["1"]);
  });
});

describe("fetchInvoiceRowsForInvoices — onBatch (corte C)", () => {
  it("reports each completed batch with its ids, and the finished ones even when another batch fails", async () => {
    const seen: string[][] = [];
    fetchMock.mockImplementation(async (input: unknown) => {
      const wanted = decodeURIComponent(new URL(String(input)).searchParams.get("invoice__in") ?? "").split(",");
      return wanted.includes("41") ? fakeRes({}, 503) : fakeRes(page([]));
    });
    const ids = Array.from({ length: 60 }, (_, i) => String(i + 1));
    await expect(fetchInvoiceRowsForInvoices(ids, "tok", undefined, (batch) => seen.push(batch))).rejects.toMatchObject({
      code: "request_failed",
    });
    expect(seen.map((b) => b[0]).sort()).toEqual(["1", "21"]);
  });
});
