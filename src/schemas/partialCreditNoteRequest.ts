import { z } from "zod";
import { siigoCreditNoteSchema } from "@/mappers/creditNote";

/**
 * C-19 — partial credit-note request: the Provet credit note it mirrors and
 * the client-built payload (re-checked against Provet by the route).
 *
 * Lives outside `src/app/api/partial-credit-notes/route.ts` (task 3.4) because
 * the audit describer (`describePartialCreditNoteEmit`) re-checks it, and a
 * route file cannot export arbitrary names.
 */
export const partialCreditNoteRequestSchema = z.object({
  provetCreditNoteId: z.string().trim().min(1).max(100),
  payload: siigoCreditNoteSchema,
});
