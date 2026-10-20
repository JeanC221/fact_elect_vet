"use client";

import { useMemo, useState } from "react";
import { Code, Eye, FileText, Loader2, OctagonAlert, RefreshCw, Search } from "lucide-react";
import { formatListTime } from "@/hooks/queueConnectionNotice";
import { StatusBadge } from "./StatusBadge";
import { HistoryFilterBar, STATUS_LABELS } from "./HistoryFilterBar";
import { SortableHeader } from "./SortableHeader";
import type { SortState } from "@/mappers/tableSort";
import { Pagination } from "./Pagination";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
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
  formatCOP,
  type ConsultationQueueRow,
} from "@/mappers/consultationQueue";

const COLUMNS = 10;
const TH = "px-2.5 py-2 text-left text-xs font-semibold text-muted";
const TD = "px-2.5 py-1.5 align-middle";
const NOTE = "mt-0.5 max-w-[190px] truncate text-xs font-normal text-muted";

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
  /** First load (no page yet): skeleton rows. */
  isLoading?: boolean;
  /** H-02: a page or filter change while a page is already shown — the table dims and says «Actualizando…». */
  isRefreshing?: boolean;
  /** Read failure: shown instead of «Todavía no hay documentos», which would be a false "nothing issued". */
  loadError?: string | null;
  /** H-04: «Reintentar ahora» re-reads the current page (the hook's `reload`). */
  onRetry?: () => void;
  /** H-04: when the rows on screen were read (ms); shown as «Datos de las 10:41» while the last read failed. */
  loadedAt?: number | null;
  /** H-03: clears the status filter and the search together. */
  onClearFilters?: () => void;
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

/** H-01: lo que el documento es, debajo del número («Factura», «Nota crédito», «Nota crédito parcial»). */
export function documentKindLabel(kind: InvoiceHistoryRow["documentKind"]): string {
  if (kind === "credit_note") return "Nota crédito";
  if (kind === "partial_credit_note") return "Nota crédito parcial";
  return "Factura";
}

/** «17/10/26» en hora de Colombia (UTC-5). */
export function formatHistoryDate(value: Date): string {
  const parts = new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "America/Bogota" }).formatToParts(new Date(value));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")}/${get("month")}/${get("year")}`;
}

/**
 * H-01: total con formato de pesos; las notas crédito van con «−». El historial copia el formulario de la factura
 * original en la nota crédito PARCIAL (`buildPartialCreditNoteEntry`), así que su valor real no está aquí: «—» en
 * lugar de mostrar el total de otra cosa.
 */
export function historyTotalText(r: Pick<InvoiceHistoryRow, "total" | "documentKind">): string {
  if (r.documentKind === "partial_credit_note") return "—";
  return `${r.documentKind === "credit_note" ? "− " : ""}${formatCOP(r.total)}`;
}

/** H-03: qué filtro dejó la tabla vacía, en palabras («No hay documentos anulados con «Martínez».»). */
export function noMatchText(status: HistoryStatusFilter, search: string): string {
  const q = search.trim();
  const byStatus = status !== "All";
  const label = STATUS_LABELS[status].toLowerCase();
  if (byStatus && q) return `No hay documentos ${label} con «${q}».`;
  if (byStatus) return `No hay documentos ${label}.`;
  return `No hay documentos con «${q}».`;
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
  isRefreshing = false,
  loadError = null,
  onRetry,
  loadedAt = null,
  onClearFilters,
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
  // H-05: the reason of a rejection is the most important thing in the row, so it opens by itself; this only closes it.
  const [closedReasons, setClosedReasons] = useState<ReadonlySet<string>>(new Set());
  const toggleReason = (id: string) =>
    setClosedReasons((cur) => {
      const next = new Set(cur);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const filtering = status !== "All" || search.trim() !== "";
  const initialLoading = isLoading && slice.length === 0;
  const stale = loadError !== null && slice.length > 0;

  const subtitle = initialLoading ? (
    <>
      <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
      Cargando…
    </>
  ) : (
    <>
      {total} {total === 1 ? "documento" : "documentos"}
      {isRefreshing && (
        <span className="flex items-center gap-1" role="status">
          · <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" /> Actualizando…
        </span>
      )}
      {stale && loadedAt !== null && ` · Datos de las ${formatListTime(loadedAt)}`}
    </>
  );

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-md border border-grid-line bg-pure-white">
      <HistoryFilterBar
        search={search}
        status={status}
        subtitle={subtitle}
        onSearchChange={onSearchChange}
        onStatusChange={onStatusChange}
      />
      {loadError && (
        <div className="shrink-0 border-b border-grid-line p-3">
          <Alert
            tone="err"
            icon={<OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
            title="No se pudo cargar el historial"
            actions={onRetry && (
              <Button variant="secondary" size="sm" onClick={onRetry}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Reintentar ahora
              </Button>
            )}
          >
            {loadError}
          </Alert>
        </div>
      )}
      {notice && <p role="status" className="border-b border-grid-line px-4 py-1.5 text-[13px] text-muted">{notice}</p>}
      <div className={`scrollbar-thin flex-1 overflow-auto ${stale || isRefreshing ? "opacity-60" : ""}`}>
        <table className="w-full border-collapse text-[13px]" aria-busy={initialLoading || isRefreshing}>
          <thead className="sticky top-0 z-10 bg-cool-grey">
            <tr className="border-b border-grid-line">
              <SortableHeader label="Documento" column="invoiceId" sort={sort} onSort={onSort} className={TH} />
              <SortableHeader label="Cliente" column="clientName" sort={sort} onSort={onSort} className={TH} />
              <SortableHeader label="Paciente" column="patientName" sort={sort} onSort={onSort} className={TH} />
              <SortableHeader label="Total" column="total" sort={sort} onSort={onSort} className={`${TH} text-right`} align="right" />
              <SortableHeader label="Pago" column="paymentMethod" sort={sort} onSort={onSort} className={TH} />
              <SortableHeader label="Emitida" column="emittedAt" sort={sort} onSort={onSort} className={TH} />
              <th className={TH}>Emitida por</th>
              <th className={TH}>Anulada por</th>
              <SortableHeader label="Estado en la DIAN" column="status" sort={sort} onSort={onSort} className={TH} />
              <th className={`${TH} text-right`}>Acciones</th>
            </tr>
          </thead>
          {initialLoading ? (
            <TableSkeleton rows={10} columns={COLUMNS} label="Cargando el historial…" />
          ) : (
            <tbody>
              {slice.map((r) => {
                const busyRow = busyDownload?.invoiceId === r.invoiceId;
                const creditNote = isCreditNoteKind(r.documentKind);
                const showReason = r.status === "Rejected" && !!r.dianErrors;
                const reasonOpen = showReason && !closedReasons.has(r.invoiceId);
                const checkedAgo = r.dianCheckedAt ? formatDianCheckedAgo(r.dianCheckedAt, now ?? new Date()) : null;
                return [
                  <tr key={r.invoiceId} className={`h-11 hover:bg-cool-grey ${reasonOpen ? "" : "border-b border-grid-line"}`}>
                    <td className={`${TD} whitespace-nowrap font-semibold text-slate-text`} title={r.invoiceId}>
                      {r.invoiceNumber ?? r.invoiceId}
                      <div className={NOTE}>{documentKindLabel(r.documentKind)}</div>
                    </td>
                    <td className={TD}>
                      <div className="max-w-[190px] truncate text-slate-text" title={r.clientName}>{r.clientName}</div>
                      <div className={NOTE} title={r.clientDoc}>{r.clientDoc}</div>
                    </td>
                    <td className={`${TD} text-slate-text`}>{r.patientName}</td>
                    <td
                      className={`${TD} whitespace-nowrap text-right font-medium tabular-nums text-slate-text`}
                      title={r.documentKind === "partial_credit_note" ? "El valor de esta nota crédito parcial está en Siigo Nube." : undefined}
                    >
                      {historyTotalText(r)}
                    </td>
                    <td className={`${TD} text-slate-text`}>{r.paymentMethod}</td>
                    <td className={`${TD} whitespace-nowrap text-slate-text`}>{formatHistoryDate(r.emittedAt)}</td>
                    <td className={`${TD} text-slate-text`}>{r.emittedByName ?? <span className="text-muted">—</span>}</td>
                    <td className={`${TD} text-slate-text`}>{r.annulledByName ?? <span className="text-muted">—</span>}</td>
                    <td className={TD}>
                      <StatusBadge status={r.status} />
                      {showReason && (
                        <button
                          type="button"
                          onClick={() => toggleReason(r.invoiceId)}
                          aria-expanded={reasonOpen}
                          className="mt-0.5 block text-xs text-clinical-blue underline-offset-2 hover:underline"
                        >
                          {reasonOpen ? "Ocultar motivo" : "Ver motivo y qué hacer"}
                        </button>
                      )}
                      {r.status === "Draft" && checkedAgo && <div className={NOTE}>consultada {checkedAgo}</div>}
                    </td>
                    <td className={`${TD} text-right`}>
                      <div className="flex items-center justify-end gap-1">
                        {onViewSnapshot && (
                          <Button variant="icon" size="sm" onClick={() => onViewSnapshot(r)} aria-label="Ver lo que se envió" title="Ver lo que se envió">
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        )}
                        <Button variant="icon" size="sm" disabled={busyRow} onClick={() => onDownload?.(r.invoiceId, "pdf")} aria-label="Descargar PDF" title="Descargar PDF">
                          {busyRow && busyDownload?.format === "pdf" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> : <FileText className="h-4 w-4" aria-hidden="true" />}
                        </Button>
                        <Button variant="icon" size="sm" disabled={busyRow || r.status !== "Accepted" || creditNote} onClick={() => onDownload?.(r.invoiceId, "xml")} aria-label="Descargar XML" title={creditNote ? "El XML de la nota crédito no está disponible" : r.status === "Accepted" ? "Descargar XML" : "El XML está disponible solo después de que la DIAN acepte el documento"}>
                          {busyRow && busyDownload?.format === "xml" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> : <Code className="h-4 w-4" aria-hidden="true" />}
                        </Button>
                        {onCheckDian && canCheckDian(r) && (
                          <Button variant="icon" size="sm" disabled={busyDianCheck === r.invoiceId} onClick={() => onCheckDian(r.invoiceId)} aria-label="Preguntar a la DIAN" title="Preguntar a la DIAN cómo va este documento">
                            {busyDianCheck === r.invoiceId ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
                          </Button>
                        )}
                        {r.status === "Accepted" && !creditNote && onAnnul && (
                          <>
                            <span className="mx-1 h-5 w-px bg-grid-line" aria-hidden="true" />
                            <Button variant="ghost" size="sm" onClick={() => onAnnul(r.invoiceId)} aria-label="Anular factura" title="Anular factura" className="px-1.5 text-danger hover:bg-status-rejected-bg hover:text-danger-hover">
                              Anular
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>,
                  reasonOpen && (
                    <tr key={`${r.invoiceId}-motivo`} className="border-b border-grid-line">
                      <td colSpan={COLUMNS} className="px-3 pb-3 pt-1">
                        <div className="rounded-md border border-status-rejected-border bg-status-rejected-bg px-3 py-2.5 text-status-rejected-text">
                          <div className="font-semibold">Por qué la rechazó</div>
                          <div className="mt-1.5 rounded-md border border-grid-line bg-pure-white px-3 py-2 text-slate-text">
                            <div className="text-xs font-semibold text-muted">Mensaje de la DIAN (textual)</div>
                            <p className="mt-0.5 whitespace-pre-wrap break-words font-mono text-[13px]">{r.dianErrors}</p>
                          </div>
                          <p className="mt-2">
                            <b>Qué hacer:</b> corrija los datos y reenvíela desde Siigo Nube. Aquí no se emite de nuevo.
                            {checkedAgo && ` Última consulta a la DIAN: ${checkedAgo}.`}
                          </p>
                        </div>
                      </td>
                    </tr>
                  ),
                ];
              })}
            </tbody>
          )}
        </table>
        {!initialLoading && slice.length === 0 && !loadError && (
          filtering ? (
            <EmptyState
              icon={<Search />}
              title="Ningún documento coincide"
              action={onClearFilters && <Button variant="secondary" size="sm" onClick={onClearFilters}>Quitar filtro y búsqueda</Button>}
            >
              {noMatchText(status, search)}
            </EmptyState>
          ) : (
            <EmptyState icon={<FileText />} title="Todavía no hay documentos">
              Las facturas y notas crédito que se emitan desde la app aparecen aquí.
            </EmptyState>
          )
        )}
      </div>
      <Pagination page={page} pageSize={pageSize} total={total} onPageChange={onPageChange} onPageSizeChange={(n) => onPageSizeChange(n as HistoryPageSize)} />
    </section>
  );
}
