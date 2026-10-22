"use client";

import { formatListTime } from "@/hooks/queueConnectionNotice";
import { TH_CLASS, THEAD_CLASS, THEAD_ROW_CLASS } from "./tableHeadStyle";
import { useMemo, useState } from "react";
import { useIsReadOnlyViewport } from "@/hooks/useIsReadOnlyViewport";
import { AlertTriangle, ArrowUpDown, CheckCircle2, ChevronRight, Info, Loader2, Monitor, RefreshCw, Search } from "lucide-react";
import { ConsultationReadOnlySummary } from "./ConsultationReadOnlySummary";
import { QueueStatusContent, QueueTotalContent } from "./QueueCells";
import { Button } from "@/components/ui/Button";
import { AyudaBoton } from "@/components/AyudaBoton";
import { AyudaGlobo } from "@/components/AyudaGlobo";
import { EmptyState } from "@/components/ui/EmptyState";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { SortableHeader } from "./SortableHeader";
import { Pagination, PAGE_SIZE_OPTIONS, type PageSizeOption } from "./Pagination";
import { canBillState } from "@/mappers/queueStateWire";
import { isExternallyInvoiced, siigoIndexNotice } from "@/mappers/externalMatchView";
import type { SiigoIndexMeta } from "@/services/siigoInvoiceIndex";
import { displayName } from "@/mappers/displayName";
import { findSortChoice, sortRows, type SortChoice, type SortState } from "@/mappers/tableSort";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

interface ConsultationQueueProps {
  rows: ConsultationQueueRow[];
  /** «Falta mapear»: rows with lines that have no Siigo product → how many (empty while the catalog is not loaded). */
  unmappedByRow?: ReadonlyMap<string, number>;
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

/** C-UX.3: «Por facturar» (Provet Finalizada) is the default; «En curso» are the not-yet-finalized sales; «Todas» hides nothing. */
export type QueueFilter = "closed" | "pending" | "unmapped" | "siigo" | "outside" | "all";
export const QUEUE_FILTER_OPTIONS: ReadonlyArray<{ id: QueueFilter; label: string }> = [
  { id: "closed", label: "Listas para facturar" },
  { id: "pending", label: "Sin finalizar en Provet" },
  { id: "unmapped", label: "Falta mapear" },
  { id: "siigo", label: "Ya facturadas en Siigo" },
  { id: "outside", label: "Anterior al inicio de la app" },
  { id: "all", label: "Todas" },
];

/** F.4 (§19.2-A): finalizada en Provet antes de la fecha de inicio de la app (o sin fecha de finalización): no se factura aquí. */
export function isOutsideCutoff(row: ConsultationQueueRow): boolean {
  return row.queueState?.state === "FUERA_DE_CORTE";
}

/** Hand-made in Siigo Nube (F.7 `one`): out of «Por facturar», listed here so reception can see why a sale has no button. */
function isInSiigoFilter(row: ConsultationQueueRow): boolean {
  return !isOutsideCutoff(row) && row.provetStatus === "closed" && isExternallyInvoiced(row);
}

/** «Por facturar» no cuenta las filas fuera del corte; «Todas» no oculta nada. */
export function filterByQueueFilter(rows: ConsultationQueueRow[], filter: QueueFilter, unmapped: ReadonlyMap<string, number> = NO_UNMAPPED): ConsultationQueueRow[] {
  switch (filter) {
    case "unmapped": return rows.filter((r) => isUnmappedBillable(r, unmapped));
    case "all": return rows;
    case "siigo": return rows.filter(isInSiigoFilter);
    case "outside": return rows.filter(isOutsideCutoff);
    case "closed": return rows.filter((r) => r.provetStatus === "closed" && !isOutsideCutoff(r) && !isExternallyInvoiced(r));
    case "pending": return rows.filter((r) => r.provetStatus === "pending");
  }
}

const NO_UNMAPPED: ReadonlyMap<string, number> = new Map();

/** Closed in Provet, inside the cutoff, not hand-made in Siigo, and with lines Siigo has no product for. Still counted in «Por facturar». */
export function isUnmappedBillable(row: ConsultationQueueRow, unmapped: ReadonlyMap<string, number>): boolean {
  return unmapped.has(row.id) && row.provetStatus === "closed" && !isOutsideCutoff(row) && !isExternallyInvoiced(row);
}

/** Counts over ALL rows (not the search), so every segment shows how many rows it holds and none disappears silently. */
export function countByQueueFilter(rows: ConsultationQueueRow[], unmapped: ReadonlyMap<string, number> = NO_UNMAPPED): Record<QueueFilter, number> {
  let closed = 0;
  let unmappedCount = 0;
  let pending = 0;
  let outside = 0;
  let siigo = 0;
  for (const r of rows) {
    if (isUnmappedBillable(r, unmapped)) unmappedCount++;
    if (isOutsideCutoff(r)) outside++;
    else if (r.provetStatus === "closed") { if (isExternallyInvoiced(r)) siigo++; else closed++; }
    else if (r.provetStatus === "pending") pending++;
  }
  return { closed, pending, unmapped: unmappedCount, siigo, outside, all: rows.length };
}

/** M.8 (Q2): a row whose billing state the server did not just confirm cannot be billed; the claim would refuse anyway if the DB is down. */
export const UNVERIFIED_ROW_TITLE = "No se pudo comprobar el estado de esta consulta. No se puede facturar hasta confirmar con el servidor que nadie la facturó.";

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;

/** «18 oct 2026» y «10:12» (24 h) en hora de Colombia (UTC-5): día con el mes en letras y el año siempre, para que ninguna fecha se preste a dudas; la hora va aparte. */
export function formatQueueDate(value: Date): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Bogota" }).formatToParts(new Date(value));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: `${Number(get("day"))} ${MONTHS[Number(get("month")) - 1] ?? ""} ${get("year")}`, time: `${get("hour")}:${get("minute")}` };
}

type SortColumn = "id" | "clientName" | "clientDoc" | "patientName" | "total" | "paymentMethod" | "createdAt" | "finalizedAt";

/** Cuándo Provet finalizó la factura (la fecha que usa la regla del corte), o `null` si la consulta sigue abierta o Provet no dio un instante legible. */
export function finalizedDate(row: ConsultationQueueRow): Date | null {
  const ms = row.provetStatus === "closed" && row.finalizedAt ? Date.parse(row.finalizedAt) : NaN;
  return Number.isFinite(ms) ? new Date(ms) : null;
}
/** Fecha con la que se ordena y se resume una fila: la finalización y, si no la tiene, la creación. */
export const effectiveDate = (row: ConsultationQueueRow): Date => finalizedDate(row) ?? new Date(row.createdAt);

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

const COLUMNS = 9;
const TH = TH_CLASS;
/** Un mismo hueco (12 px a cada lado) entre todas las columnas; los anchos de abajo hacen que sea igual en cada fila y cada página. */
const TD = "px-3 py-2.5 align-top";
/** Anchos de las columnas (table-fixed): Cliente toma lo que sobra. Total lleva un hueco extra a su derecha y la primera y la última columnas, 16 px al borde como el título de arriba. */
const W = { id: "w-[96px] pl-4", doc: "w-[120px]", patient: "w-[120px]", total: "w-[116px] pr-5", payment: "w-[120px]", dates: "w-[156px]", state: "w-[280px]", action: "w-[116px] pr-4" } as const;
/** T16 (R-02): bajo 1024 px Paciente, Pago y Fecha dejan de ser columnas y bajan como segunda línea de otra celda. */
const LG_ONLY = "hidden lg:table-cell";
const BELOW_LG_NOTE = "mt-0.5 text-xs text-muted lg:hidden";
/** Documento en su propia columna desde 1280 px; antes va bajo el nombre. Creada solo desde 1500 px (la finalización es la que importa para facturar). */
const XL_ONLY = "hidden xl:table-cell";
const WIDE_ONLY = "hidden min-[1500px]:table-cell";

/** «21 oct 2026 · 16:20» en una sola línea, o «—» cuando no hay fecha. */
export function DateCell({ date, missingTitle = "Aún sin finalizar en Provet" }: { date: Date | null; missingTitle?: string }) {
  if (!date) return <span className="text-muted" title={missingTitle}>—</span>;
  const d = formatQueueDate(date);
  return <>{d.day}<span className="text-muted"> · {d.time}</span></>;
}

function queueSubtitle(filter: QueueFilter, counts: Record<QueueFilter, number>, searching: boolean, shown: number, syncWindowDays?: number | null, listAsOf?: number | null): string {
  if (searching) return `${shown} ${shown === 1 ? "resultado" : "resultados"}`;
  const n = counts[filter];
  const base = filter === "closed" ? `${n} por facturar` : filter === "pending" ? `${n} sin finalizar` : filter === "unmapped" ? `${n} ${n === 1 ? "necesita" : "necesitan"} un producto de Siigo` : filter === "siigo" ? `${n} ya ${n === 1 ? "facturada" : "facturadas"} en Siigo` : filter === "outside" ? `${n} ${n === 1 ? "anterior" : "anteriores"} al inicio de la app` : `${n} ${n === 1 ? "consulta" : "consultas"}`;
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
  if (filter === "siigo") {
    return (
      <EmptyState icon={<CheckCircle2 />} title="No hay consultas facturadas a mano en Siigo">
        <span className="flex flex-col gap-1">
          <span>Aquí aparecen las ventas que la app encontró ya facturadas en Siigo Nube: no se emiten otra vez.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  if (filter === "unmapped") {
    return (
      <EmptyState icon={<CheckCircle2 />} title="No hay consultas con productos sin mapear">
        <span className="flex flex-col gap-1">
          <span>Aquí aparecen las consultas cuyos productos de Provet aún no tienen producto en Siigo. Administración los mapea en Ajustes.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  if (filter === "outside") {
    return (
      <EmptyState icon={<CheckCircle2 />} title="No hay consultas anteriores al inicio de la app">
        <span className="flex flex-col gap-1">
          <span>Aquí aparecen las ventas que Provet finalizó antes de la fecha de inicio de la app: se facturan en Siigo Nube.</span>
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

export function ConsultationQueue({ rows, unmappedByRow = NO_UNMAPPED, onInvoiceClick, isRefreshing, isInitialLoading, disableActions, onRefresh, syncWindowDays, hiddenInvoiced = 0, stateUnverified = false, siigoIndex = null, onShowHistory, isAdmin = false, refreshSeconds, listAsOf = null, connectionIssue = false }: ConsultationQueueProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(PAGE_SIZE_OPTIONS[0]);
  const [search, setSearch] = useState("");
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("closed");
  const [sort, setSort] = useState<SortState<SortColumn>>(DEFAULT_QUEUE_SORT);

  // Provet sends «Pendiente» until the payment is registered (the real method is chosen when billing): a column of only that says nothing.
  const showPayment = useMemo(() => rows.some((r) => r.paymentMethod !== "" && r.paymentMethod !== "Pendiente"), [rows]);
  const counts = useMemo(() => countByQueueFilter(rows, unmappedByRow), [rows, unmappedByRow]);
  // Re-read on every render: «hace N min» ages with the 20 s poll, not with new data.
  const siigoNotice = siigoIndexNotice(siigoIndex, Date.now());

  const filtered = useMemo(() => {
    const scoped = filterByQueueFilter(rows, queueFilter, unmappedByRow);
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

  const handleSort = (column: SortColumn) => { setSort((s) => nextQueueSort(s, column)); setPage(1); };
  const loadingEmpty = pagedRows.length === 0 && isInitialLoading;
  const showEmpty = pagedRows.length === 0 && !isInitialLoading;
  const clearSearch = () => { setSearch(""); setPage(1); };
  // T16 (Q3): en el celular la cola solo consulta: tarjetas sin «Facturar» y el estado de la consulta en solo lectura.
  const readOnly = useIsReadOnlyViewport();
  const [viewId, setViewId] = useState<string | null>(null);
  const viewRow = readOnly && viewId !== null ? rows.find((r) => r.id === viewId) ?? null : null;

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-md border border-grid-line bg-pure-white">
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-grid-line px-4 py-2.5">
        <h2 className="text-base font-semibold text-slate-text">Consultas por facturar</h2>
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

      {stateUnverified && (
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
        <SegmentedControl
          label="Filtrar la cola"
          value={queueFilter}
          onChange={(id) => { setQueueFilter(id); setPage(1); }}
          options={QUEUE_FILTER_OPTIONS.filter((opt) => (opt.id !== "outside" || counts.outside > 0 || queueFilter === "outside") && (opt.id !== "siigo" || counts.siigo > 0 || queueFilter === "siigo") && (opt.id !== "unmapped" || counts.unmapped > 0 || queueFilter === "unmapped")).map((opt) => ({ value: opt.id, label: `${opt.label}${loadingEmpty ? "" : ` (${counts[opt.id]})`}` }))}
        />
        {queueFilter === "pending" && (
          <span className="flex items-center gap-1.5 text-[13px] text-muted">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            La venta sigue abierta en Provet. Cuando la finalicen allá, pasan solas a «Listas para facturar».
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
            placeholder="Cliente, paciente o n.º de consulta"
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
                        <span className="font-semibold text-slate-text">#{row.id} <span className="font-normal text-muted">· {date.day} {date.time}</span></span>
                        <span className="text-right font-medium tabular-nums text-slate-text"><QueueTotalContent row={row} /></span>
                      </span>
                      <span className="break-words text-sm font-semibold text-slate-text">{displayName(row.clientName)}</span>
                      <span className="break-words text-xs text-muted">{[row.clientDoc, displayName(row.patientName), row.paymentMethod].filter(Boolean).join(" · ")}</span>
                      {/* El detalle técnico (solo administración) va plegado en el estado de la consulta, no dentro de un botón. */}
                      <QueueStatusContent row={row} isAdmin={false} unmappedCount={isUnmappedBillable(row, unmappedByRow) ? unmappedByRow.get(row.id) : undefined} />
                    </span>
                    <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
        <table className="w-full table-fixed border-collapse text-[13px]">
          <thead className={THEAD_CLASS}>
            <tr className={THEAD_ROW_CLASS}>
              <SortableHeader label="Consulta" column="id" sort={sort} onSort={handleSort} className={`${TH} ${W.id}`} />
              <SortableHeader label="Cliente" column="clientName" sort={sort} onSort={handleSort} className={TH} />
              <SortableHeader label="Documento" column="clientDoc" sort={sort} onSort={handleSort} className={`${TH} ${XL_ONLY} ${W.doc}`} />
              <SortableHeader label="Paciente" column="patientName" sort={sort} onSort={handleSort} className={`${TH} ${LG_ONLY} ${W.patient}`} />
              <SortableHeader label="Total" column="total" sort={sort} onSort={handleSort} className={`${TH} text-right ${W.total}`} align="right" />
              {showPayment && <SortableHeader label="Pago" column="paymentMethod" sort={sort} onSort={handleSort} className={`${TH} ${LG_ONLY} ${W.payment}`} />}
              <SortableHeader label="Creada" column="createdAt" sort={sort} onSort={handleSort} className={`${TH} ${WIDE_ONLY} ${W.dates}`} />
              <SortableHeader label="Finalizada" column="finalizedAt" sort={sort} onSort={handleSort} className={`${TH} ${LG_ONLY} ${W.dates}`} />
              <th className={`${TH} ${W.state}`}>Estado<AyudaGlobo term="por-facturar" /></th>
              <th className={`${TH} ${W.action}`}><span className="sr-only">Acción</span></th>
            </tr>
          </thead>
          {loadingEmpty ? (
            <TableSkeleton rows={10} columns={COLUMNS} label="Cargando consultas desde Provet…" />
          ) : (
          <tbody>
            {pagedRows.map((row) => {
              const date = formatQueueDate(effectiveDate(row));
              return (
                <tr
                  key={row.id}
                  className="group border-b border-row-line hover:bg-row-hover focus-within:bg-row-hover"
                >
                  <td className={`${TD} pl-4 whitespace-nowrap font-semibold text-slate-text group-focus-within:shadow-[inset_3px_0_0_#0052CC]`} title={row.id}>
                    #{row.id}
                    <div className={`${BELOW_LG_NOTE} font-normal`}>{date.day} {date.time}</div>
                  </td>
                  <td className={TD}>
                    <div className="line-clamp-2 break-words text-slate-text" title={row.clientName}>
                      {displayName(row.clientName)}
                    </div>
                    <div className="max-w-[220px] truncate text-xs text-muted xl:hidden" title={row.clientDoc}>
                      {row.clientDoc}
                    </div>
                    <div className={`${BELOW_LG_NOTE} line-clamp-2 break-words`} title={row.patientName}>{displayName(row.patientName)}</div>
                  </td>
                  <td className={`${TD} ${XL_ONLY} whitespace-nowrap tabular-nums text-slate-text`}>{row.clientDoc}</td>
                  <td className={`${TD} ${LG_ONLY} text-slate-text`}>
                    <div className="line-clamp-2 break-words" title={row.patientName}>{displayName(row.patientName)}</div>
                  </td>
                  <td className={`${TD} pr-5 whitespace-nowrap text-right font-medium tabular-nums text-slate-text`}>
                    <QueueTotalContent row={row} />
                    {showPayment && <div className={BELOW_LG_NOTE}>{row.paymentMethod}</div>}
                  </td>
                  {showPayment && (
                    <td className={`${TD} ${LG_ONLY} whitespace-nowrap text-slate-text`}>
                      {row.paymentMethod}
                    </td>
                  )}
                  <td className={`${TD} ${WIDE_ONLY} whitespace-nowrap text-slate-text`}><DateCell date={new Date(row.createdAt)} /></td>
                  <td className={`${TD} ${LG_ONLY} whitespace-nowrap text-slate-text`}><DateCell date={finalizedDate(row)} missingTitle={row.provetStatus === "closed" ? "Provet no entregó la hora de finalización" : "Aún sin finalizar en Provet"} /></td>
                  <td className={TD}>
                    <QueueStatusContent row={row} isAdmin={isAdmin} unmappedCount={isUnmappedBillable(row, unmappedByRow) ? unmappedByRow.get(row.id) : undefined} />
                  </td>
                  <td className={`${TD} pr-4 text-right`}>
                    {!isOutsideCutoff(row) && !isExternallyInvoiced(row) && (
                    <Button
                      variant="primary"
                      size="sm"
                      className="max-lg:h-9"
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
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          )}
        </table>
        )}
        {showEmpty && <QueueEmpty connectionIssue={connectionIssue} filter={queueFilter} search={search} counts={counts} refreshSeconds={refreshSeconds} syncWindowDays={syncWindowDays} onClearSearch={clearSearch} />}
      </div>

      <ConsultationReadOnlySummary row={viewRow} isAdmin={isAdmin} onClose={() => setViewId(null)} />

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
