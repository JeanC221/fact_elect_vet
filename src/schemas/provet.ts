import { z } from "zod";
import { IDENTIFICATION_TYPES, identificationTypes } from "@/mappers/identificationTypes";
import { parseNitInput, type NitParseError } from "@/mappers/nitCheckDigit";

/** Colombian identification document types — derived from the single catalog (task 9.4). */
export { identificationTypes };

const NIT_ERROR_MESSAGES: Record<NitParseError, string> = {
  bad_dv: "El dígito de verificación no corresponde al NIT",
  ambiguous: "NIT ambiguo: escríbalo con guion antes del dígito de verificación (ej. 900123456-8)",
  format: "NIT inválido: 3–13 dígitos, opcionalmente con guion y dígito de verificación",
};

/**
 * Task 9.4 — STRICT entry schema (form and emission): type from the catalog,
 * format per type, and for NIT a DV that matches (`parseNitInput`). Only for
 * what a person types now; stored data is read with
 * `identificationStoredSchema` (§11.1-C: tightening this must never make an
 * already-saved history row unreadable).
 */
export const identificationSchema = z
  .object({
    type: z.enum(identificationTypes),
    number: z.string().trim().min(1).max(30),
  })
  .superRefine(({ type, number }, ctx) => {
    if (type === "NIT") {
      const r = parseNitInput(number);
      if (!r.ok) ctx.addIssue({ code: z.ZodIssueCode.custom, message: NIT_ERROR_MESSAGES[r.code], path: ["number"] });
      return;
    }
    if (!IDENTIFICATION_TYPES[type].pattern.test(number)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Formato de ${type} inválido`,
        path: ["number"],
      });
    }
  });

/**
 * Task 9.4 — TOLERANT read schema for stored identifications (history
 * `formSnapshot`): type in the catalog (a superset of the legacy four) and any
 * non-empty text. No format nor DV check: rows written under older rules —
 * e.g. the NIT without DV the server stores — must keep loading.
 */
export const identificationStoredSchema = z.object({
  type: z.enum(identificationTypes),
  number: z.string().trim().min(1).max(30),
});

/**
 * N24 — `n * 10**decimals` can land a hair under an exact `x.5` boundary
 * (e.g. `1.005 * 100 === 100.49999999999999`), which `Math.round` then
 * rounds DOWN — wrong. `Number(`${n}e${decimals}`)` reparses the shifted
 * decimal literal as a string instead of computing the multiplication, which
 * doesn't drift. Shared primitive behind both `toCents` below and
 * `provetToSiigo.ts`'s `round2` (was duplicated as its own local trick).
 */
const shiftRound = (n: number, decimals: number): number => Math.round(Number(`${n}e${decimals}`));

/** n rounded to `decimals` decimal places, defeating the drift `shiftRound` documents above. */
export const roundTo = (n: number, decimals: number): number => Number(`${shiftRound(n, decimals)}e-${decimals}`);

/** O(1) cent-integer rounding to defeat float drift in total reconciliations. */
export const toCents = (n: number): number => shiftRound(n, 2);

/**
 * H-9 — the single source of truth for "what day is it in Colombia right
 * now", used to be reimplemented identically four times (`provetToSiigo.ts`,
 * `consultationQueue.ts`, `invoiceReconciliation.ts`,
 * `creditNoteReconciliation.ts`). Colombia has no DST, so a fixed IANA zone
 * is safe year-round. `Date#toISOString()` returns UTC, which is already the
 * next calendar day in Colombia for roughly 7pm–midnight COT — a DIAN
 * invoice date or a reconciliation window computed from it would silently
 * land on the wrong day.
 */
export const formatColombiaDate = (d: Date): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(d);

/** True when n has at most `max` decimal places (string-based, float-safe). */
export const hasMaxDecimals = (n: number, max: number): boolean => {
  if (!Number.isFinite(n)) return false;
  const frac = String(n).split(".")[1] ?? "";
  return frac.length <= max;
};

/**
 * Strip single quotes, typographic/smart quotes, unescaped double quotes and
 * ASCII control chars (XSS hardening, Siigo ^[^']+$). Smart quotes are replaced
 * with a clean space to avoid merging adjacent words, then collapsed.
 */
export const sanitizeText = (s: string): string =>
  s
    .replace(/[\u201C\u201D\u201E\u201F\u2018\u2019\u201A\u201B\u00AB\u00BB"'\u0000-\u001F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * A required, sanitised text field.
 *
 * The non-empty check is applied TWICE on purpose: once on the raw input and
 * again on the sanitised output. `sanitizeText` strips quotes and control
 * characters, so an input like `"''"` passes a plain `.min(1)` and comes out
 * as `""` — a schema whose own output its own schema rejects. That broke in
 * two directions:
 *
 *  - re-validating an already-parsed value (a route double-checking what a
 *    service validated) failed on data that had just been accepted;
 *  - an empty description or customer name reached the Siigo payload, i.e. a
 *    blank field on a legal DIAN document, without anything complaining.
 *
 * Using this helper instead of `z.string().trim().min(1).transform(sanitizeText)`
 * makes the field reject at the source and keeps parsing idempotent.
 */
export const sanitizedText = (opts: { max?: number; message?: string } = {}) => {
  const { max, message } = opts;
  const base = z.string().trim().min(1, message);
  const bounded = max === undefined ? base : base.max(max);
  return bounded
    .transform(sanitizeText)
    .pipe(z.string().min(1, message ?? "El texto queda vacío tras eliminar comillas y caracteres de control"));
};

export const clientSchema = z.object({
  id: z.string().trim().min(1),
  identification: identificationSchema,
  name: sanitizedText({ max: 100, message: "Client name is required" }),
  email: z.string().trim().max(254).email("Invalid email address"),
  address: sanitizedText({ max: 200, message: "Address is required" }),
  phone: z.string().trim().max(20).refine((v) => v === "" || v.length >= 7),
  client_type: z.enum(["natural", "juridical"]),
  /**
   * Task 9.6 — Provet's own `[firstname, lastname]` for a natural person,
   * when the name shown was not edited. `buildSiigoCustomer` sends them as
   * they are instead of re-splitting `name` by its last space (B5).
   */
  person_names: z.tuple([z.string(), z.string()]).optional(),
  /**
   * Task 9.10 — key of `FISCAL_CITIES` and the fiscal responsibility code
   * chosen in the drawer. `buildSiigoCustomer` blocks without a city; Provet
   * has neither, so they only come from the form.
   */
  city_key: z.string().optional(),
  fiscal_responsibility: z.string().optional(),
});

export const patientSchema = z.object({
  id: z.string().trim().min(1),
  name: sanitizedText({ max: 100 }),
  species: z.string().trim().min(1).max(50),
  breed: z.string().trim().min(1).max(50).optional(),
  owner_id: z.string().trim().min(1),
});

export const consultationItemSchema = z.object({
  name: sanitizedText({ max: 100 }),
  code: z.string().trim().min(1).max(50),
  quantity: z.number().positive().max(1e6),
  unit_price: z.number().nonnegative().max(1e9).refine((n) => hasMaxDecimals(n, 6), "Unit price max 6 decimals"),
  tax_rate: z.number().min(0).max(1),
  discount: z.number().min(0).max(1e9).refine((n) => hasMaxDecimals(n, 6), "Discount max 6 decimals").default(0),
});

export const consultationSchema = z
  .object({
    id: z.string().trim().min(1),
    client_id: z.string().trim().min(1),
    patient_id: z.string().trim().min(1),
    items: z.array(consultationItemSchema).min(1),
    subtotal: z.number().nonnegative().max(1e12).refine((n) => hasMaxDecimals(n, 2), "Subtotal max 2 decimals"),
    tax_total: z.number().nonnegative().max(1e12).refine((n) => hasMaxDecimals(n, 2), "Tax total max 2 decimals"),
    total: z.number().nonnegative().max(1e12).refine((n) => hasMaxDecimals(n, 2), "Total max 2 decimals"),
    payment_method: z.string().trim().min(1).max(50),
    status: z.enum(["pending", "closed"]),
    created_at: z.coerce.date(),
    updated_at: z.coerce.date(),
  })
  .refine((c) => toCents(c.subtotal + c.tax_total) === toCents(c.total), {
    message: "Consultation total must equal subtotal + tax_total",
    path: ["total"],
  });

export type Identification = z.infer<typeof identificationSchema>;
export type Client = z.infer<typeof clientSchema>;
export type Patient = z.infer<typeof patientSchema>;
export type Consultation = z.infer<typeof consultationSchema>;
