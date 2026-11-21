import { z } from "zod";

/** Page sizes the history UI offers; any other value is a 400 (`docs/AUDIT_REPORT.md` §14.3-A). */
export const HISTORY_PAGE_SIZES = [15, 25, 50] as const;
export const HISTORY_STATUS_FILTERS = ["All", "Accepted", "Draft", "Rejected", "Annulled", "Receipts", "ReceiptsDone"] as const;
/** Whitelist of sortable columns; `invoiceHistoryRead.ts` maps each key to a fixed SQL expression. */
export const HISTORY_SORT_KEYS = [
  "invoiceId",
  "clientName",
  "patientName",
  "total",
  "paymentMode",
  "emittedAt",
  "status",
] as const;
export const HISTORY_SEARCH_MAX_LENGTH = 100;

/** An absent or blank query-string value counts as "not sent". */
const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
/** Digits only: `Number()` would also take "1.5e1", "0x0F" or " 15 ". */
const digits = (v: unknown) => (typeof v === "string" && !/^\d{1,6}$/.test(v) ? Number.NaN : v);
/** 5.000 pages × 15 = 75.000 rows, ~4 years of the §4 premise; deeper OFFSETs only cost a scan. */
export const HISTORY_MAX_PAGE = 5_000;

export const invoiceHistoryQuerySchema = z.object({
  page: z.preprocess((v) => digits(blankToUndefined(v)), z.coerce.number().int().min(1).max(HISTORY_MAX_PAGE).default(1)),
  pageSize: z.preprocess(
    (v) => digits(blankToUndefined(v)),
    z.coerce
      .number()
      .refine((n): n is (typeof HISTORY_PAGE_SIZES)[number] => (HISTORY_PAGE_SIZES as readonly number[]).includes(n))
      .default(HISTORY_PAGE_SIZES[0]),
  ),
  status: z.preprocess(blankToUndefined, z.enum(HISTORY_STATUS_FILTERS).default("All")),
  q: z.preprocess(blankToUndefined, z.string().trim().max(HISTORY_SEARCH_MAX_LENGTH).default("")),
  /** Absent = newest first (`created_at DESC`). */
  sort: z.preprocess(blankToUndefined, z.enum(HISTORY_SORT_KEYS).optional()),
  dir: z.preprocess(blankToUndefined, z.enum(["asc", "desc"]).default("desc")),
});

export type InvoiceHistoryQuery = z.infer<typeof invoiceHistoryQuerySchema>;

/** Parses the query string of `GET /api/invoice-history`; unknown parameters are ignored. */
export function parseInvoiceHistoryQuery(params: URLSearchParams) {
  return invoiceHistoryQuerySchema.safeParse({
    page: params.get("page") ?? undefined,
    pageSize: params.get("pageSize") ?? undefined,
    status: params.get("status") ?? undefined,
    q: params.get("q") ?? undefined,
    sort: params.get("sort") ?? undefined,
    dir: params.get("dir") ?? undefined,
  });
}
