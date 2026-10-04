import { z } from "zod";

/**
 * `DELETE /api/credit-note-claims?provetCreditNoteId=…` — the query the route
 * accepts. Shared with `describeCreditNoteClaimRelease` (task 3.6): the audit
 * records the credit note only when the route itself would have accepted it.
 */
export const provetCreditNoteIdSchema = z.string().trim().min(1).max(100);
