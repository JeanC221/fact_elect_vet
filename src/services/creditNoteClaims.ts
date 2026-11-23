import { getPool, type Queryable } from "@/services/db";
import { ADMIN_RELEASE_IN_FLIGHT_MINUTES, creditNoteVoidsInvoice, dianStatusLabel } from "@/services/invoiceClaims";
import { assertCreditNoteAllowedByPaymentMode } from "@/services/creditModeBlock";

/**
 * C-19 — claims for PARTIAL credit notes mirrored from Provet.
 *
 * A NEW table, deliberately (`docs/DISENO_NOTA_CREDITO.md §4`, decision
 * §8.3 closed 2026-09-22): `invoice_claims` is the guard that already stops a
 * second invoice being stamped for the same consultation, and it is NOT
 * touched — no column, no PK, no `ON CONFLICT` change.
 *
 * Natural key: the Provet credit-note id. One invoice can carry more than one
 * credit note. V8.4: `original_consultation_id` holds the ORIGINAL's invoice number (D-1, no column renamed).
 *
 * ## The one shared mutex
 *
 * Two routes can issue a credit note against the SAME Siigo invoice:
 *   - C-10, the full annulment ("Anular", `POST /api/credit-notes`), claimed in
 *     `invoice_claims` (`emitted → annulling → annulled`);
 *   - C-19, this partial flow, claimed here.
 * Without a common lock each table would believe it owned the invoice:
 * a partial NC plus a full mirror NC credits more than was invoiced. Both
 * acquisitions therefore open a transaction and take
 * `SELECT … FROM invoice_claims WHERE consultation_id = $1 FOR UPDATE` FIRST —
 * a row lock, not a write: the row is read, never modified by this module.
 * Every statement after the lock runs with a fresh READ COMMITTED snapshot,
 * so the second request sees the first one's committed row. A single
 * `INSERT … WHERE NOT EXISTS` would NOT do: under READ COMMITTED its subquery
 * keeps the pre-wait snapshot (EvalPlanQual re-checks only the locked row).
 *
 * Status semantics mirror `invoice_claims` on purpose:
 *   pending  — claim taken, Siigo call in flight (or the process died).
 *   resolved — Siigo returned the credit note and the DIAN `Accepted` it.
 *   unknown  — the call failed without proving nothing was created, or
 *              (task 4.10) Siigo returned the credit note without a DIAN
 *              `Accepted`/`Rejected` (`Draft`, absent, unrecognised): it may be
 *              declared, so it still counts for the cap. Blocks.
 *   rejected — task 4.10: Siigo returned the credit note and the DIAN
 *              `Rejected` it. Nothing was credited at the DIAN, so it does NOT
 *              count for the cap and stays in the queue with the reason; it
 *              still blocks a second emission of the same Provet credit note
 *              (the rejected document exists and can be corrected and resent
 *              from Siigo Nube — a new one from the app could double it).
 *   annulled — reserved for parity with invoice_claims; re-claimable. No
 *              code path sets it today.
 *
 * Statuses are plain `text` with no CHECK (`SQL_C19_credit_note_claims.sql`): `rejected` needs no DDL.
 */
export type CreditNoteClaimStatus = "pending" | "resolved" | "unknown" | "rejected" | "annulled";

/** Statuses that count as credit already issued (or possibly issued) against an invoice. `rejected` does not (task 4.10). */
export const ACTIVE_CREDIT_NOTE_STATUSES: readonly CreditNoteClaimStatus[] = ["pending", "resolved", "unknown"];
const ACTIVE_SQL = "('pending', 'resolved', 'unknown')";

export interface CreditNoteClaim {
  provetCreditNoteId: string;
  originalConsultationId: string;
  siigoInvoiceId: string;
  status: CreditNoteClaimStatus;
  siigoCreditNoteId: string | null;
  dianReason: number;
  amountCents: number;
  claimedAt: Date;
  resolvedAt: Date | null;
  lastError: string | null;
}

interface CreditNoteClaimRow {
  provet_credit_note_id: string;
  original_consultation_id: string;
  siigo_invoice_id: string;
  status: string;
  siigo_credit_note_id: string | null;
  dian_reason: number | string;
  amount_cents: number | string;
  claimed_at: Date | string;
  resolved_at: Date | string | null;
  last_error: string | null;
}

const COLUMNS =
  "provet_credit_note_id, original_consultation_id, siigo_invoice_id, status, siigo_credit_note_id, dian_reason, amount_cents, claimed_at, resolved_at, last_error";

const asDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

function rowToClaim(row: CreditNoteClaimRow): CreditNoteClaim {
  return {
    provetCreditNoteId: row.provet_credit_note_id,
    originalConsultationId: row.original_consultation_id,
    siigoInvoiceId: row.siigo_invoice_id,
    status: row.status as CreditNoteClaimStatus,
    siigoCreditNoteId: row.siigo_credit_note_id,
    dianReason: Number(row.dian_reason),
    // bigint arrives as a string from node-postgres.
    amountCents: Number(row.amount_cents),
    claimedAt: asDate(row.claimed_at),
    resolvedAt: row.resolved_at === null ? null : asDate(row.resolved_at),
    lastError: row.last_error,
  };
}

/** Precondition (design §3), not a failure: the invoice must exist in Siigo first. */
export class CreditNotePreconditionError extends Error {
  constructor(
    public readonly reason: "no_invoice" | "invoice_not_emitted" | "invoice_mismatch",
    public readonly consultationId: string,
    public readonly invoiceClaimStatus: string | null = null,
  ) {
    super(
      reason === "no_invoice"
        ? `Emita primero la factura ${consultationId}. La nota crédito referencia una factura que todavía no existe en Siigo.`
        : reason === "invoice_mismatch"
          ? `La factura de Siigo indicada no es la que la app emitió para la factura ${consultationId}. Recargue antes de emitir la nota crédito.`
          : invoiceClaimStatus === "annulling" || invoiceClaimStatus === "annulled"
            ? `La factura ${consultationId} está anulada o en anulación (botón Anular). No se emite una nota crédito parcial sobre ella.`
            : `La factura ${consultationId} no está confirmada como emitida (estado: ${invoiceClaimStatus}). Resuélvalo en el panel de Emisiones bloqueadas (Ajustes → Herramientas) antes de emitir la nota crédito.`,
    );
    this.name = "CreditNotePreconditionError";
  }
}

/** Another request already holds (or finished) this Provet credit note. */
export class CreditNoteClaimConflictError extends Error {
  constructor(public readonly claim: CreditNoteClaim | null, public readonly provetCreditNoteId: string) {
    super(creditNoteClaimConflictMessage(claim, provetCreditNoteId));
    this.name = "CreditNoteClaimConflictError";
  }
}

export function creditNoteClaimConflictMessage(claim: CreditNoteClaim | null, provetCreditNoteId: string): string {
  if (!claim) return `La nota crédito de Provet #${provetCreditNoteId} ya se está emitiendo desde otro dispositivo.`;
  switch (claim.status) {
    case "resolved":
      return `La nota crédito de Provet #${provetCreditNoteId} ya se emitió en Siigo${claim.siigoCreditNoteId ? ` (${claim.siigoCreditNoteId})` : ""}. No se emitió una segunda.`;
    case "rejected":
      return `${claim.lastError ?? `La DIAN rechazó la nota crédito de Provet #${provetCreditNoteId}. Corríjala y reenvíela en Siigo Nube.`} No se emitió una segunda.`;
    case "unknown":
      // Task 4.10 — Siigo returned the document without a DIAN `Accepted`: it exists.
      if (claim.siigoCreditNoteId && claim.lastError) return `${claim.lastError} No se emitió una segunda.`;
      return `El último intento de emitir la nota crédito de Provet #${provetCreditNoteId} tuvo un resultado sin confirmar. Verifique en Siigo Nube si existe y resuélvalo en el panel de Emisiones bloqueadas antes de reintentar.`;
    default:
      return `La nota crédito de Provet #${provetCreditNoteId} ya se está emitiendo desde otro dispositivo. Espere a que termine.`;
  }
}

/** Cumulative guard: all credit against one invoice may never exceed the invoice. */
export class CreditNoteExceedsInvoiceError extends Error {
  constructor(public readonly alreadyCreditedCents: number, public readonly amountCents: number, public readonly invoiceTotalCents: number) {
    super(
      `Esta nota crédito (${(amountCents / 100).toFixed(2)}) más lo ya acreditado a la misma factura ` +
        `(${(alreadyCreditedCents / 100).toFixed(2)}) supera el total facturado (${(invoiceTotalCents / 100).toFixed(2)}). No se emite.`,
    );
    this.name = "CreditNoteExceedsInvoiceError";
  }
}

export interface AcquireCreditNoteClaimInput {
  provetCreditNoteId: string;
  /** V8.4 — the original's invoice number (D-1), as in `invoice_claims.consultation_id` since V2.3. */
  consultationId: string;
  siigoInvoiceId: string;
  dianReason: number;
  idempotencyKey: string;
  amountCents: number;
  /** Total of the invoice in whole cents, independently derived by the caller from Provet. */
  invoiceTotalCents: number;
  /**
   * Task 8.9 — the staff member who starts this attempt (`attempt_by`), `null`
   * for a shared login or the system. Required: a missing actor is a choice.
   */
  actorUserId: string | null;
}

/**
 * M.2b (§16.3-A, §H M.1-1) — one partial credit-note attempt, as
 * `acquireCreditNoteClaim` took it. The writes after Siigo answers touch the
 * claim only while it is still this attempt's: an admin «Desbloquear» mid-flight
 * lets another request take the same Provet credit note (E8). The key alone
 * does not tell an attempt from its retry with the same `X-Idempotency-Key`;
 * `claimed_at` does — every acquisition sets its own `now()` — compared in µs
 * computed by Postgres, as the emission's fence (`invoiceClaims.ts`).
 */
export interface CreditNoteAttempt {
  provetCreditNoteId: string;
  idempotencyKey: string;
  /** `claimed_at` in µs since the epoch, as Postgres computed it. */
  claimedUs: string;
}

const CLAIMED_US = "(extract(epoch FROM claimed_at) * 1000000)::bigint";

/**
 * WHERE + values of a post-Siigo write: `$1`–`$3` = the attempt, then the
 * caller's `params`. `status` defaults to the attempt's in-flight state.
 */
function attemptWhere(a: CreditNoteAttempt, params: unknown[], status = "status = 'pending'"): { where: string; values: unknown[] } {
  return {
    where: `provet_credit_note_id = $1 AND idempotency_key = $2 AND ${CLAIMED_US} = $3::bigint AND ${status}`,
    values: [a.provetCreditNoteId, a.idempotencyKey, a.claimedUs, ...params],
  };
}

/** `false` when the ROLLBACK itself failed: the client may still sit inside the transaction (audit 2026-11-04). */
async function rollbackQuietly(client: { query: (sql: string) => Promise<unknown> }): Promise<boolean> {
  try {
    await client.query("ROLLBACK");
    return true;
  } catch {
    return false; // the original error is the one worth reporting
  }
}

/**
 * Atomically take the claim for one Provet credit note. MUST be called before
 * the Siigo request. Throws a precondition, conflict or cap error otherwise.
 * M.2b — returns the attempt's identity: every write after Siigo answers needs it.
 */
export async function acquireCreditNoteClaim(input: AcquireCreditNoteClaimInput): Promise<CreditNoteAttempt> {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new Error("amountCents inválido");
  const client = await getPool().connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    // The shared mutex with C-10 — see the module header.
    const invoiceClaim = await client.query<{ status: string; invoice_id: string | null }>(
      "SELECT status, invoice_id FROM invoice_claims WHERE consultation_id = $1 FOR UPDATE",
      [input.consultationId],
    );
    const ic = invoiceClaim.rows[0];
    if (!ic) throw new CreditNotePreconditionError("no_invoice", input.consultationId);
    if (ic.status !== "emitted") throw new CreditNotePreconditionError("invoice_not_emitted", input.consultationId, ic.status);
    if (ic.invoice_id !== input.siigoInvoiceId) throw new CreditNotePreconditionError("invoice_mismatch", input.consultationId, ic.status);
    await assertCreditNoteAllowedByPaymentMode(client, input.siigoInvoiceId); // P4/A2 T4 — credit/unknown mode ⇒ refused.

    const existing = await client.query<CreditNoteClaimRow>(
      `SELECT ${COLUMNS} FROM credit_note_claims WHERE provet_credit_note_id = $1 FOR UPDATE`,
      [input.provetCreditNoteId],
    );
    if (existing.rows[0] && existing.rows[0].status !== "annulled") {
      throw new CreditNoteClaimConflictError(rowToClaim(existing.rows[0]), input.provetCreditNoteId);
    }

    const alreadyCreditedCents = await activeCreditCents(client, input.siigoInvoiceId, input.provetCreditNoteId);
    if (alreadyCreditedCents + input.amountCents > input.invoiceTotalCents) {
      throw new CreditNoteExceedsInvoiceError(alreadyCreditedCents, input.amountCents, input.invoiceTotalCents);
    }

    const inserted = await client.query<{ claimed_us: string }>(
      `INSERT INTO credit_note_claims
         (provet_credit_note_id, original_consultation_id, siigo_invoice_id, status, dian_reason, idempotency_key, amount_cents, attempt_by)
       VALUES ($1, $2, $3, 'pending', $4, $5, $6, $7)
       ON CONFLICT (provet_credit_note_id) DO UPDATE
         SET status = 'pending', original_consultation_id = EXCLUDED.original_consultation_id,
             siigo_invoice_id = EXCLUDED.siigo_invoice_id, dian_reason = EXCLUDED.dian_reason,
             idempotency_key = EXCLUDED.idempotency_key, amount_cents = EXCLUDED.amount_cents,
             attempt_by = EXCLUDED.attempt_by,
             siigo_credit_note_id = NULL, claimed_at = now(), resolved_at = NULL, last_error = NULL
         WHERE credit_note_claims.status = 'annulled'
       RETURNING ${CLAIMED_US}::text AS claimed_us`,
      [input.provetCreditNoteId, input.consultationId, input.siigoInvoiceId, input.dianReason, input.idempotencyKey, input.amountCents, input.actorUserId],
    );
    if (!inserted.rowCount) throw new CreditNoteClaimConflictError(null, input.provetCreditNoteId);
    await client.query("COMMIT");
    return { provetCreditNoteId: input.provetCreditNoteId, idempotencyKey: input.idempotencyKey, claimedUs: String(inserted.rows[0].claimed_us) };
  } catch (err) {
    broken = !(await rollbackQuietly(client));
    throw err;
  } finally {
    client.release(broken || undefined);
  }
}

/**
 * The cap's left side: credit already issued (or possibly issued) against one
 * invoice, every active claim but `exceptProvetCreditNoteId`. On `client`, so
 * it reads under the caller's locks (acquisition, and task 11.9's late close).
 */
export async function activeCreditCents(client: Queryable, siigoInvoiceId: string, exceptProvetCreditNoteId: string): Promise<number> {
  const credited = await client.query<{ credited: string | number }>(
    `SELECT COALESCE(SUM(amount_cents), 0) AS credited FROM credit_note_claims
     WHERE siigo_invoice_id = $1 AND status IN ${ACTIVE_SQL} AND provet_credit_note_id <> $2`,
    [siigoInvoiceId, exceptProvetCreditNoteId],
  );
  return Number(credited.rows[0]?.credited ?? 0);
}

/**
 * Task 11.9 — `resolved` = closed; `no_claim`/`claim_not_open` = the claim is
 * missing or no longer `rejected`/`unknown` (nothing changed); `cap_exceeded` =
 * the invoice is annulled, being annulled or re-billed (any credit on top
 * exceeds it); `cap_unproven` = other active credit exists and the invoice
 * total is not stored, so the fit cannot be proven.
 */
export type LateAcceptanceOutcome = "resolved" | "no_claim" | "claim_not_open" | "cap_exceeded" | "cap_unproven";

/**
 * Task 11.9 (§10.2-E) — the DIAN accepted, after the POST, the partial credit
 * note `siigoCreditNoteId`: its `rejected`/`unknown` claim → `resolved` only if
 * it fits the cap. Runs inside the caller's transaction, with the module's lock
 * order (`invoice_claims` row, then the invoice's credit-note claims).
 *
 * Fit without the invoice total (it is Provet's, never stored):
 *   - `unknown` already counts in the active sum and C-10 refuses to annul
 *     while it is active → resolving it adds no credit;
 *   - `rejected` does not count: it fits when no other active credit exists,
 *     because its acquisition proved `already credited + amount ≤ total` with
 *     `already credited ≥ 0`. Otherwise `cap_unproven` — fail-closed.
 * Either way the invoice's claim must still be `emitted` on that same invoice.
 */
export async function resolveLateAcceptedCreditNoteClaim(client: Queryable, siigoCreditNoteId: string): Promise<LateAcceptanceOutcome> {
  const found = await client.query<{ provet_credit_note_id: string; original_consultation_id: string; siigo_invoice_id: string }>(
    "SELECT provet_credit_note_id, original_consultation_id, siigo_invoice_id FROM credit_note_claims WHERE siigo_credit_note_id = $1",
    [siigoCreditNoteId],
  );
  if (found.rowCount !== 1) return "no_claim";
  const { provet_credit_note_id: provetId, original_consultation_id: consultationId, siigo_invoice_id: invoiceId } = found.rows[0];
  // The shared mutex with C-10 first (module header), then every claim on the invoice.
  const invoiceClaim = await client.query<{ status: string; invoice_id: string | null }>(
    "SELECT status, invoice_id FROM invoice_claims WHERE consultation_id = $1 FOR UPDATE",
    [consultationId],
  );
  const locked = await client.query<{ provet_credit_note_id: string; status: string; siigo_credit_note_id: string | null }>(
    "SELECT provet_credit_note_id, status, siigo_credit_note_id FROM credit_note_claims WHERE siigo_invoice_id = $1 FOR UPDATE",
    [invoiceId],
  );
  const claim = locked.rows.find((r) => r.provet_credit_note_id === provetId);
  if (!claim || claim.siigo_credit_note_id !== siigoCreditNoteId || (claim.status !== "rejected" && claim.status !== "unknown")) {
    return "claim_not_open";
  }
  const ic = invoiceClaim.rows[0];
  if (!ic || ic.status !== "emitted" || ic.invoice_id !== invoiceId) return "cap_exceeded";
  if (claim.status === "rejected" && (await activeCreditCents(client, invoiceId, provetId)) > 0) return "cap_unproven";
  const updated = await client.query(
    `UPDATE credit_note_claims
     SET status = 'resolved', resolved_at = now(), last_error = NULL
     WHERE provet_credit_note_id = $1 AND status = $2 AND siigo_credit_note_id = $3`,
    [provetId, claim.status, siigoCreditNoteId],
  );
  return updated.rowCount ? "resolved" : "claim_not_open";
}

/**
 * Task 11.9 — the DIAN rejected, after the POST, a partial credit note whose
 * claim is `unknown` (Siigo returned it unconfirmed): the close a rejection in
 * the POST gets (`closeCreditNoteClaim`) — `rejected`, out of the cap, with the
 * reason. Without it the claim would count and block C-10 for good (an
 * `unknown` pinned to a document is not releasable). Inside the caller's transaction.
 */
export async function markLateRejectedCreditNoteClaim(client: Queryable, siigoCreditNoteId: string): Promise<boolean> {
  const found = await client.query<{ provet_credit_note_id: string; siigo_invoice_id: string }>(
    "SELECT provet_credit_note_id, siigo_invoice_id FROM credit_note_claims WHERE siigo_credit_note_id = $1 AND status = 'unknown' FOR UPDATE",
    [siigoCreditNoteId],
  );
  if (found.rowCount !== 1) return false;
  const { provet_credit_note_id: provetId, siigo_invoice_id: invoiceId } = found.rows[0];
  const updated = await client.query(
    `UPDATE credit_note_claims
     SET status = 'rejected', resolved_at = now(), last_error = $3
     WHERE provet_credit_note_id = $1 AND status = 'unknown' AND siigo_credit_note_id = $2`,
    [provetId, siigoCreditNoteId, creditNoteNotAcceptedMessage(siigoCreditNoteId, invoiceId, "Rejected").slice(0, 500)],
  );
  return Boolean(updated.rowCount);
}

/**
 * Siigo returned the credit note — pin the claim to it. `client` = run inside
 * the caller's transaction (task 4.2). Returns whether a claim row was updated;
 * M.2b — `false` is a fence miss (the claim is no longer this attempt's), and
 * the document exists anyway.
 */
export async function markCreditNoteResolved(attempt: CreditNoteAttempt, siigoCreditNoteId: string, client?: Queryable): Promise<boolean> {
  return closeAs(attempt, "resolved", siigoCreditNoteId, null, client);
}

/**
 * The close of every branch, fenced on the attempt. Idempotent for it, as
 * `markClaimEmitted`: the same state on the same document matches again (a
 * COMMIT that applied but failed, then the fallback — `invoiceHistoryStore.ts`).
 */
async function closeAs(
  attempt: CreditNoteAttempt,
  status: "resolved" | "rejected" | "unknown",
  siigoCreditNoteId: string,
  lastError: string | null,
  client?: Queryable,
): Promise<boolean> {
  const { where, values } = attemptWhere(
    attempt,
    [status, siigoCreditNoteId, lastError],
    "(status = 'pending' OR (status = $4 AND siigo_credit_note_id = $5))",
  );
  const result = await (client ?? getPool()).query(
    `UPDATE credit_note_claims
     SET status = $4, siigo_credit_note_id = $5, resolved_at = now(), last_error = $6
     WHERE ${where}`,
    values,
  );
  return Boolean(result.rowCount);
}

/**
 * Task 4.10 — only a DIAN-`Accepted` credit note is a declared credit
 * (`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` §3.1, same rule as task 4.9's
 * `creditNoteVoidsInvoice`).
 */
export type CreditNoteDianOutcome = "accepted" | "rejected" | "unconfirmed";

export function creditNoteDianOutcome(creditNoteStatus: string | undefined): CreditNoteDianOutcome {
  if (creditNoteVoidsInvoice(creditNoteStatus)) return "accepted";
  if (creditNoteStatus === "Rejected") return "rejected";
  return "unconfirmed";
}

/** Task 4.10 — `last_error` of a partial credit note the DIAN did not accept (queue, admin panel, 409). */
export function creditNoteNotAcceptedMessage(siigoCreditNoteId: string, siigoInvoiceId: string, creditNoteStatus: string | undefined): string {
  const next = "No la emita otra vez desde la app: un segundo documento podría duplicar el crédito.";
  if (creditNoteStatus === "Rejected") {
    return `La DIAN rechazó la nota crédito ${siigoCreditNoteId} sobre la factura ${siigoInvoiceId}: no acredita nada. Corríjala y reenvíela en Siigo Nube. ${next}`;
  }
  return `Siigo no confirmó que la DIAN aceptara la nota crédito ${siigoCreditNoteId} sobre la factura ${siigoInvoiceId} (estado: ${dianStatusLabel(creditNoteStatus)}); se cuenta como emitida. Verifíquela en Siigo Nube. ${next}`;
}

/**
 * Task 4.10 — closes the claim once Siigo returned the credit note:
 * `Accepted` → `resolved`; `Rejected` → `rejected`; anything else → `unknown`
 * (counts for the cap, blocks — in doubt, the direction that cannot
 * over-credit). Every branch pins `siigo_credit_note_id`. Only from `pending`,
 * and (M.2b) only while the claim is still `attempt`'s.
 */
export async function closeCreditNoteClaim(
  attempt: CreditNoteAttempt,
  creditNote: { siigoCreditNoteId: string; siigoInvoiceId: string; creditNoteStatus: string | undefined },
  client?: Queryable,
): Promise<boolean> {
  const { siigoCreditNoteId, siigoInvoiceId, creditNoteStatus } = creditNote;
  const outcome = creditNoteDianOutcome(creditNoteStatus);
  if (outcome === "accepted") return markCreditNoteResolved(attempt, siigoCreditNoteId, client);
  console.error("[credit_note_claims] nota crédito no aceptada por la DIAN:", attempt.provetCreditNoteId, siigoCreditNoteId, creditNoteStatus);
  const reason = creditNoteNotAcceptedMessage(siigoCreditNoteId, siigoInvoiceId, creditNoteStatus).slice(0, 500);
  return closeAs(attempt, outcome === "rejected" ? "rejected" : "unknown", siigoCreditNoteId, reason, client);
}

/**
 * The call failed without proving nothing was created. Keep blocking. Returns
 * whether the claim was still this attempt's (M.2b).
 */
export async function markCreditNoteUnknown(attempt: CreditNoteAttempt, reason: string): Promise<boolean> {
  const { where, values } = attemptWhere(attempt, [reason.slice(0, 500)]);
  const result = await getPool().query(
    `UPDATE credit_note_claims
     SET status = 'unknown', resolved_at = now(), last_error = $4
     WHERE ${where}`,
    values,
  );
  return Boolean(result.rowCount);
}

/**
 * ONLY when Siigo provably created nothing (a 4xx that is not a duplicate).
 * M.2b — only this attempt's own `pending` claim: never another request's.
 */
export async function releaseCreditNoteClaim(attempt: CreditNoteAttempt): Promise<boolean> {
  const { where, values } = attemptWhere(attempt, []);
  const result = await getPool().query(`DELETE FROM credit_note_claims WHERE ${where}`, values);
  return Boolean(result.rowCount);
}

/** Every claim, for the queue. */
export async function listCreditNoteClaims(): Promise<CreditNoteClaim[]> {
  const result = await getPool().query<CreditNoteClaimRow>(`SELECT ${COLUMNS} FROM credit_note_claims ORDER BY claimed_at ASC`);
  return result.rows.map(rowToClaim);
}

/** Claims an admin may need to act on: everything not cleanly resolved. */
export async function listOpenCreditNoteClaims(): Promise<CreditNoteClaim[]> {
  const result = await getPool().query<CreditNoteClaimRow>(
    `SELECT ${COLUMNS} FROM credit_note_claims WHERE status <> 'resolved' ORDER BY claimed_at ASC`,
  );
  return result.rows.map(rowToClaim);
}

export type CreditNoteClaimReleaseOutcome = "released" | "not_found" | "refused_resolved" | "refused_in_flight";
/**
 * Task 3.6 (D5) — a release carries the row it deleted: the state, the Siigo
 * document and the consultation that motivated it would otherwise vanish with
 * the row (`credit_note_claim.admin_release`).
 */
export type CreditNoteClaimReleaseResult =
  | {
      outcome: "released";
      previous: { status: CreditNoteClaimStatus; siigoCreditNoteId: string | null; originalConsultationId: string };
    }
  /** M.3 — a `pending` claim younger than `ADMIN_RELEASE_IN_FLIGHT_MINUTES` (database clock). */
  | { outcome: "refused_in_flight"; minutesSinceStart: number }
  | { outcome: Exclude<CreditNoteClaimReleaseOutcome, "released" | "refused_in_flight"> };

/**
 * Admin unblock for a stuck `pending`/`unknown`/`rejected`. `resolved` is NOT releasable:
 * that row is the only record that a DIAN document exists for this Provet
 * credit note, and deleting it re-opens a second emission. Task 4.10 — same
 * for an `unknown` pinned to a Siigo document (returned without a DIAN
 * `Accepted`: it exists and may be declared). Task 11.9b — same for a
 * `rejected` one pinned to a document: it stays in Siigo, the clinic may resend
 * it, and the DIAN pass moves the claim to `resolved` once accepted (11.9);
 * released, that credit would count in no cap and a second note could pass.
 */
export async function releaseCreditNoteClaimAsAdmin(provetCreditNoteId: string): Promise<CreditNoteClaimReleaseResult> {
  // Task 3.6 — `RETURNING` reads the deleted row in the same statement: a
  // SELECT first would report a state another request may have changed since.
  const deleted = await getPool().query<{ status: string; siigo_credit_note_id: string | null; original_consultation_id: string }>(
    // M.3 (§16.3-B) — a `pending` younger than the in-flight window may still be on its way to Siigo
    // (`maxDuration` 300 s): deleting it lets another PC emit a second credit note (E8). `claimed_at` is the
    // attempt's start (`now()` of each acquisition). `unknown` without a document stays a manual call (Q5 of
    // §16.6: there is no reconciler for partial credit notes).
    `DELETE FROM credit_note_claims
     WHERE provet_credit_note_id = $1 AND status <> 'resolved'
       AND NOT (status IN ('unknown', 'rejected') AND siigo_credit_note_id IS NOT NULL)
       AND NOT (status = 'pending' AND claimed_at > now() - $2::int * interval '1 minute')
     RETURNING status, siigo_credit_note_id, original_consultation_id`,
    [provetCreditNoteId, ADMIN_RELEASE_IN_FLIGHT_MINUTES],
  );
  const row = deleted.rows[0];
  if (row) {
    return {
      outcome: "released",
      previous: {
        status: row.status as CreditNoteClaimStatus,
        siigoCreditNoteId: row.siigo_credit_note_id,
        originalConsultationId: row.original_consultation_id,
      },
    };
  }
  const existing = await getPool().query<{ status: string; minutes_since_start: number | string; in_flight: boolean }>(
    `SELECT status, floor(extract(epoch FROM (now() - claimed_at)) / 60) AS minutes_since_start,
       (status = 'pending' AND claimed_at > now() - $2::int * interval '1 minute') AS in_flight
     FROM credit_note_claims WHERE provet_credit_note_id = $1`,
    [provetCreditNoteId, ADMIN_RELEASE_IN_FLIGHT_MINUTES],
  );
  const current = existing.rows[0];
  if (!current) return { outcome: "not_found" };
  if (current.in_flight || current.status === "pending") {
    return { outcome: "refused_in_flight", minutesSinceStart: Math.max(0, Number(current.minutes_since_start)) };
  }
  return { outcome: "refused_resolved" };
}
