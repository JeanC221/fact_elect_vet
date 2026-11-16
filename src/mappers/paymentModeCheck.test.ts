import { describe, expect, it } from "vitest";
import { siigoInvoicePayloadSchema } from "@/schemas/siigo";
import { MissingEmissionSettingError } from "@/mappers/provetToSiigo";
import {
  checkPayloadPaymentMode,
  parsePaymentModeSetting,
  PAYMENT_MODE_CHANGED_MESSAGE,
  type PaymentModeSetting,
} from "./paymentModeCheck";

/** Invented ids (plan §2.1): never a real Siigo id in tests. */
const CASH_ID = 7010;
const CREDIT_ID = 7001;
const DATE = "2026-11-16";

const contado: PaymentModeSetting = { mode: "contado", creditPaymentTypeId: null };
const credito: PaymentModeSetting = { mode: "credito", creditPaymentTypeId: CREDIT_ID };
const payload = (payments: { id: number; value: number; due_date?: string }[], date = DATE) => ({ date, payments });

describe("parsePaymentModeSetting — plan §3.3, the columns as read before the claim", () => {
  it("no catalog_mapping row → contado (absent = contado, plan §2.1)", () => {
    expect(parsePaymentModeSetting(undefined)).toEqual({ ok: true, setting: contado });
  });

  it("contado → contado; credit_payment_type_id is not read (only used in credito)", () => {
    expect(parsePaymentModeSetting({ invoice_payment_mode: "contado", credit_payment_type_id: null })).toEqual({ ok: true, setting: contado });
    expect(parsePaymentModeSetting({ invoice_payment_mode: "contado", credit_payment_type_id: "basura" })).toEqual({ ok: true, setting: contado });
  });

  it("credito with an id → credito and that id; with NULL → credito and null (the check answers missing_emission_setting)", () => {
    expect(parsePaymentModeSetting({ invoice_payment_mode: "credito", credit_payment_type_id: CREDIT_ID })).toEqual({ ok: true, setting: credito });
    expect(parsePaymentModeSetting({ invoice_payment_mode: "credito", credit_payment_type_id: null })).toEqual({
      ok: true,
      setting: { mode: "credito", creditPaymentTypeId: null },
    });
  });

  it.each([
    ["mode outside the enum", { invoice_payment_mode: "financiado", credit_payment_type_id: null }, "invoice_payment_mode"],
    ["mode NULL", { invoice_payment_mode: null, credit_payment_type_id: null }, "invoice_payment_mode"],
    ["mode column absent", { credit_payment_type_id: null }, "invoice_payment_mode"],
    ["credito with id 0", { invoice_payment_mode: "credito", credit_payment_type_id: 0 }, "credit_payment_type_id"],
    ["credito with a string id", { invoice_payment_mode: "credito", credit_payment_type_id: "7001" }, "credit_payment_type_id"],
    ["credito with the id column absent", { invoice_payment_mode: "credito" }, "credit_payment_type_id"],
  ])("%s → not ok (503, never «assume contado»)", (_label, row, invalid) => {
    expect(parsePaymentModeSetting(row as never)).toEqual({ ok: false, invalid });
  });
});

describe("checkPayloadPaymentMode — plan §3.3, the 4 rows", () => {
  describe("row 1: contado — no payment with due_date", () => {
    it("the contado payment (no due_date key) → ok, mode contado; its id is NOT compared with mapping.payments", () => {
      expect(checkPayloadPaymentMode(payload([{ id: CASH_ID, value: 80000 }]), contado)).toEqual({ ok: true, mode: "contado" });
      expect(checkPayloadPaymentMode(payload([{ id: 9999, value: 80000 }]), contado)).toEqual({ ok: true, mode: "contado" });
    });

    it("a payment with due_date (a credit payload from a PC with the old mapping) → payment_mode_changed", () => {
      expect(checkPayloadPaymentMode(payload([{ id: CREDIT_ID, value: 80000, due_date: DATE }]), contado)).toEqual({
        ok: false,
        code: "payment_mode_changed",
        message: PAYMENT_MODE_CHANGED_MESSAGE,
      });
    });
  });

  describe("row 2: credito — exactly 1 payment, id = credit_payment_type_id, due_date = payload.date", () => {
    it("the credit payment → ok, mode credito", () => {
      expect(checkPayloadPaymentMode(payload([{ id: CREDIT_ID, value: 80000, due_date: DATE }]), credito)).toEqual({ ok: true, mode: "credito" });
    });

    it.each([
      ["a contado payload (no due_date) from a PC with the old mapping", [{ id: CASH_ID, value: 80000 }], DATE],
      ["the credit id without due_date", [{ id: CREDIT_ID, value: 80000 }], DATE],
      ["another form with due_date", [{ id: 7002, value: 80000, due_date: DATE }], DATE],
      ["due_date other than the invoice date", [{ id: CREDIT_ID, value: 80000, due_date: "2026-11-17" }], DATE],
      ["two payments, the first the credit one", [{ id: CREDIT_ID, value: 40000, due_date: DATE }, { id: CASH_ID, value: 40000 }], DATE],
      ["no payments", [], DATE],
    ])("%s → payment_mode_changed", (_label, payments, date) => {
      expect(checkPayloadPaymentMode(payload(payments, date), credito)).toMatchObject({ ok: false, code: "payment_mode_changed" });
    });

    it("compares due_date with payload.date, not with the server's today (no false block at midnight)", () => {
      expect(checkPayloadPaymentMode(payload([{ id: CREDIT_ID, value: 1, due_date: "2020-01-01" }], "2020-01-01"), credito)).toEqual({ ok: true, mode: "credito" });
    });
  });

  it("row 3: credito with credit_payment_type_id NULL → missing_emission_setting, whatever the payload", () => {
    const setting: PaymentModeSetting = { mode: "credito", creditPaymentTypeId: null };
    for (const payments of [[{ id: CREDIT_ID, value: 1, due_date: DATE }], [{ id: CASH_ID, value: 1 }]]) {
      expect(checkPayloadPaymentMode(payload(payments), setting)).toEqual({
        ok: false,
        code: "missing_emission_setting",
        message: new MissingEmissionSettingError("creditPaymentTypeId").message,
      });
    }
  });

  it("row 4 (unreadable) is parsePaymentModeSetting's not-ok, above", () => {
    expect(parsePaymentModeSetting({ invoice_payment_mode: 1, credit_payment_type_id: null } as never).ok).toBe(false);
  });

  it("the plan's Spanish text, and it says nothing was sent", () => {
    expect(PAYMENT_MODE_CHANGED_MESSAGE).toBe(
      "La forma de pago de la factura cambió en Ajustes. Recargue la página y vuelva a emitir. No se envió nada.",
    );
  });

  it("accepts the schema's own payload type (what the route passes)", () => {
    const parsed = siigoInvoicePayloadSchema.shape.payments.parse([{ id: CREDIT_ID, value: 80000, due_date: DATE }]);
    expect(checkPayloadPaymentMode({ date: DATE, payments: parsed }, credito)).toEqual({ ok: true, mode: "credito" });
  });
});
