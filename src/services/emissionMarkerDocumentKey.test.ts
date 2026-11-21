import { describe, it, expect, vi } from "vitest";
import {
  AmbiguousReconciliationError,
  buildEmissionMarker,
  buildObservations,
  resolveMarker,
  type MarkerScan,
  type ReconciledInvoice,
} from "@/services/invoiceReconciliation";
import { documentKeySchema } from "@/mappers/documentKey";

/**
 * Plan V · V2.4 — the emission marker and the reconciler do not depend on the
 * Provet consultation id. The marker is scoped to the emission attempt
 * (`FEV:<Idempotency-Key>`); the only key the reconciliation compares is the
 * claim's (`invoice_claims.consultation_id`), which since V2.3 holds the
 * document key: the 11-digit Provet `invoice_number` (D-1). A counter sale has
 * no consultation at all and must reconcile the same way.
 */

const CONSULTA = "11260012345"; // a consultation's invoice number
const MOSTRADOR = "11260054321"; // a counter sale's invoice number (consultation: null)
const OLD_CONSULTATION_ID = "16471"; // a Provet consultation id, the pre-V2.3 key

function scanOf(marker: string, docs: { id: string; observations: string }[], incomplete?: MarkerScan["incomplete"]): MarkerScan {
  const matches = new Map<string, ReconciledInvoice[]>([[marker, docs.map(({ id }) => ({ id }))]]);
  const observations = new Map(docs.map(({ id, observations: obs }) => [id, obs]));
  return { matches, observations, incomplete, requests: 1 };
}

describe("V2.4 — the marker is the attempt's, never the consultation's", () => {
  it("the test keys are valid document keys (11 digits)", () => {
    expect(documentKeySchema.safeParse(CONSULTA).success).toBe(true);
    expect(documentKeySchema.safeParse(MOSTRADOR).success).toBe(true);
  });

  it("buildEmissionMarker takes only the Idempotency-Key", () => {
    expect(buildEmissionMarker("abc123")).toBe("FEV:abc123");
    expect(buildEmissionMarker.length).toBe(1);
  });

  it("two documents with the same emission key carry the same marker whatever their document key", () => {
    const marker = buildEmissionMarker("k1");
    expect(buildObservations(CONSULTA, "k1").endsWith(` · ${marker}`)).toBe(true);
    expect(buildObservations(MOSTRADOR, "k1").endsWith(` · ${marker}`)).toBe(true);
  });

  it("observations name the document key verbatim (prefix unchanged, Jean 2026-11-20)", () => {
    expect(buildObservations(CONSULTA, "k1")).toBe(`Consulta Provet #${CONSULTA} · FEV:k1`);
    expect(buildObservations(MOSTRADOR, "k1")).toBe(`Consulta Provet #${MOSTRADOR} · FEV:k1`);
  });
});

describe("V2.4 — resolveMarker (F-14) compares the claim's document key", () => {
  const marker = buildEmissionMarker("k1");

  it("a counter sale's own document is found by its key", () => {
    const scan = scanOf(marker, [{ id: "MINE", observations: buildObservations(MOSTRADOR, "k1") }]);
    expect(resolveMarker(scan, marker, MOSTRADOR)).toEqual({ id: "MINE" });
  });

  it("a document naming another document key is not this claim's", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const scan = scanOf(marker, [{ id: "FOREIGN", observations: buildObservations(CONSULTA, "k1") }]);
    expect(resolveMarker(scan, marker, MOSTRADOR)).toBeNull();
    warn.mockRestore();
  });

  it("the own document wins over a foreign one with the same marker (no false ambiguity)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const scan = scanOf(marker, [
      { id: "FOREIGN", observations: buildObservations(CONSULTA, "k1") },
      { id: "MINE", observations: buildObservations(MOSTRADOR, "k1") },
    ]);
    expect(resolveMarker(scan, marker, MOSTRADOR)).toEqual({ id: "MINE" });
    warn.mockRestore();
  });

  it("a note naming a consultation id is not a document-key claim's (the old key never matches the new one)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const scan = scanOf(marker, [{ id: "OLD", observations: buildObservations(OLD_CONSULTATION_ID, "k1") }]);
    expect(resolveMarker(scan, marker, CONSULTA)).toBeNull();
    warn.mockRestore();
  });

  it("two documents naming the claim's own key are ambiguous, never one picked", () => {
    const scan = scanOf(marker, [
      { id: "A", observations: buildObservations(CONSULTA, "k1") },
      { id: "B", observations: buildObservations(CONSULTA, "k1") },
    ]);
    expect(() => resolveMarker(scan, marker, CONSULTA)).toThrow(AmbiguousReconciliationError);
  });

  it("a document edited by hand (no prefix) still counts for a document key", () => {
    const scan = scanOf(marker, [{ id: "EDITED", observations: `nota de Siigo Nube · ${marker}` }]);
    expect(resolveMarker(scan, marker, MOSTRADOR)).toEqual({ id: "EDITED" });
  });
});
