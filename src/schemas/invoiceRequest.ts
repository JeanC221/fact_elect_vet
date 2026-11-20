import { z } from "zod";
import { siigoInvoicePayloadSchema } from "@/schemas/siigo";
import { historySnapshotSchema } from "@/mappers/invoiceHistory";
import { byNumber } from "@/mappers/siigoExternalMatch";
import { documentKeySchema } from "@/mappers/documentKey";
import { heldNoun } from "@/mappers/emissionDocument";

/**
 * F.8a — most FVs one 409 `external_invoice_match` names, and one request may
 * confirm. A live search over one customer's ±1 day at one total stays far
 * below it; the generic document (consumidor final, Q5) is the case it bounds.
 */
export const MAX_EXTERNAL_MATCHES = 50;

/** E.2 — the two emission buttons (§22.3). `direct` is the queue's «Facturar» without the drawer. */
export const INVOICE_ORIGINS = ["drawer", "direct"] as const;
export type InvoiceOrigin = (typeof INVOICE_ORIGINS)[number];

/** An FV name as Siigo returns it (`FV-3-19861`), echoed back by the client: printable, no control characters. */
const externalInvoiceNameSchema = z.string().trim().min(1).max(60).regex(/^[^\p{Cc}]+$/u);

/**
 * Emission request. Plan V · V2.3 (D-1/D-3): `documentKey` — the queue row's
 * key, Provet's `invoice_number` of the Finalized invoice — is the key of the
 * claim, the history row, the audit and the Siigo marker; only an 11-digit
 * number passes (a draft key, a consultation-without-invoice key or a bare
 * consultation id is a 400 before anything is read). `invoiceId` and
 * `consultationId` are Provet's ids (D-2): the consultation is what the route
 * reads Provet by, and the invoice it finds there must carry this id AND this
 * number (`assertEmissionDocument`) — none of the three is trusted alone.
 * Without them the server cannot tell whether this sale has already been
 * stamped at the DIAN, which is the whole point of the route's claim. A bare
 * Siigo payload is rejected with 400 rather than silently emitted unlinked.
 *
 * Lives outside `src/app/api/invoices/route.ts` (task 3.3) because the audit
 * describer (`describeInvoiceEmit`) re-checks it: a request that fails it was
 * refused before any claim, and a route file cannot export arbitrary names.
 */
export const invoiceRequestSchema = z.object({
  documentKey: documentKeySchema,
  invoiceId: z.string().trim().min(1).max(100),
  /** V1.5 — `null` = a counter sale (no consultation, D-2): the route reads it by `invoiceId` and checks it is one. */
  consultationId: z.string().trim().min(1).max(100).nullable(),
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
  /**
   * F.8a (§19.2-B) — the Siigo FVs the user checked by hand («Revisé Siigo
   * Nube: esta consulta no está en …») after a 409 `external_invoice_match`,
   * echoed back exactly as that 409 named them. Never inferred, never
   * defaulted: absent = nothing confirmed. On its own it skips nothing — the
   * route re-runs the live search on every request and emits only when this
   * set is EQUAL to what it finds now (`unconfirmedExternalMatches`). Optional
   * so a cached old client still emits a consultation with no match.
   */
  confirmedExternalMatches: z.array(externalInvoiceNameSchema).max(MAX_EXTERNAL_MATCHES).optional(),
  /**
   * E.2 (§22.6) — which button sent this: the drawer's «Emitir» or the
   * queue's direct «Facturar». Declared by the browser, so it serves to
   * MEASURE, never to control: the only rules that read it are stricter for
   * `direct` (the server switch, and `netConfirmed` refused), never laxer.
   * Absent = `drawer`, so a cached old client keeps emitting as before.
   */
  origin: z.enum(INVOICE_ORIGINS).default("drawer"),
});

/**
 * F.8a — does the user's confirmation cover the live search? `found` = the FV
 * names the route's live Siigo search matched now; `confirmed` = the request's
 * `confirmedExternalMatches`. Pure. Returns `null` when the emission may go on:
 * nothing found, or the confirmed set is exactly the found one (order and
 * repeats ignored). Otherwise the sorted found set, for the 409.
 *
 * Equality, not «covers»: a confirmation is about the FVs the dialog showed.
 * A new FV that appeared since (R-F9, hand-billed meanwhile) re-asks; so does
 * one that vanished, since the user confirmed a picture that is no longer
 * Siigo's. A confirmation with nothing found is ignored, never an error.
 */
export function unconfirmedExternalMatches(found: readonly string[], confirmed: readonly string[] | undefined): string[] | null {
  const now = new Set(found.map((n) => n.trim()));
  if (now.size === 0) return null;
  const seen = new Set((confirmed ?? []).map((n) => n.trim()));
  const equal = seen.size === now.size && [...now].every((n) => seen.has(n));
  return equal ? null : [...now].sort(byNumber);
}

export const EXTERNAL_INVOICE_MATCH_CODE = "external_invoice_match";

/**
 * F.8a — body of the 409 `external_invoice_match`: what the drawer's dialog
 * (F.8, mockup F-09) shows and echoes back. Only the FV's number, day and
 * total: the customer is the drawer's own, and no Siigo document leaves the
 * server (R-F8). `matches` is the whole found set, never truncated — a set the
 * client cannot echo in full could never be confirmed, so the route must
 * refuse a larger one with another code instead of cutting it here.
 */
export const externalInvoiceMatchSchema = z.object({
  name: externalInvoiceNameSchema,
  /** Siigo elaboration day `yyyy-MM-dd` (the listing has no time, EVIDENCIA §1.19). */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  total: z.number().finite(),
});
export type ExternalInvoiceMatch = z.infer<typeof externalInvoiceMatchSchema>;

export const externalInvoiceMatchErrorSchema = z.object({
  error: z.object({
    code: z.literal(EXTERNAL_INVOICE_MATCH_CODE),
    message: z.string().min(1),
    matches: z
      .array(externalInvoiceMatchSchema)
      .min(1)
      .max(MAX_EXTERNAL_MATCHES)
      .refine((m) => new Set(m.map((x) => x.name)).size === m.length, "FV repetida"),
  }),
});
export type ExternalInvoiceMatchError = z.infer<typeof externalInvoiceMatchErrorSchema>;

/** F.8a — the 409's text. Names sorted as the dialog lists them; nothing was sent and nothing is held. */
export function externalInvoiceMatchMessage(subject: string, names: readonly string[]): string {
  const list = [...names].sort(byNumber).join(", ");
  const which = names.length === 1 ? `la factura ${list}` : `las facturas ${list}`;
  return (
    `Siigo ya tiene ${which} del mismo cliente, por el mismo total y de esos días, para ${subject}. ` +
    "Revise en Siigo Nube si esta venta ya está facturada antes de emitir. " +
    `No se envió nada a Siigo y la ${heldNoun(subject)} no quedó bloqueada.`
  );
}

/**
 * Build the 409 body. Throws on an empty set (the route only answers it with a
 * match) or one over `MAX_EXTERNAL_MATCHES` (see the schema): both are route
 * bugs, never a reason to emit.
 */
/** `subject`: `emissionSubject` (V1.5) — «la consulta #…» or «la venta de mostrador …». */
export function externalInvoiceMatchError(subject: string, matches: readonly ExternalInvoiceMatch[]): ExternalInvoiceMatchError {
  const sorted = [...matches].sort((a, b) => byNumber(a.name, b.name));
  return externalInvoiceMatchErrorSchema.parse({
    error: {
      code: EXTERNAL_INVOICE_MATCH_CODE,
      message: externalInvoiceMatchMessage(subject, sorted.map((m) => m.name)),
      matches: sorted,
    },
  });
}
