import { z } from "zod";
import { siigoInvoicePayloadSchema } from "@/schemas/siigo";
import { historySnapshotSchema } from "@/mappers/invoiceHistory";

/**
 * Emission request. `consultationId` is mandatory: without it the server
 * cannot tell whether this consultation has already been stamped at the DIAN,
 * which is the whole point of the route's claim. A bare Siigo payload (the old
 * request shape) is rejected with 400 rather than silently emitted unlinked.
 *
 * Lives outside `src/app/api/invoices/route.ts` (task 3.3) because the audit
 * describer (`describeInvoiceEmit`) re-checks it: a request that fails it was
 * refused before any claim, and a route file cannot export arbitrary names.
 */
export const invoiceRequestSchema = z.object({
  consultationId: z.string().trim().min(1).max(100),
  /**
   * C-11 / decision D — Provet's invoice header total (`total_with_vat`) for
   * this consultation, sent alongside the payload so the server can check the
   * two independent amounts against each other without a Provet round-trip.
   *
   * Required, not optional: an optional field would let a caller skip the
   * check by omission, which is the silent fallback this whole guard exists to
   * remove.
   *
   * C-12 (session 4): this field is now VESTIGIAL to the security check
   * itself — kept required so the frontend contract and the mandatory-field
   * test in the route's tests don't change, but `assertPayloadMatchesProvetTotal` is called
   * with a value independently re-fetched from Provet
   * (`resolveConsultationInvoiceTotal`), not with this one. A client can no
   * longer make the check pass by sending an `expectedTotal` that merely
   * agrees with a wrong `items` array — the whole point of C-12.
   */
  expectedTotal: z.number().finite().max(1e12),
  payload: siigoInvoicePayloadSchema,
  /**
   * C-15. The human confirmation from QuickEditDrawer's checkbox — never
   * inferred, never defaulted to true. On its own this does NOT skip
   * `assertPayloadMatchesProvetTotal`: it only asks the server to check
   * whether skipping is honest (see `hasRealCreditNote` in the route). A client
   * sending `true` on an ordinary consultation with no credit note gets
   * exactly the same `EmissionTotalMismatchError` as before — this field
   * cannot, by itself, replicate what C-12 already closed.
   */
  netConfirmed: z.boolean().default(false),
  /**
   * Task 4.3 (§6.2-B) — what only the browser knows (form snapshot, patient
   * name), for the history row the server now writes. Display only: nothing
   * here decides a claim, and `paidAmount`/`identificationNumber` are
   * overwritten from `payload`. Optional so a cached old client (which does not
   * send it) still emits; a malformed `formSnapshot` → the route's Zod 400,
   * before any claim. `patientName` never blocks (§6.2-B compuerta §1B): blank,
   * over-long or not a string → dropped (stored as NULL).
   */
  history: historySnapshotSchema
    .extend({ patientName: historySnapshotSchema.shape.patientName.catch(undefined) })
    .optional(),
});
