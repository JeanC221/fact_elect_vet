import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueFilterBar } from "@/components/QueueFilterBar";
import type { QueueFilter } from "@/mappers/queueFilters";
import { STATE_FACETS, type FacetCounts, type KindFacet, type StateFacet } from "@/mappers/queueFacets";

/** Barra de la cola: vistas (Listas · Todas · Otras ▾) y los filtros Estado ▾ y Tipo ▾ con «Quitar filtros». «Falta mapear» ya no es pestaña. */
const COUNTS: Record<QueueFilter, number> = { closed: 34, pending: 13, zero: 3, unmapped: 5, siigo: 4, outside: 6, discarded: 2, all: 60 };
const FC: FacetCounts = { states: { ready: 20, unmapped: 5, siigoCheck: 2, creditNote: 1, open: 0, editing: 0, emitting: 1 }, kinds: { consulta: 30, venta: 4 } };
const html = (extra: Record<string, unknown> = {}, facets: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(QueueFilterBar, {
    filter: "closed", counts: COUNTS, withCounts: true, onChange: () => {},
    facets: { states: new Set<StateFacet>(), kinds: new Set<KindFacet>(), counts: FC, onToggleState: () => {}, onToggleKind: () => {}, onClear: () => {}, ...facets }, ...extra,
  } as never));
const buttons = (m: string) => [...m.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((x) => x[1].replace(/<[^>]*>/g, "").trim());

describe("QueueFilterBar — vistas", () => {
  it("Listas y Todas con su contador, Otras sin «Falta mapear» ni «Sin finalizar»", () => {
    const m = html();
    expect(buttons(m)).toEqual(["Listas por facturar (34)", "Todas (60)", "Otras (15)", "Estado", "Tipo"]);
    expect(m).toMatch(/aria-pressed="true"[^>]*>Listas por facturar/);
    expect(m).not.toContain("Falta mapear");
    expect(m).not.toContain('role="menu"');
  });
  it("Otras abierto: las 4 vistas con contador y su explicación", () => {
    const m = html({ defaultOpen: "otras" });
    expect((m.match(/role="menuitem"/g) ?? []).length).toBe(4);
    for (const t of ["Ya facturadas en Siigo", "Anterior al inicio de la app", "Sin cobro", "Descartadas", "La clínica ya las facturó a mano en Siigo Nube.", "Total $ 0 (por ejemplo, controles de cortesía). No se facturan."]) expect(m).toContain(t);
    expect(m).not.toContain("Sin finalizar en Provet");
  });
  it("una vista de Otras elegida: el botón lleva su nombre y queda marcado", () => {
    const m = html({ filter: "outside" });
    expect(m).toMatch(/aria-pressed="true"[^>]*>Anterior al inicio de la app \(6\)/);
    expect(m).not.toMatch(/aria-pressed="true"[^>]*>Listas/);
  });
  it("con las cuatro en cero no hay «Otras»", () => {
    expect(html({ counts: { ...COUNTS, siigo: 0, outside: 0, zero: 0, discarded: 0 } })).not.toContain("Otras");
  });
  it("cargando: sin números", () => {
    expect(buttons(html({ withCounts: false }))).toEqual(["Listas por facturar", "Todas", "Otras", "Estado", "Tipo"]);
  });
});

describe("QueueFilterBar — Estado y Tipo", () => {
  it("Estado abierto: dos familias, 7 casillas con su contador y sin textos de ayuda", () => {
    const m = html({ defaultOpen: "estado" });
    expect((m.match(/role="menuitemcheckbox"/g) ?? []).length).toBe(STATE_FACETS.length);
    for (const t of ["Para facturar", "En curso", "Lista", "Falta mapear", "Revisar en Siigo", "Nota crédito", "Sin finalizar en Provet", "En edición", "Emitiendo"]) expect(m).toContain(t);
    expect(m).not.toContain("Varios");
    expect(m).not.toContain("Sin marcar");
    expect(m).not.toContain("Limpiar");
  });
  it("una opción sin filas en la vista aparece apagada (con 0), salvo que esté marcada", () => {
    const m = html({ defaultOpen: "estado" });
    expect(m).toMatch(/role="menuitemcheckbox"[^>]*disabled=""[^>]*>.*?Sin finalizar en Provet.*?0<\/span><\/button>/);
    expect((m.match(/disabled=""/g) ?? []).length).toBe(2); // Sin finalizar y En edición, las dos en 0
    expect(html({ defaultOpen: "estado" }, { states: new Set<StateFacet>(["open"]) })).not.toMatch(/aria-checked="true"[^>]*disabled=""/);
  });
  it("marcadas: el botón dice cuántas y la casilla queda marcada", () => {
    const m = html({ defaultOpen: "estado" }, { states: new Set<StateFacet>(["unmapped", "creditNote"]) });
    expect(m).toContain("Estado (2)");
    expect((m.match(/aria-checked="true"/g) ?? []).length).toBe(2);
  });
  it("Tipo abierto: Consulta y Venta de mostrador con contador, sin texto de ayuda", () => {
    const m = html({ defaultOpen: "tipo" }, { kinds: new Set<KindFacet>(["venta"]) });
    expect((m.match(/role="menuitemcheckbox"/g) ?? []).length).toBe(2);
    for (const t of ["Consulta", "Venta de mostrador", "Tipo (1)"]) expect(m).toContain(t);
    expect(m).not.toContain("Sin marcar");
    expect(m).not.toContain("Limpiar");
  });
  it("«Quitar filtros» solo con un filtro activo, a la derecha de Estado y Tipo", () => {
    expect(html()).not.toContain("Quitar filtros");
    const m = html({}, { kinds: new Set<KindFacet>(["consulta"]) });
    expect(m.indexOf("Quitar filtros")).toBeGreaterThan(m.indexOf("Tipo"));
    expect(html({}, { states: new Set<StateFacet>(["ready"]) })).toContain("Quitar filtros");
  });
  it("cargando: las casillas no llevan número", () => {
    expect(html({ defaultOpen: "estado", withCounts: false })).not.toMatch(/tabular-nums/);
  });
});
