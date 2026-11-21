import { z } from "zod";
import { siigoPaymentTypeSchema } from "@/schemas/siigo";
import { catalogMappingSchema } from "@/mappers/catalogMapping";
import { paymentModeFromSiigoPayments, type PaymentTypeDueDate } from "@/mappers/paymentMode";
import type { Queryable } from "@/services/db";

/**
 * P4/A2 T4 (`docs/PLAN_A2_FACTURA_CREDITO.md` §5) — the app never issues a
 * credit note (full annulment or partial) against an invoice issued on
 * credit: it has, or will have, a payment receipt in Siigo Nube, and a credit
 * note on top of it unbalances the receivables (sonda S5 never ran; K-P4 default).
 * Fail-closed: an invoice whose mode cannot be confirmed is refused too. Both
 * refusals happen before any POST and leave the invoice claim `emitted`, so no
 * `Idempotency-Key` is spent; the way out is Siigo Nube, which already exists.
 */
export type CreditModeBlockReason = "credit" | "unknown";

const MESSAGES: Record<CreditModeBlockReason, string> = {
  credit:
    "Esta factura se emitió a crédito y tiene (o tendrá) un recibo de abono en Siigo. Anúlela en Siigo Nube con el área que corresponde. No se envió nada.",
  unknown:
    "No se pudo confirmar cómo se emitió esta factura. Anúlela en Siigo Nube con el área que corresponde, o pida al área que corresponde reparar el historial. No se envió nada.",
};

/** The credit note was refused because of the invoice's payment mode (HTTP 409, `code`). */
export class CreditModeInvoiceError extends Error {
  readonly code: "credit_mode_invoice" | "credit_mode_unknown";
  constructor(public readonly reason: CreditModeBlockReason) {
    super(MESSAGES[reason]);
    this.name = "CreditModeInvoiceError";
    this.code = reason === "credit" ? "credit_mode_invoice" : "credit_mode_unknown";
  }
}

/**
 * Signal 2 — `invoices.payment_mode` of the invoice being credited, read on
 * the caller's client, inside the claim transaction and after its
 * `invoice_claims … FOR UPDATE`. Only `'contado'` goes on; `'credito'` ⇒
 * `credit`; `NULL`, a value outside the enum or no row (an orphan the repair
 * has not rebuilt yet, V-5) ⇒ `unknown`. A database error propagates as itself.
 *
 * A plain `SELECT`, not `FOR UPDATE`: the mode is written once (the INSERT,
 * `ON CONFLICT DO NOTHING`) and never updated, so a lock adds no guarantee and
 * would only make the claim wait on unrelated writes to the row (DIAN status).
 */
export async function assertCreditNoteAllowedByPaymentMode(client: Queryable, siigoInvoiceId: string): Promise<void> {
  const result = await client.query<{ payment_mode: unknown }>("SELECT payment_mode FROM invoices WHERE invoice_id = $1", [siigoInvoiceId]);
  const mode = result.rows[0]?.payment_mode;
  if (mode === "contado") return;
  throw new CreditModeInvoiceError(mode === "credito" ? "credit" : "unknown");
}

/** What signal 1 needs from the settings: the synced catalog forms and the configured credit form. */
export interface SiigoSignalContext {
  paymentTypes: PaymentTypeDueDate[] | null;
  creditPaymentTypeId: number | null;
}

/**
 * The raw `catalog_mapping.credit_payment_type_id` and `siigo_catalog.payment_types`.
 * A stored credit form that is not a valid id throws (→ 503, as the NC document
 * type). A catalog not synced is `null` silently; a corrupt one is `null` and logged:
 * signal 1 then only compares the configured form, and signal 2 still decides.
 */
export function parseSiigoSignalContext(row: { credit_payment_type_id?: unknown; payment_types?: unknown }): SiigoSignalContext {
  const creditPaymentTypeId = catalogMappingSchema.shape.creditPaymentTypeId.parse(row.credit_payment_type_id ?? null) ?? null;
  if (row.payment_types === undefined || row.payment_types === null) return { paymentTypes: null, creditPaymentTypeId };
  const types = z.array(siigoPaymentTypeSchema).safeParse(row.payment_types);
  if (!types.success) console.error("[credit-mode] siigo_catalog.payment_types ilegible; la señal de Siigo solo compara la forma de crédito configurada.");
  return { paymentTypes: types.success ? types.data : null, creditPaymentTypeId };
}

const sourcePaymentsSchema = z.object({ payments: z.array(z.object({ id: z.number().int().positive() }).passthrough()) }).passthrough();

/**
 * Signal 1 (full annulment only) — the payment form Siigo stored on the
 * invoice (`GET /v1/invoices/{id}`, already read before the claim, V-7).
 * Only a `credito` verdict blocks here: `contado` and «unknown» go on to
 * signal 2, which is fail-closed. Covers a row that is orphaned or wrongly repaired.
 */
export function assertSiigoSignalAllowsCreditNote(source: unknown, context: SiigoSignalContext): void {
  const parsed = sourcePaymentsSchema.safeParse(source);
  if (!parsed.success) return;
  if (paymentModeFromSiigoPayments(parsed.data.payments, context.paymentTypes, context.creditPaymentTypeId) === "credito") {
    throw new CreditModeInvoiceError("credit");
  }
}
