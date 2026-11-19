import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";

/**
 * PC10 (H-4) — 6 hex per process, random, fixed at load. Lets whoever reads the
 * logs count distinct warm instances per minute. Carries no client data.
 */
export const INSTANCE_ID = randomBytes(3).toString("hex");

/**
 * Task 2.14 (H-15) — per-endpoint measurement of the Provet calls behind one
 * queue poll: calls, 429s, `Retry-After` and latency. Measurement only: nothing
 * here changes a request or a response. Keys are endpoint paths (`/invoice/`),
 * never URLs, so no id, name or query string can reach the log.
 */
export interface EndpointStats {
  /** HTTP attempts, 429 retries included. */
  calls: number;
  /** Attempts that came back 429. */
  rateLimited: number;
  /** `Retry-After` of each 429, in seconds (null when Provet sent none). */
  retryAfterSeconds: Array<number | null>;
  /** Pages read: attempts that did not end in 429. */
  pages: number;
  totalMs: number;
  maxMs: number;
}

export interface PollMetrics {
  endpoints: Record<string, EndpointStats>;
}

const scope = new AsyncLocalStorage<PollMetrics>();

/** Runs `fn` collecting every Provet call made inside it (async-propagated). */
export async function withPollMetrics<T>(
  fn: () => Promise<T>,
): Promise<{ value: T; metrics: PollMetrics } | { error: unknown; metrics: PollMetrics }> {
  const metrics: PollMetrics = { endpoints: {} };
  try {
    return { value: await scope.run(metrics, fn), metrics };
  } catch (error) {
    return { error, metrics };
  }
}

export function recordProvetCall(
  path: string,
  durationMs: number,
  status: number | null,
  retryAfterHeader?: string | null,
): void {
  const metrics = scope.getStore();
  if (!metrics) return;
  const s = (metrics.endpoints[path] ??= {
    calls: 0,
    rateLimited: 0,
    retryAfterSeconds: [],
    pages: 0,
    totalMs: 0,
    maxMs: 0,
  });
  s.calls += 1;
  s.totalMs += durationMs;
  s.maxMs = Math.max(s.maxMs, durationMs);
  if (status === 429) {
    s.rateLimited += 1;
    const seconds = retryAfterHeader ? Number(retryAfterHeader) : NaN;
    s.retryAfterSeconds.push(Number.isFinite(seconds) ? seconds : null);
  } else {
    s.pages += 1;
  }
}

/** The one JSON line per poll. */
export function summarizePoll(
  metrics: PollMetrics,
  extra: { provetConsultations: number | null; totalMs: number; ok: boolean },
) {
  const endpoints = Object.entries(metrics.endpoints).map(([path, s]) => ({
    path,
    calls: s.calls,
    pages: s.pages,
    rateLimited: s.rateLimited,
    retryAfterSeconds: s.retryAfterSeconds,
    totalMs: Math.round(s.totalMs),
    maxMs: Math.round(s.maxMs),
  }));
  return {
    event: "provet_queue_poll",
    instance: INSTANCE_ID,
    ok: extra.ok,
    provetConsultations: extra.provetConsultations,
    totalMs: Math.round(extra.totalMs),
    pages: endpoints.reduce((n, e) => n + e.pages, 0),
    rateLimited: endpoints.reduce((n, e) => n + e.rateLimited, 0),
    endpoints,
  };
}
