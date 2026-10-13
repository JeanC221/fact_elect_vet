const DEFAULT_SIIGO_API_BASE_URL = "https://api.siigo.com";

/** Misconfiguration detected before any request is sent to Siigo. */
export class SiigoConfigError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = "SiigoConfigError";
  }
}

function normalize(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.replace(/\/+$/, "");
}

/**
 * Single source of truth for the Siigo base URL, evaluated on every call.
 * `SIIGO_API_BASE_URL` is canonical; `SIIGO_BASE_URL` is a read-only alias used
 * only when the canonical one is unset. Both set and different ⇒ conflict.
 */
export function siigoApiBaseUrl(): string {
  const canonical = normalize(process.env.SIIGO_API_BASE_URL);
  const alias = normalize(process.env.SIIGO_BASE_URL);
  if (canonical && alias && canonical !== alias) {
    throw new SiigoConfigError(
      "siigo_base_url_conflict",
      "SIIGO_API_BASE_URL y SIIGO_BASE_URL están definidas con valores distintos; deje solo SIIGO_API_BASE_URL.",
    );
  }
  return canonical ?? alias ?? DEFAULT_SIIGO_API_BASE_URL;
}
