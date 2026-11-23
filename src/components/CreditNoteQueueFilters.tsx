"use client";

import { useState } from "react";
import { FilterMenu, MenuHeading, MenuItem } from "./QueueFilterMenu";
import { EMPTY_FILTERS, PAY_FACETS, STATE_FACETS, filterCounts, type CreditNoteFilters, type PayFacet, type StateFacet } from "@/mappers/creditNoteQueueFilter";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";

type MenuId = "estado" | "pago";
const suffix = (n: number): string => (n > 0 ? ` (${n})` : "");
const toggle = <T,>(set: ReadonlySet<T>, v: T): Set<T> => { const next = new Set(set); if (!next.delete(v)) next.add(v); return next; };

/** Filter bar of the «Notas crédito» tab: «Estado ▾» and «Pago ▾» (multi-select, the queue's menus) and «Quitar filtros». Screen only. */
export function CreditNoteQueueFilters({ items, filters, shown, onChange }: { items: readonly CreditNoteQueueItem[]; filters: CreditNoteFilters; shown: number; onChange: (f: CreditNoteFilters) => void }) {
  const [open, setOpen] = useState<MenuId | null>(null);
  const control = (id: MenuId) => (v: boolean) => setOpen((cur) => (v ? id : cur === id ? null : cur));
  const counts = filterCounts(items);
  const active = filters.states.size > 0 || filters.pays.size > 0;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 pt-3">
      <FilterMenu variant="button" label={`Estado${suffix(filters.states.size)}`} menuLabel="Filtrar por estado" pressed={filters.states.size > 0} open={open === "estado"} onOpenChange={control("estado")}>
        <MenuHeading>Estado</MenuHeading>
        {STATE_FACETS.map((o) => {
          const checked = filters.states.has(o.id);
          return <MenuItem key={o.id} checked={checked} disabled={!checked && counts.states[o.id] === 0} count={counts.states[o.id]} onSelect={() => onChange({ ...filters, states: toggle<StateFacet>(filters.states, o.id) })}>{o.label}</MenuItem>;
        })}
      </FilterMenu>
      <FilterMenu variant="button" label={`Pago${suffix(filters.pays.size)}`} menuLabel="Filtrar por forma de pago" pressed={filters.pays.size > 0} open={open === "pago"} onOpenChange={control("pago")}>
        <MenuHeading>Forma de pago de la factura</MenuHeading>
        {PAY_FACETS.map((o) => {
          const checked = filters.pays.has(o.id);
          return <MenuItem key={o.id} checked={checked} disabled={!checked && counts.pays[o.id] === 0} count={counts.pays[o.id]} onSelect={() => onChange({ ...filters, pays: toggle<PayFacet>(filters.pays, o.id) })}>{o.label}</MenuItem>;
        })}
      </FilterMenu>
      {active && <span className="text-xs text-muted">Mostrando {shown} de {items.length}</span>}
      {active && <button type="button" onClick={() => onChange(EMPTY_FILTERS)} className="text-[13px] font-semibold text-clinical-blue underline-offset-2 hover:underline">Quitar filtros</button>}
    </div>
  );
}
