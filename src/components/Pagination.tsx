import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/Button";

export const PAGE_SIZE_OPTIONS = [15, 25, 50] as const;
export type PageSizeOption = (typeof PAGE_SIZE_OPTIONS)[number];

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

/**
 * Controlled explicit pagination control with record counts.
 * No infinite scroll (clinical spec §2.2). Parent owns state.
 */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const canPrev = page > 1;
  const canNext = page < totalPages;

  return (
    <div className="flex shrink-0 items-center gap-3 border-t border-grid-line bg-pure-white px-4 py-2 text-[13px] text-muted">
      <div>
        {total === 0 ? (
          <>Mostrando <b className="font-semibold text-slate-text">0</b> de <b className="font-semibold text-slate-text">0</b></>
        ) : (
          <>Mostrando <b className="font-semibold text-slate-text">{start}–{end}</b> de <b className="font-semibold text-slate-text">{total}</b></>
        )}
      </div>
      <span className="flex-1" />
      <label className="flex items-center gap-2 max-sm:hidden">
        Filas por página
        <select
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
          className="h-[30px] rounded-md border border-input-border bg-pure-white px-2 text-[13px] text-slate-text"
        >
          {PAGE_SIZE_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      </label>
      <Button variant="icon" size="sm" className="max-lg:h-9 max-lg:w-9" onClick={() => onPageChange(page - 1)} disabled={!canPrev} aria-label="Página anterior">
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </Button>
      <span className="text-slate-text">Página {page} de {totalPages}</span>
      <Button variant="icon" size="sm" className="max-lg:h-9 max-lg:w-9" onClick={() => onPageChange(page + 1)} disabled={!canNext} aria-label="Página siguiente">
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
