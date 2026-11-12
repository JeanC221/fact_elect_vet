import { z } from "zod";
import { siigoPaymentTypeSchema, type SiigoPaymentType } from "@/schemas/siigo";
import { catalogMappingSchema, historyPaymentMethod, type PaymentMapping } from "@/mappers/catalogMapping";

/**
 * P4/A2 (`docs/PLAN_A2_FACTURA_CREDITO.md`) — the payment mode of an invoice:
 * `contado` (Provet's payment method, as before A2) or `credito` (due the
 * invoice day; the payment receipt is made later in Siigo Nube). Pure.
 *
 * One source: the enum of `catalogMappingSchema.invoicePaymentMode`, which
 * `src/test/paymentModeSchema.test.ts` keeps equal to the SQL CHECKs of
 * `docs/sql/SQL_P4_modo_pago.sql` (`catalog_mapping` and `invoices`).
 */
export const INVOICE_PAYMENT_MODES = catalogMappingSchema.shape.invoicePaymentMode.unwrap().options;
export type InvoicePaymentMode = (typeof INVOICE_PAYMENT_MODES)[number];

/**
 * Display label of `invoices.payment_method` for a credit invoice (plan §4).
 * Presentation only: what decides is `invoices.payment_mode`, never this text.
 */
export const CREDIT_PAYMENT_LABEL = "Crédito";

/** What the classification needs from a catalog payment type (`siigo_catalog.payment_types`). */
export type PaymentTypeDueDate = Pick<SiigoPaymentType, "id" | "due_date">;

/**
 * Plan §4 — the mode of an invoice already in Siigo, from its `payments[].id`
 * (`GET /v1/invoices/{id}`). Used by the history repair, which must not
 * invent «contado» (T4 blocks the credit note of a `NULL` row):
 *   - a payment whose catalog form has `due_date: true`, or equal to the
 *     configured `creditPaymentTypeId` ⇒ `credito` (wins over the rest);
 *   - every payment found in the catalog with `due_date: false` ⇒ `contado`;
 *   - catalog unreadable (`null`), no payments, a form missing from the
 *     catalog or a form without the `due_date` flag ⇒ `null` (unknown).
 * [DOC] `API_SIIGO_REFERENCIA_COMPLETA.md:1003`: `due_date: true` is what makes
 * `payments[].due_date` mandatory, i.e. a credit form.
 */
export function paymentModeFromSiigoPayments(
  payments: ReadonlyArray<{ id: number }>,
  paymentTypes: ReadonlyArray<PaymentTypeDueDate> | null,
  creditPaymentTypeId: number | null,
): InvoicePaymentMode | null {
  if (payments.length === 0) return null;
  if (creditPaymentTypeId !== null && payments.some((p) => p.id === creditPaymentTypeId)) return "credito";
  if (paymentTypes === null) return null;
  const forms = payments.map((p) => paymentTypes.find((t) => t.id === p.id));
  if (forms.some((t) => t?.due_date === true)) return "credito";
  return forms.every((t) => t?.due_date === false) ? "contado" : null;
}

/**
 * What the history repair needs to write an invoice row from Siigo (read in ONE
 * query by `readPaymentMappings`; the reconciler reads it once per pass).
 * `paymentTypes` (`siigo_catalog`) and `creditPaymentTypeId` are `null` when
 * missing or invalid: the mode then comes out unknown or from the other signal,
 * never «contado» assumed.
 */
export interface RepairPaymentContext {
  payments: PaymentMapping[];
  paymentTypes: PaymentTypeDueDate[] | null;
  creditPaymentTypeId: number | null;
}

/**
 * The raw rows of those reads (`undefined` = no row, or `siigo_catalog` unreadable).
 * `invalid` names what did not parse, for the caller's log.
 */
export function parseRepairPaymentContext(
  mapping: { payments: unknown; credit_payment_type_id: unknown } | undefined,
  catalog: { payment_types: unknown } | undefined,
): { context: RepairPaymentContext; invalid: string[] } {
  const payments = catalogMappingSchema.shape.payments.safeParse(mapping?.payments);
  const types = z.array(siigoPaymentTypeSchema).safeParse(catalog?.payment_types);
  const credit = catalogMappingSchema.shape.creditPaymentTypeId.safeParse(mapping?.credit_payment_type_id);
  const invalid: string[] = [];
  if (!mapping) invalid.push("catalog_mapping");
  else if (!payments.success) invalid.push("catalog_mapping.payments");
  if (mapping && !credit.success) invalid.push("catalog_mapping.credit_payment_type_id");
  if (!types.success) invalid.push("siigo_catalog.payment_types");
  return {
    context: {
      payments: payments.success ? payments.data : [],
      paymentTypes: types.success ? types.data : null,
      creditPaymentTypeId: credit.success ? (credit.data ?? null) : null,
    },
    invalid,
  };
}

/**
 * Plan §4 — mode and display label of a repaired invoice row, from Siigo's
 * `payments` (`null` = unreadable body). In `credito` the label is
 * `CREDIT_PAYMENT_LABEL` and `historyPaymentMethod` is not consulted.
 */
export function repairedPaymentFields(
  payments: ReadonlyArray<{ id: number }> | null,
  context: RepairPaymentContext,
): { paymentMode: InvoicePaymentMode | null; paymentMethod: string } {
  if (!payments) return { paymentMode: null, paymentMethod: "" };
  const paymentMode = paymentModeFromSiigoPayments(payments, context.paymentTypes, context.creditPaymentTypeId);
  if (paymentMode === "credito") return { paymentMode, paymentMethod: CREDIT_PAYMENT_LABEL };
  const first = payments[0];
  return { paymentMode, paymentMethod: first ? historyPaymentMethod(undefined, first.id, context.payments) : "" };
}
