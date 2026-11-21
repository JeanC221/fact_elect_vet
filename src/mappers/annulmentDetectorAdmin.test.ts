import { describe, it, expect } from "vitest";
import { parseAnnulmentDetectorResponse, formatDetectedAge, annulmentCandidateView } from "./annulmentDetectorAdmin";

const candidate = {
  consultationId: "8",
  localInvoiceId: "SIIGO-500",
  provetCreditNoteId: "NC-1",
  detectedAt: "2026-09-16T10:00:00.000Z",
  invoicePaymentMode: "contado" as const,
};

describe("parseAnnulmentDetectorResponse", () => {
  it("returns candidates + syncWindowDays from a well-formed response", () => {
    const parsed = parseAnnulmentDetectorResponse({
      candidates: [candidate],
      count: 1,
      meta: { syncWindowDays: 30 },
    });
    expect(parsed?.candidates).toHaveLength(1);
    expect(parsed?.candidates[0].consultationId).toBe("8");
    expect(parsed?.syncWindowDays).toBe(30);
  });

  it("returns an EMPTY ARRAY for a valid response with no candidates — nothing unreconciled", () => {
    const parsed = parseAnnulmentDetectorResponse({ candidates: [], count: 0, meta: { syncWindowDays: 30 } });
    expect(parsed?.candidates).toEqual([]);
  });

  it("returns NULL — not an empty array — when the response is unreadable, so the panel can't show a false all-clear", () => {
    expect(parseAnnulmentDetectorResponse({ error: { code: "default", message: "boom" } })).toBeNull();
    expect(parseAnnulmentDetectorResponse(null)).toBeNull();
    expect(parseAnnulmentDetectorResponse({ candidates: [candidate], count: 1 })).toBeNull(); // missing meta
  });

  it("accepts a null detectedAt on a candidate", () => {
    const parsed = parseAnnulmentDetectorResponse({
      candidates: [{ ...candidate, detectedAt: null }],
      count: 1,
      meta: { syncWindowDays: 30 },
    });
    expect(parsed?.candidates[0].detectedAt).toBeNull();
  });
});

describe("formatDetectedAge", () => {
  it("returns 'fecha desconocida' when detectedAt is null", () => {
    expect(formatDetectedAge(null)).toBe("fecha desconocida");
  });

  it("formats a recent timestamp in minutes, delegating to formatClaimAge", () => {
    const now = new Date("2026-09-16T10:05:00.000Z");
    expect(formatDetectedAge("2026-09-16T10:00:00.000Z", now)).toBe("hace 5 min");
  });
});

describe("NP6 — payment mode of each candidate (H8)", () => {
  it("the response must carry invoicePaymentMode: absent or outside the enum ⇒ unreadable (null), never «contado»", () => {
    const { invoicePaymentMode: _omit, ...noMode } = candidate;
    void _omit;
    expect(parseAnnulmentDetectorResponse({ candidates: [noMode], count: 1, meta: { syncWindowDays: 30 } })).toBeNull();
    expect(parseAnnulmentDetectorResponse({ candidates: [{ ...candidate, invoicePaymentMode: "CONTADO" }], count: 1, meta: { syncWindowDays: 30 } })).toBeNull();
  });

  it("contado: unchanged — «Falta anular» and annul it from the Historial", () => {
    const v = annulmentCandidateView({ invoicePaymentMode: "contado" });
    expect(v.badge).toBe("Falta anular");
    expect(v.whatToDo).toContain("desde el historial");
  });

  it.each([
    ["credito", "Factura a crédito", "A crédito: anúlela en Siigo Nube con el área que corresponde."],
    ["unknown", "Forma de pago sin confirmar", "Forma de pago sin confirmar: anúlela en Siigo Nube con el área que corresponde."],
  ] as const)("%s: approved badge and «anúlela en Siigo Nube», never «desde el historial» nor the «Anular» button", (mode, badge, line) => {
    const v = annulmentCandidateView({ invoicePaymentMode: mode });
    expect(v.badge).toBe(badge);
    expect(v.whatToDo).toContain(line);
    expect(v.whatToDo).not.toContain("historial");
    expect(v.whatToDo).not.toContain("«Anular»");
  });
});
