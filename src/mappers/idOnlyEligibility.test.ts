import { describe, expect, it } from "vitest";
import { buildQuickEditDetailFromQueueRow, type ConsultationQueueRow, type QuickEditDetail, type QuickEditFormValues } from "@/mappers/consultationQueue";
import { snapshotMapping, type CatalogMapping } from "@/mappers/catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";
import { emissionBlockers, formErrors as reexported, initialValues, type Blocker, type BlockerCode, type EmissionInput } from "@/mappers/emissionEligibility";
import { eligibilityErrors, formErrors } from "@/mappers/idOnlyEligibility";
import { submitEmission, type EmissionSettings } from "@/services/invoiceEmissionClient";
import { FINAL_CONSUMER_PATCH } from "@/mappers/documentOverride";
import type { CustomerRefInput } from "@/mappers/customerRef";
import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";
import type { EmissionGate } from "@/mappers/emissionModeState";

/**
 * Plan CE · CE4 (`docs/PLAN_CLIENTE_EXISTENTE_SOLO_DOCUMENTO.md` §2, §6). With the «solo documento» variant on
 * for this customer, the drawer's rule does not ask for what the body no longer sends (name halves, street,
 * city, fiscal responsibility); every other state keeps today's D18/D22. Fictitious names and documents.
 */

const OPEN: EmissionGate = { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: "confirmed" };
const person = { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "Calle 80 #45-23", city: "Barranquilla" };
const ITEMS = [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }];
const SETTINGS = { gate: OPEN, documentTypeId: 1, sellerId: 2, unmappedItems: [] as const };

function detail(over: Partial<QuickEditDetail> = {}): QuickEditDetail {
  return {
    id: "C1", consultationId: "C1", invoiceId: "F1", clientName: "María José Pérez Gómez", identificationType: "CC", identificationNumber: "72197276", email: "", phone: "",
    patientName: "Firulais", paymentMethod: "Efectivo", paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 85000, items: ITEMS,
    createdAt: new Date("2026-10-30T15:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false, customer: person, ...over,
  };
}

/** The case that motivates the plan: Provet without street, city or a usable name split; Siigo has the customer. */
const BARE: Partial<QuickEditFormValues> = { address: "", cityKey: "", firstName: "", lastName: "", email: "" };
const FOUND: SiigoCustomerState = { status: "found", name: "CARLOS ANDRES CONSUEGRA PRIMO", emails: ["carlos@correo.co"] };
const ref = (siigo: SiigoCustomerState = FOUND, enabled = true): CustomerRefInput => ({ enabled, siigo });

function input(customerRef?: CustomerRefInput, values: Partial<QuickEditFormValues> = BARE, d: QuickEditDetail = detail()): EmissionInput {
  return { ...SETTINGS, detail: d, values: { ...initialValues(d), ...values }, ...(customerRef ? { customerRef } : {}) };
}

const codes = (bs: readonly Blocker[]): BlockerCode[] => bs.map((b) => b.code);

describe("formErrors — moved, same function", () => {
  it("emissionEligibility re-exports the very same function", () => {
    expect(reexported).toBe(formErrors);
  });

  it("without a reference, eligibilityErrors is formErrors", () => {
    const v = { ...initialValues(detail()), ...BARE };
    expect(eligibilityErrors(v)).toEqual(formErrors(v));
    expect(eligibilityErrors(v, ref({ status: "not_found" }))).toEqual(formErrors(v));
  });
});

describe("emissionBlockers with the «solo documento» variant (CE4)", () => {
  it("existing in Siigo with an email + empty address, city and names ⇒ no D22, no D18, no D20", () => {
    const bs = emissionBlockers(input(ref()));
    expect(codes(bs)).not.toContain("D22");
    expect(codes(bs)).not.toContain("D18");
    expect(codes(bs)).not.toContain("D20");
    expect(bs).toEqual([]);
  });

  it("existing with other data (Company typed, no business name) ⇒ still no D18: the name is Siigo's", () => {
    expect(emissionBlockers(input(ref(), { ...BARE, personType: "Company", name: "" }))).toEqual([]);
  });

  it("new + empty address ⇒ D22 as today", () => {
    expect(codes(emissionBlockers(input(ref({ status: "not_found" }))))).toContain("D22");
  });

  it.each<[string, CustomerRefInput | undefined]>([
    ["no reference passed (direct path, drawer before CE5)", undefined],
    ["flag off (option A)", ref(FOUND, false)],
    ["unconfirmed", ref({ status: "unavailable" })],
    ["still checking", ref({ status: "loading" })],
    ["existing without email in Siigo (P-CE2)", ref({ status: "found", name: "ANA", emails: [] })],
    ["existing without a name in Siigo (CE1)", ref({ status: "found", name: " ", emails: ["a@b.co"] })],
  ])("%s ⇒ D18, D20 and D22 exactly as without the variant", (_label, r) => {
    expect(emissionBlockers(input(r))).toEqual(emissionBlockers(input()));
    expect(codes(emissionBlockers(input(r)))).toEqual(expect.arrayContaining(["D18", "D20", "D22"]));
  });

  it("final consumer ⇒ never the variant (its own rule, as today)", () => {
    const v = { ...BARE, ...FINAL_CONSUMER_PATCH };
    expect(emissionBlockers(input(ref(), v))).toEqual(emissionBlockers(input(undefined, v)));
  });

  it("what the reference still sends is still checked: an invalid document is D19", () => {
    expect(codes(emissionBlockers(input(ref(), { ...BARE, identificationNumber: "12" })))).toContain("D19");
  });

  it("the payment and the amount still count: D23 and D24", () => {
    expect(codes(emissionBlockers(input(ref(), { ...BARE, paymentMethod: "" })))).toContain("D23");
    expect(codes(emissionBlockers(input(ref(), { ...BARE, paidAmount: 0 })))).toContain("D24");
  });

  it("a typed phone that is incomplete is still D21 (the snapshot keeps it)", () => {
    expect(codes(emissionBlockers(input(ref(), { ...BARE, phone: "123" })))).toContain("D21");
  });

  it("does not hide what no form edit fixes (gate, settings)", () => {
    const bs = emissionBlockers({ ...input(ref()), gate: { ...OPEN, canEmit: false, reason: "unconfirmed" }, documentTypeId: undefined });
    expect(codes(bs)).toEqual(expect.arrayContaining(["D17", "D16"]));
  });
});

describe("the button and the send path agree (same rule, `customerRefSource`)", () => {
  const products = [{ id: "p-1", code: "CG", name: "Consulta", taxes: [], prices: [{ price_list: [{ position: 1, value: 85000 }] }] }] as unknown as SiigoProduct[];
  const mapping = snapshotMapping({
    items: [{ provetCode: "P1", siigoProductId: "p-1" }], payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 5636 }],
    version: 1, updatedAt: "2026-11-01T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 2,
  } as CatalogMapping, products, "");
  const ROW = {
    id: "11260000001", consultationId: "9001", invoiceId: "18", clientId: "K1", clientName: "Carlos", clientDoc: "CC 72197276", customer: { ...person, street: "", city: "" },
    identificationType: "CC", identificationNumber: "72197276", email: "", phone: "", items: ITEMS, patientName: "Firulais", total: 85000, paymentMethod: "Pendiente",
    provetStatus: "closed", createdAt: new Date("2026-10-30T15:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false, queueState: { state: "PENDIENTE", reason: null, message: null },
  } as ConsultationQueueRow;

  it("no blocker with the variant ⇒ submitEmission builds and sends the reference body", async () => {
    const d = buildQuickEditDetailFromQueueRow(ROW, mapping);
    const i = input(ref(), { ...BARE, paymentMethod: "Efectivo" }, d);
    expect(emissionBlockers(i)).toEqual([]);
    const sent: unknown[] = [];
    const settings: EmissionSettings = { mapping, siigoProducts: products, mode: "sandbox", documentTypeId: 1, sellerId: 2, gate: OPEN };
    const out = await submitEmission(
      { request: async (_p, o) => { sent.push(o.body); return { ok: true, status: 200, data: { id: "inv-1", number: 1, name: "FV-1-1", stamp: null } } as never; }, newKey: () => "K1" },
      { consultationId: ROW.id, detail: d, origin: "drawer" }, i.values, { settings, customerRef: ref() },
    );
    expect(out.kind).not.toBe("not_sent");
    expect(sent).toHaveLength(1);
    const body = sent[0] as { payload: { customer: Record<string, unknown> } };
    expect(body.payload.customer).toEqual({ id_type: "13", identification: "72197276", branch_office: 0, contacts: [{ email: "carlos@correo.co" }] });
  });
});
