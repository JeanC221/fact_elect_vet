import { isExternallyInvoiced } from "./externalMatchView";
import type { ConsultationQueueRow } from "./consultationQueue";
import { isZeroTotalClosed } from "./queueZeroTotal";

/** C-UX.3: «Por facturar» (Provet Finalizada) is the default; «En curso» are the not-yet-finalized sales; «Todas» hides nothing. O3: «Sin cobro» = finalizadas con total $ 0. */
export type QueueFilter = "closed" | "pending" | "zero" | "unmapped" | "siigo" | "outside" | "discarded" | "all";
export const QUEUE_FILTER_OPTIONS: ReadonlyArray<{ id: QueueFilter; label: string }> = [
  { id: "closed", label: "Listas por facturar" },
  { id: "pending", label: "Sin finalizar en Provet" },
  { id: "zero", label: "Sin cobro" },
  { id: "unmapped", label: "Falta mapear" },
  { id: "siigo", label: "Ya facturadas en Siigo" },
  { id: "outside", label: "Anterior al inicio de la app" },
  { id: "discarded", label: "Descartadas" },
  { id: "all", label: "Todas" },
];

/** F.4 (§19.2-A): finalizada en Provet antes de la fecha de inicio de la app (o sin fecha de finalización): no se factura aquí. */
export function isOutsideCutoff(row: ConsultationQueueRow): boolean {
  return row.queueState?.state === "FUERA_DE_CORTE";
}

/** The row has its own buttons (Facturar / Revisar y facturar). Without them (outside the cutoff, already invoiced by hand in Siigo, or dismissed with «Ya está en Siigo», V3.4) the row gets the read-only eye instead. */
export function rowHasActions(row: ConsultationQueueRow): boolean {
  return !isOutsideCutoff(row) && !isExternallyInvoiced(row) && !isDiscarded(row);
}

/** V3.4/V5.1: dismissed with «Ya está en Siigo». Its own view («Otras» ▸ Descartadas); out of every other one except «Todas». */
export function isDiscarded(row: ConsultationQueueRow): boolean {
  return row.queueState?.state === "DESCARTADA";
}

/** Hand-made in Siigo Nube (F.7 `one`): out of «Por facturar», listed here so reception can see why a sale has no button. */
function isInSiigoFilter(row: ConsultationQueueRow): boolean {
  return !isOutsideCutoff(row) && !isDiscarded(row) && row.provetStatus === "closed" && isExternallyInvoiced(row);
}

/** O3: «Sin cobro» solo si además está dentro del corte y no se hizo a mano en Siigo (esas ya tienen su filtro). */
function isInZeroFilter(row: ConsultationQueueRow): boolean {
  return isZeroTotalClosed(row) && !isOutsideCutoff(row) && !isDiscarded(row) && !isExternallyInvoiced(row);
}

export const NO_UNMAPPED: ReadonlyMap<string, number> = new Map();

/** «Por facturar» no cuenta las filas fuera del corte; «Todas» no oculta nada. */
export function filterByQueueFilter(rows: ConsultationQueueRow[], filter: QueueFilter, unmapped: ReadonlyMap<string, number> = NO_UNMAPPED): ConsultationQueueRow[] {
  switch (filter) {
    case "unmapped": return rows.filter((r) => isUnmappedBillable(r, unmapped));
    case "all": return rows;
    case "siigo": return rows.filter(isInSiigoFilter);
    case "outside": return rows.filter(isOutsideCutoff);
    case "discarded": return rows.filter(isDiscarded);
    case "zero": return rows.filter(isInZeroFilter);
    case "closed": return rows.filter((r) => r.provetStatus === "closed" && !isOutsideCutoff(r) && !isDiscarded(r) && !isExternallyInvoiced(r) && !isInZeroFilter(r));
    case "pending": return rows.filter((r) => r.provetStatus === "pending" && !isDiscarded(r));
  }
}

/** Closed in Provet, inside the cutoff, not hand-made in Siigo, and with lines Siigo has no product for. Still counted in «Por facturar». */
export function isUnmappedBillable(row: ConsultationQueueRow, unmapped: ReadonlyMap<string, number>): boolean {
  return unmapped.has(row.id) && row.provetStatus === "closed" && !isOutsideCutoff(row) && !isDiscarded(row) && !isExternallyInvoiced(row);
}

/** Counts over ALL rows (not the search), so every segment shows how many rows it holds and none disappears silently. */
export function countByQueueFilter(rows: ConsultationQueueRow[], unmapped: ReadonlyMap<string, number> = NO_UNMAPPED): Record<QueueFilter, number> {
  let closed = 0;
  let zero = 0;
  let unmappedCount = 0;
  let pending = 0;
  let outside = 0;
  let siigo = 0;
  let discarded = 0;
  for (const r of rows) {
    if (isUnmappedBillable(r, unmapped)) unmappedCount++;
    if (isOutsideCutoff(r)) outside++;
    else if (isDiscarded(r)) discarded++;
    else if (r.provetStatus === "closed") { if (isExternallyInvoiced(r)) siigo++; else if (isInZeroFilter(r)) zero++; else closed++; }
    else if (r.provetStatus === "pending") pending++;
  }
  return { closed, pending, zero, unmapped: unmappedCount, siigo, outside, discarded, all: rows.length };
}
