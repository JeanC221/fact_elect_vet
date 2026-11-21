import { describe, expect, it } from "vitest";
import { assertCounterSaleDocument, assertEmissionDocument, EmissionDocumentMismatchError, emissionSubject, heldNoun } from "@/mappers/emissionDocument";
import { parseDocumentKey } from "@/mappers/documentKey";

/**
 * Plan V · V2.3 (D-3) — the server never trusts the row's key: the Provet invoice it just re-read for the
 * consultation must be the one the request names, by id AND by number. Otherwise nothing is held or sent.
 */
const KEY = parseDocumentKey("11260000991");
const fresh = (over: Partial<{ id: string; url: string | null; invoice_number: string | null; consultation: string | null }> = {}) => ({
  id: "18", url: "https://provet.test/invoice/18/", invoice_number: "11260000991", consultation: "https://provet.test/consultation/9911/", ...over,
});
const request = { documentKey: KEY, invoiceId: "18", consultationId: "9911" };

describe("assertEmissionDocument (V2.3, D-3)", () => {
  it("same invoice id, number and consultation → passes and returns the key", () => {
    expect(assertEmissionDocument(fresh(), request)).toBe(KEY);
  });

  it("reads the id from the url first, like `invoiceIdOf`", () => {
    expect(assertEmissionDocument(fresh({ id: "999", url: "https://provet.test/invoice/18/" }), request)).toBe(KEY);
  });

  it("falls back to `id` when the url is null", () => {
    expect(assertEmissionDocument(fresh({ url: null }), request)).toBe(KEY);
  });

  it("another invoice of the consultation (re-billed, another tab) → refused, both ids named", () => {
    const err = (() => { try { assertEmissionDocument(fresh({ id: "19", url: null }), request); } catch (e) { return e; } })();
    expect(err).toBeInstanceOf(EmissionDocumentMismatchError);
    expect((err as Error).message).toContain("11260000991");
    expect((err as Error).message).toMatch(/recargue/i);
    expect((err as Error).message).toContain("No se envió nada a Siigo");
  });

  it("same invoice, different number → refused (the key the claim would take is not Provet's)", () => {
    expect(() => assertEmissionDocument(fresh({ invoice_number: "11260000992" }), request)).toThrow(EmissionDocumentMismatchError);
  });

  it.each([
    ["no number", null],
    ["a blank number", ""],
    ["the number with spaces", " 11260000991 "],
  ])("Provet invoice with %s → refused, never trimmed or defaulted", (_l, invoice_number) => {
    expect(() => assertEmissionDocument(fresh({ invoice_number }), request)).toThrow(EmissionDocumentMismatchError);
  });

  it("an invoice of another consultation → refused (the fetcher's client-side filter is not trusted alone)", () => {
    expect(() => assertEmissionDocument(fresh({ consultation: "https://provet.test/consultation/1/" }), request)).toThrow(EmissionDocumentMismatchError);
  });

  it("a counter sale (no consultation) → refused until V1.5", () => {
    expect(() => assertEmissionDocument(fresh({ consultation: null }), request)).toThrow(EmissionDocumentMismatchError);
  });

  it("carries the code the route answers with", () => {
    try { assertEmissionDocument(fresh({ invoice_number: "11260000992" }), request); } catch (e) {
      expect((e as EmissionDocumentMismatchError).code).toBe("provet_document_mismatch");
    }
  });
});

/**
 * Plan V · V1.5 (D-3) — a counter sale has no consultation: the server re-reads `GET /invoice/{id}/` and the
 * record must be that invoice, by id AND number, AND be a counter sale (`countersale: true`, not a credit note,
 * `consultation: null`). A consultation's invoice sent as a sale (`consultationId: null`) is refused here.
 */
describe("assertCounterSaleDocument (V1.5, D-3)", () => {
  const sale = (over: Partial<{ id: string; url: string | null; invoice_number: string | null; consultation: string | null; countersale: boolean; credit_note: boolean }> = {}) => ({
    id: "18", url: "https://provet.test/invoice/18/", invoice_number: "11260000991", consultation: null, countersale: true, credit_note: false, ...over,
  });
  const saleRequest = { documentKey: KEY, invoiceId: "18" };

  it("same id and number, a counter sale → passes and returns the key", () => {
    expect(assertCounterSaleDocument(sale(), saleRequest)).toBe(KEY);
  });

  it.each([
    ["another invoice id", { id: "19", url: null }],
    ["another number", { invoice_number: "11260000992" }],
    ["no number", { invoice_number: null }],
    ["a consultation's invoice (countersale false)", { countersale: false }],
    ["a sale linked to a consultation", { consultation: "https://provet.test/consultation/9911/" }],
    ["a credit note", { credit_note: true }],
  ])("%s → refused (409 provet_document_mismatch), the message names the sale", (_l, over) => {
    const err = (() => { try { assertCounterSaleDocument(sale(over), saleRequest); } catch (e) { return e; } })();
    expect(err).toBeInstanceOf(EmissionDocumentMismatchError);
    expect((err as EmissionDocumentMismatchError).code).toBe("provet_document_mismatch");
    expect((err as Error).message).toContain("venta de mostrador");
    expect((err as Error).message).not.toContain("consulta");
    expect((err as Error).message).toContain("No se envió nada a Siigo");
  });

  it("the consultation path keeps its text byte for byte", () => {
    const err = (() => { try { assertEmissionDocument(fresh({ invoice_number: "11260000992" }), request); } catch (e) { return e; } })();
    expect((err as Error).message).toBe(
      "La factura 11260000991 de Provet ya no es la que la cola tenía para esta consulta (cambió el número " +
        "o la factura en Provet). Cierre el panel y recargue la cola antes de facturar. " +
        "No se envió nada a Siigo y la factura no quedó bloqueada.",
    );
  });
});

describe("emissionSubject / heldNoun (V1.5)", () => {
  it("names a consultation by its id and a sale by its number; the tail follows", () => {
    expect(emissionSubject("11260000991", "9911")).toBe("la consulta #9911");
    expect(emissionSubject("11260000991", null)).toBe("la venta de mostrador 11260000991");
    expect(heldNoun(emissionSubject("11260000991", "9911"))).toBe("consulta");
    expect(heldNoun(emissionSubject("11260000991", null))).toBe("factura");
  });
});
