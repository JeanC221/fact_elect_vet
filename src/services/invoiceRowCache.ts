import type { z } from "zod";
import type { provetInvoiceRawSchema, provetInvoiceRowRawSchema } from "@/schemas/provetApi";
import { extractId } from "@/mappers/provetToQueue";
import { fetchInvoiceRowsForInvoices } from "./provetApi";
import type { Deadline } from "./httpTimeout";

type ProvetInvoice = z.infer<typeof provetInvoiceRawSchema>;
type ProvetInvoiceRow = z.infer<typeof provetInvoiceRowRawSchema>;

/**
 * Corte C (2026-10-14) — longest an invoice's cached rows are reused even when
 * its header did not change. Design value, not measured: it bounds a row edit
 * that leaves the header identical (see `fingerprint`).
 */
export const INVOICE_ROW_CACHE_MAX_AGE_MS = 10 * 60_000;

interface Entry {
  fingerprint: string;
  rows: ProvetInvoiceRow[];
  fetchedAt: number;
}

/**
 * The header fields a row change is expected to move: Provet stores the
 * invoice totals, so adding, removing or repricing a row rewrites them and its
 * `modified`. NOT measured that every row edit bumps `modified`; a change that
 * keeps all of these equal is served stale for at most the max age.
 */
function fingerprint(inv: ProvetInvoice): string {
  return JSON.stringify([inv.modified, inv.status, inv.total, inv.total_vat, inv.total_with_vat]);
}

/**
 * Corte C — per-instance cache of `/invoicerow/` by invoice, for the queue
 * ONLY. On production 5904 a full read of the window is ~40 calls against a
 * 100/min limit, so re-reading it on every fan-out (2/min per instance) ended
 * in `requests_limit` (429). Now only invoices that are new, whose header
 * changed, or whose entry is older than the max age are asked for, and a
 * batch that completed is kept even if another batch of the same read fails:
 * under a 429 the next poll asks only for what is still missing.
 *
 * Safe for emission because emission never reads it: `POST /api/invoices`
 * re-reads the ordinary invoice's rows from Provet on every request and
 * refuses a payload whose lines differ (task 10.25), so a stale row here can
 * at worst block an emission, never change a DIAN document. Credit-note
 * routes read Provet directly as well.
 */
export function createInvoiceRowCache(now: () => number = Date.now) {
  const entries = new Map<string, Entry>();

  async function rowsFor(
    invoices: ReadonlyArray<ProvetInvoice>,
    token: string,
    deadline?: Deadline,
  ): Promise<ProvetInvoiceRow[]> {
    const t = now();
    const wanted = new Map<string, string>();
    for (const inv of invoices) {
      const id = inv.id.trim();
      if (id) wanted.set(id, fingerprint(inv));
    }
    // Out of the window or expired: dropped, so the map stays the window's size.
    for (const [id, e] of entries) {
      if (!wanted.has(id) || t - e.fetchedAt >= INVOICE_ROW_CACHE_MAX_AGE_MS) entries.delete(id);
    }
    const missing = [...wanted].filter(([id, fp]) => entries.get(id)?.fingerprint !== fp).map(([id]) => id);
    if (missing.length > 0) {
      await fetchInvoiceRowsForInvoices(missing, token, deadline, (ids, rows) => {
        const byInvoice = new Map<string, ProvetInvoiceRow[]>(ids.map((id) => [id, []]));
        // A row of an invoice this batch did not ask for (filter ignored) is dropped.
        for (const r of rows) byInvoice.get(extractId(r.invoice) ?? "")?.push(r);
        const fetchedAt = now();
        for (const [id, list] of byInvoice) entries.set(id, { fingerprint: wanted.get(id)!, rows: list, fetchedAt });
      });
    }
    // Same order as the invoices, which is the order of the uncached read.
    return [...wanted.keys()].flatMap((id) => entries.get(id)?.rows ?? []);
  }

  return { rowsFor, size: () => entries.size, clear: () => entries.clear() };
}

/** The queue route's instance. Only `GET /api/consultations` may import it. */
export const invoiceRowCache = createInvoiceRowCache();
