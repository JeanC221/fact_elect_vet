import { afterEach, describe, expect, it, vi } from "vitest";
import { readProducts } from "./emissionOptionsStorage";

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
