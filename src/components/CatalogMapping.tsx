"use client";

import { memo, useCallback, useDeferredValue, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Info, Loader2, OctagonAlert, RefreshCw, Search, Sparkles, Undo2, X } from "lucide-react";
import { Pagination, PAGE_SIZE_OPTIONS, type PageSizeOption } from "./Pagination";
import { SearchCombobox, type ComboboxSource } from "./SearchCombobox";
import {
  ITEM_STATUS_OPTIONS,
  NO_ITEM_FILTER,
  filterItemRows,
  indexOptions,
  isFiltering,
  itemHaystack,
  presentTypeCodes,
  resultCountText,
  type ComboboxOption,
  type ItemFilter,
  type ItemStatusFilter,
} from "./mappingSearch";
import { suggestionSummary, unmappedSummary } from "./catalogMappingView";
import { provetTypeLabel } from "./unmappedExport";
import { buildUnmappedExportRows, unmappedBreakdown, unmappedBreakdownText, unmappedCsv, unmappedCsvFilename } from "./unmappedExport";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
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

/** Texto de una opción de producto: «código · nombre · unidad». */
function productLabel(p: SiigoProduct): string {
  return `${p.code} · ${p.name} · ${p.unit?.name ?? p.unit?.code ?? "sin unidad"}`;
}

/** Opciones del catálogo (una por producto) y su texto de búsqueda, armados una vez por catálogo. */
interface ProductIndex {
  option: Map<string, ComboboxOption>;
  haystack: Map<string, string>;
  /** Ranking por nombre de Provet, calculado al abrir la lista de ese ítem y guardado. */
  sourceFor: (provetName: string) => ComboboxSource;
}

function buildProductIndex(products: SiigoProduct[]): ProductIndex {
  const options = products.map((p) => ({ id: p.id, label: productLabel(p) }));
  const hay = indexOptions(options);
  const option = new Map(options.map((o) => [o.id, o]));
  const haystack = new Map(options.map((o, i) => [o.id, hay[i]]));
  const cache = new Map<string, ComboboxSource>();
  return {
    option,
    haystack,
    sourceFor: (provetName) => {
      let src = cache.get(provetName);
      if (!src) {
        const ranked = rankSiigoProductsFor(provetName, products);
        src = {
          options: ranked.map((p) => option.get(p.id) as ComboboxOption),
          haystacks: ranked.map((p) => haystack.get(p.id) as string),
        };
        cache.set(provetName, src);
      }
      return src;
    },
  };
}

interface ProductPickerProps {
  provetCode: string;
  provetName: string;
  value: string | null;
  index: ProductIndex;
  onSelect: (provetCode: string, siigoProductId: string | null) => void;
}

/**
 * Memoizado, y el ranking solo se pide al abrir la lista: con ~1.950 productos,
 * pintar la tabla ya no ordena ni dibuja el catálogo por fila.
 */
const ProductPicker = memo(function ProductPicker({ provetCode, provetName, value, index, onSelect }: ProductPickerProps) {
  const getSource = useCallback(() => index.sourceFor(provetName), [index, provetName]);
  const onChange = useCallback((id: string | null) => onSelect(provetCode, id), [onSelect, provetCode]);
  return (
    <SearchCombobox
      value={value}
      valueLabel={value ? index.option.get(value)?.label ?? null : null}
      getSource={getSource}
      onChange={onChange}
      ariaLabel={`Producto Siigo para ${provetCode}`}
      placeholder="Elija un producto…"
      clearLabel="Sin producto"
    />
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
  const [filter, setFilter] = useState<ItemFilter>(NO_ITEM_FILTER);
  const [onlySuggested, setOnlySuggested] = useState(false);
  // Con miles de ítems, escribir no debe bloquear la tecla: la lista se filtra con el texto diferido.
  const deferredQuery = useDeferredValue(filter.query);

  // Opciones y textos de búsqueda por catálogo; el ranking por ítem se calcula al abrir su lista.
  const productIndex = useMemo(() => buildProductIndex(siigoProducts), [siigoProducts]);
  const haystacks = useMemo(() => rows.map(itemHaystack), [rows]);
  const typeCodes = useMemo(() => presentTypeCodes(rows), [rows]);

  // Solo cuenta como sugerida la fila que aún tiene el producto sugerido.
  const suggestedRows = useMemo(
    () => (suggestions ? rows.filter((r) => suggestionStillApplied(r, suggestions)) : []),
    [rows, suggestions],
  );
  const byCode = suggestedRows.filter((r) => suggestions?.get(r.provetCode)?.reason === "code").length;
  const suggested = suggestions ? suggestionSummary(byCode, suggestedRows.length - byCode, suggestionReview) : null;

  const unmappedCount = rows.filter((r) => !r.mapped).length;
  // Si ya no queda ninguna sugerida, el filtro no puede dejar la tabla vacía.
  const suggestedOnly = onlySuggested && suggestedRows.length > 0;
  const searching = isFiltering({ ...filter, query: deferredQuery });
  const visibleRows = useMemo(() => {
    const searched = filterItemRows(rows, haystacks, { ...filter, query: deferredQuery });
    if (!suggestedOnly) return searched;
    const codes = new Set(suggestedRows.map((r) => r.provetCode));
    return searched.filter((r) => codes.has(r.provetCode));
  }, [rows, haystacks, filter, deferredQuery, suggestedOnly, suggestedRows]);

  const lastPage = Math.max(1, Math.ceil(visibleRows.length / pageSize));
  const currentPage = Math.min(page, lastPage);
  const pagedRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return visibleRows.slice(start, start + pageSize);
  }, [visibleRows, currentPage, pageSize]);

  const handlePageSizeChange = (size: number) => {
    setPageSize(size as PageSizeOption);
    setPage(1);
  };

  const patchFilter = (patch: Partial<ItemFilter>) => {
    setFilter((f) => ({ ...f, ...patch }));
    setPage(1);
  };
  const toggleUnmapped = () => patchFilter({ status: filter.status === "unmapped" ? "all" : "unmapped" });
  const toggleSuggested = () => {
    setOnlySuggested((v) => !v);
    setPage(1);
  };
  const clearFilters = () => {
    setFilter(NO_ITEM_FILTER);
    setOnlySuggested(false);
    setPage(1);
  };
  const anyFilter = filter.query.trim() !== "" || filter.status !== "all" || filter.typeCode !== null || suggestedOnly;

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
                  <Button size="sm" onClick={toggleSuggested} aria-pressed={suggestedOnly}>
                    {suggestedOnly ? "Ver todos" : "Ver solo sugeridas"}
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
                <Button size="sm" onClick={toggleUnmapped} aria-pressed={filter.status === "unmapped"}>
                  {filter.status === "unmapped" ? "Ver todos" : `Ver solo ${unmappedCount === 1 ? "ese" : `esos ${unmappedCount}`}`}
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
      {!loading && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3">
          <label className="relative block min-w-[220px] flex-1 sm:max-w-sm">
            <span className="sr-only">Buscar ítem por código o nombre</span>
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              type="search"
              value={filter.query}
              onChange={(e) => patchFilter({ query: e.target.value })}
              placeholder="Buscar por código o nombre…"
              autoComplete="off"
              className="h-[30px] w-full rounded-md border border-input-border bg-pure-white pl-7 pr-2 text-[13px] text-slate-text placeholder:text-muted"
            />
          </label>
          <SegmentedControl<ItemStatusFilter>
            label="Filtrar ítems por estado"
            options={ITEM_STATUS_OPTIONS}
            value={filter.status}
            onChange={(status) => patchFilter({ status })}
          />
          {typeCodes.length > 0 && (
            <label className="flex items-center gap-1.5 text-[13px] text-muted">
              <span>Tipo</span>
              <select
                value={filter.typeCode ?? ""}
                onChange={(e) => patchFilter({ typeCode: e.target.value === "" ? null : Number(e.target.value) })}
                className="h-[30px] rounded-md border border-input-border bg-pure-white px-1.5 text-[13px] text-slate-text"
              >
                <option value="">Todos</option>
                {typeCodes.map((c) => (
                  <option key={c} value={c}>{provetTypeLabel(c)}</option>
                ))}
              </select>
            </label>
          )}
          <span className="text-[13px] text-muted" role="status" aria-live="polite">
            {resultCountText(visibleRows.length, rows.length, searching || suggestedOnly)}
          </span>
          {anyFilter && (
            <Button size="sm" onClick={clearFilters}>
              <X className="h-3.5 w-3.5" aria-hidden="true" /> Limpiar
            </Button>
          )}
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
                    {rows.length > 0 ? (
                      <EmptyState title="Ningún ítem coincide con la búsqueda">
                        Pruebe con otras palabras o pulse «Limpiar» para ver todos los ítems.
                      </EmptyState>
                    ) : (
                      <EmptyState title="No hay ítems de Provet para conectar">
                        Aparecerán cuando Provet responda o cuando se facture una consulta con ítems.
                      </EmptyState>
                    )}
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
                        {/* La mejor coincidencia por nombre sale primero al abrir la lista. */}
                        <ProductPicker
                          provetCode={row.provetCode}
                          provetName={row.provetName}
                          value={row.siigoProductId}
                          index={productIndex}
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
        page={currentPage}
        pageSize={pageSize}
        total={visibleRows.length}
        onPageChange={setPage}
        onPageSizeChange={handlePageSizeChange}
      />
    </section>
  );
}
