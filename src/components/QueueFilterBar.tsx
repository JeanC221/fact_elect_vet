"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";
import { SegmentedControl, segmentClasses } from "@/components/ui/SegmentedControl";
import { fixedFilterOptions, menuFilterChoices, moreButtonLabel } from "@/mappers/queueFilterGroups";
import type { QueueFilter } from "@/mappers/queueFilters";

/**
 * Plan O · O10 (mockup 19) — the queue's filter bar: four filters always visible and «Otras (N) ▾» with the three that only
 * explain why a row has no button. The same filter state as before; only the drawing changes. Menu: Enter/Space/↓ opens, arrows
 * move, Esc closes and gives the focus back, a click outside closes (same pattern as «⋯ Más acciones» of the Historial).
 */
interface QueueFilterBarProps {
  filter: QueueFilter;
  counts: Record<QueueFilter, number>;
  /** `false` while the first read is loading: labels without numbers. */
  withCounts: boolean;
  onChange: (filter: QueueFilter) => void;
  /** Tests (static markup): render the menu open. */
  defaultOpen?: boolean;
}

export function QueueFilterBar({ filter, counts, withCounts, onChange, defaultOpen = false }: QueueFilterBarProps) {
  const [open, setOpen] = useState(defaultOpen);
  const wrap = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const choices = menuFilterChoices(counts, filter, withCounts);
  const moreLabel = moreButtonLabel(counts, filter, withCounts);
  const moreSelected = choices.some((c) => c.id === filter);

  const close = (refocus: boolean) => { setOpen(false); if (refocus) trigger.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.preventDefault(); close(true); return; }
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? (at + 1) % items.length : e.key === "ArrowUp" ? (at - 1 + items.length) % items.length : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    items[next]?.focus();
  };

  return (
    <div className="flex flex-wrap items-center gap-1">
      <SegmentedControl label="Filtrar la cola" value={filter} onChange={onChange} options={fixedFilterOptions(counts, filter, withCounts)} />
      {moreLabel !== null && (
        <span ref={wrap} className="relative">
          <button
            ref={trigger}
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-pressed={moreSelected}
            onClick={() => setOpen((v) => !v)}
            className={`${segmentClasses(moreSelected)} flex items-center gap-1 rounded-md border`}
          >
            {moreLabel}
            <ChevronDown className="h-3 w-3" aria-hidden="true" />
          </button>
          {open && (
            <div ref={menu} role="menu" aria-label="Otras vistas de la cola" onKeyDown={onMenuKey} className="absolute left-0 top-full z-40 mt-1 min-w-[292px] rounded-md border border-input-border bg-pure-white py-1 shadow-[0_2px_6px_rgba(26,32,44,0.12)]">
              {choices.map((c) => (
                <button key={c.id} type="button" role="menuitem" onClick={() => { onChange(c.id); close(true); }} className="block w-full px-3 py-1.5 text-left text-[13px] font-semibold text-slate-text hover:bg-cool-grey focus:bg-cool-grey focus:outline-none">
                  {c.label}
                  <span className="block text-xs font-normal text-muted">{c.hint}</span>
                </button>
              ))}
            </div>
          )}
        </span>
      )}
    </div>
  );
}
