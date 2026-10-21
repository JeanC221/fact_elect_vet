/**
 * Búsqueda de las pantallas de mapeo (Ajustes → Catálogo). Puro: sin red, sin DOM.
 *
 * Texto libre sin tildes ni mayúsculas; varias palabras = todas deben estar. Los
 * índices se arman una vez por lista (no por fila ni por render).
 */
import { normalizeProductName, type ItemMappingRow } from "@/mappers/catalogMapping";

/** Palabras de la consulta, normalizadas. Vacío = no filtra. */
export function searchTerms(query: string): string[] {
  const q = normalizeProductName(query);
  return q === "" ? [] : q.split(" ");
}

/** El texto (ya normalizado) contiene todas las palabras. */
export function matchesTerms(haystack: string, terms: readonly string[]): boolean {
  for (const t of terms) if (!haystack.includes(t)) return false;
  return true;
}

export type ItemStatusFilter = "all" | "unmapped" | "mapped" | "doubtful";

export const ITEM_STATUS_OPTIONS: readonly { value: ItemStatusFilter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "unmapped", label: "Sin mapear" },
  { value: "mapped", label: "Mapeados" },
  { value: "doubtful", label: "Dudosos" },
];

export interface ItemFilter {
  query: string;
  status: ItemStatusFilter;
  /** `type_code` de Provet; `null` = todos los tipos. */
  typeCode: number | null;
}

export const NO_ITEM_FILTER: ItemFilter = { query: "", status: "all", typeCode: null };

export function isFiltering(f: ItemFilter): boolean {
  return f.query.trim() !== "" || f.status !== "all" || f.typeCode !== null;
}

/** Código de la fila y de Provet (`code` del ítem) + nombre, normalizados. */
export function itemHaystack(row: Pick<ItemMappingRow, "provetCode" | "provetItemCode" | "provetName">): string {
  return normalizeProductName(`${row.provetCode} ${row.provetItemCode ?? ""} ${row.provetName}`);
}

function statusMatches(row: ItemMappingRow, status: ItemStatusFilter): boolean {
  switch (status) {
    case "unmapped": return !row.mapped;
    case "mapped": return row.mapped;
    case "doubtful": return row.lowConfidence;
    default: return true;
  }
}

/** Filtra conservando el orden. `haystacks` va en paralelo a `rows` (ver `itemHaystack`). */
export function filterItemRows(rows: readonly ItemMappingRow[], haystacks: readonly string[], f: ItemFilter): ItemMappingRow[] {
  const terms = searchTerms(f.query);
  if (terms.length === 0 && f.status === "all" && f.typeCode === null) return rows.slice();
  const out: ItemMappingRow[] = [];
  rows.forEach((row, i) => {
    if (f.typeCode !== null && row.provetTypeCode !== f.typeCode) return;
    if (!statusMatches(row, f.status)) return;
    if (!matchesTerms(haystacks[i], terms)) return;
    out.push(row);
  });
  return out;
}

/** Tipos de Provet presentes en la lista, ordenados; vacío si ninguna fila trae el dato. */
export function presentTypeCodes(rows: readonly Pick<ItemMappingRow, "provetTypeCode">[]): number[] {
  const set = new Set<number>();
  for (const r of rows) if (r.provetTypeCode !== null) set.add(r.provetTypeCode);
  return [...set].sort((a, b) => a - b);
}

/** «12 de 340 ítems» / «340 ítems». */
export function resultCountText(shown: number, total: number, filtering: boolean): string {
  const noun = (n: number) => (n === 1 ? "ítem" : "ítems");
  return filtering ? `${shown} de ${total} ${noun(total)}` : `${total} ${noun(total)}`;
}

// ── Combobox ────────────────────────────────────────────────────────────

export const COMBOBOX_MAX_RESULTS = 20;

export interface ComboboxOption {
  id: string;
  /** Texto completo que se muestra y que se busca, p. ej. «SERV-001 · Consulta · Unidad». */
  label: string;
}

/** Texto en minúsculas sin tildes de cada opción, calculado una vez por lista. */
export function indexOptions(options: readonly ComboboxOption[]): string[] {
  return options.map((o) => normalizeProductName(o.label));
}

/**
 * Hasta `limit` opciones que contienen todas las palabras, en el orden recibido
 * (quien llama ya las ordenó, la mejor sugerida primero). Sin texto: las primeras.
 */
export function searchOptions(
  options: readonly ComboboxOption[],
  haystacks: readonly string[],
  query: string,
  limit: number = COMBOBOX_MAX_RESULTS,
): { items: ComboboxOption[]; total: number } {
  const terms = searchTerms(query);
  const items: ComboboxOption[] = [];
  let total = 0;
  for (let i = 0; i < options.length; i++) {
    if (!matchesTerms(haystacks[i], terms)) continue;
    total++;
    if (items.length < limit) items.push(options[i]);
  }
  return { items, total };
}

/** Índice activo tras una tecla de navegación; `null` si la tecla no navega. Sin dar la vuelta: se detiene en los extremos. */
export function moveActiveIndex(current: number, count: number, key: string): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowDown": return Math.min(current + 1, count - 1);
    case "ArrowUp": return Math.max(current - 1, 0);
    case "Home": return 0;
    case "End": return count - 1;
    case "PageDown": return Math.min(current + 8, count - 1);
    case "PageUp": return Math.max(current - 8, 0);
    default: return null;
  }
}
