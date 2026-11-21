import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getPool } from "@/services/db";
import { getProvetAccessToken, ProvetAuthError } from "@/services/provetAuth";
import { fetchCreditNotes, fetchInvoicesForConsultations, ProvetApiError, syncWindowDays } from "@/services/provetApi";
import { readBillingStart } from "@/services/billingStartStore";
import { listCreditNoteClaims } from "@/services/creditNoteClaims";
import { listOutsideMarkedIds } from "@/services/creditNoteOutsideMarks";
import { InvoicePaymentModesUnavailableError, queueInvoiceIds, readCurrentInvoicePaymentMode, readInvoicePaymentModes } from "@/services/invoicePaymentModes";
import type { InvoicePaymentMode } from "@/mappers/paymentMode";
import { alertBusinessDays, buildCreditNoteQueue, creditNoteToAnalyse, type InvoiceClaimLookup, type CreditNoteClaimLookup } from "@/mappers/creditNoteQueue";
import { creditNoteInScope, indexInvoicesById, missingOriginalIds, originalInvoiceIdOf } from "@/mappers/creditNoteOriginal";
import { fetchInvoicesByIdOneByOne } from "@/services/provetInvoiceDetail";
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
 * V8.3 — each credit note is joined to its original by
 * `credit_note_original_invoice` (Provet ignores that filter, so the join is in
 * `creditNoteOriginal.ts`), never by `original_consultation`. The originals are
 * read as cheaply as Provet allows, only for credit notes in scope
 * (`creditNoteInScope`): another NC is already in the NC list; a consultation
 * invoice comes from `consultation__in`, using the NC's `original_consultation`
 * only as a READ HINT (task 2.9: 1 call per 200); whatever is still missing — a
 * counter sale, or a hint that pointed elsewhere — is read one by one
 * (`fetchInvoicesByIdOneByOne`, capped, fail-loud). An original that cannot be
 * read is shown as invalid by the mapper, never dropped.
 *
 * M.13 — the Provet reads go through `creditNoteQueueCache` (30 s per
 * instance, concurrent loads share one read); claims are read on every request.
 *
 * NP2 — each row carries the payment mode stored on ITS invoice
 * (`invoices.payment_mode`, one `ANY($1)` read for the queue's invoices) and
 * `creditNoteRowPolicy.ts` decides with it whether a «Ya la hice en Siigo»
 * mark closes the row; `meta.currentPaymentMode` is today's selector (framing
 * only). Both are read here, never taken from the browser. Unreadable ⇒ 503.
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
  let outsideMarkedIds: string[];
  let currentPaymentMode: InvoicePaymentMode;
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
    // «Ya la hice en Siigo»: an unreadable table is a 503 below, never read as «no marks» (that would re-list them).
    outsideMarkedIds = await listOutsideMarkedIds();
    // NP2 — an unreadable selector is a 503, never «contado».
    currentPaymentMode = await readCurrentInvoicePaymentMode();
  } catch (err) {
    return opaqueError("credit-note-queue", err, 503, "storage_unavailable", "No se pudo leer la base de datos (notas crédito, devoluciones marcadas como hechas en Siigo, fecha de inicio de la app o forma de pago de la factura) para armar la cola de notas crédito. Reintente.");
  }

  try {
    const token = await getProvetAccessToken();
    const now = new Date();
    const windowStart = new Date(now.getTime() - syncWindowDays() * 24 * 60 * 60 * 1000);
    const allCreditNotes = await creditNoteQueueCache.creditNotes.run("all", () => fetchCreditNotes(token));
    const claimInputs = { invoiceClaims, creditNoteClaims, windowStart, billingStart };
    const inScope = allCreditNotes.filter((i) => creditNoteInScope(i, claimInputs));
    const consultations = Array.from(new Set(inScope.map((i) => extractId(i.original_consultation)).filter((id): id is string => id !== null)));
    const ordinaries = (
      consultations.length
        ? await creditNoteQueueCache.ordinaries.run([...consultations].sort().join(","), () => fetchInvoicesForConsultations(consultations, token))
        : []
    ).filter((i) => !i.credit_note);
    const missing = missingOriginalIds(inScope, [...allCreditNotes, ...ordinaries]).sort();
    const detailed = missing.length
      ? await creditNoteQueueCache.originals.run(missing.join(","), () => fetchInvoicesByIdOneByOne(missing, token))
      : [];
    const byId = indexInvoicesById([...allCreditNotes, ...ordinaries, ...detailed]);
    // Corte C — rows only for what the queue can still list: the credit notes
    // that survive the row-free exclusions, every other credit note of the same
    // ORIGINAL (V8.4: `findFullReversalOfInvoice` sums them all, by the NC's link) and their originals.
    const links = inScope.map((i) => creditNoteToAnalyse(i, byId, claimInputs));
    const listed = inScope.filter((_, n) => links[n] !== null);
    // NP2 — the stored mode of the invoices the queue can list (by the original's key), one query.
    const keys = links.flatMap((l) => (l && l.kind !== "unresolved" ? [l.documentKey] : []));
    const invoicePaymentModes = await readInvoicePaymentModes(queueInvoiceIds(keys, invoiceClaims));
    const listedOriginals = new Set(listed.map(originalInvoiceIdOf).filter((id): id is string => id !== null));
    const creditNotes = allCreditNotes.filter((i) => listed.includes(i) || listedOriginals.has(originalInvoiceIdOf(i) ?? ""));
    const originalIds = new Set(creditNotes.map(originalInvoiceIdOf));
    const originals = [...byId.values()].filter((i) => !creditNotes.includes(i) && originalIds.has(extractId(i.url) ?? i.id));
    const invoices = [...creditNotes, ...originals];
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
      outsideMarkedIds,
      invoicePaymentModes,
    });
    return NextResponse.json({
      items,
      meta: { alertBusinessDays: threshold, overdue: items.filter((i) => i.alert === "overdue" && !i.outsideMarked).length, currentPaymentMode },
    });
  } catch (err) {
    if (err instanceof InvoicePaymentModesUnavailableError) {
      return opaqueError("credit-note-queue", err.detail, 503, "storage_unavailable", err.message);
    }
    const code = err instanceof ProvetAuthError || err instanceof ProvetApiError ? err.code : "unknown";
    return NextResponse.json({ error: { code, message: provetFailureMessage("credit-note-queue", err) } }, { status: 502 });
  }
}
