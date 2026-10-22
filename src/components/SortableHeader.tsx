"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { SortState } from "@/mappers/tableSort";

interface SortableHeaderProps<K extends string> {
  label: string;
  column: K;
  sort: SortState<K> | null;
  onSort: (column: K) => void;
  className?: string;
  /** Columnas de cifras (Total) van a la derecha, como sus celdas. */
  align?: "left" | "right" | "center";
}

export function SortableHeader<K extends string>({ label, column, sort, onSort, className = "", align = "left" }: SortableHeaderProps<K>) {
  const active = sort?.column === column;
  const Icon = active ? (sort!.direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  const ariaSort = active ? (sort!.direction === "asc" ? "ascending" : "descending") : "none";
  const title = active
    ? `Ordenado ${sort!.direction === "asc" ? "de menor a mayor (A → Z, antiguo → reciente)" : "de mayor a menor (Z → A, reciente → antiguo)"} · clic para cambiar`
    : `Ordenar por ${label}`;
  return (
    <th className={`${className} ${active ? "bg-table-head-active" : ""}`} aria-sort={ariaSort}>
      <button
        type="button"
        onClick={() => onSort(column)}
        title={title}
        className={`group flex items-center gap-1 font-semibold hover:text-clinical-blue focus-visible:text-clinical-blue ${align === "right" ? "ml-auto" : align === "center" ? "mx-auto" : ""} ${active ? "text-clinical-blue" : "text-slate-text/80"}`}
      >
        {label}
        {/* Sortable but not sorted: a faint ⇅ (always there, so touch screens see it), darker on hover/focus. The sorted column is the only solid arrow. */}
        <Icon className={`h-3 w-3 shrink-0 ${active ? "" : "opacity-40 group-hover:opacity-100 group-focus-visible:opacity-100"}`} aria-hidden="true" />
      </button>
    </th>
  );
}
