import { UNHANDLED_EXCEPTION_CODE, type AuditDescriber, type AuditOutcome } from "@/mappers/auditEvent";
import { documentKeySchema } from "@/mappers/documentKey";
import { canBill, type QueueRowState } from "@/mappers/queueState";
import { dismissBlockedOutcome } from "@/mappers/dismissalGate";

/**
 * Plan V · V3.2 (`docs/PLAN_VENTAS_MOSTRADOR.md` P3, D-4) — «Ya está en Siigo»
 * (descartar) y «Volver a la lista» (restaurar). Pure. A dismissal is a local
 * note of the queue (`queue_dismissals`, `docs/sql/SQL_V_descartes.sql`):
 * nothing is written to Provet or Siigo. Any session may do either (Q5); the
 * audit keeps who did (`withAudit` sets the person from the session).
 */

/** The active dismissal of one row, as the cross reads it (`restored_at IS NULL`). */
export interface QueueDismissalInput {
  at: Date;
  /** `display_name` of whoever dismissed it; `null` = no name to show. A name, never an id. */
  name: string | null;
}

/**
 * The dismissal only takes a BILLABLE row out of billing (PENDIENTE, `rebill`
 * included, and EN_EDICION), like the cutoff (F.2). A claim or history state
 * is a fiscal fact and always wins: a dismissed row that got invoiced still
 * shows FACTURADO. `since` = when it was dismissed; the UI formats it.
 */
export function applyDismissal(row: QueueRowState, dismissal: QueueDismissalInput | null | undefined): QueueRowState {
  if (!dismissal || !canBill(row.state)) return row;
  if (!(dismissal.at instanceof Date) || Number.isNaN(dismissal.at.getTime())) {
    throw new RangeError("Fecha de descarte inválida en el estado de la cola.");
  }
  const name = dismissal.name?.trim();
  return { state: "DESCARTADA", reason: null, message: name ? `Descartada por ${name}` : "Descartada", since: dismissal.at };
}

/** What `dismissQueueRow` reads back: the ACTIVE dismissal after the write; `fresh` = this call wrote it. */
export interface DismissRow {
  dismissed_at: Date;
  dismissed_name: string | null;
  fresh: boolean;
}

/** What `restoreQueueRow` reads back; `undefined` = the invoice was never dismissed. */
export interface RestoreRow {
  restored_at: Date;
  fresh: boolean;
}

/** V3.3 — a claim forbade the dismissal (`claimBlocksDismissal`); nothing was written. */
export interface DismissBlocked {
  blockedBy: string;
}

export interface DismissalOutcome {
  status: 200 | 404 | 409;
  body: Record<string, unknown>;
}

/** Already dismissed ⇒ 200 with the ORIGINAL date and person (idempotent: two PCs clicking is not an error). A claim ⇒ 409 (V3.3). */
export function dismissOutcome(row: DismissRow | DismissBlocked | undefined): DismissalOutcome {
  // Fail loudly: the upsert either wrote the row or found it active (same key, no delete path).
  if (!row) throw new Error("descarte: la fila no quedó descartada");
  if ("blockedBy" in row) return dismissBlockedOutcome(row.blockedBy);
  return {
    status: 200,
    body: { dismissedAt: row.dismissed_at.toISOString(), dismissedBy: row.dismissed_name, alreadyDismissed: !row.fresh },
  };
}

export const NOT_DISMISSED_MESSAGE = "Esta factura no está descartada: ya está en la lista.";

/** Already back in the list ⇒ 200 idempotent; never dismissed ⇒ 404. */
export function restoreOutcome(row: RestoreRow | undefined): DismissalOutcome {
  if (!row) return { status: 404, body: { error: { code: "not_dismissed", message: NOT_DISMISSED_MESSAGE } } };
  return { status: 200, body: { restoredAt: row.restored_at.toISOString(), alreadyRestored: !row.fresh } };
}

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function keyOf(raw: unknown): string | null {
  const parsed = documentKeySchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Shared shape: the invoice key goes in `consultation_id` (D-1); no `detail`, never a name or an email. */
function describe(event: string, key: string | null, status: number | null, response: unknown, okCodes: [fresh: string, again: string], againField: string) {
  const base = { event, http_status: status, consultation_id: key };
  if (status === null) return { ...base, outcome: "uncertain" as AuditOutcome, code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  if (status === 200) return { ...base, outcome: "ok" as AuditOutcome, code: body[againField] === true ? okCodes[1] : okCodes[0] };
  const code = asRecord(body.error).code;
  const outcome: AuditOutcome = status >= 400 && status < 500 ? "blocked" : "failed";
  return { ...base, outcome, code: typeof code === "string" ? code : null };
}

/** Audit of `POST /api/queue-dismissals` (body `{ documentKey }`). */
export const describeQueueDismiss: AuditDescriber = ({ request, status, response }) =>
  describe("queue.dismiss", keyOf(asRecord(request).documentKey), status, response, ["dismissed", "already_dismissed"], "alreadyDismissed");

/** Audit of `DELETE /api/queue-dismissals?documentKey=…`. */
export const describeQueueRestore: AuditDescriber = ({ query, status, response }) =>
  describe("queue.restore", keyOf(query?.documentKey), status, response, ["restored", "already_restored"], "alreadyRestored");
