import { z } from "zod";

/**
 * Shape of a Siigo document id as accepted by this route.
 *
 * Siigo returns an opaque GUID for `invoice.id`, but the official docs do not
 * publish a guaranteed format for it, and the sandbox has been observed
 * returning other consecutive-style identifiers. Pinning this to a strict
 * RFC-4122 UUID would therefore be a guess that could break real downloads,
 * so the schema is deliberately shaped as "the character class a GUID or a
 * Siigo consecutive can contain" rather than a full UUID match.
 *
 * Shared by `GET /api/invoices/[id]/[format]` and (task 11.12)
 * `POST /api/invoices/[id]/dian-status`, whose id only reaches SQL and the
 * Siigo URL.
 *
 * What matters for A1.1 is the character class, not the exact grammar. The
 * allowed set (letters, digits, hyphen) excludes every character needed to
 * abuse the two sinks this value reaches:
 *
 *   - `Content-Disposition: attachment; filename="${id}.${format}"` — a `"`
 *     would close the quoted string and let the caller append arbitrary
 *     header parameters; CR/LF would split the response headers entirely.
 *   - `${SIIGO_API_BASE_URL}/v1/invoices/${id}/${format}` in siigoApi.ts —
 *     `/` and `..` would traverse to a different Siigo resource, `?` and `&`
 *     would inject query parameters, `%` would smuggle an encoded traversal.
 *
 * If the real production format is ever confirmed against live Siigo data,
 * tighten this to `z.string().uuid()`; until then a stricter schema is not
 * evidence-backed.
 */
export const invoiceIdSchema = z
  .string()
  .min(1, "El identificador de la factura no puede estar vacío.")
  .max(64, "El identificador de la factura es demasiado largo.")
  .regex(/^[A-Za-z0-9-]+$/, "El identificador de la factura contiene caracteres no permitidos.");
