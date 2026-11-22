import { buildQuickEditDetailFromQueueRow, isQueueCustomerCompany, sumQuickEditItems, type ConsultationQueueRow, type QuickEditDetail, type QuickEditFormValues } from "@/mappers/consultationQueue";
import { toCents } from "@/schemas/provet";
import { buildSiigoName } from "@/mappers/customerNormalizer";
import { DEFAULT_FISCAL_RESPONSIBILITY, initialCityKey } from "@/mappers/customerFiscalCatalog";
import { EMISSION_GATE_MESSAGES, type EmissionGate } from "@/mappers/emissionModeState";
import type { UnmappedItem } from "@/mappers/provetToSiigo";
import { drawerRowStatus } from "@/mappers/drawerRowStatus";
import { canBillState, type QueueStateStatus, type QueueStateWire } from "@/mappers/queueStateWire";
import { isExternallyInvoiced } from "@/mappers/externalMatchView";
import { GENERIC_DOCUMENT } from "@/mappers/siigoExternalMatch";
import { CREDIT_PAYMENT_LABEL, type InvoicePaymentMode } from "@/mappers/paymentMode";
import { eligibilityErrors } from "@/mappers/idOnlyEligibility";
import type { CustomerRefInput } from "@/mappers/customerRef";

/**
 * E.1 (`docs/AUDIT_REPORT.md` §22.1) — the one emission rule. The drawer's «Emitir» is on iff
 * `emissionBlockers` is empty; the direct «Facturar» runs the SAME function on the untouched
 * form (`initialValues`) plus its own conditions, so «direct ⊆ drawer without edits» holds by
 * construction. Codes are the D-numbers of §22.1; `D_FORM` = a form error no D-row names.
 */
export type BlockerCode = `D${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 | 27 | 28}` | "D_FORM";

/**
 * `rowText`: note under the row's button and its `title` ("" = none, D25). `label`/`target`: the drawer's
 * «Para emitir falta:» link and what it focuses (form-fixable only; `fiscal` = inside the folded address block).
 * `hidesButton`: D1–D3, the row has no button at all (as today).
 */
export interface Blocker { code: BlockerCode; rowText: string; label?: string; target?: string; fiscal?: true; hidesButton?: true }

export interface FiscalDefaults { defaultCity?: string | null; defaultFiscalResponsibility?: string | null }

/** Under one peso is Provet's own rounding of line prices/IVA, not a payment gap (provetToSiigo `sumLineTotals`). */
const ROUNDING_TOLERANCE_CENTS = 100;
const fid = (key: string): string => `qe-${key}`;
const USE_REVIEW = " · use Revisar";

/** Person/Company and the two name halves, from Provet's own fields (9.6) or, without them, the shown name. */
function initialIdentity(d: QuickEditDetail | null): Pick<QuickEditFormValues, "personType" | "firstName" | "lastName"> {
  const name = d?.clientName ?? "";
  const c = d?.customer;
  if (c && isQueueCustomerCompany(c)) return { personType: "Company", firstName: "", lastName: "" };
  if (c && c.firstName.trim() && c.lastName.trim()) return { personType: "Person", firstName: c.firstName.trim(), lastName: c.lastName.trim() };
  const [firstName, lastName] = name.trim().split(/\s+/).filter(Boolean).length >= 2 ? buildSiigoName(name) : [name.trim(), ""];
  return { personType: "Person", firstName, lastName };
}

/** 9.10 — street and city from Provet (`customer`), else the admin default city; never an invented one. */
export function initialAddress(d: QuickEditDetail | null, f: FiscalDefaults): Pick<QuickEditFormValues, "address" | "cityKey" | "fiscalResponsibility"> {
  return { address: d?.customer?.street.trim() ?? "", cityKey: initialCityKey(d?.customer?.city, f.defaultCity), fiscalResponsibility: f.defaultFiscalResponsibility ?? DEFAULT_FISCAL_RESPONSIBILITY };
}

/** The form exactly as the drawer opens it. */
export function initialValues(d: QuickEditDetail | null, f: FiscalDefaults = {}): QuickEditFormValues {
  return { name: d?.clientName ?? "", ...initialIdentity(d), identificationType: d?.identificationType ?? "CC", identificationNumber: d?.identificationNumber ?? "", email: d?.email ?? "", phone: d?.phone ?? "", ...initialAddress(d, f), paymentMethod: d?.paymentMethod ?? "", paidAmount: d?.total ?? 0, netConfirmed: false };
}

/** P4/A2 · T9: in credit the method is A2's fixed label (the server decides, T6); otherwise the form as typed. Drawer and direct (V-3). */
export const withPaymentMode = (v: QuickEditFormValues, mode?: InvoicePaymentMode): QuickEditFormValues => (mode === "credito" ? { ...v, paymentMethod: CREDIT_PAYMENT_LABEL } : v);

/** Plan CE · CE4: the form errors live in `idOnlyEligibility.ts` (today's, or the «solo documento» variant's). */
export { formErrors } from "@/mappers/idOnlyEligibility";

/** C-3(a): the lines Siigo will be charged against what is paid, never Provet's raw header (C-11/C-15). */
export function isBalanced(detail: QuickEditDetail, paidAmount: number): boolean {
  return Math.abs(toCents(sumQuickEditItems(detail.items)) - toCents(paidAmount)) < ROUNDING_TOLERANCE_CENTS;
}

/** `emissionBlocked` = M.4; `rowState` counts only with `queueStateStatus` "ok" (M.5); `rejected` = E-08; `customerRef` = CE4, as `submitEmission` gets it. */
export interface EmissionInput {
  detail: QuickEditDetail; values: QuickEditFormValues; gate: EmissionGate; isSubmitting?: boolean;
  fallbackItemCode?: string; unmappedItems?: readonly UnmappedItem[]; documentTypeId?: number; sellerId?: number;
  emissionBlocked?: boolean; rowState?: QueueStateWire | null; queueStateStatus?: QueueStateStatus | null;
  providerChanged?: boolean; rejected?: boolean; customerRef?: CustomerRefInput | null;
}

const FORM_KEYS = new Set(["name", "firstName", "lastName", "identificationType", "identificationNumber", "email", "phone", "address", "cityKey", "fiscalResponsibility", "paymentMethod", "paidAmount"]);
const FISCAL_FIELDS = [["address", "dirección"], ["cityKey", "ciudad"], ["fiscalResponsibility", "responsabilidad fiscal"]] as const;

/** Every condition of the drawer's old `canSubmit`, in the order of the E-02 reasons after what no form edit fixes. */
export function emissionBlockers(i: EmissionInput): Blocker[] {
  const { detail: d, values: v, gate } = i;
  const errors = eligibilityErrors(v, i.customerRef);
  const unmapped = i.unmappedItems ?? [];
  const rowStatus = drawerRowStatus(i.rowState, i.queueStateStatus ?? null);
  const company = v.personType === "Company";
  const nameReason = company ? (errors.name ? { label: "razón social", target: fid("name") } : {}) : errors.firstName || errors.lastName ? { label: "nombres y apellidos", target: fid(errors.firstName ? "firstName" : "lastName") } : {};
  const netReason = (d.totalMismatch || d.hasCreditNote) && !d.fullyReversed ? { label: "confirmar el valor a facturar", target: fid("netConfirmed") } : {};
  const out: Blocker[] = [];
  const add = (code: BlockerCode, rowText: string, extra: Omit<Blocker, "code" | "rowText"> = {}) => { out.push({ code, rowText, ...extra }); };
  if (i.isSubmitting) add("D25", "");
  if (i.rejected) add("D9", "Rechazada por la DIAN · corríjala en Siigo Nube");
  if (i.emissionBlocked) add("D8", "Resultado sin confirmar · no la facture de nuevo");
  if (rowStatus) add(i.rowState?.state === "FUERA_DE_CORTE" ? "D2" : "D6", rowStatus.text);
  if (i.providerChanged) add("D27", "Cambió en Provet mientras confirmaba · revise");
  if (d.provetPending) add("D4", "Sin finalizar en Provet"); // O1: the lines checks below are off for it, so this keeps the drawer blocked
  if (d.fullyReversed) add("D10", "Revertida por nota crédito · nada que facturar");
  if (!gate.canEmit) add("D17", (gate.reason ? EMISSION_GATE_MESSAGES[gate.reason] : null) ?? EMISSION_GATE_MESSAGES.unconfirmed!);
  if (unmapped.length > 0) add("D15", unmapped.length === 1 ? `«${unmapped[0].name}» no tiene producto en Siigo (administración)` : `${unmapped.length} ítems no tienen producto en Siigo (administración)`, { label: unmapped.length === 1 ? `producto en Siigo de «${unmapped[0].name}»` : `producto en Siigo de ${unmapped.length} ítems`, target: "qe-unmapped" });
  if (!d.provetPending && d.items.length === 0 && !i.fallbackItemCode) add("D14", "Falta el producto de respaldo en Siigo (administración)", { label: "producto de respaldo en Siigo", target: "qe-fallback" });
  if (!i.documentTypeId || !i.sellerId) add("D16", "Falta comprobante y vendedor (administración)", { label: "comprobante y vendedor (administración)", target: "qe-settings" });
  if (errors.name || errors.firstName || errors.lastName) add("D18", (company ? "Falta la razón social del cliente" : "Faltan nombres y apellidos del cliente") + USE_REVIEW, nameReason);
  if (errors.identificationType || errors.identificationNumber) add("D19", "Documento del cliente inválido" + USE_REVIEW, errors.identificationNumber ? { label: "número de documento", target: fid("identificationNumber") } : {});
  if (errors.email) add("D20", "Correo del cliente vacío o inválido" + USE_REVIEW, { label: "correo válido", target: fid("email") });
  if (errors.phone) add("D21", "Teléfono del cliente incompleto" + USE_REVIEW, { label: "teléfono válido", target: fid("phone") });
  for (const [key, label] of FISCAL_FIELDS) if (errors[key]) add("D22", "Falta dirección o ciudad del cliente" + USE_REVIEW, { label, target: fid(key), fiscal: true });
  if (v.paymentMethod === "" || errors.paymentMethod) add("D23", "Falta la forma de pago" + USE_REVIEW, v.paymentMethod === "" ? { label: "forma de pago", target: fid("paymentMethod") } : {});
  if (!d.provetPending && d.totalMismatch && !v.netConfirmed) add("D11", "Los totales de Provet no cuadran" + USE_REVIEW, netReason);
  if (d.hasCreditNote && !v.netConfirmed) add("D12", "Tiene nota crédito · confirme el neto en Revisar", netReason);
  if (!d.provetPending && !isBalanced(d, v.paidAmount)) add("D13", "La suma de las líneas no cuadra con el total" + USE_REVIEW);
  if (errors.paidAmount) add("D24", v.paidAmount <= 0 ? "Total $ 0 · nada que facturar" : "Valor con más de 2 decimales" + USE_REVIEW);
  if (Object.keys(errors).some((k) => !FORM_KEYS.has(k))) add("D_FORM", "Faltan datos del cliente" + USE_REVIEW);
  return out;
}

/** `viewOnly` = T16, the phone-width look-only queue (D1). `paymentMode` = the clinic's (Ajustes → Mapeo), as the drawer gets it. */
export interface DirectContext extends Omit<EmissionInput, "detail" | "values" | "rowState" | "queueStateStatus" | "customerRef">, FiscalDefaults { viewOnly?: boolean; paymentMode?: InvoicePaymentMode }

/** D28: the DIAN's «consumidor final» — F.8's live search does not cover it (§19.17 #4). */
const isFinalConsumer = (doc: string): boolean => doc.replace(/\D/g, "") === GENERIC_DOCUMENT;

/**
 * The direct «Facturar» of a queue row: the drawer's rule on the untouched form (`netConfirmed`
 * false) plus D1–D7 and D28. The row's `queueState` is only present when the server's verdict
 * is trusted (`partitionQueueRows`), so it is read as `ok`. D23 (payment) comes from the shared
 * rule: in cash the form opens without one (§22.2, never a default); credit fixes it (`withPaymentMode`).
 */
export function directEmissionBlockers(row: ConsultationQueueRow, ctx: DirectContext): Blocker[] {
  const detail = buildQuickEditDetailFromQueueRow(row);
  const qs = row.queueState ?? null;
  const own: Blocker[] = [];
  const add = (code: BlockerCode, rowText: string, extra: Omit<Blocker, "code" | "rowText"> = {}) => { own.push({ code, rowText, ...extra }); };
  if (ctx.viewOnly) add("D1", "", { hidesButton: true });
  if (qs?.state === "FUERA_DE_CORTE") add("D2", "", { hidesButton: true });
  if (isExternallyInvoiced(row)) add("D3", "", { hidesButton: true });
  if (row.provetStatus === "pending") add("D4", "Sin finalizar en Provet");
  if (!qs) add("D5", "No se pudo comprobar el estado · espere o recargue");
  if (qs && qs.state !== "FUERA_DE_CORTE" && !canBillState(qs.state)) add("D6", qs.message ?? "Esta consulta no se puede facturar en este momento.");
  if (qs?.state === "EN_EDICION" && !qs.editing?.mine) add("D7", `La está revisando ${qs.editing?.name || "otro puesto"}${USE_REVIEW}`);
  if (isFinalConsumer(detail.identificationNumber)) add("D28", "Consumidor final" + USE_REVIEW);
  const shared = emissionBlockers({ ...ctx, detail, values: withPaymentMode(initialValues(detail, ctx), ctx.paymentMode), rowState: qs, queueStateStatus: "ok" });
  const ownCodes = new Set(own.map((b) => b.code));
  return [...own, ...shared.filter((b) => !ownCodes.has(b.code))];
}

/** The row's note: the first blocker's text, plus «y N más» for the other distinct texts. */
export function blockerNote(blockers: readonly Blocker[]): string | null {
  const texts = [...new Set(blockers.map((b) => b.rowText).filter(Boolean))];
  return texts.length === 0 ? null : texts.length === 1 ? texts[0] : `${texts[0]} y ${texts.length - 1} más`;
}
