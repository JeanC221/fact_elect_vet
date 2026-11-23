import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { unitPriceOf } from "@/mappers/creditNote";
import { analyzeProvetCreditNote, PARTIAL_ALLOWED_DIAN_REASONS } from "@/mappers/partialCreditNote";
import { extractId } from "@/mappers/provetToQueue";
import { indexInvoicesById, originalInvoiceIdOf, resolveCreditNoteOriginal } from "@/mappers/creditNoteOriginal";
import { toCents } from "@/schemas/provet";
import { getProvetAccessToken, ProvetAuthError } from "@/services/provetAuth";
import { fetchCreditNotes, fetchInvoiceRowsForInvoices, ProvetApiError } from "@/services/provetApi";
import { fetchInvoicesByIdOneByOne } from "@/services/provetInvoiceDetail";
import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import {
  generateIdempotencyKey, idempotencyKeyHeaderSchema, SiigoApiError, SiigoResponseUnreadableError, SIIGO_POST_TIMEOUT_MS,
  submitCreditNote, submitWithRateLimitWait,
} from "@/services/siigoApi";
import { createDeadline, REQUEST_BUDGET_MS, type Deadline } from "@/services/httpTimeout";
import {
  acquireCreditNoteClaim,
  CreditNoteClaimConflictError,
  CreditNoteExceedsInvoiceError,
  CreditNotePreconditionError,
  markCreditNoteUnknown,
  releaseCreditNoteClaim,
  type CreditNoteAttempt,
} from "@/services/creditNoteClaims";
import { requireSession } from "@/services/routeGuard";
import { opaqueError, provetFailureMessage } from "@/services/routeErrors";
import { sessionUserId } from "@/services/auth";
import { recordPartialCreditNote } from "@/services/invoiceHistoryStore";
import { CreditModeInvoiceError } from "@/services/creditModeBlock";
import { schedule, withAudit } from "@/services/withAudit";
import { writeAuditEvent } from "@/services/auditLog";
import { describePartialCreditNoteEmit } from "@/mappers/auditEvent";
import { catalogMappingSchema, type ItemMapping } from "@/mappers/catalogMapping";
import { checkPayloadItems } from "@/mappers/payloadItemGuard";
import { getPool } from "@/services/db";
import { partialCreditNoteRequestSchema as requestSchema } from "@/schemas/partialCreditNoteRequest";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function provablyCreatedNothing(err: unknown): boolean {
  if (!(err instanceof SiigoApiError) || err instanceof SiigoAuthError) return false;
  if (err.code === "duplicated_document" || err.code === "already_exists") return false;
  return typeof err.status === "number" && err.status >= 400 && err.status < 500;
}

const fail = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status });

/**
 * Task 10.23 — `catalog_mapping.items` for `checkPayloadItems`, same rule as
 * the invoice's `readCatalogMapping`: an unreadable value is `null` (blocks),
 * never `[]` passed off as a valid mapping; no row → `[]` (every code
 * unmapped). A query failure throws.
 */
async function readItemMapping(): Promise<ItemMapping[] | null> {
  const result = await getPool().query<{ items: unknown }>("SELECT items FROM catalog_mapping WHERE id = 1");
  if (result.rowCount === 0) return [];
  const items = catalogMappingSchema.shape.items.safeParse(result.rows[0].items);
  if (!items.success) console.error("[partial-credit-notes] catalog_mapping.items no es válido; el guard de ítems bloquea la emisión.");
  return items.success ? items.data : null;
}

/**
 * Task 1.6 — shortest POST worth sending (same design value as task 1.5).
 * Below it the request is refused BEFORE the claim. No reconciliation reserve
 * is subtracted here: an ambiguous failure is parked in `unknown` without any
 * reconciliation (see below), and that DB write is covered by the margin
 * already left out of REQUEST_BUDGET_MS.
 */
const MIN_POST_TIMEOUT_MS = 30_000;

/**
 * Task 2.5 — a pre-claim call ran out of request deadline: budget already
 * spent, or its timeout (clamped to the time left) fired with the deadline
 * gone. A timeout with time still left is Provet's/Siigo's own (502).
 */
const ranOutOfBudget = (code: string, deadline: Deadline) =>
  code === "request_budget_exhausted" || (code === "request_timeout" && deadline.expired());

const notStartedTimeBudget = () =>
  fail(
    503,
    "credit_note_not_started_time_budget",
    "No se envió la nota crédito a Siigo: las consultas previas a Provet/Siigo consumieron el tiempo de la petición. No se creó nada y la nota crédito no quedó bloqueada; puede reintentar.",
  );

/**
 * C-19 — emit a PARTIAL credit note that the staff already created in Provet
 * with the native button (design option A: Provet is the origin; the app
 * mirrors it and never writes to Provet).
 *
 * The client builds the payload (it holds the catalog mapping), but nothing
 * fiscal is taken on its word — same stance as C-12 for invoices:
 *   - the credit note is re-read from Provet here and re-analysed with the
 *     same pure rules the queue uses (`analyzeProvetCreditNote`);
 *   - the payload's lines and amounts must match that analysis to the cent;
 *   - the Siigo invoice it references must be the one `invoice_claims` pins
 *     for the original's number (checked under the shared row lock). V8.4:
 *     the original is the invoice the NC's `credit_note_original_invoice`
 *     names, consultation or counter sale; its 11-digit number is the key (D-1);
 *   - cumulative credit against that invoice may not exceed it.
 *
 * A FULL reversal is refused here on purpose: it goes through the existing
 * Anular flow (C-10), so exactly one path can void a whole invoice.
 */
async function emitPartialCreditNote(req: NextRequest): Promise<NextResponse> {
  const deadline = createDeadline(REQUEST_BUDGET_MS);
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  // Task 8.10 — the actor comes from the session, never from the body.
  const actorUserId = sessionUserId(guard.payload);

  let parsed: z.infer<typeof requestSchema>;
  try {
    parsed = requestSchema.parse(await req.json());
  } catch (err) {
    const detail = err instanceof z.ZodError ? err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | ") : "JSON inválido";
    return fail(400, "invalid_payload", `Payload inválido: ${detail}`);
  }
  const { provetCreditNoteId, payload } = parsed;

  // C-6 lesson: validated before anything that could leave state behind.
  const idempotencyKey = req.headers.get("X-Idempotency-Key") ?? generateIdempotencyKey();
  const keyCheck = idempotencyKeyHeaderSchema.safeParse(idempotencyKey);
  if (!keyCheck.success) return fail(400, "invalid_idempotency_key", keyCheck.error.issues[0]?.message ?? "Idempotency-Key inválido.");

  if (!PARTIAL_ALLOWED_DIAN_REASONS.includes(payload.reason)) {
    return fail(400, "reason_not_allowed", "El motivo 2 (Anulación) no aplica a una nota crédito parcial. Si Provet revirtió la factura completa, use Anular en el historial.");
  }

  // Task 10.23 (§12.2-D.2) — every line's code and taxes against the
  // mapping's snapshot, like the invoice (10.12): the browser builds them
  // (`toPartialCreditNotePayload`) and a direct POST could send any. Before
  // Provet, the claim and Siigo: nothing is read, held or sent on a refusal.
  let itemMapping: ItemMapping[] | null;
  try {
    itemMapping = await readItemMapping();
  } catch (err) {
    console.error("[partial-credit-notes] no se pudo leer catalog_mapping (ítems) antes del claim:", err);
    return fail(503, "database_unavailable", "No se pudo leer la configuración de la base de datos. No se envió la nota crédito a Siigo y no quedó bloqueada; puede reintentar.");
  }
  const itemCheck = checkPayloadItems(payload.items, itemMapping);
  if (!itemCheck.ok) return fail(400, itemCheck.code, itemCheck.message);

  // --- Re-derive the credit note from Provet ---------------------------------
  let analysis;
  let invoiceTotalCents: number;
  /** V8.4 — the original's invoice number (D-1): the key of its `invoice_claims` row, the NC claim and history. */
  let documentKey: string;
  // Task 2.5 — every read consumes the request deadline (§H 1.9).
  try {
    const token = await getProvetAccessToken(deadline);
    // Task 2.9 — not the whole of `/invoice/`: every credit note (unwindowed,
    // `credit_note__is=true`, filtered client-side) and, V8.4, the ONE original
    // its `credit_note_original_invoice` names, read by id (`GET /invoice/{id}/`,
    // V8.3) — never by `original_consultation`, which a counter sale's NC lacks
    // (H-14). A lookup that fails throws (→ 502/503 below); only a COMPLETE
    // credit-note list that lacks this id is a 404.
    const creditNote = (await fetchCreditNotes(token, deadline)).find((i) => (extractId(i.url) ?? i.id) === provetCreditNoteId);
    if (!creditNote) return fail(404, "credit_note_not_found", `No se encontró en Provet la nota crédito #${provetCreditNoteId}.`);
    const originals = await fetchInvoicesByIdOneByOne([originalInvoiceIdOf(creditNote)], token, deadline);
    const link = resolveCreditNoteOriginal(creditNote, indexInvoicesById(originals));
    // An unread, unfinished or numberless original, or an NC of an NC (Q7: manual, outside the app): refused before any claim.
    if (link.kind === "unresolved") return fail(409, "credit_note_invalid", link.message);
    if (link.kind === "credit_note") {
      return fail(409, "credit_note_invalid", `Devolución #${provetCreditNoteId}: revierte otra nota crédito. Ese caso se resuelve a mano, fuera de la app.`);
    }
    documentKey = link.documentKey;
    const originalInvoice = link.original;
    const rows = await fetchInvoiceRowsForInvoices([provetCreditNoteId, extractId(originalInvoice.url) ?? originalInvoice.id], token, deadline);
    analysis = analyzeProvetCreditNote({ creditNote, creditNoteRows: rows, originalInvoice, originalRows: rows });
    // F-05 — a missing total is refused by the analysis (`missing_total`) before this value is used.
    invoiceTotalCents = originalInvoice.total_with_vat != null ? toCents(originalInvoice.total_with_vat) : 0;
  } catch (err) {
    // V8.4 — a link whose id is not numeric is the NC's own defect, not a Provet outage.
    if (err instanceof ProvetApiError && err.code === "invalid_invoice_id") return fail(409, "credit_note_invalid", `Devolución #${provetCreditNoteId}: ${err.message} Revísela en Provet.`);
    if (err instanceof ProvetAuthError || err instanceof ProvetApiError) {
      return ranOutOfBudget(err.code, deadline) ? notStartedTimeBudget() : fail(502, err.code, err.message);
    }
    return fail(502, "provet_unavailable", provetFailureMessage("partial-credit-notes", err));
  }

  if (analysis.kind === "invalid") return fail(409, "credit_note_invalid", analysis.message);
  if (analysis.kind === "full") {
    return fail(409, "full_reversal_use_annulment", "Provet revirtió la factura completa: anúlela con el botón Anular del historial. Una anulación total no se emite desde aquí.");
  }

  // --- The payload must say exactly what Provet says --------------------------
  const lines = analysis.lines;
  const sameLines =
    payload.items.length === lines.length &&
    payload.items.every((item, i) => item.quantity === lines[i].quantity && toCents(unitPriceOf(item) * item.quantity) === toCents(lines[i].lineTotal));
  const paymentsCents = payload.payments.reduce((s, p) => s + toCents(p.value), 0);
  if (!sameLines || paymentsCents !== analysis.totalCents) {
    return fail(409, "payload_mismatch", "La nota crédito enviada no coincide con la de Provet (líneas o importes). Recargue la cola y vuelva a intentarlo.");
  }

  const marker = `NC Provet #${provetCreditNoteId}`;
  const note = payload.observations && !payload.observations.startsWith(marker) ? payload.observations : payload.observations?.slice(marker.length).replace(/^ · /, "");
  const outbound = {
    ...payload,
    observations: `${marker}${note ? ` · ${note}` : ""}`.slice(0, 500),
    // Always stamped: a credit note is a legal document (Resolución DIAN).
    stamp: { send: true },
  };

  /**
   * M.2b (§16.3-A) — this attempt's claim write matched no row: an admin
   * released the claim while the attempt was in flight, and another request
   * may hold this Provet credit note now. Nothing is overwritten. After Siigo
   * returned a credit note (or may have: `unknown`) a second one may exist:
   * `credit_note_claim.fence_miss`. After a proven 4xx nothing was created: logged only.
   */
  const recordFenceMiss = (write: "closed" | "unknown" | "released", documentId: string | null) => {
    console.error(`[credit_note_claims] el claim de la NC Provet #${provetCreditNoteId} ya no es de este intento; no se tocó (${write}).`);
    if (write === "released") return;
    schedule(() =>
      writeAuditEvent({
        event: "credit_note_claim.fence_miss",
        outcome: "uncertain",
        actor_role: guard.payload.admin ? "admin" : "employee",
        actor_user_id: actorUserId,
        code: write,
        consultation_id: documentKey,
        document_id: documentId,
        related_id: provetCreditNoteId,
        vercel_id: req.headers.get("x-vercel-id"),
      }),
    );
  };

  // --- Claim, emit, resolve ---------------------------------------------------
  // M.2b — set once the claim is taken: the identity every later claim write is fenced on.
  let attempt: CreditNoteAttempt | null = null;
  let postTimeoutMs = SIIGO_POST_TIMEOUT_MS;
  try {
    // Before the claim: an auth failure must not leave a claim behind.
    const { accessToken, partnerId } = await getSiigoAccessToken(undefined, deadline);
    // Task 1.6 — the POST gets min(120 s, time left). Checked BEFORE the
    // claim: if not even a short POST fits, nothing is sent or claimed.
    if (Math.min(SIIGO_POST_TIMEOUT_MS, deadline.remainingMs()) < MIN_POST_TIMEOUT_MS) return notStartedTimeBudget();
    attempt = await acquireCreditNoteClaim({
      provetCreditNoteId,
      consultationId: documentKey,
      siigoInvoiceId: payload.invoice,
      dianReason: payload.reason,
      idempotencyKey,
      amountCents: analysis.totalCents,
      invoiceTotalCents,
      actorUserId,
    });
    const claimed = attempt;
    // Re-read AFTER the claim: time spent waiting on its row lock comes out of the POST.
    postTimeoutMs = Math.min(SIIGO_POST_TIMEOUT_MS, deadline.remainingMs());

    // Task 10.24 — a 429 is waited out (new key per retry) only if a short
    // POST still fits after the wait: no reconciliation follows here, so the
    // reserve is the short POST alone. The final 429 releases the claim below.
    const response = await submitWithRateLimitWait(
      (key, timeout) => {
        postTimeoutMs = timeout;
        return submitCreditNote(outbound, accessToken, partnerId, key, timeout);
      },
      {
        idempotencyKey,
        timeoutMs: postTimeoutMs,
        deadline,
        waits: { count: 0 },
        minPostTimeoutMs: MIN_POST_TIMEOUT_MS,
        afterPostReserveMs: () => 0,
        logLabel: `[partial-credit-notes] ${provetCreditNoteId} `,
        provablyCreatedNothing,
      },
    );
    // Task 4.4 (§6.2-A, D3) — claim closed + the credit note's history row
    // (display fields copied from the original's row in the database) in one
    // transaction. Never throws: the document IS in Siigo, so a database
    // failure is `history.persisted: false`, never an error; the claim then
    // stays `pending` (blocks a second emission) if even the fallback failed.
    // Task 4.10 — `resolved` only if the DIAN `Accepted` it; `Rejected` →
    // `rejected` (out of the cap, back in the queue with the reason), anything
    // else → `unknown`. Still a 200: the document exists in Siigo either way.
    // M.2b — a fence miss is still a 200 with the document: it exists.
    const { fenceMiss, ...history } = await recordPartialCreditNote({
      attempt: claimed,
      consultationId: documentKey,
      siigoInvoiceId: payload.invoice,
      response,
      actorUserId,
    });
    if (fenceMiss) recordFenceMiss("closed", response.id);
    return NextResponse.json({ ...response, provetCreditNoteId, history });
  } catch (err) {
    if (err instanceof CreditNotePreconditionError) return fail(409, "credit_note_precondition", err.message);
    if (err instanceof CreditNoteClaimConflictError) return fail(409, "credit_note_already_claimed", err.message);
    if (err instanceof CreditNoteExceedsInvoiceError) return fail(409, "credit_note_exceeds_invoice", err.message);
    // P4/A2 T4 — refused inside the claim transaction (`invoices.payment_mode`): nothing sent, nothing claimed.
    if (err instanceof CreditModeInvoiceError) return fail(409, err.code, err.message);
    if (err instanceof SiigoAuthError) {
      // Task 2.5 — only the pre-claim auth receives the deadline.
      if (!attempt && ranOutOfBudget(err.code, deadline)) return notStartedTimeBudget();
      return fail(502, err.code, "Error de autenticación con Siigo.");
    }

    if (attempt) {
      // M.2b — fenced: a claim an admin released mid-flight (and maybe another
      // request took) is never deleted or marked from here.
      if (provablyCreatedNothing(err)) {
        try {
          if (!(await releaseCreditNoteClaim(attempt))) recordFenceMiss("released", null);
        } catch (e) {
          console.error("[credit_note_claims] no se pudo liberar", provetCreditNoteId, e);
        }
        const e = err as SiigoApiError;
        return fail(e.status ?? 400, e.code, e.message);
      }
      // Ambiguous (timeout, 5xx, duplicate, network). Automatic reconciliation
      // is NOT attempted: Siigo's credit-note list matches by invoice, and a
      // partial credit note is by definition not the only one an invoice may
      // carry — a match would be a guess. Blocked and visible instead.
      const reason = err instanceof Error ? err.message : String(err);
      try {
        if (!(await markCreditNoteUnknown(attempt, reason))) recordFenceMiss("unknown", null);
      } catch (e) {
        // Left `pending`: still blocks a second emission, still visible to an admin.
        console.error("[credit_note_claims] no se pudo marcar unknown", provetCreditNoteId, e);
      }
      // Task 1.6 — a clamped POST that timed out was cut by the request
      // deadline, not by Siigo's own 120 s: same `unknown` claim, honest code.
      // F-03 — Siigo answered 2xx: the credit note exists, only its body was unreadable.
      if (err instanceof SiigoResponseUnreadableError) {
        return fail(502, "credit_note_created_unreadable", `${err.message} Quedó bloqueada: resuélvala en el panel de Emisiones bloqueadas.`);
      }
      if (postTimeoutMs < SIIGO_POST_TIMEOUT_MS && err instanceof SiigoApiError && err.code === "request_timeout") {
        return fail(
          504,
          "credit_note_time_budget_exhausted",
          "Se agotó el tiempo de la petición antes de que Siigo confirmara la nota crédito; pudo haberse creado igualmente. Quedó bloqueada: verifique en Siigo Nube y resuélvala en el panel de Emisiones bloqueadas antes de reintentar.",
        );
      }
      return fail(
        502,
        "credit_note_unknown",
        `No se pudo confirmar si Siigo creó la nota crédito (${reason}). Quedó bloqueada: verifique en Siigo Nube y resuélvala en el panel de Emisiones bloqueadas antes de reintentar.`,
      );
    }
    if (err instanceof SiigoApiError) return fail(err.status ?? 502, err.code, err.message);
    return opaqueError("partial-credit-notes", err, 500, "default", "Error inesperado al emitir la nota crédito. No se envió nada a Siigo; reintente.");
  }
}

/** Task 3.4 (§7.2-A8) — the outcome is recorded after the response, from copies; the handler runs unchanged. */
export const POST = withAudit(describePartialCreditNoteEmit, emitPartialCreditNote);
