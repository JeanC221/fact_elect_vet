import { writeAuditEvent } from "@/services/auditLog";
import { applyInvoiceStampRead, leaseDianCandidates, MAX_DIAN_LEASE, recordInvoiceStampErrors, releaseDianLease, statusRawForStore, type DianLease } from "@/services/dianStatusStore";
import { applyCreditNoteStampRead } from "@/services/dianCreditNoteStore";
import { readCreditNoteStamp, readInvoiceStamp, readStampErrors, type StampReadResult as Read } from "@/services/siigoDianStatus";
import { RateLimitWait, ReconciliationBudgetExhaustedError } from "@/services/invoiceReconciliation";
import { SiigoApiError } from "@/services/siigoApi";
import type { SiigoAuthResult } from "@/services/siigoAuth";
import type { Deadline } from "@/services/httpTimeout";
import type { DianRefreshTrigger, ReconcileRunCode, ReconcileTrigger } from "@/mappers/auditEvent";

/**
 * Task 11.8 — one DIAN status refresh pass over invoices and (11.9) credit
 * notes (`docs/AUDIT_REPORT.md` §10.2-F), run by the T6 endpoint after the
 * claims, on what they left of the Siigo cap. Lease (11.7) → 1 GET of the stamp (11.5) → decide and write
 * (11.4 through 11.7; a credit note through `dianCreditNoteStore`, which also
 * closes its claim) → `/stamp/errors` only for an invoice now `Rejected` without
 * them → one `dian.refresh` per document read. Same rules as T6: no document is
 * started with less than `MIN_DOC_BUDGET_MS` left, the first Siigo failure other
 * than a 404 ends the pass, and every leased row Siigo did not answer for (not
 * reached, or the read that failed) is given back, so it keeps the point it was
 * due at (11.7). The text of `/stamp/errors` goes to `invoices` only, never to
 * `audit_events`. Never throws on a Siigo or database failure.
 */

/** §10.2-F — no document is started with less than this left (two 30 s-capped GETs share it with the writes). */
export const MIN_DOC_BUDGET_MS = 20_000;
/** Kept out of every Siigo read: the writes and the audit event of the document being read. */
export const DIAN_WRITE_RESERVE_MS = 5_000;

/** Who started it: a pass (actor `system`, or `admin` from the panel) or, task 11.12, a row's button (the session's role). */
/** T8 (8.12): `actorUserId` = the person behind an `admin`/`manual` run (the audit actor); `null`/absent = `system` or the shared login. */
type DianRefreshCaller =
  | { trigger: ReconcileTrigger; actorUserId?: string | null }
  | { trigger: "manual"; actor: "admin" | "employee" | "mapper"; actorUserId?: string | null };

export type DianRefreshOptions = DianRefreshCaller & {
  /** What the claims left of the pass's cap; ≤ 0 → nothing is leased and Siigo is not called. */
  maxSiigoRequests: number;
  /** Documents leased (≤ `MAX_DIAN_LEASE`). */
  maxDocs?: number;
  /**
   * Task 10.8 — a read Siigo answers 429 gets one wait (inside the deadline) and
   * one more GET, counted in `siigoRequests` and only while under the cap. For
   * the button, where a person waits; a scheduled pass ends on the 429 (§8.2-C.7).
   */
  rateLimitWait?: boolean;
};

export interface DianRefreshDeps {
  /** The pass's token (shared with the claims); called only when a document is about to be read. */
  getSiigo: () => Promise<SiigoAuthResult>;
  deadline: Deadline;
  /** Task 11.12 — the documents to read instead of the schedule's (`leaseDianCandidates`): the button's one row. */
  lease?: (limit: number) => Promise<DianLease[]>;
}

export interface DianRefreshSummary {
  /** Documents Siigo answered for (found or 404). */
  checked: number;
  accepted: number;
  rejected: number;
  /** `checked` minus the transitions: still Draft/Rejected, unknown, 404, anomaly, row changed. */
  unresolved: number;
  siigoRequests: number;
  /** Why the pass ended before every leased document; null = it read them all. */
  stop: ReconcileRunCode | null;
}

/** `anomaly`: written, but a person must look (11.9: a credit note accepted whose claim did not close). */
type Outcome = { code: string; transition: boolean; anomaly?: boolean; statusRaw?: string | null };

export async function runDianRefresh(options: DianRefreshOptions, deps: DianRefreshDeps): Promise<DianRefreshSummary> {
  const summary: DianRefreshSummary = { checked: 0, accepted: 0, rejected: 0, unresolved: 0, siigoRequests: 0, stop: null };
  const cap = Math.max(0, Math.floor(options.maxSiigoRequests));
  const maxDocs = options.maxDocs ?? MAX_DIAN_LEASE;
  if (!Number.isInteger(maxDocs) || maxDocs < 1) throw new RangeError(`Máximo de documentos DIAN inválido: ${maxDocs}`);
  if (cap === 0) return summary;
  // Leasing stamps `dian_checked_at`: without time to read, a row would only lose its point.
  if (deps.deadline.remainingMs() < MIN_DOC_BUDGET_MS) return { ...summary, stop: "deadline" };
  // Task 10.8 — the retried GET counts against the cap like any other; at the cap there is no retry.
  const countRetry = (): boolean => {
    if (summary.siigoRequests >= cap) return false;
    summary.siigoRequests++;
    return true;
  };
  const readWait = (): RateLimitWait | undefined => (options.rateLimitWait ? new RateLimitWait(undefined, countRetry) : undefined);
  const siigoDeadline: Deadline = {
    remainingMs: () => Math.max(0, deps.deadline.remainingMs() - DIAN_WRITE_RESERVE_MS),
    expired: () => deps.deadline.remainingMs() - DIAN_WRITE_RESERVE_MS <= 0,
  };
  let leases: DianLease[];
  try {
    leases = await (deps.lease ?? leaseDianCandidates)(Math.min(maxDocs, MAX_DIAN_LEASE, cap));
  } catch (err) {
    console.error("[dian] no se pudieron arrendar los documentos a consultar:", err);
    return { ...summary, stop: "database_unavailable" };
  }
  let token: SiigoAuthResult | null = null;
  const unread: DianLease[] = [];
  for (const lease of leases) {
    if (summary.stop === null && summary.siigoRequests >= cap) summary.stop = "siigo_cap";
    if (summary.stop === null) {
      try {
        token ??= await deps.getSiigo();
      } catch (err) {
        console.error("[dian] no se pudo autenticar con Siigo; la pasada DIAN termina:", err);
        summary.stop = "siigo_auth";
      }
    }
    // Checked after the token: fetching it can take the time the read needed.
    if (summary.stop === null && deps.deadline.remainingMs() < MIN_DOC_BUDGET_MS) summary.stop = "deadline";
    if (summary.stop !== null || token === null) {
      unread.push(lease);
      continue;
    }
    let read: Read;
    try {
      summary.siigoRequests++;
      const reader = lease.kind === "invoice" ? readInvoiceStamp : readCreditNoteStamp;
      read = await reader(lease.invoiceId, token.accessToken, token.partnerId, siigoDeadline, readWait());
    } catch (err) {
      console.error("[dian] falló la consulta del estado DIAN; la pasada DIAN termina:", err);
      summary.stop = siigoStop(err);
      unread.push(lease);
      await audit(options, lease, { code: summary.stop, transition: false });
      continue;
    }
    summary.checked++;
    let outcome: Outcome;
    try {
      outcome = await settle(lease, read, token, cap, siigoDeadline, summary, readWait());
    } catch (err) {
      // One UPDATE (or one transaction): nothing was written, so the row is given back like an unanswered one.
      console.error("[dian] no se pudo guardar el estado DIAN; la pasada DIAN termina:", err);
      summary.stop = "database_unavailable";
      unread.push(lease);
      outcome = { code: "database_unavailable", transition: false };
    }
    if (!outcome.transition) summary.unresolved++;
    await audit(options, lease, outcome);
  }
  await releaseUnread(unread);
  return summary;
}

function audit(caller: DianRefreshCaller, lease: DianLease, outcome: Outcome): Promise<void> {
  const trigger: DianRefreshTrigger = caller.trigger;
  return writeAuditEvent({
    event: "dian.refresh",
    outcome: outcome.transition && !outcome.anomaly ? "ok" : "uncertain",
    actor_role: caller.trigger === "manual" ? caller.actor : caller.trigger === "admin" ? "admin" : "system",
    actor_user_id: caller.actorUserId ?? null,
    code: outcome.code,
    document_id: lease.invoiceId,
    detail: { previousStatus: lease.status, statusRaw: outcome.statusRaw ?? undefined, trigger, kind: lease.kind },
  });
}

/** Write one answer; then, for an invoice now `Rejected` without them, read and store `/stamp/errors` if the cap allows. */
async function settle(
  lease: DianLease,
  read: Read,
  token: SiigoAuthResult,
  cap: number,
  siigoDeadline: Deadline,
  summary: DianRefreshSummary,
  wait: RateLimitWait | undefined,
): Promise<Outcome> {
  if (read.kind === "not_found") return { code: "not_found", transition: false };
  const statusRaw = statusRawForStore(read.stamp);
  if (lease.kind !== "invoice") {
    const note = await applyCreditNoteStampRead(lease, read.stamp);
    if (note.write !== null) summary[note.write]++;
    return { code: note.code, transition: note.write !== null, anomaly: note.anomaly, statusRaw };
  }
  const { decision, outcome } = await applyInvoiceStampRead({ invoiceId: lease.invoiceId, previous: lease.status }, read.stamp);
  if (outcome === "row_changed") return { code: "row_changed", transition: false, statusRaw };
  if (outcome === "accepted") summary.accepted++;
  if (outcome === "rejected") summary.rejected++;
  const nowRejected = outcome === "rejected" || (decision.code === "already_rejected" && !lease.hasErrors);
  // No room → the next pass (a `Rejected` row with no errors is read again in 24 h).
  if (nowRejected && summary.siigoRequests < cap && !siigoDeadline.expired() && summary.stop === null) {
    summary.siigoRequests++;
    let text: string | null = null;
    try {
      text = await readStampErrors(lease.invoiceId, token.accessToken, token.partnerId, siigoDeadline, wait);
    } catch (err) {
      // A 404 is an answer with nothing to show; any other failure ends the pass (the transition stays written).
      if (!(err instanceof SiigoApiError && err.status === 404)) {
        console.error("[dian] falló la lectura de /stamp/errors; la pasada DIAN termina:", err);
        summary.stop = siigoStop(err);
      }
    }
    if (text !== null) {
      try {
        await recordInvoiceStampErrors(lease.invoiceId, text);
      } catch (err) {
        console.error("[dian] no se pudo guardar el detalle del rechazo; la pasada DIAN termina:", err);
        summary.stop = "database_unavailable";
      }
    }
  }
  return { code: decision.code, transition: outcome === "accepted" || outcome === "rejected", statusRaw };
}

const siigoStop = (err: unknown): ReconcileRunCode => (err instanceof ReconciliationBudgetExhaustedError ? "deadline" : "siigo_error");

/** §11.7 — give back every leased row not read, so it keeps the point it was due at. */
async function releaseUnread(leases: readonly DianLease[]): Promise<void> {
  for (const lease of leases) {
    try {
      await releaseDianLease(lease);
    } catch (err) {
      console.error(`[dian] no se pudo liberar el arriendo de ${lease.invoiceId}:`, err);
    }
  }
}
