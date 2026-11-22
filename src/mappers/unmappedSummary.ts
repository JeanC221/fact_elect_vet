import { unmappedItemDetail, type UnmappedItem } from "./provetToSiigo";

/** Plan CP · CP3 — unmapped lines grouped by name, for the drawer's one-line notice. Pure; the block on emission is untouched. */
export interface UnmappedGroup {
  name: string;
  count: number;
  /** Distinct Provet codes of the group, in order of appearance. */
  codes: string[];
  first: UnmappedItem;
}

const MAX_CODES = 5;

export function groupUnmapped(items: readonly UnmappedItem[]): UnmappedGroup[] {
  const byName = new Map<string, UnmappedGroup>();
  for (const it of items) {
    const g = byName.get(it.name);
    if (!g) byName.set(it.name, { name: it.name, count: 1, codes: [it.code], first: it });
    else {
      g.count += 1;
      if (!g.codes.includes(it.code)) g.codes.push(it.code);
    }
  }
  return [...byName.values()];
}

/** «Nombre ×14, Otro»: the count only when it is more than one. */
export function unmappedGroupsText(groups: readonly UnmappedGroup[]): string {
  return groups.map((g) => (g.count > 1 ? `«${g.name}» ×${g.count}` : `«${g.name}»`)).join(", ");
}

/** Folded detail for administration: the reason of a single line, or the distinct codes of a group. */
export function unmappedGroupsDetail(groups: readonly UnmappedGroup[]): string {
  return groups
    .map((g) => {
      if (g.codes.length === 1) return `«${g.name}»${g.count > 1 ? ` ×${g.count}` : ""} (${unmappedItemDetail(g.first)})`;
      const shown = g.codes.slice(0, MAX_CODES).join(", ");
      const more = g.codes.length - MAX_CODES;
      return `«${g.name}» ×${g.count} (códigos ${shown}${more > 0 ? ` y ${more} más` : ""})`;
    })
    .join(", ");
}
