import { describe, it, expect } from "vitest";
import {
  parseStalePendingResponse,
  describeProvetInvoice,
  stalePendingErrorMessage,
  describeOpenClaim,
} from "./stalePendingAdmin";

const meta = { syncWindowDays: 5, rangeDays: 30, from: "a", to: "b", provetConsultations: 1 };
const row = {
  consultationId: "10", created: "2026-09-23T10:00:00Z", modified: "2026-09-23T10:00:00Z",
  finished: true, provetInvoice: null, multipleProvetInvoices: false, hasCreditNote: false, claimStatus: null,
};

describe("stalePendingAdmin (task 2.18)", () => {
  it("parses a valid body", () => {
    const parsed = parseStalePendingResponse({ stale: [row], openClaims: [], count: 1, meta });
    expect(parsed?.stale).toHaveLength(1);
  });

  it("returns null, never [], for an unexpected body", () => {
    expect(parseStalePendingResponse({ stale: [row], count: 1, meta })).toBeNull();
    expect(parseStalePendingResponse(null)).toBeNull();
  });

  it("describes the Provet invoice, or its absence", () => {
    const flags = { multipleProvetInvoices: false, hasCreditNote: false };
    expect(describeProvetInvoice({ ...flags, provetInvoice: null })).toBe("sin factura en Provet");
    expect(describeProvetInvoice({ ...flags, provetInvoice: { id: "7", number: "F-7", total: 119 } })).toContain("#F-7");
    expect(describeProvetInvoice({ ...flags, provetInvoice: { id: "7", number: null, total: 119 } })).toContain("#7");
    // F-05 — no total from Provet: said so, never "$ 0".
    expect(describeProvetInvoice({ ...flags, provetInvoice: { id: "7", number: "F-7", total: null } })).toBe("factura Provet #F-7 · sin total en Provet");
    const flagged = describeProvetInvoice({ provetInvoice: null, multipleProvetInvoices: true, hasCreditNote: true });
    expect(flagged).toContain("varias facturas");
    expect(flagged).toContain("nota crédito");
  });

  it("words open claim statuses, including an unrecognized one", () => {
    expect(describeOpenClaim("unknown")).toBe("resultado sin confirmar");
    expect(describeOpenClaim("pending")).toContain("sin terminar");
    expect(describeOpenClaim("x")).toBe("estado no reconocido");
  });

  it("words each error status", () => {
    expect(stalePendingErrorMessage(401)).toContain("sesión");
    expect(stalePendingErrorMessage(403)).toContain("administración");
    expect(stalePendingErrorMessage(502)).toContain("Provet");
    expect(stalePendingErrorMessage(503)).toContain("emisiones");
  });
});
