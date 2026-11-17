import type { ConsultationQueueRow } from "./consultationQueue";

/**
 * Plan O · O3 — «Sin cobro»: finalizada en Provet con total $ 0 (p. ej. un control de cortesía).
 * La regla de emisión (D24) ya la bloquea; esto solo la saca de «Listas para facturar».
 * Una nota crédito o una reversión (`fullyReversed`) siguen donde estaban: no son «sin cobro»,
 * son consultas con historia. Un total negativo tampoco: nunca se esconde.
 */
export function isZeroTotalClosed(row: Pick<ConsultationQueueRow, "provetStatus" | "total" | "hasCreditNote" | "fullyReversed">): boolean {
  return row.provetStatus === "closed" && row.total === 0 && !row.hasCreditNote && !row.fullyReversed;
}
