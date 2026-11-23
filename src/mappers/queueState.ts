import { attemptOlderThan, clampMinutes, MIN_AGE_FLOOR_MINUTES } from "@/mappers/claimReconciliation";
import type { CredentialRole } from "@/services/auth";
import type { BillingCutoffClass } from "@/mappers/billingCutoff";

/**
 * Task 5.3 — the billing state of one queue row (`docs/AUDIT_REPORT.md` §9.2-B).
 * Pure: no I/O, no clock of its own — `now` is the server's (Postgres) clock that 5.4 reads.
 *
 * Precedence: claim > history without a claim > soft lock > pending. The claim is the only real
 * lock; the soft lock only turns a billable row into EN_EDICION (rows 2 and 13) and is dropped
 * everywhere else, so it can never hide, unblock or block a claim state.
 *
 * An unrecognised claim status is ERROR (row 14), never "no claim": it may already hold a DIAN document.
 */

export type QueueState = "PENDIENTE" | "EN_EDICION" | "EN_PROCESO" | "FACTURADO" | "ERROR" | "FUERA_DE_CORTE" | "DESCARTADA";

/** §9.2-B `reason` column; `editing_elsewhere` is row 2 (no billing context to report). */
export type QueueStateReason =
  | "editing_elsewhere"
  | "legacy_history"
  | "emitting"
  | "orphan_pending"
  | "unknown"
  | "history_missing"
  | "dian_rejected"
  | "dian_pending"
  | "annulling"
  | "orphan_annulling"
  | "annulment_unconfirmed"
  | "rebill"
  | "unknown_status"
  | "before_billing_start"
  | "finalized_at_unknown";

/** The `invoice_claims` columns the rule reads (5.4 returns them raw). */
export interface QueueClaimInput {
  /** Typed as text on purpose: row 14 handles a status this code does not know. */
  status: string;
  invoiceId: string | null;
  lastError: string | null;
  /** `NOT NULL` since 6.2: start of the current emission or annulment attempt. */
  attemptStartedAt: Date;
  /** M.6a — `display_name` of whoever started that attempt; `null`/absent = shared login, system or pre-T8. */
  attemptName?: string | null;
  /** PC6 — the caller's own person started it, on THIS or another PC (the claim stores no puesto). Decoration only. */
  attemptSameUser?: boolean;
}

export interface QueueHistoryInput {
  /** Any `invoices` row for the consultation, whatever its status. */
  hasRows: boolean;
  /** Status of the `invoices` row whose `invoice_id` is the claim's; `null` = no such row. */
  claimRowStatus: string | null;
  /**
   * Task 11.13 — `stamp_requested` of that same row. `true` = `stamp.send` was
   * asked, so a `Draft` there is waiting on the DIAN; `null`/absent = unknown
   * (legacy row, repair) or no such row — never read as «sent».
   */
  claimRowStampRequested?: boolean | null;
}

export interface QueueLockInput {
  role: CredentialRole;
  since: Date;
  until: Date;
  /** `editing_by` = the caller's `X-Device-Id`, compared by the server (§9.2-C). */
  mine: boolean;
  /** `display_name` of the OTHER workstation's person; `null` for the shared login, a pre-T8 lock or our own. */
  name?: string | null;
  /** PC6 — the holder is the caller's person on ANOTHER workstation. */
  sameUser?: boolean;
}

export interface QueueStateInput {
  claim: QueueClaimInput | null;
  history: QueueHistoryInput;
  lock: QueueLockInput | null;
  now: Date;
  /** `RECONCILE_MIN_AGE_MINUTES`; clamped to T6's floor exactly as the reconciler does. */
  minAgeMinutes: number;
  /** F.2 — `rowCutoffClass` of the row; `null`/absent = the cutoff rule does not apply. */
  cutoff?: BillingCutoffClass | null;
}

export interface QueueRowState {
  state: QueueState;
  reason: QueueStateReason | null;
  /** Staff-facing Spanish detail without clock times: the UI formats `since`. */
  message: string | null;
  /** The claim's invoice. Never set for row 13: `markClaimAnnulled` overwrote it. */
  invoiceId?: string;
  /** Row 13 only: the credit note that voided the invoice (`invoice_claims.invoice_id` after annulment). */
  creditNoteId?: string;
  since?: Date;
  /**
   * M.6a — who started the attempt still in flight (EN_PROCESO, and its orphan ERROR rows).
   * Absent when nobody is named: the desk says «otro puesto» (§16.6 Q6). A name, never an id.
   */
  attemptName?: string;
  /** PC6 — in-flight rows only: the caller's person started that attempt (this PC or another). */
  attemptSameUser?: boolean;
  /** Only where the lock counts (rows 1–3 and 13); `sameUser` (PC6) is never true for `mine`. No id leaves the server. */
  editing?: { mine: boolean; role: CredentialRole; until: Date; name: string | null; sameUser: boolean };
}

/** «Facturar» enabled; EN_EDICION is enabled with a warning (§9.2-E). */
export function canBill(state: QueueState): boolean {
  return state === "PENDIENTE" || state === "EN_EDICION";
}

/** A `last_error` is free text from Siigo/the routes: keep the queue cell bounded. */
export const MAX_MESSAGE_LENGTH = 200;

const ROLE_LABEL: Record<CredentialRole, string> = { admin: "admin", employee: "recepción", mapper: "mapeo" };

/** Whitespace-collapsed and bounded; blank → `fallback`. Cuts by code point, never inside a surrogate pair. */
function trimMessage(text: string | null, fallback: string): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  if (!flat) return fallback;
  const chars = Array.from(flat);
  return chars.length > MAX_MESSAGE_LENGTH ? `${chars.slice(0, MAX_MESSAGE_LENGTH - 1).join("")}…` : flat;
}

function assertDate(value: Date, what: string): void {
  if (Number.isNaN(value.getTime())) throw new RangeError(`${what} inválido.`);
}

function withInvoice(row: QueueRowState, invoiceId: string | null): QueueRowState {
  return invoiceId ? { ...row, invoiceId } : row;
}

/** Rows 1–3 and 13: a billable row, unless another workstation holds a live lock. */
function billable(base: QueueRowState, lock: QueueLockInput | null, now: Date): QueueRowState {
  if (!lock || lock.until.getTime() <= now.getTime()) return base;
  const editing = { mine: lock.mine, role: lock.role, until: lock.until, name: lock.mine ? null : (lock.name ?? null), sameUser: !lock.mine && lock.sameUser === true };
  if (lock.mine) return { ...base, editing };
  return {
    ...base,
    state: "EN_EDICION",
    reason: "editing_elsewhere",
    message: `Abierta en otro puesto (${ROLE_LABEL[lock.role]})`,
    since: lock.since,
    editing,
  };
}

/** M.6a — the reasons whose attempt may still be running: only these name who started it. */
const IN_FLIGHT_REASONS: ReadonlySet<QueueStateReason> = new Set(["emitting", "orphan_pending", "annulling", "orphan_annulling"]);

/** M.6a — name bounded like any cell, blank stays absent («otro puesto»); PC6 adds `attemptSameUser`. */
function fromClaim(claim: QueueClaimInput, history: QueueHistoryInput, stale: boolean): QueueRowState {
  const row = fromClaimStatus(claim, history, stale);
  if (row.reason === null || !IN_FLIGHT_REASONS.has(row.reason)) return row;
  const name = trimMessage(claim.attemptName ?? null, "");
  return { ...row, ...(name ? { attemptName: name } : {}), attemptSameUser: claim.attemptSameUser === true };
}

function fromClaimStatus(claim: QueueClaimInput, history: QueueHistoryInput, stale: boolean): QueueRowState {
  const since = claim.attemptStartedAt;
  switch (claim.status) {
    case "pending":
      return stale
        ? { state: "ERROR", reason: "orphan_pending", message: "Emisión sin confirmar; la revisión automática está en curso", since }
        : { state: "EN_PROCESO", reason: "emitting", message: "Emitiéndose", since };
    case "unknown":
      return withInvoice(
        {
          state: "ERROR",
          reason: "unknown",
          message: trimMessage(claim.lastError, "El resultado de la emisión no se pudo confirmar"),
        },
        claim.invoiceId,
      );
    case "emitted": {
      const id = claim.invoiceId;
      if (history.claimRowStatus === "Rejected") {
        return withInvoice(
          { state: "ERROR", reason: "dian_rejected", message: id ? `La DIAN rechazó la factura ${id}` : "La DIAN rechazó la factura" },
          id,
        );
      }
      // Task 11.13 — still invoiced (`canBill` unchanged): only the reason says the DIAN has not answered.
      if (history.claimRowStatus === "Draft" && history.claimRowStampRequested === true) {
        return withInvoice(
          { state: "FACTURADO", reason: "dian_pending", message: id ? `Facturada (${id}); pendiente de la DIAN` : "Facturada; pendiente de la DIAN" },
          id,
        );
      }
      if (history.claimRowStatus === null) {
        return withInvoice({ state: "FACTURADO", reason: "history_missing", message: "Facturada (registro pendiente de reparar)" }, id);
      }
      return withInvoice({ state: "FACTURADO", reason: null, message: null }, id);
    }
    case "annulling":
      // Task 4.9 — a reason on `annulling` is a credit note the DIAN did not
      // accept: the invoice is still alive, and nothing is in flight.
      if (claim.lastError !== null) {
        return withInvoice(
          {
            state: "FACTURADO",
            reason: "annulment_unconfirmed",
            message: trimMessage(claim.lastError, "La nota crédito no fue aceptada; la factura sigue vigente"),
          },
          claim.invoiceId,
        );
      }
      if (!stale) return withInvoice({ state: "EN_PROCESO", reason: "annulling", message: "Anulación en curso", since }, claim.invoiceId);
      // The reconciler skips an `annulling` without its invoice (`notOurs`): do not promise a review.
      return withInvoice(
        {
          state: "ERROR",
          reason: "orphan_annulling",
          message: claim.invoiceId
            ? "Anulación sin confirmar; la revisión automática está en curso"
            : "Anulación sin confirmar; requiere revisión manual en Emisiones bloqueadas",
          since,
        },
        claim.invoiceId,
      );
    case "annulled": {
      // `markClaimAnnulled` stores the credit note's id in `invoice_id`; the voided invoice's id is gone.
      const creditNoteId = claim.invoiceId;
      const row: QueueRowState = {
        state: "PENDIENTE",
        reason: "rebill",
        message: creditNoteId ? `Factura anulada (nota crédito ${creditNoteId}); puede refacturarse` : "Factura anulada; puede refacturarse",
      };
      return creditNoteId ? { ...row, creditNoteId } : row;
    }
    default:
      return {
        state: "ERROR",
        reason: "unknown_status",
        message: "Estado desconocido: no la facture; avise a Administración",
      };
  }
}

/**
 * F.2 (§19.2-A) — the cutoff only takes a row OUT of billing: it replaces the billable outcomes
 * (PENDIENTE, `rebill` included, and EN_EDICION) and leaves claim/history states alone.
 * `creditNoteId` and `editing` (a soft lock still held) are facts, so they are kept.
 */
const CUTOFF_ROWS: Record<Exclude<BillingCutoffClass, "after">, QueueRowState> = {
  before: {
    state: "FUERA_DE_CORTE",
    reason: "before_billing_start",
    message: "Finalizada en Provet antes del inicio de la app; se factura en Siigo Nube",
  },
  unknown: {
    state: "FUERA_DE_CORTE",
    reason: "finalized_at_unknown",
    message: "Sin fecha de finalización en Provet; no se puede facturar aquí",
  },
};

/** §9.2-B for one row, then the billing cutoff (F.2). */
export function queueRowState(input: QueueStateInput): QueueRowState {
  const row = claimLockState(input);
  const cutoff = input.cutoff ?? null;
  if (cutoff === null || cutoff === "after" || !canBill(row.state)) return row;
  const { creditNoteId, editing } = row;
  return { ...CUTOFF_ROWS[cutoff], ...(creditNoteId ? { creditNoteId } : {}), ...(editing ? { editing } : {}) };
}

function claimLockState(input: QueueStateInput): QueueRowState {
  const { claim, history, lock, now } = input;
  assertDate(now, "Hora del servidor");
  if (lock) {
    assertDate(lock.since, "Inicio del bloqueo");
    assertDate(lock.until, "Vencimiento del bloqueo");
  }
  const minAge = clampMinutes(input.minAgeMinutes, MIN_AGE_FLOOR_MINUTES, "Antigüedad mínima");

  if (claim) {
    assertDate(claim.attemptStartedAt, "Inicio del intento");
    const row = fromClaim(claim, history, attemptOlderThan(claim.attemptStartedAt, now, minAge));
    return claim.status === "annulled" ? billable(row, lock, now) : row;
  }
  if (history.hasRows) {
    // B9 — no claim to guard it: offering it would let `acquireInvoiceClaim` stamp a second invoice.
    return { state: "FACTURADO", reason: "legacy_history", message: "Facturada" };
  }
  return billable({ state: "PENDIENTE", reason: null, message: null }, lock, now);
}
