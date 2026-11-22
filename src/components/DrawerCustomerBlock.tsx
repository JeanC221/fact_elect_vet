import type { ReactNode } from "react";
import { Pencil } from "lucide-react";
import type { DrawerCustomerView } from "@/mappers/drawerCustomerView";
import { IDENTIFICATION_TYPES, identificationTypes } from "@/mappers/identificationTypes";
import type { QuickEditFormValues } from "@/mappers/consultationQueue";
import { Badge, type BadgeTone } from "./ui/Badge";
import { AyudaGlobo } from "./AyudaGlobo";

const TONE: Record<DrawerCustomerView["badge"]["tone"], BadgeTone> = { ok: "ok", warn: "warn", info: "info", muted: "neutral" };
const BOX: Record<DrawerCustomerView["badge"]["tone"], string> = { ok: "border-grid-line", warn: "border-status-draft-border", info: "border-info-border", muted: "border-grid-line" };
const INPUT = "h-[34px] w-full rounded-md border border-input-border bg-pure-white px-2.5 text-sm text-slate-text disabled:opacity-50";
const LINK = "text-xs font-semibold text-clinical-blue hover:underline disabled:opacity-40";

const NOTES: Partial<Record<DrawerCustomerView["state"], string>> = {
  existing_diff: "Para cambiarlo, corríjalo en Siigo y recargue.",
  existing_no_email: "Agréguele un contacto con correo en Siigo Nube y pulse Reintentar. Siigo no usa el correo de Provet para un cliente que ya existe.",
  unconfirmed: "No se pudo consultar Siigo. Si el cliente ya existe, Siigo usará sus datos.",
  new: "Estos datos crean el cliente en Siigo. Provet no cambia.",
};

const ID_ONLY_NOTE = "Siigo ya tiene a este cliente: la factura se envía solo con su documento y Siigo usa sus datos y su correo.";

export interface DrawerCustomerBlockProps {
  view: DrawerCustomerView;
  editingDocument: boolean;
  disabled: boolean;
  onRetry: () => void;
  onEditDocument: () => void;
  onDocumentChange: (patch: Partial<Pick<QuickEditFormValues, "identificationType" | "identificationNumber">>) => void;
  onRestoreProvet: () => void;
  /** The editable fields (`DrawerCustomerFields`). */
  children?: ReactNode;
}

/** Plan CF · CF5 (§2) — «Se factura a»: badge, read-only lines, Provet ↔ invoice differences, ✎ and Reintentar. Presentation only; nothing here blocks. */
export function DrawerCustomerBlock({ view, editingDocument, disabled, onRetry, onEditDocument, onDocumentChange, onRestoreProvet, children }: DrawerCustomerBlockProps) {
  const own = new Set(view.visibleFields);
  const final = view.state === "final_consumer";
  const docRow = view.rows.find((r) => r.label === "Documento");
  // CE5: «solo documento» — Siigo already has this customer, so only the document goes out (its name and e-mail stay Siigo's).
  const note = view.idOnly ? ID_ONLY_NOTE : NOTES[view.state];
  const pencil = view.rows.length > 0 && !final && (
    <button type="button" aria-label="Cambiar el documento" title="Facturar a otro documento" onClick={onEditDocument} disabled={disabled} className="inline-flex align-middle text-clinical-blue disabled:opacity-40"><Pencil className="ml-1 h-3 w-3" aria-hidden="true" /></button>
  );
  return (
    <div className={`flex flex-col gap-2 rounded-md border p-2.5 ${BOX[view.badge.tone]}`} data-testid="customer-block" data-state={view.state}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center">
          <Badge tone={TONE[view.badge.tone]}>{view.badge.label}</Badge>
          {/* The «?» explains the NAME case only; it renders nothing while the term is «porRevisar». */}
          {view.differences.some((d) => d.field === "name") && <AyudaGlobo term="nombre-distinto" />}
        </span>
        {view.canRetry && <button type="button" onClick={onRetry} disabled={disabled} className={LINK}>Reintentar</button>}
      </div>
      {view.rows.length > 0 && (
        <dl className="grid grid-cols-[84px_1fr] gap-x-2 gap-y-1 text-[13px]">
          {view.rows.map((r) => (
            <div key={r.label} className="contents">
              <dt className="text-muted">{r.label}</dt>
              <dd className="min-w-0 break-words text-slate-text">
                {r.value === null ? <span className="font-semibold text-status-draft-text">Sin correo en Siigo</span> : r.label === "Nombre" ? <b>{r.value}</b> : r.value}
                {r === docRow && pencil}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {editingDocument && !final && (
        <div className="grid grid-cols-2 gap-2">
          {!own.has("identificationType") && (
            <select id="qe-identificationType" aria-label="Tipo de documento" disabled={disabled} className={INPUT} onChange={(e) => onDocumentChange({ identificationType: e.target.value as QuickEditFormValues["identificationType"] })} defaultValue="">
              <option value="" disabled>Tipo…</option>
              {identificationTypes.map((t) => (<option key={t} value={t}>{IDENTIFICATION_TYPES[t].label}</option>))}
            </select>
          )}
          {!own.has("identificationNumber") && <input id="qe-identificationNumber" aria-label="Número de documento" disabled={disabled} className={INPUT} onChange={(e) => onDocumentChange({ identificationNumber: e.target.value.replace(/[.\s]/g, "") })} />}
        </div>
      )}
      {view.differences.length > 0 && (
        <table className="w-full text-[13px]" data-testid="customer-differences">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-muted"><th /><th className="font-semibold">Provet</th><th className="font-semibold">Sale en la factura</th></tr></thead>
          <tbody>
            {view.differences.map((d) => (
              <tr key={d.field} className="bg-status-draft-bg text-status-draft-text">
                <td className="px-1 py-1">{d.field === "name" ? "Nombre" : "Correo"}</td><td className="px-1 py-1">{d.typed}</td><td className="px-1 py-1 font-semibold">{d.siigo ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {view.documentChanged && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone="warn">{view.documentChangedLabel}</Badge>
          <button type="button" onClick={onRestoreProvet} disabled={disabled} className={LINK}>Volver al de Provet</button>
        </div>
      )}
      {final && <button type="button" onClick={onRestoreProvet} disabled={disabled} className={`${LINK} self-start`}>Facturar a nombre del cliente de Provet</button>}
      {children}
      {note && <p className="text-xs text-muted">{note}</p>}
    </div>
  );
}
