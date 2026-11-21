import { getPool } from "@/services/db";
import { catalogMappingSchema } from "@/mappers/catalogMapping";
import type { InvoicePaymentMode } from "@/mappers/paymentMode";
import type { InvoiceClaimLookup } from "@/mappers/creditNoteQueue";

/**
 * Plan NP · NP2 (`docs/PLAN_NC_SEGUN_MODO_PAGO.md` §2.3, §13) — the two payment-mode reads of
 * `GET /api/credit-note-queue`. The queue's rule (`creditNoteRowPolicy.ts`) needs the mode stored on each row's
 * invoice (`invoices.payment_mode`, written once at emission) and the tab's framing needs today's selector
 * (`catalog_mapping.invoice_payment_mode`). Both come from the server, never from the browser.
 *
 * Any failure is `InvoicePaymentModesUnavailableError` (the route answers 503): an unreadable mode is never «contado»,
 * and never an empty map either (that would read every row as «sin confirmar» and offer marks on all of them).
 */
export class InvoicePaymentModesUnavailableError extends Error {
  constructor(readonly detail: unknown) {
    super("No se pudo leer la forma de pago de las facturas (contado o crédito) para armar la cola de notas crédito. Reintente.");
    this.name = "InvoicePaymentModesUnavailableError";
  }
}

/** Siigo invoice ids of the `emitted` claims whose key (the original's invoice number) the queue lists. Sorted, unique. */
export function queueInvoiceIds(documentKeys: Iterable<string>, invoiceClaims: readonly InvoiceClaimLookup[]): string[] {
  const keys = new Set(documentKeys);
  const ids = invoiceClaims
    .filter((c) => c.status === "emitted" && c.invoiceId !== null && keys.has(c.consultationId))
    .map((c) => c.invoiceId as string);
  return Array.from(new Set(ids)).sort();
}

/** One query for every id. The value is raw (`creditNoteRowPolicy` normalizes it); an id with no row is absent from the map. */
export async function readInvoicePaymentModes(ids: readonly string[]): Promise<Map<string, unknown>> {
  if (ids.length === 0) return new Map();
  try {
    const { rows } = await getPool().query<{ invoice_id: string; payment_mode: unknown }>(
      "SELECT invoice_id, payment_mode FROM invoices WHERE invoice_id = ANY($1)",
      [[...ids]],
    );
    return new Map(rows.map((r) => [r.invoice_id, r.payment_mode]));
  } catch (err) {
    throw new InvoicePaymentModesUnavailableError(err);
  }
}

const selectorSchema = catalogMappingSchema.shape.invoicePaymentMode.unwrap();

/** Today's selector. No `catalog_mapping` row ⇒ `contado` (absent = contado, as `parsePaymentModeSetting`); NULL or outside the enum throws. */
export async function readCurrentInvoicePaymentMode(): Promise<InvoicePaymentMode> {
  let rows: { invoice_payment_mode?: unknown }[];
  try {
    rows = (await getPool().query<{ invoice_payment_mode: unknown }>("SELECT invoice_payment_mode FROM catalog_mapping WHERE id = 1")).rows;
  } catch (err) {
    throw new InvoicePaymentModesUnavailableError(err);
  }
  if (rows.length === 0) return "contado";
  const parsed = selectorSchema.safeParse(rows[0].invoice_payment_mode);
  if (!parsed.success) throw new InvoicePaymentModesUnavailableError(new Error("catalog_mapping.invoice_payment_mode ilegible"));
  return parsed.data;
}
