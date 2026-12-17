import { z } from "zod";
import type { PoolClient } from "pg";
import { getPool, type Queryable } from "@/services/db";
import { INVOICE_COLUMNS, insertHistoryRow, markOriginalAnnulled, rowToEntry, type InvoiceRow } from "@/services/invoiceHistoryStore";
import { fetchInvoiceSource } from "@/services/invoiceReconciliation";
import { fetchCreditNoteDetail } from "@/services/creditNoteReconciliation";
import { SiigoApiError } from "@/services/siigoApi";
import type { SiigoAuthResult } from "@/services/siigoAuth";
import type { Deadline } from "@/services/httpTimeout";
import { siigoInvoiceResponseSchema } from "@/schemas/siigo";
import { parseRepairPaymentContext, repairedPaymentFields, type RepairPaymentContext } from "@/mappers/paymentMode";
import {
  buildAnnulmentHistory,
  buildPartialCreditNoteEntry,
  sanitizeEntryForStore,
  toInvoiceHistoryEntry,
  type InvoiceHistoryEntry,
} from "@/mappers/invoiceHistory";
import { recoveredStampRequested } from "@/mappers/recoveredStamp";
import { emissionModeForRecovery } from "@/services/recoveredStampMode";

/**
 * Task 4.7 — admin repair of a DIAN document that exists (its claim confirms
 * it) but has no `invoices` row (`docs/AUDIT_REPORT.md` §6.2-C). Covers the
 * `persisted: false` of 4.3/4.4 and the historical gaps of the browser's
 * fire-and-forget PUT.
 *
 * - Orphans = the read-only queries 3a–3c of `docs/sql/SQL_T4_verificacion.sql`:
 *   claim `emitted` without the invoice's row · claim `annulled` without the
 *   credit note's row (`invoice_id` = the credit note's id) · credit-note claim
 *   `resolved` without its row.
 * - The kind of document is deduced from OUR tables, never from the caller.
 *   Only those three confirmed states are repairable: `pending`/`unknown`/
 *   `annulling` carry no confirmed document (that is T6).
 * - Exactly one Siigo read per repair, and none when the row already exists.
 *   The document read must be the claim's (its id; for a credit note, the
 *   `invoice.id` it reverses), or nothing is written.
 * - The row is written with the 4.1/4.2 builders and `insertHistoryRow`
 *   (`DO NOTHING`), in a transaction that first re-locks the claim and checks
 *   it did not move since it was read (lock order claim → `invoices`, as in
 *   `invoiceHistoryStore`). No claim transition: the claim is already final.
 *
 * The partial credit note's `NC Provet #…` mark does not survive
 * `siigoCreditNoteResponseSchema` (it overwrites `observations`); the check is
 * by `invoice.id` alone, which §6.2-C allows. The row's text is rebuilt from
 * the claim's Provet id, exactly as the route writes it.
 */

export type { RepairPaymentContext } from "@/mappers/paymentMode";

export type OrphanKind = "invoice" | "annulment" | "partial_credit_note";

export interface HistoryOrphan {
  kind: OrphanKind;
  /** Siigo id of the document missing its row — what `POST` receives. */
  documentId: string;
  consultationId: string;
  resolvedAt: Date | null;
  /** Partial credit notes only. */
  provetCreditNoteId?: string;
}

interface OrphanRow {
  kind: OrphanKind;
  document_id: string;
  consultation_id: string;
  resolved_at: Date | string | null;
  provet_credit_note_id: string | null;
}

const asDate = (v: Date | string | null): Date | null => (v === null ? null : v instanceof Date ? v : new Date(v));

export interface ListOrphansOptions {
  /** At most this many, newest first (the reconciliation pass needs 2, not all of them). Omit for every orphan. */
  limit?: number;
  /**
   * Leave out documents with a `history.repair` the reconciliation pass marked
   * `detail.persistent` (a failure that repeats until someone looks) in this many
   * hours: the pass's backoff. Applied before the limit. Transient failures and
   * the admin repair route's own attempts never carry the mark.
   */
  skipPersistentFailuresWithinHours?: number;
}

/**
 * Queries 3a–3c of `docs/sql/SQL_T4_verificacion.sql`, in one round trip. The
 * backoff runs before the `LIMIT`, so skipped documents never take a slot.
 */
export async function listHistoryOrphans(options: ListOrphansOptions = {}): Promise<HistoryOrphan[]> {
  const result = await getPool().query<OrphanRow>(
    `SELECT kind, document_id, consultation_id, resolved_at, provet_credit_note_id FROM (
       SELECT 'invoice' AS kind, c.invoice_id AS document_id, c.consultation_id, c.resolved_at, NULL AS provet_credit_note_id
       FROM invoice_claims c
       WHERE c.status = 'emitted' AND c.invoice_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.invoice_id = c.invoice_id)
       UNION ALL
       SELECT 'annulment', c.invoice_id, c.consultation_id, c.resolved_at, NULL
       FROM invoice_claims c
       WHERE c.status = 'annulled' AND c.invoice_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.invoice_id = c.invoice_id)
       UNION ALL
       SELECT 'partial_credit_note', n.siigo_credit_note_id, n.original_consultation_id, n.resolved_at, n.provet_credit_note_id
       FROM credit_note_claims n
       WHERE n.status = 'resolved' AND n.siigo_credit_note_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.invoice_id = n.siigo_credit_note_id)
     ) o
     WHERE $1::int IS NULL OR NOT EXISTS (
       SELECT 1 FROM audit_events a
       WHERE a.document_id = o.document_id AND a.event = 'history.repair'
         AND a.outcome <> 'ok' AND (a.detail->>'persistent')::boolean
         AND a.occurred_at > now() - make_interval(hours => $1::int)
     )
     ORDER BY o.resolved_at DESC NULLS LAST, o.document_id
     LIMIT $2`,
    [options.skipPersistentFailuresWithinHours ?? null, options.limit ?? null],
  );
  return result.rows.map((row) => ({
    kind: row.kind,
    documentId: row.document_id,
    consultationId: row.consultation_id,
    resolvedAt: asDate(row.resolved_at),
    ...(row.provet_credit_note_id !== null ? { provetCreditNoteId: row.provet_credit_note_id } : {}),
  }));
}

export type RepairOutcome =
  | { outcome: "repaired"; kind: OrphanKind; entry: InvoiceHistoryEntry; annulledOriginal: InvoiceHistoryEntry | null }
  | { outcome: "already_present"; entry: InvoiceHistoryEntry }
  /** No claim of ours names this document. */
  | { outcome: "not_found" }
  /** The claim exists but does not confirm a document (T6), or two claims name it. */
  | { outcome: "not_repairable"; status: string }
  /** The document Siigo returned is not the one the claim describes. Nothing written. */
  | { outcome: "mismatch"; detail: string }
  /** The claim changed between the read and the write (an admin, a retry). Nothing written. */
  | { outcome: "claim_changed" };

export interface RepairDeps {
  /** Called only when a Siigo read is needed (never for `already_present`). */
  getSiigo: () => Promise<SiigoAuthResult>;
  deadline?: Deadline;
}

type Target =
  | { kind: "invoice" | "annulment"; documentId: string; consultationId: string; resolvedAt: Date | null }
  | {
      kind: "partial_credit_note";
      documentId: string;
      consultationId: string;
      resolvedAt: Date | null;
      provetCreditNoteId: string;
      siigoInvoiceId: string;
    };

async function readRow(client: Queryable, invoiceId: string, forUpdate = false): Promise<InvoiceHistoryEntry | undefined> {
  const result = await client.query<InvoiceRow>(
    `SELECT ${INVOICE_COLUMNS} FROM invoices WHERE invoice_id = $1${forUpdate ? " FOR UPDATE" : ""}`,
    [invoiceId],
  );
  return result.rows[0] ? rowToEntry(result.rows[0]) : undefined;
}

/** Which claim confirms `documentId`, from our own tables. */
async function resolveTarget(documentId: string): Promise<Target | Exclude<RepairOutcome, { outcome: "repaired" | "already_present" }>> {
  const pool = getPool();
  const [invoiceClaims, cnClaims] = await Promise.all([
    pool.query<{ consultation_id: string; status: string; resolved_at: Date | string | null }>(
      "SELECT consultation_id, status, resolved_at FROM invoice_claims WHERE invoice_id = $1",
      [documentId],
    ),
    pool.query<{
      provet_credit_note_id: string;
      original_consultation_id: string;
      siigo_invoice_id: string;
      status: string;
      resolved_at: Date | string | null;
    }>(
      "SELECT provet_credit_note_id, original_consultation_id, siigo_invoice_id, status, resolved_at FROM credit_note_claims WHERE siigo_credit_note_id = $1",
      [documentId],
    ),
  ]);
  const total = invoiceClaims.rows.length + cnClaims.rows.length;
  if (total === 0) return { outcome: "not_found" };
  if (total > 1) return { outcome: "not_repairable", status: "ambiguous" };

  const claim = invoiceClaims.rows[0];
  if (claim) {
    const base = { documentId, consultationId: claim.consultation_id, resolvedAt: asDate(claim.resolved_at) };
    if (claim.status === "emitted") return { kind: "invoice", ...base };
    if (claim.status === "annulled") return { kind: "annulment", ...base };
    return { outcome: "not_repairable", status: claim.status };
  }
  const cn = cnClaims.rows[0];
  if (cn.status !== "resolved") return { outcome: "not_repairable", status: cn.status };
  return {
    kind: "partial_credit_note",
    documentId,
    consultationId: cn.original_consultation_id,
    resolvedAt: asDate(cn.resolved_at),
    provetCreditNoteId: cn.provet_credit_note_id,
    siigoInvoiceId: cn.siigo_invoice_id,
  };
}

/**
 * Same reading as `POST /api/invoices` (task 4.3) for `payments`: its failure throws.
 * P4/A2 T3 adds what the payment mode needs (`parseRepairPaymentContext`); a failed
 * `siigo_catalog` read only makes the mode unknown (NULL), never blocks the repair.
 * Unparseable parts are logged and come out empty/`null`.
 */
export async function readPaymentMappings(): Promise<RepairPaymentContext> {
  const [mapping, catalog] = await Promise.all([
    getPool().query<{ payments: unknown; credit_payment_type_id: unknown }>("SELECT payments, credit_payment_type_id FROM catalog_mapping WHERE id = 1"),
    getPool()
      .query<{ payment_types: unknown }>("SELECT payment_types FROM siigo_catalog WHERE id = 1")
      .catch((err: unknown) => (console.error("[history-repair] no se pudo leer siigo_catalog; el modo de pago queda desconocido.", err), null)),
  ]);
  const { context, invalid } = parseRepairPaymentContext(mapping.rows[0], catalog?.rows[0]);
  if (invalid.length) console.error(`[history-repair] ilegible: ${invalid.join(", ")}; la fila reparada puede quedar sin método o modo de pago.`);
  return context;
}

/**
 * §6.2-C — the payment id of a stamped invoice, by the DOCUMENTED shape of
 * `GET /v1/invoices/{id}` (`payments[0].id`, §3.1), with a minimal schema: the
 * shape is still unmeasured (12.1), so a body that does not parse yields `""`
 * and the row is written anyway (§6.4).
 */
const invoicePaymentsSchema = z.object({ payments: z.array(z.object({ id: z.number().int().positive() }).passthrough()).min(1) }).passthrough();

/** What a verified Siigo read contributes to the row. */
type Prepared =
  | { kind: "invoice"; entry: InvoiceHistoryEntry }
  | { kind: "annulment"; originalInvoiceId: string; response: { id: string; cufe: string; status: string; name?: string; number?: number } }
  | { kind: "partial_credit_note"; response: { id: string; cufe: string; status: string; name?: string; number?: number } };

/**
 * Task 6.7 — the `invoices` row of a stamped invoice, built from ONE Siigo
 * read (`GET /v1/invoices/{id}`), as the repair builds it: no payload, no
 * snapshot (§6.4), payment method from `payments[0].id` when readable. Shared
 * with the orphan-claim reconciler, which closes a `pending`/`unknown` claim
 * on a document found by its marker (and passes `paymentContext`, read once
 * per pass). `mismatch` = Siigo answered with another document; database and
 * Siigo failures throw.
 */
export async function prepareInvoiceRowFromSiigo(
  documentId: string,
  consultationId: string,
  emittedAt: Date,
  deps: RepairDeps,
  paymentContext?: RepairPaymentContext,
): Promise<{ entry: InvoiceHistoryEntry } | { outcome: "mismatch"; detail: string }> {
  // Before Siigo: without the database there is nothing to write either.
  const context = paymentContext ?? (await readPaymentMappings());
  const { accessToken, partnerId } = await deps.getSiigo();
  const body = await fetchInvoiceSource(documentId, accessToken, partnerId, deps.deadline);
  const parsed = siigoInvoiceResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new SiigoApiError("invalid_payload", "La factura leída en Siigo no tiene el formato esperado.");
  }
  if (parsed.data.id !== documentId) {
    return { outcome: "mismatch", detail: `Siigo devolvió la factura ${parsed.data.id} al pedir ${documentId}.` };
  }
  const payments = invoicePaymentsSchema.safeParse(body);
  // P4/A2 T3 (plan §4) — the mode is derived from Siigo's payments; unknown stays NULL (T4 blocks its credit note).
  const { paymentMode, paymentMethod } = repairedPaymentFields(payments.success ? payments.data.payments : null, context);
  if (!paymentMethod) {
    console.error(`[history-repair] la factura ${documentId} queda sin método de pago (pago sin leer o sin etiqueta en catalog_mapping).`);
  }
  // §6.4: `formSnapshot`/`patientName` cannot be rebuilt (decision of Jean, §6.5-1).
  const entry = toInvoiceHistoryEntry(parsed.data, consultationId, emittedAt, paymentMethod);
  // 2026-12-17 — so the DIAN pass re-reads a recovered Draft (`recoveredStamp.ts`); unknown stays NULL.
  const stamped = parsed.data.stamp != null;
  const stampRequested = recoveredStampRequested(stamped, stamped ? null : await emissionModeForRecovery(documentId));
  return { entry: { ...entry, ...(paymentMode ? { paymentMode } : {}), ...(stampRequested === undefined ? {} : { stampRequested }) } };
}

async function readFromSiigo(target: Target, deps: RepairDeps): Promise<Prepared | { outcome: "mismatch"; detail: string }> {
  if (target.kind === "invoice") {
    const prepared = await prepareInvoiceRowFromSiigo(target.documentId, target.consultationId, target.resolvedAt ?? new Date(), deps);
    return "entry" in prepared ? { kind: "invoice", entry: prepared.entry } : prepared;
  }

  const { accessToken, partnerId } = await deps.getSiigo();
  const response = await fetchCreditNoteDetail(target.documentId, accessToken, partnerId, deps.deadline);
  if (response.id !== target.documentId) {
    return { outcome: "mismatch", detail: `Siigo devolvió la nota crédito ${response.id} al pedir ${target.documentId}.` };
  }
  const reversed = response.invoice?.id;
  if (!reversed) {
    return { outcome: "mismatch", detail: `La nota crédito ${target.documentId} no indica qué factura anula (falta invoice.id).` };
  }
  const flat = { id: response.id, cufe: response.cufe, status: response.status, name: response.name, number: response.number };
  if (target.kind === "partial_credit_note") {
    if (reversed !== target.siigoInvoiceId) {
      return {
        outcome: "mismatch",
        detail: `La nota crédito ${target.documentId} es sobre la factura ${reversed}, no sobre ${target.siigoInvoiceId} (la del claim).`,
      };
    }
    return { kind: "partial_credit_note", response: flat };
  }
  return { kind: "annulment", originalInvoiceId: reversed, response: flat };
}

/**
 * Re-lock the claim and check it is still the one that was read; `null` =
 * it moved. Task 8.11 — returns the locked claim's `attempt_by`: whoever asked
 * for the document (the system only confirms it). An `emitted` claim names the
 * emitter, or `null` once an annulment was released (`releaseAnnulmentClaim`,
 * `releaseAnnulmentIfProven`); an `annulled` one names the annulment's owner.
 */
async function claimStillConfirms(client: PoolClient, target: Target): Promise<{ attemptBy: string | null } | null> {
  if (target.kind === "partial_credit_note") {
    const locked = await client.query<{ status: string; siigo_credit_note_id: string | null; attempt_by: string | null }>(
      "SELECT status, siigo_credit_note_id, attempt_by FROM credit_note_claims WHERE provet_credit_note_id = $1 FOR UPDATE",
      [target.provetCreditNoteId],
    );
    const row = locked.rows[0];
    return row?.status === "resolved" && row.siigo_credit_note_id === target.documentId ? { attemptBy: row.attempt_by ?? null } : null;
  }
  const locked = await client.query<{ status: string; invoice_id: string | null; attempt_by: string | null }>(
    "SELECT status, invoice_id, attempt_by FROM invoice_claims WHERE consultation_id = $1 FOR UPDATE",
    [target.consultationId],
  );
  const row = locked.rows[0];
  const confirms = row?.status === (target.kind === "invoice" ? "emitted" : "annulled") && row.invoice_id === target.documentId;
  return confirms ? { attemptBy: row.attempt_by ?? null } : null;
}

class Abort extends Error {
  constructor(readonly result: RepairOutcome) {
    super(result.outcome);
  }
}

async function writeRow(target: Target, prepared: Prepared): Promise<RepairOutcome> {
  const emittedAt = target.resolvedAt ?? new Date();
  const client = await getPool().connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const claim = await claimStillConfirms(client, target);
    if (!claim) throw new Abort({ outcome: "claim_changed" });

    let entry: InvoiceHistoryEntry;
    let annulledOriginal: InvoiceHistoryEntry | null = null;
    let annulOriginal: { invoiceId: string; observations: string | null } | null = null;
    if (prepared.kind === "invoice") {
      entry = prepared.entry;
    } else if (prepared.kind === "partial_credit_note" && target.kind === "partial_credit_note") {
      const original = await readRow(client, target.siigoInvoiceId);
      entry = buildPartialCreditNoteEntry(
        prepared.response,
        { consultationId: target.consultationId, provetCreditNoteId: target.provetCreditNoteId, siigoInvoiceId: target.siigoInvoiceId },
        original,
        emittedAt,
      );
    } else if (prepared.kind === "annulment") {
      // The claim no longer holds the original's id (`markClaimAnnulled`
      // overwrote it), so the id Siigo reports is checked against everything
      // we do hold: another consultation's claim on it refutes it.
      const foreign = await client.query(
        `SELECT 1 FROM invoice_claims WHERE invoice_id = $1 AND consultation_id <> $2
         UNION ALL
         SELECT 1 FROM credit_note_claims WHERE siigo_invoice_id = $1 AND original_consultation_id <> $2`,
        [prepared.originalInvoiceId, target.consultationId],
      );
      if (foreign.rowCount) {
        throw new Abort({
          outcome: "mismatch",
          detail: `La nota crédito ${target.documentId} anula la factura ${prepared.originalInvoiceId}, que está registrada para otra consulta, no para ${target.consultationId} (la del claim).`,
        });
      }
      const original = await readRow(client, prepared.originalInvoiceId, true);
      if (original && original.consultationId !== target.consultationId) {
        throw new Abort({
          outcome: "mismatch",
          detail: `La nota crédito ${target.documentId} anula la factura ${prepared.originalInvoiceId}, que en el historial es de la consulta ${original.consultationId}, no de ${target.consultationId} (la del claim).`,
        });
      }
      const built = buildAnnulmentHistory(
        { consultationId: target.consultationId, invoiceId: prepared.originalInvoiceId },
        original,
        prepared.response,
        emittedAt,
      );
      entry = built.creditNoteEntry;
      if (built.annulledOriginal) {
        annulledOriginal = built.annulledOriginal;
        annulOriginal = { invoiceId: prepared.originalInvoiceId, observations: built.annulledOriginal.observations ?? null };
      }
    } else {
      throw new Error(`Combinación de reparación imposible: ${target.kind}/${prepared.kind}`);
    }

    const written = await insertHistoryRow(client, entry, claim.attemptBy);
    if (!written.inserted) {
      // Written by someone else since the first check (the route, another repair).
      await client.query("ROLLBACK");
      return { outcome: "already_present", entry: written.entry };
    }
    let originalChanged = false;
    if (annulOriginal) {
      // Same rule and statement as `recordAnnulment` (rule of `buildAnnulmentHistory`).
      originalChanged = await markOriginalAnnulled(client, annulOriginal.invoiceId, annulOriginal.observations, claim.attemptBy);
    }
    await client.query("COMMIT");
    return {
      outcome: "repaired",
      kind: target.kind,
      entry: written.entry,
      annulledOriginal: originalChanged && annulledOriginal ? (sanitizeEntryForStore(annulledOriginal) ?? annulledOriginal) : null,
    };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    if (err instanceof Abort) return err.result;
    throw err;
  } finally {
    client.release(broken || undefined);
  }
}

/**
 * `POST /api/invoice-history/repair { documentId }`. Database and Siigo
 * failures throw (the route maps them); every other answer is an outcome.
 */
export async function repairHistoryOrphan(documentId: string, deps: RepairDeps): Promise<RepairOutcome> {
  const existing = await readRow(getPool(), documentId);
  if (existing) return { outcome: "already_present", entry: sanitizeEntryForStore(existing) ?? existing };

  const target = await resolveTarget(documentId);
  if ("outcome" in target) return target;

  const prepared = await readFromSiigo(target, deps);
  if ("outcome" in prepared) return prepared;
  return writeRow(target, prepared);
}
