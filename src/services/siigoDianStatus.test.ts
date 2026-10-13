import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readInvoiceStamp, readCreditNoteStamp, readStampErrors } from "./siigoDianStatus";
import { RateLimitWait, ReconciliationBudgetExhaustedError } from "./invoiceReconciliation";
import { createDeadline } from "./httpTimeout";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
beforeEach(() => {
  fetchMock.mockReset();
});

const res = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

type Reader = (id: string, t: string, p: string, d?: ReturnType<typeof createDeadline>) => Promise<unknown>;
const readers: [string, Reader, string][] = [
  ["readInvoiceStamp", readInvoiceStamp, "/v1/invoices/"],
  ["readCreditNoteStamp", readCreditNoteStamp, "/v1/credit-notes/"],
];

describe.each(readers)("%s", (_n, read, path) => {
  it("reads stamp fields from the right endpoint", async () => {
    fetchMock.mockResolvedValue(res({ stamp: { status: "Accepted", cufe: "C1", cude: null } }));
    await expect(read("a/b", "tok", "pid")).resolves.toEqual({
      kind: "found",
      stamp: { statusRaw: "Accepted", cufe: "C1", cude: null },
    });
    expect(fetchMock.mock.calls[0][0]).toContain(`${path}a%2Fb`);
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ Authorization: "Bearer tok", "Partner-Id": "pid" });
  });

  it("returns the raw status untouched (no trim, no case change)", async () => {
    fetchMock.mockResolvedValue(res({ stamp: { status: " accepted " } }));
    await expect(read("1", "t", "p")).resolves.toEqual({
      kind: "found",
      stamp: { statusRaw: " accepted ", cufe: null, cude: null },
    });
  });

  it("stamp missing or null → absent", async () => {
    fetchMock.mockResolvedValueOnce(res({ id: "1" }));
    await expect(read("1", "t", "p")).resolves.toEqual({ kind: "found", stamp: "absent" });
    fetchMock.mockResolvedValueOnce(res({ stamp: null }));
    await expect(read("1", "t", "p")).resolves.toEqual({ kind: "found", stamp: "absent" });
  });

  it("404 → not_found", async () => {
    fetchMock.mockResolvedValue(res({}, 404));
    await expect(read("1", "t", "p")).resolves.toEqual({ kind: "not_found" });
  });

  it.each([429, 401, 500])("HTTP %i throws, never absent", async (status) => {
    fetchMock.mockResolvedValue(res({}, status));
    await expect(read("1", "t", "p")).rejects.toMatchObject({ status });
  });

  it("unreadable body throws", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => { throw new SyntaxError("bad"); } });
    await expect(read("1", "t", "p")).rejects.toBeInstanceOf(SyntaxError);
  });

  it("mid-body timeout throws a status-less error", async () => {
    const err = Object.assign(new Error("t"), { name: "TimeoutError" });
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => { throw err; } });
    await expect(read("1", "t", "p")).rejects.toMatchObject({ code: "request_timeout" });
  });

  it.each([[null], [[1]], ["x"]])("non-object body %j throws", async (body) => {
    fetchMock.mockResolvedValue(res(body));
    await expect(read("1", "t", "p")).rejects.toMatchObject({ code: "invalid_payload" });
  });

  it("non-object stamp throws", async () => {
    fetchMock.mockResolvedValue(res({ stamp: "Accepted" }));
    await expect(read("1", "t", "p")).rejects.toMatchObject({ code: "invalid_payload" });
  });

  it("exhausted deadline → budget error, no request", async () => {
    await expect(read("1", "t", "p", createDeadline(0))).rejects.toBeInstanceOf(ReconciliationBudgetExhaustedError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("network failure", () => {
  it.each([
    ["readInvoiceStamp", readInvoiceStamp],
    ["readCreditNoteStamp", readCreditNoteStamp],
    ["readStampErrors", readStampErrors],
  ] as const)("%s throws a status-less service_unavailable, never absent", async (_n, read) => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(read("1", "t", "p")).rejects.toMatchObject({ code: "service_unavailable" });
  });
});

describe("readStampErrors", () => {
  it("returns sanitized text from the stamp/errors endpoint", async () => {
    fetchMock.mockResolvedValue(res({ errors: [{ code: "X1", message: "Falta NIT" }] }));
    const text = await readStampErrors("9", "t", "p");
    expect(typeof text).toBe("string");
    expect(text).toContain("Falta NIT");
    expect(fetchMock.mock.calls[0][0]).toContain("/v1/invoices/9/stamp/errors");
  });

  it.each([404, 429, 500])("HTTP %i throws", async (status) => {
    fetchMock.mockResolvedValue(res({}, status));
    await expect(readStampErrors("9", "t", "p")).rejects.toMatchObject({ status });
  });

  it("exhausted deadline throws", async () => {
    await expect(readStampErrors("9", "t", "p", createDeadline(0))).rejects.toBeInstanceOf(
      ReconciliationBudgetExhaustedError,
    );
  });
});

describe("one wait on a 429 under the deadline (task 10.8)", () => {
  const tooMany = (): Response =>
    ({ ok: false, status: 429, headers: new Headers({ "Retry-After": "0" }), json: async () => ({}) }) as Response;
  const all: [string, (w?: RateLimitWait, d?: ReturnType<typeof createDeadline>) => Promise<unknown>, unknown, unknown][] = [
    ["readInvoiceStamp", (w, d) => readInvoiceStamp("1", "t", "p", d, w), { stamp: { status: "Accepted" } }, { kind: "found", stamp: { statusRaw: "Accepted", cufe: null, cude: null } }],
    ["readCreditNoteStamp", (w, d) => readCreditNoteStamp("1", "t", "p", d, w), { stamp: { status: "Accepted" } }, { kind: "found", stamp: { statusRaw: "Accepted", cufe: null, cude: null } }],
    ["readStampErrors", (w, d) => readStampErrors("1", "t", "p", d, w), [], expect.any(String)],
  ];
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it.each(all)("%s: 429 then 200 → the answer", async (_n, read, body, expected) => {
    fetchMock.mockResolvedValueOnce(tooMany()).mockResolvedValueOnce(res(body));
    await expect(read(new RateLimitWait(), createDeadline(60_000))).resolves.toEqual(expected);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(all)("%s: 429 then 429 → thrown, never absent", async (_n, read) => {
    fetchMock.mockResolvedValue(tooMany());
    await expect(read(new RateLimitWait(), createDeadline(60_000))).rejects.toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(all)("%s: no room for the wait, or no RateLimitWait → one GET, thrown", async (_n, read) => {
    fetchMock.mockResolvedValue(tooMany());
    await expect(read(new RateLimitWait(), createDeadline(9_999))).rejects.toMatchObject({ status: 429 });
    await expect(read(undefined, createDeadline(60_000))).rejects.toMatchObject({ status: 429 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a 404 after the wait is still `not_found`", async () => {
    fetchMock.mockResolvedValueOnce(tooMany()).mockResolvedValueOnce(res({}, 404));
    await expect(readInvoiceStamp("1", "t", "p", createDeadline(60_000), new RateLimitWait())).resolves.toEqual({ kind: "not_found" });
  });
});
