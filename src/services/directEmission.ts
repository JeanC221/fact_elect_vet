/**
 * E.2 (§22.2, Q-E9) — the server switch for direct emission from the queue
 * («Facturar» without the drawer). Off by default, and off for anything but
 * the exact text `true`: a typo, an empty value or `1` must never turn on a
 * button that emits before the DIAN in one click. Read on every request (no
 * cache), so flipping the variable takes effect on the next deploy/instance.
 *
 * The UI learns it from `meta.directEmission` of `GET /api/consultations` —
 * the queue the button lives on, re-read every 20 s — so no new route exists.
 * That flag only decides whether the button is drawn; the emission route
 * re-checks this function on every `origin: "direct"` request.
 */
export function directEmissionEnabled(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return env.DIRECT_EMISSION_ENABLED?.trim() === "true";
}

export const DIRECT_EMISSION_DISABLED_CODE = "direct_emission_disabled";
export const DIRECT_NOT_ELIGIBLE_CODE = "direct_not_eligible";

export const DIRECT_EMISSION_DISABLED_MESSAGE =
  "La emisión directa desde la cola no está activada. Use «Revisar» para abrir el panel y emitir desde allí. " +
  "No se envió nada a Siigo y la consulta no quedó bloqueada.";

/** D12 — a credit note's net is confirmed by a person in the drawer, never by the one-click button. */
export const DIRECT_NOT_ELIGIBLE_MESSAGE =
  "El neto de una consulta con nota crédito se confirma en «Revisar», no desde «Facturar». " +
  "No se envió nada a Siigo y la consulta no quedó bloqueada.";
