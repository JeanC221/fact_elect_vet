/**
 * T9 (9.9) — closed lists of cities and fiscal responsibilities for the Siigo
 * `customer` block. Siigo's `/v1/cities` and `/v1/fiscal-responsibilities` answer
 * 404 in production (measured in 9.1), so the lists live in code. Growing them is
 * a code change with its DIVIPOLA source, never free text.
 */

export interface FiscalCity {
  key: string;
  label: string;
  countryCode: "Co";
  /** DIVIPOLA department, 2 digits. */
  stateCode: string;
  /** DIVIPOLA municipality, 5 digits; starts with `stateCode`. */
  cityCode: string;
}

/**
 * `countryCode` is "Co": the value the sandbox accepted in 9.2 (Siigo's docs
 * write "CO"; which one it rejects was not tested).
 * Barranquilla: DANE DIVIPOLA 08001, verified in 9.2. Bogotá and Medellín: the
 * examples in Siigo's docs, which match DIVIPOLA.
 */
export const FISCAL_CITIES: readonly FiscalCity[] = [
  { key: "barranquilla", label: "Barranquilla (Atlántico)", countryCode: "Co", stateCode: "08", cityCode: "08001" },
  { key: "bogota", label: "Bogotá D.C.", countryCode: "Co", stateCode: "11", cityCode: "11001" },
  { key: "medellin", label: "Medellín (Antioquia)", countryCode: "Co", stateCode: "05", cityCode: "05001" },
];

export const CITY_KEYS = FISCAL_CITIES.map((c) => c.key) as [string, ...string[]];

export interface FiscalResponsibility {
  code: string;
  label: string;
}

/** The 5 codes of `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` §5.1. */
export const FISCAL_RESPONSIBILITIES: readonly FiscalResponsibility[] = [
  { code: "R-99-PN", label: "No responsable de IVA (R-99-PN)" },
  { code: "O-13", label: "Gran contribuyente (O-13)" },
  { code: "O-15", label: "Autorretenedor (O-15)" },
  { code: "O-23", label: "Agente de retención de IVA (O-23)" },
  { code: "O-47", label: "Régimen simple de tributación (O-47)" },
];

export const FISCAL_RESPONSIBILITY_CODES = FISCAL_RESPONSIBILITIES.map((r) => r.code) as [string, ...string[]];
export const DEFAULT_FISCAL_RESPONSIBILITY = "R-99-PN";

export function findCityByKey(key: string | null | undefined): FiscalCity | null {
  return FISCAL_CITIES.find((c) => c.key === key) ?? null;
}

const norm = (s: string): string =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Provet's free-text `city` against the closed list: exact after normalizing
 * (no accents, lowercase). The list entry matches by its key or by its name
 * before the parenthesis. 0 or >1 matches → `null`; never chosen by similarity.
 */
export function matchProvetCity(provetCity: string | null | undefined): FiscalCity | null {
  if (!provetCity) return null;
  const target = norm(provetCity);
  if (target === "") return null;
  const hits = FISCAL_CITIES.filter((c) => norm(c.label.replace(/\s*\(.*\)\s*$/, "")) === target || norm(c.key) === target);
  return hits.length === 1 ? hits[0] : null;
}

/**
 * T9 (9.10) — the drawer's preselected city: Provet's text when it matches the
 * list exactly, else the admin's default, else none (the form then blocks:
 * a city is never invented).
 */
export function initialCityKey(provetCity: string | null | undefined, defaultCity: string | null | undefined): string {
  return matchProvetCity(provetCity)?.key ?? findCityByKey(defaultCity)?.key ?? "";
}

/** True when `{country_code, state_code, city_code}` is exactly one entry of the closed list. */
export function isListedCity(city: { country_code: string; state_code: string; city_code: string }): boolean {
  return FISCAL_CITIES.some((c) => c.countryCode === city.country_code && c.stateCode === city.state_code && c.cityCode === city.city_code);
}
