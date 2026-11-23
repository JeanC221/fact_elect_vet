import { describe, expect, it } from "vitest";
import { externalMarkView, externalMatchDialogText, externalPairNotes, isExternallyInvoiced, siigoDayLabel, siigoIndexNotice } from "@/mappers/externalMatchView";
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
    expect(externalMarkView(row)).toMatchObject({ kind: "many", label: "Revisar en Siigo", tone: "warn", note: "Mismo valor que FV-3-20422, 20425" });
    expect(isExternallyInvoiced(row)).toBe(false);
  });
  it("many con una sola FV: «Revisar en Siigo» y la FV solo en la nota", () => {
    const row: Parameters<typeof externalMarkView>[0] = { queueState: PENDING, externalMatch: { kind: "many", names: ["FV-3-20841"] } };
    expect(externalMarkView(row)).toMatchObject({ kind: "many", label: "Revisar en Siigo", tone: "warn", note: "Mismo valor que FV-3-20841" });
  });
  it("many con 3 FV: la etiqueta es corta; la nota las lista todas sin repetir el prefijo", () => {
    const row: Parameters<typeof externalMarkView>[0] = { queueState: PENDING, externalMatch: { kind: "many", names: ["FV-3-1", "FV-3-2", "FV-3-3"] } };
    expect(externalMarkView(row)).toMatchObject({ label: "Revisar en Siigo", note: "Mismo valor que FV-3-1, 2, 3" });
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

describe("externalPairNotes (consultas vs FV)", () => {
  const many = (id: string, names: string[]) => ({ id, queueState: PENDING, externalMatch: { kind: "many", names } as const });
  const AB = ["FV-3-20841", "FV-3-20842"];
  it("2 consultas y 2 FV iguales ⇒ «Mismo valor que…», en las dos filas", () => {
    const notes = externalPairNotes([many("a", AB), many("b", AB)]);
    for (const id of ["a", "b"]) expect(notes.get(id)).toBe("Mismo valor que FV-3-20841, 20842");
  });
  it("1 consulta y 2 FV ⇒ puede ser esta u otra venta; el texto no afirma que esté facturada", () => {
    const note = externalPairNotes([many("a", ["FV-3-20802", "FV-3-20832"])]).get("a");
    expect(note).toBe("Mismo valor que FV-3-20802, 20832");
  });
  it("más consultas que FV ⇒ puede faltar facturar alguna", () => {
    const notes = externalPairNotes([many("a", AB), many("b", AB), many("c", AB)]);
    expect(notes.get("a")).toBe("3 consultas y solo 2 facturas de Siigo del mismo valor: FV-3-20841, 20842 · puede faltar facturar alguna");
  });
  it("las FV deben ser las mismas: otro conjunto es otro grupo; filas sin «many» no cuentan", () => {
    const rows = [
      many("a", AB), many("b", ["FV-3-1", "FV-3-2"]),
      { id: "c", queueState: PENDING, externalMatch: { kind: "one", name: "FV-3-9" } as const },
      { id: "d", queueState: { ...PENDING, reason: "rebill" as const }, externalMatch: { kind: "many", names: AB } as const },
    ];
    const notes = externalPairNotes(rows);
    expect(notes.get("a")).toBe("Mismo valor que FV-3-20841, 20842");
    expect(notes.has("c")).toBe(false);
    expect(notes.has("d")).toBe(false);
  });
  it("externalMarkView usa la nota de pares si se la dan; sin ella, la de siempre", () => {
    const row = many("a", AB);
    expect(externalMarkView(row, "nota")).toMatchObject({ kind: "many", label: "Revisar en Siigo", note: "nota" });
    expect(externalMarkView(row)?.note).toBe("Mismo valor que FV-3-20841, 20842");
  });
});
