"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Loader2, Pencil, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { QueueDocKind } from "./QueueDocKind";
import { FilterMenu, MenuHeading, MenuItem } from "./QueueFilterMenu";
import { fixedFilterOptions, menuFilterChoices, moreButtonLabel } from "@/mappers/queueFilterGroups";
import { KIND_FACETS, STATE_FACET_GROUPS, STATE_FACET_LABEL, STATE_FACET_TONE, type FacetCounts, type KindFacet, type StateFacet } from "@/mappers/queueFacets";
import type { QueueFilter } from "@/mappers/queueFilters";

const STATE_ICON: Record<StateFacet, LucideIcon> = { ready: CheckCircle2, unmapped: AlertTriangle, siigoCheck: AlertTriangle, creditNote: AlertTriangle, open: Clock, editing: Pencil, emitting: Loader2 };
type MenuId = "otras" | "estado" | "tipo";

/** Los filtros de Estado y Tipo con lo que marcó la persona; los números ya vienen contados dentro de la vista. */
export interface QueueFacetControls {
  states: ReadonlySet<StateFacet>;
  kinds: ReadonlySet<KindFacet>;
  counts: FacetCounts;
  onToggleState: (state: StateFacet) => void;
  onToggleKind: (kind: KindFacet) => void;
  onClear: () => void;
}

interface QueueFilterBarProps {
  filter: QueueFilter;
  counts: Record<QueueFilter, number>;
  /** `false` while the first read is loading: labels without numbers. */
  withCounts: boolean;
  onChange: (filter: QueueFilter) => void;
  facets: QueueFacetControls;
  /** Tests (static markup): render a menu open. */
  defaultOpen?: MenuId | null;
}

const SEGMENT = "min-h-[30px] border-r border-row-line px-3 text-[13px] font-semibold max-sm:rounded-md max-sm:border max-sm:border-clinical-blue";
const suffix = (n: number) => (n > 0 ? ` (${n})` : "");

/**
 * La barra de filtros de la cola: vistas (Listas por facturar · Todas · Otras ▾) y, aparte, Estado ▾ y Tipo ▾ con «Quitar filtros».
 * Estado y Tipo se aplican dentro de la vista. Menús: un clic afuera los oculta y solo hay uno abierto (`QueueFilterMenu.tsx`).
 */
export function QueueFilterBar({ filter, counts, withCounts, onChange, facets, defaultOpen = null }: QueueFilterBarProps) {
  const [open, setOpen] = useState<MenuId | null>(defaultOpen);
  const control = (id: MenuId) => (v: boolean) => setOpen((cur) => (v ? id : cur === id ? null : cur));
  const views = fixedFilterOptions(counts, filter, withCounts);
  const choices = menuFilterChoices(counts, filter, withCounts);
  const moreLabel = moreButtonLabel(counts, filter, withCounts);
  const moreSelected = choices.some((c) => c.id === filter);
  const n = (v: number) => (withCounts ? v : null);
  const active = facets.states.size > 0 || facets.kinds.size > 0;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Vista de la cola" className="inline-flex rounded-md border border-clinical-blue max-sm:flex-wrap max-sm:gap-1 max-sm:border-0">
        {views.map((o, i) => (
          <button key={o.value} type="button" aria-pressed={o.value === filter} onClick={() => { setOpen(null); onChange(o.value); }}
            className={`${SEGMENT} ${i === 0 ? "rounded-l-[5px]" : ""} ${moreLabel === null && i === views.length - 1 ? "rounded-r-[5px] border-r-0" : ""} ${o.value === filter ? "bg-clinical-blue text-pure-white" : "bg-pure-white text-slate-text hover:bg-row-hover"}`}>
            {o.label}
          </button>
        ))}
        {moreLabel !== null && (
          <FilterMenu variant="segment" className="rounded-r-[5px]" label={moreLabel} menuLabel="Otras vistas de la cola" pressed={moreSelected} open={open === "otras"} onOpenChange={control("otras")}>
            {choices.map((c) => <MenuItem key={c.id} count={n(c.count)} hint={c.hint} onSelect={() => { setOpen(null); onChange(c.id); }}>{c.label.replace(/ \(\d+\)$/, "")}</MenuItem>)}
          </FilterMenu>
        )}
      </div>

      <FilterMenu variant="button" label={`Estado${suffix(facets.states.size)}`} menuLabel="Filtrar por estado" pressed={facets.states.size > 0} open={open === "estado"} onOpenChange={control("estado")}>
        {STATE_FACET_GROUPS.map((g) => (
          <div key={g.title} role="group" aria-label={g.title}>
            <MenuHeading>{g.title}</MenuHeading>
            {g.ids.map((id) => {
              const Icon = STATE_ICON[id];
              const checked = facets.states.has(id);
              return (
                <MenuItem key={id} checked={checked} disabled={withCounts && !checked && facets.counts.states[id] === 0} count={n(facets.counts.states[id])} onSelect={() => facets.onToggleState(id)}>
                  <Badge tone={STATE_FACET_TONE[id]} icon={<Icon className="h-3 w-3" aria-hidden="true" />}>{STATE_FACET_LABEL[id]}</Badge>
                </MenuItem>
              );
            })}
          </div>
        ))}
      </FilterMenu>

      <FilterMenu variant="button" label={`Tipo${suffix(facets.kinds.size)}`} menuLabel="Filtrar por tipo" pressed={facets.kinds.size > 0} open={open === "tipo"} onOpenChange={control("tipo")}>
        {KIND_FACETS.map((k) => {
          const checked = facets.kinds.has(k);
          return (
            <MenuItem key={k} checked={checked} disabled={withCounts && !checked && facets.counts.kinds[k] === 0} count={n(facets.counts.kinds[k])} onSelect={() => facets.onToggleKind(k)}>
              <QueueDocKind sale={k === "venta"} />
            </MenuItem>
          );
        })}
      </FilterMenu>

      {active && <button type="button" onClick={facets.onClear} className="text-[13px] font-semibold text-clinical-blue underline-offset-2 hover:underline">Quitar filtros</button>}
    </div>
  );
}
