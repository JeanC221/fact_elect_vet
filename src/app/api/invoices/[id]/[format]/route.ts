import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import { SiigoApiError, fetchInvoicePdf, fetchInvoiceXml } from "@/services/siigoApi";
import { requireSession } from "@/services/routeGuard";
import { invoiceIdSchema } from "@/schemas/siigoDocumentId";

export const dynamic = "force-dynamic";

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

  try {
    const { accessToken, partnerId } = await getSiigoAccessToken();
    const blob = await (format === "pdf" ? fetchInvoicePdf : fetchInvoiceXml)(id, accessToken, partnerId);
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
      return NextResponse.json({ error: { code: err.code, message: "Error de autenticacion con Siigo." } }, { status: 502 });
    }
    if (err instanceof SiigoApiError) {
      return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status ?? 502 });
    }
    const message = err instanceof Error ? err.message : "Error inesperado al descargar el documento.";
    return NextResponse.json({ error: { code: "default", message } }, { status: 500 });
  }
}
