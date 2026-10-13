import { describe, it, expect, vi, afterEach } from "vitest";
import {
  provetToSiigoInvoice,
  MissingEmissionSettingError,
  PaymentTypeRequiresDueDateError,
  MissingGiftTaxBaseError,
  UnmappedItemError,
  findUnmappedItems,
  type ProvetToSiigoOptions,
} from "./provetToSiigo";
import { UnmappedPaymentMethodError, type CatalogMapping } from "@/mappers/catalogMapping";
import type { EnvironmentMode } from "@/mappers/credentials";
import { siigoInvoicePayloadSchema, type SiigoProduct } from "@/schemas/siigo";
import { mockConsultations, mockClients, mockPatients } from "@/mocks/provet";
import { mockSiigoProducts } from "@/mocks/siigo";

// 10.10: every line must bill under a catalog product, so the mock lines with
// no counterpart in `mockSiigoProducts` get one here (same code as in Provet).
const labProduct: SiigoProduct = { id: "PROD-LAB", code: "LAB-HEM-01", name: "Hemograma Completo" };
const nailProduct: SiigoProduct = { id: "PROD-CUN", code: "SERV-CUN-01", name: "Corte de Uñas" };
const testProducts: SiigoProduct[] = [...mockSiigoProducts, labProduct, nailProduct];

const baseMapping: CatalogMapping = {
  items: [
    { provetCode: "SERV-CG-01", siigoProductId: "PROD-001" },
    { provetCode: "LAB-HEM-01", siigoProductId: "PROD-LAB" },
    { provetCode: "VAC-OCT-01", siigoProductId: "PROD-002" },
    { provetCode: "MED-DES-05", siigoProductId: "PROD-003" },
    { provetCode: "SERV-CUN-01", siigoProductId: "PROD-CUN" },
  ],
  payments: [
    { provetMethod: "Tarjeta Crédito", siigoPaymentTypeId: 5636 },
    { provetMethod: "Efectivo", siigoPaymentTypeId: 10948 },
    { provetMethod: "Transferencia", siigoPaymentTypeId: 8466 },
  ],
  version: 1,
  updatedAt: "2026-08-26T00:00:00.000Z",
  documentTypeId: 2372,
  creditNoteDocumentTypeId: 2379,
  sellerId: 62,
};

const opts = (
  mode: EnvironmentMode = "sandbox",
  mapping: CatalogMapping = baseMapping,
): ProvetToSiigoOptions => ({ mapping, siigoProducts: testProducts, mode, documentTypeId: 2372, sellerId: 62 });

const map = (i: number, o: ProvetToSiigoOptions = opts()) =>
  provetToSiigoInvoice(mockConsultations[i], mockClients[i], mockPatients[i], o);

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Regression guard for the timezone bug that made the suite fail nightly
 * between ~19:00 and midnight COT. The clock is frozen instead of compared
 * against a live `new Date()`: an expected value derived from the same call
 * the production code makes would agree with itself in any timezone and prove
 * nothing.
 */
describe("provetToSiigoInvoice — invoice date at the Colombia day boundary", () => {
  it("dates the invoice on the Colombia day, not the UTC day, at 20:43 COT", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-08T01:43:00.000Z")); // 2026-09-07 20:43 COT
    expect(map(0).date).toBe("2026-09-07");
  });

  it("agrees with UTC when both sides fall on the same calendar day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-07T14:00:00.000Z")); // 2026-09-07 09:00 COT
    expect(map(0).date).toBe("2026-09-07");
  });
});

describe("provetToSiigoInvoice", () => {
  it("transforms CON-001 via dynamic mapping (Zod round-trip)", () => {
    const result = map(0);
    expect(result.date).toBe(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date()));
    expect(result.seller).toBe(62);
    expect(result.customer.identification).toBe("1234567890");
    expect(result.customer.id_type).toBe("13");
    expect(result.customer.person_type).toBe("Person");
    expect(result.customer.branch_office).toBe(0);
    expect(result.customer.name).toEqual(["María García", "López"]);
    expect(result.customer).not.toHaveProperty("email");
    expect(result.customer).not.toHaveProperty("phone");
    expect(result.customer).not.toHaveProperty("identification_type");
    expect(result).not.toHaveProperty("total");
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({ code: "SERV-CG-01", taxed_price: 59500 });
    expect(result.items[0]).not.toHaveProperty("taxes");
    expect(result.items[1].code).toBe("LAB-HEM-01");
    expect(result.document).toEqual({ id: 2372 });
    expect(result.payments).toEqual([{ id: 5636, value: 95200 }]);
    expect(() => siigoInvoicePayloadSchema.parse(result)).not.toThrow();
  });

  it("resolves the Siigo product code from the catalog mapping", () => {
    const mapping: CatalogMapping = {
      ...baseMapping,
      items: [{ provetCode: "SERV-CG-01", siigoProductId: "PROD-003" }, { provetCode: "LAB-HEM-01", siigoProductId: "PROD-LAB" }],
    };
    const result = map(0, opts("sandbox", mapping));
    expect(result.items[0].code).toBe("PROD-DES-05");
  });

  it("10.10 — refuses a line whose mapped product is no longer in the catalog, instead of sending the Provet code", () => {
    const mapping: CatalogMapping = {
      ...baseMapping,
      items: [{ provetCode: "SERV-CG-01", siigoProductId: "PROD-GONE" }, { provetCode: "LAB-HEM-01", siigoProductId: "PROD-LAB" }],
    };
    expect(() => map(0, opts("sandbox", mapping))).toThrow(UnmappedItemError);
  });

  it("transforms CON-002 (IVA_5 product, Efectivo) correctly", () => {
    const result = map(1);
    expect(result.items[0].code).toBe("PROC-VAC-01");
    expect(result.items[0].taxed_price).toBe(52500);
    expect(result.payments[0].id).toBe(10948);
    expect(result.payments[0].value).toBe(52500);
    expect(result.customer.name).toEqual(["Veterinaria Los Andes S.A.S."]);
    expect(result.customer).toMatchObject({ identification: "900123456", check_digit: "8", id_type: "31", person_type: "Company", branch_office: 0 });
    expect(() => siigoInvoicePayloadSchema.parse(result)).not.toThrow();
  });

  it("transforms CON-003 (EXENTO product + a second mapped service) correctly", () => {
    const result = map(2);
    expect(result.items[0].code).toBe("PROD-DES-05");
    expect(result.items[1].code).toBe("SERV-CUN-01");
    expect(result.payments[0].id).toBe(8466);
    expect(result.payments[0].value).toBe(120000);
    expect(result.customer.name).toEqual(["John", "Smith"]);
    expect(result.customer).toMatchObject({ identification: "CE9876543", id_type: "22", person_type: "Person" });
    expect(() => siigoInvoicePayloadSchema.parse(result)).not.toThrow();
  });

  it("throws UnmappedPaymentMethodError when the payment catalog has no matching entry", () => {
    const noMethod: CatalogMapping = { ...baseMapping, payments: [] };
    expect(() => map(0, opts("sandbox", noMethod))).toThrow(UnmappedPaymentMethodError);
    const nullMethod: CatalogMapping = {
      ...baseMapping,
      payments: [
        { provetMethod: "Tarjeta Crédito", siigoPaymentTypeId: null },
        { provetMethod: "Efectivo", siigoPaymentTypeId: 10948 },
      ],
    };
    expect(() => map(0, opts("sandbox", nullMethod))).toThrow(/método de pago sin mapeo/i);
  });

  it("throws MissingEmissionSettingError when options are omitted (documentTypeId/sellerId not configured)", () => {
    expect(() =>
      provetToSiigoInvoice(mockConsultations[0], mockClients[0], mockPatients[0]),
    ).toThrow(MissingEmissionSettingError);
  });

  it("throws MissingEmissionSettingError('sellerId') specifically when only documentTypeId is configured", () => {
    const partial: ProvetToSiigoOptions = { mapping: baseMapping, siigoProducts: testProducts, mode: "sandbox", documentTypeId: 2372 };
    expect(() =>
      provetToSiigoInvoice(mockConsultations[0], mockClients[0], mockPatients[0], partial),
    ).toThrow(/vendedor/i);
  });

  it("overrides the document type id and seller via options", () => {
    const result = map(0, { ...opts(), documentTypeId: 3001, sellerId: 99 });
    expect(result.document).toEqual({ id: 3001 });
    expect(result.seller).toBe(99);
    expect(() => siigoInvoicePayloadSchema.parse(result)).not.toThrow();
  });

  it("H-6 — throws PaymentTypeRequiresDueDateError when the mapped Siigo payment type manages a due date, instead of emitting a payload Siigo will reject with parameter_required", () => {
    // mockConsultations[0].payment_method is "Tarjeta Crédito" -> siigoPaymentTypeId 5636 in baseMapping.
    const withDueDateFlag = {
      ...opts(),
      siigoPaymentTypes: [{ id: 5636, name: "Crédito 30 días", type: "Credit", active: true, due_date: true }],
    };
    expect(() => map(0, withDueDateFlag)).toThrow(PaymentTypeRequiresDueDateError);
  });

  it("H-6 — does NOT throw for a payment type that does not manage a due date", () => {
    const withoutDueDateFlag = {
      ...opts(),
      siigoPaymentTypes: [{ id: 5636, name: "Tarjeta Crédito", type: "Card", active: true, due_date: false }],
    };
    expect(() => map(0, withoutDueDateFlag)).not.toThrow();
  });

  it("H-6 — does NOT throw when the payment-type catalog isn't supplied at all (backward-compatible default)", () => {
    expect(() => map(0, opts())).not.toThrow();
  });

  it("gates stamp.send via the environment mode; mail.send only for a stamped document (10.13)", () => {
    const sandbox = map(0, opts("sandbox"));
    expect(sandbox.stamp.send).toBe(false);
    expect(sandbox.mail.send).toBe(false);
    const production = map(0, opts("production"));
    expect(production.stamp.send).toBe(true);
    expect(production.mail.send).toBe(true);
  });

  it("10.13 — production without a contact (no email) ⇒ mail.send false, and the payload passes its schema", () => {
    const noEmail = { ...mockClients[0], email: "" };
    const p = provetToSiigoInvoice(mockConsultations[0], noEmail, mockPatients[0], opts("production"));
    expect(p.customer.contacts).toBeUndefined();
    expect(p.stamp.send).toBe(true);
    expect(p.mail.send).toBe(false);
    expect(siigoInvoicePayloadSchema.safeParse(p).success).toBe(true);
  });
});

describe("IVA discriminado en la factura DIAN", () => {
  const taxedProduct = {
    id: "PROD-IVA", code: "SERV-CG-01", name: "Servicio gravado",
    tax_classification: "Taxed",
    taxes: [{ id: 1270, name: "IVA 19%", type: "IVA", percentage: 19 }],
  };
  const exemptProduct = {
    id: "PROD-EX", code: "SERV-CG-01", name: "Servicio excluido",
    tax_classification: "Excluded",
  };
  // mockConsultations[0]'s second line (LAB-HEM-01) is mapped to labProduct throughout.
  const optsWith = (products: unknown[]) => ({
    mapping: {
      items: [{ provetCode: "SERV-CG-01", siigoProductId: products[0] ? (products[0] as { id: string }).id : "x" }, { provetCode: "LAB-HEM-01", siigoProductId: "PROD-LAB" }],
      payments: [{ provetMethod: "Tarjeta Crédito", siigoPaymentTypeId: 5636 }, { provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }],
      version: 1, updatedAt: "2026-08-26T00:00:00.000Z",
      documentTypeId: 2372, creditNoteDocumentTypeId: 2379, sellerId: 62,
    },
    siigoProducts: [...products, labProduct] as never,
    mode: "sandbox" as const,
    documentTypeId: 2372,
    sellerId: 62,
  });

  it("sends the mapped product's tax ids, because Siigo applies NO tax unless asked", () => {
    // Verified against the live API: a product configured with IVA 19% billed
    // without items.taxes comes back as total 100.00 with no tax line. A
    // Colombian electronic invoice must break the IVA out.
    const result = provetToSiigoInvoice(mockConsultations[0], mockClients[0], mockPatients[0], optsWith([taxedProduct]));
    expect(result.items[0].taxes).toEqual([{ id: 1270 }]);
  });

  it("omits taxes entirely for Excluded/Exempt products instead of sending an empty array", () => {
    const result = provetToSiigoInvoice(mockConsultations[0], mockClients[0], mockPatients[0], optsWith([exemptProduct]));
    expect(result.items[0].taxes).toBeUndefined();
  });

  it("leaves the payment total untouched — taxed_price already includes the IVA", () => {
    // taxed_price 119 + IVA 19% makes Siigo derive base 100 and tax 19; the
    // total stays 119. Adding the tax to the payment total would double it.
    const plain = provetToSiigoInvoice(mockConsultations[0], mockClients[0], mockPatients[0], optsWith([exemptProduct]));
    const taxed = provetToSiigoInvoice(mockConsultations[0], mockClients[0], mockPatients[0], optsWith([taxedProduct]));
    expect(taxed.payments[0].value).toBe(plain.payments[0].value);
  });

  it("10.10 — refuses a line with no mapped Siigo product instead of sending it without taxes", () => {
    expect(() => provetToSiigoInvoice(mockConsultations[0], mockClients[0], mockPatients[0], optsWith([]))).toThrow(UnmappedItemError);
  });
});

/**
 * H-18 — gift lines (Provet `sum_total: 0`, e.g. PureVax DH2PP Vaccine).
 *
 * OBSERVED against the real Siigo sandbox (`GET /v1/products`, 130 products,
 * 2026-09-15): a product's `prices[0].price_list[0].value` is the clinic's
 * own declared list price for that item — the natural source for `tax_base`
 * (§3.8: "Obligatorio si price es 0"). No multi-entry `prices`/`price_list`
 * was ever observed, so more than one entry is treated as ambiguous and
 * blocks emission (`MissingGiftTaxBaseError`) rather than picking one blind —
 * same posture as C-11's "more than one plausible answer fails loud".
 */
describe("provetToSiigoInvoice — gift lines (price: 0, H-18)", () => {
  const giftConsultation = {
    ...mockConsultations[0],
    items: [
      { name: "PureVax DH2PP Vaccine", code: "VAC-FREE-01", quantity: 1, unit_price: 0, tax_rate: 0, discount: 0 },
    ],
  };

  const withPricedProduct = (prices: unknown, taxes?: unknown[]) => ({
    mapping: {
      items: [{ provetCode: "VAC-FREE-01", siigoProductId: "PROD-GIFT" }],
      payments: [{ provetMethod: "Tarjeta Crédito", siigoPaymentTypeId: 5636 }],
      version: 1, updatedAt: "2026-08-26T00:00:00.000Z",
      documentTypeId: 2372, creditNoteDocumentTypeId: 2379, sellerId: 62,
    },
    siigoProducts: [
      { id: "PROD-GIFT", code: "VAC-FREE-01", name: "PureVax DH2PP Vaccine", prices, ...(taxes ? { taxes } : {}) },
    ] as never,
    mode: "sandbox" as const,
    documentTypeId: 2372,
    sellerId: 62,
  });

  it("builds price: 0 + tax_base (from the mapped product's list price) + taxpayer: Company", () => {
    const prices = [{ currency_code: "COP", price_list: [{ position: 1, name: "Retail", value: 45000 }] }];
    const result = provetToSiigoInvoice(giftConsultation, mockClients[0], mockPatients[0], withPricedProduct(prices));
    expect(result.items[0].price).toBe(0);
    expect(result.items[0].taxed_price).toBeUndefined();
    expect(result.items[0].tax_base).toBe(45000);
    expect(result.items[0].taxpayer).toBe("Company");
  });

  it("still forwards the mapped product's taxes on a gift line", () => {
    const prices = [{ currency_code: "COP", price_list: [{ position: 1, value: 45000 }] }];
    const taxes = [{ id: 1270, name: "IVA 19%", type: "IVA", percentage: 19 }];
    const result = provetToSiigoInvoice(giftConsultation, mockClients[0], mockPatients[0], withPricedProduct(prices, taxes));
    expect(result.items[0].taxes).toEqual([{ id: 1270 }]);
  });

  it("does not add the gift line's value to the payment total (it is $0 real money)", () => {
    const prices = [{ currency_code: "COP", price_list: [{ position: 1, value: 45000 }] }];
    const result = provetToSiigoInvoice(giftConsultation, mockClients[0], mockPatients[0], withPricedProduct(prices));
    expect(result.payments[0].value).toBe(0);
  });

  it("throws MissingGiftTaxBaseError when the mapped product has no prices at all", () => {
    expect(() =>
      provetToSiigoInvoice(giftConsultation, mockClients[0], mockPatients[0], withPricedProduct(undefined)),
    ).toThrow(MissingGiftTaxBaseError);
  });

  it("throws MissingGiftTaxBaseError when prices is an empty array", () => {
    expect(() =>
      provetToSiigoInvoice(giftConsultation, mockClients[0], mockPatients[0], withPricedProduct([])),
    ).toThrow(MissingGiftTaxBaseError);
  });

  it("throws MissingGiftTaxBaseError — never guesses — when the product has more than one prices entry (never observed, deliberately unhandled)", () => {
    const prices = [
      { currency_code: "COP", price_list: [{ position: 1, value: 45000 }] },
      { currency_code: "USD", price_list: [{ position: 1, value: 12 }] },
    ];
    expect(() =>
      provetToSiigoInvoice(giftConsultation, mockClients[0], mockPatients[0], withPricedProduct(prices)),
    ).toThrow(MissingGiftTaxBaseError);
  });

  it("throws MissingGiftTaxBaseError — never guesses — when the product has more than one price_list entry", () => {
    const prices = [{
      currency_code: "COP",
      price_list: [{ position: 1, value: 45000 }, { position: 2, value: 40000 }],
    }];
    expect(() =>
      provetToSiigoInvoice(giftConsultation, mockClients[0], mockPatients[0], withPricedProduct(prices)),
    ).toThrow(MissingGiftTaxBaseError);
  });

  it("10.10 — an unmapped gift line is an UnmappedItemError, not a MissingGiftTaxBaseError", () => {
    const opts = {
      mapping: {
        items: [{ provetCode: "VAC-FREE-01", siigoProductId: null }],
        payments: [{ provetMethod: "Tarjeta Crédito", siigoPaymentTypeId: 5636 }],
        version: 1, updatedAt: "2026-08-26T00:00:00.000Z",
        documentTypeId: 2372, creditNoteDocumentTypeId: 2379, sellerId: 62,
      },
      siigoProducts: [],
      mode: "sandbox" as const,
      documentTypeId: 2372,
      sellerId: 62,
    };
    expect(() => provetToSiigoInvoice(giftConsultation, mockClients[0], mockPatients[0], opts)).toThrow(
      UnmappedItemError,
    );
  });
});

/** 10.10 (§12.2-D.1) — no line reaches Siigo without a product of the loaded catalog. */
describe("UnmappedItemError — unmapped lines are blocked in the mapper", () => {
  const withMapping = (items: CatalogMapping["items"], extra: Partial<ProvetToSiigoOptions> = {}): ProvetToSiigoOptions =>
    ({ ...opts("sandbox", { ...baseMapping, items }), ...extra });
  const thrown = (o: ProvetToSiigoOptions, i = 0): UnmappedItemError => {
    try { map(i, o); } catch (e) { if (e instanceof UnmappedItemError) return e; throw e; }
    throw new Error("expected UnmappedItemError");
  };

  it("an item with no mapping entry is refused by name, even if its Provet code exists in Siigo (the IVA-0 case)", () => {
    // SERV-CG-01 IS a Siigo product code (PROD-001): before 10.10 the line was
    // accepted by Siigo under that code and with no `taxes`, i.e. IVA 0.
    const err = thrown(withMapping([{ provetCode: "LAB-HEM-01", siigoProductId: "PROD-LAB" }]));
    expect(err.items).toEqual([{ name: "Consulta General", code: "SERV-CG-01", reason: "no_mapping" }]);
    expect(err.message).toContain("Consulta General");
    expect(err.message).toContain("Ajustes → Mapeo de Catálogo");
  });

  it("an item mapped to null (explicitly unmapped in Ajustes) is refused", () => {
    const err = thrown(withMapping([{ provetCode: "SERV-CG-01", siigoProductId: "PROD-001" }, { provetCode: "LAB-HEM-01", siigoProductId: null }]));
    expect(err.items).toEqual([{ name: "Hemograma Completo", code: "LAB-HEM-01", reason: "no_mapping" }]);
  });

  it("an item mapped to a product absent from the loaded catalog is refused", () => {
    const err = thrown(withMapping(baseMapping.items, { siigoProducts: mockSiigoProducts }));
    expect(err.items).toEqual([{ name: "Hemograma Completo", code: "LAB-HEM-01", reason: "product_not_in_catalog" }]);
  });

  it("an empty catalog (never synced on this device) refuses every line, all named at once", () => {
    const err = thrown(withMapping(baseMapping.items, { siigoProducts: [] }));
    expect(err.items.map((i) => i.name)).toEqual(["Consulta General", "Hemograma Completo"]);
    expect(err.message).toContain("estos ítems");
  });

  describe("fallback code (consultation with no lines)", () => {
    const empty = { ...mockConsultations[0], items: [], total: 95200, subtotal: 0, tax_total: 0 };
    const mapEmpty = (o: ProvetToSiigoOptions) => provetToSiigoInvoice(empty, mockClients[0], mockPatients[0], o);

    it("resolves to the catalog product with that code, and carries its taxes", () => {
      const taxed: SiigoProduct = { id: "PROD-CONS", code: "CONS-GEN-01", name: "Consulta", taxes: [{ id: 1270, name: "IVA 19%", type: "IVA", percentage: 19 }] };
      const result = mapEmpty({ ...opts(), siigoProducts: [...testProducts, taxed], fallbackItemCode: "CONS-GEN-01" });
      expect(result.items).toEqual([expect.objectContaining({ code: "CONS-GEN-01", taxes: [{ id: 1270 }], taxed_price: 95200 })]);
    });

    it("a fallback code absent from the catalog is refused, not sent as free text", () => {
      expect(() => mapEmpty({ ...opts(), fallbackItemCode: "NO-EXISTE" })).toThrow(UnmappedItemError);
      expect(findUnmappedItems([], { ...opts(), fallbackItemCode: "NO-EXISTE" })).toEqual([
        { name: "Consulta Veterinaria General", code: "NO-EXISTE", reason: "fallback_not_in_catalog" },
      ]);
    });

    it("a fallback code shared by two catalog products is ambiguous and refused", () => {
      const twins: SiigoProduct[] = [{ id: "A", code: "DUP-01", name: "A" }, { id: "B", code: "DUP-01", name: "B" }];
      expect(() => mapEmpty({ ...opts(), siigoProducts: twins, fallbackItemCode: "DUP-01" })).toThrow(UnmappedItemError);
    });
  });

  it("a mapped product with no taxes (exempt/excluded) still emits, with `taxes` omitted as before", () => {
    const result = map(0);
    expect(result.items[0]).not.toHaveProperty("taxes");
    expect(result.items[0].code).toBe("SERV-CG-01");
  });

  it("findUnmappedItems agrees with the mapper: empty when it emits, the same list when it throws", () => {
    expect(findUnmappedItems(mockConsultations[0].items, opts())).toEqual([]);
    const o = withMapping(baseMapping.items, { siigoProducts: mockSiigoProducts });
    expect(findUnmappedItems(mockConsultations[0].items, o)).toEqual(thrown(o).items);
  });
});
