import { describe, it, expect } from "vitest";
import { isCustomerRef, siigoCustomerRefSchema } from "@/schemas/customerRef";
import { siigoCustomerSchema, siigoInvoicePayloadSchema } from "@/schemas/siigo";
import { invoiceRequestSchema } from "@/schemas/invoiceRequest";
import { mockSiigoInvoicePayloads } from "@/mocks/siigo";

/**
 * Plan CE · CE2 — the «solo referencia» customer (§1): an existing Siigo third
 * party WITH an email is referenced by its document alone (H1, Siigo documents
 * `identification` as the only required customer field). Strict: anything of
 * the full block (name, address, …) makes it a 400, never a half body.
 */
const full = mockSiigoInvoicePayloads[0];
const ref = { id_type: "13", identification: "72197276", branch_office: 0, contacts: [{ email: "carlos@example.com" }] };
const nitRef = { id_type: "31", identification: "900123456", check_digit: "8", branch_office: 0, contacts: [{ email: "factura@losandes.co" }] };
const payload = (customer: unknown, extra: Record<string, unknown> = {}) => ({
  ...full,
  items: [{ code: "SERV-CG-01", description: "Consulta", quantity: 1, taxed_price: 80000 }],
  customer,
  ...extra,
});
const paths = (r: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  r.success ? [] : (r.error?.issues ?? []).map((i) => i.path.join("."));

describe("siigoCustomerRefSchema — the reference variant on its own", () => {
  it("accepts the documented minimum plus the one Siigo email (cédula and NIT)", () => {
    expect(siigoCustomerRefSchema.parse(ref)).toEqual(ref);
    expect(siigoCustomerRefSchema.parse(nitRef)).toEqual(nitRef);
  });

  it("no email ⇒ no variant: absent, empty or invalid contacts are refused", () => {
    const { contacts, ...bare } = ref;
    void contacts;
    expect(siigoCustomerRefSchema.safeParse(bare).success).toBe(false);
    expect(siigoCustomerRefSchema.safeParse({ ...ref, contacts: [] }).success).toBe(false);
    expect(siigoCustomerRefSchema.safeParse({ ...ref, contacts: [{ email: "" }] }).success).toBe(false);
    expect(siigoCustomerRefSchema.safeParse({ ...ref, contacts: [{ email: "no-es-correo" }] }).success).toBe(false);
  });

  it("strict: a field of the full block (name, address, fiscal, person_type, contact name) is refused", () => {
    for (const extra of [
      { name: ["CARLOS ANDRES", "CONSUEGRA PRIMO"] },
      { address: full.customer.address },
      { fiscal_responsibilities: [{ code: "R-99-PN" }] },
      { phones: [{ number: "3105550101" }] },
    ]) {
      expect(siigoCustomerRefSchema.safeParse({ ...ref, ...extra }).success).toBe(false);
    }
    expect(siigoCustomerRefSchema.safeParse({ ...ref, contacts: [{ email: "carlos@example.com", first_name: "Carlos" }] }).success).toBe(false);
  });

  it("the identification rules of the full block apply as they are (9.5)", () => {
    expect(paths(siigoCustomerRefSchema.safeParse({ ...ref, id_type: "99" }))).toContain("id_type");
    expect(paths(siigoCustomerRefSchema.safeParse({ ...ref, identification: "72-19" }))).toContain("identification");
    expect(paths(siigoCustomerRefSchema.safeParse({ ...ref, check_digit: "1" }))).toEqual(["check_digit"]);
    const { check_digit, ...nitNoDv } = nitRef;
    void check_digit;
    expect(paths(siigoCustomerRefSchema.safeParse(nitNoDv))).toEqual(["check_digit"]);
    expect(paths(siigoCustomerRefSchema.safeParse({ ...nitRef, check_digit: "3" }))).toEqual(["check_digit"]);
    expect(siigoCustomerRefSchema.safeParse({ ...ref, branch_office: 1 }).success).toBe(false);
  });

  it("isCustomerRef: only the variant (no person_type) is a reference", () => {
    expect(isCustomerRef(siigoCustomerRefSchema.parse(ref))).toBe(true);
    expect(isCustomerRef(siigoCustomerSchema.parse(full.customer))).toBe(false);
  });
});

describe("siigoInvoicePayloadSchema — the customer accepts either branch, never a mix", () => {
  it("the full customer parses exactly as before (same output as siigoCustomerSchema)", () => {
    const parsed = siigoInvoicePayloadSchema.parse(payload(full.customer));
    expect(parsed.customer).toEqual(siigoCustomerSchema.parse(full.customer));
    expect(JSON.stringify(parsed.customer)).toBe(JSON.stringify(siigoCustomerSchema.parse(full.customer)));
  });

  it("a full customer keeps its own error path (no generic union error)", () => {
    const { address, ...noAddress } = full.customer;
    void address;
    expect(paths(siigoInvoicePayloadSchema.safeParse(payload(noAddress)))).toEqual(["customer.address"]);
  });

  it("a full block without person_type is reported as such, not as unknown keys of the reference", () => {
    const { person_type, ...noType } = full.customer;
    void person_type;
    expect(paths(siigoInvoicePayloadSchema.safeParse(payload(noType)))).toEqual(["customer.person_type"]);
  });

  it("the reference variant passes the payload schema", () => {
    expect(siigoInvoicePayloadSchema.parse(payload(ref)).customer).toEqual(ref);
  });

  it("name without address (a half body) ⇒ refused, with or without person_type", () => {
    expect(siigoInvoicePayloadSchema.safeParse(payload({ ...ref, name: ["CARLOS", "CONSUEGRA"] })).success).toBe(false);
    expect(siigoInvoicePayloadSchema.safeParse(payload({ ...ref, person_type: "Person", name: ["CARLOS", "CONSUEGRA"] })).success).toBe(false);
  });

  it("mail.send on a stamped invoice uses the variant's contact (10.13 unchanged)", () => {
    expect(siigoInvoicePayloadSchema.safeParse(payload(ref, { stamp: { send: true }, mail: { send: true } })).success).toBe(true);
    const r = siigoInvoicePayloadSchema.safeParse(payload(ref, { stamp: { send: false }, mail: { send: true } }));
    expect(paths(r)).toEqual(["mail.send"]);
  });

  it("invoiceRequestSchema carries the variant through `payload.customer`", () => {
    const body = { documentKey: "11260009911", invoiceId: "INV-1", consultationId: "C-1", expectedTotal: 80000, payload: payload(ref) };
    expect(invoiceRequestSchema.parse(body).payload.customer).toEqual(ref);
    expect(invoiceRequestSchema.safeParse({ ...body, payload: payload({ ...ref, address: full.customer.address }) }).success).toBe(false);
  });
});
