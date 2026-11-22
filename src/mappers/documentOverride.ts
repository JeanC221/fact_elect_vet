import type { QuickEditFormValues } from "@/mappers/consultationQueue";
import { GENERIC_DOCUMENT } from "@/mappers/siigoExternalMatch";

/**
 * Plan CF · CF2 (decision 11) — the ✎ next to the document. Changing it empties name, e-mail and address: Provet's
 * would be another person's data under a different document (a name never mixes with another person's NIT).
 * City, fiscal responsibility, phone and everything about the payment stay. Pure; Siigo is asked again by the hook.
 */
const IDENTITY_KEYS = ["personType", "name", "firstName", "lastName", "email", "address", "identificationType", "identificationNumber"] as const;

export interface DocumentChoice { identificationType: QuickEditFormValues["identificationType"]; identificationNumber: string }

const same = (a: DocumentChoice, b: DocumentChoice): boolean => a.identificationType === b.identificationType && a.identificationNumber.trim() === b.identificationNumber.trim();

/** `current` when the document did not really change (compared against the form it came from). */
export function applyDocumentOverride(form: QuickEditFormValues, next: DocumentChoice, from: DocumentChoice = form): QuickEditFormValues {
  if (same(next, from)) return form;
  return { ...form, identificationType: next.identificationType, identificationNumber: next.identificationNumber.trim(), name: "", firstName: "", lastName: "", email: "", address: "" };
}

/** «Volver al de Provet»: the customer's identity as Provet filled it; the payment fields stay as typed. */
export function restoreProvetDocument(form: QuickEditFormValues, provet: QuickEditFormValues): QuickEditFormValues {
  const identity = Object.fromEntries(IDENTITY_KEYS.map((k) => [k, provet[k]]));
  return { ...form, ...identity };
}

/**
 * V4.2 (P4), moved here by CF7 (H9): what the selector's «Consumidor final» applies. Identity only — e-mail, phone,
 * amount and payment untouched. Siigo already holds this third party and ignores the body's `customer` for it
 * (`EVIDENCIA_APIS.md §1.14`). D28 does not change: the queue's «Facturar» stays blocked for this document.
 */
export const FINAL_CONSUMER_PATCH: Partial<QuickEditFormValues> = {
  identificationType: "CC", identificationNumber: GENERIC_DOCUMENT, personType: "Person", firstName: "Consumidor", lastName: "Final", name: "Consumidor Final",
};

/** The selector's reading of the form: the DIAN's generic document is «Consumidor final» (same test as D28). */
export const isFinalConsumerForm = (v: Pick<QuickEditFormValues, "identificationNumber">): boolean => v.identificationNumber.replace(/\D/g, "") === GENERIC_DOCUMENT;
