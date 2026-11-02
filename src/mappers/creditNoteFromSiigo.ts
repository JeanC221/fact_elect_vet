import { z } from "zod";
import { toCents } from "@/schemas/provet";
import { CREDIT_NOTE_CUSTOMER_HAS_CONTACT, mailSendFor } from "@/schemas/siigo";
import { todayInColombia } from "@/mappers/provetToSiigo";
import {
  ANNULMENT_DIAN_REASON,
  buildAnnulmentObservations,
  siigoMirroredCreditNoteSchema,
  type AnnulmentReason,
  type SiigoCreditNotePayload,
} from "@/mappers/creditNote";

/**
 * Task 12.4 (D2, D3) — the full credit note is built HERE, on the server, from
 * the invoice Siigo actually stamped (`GET /v1/invoices/{id}`), never from a
 * payload the browser assembled. That invoice is the document the DIAN holds;
 * mirroring it voids exactly what was declared, whatever Provet or the local
 * form say today.
 *
 * The shape read is the DOCUMENTED one (`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md`
 * §3.1, "Respuesta 201"), not an observed one: the 12.1 measurement could not
 * run (sandbox `/auth` → 401). Decision of 2026-10-03 (AUDIT_REPORT §5.3,
 * 12.4): build against the documented shape and FAIL CLOSED on anything that
 * does not match it — a refused annulment is issued by hand in Siigo Nube; a
 * wrong one is a stamped fiscal error.
 *
 * Every field this mapper uses is required and typed; nothing absent is ever
 * filled with a default. The rest of the document passes through untouched.
 */

/** A tax line of a stamped invoice item. */
const sourceTaxSchema = z
  .object({
    id: z.number().int().positive(),
    percentage: z.number().nonnegative(),
    value: z.number().nonnegative(),
    /** Absent in the real `GET /v1/invoices/{id}` (measured 2026-10-05, §H 12.4): checked only when present. */
    base_value: z.number().nonnegative().optional(),
  })
  .passthrough();

const sourceItemSchema = z
  .object({
    code: z.string().trim().min(1),
    description: z.string(),
    quantity: z.number().positive(),
    /** Net unit price (the response carries no `taxed_price`, §3.1). Checked against `taxes[].base_value` below. */
    price: z.number().positive(),
    /** Absent when the line has no discount (measured 2026-10-05, §H 12.4); a present one must keep its documented shape. */
    discount: z.object({ percentage: z.number(), value: z.number() }).passthrough().optional(),
    taxes: z.array(sourceTaxSchema),
    total: z.number().positive(),
  })
  .passthrough();

export const siigoInvoiceSourceSchema = z
  .object({
    id: z.string().trim().min(1),
    items: z.array(sourceItemSchema).min(1),
    payments: z.array(z.object({ id: z.number().int().positive(), value: z.number().positive() }).passthrough()).min(1),
    total: z.number().positive(),
  })
  .passthrough();

export type SiigoInvoiceSource = z.infer<typeof siigoInvoiceSourceSchema>;

/**
 * The stamped invoice does not have the documented shape, or one of its lines
 * breaks Siigo's own line arithmetic (§3.1, "Regla de cuadre"). Nothing is
 * mirrored from a document this app cannot read with certainty.
 */
export class CreditNoteSourceUnverifiedError extends Error {
  constructor(readonly detail: string) {
    super(
      `No se pudo verificar la factura en Siigo para armar la nota crédito (${detail}). ` +
        "No se envió nada y la factura no quedó bloqueada. Emita la nota crédito manualmente en Siigo Nube.",
    );
    this.name = "CreditNoteSourceUnverifiedError";
  }
}

/** Σ(items) ≠ Σ(payments) or ≠ `total` of the stamped invoice, in cents. Never "fixed". */
export class CreditNoteSourceMismatchError extends Error {
  constructor(
    readonly itemsCents: number,
    readonly paymentsCents: number,
    readonly totalCents: number,
  ) {
    super(
      `La factura en Siigo no cuadra (ítems ${itemsCents / 100}, pagos ${paymentsCents / 100}, total ${totalCents / 100}). ` +
        "No se envió nada y la factura no quedó bloqueada. Emita la nota crédito manualmente en Siigo Nube.",
    );
    this.name = "CreditNoteSourceMismatchError";
  }
}

export interface CreditNoteFromSiigoContext {
  /** The invoice GUID the annulment targets — must be the document that was read. */
  invoiceId: string;
  reason: AnnulmentReason;
  /** Server-side `catalog_mapping.credit_note_document_type_id` (the route refuses before calling when it is not configured). */
  documentTypeId: number;
}

const issuePath = (issue: z.ZodIssue) => issue.path.join(".") || "(raíz)";

/**
 * Siigo's line arithmetic (§3.1): ValorBase = round2(qty × price − discount),
 * IVA = round2(base × % / 100), TotalItem = round2(base + IVA). Checking that
 * the stamped line obeys it confirms `price` is the NET unit price — the value
 * a credit note re-sends so Siigo recomputes the same base and the same tax.
 */
function assertLineArithmetic(item: SiigoInvoiceSource["items"][number], index: number): void {
  const at = `ítem ${index + 1}`;
  // A credit note's `items.discount` is "por valor o porcentaje según
  // configuración" (§4.1): its meaning depends on the Siigo account, so a
  // discounted line cannot be mirrored with certainty. This app never sends
  // discounts (`provetToSiigo.ts`), so a non-zero one is not its own document.
  const discountValue = item.discount?.value ?? 0;
  if (toCents(discountValue) !== 0) throw new CreditNoteSourceUnverifiedError(`${at}: tiene descuento`);
  const baseCents = toCents(item.quantity * item.price - discountValue);
  let taxCents = 0;
  for (const tax of item.taxes) {
    if (tax.base_value !== undefined && toCents(tax.base_value) !== baseCents) {
      throw new CreditNoteSourceUnverifiedError(`${at}: la base del impuesto no es cantidad × precio`);
    }
    const expected = Math.round((baseCents * tax.percentage) / 100);
    if (toCents(tax.value) !== expected) {
      throw new CreditNoteSourceUnverifiedError(`${at}: el impuesto no es base × porcentaje`);
    }
    taxCents += expected;
  }
  if (toCents(item.total) !== baseCents + taxCents) {
    throw new CreditNoteSourceUnverifiedError(`${at}: el total no es base + impuestos`);
  }
}

/**
 * Full-annulment credit note mirroring the stamped invoice `raw`
 * (`GET /v1/invoices/{id}` body): same lines, same net `price`, same tax ids,
 * same payments. `reason` is always DIAN code 2 and `stamp.send` always true
 * (Resolución 000042) — neither is taken from the request.
 *
 * Throws `CreditNoteSourceUnverifiedError` (shape, line arithmetic, or the
 * built payload failing the outgoing contract) or
 * `CreditNoteSourceMismatchError` (Σ items / payments / total, to the cent).
 */
export function creditNoteFromSiigoInvoice(raw: unknown, ctx: CreditNoteFromSiigoContext): SiigoCreditNotePayload {
  const parsed = siigoInvoiceSourceSchema.safeParse(raw);
  if (!parsed.success) {
    throw new CreditNoteSourceUnverifiedError(`formato inesperado en ${issuePath(parsed.error.issues[0])}`);
  }
  const invoice = parsed.data;
  if (invoice.id !== ctx.invoiceId) throw new CreditNoteSourceUnverifiedError("Siigo devolvió otra factura");

  invoice.items.forEach(assertLineArithmetic);

  const itemsCents = invoice.items.reduce((s, i) => s + toCents(i.total), 0);
  const paymentsCents = invoice.payments.reduce((s, p) => s + toCents(p.value), 0);
  const totalCents = toCents(invoice.total);
  if (itemsCents !== paymentsCents || itemsCents !== totalCents) {
    throw new CreditNoteSourceMismatchError(itemsCents, paymentsCents, totalCents);
  }

  const payload = siigoMirroredCreditNoteSchema.safeParse({
    document: { id: ctx.documentTypeId },
    date: todayInColombia(),
    invoice: invoice.id,
    reason: ANNULMENT_DIAN_REASON,
    observations: buildAnnulmentObservations(ctx.reason),
    items: invoice.items.map((i) => ({
      code: i.code,
      description: i.description,
      quantity: i.quantity,
      price: i.price,
      ...(i.taxes.length ? { taxes: i.taxes.map((t) => ({ id: t.id })) } : {}),
    })),
    payments: invoice.payments.map((p) => ({ id: p.id, value: p.value })),
    stamp: { send: true },
    // 10.13: mailed exactly when stamped; the contact is the invoice's (see CREDIT_NOTE_CUSTOMER_HAS_CONTACT).
    mail: { send: mailSendFor(true, CREDIT_NOTE_CUSTOMER_HAS_CONTACT) },
  });
  // E.g. a price with more than 6 decimals or a description over 200
  // characters: the stamped invoice cannot be re-sent as-is, and nothing is
  // rounded or truncated to fit. (The item schema's own quote stripping is the
  // same one the invoice went through when it was emitted.)
  if (!payload.success) {
    throw new CreditNoteSourceUnverifiedError(`no cumple el contrato de nota crédito en ${issuePath(payload.error.issues[0])}`);
  }
  return payload.data;
}
