import type { Consultation, Client, Patient } from "@/schemas/provet";
import { formatColombiaDate, roundTo } from "@/schemas/provet";
import { customerHasContact, mailSendFor, type SiigoInvoicePayload, type SiigoProduct, type SiigoPaymentType } from "@/schemas/siigo";
import { resolvePaymentTypeId, type CatalogMapping } from "@/mappers/catalogMapping";
import { stampSendFor, type EnvironmentMode } from "@/mappers/credentials";
import { buildSiigoCustomer } from "@/mappers/customerNormalizer";

/** Round strictly to 2 decimals (DIAN cent precision). N24 — wrapper over the shared primitive in `schemas/provet.ts` (was its own local trick, now also behind `toCents`). */
const round2 = (n: number): number => roundTo(n, 2);

/**
 * Today's date as YYYY-MM-DD in Colombia time (UTC-5, no DST year-round).
 * `Date#toISOString()` returns UTC, which is already the next calendar day
 * in Colombia for roughly 7pm–midnight COT — DIAN invoice dates would then
 * silently record the wrong day for any consultation billed that evening.
 */
export function todayInColombia(): string {
  return formatColombiaDate(new Date());
}

/** Dynamic emission context supplied by the caller (Settings UI state). */
export interface ProvetToSiigoOptions {
  /** User-editable catalog mapping — governs payments and product codes. */
  mapping: CatalogMapping;
  /** Active Siigo product catalog (source of product codes). */
  siigoProducts: SiigoProduct[];
  /**
   * Active Siigo payment-type catalog — H-6. Used only to check the mapped
   * payment type's `due_date` flag before emission; optional and defaults to
   * empty so existing callers/tests that don't exercise this guard are
   * unaffected (the guard simply can't fire without the catalog, matching
   * today's behavior).
   */
  siigoPaymentTypes?: SiigoPaymentType[];
  /** Environment mode — gates DIAN stamping via stampSendFor. */
  mode: EnvironmentMode;
  /** Active Siigo invoice document type id — required, throws MissingEmissionSettingError if not configured in Ajustes. */
  documentTypeId?: number;
  /** Active Siigo seller id — required, throws MissingEmissionSettingError if not configured in Ajustes. */
  sellerId?: number;
  fallbackItemCode?: string;
}

/** Thrown when the account's Siigo document type or seller has not been configured in Ajustes → Mapeo. Never silently falls back to another account's id. */
export class MissingEmissionSettingError extends Error {
  readonly setting: "documentTypeId" | "sellerId" | "creditPaymentTypeId";
  constructor(setting: "documentTypeId" | "sellerId" | "creditPaymentTypeId") {
    const label =
      setting === "documentTypeId" ? "el tipo de comprobante (Factura de Venta)"
      : setting === "sellerId" ? "el vendedor"
      : "la forma de pago de crédito";
    super(`Falta configurar ${label} de Siigo. Vaya a Ajustes → Mapeo de Catálogo y sincronice/seleccione el valor antes de emitir.`);
    this.name = "MissingEmissionSettingError";
    this.setting = setting;
  }
}

/**
 * Thrown when a consultation carries no billable line and no honest substitute
 * exists. Emission stops here rather than inventing content for a document
 * that is legally binding once the DIAN stamps it.
 *
 * The two cases this replaces both fabricated data silently:
 *   - `code: fallbackItemCode ?? "FALLBACK-CVG-01"` — a placeholder code that
 *     does not exist in the clinic's Siigo catalogue.
 *   - `unit_price: Math.max(consultation.total || 1, 1)` — a one-peso invoice
 *     conjured out of a zero total.
 *
 * Measured against the live Provet tenant: 5 of 39 consultations have no
 * invoice line at all, so this is a real path, not a theoretical one.
 */
export class EmptyConsultationError extends Error {
  readonly reason: "no_fallback_configured" | "no_amount";
  constructor(reason: "no_fallback_configured" | "no_amount") {
    super(
      reason === "no_fallback_configured"
        ? "Esta consulta no tiene ítems facturables en Provet y no hay un código de producto de respaldo configurado. " +
          "Registre los ítems en Provet, o configure el código de respaldo en Ajustes → Mapeo de Catálogo."
        : "Esta consulta no tiene ítems facturables en Provet y su total es $0. " +
          "No se puede emitir una factura sin monto: registre los ítems o el valor de la consulta en Provet.",
    );
    this.name = "EmptyConsultationError";
    this.reason = reason;
  }
}

/**
 * H-6 — thrown when the mapped Siigo payment type manages a due date
 * (`due_date: true` in the catalog). Siigo's contract requires
 * `payments[].due_date` in that case and rejects the document with
 * `parameter_required` otherwise; this integration has no source for a due
 * date (Provet consultations carry none), so emission stops here rather than
 * either inventing a date or letting the client burn an Idempotency-Key on a
 * guaranteed Siigo rejection. Verified: `due_date` appears nowhere else in
 * `src/` — it was read from the catalog and discarded (N4/H-6).
 */
export class PaymentTypeRequiresDueDateError extends Error {
  readonly siigoPaymentTypeId: number;
  constructor(siigoPaymentTypeId: number) {
    super(
      `El medio de pago mapeado (Siigo #${siigoPaymentTypeId}) maneja fecha de vencimiento (crédito/financiación), que esta integración no soporta todavía. Mapee la consulta a un medio de pago sin vencimiento (efectivo, tarjeta) o facture manualmente en Siigo.`,
    );
    this.name = "PaymentTypeRequiresDueDateError";
    this.siigoPaymentTypeId = siigoPaymentTypeId;
  }
}

/**
 * C-2 — thrown when a line of this consultation carries a `sum_total` that is
 * not a finite number. Corrupt input, and the one thing that must never happen
 * to it is a silent `continue`: the amount would vanish from the invoice and
 * the remaining lines would reconcile with the header, leaving nothing for any
 * guard to catch.
 *
 * The detection lives in `provetToQueue.ts`, which KEEPS the value instead of
 * dropping it; this is the second layer, at the payload boundary. Splitting it
 * that way is deliberate: `buildQueueFromProvet` must not throw, or one bad row
 * blanks the queue for every consultation (C-11, `docs/PROJECT_STATE.md ->
 * Resolved sesion 2`, layer 1).
 *
 * Only `Infinity` gets this far. `NaN` and non-numeric strings are rejected by
 * `provetInvoiceRowRawSchema`, and since the rows are parsed with a single
 * `safeParse` over the whole page, one of those already fails the entire fetch
 * with `ProvetApiError("parse_failed")`.
 */
export class CorruptInvoiceRowError extends Error {
  readonly itemName: string;
  readonly lineTotal: number;
  constructor(itemName: string, lineTotal: number) {
    super(
      `La línea "${itemName}" de esta consulta llega desde Provet con un importe que no es un número ` +
        `(${String(lineTotal)}). No se emite: el dato está corrupto en origen y facturar sin él dejaría ` +
        `la factura incompleta en silencio. Revise esa línea en Provet Cloud antes de continuar.`,
    );
    this.name = "CorruptInvoiceRowError";
    this.itemName = itemName;
    this.lineTotal = lineTotal;
  }
}

/**
 * C-11 — thrown when Provet's own two accounts of the same consultation
 * disagree: the invoice header (`total_with_vat`) against the invoice rows
 * (`sum_total`). One of the two is wrong and nothing in this codebase can tell
 * which, so neither may be stamped: whichever we picked, we would be picking
 * blind on a document that is legally binding once the DIAN accepts it.
 *
 * Measured on the live tenant 2026-09-11: 7 of 52 invoices disagree today, all
 * of them for the same reason (C-2, the `sum_total <= 0` filter). Invoice 12 is
 * the one that matters — a positive, non-credit-note document where the code
 * would bill 187.50 against a header of 158.28.
 */
export class TotalMismatchError extends Error {
  readonly expectedTotal: number;
  readonly itemsTotal: number;
  readonly deltaCents: number;
  constructor(m: { expectedTotal: number; itemsTotal: number; deltaCents: number }) {
    const fmt = (n: number) => n.toFixed(2);
    super(
      `El total de Provet para esta consulta (${fmt(m.expectedTotal)}) no coincide con la suma de sus líneas ` +
        `(${fmt(m.itemsTotal)}); diferencia de ${fmt(m.deltaCents / 100)}. No se emite: uno de los dos importes es ` +
        `incorrecto y no hay forma de saber cuál. Revise la factura en Provet Cloud antes de continuar.`,
    );
    this.name = "TotalMismatchError";
    this.expectedTotal = m.expectedTotal;
    this.itemsTotal = m.itemsTotal;
    this.deltaCents = m.deltaCents;
  }
}

/**
 * C-16 — thrown for a consultation that was billed and then reversed in
 * full: an invoice and a credit note that cancel each other to the cent.
 * `detectFullReversal` (in `consultationQueue.ts`) is what tells this apart
 * from `TotalMismatchError` — Σ items == 0 while Provet's header keeps the
 * original, pre-reversal amount. Both numbers are correct here; there is
 * simply nothing left to invoice, which is a different situation from "one
 * of the two is wrong and we cannot tell which."
 *
 * `TotalMismatchError`'s message ("uno de los dos importes es incorrecto")
 * would be false in this case, so this gets its own name and its own
 * message rather than reusing that guard's output — see `docs/PROJECT_STATE.md`,
 * hallazgo C-16.
 */
export class ReversedConsultationError extends Error {
  readonly expectedTotal: number;
  constructor(expectedTotal: number) {
    super(
      `Esta consulta fue facturada por ${expectedTotal.toFixed(2)} y luego revertida por completo con una nota ` +
        `crédito por el mismo importe: las líneas que quedan suman $0.00. No hay factura que emitir ni descuadre que ` +
        `revisar — ambos importes de Provet son correctos.`,
    );
    this.name = "ReversedConsultationError";
    this.expectedTotal = expectedTotal;
  }
}

/**
 * C-18 — thrown when a real Provet credit note (`credit_note: true`) exists
 * for this consultation. Replaces the FALSE `TotalMismatchError` these
 * consultations used to get: before C-18, `items` mixed the ordinary
 * invoice's rows with the credit note's rows, so `items` disagreed with
 * `total` (which was always ordinaria-only) and `TotalMismatchError` fired
 * with "uno de los dos importes es incorrecto" — a lie, since both amounts
 * were correct, they just belonged to two different documents.
 *
 * After the fix, `items` are the ordinary invoice's rows ONLY, so they agree
 * with `total` exactly (measured 52/52: Σ(rows of an invoice) ==
 * total_with_vat) — but agreeing is not the same as safe to bill: Provet
 * already refunded part of this consultation, and emitting the ordinary
 * invoice at its gross amount would silently ignore that.
 *
 * Same bypass as before, unchanged on purpose: the `netConfirmed` checkbox
 * still sets `enforceTotalMatch: false`, which still skips this guard exactly
 * as it already skipped `TotalMismatchError` — whether that bypass should
 * still apply to this class is C-18 point (c), pending Jean's explicit
 * sign-off (`prompt_sesion_12.md`).
 */
export class ConsultationHasCreditNoteError extends Error {
  readonly consultationId: string;
  constructor(consultationId: string) {
    super(
      `La consulta #${consultationId} tiene una nota crédito real de Provet asociada. No se emite la factura ` +
        `ordinaria sin revisión: aunque sus líneas y su cabecera ahora coinciden, Provet ya devolvió parte de esta ` +
        `consulta. Revise la nota crédito en Provet Cloud y confirme el neto abajo antes de continuar.`,
    );
    this.name = "ConsultationHasCreditNoteError";
    this.consultationId = consultationId;
  }
}

/** Why a line has no Siigo product to bill it under. */
export type UnmappedItemReason = "no_mapping" | "product_not_in_catalog" | "fallback_not_in_catalog";

/** One line that cannot be billed: Provet name and code, and why. */
export interface UnmappedItem {
  name: string;
  code: string;
  reason: UnmappedItemReason;
}

/**
 * T10 (10.10, §12.2-D.1) — thrown when a line has no Siigo product to bill it
 * under. Replaces `code: product?.code ?? item.code`: an unmapped line went to
 * Siigo with Provet's own code and no `taxes`, and if that code happened to
 * exist in Siigo the invoice was accepted with zero IVA (Siigo applies no tax
 * on its own, `docs/apis/EVIDENCIA_APIS.md §1.7`). Three cases, all fail-closed:
 *   - `no_mapping`: the Provet code has no Siigo product in Ajustes → Mapeo.
 *   - `product_not_in_catalog`: the mapped product is not in the loaded Siigo
 *     catalog (deleted, inactive, or the catalog was never synced here).
 *   - `fallback_not_in_catalog`: the configured fallback code does not match
 *     exactly one product of the catalog.
 * This is the browser layer (UX); the server guard is 10.12.
 */
export class UnmappedItemError extends Error {
  readonly items: readonly UnmappedItem[];
  constructor(items: readonly UnmappedItem[]) {
    super(
      `No se emite: ${items.length === 1 ? "este ítem no tiene" : "estos ítems no tienen"} un producto de Siigo ` +
        `válido: ${items.map((i) => `"${i.name}" (${unmappedItemDetail(i)})`).join(", ")}. Sin ese producto la factura ` +
        `saldría sin IVA o con un código que Siigo no reconoce. Mapee cada ítem y sincronice el catálogo de Siigo en ` +
        `Ajustes → Mapeo de Catálogo antes de emitir.`,
    );
    this.name = "UnmappedItemError";
    this.items = items;
  }
}

/** Short Spanish reason for one unmapped line, shared by the error and the drawer. */
export function unmappedItemDetail(item: UnmappedItem): string {
  switch (item.reason) {
    case "no_mapping": return `código ${item.code} sin mapear`;
    case "product_not_in_catalog": return `código ${item.code}: el producto mapeado no está en el catálogo de Siigo`;
    case "fallback_not_in_catalog": return `código de respaldo ${item.code} no está en el catálogo de Siigo`;
  }
}

/** Name of the synthetic line billed when a consultation has no items. */
const FALLBACK_ITEM_NAME = "Consulta Veterinaria General";

type ProductOptions = Pick<ProvetToSiigoOptions, "mapping" | "siigoProducts" | "fallbackItemCode">;

/**
 * Each line paired with its Siigo product, or the lines that have none.
 * Ordinary lines go through the mapping (Provet code → product id) and the id
 * must be in the loaded catalog. The fallback line has no Provet code: its
 * configured code is a Siigo code and must match exactly one catalog product
 * (a duplicated code is as unknown as an absent one).
 */
function resolveLineProducts<T extends { code: string; name: string }>(
  items: readonly T[],
  { mapping, siigoProducts }: ProductOptions,
  isFallback: boolean,
): { lines: { item: T; product: SiigoProduct }[]; unmapped: UnmappedItem[] } {
  const lines: { item: T; product: SiigoProduct }[] = [];
  const unmapped: UnmappedItem[] = [];
  const productIdByItemCode = new Map(mapping.items.map((m) => [m.provetCode, m.siigoProductId]));
  const productById = new Map(siigoProducts.map((p) => [p.id, p]));
  for (const item of items) {
    if (isFallback) {
      const matches = siigoProducts.filter((p) => p.code === item.code);
      if (matches.length === 1) lines.push({ item, product: matches[0] });
      else unmapped.push({ name: item.name, code: item.code, reason: "fallback_not_in_catalog" });
      continue;
    }
    const productId = productIdByItemCode.get(item.code);
    const product = productId ? productById.get(productId) : undefined;
    if (product) lines.push({ item, product });
    else unmapped.push({ name: item.name, code: item.code, reason: productId ? "product_not_in_catalog" : "no_mapping" });
  }
  return { lines, unmapped };
}

/**
 * The lines `provetToSiigoInvoice` would refuse with `UnmappedItemError` — for
 * the drawer to show before submit. With no lines, the fallback code stands in
 * for the one synthetic line; no lines and no fallback is
 * `EmptyConsultationError`'s case, not this one, so it resolves to nothing.
 */
export function findUnmappedItems(items: readonly { code: string; name: string }[], options: ProductOptions): UnmappedItem[] {
  if (items.length > 0) return resolveLineProducts(items, options, false).unmapped;
  if (!options.fallbackItemCode) return [];
  return resolveLineProducts([{ code: options.fallbackItemCode, name: FALLBACK_ITEM_NAME }], options, true).unmapped;
}

/**
 * H-18 — thrown when a gift line (Provet `sum_total: 0`, e.g. PureVax DH2PP
 * Vaccine — measured against the live tenant: 10 of 223 invoicerows) cannot
 * be represented in Siigo. A gift line requires `tax_base` (§3.8), and the
 * only source this integration has for it is the mapped Siigo product's own
 * list price (`prices[0].price_list[0].value`, OBSERVED against the real
 * Siigo sandbox). Blocks emission rather than fabricating a value or
 * guessing which price applies when more than one is configured — same
 * posture as `TotalMismatchError`/C-11: an ambiguous number is never picked
 * blind on a document that becomes legally binding once the DIAN stamps it.
 */
export class MissingGiftTaxBaseError extends Error {
  readonly itemName: string;
  readonly reason: "no_price" | "ambiguous_price";
  constructor(itemName: string, reason: "no_price" | "ambiguous_price") {
    // An unmapped gift line never gets here: `UnmappedItemError` (10.10) stops it first.
    const detail =
      reason === "no_price"
        ? "su producto Siigo mapeado no tiene un precio de lista configurado"
        : "su producto Siigo mapeado tiene más de un precio de lista configurado, y no hay forma de saber cuál declarar";
    super(
      `La línea "${itemName}" de esta consulta viene de Provet con importe $0 (obsequio) y ${detail}. ` +
        `Siigo exige declarar el valor real del regalo (tax_base) para poder facturarlo. Configure un único precio de lista para ese producto en Siigo, o mapee otro producto, antes de emitir.`,
    );
    this.name = "MissingGiftTaxBaseError";
    this.itemName = itemName;
    this.reason = reason;
  }
}

/**
 * H-18 — resolves the single, unambiguous `tax_base` value for a gift line
 * from the mapped Siigo product's own price list. Never throws — returns a
 * discriminated failure reason so the caller can build `MissingGiftTaxBaseError`
 * with the item name attached. Deliberately strict about "exactly one" at
 * both levels: OBSERVED against the real Siigo sandbox (130 products), the
 * catalog never has more than one `prices` entry or more than one
 * `price_list` entry, so more than one is unhandled by design, not an
 * oversight — treated the same as missing.
 */
function resolveGiftTaxBase(
  product: SiigoProduct,
): { ok: true; value: number } | { ok: false; reason: "no_price" | "ambiguous_price" } {
  if (!product.prices || product.prices.length === 0) return { ok: false, reason: "no_price" };
  if (product.prices.length > 1) return { ok: false, reason: "ambiguous_price" };
  const priceList = product.prices[0].price_list;
  if (!priceList || priceList.length === 0) return { ok: false, reason: "no_price" };
  if (priceList.length > 1) return { ok: false, reason: "ambiguous_price" };
  return { ok: true, value: priceList[0].value };
}

/** Empty-catalog default — emission REQUIRES an explicit dynamic payment mapping. */
const DEFAULT_OPTIONS: ProvetToSiigoOptions = {
  mapping: { items: [], payments: [], version: 0, updatedAt: "1970-01-01T00:00:00.000Z", documentTypeId: null, creditNoteDocumentTypeId: null, sellerId: null },
  siigoProducts: [],
  mode: "sandbox",
};

/** Per-item rounded unit price (tax-inclusive, discount-adjusted) at 2 dp. */
const lineUnitPrice = (it: Consultation["items"][number]): number =>
  round2(it.unit_price * (1 + it.tax_rate) - it.discount / it.quantity);

/** Payment total = exact sum of rounded `price * quantity` so sum(payments) == sum(items) with zero divergence. */
const sumLineTotals = (items: Consultation["items"]): number =>
  round2(items.reduce((sum, it) => sum + lineUnitPrice(it) * it.quantity, 0));

export function provetToSiigoInvoice(
  consultation: Consultation,
  client: Client,
  patient: Patient,
  options: ProvetToSiigoOptions = DEFAULT_OPTIONS,
): SiigoInvoicePayload {
  void patient; // reserved for future audit/logging
  const { mapping, siigoProducts, mode, documentTypeId, sellerId, fallbackItemCode, siigoPaymentTypes = [] } = options;
  if (documentTypeId === undefined) throw new MissingEmissionSettingError("documentTypeId");
  if (sellerId === undefined) throw new MissingEmissionSettingError("sellerId");

  // Modo crédito: la factura sale a crédito con vencimiento hoy y el abono lo
  // registra después la dueña en Siigo Nube. La forma es la configurada en
  // Ajustes (id del catálogo de Siigo), no la del método de Provet.
  const creditMode = mapping.invoicePaymentMode === "credito";
  let paymentTypeId: number;
  if (creditMode) {
    if (mapping.creditPaymentTypeId == null) throw new MissingEmissionSettingError("creditPaymentTypeId");
    paymentTypeId = mapping.creditPaymentTypeId;
  } else {
    paymentTypeId = resolvePaymentTypeId(consultation.payment_method, mapping.payments);
    // H-6: block emission rather than let Siigo reject the document with
    // parameter_required for a payment type this integration cannot supply a
    // due_date for. In credit mode the due_date is supplied (see below).
    const mappedPaymentType = siigoPaymentTypes.find((pt) => pt.id === paymentTypeId);
    if (mappedPaymentType?.due_date) throw new PaymentTypeRequiresDueDateError(paymentTypeId);
  }

  const stampSend = stampSendFor(mode);
  // No lines: fall back ONLY to an explicitly configured product code and a
  // real consultation total. Anything else stops emission — see
  // EmptyConsultationError for why each branch used to be a silent fabrication.
  let sourceItems = consultation.items;
  if (sourceItems.length === 0) {
    if (!fallbackItemCode) throw new EmptyConsultationError("no_fallback_configured");
    if (!(consultation.total > 0)) throw new EmptyConsultationError("no_amount");
    sourceItems = [{
      name: FALLBACK_ITEM_NAME,
      code: fallbackItemCode,
      quantity: 1,
      unit_price: consultation.total,
      tax_rate: 0,
      discount: 0,
    }];
  }
  // 10.10: every line bills under a Siigo product of the loaded catalog, or
  // nothing is emitted — see UnmappedItemError for what `?? item.code` did.
  const usesFallback = consultation.items.length === 0;
  const { lines, unmapped } = resolveLineProducts(sourceItems, { mapping, siigoProducts }, usesFallback);
  if (unmapped.length > 0) throw new UnmappedItemError(unmapped);
  const paymentValue = sumLineTotals(sourceItems);
  const date = todayInColombia();
  const customer = buildSiigoCustomer(client);

  return {
    document: { id: documentTypeId },
    date,
    customer,
    seller: sellerId,
    items: lines.map(({ item, product }) => {
      // Siigo applies NO tax on its own: a line without an explicit `taxes`
      // array is stored with zero IVA even when the product is configured as
      // Taxed 19% (verified against the live API — a 19% product billed at
      // 100 came back as total 100.00, no tax line). A Colombian electronic
      // invoice must break the IVA out, so the mapped product's tax ids are
      // forwarded. Combined with `taxed_price` Siigo derives the taxable base
      // and the tax amount, leaving the total unchanged.
      const taxes = product.taxes?.length
        ? product.taxes.map((t) => ({ id: t.id }))
        : undefined;
      const unitPrice = lineUnitPrice(item);
      // H-18: a $0 Provet line (e.g. PureVax DH2PP Vaccine, measured against
      // the live tenant) is a gift, not a free-of-work line. Siigo requires
      // `price: 0` + `tax_base` + `taxpayer` to represent it (§3.8) — sending
      // `taxed_price: 0` the normal way is rejected outright (`.positive()`).
      // `tax_base` comes ONLY from the mapped product's own Siigo list price;
      // no price configured or more than one configured price both block emission by name rather than fabricate a number on a
      // document that becomes legally binding once the DIAN stamps it.
      if (unitPrice === 0) {
        const resolved = resolveGiftTaxBase(product);
        if (!resolved.ok) throw new MissingGiftTaxBaseError(item.name, resolved.reason);
        return {
          code: product.code,
          description: item.name,
          quantity: item.quantity,
          ...(taxes ? { taxes } : {}),
          price: 0,
          tax_base: resolved.value,
          taxpayer: "Company" as const,
        };
      }
      return {
        code: product.code,
        description: item.name,
        quantity: item.quantity,
        ...(taxes ? { taxes } : {}),
        // taxed_price, never price: the amount is already VAT-inclusive
        // (Provet's invoicerow.sum_total), and the clinic's Siigo products
        // carry their own IVA. See siigoInvoiceItemSchema for the full
        // rationale and why `price` is deliberately omitted rather than
        // sent alongside.
        taxed_price: unitPrice,
      };
    }),
    payments: [creditMode ? { id: paymentTypeId, value: paymentValue, due_date: date } : { id: paymentTypeId, value: paymentValue }],
    stamp: { send: stampSend },
    // 10.13: emailed only when stamped AND the customer carries a contact (see mailSendFor).
    mail: { send: mailSendFor(stampSend, customerHasContact(customer)) },
  };
}