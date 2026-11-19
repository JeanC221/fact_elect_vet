import { describe, expect, it } from "vitest";
import { holdsEmission, translateSiigoError } from "./errorTranslator";
import { SiigoApiError } from "./siigoApi";
import { EMISSION_SETTING_MISMATCH_MESSAGE } from "@/mappers/payloadSettingsGuard";

// Plan PC · PC3 — the route answers 409/503 BEFORE the claim: nothing reached Siigo, nothing is held.
describe("PC3 · emission_setting_mismatch / missing_emission_setting", () => {
  it.each(["emission_setting_mismatch", "missing_emission_setting"])("%s: warning, «Recargar», retryable, never holds the consultation", (code) => {
    const message = code === "emission_setting_mismatch" ? EMISSION_SETTING_MISMATCH_MESSAGE : "Falta el comprobante de Ajustes.";
    const r = translateSiigoError(new SiigoApiError(code, message, code === "emission_setting_mismatch" ? 409 : 503));
    expect(r).toEqual({ code, message, severity: "warning", quickAction: "reload", retryable: true });
    expect(holdsEmission(code)).toBe(false);
  });

  it("without a server message the Spanish text still names the remedy", () => {
    const r = translateSiigoError(new SiigoApiError("emission_setting_mismatch", ""));
    expect(r.message).toBe(EMISSION_SETTING_MISMATCH_MESSAGE);
    const m = translateSiigoError(new SiigoApiError("missing_emission_setting", ""));
    expect(m.message).toMatch(/Ajustes/);
    expect(m.message).toMatch(/No se envió nada a Siigo/);
  });

  it("other codes are untouched (generic table still answers them)", () => {
    expect(translateSiigoError(new SiigoApiError("invalid_identification", "x")).quickAction).toBe("edit_identification");
  });
});
