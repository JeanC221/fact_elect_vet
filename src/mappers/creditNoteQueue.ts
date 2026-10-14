import type { ProvetInvoiceRaw, ProvetInvoiceRowRaw } from "@/schemas/provetApi";
import { extractId } from "@/mappers/provetToQueue";
import {
  analyzeProvetCreditNote,
  findFullReversal,
  type PartialCreditLine,
} from "@/mappers/partialCreditNote";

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
  | "invoice_blocked"
  | "full_reversal"
  | "invalid"
  | "in_progress"
  | "unknown"
  | "rejected";

export type CreditNoteAlert = "pending" | "overdue";

export interface CreditNoteQueueItem {
  provetCreditNoteId: string;
  consultationId: string;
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
  /** Business days since `detectedAt`; `null` when the date is unknown. */
  businessDaysPending: number | null;
  alert: CreditNoteAlert;
}

export interface InvoiceClaimLookup {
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
  /** All Provet invoices (ordinary and credit notes). */
  invoices: readonly ProvetInvoiceRaw[];
  /** Rows of those invoices (at least of every credit note and its original invoice). */
  rows: readonly ProvetInvoiceRowRaw[];
  invoiceClaims: readonly InvoiceClaimLookup[];
  creditNoteClaims: readonly CreditNoteClaimLookup[];
  now: Date;
  /** Start of `PROVET_SYNC_WINDOW_DAYS`, for the pre-app-history filter only. */
  windowStart: Date;
  /** Business days after which a pending credit note turns `overdue`. */
  alertBusinessDays: number;
}

const COLOMBIA_OFFSET_MS = 5 * 60 * 60 * 1000; // UTC-5, no DST
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole Bogotá calendar day index (days since epoch) of an instant. */
const bogotaDay = (d: Date): number => Math.floor((d.getTime() - COLOMBIA_OFFSET_MS) / DAY_MS);

/**
 * Mon–Fri days strictly after `from`'s Bogotá day, up to and including
 * `to`'s. Colombian public holidays are NOT excluded, on purpose: counting a
 * holiday as a business day can only make the alert fire EARLIER, never later
 * — the safe direction for an alert against silent over-declaration.
 */
export function businessDaysElapsed(from: Date, to: Date): number {
  const start = bogotaDay(from);
  const end = bogotaDay(to);
  let count = 0;
  for (let day = start + 1; day <= end; day++) {
    // Day 0 (1970-01-01) was a Thursday → (day + 4) % 7: 0 = Sunday, 6 = Saturday.
    const weekday = (day + 4) % 7;
    if (weekday !== 0 && weekday !== 6) count++;
  }
  return count;
}

/**
 * The credit note's date. `invoice_date` is Provet's accounting date
 * (`PROTOCOLO_HALLAZGOS §5.2/5`); `created`/`modified` are fallbacks.
 * None of them is declared in `provetInvoiceRawSchema`, so they are read
 * defensively from the passthrough object — same stance as H-14's
 * `readModified`: an unusable value degrades to `null`, never to a made-up date.
 */
function readCreditNoteDate(raw: ProvetInvoiceRaw): string | null {
  const obj = raw as unknown as Record<string, unknown>;
  for (const key of ["invoice_date", "created", "modified"]) {
    const v = obj[key];
    if (typeof v === "string" && v.trim() && !Number.isNaN(Date.parse(v))) return v;
  }
  return null;
}

type ClaimInputs = Pick<CreditNoteQueueInput, "invoiceClaims" | "creditNoteClaims" | "windowStart">;

/**
 * Corte C (2026-10-14) — the exclusions of the list above that need NO rows:
 * not a credit note / no `original_consultation`, claim `resolved`, invoice
 * `annulled`, pre-app history. `buildCreditNoteQueue` applies exactly this, and
 * the route applies it BEFORE reading `/invoicerow/`: on production 5904 the
 * 208 historical credit notes and their invoices were ~100 row calls per page
 * load, over the endpoint's 100/min limit. Returns the consultation id when the
 * credit note still needs its rows analysed, `null` when it is excluded.
 */
export function creditNoteConsultationToAnalyse(
  creditNote: ProvetInvoiceRaw,
  input: ClaimInputs,
): string | null {
  if (!creditNote.credit_note) return null;
  const consultationId = extractId(creditNote.original_consultation);
  if (!consultationId) return null;
  const provetCreditNoteId = extractId(creditNote.url) ?? creditNote.id;
  if (input.creditNoteClaims.find((c) => c.provetCreditNoteId === provetCreditNoteId)?.status === "resolved") return null;
  const invoiceClaim = input.invoiceClaims.find((c) => c.consultationId === consultationId);
  if (invoiceClaim?.status === "annulled") return null;
  const detectedAt = readCreditNoteDate(creditNote);
  if (!invoiceClaim && detectedAt && Date.parse(detectedAt) < input.windowStart.getTime()) return null;
  return consultationId;
}

export function buildCreditNoteQueue(input: CreditNoteQueueInput): CreditNoteQueueItem[] {
  const claimByNc = new Map(input.creditNoteClaims.map((c) => [c.provetCreditNoteId, c]));
  const invoiceClaimByConsultation = new Map(input.invoiceClaims.map((c) => [c.consultationId, c]));
  const items: CreditNoteQueueItem[] = [];

  for (const creditNote of input.invoices) {
    const consultationId = creditNoteConsultationToAnalyse(creditNote, input);
    if (!consultationId) continue;
    const provetCreditNoteId = extractId(creditNote.url) ?? creditNote.id;
    const claim = claimByNc.get(provetCreditNoteId);
    const invoiceClaim = invoiceClaimByConsultation.get(consultationId);
    const detectedAt = readCreditNoteDate(creditNote);

    const ordinary = input.invoices.filter((i) => !i.credit_note && extractId(i.consultation) === consultationId);
    const analysis = analyzeProvetCreditNote({
      creditNote,
      creditNoteRows: input.rows,
      originalInvoice: ordinary.length === 1 ? ordinary[0] : null,
      originalRows: input.rows,
    });

    // §8.2 — before any invoice exists, a full reversal (single note or the
    // sum of several) is "no sale": not a queue item.
    if (!invoiceClaim && (analysis.kind === "full" || findFullReversal(consultationId, input.invoices, input.rows))) continue;

    const businessDaysPending = detectedAt ? businessDaysElapsed(new Date(detectedAt), input.now) : null;
    const base = {
      provetCreditNoteId,
      consultationId,
      siigoInvoiceId: null as string | null,
      totalCents: analysis.kind === "invalid" ? null : analysis.totalCents,
      lines: [] as PartialCreditLine[],
      suggestedReason: null as number | null,
      detectedAt,
      businessDaysPending,
      alert: (businessDaysPending === null || businessDaysPending >= input.alertBusinessDays ? "overdue" : "pending") as CreditNoteAlert,
    };
    const push = (state: CreditNoteQueueState, message: string, extra: Partial<CreditNoteQueueItem> = {}) =>
      items.push({ ...base, state, message, ...extra });

    if (claim?.status === "pending") {
      push("in_progress", "Emisión en curso desde otro dispositivo (o interrumpida). Si no avanza, revise el panel de Emisiones Bloqueadas.");
      continue;
    }
    if (claim?.status === "unknown" && claim.siigoCreditNoteId) {
      // Task 4.10 — the document exists in Siigo: not releasable (the server refuses too).
      push("unknown", `${claim.lastError ?? `Siigo devolvió la nota crédito ${claim.siigoCreditNoteId} sin confirmar que la DIAN la aceptara.`} No se desbloquea desde Emisiones Bloqueadas: el documento existe en Siigo.`);
      continue;
    }
    if (claim?.status === "unknown") {
      push("unknown", `Resultado incierto del último intento${claim.lastError ? ` (${claim.lastError})` : ""}. Verifique en Siigo Nube y resuélvalo en Emisiones Bloqueadas.`);
      continue;
    }
    if (claim?.status === "rejected") {
      push("rejected", claim.lastError ?? "La DIAN rechazó la nota crédito. Corríjala y reenvíela en Siigo Nube; no se emite otra desde la app.");
      continue;
    }
    if (analysis.kind === "invalid") {
      push("invalid", `${analysis.message} Corríjala en Provet; no se emite nada mientras tanto.`);
      continue;
    }
    if (!invoiceClaim) {
      push("needs_invoice", `Emita primero la factura de la consulta #${consultationId}. La nota crédito se habilita cuando la factura exista en Siigo.`);
      continue;
    }
    if (invoiceClaim.status !== "emitted") {
      push("invoice_blocked", `La factura de la consulta #${consultationId} está en estado «${invoiceClaim.status}». Resuélvalo antes de emitir la nota crédito.`);
      continue;
    }
    if (analysis.kind === "full") {
      push(
        "full_reversal",
        `Provet revirtió la factura completa. Anúlela con el botón Anular del historial (factura ${invoiceClaim.invoiceId ?? "—"}); no se emite desde aquí.`,
        { siigoInvoiceId: invoiceClaim.invoiceId },
      );
      continue;
    }
    push("ready", "Lista para emitir.", {
      siigoInvoiceId: invoiceClaim.invoiceId,
      lines: analysis.lines,
      suggestedReason: analysis.suggestedReason,
    });
  }

  return items.sort((a, b) => {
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
