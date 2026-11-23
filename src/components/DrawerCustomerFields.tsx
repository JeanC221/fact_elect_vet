import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import type { QuickEditFormValues } from "@/mappers/consultationQueue";
import type { CustomerFieldKey, DrawerCustomerView } from "@/mappers/drawerCustomerView";
import type { CustomerWarning } from "@/mappers/customerDataWarnings";
import { IDENTIFICATION_TYPES, identificationHint, identificationTypes, type IdentificationTypeKey } from "@/mappers/identificationTypes";
import { emailHint } from "@/mappers/emailHint";
import { parseNitInput } from "@/mappers/nitCheckDigit";
import { FISCAL_CITIES, FISCAL_RESPONSIBILITIES } from "@/mappers/customerFiscalCatalog";
import { Badge } from "./ui/Badge";

const INPUT = "h-[34px] w-full rounded-md border border-input-border bg-pure-white px-2.5 text-sm text-slate-text disabled:opacity-50";
const INPUT_ERR = "border-danger shadow-[inset_0_0_0_1px_#B42318]";
const FULL = new Set<CustomerFieldKey>(["name", "email", "address"]);
/** F-09: solo estos tipos llevan dígitos puros. El NIT queda fuera: se escribe con guion antes del dígito de verificación y el teclado numérico no lo tiene. */
const NUMERIC_DOC = new Set<string>(["CC", "TI"]);
const joinNames = (a?: string, b?: string): string => `${a ?? ""} ${b ?? ""}`.trim();

export interface DrawerCustomerFieldsProps {
  view: DrawerCustomerView;
  values: QuickEditFormValues;
  /** Errors to SHOW (the parent decides when: a new customer's are visible on open, plan H10). */
  errors: Record<string, string>;
  warnings: readonly CustomerWarning[];
  /** Where each value came from («Provet», «Por defecto»), shown small beside the label. */
  origins: Partial<Record<CustomerFieldKey, string>>;
  disabled: boolean;
  onChange: (patch: Partial<QuickEditFormValues>) => void;
  onTouch: (key: string) => () => void;
  /** The fold above already shows the ✓/✕ chips: don't repeat them. */
  folded?: boolean;
}

/** Plan CF · CF5 — the customer's editable fields (only `view.visibleFields`), with ✓/✕ chips and the amber notices. Presentation only. */
export function DrawerCustomerFields({ view, values, errors, warnings, origins, disabled, onChange, onTouch, folded = false }: DrawerCustomerFieldsProps) {
  const box = (key: CustomerFieldKey, label: string, control: (cls: Record<string, unknown>) => ReactNode, hint?: ReactNode) => {
    const error = errors[key] ? (key === "email" ? emailHint(values.email) : key === "phone" && values.phone.length < 7 ? "Mínimo 7 dígitos" : errors[key]) : undefined;
    const props = { id: `qe-${key}`, disabled, onBlur: onTouch(key), "aria-invalid": error ? true : undefined, "aria-describedby": error ? `qe-${key}-err` : undefined, className: error ? `${INPUT} ${INPUT_ERR}` : INPUT };
    return (
      <div key={key} className={`flex min-w-0 flex-col gap-1 ${FULL.has(key) ? "col-span-2" : ""}`}>
        <label htmlFor={`qe-${key}`} className="flex justify-between gap-1 text-[13px] font-semibold text-slate-text">{label}{origins[key] && <small className="text-[10.5px] font-semibold text-muted">{origins[key]}</small>}</label>
        {control(props)}
        {error && <p id={`qe-${key}-err`} className="flex items-center gap-1 text-xs font-semibold text-status-rejected-text"><AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />{error}</p>}
        {hint}
      </div>
    );
  };
  const nit = values.identificationType === "NIT" ? parseNitInput(values.identificationNumber) : null;
  const render: Record<CustomerFieldKey, () => ReactNode> = {
    name: () => box("name", "Razón social", (p) => <input value={values.name} onChange={(e) => onChange({ name: e.target.value })} {...p} />),
    firstName: () => box("firstName", "Nombres", (p) => <input value={values.firstName ?? ""} onChange={(e) => onChange({ firstName: e.target.value, name: joinNames(e.target.value, values.lastName) })} {...p} />),
    lastName: () => box("lastName", "Apellidos", (p) => <input value={values.lastName ?? ""} onChange={(e) => onChange({ lastName: e.target.value, name: joinNames(values.firstName, e.target.value) })} {...p} />),
    identificationType: () => box("identificationType", "Tipo de documento", (p) => (
      <select value={values.identificationType} onChange={(e) => onChange({ identificationType: e.target.value as QuickEditFormValues["identificationType"] })} {...p}>
        {identificationTypes.map((t) => (<option key={t} value={t}>{IDENTIFICATION_TYPES[t].label}</option>))}
      </select>)),
    identificationNumber: () => box("identificationNumber", "Número de documento", (p) => <input inputMode={NUMERIC_DOC.has(values.identificationType) ? "numeric" : undefined} value={values.identificationNumber} onChange={(e) => onChange({ identificationNumber: e.target.value.replace(/[.\s]/g, "") })} {...p} />, <>
      <p className="text-xs text-muted">{identificationHint(values.identificationType as IdentificationTypeKey)}</p>
      {nit?.ok && <p className="text-xs text-muted" data-testid="nit-dv">NIT a emitir: {nit.base}-<strong>{nit.dv}</strong></p>}
      {nit && !nit.ok && nit.code === "ambiguous" && <p className="text-xs text-status-draft-text" data-testid="nit-ambiguous">Puede incluir el dígito de verificación: escriba el guion antes de él (ej. 900123456-8).</p>}
    </>),
    phone: () => box("phone", "Teléfono", (p) => <input inputMode="tel" autoComplete="off" value={values.phone} onChange={(e) => onChange({ phone: e.target.value.replace(/\D/g, "").slice(0, 10) })} placeholder="Ej. 3105550101" {...p} />),
    email: () => box("email", "Correo", (p) => <input type="email" value={values.email} onChange={(e) => onChange({ email: e.target.value })} {...p} />),
    address: () => box("address", "Dirección", (p) => <input value={values.address ?? ""} onChange={(e) => onChange({ address: e.target.value })} placeholder="Ej. Calle 80 #45-23" {...p} />),
    cityKey: () => box("cityKey", "Ciudad", (p) => (
      <select value={values.cityKey ?? ""} onChange={(e) => onChange({ cityKey: e.target.value })} data-testid="city-select" {...p}>
        <option value="">Seleccionar ciudad</option>
        {FISCAL_CITIES.map((c) => (<option key={c.key} value={c.key}>{c.label}</option>))}
      </select>)),
    fiscalResponsibility: () => box("fiscalResponsibility", "Responsabilidad fiscal", (p) => (
      <select value={values.fiscalResponsibility ?? ""} onChange={(e) => onChange({ fiscalResponsibility: e.target.value })} {...p}>
        {FISCAL_RESPONSIBILITIES.map((r) => (<option key={r.code} value={r.code}>{r.label}</option>))}
      </select>)),
  };
  if (view.visibleFields.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {!folded && view.chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="customer-chips">
          {view.chips.map((c) => (<Badge key={c.key} tone={c.ok ? "ok" : "err"}>{c.ok ? "✓" : "✕"} {c.label}</Badge>))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">{view.visibleFields.map((k) => render[k]())}</div>
      {warnings.map((w) => (<p key={w.code} role="status" className="flex items-start gap-1 text-xs text-status-draft-text"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />{w.text}</p>))}
    </div>
  );
}
