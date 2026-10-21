import { z } from "zod";
import { getSiigoAccessToken } from "@/services/siigoAuth";
import { getSiigoJson, windowQuery, type ReconcileWindow } from "@/services/invoiceReconciliation";
import { createDeadline, type Deadline } from "@/services/httpTimeout";
import { ttlFlight } from "@/services/ttlFlight";
import { SiigoApiError } from "@/services/siigoApi";
import { formatColombiaDate } from "@/schemas/provet";
import {
  dayNumber,
  finalizedDay,
  matchExternalInvoices,
  MATCH_DAY_TOLERANCE,
  type ExternalMatch,
  type ExternalMatchRow,
  type SiigoIndexedInvoice,
} from "@/mappers/siigoExternalMatch";

/**
 * F.6 (`docs/AUDIT_REPORT.md` §19.2-B) — the FVs of Siigo for the queue's
 * window, so a row already invoiced by hand in Siigo Nube can say so (F.7).
 * Heuristic and advisory: the hard guard is the live search at emission (F.8).
 *
 * - One read per instance every `SIIGO_INDEX_TTL_MS` (`ttlFlight`): the 30 s
 *   polls of every device read this cache, not Siigo. ≤ `SIIGO_INDEX_MAX_PAGES`
 *   GETs of 100 (F.0 SG4: 195 FVs in 6 days ⇒ 2 GETs).
 * - Window `created_start = start of the Provet window − 1 d`,
 *   `created_end = tomorrow` (`created_end` is exclusive, EVIDENCIA §1.19 SG3).
 *   `metadata.created` is Colombia time, as these dates.
 * - A failed read is never cached and never retried before
 *   `SIIGO_INDEX_RETRY_MS`: a Siigo outage costs one attempt per minute per
 *   instance. Meanwhile the last good index, up to `SIIGO_INDEX_MAX_STALE_MS`
 *   old, is served as `stale`; otherwise `unavailable`. The queue itself is
 *   never emptied by Siigo.
 * - The leader gets at most `SIIGO_INDEX_BUDGET_MS`; a poll never waits longer
 *   than that for Siigo (2 GETs take ~1–2 s; the wait is paid by one poll per
 *   instance every 5 min). No stale-while-revalidate: work after the response
 *   is not guaranteed to run on serverless. No 429 wait: the next read after
 *   the retry delay is it.
 * - R-F8: customer documents live only in this process's memory; logs carry counts.
 *
 * Only the queue route reads `siigoInvoiceIndex`.
 */
export const SIIGO_INDEX_TTL_MS = 5 * 60_000;
export const SIIGO_INDEX_RETRY_MS = 60_000;
export const SIIGO_INDEX_BUDGET_MS = 10_000;
/** Past this age the last good index is not served: the read is `unavailable`. */
export const SIIGO_INDEX_MAX_STALE_MS = 30 * 60_000;
export const SIIGO_INDEX_MAX_PAGES = 5;
const PAGE_SIZE = 100;
const DAY_MS = 86_400_000;

export interface SiigoIndexSnapshot {
  invoices: readonly SiigoIndexedInvoice[];
  /** When the leader started reading (ms epoch). */
  readAt: number;
  /** False when the last page read was still full: Siigo may hold FVs past `SIIGO_INDEX_MAX_PAGES`. */
  complete: boolean;
  /** `created_start` of the read (`yyyy-MM-dd`, Colombia): FVs created before it were never looked at. */
  coversFrom: string;
}

export type SiigoIndexState = "fresh" | "stale" | "unavailable";

export interface SiigoIndexRead {
  state: SiigoIndexState;
  snapshot: SiigoIndexSnapshot | null;
}

/** `meta.siigoIndex` of `GET /api/consultations`; F.7 turns it into the «No se pudo leer Siigo» warning. */
export interface SiigoIndexMeta {
  state: SiigoIndexState;
  /** `null` when there is no index. False = truncated listing: rows without a match are «no verificado», never «sin coincidencias». */
  complete: boolean | null;
  /** FVs of the listing F.5 could not read; only the rows they could belong to lose their verdict. `null` without an index. */
  unreadable: number | null;
  /** UTC ISO of the index served, `null` without one. */
  readAt: string | null;
}

/** The read of one window; injectable for tests. */
export type SiigoIndexReader = (window: ReconcileWindow, deadline: Deadline) => Promise<{ invoices: SiigoIndexedInvoice[]; complete: boolean }>;

/** `[start of the Provet window − 1 d, tomorrow)` in Colombia days. */
export function siigoIndexWindow(syncWindowDays: number, now: number): ReconcileWindow {
  return {
    start: formatColombiaDate(new Date(now - (syncWindowDays + 1) * DAY_MS)),
    end: formatColombiaDate(new Date(now + DAY_MS)),
  };
}

// Lenient per FV: a malformed one becomes empty fields that F.5 counts as
// `unreadable`; only a page without `results` fails the read.
const listedFvSchema = z
  .object({
    name: z.unknown(),
    customer: z.object({ identification: z.unknown() }).partial().nullable().optional(),
    total: z.unknown(),
    date: z.unknown(),
    observations: z.unknown(),
  })
  .partial();
const listPageSchema = z.object({ results: z.array(z.unknown()) });

const text = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

export function toIndexedInvoice(raw: unknown): SiigoIndexedInvoice {
  const fv = listedFvSchema.safeParse(raw);
  if (!fv.success) return { name: "", customerIdentification: "", total: NaN, date: "" };
  const d = fv.data;
  return {
    name: text(d.name),
    customerIdentification: text(d.customer?.identification),
    total: typeof d.total === "number" ? d.total : NaN,
    date: text(d.date),
    observations: typeof d.observations === "string" ? d.observations : null,
  };
}

/** Pages of `GET /v1/invoices` in `window`, in order, until a short page or the cap. Any failure throws. */
export const readSiigoInvoiceWindow: SiigoIndexReader = async (window, deadline) => {
  const query = windowQuery(window);
  const { accessToken, partnerId } = await getSiigoAccessToken(undefined, deadline);
  const invoices: SiigoIndexedInvoice[] = [];
  for (let page = 1; page <= SIIGO_INDEX_MAX_PAGES; page++) {
    const body = await getSiigoJson(
      `/v1/invoices?${query}&page=${page}&page_size=${PAGE_SIZE}`,
      accessToken,
      partnerId,
      deadline,
      "el listado de facturas",
    );
    const parsed = listPageSchema.safeParse(body);
    if (!parsed.success) throw new SiigoApiError("invalid_payload", "El listado de facturas de Siigo no tiene el formato esperado.");
    for (const raw of parsed.data.results) invoices.push(toIndexedInvoice(raw));
    if (parsed.data.results.length < PAGE_SIZE) return { invoices, complete: true };
  }
  return { invoices, complete: false };
};

/** A poll that joined the leader's read and ran out of its own time first. */
class JoinExhaustedError extends Error {
  constructor() {
    super("Se agotó el tiempo esperando el listado de Siigo.");
    this.name = "JoinExhaustedError";
  }
}

export interface SiigoInvoiceIndex {
  /** Never throws. `requestDeadline` only shortens the wait below `SIIGO_INDEX_BUDGET_MS`. */
  read(syncWindowDays: number, requestDeadline: Deadline): Promise<SiigoIndexRead>;
  /** Tests only. */
  clear(): void;
}

export function createSiigoInvoiceIndex(
  reader: SiigoIndexReader = readSiigoInvoiceWindow,
  now: () => number = Date.now,
): SiigoInvoiceIndex {
  const flight = ttlFlight<number, SiigoIndexSnapshot>(SIIGO_INDEX_TTL_MS, now);
  const lastGood = new Map<number, SiigoIndexSnapshot>();
  const failedAt = new Map<number, number>();

  const fallback = (key: number): SiigoIndexRead => {
    const last = lastGood.get(key);
    const snapshot = last && now() - last.readAt < SIIGO_INDEX_MAX_STALE_MS ? last : null;
    return { state: snapshot ? "stale" : "unavailable", snapshot };
  };

  return {
    async read(syncWindowDays, requestDeadline) {
      const key = syncWindowDays;
      const failed = failedAt.get(key);
      if (failed !== undefined && now() - failed < SIIGO_INDEX_RETRY_MS) return fallback(key);
      const deadline = createDeadline(Math.min(SIIGO_INDEX_BUDGET_MS, requestDeadline.remainingMs()), now);
      try {
        const snapshot = await flight.run(
          key,
          async () => {
            const readAt = now();
            const window = siigoIndexWindow(syncWindowDays, readAt);
            const { invoices, complete } = await reader(window, deadline);
            console.info(JSON.stringify({ event: "siigo_index_read", invoices: invoices.length, complete, ms: now() - readAt }));
            return Object.freeze({ invoices: Object.freeze(invoices), readAt, complete, coversFrom: window.start });
          },
          {
            deadline,
            onExhausted: () => new JoinExhaustedError(),
          },
        );
        failedAt.delete(key);
        lastGood.set(key, snapshot);
        return { state: "fresh", snapshot };
      } catch (err) {
        // A joiner that ran out of time is not a Siigo failure: the leader's flight goes on.
        const joiner = err instanceof JoinExhaustedError;
        if (!joiner) failedAt.set(key, now());
        const code = joiner ? "join_exhausted" : err instanceof SiigoApiError ? err.code : "unknown";
        console.warn(JSON.stringify({ event: "siigo_index_failed", code, status: err instanceof SiigoApiError ? err.status ?? null : null }));
        return fallback(key);
      }
    },
    clear() {
      flight.clear();
      lastGood.clear();
      failedAt.clear();
    },
  };
}

/** Per instance (Vercel Fluid), like `queueReadCache`. */
export const siigoInvoiceIndex = createSiigoInvoiceIndex();

/** The fields of a queue row the match needs. */
export interface IndexedQueueRow {
  id: string;
  identificationType: string;
  identificationNumber: string;
  total: number;
  finalizedAt?: string | null;
}

/**
 * F.5 over EVERY row of the window (its collision rule only sees the rows it
 * gets), then what the index can vouch for: `null` = «no verificado». A row is
 * trusted only when the listing was read to its end, no unreadable FV could be
 * its own, and its finalization instant lies inside what the index saw:
 * finalization day − 1 ≥ `coversFrom` (a row finalized long ago and modified
 * recently is outside it) and finalized before `readAt` (its FV may not exist
 * yet in the snapshot). An untrusted row: `none` → `null`, `one` → `many`
 * (an unseen FV could be its twin). No index → every row `null`.
 * A `stale` index is used as is; `meta` carries its age to the UI.
 */
export function externalMatchesFor(
  rows: readonly IndexedQueueRow[],
  read: SiigoIndexRead,
): { byRow: Map<string, ExternalMatch | null>; meta: SiigoIndexMeta } {
  const byRow = new Map<string, ExternalMatch | null>();
  const { snapshot } = read;
  if (!snapshot) {
    for (const row of rows) byRow.set(row.id, null);
    return { byRow, meta: { state: read.state, complete: null, unreadable: null, readAt: null } };
  }
  const input: ExternalMatchRow[] = rows.map((row) => ({
    id: row.id,
    customerIdentification: row.identificationNumber,
    isNit: row.identificationType === "NIT",
    total: row.total,
    finalizedAt: row.finalizedAt ?? null,
  }));
  const { byRow: matches, unreadable, uncertain } = matchExternalInvoices(input, snapshot.invoices);
  const firstCovered = dayNumber(snapshot.coversFrom);
  for (const row of input) {
    const match = matches.get(row.id) ?? { kind: "none" };
    const day = finalizedDay(row.finalizedAt);
    const trusted =
      snapshot.complete &&
      !uncertain.has(row.id) &&
      day !== null &&
      firstCovered !== null &&
      day - MATCH_DAY_TOLERANCE >= firstCovered &&
      Date.parse(row.finalizedAt as string) < snapshot.readAt;
    if (trusted || match.kind === "many") byRow.set(row.id, match);
    else byRow.set(row.id, match.kind === "one" ? { kind: "many", names: [match.name] } : null);
  }
  return {
    byRow,
    meta: { state: read.state, complete: snapshot.complete, unreadable, readAt: new Date(snapshot.readAt).toISOString() },
  };
}
