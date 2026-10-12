import { describe, it, expect } from "vitest";
import { checkPayloadLinesAgainstRows } from "./payloadLineBinding";
import type { ItemMapping } from "./catalogMapping";

const TAXED = 13156;
const mapping: ItemMapping[] = [
  { provetCode: "100", siigoProductId: "p-cg", siigoProductCode: "CG", siigoTaxIds: [TAXED] },
  { provetCode: "101", siigoProductId: "p-ex", siigoProductCode: "EX", siigoTaxIds: [] },
  { provetCode: "ROW-77", siigoProductId: "p-ex", siigoProductCode: "EX", siigoTaxIds: [] },
  { provetCode: "102", siigoProductId: null },
  { provetCode: "__fallback__", siigoProductId: "p-fb", siigoProductCode: "FB", siigoTaxIds: [] },
];
const row = (item: string | null, sum: number, url: string | null = `https://p.test/invoicerow/${Math.random()}/`) => ({
  item: item === null ? null : `https://p.test/item/${item}/`, url, name: `fila ${item}`, sum_total: sum,
});
const cg = (amount: number) => ({ code: "CG", description: "CG", quantity: 1, taxes: [{ id: TAXED }], taxed_price: amount });
const ex = (amount: number) => ({ code: "EX", description: "EX", quantity: 1, taxed_price: amount });

describe("checkPayloadLinesAgainstRows (10.25)", () => {
  it("the drawer's lines for the rows → ok, in any order, with repeated products", () => {
    const rows = [row("100", 100), row("101", 50.5), row("100", 100)];
    expect(checkPayloadLinesAgainstRows([ex(50.5), cg(100), cg(100)], rows, 250.5, mapping)).toEqual({ ok: true });
  });

  it("a taxed row billed under a mapped exempt product → item_taxes_mismatch naming both", () => {
    const check = checkPayloadLinesAgainstRows([ex(100)], [row("100", 100)], 100, mapping);
    expect(check).toMatchObject({ ok: false, code: "item_taxes_mismatch" });
    expect(!check.ok && check.message).toMatch(/código EX.*código CG/);
  });

  it("the right codes with the amounts swapped between them → mismatch", () => {
    const rows = [row("100", 70), row("101", 30)];
    expect(checkPayloadLinesAgainstRows([cg(30), ex(70)], rows, 100, mapping).ok).toBe(false);
  });

  it("a line missing or added with respect to the rows → mismatch", () => {
    expect(checkPayloadLinesAgainstRows([cg(100)], [row("100", 100), row("101", 5)], 105, mapping).ok).toBe(false);
    expect(checkPayloadLinesAgainstRows([cg(100), ex(5)], [row("100", 100)], 100, mapping).ok).toBe(false);
  });

  it("quantity other than the drawer's 1, or a repeated tax id → mismatch", () => {
    expect(checkPayloadLinesAgainstRows([{ ...cg(50), quantity: 2 }], [row("100", 100)], 100, mapping).ok).toBe(false);
    expect(checkPayloadLinesAgainstRows([{ ...cg(100), taxes: [{ id: TAXED }, { id: TAXED }] }], [row("100", 100)], 100, mapping).ok).toBe(false);
  });

  it("a gift row (sum_total 0) is the gift line; a gift with no Provet row is refused", () => {
    const gift = { code: "CG", description: "Vacuna", quantity: 1, taxes: [{ id: TAXED }], price: 0, tax_base: 9000, taxpayer: "Company" };
    expect(checkPayloadLinesAgainstRows([cg(100), gift], [row("100", 100), row("100", 0)], 100, mapping)).toEqual({ ok: true });
    expect(checkPayloadLinesAgainstRows([cg(100), gift], [row("100", 100)], 100, mapping).ok).toBe(false);
    // A gift row is not a paid line, nor the reverse.
    expect(checkPayloadLinesAgainstRows([cg(0.01)], [row("100", 0)], 0, mapping).ok).toBe(false);
  });

  it("amounts compare at the cent the mapper rounds to", () => {
    expect(checkPayloadLinesAgainstRows([cg(33.33)], [row("100", 33.333)], 33.33, mapping)).toEqual({ ok: true });
    expect(checkPayloadLinesAgainstRows([cg(33.34)], [row("100", 33.333)], 33.33, mapping).ok).toBe(false);
  });

  it("a taxed_price with sub-cent decimals never equals the mapper's whole-cent amount", () => {
    expect(checkPayloadLinesAgainstRows([cg(100.004999)], [row("100", 100)], 100, mapping).ok).toBe(false);
  });

  it("a row with no item link uses the drawer's ROW- key", () => {
    expect(checkPayloadLinesAgainstRows([ex(10)], [row(null, 10, "https://p.test/invoicerow/77/")], 10, mapping)).toEqual({ ok: true });
  });

  it("a row whose item is unmapped, deliberately unmapped or lacks a snapshot → unmapped_item", () => {
    for (const item of ["999", "102"]) {
      expect(checkPayloadLinesAgainstRows([ex(10)], [row(item, 10)], 10, mapping)).toMatchObject({ ok: false, code: "unmapped_item" });
    }
    const noSnapshot: ItemMapping[] = [{ provetCode: "100", siigoProductId: "p-cg" }];
    expect(checkPayloadLinesAgainstRows([cg(10)], [row("100", 10)], 10, noSnapshot)).toMatchObject({ ok: false, code: "unmapped_item" });
  });

  it("no rows → one fallback line for Provet's total; without a mapped fallback → unmapped_item", () => {
    const fb = { code: "FB", description: "Consulta Veterinaria General", quantity: 1, taxed_price: 80000 };
    expect(checkPayloadLinesAgainstRows([fb], [], 80000, mapping)).toEqual({ ok: true });
    expect(checkPayloadLinesAgainstRows([{ ...fb, taxed_price: 1 }], [], 80000, mapping).ok).toBe(false);
    const noFallback = mapping.filter((m) => m.provetCode !== "__fallback__");
    expect(checkPayloadLinesAgainstRows([fb], [], 80000, noFallback)).toMatchObject({ ok: false, code: "unmapped_item" });
  });

  it("lists at most five offending lines", () => {
    const lines = Array.from({ length: 8 }, (_, i) => ex(i + 1));
    const check = checkPayloadLinesAgainstRows(lines, [], 0, mapping);
    expect(!check.ok && check.message).toContain("y 3 más");
  });
});
