import { NextResponse } from "next/server";
import { z } from "zod";
import type { NextRequest } from "next/server";
import { sessionUserId } from "@/services/auth";
import { requireSession } from "@/services/routeGuard";
import { withAudit } from "@/services/withAudit";
import { confirmCreditReceipt } from "@/services/creditReceiptStore";
import { describeCreditReceiptConfirm, receiptConfirmOutcome } from "@/mappers/creditReceipt";

export const dynamic = "force-dynamic";

/**
 * P4/A2 «Recibo hecho» (decisión B de Jean, 2026-11-16). Any session may mark
 * it (it does not touch Siigo; who makes the receipt is the clinic's call),
 * and the audit keeps who did. 200 `{ invoiceId, receiptConfirmedAt,
 * alreadyConfirmed }`; 404 unknown id; 409 not a credit invoice; 503 database.
 */
const idSchema = z.string().trim().min(1).max(128);

async function confirmReceipt(req: NextRequest, props: { params: Promise<{ invoiceId: string }> }): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  const id = idSchema.safeParse((await props.params).invoiceId);
  if (!id.success) {
    return NextResponse.json({ error: { code: "invalid_invoice_id", message: "Identificador de documento inválido." } }, { status: 400 });
  }
  try {
    const outcome = receiptConfirmOutcome(await confirmCreditReceipt(id.data, sessionUserId(guard.payload)));
    const body = outcome.status === 200 ? { invoiceId: id.data, ...outcome.body } : outcome.body;
    return NextResponse.json(body, { status: outcome.status });
  } catch (err) {
    console.error("[history] no se pudo marcar el recibo de abono:", err);
    return NextResponse.json(
      { error: { code: "database_unavailable", message: "No se pudo guardar la marca: la base de datos no respondió. Reintente." } },
      { status: 503 },
    );
  }
}

export const POST = withAudit(describeCreditReceiptConfirm, confirmReceipt);
