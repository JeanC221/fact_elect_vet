"use client";

import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { selectClasses } from "@/components/ui/Field";
import type { SiigoDocumentTypeCatalogEntry, SiigoSeller } from "@/schemas/siigo";

interface EmissionSettingsProps {
  documentTypes: SiigoDocumentTypeCatalogEntry[];
  sellers: SiigoSeller[];
  documentTypeId: number | null;
  creditNoteDocumentTypeId: number | null;
  sellerId: number | null;
  onDocumentTypeChange: (id: number | null) => void;
  onCreditNoteDocumentTypeChange: (id: number | null) => void;
  onSellerChange: (id: number | null) => void;
}

/** Lista cerrada de un ajuste de emisión obligatorio. Sin elegir, lo dice junto a la etiqueta. */
function SettingSelect({
  id,
  label,
  hint,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: number | null;
  options: { id: number; label: string; disabled?: boolean }[];
  onChange: (id: number | null) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="block text-[13px] font-medium text-slate-text">{label}</label>
        {value === null && (
          <Badge tone="warn" icon={<AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}>Sin elegir</Badge>
        )}
      </div>
      <select
        id={id}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        className={selectClasses()}
        aria-describedby={`${id}-help`}
      >
        <option value="">Elija una opción…</option>
        {options.map((opt) => (
          <option key={opt.id} value={opt.id} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
      </select>
      <p id={`${id}-help`} className="text-xs text-muted">{hint}</p>
    </div>
  );
}

export function EmissionSettings({
  documentTypes,
  sellers,
  documentTypeId,
  creditNoteDocumentTypeId,
  sellerId,
  onDocumentTypeChange,
  onCreditNoteDocumentTypeChange,
  onSellerChange,
}: EmissionSettingsProps) {
  const fvTypes = documentTypes.filter((d) => d.type === "FV");
  const ncTypes = documentTypes.filter((d) => d.type === "NC");
  const allConfigured = documentTypeId !== null && creditNoteDocumentTypeId !== null && sellerId !== null;

  return (
    <section className="flex flex-col gap-3 rounded-md border border-grid-line bg-pure-white p-4">
      <div className="flex items-center justify-between gap-2 border-b border-grid-line pb-2">
        <h2 className="text-base font-semibold text-slate-text">Configuración de emisión</h2>
        {allConfigured ? (
          <Badge tone="ok" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}>Completa</Badge>
        ) : (
          <Badge tone="warn" icon={<AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}>Incompleta: se necesita para facturar y anular</Badge>
        )}
      </div>
      {documentTypes.length === 0 && sellers.length === 0 ? (
        <p className="text-[13px] text-muted">
          Use «Sincronizar catálogos» (más abajo, en la tabla de ítems) para ver los comprobantes y vendedores reales de su cuenta de Siigo.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SettingSelect
            id="emission-invoice-doc"
            label="Comprobante de factura"
            hint="Se usa en cada factura. Debe estar activo en Siigo Nube."
            value={documentTypeId}
            options={fvTypes.map((d) => ({ id: d.id, label: `${d.name} (${d.code})`, disabled: !d.active }))}
            onChange={onDocumentTypeChange}
          />
          <SettingSelect
            id="emission-credit-note-doc"
            label="Comprobante de nota crédito"
            hint="Se usa al anular o devolver."
            value={creditNoteDocumentTypeId}
            options={ncTypes.map((d) => ({ id: d.id, label: `${d.name} (${d.code})`, disabled: !d.active }))}
            onChange={onCreditNoteDocumentTypeChange}
          />
          <SettingSelect
            id="emission-seller"
            label="Vendedor en Siigo"
            hint="Queda asociado a cada factura emitida desde esta app."
            value={sellerId}
            options={sellers.map((s) => ({ id: s.id, label: `${s.first_name} ${s.last_name}`.trim(), disabled: !s.active }))}
            onChange={onSellerChange}
          />
        </div>
      )}
    </section>
  );
}
