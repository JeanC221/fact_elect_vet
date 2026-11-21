"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/services/apiClient";
import type { HistoryStatusFilter, InvoiceHistoryEntry } from "@/mappers/invoiceHistory";
import {
  buildHistoryPageUrl,
  DEFAULT_HISTORY_QUERY,
  HISTORY_SEARCH_DEBOUNCE_MS,
  lastHistoryPage,
  parseHistoryPage,
  skippedRowsNotice,
  type HistoryPageQuery,
  type HistoryPageSize,
  type HistorySortColumn,
} from "@/mappers/invoiceHistoryPage";
import { nextSortState } from "@/mappers/tableSort";

/** Task 13.13 — polls only the visible page and the counters (§14.3-A). */
const POLL_MS = 20_000;
/** Pre-13.13 mirror of the whole history; deleted on load, never read again. */
const LEGACY_STORAGE_KEY = "fact_vet.invoiceHistory";

const LOAD_ERROR = "Es un problema de conexión con el servidor, no de sus facturas: no se perdió nada. La app vuelve a intentarlo sola cada 20 segundos.";

/**
 * One page of the invoice history, read from the server. Page, size, status,
 * sort and (debounced) search live here; changing any filter, the sort or the
 * size goes back to page 1. A response that arrives after a newer request was
 * sent is discarded.
 */
export function useInvoiceHistoryPage({ paused = false }: { paused?: boolean } = {}) {
  const [query, setQuery] = useState<HistoryPageQuery>(DEFAULT_HISTORY_QUERY);
  const [searchInput, setSearchInput] = useState("");
  const [entries, setEntries] = useState<InvoiceHistoryEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [rejectedCount, setRejectedCount] = useState(0);
  const [receipts, setReceipts] = useState({ count: 0, total: 0, done: 0 });
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const queryRef = useRef(query);
  queryRef.current = query;
  const seqRef = useRef(0);

  const load = useCallback(async (q: HistoryPageQuery, showSpinner: boolean) => {
    const seq = ++seqRef.current;
    if (showSpinner) setIsLoading(true);
    try {
      const { ok, data } = await apiRequest(buildHistoryPageUrl(q), { cache: "no-store" });
      if (seq !== seqRef.current) return;
      const parsed = ok ? parseHistoryPage(data) : null;
      if (!parsed) { setError(LOAD_ERROR); return; }
      setError(null);
      setHasLoaded(true);
      setLoadedAt(Date.now());
      setEntries(parsed.entries);
      setTotal(parsed.total);
      setRejectedCount(parsed.counts.rejected);
      setReceipts({ count: parsed.counts.receipts, total: parsed.counts.receiptsTotal, done: parsed.counts.receiptsDone });
      setNotice(skippedRowsNotice(parsed.skipped));
      // The page vanished under us (rows were removed): go to the last one that exists.
      const last = lastHistoryPage(parsed.total, q.pageSize);
      if (q.page > last) setQuery((cur) => (cur.page > last ? { ...cur, page: last } : cur));
    } catch {
      if (seq === seqRef.current) setError(LOAD_ERROR);
    } finally {
      if (seq === seqRef.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    try { window.localStorage.removeItem(LEGACY_STORAGE_KEY); } catch { /* storage blocked */ }
  }, []);

  useEffect(() => { void load(query, true); }, [query, load]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = setTimeout(() => {
      setQuery((cur) => (cur.search === trimmed ? cur : { ...cur, search: trimmed, page: 1 }));
    }, HISTORY_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const reload = useCallback(() => load(queryRef.current, false), [load]);

  useEffect(() => {
    if (paused) return;
    const refreshIfVisible = () => { if (document.visibilityState === "visible") void load(queryRef.current, false); };
    const interval = setInterval(refreshIfVisible, POLL_MS);
    window.addEventListener("focus", refreshIfVisible);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", refreshIfVisible);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [paused, load]);

  return {
    entries,
    total,
    rejectedCount,
    /** Plan O · O9: every credit invoice still waiting for its receipt (all pages, whatever the filter). */
    receipts,
    notice,
    error,
    hasLoaded,
    loadedAt,
    isLoading,
    page: query.page,
    pageSize: query.pageSize,
    status: query.status,
    sort: query.sort,
    search: searchInput,
    setPage: (page: number) => setQuery((cur) => ({ ...cur, page })),
    setPageSize: (pageSize: HistoryPageSize) => setQuery((cur) => ({ ...cur, pageSize, page: 1 })),
    setStatus: (status: HistoryStatusFilter) => setQuery((cur) => ({ ...cur, status, page: 1 })),
    toggleSort: (column: HistorySortColumn) => setQuery((cur) => ({ ...cur, sort: nextSortState(cur.sort, column), page: 1 })),
    setSearch: setSearchInput,
    /** Re-reads the current page (after an emission, an annulment, a credit note). */
    reload,
    /** Replaces rows of the loaded page in place (a DIAN check answers with the row as it is now). */
    patchEntries: (updater: (prev: InvoiceHistoryEntry[]) => InvoiceHistoryEntry[]) => setEntries(updater),
  };
}
