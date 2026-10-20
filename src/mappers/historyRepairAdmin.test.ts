import { describe, it, expect } from "vitest";
import {
  parseHistoryOrphansResponse,
  describeOrphan,
  historyOrphansErrorMessage,
  interpretRepairResponse,
  type HistoryOrphanWire,
} from "./historyRepairAdmin";

const orphan: HistoryOrphanWire = { kind: "invoice", documentId: "inv-1", consultationId: "10", resolvedAt: "2026-10-01T10:00:00Z" };

describe("historyRepairAdmin (task 4.8)", () => {
  it("parses a valid body, including an empty list", () => {
    expect(parseHistoryOrphansResponse({ orphans: [orphan], count: 1 })).toHaveLength(1);
    expect(parseHistoryOrphansResponse({ orphans: [], count: 0 })).toEqual([]);
  });

  it("returns null, never [], for an unexpected body", () => {
    expect(parseHistoryOrphansResponse(null)).toBeNull();
    expect(parseHistoryOrphansResponse({ count: 0 })).toBeNull();
    expect(parseHistoryOrphansResponse({ error: { code: "database_unavailable", message: "x" } })).toBeNull();
    expect(parseHistoryOrphansResponse({ orphans: [{ ...orphan, kind: "other" }], count: 1 })).toBeNull();
  });

  it("describes each kind of orphan", () => {
    const now = new Date("2026-10-03T10:00:00Z");
    expect(describeOrphan(orphan, now)).toBe("Factura · consulta #10 · emitida hace 2 d");
    expect(describeOrphan({ ...orphan, kind: "annulment" }, now)).toContain("Nota crédito total");
    const partial = describeOrphan({ ...orphan, kind: "partial_credit_note", provetCreditNoteId: "77", resolvedAt: null }, now);
    expect(partial).toContain("parcial · devolución #77");
    expect(partial).toContain("fecha desconocida");
  });

  it("words each list error status; a 503 never reads as an empty list", () => {
    expect(historyOrphansErrorMessage(401)).toContain("sesión");
    expect(historyOrphansErrorMessage(403)).toContain("administración");
    expect(historyOrphansErrorMessage(503)).toContain("historial");
    expect(historyOrphansErrorMessage(500)).toContain("No se pudo");
  });

  it("interprets the repair outcomes", () => {
    expect(interpretRepairResponse(200, { outcome: "repaired" })).toMatchObject({ tone: "ok", message: expect.stringContaining("Listo") });
    expect(interpretRepairResponse(200, { outcome: "already_present" })).toMatchObject({ tone: "ok", message: expect.stringContaining("Ya estaba") });
    expect(interpretRepairResponse(200, null).tone).toBe("bad");
  });

  it("shows the server message on errors, with fallbacks", () => {
    const body = { error: { code: "history_repair_not_repairable", message: "No confirmado (T6)." } };
    expect(interpretRepairResponse(409, body)).toEqual({ tone: "warn", message: "No confirmado (T6)." });
    expect(interpretRepairResponse(409, null).tone).toBe("warn");
    expect(interpretRepairResponse(504, { error: { code: "request_timeout", message: "Siigo tardó." } })).toEqual({ tone: "bad", message: "Siigo tardó." });
    expect(interpretRepairResponse(502, null).message).toContain("No se pudo agregar");
    expect(interpretRepairResponse(403, null).message).toContain("administración");
  });
});
