import { z } from "zod";

/**
 * `POST /api/invoice-history/repair` body. Shared with `describeHistoryRepair`
 * (task 3.8): the audit records the document only when the route itself would
 * have accepted the request.
 */
export const historyRepairBodySchema = z
  .object({ documentId: z.string().trim().min(1, "documentId requerido.").max(100, "documentId demasiado largo.") })
  .strict();
