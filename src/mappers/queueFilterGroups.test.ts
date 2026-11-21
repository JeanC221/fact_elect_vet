import { describe, expect, it } from "vitest";
import { QUEUE_FILTER_OPTIONS, type QueueFilter } from "@/mappers/queueFilters";
import { FIXED_FILTERS, MENU_FILTERS, fixedFilterOptions, menuFilterChoices, moreButtonLabel } from "@/mappers/queueFilterGroups";

const counts = (over: Partial<Record<QueueFilter, number>> = {}): Record<QueueFilter, number> => ({ closed: 34, pending: 13, zero: 3, unmapped: 5, siigo: 4, outside: 6, discarded: 2, all: 60, ...over });

describe("grupos de filtros de la cola (Plan V · V5.1, mockup 24)", () => {
  it("dos fijos y cuatro en el menú; «Falta mapear» y «Sin finalizar» ya son estados del filtro «Estado», no vistas", () => {
    expect([...FIXED_FILTERS]).toEqual(["closed", "all"]);
    expect([...MENU_FILTERS]).toEqual(["siigo", "outside", "zero", "discarded"]);
    expect([...FIXED_FILTERS, ...MENU_FILTERS].sort()).toEqual(QUEUE_FILTER_OPTIONS.map((o) => o.id).filter((id) => id !== "unmapped" && id !== "pending").sort());
  });

  it("barra: «Listas por facturar» (M-1) y «Todas», cada una con su contador", () => {
    expect(fixedFilterOptions(counts(), "closed").map((o) => o.label)).toEqual(["Listas por facturar (34)", "Todas (60)"]);
    expect(fixedFilterOptions(counts({ unmapped: 0 }), "unmapped").map((o) => o.value)).toEqual(["closed", "all"]);
  });

  it("cargando (sin contadores): etiquetas sin número", () => {
    expect(fixedFilterOptions(counts(), "closed", false).map((o) => o.label)).toEqual(["Listas por facturar", "Todas"]);
    expect(moreButtonLabel(counts(), "closed", false)).toBe("Otras");
  });

  it("menú: orden Siigo → Anterior → Sin cobro → Descartadas, solo con filas, con contador y línea explicativa", () => {
    const c = menuFilterChoices(counts(), "closed");
    expect(c.map((x) => [x.id, x.count])).toEqual([["siigo", 4], ["outside", 6], ["zero", 3], ["discarded", 2]]);
    expect(c.map((x) => x.label)).toEqual(["Ya facturadas en Siigo (4)", "Anterior al inicio de la app (6)", "Sin cobro (3)", "Descartadas (2)"]);
    expect(c[0].hint).toBe("La clínica ya las facturó a mano en Siigo Nube.");
    expect(c[1].hint).toBe("Finalizadas antes de la fecha de inicio; se facturan en Siigo.");
    expect(c[2].hint).toBe("Total $ 0 (por ejemplo, controles de cortesía). No se facturan.");
    expect(c[3].hint).toBe("Marcadas «Ya está en Siigo» por el equipo. Se pueden devolver a la lista.");
    expect(menuFilterChoices(counts({ siigo: 0, zero: 0, discarded: 0 }), "closed").map((x) => x.id)).toEqual(["outside"]);
  });

  it("botón «Otras (N)» suma las cuatro del menú; «Sin finalizar» ya no cuenta ahí", () => {
    expect(moreButtonLabel(counts(), "closed")).toBe("Otras (15)");
    expect(moreButtonLabel(counts({ outside: 0 }), "closed")).toBe("Otras (9)");
    expect(moreButtonLabel(counts({ pending: 99 }), "closed")).toBe("Otras (15)");
  });

  it("con las cuatro en cero «Otras» no existe, salvo que una de ellas sea la elegida", () => {
    const zeros = counts({ siigo: 0, outside: 0, zero: 0, discarded: 0 });
    expect(moreButtonLabel(zeros, "closed")).toBeNull();
    expect(menuFilterChoices(zeros, "closed")).toEqual([]);
    expect(moreButtonLabel(zeros, "outside")).toBe("Anterior al inicio de la app (0)");
    expect(menuFilterChoices(zeros, "discarded").map((x) => x.id)).toEqual(["discarded"]);
  });

  it("elegida una del menú: el botón lleva su nombre y contador, no «Otras»", () => {
    expect(moreButtonLabel(counts(), "outside")).toBe("Anterior al inicio de la app (6)");
    expect(moreButtonLabel(counts(), "discarded")).toBe("Descartadas (2)");
  });
});
