import { describe, expect, it } from "vitest";
import {
  buildPaymentMappingRows, parsePaymentTypesCache, reconcileKeepingPayments, type CatalogMapping,
} from "@/mappers/catalogMapping";

const saved: CatalogMapping = {
  items: [], payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 4321 }],
  version: 3, updatedAt: "2026-10-13T00:00:00.000Z",
  documentTypeId: null, creditNoteDocumentTypeId: null, sellerId: null,
};

describe("parsePaymentTypesCache (13.3)", () => {
  it("devuelve [] sin caché, con JSON corrupto o con forma inválida", () => {
    expect(parsePaymentTypesCache(null)).toEqual([]);
    expect(parsePaymentTypesCache("{no es json")).toEqual([]);
    expect(parsePaymentTypesCache('{"id":1}')).toEqual([]);
    expect(parsePaymentTypesCache('[{"id":"x","name":"A","type":"Cartera"}]')).toEqual([]);
  });
  it("devuelve el catálogo cuando valida", () => {
    const raw = JSON.stringify([{ id: 7, name: "Efectivo", type: "Cartera", active: true }]);
    expect(parsePaymentTypesCache(raw)).toEqual([{ id: 7, name: "Efectivo", type: "Cartera", active: true }]);
  });
  it("sin catálogo, las filas de pago quedan sin mapear (ningún id inventado)", () => {
    const rows = buildPaymentMappingRows(["Efectivo"], parsePaymentTypesCache(null), []);
    expect(rows).toEqual([expect.objectContaining({ provetMethod: "Efectivo", siigoPaymentTypeId: null, mapped: false })]);
  });
});

describe("reconcileKeepingPayments (13.3)", () => {
  it("sin catálogo de pagos conserva los `payments` guardados", () => {
    expect(reconcileKeepingPayments(saved, [], [], ["Efectivo"], []).payments).toEqual(saved.payments);
  });
  it("con catálogo reconcilia como siempre (id ausente del catálogo ⇒ null)", () => {
    const r = reconcileKeepingPayments(saved, [], [], ["Efectivo"], [{ id: 7, name: "X", type: "Cartera", active: true }]);
    expect(r.payments).toEqual([{ provetMethod: "Efectivo", siigoPaymentTypeId: null }]);
  });
});
