import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SiigoApiError } from "./siigoApi";
import { fetchPaymentTypes, fetchProducts, fetchDocumentTypes, fetchAllDocumentTypes, fetchSellers, CATALOG_MAX_PAGES } from "./siigoCatalogs";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
  process.env.SIIGO_API_BASE_URL = "https://api.siigo.com";
  fetchMock.mockReset();
});

afterEach(() => {
  delete process.env.SIIGO_API_BASE_URL;
});

const fakeRes = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

const callAt = (i: number): [string, RequestInit] =>
  fetchMock.mock.calls[i] as unknown as [string, RequestInit];

describe("fetchPaymentTypes", () => {
  it("GETs /v1/payment-types?document_type=FV with Partner-Id + Authorization headers", async () => {
    fetchMock.mockResolvedValue(fakeRes([{ id: 10948, name: "Efectivo", type: "cash", active: true }]));
    const result = await fetchPaymentTypes("tok-123", "Partner01");
    expect(result).toEqual([{ id: 10948, name: "Efectivo", type: "cash", active: true }]);
    const [url, init] = callAt(0);
    expect(url).toBe("https://api.siigo.com/v1/payment-types?document_type=FV");
    expect(init.method).toBe("GET");
    expect((init.headers as Record<string, string>)["Partner-Id"]).toBe("Partner01");
    expect((init.headers as Record<string, string>)["Authorization"]).toBe("Bearer tok-123");
  });

  it("throws SiigoApiError service_unavailable on network failure", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(fetchPaymentTypes("tok", "pid")).rejects.toMatchObject({ code: "service_unavailable" });
  });

  it("throws SiigoApiError on non-OK response", async () => {
    fetchMock.mockResolvedValue(fakeRes({ code: "unauthorized", message: "Token invalido" }, 401));
    await expect(fetchPaymentTypes("tok", "pid")).rejects.toMatchObject({ code: "unauthorized" });
  });
});

describe("Partner-Id validation", () => {
  it.each(["", "ab", "has-hyphen", "has space"])(
    "rejects Partner-Id %j with invalid_partner_id and makes no request",
    async (partnerId) => {
      await expect(fetchPaymentTypes("tok", partnerId)).rejects.toMatchObject({ code: "invalid_partner_id" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});

describe("fetchProducts", () => {
  it("GETs /v1/products and returns Zod-validated products (unwraps paginated results)", async () => {
    fetchMock.mockResolvedValue(fakeRes({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [
        { id: "PROD-001", code: "SERV-CG-01", name: "Consulta General", price: 50000, tax_classification: "IVA_19" },
      ],
    }));
    const result = await fetchProducts("tok-123", "Partner01");
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("PROD-001");
    const [url] = callAt(0);
    expect(url).toBe("https://api.siigo.com/v1/products?page=1&page_size=100");
  });

  it("drops products deactivated in Siigo (active: false) and keeps those without the field", async () => {
    fetchMock.mockResolvedValue(fakeRes({
      pagination: { page: 1, page_size: 100, total_results: 3 },
      results: [
        { id: "A", code: "15109", name: "Ketamina Inyectable", active: true },
        { id: "B", code: "SMH-55", name: "KETAMINA INYECTABLE", active: false },
        { id: "C", code: "X1", name: "Sin campo active" },
      ],
    }));
    const result = await fetchProducts("tok", "pid");
    expect(result.map((p) => p.id)).toEqual(["A", "C"]);
  });

  it("throws SiigoApiError on malformed product (Zod validation)", async () => {
    fetchMock.mockResolvedValue(fakeRes({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [{ id: "", code: "Y", name: "Z" }],
    }));
    await expect(fetchProducts("tok", "pid")).rejects.toThrow();
  });
});

describe("fetchDocumentTypes", () => {
  it("GETs /v1/document-types?type=FV (flat array — NOT paginated) and returns parsed entries", async () => {
    fetchMock.mockResolvedValue(fakeRes([
      { id: 2372, code: "1", name: "documento de ingreso", description: "Factura de venta", type: "FV", active: true },
      { id: 27860, code: "4", name: "Factura electrónica de venta", description: "Factura Servicio", type: "FV", active: true },
    ]));
    const result = await fetchDocumentTypes("tok-123", "Partner01", "FV");
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(2372);
    const [url] = callAt(0);
    expect(url).toBe("https://api.siigo.com/v1/document-types?type=FV");
  });

  it("GETs /v1/document-types?type=NC for credit notes", async () => {
    fetchMock.mockResolvedValue(fakeRes([
      { id: 2379, code: "3", name: "Nota Crédito pruebas", description: "Nota Crédito pruebas", type: "NC", active: true },
    ]));
    await fetchDocumentTypes("tok", "pid", "NC");
    const [url] = callAt(0);
    expect(url).toBe("https://api.siigo.com/v1/document-types?type=NC");
  });

  it("throws SiigoApiError parameter_required when Siigo rejects a missing type param", async () => {
    fetchMock.mockResolvedValue(fakeRes({ code: "parameter_required", message: "type is required" }, 400));
    await expect(fetchDocumentTypes("tok", "pid", "FV")).rejects.toMatchObject({ code: "parameter_required" });
  });
});

describe("fetchAllDocumentTypes", () => {
  it("combines FV + NC document types into a single array", async () => {
    fetchMock
      .mockResolvedValueOnce(fakeRes([{ id: 2372, code: "1", name: "FV uno", type: "FV", active: true }]))
      .mockResolvedValueOnce(fakeRes([{ id: 2379, code: "3", name: "NC uno", type: "NC", active: true }]));
    const result = await fetchAllDocumentTypes("tok", "pid");
    expect(result).toHaveLength(2);
    expect(result.map((d) => d.type)).toEqual(expect.arrayContaining(["FV", "NC"]));
  });
});

describe("fetchSellers", () => {
  it("GETs /v1/users and returns Zod-validated sellers (unwraps paginated results)", async () => {
    fetchMock.mockResolvedValue(fakeRes({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [
        { id: 916, username: "sandbox@siigoapi.com", first_name: "Pruebas Api", last_name: "Api", email: "sandbox@siigoapi.com", active: true, identification: "901659428" },
      ],
    }));
    const result = await fetchSellers("tok-123", "Partner01");
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(916);
    const [url] = callAt(0);
    expect(url).toBe("https://api.siigo.com/v1/users?page=1&page_size=100");
  });

  it("throws SiigoApiError on malformed seller (Zod validation)", async () => {
    fetchMock.mockResolvedValue(fakeRes({
      pagination: { page: 1, page_size: 25, total_results: 1 },
      results: [{ id: 1, first_name: "", last_name: "X", active: true }],
    }));
    await expect(fetchSellers("tok", "pid")).rejects.toThrow();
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

describe("catalog timeouts (task 1.3)", () => {
  it("a hung catalog GET throws request_timeout", async () => {
    const err = await withHungFetch(() => fetchPaymentTypes("tok", "Pid1"));
    expect(err).toBeInstanceOf(SiigoApiError);
    expect((err as SiigoApiError).code).toBe("request_timeout");
    expect((err as SiigoApiError).status).toBeUndefined();
  });
});

const prod = (n: number) => ({ id: `P${n}`, code: `C${n}`, name: `N${n}`, price: 1, tax_classification: "IVA_19" });
const pageOf = (from: number, count: number, total: number, page: number) => fakeRes({
  pagination: { page, page_size: 100, total_results: total },
  results: Array.from({ length: count }, (_, i) => prod(from + i)),
});

describe("catalog body errors (10.18, B10)", () => {
  it("maps a body timeout to request_timeout", async () => {
    fetchMock.mockResolvedValue({
      ok: true, status: 200,
      json: async () => { throw new DOMException("signal timed out", "TimeoutError"); },
    } as unknown as Response);
    await expect(fetchPaymentTypes("tok", "pid")).rejects.toMatchObject({ code: "request_timeout" });
  });

  it("maps a non-JSON body to invalid_payload", async () => {
    fetchMock.mockResolvedValue({
      ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected token <"); },
    } as unknown as Response);
    const err = await fetchPaymentTypes("tok", "pid").catch((e) => e);
    expect(err).toBeInstanceOf(SiigoApiError);
    expect(err.code).toBe("invalid_payload");
  });

  it("maps a wrong-shaped body to invalid_payload, not a raw ZodError", async () => {
    fetchMock.mockResolvedValue(fakeRes({ unexpected: true }));
    const err = await fetchProducts("tok", "pid").catch((e) => e);
    expect(err).toBeInstanceOf(SiigoApiError);
    expect(err.code).toBe("invalid_payload");
  });
});

describe("catalog pagination (10.18, B11)", () => {
  it("reads 3 pages until total_results", async () => {
    fetchMock
      .mockResolvedValueOnce(pageOf(0, 100, 250, 1))
      .mockResolvedValueOnce(pageOf(100, 100, 250, 2))
      .mockResolvedValueOnce(pageOf(200, 50, 250, 3));
    const result = await fetchProducts("tok", "pid");
    expect(result).toHaveLength(250);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(callAt(2)[0]).toBe("https://api.siigo.com/v1/products?page=3&page_size=100");
  });

  it("reads a catalog above 1,000 records completely (production account, C-10)", async () => {
    for (let page = 1; page <= 15; page++) fetchMock.mockResolvedValueOnce(pageOf((page - 1) * 100, 100, 1500, page));
    const result = await fetchProducts("tok", "pid");
    expect(result).toHaveLength(1500);
    expect(fetchMock).toHaveBeenCalledTimes(15);
  });

  it("fails explicitly (catalog_truncated) when CATALOG_MAX_PAGES pages are not enough", async () => {
    fetchMock.mockImplementation(async () => pageOf(0, 100, 6000, 1));
    await expect(fetchProducts("tok", "pid")).rejects.toMatchObject({ code: "catalog_truncated" });
    expect(fetchMock).toHaveBeenCalledTimes(CATALOG_MAX_PAGES);
    expect(CATALOG_MAX_PAGES).toBe(50);
  });

  it("keeps status and Retry-After of a 429 on a later page", async () => {
    fetchMock
      .mockResolvedValueOnce(pageOf(0, 100, 250, 1))
      .mockResolvedValueOnce({
        ok: false, status: 429, headers: new Headers({ "Retry-After": "3" }),
        json: async () => ({ code: "requests_limit", message: "slow down" }),
      } as unknown as Response);
    await expect(fetchProducts("tok", "pid")).rejects.toMatchObject({ status: 429, retryAfter: "3" });
  });
});
