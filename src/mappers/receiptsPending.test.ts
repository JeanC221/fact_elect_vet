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

describe("receiptChip — el estado del recibo junto a «Aceptada»", () => {
  const base = { paymentMode: "credito" as const, documentKind: "invoice" as const, status: "Accepted" as const, paymentMethod: "Transferencia", total: 342500, invoiceNumber: "FV-3-21049", invoiceId: "uuid" };
  it("pendiente: ámbar, y el detalle (número, total, forma de pago) en el título", async () => {
    const { receiptChip } = await import("@/mappers/receiptsPending");
    expect(receiptChip(base)).toEqual({ tone: "warn", text: "Recibo pendiente", title: "Recibo de abono pendiente · FV-3-21049 · $342.500 en transferencia" });
  });
  it("hecho: azul con la fecha de Colombia", async () => {
    const { receiptChip } = await import("@/mappers/receiptsPending");
    const c = receiptChip({ ...base, receiptConfirmedAt: new Date("2026-11-20T03:00:00Z") });
    expect(c).toMatchObject({ tone: "info", text: "Recibo hecho · 19/11/26" }); // 03:00Z = 22:00 del 19 en Bogotá
  });
  it("solo facturas a crédito aceptadas o en espera", async () => {
    const { receiptChip } = await import("@/mappers/receiptsPending");
    expect(receiptChip({ ...base, status: "Draft" })?.text).toBe("Recibo pendiente");
    for (const x of [{ paymentMode: "contado" as const }, { paymentMode: undefined }, { documentKind: "credit_note" as const }, { documentKind: "partial_credit_note" as const }, { status: "Annulled" as const }, { status: "Rejected" as const }]) {
      expect(receiptChip({ ...base, ...x })).toBeNull();
    }
  });
});
