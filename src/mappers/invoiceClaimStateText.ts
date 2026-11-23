/** Plan UX, UX5 (N-03) — the claim state of an invoice in words for the staff, never the internal enum. */
export const INVOICE_CLAIM_STATE_TEXT: Record<string, string> = {
  pending: "en emisión",
  unknown: "sin confirmar",
  annulling: "en anulación",
  annulled: "anulada",
};
