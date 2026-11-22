import type { QuickEditFormValues } from "@/mappers/consultationQueue";
import { customerDifferences, type CustomerDifference, type SiigoCustomerState } from "@/mappers/siigoCustomerNotice";
import { GENERIC_DOCUMENT } from "@/mappers/siigoExternalMatch";

/**
 * Plan CF · CF1 (`docs/PLAN_CAJON_FACTURAR.md` §2) — pure view-model of the drawer's «Se factura a» block.
 * It only presents: nothing here blocks an emission (`emissionEligibility.ts` stays the one rule, plan §3) and a
 * state never depends on anything but what Siigo confirmed — no `found` ⇒ never «existente».
 *
 * Option A (H2): the body always carries the whole customer and its Zod demands it (rule 9.2), so an existing
 * customer hides its fields EXCEPT the ones `formErrors` flags; those stay visible and editable.
 * H4: «2 terceros con el mismo documento» is not a state (Siigo forbids it; `useSiigoCustomer` reads it as sin confirmar).
 */
export type CustomerSelector = "Person" | "Company" | "FinalConsumer";
export type DrawerCustomerState = "checking" | "existing" | "existing_diff" | "existing_no_email" | "new" | "unconfirmed" | "final_consumer";
export type CustomerFieldKey = "name" | "firstName" | "lastName" | "identificationType" | "identificationNumber" | "email" | "address" | "cityKey" | "fiscalResponsibility" | "phone";

export interface DrawerCustomerInput {
  siigo: SiigoCustomerState;
  /** The form exactly as Provet filled it (`initialValues`): what «Volver al de Provet» restores. */
  provet: QuickEditFormValues;
  form: QuickEditFormValues;
  selector: CustomerSelector;
  /** `eligibilityErrors(form, customerRef)`: field → message (the ones that block the button). */
  errors: Record<string, string>;
  /** Plan CE · CE5 — the invoice goes out with only this customer's document (`customerRefSource` ≠ null). */
  idOnly?: boolean;
}
export interface DrawerCustomerRow { label: string; value: string | null }
export interface DrawerCustomerChip { key: CustomerFieldKey; label: string; ok: boolean }
export interface DrawerCustomerView {
  state: DrawerCustomerState;
  badge: { tone: "ok" | "warn" | "info" | "muted"; label: string };
  /** Read-only lines (`value: null` = «sin correo en Siigo»). */
  rows: DrawerCustomerRow[];
  /** Provet ↔ «sale en la factura»: only the fields that differ (`typed` = Provet's, `siigo` = what goes out). */
  differences: CustomerDifference[];
  /** Fields to render, always editable; each one is a `qe-<key>` id of the drawer. */
  visibleFields: CustomerFieldKey[];
  /** Visible fields that have a form error. */
  errorFields: CustomerFieldKey[];
  chips: DrawerCustomerChip[];
  documentChanged: boolean;
  documentChangedLabel: string | null;
  canRetry: boolean;
  /** CE5: «solo documento» — the body carries the document and Siigo's email only; the block says so. */
  idOnly: boolean;
}

const CHIPS: ReadonlyArray<readonly [CustomerFieldKey, string]> = [["identificationNumber", "Documento"], ["email", "Correo"], ["address", "Dirección"], ["cityKey", "Ciudad"]];
const TAIL: CustomerFieldKey[] = ["identificationType", "identificationNumber", "email", "address", "cityKey", "fiscalResponsibility"];
const fieldsFor = (personType: QuickEditFormValues["personType"]): CustomerFieldKey[] => [...(personType === "Company" ? (["name"] as const) : (["firstName", "lastName"] as const)), ...TAIL];

const doc = (v: Pick<QuickEditFormValues, "identificationType" | "identificationNumber">): string => `${v.identificationType} ${v.identificationNumber.trim()}`;

function differenceLabel(diffs: CustomerDifference[]): string {
  const fields = diffs.map((d) => d.field);
  if (fields.length === 2) return "Cliente existente · nombre y correo distintos";
  return fields[0] === "name" ? "Cliente existente · nombre distinto" : "Cliente existente · correo distinto";
}

export function drawerCustomerView({ siigo, provet, form, selector, errors, idOnly = false }: DrawerCustomerInput): DrawerCustomerView {
  const documentChanged = form.identificationType !== provet.identificationType || form.identificationNumber.trim() !== provet.identificationNumber.trim();
  const finalConsumer = selector === "FinalConsumer";
  // Decision 5: the phone is never asked for; an invalid one from Provet still blocks (D21), so only then it shows.
  const all: CustomerFieldKey[] = [...fieldsFor(form.personType), ...(errors.phone ? (["phone"] as const) : [])];
  const withError = all.filter((k) => errors[k]);
  const base = {
    differences: [] as CustomerDifference[],
    chips: [] as DrawerCustomerChip[],
    documentChanged: documentChanged && !finalConsumer,
    documentChangedLabel: documentChanged && !finalConsumer ? `Distinto de Provet (${doc(provet)})` : null,
    canRetry: false,
    // Only an existing customer (found) can be «solo documento»; every other state keeps today's block.
    idOnly: idOnly && siigo.status === "found" && !finalConsumer,
  };
  const hidden = (): Pick<DrawerCustomerView, "visibleFields" | "errorFields"> => ({ visibleFields: withError, errorFields: withError });
  const open = (): Pick<DrawerCustomerView, "visibleFields" | "errorFields"> => ({ visibleFields: all, errorFields: withError });

  if (finalConsumer) {
    return { ...base, state: "final_consumer", badge: { tone: "muted", label: "Consumidor final" }, rows: [{ label: "Tercero", value: "Consumidor final" }, { label: "Documento", value: GENERIC_DOCUMENT }], ...hidden() };
  }
  switch (siigo.status) {
    case "idle":
    case "loading":
      return { ...base, state: "checking", badge: { tone: "muted", label: "Consultando Siigo…" }, rows: [], ...hidden() };
    case "unavailable":
      return { ...base, state: "unconfirmed", badge: { tone: "muted", label: "Sin confirmar en Siigo" }, rows: [], canRetry: true, ...open() };
    case "not_found":
      return { ...base, state: "new", badge: { tone: "info", label: "Cliente nuevo" }, rows: [], chips: CHIPS.map(([key, label]) => ({ key, label, ok: !errors[key] })), ...open() };
    case "found": {
      // After ✎ the form's name and email were emptied (CF2): Provet's would be another person's, never compared.
      const typed = documentChanged ? { name: form.name, email: form.email } : { name: provet.name, email: provet.email };
      const noEmail = siigo.emails.length === 0;
      const diffs = customerDifferences(typed, { kind: "one", name: siigo.name, emails: siigo.emails }).filter((d) => !(noEmail && d.field === "email"));
      const rows: DrawerCustomerRow[] = [{ label: "Nombre", value: siigo.name }, { label: "Documento", value: doc(form) }, { label: "Correo", value: siigo.emails[0] ?? null }];
      if (noEmail) return { ...base, state: "existing_no_email", badge: { tone: "warn", label: "Cliente existente · sin correo en Siigo" }, rows, differences: diffs, canRetry: true, ...hidden() };
      if (diffs.length) return { ...base, state: "existing_diff", badge: { tone: "warn", label: differenceLabel(diffs) }, rows: rows.filter((r) => r.label === "Documento"), differences: diffs, ...hidden() };
      return { ...base, state: "existing", badge: { tone: "ok", label: "✓ Cliente existente" }, rows, ...hidden() };
    }
  }
}
