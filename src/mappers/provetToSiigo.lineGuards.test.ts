import { describe, it, expect } from "vitest";
import { provetToSiigoInvoice, MissingGiftTaxBaseError } from "./provetToSiigo";
import { NegativeLineError } from "./siigoLineErrors";
import { translateSiigoError } from "@/services/errorTranslator";
import { siigoInvoicePayloadSchema } from "@/schemas/siigo";
import { mockConsultations, mockClients, mockPatients } from "@/mocks/provet";

/**
 * Production 2026-11-27 → 2026-12-14: four `invalid_payload` 400s from the
 * route's Zod parse, two of them on the visit set aside on 2026-12-14:
 *  - `payload.items.0.tax_base: Too small: expected number to be >0` — a gift
 *    line whose mapped Siigo product's list price is 0, so `resolveGiftTaxBase`
 *    returned 0 and the browser POSTed it;
 *  - `payload.items.0.taxed_price: Too small: expected number to be >0` — a
 *    negative Provet row (kept on purpose since C-2) sent as `taxed_price`.
 * Both were already refused by the route's schema; these tests pin that the
 * mapper now refuses them BY NAME, in the browser, before anything is sent,
 * with a Spanish message the staff can act on. No new document is blocked.
 */
const mapping = {
  items: [
    { provetCode: "VAC-FREE-01", siigoProductId: "PROD-GIFT" },
    { provetCode: "SERV-CG-01", siigoProductId: "PROD-001" },
    { provetCode: "DESC-01", siigoProductId: "PROD-DESC" },
  ],
  payments: [{ provetMethod: "Tarjeta Crédito", siigoPaymentTypeId: 5636 }],
  version: 1, updatedAt: "2026-08-26T00:00:00.000Z",
  documentTypeId: 2372, creditNoteDocumentTypeId: 2379, sellerId: 62,
};
const priced = (value: number) => [{ currency_code: "COP", price_list: [{ position: 1, value }] }];
const options = (giftPrices: unknown) => ({
  mapping,
  siigoProducts: [
    { id: "PROD-GIFT", code: "VAC-FREE-01", name: "PureVax DH2PP Vaccine", prices: giftPrices },
    { id: "PROD-001", code: "SERV-CG-01", name: "Consulta General" },
    { id: "PROD-DESC", code: "DESC-01", name: "Descuento" },
  ] as never,
  mode: "sandbox" as const,
  documentTypeId: 2372,
  sellerId: 62,
});
const line = (name: string, code: string, unit_price: number) => ({ name, code, quantity: 1, unit_price, tax_rate: 0, discount: 0 });
const consultation = (...items: ReturnType<typeof line>[]) => ({ ...mockConsultations[0], items });
const build = (items: ReturnType<typeof line>[], giftPrices: unknown = priced(45000)) =>
  provetToSiigoInvoice(consultation(...items), mockClients[0], mockPatients[0], options(giftPrices));

describe("gift line whose mapped product's list price is 0", () => {
  it("is what the route's schema refused in production (tax_base 0)", () => {
    const payload = { ...build([line("PureVax DH2PP Vaccine", "VAC-FREE-01", 0)]), items: [{ code: "VAC-FREE-01", description: "x", quantity: 1, price: 0, tax_base: 0, taxpayer: "Company" }] };
    expect(siigoInvoicePayloadSchema.safeParse(payload).success).toBe(false);
  });

  it("throws MissingGiftTaxBaseError (zero_price) naming the line, instead of building tax_base: 0", () => {
    let caught: unknown;
    try {
      build([line("PureVax DH2PP Vaccine", "VAC-FREE-01", 0)], priced(0));
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(MissingGiftTaxBaseError);
    expect((caught as MissingGiftTaxBaseError).reason).toBe("zero_price");
    expect((caught as Error).message).toContain("PureVax DH2PP Vaccine");
    expect((caught as Error).message).toContain("precio de lista en $0");
  });

  it("also refuses a negative list price", () => {
    expect(() => build([line("PureVax DH2PP Vaccine", "VAC-FREE-01", 0)], priced(-1))).toThrow(MissingGiftTaxBaseError);
  });

  it("a positive list price still builds the gift line (H-18 unchanged)", () => {
    const result = build([line("PureVax DH2PP Vaccine", "VAC-FREE-01", 0)], priced(45000));
    expect(result.items[0].tax_base).toBe(45000);
  });
});

describe("negative Provet line (NegativeLineError)", () => {
  it("throws by name instead of sending a negative taxed_price", () => {
    let caught: unknown;
    try {
      build([line("Consulta General", "SERV-CG-01", 80000), line("Descuento cliente frecuente", "DESC-01", -10000)]);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(NegativeLineError);
    expect((caught as NegativeLineError).itemName).toBe("Descuento cliente frecuente");
    expect((caught as Error).message).toContain("importe negativo");
    expect((caught as Error).message).toContain("No se envió nada");
  });

  it("only positive lines still build as before", () => {
    const result = build([line("Consulta General", "SERV-CG-01", 80000)]);
    expect(result.items[0].taxed_price).toBe(80000);
    expect(siigoInvoicePayloadSchema.safeParse(result).success).toBe(true);
  });
});

describe("translateSiigoError keeps the mapper's own message (never the generic «verifique los datos»)", () => {
  it.each([
    [new MissingGiftTaxBaseError("PureVax", "zero_price"), "gift_tax_base_missing"],
    [new NegativeLineError("Descuento"), "negative_line"],
  ])("%s → %s", (error, code) => {
    const translated = translateSiigoError(error);
    expect(translated.code).toBe(code);
    expect(translated.message).toBe(error.message);
    expect(translated.retryable).toBe(false);
  });
});
