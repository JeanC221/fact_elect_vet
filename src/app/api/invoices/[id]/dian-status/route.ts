import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { sessionUserId } from "@/services/auth";
import { requireSession } from "@/services/routeGuard";
import { invoiceIdSchema } from "@/schemas/siigoDocumentId";
import { checkDianDocument, type NotApplicableReason } from "@/services/dianManualCheck";
import { getSiigoAccessToken } from "@/services/siigoAuth";
import { createDeadline, DIAN_CHECK_BUDGET_MS } from "@/services/httpTimeout";

export const dynamic = "force-dynamic";
// DIAN_CHECK_BUDGET_MS (50 s) + margin for the writes.
export const maxDuration = 60;

/**
 * Task 11.12 — a history row's «Consultar DIAN» (`docs/AUDIT_REPORT.md`
 * §10.2-G): any session (employee or admin), one document, at most once a
 * minute (a row read in the last 60 s → 200 `throttled`, no Siigo), 1–2 Siigo
 * GETs through the same store and decision as the hourly pass (`dianManualCheck.ts`).
 * The answer carries the row as it is now, for the history to replace.
 */

const errorResponse = (status: number, code: string, message: string) =>
  NextResponse.json({ error: { code, message } }, { status });

const NOT_APPLICABLE: Record<NotApplicableReason, string> = {
  settled: "La DIAN ya resolvió este documento (aceptado o anulado). No hay nada que consultar.",
  unknown_kind: "Documento anterior al seguimiento DIAN: no se sabe si es factura o nota crédito. Verifíquelo en Siigo Nube.",
  stamp_not_requested: "No consta que este documento se haya enviado a la DIAN. Solo un administrador puede forzar la consulta.",
};

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const deadline = createDeadline(DIAN_CHECK_BUDGET_MS);
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  const parsedId = invoiceIdSchema.safeParse((await props.params).id);
  if (!parsedId.success) {
    return errorResponse(400, "invalid_invoice_id", "Identificador de documento inválido. No se realizó ninguna consulta a Siigo.");
  }

  let check;
  try {
    check = await checkDianDocument(
      { documentId: parsedId.data, actor: guard.payload.admin ? "admin" : "employee", actorUserId: sessionUserId(guard.payload) },
      { getSiigo: () => getSiigoAccessToken(undefined, deadline), deadline },
    );
  } catch (err) {
    console.error("[dian] la consulta manual no pudo leer la base de datos:", err);
    return errorResponse(503, "database_unavailable", "No se pudo consultar: la base de datos no respondió. No se cambió nada. Reintente.");
  }

  switch (check.result) {
    case "not_found":
      return errorResponse(404, "invoice_not_found", "Ese documento no está en el historial.");
    case "not_applicable":
      return errorResponse(409, "dian_check_not_applicable", NOT_APPLICABLE[check.reason]);
    case "busy":
      return errorResponse(409, "dian_check_busy", "Otra consulta de este documento acaba de terminar o sigue en curso. Reintente en un momento.");
    case "throttled":
      return NextResponse.json({ result: "throttled", entry: check.entry });
  }
  const { summary, entry } = check;
  const outcome = summary.accepted > 0 ? "accepted" : summary.rejected > 0 ? "rejected" : "unchanged";
  // The write failed: either nothing was written and the lease given back, or the read was recorded
  // and only the rejection detail failed (the row stays stamped). Retrying after a minute covers both.
  if (outcome === "unchanged" && summary.stop === "database_unavailable") {
    return errorResponse(503, "database_unavailable", "La base de datos no respondió al guardar la consulta DIAN. Reintente en 1 minuto.");
  }
  // Siigo never answered (or no time to ask): the lease was given back, so a retry is not throttled.
  if (summary.checked === 0) {
    return errorResponse(502, "siigo_unavailable", "Siigo no respondió a la consulta del estado DIAN. No se cambió nada; reintente en un momento.");
  }
  return NextResponse.json({ result: "checked", outcome, entry });
}
