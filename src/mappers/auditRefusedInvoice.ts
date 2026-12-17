import { z } from "zod";
import { documentKeySchema } from "@/mappers/documentKey";

/**
 * What the audit may keep of an emission request the route's schema refused
 * (2026-12-17). Before this, such a row had `consultation_id` NULL, so 17
 * production refusals (2026-11-27 → 2026-12-14) could not be tied to a visit.
 *
 * - `documentKey` only when it passes `documentKeySchema` on its own (11
 *   digits): it cannot carry free text, unlike the rest of a refused body.
 * - `fields`: the refusal's paths (`payload.items.0.tax_base`), never a value.
 *   A path segment that is not an identifier or an index is dropped, so a key
 *   typed by a client never reaches the table.
 */
const SAFE_PATH = /^[A-Za-z_]\w*(\.(?:[A-Za-z_]\w*|\d+))*$/;
export const MAX_REFUSED_FIELDS = 5;
const keyOnly = z.object({ documentKey: documentKeySchema });

export function refusedInvoiceRequest(request: unknown, error: z.ZodError): { documentKey: string | null; fields: string[] } {
  const key = keyOnly.safeParse(request);
  const paths = error.issues.map((issue) => issue.path.map(String).join("."));
  const fields = [...new Set(paths)].filter((p) => p.length <= 100 && SAFE_PATH.test(p)).slice(0, MAX_REFUSED_FIELDS);
  return { documentKey: key.success ? key.data.documentKey : null, fields };
}
