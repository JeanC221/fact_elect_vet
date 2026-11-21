"use client";

import type { ReactNode } from "react";
import { Info, Search } from "lucide-react";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { AyudaBoton } from "@/components/AyudaBoton";
import { AyudaGlobo } from "@/components/AyudaGlobo";
import {
  HISTORY_STATUS_FILTERS,
  type HistoryStatusFilter,
} from "@/mappers/invoiceHistory";
import { RECEIPTS_DONE_FILTER_NAME, RECEIPTS_FILTER_NAME, receiptsDoneFilterLabel, receiptsDoneFilterVisible, receiptsFilterLabel, receiptsFilterVisible, receiptsSummary } from "@/mappers/receiptsPending";

/** H-01: la columna se llama «Estado en la DIAN», así la etiqueta del filtro es corta. */
export const STATUS_LABELS: Record<HistoryStatusFilter, string> = {
  All: "Todos",
  Accepted: "Aceptados",
  Draft: "Esperando respuesta",
  Rejected: "Rechazados",
  Annulled: "Anulados",
  Receipts: RECEIPTS_FILTER_NAME,
  ReceiptsDone: RECEIPTS_DONE_FILTER_NAME,
};

interface HistoryFilterBarProps {
  search: string;
  status: HistoryStatusFilter;
  /** Conteo / estado de carga junto al título («128 documentos», «Cargando…»). */
  subtitle: ReactNode;
  /** Plan O · O9: credit invoices still waiting for their receipt, all pages. The filter exists only while there are some (or it is selected). */
  receipts?: { count: number; total: number; done?: number };
  onSearchChange: (value: string) => void;
  onStatusChange: (status: HistoryStatusFilter) => void;
}

/** Presentational title row (título · conteo · búsqueda) + DIAN status filter. No internal state (parent-owned). */
export function HistoryFilterBar({
  search,
  status,
  subtitle,
  receipts = { count: 0, total: 0 },
  onSearchChange,
  onStatusChange,
}: HistoryFilterBarProps) {
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-grid-line px-4 py-2.5">
        <h2 className="text-base font-semibold text-slate-text">Historial de facturas</h2>
        <span className="flex items-center gap-1.5 text-[13px] text-muted">{subtitle}</span>
        <span className="flex-1" />
        <AyudaBoton pantalla="historial" />
        <label className="relative min-w-[200px] max-sm:w-full max-sm:basis-full sm:flex-[0_1_340px]">
          <span className="sr-only">Buscar en el historial</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cliente, documento de identidad o número"
            className="h-8 w-full rounded-md border border-input-border bg-pure-white pl-8 pr-2.5 text-[13px] text-slate-text placeholder:text-muted"
          />
        </label>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-grid-line px-4 py-2">
        <SegmentedControl
          label="Filtrar por estado"
          value={status}
          onChange={onStatusChange}
          options={[
            ...HISTORY_STATUS_FILTERS.map((f) => ({ value: f, label: STATUS_LABELS[f] })),
            ...(receiptsFilterVisible(receipts.count, status === "Receipts") ? [{ value: "Receipts" as const, label: receiptsFilterLabel(receipts.count) }] : []),
            ...(receiptsDoneFilterVisible(receipts.done ?? 0, status === "ReceiptsDone") ? [{ value: "ReceiptsDone" as const, label: receiptsDoneFilterLabel(receipts.done ?? 0) }] : []),
          ]}
        />
        <span className="text-[13px] text-muted">Estado en la DIAN<AyudaGlobo term="estado-dian" /></span>
        {status === "Receipts" && receipts.count > 0 && (
          <span className="flex items-center gap-1 text-[13px] text-muted"><Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{receiptsSummary(receipts.count, receipts.total)}</span>
        )}
      </div>
    </>
  );
}
