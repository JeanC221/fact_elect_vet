import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPool } from "@/services/db";
import { invoiceHistoryEntrySchema, type InvoiceHistoryEntry } from "@/mappers/invoiceHistory";
import { requireSession } from "@/services/routeGuard";
import { HISTORY_ACTOR_NAMES_SQL, INVOICE_COLUMNS, rowToEntry, type InvoiceRow } from "@/services/invoiceHistoryStore";

export const dynamic = "force-dynamic";

const EMPTY_HISTORY: InvoiceHistoryEntry[] = [];

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  try {
    const pool = getPool();
    // created_at ASC preserves original insertion order — matches the old
    // Blob array's append order and what the UI/tests expect.
    const result = await pool.query<InvoiceRow>(
      `SELECT ${INVOICE_COLUMNS}, ${HISTORY_ACTOR_NAMES_SQL} FROM invoices ORDER BY created_at ASC`,
    );
    const entries = result.rows.map(rowToEntry);
    const parsed = z.array(invoiceHistoryEntrySchema).safeParse(entries);
    if (!parsed.success) return NextResponse.json(EMPTY_HISTORY, { status: 503 });
    return NextResponse.json(parsed.data);
  } catch {
    return NextResponse.json(EMPTY_HISTORY, { status: 503 });
  }
}
