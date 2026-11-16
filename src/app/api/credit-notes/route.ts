import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { MissingCreditNoteSettingError } from "@/mappers/creditNote";
import {
  creditNoteFromSiigoInvoice,
  CreditNoteSourceMismatchError,
  CreditNoteSourceUnverifiedError,
} from "@/mappers/creditNoteFromSiigo";
import { getPool } from "@/services/db";
import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import {
  generateIdempotencyKey, SiigoApiError, SiigoResponseUnreadableError, SIIGO_POST_TIMEOUT_MS, submitMirroredCreditNote,
  submitWithRateLimitWait,
} from "@/services/siigoApi";
import { reconcileCreditNote, ReconciliationBudgetExhaustedError } from "@/services/creditNoteReconciliation";
import { createDeadline, REQUEST_BUDGET_MS } from "@/services/httpTimeout";
import { RATE_LIMIT_READ_RESERVE_MS } from "@/services/siigoRateLimit";
import {
  AmbiguousReconciliationError,
  fetchInvoiceSource,
  RateLimitWait,
  ReconciliationBudgetExhaustedError as InvoiceReadBudgetExhaustedError,
  ReconciliationTruncatedError,
} from "@/services/invoiceReconciliation";
import {
  acquireAnnulmentClaim,
  annulmentConflictMessage,
  AnnulmentBlockedByCreditNoteError,
  AnnulmentInvoiceMismatchError,
  AnnulmentNotAllowedError,
  releaseAnnulmentClaim,
  type AnnulmentAttempt,
} from "@/services/invoiceClaims";
import { recordAnnulment } from "@/services/invoiceHistoryStore";
import { assertSiigoSignalAllowsCreditNote, CreditModeInvoiceError, parseSiigoSignalContext, type SiigoSignalContext } from "@/services/creditModeBlock";
import { toStampRead } from "@/services/siigoDianStatus";
import type { DianStampRead } from "@/mappers/dianStatus";
import type { SiigoCreditNoteResponse } from "@/mappers/creditNote";
import { requireSession } from "@/services/routeGuard";
import { opaqueError } from "@/services/routeErrors";
import { sessionUserId } from "@/services/auth";
import { schedule, withAudit } from "@/services/withAudit";
import { writeAuditEvent } from "@/services/auditLog";
import { describeAnnulmentEmit } from "@/mappers/auditEvent";
import { creditNoteRequestSchema } from "@/schemas/creditNoteRequest";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Same column contract as `catalogMappingSchema.creditNoteDocumentTypeId`. */
const creditNoteDocumentTypeIdSchema = z.number().int().positive().nullable();

/**
 * Server-side NC document type (Ajustes → Mapeo). Not configured → undefined
 * → MissingCreditNoteSettingError. A stored value that is not a valid id
 * throws (→ 503 settings), so it is never blamed on the Siigo invoice.
 * P4/A2 T4 — same read: the configured credit form, for the Siigo signal of
 * the credit-mode block (`creditModeBlock.ts`); invalid → throws (→ 503).
 */
async function readCreditNoteSettings(): Promise<{ documentTypeId: number | undefined; creditPaymentTypeId: number | null }> {
  const result = await getPool().query<{ credit_note_document_type_id: unknown; credit_payment_type_id: unknown }>(
    "SELECT credit_note_document_type_id, credit_payment_type_id FROM catalog_mapping WHERE id = 1",
  );
  if (result.rowCount === 0) return { documentTypeId: undefined, creditPaymentTypeId: null };
  const row = result.rows[0];
  return {
    documentTypeId: creditNoteDocumentTypeIdSchema.parse(row.credit_note_document_type_id) ?? undefined,
    creditPaymentTypeId: parseSiigoSignalContext({ credit_payment_type_id: row.credit_payment_type_id }).creditPaymentTypeId,
  };
}

/**
 * P4/A2 T4 — the context of the Siigo signal. `siigo_catalog` is read apart
 * and its failure only leaves `paymentTypes` null (logged), as the history
 * repair does (T3): signal 2 still decides, and an unreadable catalog must not
 * stop every annulment.
 */
async function readCreditSignal(creditPaymentTypeId: number | null): Promise<SiigoSignalContext> {
  const catalog = await getPool()
    .query<{ payment_types: unknown }>("SELECT payment_types FROM siigo_catalog WHERE id = 1")
    .catch((err: unknown) => (console.error("[credit-notes] no se pudo leer siigo_catalog; la señal de Siigo solo compara la forma de crédito configurada.", err), null));
  return parseSiigoSignalContext({ credit_payment_type_id: creditPaymentTypeId, payment_types: catalog?.rows[0]?.payment_types });
}

const sourceUnavailable = (status: 502 | 503, detail: string, advice = "puede reintentar") =>
  NextResponse.json(
    {
      error: {
        code: "credit_note_source_unavailable",
        message: `No se pudo leer la factura en Siigo para armar la nota crédito (${detail}). No se envió nada y la factura no quedó bloqueada; ${advice}.`,
      },
    },
    { status },
  );

/**
 * Whether Siigo's response PROVES no credit note was created — same
 * reasoning as `invoices/route.ts`'s `provablyCreatedNothing`. Only a 4xx
 * that is not itself evidence of a prior document tells us that.
 */
function provablyCreatedNothing(err: unknown): boolean {
  if (!(err instanceof SiigoApiError)) return false;
  if (err.code === "duplicated_document" || err.code === "already_exists") return false;
  return typeof err.status === "number" && err.status >= 400 && err.status < 500;
}

function reconcileDelayMs(): number {
  const configured = Number(process.env.SIIGO_RECONCILE_DELAY_MS);
  return Number.isFinite(configured) && configured >= 0 ? configured : 2_000;
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Task 1.6 — time reserved after the POST for the reconciliation that follows
 * an ambiguous failure: one list page + one detail GET at their 30 s ceiling.
 * Same design value as `invoices/route.ts` (task 1.5), not a measured Siigo
 * latency. A longer reconciliation is cut by the deadline itself
 * (`ReconciliationBudgetExhaustedError`) and leaves the claim `annulling`.
 */
const RECONCILE_ESTIMATE_MS = 60_000;

/**
 * Task 1.6 — shortest POST worth sending (same design value as task 1.5).
 * Below it the request is refused BEFORE the claim, so the invoice is not
 * wedged in `annulling` for a POST Siigo barely saw.
 */
const MIN_POST_TIMEOUT_MS = 30_000;

/** Time that must stay free after the POST for the sleep + reconciliation of an ambiguous failure. */
const reconcileReserveMs = () => reconcileDelayMs() + RECONCILE_ESTIMATE_MS;

/**
 * Task 1.6 — the reconciliation after an ambiguous failure ran out of request
 * budget before answering. Nothing is proven either way, so the claim stays
 * `annulling` (never released) and the user is told why.
 */
class AnnulmentTimeBudgetExhaustedError extends Error {
  constructor() {
    super(
      "Siigo falló al emitir la nota crédito y no quedó tiempo en la petición para verificar si la creó igualmente. " +
        "La anulación quedó bloqueada: revise en Siigo Nube si la nota crédito existe antes de liberarla.",
    );
    this.name = "AnnulmentTimeBudgetExhaustedError";
  }
}

/**
 * Audit 2026-11-04 (F-03) — Siigo answered 2xx (it CREATED the credit note) but
 * the body could not be read and the reconciliation does not list it yet. The
 * claim stays `annulling` (never released): a retry would emit a second one.
 */
class AnnulmentCreatedUnreadableError extends Error {
  constructor(readonly postError: SiigoResponseUnreadableError) {
    super(
      "Siigo confirmó la creación de la nota crédito (HTTP 2xx), pero su respuesta no se pudo leer y la verificación aún no la lista: " +
        `la nota crédito SÍ existe en Siigo${postError.documentId ? ` (id ${postError.documentId})` : ""}. ` +
        "La anulación quedó bloqueada: NO la reemita; verifíquela en Siigo Nube antes de liberarla.",
    );
    this.name = "AnnulmentCreatedUnreadableError";
  }
}

/**
 * Task 11.10 (§1B) — only an invoice the DIAN accepted is annulled. `Draft`
 * and `Rejected` were never received by the DIAN (`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md`
 * «Estados de factura electrónica»): a credit note against them voids nothing
 * there. The `stamp` is read by `toStampRead` and compared raw and exact, as
 * `decideDianTransition` (11.4) does: an unreadable or unknown status is
 * refused too (fail-closed). Same rule the UI already applies (`page.tsx`
 * `handleAnnul`). Returns null when the annulment may go on, else why not.
 */
function notAcceptedAdvice(source: unknown, invoiceId: string): string | null {
  // Not the requested invoice: the mirror refuses it as unverifiable ("Siigo
  // devolvió otra factura"); its DIAN status says nothing about `invoiceId`.
  if (typeof source !== "object" || source === null || (source as Record<string, unknown>).id !== invoiceId) return null;
  let stamp: DianStampRead;
  try {
    stamp = toStampRead(source);
  } catch {
    stamp = { statusRaw: null, cufe: null, cude: null };
  }
  // No `stamp` = never sent to the DIAN (the history reads it as `Draft`, `schemas/siigo.ts`).
  const status = stamp === "absent" ? "Draft" : stamp.statusRaw;
  if (status === "Accepted") return null;
  if (status === "Rejected") return "La DIAN la rechazó: corríjala y reenvíela desde Siigo Nube";
  if (status === "Draft") return "Aún no ha sido enviada o aceptada por la DIAN: espere a que la acepte";
  return "Siigo no devolvió un estado DIAN reconocible: verifique la factura en Siigo Nube";
}

const sourceNotAccepted = (advice: string) =>
  NextResponse.json(
    {
      error: {
        code: "source_not_accepted",
        message: `Solo se puede anular una factura aceptada por la DIAN. ${advice}. No se envió nada y la factura no quedó bloqueada.`,
      },
    },
    { status: 409 },
  );

const creditNoteNotStartedTimeBudget = () =>
  NextResponse.json(
    {
      error: {
        code: "credit_note_not_started_time_budget",
        message:
          "No se envió la nota crédito a Siigo: la petición se quedó sin tiempo antes de empezar. " +
          "No se creó nada y la factura no quedó bloqueada; puede reintentar.",
      },
    },
    { status: 503 },
  );

async function emitAnnulment(req: NextRequest): Promise<NextResponse> {
  const deadline = createDeadline(REQUEST_BUDGET_MS);
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  // Task 8.10 — the actor comes from the session, never from the body.
  const actorUserId = sessionUserId(guard.payload);
  /**
   * M.2b (§16.3-A) — this attempt's claim write matched no row: an admin
   * released the `annulling` claim while the attempt was in flight, and the
   * consultation may have been re-billed and be in another annulment now.
   * Nothing is overwritten. After a credit note came back a second one may
   * exist: `claim.fence_miss` (code `annulment`), as the emission's (M.2a).
   * After a proven absence nothing was created: logged only.
   */
  const recordFenceMiss = (claimed: AnnulmentAttempt, documentId: string | null) => {
    console.error(`[claims] la anulación de la consulta ${claimed.consultationId} ya no es de este intento; no se tocó el claim.`);
    if (documentId === null) return;
    schedule(() =>
      writeAuditEvent({
        event: "claim.fence_miss",
        outcome: "uncertain",
        actor_role: guard.payload.admin ? "admin" : "employee",
        actor_user_id: actorUserId,
        code: "annulment",
        consultation_id: claimed.consultationId,
        document_id: documentId,
        vercel_id: req.headers.get("x-vercel-id"),
      }),
    );
  };
  let consultationId: string | null = null;
  // M.2b — set once the claim is taken: the identity every later claim write is fenced on.
  let attempt: AnnulmentAttempt | null = null;
  // Set once the claim's fate (release / mark-annulled / deliberately left
  // as `annulling`) has already been decided inside the try block below, so
  // the generic outer cleanup never re-derives it from the WRONG error (e.g.
  // a 401 thrown by the reconciliation lookup itself must never be read as
  // "Siigo proved the credit note was not created").
  let claimResolved = false;
  try {
    // F-02 — a body that is not JSON fails the schema below (400), never the catch-all 500.
    const body: unknown = await req.json().catch(() => undefined);
    const { consultationId: id, invoiceId, reason } = creditNoteRequestSchema.parse(body);
    consultationId = id;
    const idempotencyKey = req.headers.get("X-Idempotency-Key") ?? generateIdempotencyKey();

    let documentTypeId: number | undefined;
    let creditPaymentTypeId: number | null;
    try {
      ({ documentTypeId, creditPaymentTypeId } = await readCreditNoteSettings());
    } catch (dbErr) {
      console.error("[credit-notes] no se pudo leer el tipo de comprobante de NC:", dbErr);
      return NextResponse.json(
        {
          error: {
            code: "credit_note_settings_unavailable",
            message: "No se pudo leer la configuración de la nota crédito. No se envió nada; puede reintentar.",
          },
        },
        { status: 503 },
      );
    }
    if (documentTypeId === undefined) throw new MissingCreditNoteSettingError();

    // Task 2.5 — the auth consumes the request deadline: spent → 503 below, no claim.
    const { accessToken, partnerId } = await getSiigoAccessToken(undefined, deadline);

    // Task 12.4 — read the stamped invoice and build the mirror BEFORE the
    // claim: any failure here (read, shape, arithmetic, cuadre) leaves nothing
    // locked and nothing sent.
    let source: unknown;
    try {
      // Task 10.8 — one wait on a 429, only if the read, a short POST and its reconciliation still fit after it.
      const wait = new RateLimitWait(RATE_LIMIT_READ_RESERVE_MS + MIN_POST_TIMEOUT_MS + reconcileReserveMs());
      source = await fetchInvoiceSource(invoiceId, accessToken, partnerId, deadline, wait);
    } catch (readErr) {
      // A non-JSON 200 (a gateway page) says nothing about the invoice.
      if (readErr instanceof SyntaxError) return sourceUnavailable(502, "la respuesta no es JSON");
      if (!(readErr instanceof SiigoApiError)) throw readErr;
      if (readErr instanceof InvoiceReadBudgetExhaustedError || (readErr.code === "request_timeout" && deadline.expired())) {
        return creditNoteNotStartedTimeBudget();
      }
      if (readErr.code === "request_timeout") return sourceUnavailable(503, "Siigo no respondió a tiempo");
      // Never forward Siigo's own status: a 401 from this GET is not the
      // user's session expiring.
      console.error("[credit-notes] lectura de la factura fallida:", invoiceId, readErr);
      if (readErr.status !== undefined && readErr.status >= 400 && readErr.status < 500) {
        // A 4xx repeats on retry (e.g. 404: no such invoice in Siigo).
        return sourceUnavailable(502, `HTTP ${readErr.status}`, "verifique en Siigo Nube que la factura existe antes de reintentar");
      }
      return sourceUnavailable(502, readErr.status ? `HTTP ${readErr.status}` : "sin respuesta");
    }
    // Task 11.10 — refused BEFORE the mirror and the claim: nothing locked, nothing sent.
    const notAccepted = notAcceptedAdvice(source, invoiceId);
    if (notAccepted !== null) {
      console.warn("[credit-notes] anulación rechazada: la factura no está aceptada por la DIAN:", invoiceId, notAccepted);
      return sourceNotAccepted(notAccepted);
    }
    // P4/A2 T4 — signal 1: the payment form Siigo stored. A credit invoice is refused here, before the claim.
    assertSiigoSignalAllowsCreditNote(source, await readCreditSignal(creditPaymentTypeId));
    const payload = creditNoteFromSiigoInvoice(source, { invoiceId, reason, documentTypeId });

    /**
     * Task 4.4 (§6.2-A, D3) — Siigo returned a credit note: claim `annulled` +
     * its history row + the original row → `Annulled` (only if the credit note
     * is `Accepted`, task 11.9a) in one transaction. `recordAnnulment` never throws: a
     * database failure here is NOT a failure of the annulment, so the answer is
     * always 200 with the document and `history.persisted` says whether the
     * rows were stored. Task 4.9 — the claim becomes `annulled` (consultation
     * re-billable) only for an `Accepted` credit note; a `Rejected`, `Draft` or
     * absent status keeps it `annulling` with the reason in `last_error`, so
     * neither a re-emission nor a second annulment of this invoice gets past
     * the claim (409 with that reason).
     */
    // M.2b — a fence miss is still a 200 with the document: it exists. Recorded as `claim.fence_miss`.
    const annulled = async (claimed: AnnulmentAttempt, response: SiigoCreditNoteResponse) => {
      claimResolved = true;
      const { fenceMiss, ...history } = await recordAnnulment({ attempt: claimed, invoiceId, response, actorUserId });
      if (fenceMiss) recordFenceMiss(claimed, response.id);
      return NextResponse.json({ ...response, history });
    };

    // Task 1.6 — the POST gets its own 120 s ceiling clamped so that a
    // reconciliation still fits after it. Checked BEFORE the claim: if not
    // even a short POST fits, nothing is sent and nothing is claimed.
    if (Math.min(SIIGO_POST_TIMEOUT_MS, deadline.remainingMs() - reconcileReserveMs()) < MIN_POST_TIMEOUT_MS) {
      return creditNoteNotStartedTimeBudget();
    }

    // Atomic claim. If another device is already annulling this same
    // consultation, we never reach Siigo — the losing request stops here.
    // Task 12.2 — bound to `invoiceId`: the claim only moves if that is the
    // invoice this consultation emitted, so the POST and the reconciliation
    // below (both keyed on `payload.invoice`, which 12.4 builds from the
    // `invoiceId` it read) always target the claimed invoice.
    attempt = await acquireAnnulmentClaim(consultationId, invoiceId, actorUserId);
    const claimed = attempt;
    // Re-read AFTER the claim: time spent waiting on its row lock comes out of
    // the POST, never out of the reconciliation reserve.
    const postTimeoutMs = Math.min(SIIGO_POST_TIMEOUT_MS, deadline.remainingMs() - reconcileReserveMs());

    let response;
    try {
      // Task 10.24 — a 429 is waited out (new key per retry) only if a short
      // POST and its reconciliation still fit; the final 429 releases below.
      response = await submitWithRateLimitWait(
        (key, timeout) => submitMirroredCreditNote(payload, accessToken, partnerId, key, timeout),
        {
          idempotencyKey,
          timeoutMs: postTimeoutMs,
          deadline,
          waits: { count: 0 },
          minPostTimeoutMs: MIN_POST_TIMEOUT_MS,
          afterPostReserveMs: reconcileReserveMs,
          logLabel: `[credit-notes] ${consultationId} `,
          provablyCreatedNothing,
        },
      );
    } catch (first) {
      if (provablyCreatedNothing(first)) throw first;

      // Ambiguous failure (timeout/5xx/unparseable response). Do not guess —
      // ask Siigo whether a credit note against this invoice already exists.
      await sleep(reconcileDelayMs());
      let existing;
      try {
        existing = await reconcileCreditNote(payload.invoice, accessToken, partnerId, deadline, new RateLimitWait());
      } catch (reconcileErr) {
        // The CHECK itself failed — genuinely unresolved, not proof of
        // anything. Leave the claim `annulling`, surfaced via the admin panel.
        claimResolved = true;
        if (reconcileErr instanceof ReconciliationBudgetExhaustedError) {
          // The 504 replaces the POST's own error: log it so whoever releases
          // the claim can tell a Siigo 5xx from a hung POST.
          console.error("[claims] anulación sin verificar por tiempo; error original del POST:", consultationId, first);
          throw new AnnulmentTimeBudgetExhaustedError();
        }
        throw reconcileErr;
      }
      if (existing) return await annulled(claimed, existing);
      // F-03 — a 2xx already proved creation: an empty listing is lag, not
      // absence. Releasing here let the next click emit a second credit note.
      if (first instanceof SiigoResponseUnreadableError) {
        claimResolved = true;
        throw new AnnulmentCreatedUnreadableError(first);
      }
      // Siigo answered and confirmed the credit note genuinely does not
      // exist: safe to free the consultation for a clean retry.
      if (!(await releaseAnnulmentClaim(claimed))) recordFenceMiss(claimed, null);
      claimResolved = true;
      throw first;
    }

    return await annulled(claimed, response);
  } catch (err) {
    // Task 12.4 — all three are raised BEFORE the claim: nothing sent, nothing locked.
    if (err instanceof MissingCreditNoteSettingError) {
      return NextResponse.json(
        { error: { code: "missing_credit_note_document_type", message: err.message } },
        { status: 409 },
      );
    }
    if (err instanceof CreditNoteSourceUnverifiedError) {
      console.error("[credit-notes] factura no verificable para la NC:", err.detail);
      return NextResponse.json(
        { error: { code: "credit_note_source_unverified", message: err.message } },
        { status: 409 },
      );
    }
    if (err instanceof CreditNoteSourceMismatchError) {
      return NextResponse.json(
        { error: { code: "credit_note_source_mismatch", message: err.message } },
        { status: 409 },
      );
    }
    // P4/A2 T4 — either signal (Siigo before the claim, `invoices.payment_mode` inside it): nothing sent, claim `emitted`.
    if (err instanceof CreditModeInvoiceError) {
      return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: 409 });
    }
    // C-19 — checked before its parent class: a partial credit note already
    // credits part of this invoice, so a full mirror would over-credit.
    if (err instanceof AnnulmentBlockedByCreditNoteError) {
      return NextResponse.json(
        { error: { code: "annulment_blocked_by_credit_note", message: err.message } },
        { status: 409 },
      );
    }
    // Task 12.2 — also a subclass: checked before the generic 409.
    if (err instanceof AnnulmentInvoiceMismatchError) {
      return NextResponse.json(
        { error: { code: "annulment_invoice_mismatch", message: err.message } },
        { status: 409 },
      );
    }
    if (err instanceof AnnulmentNotAllowedError) {
      return NextResponse.json(
        { error: { code: "annulment_not_allowed", message: annulmentConflictMessage(err.claim) } },
        { status: 409 },
      );
    }

    if (attempt && !claimResolved) {
      try {
        // M.2b — fenced: an `annulling` an admin released mid-flight (and the
        // consultation maybe re-billed and annulled again) is never reverted from here.
        if (provablyCreatedNothing(err) && !(await releaseAnnulmentClaim(attempt))) recordFenceMiss(attempt, null);
        // Any other error reaching here is unresolved by construction (the
        // inner try/catch above already resolves every case it can reason
        // about). Leave the claim `annulling` rather than guess.
      } catch (claimErr) {
        console.error("[claims] no se pudo actualizar el claim de anulación", attempt.consultationId, claimErr);
      }
    }

    if (err instanceof AnnulmentTimeBudgetExhaustedError) {
      return NextResponse.json({ error: { code: "annulment_time_budget_exhausted", message: err.message } }, { status: 504 });
    }
    if (err instanceof AnnulmentCreatedUnreadableError) {
      console.error("[claims] nota crédito creada (2xx) con respuesta ilegible y aún no listada:", consultationId, err.postError);
      return NextResponse.json({ error: { code: "annulment_created_unreadable", message: err.message } }, { status: 502 });
    }
    if (err instanceof AmbiguousReconciliationError) {
      return NextResponse.json(
        {
          error: {
            code: "ambiguous_reconciliation",
            message:
              "Se encontró más de una nota crédito para la misma factura. Revise en Siigo Nube cuál es la correcta antes de continuar.",
          },
        },
        { status: 409 },
      );
    }
    if (err instanceof ReconciliationTruncatedError) {
      return NextResponse.json(
        { error: { code: "reconciliation_truncated", message: err.message } },
        { status: 409 },
      );
    }
    // Task 2.5 — only the pre-claim auth receives the deadline: budget already
    // spent, or its clamped timeout fired with the deadline gone (a timeout
    // with time left keeps its 502). `!attempt` keeps a held claim from ever
    // being reported as "nothing was created".
    if (
      !attempt &&
      err instanceof SiigoAuthError &&
      (err.code === "request_budget_exhausted" || (err.code === "request_timeout" && deadline.expired()))
    ) {
      return creditNoteNotStartedTimeBudget();
    }
    if (err instanceof SiigoAuthError) {
      return NextResponse.json(
        { error: { code: err.code, message: "Error de autenticación con Siigo." } },
        { status: 502 },
      );
    }
    if (err instanceof SiigoApiError) {
      const status = err.status ?? 502;
      return NextResponse.json({ error: { code: err.code, message: err.message } }, { status });
    }
    if (err instanceof z.ZodError) {
      const detail = err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | ");
      console.error("Credit note request failed Zod validation:", detail);
      return NextResponse.json({ error: { code: "invalid_payload", message: `Petición de anulación inválida: ${detail}` } }, { status: 400 });
    }
    return opaqueError(
      "credit-notes",
      err,
      500,
      "default",
      "Error inesperado al generar la nota crédito. Antes de reintentar revise el historial: si la anulación quedó bloqueada, un administrador debe verificarla en Siigo Nube.",
    );
  }
}

/** Task 3.4 (§7.2-A8) — the outcome is recorded after the response, from copies; the handler runs unchanged. */
export const POST = withAudit(describeAnnulmentEmit, emitAnnulment);
