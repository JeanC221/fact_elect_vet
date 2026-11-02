import { describe, it, expect } from "vitest";
import {
  creditNoteFromSiigoInvoice,
  CreditNoteSourceMismatchError,
  CreditNoteSourceUnverifiedError,
} from "@/mappers/creditNoteFromSiigo";
import { siigoCreditNoteSchema, siigoMirroredCreditNoteSchema } from "@/mappers/creditNote";

const INVOICE_ID = "63f918c2-ca65-4edc-a7db-66bcdd5159fb";

/**
 * Replica of the DOCUMENTED `GET /v1/invoices/{id}` body
 * (`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` §3.1, "Respuesta 201"): one IVA 19 %
 * line with the official example's numbers, one untaxed line, extra fields
 * the mapper must ignore. Not an observed response (12.1 could not run).
 */
function documentedInvoice() {
  return {
    id: INVOICE_ID,
    document: { id: 22 },
    prefix: "FV",
    number: 25,
    name: "FV-2-22",
    date: "2026-09-09",
    customer: { id: "c-1", identification: "13832081", branch_office: 0 },
    seller: 629,
    total: 125000,
    balance: 0,
    observations: "Consulta Provet #1 · FEV:abc",
    items: [
      {
        id: "it-1",
        code: "SRV-001",
        description: "Consulta general",
        quantity: 1,
        price: 100000,
        discount: { percentage: 0, value: 0 },
        taxes: [{ id: 13156, name: "IVA 19%", type: "IVA", percentage: 19, value: 19000, base_value: 100000 }],
        total: 119000,
      },
      {
        id: "it-2",
        code: "VAC-002",
        description: "Vacuna",
        quantity: 2,
        price: 3000,
        discount: { percentage: 0, value: 0 },
        taxes: [],
        total: 6000,
      },
    ],
    payments: [{ id: 5636, name: "Efectivo", value: 125000 }],
    stamp: { status: "Accepted", cufe: "CUFE-1" },
    metadata: { created: "2026-09-09T10:00:00Z" },
    annulled: false,
  };
}

/** Shape OBSERVED in the Siigo sandbox on 2026-10-05 (`medir-t12.ts`): items carry no `discount` and taxes no `base_value`. */
function realShape() {
  const inv = documentedInvoice();
  return {
    ...inv,
    items: [
      {
        id: "it-1",
        code: "SRV-001",
        description: "Consulta general",
        quantity: 1,
        price: 100000,
        taxes: [{ id: 13156, name: "IVA 19%", type: "IVA", percentage: 19, value: 19000 }],
        total: 119000,
      },
    ],
    payments: [{ id: 5636, name: "Efectivo", value: 119000 }],
    total: 119000,
  };
}

const ctx = { invoiceId: INVOICE_ID, reason: "billing_error" as const, documentTypeId: 2379 };
type Invoice = ReturnType<typeof documentedInvoice>;
const build = (mutate: (inv: Invoice) => void = () => {}) => {
  const inv = documentedInvoice();
  mutate(inv);
  return () => creditNoteFromSiigoInvoice(inv, ctx);
};

describe("creditNoteFromSiigoInvoice — mirror of the stamped invoice", () => {
  it("mirrors lines (code, description, quantity, net price, tax ids) and payments exactly", () => {
    const cn = build()();
    expect(cn.invoice).toBe(INVOICE_ID);
    expect(cn.items).toEqual([
      { code: "SRV-001", description: "Consulta general", quantity: 1, price: 100000, taxes: [{ id: 13156 }] },
      { code: "VAC-002", description: "Vacuna", quantity: 2, price: 3000 },
    ]);
    expect(cn.payments).toEqual([{ id: 5636, value: 125000 }]);
  });

  it("forces stamp.send true, DIAN reason 2 and the server's document type; keeps the staff reason in observations", () => {
    const cn = build()();
    expect(cn.stamp).toEqual({ send: true });
    // 10.13: mailed exactly when stamped (contact inherited from the invoice this app emitted).
    expect(cn.mail).toEqual({ send: true });
    expect(cn.reason).toBe(2);
    expect(cn.document).toEqual({ id: 2379 });
    expect(cn.observations).toBe("Motivo: Error de facturación");
  });

  it("task 9.5: is not affected by the invoice customer guard — the NC carries no customer and reads none", () => {
    // A customer the emission guard (`siigoCustomerSchema`) would refuse:
    // id_type outside the catalog, NIT whose DV is wrong. An invoice already
    // stamped must still be reversible.
    const cn = build((inv) => {
      (inv as Record<string, unknown>).customer = { id: "c-1", id_type: { code: "99" }, identification: "900123456", check_digit: "1", branch_office: 0 };
    })();
    expect(cn).not.toHaveProperty("customer");
    expect(() => siigoMirroredCreditNoteSchema.parse(cn)).not.toThrow();
  });

  it("produces a payload that passes the mirrored credit-note contract", () => {
    expect(() => siigoMirroredCreditNoteSchema.parse(build()())).not.toThrow();
  });

  it("…which the client-payload contract would refuse: its Σ(unit × qty) refine cannot see the IVA of a net `price` line", () => {
    expect(() => siigoCreditNoteSchema.parse(build()())).toThrow();
  });

  it("checks the official §3.1 example arithmetic: 10 × 100 − 0, IVA 19 % → base 1000, IVA 190", () => {
    const cn = build((inv) => {
      inv.items = [{ ...inv.items[0], quantity: 10, price: 100, taxes: [{ ...inv.items[0].taxes[0], value: 190, base_value: 1000 }], total: 1190 }];
      inv.payments = [{ id: 5636, name: "Efectivo", value: 1190 }];
      inv.total = 1190;
    })();
    expect(cn.items[0]).toMatchObject({ quantity: 10, price: 100 });
  });

  it("accepts a 6-decimal net price whose base rounds to the cent (taxed_price-emitted invoices)", () => {
    // taxed_price 50.000 at 19 % → net 42016.806723, base 42016.81, IVA 7983.19.
    const cn = build((inv) => {
      inv.items = [{ ...inv.items[0], price: 42016.806723, taxes: [{ ...inv.items[0].taxes[0], value: 7983.19, base_value: 42016.81 }], total: 50000 }];
      inv.payments = [{ id: 5636, name: "Efectivo", value: 50000 }];
      inv.total = 50000;
    })();
    expect(cn.items[0].price).toBe(42016.806723);
  });

});

describe("creditNoteFromSiigoInvoice — fails closed (condition 1: strict shape)", () => {
  const missing: [string, (inv: Invoice) => void][] = [
    ["items", (inv) => { delete (inv as Partial<Invoice>).items; }],
    ["payments", (inv) => { delete (inv as Partial<Invoice>).payments; }],
    ["total", (inv) => { delete (inv as Partial<Invoice>).total; }],
    ["items[].code", (inv) => { delete (inv.items[0] as Partial<Invoice["items"][number]>).code; }],
    ["items[].description", (inv) => { delete (inv.items[0] as Partial<Invoice["items"][number]>).description; }],
    ["items[].quantity", (inv) => { delete (inv.items[0] as Partial<Invoice["items"][number]>).quantity; }],
    ["items[].price", (inv) => { delete (inv.items[0] as Partial<Invoice["items"][number]>).price; }],
    ["items[].taxes", (inv) => { delete (inv.items[0] as Partial<Invoice["items"][number]>).taxes; }],
    ["items[].total", (inv) => { delete (inv.items[0] as Partial<Invoice["items"][number]>).total; }],
    ["items[].taxes[].percentage", (inv) => { delete (inv.items[0].taxes[0] as Partial<Invoice["items"][0]["taxes"][0]>).percentage; }],
    ["items[].taxes[].value", (inv) => { delete (inv.items[0].taxes[0] as Partial<Invoice["items"][0]["taxes"][0]>).value; }],
    ["payments[].id", (inv) => { delete (inv.payments[0] as Partial<Invoice["payments"][number]>).id; }],
    ["payments[].value", (inv) => { delete (inv.payments[0] as Partial<Invoice["payments"][number]>).value; }],
  ];
  it.each(missing)("absent %s → CreditNoteSourceUnverifiedError, never a default", (_field, mutate) => {
    expect(build(mutate)).toThrow(CreditNoteSourceUnverifiedError);
  });

  it("a field of a different type (price as string, discount as number) → unverified", () => {
    expect(build((inv) => { (inv.items[0] as Record<string, unknown>).price = "100000"; })).toThrow(CreditNoteSourceUnverifiedError);
    expect(build((inv) => { (inv.items[0] as Record<string, unknown>).discount = 0; })).toThrow(CreditNoteSourceUnverifiedError);
  });

  it("a body that is not an invoice at all → unverified", () => {
    expect(() => creditNoteFromSiigoInvoice(null, ctx)).toThrow(CreditNoteSourceUnverifiedError);
    expect(() => creditNoteFromSiigoInvoice({ results: [] }, ctx)).toThrow(CreditNoteSourceUnverifiedError);
  });

  it("Siigo answered with another invoice's id → unverified", () => {
    expect(build((inv) => { inv.id = "otra-factura"; })).toThrow(/otra factura/);
  });

  it("a gift line (price 0) → unverified: its tax_base/taxpayer are not in the documented response", () => {
    expect(build((inv) => { inv.items[1].price = 0; inv.items[1].total = 0; })).toThrow(CreditNoteSourceUnverifiedError);
  });

  it("a net price with more than 6 decimals cannot be re-sent → unverified, never rounded to fit", () => {
    expect(build((inv) => { inv.items[1].price = 3000.0000001; })).toThrow(/contrato de nota crédito/);
  });

  it("a description over 200 characters → unverified, never truncated", () => {
    expect(build((inv) => { inv.items[1].description = "x".repeat(201); })).toThrow(/items\.1\.description/);
  });
});

describe("creditNoteFromSiigoInvoice — fails closed (condition 2: line arithmetic)", () => {
  it("real Siigo shape (measured 2026-10-05): no `discount`, no `taxes[].base_value` → mirrors, net price kept", () => {
    const payload = creditNoteFromSiigoInvoice(
      realShape(),
      ctx,
    );
    expect(payload.items[0].price).toBe(100000);
    expect(payload.items[0].taxes).toEqual([{ id: 13156 }]);
  });

  it("without `base_value` the tax value and the line total are still checked", () => {
    const wrongTax = realShape();
    wrongTax.items[0].taxes[0].value = 18000;
    expect(() => creditNoteFromSiigoInvoice(wrongTax, ctx)).toThrow(/impuesto no es base/);
    const wrongTotal = realShape();
    wrongTotal.items[0].total = 120000;
    expect(() => creditNoteFromSiigoInvoice(wrongTotal, ctx)).toThrow(CreditNoteSourceUnverifiedError);
  });

  it("base_value ≠ round2(quantity × price) → unverified", () => {
    expect(build((inv) => { inv.items[0].taxes[0].base_value = 100000.01; })).toThrow(/base del impuesto/);
  });

  it("tax value ≠ round2(base × % / 100) → unverified", () => {
    expect(build((inv) => { inv.items[0].taxes[0].value = 19000.01; })).toThrow(/base × porcentaje/);
  });

  it("price is the GROSS amount (taxed_price semantics) → base check fails → unverified", () => {
    expect(build((inv) => { inv.items[0].price = 119000; })).toThrow(CreditNoteSourceUnverifiedError);
  });

  it("item total ≠ base + taxes → unverified", () => {
    expect(build((inv) => { inv.items[1].total = 6000.01; })).toThrow(/total no es base \+ impuestos/);
  });

  it("a discounted line → unverified (the NC discount's meaning depends on the Siigo account)", () => {
    expect(build((inv) => {
      inv.items[1].discount = { percentage: 0, value: 500 };
      inv.items[1].total = 5500;
    })).toThrow(/descuento/);
  });
});

describe("creditNoteFromSiigoInvoice — fails closed (condition 3: Σ to the cent)", () => {
  it("Σ payments ≠ Σ items → CreditNoteSourceMismatchError", () => {
    expect(build((inv) => { inv.payments[0].value = 124999.99; })).toThrow(CreditNoteSourceMismatchError);
  });

  it("total ≠ Σ items → CreditNoteSourceMismatchError", () => {
    expect(build((inv) => { inv.total = 125000.01; })).toThrow(CreditNoteSourceMismatchError);
  });

  it("several payments that add up are mirrored one by one", () => {
    const cn = build((inv) => {
      inv.payments = [{ id: 5636, name: "Efectivo", value: 100000 }, { id: 5637, name: "Tarjeta", value: 25000 }];
    })();
    expect(cn.payments).toEqual([{ id: 5636, value: 100000 }, { id: 5637, value: 25000 }]);
  });
});
