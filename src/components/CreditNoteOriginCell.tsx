import { creditNoteOriginView } from "@/mappers/creditNoteOriginView";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";

/** V8.6 — factura original de una devolución: su número y debajo el tipo («Consulta» / «Venta de mostrador»); más el número del documento en Siigo. */
export function CreditNoteOriginCell({ item, siigoNumber }: { item: CreditNoteQueueItem; siigoNumber?: string }) {
  const v = creditNoteOriginView(item);
  return (
    <>
      {v.number}
      {siigoNumber && <> · {siigoNumber}</>}
      {v.kind && <span className="mt-0.5 block text-xs font-normal text-muted">{v.kind}</span>}
    </>
  );
}
