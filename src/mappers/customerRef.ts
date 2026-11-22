import type { Client } from "@/schemas/provet";
import { siigoCustomerRefSchema, type SiigoCustomerRef } from "@/schemas/customerRef";
import { quickEditFormStoredSchema, type QuickEditFormValues } from "@/mappers/consultationQueue";
import { mapIdentificationType, sanitizeEmail, splitNitCheckDigit } from "@/mappers/customerNormalizer";
import { isFinalConsumerForm } from "@/mappers/documentOverride";
import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";

/**
 * Plan CE · CE3 (`docs/PLAN_CLIENTE_EXISTENTE_SOLO_DOCUMENTO.md` §1–§3) — pure. Decides whether an invoice
 * carries the «solo referencia» customer and builds it. Siigo documents `identification` as the only
 * required customer field (H1) and ignores the block of a third party it already has (H2), so for one
 * that exists WITH an email the body names the document and that email, nothing else.
 *
 * The one rule (CE4/CE5 reuse `customerRefSource`, never a copy): the flag is on, Siigo answered `found`
 * with a name and a valid email for this document, and the form is not the final consumer. Anything
 * else — new, unconfirmed, still checking, no email in Siigo (P-CE2), no name (CE1) — is `null`: the
 * full body of today, byte for byte. Nothing is invented: name and email are Siigo's own.
 */

export interface CustomerRefInput {
  /** `CUSTOMER_ID_ONLY_ENABLED`, as `GET /api/emission-mode` confirmed it (unknown ⇒ false). */
  enabled: boolean;
  /** What Siigo said about the form's document (`useSiigoCustomer`). */
  siigo: SiigoCustomerState;
}

/** What the variant takes from Siigo: the name the history shows (P-CE3) and the contact `mail.send` needs (H4). */
export interface CustomerRefSource {
  name: string;
  email: string;
}

const validEmail = (raw: string): string | null => {
  const email = sanitizeEmail(raw);
  return siigoCustomerRefSchema.shape.contacts.element.shape.email.safeParse(email).success ? email : null;
};

/** The history stores this name (`formSnapshot.name`): one the stored schema refuses would make the whole request a 400. */
const storableName = (raw: string): boolean => quickEditFormStoredSchema.shape.name.safeParse(raw).success;

/** §2 — the variant applies, with Siigo's name and first valid email; `null` = the full body. */
export function customerRefSource(input: CustomerRefInput, form: QuickEditFormValues): CustomerRefSource | null {
  if (input.enabled !== true || isFinalConsumerForm(form)) return null;
  const { siigo } = input;
  if (siigo.status !== "found") return null;
  const name = siigo.name.trim();
  const email = siigo.emails.map(validEmail).find((e): e is string => e !== null);
  return name && storableName(name) && email ? { name, email } : null;
}

/**
 * §1 — the reference block: `id_type`, `identification` and (NIT only) `check_digit` derived exactly as the
 * full block derives them (`buildSiigoCustomer`: same catalog, same DV), `branch_office: 0`, the one contact.
 */
export function buildCustomerRef(client: Pick<Client, "identification">, email: string): SiigoCustomerRef {
  const { identification, checkDigit } = splitNitCheckDigit(client.identification.number, client.identification.type);
  return {
    id_type: mapIdentificationType(client.identification.type),
    identification,
    ...(checkDigit ? { check_digit: checkDigit } : {}),
    branch_office: 0,
    contacts: [{ email }],
  };
}

/**
 * P-CE3 / CE1 — the history keeps what Siigo uses: its name and email. Street, city, responsibility and
 * the typed first/last names were not sent, so they are not kept (all optional in the stored schema).
 * The phone and Person/Company stay as typed: display only (the snapshot drawer's «Teléfono»), never sent.
 */
export function idOnlySnapshot(form: QuickEditFormValues, source: CustomerRefSource): QuickEditFormValues {
  const { address: _a, cityKey: _c, fiscalResponsibility: _f, firstName: _fn, lastName: _ln, ...kept } = form;
  return { ...kept, name: source.name, email: source.email };
}
