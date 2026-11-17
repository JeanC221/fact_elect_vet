import { describe, expect, it } from "vitest";
import {
  RECEIPTS_EMPTY_BODY,
  RECEIPTS_EMPTY_TITLE,
  formatReceiptIssued,
  isReceiptPending,
  receiptsFilterLabel,
  receiptPaymentMethod,
  receiptsFilterVisible,
  receiptsSummary,
} from "@/mappers/receiptsPending";

const base = { paymentMode: "credito", documentKind: "invoice", status: "Accepted", receiptConfirmedAt: undefined } as const;

describe("isReceiptPending (Plan O · O9)", () => {
  it("crédito, factura, Accepted/Draft y sin recibo marcado ⇒ pendiente", () => {
    expect(isReceiptPending(base)).toBe(true);
    expect(isReceiptPending({ ...base, status: "Draft" })).toBe(true);
    expect(isReceiptPending({ ...base, documentKind: undefined })).toBe(true);
  });
  it.each([
    ["contado", { paymentMode: "contado" as const }],
    ["modo desconocido", { paymentMode: undefined }],
    ["recibo ya marcado", { receiptConfirmedAt: new Date("2026-11-17T15:00:00Z") }],
    ["anulada", { status: "Annulled" as const }],
    ["rechazada", { status: "Rejected" as const }],
    ["nota crédito", { documentKind: "credit_note" as const }],
    ["nota crédito parcial", { documentKind: "partial_credit_note" as const }],
  ])("%s ⇒ no pendiente", (_n, over) => {
    expect(isReceiptPending({ ...base, ...over })).toBe(false);
  });
});

describe("filtro «Recibos por hacer»", () => {
  it("etiqueta con la cuenta", () => {
    expect(receiptsFilterLabel(3)).toBe("Recibos por hacer (3)");
    expect(receiptsFilterLabel(0)).toBe("Recibos por hacer (0)");
  });
  it("desaparece con 0 salvo que esté seleccionado", () => {
    expect(receiptsFilterVisible(0, false)).toBe(false);
    expect(receiptsFilterVisible(0, true)).toBe(true);
    expect(receiptsFilterVisible(1, false)).toBe(true);
  });
  it("suma pendiente, en plural y singular", () => {
    expect(receiptsSummary(3, 537500)).toBe("$537.500 por abonar en 3 facturas. Hágalos en Siigo Nube y marque cada uno.");
    expect(receiptsSummary(1, 142500)).toBe("$142.500 por abonar en 1 factura. Hágalo en Siigo Nube y márquelo.");
  });
  it("forma de pago real: vacía o el relleno «Pendiente» no cuentan", () => {
    expect(receiptPaymentMethod({ paymentMethod: "Tarjeta débito" })).toBe("Tarjeta débito");
    expect(receiptPaymentMethod({ paymentMethod: "  Efectivo " })).toBe("Efectivo");
    expect(receiptPaymentMethod({ paymentMethod: "" })).toBeUndefined();
    expect(receiptPaymentMethod({ paymentMethod: "Pendiente" })).toBeUndefined();
  });
  it("vacío: textos de R-04", () => {
    expect(RECEIPTS_EMPTY_TITLE).toBe("No hay recibos por hacer");
    expect(RECEIPTS_EMPTY_BODY).toBe("Todas las facturas a crédito ya tienen su recibo de abono.");
  });
  it("fecha de emisión en hora de Colombia (UTC-5)", () => {
    expect(formatReceiptIssued(new Date("2026-11-17T15:42:00Z"))).toBe("17/11/26 10:42");
  });
});
