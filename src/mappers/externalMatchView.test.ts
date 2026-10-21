import { describe, expect, it } from "vitest";
import { externalMarkView, externalMatchDialogText, isExternallyInvoiced, siigoDayLabel, siigoIndexNotice } from "@/mappers/externalMatchView";
import type { QueueStateWire } from "@/mappers/queueStateWire";
import type { SiigoIndexMeta } from "@/services/siigoInvoiceIndex";

const PENDING: QueueStateWire = { state: "PENDIENTE", reason: null, message: null };
const NOW = Date.parse("2026-10-21T15:00:00Z");
const meta = (over: Partial<SiigoIndexMeta> = {}): SiigoIndexMeta =>
  ({ state: "fresh", complete: true, unreadable: 0, readAt: "2026-10-21T14:59:00Z", ...over });

describe("externalMarkView (F.7)", () => {
  it("one match: «Ya facturada en Siigo · FV» without the button", () => {
    const row = { queueState: PENDING, externalMatch: { kind: "one", name: "FV-3-20417" } as const };
    expect(externalMarkView(row)).toMatchObject({ kind: "one", label: "Ya facturada en Siigo · FV-3-20417", tone: "neutral" });
    expect(isExternallyInvoiced(row)).toBe(true);
  });
  it("many: «Posible…» lists the FVs and keeps the button", () => {
    const row: Parameters<typeof externalMarkView>[0] = { queueState: PENDING, externalMatch: { kind: "many", names: ["FV-3-20422", "FV-3-20425"] } };
    expect(externalMarkView(row)).toMatchObject({ kind: "many", label: "Posible factura en Siigo", tone: "warn", note: "FV-3-20422, FV-3-20425 · revise antes de emitir" });
    expect(isExternallyInvoiced(row)).toBe(false);
  });
  it("none, null (not checked) and absent show nothing on the row", () => {
    for (const externalMatch of [{ kind: "none" } as const, null, undefined]) {
      expect(externalMarkView({ queueState: PENDING, externalMatch })).toBeNull();
    }
  });
  it("only a plain PENDIENTE carries the mark (not rebill, in process, unverified)", () => {
    const externalMatch = { kind: "one", name: "FV-1" } as const;
    expect(externalMarkView({ queueState: { ...PENDING, reason: "rebill" }, externalMatch })).toBeNull();
    expect(externalMarkView({ queueState: { state: "EN_PROCESO", reason: "emitting", message: null }, externalMatch })).toBeNull();
    expect(externalMarkView({ queueState: null, externalMatch })).toBeNull();
  });
});

describe("siigoIndexNotice (F.7)", () => {
  it("fresh, complete and readable → no warning", () => {
    expect(siigoIndexNotice(meta(), NOW)).toBeNull();
    expect(siigoIndexNotice(null, NOW)).toBeNull();
  });
  it("stale → «último dato: hace N min»", () => {
    expect(siigoIndexNotice(meta({ state: "stale", readAt: "2026-10-21T14:48:00Z" }), NOW)?.title).toBe("No se pudo leer Siigo (último dato: hace 12 min)");
  });
  it("unavailable / no index → says the hand-made sales are not marked", () => {
    const n = siigoIndexNotice(meta({ state: "unavailable", complete: null, unreadable: null, readAt: null }), NOW);
    expect(n?.title).toBe("No se pudo leer Siigo");
    expect(n?.detail).toContain("no se marcan ahora");
  });
  it("truncated listing → «solo parte», never «sin coincidencias»", () => {
    expect(siigoIndexNotice(meta({ complete: false }), NOW)?.title).toBe("Se leyó solo parte de Siigo");
  });
  it("unreadable FVs → warning", () => {
    expect(siigoIndexNotice(meta({ unreadable: 2 }), NOW)?.title).toContain("no se pudieron leer");
  });
});

describe("externalMatchDialogText (F.8, mockup F-09)", () => {
  it("one FV: singular lead and «no está en FV»", () => {
    expect(externalMatchDialogText(["FV-3-20422"])).toEqual({
      lead: "Siigo tiene una factura del mismo cliente por el mismo total, de esos días:",
      check: "Revisé Siigo Nube: esta consulta no está en FV-3-20422.",
    });
  });
  it("two or more: counted lead and «… ni en …»", () => {
    expect(externalMatchDialogText(["FV-3-1", "FV-3-2"]).check).toBe("Revisé Siigo Nube: esta consulta no está en FV-3-1 ni en FV-3-2.");
    expect(externalMatchDialogText(["FV-3-1", "FV-3-2", "FV-3-3"])).toEqual({
      lead: "Siigo tiene 3 facturas del mismo cliente por el mismo total, de esos días:",
      check: "Revisé Siigo Nube: esta consulta no está en FV-3-1, FV-3-2 ni en FV-3-3.",
    });
  });
  it("siigoDayLabel: yyyy-MM-dd → dd/MM/yyyy, anything else unchanged", () => {
    expect(siigoDayLabel("2026-10-21")).toBe("21/10/2026");
    expect(siigoDayLabel("21/10/2026")).toBe("21/10/2026");
  });
});
