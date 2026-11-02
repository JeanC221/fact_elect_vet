/**
 * Task 9.4 — the single catalog of identification types the app emits to
 * Siigo/DIAN. Pure, no I/O. The form's enum, the strict entry check and the
 * Siigo `id_type` code all derive from this table.
 *
 * Codes and formats: `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md:796-812` [DOC].
 * Numeric types (CC, NIT): 3–13 digits; the rest alphanumeric 1–20
 * (TI: "máx 20"). For NIT the 3–13 digits are the base without the DV, which
 * `parseNitInput` checks (`nitCheckDigit.ts`). Final consumer is NOT a type
 * (§11.2-E, a preset).
 */
export type PersonType = "Person" | "Company";

export interface IdentificationTypeDef {
  readonly key: string;
  readonly siigoCode: string;
  readonly label: string;
  /** Format of the number as stored/sent (for NIT: the base, without DV). */
  readonly pattern: RegExp;
  readonly personTypes: readonly PersonType[];
}

const NUMERIC_3_13 = /^\d{3,13}$/;
const ALNUM_1_20 = /^[A-Za-z0-9]{1,20}$/;
const PERSON: readonly PersonType[] = ["Person"];
const ANY: readonly PersonType[] = ["Person", "Company"];

/** Keys in a fixed order: the four legacy types first (form default order). */
export const identificationTypes = ["CC", "CE", "NIT", "PA", "TI", "PEP", "PPT", "NIT_EXT", "DIE"] as const;
export type IdentificationTypeKey = (typeof identificationTypes)[number];

/** The four types the app knew before T9; history rows can only carry these. */
export const LEGACY_IDENTIFICATION_TYPES = ["CC", "CE", "NIT", "PA"] as const satisfies readonly IdentificationTypeKey[];

export const IDENTIFICATION_TYPES: Readonly<Record<IdentificationTypeKey, IdentificationTypeDef>> = {
  CC: { key: "CC", siigoCode: "13", label: "Cédula de ciudadanía", pattern: NUMERIC_3_13, personTypes: PERSON },
  CE: { key: "CE", siigoCode: "22", label: "Cédula de extranjería", pattern: ALNUM_1_20, personTypes: PERSON },
  NIT: { key: "NIT", siigoCode: "31", label: "NIT", pattern: NUMERIC_3_13, personTypes: ANY },
  PA: { key: "PA", siigoCode: "41", label: "Pasaporte", pattern: ALNUM_1_20, personTypes: PERSON },
  TI: { key: "TI", siigoCode: "12", label: "Tarjeta de identidad", pattern: ALNUM_1_20, personTypes: PERSON },
  PEP: { key: "PEP", siigoCode: "47", label: "Permiso especial de permanencia (PEP)", pattern: ALNUM_1_20, personTypes: PERSON },
  PPT: { key: "PPT", siigoCode: "48", label: "Permiso por protección temporal (PPT)", pattern: ALNUM_1_20, personTypes: PERSON },
  NIT_EXT: { key: "NIT_EXT", siigoCode: "50", label: "NIT de otro país", pattern: ALNUM_1_20, personTypes: ANY },
  DIE: { key: "DIE", siigoCode: "42", label: "Documento de identificación extranjero", pattern: ALNUM_1_20, personTypes: ANY },
};

/** Siigo `id_type` codes the catalog allows (server whitelist, 9.5). */
export const SIIGO_ID_TYPE_CODES: readonly string[] = identificationTypes.map((k) => IDENTIFICATION_TYPES[k].siigoCode);

export function siigoIdTypeCode(key: IdentificationTypeKey): string {
  return IDENTIFICATION_TYPES[key].siigoCode;
}

/** Catalog entry for a Siigo `id_type` code, or `undefined` if outside the catalog. */
export function identificationTypeBySiigoCode(code: string): IdentificationTypeDef | undefined {
  return identificationTypes.map((k) => IDENTIFICATION_TYPES[k]).find((d) => d.siigoCode === code);
}

/** Task 9.7 — format hint shown under the number field, derived from the catalog pattern. */
export function identificationHint(key: IdentificationTypeKey): string {
  if (key === "NIT") return "NIT: número base o con su dígito de verificación (ej. 900123456-8)";
  return IDENTIFICATION_TYPES[key].pattern === NUMERIC_3_13 ? `${key}: 3–13 dígitos` : `${key}: 1–20 letras o números`;
}
