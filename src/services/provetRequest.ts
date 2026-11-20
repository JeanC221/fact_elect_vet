import { fetchWithTimeout, HttpTimeoutError, isTimeoutError, type Deadline } from "./httpTimeout";
import { recordProvetCall } from "./provetMetrics";

/**
 * V8.3 — the one Provet GET: timeout capped by the deadline, 429 retried with
 * `Retry-After` (or backoff) up to `MAX_429_RETRIES`, every call recorded in
 * `provetMetrics`, a non-2xx a `ProvetApiError`. Moved out of `provetApi.ts`
 * unchanged so the list reader (`fetchProvetPage`) and the detail reader
 * (`provetInvoiceDetail.ts`) share it instead of copying it.
 */

/** Custom error class wrapping Provet REST API failures. */
export class ProvetApiError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = "ProvetApiError";
  }
}

export function requireBaseUrl(): string {
  const value = process.env.PROVET_BASE_URL;
  if (!value) {
    throw new ProvetApiError(
      "missing_config",
      "Variable de entorno PROVET_BASE_URL no configurada.",
    );
  }
  return value;
}

const MAX_429_RETRIES = 4;
const BACKOFF_BASE_MS = 500;

/**
 * Per-request ceiling for a Provet page. Design value from docs/AUDIT_REPORT.md
 * §3.3 (task 1.2), not a measured Provet limit: far above the slowest observed
 * page (H-15: queue polls up to 44 s in total across many requests) while
 * keeping one hung socket from consuming the serverless budget.
 */
const PROVET_REQUEST_TIMEOUT_MS = 30_000;

/**
 * Longest `Retry-After` we are willing to sleep through. Design value from
 * docs/AUDIT_REPORT.md §3.3 (task 1.2): the route budget is 280 s, so a
 * 120 s wait would starve the rest of the request. Above this, fail fast with
 * `requests_limit` instead of sleeping.
 */
export const MAX_RETRY_AFTER_MS = 10_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Per-request timeout: the fixed ceiling, capped by what is left of the deadline. */
function requestTimeoutMs(path: string, deadline?: Deadline): number {
  if (!deadline) return PROVET_REQUEST_TIMEOUT_MS;
  const remaining = deadline.remainingMs();
  if (remaining <= 0) throw budgetExhausted(path);
  return Math.min(PROVET_REQUEST_TIMEOUT_MS, remaining);
}

export function budgetExhausted(path: string): ProvetApiError {
  return new ProvetApiError(
    "request_budget_exhausted",
    `Se agotó el tiempo disponible de la petición antes de terminar la lectura de Provet (${path}).`,
  );
}

function retryDelayMs(res: Response, attempt: number): number {
  const header = res.headers?.get?.("Retry-After") ?? res.headers?.get?.("retry-after");
  const seconds = header ? Number(header) : NaN;
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  return BACKOFF_BASE_MS * 2 ** attempt;
}

/**
 * GET `url` → its JSON body (unvalidated: the caller owns the schema). `path`
 * is the collection named in metrics and in the Spanish errors. With
 * `notFoundAsNull`, a 404 answers `null` (a detail read of an id that does not
 * exist); otherwise a 404 fails like any other non-2xx.
 */
export async function provetGetJson(
  url: string,
  path: string,
  token: string,
  deadline?: Deadline,
  options: { notFoundAsNull?: boolean } = {},
): Promise<unknown> {
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    const timeoutMs = requestTimeoutMs(path, deadline);
    const startedAt = Date.now();
    try {
      res = await fetchWithTimeout(
        url,
        { headers: { Accept: "application/json", Authorization: `Bearer ${token}` } },
        timeoutMs,
      );
      recordProvetCall(
        path,
        Date.now() - startedAt,
        res.status,
        res.headers?.get?.("Retry-After") ?? res.headers?.get?.("retry-after"),
      );
    } catch (err) {
      recordProvetCall(path, Date.now() - startedAt, null);
      if (err instanceof HttpTimeoutError) {
        // Corte C — a timeout CAPPED by the deadline is the request budget
        // running out, not Provet hanging: it used to read «no respondió en
        // 0.125 s». Named as such, the route answers its budget message even
        // to a request that joined another one's flight (its own deadline is
        // not the one that ran out, so `deadline.expired()` there is false).
        if (timeoutMs < PROVET_REQUEST_TIMEOUT_MS) throw budgetExhausted(path);
        throw new ProvetApiError(
          "request_timeout",
          `La API de Provet (${path}) no respondió en ${timeoutMs / 1000} s.`,
        );
      }
      throw new ProvetApiError(
        "service_unavailable",
        `No se pudo contactar la API de Provet (${path}).`,
      );
    }
    if (res.status === 429 && attempt < MAX_429_RETRIES) {
      const delay = retryDelayMs(res, attempt);
      if (delay > MAX_RETRY_AFTER_MS) break; // falls through to "requests_limit"
      if (deadline && delay >= deadline.remainingMs()) throw budgetExhausted(path);
      await sleep(delay);
      continue;
    }
    break;
  }
  if (res.status === 404 && options.notFoundAsNull) return null;
  if (!res.ok) {
    throw new ProvetApiError(
      res.status === 401 ? "auth_failed" : res.status === 429 ? "requests_limit" : "request_failed",
      `Provet ${path} falló (HTTP ${res.status}).`,
    );
  }
  try {
    return await res.json();
  } catch (err) {
    if (isTimeoutError(err)) {
      throw new ProvetApiError(
        "request_timeout",
        `La API de Provet (${path}) no terminó de enviar la respuesta a tiempo.`,
      );
    }
    throw err;
  }
}
