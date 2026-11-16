import { describe, it, expect } from "vitest";
import {
  siigoInvoiceResponseSchema,
  siigoInvoiceItemSchema,
  siigoPaymentSchema,
  siigoInvoicePayloadSchema,
  siigoProductSchema,
  siigoSellerSchema,
  siigoDocumentTypeCatalogEntrySchema,
  mailSendFor,
} from "./siigo";

/**
 * Direct schema coverage for the Siigo contract.
 *
 * These schemas sit on the boundary where a wrong parse is expensive:
 *  - `siigoInvoiceResponseSchema` decides what the UI shows as the DIAN state
 *    of a legal document (Draft / Accepted / Rejected);
 *  - `siigoInvoiceItemSchema` decides whether an invoice line is billed with
 *    the VAT applied once or twice;
 *  - a parse failure on a SUCCESSFUL Siigo POST leaves the emission claim in
 *    `unknown`, which blocks the consultation even though the document exists.
 *
 * Everything asserted here was checked against the real schema behaviour, not
 * assumed.
 */

/** Minimal valid payload; individual tests override one field at a time. */
const basePayload = {
  document: { id: 1 },
  date: "2026-01-15",
  customer: {
    person_type: "Person" as const,
    id_type: "13",
    identification: "1020304050",
    branch_office: 0 as const,
    name: ["Ana", "Ruiz"],
    address: { address: "Calle 1 # 2-3", city: { country_code: "Co", state_code: "08", city_code: "08001" } }, fiscal_responsibilities: [{ code: "R-99-PN" }],
  },
  seller: 7,
  items: [{ code: "SRV-01", description: "Consulta general", quantity: 1, taxed_price: 119000 }],
  payments: [{ id: 5, value: 119000 }],
  stamp: { send: true },
  mail: { send: false },
};

describe("siigoInvoiceResponseSchema — stamp flattening", () => {
  /**
   * UNVERIFIED SHAPE. No populated `stamp` with a CUFE has ever been observed
   * on this project: `stamp.send: true` was refused with
   * `{"Code":"document_settings", ..., "Params":["stamp.send"]}`.
   *
   * CORRECTION (2026-09-07): this comment used to attribute that refusal to
   * every sandbox document type being `electronic_type: "NoElectronic"`. That
   * was false — a real `GET /v1/document-types` returns 72 ElectronicInvoice
   * types for FV and 19 ElectronicCreditNote for NC. What is unknown is which
   * of them belongs to this account, since the sandbox is multi-tenant. See
   * the comment on `siigoInvoiceRawResponseSchema` in `./siigo.ts`.
   *
   * The fixture below follows Siigo's documentation, not a captured response.
   * Re-check it against a real stamped document.
   */
  it("flattens stamp.cufe and stamp.status to the root on an Accepted DIAN response", () => {
    const parsed = siigoInvoiceResponseSchema.parse({
      id: "b3f1c2d4-0000-4a11-9c3e-6a5b4c3d2e1f",
      number: 481,
      name: "FV-1-481",
      stamp: {
        status: "Accepted",
        cufe: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
        observations: "Documento validado por la DIAN",
      },
    });

    expect(parsed.status).toBe("Accepted");
    expect(parsed.cufe).toBe(
      "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
    );
    expect(parsed.observations).toBe("Documento validado por la DIAN");
    // The nested original survives the transform: passthrough keeps the raw shape.
    expect(parsed.stamp?.cufe).toBe(parsed.cufe);
  });

  /**
   * The schema deliberately types `stamp.status` as a free string, NOT an enum:
   * an unrecognised DIAN state must not blow up the parse of a document that
   * already exists. Audit 2026-11-04 (F-13): what it RECORDS is the DIAN
   * refresher's rule (`initialDianRecord`): `Accepted` only with its CUFE,
   * anything not Accepted/Rejected is `Draft` (re-read by the refresher).
   */
  it.each([
    ["Draft", "Draft"],
    ["Accepted", "Draft"], // no CUFE: never recorded as Accepted (F-13)
    ["Rejected", "Rejected"],
    ["Annulled", "Draft"],
    ["EnProceso", "Draft"],
  ])("never rejects the status %s; records %s", (status, recorded) => {
    const parsed = siigoInvoiceResponseSchema.parse({ id: "inv-1", stamp: { status } });
    expect(parsed.status).toBe(recorded);
    expect(parsed.stamp?.status).toBe(status); // the raw value stays readable
  });

  it("F-13 — Accepted WITHOUT a CUFE is not recorded as an accepted document with an empty CUFE", () => {
    const parsed = siigoInvoiceResponseSchema.parse({ id: "inv-9", stamp: { status: "Accepted", cude: "only-a-cude" } });
    expect(parsed.status).toBe("Draft");
    expect(parsed.cufe).toBe("");
  });

  /**
   * THE OBSERVED CASE. Verified against the real Siigo sandbox: an unstamped
   * invoice comes back with no `stamp` key at all. Root keys observed were
   * balance, cost_center, customer, date, document, id, items, mail, metadata,
   * name, number, observations, payments, prefix, public_url, seller, total.
   */
  it("defaults to Draft with an empty cufe when stamp is absent entirely (OBSERVED sandbox response)", () => {
    const parsed = siigoInvoiceResponseSchema.parse({ id: "inv-2", number: 12 });
    expect(parsed.status).toBe("Draft");
    expect(parsed.cufe).toBe("");
    expect(parsed.observations).toBeUndefined();
  });

  it("defaults to Draft with an empty cufe when stamp is present but empty", () => {
    const parsed = siigoInvoiceResponseSchema.parse({ id: "inv-3", stamp: {} });
    expect(parsed.status).toBe("Draft");
    expect(parsed.cufe).toBe("");
  });

  /**
   * DEFENSIVE, NOT OBSERVED. The real sandbox response for an unstamped
   * invoice omits `stamp` entirely (covered by the test above); it does not
   * send `stamp: null`. `.nullish()` covers this case anyway because a
   * rejection on a successful POST is the worst outcome available here —
   * `POST /api/invoices` reads a post-emission validation failure as ambiguous
   * and pins the claim to `unknown`, wedging a consultation whose invoice
   * exists. Accepting a null we have never seen costs nothing.
   */
  it("treats a null stamp as unstamped instead of throwing", () => {
    const parsed = siigoInvoiceResponseSchema.parse({ id: "inv-4", stamp: null });
    expect(parsed.status).toBe("Draft");
    expect(parsed.cufe).toBe("");
    expect(parsed.observations).toBeUndefined();
  });

  it("treats null cufe / status / observations inside stamp as unstamped instead of throwing", () => {
    const parsed = siigoInvoiceResponseSchema.parse({
      id: "inv-5",
      stamp: { status: null, cufe: null, observations: null, errors: null },
    });
    expect(parsed.status).toBe("Draft");
    expect(parsed.cufe).toBe("");
    expect(parsed.observations).toBeUndefined();
  });

  it("never yields undefined where the UI expects a string", () => {
    for (const raw of [
      { id: "a" },
      { id: "a", stamp: null },
      { id: "a", stamp: {} },
      { id: "a", stamp: { status: null, cufe: null } },
      { id: "a", stamp: { status: "Rejected" } },
    ]) {
      const parsed = siigoInvoiceResponseSchema.parse(raw);
      expect(typeof parsed.cufe).toBe("string");
      expect(typeof parsed.status).toBe("string");
    }
  });

  it("still rejects a response without an id — an invoice with no identifier is unusable", () => {
    expect(siigoInvoiceResponseSchema.safeParse({ stamp: { status: "Accepted" } }).success).toBe(false);
  });
});

describe("siigoInvoiceItemSchema — the price / taxed_price XOR rule", () => {
  const line = { code: "SRV-01", description: "Consulta general", quantity: 1 };

  it("accepts a line carrying only taxed_price", () => {
    expect(siigoInvoiceItemSchema.safeParse({ ...line, taxed_price: 119000 }).success).toBe(true);
  });

  it("accepts a line carrying only price", () => {
    expect(siigoInvoiceItemSchema.safeParse({ ...line, price: 100000 }).success).toBe(true);
  });

  it("REJECTS a line carrying both price and taxed_price — a stale price would silently overcharge", () => {
    const result = siigoInvoiceItemSchema.safeParse({ ...line, price: 100000, taxed_price: 119000 });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(["taxed_price"]);
    }
  });

  it("REJECTS a line carrying neither price nor taxed_price — a free line on a legal document", () => {
    expect(siigoInvoiceItemSchema.safeParse(line).success).toBe(false);
  });

  it("REJECTS a taxed_price with more than 6 decimals (Siigo's real limit — H-4, was wrongly capped at 2)", () => {
    expect(siigoInvoiceItemSchema.safeParse({ ...line, taxed_price: 119000.1234567 }).success).toBe(false);
  });

  it("accepts a taxed_price with exactly 2 decimals", () => {
    expect(siigoInvoiceItemSchema.safeParse({ ...line, taxed_price: 119000.12 }).success).toBe(true);
  });

  it("accepts a taxed_price with up to 6 decimals — the previous 2-decimal cap silently rejected valid Siigo payloads (H-4)", () => {
    expect(siigoInvoiceItemSchema.safeParse({ ...line, taxed_price: 119000.123456 }).success).toBe(true);
  });

  it("REJECTS a price with more than 6 decimals as well", () => {
    expect(siigoInvoiceItemSchema.safeParse({ ...line, price: 100000.1234567 }).success).toBe(false);
  });

  it("accepts a price with up to 6 decimals (H-4)", () => {
    expect(siigoInvoiceItemSchema.safeParse({ ...line, price: 100000.456 }).success).toBe(true);
  });

  it("REJECTS a quantity with more than 2 decimals (H-4 — was completely unvalidated; a Provet dosage quantity like 0.028 passed Zod and Siigo rejected it, burning the Idempotency-Key)", () => {
    expect(siigoInvoiceItemSchema.safeParse({ ...line, quantity: 0.028, taxed_price: 119000 }).success).toBe(false);
  });

  it("accepts a quantity with up to 2 decimals", () => {
    expect(siigoInvoiceItemSchema.safeParse({ ...line, quantity: 2.5, taxed_price: 119000 }).success).toBe(true);
  });

  it("carries the mapped product tax ids through untouched", () => {
    const parsed = siigoInvoiceItemSchema.parse({ ...line, taxed_price: 119000, taxes: [{ id: 1234 }] });
    expect(parsed.taxes).toEqual([{ id: 1234 }]);
  });
});

/**
 * H-18 — gift/giveaway lines (`price: 0`). Siigo's documented contract
 * (docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md §3.8): a line with `price: 0` requires
 * `tax_base` (the real declared value) and `taxpayer` (`"Company"` or
 * `"Customer"`) — otherwise the DIAN never sees what was actually given away.
 * `price` itself was `.positive()` before this — a real Provet giveaway row
 * (PureVax DH2PP Vaccine, measured against the live tenant, 10 of 223
 * invoicerows) hit exactly this and was dropped upstream in
 * `provetToQueue.ts` rather than represented.
 */
describe("siigoInvoiceItemSchema — gift lines (price: 0, H-18)", () => {
  const line = { code: "VAC-01", description: "Vacuna obsequio", quantity: 1 };

  it("accepts price: 0 together with tax_base and taxpayer", () => {
    const result = siigoInvoiceItemSchema.safeParse({
      ...line,
      price: 0,
      tax_base: 45000,
      taxpayer: "Company",
    });
    expect(result.success).toBe(true);
  });

  it("REJECTS price: 0 without tax_base — Siigo has no idea what was given away", () => {
    const result = siigoInvoiceItemSchema.safeParse({ ...line, price: 0, taxpayer: "Company" });
    expect(result.success).toBe(false);
  });

  it("REJECTS price: 0 without taxpayer — Siigo needs to know who absorbs the IVA", () => {
    const result = siigoInvoiceItemSchema.safeParse({ ...line, price: 0, tax_base: 45000 });
    expect(result.success).toBe(false);
  });

  it("REJECTS a taxpayer value other than Company or Customer", () => {
    const result = siigoInvoiceItemSchema.safeParse({
      ...line,
      price: 0,
      tax_base: 45000,
      taxpayer: "Clinic",
    });
    expect(result.success).toBe(false);
  });

  it("REJECTS tax_base / taxpayer on a normal (non-gift) taxed_price line — those keys only mean something when price is 0", () => {
    const result = siigoInvoiceItemSchema.safeParse({
      ...line,
      taxed_price: 119000,
      tax_base: 45000,
      taxpayer: "Company",
    });
    expect(result.success).toBe(false);
  });

  it("REJECTS a negative tax_base", () => {
    const result = siigoInvoiceItemSchema.safeParse({
      ...line,
      price: 0,
      tax_base: -1,
      taxpayer: "Company",
    });
    expect(result.success).toBe(false);
  });
});

describe("siigoInvoicePayloadSchema — observations bound", () => {
  it("accepts observations at exactly the 4000-character limit (H-5 — Siigo's real limit; was wrongly capped at 500)", () => {
    const result = siigoInvoicePayloadSchema.safeParse({ ...basePayload, observations: "x".repeat(4000) });
    expect(result.success).toBe(true);
  });

  it("REJECTS observations above 4000 characters — the field carries the reconciliation marker and must never be truncated by Siigo", () => {
    const result = siigoInvoicePayloadSchema.safeParse({ ...basePayload, observations: "x".repeat(4001) });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(["observations"]);
    }
  });

  it("accepts observations well past the old 500-char cap (H-5 — a payload this size was silently rejected before the fix)", () => {
    const result = siigoInvoicePayloadSchema.safeParse({ ...basePayload, observations: "x".repeat(1500) });
    expect(result.success).toBe(true);
  });

  it("accepts a payload with no observations at all", () => {
    expect(siigoInvoicePayloadSchema.safeParse(basePayload).success).toBe(true);
  });

  it("propagates the item XOR rule up through the payload", () => {
    const bad = {
      ...basePayload,
      items: [{ code: "SRV-01", description: "Consulta", quantity: 1, price: 100000, taxed_price: 119000 }],
    };
    expect(siigoInvoicePayloadSchema.safeParse(bad).success).toBe(false);
  });
});

describe("siigoProductSchema — optional taxes array", () => {
  const product = { id: "p-1", code: "SRV-01", name: "Consulta general" };

  it("parses a product whose taxes array is populated (Taxed product, IVA 19%)", () => {
    const parsed = siigoProductSchema.parse({
      ...product,
      tax_classification: "Taxed",
      taxes: [{ id: 4321, name: "IVA", type: "IVA", percentage: 19 }],
    });
    expect(parsed.taxes).toHaveLength(1);
    expect(parsed.taxes?.[0].id).toBe(4321);
  });

  it("parses a product with NO taxes key at all (Excluded / Exempt products legitimately have none)", () => {
    const parsed = siigoProductSchema.parse({ ...product, tax_classification: "Excluded" });
    expect(parsed.taxes).toBeUndefined();
  });

  it("parses a product with an EMPTY taxes array without throwing", () => {
    const parsed = siigoProductSchema.parse({ ...product, taxes: [] });
    expect(parsed.taxes).toEqual([]);
  });

  it("keeps unmodelled Siigo fields via passthrough, so a catalogue sync never drops data", () => {
    const parsed = siigoProductSchema.parse({ ...product, account_group: { id: 1, name: "Servicios" } });
    expect((parsed as Record<string, unknown>).account_group).toEqual({ id: 1, name: "Servicios" });
  });

  it("sanitises the product name (Siigo rejects quotes in text fields)", () => {
    const parsed = siigoProductSchema.parse({ ...product, name: 'Consulta "urgente"' });
    expect(parsed.name).toBe("Consulta urgente");
  });
});

/**
 * H-18 — `prices[]`, needed to derive `tax_base` for gift lines.
 *
 * OBSERVED against the real Siigo sandbox (GET /v1/products, 130 products,
 * 2026-09-15): every product that has `prices` at all carries exactly ONE
 * entry with exactly ONE `price_list` item (`position: 1`). 21 of 130
 * products (~16%) have no `prices` key at all — a real, common case, not a
 * theoretical one. No product with more than one price or more than one
 * price_list entry was observed; that shape stays unhandled deliberately
 * (see the mapper's fail-loud guard) rather than guessed at.
 */
describe("siigoProductSchema — prices[] (H-18)", () => {
  const product = { id: "p-1", code: "VAC-01", name: "Vacuna" };

  it("parses the observed single-price-list shape", () => {
    const parsed = siigoProductSchema.parse({
      ...product,
      prices: [{ currency_code: "COP", price_list: [{ position: 1, name: "Retail", value: 45000 }] }],
    });
    expect(parsed.prices?.[0]?.price_list?.[0]?.value).toBe(45000);
  });

  it("parses a product with no prices key at all (observed: ~16% of the real catalog)", () => {
    const parsed = siigoProductSchema.parse(product);
    expect(parsed.prices).toBeUndefined();
  });

  /**
   * REGRESSION GUARD — schema output must be re-parseable by its own schema.
   *
   * `.min(1)` runs BEFORE `.transform(sanitizeText)`, so a name made entirely
   * of quotes or control characters passed the length check and came out as
   * "". That empty string then failed the same schema on a second parse, which
   * made any double-validation (route re-checking what the service already
   * validated) blow up on data the service had accepted. Worse, an empty name
   * silently reached the invoice payload. The length is now also enforced
   * AFTER sanitising, so the record is rejected at the source instead.
   */
  it("REJECTS a name that sanitises down to nothing, instead of emitting an empty string", () => {
    expect(siigoProductSchema.safeParse({ ...product, name: "''" }).success).toBe(false);
    expect(siigoProductSchema.safeParse({ ...product, name: "\u201C\u201D" }).success).toBe(false);
  });

  it("is idempotent: parsing its own output again succeeds and is unchanged", () => {
    const once = siigoProductSchema.parse({ ...product, name: 'Consulta "urgente"' });
    const twice = siigoProductSchema.parse(once);
    expect(twice).toEqual(once);
  });
});

describe("sanitised text fields are idempotent across every catalogue schema", () => {
  it("re-parses a parsed seller without failing on its own sanitised names", () => {
    const once = siigoSellerSchema.parse({ id: 1, first_name: 'Ana "A"', last_name: "Ruiz", active: true });
    expect(siigoSellerSchema.safeParse(once).success).toBe(true);
  });

  it("REJECTS a seller whose name sanitises to nothing", () => {
    expect(siigoSellerSchema.safeParse({ id: 1, first_name: "''", last_name: "Ruiz", active: true }).success).toBe(false);
  });

  it("re-parses a parsed document type without failing on its own sanitised name", () => {
    const once = siigoDocumentTypeCatalogEntrySchema.parse({
      id: 2372, code: "1", name: 'Factura "de venta"', type: "FV", active: true,
    });
    expect(siigoDocumentTypeCatalogEntrySchema.safeParse(once).success).toBe(true);
  });

  it("REJECTS an invoice line whose description sanitises to nothing — that line would reach the DIAN blank", () => {
    const result = siigoInvoiceItemSchema.safeParse({
      code: "SRV-01", description: "''", quantity: 1, taxed_price: 119000,
    });
    expect(result.success).toBe(false);
  });

  it("REJECTS a customer whose name element sanitises to nothing", () => {
    const bad = { ...basePayload, customer: { ...basePayload.customer, name: ["''", "Ruiz"] } };
    expect(siigoInvoicePayloadSchema.safeParse(bad).success).toBe(false);
  });
});

describe("10.13 — mail.send tied to stamp.send and to a customer contact", () => {
  const contact = { first_name: "Ana", last_name: "Ruiz", email: "ana@example.com" };
  const withContact = { ...basePayload, customer: { ...basePayload.customer, contacts: [contact] } };

  it("mailSendFor: only a stamped document with a contact is emailed", () => {
    expect(mailSendFor(true, true)).toBe(true);
    expect(mailSendFor(true, false)).toBe(false);
    expect(mailSendFor(false, true)).toBe(false);
    expect(mailSendFor(false, false)).toBe(false);
  });

  it("accepts mail.send true on a stamped invoice whose customer has a contact", () => {
    expect(siigoInvoicePayloadSchema.safeParse({ ...withContact, mail: { send: true } }).success).toBe(true);
  });

  it("REJECTS mail.send true with stamp.send false — Siigo would email a document with no DIAN validity", () => {
    const r = siigoInvoicePayloadSchema.safeParse({ ...withContact, stamp: { send: false }, mail: { send: true } });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["mail", "send"]);
  });

  it("REJECTS mail.send true when the customer carries no contact", () => {
    const r = siigoInvoicePayloadSchema.safeParse({ ...basePayload, mail: { send: true } });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["mail", "send"]);
  });

  it("accepts mail.send false in every case (never emailing is always allowed)", () => {
    expect(siigoInvoicePayloadSchema.safeParse({ ...basePayload, stamp: { send: false }, mail: { send: false } }).success).toBe(true);
    expect(siigoInvoicePayloadSchema.safeParse({ ...withContact, mail: { send: false } }).success).toBe(true);
  });
});

/** P4/A2 T5 — `payments[].due_date` ([DOC] API_SIIGO_REFERENCIA_COMPLETA.md:406, :408). Invented ids. */
describe("siigoPaymentSchema — due_date (modo crédito, P4/A2 T5)", () => {
  it("acepta una forma de pago con due_date yyyy-MM-dd y lo conserva", () => {
    expect(siigoPaymentSchema.parse({ id: 7001, value: 100, due_date: "2026-11-12" })).toEqual({ id: 7001, value: 100, due_date: "2026-11-12" });
  });

  it("sigue aceptando una forma de pago sin due_date, sin añadir la clave", () => {
    expect(siigoPaymentSchema.parse({ id: 5636, value: 100 })).not.toHaveProperty("due_date");
  });

  it("rechaza un due_date que no es yyyy-MM-dd", () => {
    for (const due_date of ["12/11/2026", "2026-11-12T00:00:00Z", "", "2026-1-12"]) {
      expect(siigoPaymentSchema.safeParse({ id: 7001, value: 100, due_date }).success).toBe(false);
    }
  });

  it("el payload conserva due_date (antes se descartaba en silencio, V-3)", () => {
    const parsed = siigoInvoicePayloadSchema.parse({ ...basePayload, payments: [{ id: 7001, value: 119000, due_date: "2026-01-15" }] });
    expect(parsed.payments[0]).toEqual({ id: 7001, value: 119000, due_date: "2026-01-15" });
  });

  it("REJECTS dos pagos con due_date: Siigo solo permite un medio con vencimiento", () => {
    const r = siigoInvoicePayloadSchema.safeParse({
      ...basePayload,
      payments: [{ id: 7001, value: 100000, due_date: "2026-01-15" }, { id: 7002, value: 19000, due_date: "2026-01-15" }],
    });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["payments"]);
  });

  it("acepta un pago con due_date junto a otro sin él", () => {
    const r = siigoInvoicePayloadSchema.safeParse({
      ...basePayload,
      payments: [{ id: 7001, value: 100000, due_date: "2026-01-15" }, { id: 5, value: 19000 }],
    });
    expect(r.success).toBe(true);
  });
});
