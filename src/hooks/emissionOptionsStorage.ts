import { parseCatalogMapping, parsePaymentTypesCache, catalogMappingSchema, type CatalogMapping } from "@/mappers/catalogMapping";
import { environmentModeSchema, type EnvironmentMode } from "@/mappers/credentials";
import { parseCachedMode, type CachedModeRead } from "@/mappers/emissionModeState";
import type { SiigoDocumentTypeCatalogEntry, SiigoPaymentType, SiigoProduct, SiigoSeller } from "@/schemas/siigo";
import {
  resolveCatalog,
  serverCatalogSchema,
  type CatalogLoad,
  type ServerCatalog,
  type SiigoCatalog,
} from "@/mappers/siigoCatalogSnapshot";
import { apiRequest } from "@/services/apiClient";

/**
 * Browser-storage and network access for `useEmissionOptions`.
 *
 * Extracted verbatim from the hook so the hook stays under the file-size cap
 * and so the decision logic can live in a pure, node-testable mapper
 * (`@/mappers/emissionModeState`). Every read below behaves exactly as it did
 * inline: same keys, same order, same fallbacks. The single intentional change
 * is that the mode read now returns a discriminated `CachedModeRead` instead
 * of collapsing "absent", "corrupt" and "SSR" into the string `"sandbox"`.
 */

export const MAPPING_KEY = "fact_vet.catalogMapping";
export const CREDENTIALS_KEY = "fact_vet.credentialsConfig";
export const SIIGO_PRODUCTS_KEY = "fact_vet.siigoProducts";
export const SIIGO_PAYMENT_TYPES_KEY = "fact_vet.siigoPaymentTypes";
export const SIIGO_DOCUMENT_TYPES_KEY = "fact_vet.siigoDocumentTypes";
export const SIIGO_SELLERS_KEY = "fact_vet.siigoSellers";
export const FALLBACK_ITEM_CODE_KEY = "fact_vet.fallbackItemCode";
/** Server version of the catalog the four keys above hold; lets a load skip rewriting an unchanged ~600 KB copy. */
export const SIIGO_CATALOG_VERSION_KEY = "fact_vet.siigoCatalogVersion";

export const DEFAULT_MAPPING: CatalogMapping = {
  items: [],
  payments: [],
  version: 0,
  updatedAt: "1970-01-01T00:00:00.000Z",
  documentTypeId: null,
  creditNoteDocumentTypeId: null,
  sellerId: null,
};

export function readFallbackItemCode(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = localStorage.getItem(FALLBACK_ITEM_CODE_KEY);
    return raw && raw.trim().length > 0 ? raw.trim() : undefined;
  } catch { return undefined; }
}

/**
 * 10.10 — the synced Siigo product catalog, or `[]` when this device has none.
 * It used to fall back to `mockSiigoProducts`, which let `UnmappedItemError`'s
 * "product is in the catalog" check pass against fixtures (a fallback code
 * equal to a mock code emitted with no `taxes`). Empty means every line is
 * refused until Ajustes → Sincronizar, which is the fail-closed reading.
 */
export function readProducts(): SiigoProduct[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SIIGO_PRODUCTS_KEY);
    if (raw) return JSON.parse(raw) as SiigoProduct[];
  } catch { /* missing/corrupt -> [] */ }
  return [];
}

/**
 * H-6 — the Siigo payment-type catalog (carries the `due_date` flag used to
 * block emission for a payment type this integration can't supply a due date
 * for). Like `readProducts`, an empty/missing cache falls back to `[]`, not
 * a mock fixture: the guard simply can't fire without it, which is exactly
 * today's pre-H-6 behavior — never MORE permissive than before, only as
 * permissive as before until the catalog has been synced at least once.
 */
export function readPaymentTypes(): SiigoPaymentType[] {
  if (typeof window === "undefined") return [];
  try {
    // 13.3: validated, so a corrupt or foreign-shaped cache is `[]`, not ids nobody read from Siigo.
    return parsePaymentTypesCache(localStorage.getItem(SIIGO_PAYMENT_TYPES_KEY));
  } catch { return []; }
}

function readJsonList<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch { return []; }
}

/** This PC's own copy of the Siigo catalog — only a stand-in for the server's (C-12). */
export function readLocalCatalog(): SiigoCatalog {
  return {
    products: readProducts(),
    paymentTypes: readPaymentTypes(),
    documentTypes: readJsonList<SiigoDocumentTypeCatalogEntry>(SIIGO_DOCUMENT_TYPES_KEY),
    sellers: readJsonList<SiigoSeller>(SIIGO_SELLERS_KEY),
  };
}

/** Refreshes the local stand-in (`version`: the server's, when it comes from there); best effort (quota/private mode must not break the screen). */
export function writeLocalCatalog(catalog: SiigoCatalog, version: number | null = null): void {
  if (typeof window === "undefined") return;
  const entries: [string, unknown][] = [
    [SIIGO_PRODUCTS_KEY, catalog.products],
    [SIIGO_PAYMENT_TYPES_KEY, catalog.paymentTypes],
    [SIIGO_DOCUMENT_TYPES_KEY, catalog.documentTypes],
    [SIIGO_SELLERS_KEY, catalog.sellers],
  ];
  for (const [key, value] of entries) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full/unavailable */ }
  }
  try {
    if (version === null) localStorage.removeItem(SIIGO_CATALOG_VERSION_KEY);
    else localStorage.setItem(SIIGO_CATALOG_VERSION_KEY, String(version));
  } catch { /* storage full/unavailable */ }
}

function localCatalogIsVersion(version: number): boolean {
  try { return localStorage.getItem(SIIGO_CATALOG_VERSION_KEY) === String(version); } catch { return false; }
}

/**
 * The Siigo catalog the server holds (C-12). `null` = the request failed, answered a non-2xx or sent something that
 * is not a catalog; the caller must NOT read that as "an empty catalog". The browser revalidates it with the route's
 * ETag, so an unchanged catalog costs a 304 instead of the whole body.
 */
export async function fetchServerCatalog(): Promise<ServerCatalog | null> {
  try {
    const { ok, data } = await apiRequest("/api/catalogs");
    if (!ok) return null;
    const parsed = serverCatalogSchema.safeParse(data);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Loads the catalog this PC works with: the server's, and — only when that is
 * unavailable or empty — the local copy, flagged. A server catalog also
 * refreshes the local copy so a later outage falls back to the latest one.
 */
export async function loadCatalog(): Promise<CatalogLoad> {
  const load = resolveCatalog(await fetchServerCatalog(), readLocalCatalog());
  if (load.source === "server" && load.version !== null && !localCatalogIsVersion(load.version)) writeLocalCatalog(load, load.version);
  return load;
}

/**
 * Poll step: the server catalog when it differs from `current`, else `null`.
 * A failed or empty answer never replaces a catalog already in use (a blip must
 * not drop a PC from the server catalog to its stale local copy).
 */
export async function pollCatalog(current: CatalogLoad): Promise<CatalogLoad | null> {
  const server = await fetchServerCatalog();
  if (!server || server.products.length === 0) return null;
  if (current.source === "server" && current.version === server.version) return null;
  const next = resolveCatalog(server, readLocalCatalog());
  writeLocalCatalog(next, server.version);
  return next;
}

/**
 * Discriminated read of the locally cached emission mode.
 *
 * Replaces the old `readMode(): EnvironmentMode`, which answered `"sandbox"`
 * for SSR, an absent key, a corrupt blob AND a genuinely stored sandbox — four
 * situations the caller could not tell apart, three of which are defaults.
 */
export function readCachedMode(): CachedModeRead {
  if (typeof window === "undefined") return { source: "ssr" };
  try {
    return parseCachedMode(localStorage.getItem(CREDENTIALS_KEY));
  } catch {
    // localStorage itself threw (disabled/quota) — not a corrupt value.
    return { source: "absent" };
  }
}

/** Local-cache-only read — used as the initial synchronous value and as a fallback if the server fetch fails. */
export function readLocalMapping(): CatalogMapping {
  if (typeof window === "undefined") return DEFAULT_MAPPING;
  try {
    const raw = localStorage.getItem(MAPPING_KEY);
    if (raw) return parseCatalogMapping(raw);
  } catch { /* missing/corrupt -> empty */ }
  return DEFAULT_MAPPING;
}

/** Server is the source of truth for the mapping — shared across every device. Falls back to the local cache on failure. */
export async function fetchServerMapping(): Promise<CatalogMapping | null> {
  try {
    const { ok, data } = await apiRequest("/api/catalog-mapping");
    if (!ok) return null;
    return catalogMappingSchema.parse(data);
  } catch {
    return null;
  }
}

/** Poll step for the saved mapping: the server's when its version differs from `current`, else `null` (also on failure). */
export async function pollMapping(current: Pick<CatalogMapping, "version">): Promise<CatalogMapping | null> {
  const server = await fetchServerMapping();
  return server && server.version !== current.version ? server : null;
}

/**
 * Server is the source of truth for the emission mode (sandbox/production) — never contains secrets.
 * Returns null when the request failed; the caller must NOT read that as a confirmed sandbox.
 */
export async function fetchServerMode(): Promise<EnvironmentMode | null> {
  try {
    // `no-store`: el modo se relee para enterarse de un cambio; una copia del navegador lo taparía.
    const { ok, data } = await apiRequest<{ mode?: unknown }>("/api/emission-mode", { cache: "no-store" });
    if (!ok) return null;
    return environmentModeSchema.parse(data?.mode);
  } catch {
    return null;
  }
}
