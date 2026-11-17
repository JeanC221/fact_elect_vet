import { describe, expect, it } from "vitest";
import { QUEUE_FILTER_OPTIONS, type QueueFilter } from "@/mappers/queueFilters";
import { FIXED_FILTERS, MENU_FILTERS, fixedFilterOptions, menuFilterChoices, moreButtonLabel } from "@/mappers/queueFilterGroups";

const counts = (over: Partial<Record<QueueFilter, number>> = {}): Record<QueueFilter, number> => ({ closed: 34, pending: 13, zero: 3, unmapped: 5, siigo: 4, outside: 6, all: 60, ...over });

describe("grupos de filtros de la cola (Plan O · O10, mockup 19)", () => {
  it("cuatro fijos y tres en el menú, sin repetir ni perder ninguno de los filtros de siempre", () => {
    expect([...FIXED_FILTERS]).toEqual(["closed", "pending", "unmapped", "all"]);
    expect([...MENU_FILTERS]).toEqual(["siigo", "outside", "zero"]);
    expect([...FIXED_FILTERS, ...MENU_FILTERS].sort()).toEqual(QUEUE_FILTER_OPTIONS.map((o) => o.id).sort());
  });

  it("barra: etiquetas de siempre con su contador; «Falta mapear» solo con filas o si es la elegida", () => {
    expect(fixedFilterOptions(counts(), "closed").map((o) => o.label)).toEqual(["Listas para facturar (34)", "Sin finalizar en Provet (13)", "Falta mapear (5)", "Todas (60)"]);
    expect(fixedFilterOptions(counts({ unmapped: 0 }), "closed").map((o) => o.value)).toEqual(["closed", "pending", "all"]);
    expect(fixedFilterOptions(counts({ unmapped: 0 }), "unmapped").map((o) => o.value)).toEqual(["closed", "pending", "unmapped", "all"]);
  });

  it("cargando (sin contadores): etiquetas sin número", () => {
    expect(fixedFilterOptions(counts(), "closed", false).map((o) => o.label)).toEqual(["Listas para facturar", "Sin finalizar en Provet", "Falta mapear", "Todas"]);
    expect(moreButtonLabel(counts(), "closed", false)).toBe("Otras");
  });

  it("menú: solo las que tienen filas, en orden Siigo → Anterior → Sin cobro, con contador y línea explicativa", () => {
    const c = menuFilterChoices(counts(), "closed");
    expect(c.map((x) => [x.id, x.count])).toEqual([["siigo", 4], ["outside", 6], ["zero", 3]]);
    expect(c[0].hint).toBe("La clínica ya las facturó a mano en Siigo Nube.");
    expect(c[1].hint).toBe("Finalizadas antes de la fecha de inicio; se facturan en Siigo.");
    expect(c[2].hint).toBe("Total $ 0 (por ejemplo, controles de cortesía). No se facturan.");
    expect(menuFilterChoices(counts({ siigo: 0, zero: 0 }), "closed").map((x) => x.id)).toEqual(["outside"]);
  });

  it("botón «Otras (N)» suma las tres del menú", () => {
    expect(moreButtonLabel(counts(), "closed")).toBe("Otras (13)");
    expect(moreButtonLabel(counts({ outside: 0 }), "closed")).toBe("Otras (7)");
  });

  it("con las tres en cero «Otras» no existe, salvo que una de ellas sea la elegida", () => {
    const zeros = counts({ siigo: 0, outside: 0, zero: 0 });
    expect(moreButtonLabel(zeros, "closed")).toBeNull();
    expect(menuFilterChoices(zeros, "closed")).toEqual([]);
    expect(moreButtonLabel(zeros, "outside")).toBe("Anterior al inicio de la app (0)");
    expect(menuFilterChoices(zeros, "outside").map((x) => x.id)).toEqual(["outside"]);
  });

  it("elegida una del menú: el botón lleva su nombre y contador, no «Otras»", () => {
    expect(moreButtonLabel(counts(), "outside")).toBe("Anterior al inicio de la app (6)");
    expect(moreButtonLabel(counts(), "siigo")).toBe("Ya facturadas en Siigo (4)");
    expect(moreButtonLabel(counts(), "zero")).toBe("Sin cobro (3)");
  });
});
