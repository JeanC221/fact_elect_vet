import { z } from "zod";
import { siigoErrorSchema } from "@/schemas/siigo";
import { SiigoApiError, SIIGO_POST_TIMEOUT_MS, partnerIdHeaderSchema } from "./siigoApi";
import { singleFlight } from "./singleFlight";
import { siigoApiBaseUrl } from "./siigoConfig";
import {
  fetchWithTimeout,
  HttpTimeoutError,
  isTimeoutError,
  type Deadline,
} from "./httpTimeout";

/** Custom error class for Siigo OAuth failures. */
export class SiigoAuthError extends SiigoApiError {
  constructor(
    public code: string,
    message: string,
  ) {
    super(code, message);
    this.name = "SiigoAuthError";
  }
}

/** Siigo /auth success response. */
export const siigoTokenResponseSchema = z.object({
  access_token: z.string().trim().min(1),
  token_type: z.string().trim().optional().default("Bearer"),
  expires_in: z.number().int().positive().optional().default(86400),
});

interface AuthCache {
  accessToken: string;
  expiresAt: number;
}

const tokenCache = new Map<string, AuthCache>();

/** Concurrent cache misses per credential key share one token POST. */
const tokenFlight = singleFlight<string, SiigoAuthResult>();

/** Reset the in-memory token cache (test hook). */
export function resetSiigoAuthCache(): void {
  tokenCache.clear();
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new SiigoAuthError(
      "missing_credentials",
      `Variable de entorno ${name} no configurada.`,
    );
  }
  return value;
}

function bodyTimeout(): SiigoAuthError {
  return new SiigoAuthError(
    "request_timeout",
    "El servicio de autenticación de Siigo no terminó de enviar la respuesta a tiempo.",
  );
}

/** Result of a successful Siigo authentication. */
export interface SiigoAuthResult {
  accessToken: string;
  partnerId: string;
}

/** Explicit Siigo credentials (UI-supplied; never persisted to localStorage). */
export interface SiigoCredentials {
  username: string;
  accessKey: string;
  partnerId: string;
}

/** Resolve credentials from an explicit override or fall back to env vars. */
function resolveCreds(creds?: SiigoCredentials): SiigoCredentials {
  if (creds) return creds;
  return {
    username: requireEnv("SIIGO_USERNAME"),
    accessKey: requireEnv("SIIGO_ACCESS_KEY"),
    partnerId: requireEnv("SIIGO_PARTNER_ID"),
  };
}

/**
 * Cache key derived from the full credential triple (partnerId + username +
 * accessKey), not just partnerId. Keying on partnerId alone means rotating a
 * compromised access key while keeping the same Partner-Id would silently
 * reuse the previous key's still-valid cached token — a credentials/health
 * check against the new key could then pass without Siigo ever having seen
 * it. The key material itself is never logged; only a short, non-reversible
 * hash goes into the in-memory cache key.
 */
function cacheKeyFor(partnerId: string, username: string, accessKey: string): string {
  // FNV-1a — fast, deterministic, non-cryptographic; only used to avoid
  // storing raw credentials as a Map key, not as a security boundary.
  let hash = 0x811c9dc5;
  for (const ch of `${username}:${accessKey}`) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return `siigo:${partnerId}:${(hash >>> 0).toString(16)}`;
}

/**
 * Retrieve a valid Siigo access token using the Client Credentials Grant
 * against POST /auth. Tokens are cached in memory and renewed before expiry.
 * Pass explicit `credentials` to bypass env vars (UI health/catalog checks).
 * With a `deadline`, the request timeout is `min(SIIGO_POST_TIMEOUT_MS,
 * remaining)` and no request is made once the budget is spent.
 */
export async function getSiigoAccessToken(
  credentials?: SiigoCredentials,
  deadline?: Deadline,
): Promise<SiigoAuthResult> {
  const baseUrl = siigoApiBaseUrl();
  const { username, accessKey, partnerId } = resolveCreds(credentials);
  const key = cacheKeyFor(partnerId, username, accessKey);

  const cached = tokenCache.get(key);
  if (cached && Date.now() < cached.expiresAt - 60_000) {
    return { accessToken: cached.accessToken, partnerId };
  }

  return tokenFlight.run(
    key,
    () => requestSiigoToken(baseUrl, { username, accessKey, partnerId }, key, deadline),
    {
      deadline,
      onExhausted: () =>
        new SiigoAuthError(
          "request_budget_exhausted",
          "Se agotó el tiempo disponible de la petición esperando la autenticación con Siigo.",
        ),
    },
  );
}

async function requestSiigoToken(
  baseUrl: string,
  { username, accessKey, partnerId }: SiigoCredentials,
  key: string,
  deadline?: Deadline,
): Promise<SiigoAuthResult> {
  const now = Date.now();
  const remaining = deadline?.remainingMs();
  if (remaining !== undefined && remaining <= 0) {
    throw new SiigoAuthError(
      "request_budget_exhausted",
      "Se agotó el tiempo disponible de la petición antes de autenticar con Siigo.",
    );
  }
  const timeoutMs =
    remaining === undefined ? SIIGO_POST_TIMEOUT_MS : Math.min(SIIGO_POST_TIMEOUT_MS, remaining);

  // Siigo's Autenticación page lists Partner-Id as a header of POST /auth. An
  // invalid value is rejected here, before any request, so it never counts as
  // an auth failure against Siigo.
  const validPartnerId = partnerIdHeaderSchema.safeParse(partnerId);
  if (!validPartnerId.success) {
    throw new SiigoAuthError("invalid_partner_id", validPartnerId.error.issues[0].message);
  }

  let res: Response;
  try {
    res = await fetchWithTimeout(
      `${baseUrl}/auth`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "Partner-Id": validPartnerId.data },
        body: JSON.stringify({ username, access_key: accessKey }),
      },
      timeoutMs,
    );
  } catch (err) {
    if (err instanceof HttpTimeoutError) {
      throw new SiigoAuthError(
        "request_timeout",
        `Siigo no respondió en ${timeoutMs / 1000}s al autenticar.`,
      );
    }
    throw new SiigoAuthError(
      "service_unavailable",
      "No se pudo contactar el servicio de autenticación de Siigo.",
    );
  }

  if (!res.ok) {
    let message = `Autenticacion con Siigo fallo (HTTP ${res.status}).`;
    try {
      const parsed = siigoErrorSchema.safeParse(await res.json());
      if (parsed.success) message = parsed.data.message;
    } catch (err) {
      if (isTimeoutError(err)) throw bodyTimeout();
      // Non-JSON error body - keep status-derived message.
    }
    throw new SiigoAuthError("auth_failed", message);
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch (err) {
    if (isTimeoutError(err)) throw bodyTimeout();
    throw new SiigoAuthError(
      "auth_failed",
      "Respuesta de autenticación de Siigo no es JSON válido.",
    );
  }

  const parsed = siigoTokenResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new SiigoAuthError(
      "auth_failed",
      "Respuesta de autenticación de Siigo tiene formato inesperado.",
    );
  }

  const ttlSeconds = Math.max(parsed.data.expires_in - 60, 60);
  tokenCache.set(key, {
    accessToken: parsed.data.access_token,
    expiresAt: now + ttlSeconds * 1000,
  });

  return { accessToken: parsed.data.access_token, partnerId };
}
