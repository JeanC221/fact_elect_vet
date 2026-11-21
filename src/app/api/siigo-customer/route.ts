import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireSession } from "@/services/routeGuard";
import { getSiigoAccessToken } from "@/services/siigoAuth";
import { siigoGet } from "@/services/siigoLiveMatch";
import { createDeadline } from "@/services/httpTimeout";
import { customerLookupDocument, lookupSiigoCustomer } from "@/services/siigoCustomerLookup";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Plan V · V4.3 (`docs/PLAN_VENTAS_MOSTRADOR.md` P4, H-10) — `POST /api/siigo-customer { identification, isNit }`:
 * does this document already exist as a third party in Siigo, and under what name and emails? One
 * `GET /v1/customers`, **0 writes** to Siigo or Provet. Feeds the drawer's notice; it never blocks an emission.
 *
 * Any session. POST only so the document never lands in a URL log. `found` carries the clinic's own third-party
 * data (name, contact emails), `no-store`. A Siigo failure is 503 in Spanish: «could not check» is never «not
 * found». Refresh contract: the drawer asks again only when the document changes (`useSiigoCustomer`).
 */
const NO_STORE = { "Cache-Control": "no-store" } as const;
const SIIGO_BUDGET_MS = 25_000;

const bodySchema = z.object({ identification: z.string().max(30), isNit: z.boolean() });

const refuse = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status, headers: NO_STORE });

export async function POST(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    raw = undefined;
  }
  const body = bodySchema.safeParse(raw);
  const document = body.success ? customerLookupDocument(body.data.identification, body.data.isNit) : null;
  if (!body.success || document === null) return refuse(400, "invalid_document", "Indique un documento válido para consultar el tercero en Siigo.");
  try {
    const deadline = createDeadline(SIIGO_BUDGET_MS);
    const { accessToken, partnerId } = await getSiigoAccessToken(undefined, deadline);
    const read = await lookupSiigoCustomer(document, siigoGet(accessToken, partnerId, deadline));
    return NextResponse.json(read.kind === "none" ? { status: "not_found" } : { status: "found", name: read.name, emails: read.emails }, { headers: NO_STORE });
  } catch (err) {
    console.error("[siigo-customer] no se pudo consultar el tercero:", err);
    return refuse(503, "siigo_customer_unavailable", "No se pudo consultar el tercero en Siigo. La factura se puede emitir igual; reintente si necesita confirmarlo.");
  }
}
