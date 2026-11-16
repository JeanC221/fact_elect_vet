import { describe, expect, it } from "vitest";
import { describeCreditReceiptConfirm, receiptConfirmOutcome } from "./creditReceipt";

const AT = new Date("2026-11-16T20:00:00.000Z");

describe("receiptConfirmOutcome (P4/A2 «Recibo hecho»)", () => {
  it("sin fila ⇒ 404", () => {
    expect(receiptConfirmOutcome(undefined)).toMatchObject({ status: 404, body: { error: { code: "invoice_not_found" } } });
  });

  it("factura de contado, modo desconocido o nota crédito ⇒ 409 not_credit_invoice (nada se marca)", () => {
    for (const mode of ["contado", null]) {
      expect(receiptConfirmOutcome({ payment_mode: mode, before: null, after: null })).toMatchObject({
        status: 409,
        body: { error: { code: "not_credit_invoice" } },
      });
    }
  });

  it("crédito sin marcar ⇒ 200 con la fecha nueva", () => {
    expect(receiptConfirmOutcome({ payment_mode: "credito", before: null, after: AT })).toEqual({
      status: 200,
      body: { receiptConfirmedAt: AT.toISOString(), alreadyConfirmed: false },
    });
  });

  it("crédito ya marcado ⇒ 200 idempotente con la fecha ORIGINAL (no la pisa)", () => {
    expect(receiptConfirmOutcome({ payment_mode: "credito", before: AT, after: null })).toEqual({
      status: 200,
      body: { receiptConfirmedAt: AT.toISOString(), alreadyConfirmed: true },
    });
  });

  it("crédito sin marcar y sin fecha nueva (imposible) ⇒ falla en voz alta, no 200", () => {
    expect(() => receiptConfirmOutcome({ payment_mode: "credito", before: null, after: null })).toThrow();
  });
});

describe("describeCreditReceiptConfirm (auditoría)", () => {
  it("200 ⇒ ok con el id del documento", () => {
    expect(describeCreditReceiptConfirm({ request: undefined, status: 200, response: { receiptConfirmedAt: AT.toISOString(), alreadyConfirmed: false, invoiceId: "FV-1" } }))
      .toMatchObject({ event: "invoice.receipt_confirmed", outcome: "ok", code: "confirmed", document_id: "FV-1" });
  });
  it("200 repetido ⇒ ok con código already_confirmed", () => {
    expect(describeCreditReceiptConfirm({ request: undefined, status: 200, response: { alreadyConfirmed: true, invoiceId: "FV-1" } }))
      .toMatchObject({ outcome: "ok", code: "already_confirmed" });
  });
  it("409 ⇒ blocked; 503 ⇒ failed; excepción ⇒ uncertain", () => {
    expect(describeCreditReceiptConfirm({ request: undefined, status: 409, response: { error: { code: "not_credit_invoice" } } })).toMatchObject({ outcome: "blocked", code: "not_credit_invoice" });
    expect(describeCreditReceiptConfirm({ request: undefined, status: 503, response: { error: { code: "history_unavailable" } } })).toMatchObject({ outcome: "failed" });
    expect(describeCreditReceiptConfirm({ request: undefined, status: null, response: undefined })).toMatchObject({ outcome: "uncertain" });
  });
});
