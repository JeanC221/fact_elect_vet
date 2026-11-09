import type { ProvetConsultationRaw, ProvetInvoiceRaw } from "@/schemas/provetApi";
import type { InvoiceClaim } from "@/services/invoiceClaims";
import { extractId } from "@/mappers/provetToQueue";
import { hasRealCreditNote } from "@/mappers/consultationInvoiceTotal";

/**
 * Task 2.18 — pure classification behind GET /api/stale-pending: which
 * consultations of the range BEFORE the sync window still have no DIAN
 * document. A false negative here hides a consultation without a DIAN
 * document, so every doubt resolves towards SHOWING the row.
 *
 * The DIAN side is `invoice_claims`, the only record this app writes before
 * talking to Siigo:
 *  - `emitted` → a DIAN document exists → not stale (the ONLY status hidden);
 *  - `annulled` or no claim → no live DIAN document → stale. `annulled` is
 *    billable again (`acquireInvoiceClaim`), so it is shown, tagged;
 *  - anything else → «open claim» section. `unknown` may or may not exist at
 *    Siigo; a `pending`/`annulling` claim on a consultation this old is an
 *    orphan of a lambda that died mid-flight (`invoiceClaims.ts`); an
 *    unrecognized status is never read as "never claimed".
 *
 * Deviation from the task text («sin factura ordinaria en Provet»): a Provet
 * invoice is NOT evidence of a DIAN document — this app never writes to Provet,
 * and a Provet invoice is exactly what the queue emits FROM. Excluding those
 * consultations would hide the main case (billed in Provet, never stamped at
 * the DIAN). The Provet invoice is reported per row instead.
 */

export interface StaleProvetInvoice {
  id: string;
  number: string | null;
  /** F-05 — `null` when Provet sent no `total_with_vat` (never the VAT-exclusive `total`). */
  total: number | null;
}

export interface StalePendingRow {
  consultationId: string;
  created: string;
  modified: string;
  finished: boolean;
  provetInvoice: StaleProvetInvoice | null;
  /** More than one ordinary Provet invoice: emission refuses it as ambiguous. */
  multipleProvetInvoices: boolean;
  /** A Provet credit note reverses it (C-18): may be nothing left to bill. */
  hasCreditNote: boolean;
  /** `annulled` = a previous DIAN invoice was voided; null = never claimed. */
  claimStatus: "annulled" | null;
}

export interface StaleOpenClaimRow extends Omit<StalePendingRow, "claimStatus"> {
  claimStatus: string;
  claimedAt: string;
  lastError: string | null;
}

export interface StalePendingResult {
  stale: StalePendingRow[];
  openClaims: StaleOpenClaimRow[];
}

const time = (iso: string) => Date.parse(iso);

/**
 * The range proper: modified at or before `to` (the queue's own boundary;
 * the read has no `modified__lte`, see `fetchConsultationsModifiedSince`),
 * deduped by id (a row repeated across pages). An unparseable `modified` is
 * KEPT: dropping it could hide a stale consultation; keeping it at worst
 * repeats one the queue also shows. Runs BEFORE any child read.
 */
export function staleConsultationsInRange(
  consultations: ProvetConsultationRaw[],
  to: Date,
): ProvetConsultationRaw[] {
  const seen = new Set<string>();
  return consultations.filter((c) => {
    const modified = time(c.modified);
    if (Number.isFinite(modified) && modified > to.getTime()) return false;
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });
}

function ordinaryInvoicesByConsultation(invoices: ProvetInvoiceRaw[]): Map<string, ProvetInvoiceRaw[]> {
  const byConsultation = new Map<string, ProvetInvoiceRaw[]>();
  for (const inv of invoices) {
    if (inv.credit_note) continue; // C-1: a credit note is not the consultation's invoice
    const cid = extractId(inv.consultation);
    if (cid) byConsultation.set(cid, [...(byConsultation.get(cid) ?? []), inv]);
  }
  return byConsultation;
}

/** `consultations` must already be `staleConsultationsInRange`'s output. */
export function classifyStalePending(
  consultations: ProvetConsultationRaw[],
  invoices: ProvetInvoiceRaw[],
  creditNotes: ProvetInvoiceRaw[],
  claims: InvoiceClaim[],
): StalePendingResult {
  const invoicesOf = ordinaryInvoicesByConsultation(invoices);
  const claimOf = new Map(claims.map((c) => [c.consultationId, c] as const));
  // `hasRealCreditNote` called per credit note, not copied (same as
  // `fetchQueueInvoices`): O(n) instead of scanning every note per row.
  const reversed = new Set(
    creditNotes.flatMap((inv) => {
      const cid = extractId(inv.original_consultation);
      return cid && hasRealCreditNote(cid, [inv]) ? [cid] : [];
    }),
  );
  const stale: StalePendingRow[] = [];
  const openClaims: StaleOpenClaimRow[] = [];
  for (const con of consultations) {
    const claim = claimOf.get(con.id);
    if (claim?.status === "emitted") continue;
    const own = invoicesOf.get(con.id) ?? [];
    const inv = own[own.length - 1]; // same pick as the queue (`invoiceByConsultation`)
    const base = {
      consultationId: con.id,
      created: con.created,
      modified: con.modified,
      finished: Boolean(con.finished),
      provetInvoice: inv
        ? { id: inv.id, number: inv.invoice_number ?? null, total: inv.total_with_vat }
        : null,
      multipleProvetInvoices: own.length > 1,
      hasCreditNote: reversed.has(con.id),
    };
    if (claim && claim.status !== "annulled") {
      openClaims.push({
        ...base,
        claimStatus: claim.status,
        claimedAt: claim.claimedAt.toISOString(),
        lastError: claim.lastError,
      });
    } else {
      stale.push({ ...base, claimStatus: claim ? "annulled" : null });
    }
  }
  // Oldest first; an unparseable `created` sorts last instead of breaking the order.
  const key = (r: { created: string }) => (Number.isFinite(time(r.created)) ? time(r.created) : Infinity);
  const byCreated = (a: { created: string }, b: { created: string }) => key(a) - key(b) || 0;
  return { stale: stale.sort(byCreated), openClaims: openClaims.sort(byCreated) };
}
