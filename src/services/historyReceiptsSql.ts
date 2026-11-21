/**
 * Plan O · O9 — SQL del filtro «Recibos por hacer» del Historial. Solo lectura de lo que la app ya guarda
 * (`payment_mode`, `receipt_confirmed_at`); no toca Siigo. Mismo criterio que `isReceiptPending` (`@/mappers/receiptsPending`):
 * factura a crédito, aceptada o esperando a la DIAN, sin el «Recibo hecho». Texto fijo: nada viene del usuario.
 */

/** Total pagado de la fila (`form_snapshot.paidAmount`). El cast está protegido: un snapshot editado a mano no tumba la página. */
export const PAID_AMOUNT_SQL =
  "(CASE WHEN form_snapshot->>'paidAmount' ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (form_snapshot->>'paidAmount')::numeric END)";

export const RECEIPTS_PENDING_WHERE =
  "(payment_mode = 'credito' AND receipt_confirmed_at IS NULL AND status IN ('Accepted', 'Draft') AND (document_kind IS NULL OR document_kind = 'invoice'))";

/** «Recibos hechos»: la misma población (factura a crédito, aceptada o esperando a la DIAN) con el «Recibo hecho» ya marcado. */
export const RECEIPTS_DONE_WHERE =
  "(payment_mode = 'credito' AND receipt_confirmed_at IS NOT NULL AND status IN ('Accepted', 'Draft') AND (document_kind IS NULL OR document_kind = 'invoice'))";

/** Cuenta y suma de TODOS los recibos pendientes (no dependen del filtro ni de la búsqueda: alimentan el botón y la línea de suma). */
export const RECEIPTS_COUNTS_SQL =
  `(SELECT count(*) FROM invoices WHERE ${RECEIPTS_PENDING_WHERE}) AS receipts, ` +
  `(SELECT coalesce(sum(${PAID_AMOUNT_SQL}), 0) FROM invoices WHERE ${RECEIPTS_PENDING_WHERE}) AS receipts_total, `+
  `(SELECT count(*) FROM invoices WHERE ${RECEIPTS_DONE_WHERE}) AS receipts_done`;
