import type { CreditNoteQueueItem, CreditNoteQueueState } from "@/mappers/creditNoteQueue";
import { creditNoteStatePresentation } from "@/mappers/creditNoteQueueView";
import { creditModeBlockView } from "@/mappers/creditModeView";
import type { InvoicePaymentMode } from "@/mappers/paymentMode";

/**
 * Plan NP · NP1 (`docs/PLAN_NC_SEGUN_MODO_PAGO.md` §2.2, §10) — the ONE rule of what a row of the «Notas crédito» tab
 * offers, from its queue state and the payment mode stored on ITS invoice (`invoices.payment_mode`, written once at
 * emission), never from today's selector. The screen and the server (`/api/credit-note-queue`) import it; nobody copies it.
 *
 * It decides the queue and the screen, not the emission: the authority stays `assertCreditNoteAllowedByPaymentMode`
 * inside the claim transaction. A contract test keeps them equal: only an exact `contado` is issued from the app.
 *
 * Pure. Texts are the approved ones (`creditModeView.ts`, `creditNoteQueueView.ts`, `creditNoteStateNote` below, moved here
 * from `creditNoteQueueSummary.ts` in NP4 so the summary can use this policy without an import cycle); this file adds none.
 */

/**
 * #6 — the line under the state badge. «Hacer en Siigo Nube» keeps its approved label (glossary) and loses the long
 * sentence: the button says what to do. Everything else keeps the server's message; `ready` has none.
 */
export function creditNoteStateNote(item: Pick<CreditNoteQueueItem, "state" | "message">): string | null {
  if (item.state === "ready") return null;
  if (item.state === "outside_app") return "Se facturó antes de usar la app.";
  return item.message;
}

/** `contado` / `credito` exactly; `NULL`, no invoice row or a value outside the enum is `unknown` (fail-closed, as the server). */
export type RowPaymentMode = InvoicePaymentMode | "unknown";

export function normalizeInvoicePaymentMode(raw: unknown): RowPaymentMode {
  return raw === "contado" || raw === "credito" ? raw : "unknown";
}

export interface CreditNoteRowPolicyInput extends Pick<CreditNoteQueueItem, "state" | "message"> {
  /** The stored mode of the row's invoice, raw (`invoices.payment_mode`); only read on `ready` and `full_reversal`. */
  invoicePaymentMode: unknown;
  /** A person marked «Ya la hice en Siigo» on this credit note (`credit_note_outside_marks`). */
  outsideMarked?: boolean;
}

export interface CreditNoteRowPolicy {
  /** «Emitir nota crédito» (partial, only `ready` on a `contado` invoice). */
  emit: boolean;
  /** «Ir a la factura» to annul it from the Historial (only `full_reversal` on a `contado` invoice). */
  goToInvoice: boolean;
  /** «Ya la hice en Siigo»: the row is done outside the app (`outside_app`, or an invoice on credit / not confirmed). */
  markOutside: boolean;
  /** The mark applies: the row is no longer pending. A mark on a row the app handles is ignored (`false`). */
  closedByMark: boolean;
  /** Why the app does not issue it, when the reason is the invoice's mode (for the badge tone and the dialog, NP5). */
  modeBlock: "credit" | "unknown" | null;
  /** Badge text of the «Estado» column. */
  label: string;
  /** One line under the badge; `null` when there is nothing to add. */
  note: string | null;
}

/** States whose meaning depends on the invoice's mode: the app emitted the invoice and the claim is `emitted`. */
const MODE_STATES: ReadonlySet<CreditNoteQueueState> = new Set(["ready", "full_reversal"]);

export function creditNoteRowPolicy(input: CreditNoteRowPolicyInput): CreditNoteRowPolicy {
  const { state, message } = input;
  const presentation = creditNoteStatePresentation(state);
  const none = { emit: false, goToInvoice: false, markOutside: false, closedByMark: false, modeBlock: null } as const;

  if (state === "outside_app") {
    return { ...none, markOutside: true, closedByMark: input.outsideMarked === true, label: presentation.label, note: creditNoteStateNote(input) };
  }
  if (!MODE_STATES.has(state)) return { ...none, label: presentation.label, note: message };

  const mode = normalizeInvoicePaymentMode(input.invoicePaymentMode);
  const block = creditModeBlockView(mode === "unknown" ? null : mode);
  if (!block) {
    return state === "ready"
      ? { ...none, emit: true, label: presentation.label, note: null }
      : { ...none, goToInvoice: true, label: presentation.label, note: message };
  }
  return {
    ...none,
    markOutside: true,
    closedByMark: input.outsideMarked === true,
    modeBlock: mode === "credito" ? "credit" : "unknown",
    label: block.label,
    note: state === "ready" ? block.creditNote : block.annulShort,
  };
}

/**
 * NP2 — the server half: stamps each row with its invoice's stored mode (`null` where the mode does not apply) and
 * sets `outsideMarked` only where the policy closes the row. `modes` is what the server read from `invoices`, never
 * the browser; a missing id is `unknown` (decision 2), never `contado`.
 */
export function applyRowPolicy(
  item: Omit<CreditNoteQueueItem, "invoicePaymentMode" | "outsideMarked">,
  markedIds: ReadonlySet<string>,
  modes: ReadonlyMap<string, unknown>,
): CreditNoteQueueItem {
  const invoicePaymentMode = MODE_STATES.has(item.state)
    ? normalizeInvoicePaymentMode(item.siigoInvoiceId === null ? null : modes.get(item.siigoInvoiceId))
    : null;
  const { closedByMark } = creditNoteRowPolicy({ ...item, invoicePaymentMode, outsideMarked: markedIds.has(item.provetCreditNoteId) });
  return { ...item, invoicePaymentMode, ...(closedByMark ? { outsideMarked: true } : {}) };
}
