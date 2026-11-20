import type { ProvetClientRaw, ProvetInvoiceRaw, ProvetInvoiceRowRaw, ProvetPhoneNumberRaw } from "@/schemas/provetApi";
import type { ConsultationQueueRow, QuickEditItem } from "@/mappers/consultationQueue";
import { detectFullReversal, detectTotalMismatch } from "@/mappers/consultationQueue";
import { clientDoc, clientName, extractId, inferIdentification, invoiceRowItemCode, pickPhoneNumber, queueCustomer } from "@/mappers/provetToQueue";
import { isFinalizedProvetInvoice } from "@/mappers/provetInvoiceStatus";
import { parseFinalizedAt } from "@/mappers/billingCutoff";
import { rowKeyFromInvoice } from "@/mappers/documentKey";

/**
 * V1.3 (docs/PLAN_VENTAS_MOSTRADOR.md) — a counter sale (venta de mostrador) as a queue row.
 *
 * Input: what `fetchCounterSales` (V1.2) returns — Finalized sales and drafts, already narrowed to
 * `countersale && !credit_note`, plus their clients, phones and `/invoicerow/` rows.
 *
 * - `id`: `rowKeyFromInvoice` (D-1) — a Finalized sale ⇒ its 11-digit `invoice_number` verbatim (anything
 *   else throws `DocumentKeyError`); a draft ⇒ `borrador-<invoice id>`, display-only. `consultationId` is
 *   null (H-2: a sale has none) and `invoiceId` is Provet's invoice id (D-2).
 * - `items`: the sale's rows, `sum_total` VERBATIM (H-4: Σ = `total_with_vat`, 47/47). No row is dropped:
 *   a $0 line (item `504`, H-11) and a negative one stay, as on a consultation (C-2). Omitting the $0 line
 *   is V6.2, in the payload, never here.
 * - `total`: `total_with_vat`, never `total` (without VAT); absent ⇒ 0, so `detectTotalMismatch` flags the
 *   row and the emission refuses it by name (F-05).
 * - `finalizedAt`: `invoice_date` of a Finalized sale (F.2); `createdAt`: `invoice_date`, else `modified`
 *   (a draft has no `invoice_date`). Neither a usable date ⇒ `CounterSaleMappingError` (never «now»).
 * - No patient (H-8: the patient never reaches Siigo): «—».
 * - `hasCreditNote` is false HERE: a Provet credit note of a sale is linked by
 *   `credit_note_original_invoice`, not by consultation, and that join is V8.3/V8.5. The emission of a sale
 *   (V1.5) cannot ship before V8.5 (plan §3).
 *
 * Client fields use the consultation rules (`provetToQueue.ts`), so a sale and a consultation of the
 * same client read the same. Pure, O(n).
 */
export interface CounterSaleQueueInput {
  finalized: readonly ProvetInvoiceRaw[];
  drafts: readonly ProvetInvoiceRaw[];
  clients: readonly ProvetClientRaw[];
  phones: readonly ProvetPhoneNumberRaw[];
  rows: readonly ProvetInvoiceRowRaw[];
}

export class CounterSaleMappingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CounterSaleMappingError";
  }
}

/** Keyed by both `id` and the id in the URL, as the consultation queue does. */
function indexBy<T extends { id: string; url: string | null }>(list: readonly T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const x of list) {
    out.set(x.id, x);
    const urlId = extractId(x.url);
    if (urlId) out.set(urlId, x);
  }
  return out;
}

function groupBy<T>(list: readonly T[], keyOf: (x: T) => string | null): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const x of list) {
    const k = keyOf(x);
    if (!k) continue;
    const g = out.get(k);
    if (g) g.push(x);
    else out.set(k, [x]);
  }
  return out;
}

function createdAtOf(inv: ProvetInvoiceRaw, invoiceId: string): Date {
  for (const raw of [inv.invoice_date, inv.modified]) {
    const ms = typeof raw === "string" ? Date.parse(raw.trim()) : NaN;
    if (Number.isFinite(ms)) return new Date(ms);
  }
  throw new CounterSaleMappingError(
    `La venta de mostrador (factura ${invoiceId} de Provet) no trae una fecha válida (invoice_date ni modified). Revísela en Provet.`,
  );
}

export function buildCounterSaleQueue(input: CounterSaleQueueInput): ConsultationQueueRow[] {
  const clientById = indexBy(input.clients);
  const phonesByClient = groupBy(input.phones, (ph) => extractId(ph.client));
  const rowsByInvoice = groupBy(input.rows, (r) => extractId(r.invoice));

  return [...input.finalized, ...input.drafts].map((inv): ConsultationQueueRow => {
    const invoiceId = extractId(inv.url) ?? inv.id;
    const id = rowKeyFromInvoice(inv);
    const clientKey = extractId(inv.client);
    const client = clientKey ? clientById.get(clientKey) : undefined;
    const customer = queueCustomer(client);
    const { type: identificationType, number: identificationNumber } = inferIdentification(client, customer);
    const raw = rowsByInvoice.get(invoiceId) ?? (invoiceId !== inv.id ? rowsByInvoice.get(inv.id) : undefined) ?? [];
    const items: QuickEditItem[] = [];
    for (const r of raw) {
      items.push({ code: invoiceRowItemCode(r, items.length), name: r.name, quantity: r.quantity ?? 1, lineTotal: r.sum_total });
    }
    const total = inv.total_with_vat ?? 0;
    const closed = isFinalizedProvetInvoice(inv);
    return {
      id,
      consultationId: null,
      invoiceId,
      clientId: inv.client ?? "",
      clientName: clientName(client),
      clientDoc: clientDoc(client),
      identificationType,
      identificationNumber,
      ...(customer ? { customer } : {}),
      email: client?.email?.trim() || "",
      phone: clientKey ? pickPhoneNumber(phonesByClient.get(clientKey)) : "",
      items,
      patientName: "—",
      total,
      paymentMethod: "Pendiente",
      provetStatus: closed ? "closed" : "pending",
      createdAt: createdAtOf(inv, invoiceId),
      finalizedAt: closed ? parseFinalizedAt(inv.invoice_date) : null,
      totalMismatch: detectTotalMismatch(total, items),
      fullyReversed: detectFullReversal(total, items),
      hasCreditNote: false,
    };
  });
}
