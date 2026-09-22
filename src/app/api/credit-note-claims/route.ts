import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { listOpenCreditNoteClaims, releaseCreditNoteClaimAsAdmin } from "@/services/creditNoteClaims";
import { requireAdmin } from "@/services/routeGuard";

export const dynamic = "force-dynamic";

/**
 * C-19 — admin view + unblock for PARTIAL credit-note claims. The sibling of
 * `/api/invoice-claims` (same panel, same rules), kept as its own route so the
 * invoice-claims contract is not touched. Admin-only at the edge
 * (`ADMIN_ONLY_RULES`, proxy.ts) and here.
 */
const idSchema = z.string().trim().min(1).max(100);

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

export async function DELETE(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;
  const parsed = idSchema.safeParse(new URL(req.url).searchParams.get("provetCreditNoteId") ?? "");
  if (!parsed.success) {
    return NextResponse.json({ error: { code: "invalid_credit_note_id", message: "Debe indicar la nota crédito a desbloquear." } }, { status: 400 });
  }
  try {
    const outcome = await releaseCreditNoteClaimAsAdmin(parsed.data);
    if (outcome === "released") return NextResponse.json({ released: true, provetCreditNoteId: parsed.data });
    if (outcome === "not_found") {
      return NextResponse.json({ error: { code: "claim_not_found", message: "Esta nota crédito no tiene ninguna emisión bloqueada." } }, { status: 404 });
    }
    return NextResponse.json(
      {
        error: {
          code: "claim_resolved",
          message: "Esta nota crédito ya se emitió en Siigo. Desbloquearla permitiría emitir un segundo documento ante la DIAN.",
        },
      },
      { status: 409 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error al desbloquear la nota crédito.";
    return NextResponse.json({ error: { code: "default", message } }, { status: 500 });
  }
}
