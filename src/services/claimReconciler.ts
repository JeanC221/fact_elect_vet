import { getPool } from "@/services/db";
import { writeAuditEvent } from "@/services/auditLog";
import { closeAnnulmentClaim } from "@/services/invoiceClaims";
import { InvalidHistoryEntryError, insertHistoryRow, writeAnnulmentRows } from "@/services/invoiceHistoryStore";
import {
  listHistoryOrphans,
  prepareInvoiceRowFromSiigo,
  readPaymentMappings,
  repairHistoryOrphan,
  type OrphanKind,
  type RepairOutcome,
} from "@/services/invoiceHistoryRepair";
import {
  AmbiguousReconciliationError,
  MAX_RECONCILE_PAGES,
  ReconciliationBudgetExhaustedError,
  ReconciliationTruncatedError,
  buildEmissionMarker,
  isEmissionMarker,
  reconcileWindow,
  resolveMarker,
  scanInvoiceMarkers,
  type MarkerScan,
  type ReconcileWindow,
} from "@/services/invoiceReconciliation";
import {
  ReconciliationBudgetExhaustedError as CreditNoteBudgetExhaustedError,
  fetchCreditNoteDetail,
  findCreditNoteByInvoice,
} from "@/services/creditNoteReconciliation";
import { SiigoApiError } from "@/services/siigoApi";
import type { SiigoAuthResult } from "@/services/siigoAuth";
import type { Deadline } from "@/services/httpTimeout";
import {
  MAX_LEASE,
  closeFoundInvoice,
  inTransaction,
  leaseCandidates,
  lockClaimIdentity,
  markAmbiguous,
  recordAbsent,
  recordCheck,
  releaseAnnulmentIfProven,
  releaseIfProven,
  type ReconcileCandidate,
} from "@/services/claimReconciliationStore";
import {
  MIN_ABSENT_GAP_MINUTES,
  decideClaim,
  minAgeMinutesSetting,
  type ClaimDecision,
  type ClaimScan,
  type DecisionOptions,
  type ReconcileCode,
} from "@/mappers/claimReconciliation";
import type { ReconcileRunCode, ReconcileTrigger } from "@/mappers/auditEvent";
import type { DianRefreshSummary } from "@/services/dianRefresher";
import type { InvoiceHistoryEntry } from "@/mappers/invoiceHistory";
import { HISTORY_REPAIR_OUTCOMES } from "@/mappers/historyRepairOutcome";
import type { SiigoCreditNoteResponse } from "@/mappers/creditNote";
import type { PaymentMapping } from "@/mappers/catalogMapping";

/**
 * Task 6.7 — one bounded pass of the orphan-claim reconciliation
 * (`docs/AUDIT_REPORT.md` §8.2-C). Lease (6.5) → scan Siigo (6.4) → decide
 * (6.6) → write through the store (6.5) → one `claim.reconcile` per claim and
 * one `ops.reconcile_run` per pass (§8.2-H), always, even with 0 candidates.
 *
 * Bounds, so a pass never competes with a live emission for Siigo's quota:
 * - every Siigo GET counts against `maxSiigoRequests` (12 in production, 4 in
 *   sandbox — `readSiigoRequestCap`); the token is not counted (cached per instance);
 * - no claim (or listing) is started with less than `minClaimBudgetMs` left
 *   (default 70 s), and Siigo never gets the last `writeReserveMs` (default
 *   30 s): they are kept for the writes and the audit events of the claims
 *   already scanned. The queue pass (6.10, 1 claim, 40 s) uses 20 s / 10 s;
 * - the first Siigo failure other than a truncated listing ends the pass
 *   (§8.2-C.7: a 429 must not become a burst of 429s). Claims already scanned
 *   are still decided with what was read; the rest stay leased and untouched.
 * A database failure after Siigo answered never throws: the claim stays as it
 * was (`persisted: false`) and the next pass reads Siigo again.
 */

/** §8.2-C.7 — Siigo GETs per pass (12 % of 100/min in production; sandbox allows 10/min). */
export const SIIGO_REQUEST_CAP = { production: 12, sandbox: 4 } as const;
/** §8.2-C.7 — one list page + one detail GET (30 s each) + the database, with margin. */
export const MIN_CLAIM_BUDGET_MS = 70_000;
/** Kept out of every Siigo lookup: up to 10 claim writes + audit events (≤ 3 s each) and `ops.reconcile_run`. */
export const WRITE_RESERVE_MS = 30_000;
/** §8.2-C.4 — a union of attempt windows wider than this is split. */
export const MAX_UNION_DAYS = 7;
/** Task 6.12 (§8.5-6) — history orphans (3a–3c) repaired per pass, after the claims, inside the same Siigo cap. */
export const MAX_HISTORY_REPAIRS = 2;
/** Task 6.12 — an orphan whose automatic repair did not succeed is not retried for this long (it would recur every pass). */
export const REPAIR_BACKOFF_HOURS = 24;

const DAY_MS = 86_400_000;
const OK_CODES: ReadonlySet<ReconcileCode> = new Set(["emitted", "annulled", "released", "annulment_released"]);
/**
 * `last_error` of an emission Siigo holds several documents for (the route's
 * 409 and `markAmbiguous`): the listing will keep showing them (an annulled
 * invoice is still listed), so scanning again only spends quota (§H 6.5).
 */
const KNOWN_AMBIGUOUS = /facturas con la (?:misma )?marca/i;

/** `RECONCILE_AUTO_RELEASE=on` (anything else = off, §8.5-1) and `RECONCILE_MIN_AGE_MINUTES`. */
export function reconcileSettings(env: Readonly<Record<string, string | undefined>> = process.env): DecisionOptions {
  return {
    autoRelease: env.RECONCILE_AUTO_RELEASE?.trim().toLowerCase() === "on",
    minAgeMin: minAgeMinutesSetting(env),
    absentGapMin: MIN_ABSENT_GAP_MINUTES,
  };
}

/** The cap for the configured mode (`credentials_config.mode`); unreadable or not `production` → the sandbox cap (the lower). */
export async function readSiigoRequestCap(): Promise<number> {
  try {
    const result = await getPool().query<{ mode: string }>("SELECT mode FROM credentials_config WHERE id = 1");
    return result.rows[0]?.mode === "production" ? SIIGO_REQUEST_CAP.production : SIIGO_REQUEST_CAP.sandbox;
  } catch (err) {
    console.error("[reconcile] no se pudo leer el modo de emisión; se usa el tope de sandbox:", err);
    return SIIGO_REQUEST_CAP.sandbox;
  }
}

export interface ReconcileRunOptions {
  trigger: ReconcileTrigger;
  /** T8 (8.12): the admin behind a `trigger: "admin"` pass, written as the audit actor; `system` passes have none. */
  actorUserId?: string | null;
  maxSiigoRequests: number;
  /** Claims leased in this pass (≤ `MAX_LEASE`); the queue trigger uses 1 (§8.2-G). */
  maxClaims?: number;
  /** Below this much time left, no claim is started. */
  minClaimBudgetMs?: number;
  /** Kept out of every Siigo lookup for the writes; defaults to `WRITE_RESERVE_MS` (sized for 10 claims). */
  writeReserveMs?: number;
  /** Defaults to `reconcileSettings()`. */
  settings?: DecisionOptions;
  /** History orphans repaired after the claims (task 6.12); defaults to `MAX_HISTORY_REPAIRS`, 0 = none. */
  maxHistoryRepairs?: number;
  /**
   * Task 11.8 — the DIAN refresh, run last, on what the claims and repairs left of the cap, with the pass's
   * token; only when nothing cut the pass. Its counts join `ops.reconcile_run`; it never changes the claims' result.
   */
  dianRefresh?: (left: { maxSiigoRequests: number; getSiigo: () => Promise<SiigoAuthResult> }) => Promise<DianRefreshSummary>;
}

export interface ReconcileDeps {
  /** Called at most once per pass, and only when a candidate needs Siigo. */
  getSiigo: () => Promise<SiigoAuthResult>;
  deadline: Deadline;
  now?: () => Date;
}

export interface ClaimReconcileResult {
  consultationId: string;
  previousStatus: string;
  code: ReconcileCode;
  /** The decision reached the database (false: database failure or `claim_changed`). */
  persisted: boolean;
  /** The Siigo document found for the claim, if any. */
  documentId: string | null;
}

/** Task 6.12 — one history-orphan repair attempted by the pass. */
export interface HistoryRepairResult {
  documentId: string;
  kind: OrphanKind;
  /** `repairHistoryOrphan`'s outcome, or `error` when it threw (Siigo or the database; nothing is assumed written). */
  outcome: RepairOutcome["outcome"] | "error";
}

export interface ReconcileRunSummary {
  trigger: ReconcileTrigger;
  candidates: number;
  /** Claims whose state or evidence changed (closed, ambiguous, absence recorded, released). */
  decided: number;
  /** Leased but not reached (the pass ended early). */
  skipped: number;
  siigoRequests: number;
  /** Why the pass ended early; null = it reached every candidate. */
  stop: ReconcileRunCode | null;
  results: ClaimReconcileResult[];
  /**
   * Task 6.12 — repairs attempted after the claims. Empty when the claims phase was cut (`stop` set) or no
   * orphan was due. The repair step never sets `stop`: it only runs on what the claims left of the cap and time.
   */
  historyRepairs: HistoryRepairResult[];
  /** Task 11.8 — the DIAN phase's counts; null when it did not run (no cap or time left, pass cut, not asked). */
  dian: DianRefreshSummary | null;
}

interface Pass {
  trigger: ReconcileTrigger;
  actorUserId: string | null;
  cap: number;
  minClaimBudgetMs: number;
  settings: DecisionOptions;
  deps: ReconcileDeps;
  /** `deps.deadline` minus the write reserve: what every Siigo lookup gets. */
  siigoDeadline: Deadline;
  now: () => Date;
  used: number;
  /** `catalog_mapping.payments`, read once per pass, on the first found invoice. */
  mappings: PaymentMapping[] | null;
  stop: ReconcileRunCode | null;
  token: SiigoAuthResult | null;
  results: ClaimReconcileResult[];
  decided: number;
  historyRepairs: HistoryRepairResult[];
  /** A repair's Siigo read failed: the step ended without `stop` (task 11.8 must not call Siigo again). */
  repairSiigoFailed: boolean;
}

/** What Siigo said about one claim, plus what the write needs. */
interface Scanned {
  scan: ClaimScan;
  documentId?: string;
  entry?: InvoiceHistoryEntry;
  creditNote?: SiigoCreditNoteResponse;
}

/** Room for one more claim: time and Siigo quota left, pass not cut. */
function canStart(pass: Pass): boolean {
  if (pass.stop) return false;
  if (pass.deps.deadline.remainingMs() < pass.minClaimBudgetMs) pass.stop = "deadline";
  else if (pass.used >= pass.cap) pass.stop = "siigo_cap";
  return pass.stop === null;
}

/** The pass's token, fetched once; a failure is the caller's to handle. */
const sharedToken = (pass: Pass) => async (): Promise<SiigoAuthResult> => (pass.token ??= await pass.deps.getSiigo());

async function siigoToken(pass: Pass): Promise<SiigoAuthResult | null> {
  if (pass.token) return pass.token;
  try {
    return await sharedToken(pass)();
  } catch (err) {
    console.error("[reconcile] no se pudo autenticar con Siigo; la pasada termina:", err);
    pass.stop = "siigo_auth";
    return null;
  }
}

/** Pages for one listing: one request is left for the detail GET when the cap allows it. */
const pagesFor = (pass: Pass): number => Math.max(1, Math.min(MAX_RECONCILE_PAGES, pass.cap - pass.used - 1));

/**
 * A failed lookup → the scan verdict. A truncated listing only leaves this
 * claim undecided; running out of time ends the pass; any other Siigo failure
 * (non-2xx, timeout, network, malformed answer) ends it too (§8.2-C.7). A
 * non-Siigo failure (the database, a bug) leaves the claim undecided only.
 */
function lookupFailure(pass: Pass, err: unknown): ClaimScan {
  if (err instanceof ReconciliationTruncatedError) return { kind: "failed", reason: "truncated" };
  if (err instanceof ReconciliationBudgetExhaustedError || err instanceof CreditNoteBudgetExhaustedError) {
    pass.stop ??= "deadline";
    return { kind: "failed", reason: "budget" };
  }
  console.error("[reconcile] falló una consulta de la reconciliación:", err);
  if (!(err instanceof SiigoApiError)) return { kind: "failed", reason: "http" };
  pass.stop ??= "siigo_error";
  return { kind: "failed", reason: err.code === "request_timeout" ? "timeout" : "http" };
}

const spanDays = (start: string, end: string): number => (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS;

/**
 * §8.2-C.4 — emission claims grouped so each group is ONE listing: the union
 * of their P5 windows, in attempt order, split when it would exceed 7 days.
 */
export function clusterByWindow(claims: readonly ReconcileCandidate[]): { window: ReconcileWindow; claims: ReconcileCandidate[] }[] {
  const sorted = [...claims].sort((a, b) => a.attemptStartedAt.getTime() - b.attemptStartedAt.getTime());
  const clusters: { window: ReconcileWindow; claims: ReconcileCandidate[] }[] = [];
  for (const claim of sorted) {
    const own = reconcileWindow(claim.attemptStartedAt);
    const last = clusters[clusters.length - 1];
    if (last && spanDays(last.window.start, own.end) <= MAX_UNION_DAYS) {
      last.window = { start: last.window.start, end: own.end > last.window.end ? own.end : last.window.end };
      last.claims.push(claim);
    } else {
      clusters.push({ window: own, claims: [claim] });
    }
  }
  return clusters;
}

/** One emission claim's verdict from its cluster's listing; a single match costs one detail GET. */
async function emissionVerdict(pass: Pass, claim: ReconcileCandidate, scan: MarkerScan, token: SiigoAuthResult): Promise<Scanned> {
  let hit;
  try {
    hit = resolveMarker(scan, buildEmissionMarker(claim.identity.idempotencyKey), claim.identity.consultationId);
  } catch (err) {
    if (err instanceof AmbiguousReconciliationError) return { scan: { kind: "ambiguous", count: err.matches } };
    return { scan: lookupFailure(pass, err) };
  }
  if (hit === null) return { scan: { kind: "absent" } };
  // A match seen in an incomplete listing still closes the claim (rule 1.10/C-7, §H 6.4): the document exists.
  const documentId = hit.id;
  if (!canStart(pass)) return { scan: { kind: "failed", reason: "budget" }, documentId };
  try {
    pass.mappings ??= await readPaymentMappings();
  } catch (err) {
    return { scan: lookupFailure(pass, err), documentId };
  }
  pass.used++;
  try {
    const prepared = await prepareInvoiceRowFromSiigo(
      documentId,
      claim.identity.consultationId,
      claim.attemptStartedAt,
      { getSiigo: async () => token, deadline: pass.siigoDeadline },
      pass.mappings,
    );
    if ("outcome" in prepared) {
      console.error("[reconcile]", prepared.detail);
      return { scan: { kind: "failed", reason: "http" }, documentId };
    }
    return { scan: { kind: "invoice_found", invoiceId: documentId }, documentId, entry: prepared.entry };
  } catch (err) {
    return { scan: lookupFailure(pass, err), documentId };
  }
}

/** Siigo ids of the invoice's partial credit notes (§8.2-C.5): never the full one being searched for. */
async function knownPartialCreditNotes(invoiceId: string): Promise<string[]> {
  const result = await getPool().query<{ siigo_credit_note_id: string }>(
    "SELECT siigo_credit_note_id FROM credit_note_claims WHERE siigo_invoice_id = $1 AND siigo_credit_note_id IS NOT NULL",
    [invoiceId],
  );
  return result.rows.map((row) => row.siigo_credit_note_id);
}

/** §8.2-C.5 — the full credit note of an `annulling` claim; null = the pass ended before Siigo was asked. */
async function annulmentVerdict(pass: Pass, claim: ReconcileCandidate, invoiceId: string): Promise<Scanned | null> {
  let excludeIds: string[];
  try {
    excludeIds = await knownPartialCreditNotes(invoiceId);
  } catch (err) {
    return { scan: lookupFailure(pass, err) };
  }
  const token = await siigoToken(pass);
  if (!token) return null;
  let found;
  try {
    found = await findCreditNoteByInvoice(invoiceId, token.accessToken, token.partnerId, pass.siigoDeadline, {
      window: reconcileWindow(claim.attemptStartedAt),
      excludeIds,
      excludePartialMarks: true,
      maxPages: pagesFor(pass),
      onRequest: () => {
        pass.used++;
      },
    });
  } catch (err) {
    if (err instanceof AmbiguousReconciliationError) return { scan: { kind: "ambiguous", count: err.matches } };
    return { scan: lookupFailure(pass, err) };
  }
  if (!found) return { scan: { kind: "absent" } };
  const documentId = found.id;
  if (!canStart(pass)) return { scan: { kind: "failed", reason: "budget" }, documentId };
  pass.used++;
  let creditNote: SiigoCreditNoteResponse;
  try {
    creditNote = await fetchCreditNoteDetail(documentId, token.accessToken, token.partnerId, pass.siigoDeadline);
  } catch (err) {
    return { scan: lookupFailure(pass, err), documentId };
  }
  if (creditNote.id !== documentId || creditNote.invoice?.id !== invoiceId) {
    console.error(`[reconcile] la nota crédito ${documentId} leída no es la buscada (id ${creditNote.id}, factura ${creditNote.invoice?.id ?? "?"}).`);
    return { scan: { kind: "failed", reason: "http" }, documentId };
  }
  return { scan: { kind: "credit_note_found", creditNoteId: documentId, creditNoteStatus: creditNote.status }, documentId, creditNote };
}

type Applied = { code: ReconcileCode; persisted: boolean; absentCount?: number };
const CHANGED: Applied = { code: "claim_changed", persisted: false };

/** The decision through the store; a database failure is `persisted: false`, never a throw. */
async function apply(pass: Pass, claim: ReconcileCandidate, decision: ClaimDecision, scanned: Scanned): Promise<Applied> {
  const { identity } = claim;
  const { action, code } = decision;
  try {
    switch (action.kind) {
      case "check":
        return (await recordCheck(identity)).outcome === "ok" ? { code, persisted: true } : CHANGED;
      case "close_invoice": {
        const entry = scanned.entry;
        if (!entry || entry.invoiceId !== action.invoiceId) throw new Error(`Fila de historial ausente para ${action.invoiceId}.`);
        // Claim transition + history row in ONE transaction (§8.2-D); a database failure leaves both untouched.
        try {
          const closed = await inTransaction(async (client) => {
            const result = await closeFoundInvoice(client, identity, action.invoiceId);
            // Task 8.11: the document is the attempt owner's; the system only confirmed it.
            if (result.outcome === "ok") await insertHistoryRow(client, entry, result.attemptBy);
            return result.outcome;
          });
          return closed === "ok" ? { code, persisted: true } : CHANGED;
        } catch (err) {
          if (!(err instanceof InvalidHistoryEntryError)) throw err;
          // Siigo's document yields no valid row, now or on any later pass: the claim is closed
          // alone (it protects a document that exists) and the row is left to the admin repair.
          console.error(`[reconcile] la factura ${action.invoiceId} no produce una fila de historial válida; se cierra solo el claim.`);
          const closed = await inTransaction((client) => closeFoundInvoice(client, identity, action.invoiceId));
          return closed.outcome === "ok" ? { code, persisted: false } : CHANGED;
        }
      }
      case "close_annulment": {
        const creditNote = scanned.creditNote;
        if (!creditNote || creditNote.id !== action.creditNoteId) throw new Error(`Nota crédito ausente para ${action.creditNoteId}.`);
        const closed = await inTransaction(async (client) => {
          const locked = await lockClaimIdentity(client, identity);
          if (!locked) return false;
          if (!(await closeAnnulmentClaim(identity.consultationId, action, client))) return false;
          // Same rows as `recordAnnulment`: the credit note's, and the original → `Annulled` only if `Accepted` (11.9a).
          // Task 8.11: both carry the annulment's owner (`attempt_by` of the locked `annulling` attempt).
          await writeAnnulmentRows(client, { consultationId: identity.consultationId, invoiceId: action.invoiceId }, creditNote, claim.attemptStartedAt, locked.attemptBy);
          return true;
        });
        return closed ? { code, persisted: true } : CHANGED;
      }
      case "mark_ambiguous":
        return (await markAmbiguous(identity, action.count)).outcome === "ok" ? { code, persisted: true } : CHANGED;
      case "record_absent": {
        const result = await recordAbsent(identity);
        if (result.outcome === "ok") return { code, persisted: true, absentCount: result.absentCount };
        return result.outcome === "unreliable_start" ? { code: "unreliable_start", persisted: true } : CHANGED;
      }
      case "release": {
        const release = identity.status === "annulling" ? releaseAnnulmentIfProven : releaseIfProven;
        const result = await release(identity, { absentGapMin: pass.settings.absentGapMin });
        if (result.outcome === "released") return { code, persisted: true, absentCount: 0 };
        // The locked row (database clock) did not prove it: this scan counted as one more absence.
        if (result.outcome === "not_proven") return { code: "absent", persisted: true, absentCount: result.absentCount };
        return result.outcome === "unreliable_start" ? { code: "unreliable_start", persisted: true } : CHANGED;
      }
    }
  } catch (err) {
    console.error(`[reconcile] no se pudo guardar la decisión ${code} de ${identity.consultationId}; el claim queda como estaba:`, err);
    return { code, persisted: false };
  }
}

const NOT_ELIGIBLE: ClaimDecision = { action: { kind: "check" }, code: "not_eligible" };
/** No Siigo for these: the verdict would not change (ambiguous) or cannot be searched (bad key). */
const KNOWN_AMBIGUOUS_DECISION: ClaimDecision = { action: { kind: "check" }, code: "ambiguous" };
const UNSEARCHABLE_DECISION: ClaimDecision = { action: { kind: "check" }, code: "error" };

/** Decide, write, audit — one claim. Never throws. */
async function finish(pass: Pass, claim: ReconcileCandidate, scanned: Scanned, decision?: ClaimDecision): Promise<void> {
  const { identity } = claim;
  let applied: Applied;
  let chosen: ClaimDecision | undefined = decision;
  try {
    chosen ??= decideClaim(
      {
        status: identity.status,
        invoiceId: identity.invoiceId,
        lastError: claim.lastError,
        attemptStartedAt: claim.attemptStartedAt,
        attemptStartReliable: claim.attemptStartReliable,
        absentCount: claim.absentCount,
        firstAbsentAt: claim.firstAbsentAt,
      },
      scanned.scan,
      pass.now(),
      pass.settings,
    );
    applied = await apply(pass, claim, chosen, scanned);
  } catch (err) {
    console.error(`[reconcile] no se pudo decidir el claim ${identity.consultationId}:`, err);
    applied = { code: "error", persisted: false };
  }
  const changedSomething = chosen !== undefined && chosen.action.kind !== "check" && applied.persisted && applied.code !== "unreliable_start";
  if (changedSomething) pass.decided++;
  const documentId = scanned.documentId ?? null;
  pass.results.push({ consultationId: identity.consultationId, previousStatus: identity.status, code: applied.code, persisted: applied.persisted, documentId });
  // After the claim's transaction, never inside it (§8.2-H).
  await writeAuditEvent({
    event: "claim.reconcile",
    outcome: applied.persisted && OK_CODES.has(applied.code) ? "ok" : "uncertain",
    actor_role: pass.trigger === "admin" ? "admin" : "system",
    actor_user_id: pass.actorUserId,
    code: applied.code,
    consultation_id: identity.consultationId,
    document_id: documentId,
    detail: {
      previousStatus: identity.status,
      absentCount: applied.absentCount ?? claim.absentCount,
      trigger: pass.trigger,
      persisted: applied.persisted,
    },
  });
}

async function reconcileEmissions(pass: Pass, claims: readonly ReconcileCandidate[]): Promise<void> {
  const scannable: ReconcileCandidate[] = [];
  for (const claim of claims) {
    if (claim.lastError !== null && KNOWN_AMBIGUOUS.test(claim.lastError)) {
      await finish(pass, claim, { scan: { kind: "failed", reason: "http" } }, KNOWN_AMBIGUOUS_DECISION);
    } else if (!isEmissionMarker(buildEmissionMarker(claim.identity.idempotencyKey))) {
      // Would make the whole listing throw before any GET, for every claim sharing it.
      console.error(`[reconcile] el claim ${claim.identity.consultationId} tiene una clave de emisión que no forma una marca buscable.`);
      await finish(pass, claim, { scan: { kind: "failed", reason: "http" } }, UNSEARCHABLE_DECISION);
    } else {
      scannable.push(claim);
    }
  }
  for (const cluster of clusterByWindow(scannable)) {
    if (!canStart(pass)) return;
    const token = await siigoToken(pass);
    if (!token) return;
    const markers = cluster.claims.map((c) => buildEmissionMarker(c.identity.idempotencyKey));
    const pages = pagesFor(pass);
    let scan: MarkerScan;
    try {
      scan = await scanInvoiceMarkers(markers, cluster.window, token.accessToken, token.partnerId, pass.siigoDeadline, pages);
      pass.used += scan.requests;
    } catch (err) {
      // A scan that throws after reaching Siigo reports no count: every page it was allowed is counted as sent.
      if (err instanceof SiigoApiError) pass.used += pages;
      const failed = lookupFailure(pass, err);
      for (const claim of cluster.claims) await finish(pass, claim, { scan: failed });
      continue;
    }
    for (const claim of cluster.claims) await finish(pass, claim, await emissionVerdict(pass, claim, scan, token));
  }
}

async function reconcileAnnulments(pass: Pass, claims: readonly ReconcileCandidate[]): Promise<void> {
  for (const claim of claims) {
    const invoiceId = claim.identity.invoiceId;
    // `closeAnnulmentClaim` needs the invoice; the lease never returns such a row, the mapper refuses it.
    if (invoiceId === null) {
      await finish(pass, claim, { scan: { kind: "failed", reason: "http" } }, NOT_ELIGIBLE);
      continue;
    }
    if (!canStart(pass)) return;
    const scanned = await annulmentVerdict(pass, claim, invoiceId);
    if (!scanned) return;
    await finish(pass, claim, scanned);
  }
}

/**
 * A repair failure that will repeat on the next pass: a row the 4.1/4.2 builders
 * reject, a document Siigo returns unparseable, or a 404 on it. Outages,
 * timeouts (budget included), 5xx/429 and auth are transient: no backoff.
 */
function isPersistentRepairError(err: unknown): boolean {
  if (err instanceof InvalidHistoryEntryError) return true;
  return err instanceof SiigoApiError && (err.code === "invalid_payload" || err.status === 404);
}

/**
 * Task 6.12 (§8.5-6) — after the claims, up to `max` history orphans (queries
 * 3a–3c) through the admin repair of 4.7: same checks, same transaction, one
 * Siigo read each (none when the row already exists). Runs only on a pass the
 * claims did not cut, and only on what they left of the cap and the time; it
 * never sets `pass.stop` (that code says why the CLAIMS were not all reached).
 * The first Siigo failure ends the step (§8.2-C.7). Orphans that failed
 * recently are skipped (`REPAIR_BACKOFF_HOURS`). Never throws.
 */
async function repairHistoryOrphans(pass: Pass, max: number): Promise<void> {
  const roomForOne = () => pass.deps.deadline.remainingMs() >= pass.minClaimBudgetMs && pass.used < pass.cap;
  if (max <= 0 || pass.stop || !roomForOne()) return;
  let due;
  try {
    // One query: the backoff is applied before the LIMIT, so a failing orphan never takes a slot.
    // Without it, a mismatch (or any repair that fails the same way every time) would take
    // a slot and a Siigo GET on every pass and hide every older orphan behind it.
    due = await listHistoryOrphans({ limit: max, skipPersistentFailuresWithinHours: REPAIR_BACKOFF_HOURS });
  } catch (err) {
    console.error("[reconcile] no se pudieron listar los huérfanos del historial:", err);
    return;
  }
  for (const orphan of due) {
    if (!roomForOne()) return;
    let consultationId: string | null = orphan.consultationId;
    let audit: { outcome: "ok" | "blocked" | "failed" | "uncertain"; code: string };
    let result: HistoryRepairResult;
    let siigoFailed = false;
    let authFailed = false;
    let persistent = false;
    try {
      const outcome = await repairHistoryOrphan(orphan.documentId, {
        // Called only when a Siigo read is needed: one call = one GET.
        getSiigo: async () => {
          let token: SiigoAuthResult;
          try {
            token = await sharedToken(pass)();
          } catch (err) {
            authFailed = true;
            throw err;
          }
          pass.used++;
          return token;
        },
        deadline: pass.siigoDeadline,
      });
      if ("entry" in outcome) consultationId = outcome.entry.consultationId;
      if (outcome.outcome === "mismatch") console.error("[reconcile]", outcome.detail);
      result = { documentId: orphan.documentId, kind: orphan.kind, outcome: outcome.outcome };
      audit = HISTORY_REPAIR_OUTCOMES[outcome.outcome].audit;
      persistent = HISTORY_REPAIR_OUTCOMES[outcome.outcome].needsReview;
    } catch (err) {
      console.error(`[reconcile] no se pudo reparar el historial de ${orphan.documentId}:`, err);
      result = { documentId: orphan.documentId, kind: orphan.kind, outcome: "error" };
      // As the admin route: a Siigo failure (or an invalid row) rolled back → `failed`; the database may have committed → `uncertain`.
      siigoFailed = authFailed || err instanceof SiigoApiError || err instanceof ReconciliationBudgetExhaustedError;
      const failed = siigoFailed || err instanceof InvalidHistoryEntryError;
      audit = { outcome: failed ? "failed" : "uncertain", code: authFailed ? "siigo_auth" : err instanceof SiigoApiError ? err.code : "unhandled_exception" };
      persistent = !authFailed && isPersistentRepairError(err);
    }
    pass.historyRepairs.push(result);
    await writeAuditEvent({
      event: "history.repair",
      outcome: audit.outcome,
      actor_role: pass.trigger === "admin" ? "admin" : "system",
      actor_user_id: pass.actorUserId,
      code: audit.code,
      consultation_id: consultationId,
      document_id: orphan.documentId,
      // `persistent` is what the backoff counts, whichever trigger ran the pass (cron or «Reconciliar ahora»).
      detail: { trigger: pass.trigger, ...(persistent ? { persistent } : {}), ...(result.outcome === "repaired" ? { kind: orphan.kind } : {}) },
    });
    if (siigoFailed) {
      pass.repairSiigoFailed = true;
      return;
    }
  }
}

/** Task 11.8 — the DIAN phase, guarded: a throw is logged and the claims' summary stays as it was. */
async function refreshDian(pass: Pass, run: NonNullable<ReconcileRunOptions["dianRefresh"]>) {
  if (pass.stop || pass.repairSiigoFailed || pass.used >= pass.cap) return null;
  try {
    return await run({ maxSiigoRequests: pass.cap - pass.used, getSiigo: sharedToken(pass) });
  } catch (err) {
    console.error("[reconcile] la fase DIAN falló:", err);
    return null;
  }
}

/**
 * §8.2-C — one pass. Throws only when the lease itself fails (database
 * unavailable, nothing was touched); `ops.reconcile_run` is written either way.
 */
export async function runClaimReconciliation(options: ReconcileRunOptions, deps: ReconcileDeps): Promise<ReconcileRunSummary> {
  const cap = options.maxSiigoRequests;
  if (!Number.isInteger(cap) || cap < 1) throw new RangeError(`Tope de peticiones a Siigo inválido: ${cap}`);
  const maxClaims = options.maxClaims ?? MAX_LEASE;
  const maxHistoryRepairs = options.maxHistoryRepairs ?? MAX_HISTORY_REPAIRS;
  // It becomes a SQL `LIMIT`: a non-integer would fail there and silently disable the step.
  if (!Number.isInteger(maxHistoryRepairs) || maxHistoryRepairs < 0) {
    throw new RangeError(`Máximo de reparaciones de historial inválido: ${maxHistoryRepairs}`);
  }
  const minClaimBudgetMs = options.minClaimBudgetMs ?? MIN_CLAIM_BUDGET_MS;
  const writeReserveMs = options.writeReserveMs ?? WRITE_RESERVE_MS;
  // A reserve ≥ the start budget would lease claims Siigo then gets no time for (each loses 5 minutes).
  if (!Number.isFinite(writeReserveMs) || writeReserveMs < 0 || writeReserveMs >= minClaimBudgetMs) {
    throw new RangeError(`Reserva de escritura inválida: ${writeReserveMs} ms (mínimo para empezar: ${minClaimBudgetMs} ms)`);
  }
  const pass: Pass = {
    trigger: options.trigger,
    actorUserId: options.actorUserId ?? null,
    cap,
    minClaimBudgetMs,
    settings: options.settings ?? reconcileSettings(),
    deps,
    siigoDeadline: {
      remainingMs: () => Math.max(0, deps.deadline.remainingMs() - writeReserveMs),
      expired: () => deps.deadline.remainingMs() - writeReserveMs <= 0,
    },
    now: deps.now ?? (() => new Date()),
    used: 0,
    mappings: null,
    stop: null,
    token: null,
    results: [],
    decided: 0,
    historyRepairs: [],
    repairSiigoFailed: false,
  };
  let dian: DianRefreshSummary | null = null;
  let candidates: ReconcileCandidate[] = [];
  try {
    // Leasing stamps `reconcile_checked_at`: without time to scan, a claim would only lose 5 minutes.
    if (deps.deadline.remainingMs() < pass.minClaimBudgetMs) {
      pass.stop = "deadline";
    } else {
      try {
        candidates = await leaseCandidates(pass.settings.minAgeMin, maxClaims);
      } catch (err) {
        pass.stop = "database_unavailable";
        throw err;
      }
      await reconcileEmissions(pass, candidates.filter((c) => c.identity.status !== "annulling"));
      await reconcileAnnulments(pass, candidates.filter((c) => c.identity.status === "annulling"));
      await repairHistoryOrphans(pass, maxHistoryRepairs);
      if (options.dianRefresh) dian = await refreshDian(pass, options.dianRefresh);
    }
  } finally {
    await writeAuditEvent({
      event: "ops.reconcile_run",
      outcome: pass.stop === "database_unavailable" ? "failed" : pass.stop === "siigo_error" || pass.stop === "siigo_auth" ? "uncertain" : "ok",
      actor_role: pass.trigger === "admin" ? "admin" : "system",
      actor_user_id: pass.actorUserId,
      code: pass.stop,
      detail: {
        trigger: pass.trigger,
        candidates: candidates.length,
        decided: pass.decided,
        skipped: candidates.length - pass.results.length,
        siigoRequests: pass.used,
        // The DIAN phase's own cut goes in `detail`: `code`/`outcome` stay the claims' (§10.2-F).
        ...(dian ? { dianChecked: dian.checked, dianSiigoRequests: dian.siigoRequests, ...(dian.stop ? { dianStop: dian.stop } : {}) } : {}),
      },
    });
  }
  return {
    trigger: pass.trigger,
    candidates: candidates.length,
    decided: pass.decided,
    skipped: candidates.length - pass.results.length,
    siigoRequests: pass.used,
    stop: pass.stop,
    results: pass.results,
    historyRepairs: pass.historyRepairs,
    dian,
  };
}
