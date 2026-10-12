import { roundTo } from "@/schemas/provet";

export interface SiigoLineTotal {
  base: number;
  iva: number;
  total: number;
}

/**
 * Siigo's documented per-line total (`API_SIIGO_REFERENCIA_COMPLETA.md` §3.1,
 * "Regla de cuadre"): every step rounds to 2 decimals.
 *
 *   base  = round2(quantity × unitNet − discount)
 *   iva   = round2(base × ratePercent / 100)
 *   total = round2(base + iva)
 *
 * `unitNet` is the pre-tax unit price (`items.price`); `ratePercent` is the
 * tax percentage (19, not 0.19). Reference and tests only — the emission path
 * does not call this (T10 / audit 10.15); whether Siigo really follows it is
 * what the sandbox probe (10.16) measures.
 */
export function siigoLineTotal(
  quantity: number,
  unitNet: number,
  discount: number,
  ratePercent: number,
): SiigoLineTotal {
  const base = roundTo(quantity * unitNet - discount, 2);
  const iva = roundTo((base * ratePercent) / 100, 2);
  return { base, iva, total: roundTo(base + iva, 2) };
}
