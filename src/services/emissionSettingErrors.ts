import { EMISSION_SETTING_MISMATCH_MESSAGE } from "@/mappers/payloadSettingsGuard";
import type { SiigoApiError } from "./siigoApi";
import type { TranslatedError } from "./errorTranslator";

/** Fallback when the route's 503 arrives without text; the route's own message normally wins. */
export const MISSING_EMISSION_SETTING_MESSAGE =
  "Falta el comprobante o el vendedor en Ajustes. Avise al área que corresponde. No se envió nada a Siigo y la consulta no quedó bloqueada.";

const FALLBACKS: Record<string, string> = {
  emission_setting_mismatch: EMISSION_SETTING_MISMATCH_MESSAGE,
  missing_emission_setting: MISSING_EMISSION_SETTING_MESSAGE,
};

/**
 * Plan PC · PC3 — `invoices/route.ts` refuses before the claim and before Siigo
 * (409 / 503): nothing was sent and nothing is held, so the user reloads and retries.
 * Returns `null` for any other code.
 */
export function translateEmissionSettingError(error: SiigoApiError): TranslatedError | null {
  const fallback = FALLBACKS[error.code];
  if (fallback === undefined) return null;
  return { code: error.code, message: error.message || fallback, severity: "warning", quickAction: "reload", retryable: true };
}
