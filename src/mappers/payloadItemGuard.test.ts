import { describe, it, expect } from "vitest";
import { checkPayloadItems } from "./payloadItemGuard";
import { FALLBACK_PROVET_CODE, type ItemMapping } from "./catalogMapping";
import type { SiigoInvoicePayload } from "@/schemas/siigo";

type Item = SiigoInvoicePayload["items"][number];

const line = (code: string, taxes?: number[], extra: Partial<Item> = {}): Item => ({
  code,
  description: `Línea ${code}`,
  quantity: 1,
  taxed_price: 119,
  ...(taxes ? { taxes: taxes.map((id) => ({ id })) } : {}),
  ...extra,
});

/** A mapping as 10.11 saves it: snapshot per mapped row + the fallback entry. */
const saved: ItemMapping[] = [
  { provetCode: "11", siigoProductId: "p-vac", siigoProductCode: "VAC-01", siigoTaxIds: [13156] },
  { provetCode: "12", siigoProductId: "p-con", siigoProductCode: "CON-01", siigoTaxIds: [] },
  { provetCode: "13", siigoProductId: "p-med", siigoProductCode: "MED-01", siigoTaxIds: [13157, 13156] },
  { provetCode: "14", siigoProductId: null },
  { provetCode: FALLBACK_PROVET_CODE, siigoProductId: "p-gen", siigoProductCode: "GEN-01", siigoTaxIds: [13156] },
];

describe("checkPayloadItems (10.12)", () => {
  it("codes in the snapshot with exactly their taxes pass, in any order", () => {
    expect(checkPayloadItems([line("VAC-01", [13156]), line("CON-01"), line("MED-01", [13156, 13157])], saved)).toEqual({ ok: true });
  });

  it("an exempt product passes with `taxes` omitted or empty", () => {
    expect(checkPayloadItems([line("CON-01")], saved).ok).toBe(true);
    expect(checkPayloadItems([line("CON-01", [])], saved).ok).toBe(true);
  });

  it("the fallback code is a valid code with its own taxes", () => {
    expect(checkPayloadItems([line("GEN-01", [13156])], saved).ok).toBe(true);
    expect(checkPayloadItems([line("GEN-01")], saved)).toMatchObject({ ok: false, code: "item_taxes_mismatch" });
  });

  it("a gift line (price 0) goes through the same check", () => {
    const gift = (taxes?: number[]) => line("VAC-01", taxes, { taxed_price: undefined, price: 0, tax_base: 50000, taxpayer: "Company" });
    expect(checkPayloadItems([gift([13156])], saved).ok).toBe(true);
    expect(checkPayloadItems([gift()], saved)).toMatchObject({ ok: false, code: "item_taxes_mismatch" });
  });

  it("a code outside the snapshot → unmapped_item naming every such line", () => {
    const r = checkPayloadItems([line("VAC-01", [13156]), line("PROVET-77"), line("vac-01", [13156])], saved);
    expect(r).toMatchObject({ ok: false, code: "unmapped_item" });
    if (r.ok) return;
    expect(r.message).toContain("PROVET-77");
    expect(r.message).toContain("vac-01");
    expect(r.message).not.toContain("código VAC-01");
  });

  it("taxes missing, extra, foreign or repeated → item_taxes_mismatch", () => {
    for (const taxes of [undefined, [13156, 13157], [99999], [13156, 13156]]) {
      const r = checkPayloadItems([line("VAC-01", taxes)], saved);
      expect(r).toMatchObject({ ok: false, code: "item_taxes_mismatch" });
    }
    expect(checkPayloadItems([line("CON-01", [13156])], saved)).toMatchObject({ ok: false, code: "item_taxes_mismatch" });
  });

  it("unmapped wins over a tax mismatch in the same payload", () => {
    expect(checkPayloadItems([line("VAC-01"), line("X")], saved)).toMatchObject({ ok: false, code: "unmapped_item" });
  });

  it("a mapping saved before 10.11 (no snapshot) → unmapped_item asking to save it again", () => {
    const old: ItemMapping[] = [{ provetCode: "11", siigoProductId: "p-vac" }];
    const r = checkPayloadItems([line("VAC-01", [13156])], old);
    expect(r).toMatchObject({ ok: false, code: "unmapped_item" });
    if (!r.ok) expect(r.message).toContain("Guardar");
  });

  it("a mapped row still without snapshot makes a missing code read as 'save again'", () => {
    const partial: ItemMapping[] = [...saved, { provetCode: "15", siigoProductId: "p-new" }];
    const r = checkPayloadItems([line("NEW-01")], partial);
    expect(r).toMatchObject({ ok: false, code: "unmapped_item" });
    if (!r.ok) expect(r.message).toContain("versión anterior");
    // The rows that do carry a snapshot still pass.
    expect(checkPayloadItems([line("VAC-01", [13156])], partial).ok).toBe(true);
  });

  it("no stored mapping at all ([] — no row) blocks every line", () => {
    expect(checkPayloadItems([line("VAC-01", [13156])], [])).toMatchObject({ ok: false, code: "unmapped_item" });
  });

  it("an unreadable stored mapping (null) blocks with the save-again instruction", () => {
    const r = checkPayloadItems([line("VAC-01", [13156])], null);
    expect(r).toMatchObject({ ok: false, code: "unmapped_item" });
    if (!r.ok) expect(r.message).toContain("Guardar");
  });

  it("a fallback code saved without taxes (did not resolve) is not trusted", () => {
    const unresolved = saved.map((m) => (m.provetCode === FALLBACK_PROVET_CODE ? { provetCode: m.provetCode, siigoProductId: null, siigoProductCode: "GEN-01" } : m));
    for (const taxes of [undefined, [13156]]) {
      expect(checkPayloadItems([line("GEN-01", taxes)], unresolved)).toMatchObject({ ok: false, code: "unmapped_item" });
    }
  });

  it("an unresolved fallback sharing a code does not cancel the ordinary row's snapshot", () => {
    const shared = saved.map((m) => (m.provetCode === FALLBACK_PROVET_CODE ? { provetCode: m.provetCode, siigoProductId: null, siigoProductCode: "VAC-01" } : m));
    expect(checkPayloadItems([line("VAC-01", [13156])], shared).ok).toBe(true);
    expect(checkPayloadItems([line("VAC-01")], shared)).toMatchObject({ ok: false, code: "item_taxes_mismatch" });
  });

  it("a row unmapped on purpose (null product) contributes nothing, whatever snapshot it still carries", () => {
    const cleared: ItemMapping[] = [
      ...saved.filter((m) => m.siigoProductCode !== "VAC-01"),
      { provetCode: "11", siigoProductId: null, siigoProductCode: "VAC-01", siigoTaxIds: [13156] },
    ];
    expect(checkPayloadItems([line("VAC-01", [13156])], cleared)).toMatchObject({ ok: false, code: "unmapped_item" });
  });

  it("two snapshots of one code with different taxes → not trusted, either way", () => {
    const split: ItemMapping[] = [...saved, { provetCode: "16", siigoProductId: "p-vac", siigoProductCode: "VAC-01", siigoTaxIds: [] }];
    expect(checkPayloadItems([line("VAC-01", [13156])], split)).toMatchObject({ ok: false, code: "unmapped_item" });
    expect(checkPayloadItems([line("VAC-01")], split)).toMatchObject({ ok: false, code: "unmapped_item" });
  });

  it("two rows mapped to the same product with the same snapshot pass", () => {
    const twice: ItemMapping[] = [...saved, { provetCode: "17", siigoProductId: "p-vac", siigoProductCode: "VAC-01", siigoTaxIds: [13156] }];
    expect(checkPayloadItems([line("VAC-01", [13156])], twice).ok).toBe(true);
  });
});
