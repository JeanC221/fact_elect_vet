import { describe, expect, it } from "vitest";
import {
  EMISSION_SETTING_MISMATCH_MESSAGE,
  checkPayloadDocumentSeller,
  type SavedEmissionSettings,
} from "@/mappers/payloadSettingsGuard";
import { MissingEmissionSettingError } from "@/mappers/provetToSiigo";

/**
 * Plan PC · PC1 (`docs/PLAN_PUESTOS_CONCURRENTES.md` H-1) — the payload's
 * `document.id` and `seller` against the ones saved in `catalog_mapping`.
 * A PC with a mapping up to 60 s old must not stamp with another
 * comprobante or seller; a missing or unreadable saved value fails loudly.
 */
const payload = (documentId: unknown, seller: unknown) => ({ document: { id: documentId }, seller });
const saved = (documentTypeId: unknown, sellerId: unknown): SavedEmissionSettings => ({ documentTypeId, sellerId });

const mismatch = { ok: false, code: "emission_setting_mismatch", message: EMISSION_SETTING_MISMATCH_MESSAGE };
const missing = (setting: "documentTypeId" | "sellerId") => ({
  ok: false,
  code: "missing_emission_setting",
  message: new MissingEmissionSettingError(setting).message,
});

describe("checkPayloadDocumentSeller", () => {
  it("ok when both match the saved settings", () => {
    expect(checkPayloadDocumentSeller(payload(27, 629), saved(27, 629))).toEqual({ ok: true });
  });

  it("mismatch when only the comprobante differs", () => {
    expect(checkPayloadDocumentSeller(payload(28, 629), saved(27, 629))).toEqual(mismatch);
  });

  it("mismatch when only the seller differs", () => {
    expect(checkPayloadDocumentSeller(payload(27, 630), saved(27, 629))).toEqual(mismatch);
  });

  it("mismatch when both differ", () => {
    expect(checkPayloadDocumentSeller(payload(28, 630), saved(27, 629))).toEqual(mismatch);
  });

  it("the message says nothing was sent and the consultation is not held", () => {
    expect(EMISSION_SETTING_MISMATCH_MESSAGE).toBe(
      "El comprobante o el vendedor de Ajustes cambió. Recargue la página y vuelva a emitir. No se envió nada a Siigo y la consulta no quedó bloqueada.",
    );
  });

  it("missing when there is no saved row at all", () => {
    expect(checkPayloadDocumentSeller(payload(27, 629), null)).toEqual(missing("documentTypeId"));
  });

  it("missing when the saved comprobante is null — never «not compared»", () => {
    expect(checkPayloadDocumentSeller(payload(27, 629), saved(null, 629))).toEqual(missing("documentTypeId"));
  });

  it("missing when the saved seller is null — never «not compared»", () => {
    expect(checkPayloadDocumentSeller(payload(27, 629), saved(27, null))).toEqual(missing("sellerId"));
  });

  it("missing, not mismatch, when a saved value is null and the other differs: the setting is the fault", () => {
    expect(checkPayloadDocumentSeller(payload(27, 630), saved(null, 629))).toEqual(missing("documentTypeId"));
    expect(checkPayloadDocumentSeller(payload(28, 629), saved(27, null))).toEqual(missing("sellerId"));
    expect(checkPayloadDocumentSeller(payload(27, 629), saved(null, null))).toEqual(missing("documentTypeId"));
  });

  it.each([
    ["undefined (column absent)", undefined],
    ["a numeric string", "27"],
    ["zero", 0],
    ["a negative", -27],
    ["a fraction", 27.5],
    ["NaN", Number.NaN],
    ["an object", { id: 27 }],
  ])("missing when the saved comprobante is unreadable: %s", (_label, value) => {
    expect(checkPayloadDocumentSeller(payload(27, 629), saved(value, 629))).toEqual(missing("documentTypeId"));
  });

  it.each([
    ["undefined (column absent)", undefined],
    ["a numeric string", "629"],
    ["zero", 0],
  ])("missing when the saved seller is unreadable: %s", (_label, value) => {
    expect(checkPayloadDocumentSeller(payload(27, 629), saved(27, value))).toEqual(missing("sellerId"));
  });

  it("a string comprobante in the payload does not silently match a numeric saved one", () => {
    expect(checkPayloadDocumentSeller(payload("27", 629), saved(27, 629))).toEqual(mismatch);
  });

  it("a string seller in the payload does not silently match a numeric saved one", () => {
    expect(checkPayloadDocumentSeller(payload(27, "629"), saved(27, 629))).toEqual(mismatch);
  });

  it("an absent comprobante or seller in the payload is a mismatch, not a pass", () => {
    expect(checkPayloadDocumentSeller(payload(undefined, 629), saved(27, 629))).toEqual(mismatch);
    expect(checkPayloadDocumentSeller(payload(27, undefined), saved(27, 629))).toEqual(mismatch);
  });

  it("does not touch the payload", () => {
    const p = payload(27, 629);
    const before = JSON.stringify(p);
    checkPayloadDocumentSeller(p, saved(28, 630));
    expect(JSON.stringify(p)).toBe(before);
  });
});
