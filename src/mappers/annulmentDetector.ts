import type { ProvetInvoiceRaw } from "@/schemas/provetApi";
import { extractId } from "@/mappers/provetToQueue";

/**
 * H-14 — read-only detector for a Provet-side annulment (credit note) that
 * has NOT yet been mirrored in Siigo/DIAN.
 *
 * Specified in `docs/PROJECT_STATE.md` (H-14 row) and `docs/apis/EVIDENCIA_APIS.md §2.8(a)`:
 * a Provet credit note carries `consultation: null` and links back to the
 * consultation it reverses via `original_consultation` — the same one-hop
 * join already established and reused by `hasRealCreditNote`
 * (`consultationInvoiceTotal.ts`) and `provetToQueue.ts`. No new join is
 * invented here.
 *
 * `credit_note__is` is a documented Provet filter
 * (`docs/apis/API_PROVET_CLOUD_GUIAS.md` §… / `docs/apis/EVIDENCIA_APIS.md §2.9`), so the fetch
 * side (`fetchCreditNotesInProvet`, `provetApi.ts`) asks Provet directly for
 * credit notes instead of fetching every invoice and filtering client-side.
 *
 * Deliberately narrow, per the design confirmed with Jean:
 * - **Detector only, never an emitter.** This module produces a read-only
 *   list; nothing here writes to Provet, Siigo, or `invoices`.
 * - **A candidate is only real work if the app doesn't already know about
 *   it.** A consultation whose *local* invoice is already `"Annulled"` means
 *   someone already ran the credit-note flow for it (`POST
 *   /api/credit-notes`, which does update `invoices.status` — see
 *   `creditNoteReconciliation.ts`) or marked it annulled by hand. Surfacing
 *   it again would be noise, not a finding — Jean's explicit correction to
 *   the first draft of this design.
 * - **No local invoice at all is not a finding either.** If the consultation
 *   was never billed through this app, there is nothing here to reconcile —
 *   Provet's own record is whatever it is, independent of this integration.
 */

/** The minimal local invoice fact this detector needs — never the full row. */
export interface LocalInvoiceStatusLookup {
  consultationId: string;
  invoiceId: string;
  status: string;
}

export interface AnnulmentCandidate {
  consultationId: string;
  /** Our own Siigo invoice id for that consultation, still not annulled locally. */
  localInvoiceId: string;
  /** The Provet credit note's own id — for cross-checking in Provet Cloud. */
  provetCreditNoteId: string;
  /**
   * The credit note's own `modified` timestamp as Provet reports it, verbatim
   * (no parsing/timezone conversion — same non-normalization already applied
   * to `consultation.modified` elsewhere in this codebase). `null` when
   * Provet omitted it, which must not hide the row.
   */
  detectedAt: string | null;
}

/**
 * Pure join: Provet credit notes × local invoice status → candidates that
 * still need a human to reconcile Siigo.
 *
 * More than one local invoice for the same consultation, or more than one
 * Provet credit note for the same consultation, is not collapsed or
 * "last one wins" — every unresolved local invoice for a matched consultation
 * is reported. Deciding which is authoritative is the same fiscal-ambiguity
 * call this project already refuses to make automatically elsewhere
 * (`AmbiguousConsultationInvoiceError`, `consultationInvoiceTotal.ts`).
 */
export function detectUnreconciledAnnulments(
  creditNotes: readonly ProvetInvoiceRaw[],
  localInvoices: readonly LocalInvoiceStatusLookup[],
  /**
   * C-19 — Provet credit-note ids that already have a `credit_note_claims`
   * row (partial credit note emitted or in flight). Not an unreconciled
   * annulment: a partial never marks the local invoice `Annulled`, so without
   * this it would stay listed forever and invite a full Anular on top of it.
   */
  handledByPartialFlow: ReadonlySet<string> = new Set(),
): AnnulmentCandidate[] {
  const localByConsultation = new Map<string, LocalInvoiceStatusLookup[]>();
  for (const inv of localInvoices) {
    const list = localByConsultation.get(inv.consultationId) ?? [];
    list.push(inv);
    localByConsultation.set(inv.consultationId, list);
  }

  const candidates: AnnulmentCandidate[] = [];
  for (const cn of creditNotes) {
    if (!cn.credit_note) continue;
    const consultationId = extractId(cn.original_consultation);
    if (!consultationId) continue;
    const provetCreditNoteId = extractId(cn.url) ?? cn.id;
    if (!provetCreditNoteId) continue;
    if (handledByPartialFlow.has(provetCreditNoteId)) continue;

    const locals = localByConsultation.get(consultationId) ?? [];
    for (const local of locals) {
      if (local.status === "Annulled") continue;
      candidates.push({
        consultationId,
        localInvoiceId: local.invoiceId,
        provetCreditNoteId,
        detectedAt: readModified(cn),
      });
    }
  }
  return candidates;
}

/**
 * `provetInvoiceRawSchema` doesn't declare `modified` (unlike
 * `provetConsultationRawSchema`) — the filter param `modified__gte` is
 * documented for `/invoice/`, but the response field itself has not been
 * separately observed on this resource. Read defensively via `.passthrough()`
 * rather than widen the schema on an inference; a missing/non-string value
 * degrades to `null` (shown as "fecha desconocida" by the admin panel),
 * never a thrown error or a fabricated date.
 */
function readModified(raw: ProvetInvoiceRaw): string | null {
  const value = (raw as unknown as Record<string, unknown>).modified;
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}
