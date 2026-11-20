import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getProvetAccessToken, ProvetAuthError } from "@/services/provetAuth";
import {
  fetchConsultations,
  fetchClientsByIds,
  fetchPatientsByIds,
  fetchQueueInvoices,
  fetchPhoneNumbersByClients,
  syncWindowDays,
  ProvetApiError,
} from "@/services/provetApi";
import { buildQueueFromProvet, extractId } from "@/mappers/provetToQueue";
import { buildCounterSaleQueue } from "@/mappers/counterSaleToQueue";
import { fetchCounterSales } from "@/services/provetCounterSales";
import { requireSession } from "@/services/routeGuard";
import { sessionUserId } from "@/services/auth";
import { provetFailureMessage } from "@/services/routeErrors";
import { freezeDeep, queueReadCache, type QueuePayload } from "@/services/queueReadCache";
import { withPollMetrics, summarizePoll } from "@/services/provetMetrics";
import { invoiceRowCache } from "@/services/invoiceRowCache";
import { isFinalizedProvetInvoice } from "@/mappers/provetInvoiceStatus";
import { createDeadline, QUEUE_BUDGET_MS, type Deadline } from "@/services/httpTimeout";
import { translateSiigoError } from "@/services/errorTranslator";
import { SiigoApiError } from "@/services/siigoApi";
import { scheduleQueueReconciliation } from "@/services/queueReconcileTrigger";
import { crossQueueState, queueCutoffFacts } from "@/services/queueStateCross";
import { rowCutoffClass } from "@/mappers/billingCutoff";
import { DEVICE_ID_PATTERN } from "@/mappers/deviceId";
import { externalMatchesFor, siigoInvoiceIndex } from "@/services/siigoInvoiceIndex";
import { directEmissionEnabled } from "@/services/directEmission";

export const dynamic = "force-dynamic";
// QUEUE_BUDGET_MS (60 s) + 20 s margin for serialization (same pattern as 1.4).
export const maxDuration = 80;

/**
 * Task 2.7 + 2.15 — polls of the same instance share one Provet fan-out: while
 * it is in flight (single-flight) and for QUEUE_CACHE_TTL_MS after it started
 * (`queueReadCache`). Key = sync window. Per instance only (Vercel Fluid), not
 * across instances. `requireSession` stays per request; the Provet token is
 * asked for only by the leader, so a cache hit touches neither Provet nor its
 * token endpoint. Errors are never cached.
 *
 * RULE (T5): the cache holds Provet data ONLY. When the queue is crossed with
 * `invoice_claims`, that cross runs per request, AFTER `queueReadCache.run`,
 * never inside the cached function — a claim taken seconds ago must show up on
 * the next poll, not 30 s later — and it builds new rows: the cached payload is
 * shared by every request and frozen (`freezeDeep`).
 *
 * Task 5.5 applies that rule: `crossQueueState` below.
 *
 * Accepted trade-offs: (a) Provet's own fields (items, totals, a consultation
 * that just appeared) may be up to TTL old; the billing state is not, since it
 * comes from the per-request cross. (b) A hit does not ask for the token, so a
 * broken Provet credential surfaces up to 30 s later.
 */
const ranOutOfBudget = (code: string, deadline: Deadline) =>
  code === "request_budget_exhausted" || (code === "request_timeout" && deadline.expired());

/**
 * Rate limits are enforced per endpoint over a rolling 60-second window, not
 * globally (developers.provetcloud.com/restapi/ratelimit.html), so firing
 * these 5 calls in parallel spends one request against five SEPARATE budgets
 * rather than five against one. `/invoicerow/` is no longer part of this
 * parallel batch — see H-1 below. Since task 2.10 `/invoice/` costs TWO
 * calls per poll (`consultation__in` + `credit_note__is`, see
 * `fetchQueueInvoices`), both after `/consultation/` because one needs its ids.
 *
 * Steady-state cost per device: 3 polls/min (NEXT_PUBLIC_QUEUE_POLL_MS = 20s)
 * = 3 requests/min against each of these endpoints — 6 against `/invoice/` —
 * plus the sequential `/invoicerow/` call below. With the real team (owner +
 * receptionists, ~4 devices) that is ~12 requests/min per endpoint, ~24
 * against `/invoice/` (limit 60/min), before the weight below. Since task
 * 2.15 that is the cost per INSTANCE, not per device: at most 2 fan-outs/min
 * (TTL 30 s) whatever the number of devices polling the same instance.
 *
 * The unresolved multiplier is the per-call WEIGHT: a custom page_size counts
 * as `ceil(requested_page_size / endpoint_default_page_size)` requests.
 * provetApi.ts requests each endpoint's default page size (50, task 2.12: weight 1) and follows the `next` links to the
 * end (firstPage(), despite its name, is NOT single-page); the defaults are only
 * published in each endpoint's own Provet REST API Schema page, which needs
 * production credentials to inspect. If a default turned out to be 20, the
 * weight could be substantial and the figure above rises accordingly —
 * still plausibly within budget, but unverified. Confirm the defaults once
 * production credentials exist and revisit NEXT_PUBLIC_QUEUE_POLL_MS then.
 *
 * Client-side deduplication (interval + focus + visibilitychange + extra tabs
 * collapsed into one poll per device) lives in consultationQueueCache.ts.
 * Cross-DEVICE coordination is deliberately not implemented — rationale in
 * useConsultationQueue.ts.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const startedAt = Date.now();
  const deadline = createDeadline(QUEUE_BUDGET_MS);
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  // F.6 — the Siigo index, in parallel with Provet and outside its cache; it
  // never throws and waits at most SIIGO_INDEX_BUDGET_MS.
  const siigoIndexP = siigoInvoiceIndex.read(syncWindowDays(), deadline);
  try {
    const { rows, provetConsultations } = await queueReadCache.run(
      syncWindowDays(),
      async () => freezeDeep(await measuredFetchQueue(await getProvetAccessToken(deadline), deadline)),
      {
        deadline,
        onExhausted: () =>
          new ProvetApiError(
            "request_budget_exhausted",
            "Se agotó el tiempo disponible de la petición esperando la cola de Provet.",
          ),
      },
    );
    // F.2b — the light poll (`/api/queue-state`) of this instance classifies against these rows.
    queueCutoffFacts.remember(rows);
    // Task 5.5 (§9.2-D) — per request, cache hit or not, AFTER the cached
    // read; never throws. New row objects: the cached payload is frozen and shared.
    // F.2b — the billing cutoff comes in the same read, per request, never
    // cached: a cutoff saved a second ago applies to this poll.
    const byId = new Map(rows.map((row) => [row.id, row]));
    const cross = await crossQueueState(
      rows.map((row) => row.id),
      deviceIdOf(req),
      deadline,
      (id, cutoff) => {
        const row = byId.get(id);
        return row ? rowCutoffClass(row, cutoff) : undefined;
      },
      "queue",
      sessionUserId(guard.payload), // PC6: only decides `sameUser`
    );
    // F.6 — per request over EVERY row of the window (F.5's collision rule
    // only sees the rows it gets); `null` = «no verificado».
    const external = externalMatchesFor(rows, await siigoIndexP);
    // `meta` exists so an empty queue is never ambiguous. Provet returning
    // zero consultations looks identical, on screen, to "nothing left to
    // invoice" — and a misconfigured PROVET_SYNC_WINDOW_DAYS produces exactly
    // that (a 30-day window against a tenant whose data is older returns 0 on
    // every endpoint). Reporting what was actually fetched, and over what
    // window, lets the UI say which of the two it is instead of showing a
    // silent blank list.
    const response = NextResponse.json({
      rows: rows.map((row) => ({
        ...row,
        queueState: cross.states?.get(row.id) ?? null,
        externalMatch: external.byRow.get(row.id) ?? null,
      })),
      count: rows.length,
      meta: {
        provetConsultations,
        syncWindowDays: syncWindowDays(),
        queueState: cross.states ? "ok" : "unavailable",
        serverNow: cross.serverNow,
        siigoIndex: external.meta,
        // E.2 (§22.2) — the server switch, read per request: whether the queue may draw «Facturar» (E.5).
        directEmission: directEmissionEnabled(),
      },
    });
    // Task 6.10 (§8.2-G) — after the response, outside the cache, at most once
    // per instance every 5 min; it never changes or fails this answer.
    scheduleQueueReconciliation(startedAt, maxDuration * 1000);
    return response;
  } catch (err) {
    const code = err instanceof ProvetAuthError || err instanceof ProvetApiError ? err.code : "unknown";
    if (ranOutOfBudget(code, deadline)) {
      const t = translateSiigoError(new SiigoApiError("queue_time_budget_exhausted", ""));
      return NextResponse.json(
        { error: { code: t.code, message: t.message }, rows: [], count: 0 },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: { code, message: provetFailureMessage("consultations", err) }, rows: [], count: 0 }, { status: 502 });
  }
}

/**
 * `X-Device-Id` only decides `editing.mine`. Absent or malformed → `null` (at
 * worst the caller's own lock reads as another workstation's), never a 400 or
 * a 500 of the poll: `readQueueState` throws `RangeError` on a bad id (§H 5.4).
 */
function deviceIdOf(req: NextRequest): string | null {
  const raw = req.headers.get("x-device-id");
  return raw !== null && DEVICE_ID_PATTERN.test(raw) ? raw : null;
}

/**
 * Task 2.14 (H-15) — one `console.info` JSON line per fan-out with per-endpoint
 * calls, 429s, `Retry-After` and latency. Only the flight leader runs this, so
 * joiners (2.7) add no line. Measurement only: result and errors pass through.
 */
async function measuredFetchQueue(token: string, deadline: Deadline): Promise<QueuePayload> {
  const startedAt = Date.now();
  const outcome = await withPollMetrics(() => fetchQueue(token, deadline));
  const ok = "value" in outcome;
  console.info(
    JSON.stringify(
      summarizePoll(outcome.metrics, {
        provetConsultations: ok ? outcome.value.provetConsultations : null,
        totalMs: Date.now() - startedAt,
        ok,
      }),
    ),
  );
  if (!ok) throw outcome.error;
  return outcome.value;
}

async function fetchQueue(token: string, deadline: Deadline): Promise<QueuePayload> {
  // Task 2.10 — `/invoice/` is scoped to the window's consultations
  // (`fetchQueueInvoices`: their invoices + the credit notes reversing them),
  // so the H-1 ceiling below counts this window, not the clinic's history.
  // Task 2.11 — clients, patients and phones are likewise read by the ids the
  // window's consultations reference (`id__in` / `client__in`), not whole.
  // Chained on `consultations` because they need their ids; still concurrent
  // with each other.
  const consultationsP = fetchConsultations(token, deadline);
  // V1.4 — counter sales (`countersale: true`, no consultation) do not depend on the consultations; they
  // join the same cached read. A failed read fails the poll (V1.2): never a queue without them.
  const [consultations, clients, patients, invoices, phoneNumbers, counterSales] =
    await Promise.all([
      consultationsP,
      consultationsP.then((cs) => fetchClientsByIds(cs.map((c) => extractId(c.client)), token, deadline)),
      consultationsP.then((cs) =>
        fetchPatientsByIds(cs.flatMap((c) => c.patients.map((p) => extractId(p))), token, deadline)),
      consultationsP.then((cs) => fetchQueueInvoices(cs.map((c) => c.id), token, deadline)),
      consultationsP.then((cs) => fetchPhoneNumbersByClients(cs.map((c) => extractId(c.client)), token, deadline)),
      fetchCounterSales(token, deadline),
    ]);
  // H-1 — `/invoicerow/` used to be fetched whole (up to 50,000 rows via
  // MAX_RECORDS) in the same Promise.all as everything else above. It now
  // waits on `invoices` because the `invoice__in` filter needs their ids —
  // a real dependency, not an accidental serialization. This trades one
  // parallel unfiltered call for one sequential filtered call that returns
  // only the rows these invoices actually have (8 rows vs 223 measured
  // live — docs/apis/EVIDENCIA_APIS.md §2.9), so the net request volume drops even
  // though this one step is no longer concurrent with the rest.
  // Corte C (2026-10-14): on production 5904 that step is ~38 pages, so it
  // runs as batches of 20 invoices, 4 at a time (`INVOICE_ROW_PLAN`), and goes
  // through `invoiceRowCache`: only new or changed invoices are re-read (the
  // full read every 30 s ended in 429 against /invoicerow/'s 100/min).
  // Corte C (measured 2026-10-14, EVIDENCIA §2.11): 42 Draft invoices of the window carried 11,668 of its
  // 14,893 rows (running hospitalisation accounts, up to 3,030 rows each). A Draft/Open invoice is not billable
  // (`provetToQueue.ts` shows it as pending), so its rows are never read; credit notes keep theirs.
  const invoiceRows = await invoiceRowCache.rowsFor(
    invoices.filter((inv) => inv.credit_note || isFinalizedProvetInvoice(inv)),
    token,
    deadline,
  );
  const rows = [
    ...buildQueueFromProvet(consultations, clients, patients, invoices, phoneNumbers, invoiceRows),
    ...buildCounterSaleQueue(counterSales),
  ];
  return { rows, provetConsultations: consultations.length };
}
