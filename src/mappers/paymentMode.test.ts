import { describe, expect, it } from "vitest";
import { catalogMappingSchema, UnmappedPaymentMethodError } from "@/mappers/catalogMapping";
import {
  CREDIT_PAYMENT_LABEL,
  INVOICE_PAYMENT_MODES,
  PaymentTypeRequiresDueDateError,
  parseRepairPaymentContext,
  paymentModeFromSiigoPayments,
  repairedPaymentFields,
  resolveInvoicePayment,
} from "./paymentMode";

/** Invented ids (plan §2.1): never a real Siigo id in tests. */
const CASH = { id: 7010, due_date: false };
const CARD = { id: 7011, due_date: false };
const CREDIT = { id: 7001, due_date: true };
const CATALOG = [CASH, CARD, CREDIT];

describe("INVOICE_PAYMENT_MODES (P4/A2 T3)", () => {
  it("is the enum of catalogMappingSchema.invoicePaymentMode — one source", () => {
    expect([...INVOICE_PAYMENT_MODES]).toEqual(["contado", "credito"]);
    for (const mode of INVOICE_PAYMENT_MODES) expect(catalogMappingSchema.shape.invoicePaymentMode.safeParse(mode).success).toBe(true);
  });

  it("CREDIT_PAYMENT_LABEL is a non-empty display label", () => {
    expect(CREDIT_PAYMENT_LABEL.trim().length).toBeGreaterThan(0);
  });
});

describe("paymentModeFromSiigoPayments — plan §4, the three branches", () => {
  it("a payment whose catalog form has due_date: true → credito", () => {
    expect(paymentModeFromSiigoPayments([{ id: CREDIT.id }], CATALOG, null)).toBe("credito");
  });

  it("a payment equal to creditPaymentTypeId → credito, even with no catalog", () => {
    expect(paymentModeFromSiigoPayments([{ id: 7099 }], CATALOG, 7099)).toBe("credito");
    expect(paymentModeFromSiigoPayments([{ id: 7099 }], null, 7099)).toBe("credito");
  });

  it("credito wins over any other payment, known or not", () => {
    expect(paymentModeFromSiigoPayments([{ id: CASH.id }, { id: CREDIT.id }], CATALOG, null)).toBe("credito");
    expect(paymentModeFromSiigoPayments([{ id: 9999 }, { id: CREDIT.id }], CATALOG, null)).toBe("credito");
  });

  it("every form found in the catalog without due date → contado", () => {
    expect(paymentModeFromSiigoPayments([{ id: CASH.id }], CATALOG, null)).toBe("contado");
    expect(paymentModeFromSiigoPayments([{ id: CASH.id }, { id: CARD.id }], CATALOG, CREDIT.id)).toBe("contado");
  });

  it("unreadable catalog → null (never «contado» assumed)", () => {
    expect(paymentModeFromSiigoPayments([{ id: CASH.id }], null, null)).toBeNull();
    expect(paymentModeFromSiigoPayments([{ id: CASH.id }], null, CREDIT.id)).toBeNull();
  });

  it("a form missing from the catalog → null", () => {
    expect(paymentModeFromSiigoPayments([{ id: 9999 }], CATALOG, null)).toBeNull();
    expect(paymentModeFromSiigoPayments([{ id: CASH.id }, { id: 9999 }], CATALOG, null)).toBeNull();
  });

  it("a catalog form without the due_date flag → null (unknown is not «no due date»)", () => {
    expect(paymentModeFromSiigoPayments([{ id: 7020 }], [{ id: 7020 }], null)).toBeNull();
  });

  it("no payments → null", () => {
    expect(paymentModeFromSiigoPayments([], CATALOG, null)).toBeNull();
  });
});

describe("parseRepairPaymentContext", () => {
  const types = [{ id: 7010, name: "Efectivo", type: "Cartera", active: true, due_date: false }];
  const payments = [{ provetMethod: "Efectivo", siigoPaymentTypeId: 7010 }];

  it("valid columns → context, nothing invalid", () => {
    expect(parseRepairPaymentContext({ payments, credit_payment_type_id: 7001 }, { payment_types: types })).toEqual({
      context: { payments, paymentTypes: types, creditPaymentTypeId: 7001 },
      invalid: [],
    });
    expect(parseRepairPaymentContext({ payments, credit_payment_type_id: null }, { payment_types: types }).context.creditPaymentTypeId).toBeNull();
  });

  it("each unparseable column → empty/null, and named", () => {
    const r = parseRepairPaymentContext({ payments: "x", credit_payment_type_id: -1 }, { payment_types: null });
    expect(r.context).toEqual({ payments: [], paymentTypes: null, creditPaymentTypeId: null });
    expect(r.invalid).toEqual(["catalog_mapping.payments", "catalog_mapping.credit_payment_type_id", "siigo_catalog.payment_types"]);
  });

  it("siigo_catalog unreadable (no row / failed read) → paymentTypes null, mapping still parsed", () => {
    const r = parseRepairPaymentContext({ payments, credit_payment_type_id: 7001 }, undefined);
    expect(r.context).toEqual({ payments, paymentTypes: null, creditPaymentTypeId: 7001 });
    expect(r.invalid).toEqual(["siigo_catalog.payment_types"]);
  });

  it("no catalog_mapping row → empty context, named", () => {
    expect(parseRepairPaymentContext(undefined, { payment_types: types })).toEqual({
      context: { payments: [], paymentTypes: types, creditPaymentTypeId: null },
      invalid: ["catalog_mapping"],
    });
  });
});

describe("repairedPaymentFields", () => {
  const context = { payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: CASH.id }], paymentTypes: CATALOG, creditPaymentTypeId: null };

  it("contado → label from catalog_mapping", () => {
    expect(repairedPaymentFields([{ id: CASH.id }], context)).toEqual({ paymentMode: "contado", paymentMethod: "Efectivo" });
  });
  it("credito → CREDIT_PAYMENT_LABEL", () => {
    expect(repairedPaymentFields([{ id: CREDIT.id }], context)).toEqual({ paymentMode: "credito", paymentMethod: CREDIT_PAYMENT_LABEL });
  });
  it("unknown mode keeps the label lookup; unreadable payments → null and ''", () => {
    expect(repairedPaymentFields([{ id: CASH.id }], { ...context, paymentTypes: null })).toEqual({ paymentMode: null, paymentMethod: "Efectivo" });
    expect(repairedPaymentFields(null, context)).toEqual({ paymentMode: null, paymentMethod: "" });
  });
});

describe("resolveInvoicePayment — plan §3.1 (P4/A2 T5)", () => {
  const form = (id: number, due_date: boolean | undefined, active = true) => ({ id, name: `F${id}`, type: "Cartera", active, due_date });
  const types = [form(CASH.id, false), form(CREDIT.id, true)];
  const payments = [{ provetMethod: "Efectivo", siigoPaymentTypeId: CASH.id }];
  const DATE = "2026-11-11";

  it("contado (o ausente): la forma del método de Provet, sin vencimiento", () => {
    for (const invoicePaymentMode of [undefined, "contado" as const]) {
      expect(resolveInvoicePayment("Efectivo", { payments, invoicePaymentMode, creditPaymentTypeId: CREDIT.id }, types, DATE))
        .toEqual({ ok: true, id: CASH.id });
    }
  });

  it("contado: H-6 lanza si la forma mapeada maneja vencimiento", () => {
    const h6 = [{ provetMethod: "Efectivo", siigoPaymentTypeId: CREDIT.id }];
    expect(() => resolveInvoicePayment("Efectivo", { payments: h6 }, types, DATE)).toThrow(PaymentTypeRequiresDueDateError);
  });

  it("contado: método sin mapear lanza UnmappedPaymentMethodError", () => {
    expect(() => resolveInvoicePayment("Bitcoin", { payments }, types, DATE)).toThrow(UnmappedPaymentMethodError);
  });

  it("crédito: la forma configurada con dueDate = date; el método de Provet no se consulta", () => {
    const mapping = { payments: [], invoicePaymentMode: "credito" as const, creditPaymentTypeId: CREDIT.id };
    expect(resolveInvoicePayment("Bitcoin", mapping, types, DATE)).toEqual({ ok: true, id: CREDIT.id, dueDate: DATE });
    expect(resolveInvoicePayment("Bitcoin", mapping, [], DATE)).toEqual({ ok: true, id: CREDIT.id, dueDate: DATE });
  });

  it("crédito: sin ID, o con la forma del catálogo vieja (sin vencimiento, sin bandera o inactiva) ⇒ ok: false", () => {
    const credit = (creditPaymentTypeId: number | null | undefined) => ({ payments, invoicePaymentMode: "credito" as const, creditPaymentTypeId });
    expect(resolveInvoicePayment("Efectivo", credit(null), types, DATE)).toEqual({ ok: false, reason: "missing" });
    expect(resolveInvoicePayment("Efectivo", credit(undefined), types, DATE)).toEqual({ ok: false, reason: "missing" });
    for (const stale of [form(CREDIT.id, false), form(CREDIT.id, undefined), form(CREDIT.id, true, false)]) {
      expect(resolveInvoicePayment("Efectivo", credit(CREDIT.id), [stale], DATE)).toEqual({ ok: false, reason: "stale" });
    }
    // Loaded catalog without the configured form (deleted in Siigo) ⇒ stale, not a blind send.
    expect(resolveInvoicePayment("Efectivo", credit(CREDIT.id), [form(CASH.id, false)], DATE)).toEqual({ ok: false, reason: "stale" });
  });
});

describe("paymentModeLabel — la columna «Pago» del Historial", () => {
  it("dice cómo se emitió: a crédito o de contado", async () => {
    const { paymentModeLabel } = await import("@/mappers/paymentMode");
    expect(paymentModeLabel("credito")).toEqual({ text: "A crédito", known: true });
    expect(paymentModeLabel("contado")).toEqual({ text: "De contado", known: true });
  });
  it("sin modo guardado no inventa uno: «Sin confirmar»", async () => {
    const { paymentModeLabel } = await import("@/mappers/paymentMode");
    expect(paymentModeLabel(undefined)).toEqual({ text: "Sin confirmar", known: false });
    expect(paymentModeLabel(null)).toEqual({ text: "Sin confirmar", known: false });
  });
});
