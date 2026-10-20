"use client";

import { memo, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Info, Loader2, OctagonAlert, RefreshCw, Sparkles, Undo2 } from "lucide-react";
import { Pagination, PAGE_SIZE_OPTIONS, type PageSizeOption } from "./Pagination";
import { suggestionSummary, unmappedSummary } from "./catalogMappingView";
import { buildUnmappedExportRows, unmappedBreakdown, unmappedBreakdownText, unmappedCsv, unmappedCsvFilename } from "./unmappedExport";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { rankSiigoProductsFor } from "@/mappers/catalogMapping";
import type { ItemMappingRow, ItemSuggestion, SuggestionReason } from "@/mappers/catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";

interface CatalogMappingProps {
  rows: ItemMappingRow[];
  siigoProducts: SiigoProduct[];
  onSelect: (provetCode: string, siigoProductId: string | null) => void;
  isRefreshing?: boolean;
  onSync?: () => void;
  /** Los ítems de Provet todavía no llegaron: filas de relleno en vez de «sin ítems». */
  loading?: boolean;
  /** C-10: sugerencias aplicadas sin guardar, por código de Provet. `undefined`: no se pidió ninguna. */
  suggestions?: ReadonlyMap<string, ItemSuggestion>;
  /** C-10: filas sin mapear que quedaron sin sugerencia. */
  suggestionReview?: number;
  onSuggest?: () => void;
  onDiscardSuggestions?: () => void;
}

/** La fila aún tiene el producto que se le sugirió (y no uno elegido después a mano). */
function suggestionStillApplied(row: ItemMappingRow, suggestions: ReadonlyMap<string, ItemSuggestion>): boolean {
  const sg = suggestions.get(row.provetCode);
  return sg !== undefined && row.siigoProductId === sg.siigoProductId;
}

const REASON_LABELS: Record<SuggestionReason, string> = { code: "por código", name: "por nombre" };

interface ProductSelectProps {
  provetCode: string;
  value: string | null;
  products: SiigoProduct[];
  onSelect: (provetCode: string, siigoProductId: string | null) => void;
}

/**
 * Memoizado: con ~2.400 productos por fila, elegir uno en una fila no debe
 * volver a pintar los `<option>` de las demás. `products` llega de la caché de
 * ranking, así que es la misma referencia mientras no cambie el catálogo.
 */
const ProductSelect = memo(function ProductSelect({ provetCode, value, products, onSelect }: ProductSelectProps) {
  return (
    <select
      value={value ?? ""}
      onChange={(e) => onSelect(provetCode, e.target.value || null)}
      className="h-[30px] w-full rounded-md border border-input-border bg-pure-white px-1.5 text-[13px] text-slate-text"
      aria-label={`Producto Siigo para ${provetCode}`}
    >
      <option value="">Elija un producto…</option>
      {products.map((p) => (
        <option key={p.id} value={p.id}>
          {p.code} · {p.name} · {p.unit?.name ?? p.unit?.code ?? "sin unidad"}
        </option>
      ))}
    </select>
  );
});

const COLUMNS = [
  "Código en Provet",
  "Ítem en Provet",
  "Producto en Siigo",
  "Impuesto",
  "Estado",
] as const;

const TAX_LABELS: Record<string, string> = {
  IVA_19: "IVA 19 %",
  IVA_5: "IVA 5 %",
  EXCLUIDO: "Excluido",
  EXENTO: "Exento",
  INC: "INC",
};

const NOTE = "mt-0.5 block text-xs text-muted";

/** Baja en el navegador lo que la pantalla ya tiene: ninguna llamada a Provet ni a Siigo. */
function downloadUnmappedCsv(rows: ItemMappingRow[], products: SiigoProduct[]): void {
  const blob = new Blob([unmappedCsv(buildUnmappedExportRows(rows, products))], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = unmappedCsvFilename(new Date());
  a.click();
  URL.revokeObjectURL(url);
}

export function CatalogMapping({
  rows,
  siigoProducts,
  onSelect,
  isRefreshing,
  onSync,
  loading = false,
  suggestions,
  suggestionReview = 0,
  onSuggest,
  onDiscardSuggestions,
}: CatalogMappingProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(PAGE_SIZE_OPTIONS[0]);
  const [filter, setFilter] = useState<"all" | "unmapped" | "suggested">("all");

  // Ranking por nombre de Provet, calculado una vez por nombre y catálogo:
  // elegir un producto ya no reordena los 2.400 de cada fila visible.
  const rankCache = useMemo(() => {
    const cache = new Map<string, SiigoProduct[]>();
    return (name: string): SiigoProduct[] => {
      let ranked = cache.get(name);
      if (!ranked) {
        ranked = rankSiigoProductsFor(name, siigoProducts);
        cache.set(name, ranked);
      }
      return ranked;
    };
  }, [siigoProducts]);

  // Solo cuenta como sugerida la fila que aún tiene el producto sugerido.
  const suggestedRows = useMemo(
    () => (suggestions ? rows.filter((r) => suggestionStillApplied(r, suggestions)) : []),
    [rows, suggestions],
  );
  const byCode = suggestedRows.filter((r) => suggestions?.get(r.provetCode)?.reason === "code").length;
  const suggested = suggestions ? suggestionSummary(byCode, suggestedRows.length - byCode, suggestionReview) : null;

  const unmappedCount = rows.filter((r) => !r.mapped).length;
  // Si ya no queda ninguno, el filtro no puede dejar la tabla vacía.
  const filtering =
    (filter === "unmapped" && unmappedCount > 0) || (filter === "suggested" && suggestedRows.length > 0) ? filter : "all";
  const visibleRows = useMemo(
    () => (filtering === "unmapped" ? rows.filter((r) => !r.mapped) : filtering === "suggested" ? suggestedRows : rows),
    [rows, filtering, suggestedRows],
  );

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return visibleRows.slice(start, start + pageSize);
  }, [visibleRows, page, pageSize]);

  const handlePageSizeChange = (size: number) => {
    setPageSize(size as PageSizeOption);
    setPage(1);
  };

  const toggleFilter = (which: "unmapped" | "suggested") => {
    setFilter((f) => (f === which ? "all" : which));
    setPage(1);
  };

  const mappedCount = rows.length - unmappedCount;
  const summary = loading ? null : unmappedSummary(unmappedCount);
  const breakdown = useMemo(() => (summary ? unmappedBreakdownText(unmappedBreakdown(rows)) : null), [summary, rows]);

  return (
    <section className="flex flex-col rounded-md border border-grid-line bg-pure-white">
      <div className="flex items-center gap-3 border-b border-grid-line px-4 py-2.5">
        <h2 className="text-base font-semibold text-slate-text">Ítems y servicios</h2>
        {loading ? (
          <span className="flex items-center gap-1.5 text-[13px] text-muted">
            <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" /> Cargando…
          </span>
        ) : (
          <span className="text-[13px] text-muted">{mappedCount} de {rows.length} listos</span>
        )}
        <span className="flex-1" />
        {onSuggest && !suggestions && (
          <Button size="sm" onClick={onSuggest} disabled={loading || siigoProducts.length === 0 || unmappedCount === 0}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Sugerir coincidencias
          </Button>
        )}
        {onSync && (
          <Button size="sm" onClick={onSync} disabled={isRefreshing || loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" /> Sincronizar catálogos
          </Button>
        )}
      </div>
      {suggested && (
        <div className="px-4 pt-3">
          <Alert
            tone={suggested.tone}
            icon={<Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
            title={suggested.title}
            actions={
              <>
                {suggestedRows.length > 0 && (
                  <Button size="sm" onClick={() => toggleFilter("suggested")} aria-pressed={filtering === "suggested"}>
                    {filtering === "suggested" ? "Ver todos" : "Ver solo sugeridas"}
                  </Button>
                )}
                {onDiscardSuggestions && (
                  <Button size="sm" onClick={onDiscardSuggestions}>
                    <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> {suggestedRows.length > 0 ? "Descartar sugerencias" : "Cerrar"}
                  </Button>
                )}
              </>
            }
          >
            {suggested.text}
          </Alert>
        </div>
      )}
      {summary && (
        <div className="px-4 pt-3">
          <Alert
            tone="err"
            icon={<OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
            title={summary.title}
            actions={
              <>
                <Button size="sm" onClick={() => toggleFilter("unmapped")} aria-pressed={filtering === "unmapped"}>
                  {filtering === "unmapped" ? "Ver todos" : `Ver solo ${unmappedCount === 1 ? "ese" : `esos ${unmappedCount}`}`}
                </Button>
                <Button size="sm" onClick={() => downloadUnmappedCsv(rows, siigoProducts)}>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Descargar sin mapear (CSV)
                </Button>
              </>
            }
          >
            {summary.text}
            {breakdown && <span className="mt-1 block">{breakdown}</span>}
          </Alert>
        </div>
      )}
      <div className="scrollbar-thin mt-2 max-h-[40vh] overflow-y-auto">
        <table className="w-full table-fixed border-collapse text-[13px]" aria-busy={loading || undefined}>
          <thead className="sticky top-0 z-10 bg-pure-white">
            <tr className="border-b border-grid-line">
              {COLUMNS.map((col, i) => (
                <th
                  key={col}
                  className={`px-3 py-2 text-left text-xs font-semibold text-muted ${
                    i < COLUMNS.length - 1 ? "border-r border-grid-line" : ""
                  }`}
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          {loading ? (
            <TableSkeleton rows={9} columns={COLUMNS.length} label="Cargando los ítems…" />
          ) : (
            <tbody>
              {pagedRows.length === 0 ? (
                <tr>
                  <td colSpan={COLUMNS.length}>
                    <EmptyState title="No hay ítems de Provet para conectar">
                      Aparecerán cuando Provet responda o cuando se facture una consulta con ítems.
                    </EmptyState>
                  </td>
                </tr>
              ) : (
                pagedRows.map((row) => {
                  const sg = suggestions && suggestionStillApplied(row, suggestions) ? suggestions.get(row.provetCode) : undefined;
                  return (
                    <tr key={row.provetCode} className="border-b border-grid-line align-top hover:bg-cool-grey">
                      <td className="truncate px-3 py-2 font-medium text-slate-text" title={row.provetCode}>
                        {row.provetCode}
                      </td>
                      <td className="border-l border-grid-line px-3 py-2 text-slate-text">
                        <div className="truncate" title={row.provetName}>{row.provetName}</div>
                        {/* H-16 notes. `null` flags paint nothing: they mean
                            "Provet did not say", not "active". */}
                        {row.archived === true && <span className={NOTE}>Archivado en Provet</span>}
                        {row.hidden === true && <span className={NOTE}>Oculto en consultas</span>}
                        {!row.inCatalog && (
                          <span className={NOTE}>Línea sin ítem en Provet: el código cambia entre sincronizaciones</span>
                        )}
                      </td>
                      <td className="border-l border-grid-line px-3 py-2">
                        {/* Best-name-match first so the likely correct product is at the top of the dropdown. */}
                        <ProductSelect
                          provetCode={row.provetCode}
                          value={row.siigoProductId}
                          products={rankCache(row.provetName)}
                          onSelect={onSelect}
                        />
                        {sg && (
                          <div className="mt-1">
                            <Badge tone="info" icon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}>
                              Sugerido · {REASON_LABELS[sg.reason]}
                            </Badge>
                          </div>
                        )}
                        {row.lowConfidence && (
                          <div className="mt-1 flex items-start gap-1 text-xs font-medium text-status-draft-text">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Nombres muy distintos: confirme que este es el producto correcto.</span>
                          </div>
                        )}
                      </td>
                      <td className="border-l border-grid-line px-3 py-2 text-muted">
                        {row.siigoTaxClassification ? TAX_LABELS[row.siigoTaxClassification] ?? row.siigoTaxClassification : "—"}
                      </td>
                      <td className="border-l border-grid-line px-3 py-2">
                        {row.mapped ? (
                          <Badge tone="ok" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}>Listo</Badge>
                        ) : (
                          <Badge tone="err" icon={<OctagonAlert className="h-3.5 w-3.5" aria-hidden="true" />}>Sin producto</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          )}
        </table>
      </div>
      <Pagination
        page={page}
        pageSize={pageSize}
        total={visibleRows.length}
        onPageChange={setPage}
        onPageSizeChange={handlePageSizeChange}
      />
    </section>
  );
}
