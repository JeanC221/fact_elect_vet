import { describe, expect, it } from "vitest";
import { mockSiigoInvoicePayloads } from "@/mocks/siigo";
import {
  EXTERNAL_INVOICE_MATCH_CODE,
  MAX_EXTERNAL_MATCHES,
  externalInvoiceMatchError,
  externalInvoiceMatchErrorSchema,
  invoiceRequestSchema,
  unconfirmedExternalMatches,
} from "@/schemas/invoiceRequest";

const payload = {
  ...mockSiigoInvoicePayloads[0],
  items: [{ code: "SERV-CG-01", description: "Consulta", quantity: 1, taxed_price: 80000 }],
};
const body = { documentKey: "11260000991", invoiceId: "18", consultationId: "16471", expectedTotal: 80000, payload };

describe("invoiceRequestSchema keys (Plan V · V2.3, D-1/D-3)", () => {
  it("takes the Provet invoice number as the key, with the invoice and the consultation apart", () => {
    const r = invoiceRequestSchema.parse(body);
    expect([r.documentKey, r.invoiceId, r.consultationId]).toEqual(["11260000991", "18", "16471"]);
  });

  it.each(["documentKey", "invoiceId", "consultationId"])("refuses a request without %s (400, before any claim)", (field) => {
    const { [field as keyof typeof body]: _drop, ...rest } = body;
    expect(invoiceRequestSchema.safeParse(rest).success).toBe(false);
  });

  it.each([
    ["a bare consultation id (the old key)", "16471"],
    ["a draft key", "borrador-18"],
    ["a consultation-without-invoice key", "consulta-16471"],
    ["10 digits", "1126000099"],
    ["a JS number", 11260000991],
    ["spaces around it", " 11260000991 "],
  ])("refuses %s as documentKey: only a Finalized number is emittable", (_l, documentKey) => {
    expect(invoiceRequestSchema.safeParse({ ...body, documentKey }).success).toBe(false);
  });

  it.each([["blank", "  "], ["over-long", "9".repeat(101)], ["a number", 18]])("refuses a %s invoiceId", (_l, invoiceId) => {
    expect(invoiceRequestSchema.safeParse({ ...body, invoiceId }).success).toBe(false);
  });

  // Plan V · V1.5 — a counter sale has no consultation: `null`, said explicitly (absent stays a 400 above).
  it("V1.5: takes consultationId null as a counter sale", () => {
    expect(invoiceRequestSchema.parse({ ...body, consultationId: null }).consultationId).toBeNull();
  });

  it.each([["blank", "  "], ["a number", 16471]])("V1.5: still refuses a %s consultationId", (_l, consultationId) => {
    expect(invoiceRequestSchema.safeParse({ ...body, consultationId }).success).toBe(false);
  });
});

describe("invoiceRequestSchema.confirmedExternalMatches (F.8a)", () => {
  it("is absent when not sent: nothing is ever confirmed by default", () => {
    expect(invoiceRequestSchema.parse(body).confirmedExternalMatches).toBeUndefined();
  });

  it("keeps the names, trimmed", () => {
    const r = invoiceRequestSchema.parse({ ...body, confirmedExternalMatches: [" FV-3-19861 ", "FV-3-20422"] });
    expect(r.confirmedExternalMatches).toEqual(["FV-3-19861", "FV-3-20422"]);
  });

  it("accepts an empty list (confirms nothing)", () => {
    expect(invoiceRequestSchema.parse({ ...body, confirmedExternalMatches: [] }).confirmedExternalMatches).toEqual([]);
  });

  it.each([
    ["not an array", "FV-3-19861"],
    ["a blank name", ["  "]],
    ["a non-string", [19861]],
    ["a control character", ["FV-3-1\n9861"]],
    ["an over-long name", ["F".repeat(61)]],
    ["more names than a 409 can carry", Array.from({ length: MAX_EXTERNAL_MATCHES + 1 }, (_, i) => `FV-3-${i}`)],
    ["null", null],
  ])("refuses %s (route's Zod 400, before any claim)", (_label, value) => {
    expect(invoiceRequestSchema.safeParse({ ...body, confirmedExternalMatches: value }).success).toBe(false);
  });
});

describe("unconfirmedExternalMatches (F.8a)", () => {
  it("nothing found → emits, with or without a confirmation", () => {
    expect(unconfirmedExternalMatches([], undefined)).toBeNull();
    expect(unconfirmedExternalMatches([], ["FV-3-19861"])).toBeNull();
  });

  it("a match and no confirmation → the found set", () => {
    expect(unconfirmedExternalMatches(["FV-3-19861"], undefined)).toEqual(["FV-3-19861"]);
    expect(unconfirmedExternalMatches(["FV-3-19861"], [])).toEqual(["FV-3-19861"]);
  });

  it("the same set → emits; order, repeats and spaces do not matter", () => {
    expect(unconfirmedExternalMatches(["FV-3-20425", "FV-3-20422"], ["FV-3-20422", " FV-3-20425", "FV-3-20422"])).toBeNull();
  });

  it("a new FV since the dialog (R-F9) → asks again with the whole set, in FV order", () => {
    expect(unconfirmedExternalMatches(["FV-3-20430", "FV-3-9", "FV-3-20422"], ["FV-3-20422", "FV-3-9"])).toEqual([
      "FV-3-9",
      "FV-3-20422",
      "FV-3-20430",
    ]);
  });

  it("a confirmed FV no longer found → asks again (equality, not «covers»)", () => {
    expect(unconfirmedExternalMatches(["FV-3-20422"], ["FV-3-20422", "FV-3-20425"])).toEqual(["FV-3-20422"]);
  });

  it("a different FV with the same count → asks again", () => {
    expect(unconfirmedExternalMatches(["FV-3-20422"], ["FV-3-20423"])).toEqual(["FV-3-20422"]);
  });

  it("names are compared exactly (no case folding)", () => {
    expect(unconfirmedExternalMatches(["FV-3-20422"], ["fv-3-20422"])).toEqual(["FV-3-20422"]);
  });
});

describe("externalInvoiceMatchError (F.8a — 409 body)", () => {
  const a = { name: "FV-3-20425", date: "2026-10-21", total: 85000 };
  const b = { name: "FV-3-20422", date: "2026-10-21", total: 85000 };

  it("builds the code, the FVs in number order and a text that says nothing was sent or held", () => {
    const r = externalInvoiceMatchError("la consulta #48214", [a, b]);
    expect(r.error.code).toBe(EXTERNAL_INVOICE_MATCH_CODE);
    expect(r.error.matches.map((m) => m.name)).toEqual(["FV-3-20422", "FV-3-20425"]);
    expect(r.error.message).toContain("#48214");
    expect(r.error.message).toContain("las facturas FV-3-20422, FV-3-20425");
    expect(r.error.message).toMatch(/No se envió nada a Siigo y la consulta no quedó bloqueada\.$/);
    expect(externalInvoiceMatchErrorSchema.parse(r)).toEqual(r);
  });

  it("V1.5: names a counter sale by its invoice number, never as a consultation", () => {
    const m = externalInvoiceMatchError("la venta de mostrador 11260000991", [a]).error.message;
    expect(m).toContain("para la venta de mostrador 11260000991.");
    expect(m).not.toContain("consulta #");
    expect(m).toMatch(/No se envió nada a Siigo y la factura no quedó bloqueada\.$/);
  });

  it("the consultation text is unchanged byte for byte", () => {
    expect(externalInvoiceMatchError("la consulta #16471", [{ name: "FV-3-19861", date: "2026-10-20", total: 90000 }]).error.message).toBe(
      "Siigo ya tiene la factura FV-3-19861 del mismo cliente, por el mismo total y de esos días, para la consulta #16471. " +
        "Revise en Siigo Nube si esta venta ya está facturada antes de emitir. " +
        "No se envió nada a Siigo y la consulta no quedó bloqueada.",
    );
  });

  it("singular text for one FV", () => {
    expect(externalInvoiceMatchError("la consulta #16471", [{ name: "FV-3-19861", date: "2026-10-20", total: 90000 }]).error.message).toContain(
      "la factura FV-3-19861 ",
    );
  });

  it("echoing its names back confirms exactly that set", () => {
    const r = externalInvoiceMatchError("la consulta #48214", [a, b]);
    const sent = invoiceRequestSchema.parse({ ...body, confirmedExternalMatches: r.error.matches.map((m) => m.name) });
    expect(unconfirmedExternalMatches([a.name, b.name], sent.confirmedExternalMatches)).toBeNull();
  });

  it.each([
    ["no match (route bug, never a reason to emit)", []],
    ["a repeated FV", [a, a]],
    ["more FVs than a request can confirm", Array.from({ length: MAX_EXTERNAL_MATCHES + 1 }, (_, i) => ({ ...a, name: `FV-3-${i}` }))],
    ["a date that is not a day", [{ ...a, date: "21/10/2026" }]],
    ["a non-finite total", [{ ...a, total: Number.NaN }]],
  ])("throws on %s", (_label, matches) => {
    expect(() => externalInvoiceMatchError("la consulta #1", matches)).toThrow();
  });

  it("the schema refuses another code or a body without matches", () => {
    expect(externalInvoiceMatchErrorSchema.safeParse({ error: { code: "before_billing_start", message: "x", matches: [a] } }).success).toBe(false);
    expect(externalInvoiceMatchErrorSchema.safeParse({ error: { code: EXTERNAL_INVOICE_MATCH_CODE, message: "x" } }).success).toBe(false);
  });
});
