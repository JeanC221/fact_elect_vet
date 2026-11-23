import type { CreditNoteQueueItem, CreditNoteQueueState } from "@/mappers/creditNoteQueue";
import { creditNoteRowPolicy } from "@/mappers/creditNoteRowPolicy";

/**
 * «Notas crédito» tab — the filters of the table and its «Pago» column. Pure, screen only: it filters what is already
 * loaded and decides nothing about what is pending (`creditNoteQueue.ts`) or what a row offers (`creditNoteRowPolicy.ts`).
 * The state criteria are those the header chips had before they were removed: a row on credit or in an «outside the app» state
 * is «hacer en Siigo Nube», one not confirmed is «por revisar».
 */
export type StateFacet = "overdue" | "ready" | "needs_invoice" | "outside_app" | "review";
export type PayFacet = "contado" | "credito" | "unknown";
export interface CreditNoteFilters { states: ReadonlySet<StateFacet>; pays: ReadonlySet<PayFacet> }

export const EMPTY_FILTERS: CreditNoteFilters = { states: new Set(), pays: new Set() };
export const STATE_FACETS: readonly { id: StateFacet; label: string }[] = [
  { id: "overdue", label: "Vencidas" }, { id: "ready", label: "Lista para emitir" }, { id: "outside_app", label: "Hacer en Siigo Nube" },
  { id: "needs_invoice", label: "Falta la factura" }, { id: "review", label: "Por revisar" },
];
export const PAY_FACETS: readonly { id: PayFacet; label: string }[] = [{ id: "contado", label: "Contado" }, { id: "credito", label: "Crédito" }, { id: "unknown", label: "Sin confirmar" }];

const REVIEW_STATES: readonly CreditNoteQueueState[] = ["invoice_blocked", "full_reversal", "invalid", "in_progress", "unknown", "rejected"];
type Row = Pick<CreditNoteQueueItem, "state" | "message" | "alert" | "invoicePaymentMode">;

/** «Pago» column: the invoice's stored mode; `null` (shown «—») where it does not apply (no invoice yet, done outside the app). */
export function paymentColumn(item: Pick<CreditNoteQueueItem, "invoicePaymentMode">): { label: string; tone: "neutral" | "warn" } | null {
  if (item.invoicePaymentMode === "contado") return { label: "Contado", tone: "neutral" };
  if (item.invoicePaymentMode === "credito") return { label: "Crédito", tone: "warn" };
  if (item.invoicePaymentMode === "unknown") return { label: "Sin confirmar", tone: "warn" };
  return null;
}

/** The state facets a row belongs to: its chip's category, plus «vencida» when it is. */
export function rowStateFacets(item: Row): ReadonlySet<StateFacet> {
  const policy = creditNoteRowPolicy(item);
  const out = new Set<StateFacet>();
  if (item.alert === "overdue") out.add("overdue");
  if (item.state === "ready" && policy.emit) out.add("ready");
  else if (policy.modeBlock === "credit" || item.state === "outside_app") out.add("outside_app");
  else if (item.state === "needs_invoice") out.add("needs_invoice");
  else if (policy.modeBlock === "unknown" || REVIEW_STATES.includes(item.state)) out.add("review");
  return out;
}

/** Inside a group it is «or», between the two groups «and». A row with no mode never matches a «Pago» option. */
export function filterCreditNotes<T extends Row>(items: readonly T[], f: CreditNoteFilters): T[] {
  if (f.states.size === 0 && f.pays.size === 0) return [...items];
  return items.filter((i) => {
    if (f.states.size > 0 && ![...rowStateFacets(i)].some((s) => f.states.has(s))) return false;
    return f.pays.size === 0 || (i.invoicePaymentMode !== null && f.pays.has(i.invoicePaymentMode));
  });
}

/** How many rows each option has among ALL the rows (the number next to the option). */
export function filterCounts(items: readonly Row[]): { states: Record<StateFacet, number>; pays: Record<PayFacet, number> } {
  const states: Record<StateFacet, number> = { overdue: 0, ready: 0, needs_invoice: 0, outside_app: 0, review: 0 };
  const pays: Record<PayFacet, number> = { contado: 0, credito: 0, unknown: 0 };
  for (const i of items) {
    for (const s of rowStateFacets(i)) states[s] += 1;
    if (i.invoicePaymentMode !== null) pays[i.invoicePaymentMode] += 1;
  }
  return { states, pays };
}
