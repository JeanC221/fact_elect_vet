import { NextResponse } from "next/server";
import { z } from "zod";
import type { NextRequest } from "next/server";
import { requireSession } from "@/services/routeGuard";
import { getInvoiceHistoryEntry } from "@/services/invoiceHistoryRead";
import { historyDatabaseUnavailable } from "../historyResponses";

export const dynamic = "force-dynamic";

/**
 * Task 13.11 — one history row by `invoice_id`, validated like the list
 * (`docs/AUDIT_REPORT.md` §14.3-A, consumer 3: the original invoice of a
 * partial credit note, which may sit outside the loaded page). Answers
 * `{ entry }`; 404 when the id is not in the history; 500 when the row exists
 * but fails validation (a payload must never be built from it); 503 when the
 * database does not answer.
 */

/**
 * The id only reaches a bound SQL parameter (no URL, no header), so it is not
 * held to the Siigo-download charset of `invoiceIdSchema`: a stored id with
 * `_` or `.` must still answer its row (or 404), not 400.
 */
const historyInvoiceIdSchema = z.string().trim().min(1).max(128);
export async function GET(
  req: NextRequest,
  props: { params: Promise<{ invoiceId: string }> },
): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  const parsedId = historyInvoiceIdSchema.safeParse((await props.params).invoiceId);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: { code: "invalid_invoice_id", message: "Identificador de documento inválido." } },
      { status: 400 },
    );
  }
  try {
    const lookup = await getInvoiceHistoryEntry(parsedId.data);
    if (lookup.found) return NextResponse.json({ entry: lookup.entry });
    if (lookup.reason === "not_found") {
      return NextResponse.json(
        { error: { code: "invoice_not_found", message: "Ese documento no está en el historial." } },
        { status: 404 },
      );
    }
    return NextResponse.json(
      {
        error: {
          code: "history_entry_invalid",
          message: "La fila del historial de ese documento no es válida; revísela antes de operar sobre él.",
        },
      },
      { status: 500 },
    );
  } catch (err) {
    console.error("[history] no se pudo leer la fila del historial:", err);
    return historyDatabaseUnavailable();
  }
}
