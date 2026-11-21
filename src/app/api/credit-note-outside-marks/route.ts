import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { sessionUserId } from "@/services/auth";
import { requireSession } from "@/services/routeGuard";
import { withAudit } from "@/services/withAudit";
import { markCreditNoteOutside, unmarkCreditNoteOutside } from "@/services/creditNoteOutsideMarks";
import {
  describeOutsideMark,
  describeOutsideUnmark,
  markOutcome,
  outsideMarkBodySchema,
  providerCreditNoteIdSchema,
  unmarkOutcome,
} from "@/mappers/creditNoteOutsideMark";

export const dynamic = "force-dynamic";

/**
 * «Ya la hice en Siigo» — a local note, nothing is written to Provet or Siigo.
 *
 * - `POST { provetCreditNoteId, siigoNumber? }` — the credit note leaves the queue IF its state is `outside_app`
 *   (the invoice was made by hand before the app). On any other state the mark does nothing: the queue ignores it
 *   (`buildCreditNoteQueue`), so it can never hide a credit note the app has to handle. Already marked ⇒ 200 with the
 *   first person and time.
 * - `DELETE ?provetCreditNoteId=…` — «Deshacer». Never marked ⇒ 404 `not_marked`.
 *
 * Any session (employee or admin): who did it is the session's person; `withAudit` records `credit_note.mark_outside`
 * / `credit_note.unmark_outside` with that person and the id. A database failure is 503 in Spanish; nothing raw.
 */

const INVALID_ID = { error: { code: "invalid_credit_note_id", message: "Indique el número de la devolución de Provet." } } as const;
const INVALID_BODY = { error: { code: "invalid_body", message: "Los datos enviados no son válidos. Revise el número de Siigo (hasta 40 caracteres) y reintente." } } as const;
const DB_DOWN = (what: string) => ({ error: { code: "database_unavailable", message: `No se pudo ${what}: la base de datos no respondió. No se cambió nada; reintente.` } });

async function readBody(req: NextRequest): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

async function mark(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  const raw = await readBody(req);
  const body = outsideMarkBodySchema.safeParse(raw);
  if (!body.success) {
    const idOk = providerCreditNoteIdSchema.safeParse((raw as { provetCreditNoteId?: unknown } | undefined)?.provetCreditNoteId).success;
    return NextResponse.json(idOk ? INVALID_BODY : INVALID_ID, { status: 400 });
  }
  try {
    const outcome = markOutcome(await markCreditNoteOutside(body.data.provetCreditNoteId, sessionUserId(guard.payload), body.data.siigoNumber ?? null));
    return NextResponse.json({ provetCreditNoteId: body.data.provetCreditNoteId, ...outcome.body }, { status: outcome.status });
  } catch (err) {
    console.error("[credit-note-outside-marks] no se pudo marcar:", err);
    return NextResponse.json(DB_DOWN("marcar la devolución como hecha en Siigo"), { status: 503 });
  }
}

async function unmark(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  const id = providerCreditNoteIdSchema.safeParse(req.nextUrl.searchParams.get("provetCreditNoteId") ?? undefined);
  if (!id.success) return NextResponse.json(INVALID_ID, { status: 400 });
  try {
    const outcome = unmarkOutcome(await unmarkCreditNoteOutside(id.data));
    return NextResponse.json(outcome.body, { status: outcome.status });
  } catch (err) {
    console.error("[credit-note-outside-marks] no se pudo deshacer:", err);
    return NextResponse.json(DB_DOWN("volver a poner la devolución en la lista"), { status: 503 });
  }
}

export const POST = withAudit(describeOutsideMark, mark);
export const DELETE = withAudit(describeOutsideUnmark, unmark);
