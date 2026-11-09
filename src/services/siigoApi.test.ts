import { describe, it, expect, vi, afterEach } from "vitest";
import {
  siigoApiBaseUrl,
  SiigoApiError,
  SiigoResponseUnreadableError,
  fetchDocumentFile,
  fetchInvoicePdf,
  fetchInvoiceXml,
  generateIdempotencyKey,
  submitCreditNote,
  submitInvoice,
  submitMirroredCreditNote,
  toSiigoError,
} from "./siigoApi";
import { toCreditNotePayload } from "@/mappers/creditNote";
import { mockSiigoInvoicePayloads, mockSiigoInvoiceResponses } from "@/mocks/siigo";

const payload = mockSiigoInvoicePayloads[0];
const okBody = mockSiigoInvoiceResponses[0];
// Raw Siigo wire shape (cufe/status nested under stamp) — what fetch() actually
// receives; `okBody` above is the already-flattened shape this app consumes.
const okRawBody = { id: okBody.id, number: okBody.number, stamp: { status: okBody.status, cufe: okBody.cufe } };

const fakeRes = (body: unknown, status = 200): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as Response;

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
afterEach(() => fetchMock.mockReset());

const callAt = (i: number): [string, RequestInit] =>
  fetchMock.mock.calls[i] as unknown as [string, RequestInit];
const headersAt = (i: number): Record<string, string> =>
  callAt(i)[1].headers as Record<string, string>;

describe("submitInvoice", () => {
  it("POSTs to /v1/invoices with mandatory headers and returns a parsed response", async () => {
    fetchMock.mockResolvedValue(fakeRes(okRawBody));
    const res = await submitInvoice(payload, "tok-123", "PARTNER1");
    const [url, init] = callAt(0);
    const headers = headersAt(0);
    expect(url).toBe(`${siigoApiBaseUrl()}/v1/invoices`);
    expect(init.method).toBe("POST");
    expect(headers["Partner-Id"]).toBe("PARTNER1");
    expect(headers.Authorization).toBe("Bearer tok-123");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["Idempotency-Key"]).toMatch(/^[A-Za-z0-9]{1,30}$/);
    expect(JSON.parse(String(init.body)).customer.name).toEqual(
      payload.customer.name,
    );
    expect(res).toMatchObject({ id: okBody.id, number: okBody.number, cufe: okBody.cufe, status: okBody.status });
  });

  it("generates a unique Idempotency-Key per request unless one is provided", async () => {
    fetchMock.mockResolvedValue(fakeRes(okRawBody));
    await submitInvoice(payload, "t", "PARTNER1");
    await submitInvoice(payload, "t", "PARTNER1");
    expect(headersAt(0)["Idempotency-Key"]).not.toBe(
      headersAt(1)["Idempotency-Key"],
    );
    await submitInvoice(payload, "t", "PARTNER1", "RETRYKEY99");
    expect(headersAt(2)["Idempotency-Key"]).toBe("RETRYKEY99");
  });

  /**
   * Siigo documents the key as "alfanumérico, sin caracteres especiales, sin
   * espacios en blanco" on the Idempotencia page, and repeats "sin caracteres
   * especiales" in the `invalid_idempotency-key` error. A hyphen is a special
   * character under both. This is not a theoretical caller: both
   * `POST /api/invoices` and `POST /api/credit-notes` read the key from the
   * client-supplied `X-Idempotency-Key` header, so a browser sending a UUID
   * fragment reached Siigo and was rejected — and a Siigo 5xx consumes the key
   * permanently, so the retry then needed a brand-new one. Fail here, locally,
   * instead of burning a key against the DIAN.
   */
  it("rejects an Idempotency-Key containing a hyphen before any network call", async () => {
    fetchMock.mockResolvedValue(fakeRes(okRawBody));
    await expect(submitInvoice(payload, "t", "PARTNER1", "RETRY-KEY-99")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects keys with underscores, spaces or dots for the same reason", async () => {
    fetchMock.mockResolvedValue(fakeRes(okRawBody));
    for (const bad of ["retry_key_99", "retry key 99", "retry.key.99", "clave-ñ"]) {
      await expect(submitInvoice(payload, "t", "PARTNER1", bad)).rejects.toThrow();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still accepts a purely alphanumeric key of exactly 30 chars", async () => {
    fetchMock.mockResolvedValue(fakeRes(okRawBody));
    const key = "a".repeat(30);
    await submitInvoice(payload, "t", "PARTNER1", key);
    expect(headersAt(0)["Idempotency-Key"]).toBe(key);
  });

  it("generateIdempotencyKey never emits a hyphen, whatever randomUUID returns", () => {
    for (let i = 0; i < 200; i++) {
      expect(generateIdempotencyKey()).toMatch(/^[A-Za-z0-9]{1,30}$/);
    }
  });

  it("never serializes a root `total` key, even if a rogue caller injects one", async () => {
    fetchMock.mockResolvedValue(fakeRes(okRawBody));
    const rogue = { ...payload, total: 999 } as unknown as typeof payload;
    await submitInvoice(rogue, "tok-123", "PARTNER1");
    const body = JSON.parse(String(callAt(0)[1].body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("total");
    expect(body.payments).toEqual(payload.payments);
  });

  it("throws SiigoApiError with the parsed Siigo error code on 4xx", async () => {
    fetchMock.mockResolvedValue(
      fakeRes({ code: "invalid_identification", message: "NIT inválido" }, 400),
    );
    const err = await submitInvoice(payload, "t", "PARTNER1").catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(SiigoApiError);
    expect((err as SiigoApiError).code).toBe("invalid_identification");
    expect((err as SiigoApiError).status).toBe(400);
  });

  it("maps 429/503 without a Siigo error body to fallback codes", async () => {
    fetchMock.mockResolvedValueOnce(fakeRes({}, 429));
    await expect(submitInvoice(payload, "t", "PARTNER1")).rejects.toMatchObject(
      { code: "requests_limit", status: 429 },
    );
    fetchMock.mockResolvedValueOnce(fakeRes({}, 503));
    await expect(submitInvoice(payload, "t", "PARTNER1")).rejects.toMatchObject(
      { code: "service_unavailable", status: 503 },
    );
  });

  it("honors a caller-supplied timeoutMs: a hung POST becomes a status-less request_timeout", async () => {
    // Hangs until the timeout signal fires, like a real stalled socket.
    fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const err = await submitInvoice(payload, "t", "PARTNER1", "TIMEOUTKEY1", 20).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: "SiigoApiError", code: "request_timeout" });
    expect((err as SiigoApiError).status).toBeUndefined();
  });

  it("maps a timeout while reading a 2xx body to a status-less request_timeout that says the document WAS created", async () => {
    fetchMock.mockResolvedValue({
      ok: true, status: 200,
      json: async () => { throw new DOMException("timed out", "TimeoutError"); },
    } as unknown as Response);
    const err = await submitInvoice(payload, "t", "PARTNER1", "TIMEOUTKEY2", 1_000).catch((e: unknown) => e);
    // Audit 2026-11-04 (F-03): a 2xx status line means Siigo created it; only the body was lost.
    expect(err).toBeInstanceOf(SiigoResponseUnreadableError);
    expect(err).toMatchObject({ code: "request_timeout", documentId: null });
    expect((err as SiigoApiError).status).toBeUndefined();
  });

  it("F-03 — a 2xx whose body fails the response schema is created-but-unreadable: status-less, names the id, says it exists", async () => {
    fetchMock.mockResolvedValue(fakeRes({ id: "INV-SHAPE", number: "no-es-entero" }, 201));
    const err = await submitInvoice(payload, "t", "PARTNER1", "SHAPEKEY1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SiigoResponseUnreadableError);
    expect(err).toBeInstanceOf(SiigoApiError);
    expect(err).toMatchObject({ code: "response_unreadable", documentId: "INV-SHAPE" });
    expect((err as SiigoApiError).status).toBeUndefined();
    expect((err as Error).message).toMatch(/SÍ existe/);
    expect((err as Error).message).toContain("INV-SHAPE");
  });

  it("F-03 — a 2xx whose body is not JSON is created-but-unreadable too (no id to name)", async () => {
    fetchMock.mockResolvedValue({
      ok: true, status: 201,
      json: async () => { throw new SyntaxError("Unexpected token < in JSON"); },
    } as unknown as Response);
    const err = await submitInvoice(payload, "t", "PARTNER1", "SHAPEKEY2").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SiigoResponseUnreadableError);
    expect(err).toMatchObject({ code: "response_unreadable", documentId: null });
    expect((err as Error).message).toMatch(/SÍ existe/);
  });

  it("wraps network failures as service_unavailable (no unhandled rejections)", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(submitInvoice(payload, "t", "PARTNER1")).rejects.toMatchObject(
      { name: "SiigoApiError", code: "service_unavailable" },
    );
  });

  it("validates the payload with Zod before any network call", async () => {
    const bad = { ...payload, seller: -1 };
    await expect(submitInvoice(bad, "t", "PARTNER1")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asserts the outgoing payload structurally matches the official Siigo contract", async () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    fetchMock.mockResolvedValue(fakeRes(okRawBody));
    await submitInvoice(payload, "tok-123", "PARTNER1");
    const sent = JSON.parse(String(callAt(0)[1].body));
    expect(sent).toHaveProperty("document.id");
    expect(sent).toHaveProperty("date");
    expect(sent).toHaveProperty("customer");
    expect(sent).toHaveProperty("items");
    expect(sent).toHaveProperty("payments");
    expect(sent).toHaveProperty("seller");
    expect(sent).toHaveProperty("stamp");
    expect(sent).toHaveProperty("mail");
    expect(sent).not.toHaveProperty("total");
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining("[Siigo] payload validated against official contract before POST /v1/invoices"),
    );
    spy.mockRestore();
  });

  it("throws when the success body fails response schema validation", async () => {
    fetchMock.mockResolvedValue(fakeRes({ id: "" }, 200)); // empty id fails min(1)
    await expect(submitInvoice(payload, "t", "PARTNER1")).rejects.toThrow();
  });
});

describe("generateIdempotencyKey", () => {
  it("is alphanumeric, max 30 chars, and unique", () => {
    const keys = new Set(Array.from({ length: 50 }, generateIdempotencyKey));
    expect(keys.size).toBe(50);
    for (const k of keys) expect(k).toMatch(/^[A-Za-z0-9]{1,30}$/);
  });
});

describe("postToSiigo header validation (defense-in-depth)", () => {
  it("rejects a Partner-Id shorter than 3 chars before any network call", async () => {
    await expect(submitInvoice(payload, "t", "AB")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a Partner-Id containing a hyphen before any network call (H-3 — Siigo rejects special chars, and the credentials form already blocks it; the server-side defense-in-depth was looser than the form)", async () => {
    await expect(submitInvoice(payload, "t", "vet-siigo")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an Idempotency-Key longer than 30 chars before any network call", async () => {
    const longKey = "A".repeat(31);
    await expect(submitInvoice(payload, "t", "PARTNER1", longKey)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

const cnPayload = toCreditNotePayload(
  payload,
  { id: "INV-7751" },
  "billing_error",
  { documentTypeId: 3001 },
);
const cnOkBody = { id: "NC-101", invoice: { id: "INV-7751", name: "FV-1-1" }, stamp: { cufe: "NCUFE-xyz789", status: "Accepted" } };

describe("submitCreditNote", () => {
  it("POSTs to /v1/credit-notes with mandatory headers and returns a parsed response", async () => {
    fetchMock.mockResolvedValue(fakeRes(cnOkBody));
    const res = await submitCreditNote(cnPayload, "tok-9", "PARTNER1");
    const [url, init] = callAt(0);
    const headers = headersAt(0);
    expect(url).toBe(`${siigoApiBaseUrl()}/v1/credit-notes`);
    expect(init.method).toBe("POST");
    expect(headers["Partner-Id"]).toBe("PARTNER1");
    expect(headers.Authorization).toBe("Bearer tok-9");
    expect(headers["Idempotency-Key"]).toMatch(/^[A-Za-z0-9]{1,30}$/);
    const sentBody = JSON.parse(String(init.body));
    expect(sentBody.invoice).toBe("INV-7751");
    expect(sentBody.base_document).toBeUndefined();
    expect(sentBody.customer).toBeUndefined();
    expect(sentBody.total).toBeUndefined();
    expect(sentBody.reason).toBe(2);
    // Every item/payment must be positive — the whole point of C-8.
    expect(sentBody.items.every((i: { price?: number; taxed_price?: number }) => (i.price ?? i.taxed_price ?? 0) > 0)).toBe(true);
    expect(sentBody.payments.every((p: { value: number }) => p.value > 0)).toBe(true);
    expect(res.id).toBe("NC-101");
    expect(res.cufe).toBe("NCUFE-xyz789");
    expect(res.status).toBe("Accepted");
  });

  it("reuses a provided Idempotency-Key across retries (no duplicate credit notes)", async () => {
    fetchMock.mockResolvedValue(fakeRes(cnOkBody));
    await submitCreditNote(cnPayload, "t", "PARTNER1", "NCRETRY1");
    await submitCreditNote(cnPayload, "t", "PARTNER1", "NCRETRY1");
    expect(headersAt(0)["Idempotency-Key"]).toBe("NCRETRY1");
    expect(headersAt(1)["Idempotency-Key"]).toBe("NCRETRY1");
  });

  it("throws SiigoApiError with the parsed Siigo error code on 4xx", async () => {
    fetchMock.mockResolvedValue(
      fakeRes({ code: "invalid_total_payments", message: "Totales no coinciden" }, 400),
    );
    const err = await submitCreditNote(cnPayload, "t", "PARTNER1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SiigoApiError);
    expect((err as SiigoApiError).code).toBe("invalid_total_payments");
  });

  it("maps 429/503 without a Siigo error body to fallback codes", async () => {
    fetchMock.mockResolvedValueOnce(fakeRes({}, 429));
    await expect(submitCreditNote(cnPayload, "t", "PARTNER1")).rejects.toMatchObject({ code: "requests_limit" });
    fetchMock.mockResolvedValueOnce(fakeRes({}, 503));
    await expect(submitCreditNote(cnPayload, "t", "PARTNER1")).rejects.toMatchObject({ code: "service_unavailable" });
  });

  it("wraps network failures as service_unavailable", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(submitCreditNote(cnPayload, "t", "PARTNER1")).rejects.toMatchObject({ name: "SiigoApiError", code: "service_unavailable" });
  });

  it("validates the payload with Zod before any network call", async () => {
    const bad = {
      ...cnPayload,
      payments: [{ ...cnPayload.payments[0], value: cnPayload.payments[0].value + 1 }],
    };
    await expect(submitCreditNote(bad, "t", "PARTNER1")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a negative item price, the exact C-8 defect (values must be positive)", async () => {
    const bad = {
      ...cnPayload,
      items: [{ ...cnPayload.items[0], taxed_price: -(cnPayload.items[0].taxed_price ?? 1) }],
    };
    await expect(submitCreditNote(bad, "t", "PARTNER1")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("defaults cufe/status when Siigo returns no populated stamp — never throws, mirrors invoices' Draft handling", async () => {
    fetchMock.mockResolvedValue(fakeRes({ id: "NC-1" }, 200));
    const res = await submitCreditNote(cnPayload, "t", "PARTNER1");
    expect(res.cufe).toBe("");
    expect(res.status).toBe("Draft");
  });

  it("throws when the success body is missing even the credit-note id", async () => {
    fetchMock.mockResolvedValue(fakeRes({ status: "Accepted" }, 200));
    await expect(submitCreditNote(cnPayload, "t", "PARTNER1")).rejects.toThrow();
  });

  it("task 1.6 — honors a caller-supplied timeoutMs: a hung POST becomes a status-less request_timeout", async () => {
    fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const err = await submitCreditNote(cnPayload, "t", "PARTNER1", "NCTIMEOUT1", 20).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: "SiigoApiError", code: "request_timeout" });
    expect((err as SiigoApiError).status).toBeUndefined();
  });

  it("task 1.6 — a timeout while reading a 2xx body is a status-less request_timeout (the credit note was created)", async () => {
    fetchMock.mockResolvedValue({
      ok: true, status: 200,
      json: async () => { throw new DOMException("timed out", "TimeoutError"); },
    } as unknown as Response);
    const err = await submitCreditNote(cnPayload, "t", "PARTNER1", "NCTIMEOUT2", 1_000).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SiigoResponseUnreadableError);
    expect(err).toMatchObject({ code: "request_timeout" });
    expect((err as SiigoApiError).status).toBeUndefined();
  });

  it("F-03 — a 2xx credit-note body without its id is created-but-unreadable, not a raw ZodError", async () => {
    fetchMock.mockResolvedValue(fakeRes({ status: "Accepted" }, 201));
    const err = await submitCreditNote(cnPayload, "t", "PARTNER1", "NCSHAPE1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SiigoResponseUnreadableError);
    expect(err).toMatchObject({ code: "response_unreadable", documentId: null });
  });
});

const fileBody = (b64: string) => ({ id: "INV-7751", base64: b64 });
const fileRes = (body: unknown, status = 200): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    arrayBuffer: async () =>
      typeof body === "object" && body !== null && "unexpected" in body
        ? new TextEncoder().encode("raw").buffer
        : new TextEncoder().encode(JSON.stringify(body)).buffer,
  }) as Response;

describe("fetchInvoicePdf / fetchInvoiceXml", () => {
  it("GETs /v1/invoices/{id}/pdf with mandatory headers and decodes base64", async () => {
    fetchMock.mockResolvedValue(fileRes(fileBody(btoa("PDF-DATA"))));
    const blob = await fetchInvoicePdf("INV-7751", "tok-1", "PARTNER1");
    const [url, init] = callAt(0);
    const headers = headersAt(0);
    expect(url).toBe(`${siigoApiBaseUrl()}/v1/invoices/INV-7751/pdf`);
    expect(init.method).toBe("GET");
    expect(headers["Partner-Id"]).toBe("PARTNER1");
    expect(headers.Authorization).toBe("Bearer tok-1");
    expect(blob.type).toBe("application/pdf");
    expect(await blob.text()).toBe("PDF-DATA");
  });

  it("GETs /v1/invoices/{id}/xml and decodes base64 with the XML mime type", async () => {
    fetchMock.mockResolvedValue(fileRes(fileBody(btoa("<Invoice/>"))));
    const blob = await fetchInvoiceXml("INV-7751", "t", "PARTNER1");
    expect(callAt(0)[0]).toBe(`${siigoApiBaseUrl()}/v1/invoices/INV-7751/xml`);
    expect(blob.type).toBe("application/xml");
    expect(await blob.text()).toBe("<Invoice/>");
  });

  it("falls back to the raw binary body when the response is not the base64 shape", async () => {
    fetchMock.mockResolvedValue(fileRes({ unexpected: true }));
    const blob = await fetchInvoicePdf("INV-7751", "t", "PARTNER1");
    expect(await blob.text()).toBe("raw");
  });

  it("throws SiigoApiError with the parsed Siigo error code on 4xx", async () => {
    fetchMock.mockResolvedValue(
      fileRes({ code: "parameter_required", message: "id requerido" }, 400),
    );
    const err = await fetchInvoicePdf("INV-7751", "t", "PARTNER1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SiigoApiError);
    expect((err as SiigoApiError).code).toBe("parameter_required");
  });

  it("wraps network failures as service_unavailable", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(fetchInvoiceXml("INV-7751", "t", "PARTNER1")).rejects.toMatchObject({ name: "SiigoApiError", code: "service_unavailable" });
  });

  it("percent-encodes the invoice id so it cannot retarget the request at another Siigo resource", async () => {
    fetchMock.mockResolvedValue(fileRes(fileBody(btoa("PDF-DATA"))));
    await fetchInvoicePdf("../../users?x=1", "t", "PARTNER1");
    const url = callAt(0)[0] as string;
    expect(url).toBe(`${siigoApiBaseUrl()}/v1/invoices/..%2F..%2Fusers%3Fx%3D1/pdf`);
    expect(url).not.toContain("/users?");
  });

  it("leaves a well-formed id untouched (encoding is a no-op for the expected character class)", async () => {
    fetchMock.mockResolvedValue(fileRes(fileBody(btoa("PDF-DATA"))));
    await fetchInvoicePdf("5bb7d6d6-9c74-4b5f-9d0e-7f9c1a2b3c4d", "t", "PARTNER1");
    expect(callAt(0)[0]).toBe(`${siigoApiBaseUrl()}/v1/invoices/5bb7d6d6-9c74-4b5f-9d0e-7f9c1a2b3c4d/pdf`);
  });

  // AbortSignal.timeout ignores vitest's fake clock, so these use a real 20 ms budget.
  it("H-7 — a request that never answers becomes request_timeout", async () => {
    fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    await expect(fetchDocumentFile("INV-7751", "invoice", "pdf", "t", "PARTNER1", 20))
      .rejects.toMatchObject({ name: "SiigoApiError", code: "request_timeout" });
  });

  it("a body that never ends becomes request_timeout", async () => {
    fetchMock.mockImplementation((_url: string, init: RequestInit) => Promise.resolve({
      ok: true, status: 200,
      arrayBuffer: () => new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")));
      }),
    } as unknown as Response));
    await expect(fetchDocumentFile("INV-7751", "invoice", "pdf", "t", "PARTNER1", 20))
      .rejects.toMatchObject({ name: "SiigoApiError", code: "request_timeout" });
  });
});

describe("fetchDocumentFile — endpoint by document kind", () => {
  it.each(["credit_note", "partial_credit_note"] as const)("%s PDF ⇒ /v1/credit-notes/{id}/pdf", async (kind) => {
    fetchMock.mockResolvedValue(fileRes(fileBody(btoa("PDF-DATA"))));
    const blob = await fetchDocumentFile("NC-1", kind, "pdf", "t", "PARTNER1");
    expect(callAt(0)[0]).toBe(`${siigoApiBaseUrl()}/v1/credit-notes/NC-1/pdf`);
    expect(await blob.text()).toBe("PDF-DATA");
  });

  it("invoice XML ⇒ /v1/invoices/{id}/xml", async () => {
    fetchMock.mockResolvedValue(fileRes(fileBody(btoa("<Invoice/>"))));
    await fetchDocumentFile("INV-1", "invoice", "xml", "t", "PARTNER1");
    expect(callAt(0)[0]).toBe(`${siigoApiBaseUrl()}/v1/invoices/INV-1/xml`);
  });

  it.each(["credit_note", "partial_credit_note"] as const)("%s XML ⇒ credit_note_xml_unavailable with 0 fetch calls", async (kind) => {
    await expect(fetchDocumentFile("NC-1", kind, "xml", "t", "PARTNER1"))
      .rejects.toMatchObject({ name: "SiigoApiError", code: "credit_note_xml_unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

/** Task 12.4 — the server-built mirror: net `price` + tax ids, IVA added by Siigo. */
describe("submitMirroredCreditNote", () => {
  const mirror = {
    document: { id: 3001 }, date: "2026-10-03", invoice: "INV-7751", reason: 2, observations: "Motivo: Otro",
    items: [{ code: "SRV-001", description: "Consulta", quantity: 1, price: 100000, taxes: [{ id: 13156 }] }],
    payments: [{ id: 5636, value: 119000 }],
    stamp: { send: true }, mail: { send: true },
  };

  it("POSTs a net-price + tax-id line whose payments include the IVA", async () => {
    fetchMock.mockResolvedValue(fakeRes(cnOkBody));
    await submitMirroredCreditNote(mirror, "tok-9", "PARTNER1");
    expect(callAt(0)[0]).toBe(`${siigoApiBaseUrl()}/v1/credit-notes`);
    expect(JSON.parse(String(callAt(0)[1].body)).items[0]).toEqual(mirror.items[0]);
  });

  it("the same payload is refused by the client-payload contract (submitCreditNote) before any network call", async () => {
    await expect(submitCreditNote(mirror, "tok-9", "PARTNER1")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still enforces the field contract (negative price) before any network call", async () => {
    await expect(submitMirroredCreditNote({ ...mirror, items: [{ ...mirror.items[0], price: -1 }] }, "t", "PARTNER1")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("toSiigoError retryAfter", () => {
  const resWith = (body: unknown, retryAfter?: string): Response =>
    ({
      ok: false,
      status: 429,
      json: async () => body,
      headers: new Headers(retryAfter ? { "Retry-After": retryAfter } : {}),
    }) as Response;

  it("keeps the raw Retry-After on the error", async () => {
    const err = await toSiigoError(resWith({ code: "requests_limit", message: "slow down" }, "3"));
    expect(err.retryAfter).toBe("3");
    expect(err.code).toBe("requests_limit");
  });
  it("keeps it for non-JSON bodies and leaves it undefined when absent", async () => {
    const bad = { ok: false, status: 429, json: async () => { throw new Error("x"); }, headers: new Headers({ "Retry-After": "abc" }) } as unknown as Response;
    expect((await toSiigoError(bad)).retryAfter).toBe("abc");
    expect((await toSiigoError(resWith({ code: "requests_limit", message: "m" }))).retryAfter).toBeUndefined();
  });
});
