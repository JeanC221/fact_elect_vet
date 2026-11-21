import { describe, expect, it } from "vitest";
import { QUEUE_FILTER_OPTIONS, type QueueFilter } from "@/mappers/queueFilters";
import { FIXED_FILTERS, MENU_FILTERS, fixedFilterOptions, menuFilterChoices, moreButtonLabel } from "@/mappers/queueFilterGroups";

const counts = (over: Partial<Record<QueueFilter, number>> = {}): Record<QueueFilter, number> => ({ closed: 34, pending: 13, zero: 3, unmapped: 5, siigo: 4, outside: 6, discarded: 2, all: 60, ...over });

describe("grupos de filtros de la cola (Plan V · V5.1, mockup 24)", () => {
  it("tres fijos y cinco en el menú, sin repetir ni perder ninguno", () => {
    expect([...FIXED_FILTERS]).toEqual(["closed", "unmapped", "all"]);
    expect([...MENU_FILTERS]).toEqual(["pending", "siigo", "outside", "zero", "discarded"]);
    expect([...FIXED_FILTERS, ...MENU_FILTERS].sort()).toEqual(QUEUE_FILTER_OPTIONS.map((o) => o.id).sort());
  });

  it("barra: «Listas por facturar» (M-1) con su contador; «Falta mapear» solo con filas o si es la elegida", () => {
    expect(fixedFilterOptions(counts(), "closed").map((o) => o.label)).toEqual(["Listas por facturar (34)", "Falta mapear (5)", "Todas (60)"]);
    expect(fixedFilterOptions(counts({ unmapped: 0 }), "closed").map((o) => o.value)).toEqual(["closed", "all"]);
    expect(fixedFilterOptions(counts({ unmapped: 0 }), "unmapped").map((o) => o.value)).toEqual(["closed", "unmapped", "all"]);
  });

  it("cargando (sin contadores): etiquetas sin número", () => {
    expect(fixedFilterOptions(counts(), "closed", false).map((o) => o.label)).toEqual(["Listas por facturar", "Falta mapear", "Todas"]);
    expect(moreButtonLabel(counts(), "closed", false)).toBe("Otras");
  });

  it("menú: orden Sin finalizar → Siigo → Anterior → Sin cobro → Descartadas, solo con filas, con contador y línea explicativa", () => {
    const c = menuFilterChoices(counts(), "closed");
    expect(c.map((x) => [x.id, x.count])).toEqual([["pending", 13], ["siigo", 4], ["outside", 6], ["zero", 3], ["discarded", 2]]);
    expect(c.map((x) => x.label)).toEqual(["Sin finalizar en Provet (13)", "Ya facturadas en Siigo (4)", "Anterior al inicio de la app (6)", "Sin cobro (3)", "Descartadas (2)"]);
    expect(c[0].hint).toBe("Ventas abiertas en Provet: pasan solas a «Listas por facturar» cuando las finalizan.");
    expect(c[1].hint).toBe("La clínica ya las facturó a mano en Siigo Nube.");
    expect(c[2].hint).toBe("Finalizadas antes de la fecha de inicio; se facturan en Siigo.");
    expect(c[3].hint).toBe("Total $ 0 (por ejemplo, controles de cortesía). No se facturan.");
    expect(c[4].hint).toBe("Marcadas «Ya está en Siigo» por el equipo. Se pueden devolver a la lista.");
    expect(menuFilterChoices(counts({ pending: 0, siigo: 0, zero: 0, discarded: 0 }), "closed").map((x) => x.id)).toEqual(["outside"]);
  });

  it("botón «Otras (N)» suma las cinco del menú", () => {
    expect(moreButtonLabel(counts(), "closed")).toBe("Otras (28)");
    expect(moreButtonLabel(counts({ outside: 0, pending: 0 }), "closed")).toBe("Otras (9)");
  });

  it("con las cinco en cero «Otras» no existe, salvo que una de ellas sea la elegida", () => {
    const zeros = counts({ pending: 0, siigo: 0, outside: 0, zero: 0, discarded: 0 });
    expect(moreButtonLabel(zeros, "closed")).toBeNull();
    expect(menuFilterChoices(zeros, "closed")).toEqual([]);
    expect(moreButtonLabel(zeros, "outside")).toBe("Anterior al inicio de la app (0)");
    expect(menuFilterChoices(zeros, "discarded").map((x) => x.id)).toEqual(["discarded"]);
  });

  it("elegida una del menú: el botón lleva su nombre y contador, no «Otras»", () => {
    expect(moreButtonLabel(counts(), "outside")).toBe("Anterior al inicio de la app (6)");
    expect(moreButtonLabel(counts(), "pending")).toBe("Sin finalizar en Provet (13)");
    expect(moreButtonLabel(counts(), "discarded")).toBe("Descartadas (2)");
  });
});
