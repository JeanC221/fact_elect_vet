"use client";

import type { QuickEditFormValues } from "@/mappers/consultationQueue";
import { drawerCustomerView, type CustomerFieldKey, type CustomerSelector } from "@/mappers/drawerCustomerView";
import { customerDataWarnings, customerFieldOrigins } from "@/mappers/customerDataWarnings";
import { isFinalConsumerForm } from "@/mappers/documentOverride";
import { eligibilityErrors } from "@/mappers/idOnlyEligibility";
import { customerRefSource, type CustomerRefInput } from "@/mappers/customerRef";
import { useSiigoCustomer } from "./useSiigoCustomer";

const CUSTOMER_FIELDS = new Set<string>(["name", "firstName", "lastName", "identificationType", "identificationNumber", "email", "address", "cityKey", "fiscalResponsibility", "phone"]);
export const isCustomerField = (key: string): key is CustomerFieldKey => CUSTOMER_FIELDS.has(key);

export interface DrawerCustomerArgs {
  values: QuickEditFormValues;
  provet: QuickEditFormValues;
  /** Fields the person asked to see although the state hides them (H11). */
  revealed: ReadonlySet<string>;
  provetCity: string | null | undefined;
  defaultCity: string | null | undefined;
  /** Plan CE · CE5 — the «solo documento» switch as `GET /api/emission-mode` last confirmed it (off when unknown). */
  customerIdOnly?: boolean;
}

/**
 * Plan CF · CF7 — wires the Siigo read (`useSiigoCustomer`, refresh contract there: on open, on a document change
 * debounced, on «Reintentar») to the pure view of CF1/CF2. Nothing here blocks an emission.
 * A document Siigo was never asked about, or refused, is «sin confirmar» with nothing to retry; never «consultando».
 */
export function useDrawerCustomer({ values, provet, revealed, provetCity, defaultCity, customerIdOnly = false }: DrawerCustomerArgs) {
  const selector: CustomerSelector = isFinalConsumerForm(values) ? "FinalConsumer" : values.personType ?? "Person";
  const { state, retry } = useSiigoCustomer(values.identificationNumber, values.identificationType === "NIT", selector !== "FinalConsumer");
  // `idle` = never asked (no document) or refused by Siigo as `invalid_document`: nothing confirmed, nothing to retry.
  const unasked = state.status === "idle";
  const siigo = unasked ? { status: "unavailable" as const } : state;
  // CE5: the one rule (`customerRefSource`) decides, for the button, the fields and `submitEmission` alike. `state` is
  // already the answer for THIS document (`useSiigoCustomer` holds each answer with its document).
  const customerRef: CustomerRefInput | null = customerIdOnly ? { enabled: true, siigo } : null;
  const idOnly = customerRef !== null && customerRefSource(customerRef, values) !== null;
  // Same errors the button reads (`emissionBlockers`), so a field is never flagged for something that does not block.
  const errors = eligibilityErrors(values, customerRef);
  const base = drawerCustomerView({ siigo, provet, form: values, selector, errors, idOnly });
  const extra = [...revealed].filter((k): k is CustomerFieldKey => isCustomerField(k) && !base.visibleFields.includes(k));
  const view = { ...base, canRetry: base.canRetry && !unasked, visibleFields: [...base.visibleFields, ...extra] };
  return {
    view, selector, retry, errors, customerRef,
    warnings: customerDataWarnings({ form: values, provetCity, defaultCity, state: view.state }),
    origins: customerFieldOrigins({ form: values, provet, provetCity, defaultCity }),
  };
}
