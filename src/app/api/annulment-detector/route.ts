import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getPool } from "@/services/db";
import { getProvetAccessToken, ProvetAuthError } from "@/services/provetAuth";
import { fetchCreditNotesInProvet, syncWindowDays, ProvetApiError } from "@/services/provetApi";
import { detectUnreconciledAnnulments, type LocalInvoiceStatusLookup } from "@/mappers/annulmentDetector";
import { requireAdmin } from "@/services/routeGuard";
import { listCreditNoteClaims } from "@/services/creditNoteClaims";
import { opaqueError, provetFailureMessage } from "@/services/routeErrors";
import { normalizeInvoicePaymentMode } from "@/mappers/creditNoteRowPolicy";

export const dynamic = "force-dynamic";

/**
 * H-14 — read-only admin detector for a Provet-side annulment (credit note)
 * that has no matching `Annulled` status in our own `invoices` table yet.
 *
 * Admin-only: enforced here via `requireAdmin` AND at the edge by
 * `ADMIN_ONLY_RULES` in `proxy.ts`, same defense-in-depth pattern as
 * `/api/invoice-claims`.
 *
 * Deliberately GET-only: this is a detector, never an emitter (design
 * confirmed with Jean, `prompt_sesion_13.md`). Nothing here writes to
 * Provet, Siigo, or `invoices` — a candidate is resolved by running the
 * existing credit-note flow (`POST /api/credit-notes`) or by an admin
 * marking it by hand, both of which already update `invoices.status`, at
 * which point it stops showing up here.
 *
 * The local-invoices read is intentionally minimal — three columns, not the
 * full `InvoiceHistoryEntry` shape `/api/invoice-history` returns — because
 * `detectUnreconciledAnnulments` only ever looks at `consultationId`,
 * `invoiceId` and `status`; `payment_mode` (Plan NP · NP6) only tells the
 * panel whether the annulment is done in the app or in Siigo Nube.
 */

interface LocalInvoiceRow {
  consultation_id: string;
  invoice_id: string;
  status: string;
  /** NP6 — read in the same query; a failure is already the 503 below, never «contado». */
  payment_mode: unknown;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;

  let localInvoices: LocalInvoiceStatusLookup[];
  let handledByPartialFlow: Set<string>;
  let paymentModes: Map<string, unknown>;
  try {
    const pool = getPool();
    const result = await pool.query<LocalInvoiceRow>(
      "SELECT consultation_id, invoice_id, status, payment_mode FROM invoices",
    );
    localInvoices = result.rows.map((r) => ({
      consultationId: r.consultation_id,
      invoiceId: r.invoice_id,
      status: r.status,
    }));
    paymentModes = new Map(result.rows.map((r) => [r.invoice_id, r.payment_mode]));
    // C-19 — any claim (resolved or in flight) means the partial flow owns it.
    handledByPartialFlow = new Set((await listCreditNoteClaims()).map((c) => c.provetCreditNoteId));
  } catch (err) {
    return opaqueError("annulment-detector", err, 503, "storage_unavailable", "No se pudo leer el historial local de facturas. Reintente.");
  }

  try {
    const token = await getProvetAccessToken();
    const creditNotes = await fetchCreditNotesInProvet(token);
    const candidates = detectUnreconciledAnnulments(creditNotes, localInvoices, handledByPartialFlow).map((c) => ({
      ...c,
      invoicePaymentMode: normalizeInvoicePaymentMode(paymentModes.get(c.localInvoiceId)),
    }));
    return NextResponse.json({
      candidates,
      count: candidates.length,
      meta: { syncWindowDays: syncWindowDays() },
    });
  } catch (err) {
    const code = err instanceof ProvetAuthError || err instanceof ProvetApiError ? err.code : "unknown";
    return NextResponse.json({ error: { code, message: provetFailureMessage("annulment-detector", err) } }, { status: 502 });
  }
}
