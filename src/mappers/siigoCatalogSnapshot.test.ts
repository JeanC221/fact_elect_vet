import { describe, expect, it } from "vitest";
import { gzipSync } from "node:zlib";
import {
  siigoDocumentTypeCatalogEntrySchema,
  siigoPaymentTypeSchema,
  siigoProductSchema,
  siigoSellerSchema,
} from "@/schemas/siigo";
import {
  CATALOG_MISSING_MESSAGE,
  catalogEtag,
  etagMatches,
  resolveCatalog,
  serverCatalogSchema,
  slimCatalog,
  type ServerCatalog,
  type SiigoCatalog,
} from "./siigoCatalogSnapshot";

/** A product as `GET /v1/products` sends it (shape from docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md §5.2). */
function rawProduct(n: number): Record<string, unknown> {
  return {
    id: `0f3c9b7e-0000-4000-8000-${String(n).padStart(12, "0")}`,
    code: `SRV-${String(n).padStart(5, "0")}`,
    name: `Servicio veterinario número ${n} con nombre largo de ejemplo`,
    account_group: { id: 4521, name: "Servicios" },
    type: "Service",
    stock_control: false,
    active: true,
    tax_classification: "Taxed",
    tax_included: false,
    tax_consumption_value: 0,
    taxes: [{ id: 18, name: "IVA 19%", type: "IVA", percentage: 19 }],
    prices: [{ currency_code: "COP", price_list: [{ position: 1, name: "Precio de venta", value: 45000 + n }] }],
    unit: { code: "94", name: "unidad" },
    unit_label: "unidad",
    reference: `REF-${n}`,
    description: `Descripción comercial del servicio ${n}, texto que la app nunca lee.`,
    additional_fields: { barcode: "", brand: "", tariff: "", model: "" },
    available_quantity: 0,
    warehouses: [{ id: 1, name: "Principal", quantity: 0 }],
    metadata: { created: "2025-01-01T10:00:00Z", last_updated: "2026-10-01T10:00:00Z" },
  };
}

function rawCatalog(products: number): SiigoCatalog {
  return {
    products: Array.from({ length: products }, (_, i) => rawProduct(i + 1)) as never,
    paymentTypes: [{ id: 10948, name: "Efectivo", type: "cash", active: true, due_date: false }],
    documentTypes: [{ id: 26562, code: "FV-1", name: "Factura de venta", description: "x".repeat(80), type: "FV", active: true }],
    sellers: [{ id: 10929, username: "u@vet.co", first_name: "Ana", last_name: "Gómez", email: "ana@vet.co", identification: "1020", active: true }],
  };
}

describe("slimCatalog (C-12)", () => {
  const slim = slimCatalog(rawCatalog(1));

  it("keeps every field the app reads from a product", () => {
    expect(slim.products[0]).toEqual({
      id: "0f3c9b7e-0000-4000-8000-000000000001",
      code: "SRV-00001",
      name: "Servicio veterinario número 1 con nombre largo de ejemplo",
      tax_classification: "Taxed",
      taxes: [{ id: 18, percentage: 19 }],
      unit: { code: "94", name: "unidad" },
      active: true,
      prices: [{ price_list: [{ value: 45001 }] }],
    });
  });

  it("drops what nobody reads, and the sellers' personal data", () => {
    const json = JSON.stringify(slim);
    for (const gone of ["account_group", "warehouses", "metadata", "IVA 19%", "COP", "description", "stock_control", "ana@vet.co", "1020", "u@vet.co"]) {
      expect(json).not.toContain(gone);
    }
    expect(slim.sellers).toEqual([{ id: 10929, first_name: "Ana", last_name: "Gómez", active: true }]);
    expect(slim.documentTypes).toEqual([{ id: 26562, code: "FV-1", name: "Factura de venta", type: "FV", active: true }]);
    expect(slim.paymentTypes).toEqual([{ id: 10948, name: "Efectivo", type: "cash", active: true, due_date: false }]);
  });

  it("the slimmed objects still satisfy the schemas every consumer parses with", () => {
    expect(() => serverCatalogSchema.parse({ version: 1, syncedAt: null, ...slim })).not.toThrow();
    for (const p of slim.products) siigoProductSchema.parse(p);
    for (const t of slim.paymentTypes) siigoPaymentTypeSchema.parse(t);
    for (const d of slim.documentTypes) siigoDocumentTypeCatalogEntrySchema.parse(d);
    for (const s of slim.sellers) siigoSellerSchema.parse(s);
  });

  // The gift-line tax base refuses «no price» and «more than one price»: the SHAPE must survive, not just the values.
  it("keeps the shape of `prices` that the gift-line guard counts", () => {
    const base = { id: "P", code: "C", name: "N" };
    const raw: SiigoCatalog = {
      ...rawCatalog(0),
      products: [
        { ...base, id: "none" },
        { ...base, id: "no-list", prices: [{ currency_code: "COP" }] },
        { ...base, id: "two-entries", prices: [{ price_list: [{ value: 1 }] }, { price_list: [{ value: 2 }] }] },
        { ...base, id: "two-lists", prices: [{ price_list: [{ position: 1, value: 1 }, { position: 2, value: 2 }] }] },
      ] as never,
    };
    const [none, noList, twoEntries, twoLists] = slimCatalog(raw).products;
    expect(none.prices).toBeUndefined();
    expect(noList.prices).toHaveLength(1);
    expect(noList.prices?.[0].price_list).toBeUndefined();
    expect(twoEntries.prices).toHaveLength(2);
    expect(twoLists.prices?.[0].price_list).toEqual([{ value: 1 }, { value: 2 }]);
  });

  it("a product without taxes / unit / active stays without them (absence is not evidence of anything)", () => {
    const [p] = slimCatalog({ ...rawCatalog(0), products: [{ id: "P", code: "C", name: "N" }] as never }).products;
    expect(JSON.parse(JSON.stringify(p))).toEqual({ id: "P", code: "C", name: "N" });
  });

  // Measurement requested in C-12 (≈ 2,000 products). Synthetic rows built from the documented Siigo shape —
  // the real byte count comes from V5 of docs/sql/SQL_C12_catalogo_siigo.sql after the first production sync.
  it("2,000 products: the saved snapshot is a fraction of what Siigo sends", () => {
    const raw = rawCatalog(2000);
    const rawBytes = Buffer.byteLength(JSON.stringify(raw));
    const slimBytes = Buffer.byteLength(JSON.stringify(slimCatalog(raw)));
    const gzipBytes = gzipSync(JSON.stringify(slimCatalog(raw))).length;
    console.info(`[C-12 tamaño] 2000 productos sintéticos: Siigo ${rawBytes} B · guardado ${slimBytes} B · guardado+gzip ${gzipBytes} B`);
    expect(slimBytes).toBeLessThan(rawBytes / 2);
  });
});

describe("etag (C-12)", () => {
  it("is derived from the version only", () => {
    expect(catalogEtag(3)).toBe('"catalog-v3"');
  });
  it.each([
    ['"catalog-v3"', 3, true],
    ['W/"catalog-v3"', 3, true],
    ['"catalog-v2", "catalog-v3"', 3, true],
    ["*", 3, true],
    ['"catalog-v2"', 3, false],
    ["", 3, false],
    [null, 3, false],
  ])("If-None-Match %s vs version %i -> %s", (header, version, expected) => {
    expect(etagMatches(header, version)).toBe(expected);
  });
});

describe("resolveCatalog (C-12)", () => {
  const product = { id: "P", code: "C", name: "N" };
  const withProducts = (marker: string): SiigoCatalog => ({
    products: [{ ...product, id: marker }], paymentTypes: [], documentTypes: [], sellers: [],
  });
  const empty: SiigoCatalog = { products: [], paymentTypes: [], documentTypes: [], sellers: [] };
  const server = (marker: string, version = 4): ServerCatalog => ({ ...withProducts(marker), version, syncedAt: "2026-10-21T10:00:00.000Z" });

  it("the server's catalog wins over a different local copy, and is never mixed with it", () => {
    const r = resolveCatalog(server("srv"), withProducts("local"));
    expect(r).toMatchObject({ source: "server", version: 4, warning: null });
    expect(r.products.map((p) => p.id)).toEqual(["srv"]);
  });

  it("server failed + local copy: local, flagged", () => {
    const r = resolveCatalog(null, withProducts("local"));
    expect(r).toMatchObject({ source: "local_fallback", warning: "server_unreachable" });
    expect(r.products.map((p) => p.id)).toEqual(["local"]);
  });

  it("server never synced + local copy: local, flagged differently", () => {
    const r = resolveCatalog({ ...server("x", 0), products: [] }, withProducts("local"));
    expect(r).toMatchObject({ source: "local_fallback", warning: "never_synced" });
  });

  it("server failed + nothing local: empty and cannot emit", () => {
    expect(resolveCatalog(null, empty)).toMatchObject({ source: "none", warning: "server_unreachable" , products: [] });
  });

  it("server never synced + nothing local: empty and cannot emit", () => {
    expect(resolveCatalog({ ...server("x", 0), products: [] }, empty)).toMatchObject({ source: "none", warning: "never_synced"  });
  });

  it("has a Spanish message for the blocked state", () => {
    expect(CATALOG_MISSING_MESSAGE).toMatch(/Sincronizar catálogos/);
  });
});
