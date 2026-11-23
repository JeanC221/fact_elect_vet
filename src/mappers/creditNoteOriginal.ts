import type { ProvetInvoiceRaw } from "@/schemas/provetApi";
import { extractId } from "@/mappers/provetToQueue";
import { DocumentKeyError, rowKeyFromInvoice, type DocumentKey } from "@/mappers/documentKey";
import { OUTSIDE_APP_MESSAGE } from "@/mappers/creditNoteOutsideApp";

/**
 * V8.3 — the credit note → original invoice link, on the code side. Provet
 * accepts and IGNORES `credit_note_original_invoice__is|in` (EVIDENCIA §2.14),
 * so the join is by the id at the end of the NC's own URL link (present in
 * 70/70 NC, H-14; required by the schema since V8.2) against invoices already
 * read. The ORIGINAL decides the class — consultation, counter sale (H-14: 0 of
 * 23 carry `original_consultation`) or another NC (5 of 70, Q7) — never the
 * NC's `original_consultation`, and never a sign. Pure.
 */

export type CreditNoteOriginKind = "consultation" | "counter_sale";

export type CreditNoteOriginal =
  | { kind: "consultation"; original: ProvetInvoiceRaw; documentKey: DocumentKey; consultationId: string }
  | { kind: "counter_sale"; original: ProvetInvoiceRaw; documentKey: DocumentKey; consultationId: null }
  | { kind: "credit_note"; original: ProvetInvoiceRaw }
  | { kind: "unresolved"; originalInvoiceId: string | null; message: string };

/** Provet's id of an invoice (V8.4: lives here so the NC modules import no cycle). */
export const invoiceIdOf = (inv: ProvetInvoiceRaw): string => extractId(inv.url) ?? inv.id;

export const originalInvoiceIdOf = (nc: ProvetInvoiceRaw): string | null =>
  nc.credit_note ? extractId(nc.credit_note_original_invoice) : null;

export function indexInvoicesById(invoices: readonly ProvetInvoiceRaw[]): Map<string, ProvetInvoiceRaw> {
  return new Map(invoices.map((i) => [invoiceIdOf(i), i]));
}

export function resolveCreditNoteOriginal(nc: ProvetInvoiceRaw, byId: ReadonlyMap<string, ProvetInvoiceRaw>): CreditNoteOriginal {
  const ncId = invoiceIdOf(nc);
  const originalInvoiceId = originalInvoiceIdOf(nc);
  const unresolved = (why: string): CreditNoteOriginal => ({ kind: "unresolved", originalInvoiceId, message: `Devolución #${ncId}: ${why}` });
  if (!nc.credit_note) return unresolved("el documento no es una nota crédito.");
  if (!originalInvoiceId) return unresolved("no trae el enlace a su factura original (credit_note_original_invoice).");
  const original = byId.get(originalInvoiceId);
  if (!original) return unresolved(`no se encontró en Provet su factura original #${originalInvoiceId}. Revísela en Provet.`);
  if (original.credit_note) return { kind: "credit_note", original };
  const consultationId = extractId(original.consultation);
  if (original.countersale && consultationId) {
    return unresolved(`su factura original #${originalInvoiceId} es a la vez venta de mostrador y de la consulta #${consultationId}. Revísela en Provet.`);
  }
  if (!original.countersale && !consultationId) {
    return unresolved(`su factura original #${originalInvoiceId} no es de una consulta ni una venta de mostrador. Revísela en Provet.`);
  }
  let documentKey: DocumentKey;
  try {
    const key = rowKeyFromInvoice(original);
    if (key.startsWith("borrador-")) return unresolved(`su factura original #${originalInvoiceId} no está finalizada en Provet.`);
    documentKey = key as DocumentKey;
  } catch (err) {
    if (err instanceof DocumentKeyError) return unresolved(err.message);
    throw err;
  }
  return consultationId
    ? { kind: "consultation", original, documentKey, consultationId }
    : { kind: "counter_sale", original, documentKey, consultationId: null };
}

/** Originals of `creditNotes` that are not in `pool` yet (deduped, in order): what must be read by id. */
export function missingOriginalIds(creditNotes: readonly ProvetInvoiceRaw[], pool: readonly ProvetInvoiceRaw[]): string[] {
  const have = new Set(pool.map(invoiceIdOf));
  const out = new Set<string>();
  for (const nc of creditNotes) {
    const id = originalInvoiceIdOf(nc);
    if (id && !have.has(id)) out.add(id);
  }
  return [...out];
}

/**
 * The credit note's date. `invoice_date` is Provet's accounting date
 * (`PROTOCOLO_HALLAZGOS §5.2/5`); `created`/`modified` are fallbacks. Read
 * defensively from the passthrough object (H-14's `readModified` stance): an
 * unusable value degrades to `null`, never to a made-up date.
 */
export function creditNoteDate(raw: ProvetInvoiceRaw): string | null {
  const obj = raw as unknown as Record<string, unknown>;
  for (const key of ["invoice_date", "created", "modified"]) {
    const v = obj[key];
    if (typeof v === "string" && v.trim() && !Number.isNaN(Date.parse(v))) return v;
  }
  return null;
}

export interface CreditNoteScopeInput {
  creditNoteClaims: readonly { provetCreditNoteId: string; status: string }[];
  windowStart: Date;
  billingStart?: Date | null;
}

/**
 * Which credit notes need their original read at all — decided BEFORE any
 * original is fetched (Corte C: never read what the queue cannot list).
 * Out: not an NC; its claim `resolved`; dated before the sync window AND before
 * the app start. An NC is dated on or after its original, and the app refuses
 * to emit an invoice finalized before the start (`before_billing_start`), so an
 * NC older than both cannot reverse an invoice of this app. With no start saved
 * the window alone decides: production emits nothing without one
 * (`billing_start_missing`). A date that cannot be read keeps the NC in.
 */
export function creditNoteInScope(nc: ProvetInvoiceRaw, input: CreditNoteScopeInput): boolean {
  if (!nc.credit_note) return false;
  const id = invoiceIdOf(nc);
  if (input.creditNoteClaims.find((c) => c.provetCreditNoteId === id)?.status === "resolved") return false;
  const date = creditNoteDate(nc);
  if (!date) return true;
  const t = Date.parse(date);
  return t >= input.windowStart.getTime() || (input.billingStart ? t >= input.billingStart.getTime() : false);
}

type Resolved = Extract<CreditNoteOriginal, { kind: "consultation" | "counter_sale" }>;

/** How the queue's messages name the original: «la consulta #7» / «la venta de mostrador 10000000051». */
export const originLabel = (r: Resolved): string =>
  r.kind === "consultation" ? `la consulta #${r.consultationId}` : `la venta de mostrador ${r.documentKey}`;

export const outsideAppMessage = (r: Resolved): string =>
  r.kind === "consultation"
    ? OUTSIDE_APP_MESSAGE(r.consultationId)
    : `La venta de mostrador ${r.documentKey} es anterior al inicio de la app (se facturó en Siigo Nube). Haga la nota crédito allí.`;
