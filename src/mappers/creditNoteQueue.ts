import type { ProvetInvoiceRaw, ProvetInvoiceRowRaw } from "@/schemas/provetApi";
import { extractId } from "@/mappers/provetToQueue";
import { INVOICE_CLAIM_STATE_TEXT } from "@/mappers/invoiceClaimStateText";
import { businessDaysElapsed } from "@/mappers/creditNoteBusinessDays";
import { isInvoicedBeforeAppStart } from "@/mappers/creditNoteOutsideApp";
import {
  creditNoteDate, creditNoteInScope, indexInvoicesById, originLabel, outsideAppMessage, resolveCreditNoteOriginal,
  type CreditNoteOriginal, type CreditNoteOriginKind,
} from "@/mappers/creditNoteOriginal";
import { analyzeProvetCreditNote, type PartialCreditLine } from "@/mappers/partialCreditNote";
import { findFullReversalOfInvoice } from "@/mappers/creditNoteReversal";
import { parseFinalizedAt } from "@/mappers/billingCutoff";
import { applyRowPolicy, type RowPaymentMode } from "@/mappers/creditNoteRowPolicy";

/**
 * C-19 — the credit-note queue: every Provet credit note that still needs a
 * DIAN document from this app, as ITS OWN item (design §3), with the alert
 * that turns "pending and visible" into something manageable (prompt §8.3,
 * non-negotiable).
 *
 * Pure, so the rules are testable without Provet or Postgres. The route
 * (`/api/credit-note-queue`) only gathers the inputs.
 *
 * What is deliberately NOT in the queue:
 *   - a credit note whose claim is `resolved` — done (DIAN `Accepted`). A
 *     `rejected` claim stays, with the reason (task 4.10);
 *   - §8.2: a full reversal of a consultation this app never invoiced — no
 *     sale, nothing to emit (the invoice route refuses it too);
 *   - an invoice already voided whole by C-10 (`invoice_claims` `annulled`);
 *   - pre-app history: never invoiced by this app AND older than the sync
 *     window. Anything this app DID invoice stays, however old — dropping it
 *     is exactly the silent over-declaration the alert exists to prevent.
 */

export type CreditNoteQueueState =
  | "ready"
  | "needs_invoice"
  | "outside_app"
  | "invoice_blocked"
  | "full_reversal"
  | "invalid"
  | "in_progress"
  | "unknown"
  | "rejected";

export type CreditNoteAlert = "pending" | "overdue";

export interface CreditNoteQueueItem {
  /** The note's internal Provet key (the URL's id): claims and marks. NOT the number the staff sees. */
  provetCreditNoteId: string;
  /** The number shown in Provet's «Devoluciones»: the note's `invoice_number` (with its prefix when it has one); `null` without it (a draft). */
  creditNoteNumber?: string | null;
  /** V8.3 — the original's consultation; `null` for a counter sale or an unresolved original. */
  consultationId: string | null;
  /** V8.3 — the original's invoice number (D-1), the key of its `invoice_claims` row; `null` if unresolved. */
  documentKey: string | null;
  originKind: CreditNoteOriginKind | null;
  state: CreditNoteQueueState;
  message: string;
  /** Siigo GUID of the invoice this credit note will reference (only when the app emitted it). */
  siigoInvoiceId: string | null;
  totalCents: number | null;
  /** Only for `ready`: the credited lines the drawer shows and the payload is built from. */
  lines: PartialCreditLine[];
  suggestedReason: number | null;
  /** The credit note's own date as Provet reports it, verbatim. */
  detectedAt: string | null;
  /** #5 — the original invoice's `invoice_date` as an ISO instant; `null` when unresolved or unreadable. Display only. */
  originalDate?: string | null;
  /** «Ya la hice en Siigo» closed this row (`applyRowPolicy`). It stays in the response (to undo it) but is no longer pending. */
  outsideMarked?: boolean;
  /** NP2 — `invoices.payment_mode` of its invoice as the server read it; `null` where the mode does not apply. */
  invoicePaymentMode: RowPaymentMode | null;
  /** Business days since `detectedAt`; `null` when the date is unknown. */
  businessDaysPending: number | null;
  alert: CreditNoteAlert;
}

export interface InvoiceClaimLookup {
  /** `invoice_claims.consultation_id`: since V2.3 the invoice number (D-1). */
  consultationId: string;
  status: string;
  invoiceId: string | null;
}

export interface CreditNoteClaimLookup {
  provetCreditNoteId: string;
  status: string;
  lastError: string | null;
  /** Task 4.10 — set on an `unknown` when Siigo returned the document without a DIAN `Accepted`. */
  siigoCreditNoteId?: string | null;
}

export interface CreditNoteQueueInput {
  /** Credit notes plus their originals (V8.3: joined by `credit_note_original_invoice`). */
  invoices: readonly ProvetInvoiceRaw[];
  /** Rows of those invoices (at least of every credit note and its original invoice). */
  rows: readonly ProvetInvoiceRowRaw[];
  invoiceClaims: readonly InvoiceClaimLookup[];
  creditNoteClaims: readonly CreditNoteClaimLookup[];
  now: Date;
  /** Start of `PROVET_SYNC_WINDOW_DAYS`, for the pre-app-history filter only. */
  windowStart: Date;
  /** `app_settings.billing_start_at`. `null`/absent ⇒ no `outside_app` (NC1). */
  billingStart?: Date | null;
  /** Business days after which a pending credit note turns `overdue`. */
  alertBusinessDays: number;
  /** #2 — ids marked «Ya la hice en Siigo»; `applyRowPolicy` (NP1) decides if a mark closes a row (never one the app emits). */
  outsideMarkedIds?: readonly string[];
  /** NP2 — raw `invoices.payment_mode` by Siigo invoice id, as the server read it. A missing id is `unknown`. */
  invoicePaymentModes: ReadonlyMap<string, unknown>;
}

export { businessDaysElapsed };

type ClaimInputs = Pick<CreditNoteQueueInput, "invoiceClaims" | "creditNoteClaims" | "windowStart" | "billingStart">;
type Linked = Extract<CreditNoteOriginal, { kind: "consultation" | "counter_sale" | "unresolved" }>;

/**
 * Corte C + V8.3 — the exclusions that need NO rows: out of scope
 * (`creditNoteInScope`), original is another NC (Q7: manual, outside the app),
 * invoice `annulled`, pre-app history (no claim on the original's number and
 * older than the window). `buildCreditNoteQueue` applies exactly this and the
 * route applies it BEFORE reading `/invoicerow/`. An unresolved original is
 * KEPT (shown as invalid, never dropped).
 */
export function creditNoteToAnalyse(creditNote: ProvetInvoiceRaw, byId: ReadonlyMap<string, ProvetInvoiceRaw>, input: ClaimInputs): Linked | null {
  if (!creditNoteInScope(creditNote, input)) return null;
  const link = resolveCreditNoteOriginal(creditNote, byId);
  if (link.kind === "credit_note" || link.kind === "unresolved") return link.kind === "unresolved" ? link : null;
  const invoiceClaim = input.invoiceClaims.find((c) => c.consultationId === link.documentKey);
  if (invoiceClaim?.status === "annulled") return null;
  const detectedAt = creditNoteDate(creditNote);
  if (!invoiceClaim && detectedAt && Date.parse(detectedAt) < input.windowStart.getTime()) return null;
  return link;
}

/** `invoice_number`, with `invoice_prefix` + «-» when Provet gives one (API guide §2.1); `null` without a number. Never falls back to `id`. */
function provetDisplayNumber(inv: { invoice_number?: string | null; invoice_prefix?: string | null }): string | null {
  const number = inv.invoice_number?.trim();
  if (!number) return null;
  const prefix = inv.invoice_prefix?.trim();
  return prefix ? `${prefix}-${number}` : number;
}

export function buildCreditNoteQueue(input: CreditNoteQueueInput): CreditNoteQueueItem[] {
  const claimByNc = new Map(input.creditNoteClaims.map((c) => [c.provetCreditNoteId, c]));
  const invoiceClaimByKey = new Map(input.invoiceClaims.map((c) => [c.consultationId, c]));
  const byId = indexInvoicesById(input.invoices);
  const outsideMarked = new Set(input.outsideMarkedIds ?? []);
  const items: CreditNoteQueueItem[] = [];

  for (const creditNote of input.invoices) {
    const link = creditNoteToAnalyse(creditNote, byId, input);
    if (!link) continue;
    const provetCreditNoteId = extractId(creditNote.url) ?? creditNote.id;
    const claim = claimByNc.get(provetCreditNoteId);
    const resolved = link.kind === "unresolved" ? null : link;
    const consultationId = resolved?.consultationId ?? null;
    const invoiceClaim = resolved ? invoiceClaimByKey.get(resolved.documentKey) : undefined;
    const detectedAt = creditNoteDate(creditNote);

    const analysis = resolved
      ? analyzeProvetCreditNote({ creditNote, creditNoteRows: input.rows, originalInvoice: resolved.original, originalRows: input.rows })
      : ({ kind: "invalid", message: link.kind === "unresolved" ? link.message : "" } as const);

    // §8.2 — before any invoice exists, a full reversal (single note or the
    // sum of several) is "no sale": not a queue item. V8.4: per invoice, by the NC's link.
    if (resolved && !invoiceClaim && (analysis.kind === "full" || findFullReversalOfInvoice(resolved.original, input.invoices, input.rows))) continue;

    const businessDaysPending = detectedAt ? businessDaysElapsed(new Date(detectedAt), input.now) : null;
    const base = {
      provetCreditNoteId,
      creditNoteNumber: provetDisplayNumber(creditNote),
      consultationId,
      documentKey: resolved?.documentKey ?? null,
      originKind: resolved?.kind ?? null,
      siigoInvoiceId: null as string | null,
      totalCents: analysis.kind === "invalid" ? null : analysis.totalCents,
      lines: [] as PartialCreditLine[],
      suggestedReason: null as number | null,
      detectedAt,
      originalDate: resolved ? parseFinalizedAt((resolved.original as unknown as Record<string, unknown>).invoice_date) : null,
      businessDaysPending,
      alert: (businessDaysPending === null || businessDaysPending >= input.alertBusinessDays ? "overdue" : "pending") as CreditNoteAlert,
    };
    const push = (state: CreditNoteQueueState, message: string, extra: Partial<CreditNoteQueueItem> = {}) =>
      items.push(applyRowPolicy({ ...base, state, message, ...extra }, outsideMarked, input.invoicePaymentModes));

    if (claim?.status === "pending") {
      push("in_progress", "Emisión en curso desde otro dispositivo (o interrumpida). Si no avanza, avise a Administración (Ajustes → Herramientas → Emisiones bloqueadas).");
      continue;
    }
    if (claim?.status === "unknown" && claim.siigoCreditNoteId) {
      // Task 4.10 — the document exists in Siigo: not releasable (the server refuses too).
      push("unknown", "Siigo devolvió la nota crédito sin confirmar que la DIAN la aceptara. No se desbloquea desde Emisiones bloqueadas: el documento existe en Siigo. Avise a Administración.");
      continue;
    }
    if (claim?.status === "unknown") {
      push("unknown", "Resultado sin confirmar del último intento. Verifique en Siigo Nube y avise a Administración (Ajustes → Herramientas → Emisiones bloqueadas).");
      continue;
    }
    if (claim?.status === "rejected") {
      push("rejected", claim.lastError ?? "La DIAN rechazó la nota crédito. Corríjala y reenvíela en Siigo Nube; no se emite otra desde la app.");
      continue;
    }
    if (analysis.kind === "invalid" || !resolved) {
      push("invalid", `${analysis.kind === "invalid" ? analysis.message : ""} Corríjala en Provet; no se emite nada mientras tanto.`);
      continue;
    }
    if (!invoiceClaim) {
      if (isInvoicedBeforeAppStart([resolved.original], input.billingStart)) {
        push("outside_app", outsideAppMessage(resolved));
      } else push("needs_invoice", `Facture primero ${originLabel(resolved)}.`);
      continue;
    }
    if (invoiceClaim.status !== "emitted") {
      push("invoice_blocked", `La factura de ${originLabel(resolved)} está ${INVOICE_CLAIM_STATE_TEXT[invoiceClaim.status] ?? "en un estado sin confirmar"}. Resuélvalo antes de emitir la nota crédito.`);
      continue;
    }
    if (analysis.kind === "full") {
      push("full_reversal", "Anule la factura desde el historial.", { siigoInvoiceId: invoiceClaim.invoiceId });
      continue;
    }
    push("ready", "Lista para emitir.", {
      siigoInvoiceId: invoiceClaim.invoiceId,
      lines: analysis.lines,
      suggestedReason: analysis.suggestedReason,
    });
  }

  return items.sort((a, b) => {
    if (Boolean(a.outsideMarked) !== Boolean(b.outsideMarked)) return a.outsideMarked ? 1 : -1;
    if (a.alert !== b.alert) return a.alert === "overdue" ? -1 : 1;
    const ta = a.detectedAt ? Date.parse(a.detectedAt) : -Infinity;
    const tb = b.detectedAt ? Date.parse(b.detectedAt) : -Infinity;
    return ta - tb;
  });
}

/** Decided 2026-09-22: visible from day 0, `overdue` at 3 business days. Override with a positive integer. */
export const DEFAULT_ALERT_BUSINESS_DAYS = 3;

export function alertBusinessDays(): number {
  const raw = process.env.CREDIT_NOTE_ALERT_BUSINESS_DAYS;
  const n = raw === undefined ? NaN : Number(raw);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_ALERT_BUSINESS_DAYS;
}
