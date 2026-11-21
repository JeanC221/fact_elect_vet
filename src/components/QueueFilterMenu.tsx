"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";

const ITEMS = '[role="menuitem"]:not([disabled]),[role="menuitemcheckbox"]:not([disabled])';
const TRIGGER = {
  segment: "min-h-[30px] border-r border-row-line px-3 text-[13px] font-semibold last:border-r-0 max-sm:rounded-md max-sm:border max-sm:border-clinical-blue",
  button: "min-h-[30px] rounded-md border border-clinical-blue px-2.5 text-[13px] font-semibold",
} as const;

interface FilterMenuProps {
  /** Texto del botón. */
  label: ReactNode;
  /** Nombre accesible del menú abierto. */
  menuLabel: string;
  /** El filtro tiene algo elegido: el botón se marca. */
  pressed: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  variant: "segment" | "button";
  /** Clases extra del botón (esquina redondeada del extremo de un grupo). */
  className?: string;
  children: ReactNode;
}

/**
 * Botón con menú de la barra de la cola (Otras ▾, Estado ▾, Tipo ▾). Un clic afuera lo oculta, Esc lo cierra y devuelve el foco,
 * ↑/↓/Inicio/Fin recorren las opciones (las apagadas se saltan). El padre decide cuál está abierto: así solo hay uno.
 */
export function FilterMenu({ label, menuLabel, pressed, open, onOpenChange, variant, className = "", children }: FilterMenuProps) {
  const wrap = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const notify = useRef(onOpenChange);
  useEffect(() => { notify.current = onOpenChange; });

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>(ITEMS)?.focus();
    const away = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) notify.current(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.preventDefault(); onOpenChange(false); trigger.current?.focus(); return; }
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>(ITEMS) ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? (at + 1) % items.length : e.key === "ArrowUp" ? (at - 1 + items.length) % items.length : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : null;
    if (next === null || items.length === 0) return;
    e.preventDefault();
    items[next]?.focus();
  };

  return (
    <span ref={wrap} className="relative inline-flex">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-pressed={pressed}
        onClick={() => onOpenChange(!open)}
        className={`inline-flex items-center gap-1 ${TRIGGER[variant]} ${pressed ? (variant === "segment" ? "bg-clinical-blue text-pure-white" : "bg-info-bg text-slate-text") : "bg-pure-white text-slate-text hover:bg-row-hover"} ${className}`}
      >
        {label}
        <ChevronDown className="h-3 w-3" aria-hidden="true" />
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label={menuLabel} onKeyDown={onKeyDown} className="absolute left-0 top-full z-40 mt-1 w-[320px] max-w-[90vw] rounded-md border border-input-border bg-pure-white py-1.5 shadow-[0_8px_24px_rgba(26,32,44,0.14)]">
          {children}
        </div>
      )}
    </span>
  );
}

export function MenuHeading({ children }: { children: ReactNode }) {
  return <div className="px-3 pb-0.5 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{children}</div>;
}

const ITEM = "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-slate-text hover:bg-row-hover focus:bg-row-hover focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";

interface MenuItemProps {
  onSelect: () => void;
  children: ReactNode;
  /** Número de filas que daría la opción; `null` = todavía cargando. */
  count?: number | null;
  /** Con `checked` es una casilla (el menú sigue abierto al marcarla); sin él es una vista. */
  checked?: boolean;
  disabled?: boolean;
  /** Línea explicativa bajo el nombre. */
  hint?: string;
}

export function MenuItem({ onSelect, children, count = null, checked, disabled = false, hint }: MenuItemProps) {
  const isBox = checked !== undefined;
  return (
    <button type="button" role={isBox ? "menuitemcheckbox" : "menuitem"} aria-checked={isBox ? checked : undefined} disabled={disabled} onClick={onSelect} className={ITEM}>
      {isBox && (
        <span aria-hidden="true" className={`grid h-4 w-4 shrink-0 place-items-center rounded-sm border ${checked ? "border-clinical-blue bg-clinical-blue text-pure-white" : "border-input-border bg-pure-white"}`}>
          {checked && <Check className="h-3 w-3" />}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={isBox ? "" : "font-semibold"}>{children}</span>
        {hint && <span className="block text-xs font-normal text-muted">{hint}</span>}
      </span>
      {count !== null && <span className="ml-auto tabular-nums text-muted">{count}</span>}
    </button>
  );
}
