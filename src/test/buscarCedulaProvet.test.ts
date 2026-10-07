import { describe, expect, it } from "vitest";
import { describeClients, looksLikeDocument, shapeOf } from "../../scripts/buscar-cedula-provet";

const PII = ["Maria Perez", "maria@example.com", "1.234.567", "900123456-8", "3001234567", "Calle 12 #3-4", "Barranquilla"];

const page = {
  count: 3,
  results: [
    { id: 11, firstname: "Maria", lastname: "Perez", email: "maria@example.com", id_number: "1.234.567", vat_number: "", city: "Barranquilla", street_address: "Calle 12 #3-4", phone: "3001234567" },
    { id: 12, firstname: "Vet", lastname: "", organization_name: "Maria Perez", id_number: "", vat_number: "900123456-8", city: "", street_address: "" },
    { id: 13, firstname: "Sin", lastname: "Doc", id_number: null, vat_number: null, custom: { nested: "1234567" } },
  ],
};

describe("buscar-cedula-provet (privacidad: solo estructura)", () => {
  it("no imprime ningún valor personal", () => {
    const text = describeClients(200, page).join("\n");
    for (const v of PII) expect(text).not.toContain(v);
  });

  it("cuenta valores, formas y separa ids con y sin id_number", () => {
    const text = describeClients(200, page).join("\n");
    expect(text).toContain("Clientes leídos: 3 de 3 en total");
    expect(text).toMatch(/id_number\s+1\/3\s+1\/3/);
    expect(text).toMatch(/vat_number\s+1\/3\s+1\/3/);
    expect(text).toContain("forma: puntos 1");
    expect(text).toContain("forma: guion 1");
    expect(text).toContain("CON id_number (hasta 10): 11");
    expect(text).toContain("SIN id_number (hasta 10): 12, 13");
    expect(text).not.toMatch(/^\s+custom\s/m);
  });

  it("forma de documento y etiquetas", () => {
    expect(looksLikeDocument("1.234.567")).toBe(true);
    expect(looksLikeDocument("900123456-8")).toBe(true);
    expect(looksLikeDocument("1234")).toBe(false);
    expect(looksLikeDocument("CC1")).toBe(false);
    expect(shapeOf("12 345")).toEqual(["espacios"]);
    expect(shapeOf("12345")).toEqual(["solo dígitos"]);
    expect(shapeOf("A12-3")).toEqual(["guion", "letras"]);
  });

  it("respuesta vacía o de error no revienta", () => {
    expect(describeClients(403, { detail: "x" }).join("\n")).toContain("Clientes leídos: 0");
  });
});
