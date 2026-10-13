"use client";

import { useMemo } from "react";
import { Ban, Code, Eye, FileText, Loader2, RefreshCw } from "lucide-react";
import { StatusBadge } from "./StatusBadge";
import { HistoryFilterBar } from "./HistoryFilterBar";
import { SortableHeader } from "./SortableHeader";
import type { SortState } from "@/mappers/tableSort";
import { Pagination } from "./Pagination";
import {
  buildInvoiceHistory,
  canCheckDian,
  formatDianCheckedAgo,
  type HistoryStatusFilter,
  type InvoiceHistoryEntry,
  type InvoiceHistoryRow,
} from "@/mappers/invoiceHistory";
import type { HistoryPageSize, HistorySortColumn } from "@/mappers/invoiceHistoryPage";
import {
  formatDate,
  type ConsultationQueueRow,
} from "@/mappers/consultationQueue";

const COLUMNS = [
  "Factura",
  "Cliente",
  "Paciente",
  "Total",
  "Pago",
  "Emitida",
  "Emitida por",
  "Anulada por",
  "Estado DIAN",
  "PDF/XML",
] as const;

type SortColumn = HistorySortColumn;

interface InvoiceHistoryProps {
  /** The page the server answered (task 13.13): filter, order and slice happen in SQL. */
  entries: InvoiceHistoryEntry[];
  rows: ConsultationQueueRow[];
  total: number;
  page: number;
  pageSize: number;
  status: HistoryStatusFilter;
  /** What the search box shows; the hook debounces it before it reaches the server. */
  search: string;
  sort: SortState<SortColumn> | null;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: HistoryPageSize) => void;
  onStatusChange: (status: HistoryStatusFilter) => void;
  onSearchChange: (value: string) => void;
  onSort: (column: SortColumn) => void;
  isLoading?: boolean;
  /** Read failure: shown instead of «Sin facturas», which would be a false "nothing issued". */
  loadError?: string | null;
  /** Rows the server dropped as invalid. */
  notice?: string | null;
  busyDownload?: { invoiceId: string; format: "pdf" | "xml" } | null;
  onDownload?: (invoiceId: string, format: "pdf" | "xml") => void;
  onAnnul?: (invoiceId: string) => void;
  onViewSnapshot?: (row: InvoiceHistoryRow) => void;
  /** Manual DIAN status check (11.12). Without it the «Consultar DIAN» button is not shown. */
  onCheckDian?: (invoiceId: string) => void;
  busyDianCheck?: string | null;
  /** Injectable clock for «hace N min» (tests). */
  now?: Date;
}

/** Credit notes (full or partial) have no XML endpoint and cannot be annulled again (13.8). */
export function isCreditNoteKind(kind: InvoiceHistoryRow["documentKind"]): boolean {
  return kind === "credit_note" || kind === "partial_credit_note";
}

export function InvoiceHistory({
  entries,
  rows,
  total,
  page,
  pageSize,
  status,
  search,
  sort,
  onPageChange,
  onPageSizeChange,
  onStatusChange,
  onSearchChange,
  onSort,
  isLoading = false,
  loadError = null,
  notice = null,
  busyDownload = null,
  onDownload,
  onAnnul,
  onViewSnapshot,
  onCheckDian,
  busyDianCheck = null,
  now,
}: InvoiceHistoryProps) {
  const slice = useMemo(() => buildInvoiceHistory(entries, rows), [entries, rows]);

  const TH = "border-r border-grid-line px-3 py-2 text-left";

  const filtering = status !== "All" || search.trim() !== "";
  const emptyMsg = loadError
    ? loadError
    : isLoading
      ? "Cargando historial…"
      : filtering
        ? "Sin resultados para la búsqueda."
        : "Sin facturas emitidas.";

  return (
    <section className="flex h-[calc(100vh-120px)] flex-col rounded-md border border-grid-line bg-pure-white">
      <div className="border-b border-grid-line px-3 py-2">
        <h2 className="text-base font-semibold text-slate-text">Historial de Facturas</h2>
      </div>
      <HistoryFilterBar
        search={search}
        status={status}
        resultCount={total}
        onSearchChange={onSearchChange}
        onStatusChange={onStatusChange}
      />
      {loadError && slice.length > 0 && (
        <p role="alert" className="border-b border-grid-line px-3 py-1 text-xs text-status-rejected-text">{loadError}</p>
      )}
      {notice && <p role="status" className="border-b border-grid-line px-3 py-1 text-xs text-muted">{notice}</p>}
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <table className="w-full table-fixed border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-pure-white">
            <tr className="border-b border-grid-line">
              <SortableHeader label="Factura" column="invoiceId" sort={sort} onSort={onSort} className={TH} />
              <SortableHeader label="Cliente" column="clientName" sort={sort} onSort={onSort} className={TH} />
              <SortableHeader label="Paciente" column="patientName" sort={sort} onSort={onSort} className={TH} />
              <SortableHeader label="Total" column="total" sort={sort} onSort={onSort} className={TH} />
              <SortableHeader label="Pago" column="paymentMethod" sort={sort} onSort={onSort} className={TH} />
              <SortableHeader label="Emitida" column="emittedAt" sort={sort} onSort={onSort} className={TH} />
              <th className={`${TH} font-semibold text-muted`}>Emitida por</th>
              <th className={`${TH} font-semibold text-muted`}>Anulada por</th>
              <SortableHeader label="Estado DIAN" column="status" sort={sort} onSort={onSort} className={TH} />
              <th className="px-3 py-2 text-left font-semibold text-muted">PDF/XML</th>
            </tr>
          </thead>
          <tbody>
            {slice.length === 0 ? (
              <tr><td colSpan={COLUMNS.length} className="px-3 py-6 text-center text-muted">{emptyMsg}</td></tr>
            ) : (
              slice.map((r) => (
                <tr key={r.invoiceId} className="border-b border-grid-line hover:bg-cool-grey">
                  <td className="px-3 py-2 font-medium text-slate-text" title={r.invoiceId}>
                    {r.invoiceNumber ?? r.invoiceId}
                    {r.cufe ? (
                      <div className="truncate font-normal text-2xs text-muted" title={r.cufe}>CUFE: {r.cufe.slice(0, 12)}…</div>
                    ) : (
                      <div className="text-2xs text-muted">CUFE: —</div>
                    )}
                  </td>
                  <td className="border-l border-grid-line px-3 py-2">
                    <div className="truncate text-slate-text" title={r.clientName}>{r.clientName}</div>
                    <div className="truncate text-muted" title={r.clientDoc}>{r.clientDoc}</div>
                  </td>
                  <td className="border-l border-grid-line px-3 py-2 text-slate-text">{r.patientName}</td>
                  <td className="border-l border-grid-line px-3 py-2 font-medium text-slate-text">{r.total}</td>
                  <td className="border-l border-grid-line px-3 py-2 text-slate-text">{r.paymentMethod}</td>
                  <td className="border-l border-grid-line px-3 py-2 text-muted">{formatDate(r.emittedAt)}</td>
                  <td className="border-l border-grid-line px-3 py-2 text-slate-text">{r.emittedByName ?? "—"}</td>
                  <td className="border-l border-grid-line px-3 py-2 text-slate-text">{r.annulledByName ?? "—"}</td>
                  <td className="border-l border-grid-line px-3 py-2"><StatusBadge status={r.status} />
                    {r.status === "Rejected" && r.dianErrors && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-2xs text-status-rejected-text">Ver detalle del rechazo</summary>
                        <p className="mt-1 whitespace-pre-wrap break-words text-2xs text-slate-text">{r.dianErrors}</p>
                        <p className="mt-1 text-2xs text-muted">No la vuelva a emitir aquí: corríjala y reenvíela desde Siigo Nube.</p>
                      </details>
                    )}
                    {r.dianCheckedAt && (
                      <div className="text-2xs text-muted">Última consulta DIAN: {formatDianCheckedAgo(r.dianCheckedAt, now ?? new Date())}</div>
                    )}
                  </td>
                  <td className="border-l border-grid-line px-3 py-2">
                    <div className="flex items-center gap-1">
                      {onViewSnapshot && (
                        <button type="button" onClick={() => onViewSnapshot(r)} className="rounded-md border border-grid-line p-1 text-muted hover:bg-cool-grey hover:text-clinical-blue" aria-label="Ver datos enviados" title="Ver datos enviados">
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <button type="button" disabled={busyDownload?.invoiceId === r.invoiceId} onClick={() => onDownload?.(r.invoiceId, "pdf")} className="rounded-md border border-grid-line p-1 text-muted hover:bg-cool-grey hover:text-clinical-blue disabled:opacity-50" aria-label="Descargar PDF" title="Descargar PDF">
                        {busyDownload?.invoiceId === r.invoiceId && busyDownload.format === "pdf" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <FileText className="h-3.5 w-3.5" aria-hidden="true" />}
                      </button>
                      <button type="button" disabled={busyDownload?.invoiceId === r.invoiceId || r.status !== "Accepted" || isCreditNoteKind(r.documentKind)} onClick={() => onDownload?.(r.invoiceId, "xml")} className="rounded-md border border-grid-line p-1 text-muted hover:bg-cool-grey hover:text-clinical-blue disabled:opacity-50" aria-label="Descargar XML" title={isCreditNoteKind(r.documentKind) ? "El XML de la nota crédito no está disponible" : r.status === "Accepted" ? "Descargar XML" : "XML disponible solo tras ser aceptada por la DIAN"}>
                        {busyDownload?.invoiceId === r.invoiceId && busyDownload.format === "xml" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Code className="h-3.5 w-3.5" aria-hidden="true" />}
                      </button>
                      {onCheckDian && canCheckDian(r) && (
                        <button type="button" disabled={busyDianCheck === r.invoiceId} onClick={() => onCheckDian(r.invoiceId)} className="rounded-md border border-grid-line p-1 text-muted hover:bg-cool-grey hover:text-clinical-blue disabled:opacity-50" aria-label="Consultar DIAN" title="Consultar DIAN">
                          {busyDianCheck === r.invoiceId ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                        </button>
                      )}
                      {r.status === "Accepted" && !isCreditNoteKind(r.documentKind) && onAnnul && (
                        <button type="button" onClick={() => onAnnul(r.invoiceId)} className="rounded-md border border-grid-line p-1 text-muted hover:bg-cool-grey hover:text-status-rejected-text" aria-label="Anular factura" title="Anular factura">
                          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pageSize={pageSize} total={total} onPageChange={onPageChange} onPageSizeChange={(n) => onPageSizeChange(n as HistoryPageSize)} />
    </section>
  );
}