"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Clock, FileText, Loader2, RefreshCw, Search } from "lucide-react";
import { QueueStateBadge } from "./QueueStateBadge";
import { SortableHeader } from "./SortableHeader";
import { Pagination, PAGE_SIZE_OPTIONS, type PageSizeOption } from "./Pagination";
import { canBillState } from "@/mappers/queueStateWire";
import { nextSortState, sortRows, type SortState } from "@/mappers/tableSort";
import {
  formatCOP,
  formatDate,
  type ConsultationQueueRow,
} from "@/mappers/consultationQueue";

interface ConsultationQueueProps {
  rows: ConsultationQueueRow[];
  onInvoiceClick?: (id: string) => void;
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
}

/** C-UX.3: «Por facturar» (Provet Finalizada) is the default; «En curso» are the not-yet-finalized sales; «Todas» hides nothing. */
export type QueueFilter = "closed" | "pending" | "all";
export const QUEUE_FILTER_OPTIONS: ReadonlyArray<{ id: QueueFilter; label: string }> = [
  { id: "closed", label: "Por facturar" },
  { id: "pending", label: "En curso en Provet" },
  { id: "all", label: "Todas" },
];

export function filterByQueueFilter(rows: ConsultationQueueRow[], filter: QueueFilter): ConsultationQueueRow[] {
  return filter === "all" ? rows : rows.filter((r) => r.provetStatus === filter);
}

/** Counts over ALL rows (not the search), so every segment shows how many rows it holds and none disappears silently. */
export function countByQueueFilter(rows: ConsultationQueueRow[]): Record<QueueFilter, number> {
  let closed = 0;
  let pending = 0;
  for (const r of rows) {
    if (r.provetStatus === "closed") closed++;
    else if (r.provetStatus === "pending") pending++;
  }
  return { closed, pending, all: rows.length };
}

/** M.8 (Q2): a row whose billing state the server did not just confirm cannot be billed; the claim would refuse anyway if the DB is down. */
export const UNVERIFIED_ROW_TITLE = "Verificando estado… No se puede facturar hasta confirmar con el servidor que nadie la facturó.";

type SortColumn = "id" | "clientName" | "patientName" | "total" | "paymentMethod" | "createdAt";
const SORT_EXTRACT: Record<SortColumn, (r: ConsultationQueueRow) => string | number | Date> = {
  id: (r) => r.id,
  clientName: (r) => r.clientName,
  patientName: (r) => r.patientName,
  total: (r) => r.total,
  paymentMethod: (r) => r.paymentMethod,
  createdAt: (r) => r.createdAt,
};

export function ConsultationQueue({ rows, onInvoiceClick, isRefreshing, isInitialLoading, disableActions, onRefresh, syncWindowDays, hiddenInvoiced = 0, stateUnverified = false }: ConsultationQueueProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(PAGE_SIZE_OPTIONS[0]);
  const [search, setSearch] = useState("");
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("closed");
  const [sort, setSort] = useState<SortState<SortColumn> | null>(null);

  const counts = useMemo(() => countByQueueFilter(rows), [rows]);

  const filtered = useMemo(() => {
    const scoped = filterByQueueFilter(rows, queueFilter);
    const q = search.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter((r) =>
      r.clientName.toLowerCase().includes(q) ||
      r.clientDoc.toLowerCase().includes(q) ||
      r.patientName.toLowerCase().includes(q) ||
      r.id.toLowerCase().includes(q));
  }, [rows, queueFilter, search]);

  const sorted = useMemo(
    () => sortRows(filtered, sort, (r, col) => SORT_EXTRACT[col](r)),
    [filtered, sort],
  );

  const pagedRows = useMemo(() => {
    const startIdx = (page - 1) * pageSize;
    return sorted.slice(startIdx, startIdx + pageSize);
  }, [sorted, page, pageSize]);

  const handleSort = (column: SortColumn) => { setSort((s) => nextSortState(s, column)); setPage(1); };
  const TH = "border-r border-grid-line px-3 py-2 text-left";

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-md border border-grid-line bg-pure-white">
      <div className="flex items-center justify-between border-b border-grid-line px-3 py-2">
        <h2 className="text-base font-semibold text-slate-text">Cola de Consultas</h2>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted">
            {filtered.length} consultas{syncWindowDays ? ` · últimos ${syncWindowDays} días` : ""}
          </span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Cliente, paciente o consulta..."
              className="w-56 rounded-md border border-grid-line bg-pure-white py-1 pl-7 pr-2 text-xs text-slate-text focus:border-clinical-blue focus:outline-none"
            />
          </div>
          {onRefresh && (
            <button type="button" onClick={onRefresh} disabled={isRefreshing} className="inline-flex items-center gap-1 rounded-md border border-grid-line px-2 py-1 text-xs font-semibold text-muted hover:bg-cool-grey disabled:opacity-40">
              <RefreshCw className={`h-3 w-3 ${isRefreshing ? "animate-spin" : ""}`} aria-hidden="true" /> Refrescar Atenciones
            </button>
          )}
        </div>
      </div>

      {stateUnverified && (
        <div role="alert" className="flex items-center gap-1.5 border-b border-status-draft-border bg-status-draft-bg px-3 py-1.5 text-xs font-medium text-status-draft-text">
          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
          No se pudo verificar el estado de facturación. Se muestra la lista según el historial; revise antes de facturar.
        </div>
      )}
      {hiddenInvoiced > 0 && (
        <div className="border-b border-grid-line px-3 py-1 text-2xs text-muted">
          {hiddenInvoiced} {hiddenInvoiced === 1 ? "facturada oculta" : "facturadas ocultas"}
        </div>
      )}

      <div role="tablist" aria-label="Filtro de la cola" className="flex shrink-0 items-center gap-1 border-b border-grid-line px-3 py-1.5">
        {QUEUE_FILTER_OPTIONS.map((opt) => {
          const active = queueFilter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => { setQueueFilter(opt.id); setPage(1); }}
              className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${active ? "border-clinical-blue bg-clinical-blue text-white" : "border-grid-line text-muted hover:bg-cool-grey"}`}
            >
              {opt.label} ({counts[opt.id]})
            </button>
          );
        })}
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <table className="w-full table-fixed border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-pure-white">
            <tr className="border-b border-grid-line">
              <SortableHeader label="Consulta" column="id" sort={sort} onSort={handleSort} className={TH} />
              <SortableHeader label="Cliente" column="clientName" sort={sort} onSort={handleSort} className={TH} />
              <SortableHeader label="Paciente" column="patientName" sort={sort} onSort={handleSort} className={TH} />
              <SortableHeader label="Total" column="total" sort={sort} onSort={handleSort} className={TH} />
              <SortableHeader label="Pago" column="paymentMethod" sort={sort} onSort={handleSort} className={TH} />
              <SortableHeader label="Fecha" column="createdAt" sort={sort} onSort={handleSort} className={TH} />
              <th className={`${TH} font-semibold text-muted`}>Estado</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {pagedRows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-muted">
                  {isInitialLoading ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      Cargando consultas desde Provet…
                    </span>
                  ) : search.trim() ? (
                    "Sin resultados para la búsqueda."
                  ) : queueFilter === "closed" ? (
                    "Sin consultas por facturar."
                  ) : queueFilter === "pending" ? (
                    "Sin consultas en curso en Provet."
                  ) : (
                    "Sin consultas pendientes."
                  )}
                </td>
              </tr>
            ) : (
              pagedRows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-grid-line hover:bg-cool-grey"
                >
                  <td className="truncate px-3 py-2 font-medium text-slate-text" title={row.id}>
                    {row.id}
                  </td>
                  <td className="border-l border-grid-line px-3 py-2">
                    <div className="truncate text-slate-text" title={row.clientName}>
                      {row.clientName}
                    </div>
                    <div className="truncate text-muted" title={row.clientDoc}>
                      {row.clientDoc}
                    </div>
                  </td>
                  <td className="border-l border-grid-line px-3 py-2 text-slate-text">
                    {row.patientName}
                  </td>
                  <td className="border-l border-grid-line px-3 py-2 font-medium text-slate-text">
                    {/* C-3(c): must go through formatCOP like every other
                        rendering of this same amount (the drawer's "Monto
                        pagado", the mismatch/reversal badges below). Printing
                        the raw float here made 33.5 read as "33.5" in this
                        column and "$34" in the drawer for the identical
                        consultation. */}
                    {formatCOP(row.total)}
                    {/* C-11: the disagreement is shown where the number is, not
                        as a separate badge, so the two amounts sit side by side. */}
                    {row.totalMismatch && (
                      <div
                        className="mt-0.5 inline-flex items-center gap-0.5 text-2xs font-medium text-status-rejected-text"
                        title={`La factura de Provet dice ${formatCOP(row.totalMismatch.expectedTotal)} y sus líneas suman ${formatCOP(row.totalMismatch.itemsTotal)}.`}
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        Líneas: {formatCOP(row.totalMismatch.itemsTotal)}
                      </div>
                    )}
                    {/* C-16: NOT a mismatch — factura y nota crédito se cancelan a
                        la fecha. Distinto de totalMismatch a propósito: aquí los
                        dos importes de Provet son correctos, no hay nada que revisar. */}
                    {row.fullyReversed && (
                      <div
                        className="mt-0.5 inline-flex items-center gap-0.5 text-2xs font-medium text-status-draft-text"
                        title="Esta consulta fue facturada y luego revertida por completo con una nota crédito por el mismo importe. No hay nada que emitir."
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        Revertida (nota crédito)
                      </div>
                    )}
                    {/* C-18: not a mismatch either — items/total agree exactly
                        (items are the ordinaria's rows alone), but Provet
                        already refunded part of this consultation, so it
                        still needs review before the ordinaria can be
                        emitted at its gross amount. */}
                    {row.hasCreditNote && !row.totalMismatch && !row.fullyReversed && (
                      <div
                        className="mt-0.5 inline-flex items-center gap-0.5 text-2xs font-medium text-status-rejected-text"
                        title="Esta consulta tiene una nota crédito real de Provet asociada. Revísela antes de emitir la factura ordinaria."
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        Nota crédito asociada
                      </div>
                    )}
                  </td>
                  <td className="border-l border-grid-line px-3 py-2 text-slate-text">
                    {row.paymentMethod}
                  </td>
                  <td className="border-l border-grid-line px-3 py-2 text-muted">
                    {formatDate(row.createdAt)}
                  </td>
                  <td className="border-l border-grid-line px-3 py-2 text-center">
                    <div className="flex flex-col items-center gap-1">
                      <QueueStateBadge queueState={row.queueState} />
                      {row.provetStatus === "pending" && (
                        <span className="inline-flex items-center gap-0.5 text-2xs text-muted">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          Sin finalizar en Provet
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="border-l border-grid-line px-3 py-2 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        try { onInvoiceClick?.(row.id); }
                        catch (err) { console.error("[ConsultationQueue] Failed to open Quick-Edit drawer for", row.id, err); }
                      }}
                      // C-15: a totalMismatch no longer blocks opening the
                      // drawer — the clinic needs to get IN to review the
                      // lines and confirm the neto (checkbox) before that
                      // gate applies. Blocking entry here made the checkbox
                      // built into QuickEditDrawer unreachable: this bug was
                      // caught in manual verification, not by any gate/test,
                      // because nothing here is testable without jsdom.
                      // fullyReversed keeps hard-blocking: there is nothing
                      // to review or confirm, by design.
                      disabled={disableActions || row.fullyReversed || row.provetStatus === "pending" || !row.queueState || !canBillState(row.queueState.state)}
                      title={
                        row.provetStatus === "pending"
                          ? "La factura de esta consulta no está finalizada en Provet (la venta sigue abierta). Se factura cuando se finalice."
                          : !row.queueState
                          ? UNVERIFIED_ROW_TITLE
                          : !canBillState(row.queueState.state)
                          ? row.queueState.message ?? "Esta consulta no se puede facturar en este momento."
                          : row.queueState?.state === "EN_EDICION"
                          ? "Otro puesto la tiene abierta. Puede facturar, pero confirme que no la esté editando otra persona."
                          : row.totalMismatch
                          ? "Los totales de Provet no cuadran para esta consulta. Revise las líneas y confirme el neto en el panel antes de emitir."
                          : row.hasCreditNote
                          ? "Esta consulta tiene una nota crédito real de Provet asociada. Revise y confirme el neto en el panel antes de emitir."
                          : row.fullyReversed
                          ? "Esta consulta fue facturada y luego revertida por completo (nota crédito por el mismo importe). No hay nada que facturar."
                          : undefined
                      }
                      className="inline-flex items-center gap-1 rounded-md bg-clinical-blue px-2 py-1 text-xs font-semibold text-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <FileText className="h-3 w-3" aria-hidden="true" />
                      Facturar
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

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