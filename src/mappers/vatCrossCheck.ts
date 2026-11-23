import { toCents } from "@/schemas/provet";

/**
 * Post-emission cross-check of the VAT (non-blocking). The app bills Provet's
 * VAT-inclusive `sum_total` as `taxed_price`, so the invoice TOTAL always equals
 * Provet's; the VAT itself is decided by Siigo from the mapped product's tax
 * (`provetToSiigo.ts`). If Provet charged 19% on a line whose Siigo product is
 * mapped as excluded, the total agrees and the DIAN gets a different VAT. This
 * compares Σ Provet `invoicerow.sum_vat` with Σ Siigo `items[].taxes[].value`
 * (the POST response, `API_SIIGO_REFERENCIA_COMPLETA.md §3.1`).
 *
 * Pure. Never throws and never invents a side: a missing or non-numeric figure
 * is `unverified` with its reason, not 0.
 */
export type VatCheck =
  | { status: "match" | "mismatch"; provetCents: number; siigoCents: number }
  | { status: "unverified"; reason: "no_provet_rows" | "provet_vat_missing" | "siigo_taxes_missing" };

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Siigo's VAT in cents, or `null` when the response does not carry every line's `taxes` array of numbers. */
function siigoVatCents(response: unknown): { cents: number; lines: number } | null {
  const items = (response as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || items.length === 0) return null;
  let cents = 0;
  for (const item of items) {
    const taxes = (item as { taxes?: unknown } | null)?.taxes;
    if (!Array.isArray(taxes)) return null;
    for (const t of taxes) {
      const value = (t as { value?: unknown } | null)?.value;
      if (!num(value)) return null;
      cents += toCents(value);
    }
  }
  return { cents, lines: items.length };
}

/**
 * `rows`: the Provet invoice rows billed. `siigoResponse`: the POST /v1/invoices body.
 * Tolerance: one cent per line — each system rounds the line on its own.
 */
export function crossCheckVat(rows: readonly { sum_vat: number | null }[], siigoResponse: unknown): VatCheck {
  if (rows.length === 0) return { status: "unverified", reason: "no_provet_rows" };
  let provetCents = 0;
  for (const r of rows) {
    if (!num(r.sum_vat)) return { status: "unverified", reason: "provet_vat_missing" };
    provetCents += toCents(r.sum_vat);
  }
  const siigo = siigoVatCents(siigoResponse);
  if (!siigo) return { status: "unverified", reason: "siigo_taxes_missing" };
  const tolerance = Math.max(rows.length, siigo.lines);
  const status = Math.abs(provetCents - siigo.cents) <= tolerance ? "match" : "mismatch";
  return { status, provetCents, siigoCents: siigo.cents };
}
