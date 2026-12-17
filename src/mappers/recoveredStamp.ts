import { stampSendFor, type EnvironmentMode } from "@/mappers/credentials";

/**
 * 2026-12-17 — `stamp_requested` of an invoice row rebuilt from Siigo (repair,
 * orphan-claim reconciler). Task 11.6 left it NULL («the repair reads the
 * document, not what was asked»), and the DIAN pass only re-reads rows with
 * `stamp_requested` true, so a recovered Draft was never checked again
 * (observed: FV-3-21017/21018, recovered 2026-11-25, still Draft and NULL).
 *
 * Evidence gate: (1) documented — `siigoInvoiceRawResponseSchema`: Siigo omits
 * `stamp` entirely on an unstamped invoice; the route refuses a `stamp.send`
 * that disagrees with the stored mode (`stampSendFor`). (2) no native field
 * records the request. (3) seen in this clinic's data. (4) blast radius: a
 * wrong `true` costs read-only DIAN checks for 72 h; NULL is kept when unknown.
 */
export function recoveredStampRequested(stampPresent: boolean, mode: EnvironmentMode | null): boolean | undefined {
  if (stampPresent) return true;
  return mode === null ? undefined : stampSendFor(mode);
}
