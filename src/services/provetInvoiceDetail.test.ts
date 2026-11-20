import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchInvoicesByIdOneByOne, MAX_ORIGINAL_INVOICE_READS } from "./provetInvoiceDetail";
import { ProvetApiError } from "./provetApi";

/**
 * V8.3 — `GET /invoice/{id}/` for the originals no measured filter can bring
 * (a counter sale's credit note carries no `original_consultation`; Provet
 * ignores `credit_note_original_invoice__in`). The detail read is the one V8.1
 * used in production (110 calls, 0 × 429).
 */
const B = "https://provet.example/api/0.1";
const fetchMock = vi.fn();
const invoice = (id: string, over: Record<string, unknown> = {}) => ({
  id: Number(id), url: `${B}/invoice/${id}/`, status: 3, credit_note: false, countersale: true, consultation: null, invoice_number: `1000000${id.padStart(4, "0")}`, ...over,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const saved = process.env.PROVET_BASE_URL;
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  process.env.PROVET_BASE_URL = B;
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  if (saved === undefined) delete process.env.PROVET_BASE_URL;
  else process.env.PROVET_BASE_URL = saved;
});

describe("fetchInvoicesByIdOneByOne", () => {
  it("reads each id once at /invoice/{id}/, with the bearer token, and parses it", async () => {
    fetchMock.mockImplementation(async (input: unknown) => json(invoice(String(input).split("/").filter(Boolean).pop()!)));
    const out = await fetchInvoicesByIdOneByOne(["51", "52", "51", " "], "tok");
    expect(out.map((i) => i.invoice_number)).toEqual(["10000000051", "10000000052"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`${B}/invoice/51/`);
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer tok" });
  });

  it("an empty list makes no call", async () => {
    expect(await fetchInvoicesByIdOneByOne([], "tok")).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a 404 is an absent original (the caller shows the NC as unresolved), not a failure of the whole read", async () => {
    fetchMock.mockResolvedValueOnce(json({ detail: "Not found." }, 404)).mockResolvedValueOnce(json(invoice("52")));
    const out = await fetchInvoicesByIdOneByOne(["51", "52"], "tok");
    expect(out.map((i) => i.id)).toEqual(["52"]);
  });

  it("any other HTTP error fails the whole read (never a partial set)", async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    await expect(fetchInvoicesByIdOneByOne(["51"], "tok")).rejects.toMatchObject({ code: "request_failed" });
  });

  it("a record for ANOTHER id than the one asked fails loudly", async () => {
    fetchMock.mockResolvedValue(json(invoice("99")));
    await expect(fetchInvoicesByIdOneByOne(["51"], "tok")).rejects.toMatchObject({ code: "parse_failed" });
  });

  it("a body that is not an invoice fails loudly", async () => {
    fetchMock.mockResolvedValue(json({ count: 0, results: [] }));
    await expect(fetchInvoicesByIdOneByOne(["51"], "tok")).rejects.toBeInstanceOf(ProvetApiError);
  });

  it("an id that is not numeric is refused before any call (it would change the path)", async () => {
    await expect(fetchInvoicesByIdOneByOne(["../client/1"], "tok")).rejects.toMatchObject({ code: "invalid_invoice_id" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it(`more than ${MAX_ORIGINAL_INVOICE_READS} originals to read fails loudly before any call`, async () => {
    const ids = Array.from({ length: MAX_ORIGINAL_INVOICE_READS + 1 }, (_, i) => String(100 + i));
    await expect(fetchInvoicesByIdOneByOne(ids, "tok")).rejects.toMatchObject({ code: "original_invoice_reads_too_many" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a 429 is retried by the shared transport", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("{}", { status: 429, headers: { "Retry-After": "0" } }))
      .mockResolvedValueOnce(json(invoice("51")));
    const out = await fetchInvoicesByIdOneByOne(["51"], "tok");
    expect(out).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
