"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Pencil, X } from "lucide-react";
import {
  formatCOP,
  formatDate,
  isQueueCustomerCompany,
  quickEditFormSchema,
  sumQuickEditItems,
  type QuickEditDetail,
  type QuickEditFormValues,
} from "@/mappers/consultationQueue";
import { toCents } from "@/schemas/provet";
import { IDENTIFICATION_TYPES, identificationHint, identificationTypes, type IdentificationTypeKey } from "@/mappers/identificationTypes";
import { parseNitInput } from "@/mappers/nitCheckDigit";
import { buildSiigoName } from "@/mappers/customerNormalizer";
import { DEFAULT_FISCAL_RESPONSIBILITY, FISCAL_CITIES, FISCAL_RESPONSIBILITIES, initialCityKey } from "@/mappers/customerFiscalCatalog";
import type { EmissionGate } from "@/mappers/emissionModeState";
import { unmappedItemDetail, type UnmappedItem } from "@/mappers/provetToSiigo";
import { EmissionModeBanner } from "./EmissionModeBanner";
import { ReconciliationBar } from "./ReconciliationBar";
import { EditLockNotice } from "./EditLockNotice";
import type { EditLockSnapshot } from "@/hooks/editLockController";
import { detailSignature, drawerRowStatus, PROVET_CHANGED_TEXT, providerChangedUnderPanel } from "@/mappers/drawerRowStatus";
import type { QueueStateStatus, QueueStateWire } from "@/mappers/queueStateWire";

interface QuickEditDrawerProps {
  detail: QuickEditDetail | null;
  isSubmitting: boolean;
  errorMessage: string | null;
  errorDetail?: string | null;
  /** Configured fallback Siigo product code (Ajustes → Mapeo), used when a consultation has no items. */
  fallbackItemCode?: string;
  /** 10.10: lines with no Siigo product to bill under (`findUnmappedItems`). Non-empty blocks the button. */
  unmappedItems?: readonly UnmappedItem[];
  /** Configured Siigo invoice (FV) document type id — required to emit, no hardcoded fallback. */
  documentTypeId?: number;
  /** Configured Siigo seller id — required to emit, no hardcoded fallback. */
  sellerId?: number;
  /** T9 (9.10): admin defaults from Ajustes → Mapeo; city preselected when Provet's has no exact match. */
  defaultCity?: string | null;
  defaultFiscalResponsibility?: string | null;
  /** Emission-mode gate. Blocks the button when the mode could not be confirmed. */
  gate: EmissionGate;
  isRetryingMode?: boolean;
  onRetryMode?: () => void;
  onClose: () => void;
  onSubmit: (values: QuickEditFormValues) => void;
  /** M.4 — this consultation's last emission ended without a known outcome: the button stays off until the queue confirms. */
  emissionBlocked?: boolean;
  /** Soft edit lock (T5). Advisory: only drives a notice, never `canSubmit`. */
  lock?: EditLockSnapshot & { takeover: () => void; dismissNotice: () => void };
  /** M.5 — the server's current word on this row (§16.3-C). Only used with `queueStateStatus === "ok"`. */
  rowState?: QueueStateWire | null;
  queueStateStatus?: QueueStateStatus | null;
}

const INPUT = "w-full rounded-md border border-grid-line bg-pure-white px-2 py-1 text-sm text-slate-text focus:border-clinical-blue focus:outline-none disabled:opacity-50";
const LABEL = "text-xs font-medium text-muted";
const ERROR = "text-2xs text-status-rejected-text";
const ROW_TONE = {
  amber: "border-status-draft-border bg-status-draft-bg text-status-draft-text",
  red: "border-status-rejected-border bg-status-rejected-bg text-status-rejected-text",
  green: "border-status-accepted-border bg-status-accepted-bg text-status-accepted-text",
} as const;

function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (<div><label className={LABEL}>{label}</label>{children}{error && <p className={ERROR}>{error}</p>}{hint && !error && <p className="text-2xs text-muted">{hint}</p>}</div>);
}

/** Person/Company and the two name halves, from Provet's own fields (9.6) or, without them, the shown name. */
function initialIdentity(d: QuickEditDetail | null): Pick<QuickEditFormValues, "personType" | "firstName" | "lastName"> {
  const name = d?.clientName ?? "";
  const c = d?.customer;
  if (c && isQueueCustomerCompany(c)) return { personType: "Company", firstName: "", lastName: "" };
  if (c && c.firstName.trim() && c.lastName.trim()) return { personType: "Person", firstName: c.firstName.trim(), lastName: c.lastName.trim() };
  const [firstName, lastName] = name.trim().split(/\s+/).filter(Boolean).length >= 2 ? buildSiigoName(name) : [name.trim(), ""];
  return { personType: "Person", firstName, lastName };
}

const joinNames = (a?: string, b?: string): string => `${a ?? ""} ${b ?? ""}`.trim();

interface FiscalDefaults { defaultCity?: string | null; defaultFiscalResponsibility?: string | null }

/** 9.10 — street and city from Provet (`customer`), else the admin default city; never an invented one. */
function initialAddress(d: QuickEditDetail | null, f: FiscalDefaults): Pick<QuickEditFormValues, "address" | "cityKey" | "fiscalResponsibility"> {
  return { address: d?.customer?.street.trim() ?? "", cityKey: initialCityKey(d?.customer?.city, f.defaultCity), fiscalResponsibility: f.defaultFiscalResponsibility ?? DEFAULT_FISCAL_RESPONSIBILITY };
}

function initialValues(d: QuickEditDetail | null, f: FiscalDefaults = {}): QuickEditFormValues {
  return { name: d?.clientName ?? "", ...initialIdentity(d), identificationType: d?.identificationType ?? "CC", identificationNumber: d?.identificationNumber ?? "", email: d?.email ?? "", phone: d?.phone ?? "", ...initialAddress(d, f), paymentMethod: d?.paymentMethod ?? "", paidAmount: d?.total ?? 0, netConfirmed: false };
}

/** Live NIT reading: «900123456-8» with the computed DV in bold, or the ambiguity warning. */
function NitCheck({ number }: { number: string }) {
  const r = parseNitInput(number);
  if (r.ok) return <p className="text-2xs text-muted" data-testid="nit-dv">NIT a emitir: {r.base}-<strong>{r.dv}</strong></p>;
  if (r.code === "ambiguous") return <p className="text-2xs text-status-draft-text" data-testid="nit-ambiguous">Puede incluir el dígito de verificación: escriba el guion antes de él (ej. 900123456-8).</p>;
  return null;
}

export function QuickEditDrawer({ detail, isSubmitting, errorMessage, errorDetail, fallbackItemCode, unmappedItems = [], documentTypeId, sellerId, defaultCity, defaultFiscalResponsibility, gate, emissionBlocked = false, isRetryingMode = false, onRetryMode, onClose, onSubmit, lock, rowState = null, queueStateStatus = null }: QuickEditDrawerProps) {
  const defaults = { defaultCity, defaultFiscalResponsibility };
  const [values, setValues] = useState<QuickEditFormValues>(() => initialValues(detail, defaults));
  const [isEditingAmount, setIsEditingAmount] = useState(false);
  // M.5 (E13): amounts the panel opened (or the user last accepted) with; a later poll that differs raises the notice.
  const currentSignature = detailSignature(detail);
  const [reviewedSignature, setReviewedSignature] = useState<string | null>(currentSignature);
  // The fiscal responsibility last filled in from the admin default (to tell it apart from a user's choice).
  const appliedFiscal = useRef(values.fiscalResponsibility);
  useEffect(() => {
    const next = initialValues(detail, defaults);
    appliedFiscal.current = next.fiscalResponsibility;
    setValues(next);
    setIsEditingAmount(false);
    setReviewedSignature(detailSignature(detail));
  }, [detail?.id]);
  // The defaults load with the mapping (and reload on a `storage` event): a late
  // load only fills a city still empty and a responsibility still at the old
  // default — it never resets the rest of the form (`/code-review` of 9.10, #1).
  useEffect(() => {
    const fill = initialAddress(detail, defaults);
    const previousDefault = appliedFiscal.current;
    appliedFiscal.current = fill.fiscalResponsibility;
    setValues((prev) => ({
      ...prev,
      cityKey: prev.cityKey || fill.cityKey,
      fiscalResponsibility: prev.fiscalResponsibility === previousDefault ? fill.fiscalResponsibility : prev.fiscalResponsibility,
    }));
  }, [defaultCity, defaultFiscalResponsibility]);
  const update = (patch: Partial<QuickEditFormValues>) => setValues((prev) => ({ ...prev, ...patch }));

  const parsed = quickEditFormSchema.safeParse(values);
  const errors: Record<string, string> = parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]));
  // C-3(a). Compares against the amount Siigo will actually be charged
  // (sumQuickEditItems mirrors provetToSiigo.ts's sumLineTotals), never
  // against the raw Provet header (detail.total) — the two only agree to
  // the cent when there is no credit note in play (C-11/C-15).
  const balanced = toCents(sumQuickEditItems(detail?.items ?? [])) - toCents(values.paidAmount) === 0;
  const missingFallback = detail !== null && detail.items.length === 0 && !fallbackItemCode;
  const missingSiigoSettings = !documentTypeId || !sellerId;
  // C-11. Provet's header total and its own invoice rows disagree for this
  // consultation. Unlike the two checks above, this one cannot be fixed from
  // Ajustes — the source data itself is wrong — so it is styled as a rejection,
  // not as a pending configuration step.
  const totalMismatch = detail?.totalMismatch ?? null;
  // C-16. NOT a disagreement: an invoice and its credit note cancel each
  // other to the cent. Both of Provet's numbers are correct here, so this is
  // deliberately a separate flag from totalMismatch rather than folded into
  // it — the two need different messages and neither should imply the other.
  const fullyReversed = detail?.fullyReversed ?? false;
  // C-18. Independent of totalMismatch: after the fix in provetToQueue.ts,
  // a consultation with a real credit note has items/total that AGREE (they
  // are the ordinaria's rows alone), so totalMismatch is null for it — the
  // checkbox below has to gate on this flag too, or the button would submit
  // silently with no review at all for exactly the consultations that most
  // need one.
  const hasCreditNote = detail?.hasCreditNote ?? false;
  // gate.canEmit is part of canSubmit so the button is genuinely disabled,
  // not merely refused after the click as the old modeNotReady check was.
  // C-15: a totalMismatch no longer hard-blocks by itself — the clinic can
  // confirm the neto (checkbox below) once they've reviewed the invoice +
  // credit-note lines. The server independently re-verifies a real credit
  // note backs this consultation before honoring that confirmation
  // (consultationInvoiceTotal.ts's hasRealCreditNote) — this checkbox is
  // never, on its own, sufficient to emit.
  const rowStatus = drawerRowStatus(rowState, queueStateStatus);
  const providerChanged = providerChangedUnderPanel(reviewedSignature, currentSignature);
  const canSubmit = parsed.success && balanced && !isSubmitting && detail !== null && values.paymentMethod !== "" && !missingFallback && unmappedItems.length === 0 && !missingSiigoSettings && (!totalMismatch || values.netConfirmed) && (!hasCreditNote || values.netConfirmed) && !fullyReversed && gate.canEmit && !emissionBlocked && !rowStatus && !providerChanged;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) onClose();
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && canSubmit) onSubmit(values);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [canSubmit, isSubmitting, onClose, onSubmit, values]);

  if (detail === null) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onMouseDown={(e) => { if (e.target === e.currentTarget && !isSubmitting) onClose(); }}>
      <aside className="relative scrollbar-thin flex h-full w-[480px] max-w-full flex-col overflow-y-auto border-l border-grid-line bg-pure-white">
        {isSubmitting && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-pure-white/90 backdrop-blur-sm">
            <Loader2 className="h-10 w-10 animate-spin text-clinical-blue" />
            <p className="text-sm font-semibold text-slate-text">Emitiendo factura a la DIAN…</p>
            <p className="max-w-xs text-center text-xs text-muted">Esto puede tardar unos segundos. No cierre esta ventana.</p>
          </div>
        )}
        <header className="flex items-center justify-between border-b border-grid-line px-4 py-3">
          <h2 className="text-base font-semibold text-slate-text">Edición Rápida · {detail.id}</h2>
          <button type="button" onClick={onClose} disabled={isSubmitting} aria-label="Cerrar" className="rounded-md p-1 text-muted hover:bg-cool-grey disabled:opacity-40"><X className="h-4 w-4" /></button>
        </header>
        <div className="flex-1 space-y-3 p-3">
          {lock && <EditLockNotice status={lock.status} holder={lock.holder} onClose={onClose} onTakeover={lock.takeover} onDismiss={lock.dismissNotice} />}
          {rowStatus && (
            <div role="status" data-testid="row-status-banner" data-tone={rowStatus.tone} className={`flex items-start gap-2 rounded-md border px-2 py-2 text-xs ${ROW_TONE[rowStatus.tone]}`}>
              {rowStatus.tone === "green" ? <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" /> : <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />}
              <span className="flex-1">{rowStatus.text}</span>
              {rowStatus.offerClose && <button type="button" onClick={onClose} disabled={isSubmitting} className="shrink-0 rounded px-1 font-semibold underline">Cerrar</button>}
            </div>
          )}
          {providerChanged && (
            <div role="alert" data-testid="provet-changed-notice" className={`flex items-start gap-2 rounded-md border px-2 py-2 text-xs ${ROW_TONE.amber}`}>
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span className="flex-1">{PROVET_CHANGED_TEXT}</span>
              <button type="button" onClick={() => setReviewedSignature(currentSignature)} disabled={isSubmitting} className="shrink-0 rounded px-1 font-semibold underline">Revisé los datos</button>
            </div>
          )}
          <div className="rounded-md border border-grid-line bg-cool-grey p-2 text-xs">
            <div className="text-muted">Paciente</div>
            <div className="font-medium text-slate-text">{detail.patientName}</div>
            <div className="mt-1 text-muted">Fecha</div>
            <div className="font-medium text-slate-text">{formatDate(detail.createdAt)}</div>
          </div>
          <Field label="Tipo de cliente">
            <div role="radiogroup" aria-label="Tipo de cliente" className="flex gap-2">
              {(["Person", "Company"] as const).map((t) => (
                <label key={t} className="flex items-center gap-1 text-sm text-slate-text">
                  <input type="radio" name="personType" checked={values.personType === t} onChange={() => update({ personType: t, name: t === "Person" ? joinNames(values.firstName, values.lastName) : values.name })} disabled={isSubmitting} />
                  {t === "Person" ? "Persona" : "Empresa"}
                </label>
              ))}
            </div>
          </Field>
          {values.personType === "Company" ? (
            <Field label="Razón social" error={errors.name}>
              <input value={values.name} onChange={(e) => update({ name: e.target.value })} className={INPUT} disabled={isSubmitting} />
            </Field>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Nombres" error={errors.firstName}>
                <input value={values.firstName ?? ""} onChange={(e) => update({ firstName: e.target.value, name: joinNames(e.target.value, values.lastName) })} className={INPUT} disabled={isSubmitting} />
              </Field>
              <Field label="Apellidos" error={errors.lastName}>
                <input value={values.lastName ?? ""} onChange={(e) => update({ lastName: e.target.value, name: joinNames(values.firstName, e.target.value) })} className={INPUT} disabled={isSubmitting} />
              </Field>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo ID">
              <select value={values.identificationType} onChange={(e) => update({ identificationType: e.target.value as QuickEditFormValues["identificationType"] })} className={INPUT} disabled={isSubmitting}>
                {identificationTypes.map((t) => (<option key={t} value={t}>{IDENTIFICATION_TYPES[t].label}</option>))}
              </select>
            </Field>
            <Field label="Número / NIT" error={errors.identificationNumber} hint={identificationHint(values.identificationType as IdentificationTypeKey)}>
              <input value={values.identificationNumber} onChange={(e) => update({ identificationNumber: e.target.value.replace(/[.\s]/g, "") })} className={INPUT} disabled={isSubmitting} />
              {values.identificationType === "NIT" && <NitCheck number={values.identificationNumber} />}
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Correo electrónico" error={errors.email ? (values.email.trim() ? errors.email : "Falta correo") : undefined}>
              <input type="email" value={values.email} onChange={(e) => update({ email: e.target.value })} className={INPUT} disabled={isSubmitting} />
            </Field>
            <Field label="Teléfono (opcional)" error={errors.phone ? (values.phone.length < 7 ? "Mínimo 7 dígitos" : errors.phone) : undefined}>
              <input value={values.phone} onChange={(e) => update({ phone: e.target.value.replace(/\D/g, "").slice(0, 10) })} className={INPUT} disabled={isSubmitting} placeholder="Ej. 3105550101" />
            </Field>
          </div>
          <Field label="Dirección" error={errors.address}>
            <input value={values.address ?? ""} onChange={(e) => update({ address: e.target.value })} className={INPUT} disabled={isSubmitting} placeholder="Ej. Calle 80 #45-23" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Ciudad" error={errors.cityKey} hint={detail.customer?.city ? `En Provet: ${detail.customer.city}` : undefined}>
              <select value={values.cityKey ?? ""} onChange={(e) => update({ cityKey: e.target.value })} className={INPUT} disabled={isSubmitting} data-testid="city-select">
                <option value="">Seleccionar ciudad</option>
                {FISCAL_CITIES.map((c) => (<option key={c.key} value={c.key}>{c.label}</option>))}
              </select>
            </Field>
            <Field label="Responsabilidad fiscal" error={errors.fiscalResponsibility}>
              <select value={values.fiscalResponsibility ?? ""} onChange={(e) => update({ fiscalResponsibility: e.target.value })} className={INPUT} disabled={isSubmitting}>
                {FISCAL_RESPONSIBILITIES.map((r) => (<option key={r.code} value={r.code}>{r.label}</option>))}
              </select>
            </Field>
          </div>
          <p className="text-2xs text-muted" data-testid="existing-customer-notice">Dirección, ciudad y responsabilidad solo se usan si el cliente aún no existe en Siigo. Si ya existe, la factura sale con los datos guardados en Siigo Nube (nombre incluido): corríjalos allí.</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Método de pago">
              <select value={values.paymentMethod} onChange={(e) => update({ paymentMethod: e.target.value })} className={INPUT} disabled={isSubmitting}>
                <option value="">Seleccionar Medio de Pago</option>
                {detail.paymentMethodOptions.map((m) => (<option key={m.provetMethod} value={m.provetMethod}>{m.provetMethod}</option>))}
              </select>
            </Field>
            <Field label="Monto pagado (COP)">
              {isEditingAmount ? (
                <div className="flex items-center gap-1">
                  <input type="number" min={0} step="0.01" value={values.paidAmount} onChange={(e) => update({ paidAmount: Math.round(Number(e.target.value) * 100) / 100 })} className={INPUT} disabled={isSubmitting} />
                  <button type="button" onClick={() => setIsEditingAmount(false)} disabled={isSubmitting} className="shrink-0 rounded p-0.5 text-status-accepted-text hover:bg-cool-grey disabled:opacity-40" aria-label="Confirmar monto pagado">
                    <CheckCircle2 className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span className={`text-sm font-semibold ${balanced ? "text-slate-text" : "text-status-rejected-text"}`}>
                    {formatCOP(values.paidAmount)} COP
                  </span>
                  <button type="button" onClick={() => setIsEditingAmount((prev) => !prev)} disabled={isSubmitting} className="rounded p-0.5 text-muted hover:bg-cool-grey hover:text-clinical-blue disabled:opacity-40" aria-label="Editar monto pagado">
                    <Pencil className="h-4 w-4" />
                  </button>
                </div>
              )}
            </Field>
          </div>
          {isEditingAmount && <ReconciliationBar consultationTotal={detail.total} paidAmount={values.paidAmount} />}
          {isEditingAmount && !balanced && <p className={ERROR}>El total pagado no coincide con el total de la consulta.</p>}
          <div className="rounded-md border border-grid-line">
            <div className="border-b border-grid-line px-2 py-1 text-xs font-semibold text-muted">Ítems</div>
            <table className="w-full text-xs"><tbody>
              {detail.items.map((it) => (<tr key={it.code} className="border-b border-grid-line last:border-0"><td className="px-2 py-1 text-slate-text">{it.name}</td><td className="px-2 py-1 text-right text-muted">x{it.quantity}</td><td className="px-2 py-1 text-right font-medium text-slate-text">{formatCOP(it.lineTotal)}</td></tr>))}
            </tbody></table>
          </div>
          {missingFallback && (
            <div className="flex items-start gap-2 rounded-md border border-status-draft-border bg-status-draft-bg px-2 py-2 text-xs text-status-draft-text">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>Esta consulta no tiene ítems registrados en Provet.</span>
            </div>
          )}
          {/* 10.10. Same check as the mapper's UnmappedItemError, shown before submit. Styled as a
              rejection: emitting would bill these lines without IVA or under an unknown code. */}
          {unmappedItems.length > 0 && (
            <div className="flex items-start gap-2 rounded-md border border-status-rejected-border bg-status-rejected-bg px-2 py-2 text-xs text-status-rejected-text" data-testid="unmapped-items">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>
                Sin producto de Siigo válido: {unmappedItems.map((i) => `«${i.name}» (${unmappedItemDetail(i)})`).join(", ")}.
                Mapee cada ítem y sincronice el catálogo en Ajustes → Mapeo de Catálogo antes de emitir.
              </span>
            </div>
          )}
          {missingSiigoSettings && (
            <div className="flex items-start gap-2 rounded-md border border-status-draft-border bg-status-draft-bg px-2 py-2 text-xs text-status-draft-text">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>Falta configurar {!documentTypeId && !sellerId ? "el tipo de documento y el vendedor" : !documentTypeId ? "el tipo de documento" : "el vendedor"} de Siigo en Ajustes → Mapeo de Catálogo antes de poder emitir.</span>
            </div>
          )}
          {totalMismatch && (
            <div className="flex items-start gap-2 rounded-md border border-status-rejected-border bg-status-rejected-bg px-2 py-2 text-xs text-status-rejected-text">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>
                Los totales de Provet no cuadran: la factura dice {formatCOP(totalMismatch.expectedTotal)} y sus líneas
                suman {formatCOP(totalMismatch.itemsTotal)}. Revise las líneas arriba — si esto es una nota de crédito
                ya reflejada en la consulta, confirme el neto abajo; si no, corríjalo en Provet Cloud antes de emitir.
              </span>
            </div>
          )}
          {/* C-18. Own message, independent of totalMismatch: after
              provetToQueue.ts's fix, items/total AGREE for a consultation
              with a real credit note (they are the ordinaria's rows alone),
              so totalMismatch is null here and would say nothing is wrong —
              which would be misleading. Provet already refunded part of this
              consultation; emitting the ordinaria at its gross amount needs
              the same human review as a mismatch, just for a different, honest
              reason. */}
          {hasCreditNote && !totalMismatch && !fullyReversed && (
            <div className="flex items-start gap-2 rounded-md border border-status-rejected-border bg-status-rejected-bg px-2 py-2 text-xs text-status-rejected-text">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>
                Esta consulta tiene una nota crédito parcial en Provet. Se emite la factura ordinaria (arriba) por su
                valor completo; la nota crédito se emite después, aparte, desde «Notas crédito pendientes». Confirme
                abajo antes de emitir.
              </span>
            </div>
          )}
          {/* C-15/C-18. Human confirmation only — this checkbox does not decide
              anything about sign convention (never inferred: see
              `### Por qué C-15 NO netea la cabecera` in PROJECT_STATE.md).
              It only records that a person reviewed the lines above and
              judges the neto correct. The server independently re-verifies
              a real credit note backs this consultation
              (hasRealCreditNote) before it will actually honor this — an
              unconfirmed or fabricated flag still gets EmissionTotalMismatchError.
              Shown for EITHER totalMismatch or hasCreditNote: same human
              judgment call, two different (and honestly named) reasons to ask
              for it. */}
          {(totalMismatch || hasCreditNote) && !fullyReversed && (
            <label className="flex items-start gap-2 rounded-md border border-grid-line bg-cool-grey px-2 py-2 text-xs text-slate-text">
              <input
                type="checkbox"
                checked={values.netConfirmed}
                onChange={(e) => {
                  const checked = e.target.checked;
                  // Without this, checking the box does nothing visible:
                  // "Monto pagado" still defaults to detail.total (the raw
                  // Provet header — initialValues) and `balanced` compares
                  // it against sumQuickEditItems (C-3(a)), which is exactly
                  // the number this checkbox exists because it disagrees
                  // with. Only auto-fills on check; unchecking never
                  // overwrites a value the staff may have retyped by hand.
                  update({
                    netConfirmed: checked,
                    ...(checked && detail ? { paidAmount: sumQuickEditItems(detail.items) } : {}),
                  });
                }}
                disabled={isSubmitting}
                className="mt-0.5 shrink-0"
              />
              <span>Confirmo que el neto mostrado es correcto.</span>
            </label>
          )}
          {/* C-16: own message — no hay descuadre que revisar, ambos importes de
              Provet son correctos. No reutiliza el texto de totalMismatch, que
              aquí sería falso. */}
          {fullyReversed && (
            <div className="flex items-start gap-2 rounded-md border border-status-draft-border bg-status-draft-bg px-2 py-2 text-xs text-status-draft-text">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>
                Esta consulta fue facturada por {formatCOP(detail.total)} y luego revertida por completo con una nota
                crédito por el mismo importe. No hay factura que emitir: ambos importes de Provet son correctos y
                suman cero.
              </span>
            </div>
          )}
          <EmissionModeBanner gate={gate} isRetrying={isRetryingMode} onRetry={onRetryMode} />
          {errorMessage && <div className="flex items-start gap-2 rounded-md border border-status-rejected-border bg-status-rejected-bg px-2 py-2 text-xs text-status-rejected-text"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /><span>{errorDetail ?? errorMessage}</span></div>}
        </div>
        <footer className="border-t border-grid-line p-3">
          <button type="button" onClick={() => canSubmit && onSubmit(values)} disabled={!canSubmit} className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-clinical-blue px-3 py-2 text-sm font-semibold text-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active disabled:cursor-not-allowed disabled:opacity-50">{isSubmitting ? (<><Loader2 className="h-4 w-4 animate-spin" /> Emitiendo a DIAN...</>) : "Emitir Factura"}</button>
          <p className="mt-1 text-center text-2xs text-muted">Esc para cerrar · Ctrl+Enter para emitir</p>
        </footer>
      </aside>
    </div>
  );
}