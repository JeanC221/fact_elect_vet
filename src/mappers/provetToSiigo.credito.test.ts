import { describe, it, expect, vi, afterEach } from "vitest";
import { provetToSiigoInvoice, MissingEmissionSettingError, PaymentTypeRequiresDueDateError } from "./provetToSiigo";
import { UnmappedPaymentMethodError, type CatalogMapping } from "@/mappers/catalogMapping";
import { siigoInvoicePayloadSchema, type SiigoProduct, type SiigoPaymentType } from "@/schemas/siigo";
import { mockConsultations, mockClients, mockPatients } from "@/mocks/provet";
import { mockSiigoProducts } from "@/mocks/siigo";

/**
 * P4/A2 T5 (`docs/PLAN_A2_FACTURA_CREDITO.md` §3.1, §7) — the credit branch of
 * the invoice mapper. Base: the reverted `c78c9d4`. The contado payload is
 * pinned byte for byte by `provetToSiigo.contado.golden.test.ts` (T1).
 */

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

/** Invented id (plan §2.1): the real one comes from Ajustes, never from code. */
const CREDIT_TYPE_ID = 7001;
const creditForm: SiigoPaymentType = { id: CREDIT_TYPE_ID, name: "Crédito", type: "Credit", active: true, due_date: true };
const cardForm: SiigoPaymentType = { id: 5636, name: "Tarjeta Crédito", type: "Card", active: true, due_date: false };
const catalog: SiigoPaymentType[] = [creditForm, cardForm];

const build = (mapping: CatalogMapping, siigoPaymentTypes: SiigoPaymentType[] = catalog, consultation = mockConsultations[0]) =>
  provetToSiigoInvoice(consultation, mockClients[0], mockPatients[0], {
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

describe("contado (o ausente) — sin cambio", () => {
  it("sin el campo, la forma sale del método de Provet y no lleva la clave due_date", () => {
    const result = build(baseMapping);
    expect(result.payments).toEqual([{ id: 5636, value: expect.any(Number) }]);
    expect(result.payments[0]).not.toHaveProperty("due_date");
  });

  it("contado explícito es idéntico al ausente", () => {
    expect(JSON.stringify(build({ ...baseMapping, invoicePaymentMode: "contado" }))).toBe(JSON.stringify(build(baseMapping)));
  });

  it("contado ignora creditPaymentTypeId aunque esté configurado", () => {
    const result = build({ ...baseMapping, invoicePaymentMode: "contado", creditPaymentTypeId: CREDIT_TYPE_ID });
    expect(result.payments).toEqual([{ id: 5636, value: expect.any(Number) }]);
  });

  it("H-6 sigue lanzando en contado cuando la forma mapeada maneja vencimiento", () => {
    const h6 = [{ ...cardForm, due_date: true }];
    expect(() => build(baseMapping, h6)).toThrow(PaymentTypeRequiresDueDateError);
    expect(() => build({ ...baseMapping, invoicePaymentMode: "contado" }, h6)).toThrow(PaymentTypeRequiresDueDateError);
  });

  it("un método de Provet sin mapear sigue bloqueando en contado", () => {
    const unmapped = { ...mockConsultations[0], payment_method: "Bitcoin" };
    expect(() => build(baseMapping, catalog, unmapped)).toThrow(UnmappedPaymentMethodError);
  });
});

describe("crédito con abono posterior", () => {
  it("usa la forma de crédito configurada, ignorando el método de Provet", () => {
    const result = build(creditMapping());
    expect(result.payments).toHaveLength(1);
    expect(result.payments[0].id).toBe(CREDIT_TYPE_ID);
  });

  it("el valor del pago es el mismo que en contado", () => {
    expect(build(creditMapping()).payments[0].value).toBe(build(baseMapping).payments[0].value);
  });

  it("due_date === date, en Bogotá y no en UTC", () => {
    // 2026-11-12 02:30 UTC = 2026-11-11 21:30 en Bogotá.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-12T02:30:00Z"));
    const result = build(creditMapping());
    expect(result.date).toBe("2026-11-11");
    expect(result.payments[0]).toEqual({ id: CREDIT_TYPE_ID, value: expect.any(Number), due_date: "2026-11-11" });
  });

  it("solo cambia payments: el resto del payload es el de contado", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-12T15:00:00Z"));
    const { payments: credit, ...restCredit } = build(creditMapping());
    const { payments: cash, ...restCash } = build(baseMapping);
    expect(JSON.stringify(restCredit)).toBe(JSON.stringify(restCash));
    expect(credit).not.toEqual(cash);
  });

  it("el payload pasa el esquema de Siigo y conserva due_date", () => {
    const result = build(creditMapping());
    expect(siigoInvoicePayloadSchema.parse(result).payments[0].due_date).toBe(result.date);
  });

  it("un método de Provet sin mapear no bloquea", () => {
    const unmapped = { ...mockConsultations[0], payment_method: "Bitcoin" };
    expect(build(creditMapping(), catalog, unmapped).payments[0].id).toBe(CREDIT_TYPE_ID);
  });

  it("H-6 no aplica: la forma de crédito con vencimiento sí se envía", () => {
    expect(() => build(creditMapping())).not.toThrow();
  });

  it("sin el catálogo cargado, sale con la forma configurada (T6 y T7 la validan)", () => {
    expect(build(creditMapping(), []).payments[0].id).toBe(CREDIT_TYPE_ID);
  });

  it("sin creditPaymentTypeId ⇒ MissingEmissionSettingError, nunca una forma adivinada", () => {
    for (const creditPaymentTypeId of [null, undefined]) {
      let caught: unknown;
      try {
        build(creditMapping({ creditPaymentTypeId }));
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(MissingEmissionSettingError);
      expect((caught as MissingEmissionSettingError).setting).toBe("creditPaymentTypeId");
      expect((caught as Error).message).toContain("la forma de pago de crédito");
    }
  });

  it("forma configurada con due_date: false en el catálogo ⇒ MissingEmissionSettingError (configuración vieja)", () => {
    expect(() => build(creditMapping(), [{ ...creditForm, due_date: false }, cardForm])).toThrow(MissingEmissionSettingError);
  });

  it("configuración vieja: el mensaje no dice «Falta configurar» (sí está configurada)", () => {
    expect(() => build(creditMapping(), [{ ...creditForm, due_date: false }, cardForm])).toThrow(/^La forma de pago de crédito configurada ya no está activa/);
  });

  it("catálogo cargado sin la forma configurada (borrada en Siigo) ⇒ MissingEmissionSettingError", () => {
    expect(() => build(creditMapping(), [cardForm])).toThrow(MissingEmissionSettingError);
  });

  it("forma configurada inactiva en el catálogo ⇒ MissingEmissionSettingError", () => {
    expect(() => build(creditMapping(), [{ ...creditForm, active: false }, cardForm])).toThrow(MissingEmissionSettingError);
  });

  it("forma configurada sin la bandera due_date en el catálogo ⇒ MissingEmissionSettingError (no se confirma el vencimiento)", () => {
    const { due_date: _omit, ...noFlag } = creditForm;
    void _omit;
    expect(() => build(creditMapping(), [noFlag as SiigoPaymentType, cardForm])).toThrow(MissingEmissionSettingError);
  });
});
