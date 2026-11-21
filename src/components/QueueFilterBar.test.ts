import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueFilterBar } from "@/components/QueueFilterBar";
import type { QueueFilter } from "@/mappers/queueFilters";

const COUNTS: Record<QueueFilter, number> = { closed: 34, pending: 13, zero: 3, unmapped: 5, siigo: 4, outside: 6, discarded: 2, all: 60 };
const html = (extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(QueueFilterBar, { filter: "closed", counts: COUNTS, withCounts: true, onChange: () => {}, ...extra } as never));
const radios = (m: string) => [...m.matchAll(/<button[^>]*role="radio"[^>]*>([^<]*)<\/button>/g)].map((x) => x[1]);

describe("QueueFilterBar (Plan O · O10, mockup 19)", () => {
  it("P-02: tres filtros fijos y «Otras (28)»; las cinco del menú no están en la barra", () => {
    const m = html();
    expect(radios(m)).toEqual(["Listas por facturar (34)", "Falta mapear (5)", "Todas (60)"]);
    expect(m).toMatch(/<button[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*>Otras \(28\)/);
    expect(m).not.toContain("Ya facturadas en Siigo");
    expect(m).not.toContain('role="menu"');
  });

  it("P-03: abierto, cinco opciones con contador y su línea explicativa", () => {
    const m = html({ defaultOpen: true });
    expect(m).toContain('role="menu"');
    expect((m.match(/role="menuitem"/g) ?? []).length).toBe(5);
    for (const t of ["Sin finalizar en Provet (13)", "Descartadas (2)", "Ya facturadas en Siigo", "Anterior al inicio de la app", "Sin cobro", "La clínica ya las facturó a mano en Siigo Nube.", "Total $ 0 (por ejemplo, controles de cortesía). No se facturan."]) expect(m).toContain(t);
  });

  it("P-04: elegida una del menú, el botón lleva su nombre, queda seleccionado y ningún fijo lo está", () => {
    const m = html({ filter: "outside" });
    expect(m).toMatch(/<button[^>]*aria-haspopup="menu"[^>]*>Anterior al inicio de la app \(6\)/);
    expect(m).toMatch(/<button[^>]*aria-pressed="true"[^>]*aria-haspopup="menu"|<button[^>]*aria-haspopup="menu"[^>]*aria-pressed="true"/);
    expect(m).not.toContain('aria-checked="true"');
  });

  it("P-05: con las cinco en cero no hay «Otras»", () => {
    const m = html({ counts: { ...COUNTS, pending: 0, siigo: 0, outside: 0, zero: 0, discarded: 0 } });
    expect(m).not.toContain("aria-haspopup");
    expect(radios(m).length).toBe(3);
  });

  it("cargando: sin números", () => {
    const m = html({ withCounts: false });
    expect(radios(m)).toEqual(["Listas por facturar", "Falta mapear", "Todas"]);
    expect(m).toMatch(/aria-haspopup="menu"[^>]*>Otras</);
  });

  it("control: un fijo elegido sigue seleccionado", () => {
    expect(html({ filter: "unmapped" })).toMatch(/aria-checked="true"[^>]*>Falta mapear \(5\)/);
    expect(html({ filter: "pending" })).toMatch(/<button[^>]*aria-haspopup="menu"[^>]*>Sin finalizar en Provet \(13\)/);
  });
});
