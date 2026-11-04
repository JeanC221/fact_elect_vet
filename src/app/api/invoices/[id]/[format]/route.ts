import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import { SIIGO_DOWNLOAD_TIMEOUT_MS, SiigoApiError, fetchDocumentFile, type SiigoDocumentKind } from "@/services/siigoApi";
import { getPool } from "@/services/db";
import { createDeadline } from "@/services/httpTimeout";
import { requireSession } from "@/services/routeGuard";
import { invoiceIdSchema } from "@/schemas/siigoDocumentId";
import { opaqueError } from "@/services/routeErrors";

export const dynamic = "force-dynamic";
// DOWNLOAD_BUDGET_MS (55 s) + margin for the response.
export const maxDuration = 60;
/** One budget for the token request AND the file download. */
export const DOWNLOAD_BUDGET_MS = 55_000;

const KINDS: readonly SiigoDocumentKind[] = ["invoice", "credit_note", "partial_credit_note"];

const formatSchema = z.enum(["pdf", "xml"]);

export async function GET(
  req: NextRequest,
  props: { params: Promise<{ id: string; format: string }> }
): Promise<NextResponse> {
  const params = await props.params;
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  // Validate the id FIRST: an invalid id must never reach the Siigo URL or the
  // Content-Disposition header, regardless of whether the format is also bad.
  const parsedId = invoiceIdSchema.safeParse(params.id);
  if (!parsedId.success) {
    return NextResponse.json(
      {
        error: {
          code: "invalid_invoice_id",
          message: "Identificador de factura inválido. No se realizó ninguna consulta a Siigo.",
        },
      },
      { status: 400 },
    );
  }
  const id = parsedId.data;

  const parsedFormat = formatSchema.safeParse(params.format);
  if (!parsedFormat.success) {
    return NextResponse.json(
      { error: { code: "invalid_format", message: "Formato inválido: use pdf o xml." } },
      { status: 400 },
    );
  }
  const format = parsedFormat.data;

  // The endpoint depends on the stored kind, never on anything the client sends.
  // An id that is not in the history never reaches Siigo.
  let kind: SiigoDocumentKind;
  try {
    const { rows } = await getPool().query<{ document_kind: string | null }>(
      "SELECT document_kind FROM invoices WHERE invoice_id = $1",
      [id],
    );
    if (rows.length === 0) {
      return NextResponse.json(
        { error: { code: "invoice_not_found", message: "Ese documento no está en el historial." } },
        { status: 404 },
      );
    }
    // Rows from before kind tracking have no kind: they were invoices-only.
    const stored = rows[0].document_kind;
    kind = KINDS.find((k) => k === stored) ?? "invoice";
  } catch (err) {
    console.error("[download] no se pudo leer el tipo de documento:", err);
    return NextResponse.json(
      { error: { code: "database_unavailable", message: "La base de datos no respondió. No se consultó a Siigo. Reintente." } },
      { status: 503 },
    );
  }

  const deadline = createDeadline(DOWNLOAD_BUDGET_MS);
  try {
    const { accessToken, partnerId } = await getSiigoAccessToken(undefined, deadline);
    const blob = await fetchDocumentFile(
      id, kind, format, accessToken, partnerId,
      Math.min(SIIGO_DOWNLOAD_TIMEOUT_MS, Math.max(1, deadline.remainingMs())),
    );
    const buffer = Buffer.from(await blob.arrayBuffer());
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": format === "pdf" ? "application/pdf" : "application/xml",
        // `id` is guaranteed [A-Za-z0-9-] by invoiceIdSchema above, so the
        // quoted filename cannot be broken out of.
        "Content-Disposition": `attachment; filename="${id}.${format}"`,
      },
    });
  } catch (err) {
    if (err instanceof SiigoAuthError) {
      return NextResponse.json({ error: { code: err.code, message: "Error de autenticación con Siigo." } }, { status: 502 });
    }
    if (err instanceof SiigoApiError) {
      return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status ?? 502 });
    }
    return opaqueError("download", err, 500, "default", "Error inesperado al descargar el documento. Reintente; si persiste, descárguelo desde Siigo Nube.");
  }
}
