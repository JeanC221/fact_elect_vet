import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getProvetAccessToken, ProvetAuthError } from "@/services/provetAuth";
import {
  fetchConsultationsModifiedSince,
  fetchInvoicesForConsultations,
  fetchCreditNotes,
  staleRange,
  syncWindowDays,
  STALE_RANGE_DAYS,
  ProvetApiError,
} from "@/services/provetApi";
import { listClaimsForConsultations, type InvoiceClaim } from "@/services/invoiceClaims";
import { classifyStalePending, staleConsultationsInRange } from "@/mappers/stalePending";
import { requireAdmin } from "@/services/routeGuard";
import { createDeadline, REQUEST_BUDGET_MS } from "@/services/httpTimeout";

export const dynamic = "force-dynamic";
// REQUEST_BUDGET_MS (280 s) + 20 s margin, same pattern as the emission routes:
// the range holds ~30 days of consultations, read in serial pages and batches.
export const maxDuration = 300;

/**
 * Task 2.18 — on-demand, read-only admin view of consultations that left the
 * queue's sync window (task 2.16) without a DIAN document. Closes the risk
 * 2.16 declared: an unbilled consultation older than the window is no longer
 * in the queue.
 *
 * Admin-only: `requireAdmin` here AND `ADMIN_ONLY_RULES` in `proxy.ts`, same
 * defense-in-depth as `/api/annulment-detector`.
 *
 * - Range `[windowStart − STALE_RANGE_DAYS, windowStart]` by `modified` on
 *   `/consultation/` — never the whole history. Provet is asked only for the
 *   lower bound (`fetchConsultationsModifiedSince` says why); the upper bound
 *   and the dedupe run here, BEFORE any child read or DB query.
 * - Their ordinary invoices by `consultation__in` (task 2.17 batches) and the
 *   credit notes (C-18 flag), shown per row; the DIAN side is the cross with
 *   `invoice_claims`, here on the server (`classifyStalePending` has the rule).
 * - NO polling and NO queue cache (2.15): the panel loads it with a button,
 *   and the claims must be read now, not 30 s ago.
 * - Read-only: emits nothing, releases nothing.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const deadline = createDeadline(REQUEST_BUDGET_MS);
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;

  const { from, to } = staleRange();
  const meta = {
    syncWindowDays: syncWindowDays(),
    rangeDays: STALE_RANGE_DAYS,
    from: from.toISOString(),
    to: to.toISOString(),
  };

  let consultations;
  let invoices;
  let creditNotes;
  try {
    const token = await getProvetAccessToken(deadline);
    consultations = staleConsultationsInRange(
      await fetchConsultationsModifiedSince(from, token, deadline),
      to,
    );
    // Empty range → no child read at all (nothing to join).
    [invoices, creditNotes] = consultations.length === 0
      ? [[], []]
      : await Promise.all([
          fetchInvoicesForConsultations(consultations.map((c) => c.id), token, deadline),
          fetchCreditNotes(token, deadline),
        ]);
  } catch (err) {
    const code = err instanceof ProvetAuthError || err instanceof ProvetApiError ? err.code : "unknown";
    const message = err instanceof Error ? err.message : "Error desconocido al consultar Provet.";
    return NextResponse.json({ error: { code, message } }, { status: 502 });
  }

  let claims: InvoiceClaim[];
  try {
    claims = await listClaimsForConsultations(consultations.map((c) => c.id));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error al consultar los claims de emisión.";
    return NextResponse.json({ error: { code: "storage_unavailable", message } }, { status: 503 });
  }

  const { stale, openClaims } = classifyStalePending(consultations, invoices, creditNotes, claims);
  return NextResponse.json({
    stale,
    openClaims,
    count: stale.length,
    meta: { ...meta, provetConsultations: consultations.length },
  });
}
