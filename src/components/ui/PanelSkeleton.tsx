import { skeletonBarWidth } from "@/components/ui/TableSkeleton";

/**
 * Relleno para paneles que cargan una lista que no es tabla (admin). Mismas barras
 * que `TableSkeleton`; el texto de la espera sigue visible porque algunas consultas
 * tardan un minuto y la persona debe saber qué se está haciendo.
 */
export function PanelSkeleton({ rows = 4, label }: { rows?: number; label: string }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-2">
      <p role="status" className="text-[13px] text-muted">{label}</p>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} data-skeleton-row aria-hidden="true" className="flex h-11 items-center gap-3 rounded-md border border-grid-line px-3">
          {[0, 1, 2].map((c) => (
            <div key={c} className={`h-3 rounded-sm bg-grid-line motion-safe:animate-pulse ${skeletonBarWidth(c + r)}`} />
          ))}
        </div>
      ))}
    </div>
  );
}
