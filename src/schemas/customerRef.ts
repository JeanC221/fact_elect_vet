import { z } from "zod";
import { identificationTypeBySiigoCode, SIIGO_ID_TYPE_CODES } from "@/mappers/identificationTypes";
import { computeNitCheckDigit } from "@/mappers/nitCheckDigit";

/**
 * Plan CE · CE2 — the buyer's identification, as the invoice states it (task 9.5,
 * §11.2-C): shared by the full customer block (`siigoCustomerSchema`) and the
 * «solo referencia» one below, so both refuse exactly the same documents.
 * `id_type` from the catalog only, `identification` in that type's format, and
 * for a NIT (`31`) a mandatory `check_digit` equal to the DIAN DV of the number.
 */
export const siigoIdentificationShape = {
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
};

type Identification = { id_type: string; identification: string; check_digit?: string };

/** 9.5 — the rules between the three fields (format per type, DV only and always on a NIT). */
export function refineIdentification(customer: Identification, ctx: z.RefinementCtx): void {
  const type = identificationTypeBySiigoCode(customer.id_type);
  if (!type) return; // already reported on id_type
  if (type.key !== "NIT" && customer.check_digit !== undefined) {
    // The DIAN check digit only exists for a NIT; Siigo must not receive one on a cédula.
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["check_digit"], message: `check_digit only applies to a NIT (id_type ${customer.id_type})` });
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
}

/**
 * Plan CE §1 — the customer of an invoice to a third party that already exists
 * in Siigo WITH an email: its document and nothing else of the full block.
 * Siigo documents `identification` as the only required customer field («Debe
 * existir y estar activo», `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md:366-367`,
 * H1) and ignores the block of an existing third party (EVIDENCIA §1.14, H2).
 *
 * `contacts` holds exactly the email Siigo already has (H4, P-CE2): it exists
 * so that `mail.send` stays true under rule 10.13; without it there is no
 * variant (the drawer sends the full body). Strict: a name, an address or any
 * other field of the full block makes it a 400, never a half body (§3).
 * Accepted by the route only with `CUSTOMER_ID_ONLY_ENABLED` (P-CE1).
 */
export const siigoCustomerRefSchema = z
  .object({
    ...siigoIdentificationShape,
    contacts: z.array(z.object({ email: z.string().trim().max(254).email("Invalid contact email") }).strict()).length(1),
  })
  .strict()
  .superRefine(refineIdentification);

export type SiigoCustomerRef = z.infer<typeof siigoCustomerRefSchema>;

/** CE2 — the variant is the customer without `person_type` (the full block always carries it). */
export function isCustomerRef<C extends object>(customer: C | SiigoCustomerRef): customer is SiigoCustomerRef {
  return !("person_type" in customer);
}

/** Any of these marks a full block (so its own error names what is missing, e.g. `person_type`). */
const FULL_ONLY_KEYS = ["person_type", "name", "address", "fiscal_responsibilities"] as const;

/**
 * CE2 — `payload.customer`: the full block or the reference, chosen by the
 * presence of any full-only field, never both. Not a `z.union`: a union would turn
 * every error of the full block into one generic «invalid input», while this
 * keeps its own paths and messages (`customer.address`, …) exactly as before.
 * Takes the full schema as an argument so this file does not import `siigo.ts`.
 */
export function invoiceCustomerSchema<Full extends z.ZodType<object>>(full: Full) {
  return z.unknown().transform((value, ctx): z.output<Full> | SiigoCustomerRef => {
    const isFull = typeof value !== "object" || value === null || FULL_ONLY_KEYS.some((k) => k in value);
    const parsed = isFull ? full.safeParse(value) : siigoCustomerRefSchema.safeParse(value);
    if (parsed.success) return parsed.data;
    for (const issue of parsed.error.issues) ctx.addIssue({ ...issue });
    return z.NEVER;
  });
}
