import { creditNoteOriginView } from "@/mappers/creditNoteOriginView";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { originDateLabel } from "@/mappers/creditNoteQueueSummary";

/** V8.6 — factura original de una devolución: su número y debajo el tipo («Consulta» / «Venta de mostrador») y la fecha de la factura (#5); más el número del documento en Siigo. */
export function CreditNoteOriginCell({ item, siigoNumber }: { item: CreditNoteQueueItem; siigoNumber?: string }) {
  const v = creditNoteOriginView(item);
  const date = originDateLabel(item.originalDate);
  return (
    <>
      {v.number}
      {siigoNumber && <> · {siigoNumber}</>}
      {(v.kind || date) && <span className="mt-0.5 block text-xs font-normal text-muted">{[v.kind, date].filter(Boolean).join(" · ")}</span>}
    </>
  );
}
