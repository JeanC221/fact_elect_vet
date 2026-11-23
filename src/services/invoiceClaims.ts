import { getPool, type Queryable } from "@/services/db";
import { ABSENT_PROVEN, AMBIGUOUS_LAST_ERROR } from "@/services/claimPredicates";
import { assertCreditNoteAllowedByPaymentMode } from "@/services/creditModeBlock";

/**
 * Emission claims — the server-side guard against double-stamping the same
 * Provet consultation at the DIAN from two devices at once.
 *
 * Why this exists as its own table rather than a UNIQUE constraint on
 * `invoices.consultation_id`: the `invoices` row is only written AFTER Siigo
 * responds (by the emission route itself, via `invoiceHistoryStore.ts`; the
 * browser PUT was removed in 4.6). A constraint
 * there fires one step too late — both invoices would already be stamped, and
 * the constraint would merely discard the record of the second one, leaving a
 * duplicate legal document that is invisible in the history table.
 *
 * The claim is taken BEFORE the Siigo call, inside the same request, so the
 * losing device never reaches Siigo at all. Atomicity comes from Postgres:
 * the claim is one `INSERT ... ON CONFLICT ... RETURNING` statement, so the
 * unique index picks exactly one winner across devices, lambdas and regions.
 * A `SELECT`-then-`INSERT` would reintroduce the very race being fixed.
 *
 * The constraint on `invoices.consultation_id` is deliberately NOT added as a
 * backstop: the annulment flow stores the credit note as a second `invoices`
 * row under the same consultation_id, so a unique index there would reject it
 * after the credit note was already stamped at the DIAN.
 */

/**
 * `pending`   — claim taken, the Siigo call is in flight (or the process died
 *               mid-flight and nobody ever resolved it).
 * `emitted`   — Siigo returned a document for this consultation.
 * `unknown`   — the Siigo call failed in a way that does NOT prove the document
 *               was not created (timeout, network drop, 5xx, unparseable
 *               response). Deliberately blocks re-emission: a timeout is not
 *               evidence of failure, and retrying it is exactly how duplicates
 *               get stamped. Also used for an ambiguous CREDIT NOTE failure
 *               (see `annulling` below) — the underlying invoice_id is left
 *               untouched, so an admin can still see which invoice it was.
 * `annulling` — a credit note is being submitted against this consultation's
 *               invoice (C-10). Mirrors `pending`, but for the opposite
 *               transition (emitted → annulled instead of nothing → emitted):
 *               blocks a second, concurrent annulment attempt from another
 *               device, and stays wedged if the process dies mid-flight
 *               exactly like `pending` does for emission. Task 4.9 — also
 *               the state of a credit note Siigo returned but the DIAN did
 *               not accept (`Rejected`, `Draft`, no status): the invoice is
 *               still alive, `last_error` says why (`markAnnulmentUnconfirmed`).
 * `annulled`  — the invoice was voided by an `Accepted` credit note. The consultation
 *               becomes billable again: voiding an erroneous invoice so a
 *               corrected one can be issued is the entire purpose of a credit
 *               note, and blocking re-emission would make annulment useless
 *               for the clinic's main case (wrong amount → annul → rebill).
 */
export type InvoiceClaimStatus = "pending" | "emitted" | "unknown" | "annulling" | "annulled";

export interface InvoiceClaim {
  consultationId: string;
  status: InvoiceClaimStatus;
  invoiceId: string | null;
  claimedAt: Date;
  lastError: string | null;
}

interface InvoiceClaimRow {
  consultation_id: string;
  status: string;
  invoice_id: string | null;
  claimed_at: Date;
  last_error: string | null;
}

function rowToClaim(row: InvoiceClaimRow): InvoiceClaim {
  return {
    consultationId: row.consultation_id,
    status: row.status as InvoiceClaimStatus,
    invoiceId: row.invoice_id,
    claimedAt: row.claimed_at instanceof Date ? row.claimed_at : new Date(row.claimed_at),
    lastError: row.last_error,
  };
}

/** Thrown when another device already holds the claim for this consultation. */
export class ConsultationAlreadyClaimedError extends Error {
  constructor(public readonly claim: InvoiceClaim | null, public readonly consultationId: string) {
    super("consultation_already_claimed");
    this.name = "ConsultationAlreadyClaimedError";
  }
}

/** Staff-facing Spanish explanation of why the 409 happened, per claim state. */
export function claimConflictMessage(claim: InvoiceClaim | null): string {
  if (!claim) {
    return "Esta consulta ya tiene una emisión en curso desde otro dispositivo. No se emitió una segunda factura.";
  }
  switch (claim.status) {
    case "emitted":
      return claim.invoiceId
        ? `Esta consulta ya fue facturada (factura ${claim.invoiceId}). No se emitió una segunda factura.`
        : "Esta consulta ya fue facturada. No se emitió una segunda factura.";
    case "unknown":
      return (
        "Esta consulta tiene una emisión previa cuyo resultado no se pudo confirmar (Siigo no respondió). " +
        "Verifique en Siigo Nube si la factura existe antes de reintentar. No se emitió una segunda factura."
      );
    case "annulled":
      // Unreachable in practice: an annulled claim is taken over by the
      // conditional upsert in acquireInvoiceClaim rather than conflicting.
      return "Esta consulta fue anulada y puede facturarse nuevamente. Recargue e intente otra vez.";
    case "annulling":
      // Task 4.9 — a `last_error` on `annulling` is a credit note the DIAN did
      // not accept (`markAnnulmentUnconfirmed`): the invoice is still alive.
      if (claim.lastError) return `${claim.lastError} No se emitió una segunda factura.`;
      return "Esta consulta tiene una anulación (nota crédito) en curso desde otro dispositivo. Espere a que termine.";
    case "pending":
    default:
      return (
        "Otro dispositivo está emitiendo la factura de esta consulta en este momento. " +
        "Espere a que termine y actualice el historial. No se emitió una segunda factura."
      );
  }
}

/**
 * M.2a (§16.3-A, §H M.1-1) — one emission attempt, as `acquireInvoiceClaim`
 * took it. The writes after Siigo answers touch the claim only while it is
 * still `pending` under this identity: an admin «Desbloquear» while the attempt
 * was in flight lets another request take the consultation (E8), and the late
 * answer must not pin, mark or delete THAT claim.
 *
 * The key alone does not separate an attempt from its own retry: the browser
 * resends the same `X-Idempotency-Key` (`retryWithBackoff`). `attempt_started_at`
 * does — each claim sets it to its own `now()` — compared in µs computed by
 * Postgres (a JS `Date` keeps ms), the reconciler's identity
 * (`claimReconciliationStore.ts`).
 */
export interface EmissionAttempt {
  consultationId: string;
  idempotencyKey: string;
  /** `attempt_started_at` in µs since the epoch, as Postgres computed it. */
  attemptStartedUs: string;
}

const ATTEMPT_US = "(extract(epoch FROM attempt_started_at) * 1000000)::bigint";

/** The attempt part of every post-Siigo write of an emission: `$1` consultation, `$2` key, `$3` µs. */
const EMISSION_ATTEMPT_FENCE = `consultation_id = $1 AND idempotency_key = $2 AND ${ATTEMPT_US} = $3::bigint`;

const attemptParams = (a: EmissionAttempt) => [a.consultationId, a.idempotencyKey, a.attemptStartedUs];

/**
 * M.2b (§16.3-A) — one annulment attempt, as `acquireAnnulmentClaim` took it.
 * The key is not part of it: an annulment keeps the emission's
 * `idempotency_key` and only moves `attempt_started_at` (task 6.5), so the µs
 * alone tell this attempt from a later one on the same consultation.
 */
export interface AnnulmentAttempt {
  consultationId: string;
  /** `attempt_started_at` in µs since the epoch, as Postgres computed it. */
  attemptStartedUs: string;
}

/**
 * Who closes an `annulling` claim: the route, fenced on its own attempt, or a
 * caller that already holds its own proof (the DIAN pass and the reconciler
 * lock the row and check the attempt first) — a bare consultation id.
 */
export type AnnulmentTarget = string | AnnulmentAttempt;

/**
 * WHERE + values of a write on an `annulling` claim: `$1` = the consultation,
 * then the caller's `params` (`$2`…), then — with an attempt — its µs.
 * `ownStatus` widens the status test for the attempt's own idempotent re-run.
 */
function annulmentWhere(target: AnnulmentTarget, params: unknown[], ownStatus = "status = 'annulling'"): { where: string; values: unknown[] } {
  if (typeof target === "string") return { where: "consultation_id = $1 AND status = 'annulling'", values: [target, ...params] };
  return {
    where: `consultation_id = $1 AND ${ATTEMPT_US} = $${params.length + 2}::bigint AND ${ownStatus}`,
    values: [target.consultationId, ...params, target.attemptStartedUs],
  };
}

/** Read the current claim for a consultation, or null if none is held. */
export async function getInvoiceClaim(consultationId: string): Promise<InvoiceClaim | null> {
  const result = await getPool().query<InvoiceClaimRow>(
    "SELECT consultation_id, status, invoice_id, claimed_at, last_error FROM invoice_claims WHERE consultation_id = $1",
    [consultationId],
  );
  if (!result.rowCount) return null;
  return rowToClaim(result.rows[0]);
}

/**
 * Atomically claim a consultation for emission. Throws
 * ConsultationAlreadyClaimedError if another request already holds it.
 * MUST be called before the Siigo request, never after.
 *
 * Task 8.9 — `actorUserId`: the staff member who starts this attempt
 * (`attempt_by`), `null` for a shared login or the system. A re-claim after an
 * annulment is a new attempt and overwrites it.
 *
 * M.2a — returns the attempt's identity: every write after Siigo answers
 * (`markClaimEmitted`, `markClaimUnknown`, `releaseInvoiceClaim`) needs it.
 */
export async function acquireInvoiceClaim(consultationId: string, idempotencyKey: string, actorUserId: string | null): Promise<EmissionAttempt> {
  // The conditional DO UPDATE lets an ANNULLED consultation be re-claimed
  // (credit note voided the previous invoice, so re-billing is legitimate)
  // while still losing the race for pending/emitted/unknown. The WHERE clause
  // keeps this a single atomic statement — a read-then-branch would reopen the
  // race this whole module exists to close.
  // Task 6.5 — a new attempt: `attempt_started_at` and `claimed_at` take the
  // same `now()` (the reconciler reads `>=` as a reliable start, §H 6.1) and the
  // previous attempt's reconciliation evidence is wiped. The INSERT gets the
  // same values from the column defaults.
  const result = await getPool().query<{ attempt_us: string }>(
    `INSERT INTO invoice_claims (consultation_id, status, idempotency_key, attempt_by)
     VALUES ($1, 'pending', $2, $3)
     ON CONFLICT (consultation_id) DO UPDATE
       SET status = 'pending',
           idempotency_key = EXCLUDED.idempotency_key,
           attempt_by = EXCLUDED.attempt_by,
           invoice_id = NULL,
           claimed_at = now(),
           attempt_started_at = now(),
           reconcile_checked_at = NULL,
           reconcile_absent_count = 0,
           reconcile_first_absent_at = NULL,
           resolved_at = NULL,
           last_error = NULL
       WHERE invoice_claims.status = 'annulled'
     RETURNING ${ATTEMPT_US}::text AS attempt_us`,
    [consultationId, idempotencyKey, actorUserId],
  );
  if (result.rowCount) return { consultationId, idempotencyKey, attemptStartedUs: String(result.rows[0].attempt_us) };
  // Lost the race. Re-read to tell the staff member which state blocked them.
  const existing = await getInvoiceClaim(consultationId).catch(() => null);
  throw new ConsultationAlreadyClaimedError(existing, consultationId);
}

/** Thrown when a consultation cannot start an annulment right now (C-10). */
export class AnnulmentNotAllowedError extends Error {
  constructor(public readonly claim: InvoiceClaim | null, public readonly consultationId: string) {
    super("annulment_not_allowed");
    this.name = "AnnulmentNotAllowedError";
  }
}

/** Staff-facing Spanish explanation of why an annulment could not start. */
export function annulmentConflictMessage(claim: InvoiceClaim | null): string {
  if (!claim) {
    return "Esta consulta no tiene una factura emitida para anular.";
  }
  switch (claim.status) {
    case "annulling":
      // Task 4.9 — see `claimConflictMessage`: a credit note already exists.
      return claim.lastError || "Ya hay una anulación en curso para esta consulta desde otro dispositivo.";
    case "annulled":
      return "Esta consulta ya fue anulada con una nota crédito.";
    case "pending":
      return "Esta consulta tiene una emisión en curso; espere a que termine antes de anular.";
    case "unknown":
      return "El resultado de la última emisión de esta consulta es incierto; revise el panel de Emisiones bloqueadas (Ajustes → Herramientas) antes de anular.";
    case "emitted":
    default:
      return "No se pudo iniciar la anulación para esta consulta.";
  }
}

/**
 * Atomically move a consultation's claim from `emitted` to `annulling`,
 * taking an exclusive lock on the annulment attempt (C-10). MUST be called
 * before the Siigo credit-note request, never after — same ordering
 * requirement as `acquireInvoiceClaim` for emission.
 *
 * Only transitions FROM `emitted`: a claim in any other state (already
 * `annulling`, already `annulled`, still `pending`/`unknown`) is refused —
 * see `annulmentConflictMessage` for the staff-facing reason.
 *
 * Task 12.2 — and only for the invoice this consultation actually emitted:
 * `siigoInvoiceId` (the `invoice` the credit note will be sent against) must
 * equal `invoice_id`, checked inside the same UPDATE. Otherwise a session could
 * lock consultation A and void invoice B at the DIAN (B's claim untouched, A
 * re-billable with its invoice still alive) → `AnnulmentInvoiceMismatchError`.
 *
 * Task 8.9 — `actorUserId` replaces `attempt_by` (the emission's) with whoever
 * starts the annulment: as in `acquireInvoiceClaim`.
 */
export async function acquireAnnulmentClaim(consultationId: string, siigoInvoiceId: string, actorUserId: string | null): Promise<AnnulmentAttempt> {
  // C-19 — shared mutex with the partial credit-note flow
  // (`creditNoteClaims.ts`, module header). The row lock comes first, so the
  // credit-note check below runs on a snapshot taken AFTER any concurrent
  // partial claim committed. Task 12.2 added one guard to C-10's UPDATE:
  // `AND invoice_id = $2`, the claim's binding to the invoice being credited.
  const client = await getPool().connect();
  let attemptStartedUs: string | null = null;
  // Audit 2026-11-04 — a client whose ROLLBACK failed may still sit inside the
  // transaction: it is discarded, never handed to the next query (as the other stores do).
  let broken = false;
  try {
    await client.query("BEGIN");
    const locked = await client.query<{ status: string; invoice_id: string | null }>(
      "SELECT status, invoice_id FROM invoice_claims WHERE consultation_id = $1 FOR UPDATE",
      [consultationId],
    );
    const invoiceId = locked.rows[0]?.invoice_id ?? null;
    // Task 12.2 — checked first: the partial-credit-note check below is about
    // the claim's invoice, which is irrelevant if the request targets another.
    // Same answer as the UPDATE guard (the row is locked), but explicit.
    if (locked.rows[0]?.status === "emitted" && invoiceId !== siigoInvoiceId) {
      throw new AnnulmentInvoiceMismatchError(
        rowToClaim({ consultation_id: consultationId, status: "emitted", invoice_id: invoiceId, claimed_at: new Date(), last_error: null }),
        consultationId,
      );
    }
    if (invoiceId) {
      const active = await client.query<{ provet_credit_note_id: string; status: string }>(
        `SELECT provet_credit_note_id, status FROM credit_note_claims
         WHERE siigo_invoice_id = $1 AND status IN ('pending', 'resolved', 'unknown')`,
        [invoiceId],
      );
      if (active.rowCount) {
        throw new AnnulmentBlockedByCreditNoteError(
          rowToClaim({ consultation_id: consultationId, status: locked.rows[0].status, invoice_id: invoiceId, claimed_at: new Date(), last_error: null }),
          consultationId,
          active.rows.map((r) => r.provet_credit_note_id),
        );
      }
    }
    // P4/A2 T4 — an `emitted` claim of a credit/unknown-mode invoice is refused, still `emitted`.
    if (locked.rows[0]?.status === "emitted") await assertCreditNoteAllowedByPaymentMode(client, siigoInvoiceId);
    // Task 6.5 — the annulment is a new attempt: its start is `now()`, not
    // `claimed_at` (the emission, maybe months ago), and no evidence carries over.
    // M.2b — `RETURNING` the attempt's µs: every write after Siigo answers is fenced on it.
    const result = await client.query<{ attempt_us: string }>(
      `UPDATE invoice_claims
     SET status = 'annulling', resolved_at = NULL, last_error = NULL,
         attempt_started_at = now(), reconcile_checked_at = NULL,
         reconcile_absent_count = 0, reconcile_first_absent_at = NULL,
         attempt_by = $3
     WHERE consultation_id = $1 AND status = 'emitted' AND invoice_id = $2
     RETURNING ${ATTEMPT_US}::text AS attempt_us`,
      [consultationId, siigoInvoiceId, actorUserId],
    );
    await client.query("COMMIT");
    if (result.rowCount) attemptStartedUs = String(result.rows[0].attempt_us);
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true; // report the original error
    }
    throw err;
  } finally {
    client.release(broken || undefined);
  }
  if (attemptStartedUs !== null) return { consultationId, attemptStartedUs };
  const existing = await getInvoiceClaim(consultationId).catch(() => null);
  throw new AnnulmentNotAllowedError(existing, consultationId);
}

/**
 * C-19 — a full annulment (C-10) refused because partial credit notes already
 * exist (or may exist: `pending`/`unknown`) against this invoice. Mirroring
 * the WHOLE invoice on top of them would credit more than was ever invoiced.
 * The remaining balance is credited from Provet as another credit note.
 */
export class AnnulmentBlockedByCreditNoteError extends AnnulmentNotAllowedError {
  constructor(claim: InvoiceClaim | null, consultationId: string, public readonly provetCreditNoteIds: string[]) {
    super(claim, consultationId);
    this.name = "AnnulmentBlockedByCreditNoteError";
    this.message =
      `Esta factura ya tiene nota(s) crédito parcial(es) (Provet ${provetCreditNoteIds.map((id) => `#${id}`).join(", ")}). ` +
      "Anularla completa acreditaría más de lo facturado. Para devolver el resto, cree la nota crédito en Provet y emítala desde Notas crédito pendientes.";
  }
}

/**
 * Task 12.2 (D1) — the invoice the credit note targets is not the one this
 * consultation's claim emitted. Refused before any POST; the claim stays `emitted`.
 */
export class AnnulmentInvoiceMismatchError extends AnnulmentNotAllowedError {
  constructor(claim: InvoiceClaim | null, consultationId: string) {
    super(claim, consultationId);
    this.name = "AnnulmentInvoiceMismatchError";
    this.message =
      "La factura que intenta anular no es la factura vigente de esta consulta. No se envió nada a Siigo; " +
      "recargue el historial y anule desde la factura correcta.";
  }
}

/**
 * Revert an `annulling` claim back to `emitted` — used only when Siigo
 * PROVABLY created no credit note (a 4xx rejection before any document was
 * written). The invoice this consultation already has is still valid and
 * still billed; nothing about it changed.
 * Task 8.9 — `attempt_by` is cleared, not left on the annulment's owner: the
 * emission's owner was overwritten by `acquireAnnulmentClaim`, and an `emitted`
 * claim must never name someone who did not emit the invoice.
 */
export async function releaseAnnulmentClaim(attempt: AnnulmentAttempt): Promise<boolean> {
  // M.2b — only this attempt's own `annulling`: reverting another request's
  // to `emitted` while its credit note is in flight would let a third one annul again.
  const { where, values } = annulmentWhere(attempt, []);
  const result = await getPool().query(
    `UPDATE invoice_claims
     SET status = 'emitted', resolved_at = now(), last_error = NULL, attempt_by = NULL
     WHERE ${where}`,
    values,
  );
  return Boolean(result.rowCount);
}

/**
 * Siigo returned a document — pin the claim permanently to that invoice.
 * `client` = run inside the caller's transaction (task 4.2). Returns whether a
 * claim row was updated; M.2a — `false` is a fence miss (the claim is no longer
 * this attempt's), and the document exists anyway. Idempotent for its own
 * attempt: the same invoice pinned again matches (a COMMIT that failed after
 * applying, then the fallback — `invoiceHistoryStore.ts`).
 */
export async function markClaimEmitted(attempt: EmissionAttempt, invoiceId: string, client?: Queryable): Promise<boolean> {
  const result = await (client ?? getPool()).query(
    `UPDATE invoice_claims
     SET status = 'emitted', invoice_id = $4, resolved_at = now(), last_error = NULL
     WHERE ${EMISSION_ATTEMPT_FENCE} AND (status = 'pending' OR (status = 'emitted' AND invoice_id = $4))`,
    [...attemptParams(attempt), invoiceId],
  );
  return Boolean(result.rowCount);
}

/**
 * The Siigo call failed in a way that does NOT prove the document was not
 * created. Keep the claim so nobody re-emits blindly. Returns whether the
 * claim was still this attempt's (M.2a).
 */
export async function markClaimUnknown(attempt: EmissionAttempt, reason: string): Promise<boolean> {
  const result = await getPool().query(
    `UPDATE invoice_claims
     SET status = 'unknown', resolved_at = now(), last_error = $4
     WHERE ${EMISSION_ATTEMPT_FENCE} AND status = 'pending'`,
    [...attemptParams(attempt), reason.slice(0, 500)],
  );
  return Boolean(result.rowCount);
}

/**
 * Release the claim. ONLY call this when it is provable that Siigo created
 * nothing (a 4xx rejection: the request was refused before any document was
 * written). Releasing on a timeout or a 5xx would re-open the duplicate hole.
 * M.2a — only this attempt's own `pending` claim: never another request's.
 */
export async function releaseInvoiceClaim(attempt: EmissionAttempt): Promise<boolean> {
  const result = await getPool().query(`DELETE FROM invoice_claims WHERE ${EMISSION_ATTEMPT_FENCE} AND status = 'pending'`, attemptParams(attempt));
  return Boolean(result.rowCount);
}

/**
 * A credit note voided the invoice for this consultation. Frees it for
 * re-billing via the conditional upsert in acquireInvoiceClaim, while keeping
 * a row (rather than deleting) so the last known invoice id stays visible to
 * the admin claims view. The full audit trail lives in `invoices`, which
 * retains both the annulled invoice and the credit note.
 * `client` and the return value: as in `markClaimEmitted`.
 * M.2b — with an `AnnulmentAttempt`, fenced on it, and idempotent for it like
 * `markClaimEmitted` (the same credit note pinned again matches: a COMMIT that
 * applied but failed, then the fallback). A bare id: unfenced, `annulling` only.
 */
export async function markClaimAnnulled(target: AnnulmentTarget, creditNoteId: string, client?: Queryable): Promise<boolean> {
  const { where, values } = annulmentWhere(target, [creditNoteId], "(status = 'annulling' OR (status = 'annulled' AND invoice_id = $2))");
  const result = await (client ?? getPool()).query(
    `UPDATE invoice_claims
     SET status = 'annulled', resolved_at = now(), last_error = NULL,
         invoice_id = $2
     WHERE ${where}`,
    values,
  );
  return Boolean(result.rowCount);
}

/**
 * Task 4.9 — only an `Accepted` credit note voids the invoice at the DIAN
 * (`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` §3.1: `Draft` never reached the DIAN,
 * `Rejected` must be corrected and resent from Siigo Nube). Anything else —
 * rejected, draft, absent (`stamp` missing → "Draft"), unknown — leaves the
 * invoice alive, so the consultation must not become re-billable.
 */
export function creditNoteVoidsInvoice(creditNoteStatus: string | undefined): boolean {
  return creditNoteStatus === "Accepted";
}

/** Task 4.9 — `last_error` of a claim whose credit note the DIAN did not accept (admin panel + 409s). */
export function annulmentUnconfirmedMessage(creditNoteId: string, invoiceId: string, creditNoteStatus: string | undefined): string {
  const next =
    "No la anule otra vez desde la app. El bloqueo se cierra solo cuando la DIAN la acepte; no lo libere.";
  if (creditNoteStatus === "Rejected") {
    return `La DIAN rechazó la nota crédito ${creditNoteId}: la factura ${invoiceId} sigue vigente. Corríjala y reenvíela en Siigo Nube. ${next}`;
  }
  return `Siigo no confirmó que la DIAN aceptara la nota crédito ${creditNoteId} (estado: ${dianStatusLabel(creditNoteStatus)}): la factura ${invoiceId} se trata como vigente. Verifíquela en Siigo Nube. ${next}`;
}

/**
 * The DIAN status as shown in a `last_error` (tasks 4.9/4.10).
 * `siigoCreditNoteResponseSchema` turns a missing `stamp` into "Draft": the
 * text must not read as "never sent to the DIAN" when Siigo simply said nothing.
 */
export function dianStatusLabel(creditNoteStatus: string | undefined): string {
  const raw = creditNoteStatus?.trim().slice(0, 40);
  return !raw ? "sin estado" : raw === "Draft" ? "Draft o sin estado de la DIAN" : raw;
}

/**
 * Task 4.9 — Siigo returned a credit note the DIAN did not accept. The claim
 * stays `annulling` with its `invoice_id` (the original invoice, still alive):
 * re-emission is refused (`acquireInvoiceClaim` only takes over `annulled`), a
 * second annulment is refused (`acquireAnnulmentClaim` only moves `emitted`),
 * and the admin panel lists it (`listOpenClaims`) with the reason in
 * `last_error`. `client` and the return value: as in `markClaimEmitted`.
 */
export async function markAnnulmentUnconfirmed(
  target: AnnulmentTarget,
  creditNoteId: string,
  invoiceId: string,
  creditNoteStatus: string | undefined,
  client?: Queryable,
): Promise<boolean> {
  // M.2b — fenced as `markClaimAnnulled`. Already idempotent: it leaves the claim
  // `annulling` and the attempt's µs untouched, so a second run matches again.
  const { where, values } = annulmentWhere(target, [annulmentUnconfirmedMessage(creditNoteId, invoiceId, creditNoteStatus).slice(0, 500)]);
  const result = await (client ?? getPool()).query(
    `UPDATE invoice_claims
     SET resolved_at = now(), last_error = $2
     WHERE ${where}`,
    values,
  );
  return Boolean(result.rowCount);
}

/**
 * Task 4.9 — closes the annulment claim once Siigo returned a credit note:
 * `annulled` only when `creditNoteVoidsInvoice`, `markAnnulmentUnconfirmed`
 * otherwise. Returns whether a claim row was updated.
 */
export async function closeAnnulmentClaim(
  target: AnnulmentTarget,
  creditNote: { creditNoteId: string; invoiceId: string; creditNoteStatus: string | undefined },
  client?: Queryable,
): Promise<boolean> {
  const { creditNoteId, invoiceId, creditNoteStatus } = creditNote;
  if (creditNoteVoidsInvoice(creditNoteStatus)) return markClaimAnnulled(target, creditNoteId, client);
  const consultationId = typeof target === "string" ? target : target.consultationId;
  console.error("[claims] nota crédito no aceptada por la DIAN; el claim sigue en anulación:", consultationId, creditNoteId, creditNoteStatus);
  return markAnnulmentUnconfirmed(target, creditNoteId, invoiceId, creditNoteStatus, client);
}

/**
 * Result of an admin-initiated claim release. Task 3.5 (D5) — a release carries
 * the row it deleted: the state and invoice id that motivated it would
 * otherwise vanish with the row (`claim.admin_release`).
 */
export type ClaimReleaseOutcome =
  | "released"
  | "not_found"
  | "refused_emitted"
  | "refused_unconfirmed"
  | "refused_in_flight"
  | "refused_unproven";
export type ClaimReleaseResult =
  | {
      outcome: "released";
      previous: { status: InvoiceClaimStatus; invoiceId: string | null };
      /** M.3 — a dead annulment proven absent went back to `emitted` (its invoice is alive), not deleted. */
      restoredToEmitted?: true;
    }
  /** M.3 — a `pending`/`annulling` attempt younger than `ADMIN_RELEASE_IN_FLIGHT_MINUTES` (database clock). */
  | { outcome: "refused_in_flight"; minutesSinceStart: number }
  | { outcome: Exclude<ClaimReleaseOutcome, "released" | "refused_in_flight"> };

/**
 * M.3 (§16.3-B) — an attempt younger than this may still be running: the emission and annulment routes
 * have `maxDuration` 300 s (`src/app/api/invoices/route.ts`, `credit-notes/route.ts`), plus a minute of
 * margin. Deleting its claim lets another PC emit while the first POST is still on its way to Siigo (E8).
 */
export const ADMIN_RELEASE_IN_FLIGHT_MINUTES = 6;

/** Claims an admin may need to act on: everything that is not a clean emission. */
export async function listOpenClaims(): Promise<InvoiceClaim[]> {
  const result = await getPool().query<InvoiceClaimRow>(
    `SELECT consultation_id, status, invoice_id, claimed_at, last_error
     FROM invoice_claims
     WHERE status <> 'emitted'
     ORDER BY claimed_at ASC`,
  );
  return result.rows.map(rowToClaim);
}

/**
 * Task 2.18 — the claims (any status) of a set of consultations, for the
 * stale-pending view. An empty set returns `[]` without touching the DB.
 */
export async function listClaimsForConsultations(consultationIds: string[]): Promise<InvoiceClaim[]> {
  if (consultationIds.length === 0) return [];
  const result = await getPool().query<InvoiceClaimRow>(
    `SELECT consultation_id, status, invoice_id, claimed_at, last_error
     FROM invoice_claims
     WHERE consultation_id = ANY($1::text[])`,
    [consultationIds],
  );
  return result.rows.map(rowToClaim);
}

/**
 * M.3 (§16.3-B, Q1 of §16.6, review of `6e9e9c8`) — an admin unblock is only as safe as the reconciler's
 * proof. A `pending` the lambda left behind, an `unknown` and an `annulling` without a reason are the SAME
 * uncertainty (the reconciler treats them alike, `CANDIDATE`): Siigo may hold the document. So all three need
 * `ABSENT_PROVEN` (two complete scans ≥ 10 min apart without it) — age alone proves nothing. Rows aliased `c`.
 * - `pending` / `unknown` proven absent → DELETE (the consultation is billable again);
 * - `unknown` that Siigo holds SEVERAL documents for (`AMBIGUOUS_LAST_ERROR`) → DELETE, the manual exception
 *   the reconciler leaves to a human («Anule la sobrante en Siigo Nube y luego libere este bloqueo»; see
 *   §H M.3-1 for what this still allows);
 * - `annulled` → DELETE (the invoice was voided; harmless, as before);
 * - `annulling` without a reason proven absent → back to `emitted`, never deleted: its credit note does not
 *   exist, so the invoice is alive — exactly what the reconciler's `releaseAnnulmentIfProven` writes.
 * The in-flight window (`$2` minutes) stays as a second guard and words the refusal of a young attempt.
 */
const OLDER_THAN_IN_FLIGHT = "c.attempt_started_at <= now() - $2::int * interval '1 minute'";
const deletableNow = () => `(
         c.status = 'annulled'
         OR (c.status IN ('pending', 'unknown') AND ${OLDER_THAN_IN_FLIGHT} AND ${ABSENT_PROVEN("c.")})
         OR (c.status = 'unknown' AND ${AMBIGUOUS_LAST_ERROR("c.")})
       )`;

/**
 * Admin unblock for a stuck consultation — an `unknown` left by a timeout, or
 * a `pending` orphaned by a lambda that died mid-flight. Without this, a
 * single dropped connection wedges a consultation permanently and the only
 * remedy is hand-written SQL against production.
 *
 * `emitted` is deliberately NOT releasable: that claim is the only thing
 * standing between the clinic and a second DIAN document for an invoice that
 * demonstrably exists. The correct way to make an emitted consultation
 * billable again is a credit note, which routes through markClaimAnnulled.
 *
 * Task 11.9b — nor is an `annulling` with a reason (`markAnnulmentUnconfirmed`
 * is its only writer): its credit note lives in Siigo without a DIAN
 * `Accepted`, and the DIAN pass closes the claim when it is accepted (11.9).
 * "With a reason" is `last_error IS NOT NULL`, the same predicate as the
 * reconciler (`claimReconciliationStore.ts`).
 *
 * M.3 — every other state needs the reconciler's proof (`deletableNow` above). All guards live in the
 * write itself (database clock, one statement): a check-then-write race can never release a live attempt.
 */
export async function releaseClaimAsAdmin(consultationId: string): Promise<ClaimReleaseResult> {
  // Task 3.5 — `RETURNING` reads the deleted row in the same statement: a
  // SELECT first would report a state another request may have changed since.
  const deleted = await getPool().query<{ status: string; invoice_id: string | null }>(
    `DELETE FROM invoice_claims AS c
     WHERE consultation_id = $1 AND status <> 'emitted'
       AND NOT (status = 'annulling' AND last_error IS NOT NULL)
       AND status <> 'annulling'
       AND ${deletableNow()}
     RETURNING status, invoice_id`,
    [consultationId, ADMIN_RELEASE_IN_FLIGHT_MINUTES],
  );
  const row = deleted.rows[0];
  if (row) return { outcome: "released", previous: { status: row.status as InvoiceClaimStatus, invoiceId: row.invoice_id } };
  // A dead annulment proven absent: the invoice is alive, the claim goes back to `emitted` (not deleted).
  const restored = await getPool().query<{ invoice_id: string | null }>(
    `UPDATE invoice_claims AS c
     SET status = 'emitted', resolved_at = now(), last_error = NULL, attempt_by = NULL,
         reconcile_checked_at = NULL, reconcile_absent_count = 0, reconcile_first_absent_at = NULL
     WHERE consultation_id = $1 AND status = 'annulling' AND last_error IS NULL
       AND ${OLDER_THAN_IN_FLIGHT} AND ${ABSENT_PROVEN("c.")}
     RETURNING invoice_id`,
    [consultationId, ADMIN_RELEASE_IN_FLIGHT_MINUTES],
  );
  if (restored.rows[0]) {
    return { outcome: "released", previous: { status: "annulling", invoiceId: restored.rows[0].invoice_id ?? null }, restoredToEmitted: true };
  }
  // Why it was refused — read after the writes, so it only words the message: it never decides a write.
  const existing = await getPool().query<{
    status: string;
    last_error: string | null;
    minutes_since_start: number | string;
    in_flight: boolean;
  }>(
    `SELECT consultation_id, status, last_error,
       floor(extract(epoch FROM (now() - attempt_started_at)) / 60) AS minutes_since_start,
       (status IN ('pending', 'annulling') AND attempt_started_at > now() - $2::int * interval '1 minute') AS in_flight
     FROM invoice_claims WHERE consultation_id = $1`,
    [consultationId, ADMIN_RELEASE_IN_FLIGHT_MINUTES],
  );
  const current = existing.rows[0];
  if (!current) return { outcome: "not_found" };
  if (current.status === "emitted") return { outcome: "refused_emitted" };
  if (current.status === "annulling" && current.last_error !== null) return { outcome: "refused_unconfirmed" };
  if (current.in_flight) return { outcome: "refused_in_flight", minutesSinceStart: Math.max(0, Number(current.minutes_since_start)) };
  // pending / unknown / annulling without proof — or a row that changed between the writes and this read.
  return { outcome: "refused_unproven" };
}
