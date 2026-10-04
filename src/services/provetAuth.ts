import { z } from "zod";
import { singleFlight } from "./singleFlight";
import { fetchWithTimeout, HttpTimeoutError, isTimeoutError, type Deadline } from "./httpTimeout";

/** Custom error class for Provet OAuth failures. */
export class ProvetAuthError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "ProvetAuthError";
  }
}

/** Provet OAuth token response (client-credentials grant). */
export const provetTokenResponseSchema = z.object({
  access_token: z.string().trim().min(1),
  token_type: z.string().trim().optional().default("Bearer"),
  expires_in: z.number().int().positive().optional().default(3600),
  scope: z.string().trim().optional().default(""),
});

/**
 * Ceiling for the OAuth token request. Design value from docs/AUDIT_REPORT.md
 * §3.3 (task 1.2), not a measured Provet limit: the token call is small and
 * every Provet read waits on it.
 */
const PROVET_TOKEN_TIMEOUT_MS = 15_000;

interface AuthCache {
  accessToken: string;
  expiresAt: number;
}

let cache: AuthCache | null = null;

/** Concurrent cache misses share one token POST. */
const tokenFlight = singleFlight<string, string>();
const FLIGHT_KEY = "provet-token";

/** Reset the in-memory token cache (test hook). */
export function resetProvetAuthCache(): void {
  cache = null;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new ProvetAuthError(
      "missing_credentials",
      `Variable de entorno ${name} no configurada.`,
    );
  }
  return value;
}

function bodyTimeout(): ProvetAuthError {
  return new ProvetAuthError(
    "request_timeout",
    "El servicio de autenticación de Provet no terminó de enviar la respuesta a tiempo.",
  );
}

/**
 * Retrieve a valid Provet Cloud access token using the OAuth2
 * Client Credentials Grant (POST PROVET_TOKEN_URL, form-urlencoded).
 * Tokens are cached in memory and renewed 60s before expiry.
 *
 * The returned opaque token is meant to be sent as an `Authorization: Bearer`
 * header on Provet REST resource requests (see provetApi.ts).
 */
export async function getProvetAccessToken(deadline?: Deadline): Promise<string> {
  requireEnv("PROVET_TOKEN_URL");
  requireEnv("PROVET_CLIENT_ID");
  requireEnv("PROVET_CLIENT_SECRET");

  const now = Date.now();
  if (cache && now < cache.expiresAt - 60_000) {
    return cache.accessToken;
  }

  return tokenFlight.run(FLIGHT_KEY, () => requestProvetToken(deadline), {
    deadline,
    onExhausted: () =>
      new ProvetAuthError(
        "request_budget_exhausted",
        "Se agotó el tiempo disponible de la petición esperando la autenticación con Provet.",
      ),
  });
}

async function requestProvetToken(deadline?: Deadline): Promise<string> {
  const tokenUrl = requireEnv("PROVET_TOKEN_URL");
  const clientId = requireEnv("PROVET_CLIENT_ID");
  const clientSecret = requireEnv("PROVET_CLIENT_SECRET");

  const now = Date.now();
  const remaining = deadline?.remainingMs();
  if (remaining !== undefined && remaining <= 0) {
    throw new ProvetAuthError(
      "request_budget_exhausted",
      "Se agotó el tiempo disponible de la petición antes de autenticar con Provet.",
    );
  }
  const timeoutMs =
    remaining === undefined ? PROVET_TOKEN_TIMEOUT_MS : Math.min(PROVET_TOKEN_TIMEOUT_MS, remaining);

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
  });

  let res: Response;
  try {
    res = await fetchWithTimeout(
      tokenUrl,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      },
      timeoutMs,
    );
  } catch (err) {
    if (err instanceof HttpTimeoutError) {
      throw new ProvetAuthError(
        "request_timeout",
        `El servicio de autenticación de Provet no respondió en ${timeoutMs / 1000} s.`,
      );
    }
    throw new ProvetAuthError(
      "service_unavailable",
      "No se pudo contactar el servicio de autenticación de Provet.",
    );
  }

  if (!res.ok) {
    let message = `Autenticación con Provet falló (HTTP ${res.status}).`;
    try {
      const data = (await res.json()) as { detail?: string; error?: string };
      message = data.detail ?? data.error ?? message;
    } catch (err) {
      if (isTimeoutError(err)) throw bodyTimeout();
      // Non-JSON error body — keep the status-derived message.
    }
    throw new ProvetAuthError("auth_failed", message);
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch (err) {
    if (isTimeoutError(err)) throw bodyTimeout();
    throw new ProvetAuthError(
      "auth_failed",
      "Respuesta de autenticación de Provet no es JSON válido.",
    );
  }

  const parsed = provetTokenResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new ProvetAuthError(
      "auth_failed",
      "Respuesta de autenticación de Provet tiene formato inesperado.",
    );
  }

  const ttlSeconds = Math.max(parsed.data.expires_in - 60, 60);
  cache = {
    accessToken: parsed.data.access_token,
    expiresAt: now + ttlSeconds * 1000,
  };
  return cache.accessToken;
}