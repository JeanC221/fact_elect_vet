"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronsUpDown } from "lucide-react";
import { moveActiveIndex, searchOptions, type ComboboxOption } from "./mappingSearch";

export interface ComboboxSource {
  options: readonly ComboboxOption[];
  /** En paralelo a `options` (ver `indexOptions`). */
  haystacks: readonly string[];
}

interface SearchComboboxProps {
  value: string | null;
  /** Texto de la opción elegida. */
  valueLabel: string | null;
  /**
   * Las opciones, ya ordenadas (la mejor sugerida primero). Solo se llama con la
   * lista abierta: una fila cerrada no calcula nada. Debe ser estable (useCallback).
   */
  getSource: () => ComboboxSource;
  onChange: (id: string | null) => void;
  ariaLabel: string;
  placeholder: string;
  /** Texto de la entrada que vacía la elección («Sin producto»). */
  clearLabel: string;
  disabled?: boolean;
}

const POPUP_MAX_H = 288;
const POPUP_MIN_W = 320;

interface PopupPos { top?: number; bottom?: number; left: number; width: number; maxHeight: number }

/**
 * Combobox editable con lista (patrón ARIA 1.2 «list autocomplete»): se escribe,
 * salen como máximo `COMBOBOX_MAX_RESULTS` coincidencias y el foco nunca sale del
 * campo (`aria-activedescendant`). La lista va en un portal con posición fija: la
 * tabla de mapeo tiene scroll propio y la recortaría.
 */
export function SearchCombobox({ value, valueLabel, getSource, onChange, ariaLabel, placeholder, clearLabel, disabled = false }: SearchComboboxProps) {
  const uid = useId();
  const listId = `${uid}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [pos, setPos] = useState<PopupPos | null>(null);

  // Solo con la lista abierta se pide (y se ordena) el catálogo.
  const source = useMemo(() => (open ? getSource() : null), [open, getSource]);
  const result = useMemo(
    () => (source ? searchOptions(source.options, source.haystacks, query) : { items: [] as ComboboxOption[], total: 0 }),
    [source, query],
  );
  const { items, total } = result;

  // Entrada 0 = vaciar; el resto, las coincidencias. Por defecto, la primera coincidencia.
  const count = items.length + 1;
  const active = Math.min(activeIdx ?? (items.length > 0 ? 1 : 0), count - 1);
  const optionId = (i: number) => `${uid}-opt-${i}`;

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setActiveIdx(null);
  }, []);

  const openList = useCallback(() => {
    if (disabled) return;
    setOpen(true);
  }, [disabled]);

  const place = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const width = Math.max(r.width, POPUP_MIN_W);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    if (below >= 180 || below >= above) setPos({ top: r.bottom + 2, left, width, maxHeight: Math.min(POPUP_MAX_H, below) });
    else setPos({ bottom: window.innerHeight - r.top + 2, left, width, maxHeight: Math.min(POPUP_MAX_H, above) });
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  // La tabla desplaza el campo: la lista fija se cerraría fuera de lugar.
  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && listRef.current?.contains(e.target)) return;
      close();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- optionId depende solo de uid
  }, [open, active, items]);

  const choose = (index: number) => {
    onChange(index === 0 ? null : items[index - 1].id);
    close();
  };

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      if (!open) return;
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        openList();
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      choose(active);
      return;
    }
    const next = moveActiveIndex(active, count, e.key);
    if (next !== null) {
      e.preventDefault();
      setActiveIdx(next);
    }
  }

  const popup =
    open && pos
      ? createPortal(
          <div
            className="fixed z-50 flex flex-col overflow-hidden rounded-md border border-input-border bg-pure-white text-[13px] shadow-lg"
            style={{ top: pos.top, bottom: pos.bottom, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }}
          >
            <ul ref={listRef} id={listId} role="listbox" aria-label={ariaLabel} className="scrollbar-thin min-h-0 flex-1 overflow-y-auto py-1">
              {[{ id: "", label: clearLabel }, ...items].map((o, i) => (
                <li
                  key={o.id || "__clear__"}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === 0 ? value === null : o.id === value}
                  onMouseDown={(e) => { e.preventDefault(); choose(i); }}
                  onMouseMove={() => active !== i && setActiveIdx(i)}
                  className={`cursor-pointer px-2.5 py-1.5 ${i === 0 ? "italic text-muted" : "text-slate-text"} ${
                    i === active ? "bg-cool-grey" : ""
                  } ${i !== 0 && o.id === value ? "font-semibold" : ""}`}
                >
                  {o.label}
                </li>
              ))}
            </ul>
            <div role="status" className="border-t border-grid-line px-2.5 py-1 text-xs text-muted">
              {total === 0
                ? "Sin coincidencias."
                : total > items.length
                  ? `Mostrando ${items.length} de ${total}: escriba más para afinar.`
                  : `${total} ${total === 1 ? "coincidencia" : "coincidencias"}.`}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open ? optionId(active) : undefined}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        value={open ? query : valueLabel ?? ""}
        placeholder={open ? valueLabel ?? placeholder : placeholder}
        title={!open && valueLabel ? valueLabel : undefined}
        onFocus={openList}
        onClick={openList}
        onBlur={close}
        onChange={(e) => {
          setQuery(e.target.value);
          setActiveIdx(null);
          openList();
        }}
        onKeyDown={onKeyDown}
        className="h-[30px] w-full truncate rounded-md border border-input-border bg-pure-white pl-1.5 pr-6 text-[13px] text-slate-text placeholder:text-muted disabled:opacity-50"
      />
      <ChevronsUpDown className="pointer-events-none absolute right-1.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden="true" />
      {popup}
    </div>
  );
}
