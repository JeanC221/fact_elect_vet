import { describe, expect, it } from "vitest";
import { taxLabel, conflictNotice, savedStatus, suggestionSummary, unmappedSummary } from "@/components/catalogMappingView";

const base = { loaded: true, isSaving: false, dirty: false, changes: 0 };

describe("savedStatus (A-09, A-11)", () => {
  it("cargando no dice «sin guardar» (antes lo decía)", () => {
    expect(savedStatus({ ...base, loaded: false, dirty: false })).toEqual({ kind: "loading", label: "Cargando…" });
  });
  it("guardando gana sobre cualquier otro estado", () => {
    expect(savedStatus({ ...base, loaded: false, isSaving: true, dirty: true, changes: 2 }).kind).toBe("saving");
  });
  it("todo guardado / cambios sin guardar con su cuenta", () => {
    expect(savedStatus(base).label).toBe("Todo guardado");
    expect(savedStatus({ ...base, dirty: true, changes: 1 }).label).toBe("1 cambio sin guardar");
    expect(savedStatus({ ...base, dirty: true, changes: 3 }).label).toBe("3 cambios sin guardar");
  });
  it("sin cuenta (p. ej. tras sincronizar) no inventa un número", () => {
    expect(savedStatus({ ...base, dirty: true, changes: 0 }).label).toBe("Cambios sin guardar");
  });
});

describe("conflictNotice (A-12, M-38)", () => {
  it("dice cuántos cambios se perdieron y qué hacer", () => {
    const n = conflictNotice(3);
    expect(n.title).toBe("Otro equipo guardó el catálogo antes que usted: sus 3 cambios no se guardaron");
    expect(n.text).toContain("pulse «Guardar»");
  });
  it("singular y sin cuenta", () => {
    expect(conflictNotice(1).title).toContain("su cambio no se guardó");
    expect(conflictNotice(0).title).toContain("sus cambios no se guardaron");
  });
});

describe("unmappedSummary (A-10)", () => {
  it("nada pendiente → sin resumen", () => expect(unmappedSummary(0)).toBeNull());
  it("plural y singular", () => {
    expect(unmappedSummary(4)?.title).toBe("4 ítems sin producto de Siigo");
    expect(unmappedSummary(1)?.title).toBe("1 ítem sin producto de Siigo");
    expect(unmappedSummary(4)?.text).toContain("no se pueden facturar");
  });
});

describe("suggestionSummary", () => {
  it("cuenta sugeridos por código y por nombre y lo pendiente", () => {
    expect(suggestionSummary(3, 2, 7)).toMatchObject({ tone: "info", title: "Sugeridos 5 (3 por código, 2 por nombre) · quedan 7 para revisar a mano" });
  });
  it("sin coincidencias lo dice como aviso", () => {
    const s = suggestionSummary(0, 0, 40);
    expect(s.tone).toBe("warn");
    expect(s.text).toContain("Quedan 40 para revisar a mano");
  });
});

describe("taxLabel (CA-01)", () => {
  it("traduce lo que Siigo devuelve (Taxed, Exempt, Excluded) y conserva las claves del mock", () => {
    expect(taxLabel("Taxed")).toBe("Gravado");
    expect(taxLabel("Exempt")).toBe("Exento");
    expect(taxLabel("Excluded")).toBe("Excluido");
    expect(taxLabel("IVA_19")).toBe("IVA 19 %");
    expect(taxLabel("EXCLUIDO")).toBe("Excluido");
  });
  it("un valor desconocido se muestra tal cual; vacío, raya", () => {
    expect(taxLabel("Otro")).toBe("Otro");
    expect(taxLabel(null)).toBe("—");
    expect(taxLabel(undefined)).toBe("—");
  });
});
