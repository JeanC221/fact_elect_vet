import type { QuickEditFormValues } from "@/mappers/consultationQueue";
import { findCityByKey, matchProvetCity } from "@/mappers/customerFiscalCatalog";
import type { CustomerFieldKey, DrawerCustomerState } from "@/mappers/drawerCustomerView";

/**
 * Plan CF · CF2 (`docs/PLAN_CAJON_FACTURAR.md` §2) — amber notices of a NEW customer's data. They only inform:
 * none enters `emissionBlockers` / `directEmissionBlockers` (plan §3, no new guard); that rule stays in
 * `emissionEligibility.ts`. They apply while the customer is built from the form (nuevo / sin confirmar).
 */
export type CustomerWarningCode = "single_name" | "city_replaced";
export interface CustomerWarning { code: CustomerWarningCode; text: string }

export interface CustomerWarningsInput {
  form: Pick<QuickEditFormValues, "personType" | "firstName" | "lastName" | "cityKey">;
  /** Provet's free-text city (`customer.city`); empty/absent when Provet gave none. */
  provetCity: string | null | undefined;
  /** The admin's default city key (Ajustes). */
  defaultCity: string | null | undefined;
  state: DrawerCustomerState;
}

export function customerDataWarnings({ form, provetCity, defaultCity, state }: CustomerWarningsInput): CustomerWarning[] {
  if (state !== "new" && state !== "unconfirmed") return [];
  const out: CustomerWarning[] = [];
  if (form.personType === "Person" && (form.firstName ?? "").trim() !== "" && (form.lastName ?? "").trim() === "") {
    out.push({ code: "single_name", text: "Provet trae el nombre completo en un solo campo · separe nombres y apellidos" });
  }
  const city = (provetCity ?? "").trim();
  const fallback = findCityByKey(defaultCity);
  if (city !== "" && !matchProvetCity(city) && fallback && form.cityKey === fallback.key) {
    out.push({ code: "city_replaced", text: `La ciudad de Provet («${city}») no está en la lista · se usó la de Ajustes (${fallback.label})` });
  }
  return out;
}

const FROM_PROVET = ["name", "firstName", "lastName", "identificationType", "identificationNumber", "email", "address"] as const;

/** Plan CF · CF7 (§2, cliente nuevo) — the small «Provet» / «Por defecto» (UX6 · F-12: it is the clinic's default, not a screen) beside each label. A value the person changed carries none. */
export function customerFieldOrigins({ form, provet, provetCity, defaultCity }: { form: QuickEditFormValues; provet: QuickEditFormValues; provetCity: string | null | undefined; defaultCity: string | null | undefined }): Partial<Record<CustomerFieldKey, string>> {
  const out: Partial<Record<CustomerFieldKey, string>> = {};
  for (const k of FROM_PROVET) if ((provet[k] ?? "") !== "" && form[k] === provet[k]) out[k] = "Provet";
  if (form.cityKey && form.cityKey === matchProvetCity(provetCity)?.key) out.cityKey = "Provet";
  else if (form.cityKey && form.cityKey === findCityByKey(defaultCity)?.key) out.cityKey = "Por defecto";
  if (form.fiscalResponsibility && form.fiscalResponsibility === provet.fiscalResponsibility) out.fiscalResponsibility = "Por defecto";
  return out;
}
