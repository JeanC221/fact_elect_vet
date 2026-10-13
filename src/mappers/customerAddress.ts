import { sanitizeText, type Client } from "@/schemas/provet";
import type { SiigoCustomer } from "@/schemas/siigo";
import { DEFAULT_FISCAL_RESPONSIBILITY, findCityByKey } from "@/mappers/customerFiscalCatalog";

/**
 * Task 9.10 — the buyer's address, city and fiscal responsibility for the
 * Siigo `customer` block. Rama X (9.2): Siigo only reads them when it creates
 * the customer, so they go out on every emission; a city is never invented
 * and a street is never made up ("—" was the placeholder before 9.10).
 */
export class MissingCustomerAddressError extends Error {
  constructor(public readonly field: "address" | "city") {
    super(
      field === "city"
        ? "Falta la ciudad del cliente: la de Provet no está en la lista y no hay ciudad por defecto. Elíjala en el " +
            "formulario o configure la ciudad por defecto en Ajustes → Mapeo de Catálogo."
        : "Falta la dirección del cliente. Escríbala en el formulario o complétela en Provet antes de emitir.",
    );
    this.name = "MissingCustomerAddressError";
  }
}

/** True when `raw` is no street: empty after sanitizing, or the pre-9.10 placeholder "—". Shared by the form and the mapper. */
export function isMissingStreet(raw: string | null | undefined): boolean {
  const street = sanitizeText((raw ?? "").trim());
  return street === "" || street === "—";
}

/** `address` + `fiscal_responsibilities` from the Client; throws `MissingCustomerAddressError` before any request. */
export function buildCustomerAddress(client: Pick<Client, "address" | "city_key" | "fiscal_responsibility">): Pick<SiigoCustomer, "address" | "fiscal_responsibilities"> {
  if (isMissingStreet(client.address)) throw new MissingCustomerAddressError("address");
  const street = sanitizeText((client.address ?? "").trim());
  const city = findCityByKey(client.city_key);
  if (!city) throw new MissingCustomerAddressError("city");
  // Absent → the documented default (§11.2-F). A code outside the list is sent
  // as is: `siigoCustomerSchema` refuses it rather than this swapping it.
  const code = client.fiscal_responsibility || DEFAULT_FISCAL_RESPONSIBILITY;
  return {
    address: { address: street, city: { country_code: city.countryCode, state_code: city.stateCode, city_code: city.cityCode } },
    fiscal_responsibilities: [{ code }],
  };
}
