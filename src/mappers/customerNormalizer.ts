import { sanitizeText, type Client, type Identification } from "@/schemas/provet";
import type { SiigoCustomer } from "@/schemas/siigo";
import { siigoIdTypeCode } from "@/mappers/identificationTypes";
import { parseNitInput } from "@/mappers/nitCheckDigit";
import { buildCustomerAddress } from "@/mappers/customerAddress";

/** Remove dots, dashes and spaces from any identification raw value. */
function cleanIdChars(raw: string): string {
  return raw.replace(/[.\s]/g, "").replace(/-/g, "");
}

/**
 * Normalizes a raw identification number for Siigo as a flat string:
 * strips dots, dashes and spaces. The cleaned string lands in the
 * `customer.identification` field; the document type is mapped separately
 * via `mapIdentificationType` into `customer.id_type`.
 */
export function cleanIdentification(raw: string): string {
  return cleanIdChars(raw);
}

/** Maps an identification type to its Siigo `id_type` code (single catalog, task 9.4). */
export function mapIdentificationType(type: Identification["type"]): string {
  return siigoIdTypeCode(type);
}

/** Maps a Provet client type to Siigo's person_type enumeration. */
export function mapPersonType(
  clientType: "natural" | "juridical",
): "Person" | "Company" {
  return clientType === "juridical" ? "Company" : "Person";
}

/** Splits a full name into a [firstname, lastname] tuple safe for Siigo. */
export function splitName(fullName: string): [string, string] {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return ["Cliente", "sin nombre"];
  if (parts.length === 1) return [parts[0], parts[0]];
  const first = parts.slice(0, -1).join(" ");
  const last = parts[parts.length - 1] ?? "";
  return [first, last];
}

/** Extracts up to 10 numeric digits from a phone raw value. */
export function cleanPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  return digits.slice(0, 10);
}

/** Lower-cases and trims an email for Siigo contact dispatch. */
export function sanitizeEmail(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s/g, "");
}

/** Builds a Siigo customer name tuple, applying the text sanitizer. */
export function buildSiigoName(fullName: string): [string, string] {
  const [first, last] = splitName(fullName);
  return [sanitizeText(first), sanitizeText(last)];
}

/**
 * Identification fields for Siigo. A NIT always carries the DIAN check digit
 * computed from the number (task 9.5), never one copied from the input: a
 * typed DV is only accepted when it matches. A NIT `parseNitInput` refuses
 * is never "fixed" here: a hyphenated one keeps its typed DV (a wrong DV →
 * the server guard says it does not match); one without hyphen goes out
 * without `check_digit` (DV possibly pasted → the guard says it is
 * missing). Either way `siigoCustomerSchema` rejects it before the claim
 * instead of emitting a guessed number.
 */
export function splitNitCheckDigit(
  raw: string,
  type: Identification["type"],
): { identification: string; checkDigit?: string } {
  const cleaned = cleanIdChars(raw);
  if (type !== "NIT") return { identification: cleaned };
  const nit = parseNitInput(raw);
  if (nit.ok) return { identification: nit.base, checkDigit: nit.dv };
  if (!raw.includes("-") || cleaned.length < 2) return { identification: cleaned };
  return { identification: cleaned.slice(0, -1), checkDigit: cleaned.slice(-1) };
}

/**
 * Task 9.6 — a Person needs both names for the DIAN document. Thrown instead
 * of duplicating a lone word into [name, name] (B5): the buyer's surname is
 * not something this code may invent.
 */
export class IncompleteCustomerNameError extends Error {
  constructor() {
    super(
      "El cliente es persona natural y le falta el nombre o el apellido. Escriba nombre y apellidos " +
        "(ej. «María José Pérez Gómez») o complete el cliente en Provet antes de emitir.",
    );
    this.name = "IncompleteCustomerNameError";
  }
}

/**
 * Siigo customer name: Company → single business-name element; Person →
 * [first names, last names]. `personNames` = Provet's own `firstname` /
 * `lastname`, used verbatim (§11.2-D: «María José» / «Pérez Gómez» is never
 * re-split); without them, `fullName` is what a person typed and `splitName`
 * applies. A Person missing either half throws `IncompleteCustomerNameError`.
 */
export function buildCustomerName(
  fullName: string,
  personType: "Person" | "Company",
  personNames?: readonly [string, string],
): [string] | [string, string] {
  if (personType === "Company") {
    const business = sanitizeText(fullName.trim());
    return [business.length > 0 ? business : "Cliente sin nombre"];
  }
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  const [first, last] = personNames
    ? [sanitizeText(personNames[0].trim()), sanitizeText(personNames[1].trim())]
    : words.length >= 2 ? buildSiigoName(fullName) : ["", ""];
  if (!first || !last) throw new IncompleteCustomerNameError();
  return [first, last];
}

/**
 * Composes the official Siigo customer block from a Provet Client:
 * flat alphanumeric `identification`, numeric `branch_office` 0, the
 * computed `check_digit` for a NIT, and `contacts` whenever an email is
 * available (Siigo requires a contact to honor `mail.send: true`).
 */
export function buildSiigoCustomer(client: Client): SiigoCustomer {
  const personType = mapPersonType(client.client_type);
  const { identification, checkDigit } = splitNitCheckDigit(
    client.identification.number,
    client.identification.type,
  );
  const customer: SiigoCustomer = {
    person_type: personType,
    id_type: mapIdentificationType(client.identification.type),
    identification,
    branch_office: 0,
    name: buildCustomerName(client.name, personType, client.person_names),
    ...buildCustomerAddress(client), // 9.10: address, city, fiscal responsibility
  };
  if (checkDigit) customer.check_digit = checkDigit;
  const email = sanitizeEmail(client.email ?? "");
  if (email.length > 0) {
    // A Person's contact carries the same names as the buyer; a Company's
    // contact keeps the old split of the business name.
    const [first, last] = customer.name.length === 2 ? customer.name : splitName(client.name || "Cliente sin nombre");
    customer.contacts = [
      {
        first_name: sanitizeText(first),
        last_name: sanitizeText(last),
        email,
        ...(client.phone ? { phone: { number: cleanPhone(client.phone) } } : {}),
      },
    ];
  }
  return customer;
}
