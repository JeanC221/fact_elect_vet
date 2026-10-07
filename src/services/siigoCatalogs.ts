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
  return schema.parse(await res.json());
}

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

/** Fetch active Siigo payment types (GET /v1/payment-types?document_type=FV). */
export async function fetchPaymentTypes(
  accessToken: string, partnerId: string, documentType = "FV",
): Promise<SiigoPaymentType[]> {
  const path = `/v1/payment-types?document_type=${encodeURIComponent(documentType)}`;
  return z.array(siigoPaymentTypeSchema).parse(await getFromSiigo(path, z.array(siigoPaymentTypeSchema), accessToken, partnerId));
}

/** Fetch active Siigo products (GET /v1/products — paginated: unwraps `results`). */
export async function fetchProducts(
  accessToken: string, partnerId: string,
): Promise<SiigoProduct[]> {
  const schema = siigoPaginatedSchema(siigoProductSchema);
  const page = await getFromSiigo("/v1/products", schema, accessToken, partnerId) as z.infer<typeof schema>;
  return page.results;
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
/** Fetch active Siigo users/sellers (GET /v1/users — paginated: unwraps `results`). */
export async function fetchSellers(
  accessToken: string, partnerId: string,
): Promise<SiigoSeller[]> {
  const schema = siigoPaginatedSchema(siigoSellerSchema);
  const page = await getFromSiigo("/v1/users", schema, accessToken, partnerId) as z.infer<typeof schema>;
  return page.results;
}