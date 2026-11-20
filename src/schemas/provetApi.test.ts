import { describe, it, expect } from "vitest";
import { provetConsultationItemRawSchema, provetInvoiceRawSchema, provetInvoiceRowRawSchema } from "./provetApi";

describe("provetConsultationItemRawSchema", () => {
  it("reads usage_size, usage_type, type_code and is_dispense_fee_item when present", () => {
    const raw = {
      consultation: "C-1",
      patient: "P-1",
      code: "MED-01",
      name: "Amoxicilina",
      quantity: 0.028,
      price: 50000,
      type_code: 2,
      usage_size: 2,
      usage_type: 1,
      is_dispense_fee_item: false,
    };
    const parsed = provetConsultationItemRawSchema.parse(raw);
    expect(parsed.type_code).toBe(2);
    expect(parsed.usage_size).toBe(2);
    expect(parsed.usage_type).toBe(1);
    expect(parsed.is_dispense_fee_item).toBe(false);
  });

  it("defaults the new fields safely when Provet omits them (package-based items)", () => {
    const raw = { consultation: "C-1", patient: "P-1", code: "SERV-01", name: "Consulta", quantity: 1, price: 80000 };
    const parsed = provetConsultationItemRawSchema.parse(raw);
    expect(parsed.type_code).toBeNull();
    expect(parsed.usage_size).toBeNull();
    expect(parsed.usage_type).toBeNull();
    expect(parsed.is_dispense_fee_item).toBe(false);
  });
});

describe("provetInvoiceRowRawSchema — sum_total (C-17)", () => {
  const base = {
    invoice: "INV-1",
    item: "ITEM-1",
    name: "Consulta general",
    quantity: 1,
    price: 80000,
    price_with_vat: 95200,
    vat_percentage: 19,
    sum: 80000,
    sum_vat: 15200,
  };

  it("fails loudly when Provet omits sum_total entirely, instead of fabricating 0 (C-17)", () => {
    // Medido en vivo contra el sandbox de Provet: 0 de 223 invoicerows reales
    // vienen sin esta clave. `.default(0)` no protege ningún caso real — solo
    // enmascara uno hipotético que, si ocurriera, facturaría de menos en
    // silencio. Ver docs/apis/EVIDENCIA_APIS.md para el detalle de la medición.
    const raw = { ...base }; // sin `sum_total`
    const parsed = provetInvoiceRowRawSchema.safeParse(raw);
    expect(parsed.success).toBe(false);
  });

  it("still accepts sum_total: 0 as a legitimate value (discount/adjustment rows, C-2)", () => {
    const raw = { ...base, sum_total: 0 };
    const parsed = provetInvoiceRowRawSchema.parse(raw);
    expect(parsed.sum_total).toBe(0);
  });

  it("reads a normal non-zero sum_total unchanged", () => {
    const raw = { ...base, sum_total: 95200 };
    const parsed = provetInvoiceRowRawSchema.parse(raw);
    expect(parsed.sum_total).toBe(95200);
  });
});
/**
 * Audit 2026-11-04 (F-05) — `.default(0)`/`.default(1)` turned an absent or
 * null amount into a plausible one (C-17's class). Absent, null or "" is now
 * `null`; a non-numeric string still fails the page, as before.
 */
describe("F-05 — no fabricated amounts or quantities", () => {
  const invoice = { id: "5", status: "3", countersale: false };
  const rowBase = { invoice: "INV-1", item: "ITEM-1", name: "Consulta", sum_total: 100 };

  it("an invoice without totals reads null, never 0", () => {
    const parsed = provetInvoiceRawSchema.parse(invoice);
    expect(parsed.total_with_vat).toBeNull();
    expect(parsed.total).toBeNull();
    expect(parsed.total_vat).toBeNull();
    expect(provetInvoiceRawSchema.parse({ ...invoice, total_with_vat: null }).total_with_vat).toBeNull();
    expect(provetInvoiceRawSchema.parse({ ...invoice, total_with_vat: "" }).total_with_vat).toBeNull();
  });

  it("a real total is read verbatim, 0 included (a 0.00 invoice exists)", () => {
    expect(provetInvoiceRawSchema.parse({ ...invoice, total_with_vat: "158.28" }).total_with_vat).toBe(158.28);
    expect(provetInvoiceRawSchema.parse({ ...invoice, total_with_vat: 0 }).total_with_vat).toBe(0);
  });

  it("a non-numeric total still fails loudly, as before", () => {
    expect(provetInvoiceRawSchema.safeParse({ ...invoice, total_with_vat: "abc" }).success).toBe(false);
  });

  it("a row without quantity reads null, never 1", () => {
    expect(provetInvoiceRowRawSchema.parse(rowBase).quantity).toBeNull();
    expect(provetInvoiceRowRawSchema.parse({ ...rowBase, quantity: null }).quantity).toBeNull();
    expect(provetInvoiceRowRawSchema.parse({ ...rowBase, quantity: "0.028" }).quantity).toBe(0.028);
  });

  it("the unused row amounts read null when absent; a malformed price_with_vat stays tolerated as null (was a fabricated 0)", () => {
    const parsed = provetInvoiceRowRawSchema.parse({ ...rowBase, price_with_vat: "n/a" });
    expect(parsed.price).toBeNull();
    expect(parsed.sum).toBeNull();
    expect(parsed.sum_vat).toBeNull();
    expect(parsed.vat_percentage).toBeNull();
    expect(parsed.price_with_vat).toBeNull();
  });
});

/**
 * V1.1 (docs/PLAN_VENTAS_MOSTRADOR.md, H-2) — `invoice.countersale` es un
 * booleano medido en producción (2026-11-20: 159 Finalized = 111 consultas +
 * 47 ventas de mostrador + 1 NC). La app decide «venta de mostrador» solo por
 * él: si falta, no se asume `false` (una venta se vería como consulta sin
 * enlace y se perdería de la cola): falla en voz alta.
 */
describe("V1.1 — countersale obligatorio en provetInvoiceRawSchema", () => {
  const invoice = { id: "5", status: "3", consultation: null, countersale: true };

  it("lee true y false tal cual", () => {
    expect(provetInvoiceRawSchema.parse(invoice).countersale).toBe(true);
    expect(provetInvoiceRawSchema.parse({ ...invoice, countersale: false }).countersale).toBe(false);
  });

  it("falla en voz alta si Provet no manda countersale", () => {
    const { countersale: _omit, ...sin } = invoice;
    expect(provetInvoiceRawSchema.safeParse(sin).success).toBe(false);
  });

  it.each([null, "true", 1, 0, ""])("falla si countersale no es booleano (%j)", (valor) => {
    expect(provetInvoiceRawSchema.safeParse({ ...invoice, countersale: valor }).success).toBe(false);
  });

  it("sigue tolerando campos extra (passthrough)", () => {
    expect(provetInvoiceRawSchema.parse({ ...invoice, campo_nuevo: 1 })).toMatchObject({ campo_nuevo: 1 });
  });
});

/**
 * V8.2 (docs/PLAN_VENTAS_MOSTRADOR.md, H-14/H-17) — el enlace NC → factura original
 * (`credit_note_original_invoice`, URL) vive en las 70 NC medidas. V8.3/V8.5 lo
 * usan para clasificar consulta / venta de mostrador: una NC sin enlace no puede
 * clasificarse, así que el esquema falla en voz alta (nunca un `null` silencioso).
 * En una factura ordinaria el campo es opcional.
 */
describe("V8.2 — credit_note_original_invoice obligatorio en una NC", () => {
  const url = "https://us.provetcloud.com/1234/api/0.1/invoice/15885/";
  const nc = { id: "9", status: "3", consultation: null, countersale: false, credit_note: true };

  it("lee la URL de la original en una NC", () => {
    expect(provetInvoiceRawSchema.parse({ ...nc, credit_note_original_invoice: url }).credit_note_original_invoice).toBe(url);
  });

  it("falla en voz alta si una NC no trae el enlace", () => {
    expect(provetInvoiceRawSchema.safeParse(nc).success).toBe(false);
  });

  it.each([null, "", "   ", 15885, {}])("falla si una NC trae un enlace inservible (%j)", (valor) => {
    expect(provetInvoiceRawSchema.safeParse({ ...nc, credit_note_original_invoice: valor }).success).toBe(false);
  });

  it("una factura ordinaria sin enlace sigue válida y no lo inventa", () => {
    const parsed = provetInvoiceRawSchema.parse({ ...nc, credit_note: false });
    expect(parsed.credit_note_original_invoice ?? null).toBeNull();
  });

  it("una factura ordinaria con enlace vacío o ausente no falla", () => {
    expect(provetInvoiceRawSchema.safeParse({ ...nc, credit_note: false, credit_note_original_invoice: null }).success).toBe(true);
    expect(provetInvoiceRawSchema.safeParse({ ...nc, credit_note: false, credit_note_original_invoice: "" }).success).toBe(true);
  });

  it("sigue tolerando campos extra (passthrough)", () => {
    expect(provetInvoiceRawSchema.parse({ ...nc, credit_note_original_invoice: url, campo_nuevo: 1 })).toMatchObject({ campo_nuevo: 1 });
  });
});
