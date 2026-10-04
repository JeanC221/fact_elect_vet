export class HttpTimeoutError extends Error {
  readonly timeoutMs: number;
  constructor(url: string, timeoutMs: number) {
    super(`Request to ${url} timed out after ${timeoutMs} ms`);
    this.name = "HttpTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

export interface Deadline {
  remainingMs(): number;
  expired(): boolean;
}

/** Per-request time budget. `now` is injectable for tests. */
export function createDeadline(budgetMs: number, now: () => number = Date.now): Deadline {
  const end = now() + budgetMs;
  return {
    remainingMs: () => Math.max(0, end - now()),
    expired: () => end - now() <= 0,
  };
}

/** True for the `TimeoutError` DOMException `AbortSignal.timeout` raises, including mid-body reads. */
export function isTimeoutError(err: unknown): boolean {
  return err instanceof Error && err.name === "TimeoutError";
}

/**
 * fetch with a hard timeout. Throws HttpTimeoutError only when our timeout
 * fired; a caller-supplied `init.signal` abort and network failures are
 * rethrown untouched so callers can tell them apart.
 */
export async function fetchWithTimeout(
  url: string | URL,
  init: RequestInit = {},
  timeoutMs: number,
): Promise<Response> {
  const timeoutSignal = AbortSignal.timeout(Math.max(0, timeoutMs));
  const external = init.signal ?? undefined;
  const signal = external ? AbortSignal.any([external, timeoutSignal]) : timeoutSignal;
  try {
    return await fetch(url, { ...init, signal });
  } catch (err) {
    if (timeoutSignal.aborted && !external?.aborted) {
      throw new HttpTimeoutError(String(url), timeoutMs);
    }
    throw err;
  }
}

/**
 * Useful per-request time budget for emission routes: `maxDuration` 300 s
 * (pinned in each route) minus a 20 s margin for DB writes and serialization
 * (AUDIT_REPORT §3.2). Keep in sync with the routes' `maxDuration`.
 */
export const REQUEST_BUDGET_MS = 280_000;

/**
 * Time budget for one queue poll (GET /api/consultations) — AUDIT_REPORT 2.7.
 * Design value, not a measurement: the client polls every 20 s, and a poll that
 * takes more than 3 cycles no longer helps the receptionist. Confirm against
 * the latency measured in H-15. The route's `maxDuration` is this + 20 s
 * margin (same pattern as REQUEST_BUDGET_MS); keep them in sync.
 */
export const QUEUE_BUDGET_MS = 60_000;
