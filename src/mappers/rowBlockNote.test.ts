import { describe, expect, it } from "vitest";
import { blockNote, mappingText } from "@/mappers/rowBlockNote";

describe("rowBlockNote — qué dice bajo el «Facturar» gris", () => {
  it("mapeo: singular y plural", () => {
    expect(mappingText(1)).toBe("Falta mapear 1 producto");
    expect(mappingText(3)).toBe("Faltan mapear 3 productos");
  });
  it("solo mapeo: el aviso es el del mapeo", () => {
    expect(blockNote({ unmappedCount: 2, note: null })).toBe("Faltan mapear 2 productos");
  });
  it("solo un campo: el motivo tal como lo dice la regla", () => {
    expect(blockNote({ unmappedCount: 0, note: "Correo del cliente vacío o inválido" })).toBe("Correo del cliente vacío o inválido");
  });
  it("mapeo y campo: ambos, el mapeo primero", () => {
    expect(blockNote({ unmappedCount: 1, note: "Teléfono incompleto" })).toBe("Falta mapear 1 producto · Teléfono incompleto");
  });
  it("nada que decir: null", () => {
    expect(blockNote({ unmappedCount: 0, note: null })).toBeNull();
  });
});
