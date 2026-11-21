import type { ConsultationQueueRow } from "./consultationQueue";
import { withoutOmittableLines } from "./nonBillableItems";

/**
 * Plan O · O3 — «Sin cobro»: finalizada en Provet con total $ 0 (p. ej. un control de cortesía).
 * La regla de emisión (D24) ya la bloquea; esto solo la saca de «Listas por facturar».
 * Una nota crédito o una reversión (`fullyReversed`) siguen donde estaban: no son «sin cobro»,
 * son consultas con historia. Un total negativo tampoco: nunca se esconde.
 * V6.2 (D-5): también si TODAS sus líneas son ítems no facturables en $0 (504), aunque la cabecera no sea 0
 * (defensa, hoy 0 casos; nunca con cabecera negativa). Esa cabecera hace que la cola la lea como `fullyReversed`, pero sin una línea con precio no
 * hubo nada que revertir: va a «Sin cobro» igual. La emisión la rechaza por nombre (`OnlyNonBillableItemsError`).
 */
export function isZeroTotalClosed(row: Pick<ConsultationQueueRow, "provetStatus" | "total" | "hasCreditNote" | "fullyReversed"> & { items?: ConsultationQueueRow["items"] }): boolean {
  const onlyNonBillable = row.total >= 0 && (row.items?.length ?? 0) > 0 && withoutOmittableLines(row.items ?? [], (i) => i.lineTotal).length === 0;
  return row.provetStatus === "closed" && !row.hasCreditNote && (onlyNonBillable || (row.total === 0 && !row.fullyReversed));
}
