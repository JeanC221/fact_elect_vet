import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { POST } from "./route";

vi.mock("@/services/siigoAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoAuth")>("@/services/siigoAuth");
  return { ...actual, getSiigoAccessToken: vi.fn() };
});

vi.mock("@/services/siigoCatalogs", () => ({
  fetchPaymentTypes: vi.fn(),
  fetchProducts: vi.fn(),
  fetchAllDocumentTypes: vi.fn(),
  fetchSellers: vi.fn(),
}));

vi.mock("@/services/siigoCatalogStore", () => ({ writeCatalog: vi.fn() }));

import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import { writeCatalog } from "@/services/siigoCatalogStore";
import { fetchPaymentTypes, fetchProducts, fetchAllDocumentTypes, fetchSellers } from "@/services/siigoCatalogs";
import { SiigoApiError } from "@/services/siigoApi";

import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  EMPLOYEE_SESSION,
  issueSessionCookie,
  requestWithCookie,
  FIXTURE_STAFF_IDS,
} from "@/test/sessionRequest";

/**
 * D0 added a session guard to every route handler, so these tests now send a
 * genuinely signed cookie. An admin session is used because it satisfies both
 * `requireSession` and `requireAdmin`; the role boundary itself is covered by
 * `proxy.test.ts` and, for the emission-mode asymmetry, by the dedicated
 * employee cases in `src/app/api/emission-mode/route.test.ts`.
 */
let sessionCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  sessionCookie = await issueSessionCookie(ADMIN_SESSION);
});

/** Authenticated request builder — same signature as the plain `new Request`. */
function authed(url: string, init: RequestInit = {}) {
  return requestWithCookie(url, sessionCookie, init);
}

const validCreds = {
  partnerId: "VETPARTNER01", username: "api-user@vet.com", accessKey: "secret-access-key",
};

const ONE_PRODUCT = { id: "P1", code: "SRV-1", name: "Consulta" };

describe("POST /api/catalogs/sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: "tok", partnerId: "VETPARTNER01" });
    vi.mocked(fetchAllDocumentTypes).mockResolvedValue([]);
    vi.mocked(fetchSellers).mockResolvedValue([]);
    // The store echoes what it was asked to keep, plus the version/date it would assign.
    vi.mocked(writeCatalog).mockImplementation(async (catalog) => ({ ...catalog, version: 7, syncedAt: "2026-10-21T15:00:00.000Z" }));
  });

  it("saves the catalog slimmed to the fields the app reads and returns what was saved, with its version", async () => {
    const pts = [{ id: 10948, name: "Efectivo", type: "cash", active: true, due_date: false }];
    const prods = [{
      id: "PROD-001", code: "SERV-CG-01", name: "Consulta", tax_classification: "Taxed", active: true,
      taxes: [{ id: 18, name: "IVA 19%", type: "IVA", percentage: 19 }],
      account_group: { id: 1, name: "Servicios" }, stock_control: false, warehouses: [{ id: 1, name: "Bodega", quantity: 3 }],
      prices: [{ currency_code: "COP", price_list: [{ position: 1, name: "Precio 1", value: 50000 }] }],
    }];
    const docTypes = [{ id: 2372, code: "1", name: "Factura de venta", type: "FV", active: true, description: "texto largo" }];
    const sellers = [{ id: 916, first_name: "Pruebas Api", last_name: "Api", active: true, email: "a@b.co", identification: "123", username: "u" }];
    vi.mocked(fetchPaymentTypes).mockResolvedValue(pts as never);
    vi.mocked(fetchProducts).mockResolvedValue(prods as never);
    vi.mocked(fetchAllDocumentTypes).mockResolvedValue(docTypes as never);
    vi.mocked(fetchSellers).mockResolvedValue(sellers as never);
    const req = authed("http://localhost/api/catalogs/sync", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validCreds),
    });
    const res = await POST(req);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.version).toBe(7);
    expect(json.paymentTypes).toEqual(pts);
    expect(json.products).toEqual([{
      id: "PROD-001", code: "SERV-CG-01", name: "Consulta", tax_classification: "Taxed", active: true,
      taxes: [{ id: 18, percentage: 19 }],
      prices: [{ price_list: [{ value: 50000 }] }],
    }]);
    expect(json.documentTypes).toEqual([{ id: 2372, code: "1", name: "Factura de venta", type: "FV", active: true }]);
    expect(json.sellers).toEqual([{ id: 916, first_name: "Pruebas Api", last_name: "Api", active: true }]);
    // What is persisted is exactly what is returned (minus the version/date the store assigns), and it is saved by the admin's id.
    const [saved, by] = vi.mocked(writeCatalog).mock.calls[0];
    expect({ ...saved, version: 7, syncedAt: "2026-10-21T15:00:00.000Z" }).toEqual(json);
    expect(by).toBe(FIXTURE_STAFF_IDS.admin);
  });

  it("answers 503 catalog_not_saved — not a success — when the catalog cannot be saved on the server", async () => {
    vi.mocked(fetchPaymentTypes).mockResolvedValue([]);
    vi.mocked(fetchProducts).mockResolvedValue([ONE_PRODUCT]);
    vi.mocked(writeCatalog).mockRejectedValue(new Error("db down"));
    const req = authed("http://localhost/api/catalogs/sync", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    });
    const res = await POST(req);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("catalog_not_saved");
  });

  it("is admin-only: an employee session gets 403 and Siigo is never read nor the catalog replaced", async () => {
    const employee = await issueSessionCookie(EMPLOYEE_SESSION);
    const res = await POST(requestWithCookie("http://localhost/api/catalogs/sync", employee, { method: "POST", body: "{}" }));
    expect(res.status).toBe(403);
    expect(getSiigoAccessToken).not.toHaveBeenCalled();
    expect(writeCatalog).not.toHaveBeenCalled();
  });

  it("refuses a sync with no products: 502 empty_catalog and the saved catalog is left alone", async () => {
    vi.mocked(fetchPaymentTypes).mockResolvedValue([]);
    vi.mocked(fetchProducts).mockResolvedValue([]);
    const res = await POST(authed("http://localhost/api/catalogs/sync", { method: "POST", body: "{}" }));
    expect(res.status).toBe(502);
    expect((await res.json()).error.code).toBe("empty_catalog");
    expect(writeCatalog).not.toHaveBeenCalled();
  });

  it("saves nothing when Siigo fails", async () => {
    vi.mocked(fetchPaymentTypes).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure", 503));
    vi.mocked(fetchProducts).mockResolvedValue([]);
    const req = authed("http://localhost/api/catalogs/sync", { method: "POST", body: "{}" });
    expect((await POST(req)).status).toBe(503);
    expect(writeCatalog).not.toHaveBeenCalled();
  });

  it("returns 502 on SiigoAuthError", async () => {
    vi.mocked(getSiigoAccessToken).mockRejectedValue(new SiigoAuthError("auth_failed", "Credenciales invalidas"));
    const req = authed("http://localhost/api/catalogs/sync", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validCreds),
    });
    const res = await POST(req);
    expect(res.status).toBe(502);
  });

  it("returns 502 on SiigoApiError from catalog fetch", async () => {
    vi.mocked(fetchPaymentTypes).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure", 503));
    vi.mocked(fetchProducts).mockResolvedValue([]);
    const req = authed("http://localhost/api/catalogs/sync", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validCreds),
    });
    const res = await POST(req);
    expect(res.status).toBe(503);
  });

  it("falls back to server env vars when the body is empty (no browser-stored credentials)", async () => {
    vi.mocked(fetchPaymentTypes).mockResolvedValue([]);
    vi.mocked(fetchProducts).mockResolvedValue([ONE_PRODUCT]);
    const req = authed("http://localhost/api/catalogs/sync", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(getSiigoAccessToken).toHaveBeenCalledWith(undefined);
  });

  it("falls back to server env vars when the request has no body at all", async () => {
    vi.mocked(fetchPaymentTypes).mockResolvedValue([]);
    vi.mocked(fetchProducts).mockResolvedValue([ONE_PRODUCT]);
    const req = authed("http://localhost/api/catalogs/sync", { method: "POST" });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(getSiigoAccessToken).toHaveBeenCalledWith(undefined);
  });

  it("returns 400 for Zod-invalid credentials", async () => {
    const bad = { ...validCreds, username: "" };
    const req = authed("http://localhost/api/catalogs/sync", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bad),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  /**
   * The route's own response schema used to be `z.array(z.any())` — it looked
   * like validation and validated nothing. These two tests fail if it ever
   * reverts to that, and pin the status code: a malformed catalogue is Siigo's
   * problem (502), never the caller's (400).
   */
  it("returns 502 invalid_payload — not 400 — when a product from Siigo fails the real schema", async () => {
    vi.mocked(fetchPaymentTypes).mockResolvedValue([]);
    // `code` is required and non-empty; a bare object must not pass the route schema.
    vi.mocked(fetchProducts).mockResolvedValue([
      { id: "PROD-001", name: "Consulta" } as unknown as Awaited<ReturnType<typeof fetchProducts>>[number],
    ]);
    const req = authed("http://localhost/api/catalogs/sync", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validCreds),
    });
    const res = await POST(req);
    const json = await res.json();
    expect(res.status).toBe(502);
    expect(json.error.code).toBe("invalid_payload");
  });

  it("returns 502 invalid_payload when a payment type from Siigo fails the real schema", async () => {
    vi.mocked(fetchProducts).mockResolvedValue([]);
    vi.mocked(fetchPaymentTypes).mockResolvedValue([
      { id: -1, name: "", type: "" } as unknown as Awaited<ReturnType<typeof fetchPaymentTypes>>[number],
    ]);
    const req = authed("http://localhost/api/catalogs/sync", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validCreds),
    });
    const res = await POST(req);
    const json = await res.json();
    expect(res.status).toBe(502);
    expect(json.error.code).toBe("invalid_payload");
  });
});