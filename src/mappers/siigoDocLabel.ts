/**
 * Plan UX, UX5 (G-05) — how a Siigo document is named on screen. The visible name is the number
 * (FV-1-2061 / NC-1-322); the internal Siigo id (a GUID) never reaches the screen. Pure; no network.
 */

export const NO_SIIGO_NUMBER_YET = "sin número todavía (ver en Siigo Nube)";

/** The number as is, or the honest «sin número todavía» when Siigo has not given one. Never the id. */
export function siigoDocLabel(number: string | null | undefined): string {
  const n = number?.trim();
  return n ? n : NO_SIIGO_NUMBER_YET;
}
