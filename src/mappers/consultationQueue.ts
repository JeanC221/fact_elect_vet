import { z } from "zod";
import {
  hasMaxDecimals,
  toCents,
  roundTo,
  formatColombiaDate,
  identificationSchema,
  identificationStoredSchema,
  identificationTypes,
  type Client,
  type Consultation,
  type Patient,
} from "@/schemas/provet";
import type { SiigoCustomer, SiigoInvoicePayload, SiigoInvoicePayloadWith } from "@/schemas/siigo";
import type { QueueStateWire } from "@/mappers/queueStateWire";
import type { ExternalMatch } from "@/mappers/siigoExternalMatch";
import { provetToSiigoInvoice, TotalMismatchError, ReversedConsultationError, ConsultationHasCreditNoteError, CorruptInvoiceRowError, type ProvetToSiigoOptions } from "@/mappers/provetToSiigo";
import type { CatalogMapping } from "@/mappers/catalogMapping";
import { FISCAL_RESPONSIBILITY_CODES, findCityByKey } from "@/mappers/customerFiscalCatalog";
import { isMissingStreet } from "@/mappers/customerAddress";

/** DIAN invoice lifecycle status, surfaced per consultation row. */
export type InvoiceStatus = "Accepted" | "Draft" | "Rejected" | "Annulled";

/** Provet consultation readiness, rendered as a muted sublabel. */
export type ProvetStatus = "pending" | "closed";

/** Joined consultation row consumed by the queue UI (no mapping inside components). */
/** Editable line item view-model for the Quick-Edit drawer (tax-inclusive line total). */
export interface QuickEditItem { code: string; name: string; quantity: number; lineTotal: number; }

/**
 * C-11 — a measured disagreement between the two independent amounts Provet
 * gives us for the same consultation: the invoice header (`total_with_vat`,
 * which becomes `row.total`) and the invoice rows (`sum_total`, which become
 * `row.items`). Until this field existed, nothing in the codebase ever
 * compared them, and `EVIDENCIA §2.6` calls that assert the highest-return
 * control in the backlog.
 *
 * `null` means the two agree to the cent. Anything else means one of the two
 * is wrong and we cannot tell which, so the consultation must not be emitted:
 * either amount could be the one the DIAN stamps.
 */
export interface QueueTotalMismatch {
  /** `invoice.total_with_vat`, verbatim. */
  expectedTotal: number;
  /** Sum of the line totals this code actually built for the consultation. */
  itemsTotal: number;
  /**
   * `itemsTotal - expectedTotal` in whole cents. Integer on purpose: a float
   * delta in a fiscal control is a number nobody can justify six months later.
   */
  deltaCents: number;
}

/**
 * Task 9.6 (§11.2-D) — Provet's client fields, separate. `customerType` is
 * Provet's raw `customer_type` (0 person, 1 company, 2 EU company, 3/4
 * charity — `docs/apis/API_PROVET_CLOUD_GUIAS.md` §4). `street`/`city` prefill the
 * drawer's address and city (9.10).
 */
export interface QueueCustomer {
  firstName: string;
  lastName: string;
  organizationName: string;
  customerType: string | null;
  street: string;
  city: string;
}

const COMPANY_CUSTOMER_TYPES = new Set(["1", "2", "3", "4"]);

/** Company ⇔ Provet `customer_type` 1–4 OR a non-empty `organization_name` (§11.5, answer 5). */
export function isQueueCustomerCompany(c: QueueCustomer): boolean {
  return COMPANY_CUSTOMER_TYPES.has((c.customerType ?? "").trim()) || c.organizationName.trim().length > 0;
}

export interface ConsultationQueueRow {
  id: string; consultationId?: string | null; invoiceId?: string | null; clientId: string; clientName: string; clientDoc: string; // V2.2: `queueRowKey.ts`
  /**
   * Task 9.6. Optional: a row cached in the tab's sessionStorage before 9.6
   * has none, and emits as before (Person, name split from `clientName`)
   * until the next poll replaces it.
   */
  customer?: QueueCustomer;
  /** Colombian document type inferred from Provet's client record — see provetToQueue.ts. */
  identificationType: (typeof identificationTypes)[number];
  identificationNumber: string;
  email: string;
  phone: string;
  /** Real line items from Provet's /consultationitem/ (hidden items excluded) — empty when Provet has none. */
  items: QuickEditItem[];
  patientName: string; total: number; paymentMethod: string;
  provetStatus: ProvetStatus; createdAt: Date;
  /**
   * F.2 — Provet's `invoice_date` as UTC ISO when the invoice is Finalized and
   * the value is a full instant; `null` otherwise. Optional: a row cached
   * before F.2 has none, and `rowCutoffClass` reads that as `unknown`.
   */
  finalizedAt?: string | null;
  /** C-11 guard. `null` when header and rows agree to the cent, OR when `fullyReversed` is true — see below. */
  totalMismatch: QueueTotalMismatch | null;
  /**
   * C-16 — an invoice and its credit note cancel each other to the cent
   * (`detectFullReversal`). Mutually exclusive with `totalMismatch`: a
   * reversed consultation is not a disagreement between two numbers, it is
   * two correct numbers that sum to zero. Kept as its own field rather than
   * folded into `totalMismatch` so the UI can tell "nothing to review" apart
   * from "something is wrong and we don't know what."
   */
  fullyReversed: boolean;
  /**
   * C-18 — a real Provet credit note (`credit_note: true`) exists for this
   * consultation. Independent of `totalMismatch`/`fullyReversed`: `items`
   * here are the ordinary invoice's rows ONLY (see `provetToQueue.ts`), so
   * they now agree with `total` even when this is `true` — agreeing is not
   * the same as safe to bill, since Provet already refunded part of this
   * consultation. `buildInvoicePayloadFromQuickEdit` blocks emission by name
   * (`ConsultationHasCreditNoteError`) instead of relying on a mismatch that,
   * by construction, no longer fires for these consultations.
   */
  hasCreditNote: boolean;
  /**
   * Task 5.7 — the server's billing state for this row (`GET /api/consultations`, §9.2-B).
   * Absent on mock/cached rows; `null` when the server could not classify it.
   */
  queueState?: QueueStateWire | null;
  /**
   * F.6 — an FV made by hand in Siigo Nube that looks like this sale
   * (`siigoInvoiceIndex.ts`). Absent on mock/cached rows; `null` = not checked
   * (no index, truncated listing, row outside its window), never «none».
   */
  externalMatch?: ExternalMatch | null;
}

/**
 * C-16 — Σ items == 0 while the Provet header (`total`) still carries the
 * original, pre-reversal amount. A consultation billed and then reversed in
 * full (its invoice and credit note cancel to the cent) computes a correct
 * net of zero from lines the code deliberately kept (C-1 routes the credit
 * note here, C-2 stops discarding its negative rows). This is NOT a
 * disagreement between Provet's two accounts — both are correct — so it must
 * be detected and named before `detectTotalMismatch` below can misread it as
 * one.
 *
 * Sign-convention independent on purpose: whatever combination of positive
 * and negative lines nets to zero cents counts, not just "one positive line
 * plus one canceling negative line."
 *
 * `expectedTotal === 0` is excluded: a consultation with a genuinely zero
 * header and no lines is not a reversal, it is simply empty (and
 * `EmptyConsultationError` already covers emitting it).
 *
 * `items.length === 0` is ALSO excluded, and deliberately not merged with the
 * check above: an invoice with a header total and NO rows behind it at all
 * (Provet dropped every line, or the fetch never populated them) is the
 * pre-existing C-11 case — flagged as a mismatch on purpose, precisely
 * because it would otherwise sail through with 0 == 0. A genuine C-16
 * reversal always has real, opposite-signed lines behind the net zero; an
 * empty array is a different failure with a different guard already
 * covering it.
 */
export function detectFullReversal(expectedTotal: number, items: QuickEditItem[]): boolean {
  if (items.length === 0) return false;
  const itemsCents = toCents(items.reduce((acc, i) => acc + i.lineTotal, 0));
  const expectedCents = toCents(expectedTotal);
  return itemsCents === 0 && expectedCents !== 0;
}

/**
 * C-11 — compare the invoice header against the lines this code actually kept.
 *
 * Two things this deliberately does NOT do:
 *
 * 1. It does not compare the RAW Provet rows against `total_with_vat`. Provet's
 *    own arithmetic is self-consistent, so that comparison passes on invoice 12
 *    of the live tenant while the queue still bills 187.50 against a header of
 *    158.28. The number that matters is the one the code produced.
 * 2. It does not use a float tolerance. `toCents` is the repo's existing drift
 *    absorber (`provet.ts:29`), applied here in exactly the shape it already
 *    has in `provet.ts:116` — round both sides once, compare integers — rather
 *    than rounding each line first, which would be a new and different rule.
 *
 * No special cases: a consultation with no invoice compares 0 against 0 and
 * passes on its own arithmetic, and an invoice carrying a header total with no
 * rows behind it is flagged, which is what we want — emitting it would hit
 * `EmptyConsultationError` anyway.
 *
 * C-16: checked first. A fully reversed consultation (see `detectFullReversal`)
 * is deliberately reported as `null` here — not a mismatch — so the caller must
 * use `detectFullReversal` separately to tell "nothing to review" apart from
 * "these two numbers disagree."
 */
export function detectTotalMismatch(expectedTotal: number, items: QuickEditItem[]): QueueTotalMismatch | null {
  if (detectFullReversal(expectedTotal, items)) return null;
  const itemsCents = toCents(items.reduce((acc, i) => acc + i.lineTotal, 0));
  const expectedCents = toCents(expectedTotal);
  if (itemsCents === expectedCents) return null;
  const itemsTotal = itemsCents / 100;
  return { expectedTotal, itemsTotal, deltaCents: itemsCents - expectedCents };
}

/**
 * C-3(a). The amount Siigo will actually be charged is `sumLineTotals` in
 * `provetToSiigo.ts` — the per-line-rounded sum of the emitted lines — not
 * the raw Provet header (`detail.total`). `QuickEditItem` only carries the
 * pre-computed `lineTotal` (not `unit_price`/`tax_rate`/`discount`
 * separately), but `lineTotal / quantity` is algebraically identical to
 * `provetToSiigo.ts`'s `lineUnitPrice` for the same raw inputs
 * (`unit_price * quantity * (1 + tax_rate) - discount` divided by `quantity`
 * is `unit_price * (1 + tax_rate) - discount / quantity`), so rounding it to
 * 2dp per line before multiplying back by quantity and summing reproduces
 * `sumLineTotals`'s exact figure — including its one-cent drift correction —
 * from data the drawer already has, with no need to re-derive
 * unit_price/tax_rate/discount.
 *
 * `QuickEditDrawer.tsx`'s `balanced` must compare `values.paidAmount`
 * against THIS, never against `detail.total`: the two only agree to the
 * cent when there is no credit note in play (see C-11/C-15).
 */
export const sumQuickEditItems = (items: QuickEditItem[]): number =>
  roundTo(
    items.reduce((sum, it) => sum + roundTo(it.lineTotal / it.quantity, 2) * it.quantity, 0),
    2,
  );

/** COP currency formatter (es-CO grouping, deterministic "$95.200"). */
export const formatCOP = (value: number): string =>
  `$${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(value)}`;

/**
 * Deterministic short date (YYYY-MM-DD) rendered in Colombia time (UTC-5, no
 * DST year-round). `Date#toISOString()` returns UTC, which is already the next
 * calendar day in Colombia from ~7pm COT onwards: a consultation created at
 * 21:00 COT would be displayed to reception under tomorrow's date. Same bug,
 * same day boundary, as the one already fixed in `provetToSiigo.ts`.
 *
 * Display only. Sorting and filtering operate on the underlying `Date`
 * (`tableSort.ts` compares `getTime()`; the history filter never reads a
 * date), so shifting the rendered day does not move any row.
 */
export const formatDate = (value: Date): string =>
  formatColombiaDate(new Date(value));

/** Active mapped payment option for the Quick-Edit drawer dropdown. */
export interface PaymentOption {
  provetMethod: string;
  siigoPaymentTypeId: number;
}

/** Pure O(n) join into queue rows; the queue carries no invoice status (the server's `queueState` is the only word on billing). */
export function buildConsultationQueue(consultations: Consultation[], clients: Client[], patients: Patient[]): ConsultationQueueRow[] {
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const patientMap = new Map(patients.map((p) => [p.id, p]));
  return consultations.map((c) => {
    const client = clientMap.get(c.client_id);
    const patient = patientMap.get(c.patient_id);
    const items = c.items.map((i) => ({ code: i.code, name: i.name, quantity: i.quantity, lineTotal: i.unit_price * i.quantity * (1 + i.tax_rate) - i.discount }));
    return {
      id: c.id, clientId: c.client_id,
      clientName: client?.name ?? "Cliente desconocido",
      clientDoc: client ? `${client.identification.type} ${client.identification.number}` : "—",
      identificationType: client?.identification.type ?? "CC",
      identificationNumber: client?.identification.number ?? "",
      email: client?.email ?? "",
      phone: client?.phone ?? "",
      items,
      patientName: patient?.name ?? "Paciente desconocido",
      total: c.total, paymentMethod: c.payment_method,
      provetStatus: c.status, createdAt: c.created_at,
      totalMismatch: detectTotalMismatch(c.total, items),
      fullyReversed: detectFullReversal(c.total, items),
      // The mock `Consultation` domain (tests only since T13 / 13.2)
      // has no credit-note concept — real Provet consultations always come
      // through `buildQueueFromProvet` (provetToQueue.ts) instead.
      hasCreditNote: false,
    };
  });
}

/** Editable line item view-model for the Quick-Edit drawer (tax-inclusive line total). */

/** Pre-filled Provet detail consumed by the Quick-Edit drawer (no fetch in UI). */
export interface QuickEditDetail {
  id: string; consultationId?: string | null; invoiceId?: string | null; clientName: string; // V2.3: Provet ids the emission body carries (D-2)
  identificationType: (typeof identificationTypes)[number];
  identificationNumber: string;
  email: string; phone: string; patientName: string;
  paymentMethod: string; paymentMethodOptions: PaymentOption[];
  total: number; items: QuickEditItem[]; createdAt: Date; provetPending?: boolean; /* Plan O · O1: open sale, lines not read on purpose */
  /** C-11 guard, carried through from the queue row. `null` when they agree, OR when `fullyReversed` is true. */
  totalMismatch: QueueTotalMismatch | null;
  /** Task 9.6, carried through from the queue row. See `ConsultationQueueRow.customer`. */
  customer?: QueueCustomer;
  /** C-16 guard, carried through from the queue row. See `ConsultationQueueRow.fullyReversed`. */
  fullyReversed: boolean;
  /**
   * C-18 guard, carried through from the queue row. See
   * `ConsultationQueueRow.hasCreditNote`. Optional — and treated as `false`
   * when absent — so the mock `Consultation` domain (`buildQuickEditDetail`, tests only)
   * and existing fixtures that predate C-18 don't need to state it.
   */
  hasCreditNote?: boolean;
}

const quickEditFormObject = z.object({
    name: z.string().trim().min(1, "Nombre del cliente requerido").max(100),
    identificationType: z.enum(identificationTypes),
    identificationNumber: z.string().trim().min(1, "Identificación requerida"),
    email: z.string().trim().email("Revise el correo: le falta algo después de la arroba"),
    // Optional: Res. DIAN 0165/2023 does not list the phone among the buyer
    // data a seller may require. Empty is accepted; a typed one is 7–20 chars.
    phone: z.string().trim().max(20).refine((v) => v === "" || v.length >= 7, "Teléfono debe tener al menos 7 dígitos"),
    paymentMethod: z.string().trim().min(1, "Método de pago requerido"),
    paidAmount: z.number().positive("El monto pagado debe ser positivo").refine((n) => hasMaxDecimals(n, 2), "El valor admite máximo 2 decimales"),
    /**
     * C-15. The human confirmation from the drawer's checkbox — never
     * inferred, never true by default. Part of `QuickEditFormValues` (and
     * therefore of `formSnapshot`, since `formSnapshot` IS this whole form)
     * purely so the confirmation is persisted for audit alongside everything
     * else the staff typed — the actual fiscal decision of whether to honor
     * it is re-verified server-side (`hasRealCreditNote`,
     * `consultationInvoiceTotal.ts`), never taken on this value's word alone.
     */
    netConfirmed: z.boolean().default(false),
    /**
     * Task 9.7 — Person/Company and the person's names, typed in the drawer.
     * Optional so history snapshots saved before 9.7 still parse; absent means
     * "as Provet gave it" (`customerIdentity`). `name` stays the full display
     * name (Person: «first last»; Company: the business name).
     */
    personType: z.enum(["Person", "Company"]).optional(),
    firstName: z.string().trim().max(100).optional(),
    lastName: z.string().trim().max(100).optional(),
    /**
     * Task 9.10 — street, city (key of `FISCAL_CITIES`) and fiscal
     * responsibility for a customer Siigo does not have yet. Optional so
     * snapshots saved before 9.10 still parse; the strict schema requires them.
     */
    address: z.string().trim().max(200).optional(),
    cityKey: z.string().optional(),
    fiscalResponsibility: z.string().optional(),
  });

/** Applies an identification schema to the form's two identification fields. */
function refineIdentification(schema: typeof identificationSchema | typeof identificationStoredSchema) {
  return (data: z.infer<typeof quickEditFormObject>, ctx: z.RefinementCtx) => {
    const r = schema.safeParse({ type: data.identificationType, number: data.identificationNumber });
    if (!r.success) r.error.issues.forEach((i) => ctx.addIssue({ code: z.ZodIssueCode.custom, message: i.message, path: ["identificationNumber"] }));
  };
}

/** Task 9.7 — a Person needs both names (Siigo `name` has 2 elements, §11.2-D); a Company only its business name. */
function refinePersonNames(data: z.infer<typeof quickEditFormObject>, ctx: z.RefinementCtx) {
  if (data.personType !== "Person") return;
  if (!data.firstName) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Nombres requeridos", path: ["firstName"] });
  if (!data.lastName) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Apellidos requeridos", path: ["lastName"] });
}

/** Task 9.10 — street, a city of the closed list and a listed responsibility; never invented (§11.2-F). */
function refineCustomerAddress(data: z.infer<typeof quickEditFormObject>, ctx: z.RefinementCtx) {
  if (isMissingStreet(data.address)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Dirección requerida", path: ["address"] });
  if (!findCityByKey(data.cityKey)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Seleccione la ciudad (o configure la ciudad por defecto en Ajustes)", path: ["cityKey"] });
  if (!FISCAL_RESPONSIBILITY_CODES.includes(data.fiscalResponsibility ?? "")) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Seleccione la responsabilidad fiscal", path: ["fiscalResponsibility"] });
}

/** Zod schema for the Quick-Edit form — STRICT identification (format per type + NIT DV, task 9.4), person names (9.7) and address (9.10). */
export const quickEditFormSchema = quickEditFormObject.superRefine((data, ctx) => {
  refineIdentification(identificationSchema)(data, ctx);
  refinePersonNames(data, ctx);
  refineCustomerAddress(data, ctx);
});

/**
 * Task 9.4 — the same form read back from storage (history `formSnapshot`,
 * emission `history` field): TOLERANT identification, so a row saved under
 * older rules (NIT without DV, a 5-digit CC) keeps loading (§11.1-C).
 */
export const quickEditFormStoredSchema = quickEditFormObject.superRefine(refineIdentification(identificationStoredSchema));

export type QuickEditFormValues = z.infer<typeof quickEditFormSchema>;

/** Build active mapped payment options from the catalog mapping (non-null ids only). */
export function buildPaymentOptions(mapping?: CatalogMapping): PaymentOption[] {
  if (!mapping) return [];
  return mapping.payments
    .filter((p): p is { provetMethod: string; siigoPaymentTypeId: number } => p.siigoPaymentTypeId !== null);
}

/** Pure O(n) lookup building the Quick-Edit detail; `undefined` for unknown id or missing client. */
export function buildQuickEditDetail(consultations: Consultation[], clients: Client[], patients: Patient[], id: string, mapping?: CatalogMapping): QuickEditDetail | undefined {
  const consultation = consultations.find((c) => c.id === id);
  if (!consultation) return undefined;
  const client = clients.find((c) => c.id === consultation.client_id);
  const patient = patients.find((p) => p.id === consultation.patient_id);
  const paymentMethodOptions = buildPaymentOptions(mapping);
  const items = consultation.items.map((i) => ({ code: i.code, name: i.name, quantity: i.quantity, lineTotal: i.unit_price * i.quantity * (1 + i.tax_rate) - i.discount }));
  return {
    id: consultation.id,
    clientName: client?.name ?? "Cliente desconocido",
    identificationType: client?.identification.type ?? "CC",
    identificationNumber: client?.identification.number ?? "",
    email: client?.email ?? "",
    phone: client?.phone ?? "",
    patientName: patient?.name ?? "Paciente desconocido",
    paymentMethod: "", paymentMethodOptions,
    total: consultation.total, createdAt: consultation.created_at,
    items,
    totalMismatch: detectTotalMismatch(consultation.total, items),
    fullyReversed: detectFullReversal(consultation.total, items),
  };
}

/**
 * T13 / 13.2 — the Quick-Edit detail from the queue row the drawer was opened
 * on. The dashboard's only source: the row already carries the C-11/C-16/C-18
 * guards computed from Provet (`provetToQueue.ts`).
 */
export function buildQuickEditDetailFromQueueRow(row: ConsultationQueueRow, mapping?: CatalogMapping): QuickEditDetail {
  return {
    id: row.id, consultationId: row.consultationId ?? null, invoiceId: row.invoiceId ?? null,
    clientName: row.clientName,
    identificationType: row.identificationType,
    identificationNumber: row.identificationNumber,
    email: row.email,
    phone: row.phone,
    patientName: row.patientName,
    paymentMethod: "",
    paymentMethodOptions: buildPaymentOptions(mapping),
    total: row.total,
    items: row.items,
    createdAt: row.createdAt,
    totalMismatch: row.totalMismatch,
    fullyReversed: row.fullyReversed,
    hasCreditNote: row.hasCreditNote,
    customer: row.customer, ...(row.provetStatus === "pending" ? { provetPending: true } : {}),
  };
}

/**
 * Collapse a Provet billing line into the shape Siigo can represent.
 *
 * Siigo caps `items.quantity` at 2 decimals, but Provet dispensing quantities
 * routinely carry 3 (0.028 of a bottle, 0.083 of a can). Sending them verbatim
 * gets the line rejected or silently truncated — and a truncated quantity
 * changes the amount on a legal document.
 *
 * So the whole line is billed as ONE unit priced at the amount Provet charged.
 * `quantity * price` then reproduces `lineTotal` exactly, with no rounding
 * drift for Siigo's own `Redondear(Cantidad * ValorUnitario - Descuento, 2)`
 * check against the payments total.
 *
 * The dispensed fraction is not lost: it moves into the description, so the
 * DIAN invoice still shows what was actually administered.
 */
function toSiigoLine(it: QuickEditItem): Consultation["items"][number] {
  const isWholeUnit = Number.isInteger(it.quantity) && it.quantity === 1;
  const name = isWholeUnit ? it.name : `${it.name} (${it.quantity})`;
  return {
    code: it.code,
    // consultationItemSchema caps name at 100 chars.
    name: name.slice(0, 100),
    quantity: 1,
    unit_price: it.lineTotal,
    tax_rate: 0,
    discount: 0,
  };
}

const sameName = (a: string, b: string): boolean => a.trim().split(/\s+/).join(" ") === b.trim().split(/\s+/).join(" ");

/**
 * Task 9.6 (§11.2-D) — Person/Company and the person's names from Provet's
 * own fields, replacing the `client_type: "natural"` every real emission
 * carried (B1). Provet's `[firstname, lastname]` go out as they are only
 * while the drawer's name is the one Provet gave; once a person retypes it,
 * the typed text is split (`buildCustomerName`): an edit, even one accent,
 * loses Provet's split until 9.7 gives the drawer separate fields. A row
 * without `customer` (cached before 9.6) keeps the old behavior.
 */
function customerIdentity(detail: QuickEditDetail, typedName: string, form?: Pick<QuickEditFormValues, "personType" | "firstName" | "lastName">): Pick<Client, "client_type" | "person_names"> {
  // Task 9.7: the drawer's own Person/Company toggle and name fields decide.
  const fromForm = form && formIdentity(form);
  if (fromForm) return fromForm;
  const c = detail.customer;
  if (!c) return { client_type: "natural" };
  if (isQueueCustomerCompany(c)) return { client_type: "juridical" };
  // Both halves or neither: with one empty (the whole name in `firstname`),
  // the shown name is split like typed text, so the drawer is never a dead
  // end — a single word still blocks.
  const provetHalves = c.firstName.trim().length > 0 && c.lastName.trim().length > 0;
  return provetHalves && sameName(typedName, detail.clientName)
    ? { client_type: "natural", person_names: [c.firstName, c.lastName] }
    : { client_type: "natural" };
}

/** Task 9.7 — the form's Person/Company choice as `Client` fields; nothing when the form carries none (pre-9.7 callers). */
function formIdentity(values: Pick<QuickEditFormValues, "personType" | "firstName" | "lastName">): Pick<Client, "client_type" | "person_names"> | undefined {
  if (values.personType === "Company") return { client_type: "juridical" };
  if (values.personType === "Person") {
    return values.firstName && values.lastName
      ? { client_type: "natural", person_names: [values.firstName, values.lastName] }
      : { client_type: "natural" };
  }
  return undefined;
}

/** Task 9.10 — the form's street/city/responsibility as `Client` fields (the strict form already requires them). */
function formAddress(values: Pick<QuickEditFormValues, "address" | "cityKey" | "fiscalResponsibility">): Pick<Client, "address" | "city_key" | "fiscal_responsibility"> {
  return { address: values.address ?? "", city_key: values.cityKey, fiscal_responsibility: values.fiscalResponsibility };
}

/**
 * C-11 escape hatch, deliberately explicit and deliberately ugly to write.
 *
 * The guard must NOT block an annulment. A credit note is issued against an
 * invoice the DIAN has already stamped: refusing to build it because the
 * consultation's totals disagree would leave the wrong document legally alive
 * with no way to void it — strictly worse than the problem the guard exists to
 * prevent. So the annul path opts out by name, at its call site, and every
 * other caller gets the guard whether it thought about it or not.
 */
export interface QuickEditPayloadOptions {
  /** Default true. Only the credit-note/annulment path may set this to false. */
  enforceTotalMatch?: boolean;
}

export function buildInvoicePayloadFromQuickEdit<C extends SiigoInvoicePayload["customer"] = SiigoCustomer>(
  consultations: Consultation[], clients: Client[], patients: Patient[],
  id: string, values: QuickEditFormValues, options?: ProvetToSiigoOptions<C>, fallbackDetail?: QuickEditDetail,
  payloadOptions: QuickEditPayloadOptions = {},
): SiigoInvoicePayloadWith<C> | undefined {
  const consultation = consultations.find((c) => c.id === id);
  const client = consultation ? clients.find((c) => c.id === consultation.client_id) : undefined;
  const patient = consultation ? patients.find((p) => p.id === consultation.patient_id) : undefined;

  // C-11. Checked before either branch below, and before anything is built:
  // this is the last point where the two Provet amounts are both still in
  // scope. Whichever source the detail came from — a real consultation or the
  // queue row — a disagreement stops emission here rather than producing a
  // payload that looks perfectly well-formed to Siigo.
  if (payloadOptions.enforceTotalMatch !== false) {
    // C-2, layer 2. Checked before the mismatch so the corrupt row gets its own
    // message: a non-finite line makes the mismatch delta `Infinity`, and
    // "one of the two amounts is wrong" would be a misleading way to say
    // "this line is not a number". Inside the same guard on purpose, so the
    // annulment exemption keeps covering it — a corrupt row must not block
    // reversing an invoice that is already out there.
    const corrupt = (consultation?.items.map((i) => ({ name: i.name, lineTotal: i.unit_price * i.quantity })) ?? fallbackDetail?.items ?? [])
      .find((i) => !Number.isFinite(i.lineTotal));
    if (corrupt) throw new CorruptInvoiceRowError(corrupt.name, corrupt.lineTotal);

    // C-18. Checked before the reversal/mismatch checks below, and named
    // separately from both: a consultation with a real credit note now has
    // items/total that AGREE (they are the ordinary invoice alone, since
    // provetToQueue.ts excludes credit-note rows from `items`), so neither
    // `ReversedConsultationError` nor `TotalMismatchError` would fire for it
    // — which is exactly the bug this replaces. `hasCreditNote` only exists
    // on the real-Provet path (`fallbackDetail`); the mock `Consultation`
    // domain (tests only since T13 / 13.2; page.tsx passes `[]`) has no
    // credit-note concept.
    const hasCreditNote = consultation ? false : fallbackDetail?.hasCreditNote ?? false;
    if (hasCreditNote) throw new ConsultationHasCreditNoteError(id);

    const expectedTotal = consultation ? consultation.total : fallbackDetail?.total;
    const emissionItems = consultation
      ? consultation.items.map((i) => ({ code: i.code, name: i.name, quantity: i.quantity, lineTotal: i.unit_price * i.quantity * (1 + i.tax_rate) - i.discount }))
      : fallbackDetail?.items ?? [];

    // C-16. Checked before the generic mismatch below and named separately:
    // Σ items == 0 against a non-zero header is a consultation billed and
    // then reversed in full, not a disagreement — see ReversedConsultationError.
    if (expectedTotal !== undefined && detectFullReversal(expectedTotal, emissionItems)) {
      throw new ReversedConsultationError(expectedTotal);
    }

    const mismatch = consultation
      ? detectTotalMismatch(consultation.total, emissionItems)
      : fallbackDetail?.totalMismatch ?? null;
    if (mismatch) throw new TotalMismatchError(mismatch);
  }

  if (consultation && client) {
    const overriddenClient: Client = { ...client, name: values.name, identification: { type: values.identificationType, number: values.identificationNumber }, email: values.email, phone: values.phone, ...(formIdentity(values) ?? {}), ...formAddress(values) };
    const overriddenConsultation: Consultation = { ...consultation, payment_method: values.paymentMethod };
    return provetToSiigoInvoice(overriddenConsultation, overriddenClient, patient ?? { id: consultation.patient_id, name: "Paciente desconocido", species: "—", owner_id: client.id }, options);
  }
  if (!fallbackDetail) return undefined;

  const syntheticConsultation: Consultation = {
    id: fallbackDetail.id, client_id: `CLI-${fallbackDetail.id}`, patient_id: `PAT-${fallbackDetail.id}`,
    items: fallbackDetail.items.length > 0 ? fallbackDetail.items.map(toSiigoLine) : [],
    subtotal: fallbackDetail.total, tax_total: 0, total: fallbackDetail.total,
    payment_method: values.paymentMethod, status: "closed",
    created_at: fallbackDetail.createdAt, updated_at: fallbackDetail.createdAt,
  };
  const syntheticClient: Client = { id: `CLI-${fallbackDetail.id}`, name: values.name, identification: { type: values.identificationType, number: values.identificationNumber }, email: values.email, phone: values.phone, ...customerIdentity(fallbackDetail, values.name, values), ...formAddress(values) };
  const syntheticPatient: Patient = { id: `PAT-${fallbackDetail.id}`, name: fallbackDetail.patientName, species: "Canino", owner_id: `CLI-${fallbackDetail.id}` };
  return provetToSiigoInvoice(syntheticConsultation, syntheticClient, syntheticPatient, options);
}