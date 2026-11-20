import { describe, expect, it } from "vitest";
import { assertEmissionDocument, EmissionDocumentMismatchError } from "@/mappers/emissionDocument";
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
