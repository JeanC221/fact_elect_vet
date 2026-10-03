import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { siigoCreditNoteSchema } from "@/mappers/creditNote";
import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import { generateIdempotencyKey, SiigoApiError, SIIGO_POST_TIMEOUT_MS, submitCreditNote } from "@/services/siigoApi";
import { reconcileCreditNote, ReconciliationBudgetExhaustedError } from "@/services/creditNoteReconciliation";
import { createDeadline, REQUEST_BUDGET_MS } from "@/services/httpTimeout";
import { AmbiguousReconciliationError, ReconciliationTruncatedError } from "@/services/invoiceReconciliation";
import {
  acquireAnnulmentClaim,
  annulmentConflictMessage,
  AnnulmentBlockedByCreditNoteError,
  AnnulmentInvoiceMismatchError,
  AnnulmentNotAllowedError,
  markClaimAnnulled,
  releaseAnnulmentClaim,
} from "@/services/invoiceClaims";
import { requireAdmin } from "@/services/routeGuard";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * `consultationId` is mandatory so the emission claim can be marked annulled
 * once the credit note is accepted. Without it the consultation would stay
 * blocked forever after being voided — and re-billing a voided invoice is the
 * whole point of issuing a credit note.
 */
const creditNoteRequestSchema = z.object({
  consultationId: z.string().trim().min(1).max(100),
  payload: siigoCreditNoteSchema,
});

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

/**
 * Task 12.3 (D4) — admin-only: `requireAdmin` here AND `ADMIN_ONLY_RULES` in
 * `proxy.ts`, same defense-in-depth pattern as `/api/annulment-detector`.
 * Rejected before the body is read: no claim, no Siigo call.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const deadline = createDeadline(REQUEST_BUDGET_MS);
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;
  let consultationId: string | null = null;
  let claimHeld = false;
  // Set once the claim's fate (release / mark-annulled / deliberately left
  // as `annulling`) has already been decided inside the try block below, so
  // the generic outer cleanup never re-derives it from the WRONG error (e.g.
  // a 401 thrown by the reconciliation lookup itself must never be read as
  // "Siigo proved the credit note was not created").
  let claimResolved = false;
  try {
    const body = await req.json();
    const { consultationId: id, payload } = creditNoteRequestSchema.parse(body);
    consultationId = id;
    const idempotencyKey = req.headers.get("X-Idempotency-Key") ?? generateIdempotencyKey();
    // Task 2.5 — the auth consumes the request deadline: spent → 503 below, no claim.
    const { accessToken, partnerId } = await getSiigoAccessToken(undefined, deadline);

    // Task 1.6 — the POST gets its own 120 s ceiling clamped so that a
    // reconciliation still fits after it. Checked BEFORE the claim: if not
    // even a short POST fits, nothing is sent and nothing is claimed.
    if (Math.min(SIIGO_POST_TIMEOUT_MS, deadline.remainingMs() - reconcileReserveMs()) < MIN_POST_TIMEOUT_MS) {
      return creditNoteNotStartedTimeBudget();
    }

    // Atomic claim. If another device is already annulling this same
    // consultation, we never reach Siigo — the losing request stops here.
    // Task 12.2 — bound to `payload.invoice`: the claim only moves if that is
    // the invoice this consultation emitted, so the POST and the reconciliation
    // below (both keyed on `payload.invoice`) always target the claimed invoice.
    await acquireAnnulmentClaim(consultationId, payload.invoice);
    claimHeld = true;
    // Re-read AFTER the claim: time spent waiting on its row lock comes out of
    // the POST, never out of the reconciliation reserve.
    const postTimeoutMs = Math.min(SIIGO_POST_TIMEOUT_MS, deadline.remainingMs() - reconcileReserveMs());

    let response;
    try {
      response = await submitCreditNote(payload, accessToken, partnerId, idempotencyKey, postTimeoutMs);
    } catch (first) {
      if (provablyCreatedNothing(first)) throw first;

      // Ambiguous failure (timeout/5xx/unparseable response). Do not guess —
      // ask Siigo whether a credit note against this invoice already exists.
      await sleep(reconcileDelayMs());
      let existing;
      try {
        existing = await reconcileCreditNote(payload.invoice, accessToken, partnerId, deadline);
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
      if (existing) {
        await markClaimAnnulled(consultationId, existing.id);
        claimResolved = true;
        return NextResponse.json(existing);
      }
      // Siigo answered and confirmed the credit note genuinely does not
      // exist: safe to free the consultation for a clean retry.
      await releaseAnnulmentClaim(consultationId);
      claimResolved = true;
      throw first;
    }

    try {
      await markClaimAnnulled(consultationId, response.id);
    } catch (claimErr) {
      // The credit note IS stamped; failing here must not report failure to
      // the user. The consultation simply stays `annulling` until an admin
      // releases it — the safe direction, and loudly logged.
      console.error("[claims] nota crédito emitida pero el claim no se marcó como anulado:", consultationId, claimErr);
    }
    claimResolved = true;
    return NextResponse.json(response);
  } catch (err) {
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

    if (claimHeld && consultationId && !claimResolved) {
      try {
        if (provablyCreatedNothing(err)) {
          await releaseAnnulmentClaim(consultationId);
        }
        // Any other error reaching here is unresolved by construction (the
        // inner try/catch above already resolves every case it can reason
        // about). Leave the claim `annulling` rather than guess.
      } catch (claimErr) {
        console.error("[claims] no se pudo actualizar el claim de anulación", consultationId, claimErr);
      }
    }

    if (err instanceof AnnulmentTimeBudgetExhaustedError) {
      return NextResponse.json({ error: { code: "annulment_time_budget_exhausted", message: err.message } }, { status: 504 });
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
    // with time left keeps its 502). `!claimHeld` keeps a held claim from ever
    // being reported as "nothing was created".
    if (
      !claimHeld &&
      err instanceof SiigoAuthError &&
      (err.code === "request_budget_exhausted" || (err.code === "request_timeout" && deadline.expired()))
    ) {
      return creditNoteNotStartedTimeBudget();
    }
    if (err instanceof SiigoAuthError) {
      return NextResponse.json(
        { error: { code: err.code, message: "Error de autenticacion con Siigo." } },
        { status: 502 },
      );
    }
    if (err instanceof SiigoApiError) {
      const status = err.status ?? 502;
      return NextResponse.json({ error: { code: err.code, message: err.message } }, { status });
    }
    if (err instanceof z.ZodError) {
      const detail = err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | ");
      console.error("Credit note payload failed Zod validation:", detail);
      return NextResponse.json({ error: { code: "invalid_payload", message: `Payload inválido para Siigo: ${detail}` } }, { status: 400 });
    }
    const message = err instanceof Error ? err.message : "Error inesperado al generar la nota crédito.";
    return NextResponse.json({ error: { code: "default", message } }, { status: 500 });
  }
}
