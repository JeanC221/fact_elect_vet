import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

vi.mock("@/services/siigoCatalogStore", () => ({ readCatalog: vi.fn(), readCatalogVersion: vi.fn() }));

import { readCatalog, readCatalogVersion } from "@/services/siigoCatalogStore";
import { TEST_JWT_SECRET, ADMIN_SESSION, EMPLOYEE_SESSION, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

const CATALOG = {
  version: 5,
  syncedAt: "2026-10-21T15:00:00.000Z",
  products: [{ id: "P1", code: "SRV-1", name: "Consulta", tax_classification: "Taxed", taxes: [{ id: 18 }] }],
  paymentTypes: [{ id: 10948, name: "Efectivo", type: "cash", active: true }],
  documentTypes: [{ id: 26562, code: "FV-1", name: "Factura de venta", type: "FV", active: true }],
  sellers: [{ id: 10929, first_name: "Ana", last_name: "Gómez", active: true }],
};

let adminCookie: string;
let employeeCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  adminCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

const get = (cookie: string, headers: Record<string, string> = {}) =>
  GET(requestWithCookie("http://localhost/api/catalogs", cookie, { headers }) as NextRequest);

describe("GET /api/catalogs (C-12)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(readCatalogVersion).mockResolvedValue(5);
    vi.mocked(readCatalog).mockResolvedValue(CATALOG as never);
  });

  it("any session reads it — reception included — with an ETag and a revalidate-every-time cache policy", async () => {
    for (const cookie of [employeeCookie, adminCookie]) {
      const res = await get(cookie);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(CATALOG);
      expect(res.headers.get("etag")).toBe('"catalog-v5"');
      expect(res.headers.get("cache-control")).toBe("private, no-cache");
    }
  });

  it("answers 304 without reading the catalog when the client already has this version", async () => {
    const res = await get(employeeCookie, { "If-None-Match": '"catalog-v5"' });
    expect(res.status).toBe(304);
    expect(res.headers.get("etag")).toBe('"catalog-v5"');
    expect(await res.text()).toBe("");
    expect(readCatalog).not.toHaveBeenCalled();
  });

  it("sends the full body when the client's version is old", async () => {
    const res = await get(employeeCookie, { "If-None-Match": '"catalog-v4"' });
    expect(res.status).toBe(200);
    expect(readCatalog).toHaveBeenCalledTimes(1);
  });

  it("names the version actually read in the ETag, even if a sync landed after the cheap check", async () => {
    vi.mocked(readCatalog).mockResolvedValue({ ...CATALOG, version: 6 } as never);
    const res = await get(employeeCookie, { "If-None-Match": '"catalog-v4"' });
    expect(res.headers.get("etag")).toBe('"catalog-v6"');
  });

  it("is 401 without a session and never touches the store", async () => {
    const res = await GET(new NextRequest("http://localhost/api/catalogs"));
    expect(res.status).toBe(401);
    expect(readCatalogVersion).not.toHaveBeenCalled();
  });

  it.each([
    ["version", () => vi.mocked(readCatalogVersion).mockRejectedValue(new Error("db down"))],
    ["body", () => vi.mocked(readCatalog).mockRejectedValue(new Error("corrupt"))],
  ])("a failed %s read is a 503 with no catalog body (never an empty 200)", async (_name, arrange) => {
    arrange();
    const res = await get(employeeCookie);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error.code).toBe("storage_unavailable");
    expect(body.products).toBeUndefined();
  });
});
