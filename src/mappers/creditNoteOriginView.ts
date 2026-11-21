import { documentNumberLabel } from "@/mappers/documentNumberView";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";

/**
 * Plan V, V8.6 — how the credit-note queue and the partial-credit-note drawer name the original invoice: its
 * Provet number (D-1) with the kind under it («Consulta» / «Venta de mostrador»). A counter sale has no consultation
 * (`consultationId` null), so «consulta #…» never applies to it. A row without a key (written before V8.3) keeps the
 * legacy «consulta #id». Pure; the kind comes from the resolved original (`originKind`), never guessed from the number.
 */
export type OriginKindLabel = "Consulta" | "Venta de mostrador";

export interface CreditNoteOriginView {
  /** Column text: the invoice number, «#id» for a legacy consultation row, «—» when the original is unresolved. */
  number: string;
  kind: OriginKindLabel | null;
  /** Phrase for messages and titles: «factura 11260004512» / «consulta #4731» / «su factura original». */
  text: string;
}

export function creditNoteOriginView(item: Pick<CreditNoteQueueItem, "documentKey" | "consultationId" | "originKind">): CreditNoteOriginView {
  const kind: OriginKindLabel | null = item.originKind === "counter_sale" ? "Venta de mostrador" : item.originKind === "consultation" || item.consultationId !== null ? "Consulta" : null;
  if (item.documentKey !== null) return { number: documentNumberLabel(item.documentKey), kind, text: `factura ${item.documentKey}` };
  if (item.consultationId !== null) return { number: `#${item.consultationId}`, kind, text: `consulta #${item.consultationId}` };
  return { number: "—", kind, text: "su factura original" };
}
