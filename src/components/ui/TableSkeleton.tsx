const ROW_HEIGHT = "h-11"; // 44 px: el alto de una fila real, para no saltar al cargar (spec 03 §6)
const WIDTHS = ["w-3/4", "w-1/2", "w-2/3", "w-5/6", "w-1/3"];

/** Ancho de la barra de la columna `col` (varía para que no parezca una rejilla). */
export function skeletonBarWidth(col: number): string {
  return WIDTHS[col % WIDTHS.length];
}

/** `<tbody>` de relleno para la carga inicial de una tabla; las filas miden lo mismo que las reales. */
export function TableSkeleton({ rows = 8, columns, label = "Cargando…" }: { rows?: number; columns: number; label?: string }) {
  return (
    <tbody aria-busy="true">
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} className={`border-b border-grid-line ${ROW_HEIGHT}`}>
          {Array.from({ length: columns }, (_, c) => (
            <td key={c} className="px-2.5">
              {r === 0 && c === 0 && <span className="sr-only" role="status">{label}</span>}
              <div aria-hidden="true" className={`h-3 rounded-sm bg-grid-line motion-safe:animate-pulse ${skeletonBarWidth(c + r)}`} />
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}
