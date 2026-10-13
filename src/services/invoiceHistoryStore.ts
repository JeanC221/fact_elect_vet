import type { PoolClient } from "pg";
import { getPool, type Queryable } from "@/services/db";
import { closeAnnulmentClaim, markClaimEmitted } from "@/services/invoiceClaims";
import { closeCreditNoteClaim } from "@/services/creditNoteClaims";
import type { SiigoInvoicePayload, SiigoInvoiceResponse } from "@/schemas/siigo";
import {
  buildAnnulmentHistory,
  buildEmissionEntry,
  buildPartialCreditNoteEntry,
  sanitizeEntryForStore,
  type AnnulmentResponse,
  type HistorySnapshot,
  type InvoiceHistoryEntry,
  type PartialCreditNoteResponse,
} from "@/mappers/invoiceHistory";

/**
 * Task 4.2 — the server writes the `invoices` row of every DIAN document it
 * creates, in ONE transaction with the claim transition that confirms it
 * (`docs/AUDIT_REPORT.md` §6.2-A/D).
 *
 * Every `record*` runs AFTER Siigo already returned a document, so none of them
 * ever throws: a database failure must never be reported as a failure of a
 * document that exists (D3).
 *   1. Transaction: claim transition + `INSERT … ON CONFLICT DO NOTHING` (+ the
 *      original's `Annulled` in a full annulment) → `persisted: true`.
 *   2. Any failure → ROLLBACK, then fallback = the claim transition alone,
 *      outside the transaction, so the claim reaches the state that protects
 *      the document (`emitted` is not releasable by an admin). The row is then
 *      missing and the document shows up as an orphan for the admin repair.
 *   3. Fallback failed too (database down) → the claim stays where it was
 *      (`pending`/`annulling`, which also blocks); logged. `persisted: false`.
 * A COMMIT that fails may have committed anyway (connection lost after the
 * server applied it): `persisted: false` is then a false negative, and the
 * repair answers `already_present`. Never the other way around.
 *
 * Lock order: claim row first, then `invoices` — the same in all three, so two
 * of these transactions never wait on each other in a cycle. (Until task 4.6
 * the browser's multi-row PUT can still deadlock with an annulment; Postgres
 * aborts one side and, here, that is just `persisted: false`.)
 */

export interface HistoryWriteResult {
  /** The row (and the claim transition) committed together. */
  persisted: boolean;
  /**
   * The row as stored — the pre-existing one if `invoice_id` already had a row —
   * or, with `persisted: false`, as it would have been. Sanitized (D4) unless a
   * REQUIRED field is invalid (e.g. a blank Siigo id): then it is returned as
   * built, never `null`.
   */
  entry: InvoiceHistoryEntry;
}

export interface AnnulmentWriteResult extends HistoryWriteResult {
  /** The original invoice's row after the annulment, or null if it was not changed (no row, NC not `Accepted` — task 11.9a, already `Annulled`, rolled back). */
  annulledOriginal: InvoiceHistoryEntry | null;
}

/** Columns of `invoices`, in the order `rowToEntry` expects. */
export const INVOICE_COLUMNS =
  "invoice_id, invoice_number, cufe, status, consultation_id, payment_method, observations, emitted_at, patient_name, form_snapshot, created_at, " +
  "stamp_requested, document_kind, target_invoice_id, dian_status_raw, dian_checked_at, dian_errors, dian_status_changed_at";

export interface InvoiceRow {
  invoice_id: string;
  invoice_number: string | null;
  cufe: string;
  status: string;
  consultation_id: string;
  payment_method: string;
  observations: string | null;
  emitted_at: Date;
  patient_name: string | null;
  form_snapshot: unknown;
  created_at: Date;
  /** T11 columns (task 11.6): NULL on rows written before them. */
  stamp_requested: boolean | null;
  document_kind: string | null;
  target_invoice_id: string | null;
  dian_status_raw: string | null;
  dian_checked_at: Date | null;
  dian_errors: string | null;
  /** Task 11.13 — absent in rows read by callers that predate it (mocks). */
  dian_status_changed_at?: Date | null;
  /** T8 (8.14): only the history listing selects these (`HISTORY_ACTOR_NAMES_SQL`). */
  emitted_by_name?: string | null;
  annulled_by_name?: string | null;
}

/** T8 (8.14): `display_name` of the people behind a row, by subquery (no join: `staff_users` shares column names with `invoices`). */
export const HISTORY_ACTOR_NAMES_SQL =
  "(SELECT s.display_name FROM staff_users s WHERE s.id = invoices.emitted_by) AS emitted_by_name, " +
  "(SELECT s.display_name FROM staff_users s WHERE s.id = invoices.annulled_by) AS annulled_by_name";

export function rowToEntry(row: InvoiceRow): InvoiceHistoryEntry {
  return {
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number ?? undefined,
    cufe: row.cufe,
    status: row.status as InvoiceHistoryEntry["status"],
    consultationId: row.consultation_id,
    paymentMethod: row.payment_method,
    observations: row.observations ?? undefined,
    emittedAt: row.emitted_at,
    patientName: row.patient_name ?? undefined,
    formSnapshot: (row.form_snapshot ?? undefined) as InvoiceHistoryEntry["formSnapshot"],
    stampRequested: row.stamp_requested ?? undefined,
    documentKind: (row.document_kind ?? undefined) as InvoiceHistoryEntry["documentKind"],
    // Blank (never written by the app; a hand edit) → absent, so one row cannot fail the whole history read.
    targetInvoiceId: row.target_invoice_id?.trim() ? row.target_invoice_id : undefined,
    dianStatusRaw: row.dian_status_raw ?? undefined,
    dianCheckedAt: row.dian_checked_at ?? undefined,
    dianErrors: row.dian_errors ?? undefined,
    dianStatusChangedAt: row.dian_status_changed_at ?? undefined,
    emittedByName: row.emitted_by_name?.trim() ? row.emitted_by_name : undefined,
    annulledByName: row.annulled_by_name?.trim() ? row.annulled_by_name : undefined,
  };
}

/** A row that fails a REQUIRED field of `invoiceHistoryEntrySchema`: never stored. */
export class InvalidHistoryEntryError extends Error {
  constructor(public readonly invoiceId: string) {
    super(`Fila de historial inválida para ${invoiceId}`);
    this.name = "InvalidHistoryEntryError";
  }
}

/**
 * Insert one history row; an existing row with the same `invoice_id` is left
 * untouched (`DO NOTHING`: a repeated write never rewrites `cufe`/`status`)
 * and is what comes back, with `inserted: false`. Invalid optional display
 * fields are dropped first (D4). Task 11.6 — `stamp_requested`, `document_kind`
 * and `target_invoice_id` come from the entry (absent → NULL); the `dian_*`
 * columns are never written here, only by the DIAN status refresh.
 * Task 8.9 — `emittedBy`: the staff member who asked for the document
 * (`emitted_by`), `null` when unknown; an existing row keeps its own.
 */
export async function insertHistoryRow(
  client: Queryable,
  entry: InvoiceHistoryEntry,
  emittedBy: string | null,
): Promise<{ entry: InvoiceHistoryEntry; inserted: boolean }> {
  const clean = sanitizeEntryForStore(entry);
  if (!clean) throw new InvalidHistoryEntryError(entry.invoiceId);
  const result = await client.query(
    `INSERT INTO invoices (invoice_id, invoice_number, cufe, status, consultation_id, payment_method, observations, emitted_at, patient_name, form_snapshot, stamp_requested, document_kind, target_invoice_id, emitted_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     ON CONFLICT (invoice_id) DO NOTHING`,
    [
      clean.invoiceId,
      clean.invoiceNumber ?? null,
      clean.cufe,
      clean.status,
      clean.consultationId,
      clean.paymentMethod,
      clean.observations ?? null,
      clean.emittedAt,
      clean.patientName ?? null,
      clean.formSnapshot ? JSON.stringify(clean.formSnapshot) : null,
      clean.stampRequested ?? null,
      clean.documentKind ?? null,
      clean.targetInvoiceId ?? null,
      emittedBy,
    ],
  );
  if (result.rowCount) return { entry: clean, inserted: true };
  const existing = await readHistoryRow(client, clean.invoiceId, false);
  const stored = existing && sanitizeEntryForStore(existing);
  if (!stored) {
    console.error(`[history] la fila existente de ${clean.invoiceId} no es válida o no se pudo leer; se devuelve la construida (la de BD no se toca).`);
  }
  return { entry: stored || clean, inserted: false };
}

/** What the caller gets back when nothing could be stored: sanitized, never `null`. */
function storable(entry: InvoiceHistoryEntry): InvoiceHistoryEntry {
  return sanitizeEntryForStore(entry) ?? entry;
}

async function readHistoryRow(client: Queryable, invoiceId: string, forUpdate: boolean): Promise<InvoiceHistoryEntry | undefined> {
  const result = await client.query<InvoiceRow>(
    `SELECT ${INVOICE_COLUMNS} FROM invoices WHERE invoice_id = $1${forUpdate ? " FOR UPDATE" : ""}`,
    [invoiceId],
  );
  return result.rows[0] ? rowToEntry(result.rows[0]) : undefined;
}

/**
 * The transaction skeleton shared by the three writers: BEGIN → `body` →
 * COMMIT; on any failure ROLLBACK and run `fallback` (the claim transition
 * alone, on the pool). Never throws.
 */
async function writeInTransaction(
  label: string,
  documentId: string,
  body: (client: PoolClient) => Promise<void>,
  fallback: () => Promise<boolean>,
): Promise<boolean> {
  let client: PoolClient | undefined;
  let broken = false;
  try {
    client = await getPool().connect();
    await client.query("BEGIN");
    await body(client);
    await client.query("COMMIT");
    return true;
  } catch (err) {
    console.error(`[history] ${label}: falló la transacción (conexión, claim, fila o COMMIT) de ${documentId}; se intenta solo el claim.`, err);
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // The connection may still hold an open transaction: destroy it
        // instead of handing it back to the pool.
        broken = true;
      }
    }
  } finally {
    client?.release(broken || undefined);
  }
  try {
    const updated = await fallback();
    if (!updated) console.error(`[history] ${label}: el claim de ${documentId} no cambió en el fallback (estado ya distinto).`);
  } catch (err) {
    console.error(`[history] ${label}: falló también el claim de ${documentId}; queda en su estado previo (bloquea).`, err);
  }
  return false;
}

function warnClaimUnchanged(label: string, documentId: string, updated: boolean): void {
  // §6.2-D: the row describes a document that exists, so it is written anyway.
  if (!updated) console.error(`[history] ${label}: el claim de ${documentId} no cambió (sin fila en el estado esperado); la fila se escribe igual.`);
}

export interface RecordInvoiceEmissionInput {
  consultationId: string;
  response: SiigoInvoiceResponse;
  payload: Pick<SiigoInvoicePayload, "payments" | "customer">;
  snapshot?: HistorySnapshot;
  paymentMethod: string;
  /** Task 11.6 — `payload.stamp.send` of the POST that created the invoice. */
  stampRequested: boolean;
  emittedAt?: Date;
  /** Task 8.9 — the session's staff member (`emitted_by`); `null` for a shared login. */
  actorUserId: string | null;
}

/** Invoice emission: `markClaimEmitted` + the invoice's row. */
export async function recordInvoiceEmission(input: RecordInvoiceEmissionInput): Promise<HistoryWriteResult> {
  const { consultationId, response } = input;
  let entry = storable({
    ...buildEmissionEntry(response, consultationId, input.emittedAt ?? new Date(), input.payload, input.snapshot, input.paymentMethod),
    stampRequested: input.stampRequested,
  });
  const persisted = await writeInTransaction(
    "factura",
    response.id,
    async (client) => {
      warnClaimUnchanged("factura", response.id, await markClaimEmitted(consultationId, response.id, client));
      entry = (await insertHistoryRow(client, entry, input.actorUserId)).entry;
    },
    () => markClaimEmitted(consultationId, response.id),
  );
  return { persisted, entry };
}

/**
 * The history rows of a full annulment, inside the caller's transaction and
 * AFTER its claim transition (lock order claim → `invoices`): the original is
 * read `FOR UPDATE`, the credit note's row inserted (`DO NOTHING`) and the
 * original → `Annulled` only if the credit note came back `Accepted`
 * (`buildAnnulmentHistory`, task 11.9a). Shared by `recordAnnulment` and the orphan-claim
 * reconciler (task 6.7). `onBuilt` sees the rows before the first write.
 * Task 8.9 — `actorUserId` is the credit note's `emitted_by` and, when the
 * original is annulled here, its `annulled_by`.
 */
export async function writeAnnulmentRows(
  client: Queryable,
  target: { consultationId: string; invoiceId: string },
  response: AnnulmentResponse,
  emittedAt: Date,
  actorUserId: string | null,
  onBuilt?: (built: ReturnType<typeof buildAnnulmentHistory>) => void,
): Promise<{ entry: InvoiceHistoryEntry; originalAnnulled: boolean }> {
  const original = await readHistoryRow(client, target.invoiceId, true);
  const built = buildAnnulmentHistory(target, original, response, emittedAt);
  onBuilt?.(built);
  const entry = (await insertHistoryRow(client, storable(built.creditNoteEntry), actorUserId)).entry;
  let originalAnnulled = false;
  if (built.annulledOriginal) {
    originalAnnulled = await markOriginalAnnulled(client, target.invoiceId, built.annulledOriginal.observations ?? null, actorUserId);
  }
  return { entry, originalAnnulled };
}

/**
 * The original invoice → `Annulled` (a row already `Annulled` is left alone). Also task 11.9's late acceptance.
 * Task 8.9 — `annulledBy` (`annulled_by`) is written in the same statement.
 */
export async function markOriginalAnnulled(
  client: Queryable,
  invoiceId: string,
  observations: string | null,
  annulledBy: string | null,
): Promise<boolean> {
  const updated = await client.query(
    `UPDATE invoices SET status = 'Annulled', observations = $2, annulled_by = $3
     WHERE invoice_id = $1 AND status <> 'Annulled'`,
    [invoiceId, observations, annulledBy],
  );
  return Boolean(updated.rowCount);
}

export interface RecordAnnulmentInput {
  consultationId: string;
  /** The Siigo id of the invoice being annulled. */
  invoiceId: string;
  response: AnnulmentResponse;
  emittedAt?: Date;
  /** Task 8.9 — the session's staff member (credit note `emitted_by`, original `annulled_by`); `null` for a shared login. */
  actorUserId: string | null;
}

/**
 * Full annulment: `closeAnnulmentClaim` + the credit note's row + the original
 * row → `Annulled` only if the credit note came back `Accepted` (rule of
 * `buildAnnulmentHistory`, task 11.9a). The original is read `FOR UPDATE`; without a row
 * the credit note's display fields stay empty. Task 4.9 — the claim becomes
 * `annulled` only for an `Accepted` credit note; otherwise it stays
 * `annulling` with the reason (`markAnnulmentUnconfirmed`).
 */
export async function recordAnnulment(input: RecordAnnulmentInput): Promise<AnnulmentWriteResult> {
  const { consultationId, invoiceId, response } = input;
  const target = { consultationId, invoiceId };
  const emittedAt = input.emittedAt ?? new Date();
  // Without the transaction there is no original row: display fields stay empty.
  let built = buildAnnulmentHistory(target, undefined, response, emittedAt);
  let entry = storable(built.creditNoteEntry);
  let originalAnnulled = false;
  const closeClaim = { creditNoteId: response.id, invoiceId, creditNoteStatus: response.status };
  const persisted = await writeInTransaction(
    "anulación",
    response.id,
    async (client) => {
      warnClaimUnchanged("anulación", response.id, await closeAnnulmentClaim(consultationId, closeClaim, client));
      const written = await writeAnnulmentRows(client, target, response, emittedAt, input.actorUserId, (b) => {
        // Kept if a later statement fails: the caller still gets the original's display fields.
        built = b;
        entry = storable(b.creditNoteEntry);
      });
      entry = written.entry;
      originalAnnulled = written.originalAnnulled;
    },
    () => closeAnnulmentClaim(consultationId, closeClaim),
  );
  return { persisted, entry, annulledOriginal: persisted && originalAnnulled && built.annulledOriginal ? storable(built.annulledOriginal) : null };
}

export interface RecordPartialCreditNoteInput {
  provetCreditNoteId: string;
  /** Re-derived from Provet by the route (`analysis.consultationId`). */
  consultationId: string;
  /** The Siigo invoice the credit note was issued against (`payload.invoice`). */
  siigoInvoiceId: string;
  response: PartialCreditNoteResponse;
  emittedAt?: Date;
  /** Task 8.9 — the session's staff member (`emitted_by`); `null` for a shared login. */
  actorUserId: string | null;
}

/**
 * Partial credit note: `closeCreditNoteClaim` + the credit note's row (display
 * fields from the original). Task 4.10 — the claim becomes `resolved` only for
 * an `Accepted` credit note; `Rejected` → `rejected`, otherwise `unknown`.
 */
export async function recordPartialCreditNote(input: RecordPartialCreditNoteInput): Promise<HistoryWriteResult> {
  const { provetCreditNoteId, consultationId, siigoInvoiceId, response } = input;
  const target = { consultationId, provetCreditNoteId, siigoInvoiceId };
  const emittedAt = input.emittedAt ?? new Date();
  let entry = storable(buildPartialCreditNoteEntry(response, target, undefined, emittedAt));
  const closeClaim = { siigoCreditNoteId: response.id, siigoInvoiceId, creditNoteStatus: response.status };
  const persisted = await writeInTransaction(
    "NC parcial",
    response.id,
    async (client) => {
      warnClaimUnchanged("NC parcial", response.id, await closeCreditNoteClaim(provetCreditNoteId, closeClaim, client));
      const original = await readHistoryRow(client, siigoInvoiceId, false);
      // Kept if the INSERT fails: the caller still gets the original's display fields.
      entry = storable(buildPartialCreditNoteEntry(response, target, original, emittedAt));
      entry = (await insertHistoryRow(client, entry, input.actorUserId)).entry;
    },
    () => closeCreditNoteClaim(provetCreditNoteId, closeClaim),
  );
  return { persisted, entry };
}
