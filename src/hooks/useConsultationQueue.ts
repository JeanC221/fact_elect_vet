"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";
import type { TranslatedError } from "@/services/errorTranslator";
import { apiRequest } from "@/services/apiClient";
import { getTabId } from "./deviceIdStorage";
import { classifyQueueFailure, keepConnectionNotice, type QueueConnectionNotice } from "./queueConnectionNotice";
import type { SiigoIndexMeta } from "@/services/siigoInvoiceIndex";
import { nextVerifiedInvoicedIds, type QueueStateStatus, type QueueStateWire } from "@/mappers/queueStateWire";
import { keepNewerStates, mergeQueueStates } from "@/mappers/queueStatePoll";
import {
  buildInitialRows,
  decideAfterFetch,
  diagnoseEmptyQueue,
  type QueueMeta,
  directEmissionFromMeta,
  VERIFIED_INVOICED_KEY,
  markPolled,
  readLastPollAt,
  readQueueCache,
  readVerifiedInvoicedIds,
  shouldPollNow,
  writeQueueCache,
  writeVerifiedInvoicedIds,
} from "./consultationQueueCache";

/**
 * Rate-limiting decision (Hallazgo A4) — cross-device coordination NOT built.
 *
 * Measured cost: each poll is 1 request against each of 6 SEPARATE Provet
 * endpoint budgets (limits are per-endpoint over a rolling 60s window), i.e.
 * 3/min per endpoint per device at the 20s interval. The real team is the
 * clinic owner plus receptionists — roughly 4 devices, so ~12/min per
 * endpoint. That is not a plausible threat to any per-endpoint budget, and
 * Provet returns 429 with a Retry-After header if it ever were.
 *
 * A distributed rate limiter (shared token bucket in Postgres, or a queue in
 * front of /api/consultations) would add a database round-trip to every poll,
 * a new failure mode on the critical path, and coordination code, to solve a
 * problem this deployment does not have. Explicitly rejected as
 * over-engineering for a team of this size.
 *
 * What IS implemented is same-device deduplication, because that waste is
 * real and free to remove: the interval, `focus` and `visibilitychange` all
 * fire on a single tab switch, every open tab runs its own copy, and a slow
 * request used to get a second one stacked on top of it. See the shared
 * timestamp throttle in consultationQueueCache.ts and the in-flight guard in
 * revalidate() below.
 *
 * Revisit if: the clinic adds many more devices, Provet starts returning 429,
 * or the page_size weight (see api/consultations/route.ts) turns out to be
 * high once production credentials confirm the per-endpoint defaults.
 */

/**
 * Poll interval, shared by the timer and the throttle so both agree on what
 * "too soon" means. Floor of 5s guards against a misconfigured env var.
 */
export function resolvePollMs(): number {
  const configured = Number(process.env.NEXT_PUBLIC_QUEUE_POLL_MS);
  return Number.isFinite(configured) && configured >= 5_000 ? configured : 20_000;
}

export interface RefreshResult {
  ok: boolean;
  count: number;
}

export interface UseConsultationQueueResult {
  rows: ConsultationQueueRow[];
  isInitialLoading: boolean;
  isRefreshing: boolean;
  fetchError: TranslatedError | QueueConnectionNotice | null;
  /** Hora (ms) de la última lista traída con éxito en esta sesión; `null` si aún no hubo ninguna. */
  lastOkAt: number | null;
  /** Days of history behind the queue (server `meta`); null until the first live fetch. Display only. */
  syncWindowDays: number | null;
  /** Server verdict on the rows' billing state; `null` until a live fetch succeeds (cached rows are not verified). */
  queueStateStatus: QueueStateStatus | null;
  /** F.7: state of the Siigo read behind the rows' `externalMatch`; `null` until a live fetch succeeds (cached rows carry no verdict). */
  siigoIndex: SiigoIndexMeta | null;
  /** Plan D · D3 — `meta.directEmission` of the last live fetch; `false` until one succeeds, when absent, and after a failed fetch. */
  directEmission: boolean;
  /** 13.12: consultations the server called FACTURADO in the last verified poll (any tab of this device). */
  verifiedInvoicedIds: ReadonlySet<string>;
  /** Counts completed Provet polls whose queueState was verified (`ok`); the light poll (M.6b) never bumps it. */
  verifiedPollSeq: number;
  /** M.6b: lays the light poll's server states over the loaded rows, without touching Provet or the 20 s cycle. */
  mergeQueueState: (states: ReadonlyMap<string, QueueStateWire>) => void;
  handleRefresh: () => Promise<RefreshResult>;
  clearFetchError: () => void;
}

export function useConsultationQueue(): UseConsultationQueueResult {
  const [rows, setRows] = useState<ConsultationQueueRow[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<TranslatedError | QueueConnectionNotice | null>(null);
  const [lastOkAt, setLastOkAt] = useState<number | null>(null);
  const lastOkRef = useRef<number | null>(null);
  const [syncWindowDays, setSyncWindowDays] = useState<number | null>(null);
  const [queueStateStatus, setQueueStateStatus] = useState<QueueStateStatus | null>(null);
  const [siigoIndex, setSiigoIndex] = useState<SiigoIndexMeta | null>(null);
  const [directEmission, setDirectEmission] = useState(false);
  const [verifiedInvoicedIds, setVerifiedInvoicedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [verifiedPollSeq, setVerifiedPollSeq] = useState(0);
  // M.6b: light states merged since a Provet poll began; that poll's older answer must not overwrite them.
  const lightMerged = useRef<Map<string, { state: QueueStateWire; at: number }>>(new Map());
  // The tab's own copy: the only one when localStorage is blocked or full.
  const verifiedRef = useRef<ReadonlySet<string>>(new Set());
  /** Adopt the freshest set: storage (any tab) when it has one, else this tab's memory. */
  const syncVerifiedInvoicedIds = useCallback((computed?: ReadonlySet<string>) => {
    const next = computed ?? readVerifiedInvoicedIds() ?? verifiedRef.current;
    verifiedRef.current = next;
    setVerifiedInvoicedIds(next);
  }, []);
  const fetchedOnce = useRef(false);
  const inFlight = useRef(false);
  // An explicit refresh that arrived while a poll was in flight: that poll may have started before the change
  // (e.g. «Volver a la lista»), so run one more as soon as it ends instead of dropping the request.
  const rerunAfter = useRef(false);
  const rowsRef = useRef<ConsultationQueueRow[]>([]);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const revalidate = useCallback(async (initial: boolean): Promise<RefreshResult> => {
    // A `/api/consultations` GET fans out into 6 parallel Provet calls and has
    // no client-side timeout. Without this guard the 20s timer stacks a second
    // request on top of a slow first one, doubling upstream load exactly when
    // Provet is already struggling.
    if (inFlight.current) return { ok: true, count: rowsRef.current.length };
    inFlight.current = true;
    const startedAt = Date.now();
    if (initial) setIsInitialLoading(true);
    else setIsRefreshing(true);
    setFetchError(keepConnectionNotice);
    let isNetworkError = false;
    let liveRows: ConsultationQueueRow[] = [];
    let meta: QueueMeta | undefined;
    let serverMessage: string | null = null;
    let failStatus: number | null = null;
    let thrown = false;
    try {
      try {
        const { ok, status, data } = await apiRequest<{
          rows?: ConsultationQueueRow[];
          meta?: QueueMeta;
          error?: { message?: string };
        }>("/api/consultations", { cache: "no-store", headers: { "X-Device-Id": getTabId() } });
        if (ok && Array.isArray(data?.rows)) {
          liveRows = data.rows as ConsultationQueueRow[];
          meta = data.meta;
        }
        else {
          isNetworkError = true;
          failStatus = status;
          serverMessage = data?.error?.message ?? null;
        }
      } catch {
        isNetworkError = true; // TypeError: offline / CORS / DNS
        thrown = true;
      }
      let next = decideAfterFetch(liveRows, rowsRef.current, isNetworkError);
      if (!isNetworkError && meta?.queueState === "ok") {
        const newer = new Map<string, QueueStateWire>();
        for (const [id, m] of lightMerged.current) if (m.at >= startedAt) newer.set(id, m.state);
        next = keepNewerStates(next, newer) as ConsultationQueueRow[];
      }
      rowsRef.current = next;
      setRows(next);
      if (!isNetworkError) {
        writeQueueCache(next);
        lastOkRef.current = Date.now();
        setLastOkAt(lastOkRef.current);
        if (meta) setSyncWindowDays(meta.syncWindowDays);
        setSiigoIndex(meta?.siigoIndex ?? null);
        setDirectEmission(directEmissionFromMeta(meta));
        const status: QueueStateStatus = meta?.queueState === "ok" ? "ok" : "unavailable";
        setQueueStateStatus(status);
        if (status === "ok") setVerifiedPollSeq((n) => n + 1);
        // Storage first: another tab may hold a fresher verified set.
        const prev = readVerifiedInvoicedIds() ?? verifiedRef.current;
        const invoiced = nextVerifiedInvoicedIds(next, status, prev);
        if (invoiced !== prev) writeVerifiedInvoicedIds(invoiced);
        syncVerifiedInvoicedIds(invoiced);
        setFetchError(null); // la lista llegó: el aviso de conexión ya no vale
        // An empty list is ambiguous on screen; say which kind of empty it is.
        const notice = diagnoseEmptyQueue(next.length, meta);
        if (notice) {
          setFetchError({
            code: "empty_queue",
            message: notice.message,
            severity: notice.severity,
            quickAction: "none",
            retryable: false,
          });
        }
      } else {
        // Cached rows: their queueState is not the server's current word.
        setQueueStateStatus("unavailable");
        setSiigoIndex(null);
        setDirectEmission(false);
        syncVerifiedInvoicedIds();
        setFetchError(classifyQueueFailure({
          thrown,
          status: failStatus,
          serverMessage,
          online: typeof navigator === "undefined" ? null : navigator.onLine,
          lastOkAt: lastOkRef.current,
          hasRows: next.length > 0,
          pollSeconds: Math.round(resolvePollMs() / 1000),
        }));
      }
      if (initial) setIsInitialLoading(false);
      else setIsRefreshing(false);
      return { ok: !isNetworkError, count: next.length };
    } finally {
      // MUST be a finally: a throw from decideAfterFetch/writeQueueCache would
      // otherwise leave the flag stuck at true and kill polling for the rest
      // of the session.
      inFlight.current = false;
      if (rerunAfter.current) {
        rerunAfter.current = false;
        void revalidate(false);
      }
    }
  }, [syncVerifiedInvoicedIds]);

  /**
   * Automatic (non-user-initiated) refresh. Claims the shared cross-tab slot
   * BEFORE fetching so sibling tabs on the same device back off instead of
   * firing their own 6 Provet calls for the same data.
   */
  const maybeRevalidate = useCallback(async (initial: boolean): Promise<void> => {
    const now = Date.now();
    if (!shouldPollNow(readLastPollAt(), now, resolvePollMs())) return;
    markPolled(now);
    await revalidate(initial);
  }, [revalidate]);

  // Auto-fetch on mount: hydrate from cache (instant) then revalidate live.
  useEffect(() => {
    if (fetchedOnce.current) return; // guard React 18 StrictMode double-invoke
    fetchedOnce.current = true;
    syncVerifiedInvoicedIds();
    const initial = buildInitialRows(readQueueCache());
    if (initial.length > 0) {
      rowsRef.current = initial;
      setRows(initial);
      setIsInitialLoading(false);
      void maybeRevalidate(false); // background refresh (cached data already shown)
    } else {
      void revalidate(true); // no cache → initial live load, never throttled
    }
  }, [revalidate, maybeRevalidate, syncVerifiedInvoicedIds]);

  // A tab held back by the shared poll throttle never fetches while a sibling
  // polls: take the sibling's verified set as soon as it is written.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === VERIFIED_INVOICED_KEY) syncVerifiedInvoicedIds();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [syncVerifiedInvoicedIds]);

  // The explicit "Refrescar" button bypasses the throttle: it is a deliberate
  // user action, and silently ignoring it would look like a broken button.
  const handleRefresh = useCallback(() => {
    if (inFlight.current) rerunAfter.current = true;
    return revalidate(false);
  }, [revalidate]);

  const mergeQueueState = useCallback((states: ReadonlyMap<string, QueueStateWire>) => {
    const now = Date.now();
    for (const [id, state] of states) lightMerged.current.set(id, { state, at: now });
    for (const [id, m] of lightMerged.current) if (now - m.at > 60_000) lightMerged.current.delete(id);
    const next = mergeQueueStates(rowsRef.current, states) as ConsultationQueueRow[];
    if (next === rowsRef.current) return;
    rowsRef.current = next;
    setRows(next);
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void maybeRevalidate(false);
    }, resolvePollMs());
    return () => clearInterval(interval);
  }, [maybeRevalidate]);

  useEffect(() => {
    // `focus` and `visibilitychange` BOTH fire on a single tab switch; the
    // throttle collapses them (and any interval tick landing in the same
    // window) into one poll.
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") void maybeRevalidate(false);
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [maybeRevalidate]);

  const clearFetchError = useCallback(() => setFetchError(null), []);

  return {
    rows,
    isInitialLoading,
    isRefreshing,
    fetchError,
    lastOkAt,
    syncWindowDays,
    queueStateStatus,
    siigoIndex,
    directEmission,
    verifiedInvoicedIds,
    verifiedPollSeq,
    mergeQueueState,
    handleRefresh,
    clearFetchError,
  };
}