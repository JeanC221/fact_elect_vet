import type { CatalogMapping } from "@/mappers/catalogMapping";

/**
 * Rol `mapper` — lo único que puede cambiar del mapeo son los ítems. El resto (comprobantes, vendedor, formas de
 * pago, modo contado/crédito, «Facturar directo», ciudad y responsabilidad por defecto) decide a qué cuenta y con
 * qué datos se emite ante la DIAN: es de administración. Puro: compara lo que el cuerpo escribiría con lo guardado.
 *
 * Se compara lo que el `UPDATE` de `PUT /api/catalog-mapping` ESCRIBIRÍA, no lo que el cuerpo trae: ciudad y
 * responsabilidad ausentes se escriben como NULL (cambio); modo, forma de pago a crédito y «Facturar directo»
 * ausentes conservan lo guardado (no cambio).
 */

const stable = (value: unknown): string =>
  JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );

const paymentsKey = (payments: CatalogMapping["payments"]): string =>
  stable([...payments].sort((a, b) => a.provetMethod.localeCompare(b.provetMethod)));

/** Fields outside `items` the body would change, by their Spanish name, in a fixed order. Empty = in scope. */
export function mappingChangesOutsideItems(next: CatalogMapping, saved: CatalogMapping): string[] {
  const changed: string[] = [];
  if (paymentsKey(next.payments) !== paymentsKey(saved.payments)) changed.push("formas de pago");
  if (next.documentTypeId !== saved.documentTypeId) changed.push("comprobante de factura");
  if (next.creditNoteDocumentTypeId !== saved.creditNoteDocumentTypeId) changed.push("comprobante de nota crédito");
  if (next.sellerId !== saved.sellerId) changed.push("vendedor");
  if ((next.defaultCity ?? null) !== (saved.defaultCity ?? null)) changed.push("ciudad por defecto");
  if ((next.defaultFiscalResponsibility ?? null) !== (saved.defaultFiscalResponsibility ?? null)) changed.push("responsabilidad fiscal del cliente nuevo");
  const nextMode = next.invoicePaymentMode ?? saved.invoicePaymentMode;
  if (nextMode !== saved.invoicePaymentMode) changed.push("modo contado/crédito");
  // The UPDATE writes the id only when the body says `credito`; then it is compared to the saved one.
  else if (next.invoicePaymentMode === "credito" && (next.creditPaymentTypeId ?? null) !== (saved.creditPaymentTypeId ?? null)) {
    changed.push("forma de pago a crédito");
  }
  if (next.directEmissionEnabled !== undefined && next.directEmissionEnabled !== (saved.directEmissionEnabled ?? false)) {
    changed.push("«Facturar directo»");
  }
  return changed;
}

/**
 * What the `mapper` screen saves: its own `items` and `version` over everything else exactly as the server last
 * confirmed it. The screen reconciles payments, seller and the like against the local catalog and could send them
 * changed without the person touching them; this keeps the save inside the role's scope by construction.
 */
export function withServerScope<T extends CatalogMapping>(next: T, server: CatalogMapping): T {
  const { items, version, updatedAt } = next;
  const { items: _i, version: _v, updatedAt: _u, ...fromServer } = server;
  return { items, version, updatedAt, ...fromServer } as T;
}

export function mapperScopeMessage(changed: string[]): string {
  return `Su cuenta solo puede cambiar los ítems del catálogo. Se intentó cambiar: ${changed.join(", ")}. No se guardó nada.`;
}
