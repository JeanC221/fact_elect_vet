import { describe, expect, it } from "vitest";
import { NegativeLineError } from "@/mappers/siigoLineErrors";
import {
  buildConsultationQueue,
  buildInvoicePayloadFromQuickEdit,
  buildPaymentOptions,
  buildQuickEditDetail,
  buildQuickEditDetailFromQueueRow,
  detectFullReversal,
  detectTotalMismatch,
  formatCOP,
  formatDate,
  quickEditFormSchema,
  sumQuickEditItems,
  type ConsultationQueueRow,
  type QueueCustomer,
  type QuickEditDetail,
  type QuickEditFormValues,
} from "./consultationQueue";
import { buildQueueFromProvet } from "./provetToQueue";
import { IncompleteCustomerNameError } from "./customerNormalizer";
import { provetClientRawSchema } from "@/schemas/provetApi";
import { siigoInvoicePayloadSchema } from "@/schemas/siigo";
import { toCents } from "@/schemas/provet";
import { mockClients, mockConsultations, mockPatients } from "@/mocks/provet";
import { TotalMismatchError, CorruptInvoiceRowError, ReversedConsultationError, ConsultationHasCreditNoteError, type ProvetToSiigoOptions } from "@/mappers/provetToSiigo";
import type { CatalogMapping } from "@/mappers/catalogMapping";
import { identityItemCatalog } from "@/mocks/siigo";

// 10.10: every line code used below maps to a catalog product with that code.
const catalog = identityItemCatalog(["SERV-CG-01", "LAB-HEM-01", "VAC-OCT-01", "MED-DES-05", "SERV-CUN-01", "1", "2", "3", "6", "13", "40", "74", "75", "84", "155", "156", "157", "165", "A", "B"]);

const validFormValues: QuickEditFormValues = { name: "María García López", identificationType: "CC", identificationNumber: "1234567890", email: "nueva@mail.co", phone: "3105550101", paymentMethod: "Efectivo", paidAmount: 95200, netConfirmed: false, address: "Calle 1 # 2-3", cityKey: "barranquilla", fiscalResponsibility: "R-99-PN" };

/** Dynamic catalog for emission — Task 4: payment ids resolve ONLY from options.mapping.payments. */
const emitOpts: ProvetToSiigoOptions = { mapping: { items: catalog.items, payments: [{ provetMethod: "Tarjeta Crédito", siigoPaymentTypeId: 5636 }, { provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }], version: 1, updatedAt: "2026-08-26T00:00:00.000Z", documentTypeId: 2372, creditNoteDocumentTypeId: 2379, sellerId: 62 }, siigoProducts: catalog.products, mode: "sandbox", documentTypeId: 2372, sellerId: 62 };
/** Mapped catalog for Quick-Edit detail — only active mapped payments appear in the dropdown. */
const testMapping: CatalogMapping = emitOpts.mapping;

describe("buildConsultationQueue", () => {
  it("returns one row per consultation", () => {
    const rows = buildConsultationQueue(mockConsultations, mockClients, mockPatients);
    expect(rows).toHaveLength(mockConsultations.length);
  });

  it("enriches each row with client name and document", () => {
    const con1 = buildConsultationQueue(mockConsultations, mockClients, mockPatients).find((r) => r.id === "CON-001");
    expect(con1?.clientName).toBe("María García López");
    expect(con1?.clientDoc).toBe("CC 1234567890");
  });

  it("enriches each row with patient name", () => {
    expect(buildConsultationQueue(mockConsultations, mockClients, mockPatients).find((r) => r.id === "CON-002")?.patientName).toBe("Rocky");
  });

  it("carries consultation total and payment method", () => {
    const con3 = buildConsultationQueue(mockConsultations, mockClients, mockPatients).find((r) => r.id === "CON-003");
    expect(con3?.total).toBe(120000);
    expect(con3?.paymentMethod).toBe("Transferencia");
  });

  it("preserves provetStatus and carries no invoiceStatus", () => {
    const rows = buildConsultationQueue(mockConsultations, mockClients, mockPatients);
    rows.forEach((r) => {
      expect(r).not.toHaveProperty("invoiceStatus");
      expect(["pending", "closed"]).toContain(r.provetStatus);
    });
  });

  it("falls back gracefully for unknown client/patient", () => {
    const orphan = [{ ...mockConsultations[0], id: "CON-X", client_id: "CLI-NOPE", patient_id: "PAT-NOPE" }];
    const rows = buildConsultationQueue(orphan, mockClients, mockPatients);
    expect(rows[0].clientName).toBe("Cliente desconocido");
    expect(rows[0].patientName).toBe("Paciente desconocido");
    expect(rows[0].clientDoc).toBe("—");
  });
});

describe("sumQuickEditItems", () => {
  // C-3(a). `balanced` in QuickEditDrawer.tsx must compare against the
  // amount Siigo will actually be charged — `sumLineTotals` in
  // provetToSiigo.ts — never against the raw Provet header (`detail.total`).
  // `QuickEditItem` only carries the pre-computed `lineTotal`, not
  // `unit_price`/`tax_rate`/`discount` separately, so this reproduces
  // `sumLineTotals`'s exact per-line-rounded figure from `lineTotal` and
  // `quantity` alone: `lineTotal / quantity` is algebraically identical to
  // provetToSiigo's `lineUnitPrice` for the same raw inputs.
  it("sums simple whole-peso items with no rounding drift", () => {
    const items = [
      { code: "A", name: "Consulta", quantity: 1, lineTotal: 50000 },
      { code: "B", name: "Vacuna", quantity: 1, lineTotal: 45200 },
    ];
    expect(sumQuickEditItems(items)).toBe(95200);
  });

  it("matches provetToSiigo's per-line-rounded drift guard exactly (same fixture as provetToSiigo.payload.test.ts)", () => {
    // unit_price 6540.99, quantity 3, tax_rate 0.19, discount 0 — the same
    // drift fixture used to prove sum(payments) === sum(items) there.
    // Naive sum(lineTotal) would give 23351.3343 (rounds to 23351.33);
    // provetToSiigo's per-line round (round2(lineUnitPrice) * quantity, then
    // round2 the total) gives 23351.34 — a real one-cent divergence this
    // function must reproduce, not the naive one.
    const lineTotal = 6540.99 * 3 * 1.19;
    const items = [{ code: "SERV-CG-01", name: "Svc", quantity: 3, lineTotal }];
    expect(sumQuickEditItems(items)).toBe(23351.34);
  });

  it("returns 0 for an empty item list", () => {
    expect(sumQuickEditItems([])).toBe(0);
  });

  it("rounds the final sum, absorbing float noise from summing per-line-rounded values (0.1 + 0.2 === 0.30000000000000004 in raw JS)", () => {
    const items = [
      { code: "A", name: "A", quantity: 1, lineTotal: 0.1 },
      { code: "B", name: "B", quantity: 1, lineTotal: 0.2 },
    ];
    expect(sumQuickEditItems(items)).toBe(0.3);
  });

  it("sums across multiple multi-quantity lines without cross-line drift", () => {
    const items = [
      { code: "A", name: "Svc A", quantity: 3, lineTotal: 6540.99 * 3 * 1.19 },
      { code: "B", name: "Svc B", quantity: 2, lineTotal: 12345.67 * 2 },
    ];
    // 23351.34 (from the case above) + round2(round2(12345.67)*2) = 24691.34
    expect(sumQuickEditItems(items)).toBe(23351.34 + 24691.34);
  });
});

describe("formatCOP", () => {
  it("formats a number as Colombian pesos without decimals", () => {
    expect(formatCOP(95200)).toBe("$95.200");
  });
});

describe("formatDate", () => {
  it("formats an ISO date as YYYY-MM-DD (es-CO)", () => {
    expect(formatDate(new Date("2026-08-15T08:00:00.000Z"))).toBe("2026-08-15");
  });

  it("renders the Colombia day, not the UTC day, for an evening consultation", () => {
    // 21:00 COT on the 14th is already the 15th in UTC.
    expect(formatDate(new Date("2026-08-15T02:00:00.000Z"))).toBe("2026-08-14");
  });

  it("renders midnight COT as the day that just started", () => {
    expect(formatDate(new Date("2026-08-15T05:00:00.000Z"))).toBe("2026-08-15");
  });
});

describe("buildQuickEditDetail", () => {
  it("builds pre-filled detail for a known consultation with mapped payment options and empty paymentMethod", () => {
    const d = buildQuickEditDetail(mockConsultations, mockClients, mockPatients, "CON-001", testMapping);
    expect(d?.clientName).toBe("María García López");
    expect(d?.identificationNumber).toBe("1234567890");
    expect(d?.phone).toBe("3105550101");
    expect([d?.patientName, d?.total]).toEqual(["Max", 95200]);
    expect(d?.paymentMethod).toBe("");
    expect(d?.paymentMethodOptions).toEqual([
      { provetMethod: "Tarjeta Crédito", siigoPaymentTypeId: 5636 },
      { provetMethod: "Efectivo", siigoPaymentTypeId: 10948 },
    ]);
  });

  it("returns undefined for unknown consultation id", () => {
    expect(buildQuickEditDetail(mockConsultations, mockClients, mockPatients, "CON-NOPE")).toBeUndefined();
  });

  it("returns a detail with fallback defaults for an orphan client instead of undefined", () => {
    const orphan = [{ ...mockConsultations[0], id: "CON-X", client_id: "CLI-NOPE" }];
    const d = buildQuickEditDetail(orphan, mockClients, mockPatients, "CON-X");
    expect(d).toBeDefined();
    expect([d?.clientName, d?.identificationType, d?.identificationNumber, d?.email]).toEqual(["Cliente desconocido", "CC", "", ""]);
  });

  it("only includes active mapped payments — unmapped methods like Nequi are excluded", () => {
    const custom = [{ ...mockConsultations[0], payment_method: "Nequi" }];
    const d = buildQuickEditDetail(custom, mockClients, mockPatients, "CON-001", testMapping);
    expect(d?.paymentMethodOptions.map((o) => o.provetMethod)).not.toContain("Nequi");
    expect(d?.paymentMethodOptions.map((o) => o.provetMethod)).toEqual(["Tarjeta Crédito", "Efectivo"]);
  });
});

describe("buildPaymentOptions", () => {
  it("returns only non-null mapped payments", () => {
    const mapping: CatalogMapping = { items: [], payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }, { provetMethod: "Nequi", siigoPaymentTypeId: null }], version: 1, updatedAt: "2026-08-26T00:00:00.000Z", documentTypeId: null, creditNoteDocumentTypeId: null, sellerId: null };
    expect(buildPaymentOptions(mapping)).toEqual([{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }]);
  });
  it("returns empty array when no mapping provided", () => {
    expect(buildPaymentOptions(undefined)).toEqual([]);
  });
});

describe("quickEditFormSchema", () => {
  it("accepts valid values", () => {
    expect(quickEditFormSchema.safeParse(validFormValues).success).toBe(true);
  });

  it("rejects invalid email, wrong NIT format and non-positive paidAmount", () => {
    expect(quickEditFormSchema.safeParse({ ...validFormValues, email: "nope" }).success).toBe(false);
    expect(quickEditFormSchema.safeParse({ ...validFormValues, identificationType: "NIT", identificationNumber: "ABC" }).success).toBe(false);
    expect(quickEditFormSchema.safeParse({ ...validFormValues, paidAmount: 0 }).success).toBe(false);
  });

  it("accepts a NIT with or without the verification-digit hyphen", () => {
    expect(quickEditFormSchema.safeParse({ ...validFormValues, identificationType: "NIT", identificationNumber: "900123456-8" }).success).toBe(true);
    expect(quickEditFormSchema.safeParse({ ...validFormValues, identificationType: "NIT", identificationNumber: "900123456" }).success).toBe(true);
  });

  it("task 9.4 — rejects a NIT whose DV does not match, or a 10-digit NIT that may carry a pasted DV", () => {
    for (const identificationNumber of ["900123456-1", "9001234568"]) {
      const r = quickEditFormSchema.safeParse({ ...validFormValues, identificationType: "NIT", identificationNumber });
      expect(r.success).toBe(false);
      if (!r.success) expect(r.error.issues[0].path).toEqual(["identificationNumber"]);
    }
  });

  it("task 9.4 — rejects an identification type outside the catalog", () => {
    expect(quickEditFormSchema.safeParse({ ...validFormValues, identificationType: "RC", identificationNumber: "123456" }).success).toBe(false);
  });

  it("rejects a paidAmount with more than 2 decimals", () => {
    expect(quickEditFormSchema.safeParse({ ...validFormValues, paidAmount: 95200.001 }).success).toBe(false);
  });

  it("rejects empty name and too-short phone", () => {
    expect(quickEditFormSchema.safeParse({ ...validFormValues, name: "" }).success).toBe(false);
    expect(quickEditFormSchema.safeParse({ ...validFormValues, phone: "123456" }).success).toBe(false);
  });

  it("accepts an empty phone (optional: Res. DIAN 0165/2023 does not allow requiring it)", () => {
    expect(quickEditFormSchema.safeParse({ ...validFormValues, phone: "" }).success).toBe(true);
    expect(quickEditFormSchema.safeParse({ ...validFormValues, phone: "   " }).success).toBe(true);
  });

  it("rejects a negative paidAmount", () => {
    expect(quickEditFormSchema.safeParse({ ...validFormValues, paidAmount: -100 }).success).toBe(false);
  });

  it("accepts a paidAmount with exactly 2 decimal places", () => {
    expect(quickEditFormSchema.safeParse({ ...validFormValues, paidAmount: 95200.10 }).success).toBe(true);
  });

  it("balances a fractional paidAmount against an equal fractional total via cent-integer comparison", () => {
    const fractional = [{ ...mockConsultations[0], total: 80.10 }];
    const d = buildQuickEditDetail(fractional, mockClients, mockPatients, "CON-001");
    expect(d?.total).toBe(80.10);
    expect(toCents(d?.total ?? 0) - toCents(80.10) === 0).toBe(true);
  });
});

describe("buildInvoicePayloadFromQuickEdit", () => {
  it("applies form overrides, dynamic payment mapping and keeps stamp.send=false", () => {
    const p = buildInvoicePayloadFromQuickEdit(mockConsultations, mockClients, mockPatients, "CON-001", validFormValues, emitOpts);
    expect(p?.customer.branch_office).toBe(0);
    expect(p?.customer.name).toEqual(["María García", "López"]);
    expect(p?.customer.person_type).toBe("Person");
    expect(p?.payments[0].id).toBe(10948);
    expect(p?.stamp.send).toBe(false);
    // 10.13: no DIAN stamp ⇒ no email to the customer.
    expect(p?.mail.send).toBe(false);
  });

  it("produces a payload passing siigoInvoicePayloadSchema", () => {
    const p = buildInvoicePayloadFromQuickEdit(mockConsultations, mockClients, mockPatients, "CON-001", validFormValues, emitOpts);
    expect(siigoInvoicePayloadSchema.safeParse(p).success).toBe(true);
  });

  it("returns undefined for unknown id or orphan client", () => {
    expect(buildInvoicePayloadFromQuickEdit(mockConsultations, mockClients, mockPatients, "CON-NOPE", validFormValues)).toBeUndefined();
    const orphan = [{ ...mockConsultations[0], id: "CON-X", client_id: "CLI-NOPE" }];
    expect(buildInvoicePayloadFromQuickEdit(orphan, mockClients, mockPatients, "CON-X", validFormValues)).toBeUndefined();
  });

  it("keeps sum(payments.value) == sum(items.taxed_price*quantity) to prevent invalid_total_payments", () => {
    const p = buildInvoicePayloadFromQuickEdit(mockConsultations, mockClients, mockPatients, "CON-001", validFormValues, emitOpts);
    expect(p).toBeDefined();
    const itemsTotal = p!.items.reduce((s, it) => s + it.taxed_price! * it.quantity, 0);
    const paymentsTotal = p!.payments.reduce((s, pay) => s + pay.value, 0);
    expect(toCents(paymentsTotal)).toBe(toCents(itemsTotal));
  });
});

describe("Siigo line shape: whole quantity, line total as unit price", () => {
  const detail = (items: { code: string; name: string; quantity: number; lineTotal: number }[]) => {
    // Header total is the sum of the lines on purpose: these fixtures exercise
    // the Siigo line shape, not C-11. detectTotalMismatch is called rather
    // than hardcoding null so the fixture cannot drift out of agreement
    // silently and start testing a case it does not describe.
    const total = items.reduce((s, i) => s + i.lineTotal, 0);
    return {
      id: "C-38", clientName: "Sara Bobby", identificationType: "CC" as const, identificationNumber: "2111111234",
      email: "s@b.com", phone: "3000000000", patientName: "Bobby", paymentMethod: "",
      paymentMethodOptions: [], total,
      createdAt: new Date("2026-09-04T10:00:00Z"), items,
      totalMismatch: detectTotalMismatch(total, items),
      fullyReversed: detectFullReversal(total, items),
    };
  };
  const values = {
    name: "Sara Bobby", identificationType: "CC" as const, identificationNumber: "2111111234",
    email: "s@b.com", phone: "3000000000", paymentMethod: "Tarjeta Debito MMA", paidAmount: 0, netConfirmed: false, address: "Calle 1 # 2-3", cityKey: "barranquilla", fiscalResponsibility: "R-99-PN",
  };
  const options = {
    mapping: { items: catalog.items, payments: [{ provetMethod: "Tarjeta Debito MMA", siigoPaymentTypeId: 5637 }], version: 1, updatedAt: "2026-09-04T00:00:00.000Z", documentTypeId: 60345, creditNoteDocumentTypeId: null, sellerId: 629 },
    siigoProducts: catalog.products, mode: "sandbox" as const, documentTypeId: 60345, sellerId: 629,
  };

  it("never sends a quantity with more than 2 decimals — Siigo's items.quantity limit", () => {
    // Real Provet dosages: 0.028 of a bottle, 0.083 of a can. Sent verbatim,
    // Siigo rejects the line or truncates it, altering a legal document.
    const payload = buildInvoicePayloadFromQuickEdit(
      [], [], [], "C-38", values, options,
      detail([
        { code: "74", name: "Amoxicillin 250mg", quantity: 0.028, lineTotal: 19.11 },
        { code: "75", name: "Hills Canine ID 13oz", quantity: 0.083, lineTotal: 8.65 },
      ]),
    );
    for (const it of payload!.items) {
      expect(Number.isInteger(it.quantity)).toBe(true);
    }
  });

  it("bills the exact line total, so quantity * price reproduces it with no rounding drift", () => {
    const payload = buildInvoicePayloadFromQuickEdit(
      [], [], [], "C-38", values, options,
      detail([
        { code: "74", name: "Alfaxan Inj", quantity: 0.05, lineTotal: 31.57 },
        { code: "75", name: "Anal Gland Expression", quantity: 1, lineTotal: 28.5 },
      ]),
    );
    expect(payload!.items.map((i) => i.quantity * i.taxed_price!)).toEqual([31.57, 28.5]);
    expect(payload!.payments[0].value).toBeCloseTo(60.07, 2);
  });

  it("keeps the dispensed dose visible in the description, since it left the quantity column", () => {
    const payload = buildInvoicePayloadFromQuickEdit(
      [], [], [], "C-38", values, options,
      detail([{ code: "74", name: "Alfaxan Inj", quantity: 0.05, lineTotal: 31.57 }]),
    );
    expect(payload!.items[0].description).toContain("Alfaxan Inj");
    expect(payload!.items[0].description).toContain("0.05");
  });

  it("does not clutter the description when the quantity is a whole unit", () => {
    const payload = buildInvoicePayloadFromQuickEdit(
      [], [], [], "C-38", values, options,
      detail([{ code: "75", name: "Anal Gland Expression", quantity: 1, lineTotal: 28.5 }]),
    );
    expect(payload!.items[0].description).toBe("Anal Gland Expression");
  });

  it("sends taxed_price and NOT price, so Siigo does not add the product's VAT on top of VAT already included", () => {
    // The clinic's Siigo catalogue has tax_included: true with IVA 5%/19% per
    // product. A VAT-inclusive figure placed in `price` comes back 5-19% high.
    const payload = buildInvoicePayloadFromQuickEdit(
      [], [], [], "C-38", values, options,
      detail([{ code: "74", name: "Alfaxan Inj", quantity: 0.05, lineTotal: 31.57 }]),
    );
    expect(payload!.items[0].taxed_price).toBe(31.57);
    expect(payload!.items[0].price).toBeUndefined();
  });
});

describe("C-11 — emission is blocked when Provet's two totals disagree", () => {
  const items = [
    { code: "74", name: "Consulta general", quantity: 1, lineTotal: 100.0 },
    { code: "75", name: "Amoxicillin 250mg", quantity: 1, lineTotal: 87.5 },
  ];
  /** Invoice 12 of the live tenant: header 158.28, kept lines 187.50. */
  const mismatched = {
    id: "C-12", clientName: "Sara Bobby", identificationType: "CC" as const, identificationNumber: "2111111234",
    email: "s@b.com", phone: "3000000000", patientName: "Bobby", paymentMethod: "",
    paymentMethodOptions: [], total: 158.28,
    createdAt: new Date("2026-09-04T10:00:00Z"), items,
    totalMismatch: detectTotalMismatch(158.28, items),
    fullyReversed: detectFullReversal(158.28, items),
  };
  const values = {
    name: "Sara Bobby", identificationType: "CC" as const, identificationNumber: "2111111234",
    email: "s@b.com", phone: "3000000000", paymentMethod: "Tarjeta Debito MMA", paidAmount: 158.28, netConfirmed: false, address: "Calle 1 # 2-3", cityKey: "barranquilla", fiscalResponsibility: "R-99-PN",
  };
  const options = {
    mapping: { items: catalog.items, payments: [{ provetMethod: "Tarjeta Debito MMA", siigoPaymentTypeId: 5637 }], version: 1, updatedAt: "2026-09-04T00:00:00.000Z", documentTypeId: 60345, creditNoteDocumentTypeId: null, sellerId: 629 },
    siigoProducts: catalog.products, mode: "sandbox" as const, documentTypeId: 60345, sellerId: 629,
  };

  it("throws instead of returning a well-formed payload for the wrong amount", () => {
    expect(() =>
      buildInvoicePayloadFromQuickEdit([], [], [], "C-12", values, options, mismatched),
    ).toThrow(TotalMismatchError);
  });

  it("names both amounts and the difference in the message the staff sees", () => {
    try {
      buildInvoicePayloadFromQuickEdit([], [], [], "C-12", values, options, mismatched);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(TotalMismatchError);
      const err = e as TotalMismatchError;
      expect(err.expectedTotal).toBe(158.28);
      expect(err.itemsTotal).toBe(187.5);
      expect(err.deltaCents).toBe(2922);
      expect(err.message).toContain("158.28");
      expect(err.message).toContain("187.50");
      expect(err.message).toContain("29.22");
    }
  });

  it("C-2 layer 2: throws by name on a line whose amount is not a number", () => {
    // `provetToQueue.ts` keeps the non-finite value instead of dropping it —
    // dropping it silently is the failure this project forbids, and the throw
    // cannot live in the mapper without blanking the queue for every
    // consultation (C-11, layer 1). This is where it surfaces.
    const corruptItems = [
      { code: "13", name: "Euthanasia", quantity: 1, lineTotal: 115 },
      { code: "84", name: "Cerenia 24mg box", quantity: 1, lineTotal: Number.POSITIVE_INFINITY },
    ];
    const corrupt = { ...mismatched, total: 115, items: corruptItems, totalMismatch: detectTotalMismatch(115, corruptItems), fullyReversed: detectFullReversal(115, corruptItems) };
    try {
      buildInvoicePayloadFromQuickEdit([], [], [], "C-12", values, options, corrupt);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(CorruptInvoiceRowError);
      const err = e as CorruptInvoiceRowError;
      // Named before the mismatch check on purpose: the delta would be
      // Infinity and "one of the two amounts is wrong" would be a lie.
      expect(err.itemName).toBe("Cerenia 24mg box");
      expect(err.message).toContain("Cerenia 24mg box");
      expect(err.message).not.toContain("no coincide con la suma");
    }
  });

  it("C-2 layer 2: a corrupt line does NOT block the annulment path either", () => {
    const corruptItems = [{ code: "84", name: "Cerenia 24mg box", quantity: 1, lineTotal: Number.POSITIVE_INFINITY }];
    const corrupt = { ...mismatched, items: corruptItems, totalMismatch: detectTotalMismatch(115, corruptItems), fullyReversed: false };
    expect(() =>
      buildInvoicePayloadFromQuickEdit([], [], [], "C-12", values, options, corrupt, { enforceTotalMatch: false }),
    ).not.toThrow();
  });

  it("does NOT block the annulment path: a stamped invoice must stay voidable", () => {
    const payload = buildInvoicePayloadFromQuickEdit(
      [], [], [], "C-12", values, options, mismatched, { enforceTotalMatch: false },
    );
    expect(payload).toBeDefined();
    expect(siigoInvoicePayloadSchema.safeParse(payload).success).toBe(true);
  });

  it("builds normally when the two totals agree", () => {
    const agreed = { ...mismatched, total: 187.5, totalMismatch: detectTotalMismatch(187.5, items), fullyReversed: detectFullReversal(187.5, items) };
    expect(agreed.totalMismatch).toBeNull();
    expect(buildInvoicePayloadFromQuickEdit([], [], [], "C-12", values, options, agreed)).toBeDefined();
  });
});

describe("C-16 — a fully reversed consultation is not a total mismatch", () => {
  /**
   * `consulta #10` del tenant: `factura #18` = 24.11, `NC #19` la abona por
   * -24.11. C-1 enruta la nota crédito a esta consulta y C-2 deja de
   * descartar la fila negativa, así que `items` sí refleja la reversión
   * completa: suma 0.00. El header de Provet (`total_with_vat` de la
   * factura #18) sigue siendo 24.11 — no se recalcula ni se netea.
   */
  const reversedItems = [
    { code: "40", name: "Consulta general", quantity: 1, lineTotal: 24.11 },
    { code: "40", name: "Consulta general (NC #19)", quantity: 1, lineTotal: -24.11 },
  ];

  describe("detectFullReversal", () => {
    it("is true when the lines net to zero but Provet's header is not zero", () => {
      expect(detectFullReversal(24.11, reversedItems)).toBe(true);
    });

    it("is independent of sign convention — any items summing to zero cents count", () => {
      const otherSigns = [
        { code: "1", name: "a", quantity: 1, lineTotal: -10 },
        { code: "2", name: "b", quantity: 1, lineTotal: 10 },
      ];
      expect(detectFullReversal(10, otherSigns)).toBe(true);
    });

    it("is false for an ordinary consultation whose lines agree with the header", () => {
      const normal = [{ code: "1", name: "Consulta", quantity: 1, lineTotal: 100 }];
      expect(detectFullReversal(100, normal)).toBe(false);
    });

    it("is false when both the header and the lines are zero — nothing to reverse", () => {
      expect(detectFullReversal(0, [])).toBe(false);
    });

    it("is false for a header total with NO rows at all — that's the pre-existing C-11 case, not a reversal", () => {
      // A reversal needs real, opposite-signed lines netting to zero. An empty
      // items array (Provet dropped every row) is a different failure and
      // stays flagged by detectTotalMismatch, exactly as C-11 already covers.
      expect(detectFullReversal(2380.85, [])).toBe(false);
    });

    it("is false for a genuine C-11 mismatch (lines do not net to zero)", () => {
      const mismatchedItems = [
        { code: "74", name: "Consulta general", quantity: 1, lineTotal: 100.0 },
        { code: "75", name: "Amoxicillin 250mg", quantity: 1, lineTotal: 87.5 },
      ];
      expect(detectFullReversal(158.28, mismatchedItems)).toBe(false);
    });
  });

  it("detectTotalMismatch does NOT flag a fully reversed consultation — there is nothing to reconcile", () => {
    expect(detectTotalMismatch(24.11, reversedItems)).toBeNull();
  });

  it("buildConsultationQueue marks the row as fullyReversed instead of totalMismatch", () => {
    const total = 24.11;
    const row = {
      id: "CON-010", clientId: "CLI-1", clientName: "x", clientDoc: "x",
      identificationType: "CC" as const, identificationNumber: "1", email: "", phone: "",
      items: reversedItems, patientName: "x", total, paymentMethod: "Efectivo",
      provetStatus: "closed" as const, createdAt: new Date(),
      totalMismatch: detectTotalMismatch(total, reversedItems),
      fullyReversed: detectFullReversal(total, reversedItems),
    };
    expect(row.totalMismatch).toBeNull();
    expect(row.fullyReversed).toBe(true);
  });

  it("throws ReversedConsultationError, not TotalMismatchError, when emission is attempted", () => {
    const values = {
      name: "Cliente Prueba", identificationType: "CC" as const, identificationNumber: "1",
      email: "a@b.com", phone: "3000000000", paymentMethod: "Efectivo", paidAmount: 0, netConfirmed: false, address: "Calle 1 # 2-3", cityKey: "barranquilla", fiscalResponsibility: "R-99-PN",
    };
    const options = { mapping: { items: catalog.items, payments: [], version: 1, updatedAt: "2026-09-11T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 1 }, siigoProducts: catalog.products, mode: "sandbox" as const, documentTypeId: 1, sellerId: 1 };
    const detail = {
      id: "CON-010", clientName: "Cliente", identificationType: "CC" as const, identificationNumber: "1",
      email: "a@b.com", phone: "3000000000", patientName: "x", paymentMethod: "",
      paymentMethodOptions: [], total: 24.11, createdAt: new Date(),
      items: reversedItems,
      totalMismatch: detectTotalMismatch(24.11, reversedItems),
      fullyReversed: detectFullReversal(24.11, reversedItems),
    };
    try {
      buildInvoicePayloadFromQuickEdit([], [], [], "CON-010", values, options, detail);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(ReversedConsultationError);
      expect(e).not.toBeInstanceOf(TotalMismatchError);
      const err = e as ReversedConsultationError;
      // Own message: honest that there is nothing to reconcile, unlike
      // TotalMismatchError's "uno de los dos importes es incorrecto", which
      // would be false here — both amounts are correct and sum to zero.
      expect(err.message).not.toContain("no coincide con la suma");
      expect(err.message).not.toContain("uno de los dos importes es incorrecto");
      expect(err.message.toLowerCase()).toContain("revert");
    }
  });

  it("a corrupt line still takes priority over the reversal check", () => {
    const corruptItems = [
      { code: "40", name: "Consulta general", quantity: 1, lineTotal: 24.11 },
      { code: "40", name: "NC #19", quantity: 1, lineTotal: Number.POSITIVE_INFINITY },
    ];
    const values = {
      name: "Cliente Prueba", identificationType: "CC" as const, identificationNumber: "1",
      email: "a@b.com", phone: "3000000000", paymentMethod: "Efectivo", paidAmount: 0, netConfirmed: false, address: "Calle 1 # 2-3", cityKey: "barranquilla", fiscalResponsibility: "R-99-PN",
    };
    const options = { mapping: { items: catalog.items, payments: [], version: 1, updatedAt: "2026-09-11T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 1 }, siigoProducts: catalog.products, mode: "sandbox" as const, documentTypeId: 1, sellerId: 1 };
    const detail = {
      id: "CON-010", clientName: "Cliente", identificationType: "CC" as const, identificationNumber: "1",
      email: "a@b.com", phone: "3000000000", patientName: "x", paymentMethod: "",
      paymentMethodOptions: [], total: 24.11, createdAt: new Date(),
      items: corruptItems,
      totalMismatch: null,
      fullyReversed: false,
    };
    expect(() =>
      buildInvoicePayloadFromQuickEdit([], [], [], "CON-010", values, options, detail),
    ).toThrow(CorruptInvoiceRowError);
  });

  // 2026-12-17 — the only caller with `enforceTotalMatch: false` is the netConfirmed emission
  // (`invoiceEmissionClient.ts`); a negative line never passes the route's `taxed_price` (positive),
  // so the payload this test used to build was refused by the server. Now it stops here, by name.
  it("netConfirmed with a reversed line → NegativeLineError before anything is sent (was: built and refused by the route)", () => {
    const values = {
      name: "Cliente Prueba", identificationType: "CC" as const, identificationNumber: "1",
      email: "a@b.com", phone: "3000000000", paymentMethod: "Efectivo", paidAmount: 0, netConfirmed: false, address: "Calle 1 # 2-3", cityKey: "barranquilla", fiscalResponsibility: "R-99-PN",
    };
    const options = { mapping: { items: catalog.items, payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }], version: 1, updatedAt: "2026-09-11T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 1 }, siigoProducts: catalog.products, mode: "sandbox" as const, documentTypeId: 1, sellerId: 1 };
    const detail = {
      id: "CON-010", clientName: "Cliente", identificationType: "CC" as const, identificationNumber: "1",
      email: "a@b.com", phone: "3000000000", patientName: "x", paymentMethod: "",
      paymentMethodOptions: [], total: 24.11, createdAt: new Date(),
      items: reversedItems,
      totalMismatch: detectTotalMismatch(24.11, reversedItems),
      fullyReversed: detectFullReversal(24.11, reversedItems),
    };
    expect(() =>
      buildInvoicePayloadFromQuickEdit([], [], [], "CON-010", values, options, detail, { enforceTotalMatch: false }),
    ).toThrow(NegativeLineError);
  });
});

describe("C-18 — a real credit note blocks emission with an honest message, not a mismatch", () => {
  /**
   * `consulta #8` post-C-18: items are the ordinaria's rows ONLY (2380.85),
   * which now AGREE with the header — `totalMismatch` is null. `hasCreditNote`
   * is what still blocks it.
   */
  const items = [
    { code: "155", name: "Splenectomy", quantity: 1, lineTotal: 2000.0 },
    { code: "157", name: "Suction SX", quantity: 1, lineTotal: 62.5 },
    { code: "156", name: "Cautery", quantity: 1, lineTotal: 125.0 },
    { code: "3", name: "Anesthesia Sevo", quantity: 1, lineTotal: 50.0 },
    { code: "6", name: "Anesthesia Vitals Monitoring", quantity: 1, lineTotal: 100.0 },
    { code: "165", name: "Nocita", quantity: 1, lineTotal: 43.35 },
  ];
  const detailWithCreditNote = {
    id: "8", clientName: "Cliente", identificationType: "CC" as const, identificationNumber: "1",
    email: "a@b.com", phone: "3000000000", patientName: "x", paymentMethod: "",
    paymentMethodOptions: [], total: 2380.85, createdAt: new Date(),
    items,
    totalMismatch: detectTotalMismatch(2380.85, items),
    fullyReversed: detectFullReversal(2380.85, items),
    hasCreditNote: true,
  };
  const values = {
    name: "Cliente Prueba", identificationType: "CC" as const, identificationNumber: "1",
    email: "a@b.com", phone: "3000000000", paymentMethod: "Efectivo", paidAmount: 2380.85, netConfirmed: false, address: "Calle 1 # 2-3", cityKey: "barranquilla", fiscalResponsibility: "R-99-PN",
  };
  const options = { mapping: { items: catalog.items, payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }], version: 1, updatedAt: "2026-09-16T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 1 }, siigoProducts: catalog.products, mode: "sandbox" as const, documentTypeId: 1, sellerId: 1 };

  it("items and header now agree — totalMismatch would not have fired on its own", () => {
    expect(detailWithCreditNote.totalMismatch).toBeNull();
  });

  it("throws ConsultationHasCreditNoteError instead, not TotalMismatchError", () => {
    try {
      buildInvoicePayloadFromQuickEdit([], [], [], "8", values, options, detailWithCreditNote);
      expect.unreachable("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(ConsultationHasCreditNoteError);
      expect(e).not.toBeInstanceOf(TotalMismatchError);
      const err = e as ConsultationHasCreditNoteError;
      expect(err.consultationId).toBe("8");
      // Honest message: does NOT claim one of the two amounts is wrong —
      // that was the false TotalMismatchError message these consultations
      // used to get.
      expect(err.message).not.toContain("no coincide con la suma");
      expect(err.message).not.toContain("uno de los dos importes es incorrecto");
      expect(err.message.toLowerCase()).toContain("nota crédito");
    }
  });

  it("does not throw when hasCreditNote is false, all else equal", () => {
    const clean = { ...detailWithCreditNote, hasCreditNote: false };
    expect(buildInvoicePayloadFromQuickEdit([], [], [], "8", values, options, clean)).toBeDefined();
  });

  it("unchanged bypass, pending C-18 point (c): enforceTotalMatch: false still skips this guard, same as it already skips TotalMismatchError", () => {
    expect(() =>
      buildInvoicePayloadFromQuickEdit([], [], [], "8", values, options, detailWithCreditNote, { enforceTotalMatch: false }),
    ).not.toThrow();
  });

  it("a corrupt line still takes priority over hasCreditNote — data integrity is checked first", () => {
    const corrupt = { ...detailWithCreditNote, items: [{ code: "155", name: "Splenectomy", quantity: 1, lineTotal: Number.POSITIVE_INFINITY }] };
    expect(() =>
      buildInvoicePayloadFromQuickEdit([], [], [], "8", values, options, corrupt),
    ).toThrow(CorruptInvoiceRowError);
  });

  it("hasCreditNote defaults to false when absent — pre-C-18 fixtures keep working", () => {
    const legacy = { ...detailWithCreditNote };
    // @ts-expect-error — hasCreditNote is optional precisely so a fixture that predates C-18 can omit it.
    delete legacy.hasCreditNote;
    expect(buildInvoicePayloadFromQuickEdit([], [], [], "8", values, options, legacy)).toBeDefined();
  });
});

describe("task 9.6 — Person/Company and names from Provet's own fields (§11.2-D)", () => {
  const items = [{ code: "74", name: "Consulta general", quantity: 1, lineTotal: 100 }];
  const options = {
    mapping: { items: catalog.items, payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }], version: 1, updatedAt: "2026-10-07T00:00:00.000Z", documentTypeId: 2372, creditNoteDocumentTypeId: null, sellerId: 62 },
    siigoProducts: catalog.products, mode: "sandbox" as const, documentTypeId: 2372, sellerId: 62,
  };
  const customer = (over: Partial<QueueCustomer> = {}): QueueCustomer => ({
    firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "Calle 1", city: "Barranquilla", ...over,
  });
  const detail = (clientName: string, c: QueueCustomer | undefined): QuickEditDetail => ({
    id: "C-96", clientName, identificationType: "CC", identificationNumber: "1234567890",
    email: "c@test.co", phone: "3000000000", patientName: "Rex", paymentMethod: "", paymentMethodOptions: [],
    total: 100, items, createdAt: new Date("2026-10-07T10:00:00Z"), totalMismatch: null, fullyReversed: false,
    ...(c ? { customer: c } : {}),
  });
  const values = (name: string, over: Partial<QuickEditFormValues> = {}): QuickEditFormValues => ({
    name, identificationType: "CC", identificationNumber: "1234567890", email: "c@test.co", phone: "3000000000",
    paymentMethod: "Efectivo", paidAmount: 100, netConfirmed: false, address: "Calle 1 # 2-3", cityKey: "barranquilla", fiscalResponsibility: "R-99-PN", ...over,
  });
  const emit = (d: QuickEditDetail, v: QuickEditFormValues) => buildInvoicePayloadFromQuickEdit([], [], [], d.id, v, options, d)!;

  it("a company's 4-word business name → Company with ONE name element (B1), and the payload passes the server schema", () => {
    const c = customer({ firstName: "", lastName: "", organizationName: "Veterinaria Los Andes SAS", customerType: "1" });
    const p = emit(detail("Veterinaria Los Andes SAS", c), values("Veterinaria Los Andes SAS", { identificationType: "NIT", identificationNumber: "900123456-8" }));
    expect(p.customer.person_type).toBe("Company");
    expect(p.customer.name).toEqual(["Veterinaria Los Andes SAS"]);
    expect(siigoInvoicePayloadSchema.safeParse(p).success).toBe(true);
  });

  it("Company by customer_type alone (1–4), even with no organization_name", () => {
    for (const t of ["1", "2", "3", "4"]) {
      const p = emit(detail("Ana Ruiz", customer({ firstName: "Ana", lastName: "Ruiz", customerType: t })), values("Ana Ruiz", { identificationType: "NIT", identificationNumber: "900123456-8" }));
      expect(p.customer.person_type).toBe("Company");
      expect(p.customer.name).toEqual(["Ana Ruiz"]);
    }
  });

  it("Company by organization_name alone, whatever customer_type says", () => {
    const p = emit(detail("Vet SAS", customer({ organizationName: "Vet SAS", customerType: "0" })), values("Vet SAS", { identificationType: "NIT", identificationNumber: "900123456-8" }));
    expect(p.customer.person_type).toBe("Company");
  });

  it("«María José» / «Pérez Gómez» → [\"María José\", \"Pérez Gómez\"] (B5), not split by the last space", () => {
    const p = emit(detail("María José Pérez Gómez", customer()), values("María José Pérez Gómez"));
    expect(p.customer.person_type).toBe("Person");
    expect(p.customer.name).toEqual(["María José", "Pérez Gómez"]);
    expect(siigoInvoicePayloadSchema.safeParse(p).success).toBe(true);
  });

  it("customer_type 0, null or unexpected text with no organization_name → Person", () => {
    for (const t of ["0", null, "natural", "5"]) {
      const p = emit(detail("María José Pérez Gómez", customer({ customerType: t })), values("María José Pérez Gómez"));
      expect(p.customer.person_type).toBe("Person");
    }
  });

  it("a name the person retyped in the drawer wins over Provet's halves (split as typed)", () => {
    const p = emit(detail("María José Pérez Gómez", customer()), values("Ana María Ruiz"));
    expect(p.customer.name).toEqual(["Ana María", "Ruiz"]);
    // Whitespace alone is not an edit.
    const same = emit(detail("María José Pérez Gómez", customer()), values("  María José  Pérez Gómez "));
    expect(same.customer.name).toEqual(["María José", "Pérez Gómez"]);
  });

  it("a one-word name with no surname blocks with a message instead of duplicating it", () => {
    const d = detail("Juan", customer({ firstName: "Juan", lastName: "" }));
    expect(() => emit(d, values("Juan"))).toThrow(IncompleteCustomerNameError);
    expect(() => emit(d, values("Juan"))).toThrow(/nombre o el apellido/);
    // Typing the surname in the drawer unblocks it.
    expect(emit(d, values("Juan Pérez")).customer.name).toEqual(["Juan", "Pérez"]);
  });

  it("the whole name in Provet's firstname (empty lastname) is not a dead end: the shown name is split", () => {
    const d = detail("María José Pérez Gómez", customer({ firstName: "María José Pérez Gómez", lastName: "" }));
    expect(emit(d, values("María José Pérez Gómez")).customer.name).toEqual(["María José Pérez", "Gómez"]);
  });

  it("a row cached before 9.6 (no `customer`) still emits as before: Person, name split from the text", () => {
    const p = emit(detail("María García López", undefined), values("María García López"));
    expect(p.customer.person_type).toBe("Person");
    expect(p.customer.name).toEqual(["María García", "López"]);
  });

  it("end to end from Provet: the queue row's fields reach the Siigo customer block", () => {
    const [row] = buildQueueFromProvet(
      [{ id: "96", client: "CL-9", patients: [], consultation_items: [], invoice: null, status: "finished", started: null, finished: "2026-10-07T10:00:00Z", ended: null, created: "2026-10-07T09:00:00Z", modified: "2026-10-07T11:00:00Z" }],
      [provetClientRawSchema.parse({ id: "CL-9", firstname: "María José", lastname: "Pérez Gómez", organization_name: "", customer_type: 0, id_number: "1234567890", email: "mj@test.co" })],
      [], [],
    );
    expect(row.customer).toEqual({ firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "", city: "" });
    const p = emit(detail(row.clientName, row.customer), values(row.clientName));
    expect(p.customer.name).toEqual(["María José", "Pérez Gómez"]);
  });
});

describe("buildQuickEditDetailFromQueueRow (T13 / 13.2: drawer and payload from queue rows only)", () => {
  // A real Provet row whose id collides with the old mock fixture "CON-001".
  const rowItems = [{ code: "40", name: "Consulta general", quantity: 1, lineTotal: 80000 }];
  const row: ConsultationQueueRow = {
    id: "CON-001", clientId: "77", clientName: "Cliente Real", clientDoc: "CC 99887766",
    customer: { firstName: "Cliente", lastName: "Real", organizationName: "", customerType: null, street: "Calle 1 # 2-3", city: "Barranquilla" },
    identificationType: "CC", identificationNumber: "99887766", email: "real@cliente.co", phone: "3001112233",
    items: rowItems, patientName: "Luna", total: 80000, paymentMethod: "Efectivo",
    provetStatus: "closed", createdAt: new Date("2026-10-13T12:00:00Z"),
    totalMismatch: null, fullyReversed: false, hasCreditNote: false,
  };

  it("takes every field from the queue row, never from a mock with the same id", () => {
    const detail = buildQuickEditDetailFromQueueRow(row, testMapping);
    expect(detail).toEqual({
      id: "CON-001", consultationId: null, invoiceId: null, clientName: "Cliente Real", identificationType: "CC", identificationNumber: "99887766",
      email: "real@cliente.co", phone: "3001112233", patientName: "Luna",
      paymentMethod: "", paymentMethodOptions: buildPaymentOptions(testMapping),
      total: 80000, items: rowItems, createdAt: row.createdAt,
      totalMismatch: null, fullyReversed: false, hasCreditNote: false, customer: row.customer,
    });
  });

  it("carries the C-11/C-16/C-18 guards from the row", () => {
    const mismatch = detectTotalMismatch(115, rowItems);
    expect(buildQuickEditDetailFromQueueRow({ ...row, total: 115, totalMismatch: mismatch }).totalMismatch).toEqual(mismatch);
    expect(buildQuickEditDetailFromQueueRow({ ...row, fullyReversed: true }).fullyReversed).toBe(true);
    expect(buildQuickEditDetailFromQueueRow({ ...row, hasCreditNote: true }).hasCreditNote).toBe(true);
    expect(buildQuickEditDetailFromQueueRow(row).paymentMethodOptions).toEqual([]);
    // V2.3 (D-2) — the Provet ids the emission body sends, verbatim from the row.
    const keyed = buildQuickEditDetailFromQueueRow({ ...row, id: "11260000001", consultationId: "9001", invoiceId: "18" });
    expect([keyed.id, keyed.consultationId, keyed.invoiceId]).toEqual(["11260000001", "9001", "18"]);
  });

  it("the payload built with no mock arrays comes from the row's detail", () => {
    const detail = buildQuickEditDetailFromQueueRow(row, testMapping);
    const values = { ...validFormValues, name: "Cliente Real", identificationNumber: "99887766", email: "real@cliente.co", paidAmount: 80000 };
    const payload = buildInvoicePayloadFromQuickEdit([], [], [], "CON-001", values, emitOpts, detail);
    expect(payload).toBeDefined();
    expect(payload!.items).toHaveLength(1);
    expect(payload!.items[0]).toMatchObject({ code: "40", quantity: 1 });
    expect(payload!.items[0].description).toContain("Consulta general");
    expect(payload!.customer.identification).toBe("99887766");
    // The mock CON-001 total (95.200) would have come from mockConsultations.
    expect(payload!.payments.reduce((s, p) => s + p.value, 0)).toBe(80000);
  });
});

describe("quickEditFormSchema — textos de recepción (M-17)", () => {
  const messages = (v: object) => {
    const r = quickEditFormSchema.safeParse({ ...validFormValues, ...v });
    return r.success ? [] : r.error.issues.map((i) => i.message);
  };
  it("correo inválido → «Revise el correo: le falta algo después de la arroba»", () => {
    expect(messages({ email: "nope" })).toContain("Revise el correo: le falta algo después de la arroba");
  });
  it("más de 2 decimales → «El valor admite máximo 2 decimales»", () => {
    expect(messages({ paidAmount: 100.123 })).toContain("El valor admite máximo 2 decimales");
  });
});
