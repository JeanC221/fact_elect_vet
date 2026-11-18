import type { IdentificationTypeKey } from "@/mappers/identificationTypes";
import { parseNitInput } from "@/mappers/nitCheckDigit";

/**
 * Plan O · O12 — Provet has no document-type field for a client (only `id_number` / `vat_number`, EVIDENCIA §1.x), so the type is
 * only ever a SUGGESTION: the drawer preselects it and the person confirms (§11.2-D). `inferIdentification` suggests CC for a person;
 * this corrects that suggestion by the shape of the number, so a PPT / PEP or a NIT typed with its hyphen does not come out
 * «Documento del cliente inválido» just because the type was guessed wrong. Never a guard: it blocks nothing, and the number is
 * passed on exactly as Provet gave it (whether Siigo/DIAN want the «PPT» prefix is still an open question, plan O12). Pure.
 */
const PPT = /^PPT[A-Za-z0-9]+$/i;
const PEP = /^PEP[A-Za-z0-9]+$/i;
const NIT_WITH_DV = /^\d{3,13}-\d$/;

/** Only a CC suggestion is corrected: whatever already is not CC (a company's NIT, …) stays. */
export function guessIdentificationType(number: string, suggested: IdentificationTypeKey): IdentificationTypeKey {
  if (suggested !== "CC") return suggested;
  const n = number.trim();
  if (PPT.test(n)) return "PPT";
  if (PEP.test(n)) return "PEP";
  if (NIT_WITH_DV.test(n) && parseNitInput(n).ok) return "NIT";
  return suggested;
}
