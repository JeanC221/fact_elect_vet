import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { sessionUserId } from "@/services/auth";
import { requireAdmin } from "@/services/routeGuard";
import { withAudit } from "@/services/withAudit";
import { dismissQueueRow, restoreQueueRow } from "@/services/queueDismissals";
import { documentKeySchema } from "@/mappers/documentKey";
import { describeQueueDismiss, describeQueueRestore, dismissOutcome, restoreOutcome, type DismissalOutcome } from "@/mappers/queueDismissal";

export const dynamic = "force-dynamic";

/**
 * Plan V · V3.2 (`docs/PLAN_VENTAS_MOSTRADOR.md` P3, D-4, Q5).
 *
 * - `POST { documentKey }` — «Ya está en Siigo»: the invoice leaves «Listas»
 *   (DESCARTADA in the queue cross). Already dismissed ⇒ 200 with the first
 *   person and time (`alreadyDismissed: true`).
 * - `DELETE ?documentKey=…` — «Volver a la lista». Already back ⇒ 200
 *   (`alreadyRestored: true`); never dismissed ⇒ 404 `not_dismissed`.
 *
 * Any session (employee or admin): who did it is the session's person, never
 * the body, and `withAudit` records `queue.dismiss` / `queue.restore` with
 * that person and the key. Nothing is written to Provet or Siigo. The key is
 * the 11-digit Provet invoice number (D-1): a consultation id, a draft key or
 * a JSON number are 400. A database failure is 503 in Spanish; nothing raw.
 * The light queue poll (`/api/queue-state`) shows the change within 5–10 s;
 * V3.4's button also refreshes right after saving.
 *
 * V3.3 — the other half lives in `POST /api/invoices`, which refuses a
 * dismissed invoice (409 `queue_row_dismissed`). Here a claim the app holds on
 * the invoice (emitted, in flight, `unknown`, annulling) refuses the dismissal:
 * 409 `queue_row_claimed`, nothing written. Both read the other side under the
 * same per-invoice lock (`queueDismissals.ts`), so the two never both win.
 */

const INVALID_KEY = {
  error: { code: "invalid_document_key", message: "Indique el número de factura de Provet (11 dígitos)." },
} as const;

const DATABASE_UNAVAILABLE = (what: string) => ({
  error: { code: "database_unavailable", message: `No se pudo ${what}: la base de datos no respondió. No se cambió nada; reintente.` },
});

async function readBodyKey(req: NextRequest): Promise<unknown> {
  try {
    const body: unknown = await req.json();
    return typeof body === "object" && body !== null ? (body as { documentKey?: unknown }).documentKey : undefined;
  } catch {
    return undefined;
  }
}

async function run(
  req: NextRequest,
  rawKey: (req: NextRequest) => Promise<unknown>,
  write: (key: string, userId: string) => Promise<DismissalOutcome>,
  what: string,
): Promise<NextResponse> {
  // Solo administración: descartar o devolver a la lista decide si la app puede emitir de nuevo esa venta ante la DIAN.
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;
  const key = documentKeySchema.safeParse(await rawKey(req));
  if (!key.success) return NextResponse.json(INVALID_KEY, { status: 400 });
  try {
    const outcome = await write(key.data, sessionUserId(guard.payload));
    const body = outcome.status === 200 ? { documentKey: key.data, ...outcome.body } : outcome.body;
    return NextResponse.json(body, { status: outcome.status });
  } catch (err) {
    console.error(`[queue-dismissals] no se pudo ${what}:`, err);
    return NextResponse.json(DATABASE_UNAVAILABLE(what), { status: 503 });
  }
}

async function dismiss(req: NextRequest): Promise<NextResponse> {
  return run(req, readBodyKey, async (key, userId) => dismissOutcome(await dismissQueueRow(key, userId)), "quitar la factura de la lista");
}

async function restore(req: NextRequest): Promise<NextResponse> {
  return run(
    req,
    async (r) => r.nextUrl.searchParams.get("documentKey") ?? undefined,
    async (key, userId) => restoreOutcome(await restoreQueueRow(key, userId)),
    "volver a poner la factura en la lista",
  );
}

export const POST = withAudit(describeQueueDismiss, dismiss);
export const DELETE = withAudit(describeQueueRestore, restore);
