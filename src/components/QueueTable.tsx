"use client";

import { Fragment } from "react";
import { TH_CLASS, THEAD_CLASS, THEAD_ROW_CLASS } from "./tableHeadStyle";
import { QueueViewButton } from "./QueueViewButton";
import { QueueDocLabel, QueueStatusContent, QueueTotalContent } from "./QueueCells";
import { DirectConfirmStrip, QueueRowActions, type QueueDirect, type RowFocus } from "./QueueRowActions";
import { AyudaGlobo } from "@/components/AyudaGlobo";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { SortableHeader } from "./SortableHeader";
import { displayName } from "@/mappers/displayName";
import { effectiveDate, finalizedDate, formatQueueDate, formatQueueWhen } from "@/mappers/queueDates";
import type { SortState } from "@/mappers/tableSort";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";
import { NO_UNMAPPED, filterByQueueFilter, isUnmappedBillable } from "@/mappers/queueFilters";
import { rowStateFacets } from "@/mappers/queueFacets";

/** Plan V · V5.2 (mockup 24, V-05): the queue's desktop table. `compact` = a view of «Otras»: no Finalizada, no Estado, no buttons, only the eye (the reason lives in the eye, V5.2b). */
export type QueueSortColumn = "id" | "clientName" | "clientDoc" | "patientName" | "total" | "paymentMethod" | "createdAt" | "finalizedAt";

interface QueueTableProps {
  rows: ConsultationQueueRow[];
  compact: boolean;
  sort: SortState<QueueSortColumn>;
  onSort: (column: QueueSortColumn) => void;
  showPayment: boolean;
  pairNotes: ReadonlyMap<string, string>;
  unmappedByRow?: ReadonlyMap<string, number>;
  isAdmin: boolean;
  onReview: (id: string, focus?: RowFocus) => void;
  onView: (id: string) => void;
  direct?: QueueDirect;
  disableActions?: boolean;
  loading?: boolean;
}

/** A row of «Listas por facturar»: it gets the buttons. Every other row (also inside «Todas») gets only the eye. */
export const isListRow = (row: ConsultationQueueRow): boolean => filterByQueueFilter([row], "closed").length === 1;

/** Un mismo hueco (12 px a cada lado) entre columnas; la primera y la última columnas quedan a 16 px del borde, como el título de la tarjeta. */
const TD = "px-3 py-2.5 align-middle";
const TEXT_SIZE = "text-[13px] min-[1500px]:text-[14px]";
const W = { id: "pl-4", total: "pr-5", action: "pr-4" } as const;
const TH = TH_CLASS.replace("text-[13px]", TEXT_SIZE);
/** T16 (R-02): bajo 1024 px Paciente, Pago y Fecha dejan de ser columnas y bajan como segunda línea de otra celda. */
const LG_ONLY = "hidden lg:table-cell";
const BELOW_LG_NOTE = "mt-0.5 text-xs text-muted lg:hidden";
/**
 * Anchos de columna: los mismos en TODAS las vistas y con cualquier filtro, para que la tabla se quede quieta al cambiarlos (antes el ancho
 * salía del contenido de las filas visibles y las columnas saltaban). Cada uno cubre lo más ancho que puede traer su celda (el chip «Venta de
 * mostrador», «Sin finalizar en Provet», «Facturar + Revisar y facturar + ⋯»), así que ninguna fila lo agranda; el sobrante se reparte parejo.
 */
const COL = { id: "w-[190px]", client: "w-[220px]", doc: "w-[130px]", patient: "w-[150px]", total: "w-[150px]", pay: "w-[120px]", date: "w-[150px]", state: "w-[240px]", action: "w-[270px]" } as const;

/** Documento en su propia columna desde 1280 px; antes va bajo el nombre. */
const XL_ONLY = "hidden xl:table-cell";
const XL_COL = "hidden xl:table-column";
const LG_COL = "hidden lg:table-column";

/** «16:20 Ayer» en una sola línea (la hora en negrita, el día relativo), o «—» cuando no hay fecha. `now` solo lo fijan las pruebas. */
export function DateCell({ date, missingTitle = "Aún sin finalizar en Provet", now }: { date: Date | null; missingTitle?: string; now?: Date }) {
  if (!date) return <span className="text-muted" title={missingTitle}>—</span>;
  const d = formatQueueWhen(date, now);
  return <><b className="font-semibold">{d.time}</b> <span>{d.day}</span></>;
}

export function QueueTable({ rows, compact, sort, onSort, showPayment, pairNotes, unmappedByRow = NO_UNMAPPED, isAdmin, onReview, onView, direct, disableActions, loading = false }: QueueTableProps) {
  const full = !compact;
  const columns = 5 + (showPayment ? 1 : 0) + (full ? 3 : 2);
  return (
    <table className={`w-full border-collapse ${TEXT_SIZE}`}>
      {/* En «Otras» (`compact`) no hay Estado: el ojo ocupa los dos últimos huecos (colSpan 2) y las demás columnas no se mueven. */}
      <colgroup>
        <col className={COL.id} />
        <col className={COL.client} />
        <col className={`${COL.doc} ${XL_COL}`} />
        <col className={`${COL.patient} ${LG_COL}`} />
        <col className={COL.total} />
        {showPayment && <col className={`${COL.pay} ${LG_COL}`} />}
        <col className={`${COL.date} ${compact ? "" : LG_COL}`} />
        <col className={COL.state} />
        <col className={COL.action} />
      </colgroup>
      <thead className={THEAD_CLASS}>
        <tr className={THEAD_ROW_CLASS}>
          <SortableHeader label="N.º Provet" column="id" sort={sort} onSort={onSort} className={`${TH} ${W.id}`} />
          <SortableHeader label="Cliente" column="clientName" sort={sort} onSort={onSort} className={TH} />
          <SortableHeader label="Documento" column="clientDoc" sort={sort} onSort={onSort} align="center" className={`${TH} ${XL_ONLY} text-center`} />
          <SortableHeader label="Paciente" column="patientName" sort={sort} onSort={onSort} className={`${TH} ${LG_ONLY}`} />
          <SortableHeader label="Total" column="total" sort={sort} onSort={onSort} className={`${TH} text-right ${W.total}`} align="right" />
          {showPayment && <SortableHeader label="Pago" column="paymentMethod" sort={sort} onSort={onSort} align="center" className={`${TH} ${LG_ONLY} text-center`} />}
          {compact && <SortableHeader label="Creada" column="createdAt" sort={sort} onSort={onSort} align="center" className={`${TH} text-center`} />}
          {full && <SortableHeader label="Finalizada" column="finalizedAt" sort={sort} onSort={onSort} align="center" className={`${TH} ${LG_ONLY} text-center`} />}
          {full && <th className={TH}>Estado<AyudaGlobo term="por-facturar" /></th>}
          <th colSpan={compact ? 2 : undefined} className={`${TH} ${W.action}`}><span className="sr-only">Acción</span></th>
        </tr>
      </thead>
      {loading ? (
        <TableSkeleton rows={10} columns={columns} label="Cargando consultas desde Provet…" />
      ) : (
        <tbody>
          {rows.map((row) => {
            const date = formatQueueDate(effectiveDate(row));
            const eyeOnly = compact || !isListRow(row);
            const reading = direct?.readings.get(row.id);
            const busy = direct && direct.state.phase !== "idle" && direct.state.id === row.id;
            return (
              <Fragment key={row.id}>
                <tr className={`group border-b border-row-line hover:bg-row-hover focus-within:bg-row-hover${busy ? " bg-row-hover" : ""}`}>
                  <td className={`${TD} ${W.id} whitespace-nowrap font-semibold text-slate-text group-focus-within:shadow-[inset_3px_0_0_#0052CC]`} title={row.id}>
                    <QueueDocLabel row={row} />
                    <div className={`${BELOW_LG_NOTE} font-normal`}>{date.day} {date.time}</div>
                  </td>
                  <td className={TD}>
                    <div className="line-clamp-2 break-words text-slate-text" title={row.clientName}>{displayName(row.clientName)}</div>
                    <div className="max-w-[220px] truncate text-xs text-muted xl:hidden" title={row.clientDoc}>{row.clientDoc}</div>
                    <div className={`${BELOW_LG_NOTE} line-clamp-2 break-words`} title={row.patientName}>{displayName(row.patientName)}</div>
                  </td>
                  <td className={`${TD} ${XL_ONLY} whitespace-nowrap text-center tabular-nums text-slate-text`}>{row.clientDoc}</td>
                  <td className={`${TD} ${LG_ONLY} text-slate-text`}>
                    <div className="line-clamp-2 break-words" title={row.patientName}>{displayName(row.patientName)}</div>
                  </td>
                  <td className={`${TD} ${W.total} whitespace-nowrap text-right font-medium tabular-nums text-slate-text`}>
                    <QueueTotalContent row={row} />
                    {showPayment && <div className={BELOW_LG_NOTE}>{row.paymentMethod}</div>}
                  </td>
                  {showPayment && <td className={`${TD} ${LG_ONLY} whitespace-nowrap text-center text-slate-text`}>{row.paymentMethod}</td>}
                  {compact && <td className={`${TD} whitespace-nowrap text-center text-slate-text`}><DateCell date={new Date(row.createdAt)} /></td>}
                  {full && <td className={`${TD} ${LG_ONLY} whitespace-nowrap text-center text-slate-text`}><DateCell date={finalizedDate(row)} missingTitle={row.provetStatus === "closed" ? "Provet no entregó la hora de finalización" : "Aún sin finalizar en Provet"} /></td>}
                  {full && <td className={TD}>{(!eyeOnly || rowStateFacets(row, unmappedByRow).length > 0) && <QueueStatusContent row={row} isAdmin={isAdmin} pairNote={pairNotes.get(row.id)} unmappedCount={isUnmappedBillable(row, unmappedByRow) ? unmappedByRow.get(row.id) : undefined} />}</td>}
                  <td colSpan={compact ? 2 : undefined} className={`${TD} ${W.action} ${compact ? "text-right" : "text-center"}`}>
                    {eyeOnly ? <QueueViewButton id={row.id} onView={onView} /> : <QueueRowActions row={row} disableActions={disableActions} direct={direct} onReview={onReview} dismiss={isAdmin} />}
                  </td>
                </tr>
                {busy && direct.state.phase === "confirming" && reading && <DirectConfirmStrip summary={reading.summary} colSpan={columns} />}
              </Fragment>
            );
          })}
        </tbody>
      )}
    </table>
  );
}
