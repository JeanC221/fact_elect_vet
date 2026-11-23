"use client";

import { memo, useCallback, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, OctagonAlert } from "lucide-react";
import { Pagination, PAGE_SIZE_OPTIONS, type PageSizeOption } from "./Pagination";
import { SearchCombobox, type ComboboxSource } from "./SearchCombobox";
import { indexOptions } from "./mappingSearch";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import type { PaymentMappingRow } from "@/mappers/catalogMapping";
import type { SiigoPaymentType } from "@/schemas/siigo";

interface PaymentMappingProps {
  rows: PaymentMappingRow[];
  siigoPaymentTypes: SiigoPaymentType[];
  onSelect: (provetMethod: string, siigoPaymentTypeId: number | null) => void;
  /** 13.3: no Siigo payment-type catalog on this device — nothing to pick from, saved ids stay as they are. */
  disabled?: boolean;
}

const COLUMNS = [
  "Medio de pago en Provet",
  "Tipo de pago en Siigo",
  "Categoría",
  "Estado",
] as const;

const CATEGORY_LABELS: Record<string, string> = {
  Cartera: "Cartera (venta)",
  CarteraProveedor: "Cartera/Proveedor (cuentas por cobrar y por pagar)",
};

interface PaymentPickerProps {
  row: PaymentMappingRow;
  source: ComboboxSource;
  disabled: boolean;
  onSelect: (provetMethod: string, siigoPaymentTypeId: number | null) => void;
}

/** Combobox de una fila de pago. Un tipo guardado que ya está inactivo se mantiene elegido, marcado «(inactivo)». */
const PaymentPicker = memo(function PaymentPicker({ row, source, disabled, onSelect }: PaymentPickerProps) {
  const id = row.siigoPaymentTypeId;
  const stale = id != null && row.siigoPaymentActive === false;
  const staleLabel = stale ? `${row.siigoPaymentTypeName} (inactivo)` : null;
  const getSource = useCallback((): ComboboxSource => {
    if (!stale) return source;
    const options = [{ id: String(id), label: staleLabel as string }, ...source.options];
    return { options, haystacks: indexOptions(options) };
  }, [source, stale, id, staleLabel]);
  const onChange = useCallback(
    (picked: string | null) => onSelect(row.provetMethod, picked === null ? null : Number(picked)),
    [onSelect, row.provetMethod],
  );
  const label = id == null ? null : staleLabel ?? source.options.find((o) => o.id === String(id))?.label ?? row.siigoPaymentTypeName ?? null;
  return (
    <SearchCombobox
      value={id == null ? null : String(id)}
      valueLabel={label}
      getSource={getSource}
      onChange={onChange}
      disabled={disabled}
      ariaLabel={`Tipo de pago Siigo para ${row.provetMethod}`}
      placeholder="Elija un tipo de pago…"
      clearLabel="Sin tipo de pago"
    />
  );
});

export function PaymentMapping({ rows, siigoPaymentTypes, onSelect, disabled = false }: PaymentMappingProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(PAGE_SIZE_OPTIONS[0]);

  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return rows.slice(start, start + pageSize);
  }, [rows, page, pageSize]);

  const selectableTypes = useMemo(
    () => siigoPaymentTypes.filter((pt) => pt.active !== false),
    [siigoPaymentTypes],
  );

  const source = useMemo<ComboboxSource>(() => {
    const options = selectableTypes.map((pt) => ({ id: String(pt.id), label: pt.name }));
    return { options, haystacks: indexOptions(options) };
  }, [selectableTypes]);

  const handlePageSizeChange = (size: number) => {
    setPageSize(size as PageSizeOption);
    setPage(1);
  };

  const mappedCount = rows.filter((r) => r.mapped).length;

  return (
    <section className="flex flex-col rounded-md border border-grid-line bg-pure-white">
      <div className="flex items-center gap-3 border-b border-grid-line px-4 py-2.5">
        <h2 className="text-base font-semibold text-slate-text">Medios de pago</h2>
        <span className="text-[13px] text-muted">{mappedCount} de {rows.length} listos</span>
      </div>
      {disabled && (
        <div className="px-4 pt-3">
          <Alert tone="warn" icon={<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="Este equipo no tiene los tipos de pago de Siigo">
            Pulse «Sincronizar catálogos» en la tabla de ítems. Mientras tanto, los pagos ya guardados no se modifican al guardar.
          </Alert>
        </div>
      )}
      <div className="scrollbar-thin mt-2 max-h-[40vh] overflow-y-auto">
        <table className="w-full table-fixed border-collapse text-[13px]">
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
          <tbody>
            {pagedRows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length} className="px-3 py-6 text-center text-muted">
                  No hay métodos de pago para conectar.
                </td>
              </tr>
            ) : (
              pagedRows.map((row) => (
                <tr key={row.provetMethod} className="border-b border-grid-line align-top hover:bg-cool-grey">
                  <td className="truncate px-3 py-2 font-medium text-slate-text" title={row.provetMethod}>
                    {row.provetMethod}
                  </td>
                  <td className="border-l border-grid-line px-3 py-2">
                    <PaymentPicker row={row} source={source} disabled={disabled} onSelect={onSelect} />
                  </td>
                  <td className="border-l border-grid-line px-3 py-2 text-muted">
                    {row.siigoPaymentCategory ? CATEGORY_LABELS[row.siigoPaymentCategory] ?? row.siigoPaymentCategory : "—"}
                  </td>
                  <td className="border-l border-grid-line px-3 py-2">
                    {row.mapped && row.siigoPaymentActive === false ? (
                      <>
                        <Badge tone="err" icon={<OctagonAlert className="h-3.5 w-3.5" aria-hidden="true" />}>Inactivo en Siigo</Badge>
                        <span className="mt-0.5 block text-xs text-muted">Está inactivo en Siigo Nube: emitir con él fallará.</span>
                      </>
                    ) : row.mapped ? (
                      <Badge tone="ok" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}>Listo</Badge>
                    ) : (
                      <Badge tone="err" icon={<OctagonAlert className="h-3.5 w-3.5" aria-hidden="true" />}>Sin tipo de pago</Badge>
                    )}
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
        total={rows.length}
        onPageChange={setPage}
        onPageSizeChange={handlePageSizeChange}
      />
    </section>
  );
}