"use client";

import { formatListTime } from "@/hooks/queueConnectionNotice";
import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Info, Loader2, RefreshCw, Search } from "lucide-react";
import { QueueStateBadge } from "./QueueStateBadge";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { SortableHeader } from "./SortableHeader";
import { Pagination, PAGE_SIZE_OPTIONS, type PageSizeOption } from "./Pagination";
import { canBillState } from "@/mappers/queueStateWire";
import { nextSortState, sortRows, type SortState } from "@/mappers/tableSort";
import {
  formatCOP,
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

/** C-UX.3: «Por facturar» (Provet Finalizada) is the default; «En curso» are the not-yet-finalized sales; «Todas» hides nothing. */
export type QueueFilter = "closed" | "pending" | "all";
export const QUEUE_FILTER_OPTIONS: ReadonlyArray<{ id: QueueFilter; label: string }> = [
  { id: "closed", label: "Por facturar" },
  { id: "pending", label: "Sin finalizar en Provet" },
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
export const UNVERIFIED_ROW_TITLE = "No se pudo comprobar el estado de esta consulta. No se puede facturar hasta confirmar con el servidor que nadie la facturó.";

/** «18/10» y «10:12» en hora de Colombia (UTC-5): la fecha en la cola va sin año y con la hora, para distinguir las del mismo día. */
export function formatQueueDate(value: Date): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).formatToParts(new Date(value));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: `${get("day")}/${get("month")}`, time: `${get("hour")}:${get("minute")}` };
}

type SortColumn = "id" | "clientName" | "patientName" | "total" | "paymentMethod" | "createdAt";
const SORT_EXTRACT: Record<SortColumn, (r: ConsultationQueueRow) => string | number | Date> = {
  id: (r) => r.id,
  clientName: (r) => r.clientName,
  patientName: (r) => r.patientName,
  total: (r) => r.total,
  paymentMethod: (r) => r.paymentMethod,
  createdAt: (r) => r.createdAt,
};

const COLUMNS = 8;
const TH = "px-2.5 py-2 text-left text-xs font-semibold text-muted";
const TD = "px-2.5 py-2.5 align-top";

function queueSubtitle(filter: QueueFilter, counts: Record<QueueFilter, number>, searching: boolean, shown: number, syncWindowDays?: number | null, listAsOf?: number | null): string {
  if (searching) return `${shown} ${shown === 1 ? "resultado" : "resultados"}`;
  const n = counts[filter];
  const base = filter === "closed" ? `${n} por facturar` : filter === "pending" ? `${n} sin finalizar` : `${n} ${n === 1 ? "consulta" : "consultas"}`;
  const withWindow = syncWindowDays ? `${base} · últimos ${syncWindowDays} días` : base;
  return listAsOf ? `${withWindow} · lista de las ${formatListTime(listAsOf)}` : withWindow;
}

/** Q-05: vacío tranquilo, con la causa y qué hacer (nunca «Sin consultas pendientes» para «Todas»). */
function QueueEmpty({ filter, search, counts, refreshSeconds, syncWindowDays, connectionIssue, onClearSearch }: { connectionIssue?: boolean; filter: QueueFilter; search: string; counts: Record<QueueFilter, number>; refreshSeconds?: number; syncWindowDays?: number | null; onClearSearch: () => void }) {
  if (search.trim()) {
    return (
      <EmptyState
        icon={<Search />}
        title={`Sin resultados para «${search.trim()}»`}
        action={<Button variant="secondary" size="sm" onClick={onClearSearch}>Borrar búsqueda</Button>}
      >
        Revise el nombre o el número de consulta, o borre la búsqueda.
      </EmptyState>
    );
  }
  const auto = refreshSeconds ? `La lista se actualiza sola cada ${refreshSeconds} segundos.` : "La lista se actualiza sola.";
  if (connectionIssue) {
    return (
      <EmptyState icon={<Info />} title="No se pudo traer la lista de consultas">
        <span className="flex flex-col gap-1">
          <span>No sabemos si hay consultas por facturar. Revise el aviso de arriba.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  if (filter === "closed") {
    const waiting = counts.pending;
    return (
      <EmptyState icon={<CheckCircle2 />} title="No hay consultas por facturar">
        <span className="flex flex-col gap-1">
          <span>
            Todo lo finalizado en Provet ya está facturado.
            {waiting > 0 && ` Hay ${waiting} ${waiting === 1 ? "consulta sin finalizar" : "consultas sin finalizar"} en Provet.`}
          </span>
          <span>Si esperaba ver consultas, avise a administración.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  if (filter === "pending") {
    return (
      <EmptyState icon={<CheckCircle2 />} title="No hay consultas sin finalizar en Provet">
        <span className="flex flex-col gap-1">
          <span>Las ventas abiertas en Provet aparecen aquí hasta que las finalicen.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  return (
    <EmptyState icon={<Info />} title="No hay consultas">
      <span className="flex flex-col gap-1">
        <span>Provet no devolvió consultas{syncWindowDays ? ` de los últimos ${syncWindowDays} días` : ""}. Si esperaba ver consultas, avise a administración.</span>
        <span className="text-xs">{auto}</span>
      </span>
    </EmptyState>
  );
}

export function ConsultationQueue({ rows, onInvoiceClick, isRefreshing, isInitialLoading, disableActions, onRefresh, syncWindowDays, hiddenInvoiced = 0, stateUnverified = false, onShowHistory, isAdmin = false, refreshSeconds, listAsOf = null, connectionIssue = false }: ConsultationQueueProps) {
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
  const loadingEmpty = pagedRows.length === 0 && isInitialLoading;
  const showEmpty = pagedRows.length === 0 && !isInitialLoading;
  const clearSearch = () => { setSearch(""); setPage(1); };

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-md border border-grid-line bg-pure-white">
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-grid-line px-4 py-2.5">
        <h2 className="text-base font-semibold text-slate-text">Cola de consultas</h2>
        <span className="flex items-center gap-1.5 text-[13px] text-muted">
          {loadingEmpty ? (
            <>
              <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
              Trayendo consultas de Provet…
            </>
          ) : (
            queueSubtitle(queueFilter, counts, search.trim() !== "", filtered.length, syncWindowDays, listAsOf)
          )}
        </span>
        <span className="flex-1" />
        <label className="relative min-w-[200px] max-sm:w-full max-sm:basis-full sm:flex-[0_1_340px]">
          <span className="sr-only">Buscar en la cola</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Cliente, paciente o n.º de consulta"
            className="h-8 w-full rounded-md border border-input-border bg-pure-white pl-8 pr-2.5 text-[13px] text-slate-text placeholder:text-muted"
          />
        </label>
        {onRefresh && (
          <Button variant="secondary" onClick={onRefresh} disabled={isRefreshing || loadingEmpty}>
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" /> Actualizar desde Provet
          </Button>
        )}
      </div>

      {stateUnverified && (
        <div role="alert" className="flex items-center gap-1.5 border-b border-status-draft-border bg-status-draft-bg px-4 py-1.5 text-xs font-medium text-status-draft-text">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          No se pudo verificar el estado de facturación. Se muestra la lista según el historial; revise antes de facturar.
        </div>
      )}

      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-grid-line px-4 py-2">
        <SegmentedControl
          label="Filtrar la cola"
          value={queueFilter}
          onChange={(id) => { setQueueFilter(id); setPage(1); }}
          options={QUEUE_FILTER_OPTIONS.map((opt) => ({ value: opt.id, label: `${opt.label}${loadingEmpty ? "" : ` (${counts[opt.id]})`}` }))}
        />
        {queueFilter === "pending" && (
          <span className="flex items-center gap-1.5 text-[13px] text-muted">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            La venta sigue abierta en Provet. Cuando la finalicen allá, pasan solas a «Por facturar».
          </span>
        )}
        <span className="flex-1" />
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
      </div>

      <div className="scrollbar-thin flex-1 overflow-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead className="sticky top-0 z-10 bg-cool-grey">
            <tr className="border-b border-row-line">
              <SortableHeader label="Consulta" column="id" sort={sort} onSort={handleSort} className={TH} />
              <SortableHeader label="Cliente" column="clientName" sort={sort} onSort={handleSort} className={TH} />
              <SortableHeader label="Paciente" column="patientName" sort={sort} onSort={handleSort} className={TH} />
              <SortableHeader label="Total" column="total" sort={sort} onSort={handleSort} className={`${TH} text-right`} align="right" />
              <SortableHeader label="Pago" column="paymentMethod" sort={sort} onSort={handleSort} className={TH} />
              <SortableHeader label="Fecha" column="createdAt" sort={sort} onSort={handleSort} className={TH} />
              <th className={TH}>Estado</th>
              <th className={TH}><span className="sr-only">Acción</span></th>
            </tr>
          </thead>
          {loadingEmpty ? (
            <TableSkeleton rows={10} columns={COLUMNS} label="Cargando consultas desde Provet…" />
          ) : (
          <tbody>
            {pagedRows.map((row) => {
              const date = formatQueueDate(row.createdAt);
              // Q-04: una venta abierta en Provet no se factura; la fila lo dice (antes solo el title del botón).
              const openInProvet = row.provetStatus === "pending" && (!row.queueState || row.queueState.state === "PENDIENTE");
              return (
                <tr
                  key={row.id}
                  className="group border-b border-row-line hover:bg-row-hover focus-within:bg-row-hover"
                >
                  <td className={`${TD} whitespace-nowrap font-semibold text-slate-text group-focus-within:shadow-[inset_3px_0_0_#0052CC]`} title={row.id}>
                    #{row.id}
                  </td>
                  <td className={TD}>
                    <div className="max-w-[190px] truncate text-slate-text" title={row.clientName}>
                      {row.clientName}
                    </div>
                    <div className="max-w-[190px] truncate text-xs text-muted" title={row.clientDoc}>
                      {row.clientDoc}
                    </div>
                  </td>
                  <td className={`${TD} text-slate-text`}>
                    {row.patientName}
                  </td>
                  <td className={`${TD} whitespace-nowrap text-right font-medium tabular-nums text-slate-text`}>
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
                        className="mt-0.5 flex items-center justify-end gap-0.5 text-xs font-medium text-status-rejected-text"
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
                        className="mt-0.5 flex items-center justify-end gap-0.5 text-xs font-medium text-status-draft-text"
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
                        className="mt-0.5 flex items-center justify-end gap-0.5 text-xs font-medium text-status-rejected-text"
                        title="Esta consulta tiene una nota crédito real de Provet asociada. Revísela antes de emitir la factura ordinaria."
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        Nota crédito asociada
                      </div>
                    )}
                  </td>
                  <td className={`${TD} text-slate-text`}>
                    {row.paymentMethod}
                  </td>
                  <td className={`${TD} whitespace-nowrap text-slate-text`}>
                    {date.day} <span className="text-muted">{date.time}</span>
                  </td>
                  <td className={TD}>
                    {openInProvet ? (
                      <div className="flex flex-col items-start gap-1">
                        <Badge tone="warn" icon={<Clock className="h-3 w-3" aria-hidden="true" />}>Sin finalizar en Provet</Badge>
                        <span className="text-xs text-muted">Finalícela en Provet para facturar</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-start gap-1">
                        <QueueStateBadge queueState={row.queueState} isAdmin={isAdmin} />
                        {row.provetStatus === "pending" && (
                          <span className="inline-flex items-center gap-0.5 text-xs text-muted">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            Sin finalizar en Provet
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className={`${TD} text-right`}>
                    <Button
                      variant="primary"
                      size="sm"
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
                    >
                      Facturar
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          )}
        </table>
        {showEmpty && <QueueEmpty connectionIssue={connectionIssue} filter={queueFilter} search={search} counts={counts} refreshSeconds={refreshSeconds} syncWindowDays={syncWindowDays} onClearSearch={clearSearch} />}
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
