import { catalogMappingSchema } from "@/mappers/catalogMapping";
import { MissingEmissionSettingError } from "@/mappers/provetToSiigo";
import type { InvoicePaymentMode } from "@/mappers/paymentMode";

/**
 * P4/A2 T6 (`docs/PLAN_A2_FACTURA_CREDITO.md` §3.3) — the server half of the
 * payment mode. The payload is built in the browser from a mapping cached up
 * to 60 s (V-1), so `POST /api/invoices` checks it against the mode saved in
 * `catalog_mapping` before the claim and before Siigo. Pure. Its own file:
 * `paymentMode.ts` is at the 150-line limit.
 */

/** What the route read from `catalog_mapping` (`invoice_payment_mode`, `credit_payment_type_id`). */
export interface PaymentModeSetting {
  mode: InvoicePaymentMode;
  creditPaymentTypeId: number | null;
}

const modeSchema = catalogMappingSchema.shape.invoicePaymentMode.unwrap();
/** `.unwrap()` drops `.optional()`: a column absent from the row is unreadable, not «not configured». */
const creditIdSchema = catalogMappingSchema.shape.creditPaymentTypeId.unwrap();

/**
 * The two columns as the query returned them. No row ⇒ `contado` (absent =
 * contado, plan §2.1; with no row every item is unmapped anyway). A mode that
 * is NULL, absent or outside the enum, or — in `credito` only, the one mode
 * that reads it — an id that is not NULL or a positive integer ⇒ not ok
 * (the route answers 503; never «assume contado»).
 */
export function parsePaymentModeSetting(
  row: { invoice_payment_mode?: unknown; credit_payment_type_id?: unknown } | undefined,
): { ok: true; setting: PaymentModeSetting } | { ok: false; invalid: "invoice_payment_mode" | "credit_payment_type_id" } {
  if (!row) return { ok: true, setting: { mode: "contado", creditPaymentTypeId: null } };
  const mode = modeSchema.safeParse(row.invoice_payment_mode);
  if (!mode.success) return { ok: false, invalid: "invoice_payment_mode" };
  if (mode.data === "contado") return { ok: true, setting: { mode: "contado", creditPaymentTypeId: null } };
  const creditId = creditIdSchema.safeParse(row.credit_payment_type_id);
  if (!creditId.success) return { ok: false, invalid: "credit_payment_type_id" };
  return { ok: true, setting: { mode: "credito", creditPaymentTypeId: creditId.data } };
}

export const PAYMENT_MODE_CHANGED_MESSAGE =
  "La forma de pago de la factura cambió en Ajustes. Recargue la página y vuelva a emitir. No se envió nada.";

export type PayloadPaymentModeCheck =
  | { ok: true; mode: InvoicePaymentMode }
  | { ok: false; code: "payment_mode_changed" | "missing_emission_setting"; message: string };

/**
 * Plan §3.3 — the payload against the saved mode:
 *   - `contado`: no payment with `due_date`. The id is NOT compared with
 *     `mapping.payments` (a new guard on today's path, outside A2).
 *   - `credito`: exactly one payment, `id === creditPaymentTypeId`,
 *     `due_date === payload.date` (the invoice's day, not the server's today:
 *     no false block at midnight).
 *   - `credito` without `creditPaymentTypeId` ⇒ `missing_emission_setting`.
 * The `mode` returned is the one the route persists (plan §4): verified here,
 * never declared by the browser.
 */
export function checkPayloadPaymentMode(
  payload: { date: string; payments: ReadonlyArray<{ id: number; due_date?: string }> },
  setting: PaymentModeSetting,
): PayloadPaymentModeCheck {
  const changed = { ok: false, code: "payment_mode_changed", message: PAYMENT_MODE_CHANGED_MESSAGE } as const;
  if (setting.mode === "contado") {
    return payload.payments.some((p) => p.due_date !== undefined) ? changed : { ok: true, mode: "contado" };
  }
  if (setting.creditPaymentTypeId === null) {
    return { ok: false, code: "missing_emission_setting", message: new MissingEmissionSettingError("creditPaymentTypeId").message };
  }
  const [only, ...rest] = payload.payments;
  const matches = only !== undefined && rest.length === 0 && only.id === setting.creditPaymentTypeId && only.due_date === payload.date;
  return matches ? { ok: true, mode: "credito" } : changed;
}
