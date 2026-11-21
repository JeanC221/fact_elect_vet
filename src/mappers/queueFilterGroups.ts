import { QUEUE_FILTER_OPTIONS, type QueueFilter } from "@/mappers/queueFilters";

/**
 * Plan O · O10 (mockup 19), plan V · V5.1 (mockup `24-cola-ventas.html`) — how the queue's filters are drawn: three always in
 * the bar (Listas por facturar · Falta mapear · Todas) and five behind «Otras (N) ▾». Presentation only: which rows each filter holds is `queueFilters.ts`, untouched. Pure.
 */
export const FIXED_FILTERS = ["closed", "unmapped", "all"] as const;
export const MENU_FILTERS = ["pending", "siigo", "outside", "zero", "discarded"] as const;
export type MenuFilter = (typeof MENU_FILTERS)[number];

/** One line per menu option: what the rows are, so nobody has to guess what «Anterior al inicio de la app» means. */
export const MENU_FILTER_HINTS: Record<MenuFilter, string> = {
  pending: "Ventas abiertas en Provet: pasan solas a «Listas por facturar» cuando las finalizan.",
  siigo: "La clínica ya las facturó a mano en Siigo Nube.",
  outside: "Finalizadas antes de la fecha de inicio; se facturan en Siigo.",
  zero: "Total $ 0 (por ejemplo, controles de cortesía). No se facturan.",
  discarded: "Marcadas «Ya está en Siigo» por el equipo. Se pueden devolver a la lista.",
};

type Counts = Record<QueueFilter, number>;
const LABEL = new Map(QUEUE_FILTER_OPTIONS.map((o) => [o.id, o.label]));
const named = (id: QueueFilter, counts: Counts, withCounts: boolean): string => `${LABEL.get(id)}${withCounts ? ` (${counts[id]})` : ""}`;
const isMenuFilter = (id: QueueFilter): id is MenuFilter => (MENU_FILTERS as readonly string[]).includes(id);

/** The bar: «Falta mapear» only with rows (or selected), as before; the rest always. */
export function fixedFilterOptions(counts: Counts, selected: QueueFilter, withCounts = true): { value: QueueFilter; label: string }[] {
  return FIXED_FILTERS.filter((id) => id !== "unmapped" || counts.unmapped > 0 || selected === "unmapped").map((id) => ({ value: id, label: named(id, counts, withCounts) }));
}

export interface MenuChoice { id: MenuFilter; label: string; count: number; hint: string }

/** The menu: only options with rows (or the selected one, so the view never loses its own entry). */
export function menuFilterChoices(counts: Counts, selected: QueueFilter, withCounts = true): MenuChoice[] {
  return MENU_FILTERS.filter((id) => counts[id] > 0 || selected === id).map((id) => ({ id, label: withCounts ? named(id, counts, true) : (LABEL.get(id) ?? id), count: counts[id], hint: MENU_FILTER_HINTS[id] }));
}

/** «Otras (13)» = the menu's counts together; with one of them selected the button takes its name; `null` = no menu at all. */
export function moreButtonLabel(counts: Counts, selected: QueueFilter, withCounts = true): string | null {
  if (menuFilterChoices(counts, selected, withCounts).length === 0) return null;
  if (isMenuFilter(selected)) return named(selected, counts, withCounts);
  return `Otras${withCounts ? ` (${MENU_FILTERS.reduce((sum, id) => sum + counts[id], 0)})` : ""}`;
}
