import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueStatusContent, queueRowKind } from "@/components/QueueCells";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";
import { STATE_FACET_GROUPS, STATE_FACETS, STATE_FACET_LABEL, applyFacets, facetCounts, rowKind, rowStateFacets, toggleIn, type StateFacet } from "@/mappers/queueFacets";

/** Estado y Tipo de la cola: qué estados tiene cada fila, cómo se combinan y cuánto da cada opción. */
const mk = (id: string, extra: Partial<ConsultationQueueRow> = {}, state: Record<string, unknown> = { state: "PENDIENTE", reason: null, message: null }): ConsultationQueueRow => ({
  id, clientId: "c", clientName: "Ana", clientDoc: "1", identificationType: "CC", identificationNumber: "1", email: "", phone: "", items: [],
  patientName: "Toby", total: 1000, paymentMethod: "Pendiente", provetStatus: "closed", createdAt: new Date("2026-11-20T15:00:00Z"),
  finalizedAt: "2026-11-20T16:00:00Z", totalMismatch: null, fullyReversed: false, hasCreditNote: false, consultationId: "k", queueState: state, ...extra,
} as never);
const NO = new Map<string, number>();
const UN = (...ids: string[]) => new Map(ids.map((i) => [i, 1]));
const many = { kind: "many", names: ["FV-3-1", "FV-3-2"] } as { kind: "many"; names: string[] };
const facets = (row: ConsultationQueueRow, unmapped = NO) => rowStateFacets(row, unmapped);

describe("rowStateFacets — mismo criterio que la columna Estado", () => {
  it("sin nada que atender: «Lista»", () => expect(facets(mk("a"))).toEqual(["ready"]));
  it("Falta mapear sola: sin «Lista»", () => expect(facets(mk("a"), UN("a"))).toEqual(["unmapped"]));
  it("posible FV en Siigo: «Revisar en Siigo»; una ya facturada a mano no tiene estado", () => {
    expect(facets(mk("a", { externalMatch: many }))).toEqual(["siigoCheck"]);
    expect(facets(mk("a", { externalMatch: { kind: "one", name: "FV-3-9" } }))).toEqual([]);
  });
  it("nota crédito y falta mapear pueden ir juntas; con desajuste o reversión no hay «Nota crédito»", () => {
    expect(facets(mk("a", { hasCreditNote: true }), UN("a"))).toEqual(["creditNote", "unmapped"]);
    expect(facets(mk("a", { hasCreditNote: true, fullyReversed: true }))).toEqual(["ready"]);
    expect(facets(mk("a", { hasCreditNote: true, totalMismatch: { expectedTotal: 1, itemsTotal: 2 } as never }))).toEqual(["ready"]);
  });
  it("venta abierta en Provet: «Sin finalizar»; descartada abierta, no", () => {
    expect(facets(mk("a", { provetStatus: "pending" }))).toEqual(["open"]);
    expect(facets(mk("a", { provetStatus: "pending", queueState: null }))).toEqual(["open"]);
    expect(facets(mk("a", { provetStatus: "pending" }, { state: "DESCARTADA", reason: null, message: null }))).toEqual([]);
  });
  it("en edición y emitiendo", () => {
    expect(facets(mk("a", {}, { state: "EN_EDICION", reason: "editing_elsewhere", message: null }))).toEqual(["editing"]);
    expect(facets(mk("a", {}, { state: "EN_PROCESO", reason: "emitting", message: null }))).toEqual(["emitting"]);
  });
  it("error, anulada (rebill), descartada, fuera de corte y sin verificar no tienen estado aquí", () => {
    for (const s of [{ state: "ERROR", reason: "dian_rejected", message: "x" }, { state: "PENDIENTE", reason: "rebill", message: null }, { state: "DESCARTADA", reason: null, message: null }, { state: "FUERA_DE_CORTE", reason: "before_billing_start", message: null }]) expect(facets(mk("a", {}, s))).toEqual([]);
    expect(facets(mk("a", { queueState: null }))).toEqual([]);
  });
  it("coincide con lo que pinta la tabla: cada estado de la fila aparece como etiqueta y ninguna otra", () => {
    const cases: [ConsultationQueueRow, number | undefined][] = [
      [mk("a"), undefined], [mk("b"), 1], [mk("c", { externalMatch: many }), undefined], [mk("d", { hasCreditNote: true }), 1],
      [mk("e", { provetStatus: "pending" }), undefined], [mk("f", { externalMatch: { kind: "one", name: "FV-3-9" } }), undefined],
    ];
    for (const [row, n] of cases) {
      const out = renderToStaticMarkup(createElement(QueueStatusContent, { row, isAdmin: false, unmappedCount: n }));
      const mine = rowStateFacets(row, n === undefined ? NO : UN(row.id));
      for (const s of ["ready", "unmapped", "siigoCheck", "creditNote", "open"] as StateFacet[]) expect(out.includes(`>${STATE_FACET_LABEL[s]}<`), `${row.id} ${s}`).toBe(mine.includes(s));
    }
  });
  it("UX10 · C-03: el menú ofrece solo los 4 estados que ninguna vista cubre, sin repetir", () => {
    expect(STATE_FACET_GROUPS.map((g) => g.title)).toEqual(["Para facturar", "En curso"]);
    expect(STATE_FACET_GROUPS.flatMap((g) => [...g.ids]).sort()).toEqual(["creditNote", "editing", "emitting", "siigoCheck"]);
    expect(STATE_FACETS).toHaveLength(7);
  });
});

describe("rowKind", () => {
  it("venta de mostrador = sin consulta; una fila en caché sin el campo es consulta; igual que la tabla", () => {
    const sale = mk("a", { consultationId: null }), old = mk("b", { consultationId: undefined });
    expect([rowKind(sale), rowKind(old), rowKind(mk("c"))]).toEqual(["venta", "consulta", "consulta"]);
    expect(queueRowKind(sale)).toBe("Venta de mostrador");
    expect(queueRowKind(old)).toBe("Consulta");
  });
});

describe("applyFacets — O dentro del estado, Y con el tipo", () => {
  const rows = [mk("r1"), mk("r2", { consultationId: null }), mk("m1"), mk("m2", { consultationId: null }), mk("n1", { hasCreditNote: true })];
  const un = UN("m1", "m2", "n1");
  const ids = (r: ConsultationQueueRow[]) => r.map((x) => x.id);
  it("sin filtros: todas", () => expect(applyFacets(rows, new Set(), new Set(), un)).toHaveLength(5));
  it("varios estados: filas con cualquiera (y una con dos aparece una sola vez)", () => {
    expect(ids(applyFacets(rows, new Set<StateFacet>(["unmapped"]), new Set(), un))).toEqual(["m1", "m2", "n1"]);
    expect(ids(applyFacets(rows, new Set<StateFacet>(["ready", "creditNote"]), new Set(), un))).toEqual(["r1", "r2", "n1"]);
  });
  it("tipo se cruza con estado", () => {
    expect(ids(applyFacets(rows, new Set<StateFacet>(["unmapped"]), new Set(["venta"] as const), un))).toEqual(["m2"]);
    expect(ids(applyFacets(rows, new Set(), new Set(["venta"] as const), un))).toEqual(["r2", "m2"]);
    expect(applyFacets(rows, new Set(), new Set(["consulta", "venta"] as const), un)).toHaveLength(5);
  });
});

describe("facetCounts — cada filtro cuenta con el otro aplicado y dentro de la vista", () => {
  const rows = [mk("r1"), mk("r2", { consultationId: null }), mk("m1"), mk("o1", { provetStatus: "pending" }), mk("o2", { provetStatus: "pending", consultationId: null })];
  const un = UN("m1");
  it("dentro de «Listas» las abiertas en Provet no cuentan; en «Todas» sí", () => {
    expect(facetCounts(rows, "closed", new Set(), new Set(), un).states).toMatchObject({ ready: 2, unmapped: 1, open: 0 });
    expect(facetCounts(rows, "all", new Set(), new Set(), un).states).toMatchObject({ ready: 2, unmapped: 1, open: 2 });
  });
  it("los estados siguen al tipo elegido; el tipo sigue al estado elegido", () => {
    expect(facetCounts(rows, "all", new Set(), new Set(["venta"] as const), un).states).toMatchObject({ ready: 1, unmapped: 0, open: 1 });
    expect(facetCounts(rows, "all", new Set<StateFacet>(["open"]), new Set(), un).kinds).toEqual({ consulta: 1, venta: 1 });
    expect(facetCounts(rows, "closed", new Set<StateFacet>(["unmapped"]), new Set(), un).kinds).toEqual({ consulta: 1, venta: 0 });
  });
});

describe("toggleIn", () => {
  it("marca y desmarca sin mutar el original", () => {
    const base = new Set<string>(["a"]);
    const on = toggleIn(base, "b"), off = toggleIn(on, "a");
    expect([...base]).toEqual(["a"]);
    expect([...on]).toEqual(["a", "b"]);
    expect([...off]).toEqual(["b"]);
  });
});
