import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { listOpenCreditNoteClaims, releaseCreditNoteClaimAsAdmin } from "@/services/creditNoteClaims";
import { ADMIN_RELEASE_IN_FLIGHT_MINUTES } from "@/services/invoiceClaims";
import { requireAdmin } from "@/services/routeGuard";
import { withAudit } from "@/services/withAudit";
import { describeCreditNoteClaimRelease } from "@/mappers/auditEvent";
import { provetCreditNoteIdSchema } from "@/schemas/creditNoteClaimRelease";

export const dynamic = "force-dynamic";

/**
 * C-19 — admin view + unblock for PARTIAL credit-note claims. The sibling of
 * `/api/invoice-claims` (same panel, same rules), kept as its own route so the
 * invoice-claims contract is not touched. Admin-only at the edge
 * (`ADMIN_ONLY_RULES`, proxy.ts) and here.
 */

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;
  try {
    const claims = await listOpenCreditNoteClaims();
    return NextResponse.json({ claims, count: claims.length });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error al consultar las notas crédito bloqueadas.";
    return NextResponse.json({ error: { code: "default", message } }, { status: 500 });
  }
}

/** M.3 — the attempt may still be running (§16.3-B). */
function inFlightResponse(minutesSinceStart: number): NextResponse {
  const ago = minutesSinceStart < 1 ? "hace menos de un minuto" : minutesSinceStart === 1 ? "hace 1 minuto" : `hace ${minutesSinceStart} minutos`;
  return NextResponse.json(
    {
      error: {
        code: "claim_may_be_in_flight",
        message:
          `Esta emisión puede seguir en curso (empezó ${ago}). Espere a que pasen ${ADMIN_RELEASE_IN_FLIGHT_MINUTES} minutos ` +
          "o a la revisión automática; desbloquearla ahora permitiría emitir el mismo documento dos veces.",
      },
    },
    { status: 409 },
  );
}

/**
 * DELETE ?provetCreditNoteId=… — release a stuck partial credit-note claim.
 * Task 3.6 (D5): the 200 also names what the deleted row held
 * (`previousStatus`, `previousSiigoCreditNoteId`, `originalConsultationId`) —
 * the panel ignores them; `credit_note_claim.admin_release` records them.
 */
async function releaseCreditNoteClaim(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;
  const parsed = provetCreditNoteIdSchema.safeParse(new URL(req.url).searchParams.get("provetCreditNoteId") ?? "");
  if (!parsed.success) {
    return NextResponse.json({ error: { code: "invalid_credit_note_id", message: "Debe indicar la nota crédito a desbloquear." } }, { status: 400 });
  }
  try {
    const result = await releaseCreditNoteClaimAsAdmin(parsed.data);
    if (result.outcome === "released") {
      return NextResponse.json({
        released: true,
        provetCreditNoteId: parsed.data,
        previousStatus: result.previous.status,
        previousSiigoCreditNoteId: result.previous.siigoCreditNoteId,
        originalConsultationId: result.previous.originalConsultationId,
      });
    }
    if (result.outcome === "not_found") {
      return NextResponse.json({ error: { code: "claim_not_found", message: "Esta nota crédito no tiene ninguna emisión bloqueada." } }, { status: 404 });
    }
    if (result.outcome === "refused_in_flight") return inFlightResponse(result.minutesSinceStart);
    return NextResponse.json(
      {
        error: {
          code: "claim_resolved",
          message:
            "Esta nota crédito ya existe en Siigo (aceptada, sin aceptación o rechazada por la DIAN). " +
            "Desbloquearla permitiría emitir un segundo documento ante la DIAN.",
        },
      },
      { status: 409 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error al desbloquear la nota crédito.";
    return NextResponse.json({ error: { code: "default", message } }, { status: 500 });
  }
}

export const DELETE = withAudit(describeCreditNoteClaimRelease, releaseCreditNoteClaim);
