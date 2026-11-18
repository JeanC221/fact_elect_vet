import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getPool } from "@/services/db";
import { getProvetAccessToken, ProvetAuthError } from "@/services/provetAuth";
import { fetchCreditNotes, fetchInvoicesForConsultations, ProvetApiError, syncWindowDays } from "@/services/provetApi";
import { readBillingStart } from "@/services/billingStartStore";
import { listCreditNoteClaims } from "@/services/creditNoteClaims";
import { alertBusinessDays, buildCreditNoteQueue, creditNoteConsultationToAnalyse, type InvoiceClaimLookup, type CreditNoteClaimLookup } from "@/mappers/creditNoteQueue";
import { extractId } from "@/mappers/provetToQueue";
import { creditNoteQueueCache } from "@/services/creditNoteQueueCache";
import { requireSession } from "@/services/routeGuard";
import { opaqueError, provetFailureMessage } from "@/services/routeErrors";

export const dynamic = "force-dynamic";

/**
 * C-19 — the credit-note queue (`buildCreditNoteQueue` holds every rule).
 * Session-level, not admin: the staff who bill are the ones who must see a
 * pending credit note and its alert.
 *
 * Credit notes are fetched UNWINDOWED (`fetchCreditNotes`: every credit note,
 * `credit_note__is=true`, no `modified__gte`): a credit note whose invoice this
 * app emitted must stay visible however old it gets — dropping it after
 * `PROVET_SYNC_WINDOW_DAYS` would be exactly the silent over-declaration the
 * alert exists to prevent. The window only filters pre-app history, by the
 * credit note's own date, inside `buildCreditNoteQueue`.
 *
 * Task 2.9 — the ordinaries come from `consultation__in` with the consultations
 * those credit notes reverse, not from the whole of `/invoice/`: the queue only
 * ever looks at an ordinary through its credit note's `original_consultation`.
 *
 * M.13 — the Provet reads go through `creditNoteQueueCache` (30 s per
 * instance, concurrent loads share one read); claims are read on every request.
 *
 * Any failure is an error response, never an empty list: "nothing pending"
 * must only ever mean nothing is pending.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;

  let invoiceClaims: InvoiceClaimLookup[];
  let creditNoteClaims: CreditNoteClaimLookup[];
  let billingStart: Date | null;
  try {
    const result = await getPool().query<{ consultation_id: string; status: string; invoice_id: string | null }>(
      "SELECT consultation_id, status, invoice_id FROM invoice_claims",
    );
    invoiceClaims = result.rows.map((r) => ({ consultationId: r.consultation_id, status: r.status, invoiceId: r.invoice_id }));
    creditNoteClaims = (await listCreditNoteClaims()).map((c) => ({
      provetCreditNoteId: c.provetCreditNoteId,
      status: c.status,
      lastError: c.lastError,
      siigoCreditNoteId: c.siigoCreditNoteId,
    }));
    // NC2 — an unreadable start throws (→ 503 below): never read as "no start saved".
    const { billingStartAt } = await readBillingStart();
    billingStart = billingStartAt === null ? null : new Date(billingStartAt);
  } catch (err) {
    return opaqueError("credit-note-queue", err, 503, "storage_unavailable", "No se pudo leer la base de datos (notas crédito o fecha de inicio de la app) para armar la cola de notas crédito. Reintente.");
  }

  try {
    const token = await getProvetAccessToken();
    const now = new Date();
    const windowStart = new Date(now.getTime() - syncWindowDays() * 24 * 60 * 60 * 1000);
    const allCreditNotes = (await creditNoteQueueCache.creditNotes.run("all", () => fetchCreditNotes(token))).filter((i) => extractId(i.original_consultation));
    // Corte C — only consultations with a credit note the queue can still list
    // (same predicate as `buildCreditNoteQueue`); EVERY credit note of those
    // consultations is kept, since `findFullReversal` sums them all.
    const consultations = Array.from(new Set(
      allCreditNotes
        .map((i) => creditNoteConsultationToAnalyse(i, { invoiceClaims, creditNoteClaims, windowStart }))
        .filter((id): id is string => id !== null),
    ));
    const wanted = new Set(consultations);
    const creditNotes = allCreditNotes.filter((i) => wanted.has(extractId(i.original_consultation)!));
    // M.13 — the Provet side is shared for 30 s (`creditNoteQueueCache`); the
    // claims above are read per request and crossed below.
    const ordinaries = (
      consultations.length
        ? await creditNoteQueueCache.ordinaries.run([...consultations].sort().join(","), () => fetchInvoicesForConsultations(consultations, token))
        : []
    ).filter((i) => !i.credit_note);
    const invoices = [...creditNotes, ...ordinaries];
    const rows = invoices.length ? await creditNoteQueueCache.rowCache.rowsFor(invoices, token) : [];
    const threshold = alertBusinessDays();
    const items = buildCreditNoteQueue({
      invoices,
      rows,
      invoiceClaims,
      creditNoteClaims,
      now,
      windowStart,
      billingStart,
      alertBusinessDays: threshold,
    });
    return NextResponse.json({
      items,
      meta: { alertBusinessDays: threshold, overdue: items.filter((i) => i.alert === "overdue").length },
    });
  } catch (err) {
    const code = err instanceof ProvetAuthError || err instanceof ProvetApiError ? err.code : "unknown";
    return NextResponse.json({ error: { code, message: provetFailureMessage("credit-note-queue", err) } }, { status: 502 });
  }
}
