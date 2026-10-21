import { z } from "zod";
import {
  siigoDocumentTypeCatalogEntrySchema,
  siigoPaymentTypeSchema,
  siigoProductSchema,
  siigoSellerSchema,
  type SiigoDocumentTypeCatalogEntry,
  type SiigoPaymentType,
  type SiigoProduct,
  type SiigoSeller,
} from "@/schemas/siigo";

/**
 * C-12 — the Siigo catalog the server keeps (`siigo_catalog`, one row) so that
 * every PC sees the one an admin synced last. Pure: no I/O, runs in the
 * browser bundle and in the route handlers.
 *
 * What is stored is only what the app reads. Everything else Siigo sends
 * (`passthrough()` keeps it all in memory) is dropped before saving: it is dead
 * weight at ~2,000 products, and the seller's e-mail/identification are
 * personal data nobody here needs. The slimmed objects still satisfy the
 * original schemas, so no consumer changes.
 */

/** A synced catalog as the server saves and serves it. */
export interface SiigoCatalog {
  products: SiigoProduct[];
  paymentTypes: SiigoPaymentType[];
  documentTypes: SiigoDocumentTypeCatalogEntry[];
  sellers: SiigoSeller[];
}

/** `GET /api/catalogs` body. `version` 0 / `syncedAt` null = nobody has synced yet. */
export interface ServerCatalog extends SiigoCatalog {
  version: number;
  syncedAt: string | null;
}

export const serverCatalogSchema = z.object({
  version: z.number().int().nonnegative(),
  syncedAt: z.string().nullable(),
  products: z.array(siigoProductSchema),
  paymentTypes: z.array(siigoPaymentTypeSchema),
  documentTypes: z.array(siigoDocumentTypeCatalogEntrySchema),
  sellers: z.array(siigoSellerSchema),
});

function slimProduct(p: SiigoProduct): SiigoProduct {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    tax_classification: p.tax_classification,
    // `id` is what the invoice line sends; `percentage` is kept so the IVA of a product stays auditable from the row.
    taxes: p.taxes?.map((t) => ({ id: t.id, percentage: t.percentage })),
    unit: p.unit ? { code: p.unit.code, name: p.unit.name } : undefined,
    active: p.active,
    // Gift lines read the single `price_list` value as `tax_base`. The ARRAY SHAPE is kept as Siigo sent it
    // (an entry without `price_list` stays one) because `resolveGiftTaxBase` rejects "none" and "more than one".
    prices: p.prices?.map((e) => ({ price_list: e.price_list?.map((l) => ({ value: l.value })) })),
  };
}

/** The catalog Siigo returned, reduced to the fields the app reads. */
export function slimCatalog(raw: SiigoCatalog): SiigoCatalog {
  return {
    products: raw.products.map(slimProduct),
    paymentTypes: raw.paymentTypes.map((t) => ({ id: t.id, name: t.name, type: t.type, active: t.active, due_date: t.due_date })),
    documentTypes: raw.documentTypes.map((d) => ({ id: d.id, code: d.code, name: d.name, type: d.type, active: d.active })),
    sellers: raw.sellers.map((s) => ({ id: s.id, first_name: s.first_name, last_name: s.last_name, active: s.active })),
  };
}

/** Strong validator for `GET /api/catalogs`: the version is the whole identity of a snapshot. */
export const catalogEtag = (version: number): string => `"catalog-v${version}"`;

/** True when the request's `If-None-Match` already names this version (`*` and weak `W/` forms included). */
export function etagMatches(ifNoneMatch: string | null, version: number): boolean {
  if (!ifNoneMatch) return false;
  const current = catalogEtag(version);
  return ifNoneMatch.split(",").some((tag) => {
    const t = tag.trim();
    return t === "*" || t === current || t === `W/${current}`;
  });
}

// ---------------------------------------------------------------------------
// Client side: which catalog a PC may use
// ---------------------------------------------------------------------------

export type CatalogSource = "server" | "local_fallback" | "none";
export type CatalogWarning = "server_unreachable" | "never_synced";

export interface CatalogLoad extends SiigoCatalog {
  source: CatalogSource;
  /** Version of the server snapshot in use; `null` when the data is the local copy or there is none. */
  version: number | null;
  syncedAt: string | null;
  warning: CatalogWarning | null;
}

export const EMPTY_CATALOG: SiigoCatalog = { products: [], paymentTypes: [], documentTypes: [], sellers: [] };

export const CATALOG_WARNING_MESSAGES: Record<CatalogWarning, string> = {
  server_unreachable:
    "No se pudo leer el catálogo de Siigo del servidor. Se usa la última copia guardada en este equipo, que puede estar desactualizada.",
  never_synced:
    "El servidor aún no tiene el catálogo de Siigo (un administrador debe pulsar «Sincronizar catálogos»). Se usa la copia guardada en este equipo, que puede estar desactualizada.",
};

export const CATALOG_MISSING_MESSAGE =
  "No hay catálogo de Siigo disponible. Un administrador debe pulsar «Sincronizar catálogos» en Ajustes → Catálogo antes de emitir.";

/**
 * Decides the catalog this PC works with. The server snapshot wins whenever it
 * has products; the local copy is only a stand-in (flagged) when the server
 * failed or was never synced; with neither, the answer is an empty catalog that
 * cannot emit. Never mixes the two: a half-new, half-old catalog would pair a
 * product with another snapshot's taxes.
 */
export function resolveCatalog(server: ServerCatalog | null, local: SiigoCatalog): CatalogLoad {
  if (server && server.products.length > 0) {
    return {
      products: server.products, paymentTypes: server.paymentTypes, documentTypes: server.documentTypes, sellers: server.sellers,
      source: "server", version: server.version, syncedAt: server.syncedAt, warning: null,
    };
  }
  const warning: CatalogWarning = server ? "never_synced" : "server_unreachable";
  if (local.products.length > 0) {
    return { ...local, source: "local_fallback", version: null, syncedAt: null, warning };
  }
  return { ...EMPTY_CATALOG, source: "none", version: null, syncedAt: null, warning };
}
