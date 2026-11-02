import { describe, it, expect } from "vitest";
import { provetConsultationItemRawSchema, provetInvoiceRowRawSchema } from "./provetApi";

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