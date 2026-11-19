import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireSession } from "@/services/routeGuard";
import { sessionUserId } from "@/services/auth";
import { createDeadline } from "@/services/httpTimeout";
import { crossQueueState, cutoffFromFacts } from "@/services/queueStateCross";
import { DEVICE_ID_PATTERN } from "@/mappers/deviceId";
import { consultationIdSchema } from "@/schemas/invoiceClaimRelease";

export const dynamic = "force-dynamic";
// Session check + the cross (itself bounded at QUEUE_STATE_TIMEOUT_MS = 5 s) share the route budget; 5 s margin.
// Both pinned in `maxDuration.test.ts`.
export const maxDuration = 15;
export const QUEUE_STATE_ROUTE_BUDGET_MS = 10_000;

/**
 * Task M.6a — `GET /api/queue-state?ids=<id>,<id>,…` (`docs/AUDIT_REPORT.md` §16.3-C).
 * The billing state of the given consultations WITHOUT Provet, Siigo or any
 * cache: one `readQueueState` (claims × history × soft locks, one indexed
 * SELECT) + `queueRowState`, exactly what `GET /api/consultations` crosses per
 * request, so the client can poll the open row every 5 s and the visible page
 * every 10 s while the Provet list keeps its 20 s.
 *
 * Same body shape as that route (`rows[].queueState`, `meta.queueState`,
 * `meta.serverNow`): the client parses both with `queueStateWire.ts`. A failed
 * cross is 200 `unavailable` with every `queueState: null` — the caller keeps
 * what it had; it never reads as «nothing claimed». Rows are an array, not an
 * object keyed by id: ids come from the query string and must never become keys.
 *
 * Any session (employee or admin). `X-Device-Id` only decides `editing.mine`,
 * as in `GET /api/consultations`.
 *
 * F.2b — the billing cutoff is read per request as there; a failed read is
 * `unavailable`. With a cutoff saved, a row whose state is billable needs its
 * Provet facts, which this route never reads: they come from the last queue
 * `GET /api/consultations` served on THIS instance in the last minute
 * (`queueCutoffFacts`). Only a fact that says `after` lets a billable state
 * out; anything else (no fact, a stale one, Provet not Finalized there)
 * answers `queueState: null` for that row, which the client ignores — so this
 * poll never turns FUERA_DE_CORTE back into PENDIENTE. Accepted cost: on an
 * instance without facts a billable row's lock or release shows at the next
 * 20 s Provet poll, not in 5–10 s. Claim and history states never depend on
 * the cutoff.
 */

/** §16.3-C: one page of the queue. More is a caller bug or abuse, not a poll. */
export const MAX_QUEUE_STATE_IDS = 200;

const NO_STORE = { "Cache-Control": "no-store" } as const;

function refuse(code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status: 400, headers: NO_STORE });
}

/** Comma-separated, trimmed, each a valid consultation id; duplicates collapse (first order kept). */
function parseIds(req: NextRequest): { ok: true; ids: string[] } | { ok: false; response: NextResponse } {
  const params = req.nextUrl.searchParams.getAll("ids");
  if (params.length !== 1) return { ok: false, response: refuse("invalid_ids", "Indique las consultas en un único parámetro ids.") };
  const parts = params[0].split(",");
  if (parts.length > MAX_QUEUE_STATE_IDS) {
    return { ok: false, response: refuse("too_many_ids", `Se pueden consultar como máximo ${MAX_QUEUE_STATE_IDS} consultas a la vez.`) };
  }
  const ids: string[] = [];
  for (const part of parts) {
    const parsed = consultationIdSchema.safeParse(part);
    if (!parsed.success) return { ok: false, response: refuse("invalid_ids", "Identificador de consulta inválido.") };
    ids.push(parsed.data);
  }
  return { ok: true, ids: [...new Set(ids)] };
}

function deviceIdOf(req: NextRequest): string | null {
  const raw = req.headers.get("x-device-id");
  return raw !== null && DEVICE_ID_PATTERN.test(raw) ? raw : null;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const deadline = createDeadline(QUEUE_STATE_ROUTE_BUDGET_MS);
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  const parsed = parseIds(req);
  if (!parsed.ok) return parsed.response;
  const { ids } = parsed;

  const { states, serverNow } = await crossQueueState(ids, deviceIdOf(req), deadline, cutoffFromFacts, "queue-state", sessionUserId(guard.payload));

  return NextResponse.json(
    {
      rows: ids.map((id) => ({ id, queueState: states?.get(id) ?? null })),
      count: ids.length,
      meta: { queueState: states ? "ok" : "unavailable", serverNow },
    },
    { headers: NO_STORE },
  );
}

