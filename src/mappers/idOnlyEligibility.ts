import { quickEditFormSchema, type QuickEditFormValues } from "@/mappers/consultationQueue";
import { customerRefSource, idOnlySnapshot, type CustomerRefInput } from "@/mappers/customerRef";

/**
 * Plan CE · CE4 (`docs/PLAN_CLIENTE_EXISTENTE_SOLO_DOCUMENTO.md` §2, §6) — pure. The form errors the drawer's
 * rule (`emissionBlockers`, D18–D24) reads. With the «solo documento» variant on for this customer
 * (`customerRefSource`, the one rule CE3 also sends with — never a copy), the body carries only the
 * document and Siigo's email, and the history keeps Siigo's name and email (`idOnlySnapshot`, P-CE3). So
 * the errors are those of THAT form, minus the fields the variant neither sends nor keeps: the typed name
 * halves, street, city and fiscal responsibility (D18/D22 off). Everything still sent or kept is still
 * checked: document (D19), phone (D21), payment (D23), amount (D24). Without the variant: today's errors.
 */

/** What `idOnlySnapshot` drops; their errors cannot block a body that does not carry them. */
const NOT_SENT = new Set<string>(["firstName", "lastName", "address", "cityKey", "fiscalResponsibility"]);

/** Field → first message of the strict form schema; empty when the form parses. */
export function formErrors(values: QuickEditFormValues): Record<string, string> {
  const parsed = quickEditFormSchema.safeParse(values);
  return parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]));
}

/** `customerRef`: the same `{ enabled, siigo }` the drawer hands `submitEmission` (absent ⇒ today's rule). */
export function eligibilityErrors(values: QuickEditFormValues, customerRef?: CustomerRefInput | null): Record<string, string> {
  const source = customerRef ? customerRefSource(customerRef, values) : null;
  if (!source) return formErrors(values);
  return Object.fromEntries(Object.entries(formErrors(idOnlySnapshot(values, source))).filter(([key]) => !NOT_SENT.has(key)));
}
