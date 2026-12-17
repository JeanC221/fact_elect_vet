/**
 * Thrown by `provetToSiigoInvoice` for a Provet row with a negative amount on
 * an ordinary invoice. C-2 keeps negative rows on purpose (dropping them would
 * over-invoice), but Siigo takes no negative line on a sales invoice: the
 * payload schema's `taxed_price` is `.positive()` (§3.1, `invalid_amount`:
 * "un número positivo"), and production refused exactly this as an opaque
 * `invalid_payload` 400 (2026-12-14, `payload.items.0.taxed_price: Too small`).
 *
 * Evidence gate: (1) documented — Siigo amounts are positive; (2) no native
 * field turns a separate negative row into a discount on another line without
 * choosing which line, and with it which IVA, so none is picked here; (3) seen
 * in the clinic's data; (4) blast radius none — the route already refused
 * these documents. This only names the line, in the browser, before any send.
 */
export class NegativeLineError extends Error {
  readonly itemName: string;
  constructor(itemName: string) {
    super(
      `La línea "${itemName}" viene de Provet con importe negativo, y Siigo no acepta líneas negativas en una factura. ` +
        `No se envió nada. Revise la consulta en Provet o facture esta venta en Siigo Nube.`,
    );
    this.name = "NegativeLineError";
    this.itemName = itemName;
  }
}
