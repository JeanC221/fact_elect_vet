import { z } from "zod";
import { ANNULMENT_REASONS, type AnnulmentReason } from "@/mappers/creditNote";

/**
 * `consultationId` is mandatory so the emission claim can be marked annulled
 * once the credit note is accepted. Without it the consultation would stay
 * blocked forever after being voided — and re-billing a voided invoice is the
 * whole point of issuing a credit note.
 *
 * Task 12.4 (D2, D3) — the client says only WHAT to annul and WHY. The credit
 * note itself (lines, taxes, payments, document type, `stamp`) is built by the
 * route from the invoice Siigo stamped. `.strict()`: a request still carrying
 * a `payload` is refused with 400 — that field was exactly the door D2 left open.
 *
 * Lives outside `src/app/api/credit-notes/route.ts` (task 3.4) because the
 * audit describer (`describeAnnulmentEmit`) re-checks it, and a route file
 * cannot export arbitrary names.
 */
export const creditNoteRequestSchema = z
  .object({
    consultationId: z.string().trim().min(1).max(100),
    invoiceId: z.string().trim().min(1).max(100),
    reason: z.enum(ANNULMENT_REASONS.map((r) => r.value) as [AnnulmentReason, ...AnnulmentReason[]]),
  })
  .strict();
