import { z } from "zod";

/**
 * `DELETE /api/invoice-claims?consultationId=…` — the query the route accepts.
 * Shared with `describeInvoiceClaimRelease` (task 3.5): the audit records the
 * consultation only when the route itself would have accepted it.
 */
export const consultationIdSchema = z
  .string()
  .trim()
  .min(1, "consultationId requerido.")
  .max(100, "consultationId demasiado largo.");
