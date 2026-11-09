import type { ProvetInvoiceRaw, ProvetInvoiceRowRaw } from "@/schemas/provetApi";
import { CREDIT_NOTE_CUSTOMER_HAS_CONTACT, mailSendFor, type SiigoProduct } from "@/schemas/siigo";
import { roundTo, sanitizeText, toCents } from "@/schemas/provet";
import { extractId } from "@/mappers/provetToQueue";
import type { CatalogMapping } from "@/mappers/catalogMapping";
import { todayInColombia } from "@/mappers/provetToSiigo";
import {
  MissingCreditNoteSettingError,
  siigoCreditNoteSchema,
  type SiigoCreditNotePayload,
} from "@/mappers/creditNote";

/**
 * C-19 — PARTIAL credit notes, mirrored from a credit note the staff created
 * in Provet with its native button (`docs/DISENO_NOTA_CREDITO.md`, option A:
 * Provet is the origin, the app mirrors it and stays read-only).
 *
 * Not to be confused with `toCreditNotePayload` (`creditNote.ts`): that one is
 * the FULL annulment behind the history's "Anular" button (C-10), always DIAN
 * reason 2, items mirrored from the whole invoice, claim held in
 * `invoice_claims`. It is untouched. A Provet credit note that reverses the
 * whole invoice is classified `full` here and routed to THAT flow — there is
 * exactly one way to emit a full reversal, so two claim tables can never each
 * believe they own it.
 *
 * Two layers, both pure:
 *   1. `analyzeProvetCreditNote` — reads Provet's documents and decides what
 *      this credit note IS (partial / full / invalid). Every fail-loud guard of
 *      design §6 lives here, so the server route and the queue apply the same
 *      rules to the same data.
 *   2. `toPartialCreditNotePayload` — turns a `partial` analysis into the Siigo
 *      `POST /v1/credit-notes` body.
 */

/**
 * The six DIAN credit-note concepts of Anexo Técnico 1.9 (Res. 000165 de 2023),
 * text verbatim from `docs/DISENO_NOTA_CREDITO.md §1`, not paraphrased. The
 * list the staff sees in the drawer.
 */
export const DIAN_CREDIT_NOTE_REASONS: readonly { code: number; label: string }[] = [
  { code: 1, label: "Devolución de parte de los bienes; no aceptación de partes del servicio" },
  { code: 2, label: "Anulación de factura electrónica" },
  { code: 3, label: "Rebaja o descuento parcial o total" },
  { code: 4, label: "Ajuste de precio" },
  { code: 5, label: "Descuento comercial por pronto pago" },
  { code: 6, label: "Descuento comercial por volumen de ventas" },
];

/** Suggested (never imposed) concept for a partial refund — design §5. A human confirms it. */
export const PARTIAL_DEFAULT_DIAN_REASON = 1 as const;

/** Reasons the PARTIAL path accepts. 2 (Anulación) belongs to the full-reversal flow (C-10). */
export const PARTIAL_ALLOWED_DIAN_REASONS: readonly number[] = [1, 3, 4, 5, 6];

export class PartialCreditNoteReasonError extends Error {
  constructor(reason: unknown) {
    super(
      reason === 2
        ? "El motivo 2 (Anulación de factura electrónica) no aplica a una nota crédito parcial. " +
            "Si Provet revirtió la factura completa, anúlela con el botón Anular del historial."
        : `Motivo DIAN inválido (${String(reason)}). Elija uno de los motivos de la lista antes de emitir.`,
    );
    this.name = "PartialCreditNoteReasonError";
  }
}

/** Guard 3 — Σ items ≠ Σ payments. Siigo rejects the imbalance anyway; this names it first. */
export class CreditNoteBalanceError extends Error {
  constructor(itemsCents: number, paymentsCents: number) {
    super(
      `La nota crédito no cuadra: ítems ${(itemsCents / 100).toFixed(2)} vs pagos ${(paymentsCents / 100).toFixed(2)}. ` +
        "No se envía a Siigo un documento descuadrado.",
    );
    this.name = "CreditNoteBalanceError";
  }
}

export interface PartialCreditLine {
  /** The credit note's own row. */
  provetRowId: string;
  /** The ordinary-invoice row it credits (`credited_invoicerow`). */
  creditedRowId: string;
  /** Provet item of the CREDITED row — what was actually billed in Siigo. */
  itemCode: string;
  name: string;
  /** |quantity| — sign flipped at the Siigo boundary, nothing else. */
  quantity: number;
  /** |sum_total| — read literally, never recomputed from price × quantity. */
  lineTotal: number;
}

export type InvalidCreditNoteCode =
  | "not_a_credit_note"
  | "no_consultation"
  | "no_original_invoice"
  | "empty"
  | "missing_credited_row"
  | "credits_other_document"
  | "zero_line"
  | "mixed_signs"
  | "positive_credit_note"
  | "exceeds_line"
  | "exceeds_invoice"
  | "header_mismatch"
  /** F-05 — Provet sent no `total_with_vat` (credit note or original). */
  | "missing_total"
  /** F-05 — a line without `quantity`: the DIAN line's price is `lineTotal / quantity`. */
  | "missing_quantity";

interface AnalysisIds {
  consultationId: string;
  provetCreditNoteId: string;
  originalInvoiceId: string;
}

export type PartialCreditNoteAnalysis =
  | (AnalysisIds & {
      kind: "partial";
      lines: PartialCreditLine[];
      /** Σ lineTotal, whole cents, positive. */
      totalCents: number;
      suggestedReason: number;
    })
  | (AnalysisIds & { kind: "full"; totalCents: number })
  | {
      kind: "invalid";
      code: InvalidCreditNoteCode;
      message: string;
      consultationId: string | null;
      provetCreditNoteId: string | null;
    };

export interface CreditNoteAnalysisInput {
  creditNote: ProvetInvoiceRaw;
  /** May contain rows of other invoices; only the credit note's own rows are read. */
  creditNoteRows: readonly ProvetInvoiceRowRaw[];
  /** The consultation's ordinary invoice in Provet (`consultation` = the credit note's `original_consultation`). */
  originalInvoice: ProvetInvoiceRaw | null;
  originalRows: readonly ProvetInvoiceRowRaw[];
}

export const invoiceIdOf = (inv: ProvetInvoiceRaw): string => extractId(inv.url) ?? inv.id;
const fmt = (cents: number) => (cents / 100).toFixed(2);

export function analyzeProvetCreditNote(input: CreditNoteAnalysisInput): PartialCreditNoteAnalysis {
  const { creditNote, originalInvoice } = input;
  const provetCreditNoteId = invoiceIdOf(creditNote);
  const consultationId = extractId(creditNote.original_consultation);
  const invalid = (code: InvalidCreditNoteCode, message: string): PartialCreditNoteAnalysis => ({
    kind: "invalid",
    code,
    message: `NC Provet #${provetCreditNoteId}: ${message}`,
    consultationId,
    provetCreditNoteId,
  });

  if (!creditNote.credit_note) return invalid("not_a_credit_note", "el documento no es una nota crédito (credit_note ≠ true).");
  if (!consultationId) return invalid("no_consultation", "no trae original_consultation; no se sabe qué consulta acredita.");
  if (!originalInvoice) {
    return invalid("no_original_invoice", `no se encontró en Provet la factura ordinaria de la consulta #${consultationId}.`);
  }
  const originalInvoiceId = invoiceIdOf(originalInvoice);

  const rows = input.creditNoteRows.filter((r) => extractId(r.invoice) === provetCreditNoteId);
  if (rows.length === 0) return invalid("empty", "no tiene líneas.");

  const originalRowsById = new Map<string, ProvetInvoiceRowRaw>();
  for (const r of input.originalRows) {
    if (extractId(r.invoice) !== originalInvoiceId) continue;
    const id = extractId(r.url);
    if (id) originalRowsById.set(id, r);
  }

  // Guard 1 — the link is the only thing that says what a row credits.
  for (const r of rows) {
    if (!extractId(r.credited_invoicerow)) {
      return invalid("missing_credited_row", `la línea ${extractId(r.url) ?? "(sin id)"} no trae credited_invoicerow. Sin ese enlace no se sabe qué acredita.`);
    }
  }
  for (const r of rows) {
    if (r.quantity === null) {
      return invalid("missing_quantity", `la línea ${extractId(r.url) ?? "(sin id)"} no trae cantidad en Provet.`);
    }
    if (toCents(r.sum_total) === 0 || r.quantity === 0) {
      return invalid("zero_line", `la línea ${extractId(r.url) ?? "(sin id)"} tiene importe o cantidad cero.`);
    }
  }

  // Guard 2 + registered artifact (PROTOCOLO_HALLAZGOS §3): the documented
  // convention is negative rows. Mixed signs is manual editing; all-positive
  // is the unexplained demo shape (#6, #12). Both are blocked, not modelled.
  const negatives = rows.filter((r) => r.sum_total < 0).length;
  if (negatives > 0 && negatives < rows.length) {
    return invalid("mixed_signs", "mezcla líneas positivas y negativas. No corresponde al botón nativo de nota crédito; revísela en Provet.");
  }
  if (negatives === 0) {
    return invalid("positive_credit_note", "tiene importes positivos. La convención documentada de Provet es negativa; revísela en Provet.");
  }

  const lines: PartialCreditLine[] = [];
  const creditedCentsByRow = new Map<string, number>();
  for (const r of rows) {
    const creditedRowId = extractId(r.credited_invoicerow)!;
    const credited = originalRowsById.get(creditedRowId);
    if (!credited) {
      return invalid("credits_other_document", `la línea ${extractId(r.url) ?? "(sin id)"} acredita la fila ${creditedRowId}, que no está en la factura #${originalInvoiceId} de la consulta.`);
    }
    const lineTotal = Math.abs(r.sum_total);
    creditedCentsByRow.set(creditedRowId, (creditedCentsByRow.get(creditedRowId) ?? 0) + toCents(lineTotal));
    lines.push({
      provetRowId: extractId(r.url) ?? "",
      creditedRowId,
      itemCode: extractId(credited.item) || `ROW-${creditedRowId}`,
      name: credited.name || r.name,
      quantity: Math.abs(r.quantity ?? NaN), // never null here: refused above
      lineTotal,
    });
  }

  // Guard 4 (line) — measured demo shape: 125.00 credited against a 62.50 row.
  for (const [creditedRowId, cents] of creditedCentsByRow) {
    const originalCents = toCents(originalRowsById.get(creditedRowId)!.sum_total);
    if (cents > originalCents) {
      return invalid("exceeds_line", `acredita ${fmt(cents)} sobre la fila ${creditedRowId}, que vale ${fmt(originalCents)}.`);
    }
  }

  const totalCents = lines.reduce((s, l) => s + toCents(l.lineTotal), 0);

  // F-05 — a total Provet did not send is refused, never read as 0.
  if (creditNote.total_with_vat === null) return invalid("missing_total", "no trae su total con IVA en Provet.");
  if (originalInvoice.total_with_vat === null) {
    return invalid("missing_total", `la factura #${originalInvoiceId} no trae su total con IVA en Provet; no se puede comprobar el tope.`);
  }

  // Same control C-11 applies to invoices, on the credit note's own document.
  const headerCents = toCents(creditNote.total_with_vat);
  if (headerCents !== -totalCents) {
    return invalid("header_mismatch", `su total (${fmt(headerCents)}) no coincide con la suma de sus líneas (${fmt(-totalCents)}).`);
  }

  // Guard 4 (document).
  const invoiceCents = toCents(originalInvoice.total_with_vat);
  if (totalCents > invoiceCents) {
    return invalid("exceeds_invoice", `acredita ${fmt(totalCents)}, más que la factura #${originalInvoiceId} (${fmt(invoiceCents)}).`);
  }

  const ids = { consultationId, provetCreditNoteId, originalInvoiceId };
  const creditsEveryRow = originalRowsById.size > 0 && [...originalRowsById.keys()].every((id) => creditedCentsByRow.has(id));
  if (creditsEveryRow && totalCents === invoiceCents) return { kind: "full", ...ids, totalCents };

  return { kind: "partial", ...ids, lines, totalCents, suggestedReason: PARTIAL_DEFAULT_DIAN_REASON };
}

export interface PartialCreditNoteContext {
  /** GUID of the invoice this app emitted in Siigo for the consultation. */
  siigoInvoiceId: string;
  /** DIAN concept chosen by a human in the drawer. No default here — design §6. */
  reason: number;
  /** Siigo NC document type (Ajustes → Mapeo). */
  documentTypeId?: number;
  /** Siigo payment type of the ORIGINAL invoice (its payment method, mapped). */
  paymentTypeId: number;
  mapping: CatalogMapping;
  siigoProducts: readonly SiigoProduct[];
  /** Optional staff note. */
  observations?: string;
}

/** What the payload needs from a partial analysis — also what the queue hands the client. */
export type PartialCreditNoteSource = Pick<Extract<PartialCreditNoteAnalysis, { kind: "partial" }>, "provetCreditNoteId" | "lines" | "totalCents">;

export function toPartialCreditNotePayload(
  analysis: PartialCreditNoteSource,
  ctx: PartialCreditNoteContext,
): SiigoCreditNotePayload {
  if (ctx.documentTypeId === undefined) throw new MissingCreditNoteSettingError();
  if (!Number.isInteger(ctx.reason) || !PARTIAL_ALLOWED_DIAN_REASONS.includes(ctx.reason)) {
    throw new PartialCreditNoteReasonError(ctx.reason);
  }

  const productIdByItemCode = new Map(ctx.mapping.items.map((m) => [m.provetCode, m.siigoProductId]));
  const productById = new Map(ctx.siigoProducts.map((p) => [p.id, p]));

  const items = analysis.lines.map((line) => {
    const productId = productIdByItemCode.get(line.itemCode);
    const product = productId ? productById.get(productId) : undefined;
    const taxes = product?.taxes?.length ? product.taxes.map((t) => ({ id: t.id })) : undefined;
    return {
      // The invoice's pre-10.10 resolution: an unmapped line falls back to the
      // Provet code with no `taxes`. The invoice path now refuses that
      // (UnmappedItemError); this one does not yet — open in §H (T10, §12.2-D).
      code: product?.code ?? line.itemCode,
      description: sanitizeText(line.name).slice(0, 200) || "Ítem",
      quantity: line.quantity,
      ...(taxes ? { taxes } : {}),
      // THE one sign transformation allowed (design §6): |sum_total / quantity|.
      // sum_total is not recomputed; only its sign changes at Siigo's border.
      taxed_price: roundTo(line.lineTotal / line.quantity, 6),
    };
  });

  // Guard 3.
  const itemsCents = toCents(items.reduce((s, i) => s + i.taxed_price * i.quantity, 0));
  if (itemsCents !== analysis.totalCents) throw new CreditNoteBalanceError(itemsCents, analysis.totalCents);

  const note = ctx.observations ? sanitizeText(ctx.observations) : "";
  const observations = `NC Provet #${analysis.provetCreditNoteId}${note ? ` · ${note}` : ""}`.slice(0, 500);

  return siigoCreditNoteSchema.parse({
    document: { id: ctx.documentTypeId },
    date: todayInColombia(),
    invoice: ctx.siigoInvoiceId,
    reason: ctx.reason,
    observations,
    items,
    payments: [{ id: ctx.paymentTypeId, value: analysis.totalCents / 100 }],
    stamp: { send: true },
    // 10.13: mailed exactly when stamped; the contact is the invoice's (see CREDIT_NOTE_CUSTOMER_HAS_CONTACT).
    mail: { send: mailSendFor(true, CREDIT_NOTE_CUSTOMER_HAS_CONTACT) },
  });
}

/**
 * §8.2 (decided by Jean 2026-09-22, pending the owner's confirmation): a
 * consultation reversed ENTIRELY before its invoice is emitted was a typing
 * error, not a sale — nothing is emitted, no invoice and no credit note.
 *
 * C-16 (`detectFullReversal`, Σ items == 0) only sees a reversal whose
 * negative lines sit INSIDE the ordinary invoice. After C-18(a) a NATIVE
 * Provet credit note's rows never reach `items`, so C-16 is blind to it —
 * measured 2026-09-22: consulta #10 (24.11 + NC −24.11) gave
 * `fullyReversed: false, hasCreditNote: true`, and the confirmation checkbox
 * would have emitted the gross 24.11. This closes that.
 *
 * Reversed = one valid credit note classified `full`, OR valid partial credit
 * notes whose sum reaches the invoice total. Invalid credit notes never count
 * (they are shown as invalid, never guessed into a reversal). Returns `null`
 * when it cannot decide: no ordinary invoice, or more than one (the C-12
 * ambiguity guard already owns that case).
 */
export function findFullReversal(
  consultationId: string,
  invoices: readonly ProvetInvoiceRaw[],
  rows: readonly ProvetInvoiceRowRaw[],
): { provetCreditNoteIds: string[] } | null {
  const ordinary = invoices.filter((i) => !i.credit_note && extractId(i.consultation) === consultationId);
  if (ordinary.length !== 1) return null;
  const originalInvoice = ordinary[0];
  const creditNotes = invoices.filter((i) => i.credit_note && extractId(i.original_consultation) === consultationId);
  if (creditNotes.length === 0) return null;

  const partialIds: string[] = [];
  let partialCents = 0;
  for (const creditNote of creditNotes) {
    const a = analyzeProvetCreditNote({ creditNote, creditNoteRows: rows, originalInvoice, originalRows: rows });
    if (a.kind === "full") return { provetCreditNoteIds: [a.provetCreditNoteId] };
    if (a.kind === "partial") {
      partialIds.push(a.provetCreditNoteId);
      partialCents += a.totalCents;
    }
  }
  // F-05 — no total, no full reversal: `analyzeProvetCreditNote` already refused every note of it.
  if (originalInvoice.total_with_vat === null) return null;
  const invoiceCents = toCents(originalInvoice.total_with_vat);
  return invoiceCents > 0 && partialCents >= invoiceCents ? { provetCreditNoteIds: partialIds } : null;
}
