"use client";
import { openInProvetNote } from "@/mappers/uxOrtografia";
import { formatListTime } from "@/hooks/queueConnectionNotice";
import { useMemo, useState } from "react";
import { useIsReadOnlyViewport } from "@/hooks/useIsReadOnlyViewport";
import { AlertTriangle, ArrowUpDown, ChevronRight, Info, Loader2, Monitor, RefreshCw, Search } from "lucide-react";
import { ConsultationReadOnlySummary } from "./ConsultationReadOnlySummary";
import { externalPairNotes } from "@/mappers/externalMatchView";
import { QueueStatusContent, QueueTotalContent, queueRowKind } from "./QueueCells";
import { DateCell, QueueTable, type QueueSortColumn } from "./QueueTable";
import { effectiveDate, finalizedDate, formatQueueDate } from "@/mappers/queueDates";
import { MENU_FILTERS } from "@/mappers/queueFilterGroups";
import { directAnnouncement, type QueueDirect, type RowFocus } from "./QueueRowActions";
import { Button } from "@/components/ui/Button";
import { AyudaBoton } from "@/components/AyudaBoton";
import { QueueFilterBar } from "@/components/QueueFilterBar";
import { QueueEmpty } from "@/components/QueueEmptyState";
import { QueueFacetEmpty } from "@/components/QueueFacetEmpty";
import { NO_KINDS, NO_STATES, applyFacets, facetCounts as computeFacetCounts, toggleIn, type KindFacet, type StateFacet } from "@/mappers/queueFacets";
import { Pagination, PAGE_SIZE_OPTIONS, type PageSizeOption } from "./Pagination";
import { siigoIndexNotice } from "@/mappers/externalMatchView";
import type { SiigoIndexMeta } from "@/services/siigoInvoiceIndex";
import { displayName } from "@/mappers/displayName";
import { documentNumberLabel, matchesDocumentSearch } from "@/mappers/documentNumberView";
import { findSortChoice, sortRows, type SortChoice, type SortState } from "@/mappers/tableSort";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";
import { NO_UNMAPPED, countByQueueFilter, filterByQueueFilter, isUnmappedBillable, type QueueFilter } from "@/mappers/queueFilters";
import { QUEUE_NO_DATA_SUBTITLE, queueHasNoData } from "@/mappers/uxEstados";

interface ConsultationQueueProps {
  rows: ConsultationQueueRow[];
  /** «Falta mapear»: rows with lines that have no Siigo product → how many (empty while the catalog is not loaded). */
  unmappedByRow?: ReadonlyMap<string, number>;
  /** Opens the drawer on a row; `focus` = the field the grey note pointed at (Plan D · D5). */
  onInvoiceClick?: (id: string, focus?: RowFocus) => void;
  /** Plan D: «Facturar directo». Absent = both switches off = the queue as it always was. */
  direct?: QueueDirect;
  isRefreshing?: boolean;
  isInitialLoading?: boolean;
  disableActions?: boolean;
  onRefresh?: () => void;
  /** Days of history the queue covers (task 2.16). Text only: consultations older than this are not listed. */
  syncWindowDays?: number | null;
  /** Task 5.7: FACTURADO rows the server state left out of `rows` (§9.5-4). */
  hiddenInvoiced?: number;
  /** Task 5.7: billing state could not be verified — persistent warning, rows filtered by history. */
  stateUnverified?: boolean;
  /** F.7: state of the Siigo read; anything but a fresh, complete one shows the «No se pudo leer Siigo» warning. */
  siigoIndex?: SiigoIndexMeta | null;
  /** T14 Q-01: «N ya facturadas · ver en el Historial» lleva a esa pestaña. */
  onShowHistory?: () => void;
  /** T14 Q-03: administración ve el texto técnico del servidor, plegado, bajo el estado. */
  isAdmin?: boolean;
  /** T14 Q-05: cada cuántos segundos se actualiza sola la lista (el sondeo del hook). */
  refreshSeconds?: number;
  /** Q-06: hora (ms) de la lista que se muestra cuando falló la última consulta; `null` si la lista está al día. */
  listAsOf?: number | null;
  /** Hay un aviso de conexión: una lista vacía no significa «todo facturado». */
  connectionIssue?: boolean;
}

export { QUEUE_FILTER_OPTIONS, countByQueueFilter, filterByQueueFilter, isOutsideCutoff, isUnmappedBillable, type QueueFilter } from "@/mappers/queueFilters";

export { UNVERIFIED_ROW_TITLE } from "./QueueRowActions";

type SortColumn = QueueSortColumn;

export { effectiveDate, finalizedDate, formatQueueDate };
export { DateCell };

/** Orden por defecto: lo finalizado más recientemente arriba. Antes dependía del orden en que Provet entrega las filas. */
export const DEFAULT_QUEUE_SORT: SortState<SortColumn> = { column: "finalizedAt", direction: "desc" };
/** Menú «Ordenar por»: nombres en palabras, no columnas. */
export const QUEUE_SORT_CHOICES: ReadonlyArray<SortChoice<SortColumn>> = [
  { id: "recent", label: "Más recientes primero", sort: DEFAULT_QUEUE_SORT },
  { id: "oldest", label: "Más antiguas primero", sort: { column: "finalizedAt", direction: "asc" } },
  { id: "created-recent", label: "Creadas: más recientes primero", sort: { column: "createdAt", direction: "desc" } },
  { id: "created-oldest", label: "Creadas: más antiguas primero", sort: { column: "createdAt", direction: "asc" } },
  { id: "client-az", label: "Cliente A → Z", sort: { column: "clientName", direction: "asc" } },
  { id: "client-za", label: "Cliente Z → A", sort: { column: "clientName", direction: "desc" } },
  { id: "total-desc", label: "Total: mayor a menor", sort: { column: "total", direction: "desc" } },
  { id: "total-asc", label: "Total: menor a mayor", sort: { column: "total", direction: "asc" } },
];

/** Clic en un encabezado: otra columna → ascendente; la misma → invierte. La fecha solo alterna; las demás, al tercer clic, vuelven al orden por defecto. */
export function nextQueueSort(current: SortState<SortColumn>, clicked: SortColumn): SortState<SortColumn> {
  if (current.column !== clicked) return { column: clicked, direction: "asc" };
  if (current.direction === "asc") return { column: clicked, direction: "desc" };
  return clicked === DEFAULT_QUEUE_SORT.column ? { column: clicked, direction: "asc" } : DEFAULT_QUEUE_SORT;
}

const SORT_EXTRACT: Record<SortColumn, (r: ConsultationQueueRow) => string | number | Date> = {
  id: (r) => r.id,
  clientName: (r) => r.clientName,
  clientDoc: (r) => r.clientDoc,
  patientName: (r) => r.patientName,
  total: (r) => r.total,
  paymentMethod: (r) => r.paymentMethod,
  createdAt: (r) => new Date(r.createdAt),
  finalizedAt: effectiveDate,
};

function queueSubtitle(filter: QueueFilter, counts: Record<QueueFilter, number>, searching: boolean, shown: number, syncWindowDays?: number | null, listAsOf?: number | null): string {
  if (searching) return `${shown} ${shown === 1 ? "resultado" : "resultados"}`;
  const n = counts[filter];
  const base = filter === "closed" ? `${n} por facturar` : filter === "pending" ? `${n} sin finalizar` : filter === "zero" ? `${n} sin cobro` : filter === "unmapped" ? `${n} ${n === 1 ? "necesita" : "necesitan"} un producto de Siigo` : filter === "siigo" ? `${n} ya ${n === 1 ? "facturada" : "facturadas"} en Siigo` : filter === "outside" ? `${n} ${n === 1 ? "anterior" : "anteriores"} al inicio de la app` : filter === "discarded" ? `${n} ${n === 1 ? "descartada" : "descartadas"}` : `${n} ${n === 1 ? "consulta" : "consultas"}`;
  const withWindow = syncWindowDays ? `${base} · últimos ${syncWindowDays} días` : base;
  return listAsOf ? `${withWindow} · lista de las ${formatListTime(listAsOf)}` : withWindow;
}

export function ConsultationQueue({ rows, unmappedByRow = NO_UNMAPPED, onInvoiceClick, direct, isRefreshing, isInitialLoading, disableActions, onRefresh, syncWindowDays, hiddenInvoiced = 0, stateUnverified = false, siigoIndex = null, onShowHistory, isAdmin = false, refreshSeconds, listAsOf = null, connectionIssue = false }: ConsultationQueueProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(PAGE_SIZE_OPTIONS[0]);
  const [search, setSearch] = useState("");
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("closed");
  const [facetStates, setFacetStates] = useState<ReadonlySet<StateFacet>>(NO_STATES);
  const [facetKinds, setFacetKinds] = useState<ReadonlySet<KindFacet>>(NO_KINDS);
  const [sort, setSort] = useState<SortState<SortColumn>>(DEFAULT_QUEUE_SORT);

  // Provet sends «Pendiente» until the payment is registered (the real method is chosen when billing): a column of only that says nothing.
  const showPayment = useMemo(() => rows.some((r) => r.paymentMethod !== "" && r.paymentMethod !== "Pendiente"), [rows]);
  const pairNotes = useMemo(() => externalPairNotes(rows), [rows]);
  // Estado y Tipo se aplican dentro de la vista, y las cuentas (pestañas, subtítulo) siguen a los dos; `rawCounts` es lo que hay sin filtros.
  const facetRows = useMemo(() => applyFacets(rows, facetStates, facetKinds, unmappedByRow), [rows, facetStates, facetKinds, unmappedByRow]);
  const counts = useMemo(() => countByQueueFilter(facetRows, unmappedByRow), [facetRows, unmappedByRow]);
  const rawCounts = useMemo(() => countByQueueFilter(rows, unmappedByRow), [rows, unmappedByRow]);
  const facetsActive = facetStates.size > 0 || facetKinds.size > 0;
  const facetControls = useMemo(() => ({
    states: facetStates, kinds: facetKinds, counts: computeFacetCounts(rows, queueFilter, facetStates, facetKinds, unmappedByRow),
    onToggleState: (s: StateFacet) => { setFacetStates((c) => toggleIn(c, s)); setPage(1); },
    onToggleKind: (k: KindFacet) => { setFacetKinds((c) => toggleIn(c, k)); setPage(1); },
    onClear: () => { setFacetStates(NO_STATES); setFacetKinds(NO_KINDS); setPage(1); },
  }), [rows, queueFilter, facetStates, facetKinds, unmappedByRow]);
  // Re-read on every render: «hace N min» ages with the 20 s poll, not with new data.
  const siigoNotice = siigoIndexNotice(siigoIndex, Date.now());

  const filtered = useMemo(() => {
    const scoped = filterByQueueFilter(facetRows, queueFilter, unmappedByRow);
    return search.trim() ? scoped.filter((r) => matchesDocumentSearch(r, search)) : scoped;
  }, [facetRows, queueFilter, search, unmappedByRow]);

  const sorted = useMemo(
    () => sortRows(filtered, sort, (r, col) => SORT_EXTRACT[col](r)),
    [filtered, sort],
  );

  const pagedRows = useMemo(() => {
    const startIdx = (page - 1) * pageSize;
    return sorted.slice(startIdx, startIdx + pageSize);
  }, [sorted, page, pageSize]);

  const handleSort = (column: SortColumn) => { setSort((s) => nextQueueSort(s, column)); setPage(1); }, clearSearch = () => { setSearch(""); setPage(1); };
  const loadingEmpty = pagedRows.length === 0 && isInitialLoading, showEmpty = pagedRows.length === 0 && !isInitialLoading;
  const noData = queueHasNoData(connectionIssue, rows.length); // C-02: sin filas y sin Provet no hay cuentas que mostrar
  // T16 (Q3): en el celular la cola solo consulta: tarjetas sin «Facturar» y el estado de la consulta en solo lectura.
  const readOnly = useIsReadOnlyViewport();
  const [viewId, setViewId] = useState<string | null>(null);
  const openDrawer = (id: string, focus?: RowFocus) => { try { onInvoiceClick?.(id, focus); } catch (err) { console.error("[ConsultationQueue] Failed to open Quick-Edit drawer for", id, err); } };
  const viewRow = viewId !== null ? rows.find((r) => r.id === viewId) ?? null : null;

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-md border border-grid-line bg-pure-white">
      {direct && <span className="sr-only" aria-live="polite">{directAnnouncement(direct.state, direct.readings)}</span>}
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-grid-line px-4 py-2.5">
        <h2 className="text-base font-semibold text-slate-text">Ventas por facturar</h2>
        <span className="flex items-center gap-1.5 text-[13px] text-muted">
          {loadingEmpty ? (
            <>
              <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
              Trayendo consultas de Provet…
            </>
          ) : noData ? QUEUE_NO_DATA_SUBTITLE : (
            queueSubtitle(queueFilter, counts, search.trim() !== "", filtered.length, syncWindowDays, listAsOf)
          )}
        </span>
        {hiddenInvoiced > 0 && queueFilter !== "pending" && (
          <span className="text-[13px] text-muted">
            {onShowHistory ? (
              <button type="button" onClick={onShowHistory} className="text-clinical-blue underline-offset-2 hover:underline">
                {hiddenInvoiced} {hiddenInvoiced === 1 ? "ya facturada" : "ya facturadas"} · ver en el Historial
              </button>
            ) : (
              <>{hiddenInvoiced} {hiddenInvoiced === 1 ? "ya facturada" : "ya facturadas"}</>
            )}
          </span>
        )}
        <span className="flex-1" />
        <AyudaBoton pantalla="cola" />
        {onRefresh && (
          <Button variant="secondary" className="max-lg:h-9" onClick={onRefresh} disabled={isRefreshing || loadingEmpty}>
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" /> Actualizar desde Provet
          </Button>
        )}
      </div>

      {readOnly && (
        <div role="status" className="flex shrink-0 items-start gap-1.5 border-b border-info-border bg-info-bg px-4 py-1.5 text-[13px] text-info-text">
          <Monitor className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span><b className="font-semibold">Solo consulta.</b> Para facturar, use un computador o una tablet.</span>
        </div>
      )}

      {stateUnverified && !noData && (
        <div role="alert" className="flex items-center gap-1.5 border-b border-status-draft-border bg-status-draft-bg px-4 py-1.5 text-xs font-medium text-status-draft-text">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          No se pudo verificar el estado de facturación. Se muestra la lista según el historial; revise antes de facturar.
        </div>
      )}

      {siigoNotice && (
        <div role="status" className="flex items-start gap-1.5 border-b border-status-draft-border bg-status-draft-bg px-4 py-1.5 text-xs text-status-draft-text">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span><b className="font-semibold">{siigoNotice.title}</b> · {siigoNotice.detail}</span>
        </div>
      )}

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-grid-line bg-toolbar px-4 py-2">
        <QueueFilterBar filter={queueFilter} counts={counts} withCounts={!loadingEmpty && !noData} onChange={(id) => { setQueueFilter(id); setPage(1); }} facets={facetControls} />
        {queueFilter === "pending" && (
          <span className="flex items-center gap-1.5 text-[13px] text-muted">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {openInProvetNote(counts.pending)}
          </span>
        )}
        {queueFilter === "zero" && (
          <span className="flex items-center gap-1.5 text-[13px] text-muted">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Finalizadas en Provet con total $ 0 (p. ej. controles de cortesía). No se facturan. Si alguna debía cobrarse, corríjala en Provet.
          </span>
        )}
        {queueFilter === "siigo" && (
          <span className="flex items-center gap-1.5 text-[13px] text-muted">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Ya existen en Siigo Nube. No se emiten desde aquí.
          </span>
        )}
        {queueFilter === "outside" && (
          <span className="flex items-center gap-1.5 text-[13px] text-muted">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Se facturan en Siigo Nube. Desde la fecha de inicio de la app (Ajustes), se factura aquí.
          </span>
        )}
        <label className="relative ml-auto max-sm:w-full max-sm:basis-full">
          <span className="sr-only">Ordenar por</span>
          <ArrowUpDown className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden="true" />
          <select
            value={findSortChoice(QUEUE_SORT_CHOICES, sort)?.id ?? "custom"}
            onChange={(e) => { const c = QUEUE_SORT_CHOICES.find((x) => x.id === e.target.value); if (c) { setSort(c.sort); setPage(1); } }}
            className="h-8 w-full rounded-md border border-input-border bg-pure-white pl-8 pr-2 text-[13px] text-slate-text"
          >
            {findSortChoice(QUEUE_SORT_CHOICES, sort) === null && <option value="custom" disabled>Según la columna elegida</option>}
            {QUEUE_SORT_CHOICES.map((c) => (<option key={c.id} value={c.id}>{c.label}</option>))}
          </select>
        </label>
        <label className="relative min-w-[200px] flex-[1_1_300px] max-w-[460px] max-sm:w-full max-sm:max-w-none max-sm:basis-full">
          <span className="sr-only">Buscar en la cola</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Cliente, paciente o n.º de factura"
            className="h-8 w-full rounded-md border border-input-border bg-pure-white pl-8 pr-2.5 text-[13px] text-slate-text placeholder:text-muted"
          />
        </label>
      </div>

      <div className="scrollbar-thin flex-1 overflow-auto">
        {readOnly ? (
          <ul className="flex flex-col">
            {pagedRows.map((row) => {
              const date = formatQueueDate(effectiveDate(row));
              return (
                <li key={row.id} className="border-b border-row-line">
                  <button type="button" onClick={() => setViewId(row.id)} className="flex w-full items-start gap-2 px-4 py-3 text-left hover:bg-row-hover">
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex items-baseline justify-between gap-3 text-[13px]">
                        <span className="font-semibold text-slate-text">{documentNumberLabel(row.id)} <span className="font-normal text-muted">· {date.day} {date.time}</span></span>
                        <span className="text-right font-medium tabular-nums text-slate-text"><QueueTotalContent row={row} /></span>
                      </span>
                      <span className="break-words text-sm font-semibold text-slate-text">{displayName(row.clientName)}</span>
                      <span className="break-words text-xs text-muted">{[queueRowKind(row), row.clientDoc, displayName(row.patientName), row.paymentMethod].filter(Boolean).join(" · ")}</span>
                      {/* El detalle técnico (solo administración) va plegado en el estado de la consulta, no dentro de un botón. */}
                      <QueueStatusContent row={row} isAdmin={false} pairNote={pairNotes.get(row.id)} unmappedCount={isUnmappedBillable(row, unmappedByRow) ? unmappedByRow.get(row.id) : undefined} />
                    </span>
                    <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
        <QueueTable
          rows={pagedRows} compact={(MENU_FILTERS as readonly string[]).includes(queueFilter)} sort={sort} onSort={handleSort} showPayment={showPayment}
          pairNotes={pairNotes} unmappedByRow={unmappedByRow} isAdmin={isAdmin} onReview={openDrawer} onView={setViewId} direct={direct} disableActions={disableActions} loading={loadingEmpty}
        />
        )}
        {showEmpty && (facetsActive && !connectionIssue
          ? <QueueFacetEmpty onClear={facetControls.onClear} />
          : <QueueEmpty connectionIssue={connectionIssue} filter={queueFilter} search={search} counts={rawCounts} refreshSeconds={refreshSeconds} syncWindowDays={syncWindowDays} onClearSearch={clearSearch} />)}
      </div>

      <ConsultationReadOnlySummary row={viewRow} isAdmin={isAdmin} mobile={readOnly} onClose={() => setViewId(null)} />

      <Pagination
        page={page}
        pageSize={pageSize}
        total={filtered.length}
        onPageChange={setPage}
        onPageSizeChange={(size) => { setPageSize(size as PageSizeOption); setPage(1); }}
      />
    </section>
  );
}
