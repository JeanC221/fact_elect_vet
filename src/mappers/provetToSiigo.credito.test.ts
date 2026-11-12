import { describe, it, expect, vi, afterEach } from "vitest";
import { provetToSiigoInvoice, MissingEmissionSettingError } from "./provetToSiigo";
import type { CatalogMapping } from "@/mappers/catalogMapping";
import { siigoInvoicePayloadSchema, type SiigoProduct, type SiigoPaymentType } from "@/schemas/siigo";
import { mockConsultations, mockClients, mockPatients } from "@/mocks/provet";
import { mockSiigoProducts } from "@/mocks/siigo";

const products: SiigoProduct[] = [
  ...mockSiigoProducts,
  { id: "PROD-LAB", code: "LAB-HEM-01", name: "Hemograma Completo" },
  { id: "PROD-CUN", code: "SERV-CUN-01", name: "Corte de Uñas" },
];

const baseMapping: CatalogMapping = {
  items: [
    { provetCode: "SERV-CG-01", siigoProductId: "PROD-001" },
    { provetCode: "LAB-HEM-01", siigoProductId: "PROD-LAB" },
    { provetCode: "VAC-OCT-01", siigoProductId: "PROD-002" },
    { provetCode: "MED-DES-05", siigoProductId: "PROD-003" },
    { provetCode: "SERV-CUN-01", siigoProductId: "PROD-CUN" },
  ],
  payments: [
    { provetMethod: "Tarjeta Crédito", siigoPaymentTypeId: 5636 },
    { provetMethod: "Efectivo", siigoPaymentTypeId: 10948 },
    { provetMethod: "Transferencia", siigoPaymentTypeId: 8466 },
  ],
  version: 1,
  updatedAt: "2026-08-26T00:00:00.000Z",
  documentTypeId: 2372,
  creditNoteDocumentTypeId: 2379,
  sellerId: 62,
};

// Crédito de la cuenta: su id sale de Ajustes (catálogo de Siigo), no del código.
const CREDIT_TYPE_ID = 7001;
const siigoPaymentTypes: SiigoPaymentType[] = [
  { id: CREDIT_TYPE_ID, name: "Crédito", type: "Credit", active: true, due_date: true },
  { id: 5636, name: "Tarjeta Crédito", type: "Card", active: true, due_date: false },
];

const build = (mapping: CatalogMapping) =>
  provetToSiigoInvoice(mockConsultations[0], mockClients[0], mockPatients[0], {
    mapping,
    siigoProducts: products,
    mode: "sandbox",
    documentTypeId: 2372,
    sellerId: 62,
    siigoPaymentTypes,
  });

const creditMapping = (extra: Partial<CatalogMapping> = {}): CatalogMapping => ({
  ...baseMapping,
  invoicePaymentMode: "credito",
  creditPaymentTypeId: CREDIT_TYPE_ID,
  ...extra,
});

afterEach(() => {
  vi.useRealTimers();
});

describe("modo de pago de la factura — contado (por defecto)", () => {
  it("sin el campo nuevo, la forma de pago sale del método de Provet y no lleva due_date", () => {
    const result = build(baseMapping);
    expect(result.payments).toEqual([{ id: 5636, value: expect.any(Number) }]);
    expect(result.payments[0]).not.toHaveProperty("due_date");
  });

  it("modo explícito contado se comporta igual que el por defecto", () => {
    const result = build({ ...baseMapping, invoicePaymentMode: "contado" });
    expect(result.payments[0]).toEqual({ id: 5636, value: expect.any(Number) });
  });
});

describe("modo de pago de la factura — crédito con abono posterior", () => {
  it("usa la forma de crédito configurada, ignorando el método de Provet", () => {
    const result = build(creditMapping());
    expect(result.payments[0].id).toBe(CREDIT_TYPE_ID);
  });

  it("manda due_date = hoy en Bogotá (la fecha de la factura), no la fecha UTC", () => {
    // 2026-11-12 02:30 UTC = 2026-11-11 21:30 en Bogotá.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-12T02:30:00Z"));
    const result = build(creditMapping());
    expect(result.date).toBe("2026-11-11");
    expect(result.payments[0].due_date).toBe("2026-11-11");
  });

  it("el payload resultante pasa el esquema oficial de Siigo", () => {
    const result = build(creditMapping());
    expect(() => siigoInvoicePayloadSchema.parse(result)).not.toThrow();
  });

  it("sin creditPaymentTypeId configurado, falla en lugar de adivinar la forma", () => {
    expect(() => build(creditMapping({ creditPaymentTypeId: null }))).toThrow(MissingEmissionSettingError);
    expect(() => build(creditMapping({ creditPaymentTypeId: undefined }))).toThrow(MissingEmissionSettingError);
  });
});
