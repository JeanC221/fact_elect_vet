import { describe, expect, it } from "vitest";
import { STAFF_TONES, contrastRatio, staffBadge } from "@/mappers/staffBadge";

describe("staffBadge (EM2)", () => {
  it("toma la inicial de las dos primeras palabras, en mayúscula", () => {
    expect(staffBadge("Ana Pérez")?.initials).toBe("AP");
    expect(staffBadge("camila fernanda gómez")?.initials).toBe("CF");
  });
  it("conserva la tilde de la inicial", () => {
    expect(staffBadge("Ángela López")?.initials).toBe("ÁL");
  });
  it("ignora espacios sobrantes", () => {
    expect(staffBadge("   Jorge    Muñoz  ")?.initials).toBe("JM");
  });
  it("una palabra ⇒ una inicial", () => {
    expect(staffBadge("Recepción")?.initials).toBe("R");
  });
  it("un emoji no es inicial: se salta; solo emoji ⇒ null", () => {
    expect(staffBadge("🐶 Laura Ríos")?.initials).toBe("LR");
    expect(staffBadge("🐶")).toBeNull();
  });
  it("vacío, en blanco, null o undefined ⇒ null (nunca una chapa inventada)", () => {
    for (const v of ["", "   ", null, undefined]) expect(staffBadge(v)).toBeNull();
  });
  it("mismo nombre ⇒ mismo tono, aunque cambien mayúsculas, tildes y espacios", () => {
    const a = staffBadge("Ana Pérez")!.tone;
    expect(staffBadge("  ANA   perez ")!.tone).toBe(a);
    expect(Number.isInteger(a) && a >= 0 && a < STAFF_TONES.length).toBe(true);
  });
  it("hay 6 tonos y 40 nombres distintos usan al menos 4", () => {
    expect(STAFF_TONES).toHaveLength(6);
    const used = new Set(Array.from({ length: 40 }, (_, i) => staffBadge(`Persona${i} Apellido${i * 7}`)!.tone));
    expect(used.size).toBeGreaterThanOrEqual(4);
  });
  it("los 6 tonos: texto sobre fondo ≥ 4,5:1", () => {
    for (const t of STAFF_TONES) expect(contrastRatio(t.text, t.bg)).toBeGreaterThanOrEqual(4.5);
  });
  it("ningún tono repite los colores de estado (verde/ámbar/rojo)", () => {
    const state = ["#D1E7DD", "#F8D7DA", "#FFF3CD", "#0F5132", "#842029", "#664D03"];
    for (const t of STAFF_TONES) for (const s of state) expect([t.bg, t.text]).not.toContain(s);
  });
});
