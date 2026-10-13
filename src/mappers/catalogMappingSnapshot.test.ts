import { describe, it, expect } from "vitest";
import {
  FALLBACK_PROVET_CODE, catalogMappingSchema, fallbackCodeOf, preserveSavedCodes, reconcileMapping, setItemMapping, snapshotMapping,
  type CatalogMapping,
} from "./catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";

// 10.11 (§12.2-D.2): the per-item snapshot the server guard (10.12) reads.

const IVA19: SiigoProduct = { id: "P-19", code: "CONS-01", name: "Consulta", taxes: [{ id: 1001, percentage: 19 }, { id: 2002 }] };
const EXCL: SiigoProduct = { id: "P-EX", code: "VAC-01", name: "Vacuna" };
const products = [IVA19, EXCL];

const NONE = { provetCode: FALLBACK_PROVET_CODE, siigoProductId: null };
const base = (items: CatalogMapping["items"]): CatalogMapping => ({
  items, payments: [], version: 3, updatedAt: "2026-10-01T00:00:00.000Z",
  documentTypeId: null, creditNoteDocumentTypeId: null, sellerId: null,
});

describe("itemMappingSchema — old rows", () => {
  it("parses a pre-T10 row with no snapshot and keeps it absent", () => {
    const old = { ...base([{ provetCode: "10", siigoProductId: "P-19" }]) };
    const parsed = catalogMappingSchema.parse(JSON.parse(JSON.stringify(old)));
    expect(parsed.items[0]).toEqual({ provetCode: "10", siigoProductId: "P-19" });
  });
  it("keeps the snapshot fields through a parse (not stripped as unknown keys)", () => {
    const row = base([{ provetCode: "10", siigoProductId: "P-19", siigoProductCode: "CONS-01", siigoTaxIds: [1001] }]);
    expect(catalogMappingSchema.parse(row).items[0].siigoTaxIds).toEqual([1001]);
  });
});

describe("snapshotMapping — what Guardar writes", () => {
  it("snapshots code and tax ids per mapped item; [] for a product with no taxes", () => {
    const r = snapshotMapping(base([
      { provetCode: "10", siigoProductId: "P-19" },
      { provetCode: "11", siigoProductId: "P-EX" },
    ]), products, "");
    expect(r.items).toEqual([
      { provetCode: "10", siigoProductId: "P-19", siigoProductCode: "CONS-01", siigoTaxIds: [1001, 2002] },
      { provetCode: "11", siigoProductId: "P-EX", siigoProductCode: "VAC-01", siigoTaxIds: [] },
      NONE,
    ]);
    expect(r.version).toBe(3);
  });
  it("drops the snapshot of an unmapped item", () => {
    const r = snapshotMapping(base([{ provetCode: "10", siigoProductId: null, siigoProductCode: "CONS-01", siigoTaxIds: [1001] }]), products, "");
    expect(r.items).toEqual([{ provetCode: "10", siigoProductId: null }, NONE]);
  });
  it("keeps the saved snapshot of an id this device's catalog does not know", () => {
    const saved = { provetCode: "10", siigoProductId: "P-OTHER", siigoProductCode: "X-1", siigoTaxIds: [7] };
    expect(snapshotMapping(base([saved]), products, "").items).toEqual([saved, NONE]);
  });
  it("migrates the fallback code into the reserved entry, resolved against the catalog", () => {
    const r = snapshotMapping(base([]), products, " CONS-01 ");
    expect(r.items).toEqual([{ provetCode: FALLBACK_PROVET_CODE, siigoProductId: "P-19", siigoProductCode: "CONS-01", siigoTaxIds: [1001, 2002] }]);
    expect(fallbackCodeOf(r)).toBe("CONS-01");
    expect(fallbackCodeOf(base([]))).toBeUndefined();
  });
  it("an unresolvable or duplicated fallback code is kept with no id and no taxes", () => {
    const dup = [IVA19, { ...EXCL, code: "CONS-01" }];
    for (const [code, catalog] of [["NOPE", products], ["CONS-01", dup]] as const) {
      const entry = snapshotMapping(base([]), [...catalog], code).items[0];
      expect(entry).toEqual({ provetCode: FALLBACK_PROVET_CODE, siigoProductId: null, siigoProductCode: code });
    }
  });
  it("an unchanged fallback that does not resolve here keeps the saved resolution", () => {
    const saved = { provetCode: FALLBACK_PROVET_CODE, siigoProductId: "P-Z", siigoProductCode: "Z-1", siigoTaxIds: [9] };
    expect(snapshotMapping(base([saved]), products, "Z-1").items).toEqual([saved]);
  });
  it("an empty fallback code is saved as \"none\" (not as absent, so no legacy key revives it); a changed one replaces it", () => {
    const saved = { provetCode: FALLBACK_PROVET_CODE, siigoProductId: "P-19", siigoProductCode: "CONS-01", siigoTaxIds: [1001, 2002] };
    const cleared = snapshotMapping(base([saved]), products, "  ");
    expect(cleared.items).toEqual([NONE]);
    expect(fallbackCodeOf(cleared)).toBeNull();
    expect(fallbackCodeOf(reconcileMapping(cleared, [], products, [], []))).toBeNull();
    expect(snapshotMapping(base([saved]), products, "VAC-01").items).toEqual([
      { provetCode: FALLBACK_PROVET_CODE, siigoProductId: "P-EX", siigoProductCode: "VAC-01", siigoTaxIds: [] },
    ]);
  });
});

describe("reconcileMapping — refreshes the snapshot on sync", () => {
  const provetItems = [{ code: "10", name: "Consulta" }, { code: "11", name: "Vacuna" }];
  it("takes code and taxes from the fresh catalog, not from the saved snapshot", () => {
    const stale = base([
      { provetCode: "10", siigoProductId: "P-19", siigoProductCode: "OLD", siigoTaxIds: [5] },
      { provetCode: "11", siigoProductId: "P-GONE", siigoProductCode: "GONE", siigoTaxIds: [] },
    ]);
    const r = reconcileMapping(stale, provetItems, products, [], []);
    expect(r.items).toEqual([
      { provetCode: "10", siigoProductId: "P-19", siigoProductCode: "CONS-01", siigoTaxIds: [1001, 2002] },
      { provetCode: "11", siigoProductId: null },
    ]);
  });
  it("keeps the fallback entry (it is not a Provet item) and re-resolves it", () => {
    const stale = base([{ provetCode: FALLBACK_PROVET_CODE, siigoProductId: "P-OLD", siigoProductCode: "VAC-01", siigoTaxIds: [3] }]);
    const r = reconcileMapping(stale, provetItems, products, [], []);
    expect(r.items.find((m) => m.provetCode === FALLBACK_PROVET_CODE)).toEqual(
      { provetCode: FALLBACK_PROVET_CODE, siigoProductId: "P-EX", siigoProductCode: "VAC-01", siigoTaxIds: [] },
    );
    const gone = reconcileMapping(stale, provetItems, [IVA19], [], []);
    expect(gone.items.find((m) => m.provetCode === FALLBACK_PROVET_CODE)).toEqual(
      { provetCode: FALLBACK_PROVET_CODE, siigoProductId: null, siigoProductCode: "VAC-01" },
    );
  });
  it("preserveSavedCodes does not surface the fallback entry as a Provet item", () => {
    const saved = [{ provetCode: FALLBACK_PROVET_CODE, siigoProductId: "P-19" }, { provetCode: "77", siigoProductId: null }];
    expect(preserveSavedCodes([], saved).map((i) => i.code)).toEqual(["77"]);
  });
});

describe("setItemMapping — a new product does not inherit the old snapshot", () => {
  it("drops the snapshot fields when the product changes", () => {
    const items = [{ provetCode: "10", siigoProductId: "P-19", siigoProductCode: "CONS-01", siigoTaxIds: [1001] }];
    expect(setItemMapping(items, "10", "P-EX")).toEqual([{ provetCode: "10", siigoProductId: "P-EX" }]);
  });
});
