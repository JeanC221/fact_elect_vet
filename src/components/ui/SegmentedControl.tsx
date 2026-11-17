"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
}

/** Índice al que lleva una tecla de navegación; `null` si la tecla no navega. Da la vuelta en los extremos. */
export function nextSegmentIndex(current: number, count: number, key: string): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (current + 1) % count;
    case "ArrowLeft":
    case "ArrowUp":
      return (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export function segmentClasses(selected: boolean): string {
  // T16: bajo 640 px las opciones pueden pasar a una segunda línea; cada una se dibuja con su propio borde.
  return `min-h-[30px] border-r border-input-border px-3 text-[13px] font-semibold last:border-r-0 max-sm:rounded-md max-sm:border max-sm:px-2.5 ${
    selected ? "bg-clinical-blue text-pure-white" : "bg-pure-white text-muted hover:bg-cool-grey"
  }`;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Nombre accesible del grupo («Filtrar por estado»). */
  label: string;
}

/** Filtros de una sola opción. Una parada de Tab; flechas, Inicio y Fin cambian de opción (patrón radiogroup). */
export function SegmentedControl<T extends string>({ options, value, onChange, label }: SegmentedControlProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const found = options.findIndex((o) => o.value === value);
  const selectedIndex = Math.max(0, found); // sin coincidencia (la vista elegida está fuera de la barra) ninguna queda marcada, pero Tab entra por la primera

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = nextSegmentIndex(index, options.length, e.key);
    if (next === null) return;
    e.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  }

  return (
    <div role="radiogroup" aria-label={label} className="inline-flex overflow-hidden rounded-md border border-input-border max-sm:flex-wrap max-sm:gap-1 max-sm:overflow-visible max-sm:rounded-none max-sm:border-0">
      {options.map((o, i) => {
        const selected = found >= 0 && i === found;
        return (
          <button
            key={o.value}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={i === selectedIndex ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={segmentClasses(selected)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
