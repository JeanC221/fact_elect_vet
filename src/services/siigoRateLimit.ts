/**
 * Bounded wait before retrying a Siigo 429 (`requests_limit`), AUDIT_REPORT §12.2-C.
 * Pure: the caller sleeps and decides what a retry means. All values are design
 * values, not measured — no 429 has ever been captured and Siigo's docs do not
 * mention `Retry-After`.
 */
export const RATE_LIMIT_MAX_ATTEMPTS = 2;
export const RATE_LIMIT_MAX_RETRY_AFTER_MS = 10_000;
export const RATE_LIMIT_BASE_MS = 1_000;
export const RATE_LIMIT_MAX_BACKOFF_MS = 4_000;
export const RATE_LIMIT_MAX_JITTER_MS = 250;
/**
 * Task 10.8 — time a read must still have after its one wait (§12.2-C,
 * lecturas). Design value: a third of the 30 s read ceiling, enough for one
 * GET; a shorter retry would only end in `ReconciliationBudgetExhaustedError`.
 */
export const RATE_LIMIT_READ_RESERVE_MS = 10_000;

export interface RateLimitWaitInput {
  /** 0-based count of waits already done for this request. */
  attempt: number;
  /** Raw `Retry-After` header value, if any. */
  retryAfter?: string | null;
  /** Time left in the request deadline. */
  remainingMs: number;
  /** Time that must still be left after sleeping (next POST + reconciliation). */
  reserveMs: number;
  /** Injectable for tests; returns [0, 1). */
  random?: () => number;
}

/** `Retry-After` in whole/decimal seconds → ms; null for anything else (HTTP-dates included). */
function parseRetryAfterMs(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const v = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  return Math.round(Number(v) * 1000);
}

/** Milliseconds to sleep before the next try, or null when no wait is allowed. */
export function rateLimitWaitMs(input: RateLimitWaitInput): number | null {
  const { attempt, retryAfter, remainingMs, reserveMs, random = Math.random } = input;
  if (!Number.isInteger(attempt) || attempt < 0 || attempt >= RATE_LIMIT_MAX_ATTEMPTS) return null;
  const hinted = parseRetryAfterMs(retryAfter);
  const wait = hinted !== null && hinted <= RATE_LIMIT_MAX_RETRY_AFTER_MS
    ? hinted
    : Math.min(
        RATE_LIMIT_BASE_MS * 2 ** attempt + Math.floor(random() * (RATE_LIMIT_MAX_JITTER_MS + 1)),
        RATE_LIMIT_MAX_BACKOFF_MS,
      );
  if (wait + reserveMs > remainingMs) return null;
  return wait;
}
