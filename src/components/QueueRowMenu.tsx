"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { MoreHorizontal } from "lucide-react";
import { buttonClasses } from "@/components/ui/Button";

export interface RowMenuItem {
  label: string;
  onSelect: () => void;
}

/**
 * Mockup 26-A: the «⋯» of a queue row, for the rare actions. The list lives in a scroll container, so the menu is `fixed`
 * (placed from the button's rect) and closes on scroll/resize instead of being clipped. Enter/Space/↓ opens, ↑/↓/Home/End
 * move, Escape closes and returns the focus. `defaultOpen` is for static-markup tests.
 */
export function QueueRowMenu({ label, items, defaultOpen = false }: { label: string; items: RowMenuItem[]; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = (refocus: boolean) => { setOpen(false); if (refocus) trigger.current?.focus(); };

  const toggle = () => {
    const r = trigger.current?.getBoundingClientRect();
    if (!open && r) setPos({ top: r.bottom + 4, right: window.innerWidth - r.right });
    setOpen(!open);
  };

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const shut = () => setOpen(false);
    document.addEventListener("mousedown", away);
    window.addEventListener("scroll", shut, true);
    window.addEventListener("resize", shut);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("scroll", shut, true); window.removeEventListener("resize", shut); };
  }, [open]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.preventDefault(); close(true); return; }
    const els = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const at = els.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? (at + 1) % els.length : e.key === "ArrowUp" ? (at - 1 + els.length) % els.length : e.key === "Home" ? 0 : e.key === "End" ? els.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    els[next]?.focus();
  };

  return (
    <span ref={wrap} className="inline-flex">
      <button ref={trigger} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} title={label} onClick={toggle}
        className={`${buttonClasses({ variant: "secondary", size: "sm" })} w-7 !px-0 max-lg:h-9 max-lg:w-9`}>
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label={label} onKeyDown={onKey} style={pos ? { top: pos.top, right: pos.right } : undefined}
          className="fixed z-40 min-w-[180px] rounded-md border border-input-border bg-pure-white py-1 shadow-[0_2px_6px_rgba(26,32,44,0.12)]">
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" onClick={() => { close(true); it.onSelect(); }}
              className="block w-full px-3 py-1.5 text-left text-[13px] font-semibold text-slate-text hover:bg-cool-grey focus:bg-cool-grey focus:outline-none">
              {it.label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
