import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueFilterBar } from "@/components/QueueFilterBar";
import type { QueueFilter } from "@/mappers/queueFilters";

const COUNTS: Record<QueueFilter, number> = { closed: 34, pending: 13, zero: 3, unmapped: 5, siigo: 4, outside: 6, all: 60 };
const html = (extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(QueueFilterBar, { filter: "closed", counts: COUNTS, withCounts: true, onChange: () => {}, ...extra } as never));
const radios = (m: string) => [...m.matchAll(/<button[^>]*role="radio"[^>]*>([^<]*)<\/button>/g)].map((x) => x[1]);

describe("QueueFilterBar (Plan O · O10, mockup 19)", () => {
  it("P-02: cuatro filtros fijos y «Otras (13)»; las tres del menú no están en la barra", () => {
    const m = html();
    expect(radios(m)).toEqual(["Listas para facturar (34)", "Sin finalizar en Provet (13)", "Falta mapear (5)", "Todas (60)"]);
    expect(m).toMatch(/<button[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*>Otras \(13\)/);
    expect(m).not.toContain("Ya facturadas en Siigo");
    expect(m).not.toContain('role="menu"');
  });

  it("P-03: abierto, tres opciones con contador y su línea explicativa", () => {
    const m = html({ defaultOpen: true });
    expect(m).toContain('role="menu"');
    expect((m.match(/role="menuitem"/g) ?? []).length).toBe(3);
    for (const t of ["Ya facturadas en Siigo", "Anterior al inicio de la app", "Sin cobro", "La clínica ya las facturó a mano en Siigo Nube.", "Total $ 0 (por ejemplo, controles de cortesía). No se facturan."]) expect(m).toContain(t);
  });

  it("P-04: elegida una del menú, el botón lleva su nombre, queda seleccionado y ningún fijo lo está", () => {
    const m = html({ filter: "outside" });
    expect(m).toMatch(/<button[^>]*aria-haspopup="menu"[^>]*>Anterior al inicio de la app \(6\)/);
    expect(m).toMatch(/<button[^>]*aria-pressed="true"[^>]*aria-haspopup="menu"|<button[^>]*aria-haspopup="menu"[^>]*aria-pressed="true"/);
    expect(m).not.toContain('aria-checked="true"');
  });

  it("P-05: con las tres en cero no hay «Otras»", () => {
    const m = html({ counts: { ...COUNTS, siigo: 0, outside: 0, zero: 0 } });
    expect(m).not.toContain("aria-haspopup");
    expect(radios(m).length).toBe(4);
  });

  it("cargando: sin números", () => {
    const m = html({ withCounts: false });
    expect(radios(m)).toEqual(["Listas para facturar", "Sin finalizar en Provet", "Falta mapear", "Todas"]);
    expect(m).toMatch(/aria-haspopup="menu"[^>]*>Otras</);
  });

  it("control: un fijo elegido sigue seleccionado", () => {
    expect(html({ filter: "pending" })).toMatch(/aria-checked="true"[^>]*>Sin finalizar en Provet \(13\)/);
  });
});
