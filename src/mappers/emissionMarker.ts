/**
 * Marker embedded in `observations` of every document the app creates. Pure:
 * shared by the reconciliation (`invoiceReconciliation.ts`, which searches it)
 * and the external-invoice match (`siigoExternalMatch.ts`, which excludes it),
 * so the two can never disagree on its shape.
 *
 * Scoped to the emission attempt, not just the consultation: after an
 * annulment the same consultation is billed again, and a consultation-only
 * marker would match the OLD invoice and wrongly report success.
 */
export function buildEmissionMarker(emissionKey: string): string {
  return `FEV:${emissionKey}`;
}

/** Shape of `buildEmissionMarker` over an Idempotency-Key (alphanumeric, `siigoApi.ts`). */
const MARKER_SHAPE = "FEV:[A-Za-z0-9]+";
export const EMISSION_MARKER = new RegExp(`^${MARKER_SHAPE}$`);
/** Global: for `String#match`. Never call `.test` on it (stateful `lastIndex`). */
export const MARKER_TOKENS = new RegExp(MARKER_SHAPE, "g");
const MARKER_ANYWHERE = new RegExp(MARKER_SHAPE);

/** Task 6.7 — `marker` has the shape `scanInvoiceMarkers` accepts (it throws on any other). */
export function isEmissionMarker(marker: string): boolean {
  return EMISSION_MARKER.test(marker);
}

/** `observations` carries an app marker: the document was made by the app. */
export function hasEmissionMarker(observations: string | null | undefined): boolean {
  return MARKER_ANYWHERE.test(observations ?? "");
}
