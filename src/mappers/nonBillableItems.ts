/**
 * V6.1 (docs/PLAN_VENTAS_MOSTRADOR.md, H-11, D-5) — items Provet prices at $0 that are never invoiced.
 *
 * «CONTROL Y CORTE DE PUNTOS» is Provet item `504`: its `sum_total` was 0 in every measured row
 * (3 invoices with only it, total $0; 1 mixed). Provet has no native «non-billable» flag, so the list lives here.
 *
 * D-5: a line is omittable only when the item is listed AND its `sum_total` is exactly 0. If Provet ever
 * prices it, the line is invoiced as any other and the drawer warns (V6.3). `sum_total` is read verbatim,
 * never recalculated: an absent or non-finite value is NOT 0, so the line stays (fail loudly, no silent drop).
 *
 * Pure: no I/O. The caller (V6.2, `provetToSiigo`) decides what to do with the answer; the queue's «Sin cobro»
 * rule (`queueFilters.ts`) is unchanged.
 */
export const NON_BILLABLE_ITEM_CODES: readonly string[] = ["504"];

/** Exact string match on the mapping key (the Provet item id, `invoiceRowItemCode`). */
export function isNonBillableItem(code: string): boolean {
  return NON_BILLABLE_ITEM_CODES.includes(code);
}

/** D-5: listed item AND `sum_total === 0` (a real number; `-0` counts as 0). Anything else stays on the invoice. */
export function isOmittableNonBillableLine(line: { code: string; sum_total?: number | null }): boolean {
  return isNonBillableItem(line.code) && typeof line.sum_total === "number" && line.sum_total === 0;
}

/**
 * V6.2 — the lines that go to Siigo: every line except the D-5 omittable ones, in order. `amountOf` reads the
 * line's verbatim amount (default `sum_total`); the browser mapper passes its own unit × quantity form.
 */
export function withoutOmittableLines<T extends { code: string }>(
  lines: readonly T[],
  amountOf: (line: T) => number | null | undefined = (l) => (l as { sum_total?: number | null }).sum_total,
): T[] {
  return lines.filter((l) => !isOmittableNonBillableLine({ code: l.code, sum_total: amountOf(l) }));
}

/** V6.2 — every line is an omittable $0 item: there is nothing to invoice, and the fallback line must never stand in. */
export class OnlyNonBillableItemsError extends Error {
  constructor() {
    super(
      "Esta factura de Provet solo trae ítems que no se facturan (Control y corte de puntos, $0): no hay nada que " +
        "emitir en Siigo. Si debía cobrarse algo, agréguelo en Provet. No se envió nada a Siigo.",
    );
    this.name = "OnlyNonBillableItemsError";
  }
}
