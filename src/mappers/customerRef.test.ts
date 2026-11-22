import { describe, expect, it } from "vitest";
import { buildCustomerRef, customerRefSource, idOnlySnapshot } from "@/mappers/customerRef";
import { quickEditFormStoredSchema, type QuickEditFormValues } from "@/mappers/consultationQueue";
import { FINAL_CONSUMER_PATCH } from "@/mappers/documentOverride";
import { siigoCustomerRefSchema } from "@/schemas/customerRef";
import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";

/**
 * Plan CE · CE3 (`docs/PLAN_CLIENTE_EXISTENTE_SOLO_DOCUMENTO.md` §1–§3). Pure: whether this emission
 * carries the «solo referencia» customer, and what it carries. Fictitious names and documents.
 */

const FORM: QuickEditFormValues = {
  name: "Ana Ruiz", personType: "Person", firstName: "Ana", lastName: "Ruiz", identificationType: "CC", identificationNumber: "72197276",
  email: "provet@correo.co", phone: "3001234567", address: "Calle 1 # 2-3", cityKey: "barranquilla", fiscalResponsibility: "R-99-PN",
  paymentMethod: "Efectivo", paidAmount: 85000, netConfirmed: false,
};
const FOUND: SiigoCustomerState = { status: "found", name: "RUIZ PEREZ ANA MARIA", emails: ["Siigo@Correo.co", "otro@correo.co"] };
const on = (siigo: SiigoCustomerState = FOUND) => ({ enabled: true, siigo });

describe("customerRefSource — when the variant applies (§2)", () => {
  it("existing in Siigo with an email and the flag on ⇒ Siigo's name and first email", () => {
    expect(customerRefSource(on(), FORM)).toEqual({ name: "RUIZ PEREZ ANA MARIA", email: "siigo@correo.co" });
  });

  it("flag off ⇒ no variant (option A, the body of today)", () => {
    expect(customerRefSource({ enabled: false, siigo: FOUND }, FORM)).toBeNull();
  });

  it.each<[string, SiigoCustomerState]>([
    ["new", { status: "not_found" }],
    ["unconfirmed", { status: "unavailable" }],
    ["checking", { status: "loading" }],
    ["never asked", { status: "idle" }],
    ["existing without email (P-CE2)", { status: "found", name: "ANA", emails: [] }],
    ["existing whose only email is not an email", { status: "found", name: "ANA", emails: ["sin-arroba"] }],
    ["existing without a name (CE1: never invented)", { status: "found", name: "  ", emails: ["a@b.co"] }],
    ["existing whose name the history cannot keep (> 100)", { status: "found", name: "A".repeat(101), emails: ["a@b.co"] }],
  ])("%s ⇒ no variant", (_label, siigo) => {
    expect(customerRefSource(on(siigo), FORM)).toBeNull();
  });

  it("skips a malformed Siigo email and takes the next valid one", () => {
    expect(customerRefSource(on({ status: "found", name: "ANA", emails: ["roto", " b@c.co "] }), FORM)).toEqual({ name: "ANA", email: "b@c.co" });
  });

  it("final consumer ⇒ always the full body (never a reference to 222222222222)", () => {
    expect(customerRefSource(on(), { ...FORM, ...FINAL_CONSUMER_PATCH })).toBeNull();
  });
});

describe("buildCustomerRef — the exact variant (§1)", () => {
  it("cédula: id_type from the app's catalog, no check_digit, the one contact", () => {
    const ref = buildCustomerRef({ identification: { type: "CC", number: "72197276" } }, "siigo@correo.co");
    expect(JSON.stringify(ref)).toBe('{"id_type":"13","identification":"72197276","branch_office":0,"contacts":[{"email":"siigo@correo.co"}]}');
    expect(siigoCustomerRefSchema.safeParse(ref).success).toBe(true);
  });

  it("NIT: the DIAN check digit computed from the number, as the full block does", () => {
    const ref = buildCustomerRef({ identification: { type: "NIT", number: "900123456" } }, "e@empresa.co");
    expect(ref).toEqual({ id_type: "31", identification: "900123456", check_digit: "8", branch_office: 0, contacts: [{ email: "e@empresa.co" }] });
    expect(siigoCustomerRefSchema.safeParse(ref).success).toBe(true);
  });

  it("carries no name, address, person type nor fiscal responsibility", () => {
    const ref = buildCustomerRef({ identification: { type: "CC", number: "72197276" } }, "a@b.co");
    for (const key of ["person_type", "name", "address", "fiscal_responsibilities"]) expect(ref).not.toHaveProperty(key);
  });
});

it("a 100-character Siigo name still applies (the stored limit, not a stricter one)", () => {
  expect(customerRefSource(on({ status: "found", name: "A".repeat(100), emails: ["a@b.co"] }), FORM)?.name).toHaveLength(100);
});

describe("idOnlySnapshot — what the history keeps (P-CE3, CE1)", () => {
  it("name and email from Siigo; street, city, responsibility and Provet's names absent; the rest as typed", () => {
    const snap = idOnlySnapshot(FORM, { name: "RUIZ PEREZ ANA MARIA", email: "siigo@correo.co" });
    expect(snap).toEqual({
      name: "RUIZ PEREZ ANA MARIA", personType: "Person", identificationType: "CC", identificationNumber: "72197276",
      email: "siigo@correo.co", phone: "3001234567", paymentMethod: "Efectivo", paidAmount: 85000, netConfirmed: false,
    });
    expect(quickEditFormStoredSchema.safeParse(snap).success).toBe(true);
  });
});
