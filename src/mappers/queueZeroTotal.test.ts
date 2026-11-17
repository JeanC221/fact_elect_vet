import { describe, expect, it } from "vitest";
import { isZeroTotalClosed } from "./queueZeroTotal";
import { countByQueueFilter, filterByQueueFilter } from "./queueFilters";
import type { ConsultationQueueRow } from "./consultationQueue";

const row = (id: string, over: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow =>
  ({ id, provetStatus: "closed", total: 50000, fullyReversed: false, hasCreditNote: false, items: [], ...over }) as unknown as ConsultationQueueRow;

describe("O3 — «Sin cobro»: tabla de verdad", () => {
  it.each([
    ["total 0 cerrada ⇒ sin cobro", { total: 0 }, true],
    ["total 0 con nota crédito ⇒ como hoy", { total: 0, hasCreditNote: true }, false],
    ["total 0 revertida (fullyReversed) ⇒ como hoy", { total: 0, fullyReversed: true }, false],
    ["total > 0 ⇒ listas", { total: 1 }, false],
    ["total 0 sin finalizar ⇒ sigue en «Sin finalizar»", { total: 0, provetStatus: "pending" }, false],
    ["total negativo ⇒ no es «sin cobro» (no se esconde)", { total: -5000 }, false],
  ] as const)("%s", (_n, over, expected) => {
    expect(isZeroTotalClosed(row("X", over as Partial<ConsultationQueueRow>))).toBe(expected);
  });
});

describe("O3 — filtro y contadores", () => {
  const rows = [row("A"), row("B"), row("Z1", { total: 0 }), row("Z2", { total: 0 }), row("N", { total: 0, hasCreditNote: true }), row("P", { provetStatus: "pending", total: 0 })];

  it("«Listas» excluye sin cobro; «Sin cobro» los trae; «Todas» no oculta nada", () => {
    expect(filterByQueueFilter(rows, "closed").map((r) => r.id)).toEqual(["A", "B", "N"]);
    expect(filterByQueueFilter(rows, "zero").map((r) => r.id)).toEqual(["Z1", "Z2"]);
    expect(filterByQueueFilter(rows, "all")).toHaveLength(6);
  });

  it("los contadores suman igual que antes: closed + zero = lo que era «Listas»", () => {
    const c = countByQueueFilter(rows);
    expect(c).toMatchObject({ closed: 3, zero: 2, pending: 1, all: 6 });
    expect(c.closed + c.zero).toBe(5);
  });
});
