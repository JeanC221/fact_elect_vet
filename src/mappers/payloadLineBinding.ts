import { FALLBACK_PROVET_CODE, type ItemMapping } from "@/mappers/catalogMapping";
import type { PayloadItemCheck } from "@/mappers/payloadItemGuard";
import { invoiceRowItemCode } from "@/mappers/provetToQueue";
import { OnlyNonBillableItemsError, withoutOmittableLines } from "@/mappers/nonBillableItems";
import { roundTo, toCents } from "@/schemas/provet";
import type { ProvetInvoiceRowRaw } from "@/schemas/provetApi";

/**
 * Task 10.25 (§12.2-D) — ties every payload line to a row of the Provet
 * invoice. `checkPayloadItems` (10.12) proves each `(code, taxes)` pair is in
 * the saved mapping, not that the line bills the item Provet charged: a direct
 * POST could bill a taxed product under the code of a mapped exempt one and
 * the total would still agree.
 *
 * The server re-derives, per row and from the saved mapping, the line
 * `provetToSiigoInvoice` emits for it (`toSiigoLine`: quantity 1,
 * `taxed_price = round2(sum_total)`, or a gift when that is 0) and requires the
 * payload to carry exactly that multiset of lines. Order-independent: the
 * order of `/invoicerow/` is not documented as stable. The amount is part of
 * the signature, so moving value between a taxed and an exempt line with the
 * right codes is refused too. The description is not compared: the browser
 * builds it from the name and quantity, and it is neither amount nor tax.
 * Nor is a gift's `tax_base`: the mapper takes it from the Siigo catalog's
 * list price, which the server does not hold (§H 10.22) — a gift is only
 * tied to a Provet row of `sum_total` 0.
 *
 * It mirrors `toSiigoLine` + `provetToSiigoInvoice`; a contract test feeds
 * this function the browser mapper's own output, so a change there fails it.
 *
 * No rows: the browser bills one fallback line for Provet's total.
 *
 * V6.2 (D-5): a $0 row of a non-billable item (504) has no line, as in the browser; rows that are ALL such
 * items are refused, never bound to the fallback line. `sum_total` is read verbatim; a priced 504 is bound.
 */
type BoundLine = {
  code: string;
  description: string;
  quantity: number;
  taxes?: readonly { id: number }[];
  taxed_price?: number;
  price?: number;
};
type Row = Pick<ProvetInvoiceRowRaw, "item" | "url" | "name" | "sum_total">;

const MAX_LISTED = 5;
const NOTHING_SENT = "No se envió nada a Siigo.";

/** Sorted, NOT deduped: a repeated tax id is a different line. */
const taxKey = (ids: readonly number[]): string => [...ids].sort((a, b) => a - b).join(",");
const fmt = (n: number): string => n.toFixed(2);

/** What the mapper emits for a line amount: the gift form at exactly 0 (H-18), else `taxed_price`. */
function expectedAmount(amount: number): string {
  const rounded = roundTo(amount, 2);
  return rounded === 0 ? "regalo" : `c${toCents(rounded)}`;
}

/** Only a whole-cent `taxed_price` can equal the mapper's: the schema admits 6 decimals, and sub-cent drift would pass a rounded compare. */
function sentAmount(line: BoundLine): string {
  if (line.taxed_price !== undefined) {
    return roundTo(line.taxed_price, 2) === line.taxed_price ? `c${toCents(line.taxed_price)}` : `x${line.taxed_price}`;
  }
  return line.price === 0 ? "regalo" : `p${line.price ?? "?"}`;
}

const signature = (code: string, taxIds: readonly number[], quantity: number, amount: string): string =>
  [code, taxKey(taxIds), quantity, amount].join("|");

const listed = (labels: string[]): string =>
  labels.slice(0, MAX_LISTED).join("; ") + (labels.length > MAX_LISTED ? `; y ${labels.length - MAX_LISTED} más` : "");

/** The mapping entry a row bills under, or `null` when the snapshot cannot say (unmapped, pre-10.11 or unknown taxes). */
function boundProduct(entry: ItemMapping | undefined): { code: string; taxIds: number[] } | null {
  if (!entry || entry.siigoProductCode === undefined || entry.siigoTaxIds === undefined) return null;
  if (entry.siigoProductId === null) return null;
  return { code: entry.siigoProductCode, taxIds: entry.siigoTaxIds };
}

export function checkPayloadLinesAgainstRows(
  items: readonly BoundLine[],
  rows: readonly Row[],
  provetTotal: number,
  mapping: ItemMapping[],
): PayloadItemCheck {
  const byProvetCode = new Map(mapping.map((m) => [m.provetCode, m]));
  const kept = withoutOmittableLines(rows.map((r, i) => ({ code: invoiceRowItemCode(r, i), name: r.name, amount: r.sum_total })), (s) => s.amount);
  if (rows.length > 0 && kept.length === 0) return { ok: false, code: "item_taxes_mismatch", message: new OnlyNonBillableItemsError().message };
  const sources = rows.length > 0 ? kept : [{ code: FALLBACK_PROVET_CODE, name: "Línea de respaldo (consulta sin filas)", amount: provetTotal }];

  const expected = new Map<string, { count: number; label: string }>();
  const unmapped: string[] = [];
  for (const s of sources) {
    const product = boundProduct(byProvetCode.get(s.code));
    if (!product) {
      unmapped.push(`«${s.name}» (ítem de Provet ${s.code})`);
      continue;
    }
    const key = signature(product.code, product.taxIds, 1, expectedAmount(s.amount));
    const label = `«${s.name}» → código ${product.code}, impuestos [${taxKey(product.taxIds) || "ninguno"}], valor ${fmt(s.amount)}`;
    const prev = expected.get(key);
    expected.set(key, { count: (prev?.count ?? 0) + 1, label: prev?.label ?? label });
  }
  if (unmapped.length > 0) {
    return {
      ok: false,
      code: "unmapped_item",
      message:
        `Filas de la factura de Provet sin un producto de Siigo con código e impuestos en el mapeo guardado: ${listed(unmapped)}. ` +
        `Un administrador debe mapear el ítem en Ajustes → Mapeo de catálogos («Sincronizar» y «Guardar»). ${NOTHING_SENT}`,
    };
  }

  const extra: string[] = [];
  for (const line of items) {
    const key = signature(line.code, (line.taxes ?? []).map((t) => t.id), line.quantity, sentAmount(line));
    const slot = expected.get(key);
    if (slot && slot.count > 0) slot.count -= 1;
    else extra.push(`«${line.description}» (código ${line.code})`);
  }
  const missing = [...expected.values()].flatMap((slot) => Array<string>(slot.count).fill(slot.label));
  if (extra.length === 0 && missing.length === 0) return { ok: true };
  return {
    ok: false,
    code: "item_taxes_mismatch",
    message:
      "Las líneas del documento no corresponden, una a una, a las filas de la factura de Provet según el mapeo guardado" +
      (extra.length > 0 ? `. Sin fila de Provet que las respalde: ${listed(extra)}` : "") +
      (missing.length > 0 ? `. Filas de Provet sin su línea: ${listed(missing)}` : "") +
      `. Recargue la consulta; si el mapeo cambió, sincronice y guarde en Ajustes. ${NOTHING_SENT}`,
  };
}
