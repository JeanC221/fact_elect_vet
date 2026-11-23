import { Info, SlidersHorizontal } from "lucide-react";
import { openInProvetNote } from "@/mappers/uxOrtografia";
import type { QueueFilter } from "@/mappers/queueFilters";

/** C-05: bajo 640 px la barra de vistas, Estado, Tipo y Ordenar van plegados tras este botón. */
export function QueueFiltersToggle({ open, count, onToggle }: { open: boolean; count: number; onToggle: () => void }) {
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-input-border bg-pure-white px-3 text-[13px] font-semibold text-slate-text hover:bg-row-hover sm:hidden">
      <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
      {count > 0 ? `Filtros (${count})` : "Filtros"}
    </button>
  );
}

const NOTES: Partial<Record<QueueFilter, string>> = {
  zero: "Finalizadas en Provet con total $ 0 (p. ej. controles de cortesía). No se facturan. Si alguna debía cobrarse, corríjala en Provet.",
  siigo: "Ya existen en Siigo Nube. No se emiten desde aquí.",
  outside: "Se facturan en Siigo Nube. Desde la fecha de inicio de la app (Ajustes), se factura aquí.",
};

/** La línea gris que explica la vista elegida (antes cuatro bloques repetidos en `ConsultationQueue`). */
export function QueueFilterNote({ filter, pending }: { filter: QueueFilter; pending: number }) {
  const text = filter === "pending" ? openInProvetNote(pending) : NOTES[filter];
  if (!text) return null;
  return (
    <span className="flex items-center gap-1.5 text-[13px] text-muted">
      <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {text}
    </span>
  );
}
