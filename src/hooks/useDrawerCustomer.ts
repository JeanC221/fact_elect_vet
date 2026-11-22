"use client";

import type { QuickEditFormValues } from "@/mappers/consultationQueue";
import { drawerCustomerView, type CustomerFieldKey, type CustomerSelector } from "@/mappers/drawerCustomerView";
import { customerDataWarnings, customerFieldOrigins } from "@/mappers/customerDataWarnings";
import { isFinalConsumerForm } from "@/mappers/documentOverride";
import { useSiigoCustomer } from "./useSiigoCustomer";

const CUSTOMER_FIELDS = new Set<string>(["name", "firstName", "lastName", "identificationType", "identificationNumber", "email", "address", "cityKey", "fiscalResponsibility", "phone"]);
export const isCustomerField = (key: string): key is CustomerFieldKey => CUSTOMER_FIELDS.has(key);

export interface DrawerCustomerArgs {
  values: QuickEditFormValues;
  provet: QuickEditFormValues;
  errors: Record<string, string>;
  /** Fields the person asked to see although the state hides them (H11). */
  revealed: ReadonlySet<string>;
  provetCity: string | null | undefined;
  defaultCity: string | null | undefined;
}

/**
 * Plan CF · CF7 — wires the Siigo read (`useSiigoCustomer`, refresh contract there: on open, on a document change
 * debounced, on «Reintentar») to the pure view of CF1/CF2. Nothing here blocks an emission.
 * A document Siigo was never asked about, or refused, is «sin confirmar» with nothing to retry; never «consultando».
 */
export function useDrawerCustomer({ values, provet, errors, revealed, provetCity, defaultCity }: DrawerCustomerArgs) {
  const selector: CustomerSelector = isFinalConsumerForm(values) ? "FinalConsumer" : values.personType ?? "Person";
  const { state, retry } = useSiigoCustomer(values.identificationNumber, values.identificationType === "NIT", selector !== "FinalConsumer");
  // `idle` = never asked (no document) or refused by Siigo as `invalid_document`: nothing confirmed, nothing to retry.
  const unasked = state.status === "idle";
  const base = drawerCustomerView({ siigo: unasked ? { status: "unavailable" } : state, provet, form: values, selector, errors });
  const extra = [...revealed].filter((k): k is CustomerFieldKey => isCustomerField(k) && !base.visibleFields.includes(k));
  const view = { ...base, canRetry: base.canRetry && !unasked, visibleFields: [...base.visibleFields, ...extra] };
  return {
    view, selector, retry,
    warnings: customerDataWarnings({ form: values, provetCity, defaultCity, state: view.state }),
    origins: customerFieldOrigins({ form: values, provet, provetCity, defaultCity }),
  };
}
