import { z } from "zod";

export function provetPaginatedSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    count: z.number().int().nonnegative().catch(0),
    /**
     * Audit 2026-11-04 — no `.url().catch(null)`: a `next` the validator disliked
     * became `null` and the paginated read stopped SILENTLY (rows missing, billed
     * short). `firstPage` checks it (`sameOriginNext`) and fails loudly instead.
     */
    next: z.string().nullable(),
    previous: z.string().nullable().catch(null),
    results: z.array(item),
  });
}

const rel = z.coerce.string().trim().min(1);
/** Tolerant text field: numbers → string, null/undefined/missing → "". */
const txt = z.preprocess((v) => (v == null ? "" : String(v)), z.string().trim());

/**
 * Audit 2026-11-04 (F-05) — an amount or quantity Provet omits, or sends as
 * null or "", reads `null`: never a fabricated 0 or 1 (C-17's class, and the
 * `cufe: ""` example of `.claude/CLAUDE.md`). A non-numeric string still fails
 * the page, as before. Each consumer that needs the value refuses by name
 * (`provetInvoiceTotal`, `analyzeProvetCreditNote`).
 */
const optionalNumber = z.preprocess((v) => (v === undefined || v === "" ? null : v), z.coerce.number().nullable());

export const provetConsultationRawSchema = z
  .object({
    id: rel,
    client: rel.nullable().catch(null),
    patients: z.array(rel).catch([]),
    consultation_items: z.array(rel).catch([]),
    invoice: rel.nullable().catch(null),
    status: txt,
    started: txt.nullable().catch(null),
    finished: txt.nullable().catch(null),
    ended: txt.nullable().catch(null),
    created: txt,
    modified: txt,
  })
  .passthrough();

export const provetClientRawSchema = z
  .object({
    id: rel,
    url: z.string().nullable().catch(null),
    firstname: txt,
    lastname: txt,
    organization_name: txt,
    customer_type: txt.nullable().catch(null),
    id_number: txt.nullable().catch(null),
    vat_number: txt.nullable().catch(null),
    email: txt.nullable().catch(null),
    street_address: txt.nullable().catch(null),
    city: txt.nullable().catch(null),
    country: z
      .object({ code: z.string().nullable().catch(null), name: z.string().nullable().catch(null) })
      .nullable()
      .catch(null),
  })
  .passthrough();

export const provetPatientRawSchema = z
  .object({
    id: rel,
    url: z.string().nullable().catch(null),
    client: rel.nullable().catch(null),
    name: txt,
    species: txt,
    breed: txt.nullable().catch(null),
  })
  .passthrough();
  
export const provetPhoneNumberRawSchema = z
  .object({
    id: z.coerce.string(),
    client: rel.nullable().catch(null),
    type_code: z.coerce.number().catch(0),
    phone_number: txt,
    is_secondary_owners_phone_number: z.boolean().catch(false),
  })
  .passthrough();

export const provetInvoiceRawSchema = z
  .object({
    id: rel,
    url: z.string().nullable().catch(null),
    status: txt,
    /** Without VAT (`docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md`): never a stand-in for `total_with_vat`. */
    total: optionalNumber,
    total_vat: optionalNumber,
    /** With VAT: the header every check compares against (C-11/C-12). `null` = Provet did not say. */
    total_with_vat: optionalNumber,
    consultation: rel.nullable().catch(null),
    /**
     * C-1 — `true` on a Provet credit note. Provet has no document-type field:
     * `credit_note` is a plain boolean and the amounts are SIGNED, not
     * absolute. Measured 2026-09-11 over the 52 invoices of the tenant, the
     * `invoice` object exposes 45 keys and none is a type discriminator.
     */
    credit_note: z.boolean().catch(false),
    /**
     * V1.1 — `true` on a counter sale (venta de mostrador: `consultation: null`
     * and no patient). Measured 2026-11-20 on production: a plain boolean,
     * `countersale__is=true` filters it (47/47). REQUIRED, with no `.catch`:
     * an absent or non-boolean value must not read as `false`, or a sale would
     * pass for a consultation-less invoice and vanish from the queue.
     */
    countersale: z.boolean(),
    /**
     * C-1 — the consultation this document reverses. A Provet credit note
     * always carries `consultation: null`, which is why the whole document
     * used to fall out of the queue; the link lives here instead.
     *
     * Measured 2026-09-11 over all 52 invoices: populated on credit notes
     * only, never on an ordinary invoice, and in the 6 credit notes that reach
     * a consultation it resolves to the same one as walking
     * `credit_note_original_invoice -> invoice -> consultation`. The other 2
     * (13 and 14) are null here AND null through that walk, because they
     * credit documents that have no consultation at all. One hop, no fallback.
     */
    original_consultation: rel.nullable().catch(null),
    client: rel.nullable().catch(null),
    invoice_number: txt.nullable().catch(null),
    /** Corte C — part of the invoice-row cache fingerprint (`invoiceRowCache.ts`). */
    modified: z.string().nullish().catch(null),
    /**
     * F.2 — the moment the invoice was finalized (EVIDENCIA §2.15). Kept raw:
     * `parseFinalizedAt` (billingCutoff.ts) decides whether it is a usable
     * instant. Anything that is not a string reads as absent (`unknown`).
     */
    invoice_date: z.string().nullish().catch(null),
    /**
     * V8.2 — URL of the invoice this credit note reverses (measured: present on
     * 70/70 NC, H-14). V8.3/V8.5 join on it to tell a consultation from a counter
     * sale. Like `invoice_date`, absent reads `undefined` and a malformed value `null`; the refinement below then fails
     * loudly when the document is a credit note. Optional on ordinary invoices.
     */
    credit_note_original_invoice: z.string().trim().nullish().catch(null),
  })
  .passthrough()
  .superRefine((invoice, ctx) => {
    if (invoice.credit_note && !invoice.credit_note_original_invoice) {
      ctx.addIssue({
        code: "custom",
        path: ["credit_note_original_invoice"],
        message: "Una nota crédito de Provet debe traer credit_note_original_invoice (enlace a la factura original).",
      });
    }
  });

export const provetConsultationItemRawSchema = z
  .object({
    url: z.string().nullable().catch(null),
    consultation: rel.nullable().catch(null),
    patient: rel.nullable().catch(null),
    code: txt,
    name: txt,
    quantity: optionalNumber,
    price: optionalNumber,
    price_with_vat: optionalNumber.catch(null),
    vat_percentage: optionalNumber,
    hide_on_consultation: z.boolean().catch(false),
    type_code: z.coerce.number().nullable().catch(null),
    usage_size: z.coerce.number().nullable().catch(null),
    usage_type: z.coerce.number().nullable().catch(null),
    is_dispense_fee_item: z.boolean().catch(false),
  })
  .passthrough();

/**
 * A row of a Provet INVOICE — the billing record, as opposed to
 * `consultationitem`, which is the clinical record.
 *
 * These two are not interchangeable, and using the wrong one silently
 * mis-bills. Verified against a live Provet tenant: for 19 of 33 consultations,
 * `sum(consultationitem.price_with_vat * quantity)` did NOT equal the invoice
 * total, in both directions (one consultation billed 694 too little, another
 * 1860 too much). `sum(invoicerow.sum_total)` matched `invoice.total_with_vat`
 * for 33 of 33.
 *
 * The reason is `quantity`: for a dispensed medication it is the fraction of a
 * package consumed (0.05 of a vial), NOT a billable count. Provet derives the
 * charge from `dosage_units`, `usage_size` and `invoicable_units` and writes
 * the result to `sum_total`. Multiplying `quantity * price` reproduces none of
 * that. `invoicerow` also carries rows that have no `consultationitem` at all
 * (dispensing fees), which no amount of recalculation could recover.
 *
 * Rule: the line amount is READ from `sum_total`, never computed.
 *
 * Note there is no `code` field — the stable product identifier is the id in
 * the `item` URL (`.../item/74/`).
 */
/**
 * H-16 — an entry of Provet's master catalog, `GET /item/`.
 *
 * `/item/` is the polymorphic BASE of the six type endpoints (`/medicine/`,
 * `/procedure/`, `/supply/`, `/food/`, `/laboratoryanalysis/`,
 * `/laboratoryanalysispanel/`): measured 2026-09-18, its 176 ids are exactly
 * the union of theirs, and every endpoint exposes `polymorphic_ctype`. So one
 * call covers the whole catalog and `type_code` classifies each row without
 * touching the other six — which matters because H-15 already measures the
 * queue degrading against Provet's rate limit.
 *
 * Only the fields the mapping screen uses are declared; `.passthrough()` keeps
 * the rest. The type-specific columns (`active_substance`, `dispense_fee`,
 * `unit`, …) do NOT exist on the base and are not available here.
 *
 * `archived` and `hide_on_consultation` are NULLABLE on purpose rather than
 * defaulted to `false`. If Provet stops sending one, `null` says "it did not
 * say", and the UI paints no badge; defaulting to `false` would state that an
 * item is active on no evidence. A badge is not fiscal data, so this does not
 * fail the whole fetch — but it does not invent the answer either.
 */
export const provetCatalogItemRawSchema = z
  .object({
    id: rel,
    code: txt,
    name: txt,
    type_code: z.coerce.number().int().nullable().catch(null),
    archived: z.boolean().nullable().catch(null),
    hide_on_consultation: z.boolean().nullable().catch(null),
  })
  .passthrough();

export const provetInvoiceRowRawSchema = z
  .object({
    url: z.string().nullable().catch(null),
    invoice: rel.nullable().catch(null),
    item: rel.nullable().catch(null),
    name: txt,
    /** `null` = not sent. Display-only on an invoice (billed as one unit, `toSiigoLine`); a credit note refuses it. */
    quantity: optionalNumber,
    price: optionalNumber,
    price_with_vat: optionalNumber.catch(null),
    vat_percentage: optionalNumber,
    /**
     * Authoritative tax-inclusive line amount. The only field to bill from.
     *
     * No `.default(0)`: measured live against the sandbox tenant (223 of 223
     * invoicerows, 2026-09-15, ver docs/apis/EVIDENCIA_APIS.md), zero rows omit this
     * key. A future row missing it fails loudly instead of fabricating a
     * `0` that would under-bill silently — `0` is still accepted when the
     * key IS present (legitimate discount/adjustment rows, see C-2).
     */
    sum_total: z.coerce.number(),
    sum: optionalNumber,
    sum_vat: optionalNumber,
    /**
     * C-19 — on a credit-note row, the ordinary-invoice row it credits (URI,
     * `docs/apis/EVIDENCIA_APIS.md §2.8(a)`; documented in `docs/apis/API_PROVET_CLOUD_GUIAS.md
     * §1.4`, set explicitly by `partial_refund/`). `null` on ordinary rows.
     * `.catch(null)` is safe HERE and only here: a malformed value degrades to
     * "no link", which `analyzeProvetCreditNote` refuses loudly
     * (`missing_credited_row`) — it can never be silently read as a real link.
     *
     * Absent key → `null` via the preprocess, NOT through `rel` directly:
     * `rel` is `z.coerce.string()`, which turns `undefined` into the literal
     * string `"undefined"` — a fabricated link that passes `min(1)`. Caught by
     * this field's own red-phase test (2026-09-22). The other `rel` fields
     * share that latent behavior for missing keys; not changed here (C-19
     * scope), registered in PROJECT_STATE.
     */
    credited_invoicerow: z.preprocess((v) => (v === undefined ? null : v), rel.nullable()).catch(null),
  })
  .passthrough();

export type ProvetConsultationRaw = z.infer<typeof provetConsultationRawSchema>;
export type ProvetClientRaw = z.infer<typeof provetClientRawSchema>;
export type ProvetPatientRaw = z.infer<typeof provetPatientRawSchema>;
export type ProvetInvoiceRaw = z.infer<typeof provetInvoiceRawSchema>;
export type ProvetConsultationItemRaw = z.infer<typeof provetConsultationItemRawSchema>;
export type ProvetInvoiceRowRaw = z.infer<typeof provetInvoiceRowRawSchema>;
export type ProvetPhoneNumberRaw = z.infer<typeof provetPhoneNumberRawSchema>;