import { z } from "zod";
import type { CreditNoteQueueItem, CreditNoteQueueState } from "@/mappers/creditNoteQueue";
import { DIAN_CREDIT_NOTE_REASONS, PARTIAL_ALLOWED_DIAN_REASONS, toPartialCreditNotePayload } from "@/mappers/partialCreditNote";
import { resolvePaymentTypeId, type CatalogMapping } from "@/mappers/catalogMapping";
import type { InvoiceHistoryEntry } from "@/mappers/invoiceHistory";
import type { SiigoProduct } from "@/schemas/siigo";
import type { SiigoCreditNotePayload } from "@/mappers/creditNote";

/**
 * C-19 — pure layer behind the "Notas crédito pendientes" panel and the
 * partial credit-note drawer. The `.tsx` files only render; every decision
 * lives here so the node-environment suite covers it (no jsdom in this repo).
 */

const lineSchema = z.object({
  provetRowId: z.string(),
  creditedRowId: z.string(),
  itemCode: z.string(),
  name: z.string(),
  quantity: z.number(),
  lineTotal: z.number(),
});

const itemSchema = z.object({
  provetCreditNoteId: z.string().min(1),
  /** The number shown in Provet's «Devoluciones»; absent/null ⇒ the label says «sin número» (`creditNoteLabel`). */
  creditNoteNumber: z.string().nullable().optional(),
  consultationId: z.string().min(1).nullable(),
  documentKey: z.string().min(1).nullable(),
  originKind: z.enum(["consultation", "counter_sale"]).nullable(),
  state: z.enum(["ready", "needs_invoice", "outside_app", "invoice_blocked", "full_reversal", "invalid", "in_progress", "unknown", "rejected"]),
  message: z.string(),
  siigoInvoiceId: z.string().nullable(),
  totalCents: z.number().int().nullable(),
  lines: z.array(lineSchema),
  suggestedReason: z.number().int().nullable(),
  detectedAt: z.string().nullable(),
  originalDate: z.string().nullable().optional(),
  outsideMarked: z.boolean().optional(),
  /** NP2 — required: an absent mode is unreadable, never «contado». */
  invoicePaymentMode: z.enum(["contado", "credito", "unknown"]).nullable(),
  businessDaysPending: z.number().int().nullable(),
  alert: z.enum(["pending", "overdue"]),
});

const responseSchema = z.object({
  items: z.array(itemSchema),
  meta: z.object({
    alertBusinessDays: z.number().int().positive(),
    overdue: z.number().int().nonnegative(),
    /** NP2 — today's selector (`catalog_mapping.invoice_payment_mode`): the tab's framing only, never a row's rule. */
    currentPaymentMode: z.enum(["contado", "credito"]),
  }),
});

export type CreditNoteQueueResponse = z.infer<typeof responseSchema>;

/** `null` on anything unexpected — the panel must never show "nothing pending" for an unreadable answer. */
export function parseCreditNoteQueueResponse(raw: unknown): CreditNoteQueueResponse | null {
  const parsed = responseSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export interface StatePresentation {
  label: string;
  tone: "ok" | "warning" | "danger" | "neutral";
  actionable: boolean;
}

const STATES: Record<CreditNoteQueueState, StatePresentation> = {
  ready: { label: "Lista para emitir", tone: "ok", actionable: true },
  needs_invoice: { label: "Falta la factura", tone: "warning", actionable: false },
  outside_app: { label: "Hacer en Siigo Nube", tone: "neutral", actionable: false },
  invoice_blocked: { label: "Factura bloqueada", tone: "warning", actionable: false },
  full_reversal: { label: "Es devolución total", tone: "warning", actionable: false },
  invalid: { label: "Revisar en Provet", tone: "danger", actionable: false },
  in_progress: { label: "Emisión en curso", tone: "neutral", actionable: false },
  unknown: { label: "Resultado sin confirmar", tone: "danger", actionable: false },
  rejected: { label: "Rechazada por la DIAN", tone: "danger", actionable: false },
};

export function creditNoteStatePresentation(state: CreditNoteQueueState): StatePresentation {
  return STATES[state];
}

export function alertLabel(item: Pick<CreditNoteQueueItem, "alert" | "businessDaysPending">, threshold: number): string {
  if (item.businessDaysPending === null) return "Vencida · fecha desconocida";
  const days = (n: number) => `${n} ${n === 1 ? "día hábil" : "días hábiles"}`;
  if (item.alert === "overdue") {
    const late = item.businessDaysPending - threshold;
    return late > 0 ? `Vencida hace ${days(late)}` : "Vencida desde hoy";
  }
  const left = threshold - item.businessDaysPending;
  return `${left === 1 ? "Queda" : "Quedan"} ${days(left)}`;
}

/** The six DIAN concepts, verbatim; 2 (Anulación) shown but disabled for a partial. */
export function reasonOptionsForPartial(): { code: number; label: string; disabled: boolean }[] {
  return DIAN_CREDIT_NOTE_REASONS.map((r) => ({ code: r.code, label: `${r.code} — ${r.label}`, disabled: !PARTIAL_ALLOWED_DIAN_REASONS.includes(r.code) }));
}

export class OriginalInvoiceNotInHistoryError extends Error {
  constructor(readonly invoiceId: string) {
    super(
      "No se encontró la factura original en el historial local, y de ella sale el medio de pago de la nota crédito. " +
        "Recargue la página; si persiste, revise el historial de facturas.",
    );
    this.name = "OriginalInvoiceNotInHistoryError";
  }
}

export interface BuildFromQueueContext {
  history: readonly InvoiceHistoryEntry[];
  mapping: CatalogMapping;
  siigoProducts: readonly SiigoProduct[];
  documentTypeId?: number;
  reason: number;
  observations?: string;
}

/**
 * Build the Siigo payload for a `ready` queue item. The payment method is the
 * ORIGINAL invoice's (design §6), read from the history entry this app wrote
 * when it emitted that invoice — never guessed. The server re-verifies every
 * amount against Provet regardless.
 */
export function buildPartialPayloadFromQueueItem(item: CreditNoteQueueItem, ctx: BuildFromQueueContext): SiigoCreditNotePayload {
  if (item.state !== "ready" || !item.siigoInvoiceId || item.totalCents === null) {
    throw new Error(`La nota crédito de Provet #${item.provetCreditNoteId} no está lista para emitir (${item.state}).`);
  }
  const original = ctx.history.find((e) => e.invoiceId === item.siigoInvoiceId);
  if (!original) throw new OriginalInvoiceNotInHistoryError(item.siigoInvoiceId);
  const paymentTypeId = resolvePaymentTypeId(original.paymentMethod, ctx.mapping.payments);
  return toPartialCreditNotePayload(
    { provetCreditNoteId: item.provetCreditNoteId, lines: item.lines, totalCents: item.totalCents },
    {
      siigoInvoiceId: item.siigoInvoiceId,
      reason: ctx.reason,
      documentTypeId: ctx.documentTypeId,
      paymentTypeId,
      mapping: ctx.mapping,
      siigoProducts: ctx.siigoProducts,
      observations: ctx.observations,
    },
  );
}
