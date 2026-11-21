import { z } from "zod";
import { HISTORY_PAGE_SIZES, HISTORY_SORT_KEYS } from "@/schemas/invoiceHistoryQuery";
import { invoiceHistoryEntrySchema, type HistoryStatusFilter, type InvoiceHistoryEntry } from "@/mappers/invoiceHistory";
import type { SortState } from "@/mappers/tableSort";

/**
 * Task 13.13 (`docs/AUDIT_REPORT.md` §14.3-A, rows 3/4/6/7 + poll) — the client
 * side of `GET /api/invoice-history?page=&pageSize=&status=&q=&sort=&dir=`.
 * Pure: the hook and the tests share these.
 */

/** Wait after the last keystroke before the search reaches the server. */
export const HISTORY_SEARCH_DEBOUNCE_MS = 300;

export type HistorySortColumn = (typeof HISTORY_SORT_KEYS)[number];
export type HistoryPageSize = (typeof HISTORY_PAGE_SIZES)[number];

export interface HistoryPageQuery {
  page: number;
  pageSize: HistoryPageSize;
  status: HistoryStatusFilter;
  /** Already debounced and trimmed by the caller. */
  search: string;
  /** `null` = the server's default order (newest first). */
  sort: SortState<HistorySortColumn> | null;
}

export const DEFAULT_HISTORY_QUERY: HistoryPageQuery = {
  page: 1,
  pageSize: HISTORY_PAGE_SIZES[0],
  status: "All",
  search: "",
  sort: null,
};

/** The URL of one page. Only what differs from the server's defaults is sent besides page/pageSize. */
export function buildHistoryPageUrl(q: HistoryPageQuery): string {
  const params = new URLSearchParams({ page: String(q.page), pageSize: String(q.pageSize) });
  if (q.status !== "All") params.set("status", q.status);
  const search = q.search.trim();
  if (search) params.set("q", search);
  if (q.sort) {
    params.set("sort", q.sort.column);
    params.set("dir", q.sort.direction);
  }
  return `/api/invoice-history?${params.toString()}`;
}

export const historyEntryUrl = (invoiceId: string): string => `/api/invoice-history/${encodeURIComponent(invoiceId)}`;

const historyPageSchema = z.object({
  entries: z.array(invoiceHistoryEntrySchema),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  counts: z.object({ rejected: z.number().int().min(0), receipts: z.number().int().min(0), receiptsTotal: z.number(), receiptsDone: z.number().int().min(0) }),
  skipped: z.number().int().min(0).default(0),
});
export type HistoryPage = z.infer<typeof historyPageSchema>;

/** `null` when the body is not the page contract (an old server, a proxy error page). */
export function parseHistoryPage(data: unknown): HistoryPage | null {
  const parsed = historyPageSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/** Last page that exists for `total` rows (at least 1). */
export function lastHistoryPage(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** Notice for a page the server could answer only in part (invalid rows dropped, D4). */
export function skippedRowsNotice(skipped: number): string | null {
  if (skipped <= 0) return null;
  return skipped === 1
    ? "1 registro del historial no se pudo mostrar por datos inválidos. Avise a un administrador."
    : `${skipped} registros del historial no se pudieron mostrar por datos inválidos. Avise a un administrador.`;
}

const entryResponseSchema = z.object({ entry: invoiceHistoryEntrySchema });

export type OriginalInvoiceRequest = (url: string) => Promise<{ ok: boolean; status: number; data: unknown }>;

/**
 * Consumer 3 of §14.3-A — the original invoice of a partial credit note comes
 * from the single-row read, not from the loaded page (it may sit on another
 * page). Returns the list `buildPartialPayloadFromQueueItem` expects: one entry,
 * or none for a 404 (it then throws its usual `OriginalInvoiceNotInHistoryError`).
 * Any other failure throws: a payload must never be built on a guess.
 */
export async function loadOriginalInvoiceEntries(
  invoiceId: string | null,
  request: OriginalInvoiceRequest,
): Promise<InvoiceHistoryEntry[]> {
  if (!invoiceId) return [];
  const res = await request(historyEntryUrl(invoiceId));
  if (res.status === 404) return [];
  const parsed = res.ok ? entryResponseSchema.safeParse(res.data) : null;
  if (!parsed?.success) {
    throw new Error("No se pudo consultar la factura original en el historial. Reintente en un momento.");
  }
  return [parsed.data.entry];
}
