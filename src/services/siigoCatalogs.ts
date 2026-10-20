import { z } from "zod";
import {
  siigoProductSchema,
  siigoPaymentTypeSchema,
  siigoDocumentTypeCatalogEntrySchema,
  siigoSellerSchema,
  type SiigoProduct,
  type SiigoPaymentType,
  type SiigoDocumentTypeCatalogEntry,
  type SiigoSeller,
} from "@/schemas/siigo";
import { SiigoApiError, toSiigoError, partnerIdHeaderSchema } from "./siigoApi";
import { siigoApiBaseUrl } from "./siigoConfig";
import { fetchWithTimeout, HttpTimeoutError } from "./httpTimeout";

/**
 * Per-request ceiling for a Siigo catalog GET. Design value from
 * docs/AUDIT_REPORT.md §3.3 (task 1.3), not a measured Siigo limit.
 */
const SIIGO_CATALOG_TIMEOUT_MS = 30_000;

/** Shared GET with Partner-Id + Authorization headers; Zod-validates the response. */
async function getFromSiigo(
  path: string, schema: z.ZodType<unknown>, accessToken: string, partnerId: string,
): Promise<unknown> {
  const validPartnerId = partnerIdHeaderSchema.safeParse(partnerId);
  if (!validPartnerId.success) {
    throw new SiigoApiError("invalid_partner_id", validPartnerId.error.issues[0].message);
  }
  const url = `${siigoApiBaseUrl()}${path}`;
  let res: Response;
  try {
    res = await fetchWithTimeout(
      url,
      {
        method: "GET",
        headers: {
          "Partner-Id": validPartnerId.data,
          Authorization: `Bearer ${accessToken}`,
        },
      },
      SIIGO_CATALOG_TIMEOUT_MS,
    );
  } catch (err) {
    if (err instanceof HttpTimeoutError) {
      throw new SiigoApiError(
        "request_timeout",
        `Siigo no respondió en ${SIIGO_CATALOG_TIMEOUT_MS / 1000} s al consultar ${path}.`,
      );
    }
    throw new SiigoApiError("service_unavailable", "Network failure while reaching the Siigo API.");
  }
  if (!res.ok) throw await toSiigoError(res);
  let body: unknown;
  try {
    body = await res.json();
  } catch (err) {
    // The timeout signal stays armed while the body streams (fetchWithTimeout).
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new SiigoApiError(
        "request_timeout",
        `Siigo no respondió en ${SIIGO_CATALOG_TIMEOUT_MS / 1000} s al consultar ${path}.`,
      );
    }
    throw new SiigoApiError("invalid_payload", `La respuesta de Siigo en ${path} no es JSON válido.`);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new SiigoApiError("invalid_payload", `La respuesta de Siigo en ${path} no tiene el formato esperado.`);
  }
  return parsed.data;
}

/** Items per catalog page (B11); the doc's default of 25 would need 4x the requests. */
const CATALOG_PAGE_SIZE = 100;
/**
 * Hard stop for paging a catalog; hitting it with items left is an explicit error, never a silent cut.
 * 50 (5,000 records): the clinic's production Siigo account has more than 1,000 products (corte C-10,
 * 2026-10-20), so the former 10 pages stopped the sync. Pages stay serial (one GET at a time) to keep
 * the Siigo request rate as before; the sync route's maxDuration covers the longer read.
 */
export const CATALOG_MAX_PAGES = 50;

/** Siigo's paginated list envelope — GET /v1/products returns this, not a bare array. */
const siigoPaginatedSchema = <T extends z.ZodTypeAny>(itemSchema: T) =>
  z.object({
    pagination: z.object({
      page: z.number().int().nonnegative(),
      page_size: z.number().int().nonnegative(),
      total_results: z.number().int().nonnegative(),
    }).partial(),
    results: z.array(itemSchema),
  });

/**
 * Reads every page of a paginated catalog (`page_size=100`, up to
 * CATALOG_MAX_PAGES). Each page goes through `getFromSiigo`, so it keeps that
 * path's timeout, typed errors and 429 status/`Retry-After` (task 10.6/10.18).
 */
async function getAllPages<T>(
  path: string, itemSchema: z.ZodType<T>, accessToken: string, partnerId: string,
): Promise<T[]> {
  const schema = siigoPaginatedSchema(itemSchema);
  const items: T[] = [];
  for (let page = 1; page <= CATALOG_MAX_PAGES; page++) {
    const body = await getFromSiigo(
      `${path}?page=${page}&page_size=${CATALOG_PAGE_SIZE}`, schema, accessToken, partnerId,
    ) as z.infer<typeof schema>;
    items.push(...body.results);
    const total = body.pagination.total_results;
    const done = total !== undefined
      ? items.length >= total || body.results.length === 0
      : body.results.length < CATALOG_PAGE_SIZE;
    if (done) return items;
  }
  throw new SiigoApiError(
    "catalog_truncated",
    `El catálogo ${path} de Siigo supera ${CATALOG_MAX_PAGES * CATALOG_PAGE_SIZE} registros; no se leyó completo.`,
  );
}

/** Fetch active Siigo payment types (GET /v1/payment-types?document_type=FV). */
export async function fetchPaymentTypes(
  accessToken: string, partnerId: string, documentType = "FV",
): Promise<SiigoPaymentType[]> {
  const path = `/v1/payment-types?document_type=${encodeURIComponent(documentType)}`;
  return z.array(siigoPaymentTypeSchema).parse(await getFromSiigo(path, z.array(siigoPaymentTypeSchema), accessToken, partnerId));
}

/**
 * Fetch active Siigo products (GET /v1/products — paginated: all pages). The endpoint also lists products
 * deactivated in Siigo Nube; those (`active: false`) are dropped here, after paging, so they never reach the
 * mapping dropdown (production account, 2026-10-20: duplicated products such as «15109 Ketamina» / «SMH-55
 * KETAMINA»). A product already mapped to a deactivated one shows as unmapped and blocks emission until remapped.
 */
export async function fetchProducts(
  accessToken: string, partnerId: string,
): Promise<SiigoProduct[]> {
  const all = await getAllPages("/v1/products", siigoProductSchema, accessToken, partnerId);
  return all.filter((p) => p.active !== false);
}

export async function fetchDocumentTypes(
  accessToken: string, partnerId: string, type: "FV" | "NC",
): Promise<SiigoDocumentTypeCatalogEntry[]> {
  const path = `/v1/document-types?type=${encodeURIComponent(type)}`;
  const schema = z.array(siigoDocumentTypeCatalogEntrySchema);
  return schema.parse(await getFromSiigo(path, schema, accessToken, partnerId));
}

export async function fetchAllDocumentTypes(
  accessToken: string, partnerId: string,
): Promise<SiigoDocumentTypeCatalogEntry[]> {
  const [fv, nc] = await Promise.all([
    fetchDocumentTypes(accessToken, partnerId, "FV"),
    fetchDocumentTypes(accessToken, partnerId, "NC"),
  ]);
  return [...fv, ...nc];
}
/** Fetch active Siigo users/sellers (GET /v1/users — paginated: all pages). */
export async function fetchSellers(
  accessToken: string, partnerId: string,
): Promise<SiigoSeller[]> {
  return getAllPages("/v1/users", siigoSellerSchema, accessToken, partnerId);
}