import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveCatalog } from "@/mappers/siigoCatalogSnapshot";
import { loadCatalog, pollCatalog, pollMapping, readProducts } from "./emissionOptionsStorage";
import { parseServerModeRead } from "./serverModeRead";

describe("readProducts (10.10)", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("an unsynced device has an empty catalog, never the mock fixtures", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", { getItem: () => null });
    expect(readProducts()).toEqual([]);
  });

  it("a corrupt cache is empty too", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", { getItem: () => "{not json" });
    expect(readProducts()).toEqual([]);
  });

  it("the synced catalog is returned as stored", () => {
    const products = [{ id: "P1", code: "C1", name: "Consulta" }];
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify(products) });
    expect(readProducts()).toEqual(products);
  });

  it("server-side render reads no catalog", () => {
    expect(readProducts()).toEqual([]);
  });
});

describe("Siigo catalog from the server (C-12)", () => {
  const PRODUCT = { id: "P", code: "C1", name: "Consulta" };
  const server = (version: number, products = [PRODUCT]) => ({
    version, syncedAt: "2026-10-21T10:00:00.000Z", products, paymentTypes: [], documentTypes: [], sellers: [],
  });

  /** Stubs `localStorage` with a map and `fetch` with the next queued answers (an Error rejects). */
  function stubBrowser(local: Record<string, string>, ...answers: Array<{ status: number; body?: unknown } | Error>) {
    const store = new Map(Object.entries(local));
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    const fetchMock = vi.fn(async () => {
      const next = answers.shift();
      if (!next) throw new Error("unexpected fetch");
      if (next instanceof Error) throw next;
      return new Response(next.body === undefined ? null : JSON.stringify(next.body), { status: next.status });
    });
    vi.stubGlobal("fetch", fetchMock);
    return { store, fetchMock };
  }

  afterEach(() => { vi.unstubAllGlobals(); });

  it("loads the server catalog and refreshes the local copy with it", async () => {
    const { store } = stubBrowser({ "fact_vet.siigoProducts": JSON.stringify([{ id: "OLD", code: "OLD", name: "Viejo" }]) }, { status: 200, body: server(3) });
    const load = await loadCatalog();
    expect(load).toMatchObject({ source: "server", version: 3, warning: null });
    expect(load.products).toEqual([PRODUCT]);
    expect(JSON.parse(store.get("fact_vet.siigoProducts")!)).toEqual([PRODUCT]);
  });

  it("does not rewrite an unchanged local copy (same server version)", async () => {
    const { store } = stubBrowser({ "fact_vet.siigoCatalogVersion": "3", "fact_vet.siigoProducts": "SENTINEL" }, { status: 200, body: server(3) });
    expect(await loadCatalog()).toMatchObject({ source: "server", version: 3 });
    expect(store.get("fact_vet.siigoProducts")).toBe("SENTINEL");
    const { store: after } = stubBrowser({ "fact_vet.siigoCatalogVersion": "2", "fact_vet.siigoProducts": "SENTINEL" }, { status: 200, body: server(3) });
    await loadCatalog();
    expect(after.get("fact_vet.siigoCatalogVersion")).toBe("3");
    expect(JSON.parse(after.get("fact_vet.siigoProducts")!)).toEqual([PRODUCT]);
  });

  it("server down: uses the local copy, flagged, and does not rewrite it", async () => {
    const local = [{ id: "L", code: "L1", name: "Local" }];
    const { store } = stubBrowser({ "fact_vet.siigoProducts": JSON.stringify(local) }, { status: 503, body: { error: {} } });
    const load = await loadCatalog();
    expect(load).toMatchObject({ source: "local_fallback", warning: "server_unreachable", version: null });
    expect(load.products).toEqual(local);
    expect(JSON.parse(store.get("fact_vet.siigoProducts")!)).toEqual(local);
  });

  it("network failure and a body that is not a catalog both count as «server down»", async () => {
    stubBrowser({}, new TypeError("offline"));
    expect(await loadCatalog()).toMatchObject({ source: "none" , warning: "server_unreachable" });
    stubBrowser({}, { status: 200, body: { products: "nope" } });
    expect(await loadCatalog()).toMatchObject({ source: "none"  });
  });

  it("never synced on the server and nothing local: empty, cannot emit", async () => {
    stubBrowser({}, { status: 200, body: server(0, []) });
    expect(await loadCatalog()).toMatchObject({ source: "none", warning: "never_synced" , products: [] });
  });

  it("server never synced but this PC has a copy: uses it, flagged", async () => {
    stubBrowser({ "fact_vet.siigoProducts": JSON.stringify([PRODUCT]) }, { status: 200, body: server(0, []) });
    expect(await loadCatalog()).toMatchObject({ source: "local_fallback", warning: "never_synced" });
  });

  describe("pollCatalog", () => {
    const current = { ...resolveCatalog(server(3), { products: [], paymentTypes: [], documentTypes: [], sellers: [] }) };

    it("adopts a newer server version", async () => {
      const edited = { ...PRODUCT, name: "Editado" };
      stubBrowser({}, { status: 200, body: server(4, [edited]) });
      const next = await pollCatalog(current);
      expect(next).toMatchObject({ source: "server", version: 4 });
      expect(next?.products).toEqual([edited]);
    });

    it("same version: nothing changes", async () => {
      stubBrowser({}, { status: 200, body: server(3) });
      expect(await pollCatalog(current)).toBeNull();
    });

    it("a failed or empty answer never drops a PC from the server catalog", async () => {
      stubBrowser({}, { status: 503 }, new Error("offline"), { status: 200, body: server(9, []) });
      expect(await pollCatalog(current)).toBeNull();
      expect(await pollCatalog(current)).toBeNull();
      expect(await pollCatalog(current)).toBeNull();
    });

    it("a PC running on its local copy moves to the server catalog as soon as it answers", async () => {
      const onLocal = resolveCatalog(null, { products: [{ id: "L", code: "L1", name: "Local" }], paymentTypes: [], documentTypes: [], sellers: [] });
      stubBrowser({}, { status: 200, body: server(3) });
      expect(await pollCatalog(onLocal)).toMatchObject({ source: "server", version: 3 });
    });
  });

  describe("pollMapping", () => {
    const mapping = (version: number) => ({
      items: [], payments: [], version, updatedAt: "2026-10-21T10:00:00.000Z",
      documentTypeId: null, creditNoteDocumentTypeId: null, sellerId: null, defaultCity: null, defaultFiscalResponsibility: null,
    });

    it("returns the server mapping only when its version differs", async () => {
      stubBrowser({}, { status: 200, body: mapping(8) }, { status: 200, body: mapping(7) }, { status: 503, body: mapping(0) });
      expect(await pollMapping({ version: 7 })).toMatchObject({ version: 8 });
      expect(await pollMapping({ version: 7 })).toBeNull();
      expect(await pollMapping({ version: 7 })).toBeNull();
    });
  });
});

describe("parseServerModeRead (CE5)", () => {
  it("la bandera solo es verdadera con el booleano true", () => {
    expect(parseServerModeRead({ mode: "production", customerIdOnly: true })).toEqual({ mode: "production", customerIdOnly: true });
    for (const v of [false, undefined, "true", 1, null]) expect(parseServerModeRead({ mode: "sandbox", customerIdOnly: v }).customerIdOnly).toBe(false);
  });
  it("un modo inválido sigue fallando (no se inventa uno)", () => {
    expect(() => parseServerModeRead({ mode: "x", customerIdOnly: true })).toThrow();
  });
});
