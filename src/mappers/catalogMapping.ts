import { z } from "zod";
import { CITY_KEYS, FISCAL_RESPONSIBILITY_CODES } from "@/mappers/customerFiscalCatalog";
import type { Consultation } from "@/schemas/provet";
import type { SiigoProduct, SiigoPaymentType, SiigoDocumentTypeCatalogEntry, SiigoSeller } from "@/schemas/siigo";

export const itemMappingSchema = z.object({
  provetCode: z.string().trim().min(1),
  siigoProductId: z.string().trim().min(1).nullable(),
});
export const paymentMappingSchema = z.object({
  provetMethod: z.string().trim().min(1),
  siigoPaymentTypeId: z.number().int().positive().nullable(),
});
export const catalogMappingSchema = z.object({
  items: z.array(itemMappingSchema),
  payments: z.array(paymentMappingSchema),
  version: z.number().int().nonnegative(),
  updatedAt: z.string().min(1),
  /** Active Siigo invoice (FV) document type id — account-specific, set in Ajustes. */
  documentTypeId: z.number().int().positive().nullable().default(null),
  /** Active Siigo credit-note (NC) document type id — account-specific, set in Ajustes. */
  creditNoteDocumentTypeId: z.number().int().positive().nullable().default(null),
  /** Active Siigo seller/user id — account-specific, set in Ajustes. */
  sellerId: z.number().int().positive().nullable().default(null),
  /** T9: key of `FISCAL_CITIES` used when Provet's city has no exact match. Closed list, set in Ajustes. Optional (not `.default`) so existing literals and old rows keep loading. */
  defaultCity: z.enum(CITY_KEYS).nullable().optional(),
  /** T9: code of `FISCAL_RESPONSIBILITIES` sent for a new customer. Closed list, set in Ajustes. */
  defaultFiscalResponsibility: z.enum(FISCAL_RESPONSIBILITY_CODES).nullable().optional(),
});
export type ItemMapping = z.infer<typeof itemMappingSchema>;
export type PaymentMapping = z.infer<typeof paymentMappingSchema>;
export type CatalogMapping = z.infer<typeof catalogMappingSchema>;

export interface ItemMappingRow {
  provetCode: string;
  provetName: string;
  siigoProductId: string | null;
  siigoProductName: string | null;
  siigoTaxClassification: SiigoProduct["tax_classification"] | null;
  siigoUnitName: string | null;
  mapped: boolean;
  /** True when a product is mapped but its name shares no significant word with the Provet item name. */
  lowConfidence: boolean;
  /**
   * H-16. `archived`/`hidden` are `null` when the source did not say — which is
   * NOT the same as `false`. The UI paints no badge for `null`, and nothing in
   * the type lets a later reader claim the item is active.
   */
  archived: boolean | null;
  hidden: boolean | null;
  /** False only for a code the Provet catalog does not contain (a `ROW-` synthetic). */
  inCatalog: boolean;
}
export interface PaymentMappingRow {
  provetMethod: string;
  siigoPaymentTypeId: number | null;
  siigoPaymentTypeName: string | null;
  siigoPaymentCategory: SiigoPaymentType["type"] | null;
  /** Whether the currently-mapped Siigo payment type is enabled ("En uso" in Siigo Nube). Null when unmapped. */
  siigoPaymentActive: boolean | null;
  mapped: boolean;
}

/**
 * A mappable Provet item.
 *
 * `code` is NOT Provet's `code` field. It is the Provet item **id**, extracted
 * from the `invoicerow.item` URI in `provetToQueue.ts`. The name is historical
 * and is deliberately left alone: renaming it would touch the Zod schema, the
 * Postgres JSON column and live rows, for clarity in a session that is not
 * about that. `docs/DISENO_H16_CATALOGO.md` §3 has the full note.
 *
 * That detail is what makes H-16 free of migration: `/item/` returns ids from
 * this same space, measured 2026-09-18, so every saved mapping still matches.
 *
 * The H-16 flags are optional so the pre-existing call sites keep compiling.
 */
type ProvetItemRef = {
  code: string;
  name: string;
  archived?: boolean | null;
  hidden?: boolean | null;
  inCatalog?: boolean;
};

/** An entry of Provet's master catalog (`GET /item/`). */
export interface CatalogItemRef {
  code: string;
  name: string;
  archived: boolean | null;
  hidden: boolean | null;
}

/** A catalog entry merged with what the queue saw, ready to map. */
export interface MergedItemRef {
  code: string;
  name: string;
  archived: boolean | null;
  hidden: boolean | null;
  inCatalog: boolean;
}

/** Archived or hidden — shown, but sorted after the ordinary ones. */
const isUnusual = (it: MergedItemRef): boolean => it.archived === true || it.hidden === true;

/**
 * H-16 — the mapping screen's item source: Provet's master catalog, plus
 * whatever the queue saw that the catalog does not contain.
 *
 * Why the union rather than the catalog alone: an invoice row with no link to a
 * Provet item falls back to a synthetic `ROW-<n>` code, which by construction
 * is absent from `/item/`. Dropping those would remove them from the screen
 * silently, and a mapping keyed on one would vanish with them. They are kept
 * and flagged `inCatalog: false` instead, so the person mapping can see they
 * are second-class rather than never learn they existed.
 *
 * The catalog wins on name: the queue's name is the text frozen into an invoice
 * line when it was issued, while the catalog's is current.
 *
 * Order is ordinary items, then archived or hidden, then out-of-catalog — each
 * group keeping the order it arrived in. Nothing is filtered out: hiding an
 * archived item would leave a historical invoice that still references it with
 * no way to be mapped from the UI, which is the same silent dead end H-16
 * exists to close.
 */
export function mergeCatalogWithQueueItems(
  catalog: CatalogItemRef[],
  queueItems: ProvetItemRef[],
): MergedItemRef[] {
  const merged: MergedItemRef[] = [];
  const seen = new Set<string>();
  for (const it of catalog) {
    if (seen.has(it.code)) continue;
    seen.add(it.code);
    merged.push({ ...it, inCatalog: true });
  }
  for (const it of queueItems) {
    if (seen.has(it.code)) continue;
    seen.add(it.code);
    merged.push({ code: it.code, name: it.name, archived: null, hidden: null, inCatalog: false });
  }
  const ordinary = merged.filter((m) => m.inCatalog && !isUnusual(m));
  const unusual = merged.filter((m) => m.inCatalog && isUnusual(m));
  const outside = merged.filter((m) => !m.inCatalog);
  return [...ordinary, ...unusual, ...outside];
}

/**
 * H-16 — an unavailable source must never delete a saved mapping.
 *
 * Used ONLY when `/api/provet-catalog` failed and the screen fell back to the
 * items the queue saw. Without it, `reconcileMapping` would drop every saved
 * mapping outside the sync window and the next save would persist the loss —
 * the exact defect H-16 closes, reopened through the error path.
 *
 * Every saved code the degraded source does not carry is appended. It is NOT
 * called when the catalog did answer: then a saved code absent from both the
 * catalog and the queue belongs to an item removed from Provet, and dropping it
 * is `reconcileMapping`'s intended behaviour.
 *
 * No name is invented — the placeholder says there is no data. `inCatalog`
 * stays `true` and the flags stay `null` for the same reason as in
 * `buildItemMappingRows`: nobody measured that the item is missing, and a
 * badge saying so would be a claim on no evidence.
 */
/**
 * H-16 — record a product choice for one item. An UPSERT, not an update.
 *
 * The mapping page's handler used to be
 * `items.map((m) => m.provetCode === code ? { ...m, siigoProductId } : m)`,
 * which silently drops the choice when `code` is not already in the saved
 * mapping — the dropdown moves, nothing is stored, nothing is said. That was
 * rare with a queue-derived list; with the full catalog (176 items against a
 * mapping saved from a dozen) it would be the common case, and would make H-16
 * look like it works while losing every new mapping.
 *
 * Clearing a code that is not there is a no-op rather than an appended
 * `null` row: `reconcileMapping` rebuilds the list from the source anyway, so a
 * `null` entry would carry no information.
 */
export function setItemMapping(items: ItemMapping[], provetCode: string, siigoProductId: string | null): ItemMapping[] {
  if (items.some((m) => m.provetCode === provetCode)) {
    return items.map((m) => (m.provetCode === provetCode ? { ...m, siigoProductId } : m));
  }
  return siigoProductId === null ? items : [...items, { provetCode, siigoProductId }];
}

export function preserveSavedCodes(items: MergedItemRef[], saved: ItemMapping[]): MergedItemRef[] {
  const present = new Set(items.map((i) => i.code));
  const out = [...items];
  for (const m of saved) {
    if (present.has(m.provetCode)) continue;
    present.add(m.provetCode);
    out.push({
      code: m.provetCode,
      name: `Ítem ${m.provetCode} (sin datos: catálogo de Provet no disponible)`,
      archived: null,
      hidden: null,
      inCatalog: true,
    });
  }
  return out;
}

const norm = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Words of length >=3 to ignore noise from short connector words. */
const significantWords = (s: string): string[] => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
export function nameSimilarity(a: string, b: string): number {
  const wa = new Set(significantWords(a));
  const wb = new Set(significantWords(b));
  if (wa.size === 0 || wb.size === 0) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return shared / Math.max(wa.size, wb.size);
}
/** Siigo products ranked by name similarity to a Provet item name, best match first (ties keep original order). */
export function rankSiigoProductsFor(provetName: string, siigoProducts: SiigoProduct[]): SiigoProduct[] {
  return siigoProducts
    .map((p, i) => ({ p, i, score: nameSimilarity(provetName, p.name) }))
    .sort((x, y) => y.score - x.score || x.i - y.i)
    .map((x) => x.p);
}

/** Distinct Provet item {code,name}; first name wins; stable O(n). */
export function extractProvetItems(consultations: Consultation[]): ProvetItemRef[] {
  const seen = new Set<string>();
  const out: ProvetItemRef[] = [];
  for (const c of consultations) for (const it of c.items)
    if (!seen.has(it.code)) { seen.add(it.code); out.push({ code: it.code, name: it.name }); }
  return out;
}
/** Distinct Provet payment methods, stable insertion order. */
export function extractProvetPaymentMethods(consultations: Consultation[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of consultations)
    if (!seen.has(c.payment_method)) { seen.add(c.payment_method); out.push(c.payment_method); }
  return out;
}
/** Left-join provet items -> siigo products via mapping; stale ids -> unmapped. */
export function buildItemMappingRows(items: ProvetItemRef[], siigoProducts: SiigoProduct[], mapping: ItemMapping[]): ItemMappingRow[] {
  const byId = new Map(siigoProducts.map((p) => [p.id, p]));
  const byCode = new Map(mapping.map((m) => [m.provetCode, m.siigoProductId]));
  return items.map((it) => {
    const id = byCode.get(it.code) ?? null;
    const p = id ? byId.get(id) ?? null : null;
    return { provetCode: it.code, provetName: it.name, siigoProductId: p ? id : null,
      siigoProductName: p?.name ?? null, siigoTaxClassification: p?.tax_classification ?? null,
      siigoUnitName: p?.unit?.name ?? p?.unit?.code ?? null,
      mapped: Boolean(p), lowConfidence: Boolean(p) && nameSimilarity(it.name, p?.name ?? "") === 0,
      // H-16. `inCatalog` defaults to TRUE when the caller said nothing:
      // absence of information is not evidence of absence, and defaulting to
      // false would paint every item of a queue-only source as "missing from
      // the catalog" — a claim nobody measured.
      archived: it.archived ?? null, hidden: it.hidden ?? null, inCatalog: it.inCatalog ?? true };
  });
}
/** Left-join provet methods -> siigo payment types via mapping; stale ids -> unmapped. */
export function buildPaymentMappingRows(methods: string[], siigoPaymentTypes: SiigoPaymentType[], mapping: PaymentMapping[]): PaymentMappingRow[] {
  const byId = new Map(siigoPaymentTypes.map((p) => [p.id, p]));
  const byMethod = new Map(mapping.map((m) => [m.provetMethod, m.siigoPaymentTypeId]));
  return methods.map((method) => {
    const id = byMethod.get(method) ?? null;
    const pt = id ? byId.get(id) ?? null : null;
    return { provetMethod: method, siigoPaymentTypeId: pt ? id : null,
      siigoPaymentTypeName: pt?.name ?? null, siigoPaymentCategory: pt?.type ?? null,
      siigoPaymentActive: pt?.active ?? null, mapped: Boolean(pt) };
  });
}
/** Auto-match items: exact code match first, else best name-similarity match (score > 0) so a plausible default is pre-selected instead of nothing. */
export function defaultItemMapping(items: ProvetItemRef[], siigoProducts: SiigoProduct[]): ItemMapping[] {
  const byCode = new Map(siigoProducts.map((p) => [p.code, p.id]));
  return items.map((it) => {
    const exact = byCode.get(it.code);
    if (exact) return { provetCode: it.code, siigoProductId: exact };
    const ranked = rankSiigoProductsFor(it.name, siigoProducts);
    const best = ranked[0];
    const bestScore = best ? nameSimilarity(it.name, best.name) : 0;
    return { provetCode: it.code, siigoProductId: bestScore > 0 ? best.id : null };
  });
}
/** Auto-match payment methods by normalized name containment (either direction). */
export function defaultPaymentMapping(methods: string[], siigoPaymentTypes: SiigoPaymentType[]): PaymentMapping[] {
  const ns = siigoPaymentTypes.map((pt) => ({ id: pt.id, n: norm(pt.name) }));
  return methods.map((method) => {
    const m = norm(method);
    return { provetMethod: method, siigoPaymentTypeId: ns.find((pt) => pt.n.includes(m) || m.includes(pt.n))?.id ?? null };
  });
}

/** Typed domain error: a consultation payment method has no valid Siigo Payment Type mapping. */
export class UnmappedPaymentMethodError extends Error {
  readonly paymentMethod: string;
  constructor(paymentMethod: string) {
    super(`Método de pago sin mapeo en el catálogo: "${paymentMethod}". Configúrelo en Ajustes → Mapeo de catálogos.`);
    this.name = "UnmappedPaymentMethodError";
    this.paymentMethod = paymentMethod;
  }
}

/** Strict O(n) lookup: mapped Siigo Payment Type id or UnmappedPaymentMethodError — no silent fallback. */
export function resolvePaymentTypeId(method: string, payments: PaymentMapping[]): number {
  const id = payments.find((p) => p.provetMethod === method)?.siigoPaymentTypeId ?? null;
  if (id === null) throw new UnmappedPaymentMethodError(method);
  return id;
}
/**
 * Task 4.3 (§6.2-B) — the `paymentMethod` of a history row. The label decides
 * a later partial credit note's payment (`resolvePaymentTypeId`), so it must
 * agree with the Siigo payment the document actually carries: the declared
 * label if it maps to `paymentTypeId`, else the FIRST label mapped to it, else
 * `""` (never blocks: the document already exists or is about to).
 */
export function historyPaymentMethod(declared: string | undefined, paymentTypeId: number, payments: PaymentMapping[]): string {
  // Same lookup as `resolvePaymentTypeId` (first entry for a label wins), so
  // a duplicated label is only returned if it resolves back to this payment.
  const resolvesHere = (label: string) => payments.find((p) => p.provetMethod === label)?.siigoPaymentTypeId === paymentTypeId;
  if (declared && resolvesHere(declared)) return declared;
  return payments.find((p) => p.siigoPaymentTypeId === paymentTypeId && resolvesHere(p.provetMethod))?.provetMethod ?? "";
}

const fresh = <T extends string | number>(id: T | null, valid: Set<T>): T | null =>
  id !== null && valid.has(id) ? id : null;
/**
 * Reconcile persisted mapping vs current catalogs: drop gone provet entries,
 * null stale siigo ids, add new. `version` is intentionally carried through
 * UNCHANGED — it is the server's optimistic-concurrency counter (see
 * /api/catalog-mapping PUT), and a local-only reconcile (e.g. after a
 * catalog sync that hasn't been saved yet) must not advance it. Advancing it
 * here would make the next Guardar send a version number the server never
 * issued, causing spurious 409 conflicts unrelated to any real concurrent edit.
 */
export function reconcileMapping(
  mapping: CatalogMapping,
  provetItems: ProvetItemRef[],
  siigoProducts: SiigoProduct[],
  provetMethods: string[],
  siigoPaymentTypes: SiigoPaymentType[],
  siigoDocumentTypes: SiigoDocumentTypeCatalogEntry[] = [],
  siigoSellers: SiigoSeller[] = [],
): CatalogMapping {
  const prodIds = new Set(siigoProducts.map((p) => p.id));
  const ptIds = new Set(siigoPaymentTypes.map((p) => p.id));
  const fvIds = new Set(siigoDocumentTypes.filter((d) => d.type === "FV").map((d) => d.id));
  const ncIds = new Set(siigoDocumentTypes.filter((d) => d.type === "NC").map((d) => d.id));
  const sellerIds = new Set(siigoSellers.map((s) => s.id));
  const oldItem = new Map(mapping.items.map((m) => [m.provetCode, m.siigoProductId]));
  const oldPay = new Map(mapping.payments.map((m) => [m.provetMethod, m.siigoPaymentTypeId]));
  return {
    items: provetItems.map((it) => ({ provetCode: it.code, siigoProductId: fresh(oldItem.get(it.code) ?? null, prodIds) })),
    payments: provetMethods.map((m) => ({ provetMethod: m, siigoPaymentTypeId: fresh(oldPay.get(m) ?? null, ptIds) })),
    documentTypeId: fresh(mapping.documentTypeId, fvIds),
    creditNoteDocumentTypeId: fresh(mapping.creditNoteDocumentTypeId, ncIds),
    sellerId: fresh(mapping.sellerId, sellerIds),
    defaultCity: mapping.defaultCity ?? null,
    defaultFiscalResponsibility: mapping.defaultFiscalResponsibility ?? null,
    version: mapping.version,
    updatedAt: new Date().toISOString(),
  };
}
/** Zod-validated JSON serialization for localStorage persistence. */
export function serializeCatalogMapping(mapping: CatalogMapping): string {
  return JSON.stringify(catalogMappingSchema.parse(mapping));
}
/** Parse + Zod-validate a stored JSON blob; throws on corrupt/invalid input. */
export function parseCatalogMapping(stored: string): CatalogMapping {
  return catalogMappingSchema.parse(JSON.parse(stored));
}