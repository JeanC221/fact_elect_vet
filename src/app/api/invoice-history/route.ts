import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireSession } from "@/services/routeGuard";
import { listDianView, listInvoiceHistory } from "@/services/invoiceHistoryRead";
import { parseInvoiceHistoryQuery } from "@/schemas/invoiceHistoryQuery";
import { historyDatabaseUnavailable } from "./historyResponses";

export const dynamic = "force-dynamic";

/**
 * Tasks 13.11 / 13.15 (`docs/AUDIT_REPORT.md` §14.3-A). Two answers, chosen by
 * the query string:
 * - `view=dian` → the non-accepted documents `{ entries, truncated, skipped }`;
 * - otherwise → one page `{ entries, total, page, pageSize, counts, skipped }`;
 *   without parameters it is the first page with the defaults, never the whole table.
 * A database failure is always a 503, never an empty 200 ("no invoices").
 */
const HISTORY_QUERY_KEYS = ["page", "pageSize", "status", "q", "sort", "dir"] as const;

const invalidQuery = (message: string) =>
  NextResponse.json({ error: { code: "invalid_query", message } }, { status: 400 });

/** Runs one read; a failure is logged with `label` and answered with `onFailure()`. */
async function readOr503(label: string, read: () => Promise<unknown>) {
  try {
    return NextResponse.json(await read());
  } catch (err) {
    console.error(`[history] no se pudo leer ${label}:`, err);
    return historyDatabaseUnavailable();
  }
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  const params = req.nextUrl.searchParams;
  const paginated = HISTORY_QUERY_KEYS.some((k) => params.has(k));

  if (params.has("view")) {
    if (params.get("view") !== "dian") return invalidQuery("Vista inválida: use view=dian.");
    if (paginated) return invalidQuery("La vista DIAN no admite paginación, filtro ni orden.");
    return readOr503("la vista DIAN", listDianView);
  }

  const query = parseInvoiceHistoryQuery(params);
  if (!query.success) {
    const fields = [...new Set(query.error.issues.map((i) => String(i.path[0])))].join(", ");
    return invalidQuery(`Parámetros del historial inválidos: ${fields}.`);
  }
  return readOr503("la página del historial", () => listInvoiceHistory(query.data));
}
