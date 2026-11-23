"use client";

import { createPortal } from "react-dom";
import { TH_CLASS, THEAD_CLASS, THEAD_ROW_CLASS } from "./tableHeadStyle";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useIsReadOnlyViewport } from "@/hooks/useIsReadOnlyViewport";
import { Ban, Check, Code, Eye, FileText, Loader2, MoreHorizontal, Monitor, OctagonAlert, Receipt, RefreshCw, Search } from "lucide-react";
import { formatListTime } from "@/hooks/queueConnectionNotice";
import { StatusBadge } from "./StatusBadge";
import { dianPendingNote, rejectionNote, type StateNote } from "@/mappers/dianStateNote";
import { Badge } from "@/components/ui/Badge";
import { HistoryFilterBar, STATUS_LABELS } from "./HistoryFilterBar";
import { SortableHeader } from "./SortableHeader";
import type { SortState } from "@/mappers/tableSort";
import { Pagination } from "./Pagination";
import { Alert } from "@/components/ui/Alert";
import { ReceiptRowActions } from "@/components/ReceiptRowActions";
import { ReceiptsPendingTable } from "@/components/ReceiptsPendingTable";
import { RejectionReason } from "@/components/RejectionReason";
import { RECEIPTS_EMPTY_BODY, RECEIPTS_EMPTY_TITLE, isReceiptPending, receiptChip, type ReceiptChip } from "@/mappers/receiptsPending";
import { paymentModeLabel } from "@/mappers/paymentMode";
import { creditModeBlockView } from "@/mappers/creditModeView";
import { StaffName } from "@/components/StaffBadge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import {
  buildInvoiceHistory, formatDianCheckedAgo,
  type HistoryStatusFilter,
  type InvoiceHistoryEntry,
  type InvoiceHistoryRow,
} from "@/mappers/invoiceHistory";
import type { HistoryPageSize, HistorySortColumn } from "@/mappers/invoiceHistoryPage";
import { HISTORY_NO_DATA_SUBTITLE, historyHasNoData } from "@/mappers/uxEstados";
import { formatCOP, type ConsultationQueueRow } from "@/mappers/consultationQueue";
import { siigoDocLabel } from "@/mappers/siigoDocLabel";

const COLUMNS = 10;
const TH = TH_CLASS;
const TD = "px-2.5 py-1.5 align-middle";
const NOTE = "mt-0.5 max-w-[190px] truncate text-xs font-normal text-muted";
/**
 * T16 (R-05): bajo 1280 px Pago, Emitida, Emitida por y Anulada por dejan de ser columnas; bajo 1024 también Paciente.
 * Su dato baja como nota de otra celda (`XL_NOTE` / `LG_NOTE`), que se muestra justo cuando la columna se oculta.
 */
const XL_ONLY = "hidden xl:table-cell";
const LG_ONLY = "hidden lg:table-cell";
const XL_NOTE = `${NOTE} xl:hidden`;
const LG_NOTE = `${NOTE} lg:hidden`;
/** Celda de Acciones fija a la derecha: «Ver» y «PDF» no salen de la pantalla aunque la tabla desplace. */
const STICKY_ACTIONS = "sticky right-0 bg-pure-white group-hover:bg-cool-grey";

type SortColumn = HistorySortColumn;

interface InvoiceHistoryProps {
  /** The page the server answered (task 13.13): filter, order and slice happen in SQL. */
  entries: InvoiceHistoryEntry[];
  rows: ConsultationQueueRow[];
  /** Plan O · O9: every credit invoice still waiting for its receipt (all pages); feeds the «Recibos por hacer» filter. */
  receipts?: { count: number; total: number };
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
  /** H-07: «Ir a Por facturar» in the empty state (absent = no button). */
  onGoToQueue?: () => void;
  /** Manual DIAN status check (11.12). Without it the «Consultar DIAN» button is not shown. */
  /** P4/A2 «Recibo hecho»: `true` when the server saved the mark. Absent = no button (phone, read-only). */
  onConfirmReceipt?: (invoiceId: string) => Promise<boolean>;
  /** Injectable clock for «hace N min» (tests). */
  now?: Date;
}

/** Credit notes (full or partial) have no XML endpoint and cannot be annulled again (13.8). */
export function isCreditNoteKind(kind: InvoiceHistoryRow["documentKind"]): boolean {
  return kind === "credit_note" || kind === "partial_credit_note";
}

/** «Pago»: cómo se emitió la factura (A crédito / De contado / Sin confirmar); una nota crédito no tiene modo: «—». */
const modeText = (r: Pick<InvoiceHistoryRow, "documentKind" | "paymentMode">): string => (isCreditNoteKind(r.documentKind) ? "—" : paymentModeLabel(r.paymentMode).text);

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
  if (r.documentKind === "partial_credit_note") return "Ver en Siigo";
  return `${r.documentKind === "credit_note" ? "− " : ""}${formatCOP(r.total)}`;
}

/** H-03: qué filtro dejó la tabla vacía, en palabras («No hay documentos anulados con «Martínez».»). */
export function noMatchText(status: HistoryStatusFilter, search: string): string {
  const q = search.trim();
  if (status === "Receipts") return q ? `No hay recibos por hacer con «${q}».` : "No hay recibos por hacer.";
  if (status === "ReceiptsDone") return q ? `No hay recibos hechos con «${q}».` : "Todavía no hay recibos hechos.";
  const byStatus = status !== "All";
  const label = STATUS_LABELS[status].toLowerCase();
  if (byStatus && q) return `No hay documentos ${label} con «${q}».`;
  if (byStatus) return `No hay documentos ${label}.`;
  return `No hay documentos con «${q}».`;
}

const NOTE_TONE = { muted: "text-muted", warn: "font-semibold text-status-draft-text", err: "text-status-rejected-text" } as const;
const noteLine = (n: StateNote | null) => n && <div className={`mt-0.5 max-w-[360px] whitespace-normal text-xs ${NOTE_TONE[n.tone]}`}>{n.text}</div>;
const LINK = "mt-0.5 block text-xs text-clinical-blue underline-offset-2 hover:underline";

/**
 * Estado en la DIAN de un documento: insignia, «Ver motivo» y, desde H-04, la línea que dice qué pasó y qué sigue («Esperando respuesta»,
 * «Rechazada»). Una sola fuente para la tabla y las tarjetas. `receipt`: el estado del recibo de abono de una factura a crédito (pendiente u hecho), junto a la insignia de la DIAN.
 */
function HistoryStatusContent({ r, reasonOpen, onToggleReason, now, receipt }: { r: InvoiceHistoryRow; reasonOpen: boolean; onToggleReason: (id: string) => void; now: Date; receipt?: ReceiptChip | null }) {
  const showReason = r.status === "Rejected" && !!r.dianErrors;
  return (
    <>
      <div className="flex flex-wrap items-center gap-1">
        <StatusBadge status={r.status} />
        {receipt && <Badge tone={receipt.tone} title={receipt.title} icon={<Receipt className="h-3 w-3" aria-hidden="true" />}>{receipt.text}</Badge>}
      </div>
      {showReason && (
        <button type="button" onClick={() => onToggleReason(r.invoiceId)} aria-expanded={reasonOpen} className={LINK}>
          {reasonOpen ? "Ocultar motivo" : "Ver motivo y qué hacer"}
        </button>
      )}
      {noteLine(dianPendingNote(r, now) ?? rejectionNote(r, reasonOpen))}
    </>
  );
}

/** «Ver lo que se envió» y «Descargar PDF»: lo único que el celular conserva de las acciones. Una sola fuente para la tabla y las tarjetas. */
function ViewAndPdfButtons({ r, busyRow, busyDownload, onViewSnapshot, onDownload }: { r: InvoiceHistoryRow; busyRow: boolean; busyDownload: { invoiceId: string; format: "pdf" | "xml" } | null; onViewSnapshot?: (row: InvoiceHistoryRow) => void; onDownload?: (invoiceId: string, format: "pdf" | "xml") => void }) {
  return (
    <>
      {onViewSnapshot && (
        <Button variant="icon" size="sm" className="max-lg:h-9 max-lg:w-9" onClick={() => onViewSnapshot(r)} aria-label="Ver lo que se envió" title="Ver lo que se envió">
          <Eye className="h-4 w-4" aria-hidden="true" />
        </Button>
      )}
      <Button variant="icon" size="sm" className="max-lg:h-9 max-lg:w-9 lg:w-auto lg:px-2" disabled={busyRow} onClick={() => onDownload?.(r.invoiceId, "pdf")} aria-label="Descargar PDF" title="Descargar PDF">
        {busyRow && busyDownload?.format === "pdf" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> : <FileText className="h-4 w-4" aria-hidden="true" />}
        <span className="hidden text-[13px] lg:inline" aria-hidden="true">PDF</span>
      </Button>
    </>
  );
}

interface MoreItem { key: string; label: string; icon: ReactNode; danger?: boolean; disabled?: boolean; onSelect: () => void }

/**
 * T16 (R-05b) + H-05: «⋯ Más acciones» en todos los anchos: «Ver» y «PDF» quedan a la vista y lo demás (XML, «Anular») va aquí. Solo lista lo que aplica
 * y llama a los mismos manejadores de la fila; no tiene lógica de descarga ni de anulación propia. Menú con teclado: flechas, Esc,
 * y el foco vuelve a «⋯».
 */
function MoreActionsMenu({ items, label }: { items: MoreItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    const away = (e: Event) => { if (!menu.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) setOpen(false); };
    const dismiss = () => setOpen(false);
    // El menú va en el <body> (un `fixed` dentro de la celda fija quedaría tapado por las celdas fijas de las filas de abajo) y es `fixed`: si al desplazar la tabla el botón se mueve, el menú quedaría suelto y se cierra; un desplazamiento que no lo mueve no lo toca.
    const onScroll = () => {
      const r = trigger.current?.getBoundingClientRect();
      if (!r || !pos || Math.abs(r.bottom + 4 - pos.top) > 1) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", away);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, pos]);

  if (items.length === 0) return null;

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.preventDefault(); close(true); return; }
    const enabled = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);
    const at = enabled.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? (at + 1) % enabled.length : e.key === "ArrowUp" ? (at - 1 + enabled.length) % enabled.length : e.key === "Home" ? 0 : e.key === "End" ? enabled.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    enabled[next]?.focus();
  };

  return (
    <>
      <Button
        ref={trigger}
        variant="icon"
        size="sm"
        className="max-lg:h-9 max-lg:w-9"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => {
          const r = trigger.current?.getBoundingClientRect();
          if (r) setPos({ top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) });
          setOpen((v) => !v);
        }}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </Button>
      {open && pos && createPortal(
        <div
          ref={menu}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          style={{ top: pos.top, right: pos.right }}
          className="fixed z-40 min-w-[220px] rounded-md border border-grid-line bg-pure-white py-1 shadow-[0_8px_24px_rgba(26,32,44,0.16)]"
        >
          {items.map((it, i) => (
            <div key={it.key}>
              {it.danger && i > 0 && <hr className="my-1 border-grid-line" />}
              <button
                type="button"
                role="menuitem"
                disabled={it.disabled}
                onClick={() => { close(true); it.onSelect(); }}
                className={`flex h-11 w-full items-center gap-2 px-3 text-left text-[13px] font-medium disabled:opacity-45 ${it.danger ? "text-danger hover:bg-status-rejected-bg" : "text-slate-text hover:bg-cool-grey"}`}
              >
                {it.icon}
                {it.label}
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

export function InvoiceHistory({
  entries,
  rows,
  receipts,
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
  onConfirmReceipt,
  onGoToQueue,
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
  // T16 (Q3): en el celular el historial solo consulta: tarjetas con «Ver» y «PDF», sin anular ni XML.
  const readOnly = useIsReadOnlyViewport();
  const filtering = status !== "All" || search.trim() !== "";
  const initialLoading = isLoading && slice.length === 0;
  const stale = loadError !== null && slice.length > 0, noData = historyHasNoData(loadError, slice.length);

  const subtitle = initialLoading ? (
    <>
      <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
      Cargando…
    </>
  ) : noData ? <>{HISTORY_NO_DATA_SUBTITLE}</> : (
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
        receipts={receipts}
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
        {readOnly && (
          <p role="status" className="flex items-start gap-1.5 border-b border-info-border bg-info-bg px-4 py-1.5 text-[13px] text-info-text">
            <Monitor className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span><b className="font-semibold">Solo consulta.</b> Para anular una factura, use un computador o una tablet.</span>
          </p>
        )}
        {readOnly ? (
          <ul aria-busy={initialLoading || isRefreshing} className="flex flex-col">
            {slice.map((r) => {
              const busyRow = busyDownload?.invoiceId === r.invoiceId;
              const showReason = r.status === "Rejected" && !!r.dianErrors;
              const reasonOpen = showReason && !closedReasons.has(r.invoiceId);
              const checkedAgo = r.dianCheckedAt ? formatDianCheckedAgo(r.dianCheckedAt, now ?? new Date()) : null;
              return (
                <li key={r.invoiceId} className="flex flex-col gap-1.5 border-b border-grid-line px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="font-semibold text-slate-text">{siigoDocLabel(r.invoiceNumber)} <span className="font-normal text-muted">· {documentKindLabel(r.documentKind)}</span></span>
                    <span className="whitespace-nowrap font-medium tabular-nums text-slate-text">{historyTotalText(r)}</span>
                  </div>
                  <div className="break-words text-sm font-semibold text-slate-text">{r.clientName}</div>
                  <div className="break-words text-xs text-muted">{[r.clientDoc, r.patientName, modeText(r), formatHistoryDate(r.emittedAt)].filter(Boolean).join(" · ")}</div>
                  <div><HistoryStatusContent r={r} reasonOpen={reasonOpen} onToggleReason={toggleReason} now={now ?? new Date()} receipt={receiptChip(r)} /></div>
                  {reasonOpen && <RejectionReason r={r} checkedAgo={checkedAgo} />}
                  <div className="-ml-1 flex items-center gap-1">
                    <ViewAndPdfButtons r={r} busyRow={busyRow} busyDownload={busyDownload} onViewSnapshot={onViewSnapshot} onDownload={onDownload} />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : status === "Receipts" ? (
          <ReceiptsPendingTable rows={slice.filter(isReceiptPending)} onConfirm={onConfirmReceipt} busy={initialLoading || isRefreshing} />
        ) : (
        <table className="w-full border-collapse text-[13px]" aria-busy={initialLoading || isRefreshing}>
          <thead className={THEAD_CLASS}>
            <tr className={THEAD_ROW_CLASS}>
              <SortableHeader label="Documento" column="invoiceId" sort={sort} onSort={onSort} className={TH} />
              <SortableHeader label="Cliente" column="clientName" sort={sort} onSort={onSort} className={TH} />
              <SortableHeader label="Paciente" column="patientName" sort={sort} onSort={onSort} className={`${TH} ${LG_ONLY}`} />
              <SortableHeader label="Total" column="total" sort={sort} onSort={onSort} className={`${TH} text-right`} align="right" />
              <SortableHeader label="Pago" column="paymentMode" sort={sort} onSort={onSort} className={`${TH} ${XL_ONLY}`} />
              <SortableHeader label="Emitida" column="emittedAt" sort={sort} onSort={onSort} className={`${TH} ${XL_ONLY}`} />
              <th className={`${TH} ${XL_ONLY}`}>Emitida por</th>
              <th className={`${TH} ${XL_ONLY}`}>Anulada por</th>
              <SortableHeader label="Estado en la DIAN" column="status" sort={sort} onSort={onSort} className={TH} />
              <th className={`${TH} text-right ${STICKY_ACTIONS.replace("bg-pure-white group-hover:bg-cool-grey", "bg-table-head")}`}>Acciones</th>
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
                const canXml = r.status === "Accepted" && !creditNote;
                const canAnnul = r.status === "Accepted" && !creditNote && !!onAnnul;
                // P4/A2 · T9 — a credit (or unknown-mode) invoice is not annulled from the app: the server refuses it (T4), the button says so first.
                const creditBlock = canAnnul ? creditModeBlockView(r.paymentMode) : null;
                // Accepted credit invoice whose receipt is not marked yet: «Copiar número» and «Recibo hecho» beside «Ver» (a Draft one gets them when the DIAN accepts it).
                const receiptButtons = r.status === "Accepted" && isReceiptPending(r);
                const more: MoreItem[] = [
                  ...(canXml ? [{ key: "xml", label: "Descargar XML", icon: <Code className="h-4 w-4" aria-hidden="true" />, disabled: busyRow, onSelect: () => onDownload?.(r.invoiceId, "xml") }] : []),
                  ...(canAnnul ? [{ key: "annul", label: "Anular factura", icon: <Ban className="h-4 w-4" aria-hidden="true" />, danger: true, disabled: creditBlock !== null, onSelect: () => onAnnul?.(r.invoiceId) }] : []),
                ];
                return [
                  <tr key={r.invoiceId} className={`group h-11 hover:bg-cool-grey ${reasonOpen ? "" : "border-b border-grid-line"}`}>
                    <td className={`${TD} whitespace-nowrap font-semibold text-slate-text`} title={r.invoiceId}>
                      {siigoDocLabel(r.invoiceNumber)}
                      <div className={NOTE}>{documentKindLabel(r.documentKind)}</div>
                      <div className={XL_NOTE}>{formatHistoryDate(r.emittedAt)}</div>
                      {r.emittedByName && <div className={XL_NOTE}><StaffName name={r.emittedByName} size="sm" prefix="Emitió:" /></div>}
                      {r.annulledByName && <div className={XL_NOTE}><StaffName name={r.annulledByName} size="sm" prefix="Anuló:" /></div>}
                    </td>
                    <td className={TD}>
                      <div className="max-w-[190px] truncate text-slate-text" title={r.clientName}>{r.clientName}</div>
                      <div className={NOTE} title={r.clientDoc}>{r.clientDoc}</div>
                      <div className={LG_NOTE} title={r.patientName}>{r.patientName}</div>
                    </td>
                    <td className={`${TD} ${LG_ONLY} text-slate-text`}>{r.patientName}</td>
                    <td
                      className={`${TD} whitespace-nowrap text-right font-medium tabular-nums ${r.documentKind === "partial_credit_note" ? "text-muted" : "text-slate-text"}`}
                      title={r.documentKind === "partial_credit_note" ? "El valor de esta nota crédito parcial está en Siigo Nube." : undefined}
                    >
                      {historyTotalText(r)}
                      <div className={`${XL_NOTE} text-right`}>{modeText(r)}</div>
                    </td>
                    <td className={`${TD} ${XL_ONLY} ${paymentModeLabel(r.paymentMode).known || creditNote ? "text-slate-text" : "text-muted"}`} title={!creditNote && !paymentModeLabel(r.paymentMode).known ? "No se pudo confirmar cómo se emitió esta factura." : undefined}>{modeText(r)}</td>
                    <td className={`${TD} ${XL_ONLY} whitespace-nowrap text-slate-text`}>{formatHistoryDate(r.emittedAt)}</td>
                    <td className={`${TD} ${XL_ONLY} text-slate-text`}><StaffName name={r.emittedByName} /></td>
                    <td className={`${TD} ${XL_ONLY} text-slate-text`}><StaffName name={r.annulledByName} /></td>
                    <td className={TD}>
                      <HistoryStatusContent r={r} reasonOpen={reasonOpen} onToggleReason={toggleReason} now={now ?? new Date()} receipt={receiptChip(r)} />
                    </td>
                    <td className={`${TD} text-right ${STICKY_ACTIONS}`}>
                      {(() => {
                        const buttons = (
                          <>
                            <ViewAndPdfButtons r={r} busyRow={busyRow} busyDownload={busyDownload} onViewSnapshot={onViewSnapshot} onDownload={onDownload} />
                            <MoreActionsMenu items={more} label="Más acciones" />
                          </>
                        );
                        return receiptButtons
                          ? <ReceiptRowActions invoiceNumber={siigoDocLabel(r.invoiceNumber)} onConfirm={onConfirmReceipt ? () => onConfirmReceipt(r.invoiceId) : undefined}>{buttons}</ReceiptRowActions>
                          : <div className="flex items-center justify-end gap-1">{buttons}</div>;
                      })()}
                      {creditBlock && <p className="ml-auto mt-1 hidden max-w-[300px] whitespace-normal text-right text-xs text-muted sm:block" data-testid="annul-blocked-note" title={creditBlock.annul}>{creditBlock.annulShort}</p>}
                    </td>
                  </tr>,
                  reasonOpen && (
                    <tr key={`${r.invoiceId}-motivo`} className="border-b border-grid-line">
                      <td colSpan={COLUMNS} className="px-3 pb-3 pt-1">
                        <RejectionReason r={r} checkedAgo={checkedAgo} />
                      </td>
                    </tr>
                  ),
                ];
              })}
            </tbody>
          )}
        </table>
        )}
        {!initialLoading && (status === "Receipts" ? !slice.some(isReceiptPending) : slice.length === 0) && !loadError && (
          status === "Receipts" && !search.trim() ? (
            <EmptyState icon={<Check />} title={RECEIPTS_EMPTY_TITLE}>{RECEIPTS_EMPTY_BODY}</EmptyState>
          ) : filtering ? (
            <EmptyState
              icon={<Search />}
              title="Ningún documento coincide"
              action={onClearFilters && <Button variant="secondary" size="sm" onClick={onClearFilters}>Quitar filtro y búsqueda</Button>}
            >
              {noMatchText(status, search)}
            </EmptyState>
          ) : (
            <EmptyState
              icon={<FileText />}
              title="Todavía no hay documentos"
              action={onGoToQueue && <Button variant="primary" size="sm" onClick={onGoToQueue}>Ir a «Por facturar»</Button>}
            >
              <p>Cada factura o nota crédito que emita desde esta app queda aquí, con su estado en la DIAN y su PDF.</p>
              <p className="mt-0.5">Lo que se facture a mano en Siigo Nube no aparece en este historial.</p>
            </EmptyState>
          )
        )}
      </div>
      {!noData && <Pagination page={page} pageSize={pageSize} total={total} onPageChange={onPageChange} onPageSizeChange={(n) => onPageSizeChange(n as HistoryPageSize)} />}
    </section>
  );
}
