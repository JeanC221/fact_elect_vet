import { describe, it, expect } from "vitest";
import { displayName } from "./displayName";

describe("displayName — nombres en mayúsculas se leen en minúsculas con inicial", () => {
  it("title case para un nombre todo en mayúsculas", () => {
    expect(displayName("ROBERTO CANTILLO RICO")).toBe("Roberto Cantillo Rico");
    expect(displayName("  KARIME ISABEL CARROL VENDRELL ")).toBe("Karime Isabel Carrol Vendrell");
  });
  it("partículas en minúscula salvo al inicio; apellidos compuestos con guion", () => {
    expect(displayName("MARIA DE LA CRUZ")).toBe("Maria de la Cruz");
    expect(displayName("DE LA ROSA PEREZ")).toBe("De la Rosa Perez");
    expect(displayName("ANA-LUCIA OSPINA")).toBe("Ana-Lucia Ospina");
  });
  it("siglas de empresa y números se conservan", () => {
    expect(displayName("CLINICA VETERINARIA SAS")).toBe("Clinica Veterinaria SAS");
    expect(displayName("INVERSIONES 38 S.A.S")).toBe("Inversiones 38 S.A.S");
  });
  it("un nombre que ya trae minúsculas queda como está", () => {
    expect(displayName("María José Pérez")).toBe("María José Pérez");
    expect(displayName("Luka")).toBe("Luka");
  });
  it("vacío y espacios", () => {
    expect(displayName("")).toBe("");
    expect(displayName("   ")).toBe("");
  });
});
