import { GENERIC_DOCUMENT } from "@/mappers/siigoExternalMatch";
import { parseNitInput } from "@/mappers/nitCheckDigit";
import { parseSiigoCustomerListing, type SiigoCustomerRead } from "@/mappers/siigoCustomerNotice";
import type { SiigoGet } from "@/services/siigoLiveMatch";

/**
 * Plan V · V4.3 — read-only lookup of ONE third party in Siigo for the drawer's notice (H-10). One
 * `GET /v1/customers?identification=…&branch_office=0` (the measured form, `EVIDENCIA_APIS.md §1.14`); 0 writes.
 * Any failure to answer is a `SiigoCustomerLookupError`, never «none»: the caller shows «sin confirmar».
 */
export class SiigoCustomerLookupError extends Error {
  constructor(options?: { cause?: unknown }) {
    super("No se pudo consultar el tercero en Siigo.", options);
    this.name = "SiigoCustomerLookupError";
  }
}

/** The `identification` Siigo stores: a NIT without its DV, any other document as typed. `null` = nothing worth asking. */
export function customerLookupDocument(raw: string, isNit: boolean): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (isNit) {
    const nit = parseNitInput(text);
    return nit.ok ? nit.base : null;
  }
  // D28: the consumer-final third party is a generic one; its name says nothing about this client.
  return text === GENERIC_DOCUMENT ? null : text;
}

export async function lookupSiigoCustomer(identification: string, get: SiigoGet): Promise<SiigoCustomerRead> {
  let body: unknown;
  try {
    body = await get(`/v1/customers?identification=${encodeURIComponent(identification)}&branch_office=0`);
  } catch (err) {
    throw new SiigoCustomerLookupError({ cause: err });
  }
  try {
    return parseSiigoCustomerListing(body);
  } catch (err) {
    throw new SiigoCustomerLookupError({ cause: err });
  }
}
