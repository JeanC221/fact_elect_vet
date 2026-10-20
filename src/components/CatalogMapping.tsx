"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, OctagonAlert, RefreshCw } from "lucide-react";
import { Pagination, PAGE_SIZE_OPTIONS, type PageSizeOption } from "./Pagination";
import { unmappedSummary } from "./catalogMappingView";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { rankSiigoProductsFor } from "@/mappers/catalogMapping";
import type { ItemMappingRow } from "@/mappers/catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";

interface CatalogMappingProps {
  rows: ItemMappingRow[];
  siigoProducts: SiigoProduct[];
  onSelect: (provetCode: string, siigoProductId: string | null) => void;
  isRefreshing?: boolean;
  onSync?: () => void;
  /** Los ítems de Provet todavía no llegaron: filas de relleno en vez de «sin ítems». */
  loading?: boolean;
}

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

export function CatalogMapping({ rows, siigoProducts, onSelect, isRefreshing, onSync, loading = false }: CatalogMappingProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(PAGE_SIZE_OPTIONS[0]);
  const [onlyUnmapped, setOnlyUnmapped] = useState(false);

  const unmappedCount = rows.filter((r) => !r.mapped).length;
  // Si ya no queda ninguno, el filtro no puede dejar la tabla vacía.
  const filtering = onlyUnmapped && unmappedCount > 0;
  const visibleRows = useMemo(() => (filtering ? rows.filter((r) => !r.mapped) : rows), [rows, filtering]);

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return visibleRows.slice(start, start + pageSize);
  }, [visibleRows, page, pageSize]);

  const handlePageSizeChange = (size: number) => {
    setPageSize(size as PageSizeOption);
    setPage(1);
  };

  const toggleFilter = () => {
    setOnlyUnmapped((v) => !v);
    setPage(1);
  };

  const mappedCount = rows.length - unmappedCount;
  const summary = loading ? null : unmappedSummary(unmappedCount);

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
        {onSync && (
          <Button size="sm" onClick={onSync} disabled={isRefreshing || loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" /> Sincronizar catálogos
          </Button>
        )}
      </div>
      {summary && (
        <div className="px-4 pt-3">
          <Alert
            tone="err"
            icon={<OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
            title={summary.title}
            actions={
              <Button size="sm" onClick={toggleFilter} aria-pressed={filtering}>
                {filtering ? "Ver todos" : `Ver solo ${unmappedCount === 1 ? "ese" : `esos ${unmappedCount}`}`}
              </Button>
            }
          >
            {summary.text}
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
                  // Best-name-match first so the likely correct product is at the top of the dropdown.
                  const rankedProducts = rankSiigoProductsFor(row.provetName, siigoProducts);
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
                        <select
                          value={row.siigoProductId ?? ""}
                          onChange={(e) =>
                            onSelect(row.provetCode, e.target.value || null)
                          }
                          className="h-[30px] w-full rounded-md border border-input-border bg-pure-white px-1.5 text-[13px] text-slate-text"
                          aria-label={`Producto Siigo para ${row.provetCode}`}
                        >
                          <option value="">Elija un producto…</option>
                          {rankedProducts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.code} · {p.name} · {p.unit?.name ?? p.unit?.code ?? "sin unidad"}
                            </option>
                          ))}
                        </select>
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
