import { z } from "zod";
import { hasMaxDecimals, sanitizedText } from "./provet";
import { identificationTypeBySiigoCode, SIIGO_ID_TYPE_CODES } from "@/mappers/identificationTypes";
import { computeNitCheckDigit } from "@/mappers/nitCheckDigit";
import { FISCAL_RESPONSIBILITY_CODES, isListedCity } from "@/mappers/customerFiscalCatalog";
import { initialDianRecord, stampReadOf } from "@/mappers/dianIdentifier";

/** Siigo document type discriminator (Factura de Venta, Nota Crédito, ...). */
export const siigoDocumentTypeSchema = z.object({ id: z.number().int().positive() });

export const siigoProductSchema = z.object({
  id: z.string().trim().min(1),
  code: z.string().trim().min(1).max(50),
  name: sanitizedText({ max: 200 }),
  // Accept Siigo's real field, but don't fail parsing when it's absent/differently-shaped.
  tax_classification: z.string().trim().optional(),
  /**
   * Taxes configured on the product in Siigo Nube.
   *
   * Siigo does NOT apply them on its own: an invoice line without an explicit
   * `items.taxes` is stored with zero tax, even when the product is
   * `tax_classification: "Taxed"` with IVA 19%. Verified against the live API —
   * a 19% product billed at 100 came back as total 100.00, no tax line.
   *
   * A Colombian electronic invoice must break the IVA out, so these ids are
   * carried through to the invoice payload. Optional because `Excluded` and
   * `Exempt` products legitimately have none.
   */
  taxes: z
    .array(
      z.object({
        id: z.number().int().positive(),
        name: z.string().optional(),
        type: z.string().optional(),
        percentage: z.number().optional(),
      }).passthrough(),
    )
    .optional(),
  unit: z.object({ code: z.string().optional(), name: z.string().optional() }).optional(),
  /**
   * Siigo's product status. `false` = deactivated in Siigo Nube: `fetchProducts` drops it so it can't be mapped.
   * Optional: a product without the field is kept (absence is not evidence of inactivity).
   */
  active: z.boolean().optional(),
  /**
   * H-18 — source of `tax_base` for gift lines (`price: 0`).
   *
   * OBSERVED against the real Siigo sandbox (`GET /v1/products`, 130
   * products, 2026-09-15): every product carrying `prices` at all has
   * exactly ONE entry with exactly ONE `price_list` item (`position: 1`).
   * 21 of 130 (~16%) have no `prices` key at all — common, not theoretical.
   * No multi-entry shape was ever observed, so it is deliberately left
   * unhandled here (typed as an array, which the mapper's fail-loud guard
   * rejects when it holds anything other than exactly one usable value)
   * rather than guessed at.
   */
  prices: z
    .array(
      z.object({
        currency_code: z.string().optional(),
        price_list: z
          .array(
            z.object({
              position: z.number().optional(),
              name: z.string().optional(),
              value: z.number(),
            }).passthrough(),
          )
          .optional(),
      }).passthrough(),
    )
    .optional(),
}).passthrough();

export const siigoPaymentTypeSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().trim().min(1).max(50),
  type: z.string().trim().min(1).max(50),
  active: z.boolean().optional().default(true),
  due_date: z.boolean().optional(),
});

export const siigoDocumentTypeCatalogEntrySchema = z.object({
  id: z.number().int().positive(),
  code: z.string().trim().min(1),
  name: sanitizedText(),
  description: z.string().trim().optional(),
  type: z.string().trim().min(1),
  active: z.boolean(),
}).passthrough();

export const siigoSellerSchema = z.object({
  id: z.number().int().positive(),
  username: z.string().trim().min(1).optional(),
  first_name: sanitizedText(),
  last_name: sanitizedText(),
  email: z.string().trim().optional(),
  active: z.boolean(),
  identification: z.string().trim().optional(),
});

/** Phone object shape Siigo expects nested under contacts[].phone (and customer-level phones[]). */
export const siigoPhoneSchema = z.object({
  indicative: z.string().trim().max(5).optional(),
  number: z.string().trim().min(1).max(20),
  extension: z.string().trim().max(10).optional(),
});

/** Siigo customer contact (invoice mail dispatch target when mail.send is true). */
export const siigoContactSchema = z.object({
  first_name: sanitizedText({ max: 100 }),
  last_name: sanitizedText({ max: 100 }),
  email: z.string().trim().max(254).email("Invalid contact email"),
  phone: siigoPhoneSchema.optional(),
});

/**
 * Official Siigo customer (Invoice + Customer - Create): flat identification + branch_office 0.
 *
 * Task 9.5 (§11.2-C) — the server's own check of the buyer's identification,
 * since the block is built in the browser (hallazgo D): `id_type` from the
 * catalog only, `identification` in that type's format, and for a NIT
 * (`31`) a `check_digit` that is mandatory and equal to the DIAN DV of the
 * number. A legitimate NIT cannot fail this: the DV is a function of the
 * number. Runs inside `invoiceRequestSchema`, i.e. a 400 before the claim.
 */
export const siigoCustomerSchema = z
  .object({
    person_type: z.enum(["Person", "Company"]),
    id_type: z
      .string()
      .trim()
      .refine((code) => SIIGO_ID_TYPE_CODES.includes(code), "id_type is not in the identification catalog"),
    identification: z
      .string()
      .trim()
      .min(1)
      .max(30)
      .regex(/^[A-Za-z0-9]+$/, "identification must be alphanumeric"),
    check_digit: z
      .string()
      .trim()
      .regex(/^\d$/, "check_digit must be a single digit")
      .optional(),
    branch_office: z.literal(0),
    name: z
      .array(sanitizedText({ max: 100 }))
      .min(1)
      .max(2),
    contacts: z.array(siigoContactSchema).min(1).optional(),
    /**
     * Task 9.10 (rama X, 9.2) — always sent: Siigo only reads them when it
     * creates the customer (an existing one ignores the body, `docs/apis/EVIDENCIA_APIS.md`
     * §1.14). Required and from the closed lists of 9.9 only, so a browser
     * cannot create a customer with an invented city (hallazgo D).
     */
    address: z.object({
      address: sanitizedText({ max: 256 }),
      city: z
        .object({
          country_code: z.string().trim(),
          state_code: z.string().trim(),
          city_code: z.string().trim(),
        })
        .refine(isListedCity, "address.city is not in the city list"),
    }),
    fiscal_responsibilities: z
      .array(z.object({ code: z.enum(FISCAL_RESPONSIBILITY_CODES) }))
      .min(1)
      .refine((rs) => new Set(rs.map((r) => r.code)).size === rs.length, "fiscal_responsibilities has repeated codes"),
  })
  .superRefine((customer, ctx) => {
    if (customer.person_type === "Company" && customer.name.length !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "Company customers must emit a single business-name element",
      });
    }
    if (customer.person_type === "Person" && customer.name.length !== 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "Person customers must emit [first names, last names]",
      });
    }
    const type = identificationTypeBySiigoCode(customer.id_type);
    if (!type) return; // already reported on id_type
    if (type.key !== "NIT") {
      // The DIAN check digit only exists for a NIT; Siigo must not receive one on a cédula.
      if (customer.check_digit !== undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["check_digit"], message: `check_digit only applies to a NIT (id_type ${customer.id_type})` });
      }
    }
    // A number the base regex already refused is reported once, not twice.
    if (/^[A-Za-z0-9]+$/.test(customer.identification) && !type.pattern.test(customer.identification)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["identification"],
        message: `identification does not match the format of id_type ${customer.id_type}`,
      });
      return;
    }
    if (type.key !== "NIT" || !type.pattern.test(customer.identification)) return;
    if (customer.check_digit === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["check_digit"], message: "check_digit is required for a NIT" });
    } else if (/^\d$/.test(customer.check_digit) && customer.check_digit !== computeNitCheckDigit(customer.identification)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["check_digit"], message: "check_digit does not match the NIT" });
    }
  });

/**
 * Official Siigo invoice line.
 *
 * `taxed_price` (VAT-inclusive) is sent INSTEAD of `price`, never alongside it.
 * Siigo's docs: "Precio con IVA incluido. Campo opcional. Si se envía,
 * reemplaza items.price."
 *
 * Why: Provet already returns tax-inclusive amounts (`invoicerow.sum_total`),
 * and the clinic's Siigo catalogue carries `tax_included: true` with IVA 5%
 * or 19% configured per product. Putting a VAT-inclusive figure into `price`
 * makes Siigo apply the product's tax ON TOP of tax already included — the
 * invoice comes out 5–19% over.
 *
 * Both are modelled so exactly one is present. Sending both would be the
 * dangerous case: if `taxed_price` were ever ignored, the stale `price` would
 * silently over-charge a legal document instead of failing. Omitting `price`
 * makes that failure loud and immediate.
 */
export const siigoInvoiceItemSchema = z
  .object({
    code: z.string().trim().min(1).max(50),
    description: sanitizedText({ max: 200 }),
    quantity: z.number().positive().max(1e6).refine((n) => hasMaxDecimals(n, 2), "Quantity max 2 decimals"),
    /**
     * Tax ids from the mapped Siigo product. Sent so the DIAN document breaks
     * the IVA out: combined with `taxed_price`, Siigo derives the taxable base
     * and the tax amount, leaving the total unchanged (verified: taxed_price
     * 119 + IVA 19% -> price 100, tax 19, total 119).
     */
    taxes: z.array(z.object({ id: z.number().int().positive() })).optional(),
    // H-4: official doc caps price/taxed_price at 6 decimals, not 2 — the
    // decimals cited elsewhere (`payments.value`, `advance_payment`,
    // `tax_base`) genuinely are 2, but `items.price` is not one of them
    // (docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md, confirmed at two separate doc
    // sections). Was latent while `toSiigoLine` forced `quantity: 1`; a
    // higher-precision unit price built any other way silently rejected a
    // valid payload.
    //
    // H-18: `price` is now `.nonnegative()` instead of `.positive()` — `0`
    // is the documented signal for a gift line (§3.8), always paired with
    // `tax_base`/`taxpayer` below. A normal line still never sends `price: 0`
    // alone; the refine below enforces that pairing.
    price: z.number().nonnegative().max(1e9).refine((n) => hasMaxDecimals(n, 6), "Price max 6 decimals").optional(),
    /** VAT-inclusive unit price. Siigo derives the base and the tax itself. */
    taxed_price: z.number().positive().max(1e9).refine((n) => hasMaxDecimals(n, 6), "Taxed price max 6 decimals").optional(),
    /**
     * H-18 — real declared value of a gift line (`price: 0`). DOC
     * (docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md §3.1/§3.8): "Obligatorio si price es
     * 0 (obsequios). Máx 11 enteros y 2 decimales." Never sent otherwise —
     * see the refine below.
     */
    tax_base: z.number().positive().max(1e11).refine((n) => hasMaxDecimals(n, 2), "tax_base max 2 decimals").optional(),
    /**
     * H-18 — who absorbs the IVA of a gift line. DOC: only `"Customer"` or
     * `"Company"`. Fixed to `"Company"` by the mapper (the clinic gives the
     * item away; nothing suggests the customer should carry its tax), but
     * modelled as the documented enum rather than a hardcoded literal so a
     * future caller isn't silently constrained beyond what Siigo allows.
     */
    taxpayer: z.enum(["Customer", "Company"]).optional(),
  })
  .refine((i) => (i.price === undefined) !== (i.taxed_price === undefined), {
    message: "Each item must carry exactly one of price or taxed_price, never both and never neither",
    path: ["taxed_price"],
  })
  .refine((i) => i.price !== 0 || (i.tax_base !== undefined && i.taxpayer !== undefined), {
    message: "A gift line (price: 0) must carry both tax_base and taxpayer — Siigo has no other way to know what was given away",
    path: ["tax_base"],
  })
  .refine((i) => i.price === 0 || (i.tax_base === undefined && i.taxpayer === undefined), {
    message: "tax_base/taxpayer only apply to a gift line (price: 0) — a normal priced line must not carry them",
    path: ["tax_base"],
  });

/** Official Siigo invoice payment: numeric payment-type id + COP value. */
export const siigoPaymentSchema = z.object({
  id: z.number().int().positive(),
  value: z.number().positive().max(1e12).refine((n) => hasMaxDecimals(n, 2), "Value max 2 decimals"),
  /** P4/A2 T5 — mandatory when the form manages a due date (credit). [DOC] API_SIIGO_REFERENCIA_COMPLETA.md:406. */
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "due_date must be YYYY-MM-DD").optional(),
});

/**
 * Task 10.13 (§12.2-E) — the one rule for `mail.send` on every document this
 * app sends to Siigo. Siigo emails the customer when `mail.send` is true
 * (default `false`, `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` §3.1):
 *  - without `stamp.send` the document has no DIAN validity (sandbox), so the
 *    customer would receive a copy of a non-invoice;
 *  - without a contact the customer has no address to receive it, and Siigo
 *    documents `customer_settings` («el tercero debe tener contactos creados»,
 *    `docs/apis/EVIDENCIA_APIS.md` §1.11).
 */
export function mailSendFor(stampSend: boolean, hasContact: boolean): boolean {
  return stampSend && hasContact;
}

/** 10.13 — "the customer has a contact", as the invoice payload states it (mapper and server share it). */
export function customerHasContact(customer: { contacts?: readonly unknown[] }): boolean {
  return (customer.contacts?.length ?? 0) > 0;
}

/**
 * 10.13 — a credit note (total or partial) carries no `customer`: Siigo sends it
 * to the customer of the invoice it reverses, an invoice this app emitted with
 * the drawer's mandatory email (T9) as its contact. The contact is therefore
 * inherited, not re-read (a `GET /v1/customers` per annulment was ruled out,
 * decision of 2026-10-12). Risk kept open in AUDIT_REPORT §H: an existing
 * third party with no contacts in Siigo (body ignored, `docs/apis/EVIDENCIA_APIS.md`
 * §1.14) ⇒ `customer_settings`, a 4xx with nothing created.
 */
export const CREDIT_NOTE_CUSTOMER_HAS_CONTACT = true;

/** Official Siigo POST /v1/invoices payload — no `total` key at the root. */
export const siigoInvoicePayloadSchema = z.object({
  document: siigoDocumentTypeSchema,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
  customer: siigoCustomerSchema,
  seller: z.number().int().positive(),
  items: z.array(siigoInvoiceItemSchema).min(1),
  payments: z.array(siigoPaymentSchema).min(1),
  /**
   * Free-text note stored on the Siigo document and returned by
   * GET /v1/invoices. Carries the emission marker that makes reconciliation
   * possible after an ambiguous failure — Siigo offers no other way to ask
   * "does a document already exist for this consultation?". Also gives the
   * clinic traceability back to Provet inside their own Siigo Nube.
   */
  observations: z.string().max(4000).optional(),
  stamp: z.object({ send: z.boolean().default(false) }),
  mail: z.object({ send: z.boolean().default(false) }),
}).superRefine((p, ctx) => {
  // P4/A2 T5 — «Solo se permite UN medio con vencimiento» ([DOC] API_SIIGO_REFERENCIA_COMPLETA.md:404, :408).
  if (p.payments.filter((pay) => pay.due_date !== undefined).length > 1) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["payments"], message: "only one payment may carry due_date" });
  }
  // 10.13 — the server's own check (the payload is built in the browser):
  // `mailSendFor` is the most `mail.send` may be. Part of `invoiceRequestSchema`,
  // so a violation is a 400 before the claim.
  if (p.mail.send && !mailSendFor(p.stamp.send, customerHasContact(p.customer))) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["mail", "send"],
      message: p.stamp.send
        ? "mail.send requires at least one customer contact"
        : "mail.send requires stamp.send: a document without DIAN stamp is never emailed to the customer",
    });
  }
});

/**
 * Siigo's raw POST /v1/invoices response.
 *
 * OBSERVED (Siigo sandbox, real API call): an unstamped invoice does not send
 * `stamp: null` — it does not send `stamp` AT ALL. The key is simply absent.
 * The root keys that do come back are: balance, cost_center, customer, date,
 * document, id, items, mail, metadata, name, number, observations, payments,
 * prefix, public_url, seller, total.
 *
 * NOT OBSERVED: a populated `stamp` carrying a CUFE. Nobody on this project
 * has seen one. A POST with `stamp.send: true` was refused with
 * `{"Code":"document_settings","Message":"The send cannot be used, you must
 * verify the document settings","Params":["stamp.send"]}`.
 *
 * CORRECTION (2026-09-07): an earlier version of this comment explained that
 * refusal by claiming every sandbox document type is
 * `electronic_type: "NoElectronic"`. THAT WAS FALSE. Measured against a real
 * `GET /v1/document-types`: FV returns 72 ElectronicInvoice, 1
 * ContingencyInvoice, 1 ExportInvoice and 191 NoElectronic; NC returns 19
 * ElectronicCreditNote and 37 NoElectronic. Most are `active: true`.
 * Electronic types DO exist in the sandbox.
 *
 * What is still UNKNOWN is which of them, if any, belongs to this account. The
 * Siigo sandbox is shared / multi-tenant, so that catalogue lists other
 * companies' document types; existence does not imply this account may emit
 * against them. One suspicious candidate is `id=30640, code=312,
 * "prueba fac elec"`, which is `NoElectronic` — if that is the mapped
 * `documentTypeId`, the `document_settings` error is explained by pointing at
 * a non-electronic type rather than by any sandbox limitation. Siigo's own
 * documentation lists `document_settings` as the generic "a parameter you sent
 * is not configured on this voucher" error (seller-per-item, cost centre,
 * automatic numbering, discounts, decimals) and never mentions electronic
 * type at all, so the cause remains undetermined.
 *
 * Do NOT swap `documentTypeId` for one off that global list: emitting against
 * another tenant's type would burn their consecutive number.
 *
 * The inner fields below (cufe, cude, status, observations, errors) are
 * modelled from Siigo's DOCUMENTATION, not from a response we have inspected.
 * They stay unverified until a stamped document is captured — via the clinic's
 * production credentials and documentTypeId 60345, or sooner if one of the
 * sandbox electronic types turns out to belong to this account. Treat their
 * exact names and types as a hypothesis.
 *
 * `.nullish()` rather than `.optional()`: `.optional()` would already cover
 * the observed absent-key case, and `.nullable()` alone would NOT. `.nullish()`
 * covers both, which matters because a rejection here is not a harmless
 * validation error — the POST has already succeeded at that point, so
 * `POST /api/invoices` classifies the failure as ambiguous and pins the
 * emission claim to `unknown`, blocking a consultation whose invoice exists.
 * Accepting a null we have never seen costs nothing; rejecting one would cost
 * a wedged consultation.
 *
 * `status` is deliberately NOT an enum: an unrecognised DIAN state must not
 * make the document unparseable. Narrowing happens downstream in
 * `mapSiigoInvoiceStatus`.
 */
export const siigoInvoiceRawResponseSchema = z.object({
  id: z.string().trim().min(1),
  number: z.number().int().optional(),
  name: z.string().trim().max(50).optional(),
  stamp: z.object({
    status: z.string().trim().nullish(),
    cufe: z.string().trim().nullish(),
    cude: z.string().trim().nullish(),
    observations: z.string().nullish(),
    errors: z.string().nullish(),
  }).nullish(),
}).passthrough();

/**
 * Flattened shape this app's UI/history layer consumes (cufe/status/observations
 * at root). Audit 2026-11-04 (F-13): `status`/`cufe` follow the DIAN refresher's
 * rule (`initialDianRecord`): `Accepted` only WITH its CUFE, everything else not
 * `Rejected` is `Draft` (re-read by the DIAN pass when stamped). The raw value
 * stays readable in `stamp`.
 */
export const siigoInvoiceResponseSchema = siigoInvoiceRawResponseSchema.transform((raw) => {
  const record = initialDianRecord("invoice", stampReadOf(raw.stamp));
  return { ...raw, cufe: record.identifier, status: record.status, observations: raw.stamp?.observations ?? undefined };
});

export const siigoErrorSchema = z.object({
  code: z.string().trim().min(1).max(50),
  message: z.string().trim().min(1).max(500),
});

export type SiigoDocumentType = z.infer<typeof siigoDocumentTypeSchema>;
export type SiigoProduct = z.infer<typeof siigoProductSchema>;
export type SiigoPaymentType = z.infer<typeof siigoPaymentTypeSchema>;
export type SiigoDocumentTypeCatalogEntry = z.infer<typeof siigoDocumentTypeCatalogEntrySchema>;
export type SiigoSeller = z.infer<typeof siigoSellerSchema>;
export type SiigoContact = z.infer<typeof siigoContactSchema>;
export type SiigoCustomer = z.infer<typeof siigoCustomerSchema>;
export type SiigoInvoiceItem = z.infer<typeof siigoInvoiceItemSchema>;
export type SiigoPayment = z.infer<typeof siigoPaymentSchema>;
export type SiigoInvoicePayload = z.infer<typeof siigoInvoicePayloadSchema>;
export type SiigoInvoiceResponse = z.infer<typeof siigoInvoiceResponseSchema>;
export type SiigoError = z.infer<typeof siigoErrorSchema>;