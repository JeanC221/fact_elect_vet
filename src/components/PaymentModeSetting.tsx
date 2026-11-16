"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { FieldError, selectClasses } from "@/components/ui/Field";
import type { InvoicePaymentMode } from "@/mappers/paymentMode";
import type { SiigoPaymentType } from "@/schemas/siigo";

export interface PaymentModePatch {
  invoicePaymentMode: InvoicePaymentMode;
  creditPaymentTypeId: number | null;
}

interface PaymentModeSettingProps {
  /** `undefined`: a mapping from before A2 — it is `contado`. */
  mode: InvoicePaymentMode | undefined;
  creditPaymentTypeId: number | null | undefined;
  /** The synced Siigo FV payment-type catalog. */
  paymentTypes: SiigoPaymentType[];
  onChange: (patch: PaymentModePatch) => void;
  /** Spanish message of the last refused save (§2.3), shown next to the field. */
  error?: string | null;
  /** Test seam: starts with this mode awaiting confirmation. */
  initialPending?: InvoicePaymentMode | null;
}

/** Forms Siigo can take as credit: active and with `due_date: true` (the flag that makes `payments[].due_date` mandatory). */
export function creditFormOptions(types: SiigoPaymentType[]): SiigoPaymentType[] {
  return types.filter((t) => t.active !== false && t.due_date === true);
}

/** `credito` without an emittable form cannot be saved (the server refuses it too: T7). */
export function paymentModeBlocksSave(
  mode: InvoicePaymentMode | undefined,
  creditPaymentTypeId: number | null | undefined,
  types: SiigoPaymentType[],
): boolean {
  if (mode !== "credito") return false;
  return !creditFormOptions(types).some((t) => t.id === creditPaymentTypeId);
}

const FIELD_ERROR_CODES = new Set(["credit_payment_type_required", "credit_payment_type_invalid", "payment_catalog_unavailable"]);

/** The server message when the refusal belongs to this field (§2.3); `null` for any other code. */
export function paymentModeErrorMessage(code: string | undefined, message: string | undefined): string | null {
  return code !== undefined && FIELD_ERROR_CODES.has(code) && message ? message : null;
}

const MODES: { value: InvoicePaymentMode; label: string }[] = [
  { value: "contado", label: "Contado (forma de pago de Provet)" },
  { value: "credito", label: "Crédito, con abono posterior en Siigo Nube" },
];

export function PaymentModeSetting({ mode, creditPaymentTypeId, paymentTypes, onChange, error, initialPending = null }: PaymentModeSettingProps) {
  const [pending, setPending] = useState<InvoicePaymentMode | null>(initialPending);
  const current = mode ?? "contado";
  const options = creditFormOptions(paymentTypes);
  const keepId = creditPaymentTypeId ?? null;
  const confirm = () => {
    if (pending) onChange({ invoicePaymentMode: pending, creditPaymentTypeId: keepId });
    setPending(null);
  };

  return (
    <section className="flex flex-col gap-3 rounded-md border border-grid-line bg-pure-white p-4">
      <h2 className="border-b border-grid-line pb-2 text-base font-semibold text-slate-text">Forma de pago de la factura</h2>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="sr-only">Forma de pago de la factura</legend>
        {MODES.map((m) => (
          <label key={m.value} className="flex items-center gap-2 text-[13px] text-slate-text">
            <input
              type="radio"
              name="invoice-payment-mode"
              value={m.value}
              checked={current === m.value}
              onChange={() => setPending(m.value === current ? null : m.value)}
            />
            {m.label}
          </label>
        ))}
      </fieldset>
      {pending && (
        <Alert
          tone="warn"
          icon={<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
          title={pending === "credito" ? "Las facturas nuevas saldrán a crédito" : "Las facturas nuevas saldrán de contado"}
          actions={
            <>
              <Button variant="primary" size="sm" onClick={confirm}>Confirmar cambio</Button>
              <Button variant="secondary" size="sm" onClick={() => setPending(null)}>Cancelar</Button>
            </>
          }
        >
          Aplica a todos los puestos cuando guarde. Los puestos con la página abierta deben recargarla.
        </Alert>
      )}
      {current === "credito" && (
        <div className="space-y-1">
          <label htmlFor="credit-payment-type" className="block text-[13px] font-medium text-slate-text">Forma de pago de crédito en Siigo</label>
          {options.length === 0 ? (
            <p id="credit-payment-type-help" className="text-[13px] text-status-draft-text">Sincronice el catálogo de Siigo</p>
          ) : (
            <select
              id="credit-payment-type"
              value={keepId ?? ""}
              onChange={(e) => onChange({ invoicePaymentMode: "credito", creditPaymentTypeId: e.target.value ? Number(e.target.value) : null })}
              className={`${selectClasses(Boolean(error))} max-w-[320px]`}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "credit-payment-type-error" : "credit-payment-type-help"}
            >
              <option value="">Elija una opción…</option>
              {options.map((t) => (<option key={t.id} value={t.id}>{t.name}</option>))}
            </select>
          )}
          {error && <div role="alert"><FieldError id="credit-payment-type-error">{error}</FieldError></div>}
          <p id="credit-payment-type-help" hidden={options.length === 0} className="text-xs text-muted">
            La factura sale con vencimiento el mismo día. El recibo de abono se hace en Siigo Nube. Estas facturas no se pueden anular desde la app.
          </p>
        </div>
      )}
    </section>
  );
}
