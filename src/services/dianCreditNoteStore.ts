import type { PoolClient } from "pg";
import { getPool } from "@/services/db";
import { writeStampRead, type DianLease } from "@/services/dianStatusStore";
import { markAnnulmentUnconfirmed, markClaimAnnulled } from "@/services/invoiceClaims";
import { markLateRejectedCreditNoteClaim, resolveLateAcceptedCreditNoteClaim } from "@/services/creditNoteClaims";
import { markOriginalAnnulled } from "@/services/invoiceHistoryStore";
import { annulledOriginalObservations } from "@/mappers/invoiceHistory";
import { decideDianTransition, type CreditNoteReadCode, type DianDecision, type DianStampRead } from "@/mappers/dianStatus";

/**
 * Task 11.9 — a credit note's DIAN read (`docs/AUDIT_REPORT.md` §10.2-E), in ONE
 * transaction with the claim it settles. Lock order as everywhere: claims
 * first, then `invoices`.
 *   - Full (`credit_note`) `Accepted`: the original → `Annulled` (the DIAN
 *     voided it, whatever the claim says) and the `annulling` claim whose
 *     reason (§H 4.9) names this credit note → `annulled`, as `recordAnnulment`
 *     does for one accepted in the POST. `Rejected`: the claim stays
 *     `annulling`, its reason now says rejected.
 *   - Partial `Accepted`: its `rejected`/`unknown` claim → `resolved` only if it
 *     fits the cap (`resolveLateAcceptedCreditNoteClaim`); otherwise nothing is
 *     written. `Rejected`: an `unknown` claim → `rejected` (4.10's close).
 * A claim missing or in another state → the row only + `claim_unchanged`, an
 * anomaly for the audit. Anything else (`Draft`, unknown) is the row's raw status.
 */

export interface CreditNoteReadResult {
  code: DianDecision["code"] | "row_changed" | CreditNoteReadCode;
  /** The row's transition, when one was written. */
  write: "accepted" | "rejected" | null;
  /** Written but needs a person (claim not closed), or not written because of the cap. */
  anomaly: boolean;
}

type CreditNoteLease = Pick<DianLease, "invoiceId" | "kind" | "targetInvoiceId" | "status">;

export async function applyCreditNoteStampRead(lease: CreditNoteLease, stamp: DianStampRead): Promise<CreditNoteReadResult> {
  if (lease.kind === "invoice") throw new RangeError(`applyCreditNoteStampRead: ${lease.invoiceId} es una factura`);
  const client = await getPool().connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await inTransaction(client, lease, stamp);
    await client.query(result.commit ? "COMMIT" : "ROLLBACK");
    return result.read;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // The connection may still hold an open transaction: destroy it.
      broken = true;
    }
    throw err;
  } finally {
    client.release(broken || undefined);
  }
}

async function inTransaction(
  client: PoolClient,
  lease: CreditNoteLease,
  stamp: DianStampRead,
): Promise<{ commit: boolean; read: CreditNoteReadResult }> {
  const { invoiceId: noteId, kind, targetInvoiceId } = lease;
  // Claims are locked before the row, and only for a read that transitions it.
  const { write } = decideDianTransition({ current: lease.status, kind, stamp });
  const annulling = kind === "credit_note" && write !== null ? await lockAnnulmentClaim(client, noteId, targetInvoiceId) : null;
  const partial = kind === "partial_credit_note" && write === "accepted" ? await resolveLateAcceptedCreditNoteClaim(client, noteId) : null;
  if (partial === "cap_exceeded" || partial === "cap_unproven") return { commit: false, read: { code: partial, write: null, anomaly: true } };
  if (kind === "partial_credit_note" && write === "rejected") await markLateRejectedCreditNoteClaim(client, noteId);

  const { decision, outcome } = await writeStampRead(client, { documentId: noteId, kind, previous: lease.status }, stamp);
  if (outcome === "row_changed") return { commit: false, read: { code: "row_changed", write: null, anomaly: false } };
  const written = { commit: true, read: { code: decision.code, write: decision.write, anomaly: "anomaly" in decision } };
  const claimUnchanged = { commit: true, read: { code: "claim_unchanged" as const, write: "accepted" as const, anomaly: true } };
  if (outcome === "rejected" && annulling !== null && targetInvoiceId !== null) {
    await markAnnulmentUnconfirmed(annulling, noteId, targetInvoiceId, "Rejected", client);
  }
  if (outcome !== "accepted") return written;
  if (kind === "partial_credit_note") return partial === "resolved" ? written : claimUnchanged;
  if (targetInvoiceId === null) return claimUnchanged;
  await markOriginalAnnulled(client, targetInvoiceId, annulledOriginalObservations(noteId), await creditNoteEmitter(client, noteId));
  return annulling !== null && (await markClaimAnnulled(annulling, noteId, client)) ? written : claimUnchanged;
}

/**
 * Task 8.9 — whoever asked for the credit note (its row's `emitted_by`) is who
 * annulled the original, even when the DIAN accepts it later; `null` if unknown.
 */
async function creditNoteEmitter(client: PoolClient, noteId: string): Promise<string | null> {
  const row = await client.query<{ emitted_by: string | null }>("SELECT emitted_by FROM invoices WHERE invoice_id = $1", [noteId]);
  return row.rows[0]?.emitted_by ?? null;
}

/**
 * The consultation whose claim on `invoiceId` is `annulling` with a reason
 * (§H 4.9) that names this credit note, locked; null when the claim is
 * missing, ambiguous, in another state, or about another credit note (an
 * `annulling` claim without a reason is an attempt still in flight: T6's).
 */
async function lockAnnulmentClaim(client: PoolClient, creditNoteId: string, invoiceId: string | null): Promise<string | null> {
  if (invoiceId === null) return null;
  const locked = await client.query<{ consultation_id: string; status: string; last_error: string | null }>(
    "SELECT consultation_id, status, last_error FROM invoice_claims WHERE invoice_id = $1 FOR UPDATE",
    [invoiceId],
  );
  if (locked.rowCount !== 1) return null;
  const claim = locked.rows[0];
  return claim.status === "annulling" && (claim.last_error ?? "").includes(creditNoteId) ? claim.consultation_id : null;
}
