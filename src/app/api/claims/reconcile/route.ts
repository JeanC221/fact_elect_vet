import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { sessionUserId } from "@/services/auth";
import { requireAdmin } from "@/services/routeGuard";
import { bearerToken, verifyCronSecret } from "@/services/cronAuth";
import { readSiigoRequestCap, runClaimReconciliation, type ReconcileRunSummary } from "@/services/claimReconciler";
import { claimReconcileSlot } from "@/services/reconcileThrottle";
import { runDianRefresh } from "@/services/dianRefresher";
import { getSiigoAccessToken } from "@/services/siigoAuth";
import { createDeadline, REQUEST_BUDGET_MS } from "@/services/httpTimeout";
import type { ReconcileTrigger } from "@/mappers/auditEvent";

export const dynamic = "force-dynamic";
// Same budget as the emission routes: REQUEST_BUDGET_MS (280 s) + margin.
export const maxDuration = 300;

/**
 * Task 6.8 — one orphan-claim reconciliation pass on demand
 * (`docs/AUDIT_REPORT.md` §8.2-E). Two ways in, never mixed:
 * - `Authorization: Bearer <CRON_SECRET>` → the hourly workflow (trigger
 *   `cron`, actor `system`). With that header only the secret counts: a session
 *   cookie next to a wrong token is still 401. `proxy.ts` lets exactly this
 *   path + method through without a cookie when the header is present.
 * - Otherwise an admin session (the panel's "Reconciliar ahora", trigger
 *   `admin`); employee → 403, nothing → 401.
 *
 * Blast radius of a leaked secret: it only starts passes (leased, idempotent,
 * capped per pass, at most one cron/admin pass per 2 minutes — an atomic start
 * slot, `reconcileThrottle.ts`) and the answer carries counts and codes only —
 * no consultation, document or customer data. Task 11.8: after the claims,
 * the DIAN status refresh (`dianRefresher.ts`) runs on what they left of the
 * Siigo cap (none left → it does not run, `dian: null`). Besides that slot
 * (`ops.reconcile_start`) and the pass's own events, this route writes nothing.
 */

const errorResponse = (status: number, code: string, message: string) =>
  NextResponse.json({ error: { code, message } }, { status });

type Caller = { ok: true; trigger: Exclude<ReconcileTrigger, "queue">; actorUserId: string | null } | { ok: false; response: NextResponse };

async function authenticate(req: NextRequest): Promise<Caller> {
  const token = bearerToken(req.headers);
  if (token !== null) {
    const auth = verifyCronSecret(token);
    if (!auth.ok) return { ok: false, response: errorResponse(auth.status, auth.code, auth.message) };
    return { ok: true, trigger: "cron", actorUserId: null };
  }
  const guard = await requireAdmin(req);
  return guard.ok ? { ok: true, trigger: "admin", actorUserId: sessionUserId(guard.payload) } : guard;
}

/** Counts and codes only (§8.2-E): never consultation ids, document ids or amounts. */
function summaryBody(summary: ReconcileRunSummary) {
  const codes: Record<string, number> = {};
  for (const r of summary.results) codes[r.code] = (codes[r.code] ?? 0) + 1;
  // Task 6.12 — outcome counts of the history-orphan repairs, never their ids.
  const historyRepairs: Record<string, number> = {};
  for (const r of summary.historyRepairs) historyRepairs[r.outcome] = (historyRepairs[r.outcome] ?? 0) + 1;
  return {
    throttled: false,
    trigger: summary.trigger,
    candidates: summary.candidates,
    decided: summary.decided,
    skipped: summary.skipped,
    siigoRequests: summary.siigoRequests,
    stop: summary.stop,
    codes,
    historyRepairs,
    dian: summary.dian,
  };
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const deadline = createDeadline(REQUEST_BUDGET_MS);
  const caller = await authenticate(req);
  if (!caller.ok) return caller.response;

  try {
    if (!(await claimReconcileSlot(caller.trigger, undefined, caller.actorUserId))) {
      return NextResponse.json({ throttled: true, trigger: caller.trigger });
    }
  } catch (err) {
    console.error("[reconcile] no se pudo reservar la pasada:", err);
    return errorResponse(
      503,
      "database_unavailable",
      "No se pudo iniciar la reconciliación: la base de datos no respondió. No se tocó ninguna emisión. Reintente.",
    );
  }

  try {
    const trigger = caller.trigger;
    const summary = await runClaimReconciliation(
      {
        trigger,
        actorUserId: caller.actorUserId,
        maxSiigoRequests: await readSiigoRequestCap(),
        dianRefresh: ({ maxSiigoRequests, getSiigo }) =>
          runDianRefresh({ trigger, actorUserId: caller.actorUserId, maxSiigoRequests }, { getSiigo, deadline }),
      },
      { getSiigo: () => getSiigoAccessToken(undefined, deadline), deadline },
    );
    return NextResponse.json(summaryBody(summary));
  } catch (err) {
    // Usually the lease failing (nothing touched), but not provably: claims
    // already finished stay finished, so the message does not claim either way.
    console.error("[reconcile] la pasada falló:", err);
    return errorResponse(
      503,
      "reconcile_failed",
      "La reconciliación no pudo completarse (base de datos o datos de un claim; ver el registro del servidor). Reintente en unos minutos.",
    );
  }
}
