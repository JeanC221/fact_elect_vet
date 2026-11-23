import type { QueueStateStatus } from "@/mappers/queueStateWire";
import type { SiigoIndexMeta } from "@/services/siigoInvoiceIndex";
import { QUEUE_MISSING_PARTY_HINT } from "@/mappers/uxPulido";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

/**
 * Client-side persistence + fallback decision for the live Provet queue.
 * All helpers are pure / side-effect-isolated (the Storage is injected or
 * lazily resolved) so the fallback logic is unit-testable in the node Vitest
 * environment — the React useEffect/useState glue lives in useConsultationQueue.
 *
 * sessionStorage (not localStorage) is used: the live queue is ephemeral per
 * working tab — a fresh tab always re-fetches instead of showing stale rows —
 * while still surviving / <-> /settings client navigation and same-tab reloads.
 */
/**
 * Versioned on purpose. A snapshot written before C-11 shipped has no
 * `totalMismatch` field, and `undefined` there would paint a possibly
 * mis-totalled consultation as if it had been checked and cleared. Bumping the
 * key makes those snapshots unreadable instead of quietly wrong. Bump it again
 * whenever a field the UI trusts is added to ConsultationQueueRow.
 */
const CACHE_KEY = "fact_vet.consultationQueue.v3";

/** SSR-safe access to the browser sessionStorage (null when unavailable). */
function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null; // Privacy mode / disabled storage
  }
}

/** JSON reviver: rehydrate the row `createdAt` ISO string back into a Date. */
function rowReviver(key: string, value: unknown): unknown {
  if (key === "createdAt" && typeof value === "string") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d;
  }
  return value;
}

/** Read & parse the cached queue; null on miss, corrupt JSON, or no storage. */
export function readQueueCache(storage?: Storage | null): ConsultationQueueRow[] | null {
  const store = storage ?? getStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw, rowReviver) as unknown;
    if (!Array.isArray(parsed)) return null;
    // Task 5.9: a snapshot never speaks for the server. `queueState` is dropped
    // on read (it would be stale after a network error) and `since`/`editing.until`
    // would come back as text; the first live poll brings the real state.
    // F.6 — nor does an old Siigo verdict (`externalMatch`).
    return (parsed as ConsultationQueueRow[]).map(({ queueState: _stale, externalMatch: _old, ...rest }) => rest);
  } catch {
    return null;
  }
}

/** Serialize & persist the queue snapshot; silently no-op if storage is missing. */
export function writeQueueCache(rows: ConsultationQueueRow[], storage?: Storage | null): void {
  const store = storage ?? getStorage();
  if (!store) return;
  try {
    store.setItem(CACHE_KEY, JSON.stringify(rows));
  } catch {
    // Quota exceeded / disabled storage → non-fatal, skip persisting.
  }
}

/**
 * Hydrate initial mount state: cached rows if present, otherwise empty (NOT
 * mocks) so the auto-fetch — not a static fallback — decides the first paint.
 */
export function buildInitialRows(cached: ConsultationQueueRow[] | null): ConsultationQueueRow[] {
  return cached && cached.length > 0 ? cached : [];
}

/**
 * Pure fallback decision. A network error = a thrown fetch OR a non-2xx HTTP status.
 * - success → the fresh live rows, as they are (nothing carried over from prev).
 * - success with empty live rows → [] (genuinely no consultations, not error).
 * - network error + prev empty → [] (never invented rows; the caller shows the notice).
 * - network error + prev non-empty → keep prev (never wipe shown data).
 */
export function decideAfterFetch(
  liveRows: ConsultationQueueRow[],
  prevRows: ConsultationQueueRow[],
  isNetworkError: boolean,
): ConsultationQueueRow[] {
  if (!isNetworkError) return liveRows;
  return prevRows;
}

/**
 * Cross-tab poll throttle.
 *
 * Every `/api/consultations` GET fans out into 6 parallel Provet calls, so
 * each redundant poll costs 6 upstream requests, not 1. Three triggers can
 * fire almost simultaneously on one device: the 20s interval, `focus`, and
 * `visibilitychange` (the last two BOTH fire on a single tab switch), and each
 * open tab runs its own copy of all three.
 *
 * A shared timestamp in localStorage (localStorage, not the sessionStorage
 * used for the queue cache — sessionStorage is per-tab and would not
 * deduplicate anything) collapses all of that to at most one poll per interval
 * per device. This is deliberately NOT a leader election over BroadcastChannel:
 * a leader that dies leaves the remaining tabs polling nothing until reload,
 * whereas a stale timestamp simply expires and the next trigger polls.
 *
 * Scope note: this covers ONE device. Cross-device coordination is explicitly
 * not implemented — see the rationale in useConsultationQueue.ts.
 */
const POLL_STAMP_KEY = "fact_vet.lastQueuePoll";

/** SSR-safe access to localStorage (null when unavailable). */
function getSharedStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null; // Privacy mode / disabled storage
  }
}

/** Read the last poll timestamp (ms epoch), or null when absent/unreadable. */
export function readLastPollAt(storage?: Storage | null): number | null {
  const store = storage ?? getSharedStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(POLL_STAMP_KEY);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** Claim the current poll slot. Call BEFORE fetching, so sibling tabs back off. */
export function markPolled(now: number, storage?: Storage | null): void {
  const store = storage ?? getSharedStorage();
  if (!store) return;
  try {
    store.setItem(POLL_STAMP_KEY, String(now));
  } catch {
    // Quota / disabled storage → fall back to unthrottled polling.
  }
}

/**
 * Pure throttle decision. Returns true when no poll has happened within
 * `minIntervalMs`. A missing, unreadable or future-dated stamp returns true:
 * a bad clock or a corrupt value must never permanently wedge the queue into
 * never refreshing — failing open is the safe direction here, since the cost
 * of an extra poll is a few requests while the cost of no poll is a stale
 * consultation list.
 */
export function shouldPollNow(
  lastPollAt: number | null,
  now: number,
  minIntervalMs: number,
): boolean {
  if (lastPollAt === null || !Number.isFinite(lastPollAt)) return true;
  if (lastPollAt > now) return true; // clock skew / bogus future stamp
  return now - lastPollAt >= minIntervalMs;
}

/**
 * Task 13.12 — the consultations the server called FACTURADO in the last
 * verified poll (see `nextVerifiedInvoicedIds`). localStorage, not the
 * per-tab sessionStorage of the queue cache: the set must survive a new tab
 * and be shared by every tab of the device, since it is what hides invoiced
 * consultations when the server state is unavailable. Versioned like the
 * queue cache; bump it if the stored shape changes.
 */
export const VERIFIED_INVOICED_KEY = "fact_vet.verifiedInvoicedConsultations.v1";

/**
 * Read the last verified FACTURADO set. Never throws.
 * - `null` = storage has nothing to say (no storage, it throws, key absent):
 *   the caller keeps its in-memory set, which is the only copy when writes fail.
 * - empty set = the key is corrupt or has the wrong shape (the next verified
 *   poll overwrites it).
 */
export function readVerifiedInvoicedIds(storage?: Storage | null): ReadonlySet<string> | null {
  const store = storage ?? getSharedStorage();
  if (!store) return null;
  let raw: string | null;
  try {
    raw = store.getItem(VERIFIED_INVOICED_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || !parsed.every((id) => typeof id === "string" && id.length > 0)) return new Set();
    return new Set(parsed as string[]);
  } catch {
    return new Set();
  }
}

/** Persist the verified FACTURADO set; silently no-op if storage is missing or full. */
export function writeVerifiedInvoicedIds(ids: ReadonlySet<string>, storage?: Storage | null): void {
  const store = storage ?? getSharedStorage();
  if (!store) return;
  try {
    store.setItem(VERIFIED_INVOICED_KEY, JSON.stringify([...ids]));
  } catch {
    // Quota / disabled storage → the set only lives in memory for this tab.
  }
}

/** What `/api/consultations` reports about the fetch behind the rows. */
export interface QueueMeta {
  provetConsultations: number;
  syncWindowDays: number;
  /** Task 5.7: whether the rows' `queueState` could be read (absent on older servers = not verified). */
  queueState?: QueueStateStatus;
  serverNow?: string | null;
  /** F.6/F.7: state of the Siigo read behind the rows' `externalMatch`; absent on older servers. */
  siigoIndex?: SiigoIndexMeta;
  /** E.2 — server switch `DIRECT_EMISSION_ENABLED`; absent on older servers. Plan D · D3: absent = off. */
  directEmission?: boolean;
}

/** Plan D · D3 — whether the server allows the direct button. Only a literal `true` turns it on; no meta = off. */
export function directEmissionFromMeta(meta: QueueMeta | undefined): boolean {
  return meta?.directEmission === true;
}

/** A non-error notice rendered in the same banner as fetch failures. */
export interface QueueNotice {
  message: string;
  severity: "warning";
}

/**
 * Turn an empty queue into something a receptionist can act on.
 *
 * An empty list is ambiguous by nature: "everything is invoiced" and "the
 * Provet integration is returning nothing" render identically. The second is
 * not hypothetical — a PROVET_SYNC_WINDOW_DAYS shorter than the age of the
 * tenant's data makes every endpoint return zero, and the screen just looks
 * calm. Showing a blank list in that case is a silent failure, which is the
 * one thing this project consistently refuses to do.
 *
 * Two distinguishable causes, two distinguishable messages:
 *   - Provet returned NO consultations at all → almost certainly the window
 *     or the credentials.
 *   - Provet returned consultations but none reached the queue → the data is
 *     there and something downstream filtered it out.
 *
 * Returns null when there is nothing to explain (rows present, or no meta
 * because the render came from cache).
 */
export function diagnoseEmptyQueue(rowCount: number, meta: QueueMeta | undefined): QueueNotice | null {
  if (rowCount > 0 || !meta) return null;
  if (meta.provetConsultations === 0) {
    return {
      severity: "warning",
      message:
        `Provet no devolvió consultas de los últimos ${meta.syncWindowDays} días. ` +
        "Si esperaba ver consultas, avise a Administración.",
    };
  }
  return {
    severity: "warning",
    message:
      `Provet devolvió ${meta.provetConsultations} consultas, pero ninguna llegó a la lista de ventas por facturar. ` +
      QUEUE_MISSING_PARTY_HINT,
  };
}
