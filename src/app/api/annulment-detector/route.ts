import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getPool } from "@/services/db";
import { getProvetAccessToken, ProvetAuthError } from "@/services/provetAuth";
import { fetchCreditNotesInProvet, syncWindowDays, ProvetApiError } from "@/services/provetApi";
import { detectUnreconciledAnnulments, type LocalInvoiceStatusLookup } from "@/mappers/annulmentDetector";
import { requireAdmin } from "@/services/routeGuard";
import { listCreditNoteClaims } from "@/services/creditNoteClaims";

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
 * `invoiceId` and `status`.
 */

interface LocalInvoiceRow {
  consultation_id: string;
  invoice_id: string;
  status: string;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;

  let localInvoices: LocalInvoiceStatusLookup[];
  let handledByPartialFlow: Set<string>;
  try {
    const pool = getPool();
    const result = await pool.query<LocalInvoiceRow>(
      "SELECT consultation_id, invoice_id, status FROM invoices",
    );
    localInvoices = result.rows.map((r) => ({
      consultationId: r.consultation_id,
      invoiceId: r.invoice_id,
      status: r.status,
    }));
    // C-19 — any claim (resolved or in flight) means the partial flow owns it.
    handledByPartialFlow = new Set((await listCreditNoteClaims()).map((c) => c.provetCreditNoteId));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error al consultar el historial local de facturas.";
    return NextResponse.json({ error: { code: "storage_unavailable", message } }, { status: 503 });
  }

  try {
    const token = await getProvetAccessToken();
    const creditNotes = await fetchCreditNotesInProvet(token);
    const candidates = detectUnreconciledAnnulments(creditNotes, localInvoices, handledByPartialFlow);
    return NextResponse.json({
      candidates,
      count: candidates.length,
      meta: { syncWindowDays: syncWindowDays() },
    });
  } catch (err) {
    const code = err instanceof ProvetAuthError || err instanceof ProvetApiError ? err.code : "unknown";
    const message = err instanceof Error ? err.message : "Error desconocido al consultar Provet.";
    return NextResponse.json({ error: { code, message } }, { status: 502 });
  }
}
